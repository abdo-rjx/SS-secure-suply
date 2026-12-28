import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { Html5Qrcode } from "html5-qrcode";
import { MotionLink } from "../components/Motion";
import {
  ApiError,
  apiRequest,
  describeError,
  formatDate,
  type HistoryEntry,
  type MeResponse,
  type PublicBusiness,
  type SavedProduct,
  type VerifyResponse,
} from "../api";
import { ROLE_LABEL } from "../chain";
import { BrandMark, GoogleSignInButton } from "./Auth";
import { Button, Card, EmptyState, Field, Input, Notice, SectionTitle, Spinner, Textarea, shortHex } from "../ui";
import { ThemeToggle } from "../wallet-ui";

const READER_ID = "qr-reader";

const RESULT_INFO: Record<
  VerifyResponse["result"],
  { label: string; tone: "success" | "warning" | "danger"; symbol: string; detail: string }
> = {
  ORIGINAL: {
    label: "Authentique",
    tone: "success",
    symbol: "✓",
    detail: "Ce code est enregistré et l'unité n'est pas encore vendue.",
  },
  SOLD: {
    label: "Déjà vendu",
    tone: "warning",
    symbol: "!",
    detail: "Cette unité est marquée vendue. Attention : le même code peut être recopié, vérifiez le produit.",
  },
  NOT_ACTIVATED: {
    label: "Non activé",
    tone: "warning",
    symbol: "!",
    detail: "Le code existe, mais le carton n'a pas encore été reçu par un vendeur. Résultat suspect.",
  },
  BLOCKED: {
    label: "Bloqué",
    tone: "danger",
    symbol: "✕",
    detail: "Ce carton est bloqué à cause d'un litige.",
  },
  CANCELLED: {
    label: "Annulé",
    tone: "danger",
    symbol: "✕",
    detail: "Ce carton a été annulé. Le code ne doit plus être utilisé.",
  },
  UNKNOWN: {
    label: "Code inconnu",
    tone: "danger",
    symbol: "✕",
    detail: "Ce code n'existe pas dans le registre. Contrefaçon probable.",
  },
};

const SEAL_TONES: Record<string, string> = {
  success: "text-ok",
  warning: "text-warn",
  danger: "text-accent",
};

const HISTORY_LABELS: Record<string, string> = {
  ACTOR_SET: "Rôle attribué",
  ACTOR_REMOVED: "Rôle retiré",
  CARTON_CREATED: "Carton créé par la coopérative",
  CARTON_CANCELLED: "Carton annulé",
  CARTON_OPENED: "Carton ouvert par le vendeur",
  CARTON_BLOCKED: "Carton bloqué (litige)",
  ORDER_CREATED: "Commande créée",
  ORDER_ACCEPTED: "Commande acceptée",
  ORDER_REJECTED: "Commande refusée",
  ORDER_CANCELLED: "Commande annulée",
  ORDER_READY_FOR_PICKUP: "Prêt pour enlèvement",
  ORDER_PICKED_UP: "Colis enlevé par le transporteur",
  STEP_ADDED: "Étape logistique ajoutée",
  ORDER_AWAITING_RECEPTION: "Livré, en attente de réception",
  ORDER_COMPLETED: "Réception confirmée par le vendeur",
  ORDER_DISPUTED: "Litige signalé",
  ORDER_RESUMED: "Litige résolu : reprise",
  ORDER_CANCELLED_DISPUTE: "Litige résolu : annulation",
  ORDER_FORCE_CANCELLED: "Commande annulée par l'administrateur",
  UNIT_OFFERED: "Unité proposée à un autre vendeur",
  UNIT_OFFER_CANCELLED: "Offre annulée",
  UNIT_ACCEPTED: "Offre acceptée",
  UNIT_SOLD: "Unité vendue",
};

const SCAN_KEY_PREFIX = "trace-scan-id:";
const SCAN_KEY_RE = /^(?:[0-9a-f]{64}|fnv-[0-9a-f]{8})$/;

function canonicalCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
}

