import { useEffect, useMemo, useRef, useState } from "react";
import { usePublicClient } from "wagmi";
import { traceabilityAbi } from "../abi";
import { apiRequest, type PublicActor } from "../api";
import { CONTRACT_ADDRESS } from "../config";
import { Skeleton } from "../ui";
import { BrandMark } from "./Auth";
import { Story } from "../story/Story";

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
    <span className="font-display text-4xl font-extrabold leading-none tracking-[-0.03em] tabular-nums sm:text-5xl">
      {value === null ? "—" : value.toLocaleString("fr-FR")}
    </span>
  );
}

export function Landing({
  onLogin,
}: {
  dark?: boolean;
  onToggleTheme?: () => void;
  onLogin: () => void;
}) {
  const publicClient = usePublicClient();
  const [live, setLive] = useState<LiveCounts | null>(null);
  const liveRef = useRef<HTMLDivElement>(null);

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
    <div className="iso-site min-h-screen overflow-x-hidden">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b-2 border-ink bg-paper">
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
            <a
              href="/verifier"
              className="inline-flex min-h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg border border-ink bg-ink px-3 py-2 text-[13px] font-semibold text-paper transition-all duration-200 hover:border-ok hover:bg-ok active:bg-ink sm:flex-none sm:px-4 sm:text-sm"
            >
              Vérifier un produit
            </a>
            <button
              type="button"
              onClick={onLogin}
              className="inline-flex min-h-10 flex-1 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-transparent bg-transparent px-3 py-2 text-[13px] font-semibold text-soft transition-all duration-200 hover:bg-white hover:text-ink active:bg-paper2 sm:flex-none sm:px-4 sm:text-sm"
            >
              Espace acteur
            </button>
          </nav>
        </div>
      </header>

      {/* Pinned isometric scroll story: scenes 1–3 (Step 1) */}
      <Story />

      <main className="mx-auto max-w-[1280px] px-4 sm:px-8">
        {/* Real ledger numbers: one strip, real data only */}
        <section ref={liveRef} aria-label="Le registre en direct" className="border-t-2 border-ink py-10 sm:py-12">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="font-display text-3xl font-extrabold tracking-[-0.02em] sm:text-4xl">
              Le registre en direct
            </h2>
            <p className="text-xs text-soft">
              Chiffres lus sur la chaîne et dans l'API. Aucune donnée de démonstration.
            </p>
          </div>
          {live === null ? (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
            </div>
          ) : (
            <div className="mt-6 grid gap-6 border-y-2 border-ink py-6 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-soft">Acteurs approuvés</p>
                <p className="mt-2">
                  <LiveNumber value={actorCounts ? actorCounts.total : null} />
                </p>
                <p className="mt-2 text-xs text-soft">
                  {actorCounts
                    ? `${actorCounts.cooperatives} coopératives · ${actorCounts.transporters} transporteurs · ${actorCounts.sellers} vendeurs`
                    : "API indisponible"}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-soft">Cartons créés</p>
                <p className="mt-2">
                  <LiveNumber value={live.cartons} />
                </p>
                <p className="mt-2 text-xs text-soft">
                  {live.cartons === null ? "Chaîne indisponible" : "Sur le contrat"}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-soft">Commandes</p>
                <p className="mt-2">
                  <LiveNumber value={live.orders} />
                </p>
                <p className="mt-2 text-xs text-soft">
                  {live.orders === null ? "Chaîne indisponible" : "Sur le contrat"}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-soft">Vérifications</p>
                <p className="mt-2">
                  <LiveNumber value={null} />
                </p>
                <p className="mt-2 text-xs text-soft">Le compteur de scans n'est pas public</p>
              </div>
            </div>
          )}
        </section>

        {/* Journey: the example carton as four entries */}
        <section id="parcours" className="border-t-2 border-ink py-10 sm:py-14">
          <div className="grid gap-8 md:grid-cols-12 md:gap-8">
            <div className="md:col-span-4">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-soft">
                Exemple · Coopérative Amal, Taroudant
              </p>
              <h2 className="mt-3 font-display text-4xl font-extrabold leading-[0.98] tracking-[-0.03em] sm:text-5xl">
                Le parcours d'un carton
              </h2>
              <p className="mt-4 max-w-[34ch] text-[0.98rem] leading-relaxed text-soft">
                Chaque étape est signée par son acteur dans MetaMask et inscrite sur la chaîne. La
                chaîne ne supprime jamais rien.
              </p>
            </div>

            <ol className="md:col-span-8">
              <li className="grid grid-cols-[2.6rem_1fr] gap-x-4 gap-y-1 border-t-2 border-ink py-5 sm:grid-cols-[3.4rem_9.5rem_1fr] sm:gap-x-6">
                <span className="font-display text-3xl font-extrabold leading-none text-accent">01</span>
                <span className="text-xs font-semibold uppercase tracking-[0.08em] text-soft">
                  <b className="block text-sm font-semibold normal-case tracking-normal text-ink">Coopérative · Taroudant</b>
                  12 mars, 7 h 40
                </span>
                <p className="col-span-2 text-[0.98rem] sm:col-span-1">
                  <b>Amina met dix bouteilles dans le carton n° 118.</b> Chaque bouteille a un code
                  secret, imprimé une seule fois sur son étiquette. Seule l'empreinte du code part
                  sur la chaîne. <span className="font-mono text-xs">Code 7K3M·9Q2X·A4TP</span>
                </p>
              </li>
              <li className="grid grid-cols-[2.6rem_1fr] gap-x-4 gap-y-1 border-t border-ink/25 py-5 sm:grid-cols-[3.4rem_9.5rem_1fr] sm:gap-x-6">
                <span className="font-display text-3xl font-extrabold leading-none text-accent">02</span>
                <span className="text-xs font-semibold uppercase tracking-[0.08em] text-soft">
                  <b className="block text-sm font-semibold normal-case tracking-normal text-ink">Transporteur · Départ</b>
                  12 mars, 8 h 12
                </span>
                <p className="col-span-2 text-[0.98rem] sm:col-span-1">
                  <b>Youssef confirme l'enlèvement.</b> Il ajoute une étape à Oulad Teïma :
                  « camion en route, 14 h 05 ».
                </p>
              </li>
              <li className="grid grid-cols-[2.6rem_1fr] gap-x-4 gap-y-1 border-t border-ink/25 py-5 sm:grid-cols-[3.4rem_9.5rem_1fr] sm:gap-x-6">
                <span className="font-display text-3xl font-extrabold leading-none text-accent">03</span>
                <span className="text-xs font-semibold uppercase tracking-[0.08em] text-soft">
                  <b className="block text-sm font-semibold normal-case tracking-normal text-ink">Vendeur · Casablanca</b>
                  18 mars, 9 h 30
                </span>
                <p className="col-span-2 text-[0.98rem] sm:col-span-1">
                  <b>La boutique Atlas reçoit le carton et l'ouvre.</b> Elle vend la bouteille n° 04
                  à 14 h 40. La bouteille reste traçable même après la vente.
                </p>
              </li>
              <li className="grid grid-cols-[2.6rem_1fr] gap-x-4 gap-y-1 border-y border-ink/25 py-5 sm:grid-cols-[3.4rem_9.5rem_1fr] sm:gap-x-6">
                <span className="font-display text-3xl font-extrabold leading-none text-accent">04</span>
                <span className="text-xs font-semibold uppercase tracking-[0.08em] text-soft">
                  <b className="block text-sm font-semibold normal-case tracking-normal text-ink">Vous · Maintenant</b>
                  Sans compte
                </span>
                <p className="col-span-2 text-[0.98rem] sm:col-span-1">
                  <b>Vous scannez le QR code sous la bouteille.</b> Le registre répond tout de
                  suite : étape par étape, avec les dates et les adresses des portefeuilles.
                </p>
              </li>
            </ol>
          </div>
        </section>

        {/* Honest note + real photo credit */}
        <section className="grid gap-8 border-t-2 border-ink py-10 sm:py-14 md:grid-cols-12 md:gap-8">
          <figure className="md:col-span-5">
            <div className="border-2 border-ink bg-card p-2 shadow-[10px_10px_0_var(--accent)]">
              <img
                src="/photos/coop-women-bw.jpg"
                alt="Deux femmes d'une coopérative d'argan concassent des amandes"
                className="block h-64 w-full object-cover sm:h-80"
                loading="lazy"
              />
              <figcaption className="px-1.5 pb-1 pt-3 text-[11px] leading-relaxed text-soft">
                Photo réelle : « Argan Oil Cooperative 01 », Catalin Dordea, CC BY-SA 4.0, Wikimedia
                Commons. L'exemple (Amal, Amina, carton 118) est fictif.
              </figcaption>
            </div>
          </figure>

          <aside className="md:col-span-6 md:col-start-7 md:pt-2">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-soft">À savoir</p>
            <h3 className="mt-3 font-display text-3xl font-extrabold leading-[1.02] tracking-[-0.02em] sm:text-4xl">
              Ce que le registre sait. Et ce qu'il ne sait pas.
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
              <a
                href="/verifier"
                className="inline-flex min-h-12 items-center justify-center rounded-lg border border-ink bg-ink px-8 py-4 text-lg font-semibold text-paper transition-all duration-200 hover:border-ok hover:bg-ok active:bg-ink"
              >
                Vérifier un produit
              </a>
              <span className="text-sm text-soft">Sans compte. Le résultat s'affiche tout de suite.</span>
            </div>
          </aside>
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
    </div>
  );
}
