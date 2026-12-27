import { useEffect, useMemo, useRef, useState } from "react";
import { usePublicClient } from "wagmi";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Lenis from "lenis";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { traceabilityAbi } from "../abi";
import { apiRequest, type PublicActor } from "../api";
import { CONTRACT_ADDRESS } from "../config";
import { Button, Skeleton } from "../ui";
import {
  CountUp,
  FloatingQR,
  MotionLink,
  Parallax,
  RouteTruck,
  ScaleIn,
  ScrollProgress,
  TiltCard,
  WordReveal,
} from "../components/Motion";
import { setLenis } from "../smooth";
import { BrandMark } from "./Auth";
import { Story } from "../story/Story";

gsap.registerPlugin(ScrollTrigger);

/* ------------------------------------------------------------------ */
/* Real ledger data only (contract counts + approved actors).         */
/* ------------------------------------------------------------------ */
interface LiveCounts {
  cartons: number | null;
  orders: number | null;
  actors: PublicActor[] | null;
}

function LiveNumber({ value }: { value: number | null }) {
  return (
    <CountUp
      value={value}
      className="font-display text-4xl font-extrabold leading-none tracking-[-0.03em] sm:text-5xl"
    />
  );
}

const JOURNEY = [
  {
    n: "01",
    title: "Coopérative · Taroudant",
    meta: "12 mars, 7 h 40",
    body: (
      <>
        <b>Amina met dix bouteilles dans le carton n° 118.</b> Chaque bouteille a un code secret,
        imprimé une seule fois sur son étiquette. Seule l'empreinte du code part sur la chaîne.{" "}
        <span className="font-mono text-xs">Code 7K3M·9Q2X·A4TP</span>
      </>
    ),
  },
  {
    n: "02",
    title: "Transporteur · Départ",
    meta: "12 mars, 8 h 12",
    body: (
      <>
        <b>Youssef confirme l'enlèvement.</b> Il ajoute une étape à Oulad Teïma : « camion en
        route, 14 h 05 ».
      </>
    ),
  },
  {
    n: "03",
    title: "Vendeur · Casablanca",
    meta: "18 mars, 9 h 30",
    body: (
      <>
        <b>La boutique Atlas reçoit le carton et l'ouvre.</b> Elle vend la bouteille n° 04 à 14 h
        40. La bouteille reste traçable même après la vente.
      </>
    ),
  },
  {
    n: "04",
    title: "Vous · Maintenant",
    meta: "Sans compte",
    body: (
      <>
        <b>Vous scannez le QR code sous la bouteille.</b> Le registre répond tout de suite : étape
        par étape, avec les dates et les adresses des portefeuilles.
      </>
    ),
  },
];