// The sessionStorage key is a SHA-256 hash of the canonical code, never the raw code.
async function codeStorageKey(code: string): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalCode(code));
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback key hash only (non-cryptographic) when SubtleCrypto is unavailable.
  let h = 0x811c9dc5;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `fnv-${h.toString(16).padStart(8, "0")}`;
}

async function newScanId(code: string): Promise<string> {
  const key = `${SCAN_KEY_PREFIX}${await codeStorageKey(code)}`;
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  window.sessionStorage.setItem(key, id);
  return id;
}

async function currentScanId(code: string): Promise<string> {
  const key = `${SCAN_KEY_PREFIX}${await codeStorageKey(code)}`;
  const existing = window.sessionStorage.getItem(key);
  if (existing) return existing;
  return newScanId(code);
}

// Remove old keys that contained the raw code (created by the first Phase 5 build).
function purgeLegacyScanKeys() {
  try {
    const stale: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i);
      if (!key || !key.startsWith(SCAN_KEY_PREFIX)) continue;
      const suffix = key.slice(SCAN_KEY_PREFIX.length);
      if (!SCAN_KEY_RE.test(suffix)) stale.push(key);
    }
    for (const key of stale) window.sessionStorage.removeItem(key);
  } catch {
    // Storage may be unavailable (private mode); verification still works.
  }
}

function extractCode(raw: string): string {
  const text = raw.trim();
  if (text.includes("#")) {
    const fragment = text.slice(text.lastIndexOf("#") + 1);
    if (fragment) return decodeURIComponent(fragment).trim();
  }
  return text;
}

function cameraErrorMessage(err: unknown): string {
  // html5-qrcode rejects with a plain string ("Error getting userMedia, error = NotAllowedError: ...")
  // rather than the original DOMException, so inspect both the object and its text.
  const name = (err as { name?: string } | null)?.name ?? "";
  const message =
    typeof err === "string"
      ? err
      : ((err as { message?: string } | null)?.message ?? "");
  const text = `${name} ${message}`;
  if (/NotAllowedError|PermissionDeniedError|SecurityError|Permission denied/i.test(text)) {
    return "Accès à la caméra refusé. Autorisez la caméra dans le navigateur ou saisissez le code à la main.";
  }
  if (/NotFoundError|DevicesNotFoundError|OverconstrainedError|Requested device not found/i.test(text)) {
    return "Aucune caméra trouvée. Saisissez le code à la main.";
  }
  if (/NotReadableError|TrackStartError|Could not start video source/i.test(text)) {
    return "La caméra est déjà utilisée par une autre application. Saisissez le code à la main.";
  }
  if (/NotSupportedError|Camera streaming not supported|mediaDevices|secure context/i.test(text)) {
    return "Ce navigateur ne permet pas de scanner avec la caméra. Saisissez le code à la main.";
  }
  return "Impossible de démarrer la caméra. Saisissez le code à la main.";
}

function BusinessLine({ title, business }: { title: string; business: PublicBusiness | null }) {
  if (!business) return null;
  return (
    <div className="border-t border-ink/25 py-3">
      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-soft">{title}</p>
      <p className="mt-1 font-serif text-xl font-semibold leading-tight">
        {business.business_name}
        {business.public_id ? ` · ${business.public_id}` : ""}
      </p>
      <p className="mt-1 font-mono text-[10.5px] text-soft">
        {ROLE_LABEL[business.role] ?? business.role} · {shortHex(business.wallet_address, 6)}
      </p>
    </div>
  );
}

