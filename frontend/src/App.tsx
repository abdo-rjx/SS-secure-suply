
import { lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from "react";
import { apiRequest, describeError, setCsrfToken, type MeResponse } from "./api";
import { ROLE_LABEL } from "./chain";
import { AdminDashboard } from "./pages/AdminDashboard";
import { BrandMark, LoginPage, OnboardingPage, StatusPage } from "./pages/Auth";
import { CooperativeDashboard } from "./pages/CooperativeDashboard";
import { CustomerSpace } from "./pages/CustomerSpace";
import { SellerDashboard } from "./pages/SellerDashboard";
import { TransporterDashboard } from "./pages/TransporterDashboard";

// Lazy-load the landing page and the public verifier to keep the first load light.
const Landing = lazy(() => import("./pages/Landing").then((m) => ({ default: m.Landing })));
const VerificationPage = lazy(() =>
  import("./pages/VerificationPage").then((m) => ({ default: m.VerificationPage })),
);
// DEMO MODE only: loaded when VITE_DEMO_MODE === "true"; absent from production builds.
const demoMode = import.meta.env.VITE_DEMO_MODE === "true";
const DemoChrome = demoMode
  ? lazy(() => import("./demo/DemoPanel").then((m) => ({ default: m.DemoChrome })))
  : null;

import { PageFade, ScrollProgress } from "./components/Motion";
import { Button, Notice, Spinner } from "./ui";
import { ThemeToggle } from "./wallet-ui";
import { useDisconnect } from "wagmi";

function Shell({
  me,
  dark,
  onToggleTheme,
  onLogout,
  children,
}: {
  me: MeResponse;
  dark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const roleText = me.is_admin
    ? "Administrateur"
    : me.actor
      ? `${ROLE_LABEL[me.actor.role]}${me.actor.public_id ? ` · ${me.actor.public_id}` : ""}`
      : "Compte sans dossier";
  return (
    <div className="min-h-screen overflow-x-hidden">
      <header className="sticky top-0 z-30 bg-paper/95 backdrop-blur">
        <div className="mx-auto max-w-[1220px] px-4 sm:px-8">
          <div className="flex items-baseline justify-between gap-2 pb-1.5 pt-2 font-mono text-[9px] uppercase tracking-[0.14em] text-soft">
            <span>Le carnet des coopératives</span>
            <span className="hidden sm:inline">Registre de traçabilité</span>
          </div>
          <div className="mast-rule flex items-center justify-between gap-2 py-2.5">
            <div className="flex min-w-0 shrink-0 items-center gap-3">
              <BrandMark />
            </div>
            <div className="flex items-center gap-0.5 sm:gap-2">
              <div className="hidden text-right text-xs sm:block">
                <p className="font-medium">
                  {me.is_admin ? me.user.email : me.actor?.business_name ?? me.user.name ?? me.user.email}
                </p>
                <p className="text-soft">{roleText}</p>
              </div>
              <ThemeToggle dark={dark} onToggle={onToggleTheme} />
              <Button variant="ghost" className="whitespace-nowrap" onClick={onLogout}>
                Se déconnecter
              </Button>
            </div>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1220px] px-4 py-6 sm:px-8 sm:py-8">{children}</main>
    </div>
  );
}

export default function App() {
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [onboardingFlow, setOnboardingFlow] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [dark, setDark] = useState(() => {
    if (typeof window === "undefined") return false;
    const stored = window.localStorage.getItem("theme");
    if (stored === "dark") return true;
    if (stored === "light") return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const { disconnect } = useDisconnect();

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    window.localStorage.setItem("theme", dark ? "dark" : "light");
  }, [dark]);

  const loadMe = useCallback(async () => {
    try {
      const res = await apiRequest<MeResponse>("/api/auth/me");
      setCsrfToken(res.csrf_token);
      setMe(res);
      setBootError(null);
    } catch (err: any) {
      if (err?.status === 401) {
        setCsrfToken(null);
        setMe(null);
        setBootError(null);
      } else {
        setBootError(describeError(err));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const handleLoggedIn = useCallback((next: MeResponse) => {
    setCsrfToken(next.csrf_token);
    setOnboardingFlow(false);
    setShowLogin(false);
    setMe(next);
  }, []);

  async function logout() {
    try {
      await apiRequest("/api/auth/logout", { method: "POST", body: {} });
    } catch {
      // The session may already be gone.
    }
    try {
      disconnect();
    } catch {
      // Ignore disconnected wallet errors.
    }
    setCsrfToken(null);
    setOnboardingFlow(false);
    setShowLogin(false);
    setMe(null);
  }

  const toggleTheme = () => setDark((v) => !v);

  // Demo mode adds a banner and the "Démo" panel around every page (never in production).
  // The page key gives each page change a short fade and lift.
  const withDemo = (content: ReactNode, pageKey: string) => (
    <>
      <ScrollProgress />
      {DemoChrome ? (
        <Suspense fallback={null}>
          <DemoChrome onLoggedIn={handleLoggedIn} />
        </Suspense>
      ) : null}
      <PageFade key={pageKey}>{content}</PageFade>
    </>
  );

  if (loading) {
    return withDemo(
      <main className="flex min-h-screen items-center justify-center p-5">
        <Spinner label="Chargement de la session…" />
      </main>,
      "loading",
    );
  }

  if (bootError && !me) {
    return withDemo(
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 p-5">
        <Notice tone="error">{bootError}</Notice>
        <Button onClick={() => { setLoading(true); loadMe(); }}>Réessayer</Button>
      </main>,
      "boot-error",
    );
  }

  const isVerifier = /^\/verifier\/?$/.test(window.location.pathname);
  if (isVerifier) {
    return withDemo(
      <Suspense
        fallback={
          <main className="flex min-h-screen items-center justify-center p-5">
            <Spinner label="Chargement de la vérification…" />
          </main>
        }
      >
        <VerificationPage
          me={me}
          dark={dark}
          onToggleTheme={toggleTheme}
          onLoggedIn={handleLoggedIn}
          onLogout={logout}
        />
      </Suspense>,
      "verifier",
    );
  }

  if (!me) {
    if (showLogin) {
      return withDemo(
        <LoginPage onLoggedIn={handleLoggedIn} onBack={() => setShowLogin(false)} />,
        "login",
      );
    }
    return withDemo(
      <Suspense
        fallback={
          <main className="flex min-h-screen items-center justify-center p-5">
            <Spinner label="Chargement…" />
          </main>
        }
      >
        <Landing dark={dark} onToggleTheme={toggleTheme} onLogin={() => setShowLogin(true)} />
      </Suspense>,
      "landing",
    );
  }

  if (me.is_admin) {
    return withDemo(
      <Shell me={me} dark={dark} onToggleTheme={toggleTheme} onLogout={logout}>
        <AdminDashboard me={me} />
      </Shell>,
      "admin",
    );
  }

  if (!me.actor) {
    // A signed-in Google user can use the customer space without onboarding.
    if (!onboardingFlow) {
      return withDemo(
        <Shell me={me} dark={dark} onToggleTheme={toggleTheme} onLogout={logout}>
          <CustomerSpace me={me} onStartOnboarding={() => setOnboardingFlow(true)} />
        </Shell>,
        "customer",
      );
    }
    return withDemo(
      <OnboardingPage
        me={me}
        onLinked={loadMe}
        onApplied={() => {
          setOnboardingFlow(false);
          loadMe();
        }}
      />,
      "onboarding",
    );
  }

  if (me.actor.status !== "approved") {
    return withDemo(<StatusPage me={me} onRefresh={loadMe} onLogout={logout} />, "status");
  }

  let dashboard: React.ReactNode = null;
  if (me.actor.role === "cooperative") dashboard = <CooperativeDashboard me={me} />;
  else if (me.actor.role === "transporter") dashboard = <TransporterDashboard me={me} />;
  else dashboard = <SellerDashboard me={me} />;

  return withDemo(
    <Shell me={me} dark={dark} onToggleTheme={toggleTheme} onLogout={logout}>
      {dashboard}
    </Shell>,
    `dashboard-${me.actor.role}`,
  );
}
