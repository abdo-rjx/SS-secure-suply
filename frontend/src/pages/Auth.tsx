import { useEffect, useRef, useState } from "react";
import { apiRequest, describeError, setCsrfToken, type ActorView, type MeResponse } from "../api";
import { GOOGLE_CLIENT_ID, wandChainName } from "../config";
import { ROLE_LABEL } from "../chain";
import { Button, Card, Field, Input, Notice, Spinner, cx } from "../ui";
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
        callback: async (response) => {
          if (!response.credential) {
            const msg = "Google n'a pas renvoyé de jeton.";
            setError(msg);
            onError?.(msg);
            return;
          }
          setBusy(true);
          setError(null);
          try {
            const me = await apiRequest<MeResponse>("/api/auth/google", {
              method: "POST",
              body: { id_token: response.credential },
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
      });
      if (buttonRef.current) {
        google.accounts.id.renderButton(buttonRef.current, {
          theme: "outline",
          size: "medium",
          shape: "pill",
          text: "signin_with",
          locale: "fr",
          width: 240,
        });
      }
    };
    boot();
    return () => {
      cancelled = true;
    };
  }, [onLoggedIn, onError]);

  return (
    <div>
      {!GOOGLE_CLIENT_ID ? (
        <Notice tone="warning">
          La connexion Google n'est pas configurée (VITE_GOOGLE_CLIENT_ID).
        </Notice>
      ) : (
        <div ref={buttonRef} className="flex justify-center" />
      )}
      {busy ? <Spinner label="Connexion en cours…" /> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  );
}

export function LoginPage({
  onLoggedIn,
  onBack,
}: {
  onLoggedIn: (me: MeResponse) => void;
  onBack?: () => void;
}) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
        callback: async (response) => {
          if (!response.credential) {
            setError("Google n'a pas renvoyé de jeton.");
            return;
          }
          setBusy(true);
          setError(null);
          try {
            const me = await apiRequest<MeResponse>("/api/auth/google", {
              method: "POST",
              body: { id_token: response.credential },
            });
            setCsrfToken(me.csrf_token);
            onLoggedIn(me);
          } catch (err) {
            setError(describeError(err));
          } finally {
            setBusy(false);
          }
        },
      });
      if (buttonRef.current) {
        google.accounts.id.renderButton(buttonRef.current, {
          theme: "outline",
          size: "large",
          shape: "pill",
          text: "signin_with",
          locale: "fr",
          width: 280,
        });
      }
    };
    boot();
    return () => {
      cancelled = true;
    };
  }, [onLoggedIn]);

  return (
    <main className="rise-in mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-5 p-5 sm:p-8">
      <a href="/" aria-label="Accueil" className="self-start"><BrandMark /></a>
      <div className="text-center">
        <p className="mb-2 font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">Espace acteur</p>
        <h1 className="font-serif text-3xl font-semibold sm:text-4xl">
          Traçabilité de la coopérative au client
        </h1>
        <p className="mt-3 text-sm opacity-75">
          Connectez-vous avec Google pour gérer vos produits, cartons et commandes.
        </p>
      </div>
      <Card className="space-y-4">
        {!GOOGLE_CLIENT_ID ? (
          <Notice tone="warning">
            VITE_GOOGLE_CLIENT_ID n'est pas configuré. Ajoutez-le dans le fichier .env du
            frontend pour activer la connexion Google.
          </Notice>
        ) : (
          <div ref={buttonRef} className="flex justify-center" />
        )}
        {busy ? <Spinner label="Connexion en cours…" /> : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
      </Card>
      <div className="flex flex-col items-center gap-2 text-center text-xs opacity-70">
        {onBack ? (
          <button type="button" onClick={onBack} className="underline">
            Retour à l'accueil
          </button>
        ) : null}
        <p>Page publique de vérification : les visiteurs n'ont pas besoin de compte.</p>
      </div>
    </main>
  );
}

