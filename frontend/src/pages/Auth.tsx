import { useEffect, useRef, useState } from "react";
import { apiRequest, describeError, setCsrfToken, type ActorView, type MeResponse } from "../api";
import { GOOGLE_CLIENT_ID, wandChainName } from "../config";
import { ROLE_LABEL } from "../chain";
import { Button, Card, Field, Input, Notice, Spinner, Tabs, cx } from "../ui";
import { friendlyWalletError } from "../wallet-ui";
import { ConnectWallet, useMetaMaskInstalled } from "../wallet-ui";
import { useConnection, useSignMessage } from "wagmi";

export function BrandMark() {
  return (
    <span className="inline-flex items-center gap-2">
      <img
        src="/logo.svg"
        alt=""
        aria-hidden="true"
        width={30}
        height={30}
        className="h-[30px] w-[30px] shrink-0 sm:h-[34px] sm:w-[34px]"
      />
      <span className="flex flex-col leading-none">
        <span className="font-serif text-[19px] font-semibold tracking-[-0.01em] sm:text-[22px]">
          Traçabilité
        </span>
        <span className="mt-1 hidden font-mono text-[8.5px] uppercase tracking-[0.16em] opacity-65 sm:block">
          Le carnet des coopératives
        </span>
      </span>
    </span>
  );
}

function useGoogleButton(
  buttonRef: React.RefObject<HTMLDivElement | null>,
  onCredential: (credential: string) => Promise<void> | void,
  onMissing: () => void,
  size: "medium" | "large",
  width: number,
) {
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    let cancelled = false;
    let attempts = 0;
    const boot = () => {
      if (cancelled) return;
      const google = window.google;
      if (!google?.accounts?.id) {
        if (attempts < 40) {
          attempts += 1;
          window.setTimeout(boot, 250);
        }
        return;
      }
      google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (response) => {
          if (!response.credential) {
            onMissing();
            return;
          }
          void onCredential(response.credential);
        },
      });
      if (buttonRef.current) {
        google.accounts.id.renderButton(buttonRef.current, {
          theme: "outline",
          size,
          shape: "pill",
          text: "signin_with",
          locale: "fr",
          width,
        });
      }
    };
    boot();
    return () => {
      cancelled = true;
    };
    // The callbacks are stable enough for the lifetime of the login page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, width]);
}

/** Google is a second, optional login option. Hidden when GOOGLE_CLIENT_ID is empty. */
export function GoogleSignInButton({
  onLoggedIn,
  onError,
}: {
  onLoggedIn: (me: MeResponse) => void;
  onError?: (message: string) => void;
}) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useGoogleButton(
    buttonRef,
    async (credential) => {
      setBusy(true);
      setError(null);
      try {
        const me = await apiRequest<MeResponse>("/api/auth/google", {
          method: "POST",
          body: { id_token: credential },
        });
        setCsrfToken(me.csrf_token);
        onLoggedIn(me);
      } catch (err) {
        const msg = describeError(err);
        setError(msg);
        onError?.(msg);
      } finally {
        setBusy(false);
      }
    },
    () => {
      const msg = "Google n'a pas renvoyé de jeton.";
      setError(msg);
      onError?.(msg);
    },
    "medium",
    240,
  );

  if (!GOOGLE_CLIENT_ID) return null;
  return (
    <div>
      <div ref={buttonRef} className="flex justify-center" />
      {busy ? <Spinner label="Connexion en cours…" /> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  );
}

const AUTH_TABS = [
  { value: "login", label: "Se connecter" },
  { value: "signup", label: "Créer un compte" },
];

