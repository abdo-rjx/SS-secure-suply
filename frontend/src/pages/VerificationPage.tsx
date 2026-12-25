import { useCallback, useEffect, useRef, useState } from "react";
import type { Html5Qrcode } from "html5-qrcode";
import { motion, useReducedMotion } from "motion/react";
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
  success: "border-[#2FA36B] text-[#1c6b45] dark:text-[#7fe0ac]",
  warning: "border-[#D9A441] text-[#7a5a13] dark:text-[#f0c97a]",
  danger: "border-[#D9534F] text-[#a1322e] dark:text-[#ff9b98]",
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
    <div className="rounded-xl border border-[#0B1F1A]/10 p-3 text-sm dark:border-[#F2E9D8]/10">
      <p className="text-xs uppercase tracking-wider opacity-60">{title}</p>
      <p className="font-medium">
        {business.business_name}
        {business.public_id ? ` · ${business.public_id}` : ""}
      </p>
      <p className="text-xs opacity-70">
        {ROLE_LABEL[business.role] ?? business.role} · {shortHex(business.wallet_address, 6)}
      </p>
    </div>
  );
}

function HistoryTimeline({ history }: { history: HistoryEntry[] }) {
  const reduce = useReducedMotion();
  if (history.length === 0) {
    return <EmptyState>Aucun événement enregistré pour ce carton pour le moment.</EmptyState>;
  }
  return (
    <ol className="relative ml-2 space-y-4 border-l-2 border-[#D9A441]/50 pl-5">
      {history.map((entry, index) => (
        <motion.li
          key={`${entry.tx_hash}-${entry.log_index}-${index}`}
          className="relative"
          initial={reduce ? false : { opacity: 0, y: 10 }}
          whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        >
          <span
            aria-hidden="true"
            className="absolute -left-[1.72rem] top-1 h-3 w-3 rounded-full border-2 border-[#D9A441] bg-[#F2E9D8] dark:bg-[#0B1F1A]"
          />
          <p className="text-sm font-medium">
            {HISTORY_LABELS[entry.action] ?? entry.action}
          </p>
          <p className="text-xs opacity-70">
            {formatDate(new Date(entry.timestamp * 1000).toISOString())} · bloc {entry.block_number} ·{" "}
            {shortHex(entry.actor, 5)}
          </p>
          <p className="break-all font-mono text-[10px] opacity-55">{entry.tx_hash}</p>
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
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-[#0B1F1A]/10 bg-[#F2E9D8]/90 backdrop-blur dark:border-[#F2E9D8]/10 dark:bg-[#0B1F1A]/90">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-4 py-3">
          <a href="/" aria-label="Accueil" className="inline-flex shrink-0 items-center">
            <BrandMark />
          </a>
          <div className="flex items-center gap-1 sm:gap-2">
            {me ? (
              <>
                <div className="hidden text-right text-xs sm:block">
                  <p className="font-medium">{me.user.name ?? me.user.email}</p>
                  <p className="opacity-65">Connecté</p>
                </div>
                <Button variant="ghost" className="whitespace-nowrap" onClick={onLogout}>
                  Se déconnecter
                </Button>
              </>
            ) : (
              <a
                href="/"
                className="inline-flex min-h-10 items-center whitespace-nowrap rounded-xl px-4 py-2 text-sm font-medium hover:bg-[#0B1F1A]/5 dark:hover:bg-[#F2E9D8]/10"
              >
                Espace acteur
              </a>
            )}
            <ThemeToggle dark={dark} onToggle={onToggleTheme} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6">
        <div>
          <p className="text-sm uppercase tracking-[0.2em] opacity-60">Vérification publique</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold sm:text-4xl">
            Vérifier l'authenticité d'un produit
          </h1>
          <p className="mt-2 text-sm opacity-75">
            Aucune connexion n'est nécessaire. Scannez le QR code de l'unité ou saisissez le code
            écrit sur l'étiquette.
          </p>
        </div>

        <Card className="space-y-4">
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
            <span className="text-xs opacity-70" role="status">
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
            className="overflow-hidden rounded-xl border border-dashed border-[#0B1F1A]/20 bg-black/5 dark:border-[#F2E9D8]/20 dark:bg-white/5"
          />

          <form className="space-y-2 border-t border-[#0B1F1A]/10 pt-4 dark:border-[#F2E9D8]/10" onSubmit={submitManual}>
            <Field label="Ou saisissez le code à la main" hint="26 caractères, espaces et tirets ignorés.">
              <Input
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="Ex. 51PB1X9SFP0WC2JEJBBHPQX3WG"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                className="font-mono tracking-wider"
              />
            </Field>
            <div className="flex flex-wrap gap-2">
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
            <div className="flex items-center gap-3 rounded-xl border border-[#D9A441]/40 bg-[#D9A441]/10 px-4 py-4">
              <Spinner label="Lecture du registre et de l'historique…" />
            </div>
          ) : null}
          {error ? <Notice tone="error">{error}</Notice> : null}
        </Card>

        {result && info ? (
          <div className="space-y-6">
            <Card className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
              <div
                role="img"
                aria-label={`Résultat : ${info.label}`}
                className={`seal-stamp relative flex h-36 w-36 shrink-0 flex-col items-center justify-center rounded-full border-4 shadow-[0_0_0_6px_currentColor]/10 ${SEAL_TONES[info.tone]}`}
              >
                <span aria-hidden="true" className="text-4xl font-bold leading-none">
                  {info.symbol}
                </span>
                <span className="mt-1 px-2 text-center font-serif text-sm font-semibold uppercase leading-tight tracking-wide">
                  {info.label}
                </span>
              </div>
              <div className="space-y-2">
                <h2 className="font-serif text-2xl font-semibold">{info.label}</h2>
                <p className="text-sm opacity-80">{info.detail}</p>
                {result.anti_copy_alert ? (
                  <Notice tone="error" role="alert">
                    Alerte anti-copie : ce code a été vérifié un nombre inhabituel de fois. La
                    coopérative est prévenue.
                  </Notice>
                ) : null}
                {result.result === "SOLD" && !result.anti_copy_alert ? (
                  <Notice tone="warning">
                    Un produit vendu ne devrait normalement plus être scanné comme neuf.
                  </Notice>
                ) : null}
                <dl className="grid gap-1 text-xs opacity-75 sm:grid-cols-2">
                  {result.carton_id ? (
                    <div>
                      <dt className="inline opacity-60">Carton : </dt>
                      <dd className="inline">#{result.carton_id}</dd>
                    </div>
                  ) : null}
                  {result.code_hash ? (
                    <div className="sm:col-span-2">
                      <dt className="inline opacity-60">Hash du code : </dt>
                      <dd className="inline break-all font-mono">{result.code_hash}</dd>
                    </div>
                  ) : null}
                </dl>
              </div>
            </Card>

            {result.origin || result.holder ? (
              <section>
                <SectionTitle>Origine et détenteur actuel</SectionTitle>
                <div className="grid gap-3 sm:grid-cols-2">
                  <BusinessLine title="Coopérative d'origine" business={result.origin} />
                  <BusinessLine title="Détenteur actuel" business={result.holder} />
                </div>
              </section>
            ) : null}

            <section>
              <SectionTitle hint="Événements enregistrés on-chain pour ce carton et cette unité.">
                Historique complet
              </SectionTitle>
              <Card>
                <HistoryTimeline history={result.history} />
              </Card>
            </section>

            {result.result !== "UNKNOWN" ? (
              <section>
                <SectionTitle hint="La connexion Google est optionnelle pour signaler un produit.">
                  Enregistrer ce produit
                </SectionTitle>
                <Card className="space-y-3">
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
                      <p className="text-sm opacity-80">
                        Connectez-vous avec Google pour retrouver ce produit dans votre espace
                        client. La vérification reste libre sans compte.
                      </p>
                      <GoogleSignInButton onLoggedIn={onLoggedIn} />
                    </>
                  )}
                  {saveError ? <Notice tone="error">{saveError}</Notice> : null}
                </Card>
              </section>
            ) : null}

            <section>
              <SectionTitle hint="Un visiteur peut signaler un produit suspect sans compte. Le signalement est transmis à la coopérative d'origine.">
                Signaler un produit suspect
              </SectionTitle>
              <Card>
                {reportState === "sent" ? (
                  <div className="space-y-3">
                    <Notice tone="success">
                      Signalement envoyé. Merci. La coopérative peut maintenant le voir dans son
                      tableau de bord.
                    </Notice>
                  </div>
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

        <p className="text-center text-xs opacity-60">
          Traçabilité de la coopérative au client · Vérification publique sans compte
        </p>
      </main>
    </div>
  );
}