function StepProgress({ step }: { step: 1 | 2 }) {
  const steps = ["Portefeuille", "Rôle et activité"];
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

export function WalletLinkPage({
  me,
  onLinked,
}: {
  me: MeResponse;
  onLinked: () => void;
}) {
  const installed = useMetaMaskInstalled();
  const { address, status } = useConnection();
  const { signMessageAsync } = useSignMessage();
  const [step, setStep] = useState<"idle" | "nonce" | "signing" | "verifying">("idle");
  const [error, setError] = useState<string | null>(null);

  const busy = step !== "idle";

  async function link() {
    if (!address) return;
    setError(null);
    try {
      setStep("nonce");
      const nonce = await apiRequest<{ address: string; message: string }>("/api/wallet/nonce", {
        method: "POST",
        body: { address },
      });
      setStep("signing");
      let signature: string;
      try {
        signature = await signMessageAsync({ message: nonce.message });
      } catch (err: any) {
        throw new Error(friendlyWalletError(err));
      }
      setStep("verifying");
      await apiRequest("/api/wallet/verify", {
        method: "POST",
        body: { address, signature },
      });
      onLinked();
    } catch (err) {
      setError(err instanceof Error ? err.message : describeError(err));
    } finally {
      setStep("idle");
    }
  }

  return (
    <main className="rise-in mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-5 p-5 sm:p-8">
      <div>
        <a href="/" aria-label="Accueil" className="mb-4 inline-flex"><BrandMark /></a>
        <StepProgress step={1} />
        <h1 className="mt-2 font-serif text-3xl font-semibold">Lier votre portefeuille</h1>
        <p className="mt-2 text-sm opacity-75">
          Bonjour {me.user.name ?? me.user.email}. Connectez MetaMask, puis signez le message
          à usage unique pour lier ce portefeuille à votre compte.
        </p>
      </div>
      <Card className="space-y-4">
        <ConnectWallet />
        {!installed ? null : (
          <div className="space-y-2">
            <Button onClick={link} loading={busy} disabled={status !== "connected" || !address}>
              {step === "nonce"
                ? "Préparation du message…"
                : step === "signing"
                  ? "Signature en attente…"
                  : step === "verifying"
                    ? "Vérification…"
                    : "Signer et lier mon portefeuille"}
            </Button>
            <p className="text-xs opacity-70">
              Réseau attendu : {wandChainName()}. Le portefeuille ne peut être lié qu'une seule
              fois.
            </p>
          </div>
        )}
        {error ? <Notice tone="error">{error}</Notice> : null}
      </Card>
    </main>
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

export function OnboardingPage({
  me,
  onApplied,
}: {
  me: MeResponse;
  onApplied: () => void;
}) {
  const [role, setRole] = useState<(typeof ROLE_CHOICES)[number]["value"] | "">("");
  const [businessName, setBusinessName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!role) {
      setError("Choisissez votre rôle.");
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
        <a href="/" aria-label="Accueil" className="mb-4 inline-flex"><BrandMark /></a>
        <StepProgress step={2} />
        <h1 className="mt-2 font-serif text-3xl font-semibold">S'identifier comme</h1>
        <p className="mt-2 text-sm opacity-75">
          Portefeuille lié : <span className="font-mono text-xs">{me.user.wallet_address}</span>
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
                  className={`cursor-pointer  border p-3 text-sm transition ${
                    role === choice.value
                      ? "border-accent bg-accent/10"
                      : "border-ink/20 "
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
          {error ? <Notice tone="error">{error}</Notice> : null}
          <Button type="submit" loading={busy}>
            Envoyer ma demande
          </Button>
          <p className="text-xs opacity-70">
            Votre dossier reste en attente jusqu'à l'approbation de l'administrateur. Il devra
            envoyer la transaction de rôle depuis son propre portefeuille.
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
        <a href="/" aria-label="Accueil" className="mb-4 inline-flex"><BrandMark /></a>
        <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">Statut du dossier</p>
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
              {{ pending: "En attente", approved: "Approuvé", rejected: "Refusé", suspended: "Suspendu" }[actor.status] ?? actor.status}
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
