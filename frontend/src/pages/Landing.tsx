import { useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion, useScroll } from "motion/react";
import { usePublicClient } from "wagmi";
import Lenis from "lenis";
import { traceabilityAbi } from "../abi";
import { apiRequest, type PublicActor } from "../api";
import { CONTRACT_ADDRESS } from "../config";
import { BrandMark } from "./Auth";
import { ThemeToggle } from "../wallet-ui";
import { Reveal } from "../components/Reveal";
import { Skeleton } from "../ui";

/* ------------------------------------------------------------------ */
/* Hero carton: own simple SVG, floats gently (transform only).        */
/* ------------------------------------------------------------------ */
function CartonArt() {
  const reduce = useReducedMotion();
  return (
    <div className="relative mx-auto w-full max-w-xs sm:max-w-sm" aria-hidden="true">
      <svg
        viewBox="0 0 260 220"
        role="img"
        aria-label="Carton de produits tracé"
        className={reduce ? "w-full" : "carton-float w-full"}
      >
        <ellipse cx="130" cy="196" rx="78" ry="10" fill="#0B1F1A" opacity="0.12" />
        {/* left face */}
        <polygon points="130,40 40,82 40,160 130,200" fill="#c98a2f" />
        {/* right face */}
        <polygon points="130,40 220,82 220,160 130,200" fill="#D9A441" />
        {/* top face */}
        <polygon points="130,40 40,82 130,124 220,82" fill="#e8c075" />
        {/* tape */}
        <polygon points="85,61 130,82 130,110 85,88" fill="#F2E9D8" opacity="0.85" />
        <polygon points="130,40 130,124 138,120 138,44" fill="#F2E9D8" opacity="0.45" />
        <polygon points="130,20 130,40 138,44 138,24" fill="#F2E9D8" opacity="0.6" />
        {/* seal */}
        <circle cx="182" cy="140" r="22" fill="#2FA36B" />
        <path
          d="M172 140 l7 7 l14 -15"
          fill="none"
          stroke="#F2E9D8"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* QR label */}
        <rect x="64" y="122" width="38" height="38" rx="4" fill="#F2E9D8" opacity="0.92" />
        <g fill="#0B1F1A">
          <rect x="70" y="128" width="9" height="9" />
          <rect x="87" y="128" width="9" height="9" />
          <rect x="70" y="145" width="9" height="9" />
          <rect x="84" y="142" width="5" height="5" />
          <rect x="92" y="150" width="5" height="5" />
        </g>
      </svg>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Animated counter from real data only.                              */
/* ------------------------------------------------------------------ */
function useCountUp(target: number | null, active: boolean): number | null {
  const reduce = useReducedMotion();
  const [value, setValue] = useState<number | null>(target);
  useEffect(() => {
    if (target === null) {
      setValue(null);
      return;
    }
    if (reduce || !active) {
      setValue(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const duration = 700;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, active, reduce]);
  return value;
}

function CounterCard({
  label,
  target,
  hint,
  active,
}: {
  label: string;
  target: number | null;
  hint: string;
  active: boolean;
}) {
  const value = useCountUp(target, active);
  return (
    <div className="rounded-2xl border border-[#0B1F1A]/10 bg-white/70 p-4 dark:border-[#F2E9D8]/10 dark:bg-white/5">
      <p className="text-xs uppercase tracking-wider opacity-60">{label}</p>
      <p className="mt-1 font-serif text-3xl font-semibold tabular-nums">
        {value === null ? "—" : value.toLocaleString("fr-FR")}
      </p>
      <p className="mt-1 text-xs opacity-65">{hint}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Scroll journey stops.                                              */
/* ------------------------------------------------------------------ */
const STOPS = [
  {
    key: "cooperative",
    title: "Coopérative",
    text: "Crée la fiche produit, génère les codes secrets et scelle le carton. Seuls les hashes des codes vont on-chain.",
    icon: "M4 20V9l8-5 8 5v11M9 20v-6h6v6",
  },
  {
    key: "transporter",
    title: "Transporteur",
    text: "Confirme l'enlèvement, ajoute chaque étape logistique et la livraison. Tout est signé dans son MetaMask.",
    icon: "M3 16V7h11v9M14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  },
  {
    key: "seller",
    title: "Vendeur",
    text: "Confirme la réception, ouvre le carton et vend les unités. Chaque unité vendue reste traçable.",
    icon: "M4 7h16l-1.5 12h-13L4 7ZM8 7a4 4 0 0 1 8 0",
  },
  {
    key: "customer",
    title: "Client",
    text: "Scanne le QR code ou saisit le code. Le statut et l'historique complet s'affichent sans compte.",
    icon: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  },
];

function Journey() {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 0.75", "end 0.55"],
  });

  return (
    <div ref={ref} className="space-y-6">
      <div className="grid gap-6 md:grid-cols-[220px_1fr] md:gap-8">
        <div className="hidden md:block">
          <svg
            viewBox="0 0 200 620"
            aria-hidden="true"
            className="sticky top-28 h-[560px] w-full"
            fill="none"
          >
            <path
              d="M100 30 C 30 140, 170 210, 100 320 C 40 420, 160 470, 100 590"
              stroke="#D9A441"
              strokeOpacity="0.25"
              strokeWidth="3"
              strokeLinecap="round"
            />
            {reduce ? (
              <path
                d="M100 30 C 30 140, 170 210, 100 320 C 40 420, 160 470, 100 590"
                stroke="#D9A441"
                strokeWidth="3"
                strokeLinecap="round"
              />
            ) : (
              <motion.path
                d="M100 30 C 30 140, 170 210, 100 320 C 40 420, 160 470, 100 590"
                stroke="#D9A441"
                strokeWidth="3.5"
                strokeLinecap="round"
                style={{ pathLength: scrollYProgress }}
              />
            )}
            {[30, 320, 470, 590].map((y, i) => (
              <circle key={y} cx="100" cy={y} r="8" fill="#F2E9D8" stroke="#D9A441" strokeWidth="3">
                <title>{STOPS[i].title}</title>
              </circle>
            ))}
          </svg>
        </div>
        <ol className="space-y-5">
          {STOPS.map((stop, i) => (
            <li key={stop.key}>
              <Reveal delay={i * 0.03}>
                <article className="rounded-2xl border border-[#0B1F1A]/10 bg-white/70 p-5 shadow-sm transition-colors duration-200 dark:border-[#F2E9D8]/10 dark:bg-white/5 sm:p-6">
                  <div className="flex items-start gap-4">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#D9A441]/20 text-[#7a5a13] dark:text-[#f0c97a]">
                      <svg
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        className="h-6 w-6"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d={stop.icon} />
                      </svg>
                    </span>
                    <div>
                      <p className="text-xs uppercase tracking-[0.2em] opacity-55">
                        Étape {i + 1} sur {STOPS.length}
                      </p>
                      <h3 className="mt-1 font-serif text-xl font-semibold">{stop.title}</h3>
                      <p className="mt-1.5 text-sm opacity-80">{stop.text}</p>
                    </div>
                  </div>
                </article>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Landing page.                                                      */
/* ------------------------------------------------------------------ */
interface LiveCounts {
  cartons: number | null;
  orders: number | null;
  actors: PublicActor[] | null;
}

export function Landing({
  dark,
  onToggleTheme,
  onLogin,
}: {
  dark: boolean;
  onToggleTheme: () => void;
  onLogin: () => void;
}) {
  const reduce = useReducedMotion();
  const publicClient = usePublicClient();
  const [live, setLive] = useState<LiveCounts | null>(null);
  const statsRef = useRef<HTMLDivElement>(null);
  const [statsVisible, setStatsVisible] = useState(false);

  // Lenis smooth scroll, only when the user accepts motion.
  useEffect(() => {
    if (reduce) return;
    const lenis = new Lenis();
    let frame = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      frame = requestAnimationFrame(raf);
    };
    frame = requestAnimationFrame(raf);
    return () => {
      cancelAnimationFrame(frame);
      lenis.destroy();
    };
  }, [reduce]);

  // Real data only: contract carton and order counts, and approved actors.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      let cartons: number | null = null;
      let orders: number | null = null;
      let actors: PublicActor[] | null = null;
      if (publicClient && CONTRACT_ADDRESS && CONTRACT_ADDRESS.length === 42) {
        try {
          const [c, o] = await Promise.all([
            publicClient.readContract({
              address: CONTRACT_ADDRESS,
              abi: traceabilityAbi,
              functionName: "cartonCount",
            } as any),
            publicClient.readContract({
              address: CONTRACT_ADDRESS,
              abi: traceabilityAbi,
              functionName: "orderCount",
            } as any),
          ]);
          cartons = Number(c);
          orders = Number(o);
        } catch {
          // Chain not reachable: counters stay hidden (-).
        }
      }
      try {
        const res = await apiRequest<{ actors: PublicActor[] }>("/api/actors");
        actors = res.actors;
      } catch {
        // API not reachable: actor counter stays hidden (-).
      }
      if (!cancelled) setLive({ cartons, orders, actors });
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [publicClient]);

  useEffect(() => {
    const el = statsRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setStatsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setStatsVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.2 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const actorCounts = useMemo(() => {
    const actors = live?.actors ?? null;
    if (!actors) return null;
    return {
      total: actors.length,
      cooperatives: actors.filter((a) => a.role === "cooperative").length,
      transporters: actors.filter((a) => a.role === "transporter").length,
      sellers: actors.filter((a) => a.role === "seller").length,
    };
  }, [live]);

  return (
    <div className="relative min-h-screen overflow-x-hidden">
      {/* One background effect on the landing page: own soft gold/green glow. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <div className="glow-drift absolute -top-40 left-1/2 h-[34rem] w-[34rem] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(217,164,65,0.35),transparent_65%)] blur-2xl motion-reduce:animate-none" />
        <div className="glow-drift absolute top-[70rem] -right-32 h-[28rem] w-[28rem] rounded-full bg-[radial-gradient(circle,rgba(47,163,107,0.25),transparent_65%)] blur-2xl [animation-delay:-5s] motion-reduce:animate-none" />
      </div>

      <header className="sticky top-0 z-30 border-b border-[#0B1F1A]/10 bg-[#F2E9D8]/85 backdrop-blur dark:border-[#F2E9D8]/10 dark:bg-[#0B1F1A]/85">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3">
          <a href="/" aria-label="Accueil" className="inline-flex items-center">
            <BrandMark />
          </a>
          <nav aria-label="Navigation principale" className="flex items-center gap-1 sm:gap-2">
            <a
              href="#parcours"
              className="hidden min-h-10 items-center rounded-xl px-3 text-sm font-medium opacity-80 transition-opacity duration-150 hover:opacity-100 sm:inline-flex"
            >
              Parcours
            </a>
            <a
              href="/verifier"
              className="hidden min-h-10 items-center whitespace-nowrap rounded-xl px-3 text-sm font-medium opacity-80 transition-opacity duration-150 hover:opacity-100 sm:inline-flex"
            >
              Vérifier
            </a>
            <ThemeToggle dark={dark} onToggle={onToggleTheme} />
            <button
              type="button"
              onClick={onLogin}
              className="inline-flex min-h-10 shrink-0 items-center whitespace-nowrap rounded-xl bg-[#0B1F1A] px-4 py-2 text-sm font-medium text-[#F2E9D8] transition-transform duration-150 active:scale-[0.97] motion-reduce:active:scale-100 dark:bg-[#D9A441] dark:text-[#0B1F1A]"
            >
              Espace acteur
            </button>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-8 px-4 pb-12 pt-10 sm:px-6 sm:pb-16 sm:pt-14 md:grid-cols-2">
          <Reveal className="order-2 md:order-1">
            <p className="text-sm uppercase tracking-[0.2em] opacity-60">Registre vivant</p>
            <h1 className="mt-2 font-serif text-4xl font-semibold leading-tight sm:text-5xl">
              De la coopérative au client, chaque carton laisse une trace.
            </h1>
            <p className="mt-4 max-w-lg text-base opacity-80">
              Les coopératives enregistrent leurs produits, les cartons voyagent jusqu'aux
              vendeurs, et chacun peut vérifier une unité en scannant son QR code. Aucun compte
              n'est nécessaire pour vérifier.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a
                href="/verifier"
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0B1F1A] px-5 py-2.5 text-sm font-medium text-[#F2E9D8] transition-transform duration-150 active:scale-[0.97] motion-reduce:active:scale-100 dark:bg-[#D9A441] dark:text-[#0B1F1A]"
              >
                Vérifier un produit
              </a>
              <button
                type="button"
                onClick={onLogin}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[#0B1F1A]/20 px-5 py-2.5 text-sm font-medium transition-colors duration-150 hover:bg-[#0B1F1A]/5 dark:border-[#F2E9D8]/25 dark:hover:bg-[#F2E9D8]/10"
              >
                Espace coopérative, transporteur, vendeur
              </button>
            </div>
            <p className="mt-4 text-xs opacity-65">
              Vérification publique sans compte · Historique complet on-chain · Codes secrets
              jamais stockés
            </p>
          </Reveal>
          <Reveal className="order-1 md:order-2" delay={0.05}>
            <CartonArt />
          </Reveal>
        </section>

        {/* Real counters */}
        <section ref={statsRef} className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <h2 className="font-serif text-2xl font-semibold">Le registre en direct</h2>
          <p className="mt-1 text-sm opacity-70">
            Chiffres lus sur la chaîne et dans l'API. Aucune donnée de démonstration.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {live === null ? (
              <>
                <Skeleton className="h-24" />
                <Skeleton className="h-24" />
                <Skeleton className="h-24" />
                <Skeleton className="h-24" />
              </>
            ) : (
              <>
                <CounterCard
                  label="Acteurs approuvés"
                  target={actorCounts ? actorCounts.total : null}
                  hint={
                    actorCounts
                      ? `${actorCounts.cooperatives} coopératives · ${actorCounts.transporters} transporteurs · ${actorCounts.sellers} vendeurs`
                      : "API indisponible"
                  }
                  active={statsVisible}
                />
                <CounterCard
                  label="Cartons créés"
                  target={live.cartons}
                  hint={live.cartons === null ? "Chaîne indisponible" : "Sur le contrat"}
                  active={statsVisible}
                />
                <CounterCard
                  label="Commandes"
                  target={live.orders}
                  hint={live.orders === null ? "Chaîne indisponible" : "Sur le contrat"}
                  active={statsVisible}
                />
                <CounterCard
                  label="Vérifications"
                  target={null}
                  hint="Le compteur de scans n'est pas public"
                  active={statsVisible}
                />
              </>
            )}
          </div>
        </section>

        {/* Scroll journey */}
        <section id="parcours" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <Reveal>
            <h2 className="font-serif text-2xl font-semibold sm:text-3xl">
              Le parcours d'un carton
            </h2>
            <p className="mt-2 max-w-2xl text-sm opacity-75">
              Chaque étape est signée par son acteur dans MetaMask et inscrite on-chain. La
              chaîne ne supprime jamais rien.
            </p>
          </Reveal>
          <div className="mt-6">
            <Journey />
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
          <Reveal>
            <div className="rounded-2xl border border-[#D9A441]/40 bg-[#D9A441]/10 p-6 text-center sm:p-8">
              <h2 className="text-balance font-serif text-2xl font-semibold">
                Un doute sur un produit ?
              </h2>
              <p className="mx-auto mt-2 max-w-xl text-sm opacity-80">
                Scannez le QR code de l'unité ou saisissez le code écrit sur l'étiquette. Le
                résultat s'affiche en moins d'une seconde, sans compte.
              </p>
              <a
                href="/verifier"
                className="mt-4 inline-flex min-h-11 items-center justify-center rounded-xl bg-[#0B1F1A] px-5 py-2.5 text-sm font-medium text-[#F2E9D8] transition-transform duration-150 active:scale-[0.97] motion-reduce:active:scale-100 dark:bg-[#D9A441] dark:text-[#0B1F1A]"
              >
                Ouvrir la page de vérification
              </a>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-[#0B1F1A]/10 px-4 py-6 text-center text-xs opacity-65 dark:border-[#F2E9D8]/10">
        Traçabilité de la coopérative au client · Vérification publique sans compte
      </footer>
    </div>
  );
}