function HistoryTimeline({ history }: { history: HistoryEntry[] }) {
  const reduce = useReducedMotion();
  if (history.length === 0) {
    return (
      <EmptyState>
        Aucun événement enregistré pour ce carton pour le moment. Le registre public se remplit
        avec les transactions.
      </EmptyState>
    );
  }
  return (
    <ol className="relative ml-1 border-l-2 border-ink/70 pl-5">
      {history.map((entry, index) => (
        <motion.li
          key={`${entry.tx_hash}-${entry.log_index}-${index}`}
          initial={reduce ? undefined : { opacity: 0, y: 14 }}
          whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.35, delay: Math.min(index, 8) * 0.055, ease: [0.22, 1, 0.36, 1] }}
          className="relative pb-5 last:pb-0"
        >
          <span
            aria-hidden="true"
            className={`absolute -left-[1.78rem] top-1.5 h-3 w-3 rounded-full border-2 border-ink ${
              index === history.length - 1 ? "bg-accent" : "bg-paper"
            }`}
          />
          <div className="grid gap-1 sm:grid-cols-[10rem_1fr] sm:gap-4">
            <p className="font-mono text-[10.5px] leading-relaxed text-soft">
              {formatDate(new Date(entry.timestamp * 1000).toISOString())}
              <br />
              bloc {entry.block_number}
            </p>
            <div>
              <p className="font-serif text-lg font-semibold leading-snug">
                {HISTORY_LABELS[entry.action] ?? entry.action}
              </p>
              <p className="mt-0.5 break-all font-mono text-[10px] text-soft">
                acteur {shortHex(entry.actor, 5)} · {entry.tx_hash}
              </p>
            </div>
          </div>
        </motion.li>
      ))}
    </ol>
  );
}