export function Landing({
  onLogin,
}: {
  dark?: boolean;
  onToggleTheme?: () => void;
  onLogin: () => void;
}) {
  const publicClient = usePublicClient();
  const reduce = useReducedMotion();
  const [live, setLive] = useState<LiveCounts | null>(null);
  const liveRef = useRef<HTMLDivElement>(null);
  const [openStep, setOpenStep] = useState(1);

  // Lenis smooth scroll on the landing only. Off when reduced motion is on.
  useEffect(() => {
    if (reduce) return;
    const lenis = new Lenis({
      lerp: 0.09,
      wheelMultiplier: 0.9,
      smoothWheel: true,
    });
    setLenis(lenis);
    const update = () => ScrollTrigger.update();
    lenis.on("scroll", update);
    let raf = 0;
    const loop = (time: number) => {
      lenis.raf(time);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const onAnchor = (e: MouseEvent) => {
      const target = e.target as Element | null;
      const link = target?.closest?.('a[href^="#"]') as HTMLAnchorElement | null;
      if (!link) return;
      const id = link.getAttribute("href")?.slice(1);
      if (!id) return;
      const el = document.getElementById(id);
      if (!el) return;
      e.preventDefault();
      lenis.scrollTo(el, { offset: -72, duration: 1.1 });
    };
    document.addEventListener("click", onAnchor);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("click", onAnchor);
      lenis.off("scroll", update);
      lenis.destroy();
      setLenis(null);
    };
  }, [reduce]);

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

  const stats = [
    {
      label: "Acteurs approuvés",
      value: actorCounts ? actorCounts.total : null,
      note: actorCounts
        ? `${actorCounts.cooperatives} coopératives · ${actorCounts.transporters} transporteurs · ${actorCounts.sellers} vendeurs`
        : "API indisponible",
    },
    {
      label: "Cartons créés",
      value: live?.cartons ?? null,
      note: live?.cartons === null ? "Chaîne indisponible" : "Sur le contrat",
    },
    {
      label: "Commandes",
      value: live?.orders ?? null,
      note: live?.orders === null ? "Chaîne indisponible" : "Sur le contrat",
    },
    {
      label: "Vérifications",
      value: null,
      note: "Le compteur de scans n'est pas public",
    },
  ];

  return (
    <div className="iso-site min-h-screen overflow-x-hidden">
      <ScrollProgress />
      {/* Header */}
      <header className="sticky top-0 z-30 border-b-2 border-ink bg-paper/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 sm:flex-nowrap sm:px-8 sm:py-3">
          <a href="/" aria-label="Accueil" className="inline-flex shrink-0 items-center">
            <BrandMark />
          </a>
          <nav
            aria-label="Navigation principale"
            className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end sm:gap-3"
          >
            <a
              href="#parcours"
              className="hidden min-h-10 items-center px-2 text-sm font-medium underline-offset-4 hover:underline lg:inline-flex"
            >
              Le parcours
            </a>
            <MotionLink
              href="/verifier"
              className="btn-primary min-h-10 flex-1 justify-center whitespace-nowrap border-2 border-ink bg-ink px-4 py-2 text-[13px] font-semibold text-paper sm:flex-none sm:text-sm"
            >
              Vérifier un produit
            </MotionLink>
            <Button
              variant="ghost"
              onClick={onLogin}
              className="min-h-10 flex-1 whitespace-nowrap px-3 text-[13px] font-semibold text-soft sm:flex-none sm:px-4 sm:text-sm"
            >
              Espace acteur
            </Button>
          </nav>
        </div>
      </header>

      {/* Pinned isometric scroll story: scenes 1–3 (Step 1) */}
      <Story />

      <main className="mx-auto max-w-[1280px] px-4 sm:px-8">
        {/* Real ledger numbers: one strip, real data only */}
        <section ref={liveRef} aria-label="Le registre en direct" className="border-t-2 border-ink py-10 sm:py-12">
          <ScaleIn className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-display text-3xl font-extrabold tracking-[-0.02em] sm:text-4xl">
              <WordReveal text="Le registre en direct" />
            </h2>
            <p className="text-xs text-soft">
              Chiffres lus sur la chaîne et dans l'API. Aucune donnée de démonstration.
            </p>
          </ScaleIn>
          {live === null ? (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-24 rounded-2xl" />
              <Skeleton className="h-24 rounded-2xl" />
              <Skeleton className="h-24 rounded-2xl" />
              <Skeleton className="h-24 rounded-2xl" />
            </div>
          ) : (
            <div className="mt-6 grid gap-4 border-y-2 border-ink py-6 sm:grid-cols-2 lg:grid-cols-4">
              {stats.map((stat, i) => (
                <ScaleIn key={stat.label} delay={i * 0.06}>
                  <TiltCard className="h-full rounded-2xl border border-ink/20 bg-card p-5 shadow-[0_16px_34px_-24px_rgba(40,54,24,0.5)]">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-soft">
                      {stat.label}
                    </p>
                    <p className="mt-2">
                      <LiveNumber value={stat.value} />
                    </p>
                    <p className="mt-2 text-xs text-soft">{stat.note}</p>
                  </TiltCard>
                </ScaleIn>
              ))}
            </div>
          )}
        </section>

        {/* Route: the carton travels from Taroudant to Casablanca */}
        <section className="border-t-2 border-ink py-10 sm:py-14" aria-label="La route du carton 118">
          <ScaleIn className="mb-5 flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-display text-3xl font-extrabold tracking-[-0.02em] sm:text-4xl">
              <WordReveal text="La route du carton 118" />
            </h2>
            <p className="max-w-[38ch] text-sm text-soft">
              Faites défiler : la route se dessine et le camion suit chaque étape signée.
            </p>
          </ScaleIn>
          <ScaleIn delay={0.08}>
            <RouteTruck />
          </ScaleIn>
        </section>

        {/* Journey: clickable steps that open details */}
        <section id="parcours" className="border-t-2 border-ink py-10 sm:py-14">
          <div className="grid gap-8 md:grid-cols-12 md:gap-8">
            <div className="md:col-span-4">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-soft">
                Exemple · Coopérative Amal, Taroudant
              </p>
              <h2 className="mt-3 font-display text-4xl font-extrabold leading-[0.98] tracking-[-0.03em] sm:text-5xl">
                <WordReveal text="Le parcours d'un carton" />
              </h2>
              <p className="mt-4 max-w-[34ch] text-[0.98rem] leading-relaxed text-soft">
                Chaque étape est signée par son acteur dans MetaMask et inscrite sur la chaîne. La
                chaîne ne supprime jamais rien. Cliquez sur une étape pour ouvrir son détail.
              </p>
            </div>

            <ol className="space-y-3 md:col-span-8">
              {JOURNEY.map((step, i) => {
                const open = openStep === i + 1;
                return (
                  <motion.li
                    key={step.n}
                    initial={reduce ? undefined : { opacity: 0, y: 18 }}
                    whileInView={reduce ? undefined : { opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.25 }}
                    transition={{ duration: 0.45, delay: i * 0.07, ease: [0.22, 1, 0.36, 1] }}
                    className={`overflow-hidden rounded-2xl border transition-colors duration-200 ${
                      open
                        ? "border-accent/70 bg-card shadow-[0_18px_36px_-24px_rgba(40,54,24,0.55)]"
                        : "border-ink/20 bg-card/55 hover:border-ink/45"
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={`journey-detail-${step.n}`}
                      onClick={() => setOpenStep(open ? 0 : i + 1)}
                      className="flex w-full items-center gap-4 px-4 py-4 text-left sm:gap-6 sm:px-6"
                    >
                      <span className="font-display text-3xl font-extrabold leading-none text-accent">
                        {step.n}
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block text-sm font-semibold text-ink">{step.title}</b>
                        <span className="text-xs font-semibold uppercase tracking-[0.08em] text-soft">
                          {step.meta}
                        </span>
                      </span>
                      <motion.span
                        aria-hidden="true"
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-ink/25 text-sm text-ink"
                        animate={reduce ? undefined : { rotate: open ? 90 : 0 }}
                        transition={{ duration: 0.25 }}
                      >
                        →
                      </motion.span>
                    </button>
                    <AnimatePresence initial={false}>
                      {open ? (
                        <motion.div
                          id={`journey-detail-${step.n}`}
                          key="detail"
                          initial={reduce ? undefined : { opacity: 0, y: -8 }}
                          animate={reduce ? undefined : { opacity: 1, y: 0 }}
                          exit={reduce ? undefined : { opacity: 0, y: -8 }}
                          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                          className="px-4 pb-5 sm:px-6 sm:pl-[5.5rem]"
                        >
                          <p className="border-t border-ink/15 pt-3 text-[0.98rem] text-ink">
                            {step.body}
                          </p>
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                  </motion.li>
                );
              })}
            </ol>
          </div>
        </section>

        {/* Honest note + real photo credit */}
        <section className="grid gap-8 border-t-2 border-ink py-10 sm:py-14 md:grid-cols-12 md:gap-8">
          <Parallax className="md:col-span-5" strength={26}>
            <TiltCard max={5}>
              <figure className="rounded-2xl border-2 border-ink bg-card p-2 shadow-[0_22px_44px_-28px_rgba(40,54,24,0.6)]">
                <img
                  src="/photos/coop-women-bw.jpg"
                  alt="Deux femmes d'une coopérative d'argan concassent des amandes"
                  className="block h-64 w-full rounded-xl object-cover sm:h-80"
                  loading="lazy"
                />
                <figcaption className="px-1.5 pb-1 pt-3 text-[11px] leading-relaxed text-soft">
                  Photo réelle : « Argan Oil Cooperative 01 », Catalin Dordea, CC BY-SA 4.0,
                  Wikimedia Commons. L'exemple (Amal, Amina, carton 118) est fictif.
                </figcaption>
              </figure>
            </TiltCard>
          </Parallax>

          <ScaleIn className="md:col-span-6 md:col-start-7 md:pt-2" delay={0.1}>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-soft">À savoir</p>
            <h3 className="mt-3 font-display text-3xl font-extrabold leading-[1.02] tracking-[-0.02em] sm:text-4xl">
              <WordReveal text="Ce que le registre sait. Et ce qu'il ne sait pas." />
            </h3>
            <p className="mt-4 max-w-[46ch] text-[0.98rem] leading-relaxed">
              Le registre prouve que ce carton est sorti de la coopérative Amal, qu'il a voyagé et
              qu'une boutique l'a reçu. Il montre qui le détient aujourd'hui.
            </p>
            <p className="mt-3 max-w-[46ch] text-[0.98rem] leading-relaxed">
              Il ne goûte pas l'huile. Il ne prouve pas que la bouteille ouverte est bien celle
              d'origine. Un code peut être recopié. Regardez le bouchon, l'étiquette, l'odeur.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <MotionLink
                href="/verifier"
                className="btn-primary min-h-12 items-center justify-center border-2 border-ink bg-ink px-8 py-4 text-lg font-semibold text-paper"
              >
                Vérifier un produit
              </MotionLink>
              <span className="text-sm text-soft">
                Sans compte. Le résultat s'affiche tout de suite.
              </span>
            </div>
          </ScaleIn>
        </section>
      </main>

      <footer className="border-t-2 border-ink">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-baseline justify-between gap-4 px-4 py-6 sm:px-8">
          <span className="font-display text-lg font-extrabold tracking-[-0.02em]">
            Traçabilité — du carton à la boutique
          </span>
          <span className="max-w-[64ch] text-right text-[11px] leading-relaxed text-soft">
            Exemple fictif : Coopérative Amal, Taroudant, carton 118. Photo : « Argan Oil
            Cooperative 01 », Catalin Dordea, CC BY-SA 4.0, Wikimedia Commons. Modèles 3D : Kenney
            (CC0). Vérification publique sans compte · Historique complet on-chain · Codes secrets
            jamais stockés.
          </span>
        </div>
      </footer>
      <FloatingQR />
    </div>
  );
}