export function LoginPage({
  onLoggedIn,
  onBack,
}: {
  onLoggedIn: (me: MeResponse) => void;
  onBack?: () => void;
}) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useGoogleButton(
    buttonRef,
    async (credential) => {
      setBusy(true);
      setError(null);
      try {
        const me = await apiRequest<MeResponse>("/api/auth/google", {
          method: "POST",
          body: { id_token: credential },
        });
        setCsrfToken(me.csrf_token);
        onLoggedIn(me);
      } catch (err) {
        setError(describeError(err));
      } finally {
        setBusy(false);
      }
    },
    () => setError("Google n'a pas renvoyé de jeton."),
    "large",
    280,
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === "signup") {
      if (name.trim().length === 0) {
        setError("Indiquez votre nom.");
        return;
      }
      if (password.length < 10) {
        setError("Le mot de passe doit contenir au moins 10 caractères.");
        return;
      }
    }
    if (!email.trim() || !password) {
      setError("Indiquez votre e-mail et votre mot de passe.");
      return;
    }
    setBusy(true);
    try {
      const me =
        mode === "login"
          ? await apiRequest<MeResponse>("/api/auth/login", {
              method: "POST",
              body: { email, password },
            })
          : await apiRequest<MeResponse>("/api/auth/signup", {
              method: "POST",
              body: { name, email, password },
            });
      setCsrfToken(me.csrf_token);
      onLoggedIn(me);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: string) {
    setMode(next === "signup" ? "signup" : "login");
    setError(null);
    setPassword("");
  }

  return (
    <main className="rise-in mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-5 p-5 sm:p-8">
      <a href="/" aria-label="Accueil" className="self-start">
        <BrandMark />
      </a>
      <div className="text-center">
        <p className="mb-2 font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">
          Espace acteur
        </p>
        <h1 className="font-serif text-3xl font-semibold sm:text-4xl">
          Traçabilité de la coopérative au client
        </h1>
        <p className="mt-3 text-sm opacity-75">
          Connectez-vous avec votre e-mail et votre mot de passe, ou créez un compte client.
        </p>
      </div>
      <Card className="space-y-4">
        <Tabs
          ariaLabel="Se connecter ou créer un compte"
          tabs={AUTH_TABS}
          active={mode}
          onChange={switchMode}
        />
        <form className="space-y-3" onSubmit={submit} noValidate>
          {mode === "signup" ? (
            <Field label="Nom" hint="Le nom affiché dans votre espace client.">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                maxLength={120}
                required
                placeholder="Ex. Salma Bennani"
              />
            </Field>
          ) : null}
          <Field label="E-mail">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
              placeholder="vous@example.com"
            />
          </Field>
          <Field
            label="Mot de passe"
            hint={mode === "signup" ? "10 caractères minimum." : undefined}
          >
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              minLength={mode === "signup" ? 10 : undefined}
              required
              placeholder="••••••••••"
            />
          </Field>
          {error ? <Notice tone="error">{error}</Notice> : null}
          <Button type="submit" loading={busy} className="w-full">
            {mode === "login" ? "Se connecter" : "Créer mon compte"}
          </Button>
          {mode === "signup" ? (
            <p className="text-xs opacity-70">
              Un nouveau compte est un compte client simple. Pour vendre, transporter ou gérer
              une coopérative, connectez-vous puis demandez un rôle d'acteur.
            </p>
          ) : null}
        </form>
        {GOOGLE_CLIENT_ID ? (
          <div className="space-y-3 border-t border-ink/15 pt-3">
            <p className="text-center text-xs uppercase tracking-[0.14em] opacity-60">
              ou avec Google
            </p>
            <div ref={buttonRef} className="flex justify-center" />
            <p className="text-center text-[11px] opacity-60">
              Un compte Google et un compte par mot de passe avec le même e-mail ne sont jamais
              fusionnés automatiquement.
            </p>
          </div>
        ) : null}
        {busy ? <Spinner label="Connexion en cours…" /> : null}
      </Card>
      <div className="flex flex-col items-center gap-2 text-center text-xs opacity-70">
        {onBack ? (
          <Button type="button" variant="ghost" onClick={onBack}>
            Retour à l'accueil
          </Button>
        ) : null}
        <p>Page publique de vérification : les visiteurs n'ont pas besoin de compte.</p>
      </div>
    </main>
  );
}