export function VerificationPage({
  me,
  dark,
  onToggleTheme,
  onLoggedIn,
  onLogout,
}: {
  me: MeResponse | null;
  dark: boolean;
  onToggleTheme: () => void;
  onLoggedIn: (me: MeResponse) => void;
  onLogout: () => void;
}) {
  const [codeInput, setCodeInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerifyResponse | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [cameraState, setCameraState] = useState<"off" | "starting" | "on">("off");
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reportMessage, setReportMessage] = useState("");
  const [reportState, setReportState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [reportError, setReportError] = useState<string | null>(null);

  const runVerify = useCallback(async (rawCode: string, freshScan: boolean) => {
    const code = rawCode.trim();
    if (!code) {
      setError("Saisissez un code ou scannez un QR code.");
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    setSaved(false);
    setSaveError(null);
    setReportState("idle");
    setReportError(null);
    try {
      const scanId = freshScan ? await newScanId(code) : await currentScanId(code);
      const res = await apiRequest<VerifyResponse>("/api/verify", {
        method: "POST",
        body: { code, scan_id: scanId },
      });
      setResult(res);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    purgeLegacyScanKeys();
  }, []);

  // Read the code from the URL fragment, then remove it from the address bar.
  // Listening to hashchange also covers a QR link opened while the verifier page
  // is already open in the same tab (the browser does not remount the page).
  const handleFragment = useCallback(() => {
    const rawFragment = window.location.hash.replace(/^#/, "");
    if (!rawFragment) return;
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    let code = rawFragment;
    try {
      code = decodeURIComponent(rawFragment);
    } catch {
      // Keep the raw fragment.
    }
    setCodeInput(code);
    void runVerify(code, false);
  }, [runVerify]);

  useEffect(() => {
    handleFragment();
    window.addEventListener("hashchange", handleFragment);
    return () => window.removeEventListener("hashchange", handleFragment);
  }, [handleFragment]);

  useEffect(() => {
    return () => {
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner) {
        scanner
          .stop()
          .then(() => scanner.clear())
          .catch(() => undefined);
      }
    };
  }, []);

  // Check whether this product is already saved for the signed-in customer.
  useEffect(() => {
    if (!me || !result || result.result === "UNKNOWN") return;
    let cancelled = false;
    apiRequest<{ items: SavedProduct[] }>("/api/customer/saved")
      .then((res) => {
        if (cancelled) return;
        setSaved(res.items.some((item) => item.code_hash.toLowerCase() === result.code_hash.toLowerCase()));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [me, result]);

  async function stopCamera() {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (scanner) {
      try {
        await scanner.stop();
        scanner.clear();
      } catch {
        // Scanner already stopped.
      }
    }
    setCameraState("off");
  }

  async function startCamera() {
    setCameraError(null);
    setCameraState("starting");
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw { name: "NotSupportedError" };
      }
      // Load the camera library only when the user opens the camera.
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode(READER_ID, { verbose: false });
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          const code = extractCode(decodedText);
          void stopCamera();
          setCodeInput(code);
          void runVerify(code, true);
        },
        () => {
          // No QR code in this frame; keep scanning.
        },
      );
      setCameraState("on");
    } catch (err) {
      scannerRef.current = null;
      setCameraState("off");
      setCameraError(cameraErrorMessage(err));
    }
  }

  async function submitManual(e: React.FormEvent) {
    e.preventDefault();
    void runVerify(codeInput, true);
  }

  async function saveProduct() {
    if (!result) return;
    setSaving(true);
    setSaveError(null);
    try {
      await apiRequest<SavedProduct>("/api/customer/saved", {
        method: "POST",
        body: { code_hash: result.code_hash },
      });
      setSaved(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSaveError("Connectez-vous avec Google pour enregistrer ce produit.");
      } else {
        setSaveError(describeError(err));
      }
    } finally {
      setSaving(false);
    }
  }

  async function reportProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!result) return;
    setReportState("sending");
    setReportError(null);
    try {
      await apiRequest("/api/reports", {
        method: "POST",
        body: { code_hash: result.code_hash, message: reportMessage.trim() || undefined },
      });
      setReportState("sent");
      setReportMessage("");
    } catch (err) {
      setReportState("error");
      setReportError(describeError(err));
    }
  }

  function resetVerification() {
    setResult(null);
    setCodeInput("");
    setError(null);
    setSaved(false);
    setSaveError(null);
    setReportState("idle");
    setReportError(null);
  }

  const info = result ? RESULT_INFO[result.result] : null;

  return (
    <div className="min-h-screen overflow-x-hidden">
      <header className="sticky top-0 z-30 bg-paper/95 backdrop-blur">
        <div className="mx-auto max-w-[1100px] px-4 sm:px-8">
          <div className="flex items-baseline justify-between gap-2 pb-1.5 pt-2 font-mono text-[9px] uppercase tracking-[0.14em] text-soft sm:text-[10px]">
            <span>Carnet n° 01 — exemple</span>
            <span className="hidden sm:inline">Vérification publique</span>
            <span>Décembre 2026</span>
          </div>
          <div className="mast-rule flex items-center justify-between gap-2 py-2.5">
            <a href="/" aria-label="Accueil" className="inline-flex shrink-0 items-center">
              <BrandMark />
            </a>
            <div className="flex items-center gap-1 sm:gap-2">
              {me ? (
                <>
                  <div className="hidden text-right text-xs sm:block">
                    <p className="font-medium">{me.user.name ?? me.user.email}</p>
                    <p className="text-soft">Connecté</p>
                  </div>
                  <Button variant="ghost" className="whitespace-nowrap" onClick={onLogout}>
                    Se déconnecter
                  </Button>
                </>
              ) : (
                <MotionLink
                  href="/"
                  className="btn-ghost inline-flex min-h-10 items-center whitespace-nowrap border-2 border-transparent px-3 text-sm font-medium"
                >
                  Espace acteur
                </MotionLink>
              )}
              <ThemeToggle dark={dark} onToggle={onToggleTheme} />
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1100px] px-4 pb-10 pt-8 sm:px-8 sm:pt-10">
        <div className="grid gap-6 lg:grid-cols-[1fr_26rem] lg:items-end lg:gap-10">
          <div>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">
              Sans compte, sans inscription
            </p>
            <h1 className="mt-2 font-serif text-[2.2rem] font-semibold leading-[1.04] tracking-[-0.015em] sm:text-5xl">
              Vérifier l'authenticité d'un produit
            </h1>
            <p className="mt-3 max-w-[46ch] text-soft">
              Tapez le code écrit sous l'étiquette, ou scannez son QR code. Le registre public
              répond tout de suite, avec l'historique complet.
            </p>
          </div>

          <Card className="space-y-4 shadow-[6px_6px_0_rgba(31,28,24,0.12)]">
            <SectionTitle hint="Le QR code contient l'adresse de cette page avec le code. Le code est retiré de la barre d'adresse après la lecture.">
              Scanner un QR code
            </SectionTitle>
            <div className="flex flex-wrap items-center gap-2">
              {cameraState === "on" ? (
                <Button variant="secondary" onClick={() => void stopCamera()}>
                  Arrêter la caméra
                </Button>
              ) : (
                <Button loading={cameraState === "starting"} onClick={() => void startCamera()}>
                  Ouvrir la caméra
                </Button>
              )}
              <span className="text-xs text-soft" role="status">
                {cameraState === "on"
                  ? "Caméra active : placez le QR code dans le cadre."
                  : "La caméra n'est pas active."}
              </span>
            </div>
            {cameraError ? (
              <Notice tone="warning" role="alert">
                {cameraError}
              </Notice>
            ) : null}
            <div
              id={READER_ID}
              className="overflow-hidden border border-dashed border-ink/30 bg-ink/5"
            />

            <form className="space-y-2 border-t border-ink/20 pt-4" onSubmit={submitManual}>
              <Field label="Ou saisissez le code à la main" hint="26 caractères, espaces et tirets ignorés.">
                <Input
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="Ex. 51PB1X9SFP0WC2JEJBBHPQX3WG"
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  className="font-mono uppercase tracking-wider"
                />
              </Field>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="submit" loading={loading}>
                  Vérifier
                </Button>
                {result || codeInput ? (
                  <Button variant="secondary" onClick={resetVerification}>
                    Nouvelle vérification
                  </Button>
                ) : null}
              </div>
            </form>

            {loading ? (
              <div className="border-l-4 border-warn bg-warn/10 px-4 py-3">
                <Spinner label="Lecture du registre et de l'historique…" />
              </div>
            ) : null}
            {error ? <Notice tone="error">{error}</Notice> : null}
          </Card>
        </div>

        {result && info ? (
          <div className="mt-10 space-y-10">
            {/* Result: readable in one second — big round stamp + plain sentence */}
            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="grid gap-7 border-t-2 border-ink pt-8 md:grid-cols-[18rem_1fr] md:gap-10"
            >
              <div className="flex justify-center md:justify-start">
                <div
                  role="img"
                  aria-label={`Résultat : ${info.label}`}
                  className={`seal-stamp stamp-round h-60 w-60 sm:h-72 sm:w-72 ${SEAL_TONES[info.tone]}`}
                >
                  <span className="font-mono text-[10px] uppercase tracking-[0.24em]">
                    Registre · Traçabilité
                  </span>
                  <span aria-hidden="true" className="mt-1 font-serif text-3xl leading-none">
                    {info.symbol}
                  </span>
                  <span className="mt-1 px-4 font-serif text-[2rem] font-bold uppercase leading-[0.95]">
                    {info.label}
                  </span>
                  <span className="mt-2 h-0 w-28 border-t-2 border-current" aria-hidden="true" />
                  <span className="mt-2 font-mono text-[9px] uppercase tracking-[0.14em]">
                    {result.carton_id ? `Carton ${result.carton_id}` : "Hors registre"}
                  </span>
                </div>
              </div>

              <div>
                <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">
                  Ce que le registre répond
                </p>
                <h2 className="mt-2 font-serif text-[2rem] font-semibold leading-tight sm:text-4xl">
                  {info.label}
                </h2>
                <p className="mt-3 max-w-[52ch] text-[1.05rem] leading-relaxed">{info.detail}</p>
                {result.anti_copy_alert ? (
                  <div className="mt-4 max-w-[52ch]">
                    <Notice tone="error" role="alert">
                      Alerte anti-copie : ce code a été vérifié un nombre inhabituel de fois. La
                      coopérative est prévenue.
                    </Notice>
                  </div>
                ) : null}
                {result.result === "SOLD" && !result.anti_copy_alert ? (
                  <p className="mt-4 max-w-[50ch] border-l-2 border-accent pl-3 text-sm text-soft">
                    Un produit vendu ne devrait normalement plus être scanné comme neuf. Un code
                    peut être recopié : regardez le bouchon et l'étiquette, et signalez-le plus
                    bas en cas de doute.
                  </p>
                ) : null}

                <div className="mt-6 grid gap-0 sm:grid-cols-2">
                  <BusinessLine title="Coopérative d'origine" business={result.origin} />
                  <BusinessLine title="Détenteur actuel" business={result.holder} />
                </div>
                {result.code_hash ? (
                  <p className="mt-4 break-all font-mono text-[10.5px] text-soft">
                    Empreinte du code : {result.code_hash}
                  </p>
                ) : null}
              </div>
            </motion.section>

            <section className="grid gap-6 border-t-2 border-ink pt-8 lg:grid-cols-[16rem_1fr] lg:gap-10">
              <div>
                <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">
                  Historique complet
                </p>
                <h2 className="mt-2 font-serif text-3xl font-semibold leading-tight">
                  Ce que le registre a vu
                </h2>
                <p className="mt-2 text-sm text-soft">
                  Événements enregistrés on-chain pour ce carton et cette unité. Chaque ligne est
                  une transaction signée. Rien n'est supprimé.
                </p>
              </div>
              <HistoryTimeline history={result.history} />
            </section>

            {result.result !== "UNKNOWN" ? (
              <section className="border-t-2 border-ink pt-8">
                <SectionTitle hint="La connexion est optionnelle pour enregistrer un produit vérifié.">
                  Enregistrer ce produit
                </SectionTitle>
                <Card className="max-w-2xl space-y-3">
                  {me ? (
                    saved ? (
                      <Notice tone="success">Ce produit est enregistré dans votre espace client.</Notice>
                    ) : (
                      <Button loading={saving} onClick={saveProduct}>
                        Enregistrer ce produit
                      </Button>
                    )
                  ) : (
                    <>
                      <p className="max-w-[52ch] text-sm">
                        Connectez-vous (e-mail, mot de passe ou Google) pour retrouver ce produit
                        dans votre espace client. La vérification reste libre sans compte.
                      </p>
                      <GoogleSignInButton onLoggedIn={onLoggedIn} />
                    </>
                  )}
                  {saveError ? <Notice tone="error">{saveError}</Notice> : null}
                </Card>
              </section>
            ) : null}

            <section className="border-t-2 border-ink pt-8">
              <SectionTitle hint="Un visiteur peut signaler un produit suspect sans compte. Le signalement est transmis à la coopérative d'origine.">
                Signaler un produit suspect
              </SectionTitle>
              <Card className="max-w-2xl">
                {reportState === "sent" ? (
                  <Notice tone="success">
                    Signalement envoyé. Merci. La coopérative peut maintenant le voir dans son
                    tableau de bord.
                  </Notice>
                ) : (
                  <form className="space-y-3" onSubmit={reportProduct}>
                    <Field label="Message (optionnel)" hint="500 caractères maximum.">
                      <Textarea
                        value={reportMessage}
                        onChange={(e) => setReportMessage(e.target.value)}
                        maxLength={500}
                        placeholder="Ex. L'emballage semble recollé, code rayé…"
                      />
                    </Field>
                    {reportError ? <Notice tone="error">{reportError}</Notice> : null}
                    <Button type="submit" variant="danger" loading={reportState === "sending"}>
                      Signaler ce produit comme suspect
                    </Button>
                  </form>
                )}
              </Card>
            </section>
          </div>
        ) : null}

        <footer className="mt-12 border-t-2 border-ink pt-4 text-center font-mono text-[9.5px] leading-relaxed text-soft">
          Traçabilité — le carnet des coopératives · Vérification publique sans compte · Photo
          d'exemple : Catalin Dordea, CC BY-SA 4.0, Wikimedia Commons.
        </footer>
      </main>
    </div>
  );
}
