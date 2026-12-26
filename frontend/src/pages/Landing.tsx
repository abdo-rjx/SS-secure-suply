import { useEffect, useMemo, useRef, useState } from "react";
import { usePublicClient } from "wagmi";
import { traceabilityAbi } from "../abi";
import { apiRequest, type PublicActor } from "../api";
import { CONTRACT_ADDRESS } from "../config";
import { BrandMark } from "./Auth";
import { ThemeToggle } from "../wallet-ui";
import { Skeleton } from "../ui";

/* ------------------------------------------------------------------ */
/* Own hand-drawn bottle (SVG, made for this project, no third-party). */
/* ------------------------------------------------------------------ */
function BottleSketch({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 170 300"
      aria-hidden="true"
      className={className}
      fill="none"
    >
      <defs>
        <filter id="roughA" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="3.2" />
        </filter>
        <pattern id="hatchOil" width="7" height="7" patternTransform="rotate(38)" patternUnits="userSpaceOnUse">
          <line x1="0" y1="0" x2="0" y2="7" stroke="var(--accent)" strokeWidth="1.3" opacity="0.55" />
          <line x1="0" y1="0" x2="0" y2="7" stroke="#b03a1e" strokeWidth="1.3" opacity="0.55" />
        </pattern>
      </defs>
      <g filter="url(#roughA)">
        <path d="M63 28 C 63 20, 69 16, 85 16 C 101 16, 107 20, 107 28 L 107 46 L 63 46 Z" fill="var(--ink)" opacity="0.9" />
        <path d="M68 46 L 102 46 L 98 72 L 72 72 Z" fill="var(--paper)" stroke="var(--ink)" strokeWidth="3" />
        <path
          d="M52 82 C 52 74, 62 70, 72 70 L 98 70 C 108 70, 118 74, 118 82 L 122 250 C 122 264, 112 272, 98 272 L 72 272 C 58 272, 48 264, 48 250 Z"
          fill="var(--card)"
          stroke="var(--ink)"
          strokeWidth="3.4"
          strokeLinejoin="round"
        />
        <path
          d="M54 150 L 116 150 L 120 250 C 120 262, 110 269, 98 269 L 72 269 C 60 269, 50 262, 50 250 Z"
          fill="url(#hatchOil)"
        />
        <path d="M55 112 L 115 111 L 116 165 L 54 166 Z" fill="var(--paper)" stroke="var(--ink)" strokeWidth="2.4" />
        <path d="M62 122 L 108 121" stroke="var(--ink)" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M62 131 L 96 130" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" />
        <path d="M62 141 L 108 140 M62 148 L 100 147 M62 155 L 90 154" stroke="var(--ink)" strokeWidth="1.1" strokeLinecap="round" opacity="0.65" />
        <rect x="96" y="138" width="15" height="15" stroke="var(--ink)" strokeWidth="1.6" />
        <path d="M99 141 h4 v4 h-4 z M104 146 h4 v4 h-4 z M99 146 h2 v2 h-2 z" fill="var(--ink)" />
        <path d="M36 280 C 56 288, 116 288, 136 279" stroke="var(--ink)" strokeWidth="1.4" strokeLinecap="round" strokeDasharray="1 5" opacity="0.5" />
        <path d="M136 86 C 146 78, 156 74, 166 76 M142 86 C 148 92, 156 96, 164 96" stroke="var(--ink)" strokeWidth="2" strokeLinecap="round" />
        <path d="M150 74 C 152 69, 157 68, 160 71 C 157 75, 152 76, 150 74 Z M153 95 C 156 91, 162 91, 164 94 C 161 98, 155 98, 153 95 Z" fill="var(--ok)" />
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Own scribbled arrow.                                               */
/* ------------------------------------------------------------------ */
function ScribbleArrow() {
  return (
    <svg viewBox="0 0 150 70" aria-hidden="true" className="mt-4 h-16 w-36" fill="none">
      <path
        d="M8 12 C 40 2, 70 26, 66 42 C 62 58, 30 60, 24 46 C 20 34, 46 26, 78 34 C 104 40, 126 46, 142 44"
        stroke="var(--accent)"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path d="M132 36 L 143 44 L 132 50" stroke="var(--accent)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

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
    <span className="font-serif text-3xl font-semibold leading-none tabular-nums sm:text-4xl">
      {value === null ? "—" : value.toLocaleString("fr-FR")}
    </span>
  );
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
  const publicClient = usePublicClient();
  const [live, setLive] = useState<LiveCounts | null>(null);
  const liveRef = useRef<HTMLDivElement>(null);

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
    <div className="min-h-screen overflow-x-hidden">
      {/* Masthead */}
      <header className="sticky top-0 z-30 bg-paper/95 backdrop-blur">
        <div className="mx-auto max-w-[1220px] px-4 sm:px-8">
          <div className="flex items-baseline justify-between gap-2 pb-1.5 pt-2 font-mono text-[9px] uppercase tracking-[0.14em] text-soft sm:text-[10px]">
            <span>Carnet n° 01 — exemple</span>
            <span className="hidden sm:inline">Taroudant · Casablanca</span>
            <span>Décembre 2026</span>
          </div>
          <div className="mast-rule flex items-center justify-between gap-2 py-2.5">
            <a href="/" aria-label="Accueil" className="inline-flex shrink-0 items-center">
              <BrandMark />
            </a>
            <nav aria-label="Navigation principale" className="flex items-center gap-1 sm:gap-3">
              <a
                href="#parcours"
                className="hidden min-h-10 items-center whitespace-nowrap px-2 text-sm font-medium underline-offset-4 hover:underline sm:inline-flex"
              >
                Parcours
              </a>
              <a
                href="/verifier"
                className="hidden min-h-10 items-center whitespace-nowrap px-2 text-sm font-medium underline-offset-4 hover:underline sm:inline-flex"
              >
                Vérifier
              </a>
              <ThemeToggle dark={dark} onToggle={onToggleTheme} />
              <button
                type="button"
                onClick={onLogin}
                className="inline-flex min-h-10 shrink-0 items-center whitespace-nowrap border-2 border-ink bg-ink px-3 py-2 text-sm font-medium text-paper transition-transform duration-150 active:translate-y-px sm:px-4"
              >
                Espace acteur
              </button>
            </nav>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1220px] px-4 sm:px-8">
        {/* Hero: one bottle, example story */}
        <section className="grid items-start gap-8 pb-12 pt-8 sm:pt-12 md:grid-cols-12 md:gap-7">
          <div className="md:col-span-7 md:pt-3">
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <span className="inline-block -rotate-2 border-2 border-accent px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.18em] text-accent">
                Exemple
              </span>
              <span className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-soft">
                Une bouteille, du début à la fin
              </span>
            </div>
            <h1 className="font-serif text-[2.15rem] font-semibold leading-[1.06] tracking-[-0.015em] sm:text-5xl lg:text-6xl">
              <span className="mb-3 block font-mono text-[10.5px] font-normal uppercase tracking-[0.2em] text-soft">
                Chaque carton laisse une trace
              </span>
              Une bouteille d'huile <em className="font-normal italic text-accent">d'argan</em>, de
              Taroudant à Casablanca.
            </h1>
            <p className="mt-5 max-w-[48ch] text-[1.05rem] leading-relaxed">
              Amina presse les amandes à la coopérative Amal. Le carton part le 12 mars. Six jours
              plus tard, la bouteille n° 04 est vendue dans une boutique. Le registre garde chaque
              étape.
            </p>
            <p className="mt-2 max-w-[52ch] text-sm text-soft">
              Ceci est un exemple. Les noms, les lieux et les dates sont fictifs. La photo est
              réelle.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
              <a
                href="/verifier"
                className="inline-flex min-h-11 items-center justify-center gap-2 border-2 border-ink bg-ink px-5 py-2.5 text-sm font-medium text-paper shadow-[5px_5px_0_var(--accent)] transition-transform duration-150 hover:-translate-x-px hover:-translate-y-px active:translate-y-px"
              >
                Vérifier un code
                <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true" className="inline">
                  <path
                    d="M1 6 H 16 M 11 1 L 16 6 L 11 11"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
              <a
                href="#parcours"
                className="border-b border-ink pb-0.5 text-sm font-medium hover:border-accent hover:text-accent"
              >
                Lire le trajet de la bouteille
              </a>
            </div>
          </div>

          <div className="relative md:col-span-5 md:pt-2">
            <figure className="photo-frame mx-auto max-w-md md:ml-6 md:mr-0">
              <span className="tape" aria-hidden="true" />
              <img
                src="/photos/coop-women-bw.jpg"
                alt="Deux femmes d'une coopérative d'argan concassent des amandes"
                className="block h-64 w-full object-cover sepia-[0.08] contrast-[1.04] sm:h-80 md:h-[360px]"
                loading="lazy"
              />
              <figcaption className="pb-3 pl-24 pr-3.5 pt-2.5 sm:pl-28 md:pl-32">
                <p className="font-hand text-[1.35rem] leading-none">Coopérative exemple</p>
                <p className="mt-1.5 font-mono text-[8.5px] leading-relaxed text-soft">
                  Photo : Catalin Dordea, CC BY-SA 4.0, Wikimedia Commons
                </p>
              </figcaption>
              <span
                className="stamp-round absolute -right-1 top-[54%] h-20 w-20 text-accent sm:h-24 sm:w-24"
                aria-hidden="true"
              >
                <b className="text-[11px] tracking-[0.12em] sm:text-xs">Exemple</b>
                <span className="text-[7px] tracking-[0.08em] sm:text-[7.5px]">Données fictives</span>
              </span>
              <BottleSketch className="absolute -bottom-7 -left-2 w-20 sm:w-24 md:-left-10 md:w-28" />
            </figure>
          </div>
        </section>

        {/* Real ledger numbers: one strip, not four identical cards */}
        <section ref={liveRef} aria-label="Le registre en direct" className="border-t-2 border-ink py-8">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h2 className="font-serif text-2xl font-semibold sm:text-[1.75rem]">Le registre en direct</h2>
            <p className="text-xs text-soft">
              Chiffres lus sur la chaîne et dans l'API. Aucune donnée de démonstration.
            </p>
          </div>
          {live === null ? (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
            </div>
          ) : (
            <div className="ledger-strip mt-5 grid gap-4 border-y border-ink/25 py-5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:pl-0 lg:pr-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-soft">Acteurs approuvés</p>
                <p className="mt-1.5">
                  <LiveNumber value={actorCounts ? actorCounts.total : null} />
                </p>
                <p className="mt-1.5 text-xs text-soft">
                  {actorCounts
                    ? `${actorCounts.cooperatives} coopératives · ${actorCounts.transporters} transporteurs · ${actorCounts.sellers} vendeurs`
                    : "API indisponible"}
                </p>
              </div>
              <div className="sm:pl-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-soft">Cartons créés</p>
                <p className="mt-1.5">
                  <LiveNumber value={live.cartons} />
                </p>
                <p className="mt-1.5 text-xs text-soft">
                  {live.cartons === null ? "Chaîne indisponible" : "Sur le contrat"}
                </p>
              </div>
              <div className="sm:pl-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-soft">Commandes</p>
                <p className="mt-1.5">
                  <LiveNumber value={live.orders} />
                </p>
                <p className="mt-1.5 text-xs text-soft">
                  {live.orders === null ? "Chaîne indisponible" : "Sur le contrat"}
                </p>
              </div>
              <div className="sm:pl-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-soft">Vérifications</p>
                <p className="mt-1.5">
                  <LiveNumber value={null} />
                </p>
                <p className="mt-1.5 text-xs text-soft">Le compteur de scans n'est pas public</p>
              </div>
            </div>
          )}
        </section>

        {/* Journey: the example bottle as four ledger entries */}
        <section id="parcours" className="border-t-2 border-ink py-10 sm:py-12">
          <div className="grid gap-8 md:grid-cols-12 md:gap-7">
            <div className="md:col-span-3">
              <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">
                Le trajet de cette bouteille
              </p>
              <h2 className="mt-2 font-serif text-[2rem] font-semibold leading-[1.08] tracking-[-0.015em] sm:text-[2.35rem]">
                Le parcours d'un carton
              </h2>
              <p className="mt-3 max-w-[26ch] text-sm text-soft">
                Chaque étape est signée par son acteur dans MetaMask et inscrite on-chain. La
                chaîne ne supprime jamais rien.
              </p>
              <ScribbleArrow />
              <p className="font-hand -rotate-2 text-2xl text-accent">Suivez la ligne.</p>
            </div>

            <ol className="md:col-span-9">
              <li className="grid grid-cols-[2.2rem_1fr] gap-x-3 gap-y-1 border-t border-ink/25 py-4 sm:grid-cols-[3.2rem_9rem_1fr] sm:gap-x-5">
                <span className="font-serif text-[1.9rem] italic leading-none text-accent">01</span>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-soft">
                  <b className="block font-medium text-ink">Coopérative · Taroudant</b>
                  12 mars, 7 h 40
                </span>
                <p className="col-span-2 text-[0.98rem] sm:col-span-1">
                  <b>Amina met dix bouteilles dans le carton n° 118.</b> Chaque bouteille a un code
                  secret, imprimé une seule fois sur son étiquette. Seule l'empreinte du code part
                  sur la chaîne.{" "}
                  <span className="font-mono text-xs">Code 7K3M·9Q2X·A4TP</span>
                </p>
              </li>
              <li className="grid grid-cols-[2.2rem_1fr] gap-x-3 gap-y-1 border-t border-ink/25 py-4 sm:grid-cols-[3.2rem_9rem_1fr] sm:gap-x-5">
                <span className="font-serif text-[1.9rem] italic leading-none text-accent">02</span>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-soft">
                  <b className="block font-medium text-ink">Transporteur · Départ</b>
                  12 mars, 8 h 12
                </span>
                <p className="col-span-2 text-[0.98rem] sm:col-span-1">
                  <b>Youssef confirme l'enlèvement.</b> Il ajoute une étape à Oulad Teïma :
                  « camion en route, 14 h 05 ».
                  <span className="ml-1.5 inline-block font-hand text-[1.3rem] leading-none">
                    signé dans son MetaMask
                  </span>
                </p>
              </li>
              <li className="grid grid-cols-[2.2rem_1fr] gap-x-3 gap-y-1 border-t border-ink/25 py-4 sm:grid-cols-[3.2rem_9rem_1fr] sm:gap-x-5">
                <span className="font-serif text-[1.9rem] italic leading-none text-accent">03</span>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-soft">
                  <b className="block font-medium text-ink">Vendeur · Casablanca</b>
                  18 mars, 9 h 30
                </span>
                <p className="col-span-2 text-[0.98rem] sm:col-span-1">
                  <b>La boutique Atlas reçoit le carton et l'ouvre.</b> Elle vend la bouteille n° 04
                  à 14 h 40. La bouteille reste traçable même après la vente.
                </p>
              </li>
              <li className="grid grid-cols-[2.2rem_1fr] gap-x-3 gap-y-1 border-y border-ink/25 py-4 sm:grid-cols-[3.2rem_9rem_1fr] sm:gap-x-5">
                <span className="font-serif text-[1.9rem] italic leading-none text-accent">04</span>
                <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-soft">
                  <b className="block font-medium text-ink">Vous · Maintenant</b>
                  Sans compte
                </span>
                <p className="col-span-2 text-[0.98rem] sm:col-span-1">
                  <b>Vous scannez le QR code sous la bouteille.</b> Le registre répond en moins
                  d'une seconde : étape par étape, avec les dates et les adresses des portefeuilles.
                </p>
              </li>
            </ol>
          </div>
        </section>

        {/* Product label + honest note */}
        <section className="grid gap-8 border-t-2 border-ink py-10 sm:py-12 md:grid-cols-12 md:gap-7">
          <div className="md:col-span-2 md:col-start-1" aria-hidden="true" />
          <div className="md:col-span-5 md:col-start-2">
            <div className="-rotate-[0.6deg] border-2 border-ink bg-card p-1.5 shadow-[8px_8px_0_rgba(31,28,24,0.15)]">
              <div className="relative border border-dashed border-ink/70 p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-ink pb-2">
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.14em]">
                    Coopérative Amal · Taroudant
                  </span>
                  <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-accent">
                    Exemple · Lot 03/26
                  </span>
                </div>
                <h3 className="font-serif text-[1.7rem] font-semibold leading-tight sm:text-[2rem]">
                  Huile d'argan alimentaire
                </h3>
                <p className="mb-4 font-serif text-base italic text-soft">
                  Pressée à froid, non torréfiée · 100 ml
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_116px] sm:items-center">
                  <dl className="font-mono text-[11px] leading-[1.9]">
                    <div className="flex justify-between gap-2 border-b border-dotted border-ink/40">
                      <dt className="text-soft">Carton</dt>
                      <dd>118</dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-dotted border-ink/40">
                      <dt className="text-soft">Unité</dt>
                      <dd>04 sur 10</dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-dotted border-ink/40">
                      <dt className="text-soft">Pressée le</dt>
                      <dd>11 · 03 · 2026</dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-dotted border-ink/40">
                      <dt className="text-soft">Origine</dt>
                      <dd>Souss, Maroc</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-soft">Producteur</dt>
                      <dd>Coopérative Amal</dd>
                    </div>
                  </dl>
                  <div className="text-center">
                    <img
                      src="/photos/qr-exemple.png"
                      alt="QR code d'exemple du carton 118"
                      className="mx-auto block h-28 w-28 border border-ink"
                      loading="lazy"
                    />
                    <p className="mt-1.5 break-all font-mono text-[8.5px] tracking-[0.02em]">
                      7K3M9Q2XA4TP
                      <br />
                      6VYH8C1N5B0ZDR
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-ink pt-3">
                  <span className="stamp-round h-20 w-20 -rotate-6 text-accent" aria-hidden="true">
                    <b className="text-[11px] tracking-[0.1em]">Contrôlé</b>
                    <span className="text-[7px] tracking-[0.08em]">Coop. Amal</span>
                  </span>
                  <p className="max-w-[24ch] font-mono text-[9px] leading-relaxed text-soft">
                    Scannez le QR ou tapez le code sur la page de vérification. Pas de compte.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <aside className="md:col-span-4 md:col-start-8 md:pt-5">
            <div className="mb-4 border-t border-ink" />
            <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-accent">À savoir</p>
            <h3 className="mt-2 font-serif text-[1.55rem] font-semibold leading-tight">
              Ce que le registre sait. Et ce qu'il ne sait pas.
            </h3>
            <p className="mt-3 max-w-[38ch] text-[0.95rem]">
              Le registre prouve que ce carton est sorti de la coopérative Amal, qu'il a voyagé et
              qu'une boutique l'a reçu. Il montre qui le détient aujourd'hui.
            </p>
            <p className="mt-3 max-w-[38ch] text-[0.95rem]">
              Il ne goûte pas l'huile. Il ne prouve pas que la bouteille ouverte est bien celle
              d'origine. Un code peut être recopié. Regardez le bouchon, l'étiquette, l'odeur.
            </p>
            <p className="mt-4 inline-block -rotate-1 font-hand text-2xl">
              C'est déjà beaucoup. Ce n'est pas magique.
            </p>
          </aside>
        </section>

        {/* CTA */}
        <section className="border-t-2 border-ink py-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-serif text-2xl font-semibold">Un doute sur une bouteille ?</h2>
              <p className="mt-1 max-w-xl text-sm text-soft">
                Scannez le QR code de l'unité ou saisissez le code écrit sur l'étiquette. Le
                résultat s'affiche tout de suite, sans compte.
              </p>
            </div>
            <a
              href="/verifier"
              className="inline-flex min-h-11 items-center justify-center border-2 border-ink bg-ink px-5 py-2.5 text-sm font-medium text-paper shadow-[5px_5px_0_var(--accent)] transition-transform duration-150 active:translate-y-px"
            >
              Ouvrir la page de vérification
            </a>
          </div>
        </section>
      </main>

      <footer className="border-t-2 border-ink">
        <div className="mx-auto flex max-w-[1220px] flex-wrap items-baseline justify-between gap-4 px-4 py-5 sm:px-8">
          <span className="font-serif text-lg font-semibold">Traçabilité — le carnet des coopératives</span>
          <span className="max-w-[62ch] text-right font-mono text-[9.5px] leading-relaxed text-soft">
            Exemple fictif : Coopérative Amal, Taroudant, carton 118. Photo : « Argan Oil
            Cooperative 01 », Catalin Dordea, CC BY-SA 4.0, Wikimedia Commons.
            <br />
            Vérification publique sans compte · Historique complet on-chain · Codes secrets jamais
            stockés.
          </span>
        </div>
      </footer>
    </div>
  );
}