function StepProgress({ step }: { step: 1 | 2 }) {
  const steps = ["Activité", "Portefeuille"];
  return (
    <ol className="flex items-center gap-2 text-xs" aria-label={`Étape ${step} sur 2`}>
      {steps.map((label, index) => {
        const n = index + 1;
        const done = n < step;
        const active = n === step;
        return (
          <li key={label} className="flex items-center gap-2">
            <span
              aria-current={active ? "step" : undefined}
              className={cx(
                "inline-flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors duration-150",
                done
                  ? "border-ok bg-ok text-paper"
                  : active
                    ? "border-accent bg-accent/10"
                    : "border-current opacity-45",
              )}
            >
              {done ? "✓" : n}
            </span>
            <span className={active ? "font-medium" : "opacity-60"}>{label}</span>
            {n < 2 ? <span aria-hidden="true" className="h-px w-4 bg-current opacity-25" /> : null}
          </li>
        );
      })}
    </ol>
  );
}

const ROLE_CHOICES = [
  {
    value: "cooperative",
    label: "Coopérative",
    description: "Créer les fiches produits et les cartons, gérer les litiges.",
  },
  {
    value: "transporter",
    label: "Transporteur",
    description: "Confirmer l'enlèvement, ajouter les étapes et la livraison.",
  },
  {
    value: "seller",
    label: "Vendeur",
    description: "Commander, recevoir, ouvrir les cartons et vendre les unités.",
  },
] as const;

/**
 * Actor onboarding: business name and role first, then MetaMask connection and
 * signature of the one-time EIP-4361 message, then admin approval.
 */
export function OnboardingPage({
  me,
  onLinked,
  onApplied,
}: {
  me: MeResponse;
  onLinked: () => void;
  onApplied: () => void;
}) {
  const installed = useMetaMaskInstalled();
  const { address, status } = useConnection();
  const { signMessageAsync } = useSignMessage();
  const [role, setRole] = useState<(typeof ROLE_CHOICES)[number]["value"] | "">("");
  const [businessName, setBusinessName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [linkStep, setLinkStep] = useState<"idle" | "nonce" | "signing" | "verifying">("idle");
  const walletAddress = me.user.wallet_address;
  const linked = Boolean(walletAddress);
  const linking = linkStep !== "idle";

  async function linkWallet() {
    if (!address) return;
    setError(null);
    try {
      setLinkStep("nonce");
      const nonce = await apiRequest<{ address: string; message: string }>("/api/wallet/nonce", {
        method: "POST",
        body: { address },
      });
      setLinkStep("signing");
      let signature: string;
      try {
        signature = await signMessageAsync({ message: nonce.message });
      } catch (err: any) {
        throw new Error(friendlyWalletError(err));
      }
      setLinkStep("verifying");
      await apiRequest("/api/wallet/verify", {
        method: "POST",
        body: { address, signature },
      });
      onLinked();
    } catch (err) {
      setError(err instanceof Error ? err.message : describeError(err));
    } finally {
      setLinkStep("idle");
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!role) {
      setError("Choisissez votre rôle.");
      return;
    }
    if (businessName.trim().length === 0) {
      setError("Indiquez le nom de votre activité.");
      return;
    }
    if (!walletAddress) {
      setError("Liez d'abord votre portefeuille MetaMask.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiRequest<ActorView>("/api/onboarding", {
        method: "POST",
        body: { role, business_name: businessName },
      });
      onApplied();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="rise-in mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-5 p-5 sm:p-8">
      <div>
        <a href="/" aria-label="Accueil" className="mb-4 inline-flex">
          <BrandMark />
        </a>
        <StepProgress step={linked ? 2 : 1} />
        <h1 className="mt-2 font-serif text-3xl font-semibold">
          S'identifier comme coopérative, transporteur ou vendeur
        </h1>
        <p className="mt-2 text-sm opacity-75">
          Indiquez votre activité, connectez MetaMask et signez le message à usage unique. Votre
          dossier reste en attente jusqu'à l'approbation de l'administrateur.
        </p>
      </div>
      <Card>
        <form className="space-y-4" onSubmit={submit}>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Votre rôle</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {ROLE_CHOICES.map((choice) => (
                <label
                  key={choice.value}
                  className={`cursor-pointer rounded-xl border p-3 text-sm transition ${
                    role === choice.value
                      ? "border-accent bg-accent/10 shadow-[0_10px_20px_-16px_var(--accent)]"
                      : "border-ink/20 hover:border-ink/40"
                  }`}
                >
                  <input
                    type="radio"
                    name="role"
                    value={choice.value}
                    checked={role === choice.value}
                    onChange={() => setRole(choice.value)}
                    className="sr-only"
                  />
                  <span className="block font-semibold">{choice.label}</span>
                  <span className="mt-1 block text-xs opacity-70">{choice.description}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Nom de l'activité" hint="1 à 120 caractères.">
            <Input
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              maxLength={120}
              required
              placeholder="Ex. Coopérative Atlas"
            />
          </Field>

          <div className="space-y-3 border-t border-ink/15 pt-4">
            <p className="text-sm font-medium">Portefeuille MetaMask</p>
            {linked ? (
              <Notice tone="success">
                Portefeuille lié :{" "}
                <span className="break-all font-mono text-xs">{walletAddress}</span>
              </Notice>
            ) : (
              <>
                <ConnectWallet />
                {installed ? (
                  <div className="space-y-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={linkWallet}
                      loading={linking}
                      disabled={status !== "connected" || !address}
                    >
                      {linkStep === "nonce"
                        ? "Préparation du message…"
                        : linkStep === "signing"
                          ? "Signature en attente…"
                          : linkStep === "verifying"
                            ? "Vérification…"
                            : "Signer et lier mon portefeuille"}
                    </Button>
                    <p className="text-xs opacity-70">
                      Réseau attendu : {wandChainName()}. Le portefeuille ne peut être lié qu'une
                      seule fois.
                    </p>
                  </div>
                ) : null}
              </>
            )}
          </div>

          {error ? <Notice tone="error">{error}</Notice> : null}
          <Button type="submit" loading={busy} disabled={!linked || linking}>
            Envoyer ma demande
          </Button>
          <p className="text-xs opacity-70">
            L'administrateur approuve votre dossier en envoyant la transaction de rôle depuis son
            propre portefeuille.
          </p>
        </form>
      </Card>
    </main>
  );
}

export function StatusPage({
  me,
  onRefresh,
  onLogout,
}: {
  me: MeResponse;
  onRefresh: () => void;
  onLogout: () => void;
}) {
  const actor = me.actor;
  if (!actor) return null;
  const pending = actor.status === "pending";
  const rejected = actor.status === "rejected";
  const suspended = actor.status === "suspended";

  return (
    <main className="rise-in mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-5 p-5 sm:p-8">
      <div>
        <a href="/" aria-label="Accueil" className="mb-4 inline-flex">
          <BrandMark />
        </a>
        <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">
          Statut du dossier
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold">{actor.business_name}</h1>
      </div>
      <Card className="space-y-4">
        {pending ? (
          <Notice tone="info">
            Votre dossier est en attente d'approbation par l'administrateur. Vous recevrez un
            identifiant public après validation de sa transaction on-chain.
          </Notice>
        ) : null}
        {rejected ? (
          <Notice tone="error">
            Votre dossier a été refusé.
            {actor.reject_reason ? ` Motif : ${actor.reject_reason}` : ""}
          </Notice>
        ) : null}
        {suspended ? (
          <Notice tone="warning">
            Votre compte est suspendu. L'administrateur peut le réactiver avec le même rôle
            après avoir envoyé la transaction on-chain.
          </Notice>
        ) : null}
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="opacity-60">Rôle</dt>
            <dd className="font-medium">{ROLE_LABEL[actor.role] ?? actor.role}</dd>
          </div>
          <div>
            <dt className="opacity-60">Statut</dt>
            <dd className="font-medium">
              {
                {
                  pending: "En attente",
                  approved: "Approuvé",
                  rejected: "Refusé",
                  suspended: "Suspendu",
                }[actor.status] ?? actor.status
              }
            </dd>
          </div>
          <div>
            <dt className="opacity-60">Identifiant public</dt>
            <dd className="font-medium">{actor.public_id ?? "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="opacity-60">Portefeuille</dt>
            <dd className="break-all font-mono text-xs">{actor.wallet_address}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={onRefresh}>
            Actualiser mon statut
          </Button>
          <Button variant="ghost" onClick={onLogout}>
            Se déconnecter
          </Button>
        </div>
      </Card>
    </main>
  );
}
