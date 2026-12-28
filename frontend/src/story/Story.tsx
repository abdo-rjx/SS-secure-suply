import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import {
  STILL_PROGRESS,
  STORY_SCENES,
  sceneFromProgress,
  type ActorId,
} from "./poses";
import { MotionLink } from "../components/Motion";
import { Button } from "../ui";
import { scrollToY } from "../smooth";
import "./story.css";

gsap.registerPlugin(ScrollTrigger);

const IsoCanvas = lazy(() => import("./IsoCanvas"));

const ACTORS: Record<ActorId, { name: string; role: string; text: string }> = {
  coop: {
    name: "Coopérative Amal",
    role: "Coopérative · Taroudant",
    text: "Amina presse les amandes, remplit les bouteilles et crée le carton 118 dans le registre. Elle le libère ensuite pour l'enlèvement.",
  },
  truck: {
    name: "Youssef",
    role: "Transporteur",
    text: "Il confirme l'enlèvement, ajoute les étapes de la route et remet le carton à la boutique.",
  },
  shop: {
    name: "Boutique Atlas",
    role: "Vendeur · Casablanca",
    text: "La boutique reçoit le carton, l'ouvre, met les bouteilles en rayon et les vend.",
  },
  ship: {
    name: "Le port",
    role: "Décor",
    text: "Le port montre l'échelle de la chaîne. Le carton 118, lui, voyage par la route, de Taroudant à Casablanca.",
  },
};

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(
    () => typeof window !== "undefined" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);
  return matches;
}

function ActorCard({ id, onClose }: { id: ActorId; onClose: () => void }) {
  const actor = ACTORS[id];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <aside className="iso-card" role="dialog" aria-label={`${actor.name}, ${actor.role}`}>
      <button type="button" className="iso-card-close" onClick={onClose} aria-label="Fermer la fiche">
        ×
      </button>
      <p className="iso-card-role">{actor.role}</p>
      <h3>{actor.name}</h3>
      <p className="iso-card-text">{actor.text}</p>
      <p className="iso-card-note">Exemple : noms et lieux fictifs.</p>
    </aside>
  );
}

function Receipt({ staticCard = false }: { staticCard?: boolean }) {
  return (
    <aside
      className={`iso-receipt ${staticCard ? "is-static" : ""}`}
      aria-label="Reçu d'enregistrement du carton 118"
    >
      <p className="iso-receipt-kicker">Reçu d'enregistrement · Exemple</p>
      <p className="iso-receipt-title">Écrit sur la blockchain</p>
      <dl>
        <div>
          <dt>Carton</dt>
          <dd>118</dd>
        </div>
        <div>
          <dt>Unités</dt>
          <dd>10 bouteilles</dd>
        </div>
        <div>
          <dt>Contrat</dt>
          <dd>Traceability</dd>
        </div>
        <div>
          <dt>Transaction</dt>
          <dd>0x7a3f…c2e1</dd>
        </div>
        <div>
          <dt>Bloc</dt>
          <dd>12 408</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>12 mars 2026, 7 h 40</dd>
        </div>
      </dl>
      <p className="iso-receipt-note">
        Exemple fictif. Le code secret reste sur l'étiquette : seul son hash part sur la chaîne.
      </p>
    </aside>
  );
}

function StillStory({
  mobile,
  actor,
  onActor,
}: {
  mobile: boolean;
  actor: ActorId | null;
  onActor: (id: ActorId | null) => void;
}) {
  const refs = useMemo(
    () => STILL_PROGRESS.map((p) => ({ current: { p } })),
    [],
  );
  return (
    <div className="iso-stills">
      <section className="iso-still" aria-label="Vue d'ensemble">
        <div className="iso-still-canvas">
          <Suspense fallback={<div className="iso-loading">Chargement du monde 3D…</div>}>
            <IsoCanvas progressRef={refs[0]} stillP={STILL_PROGRESS[0]} mobile={mobile} onActor={onActor} />
          </Suspense>
        </div>
        <div className="iso-still-text">
          <p className="iso-kicker">Exemple · Huile d'argan · Taroudant</p>
          <h1 className="iso-h1">
            Chaque carton <br />
            laisse une <span>trace.</span>
          </h1>
          <p className="iso-lead">
            Une bouteille d'huile d'argan quitte la coopérative Amal. Le registre garde chaque
            étape, du carton à la boutique.
          </p>
          <div className="iso-actions">
            <MotionLink className="iso-btn iso-btn-primary" href="/verifier">
              Vérifier un produit
            </MotionLink>
          </div>
          <p className="iso-note">
            Vue fixe : les animations sont coupées car votre appareil demande moins de mouvement.
          </p>
        </div>
      </section>

      <section className="iso-still" aria-label="Coopérative">
        <div className="iso-still-canvas">
          <Suspense fallback={<div className="iso-loading">Chargement du monde 3D…</div>}>
            <IsoCanvas progressRef={refs[1]} stillP={STILL_PROGRESS[1]} mobile={mobile} onActor={onActor} />
          </Suspense>
        </div>
        <div className="iso-still-text">
          <p className="iso-kicker">01 · Coopérative Amal · Taroudant</p>
          <h2 className="iso-h2">Dix bouteilles entrent dans le carton.</h2>
          <p className="iso-body">
            Amina remplit chaque bouteille, colle son étiquette et la pose dans le carton n° 118.
            Un code secret est imprimé une seule fois.
          </p>
        </div>
      </section>

      <section className="iso-still" aria-label="Enregistrement">
        <div className="iso-still-canvas">
          <Suspense fallback={<div className="iso-loading">Chargement du monde 3D…</div>}>
            <IsoCanvas progressRef={refs[2]} stillP={STILL_PROGRESS[2]} mobile={mobile} onActor={onActor} />
          </Suspense>
        </div>
        <div className="iso-still-text">
          <p className="iso-kicker">02 · Enregistrement</p>
          <h2 className="iso-h2">Le carton se ferme. Son empreinte part sur la chaîne.</h2>
          <p className="iso-body">
            Amina signe dans son portefeuille. La chaîne écrit une ligne : le carton 118 existe,
            avec ses dix empreintes de codes.
          </p>
          <Receipt staticCard />
        </div>
      </section>
      {actor ? <ActorCard id={actor} onClose={() => onActor(null)} /> : null}
    </div>
  );
}

export function Story() {
  const reduced = useMedia("(prefers-reduced-motion: reduce)");
  const mobile = useMedia("(max-width: 768px)");

  const sectionRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<ScrollTrigger | null>(null);
  const progressRef = useRef({ p: 0 });
  const [scene, setScene] = useState(0);
  const [actor, setActor] = useState<ActorId | null>(null);

  const closeActor = useCallback(() => setActor(null), []);

  useEffect(() => {
    if (reduced) return;
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage) return;

    progressRef.current.p = 0;
    stage.style.setProperty("--p", "0");
    setScene(0);

    const ctx = gsap.context(() => {
      const trigger = ScrollTrigger.create({
        trigger: section,
        start: "top top",
        end: () => "+=" + window.innerHeight * 3,
        pin: stage,
        pinSpacing: true,
        anticipatePin: 1,
        scrub: 0.4,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          const p = self.progress;
          progressRef.current.p = p;
          stage.style.setProperty("--p", p.toFixed(4));
          const next = sceneFromProgress(p);
          setScene((prev) => (prev === next ? prev : next));
        },
        onRefresh: (self) => {
          const p = self.progress;
          progressRef.current.p = p;
          stage.style.setProperty("--p", p.toFixed(4));
          setScene(sceneFromProgress(p));
        },
        onLeave: () => setActor(null),
        onLeaveBack: () => setActor(null),
      });
      triggerRef.current = trigger;
    }, section);

    return () => {
      triggerRef.current = null;
      ctx.revert();
    };
  }, [reduced]);

  const goTo = useCallback((target: number) => {
    const st = triggerRef.current;
    if (!st) return;
    const y = st.start + (st.end - st.start) * target;
    scrollToY(y);
  }, []);

  if (reduced) {
    return <StillStory mobile={mobile} actor={actor} onActor={setActor} />;
  }

  return (
    <>
      <section ref={sectionRef} className="iso-story" aria-label="L'histoire du carton 118">
        <div ref={stageRef} className="iso-stage" data-scene={scene}>
          <div className="iso-canvas-wrap" aria-hidden="true">
            <Suspense fallback={<div className="iso-loading">Chargement du monde 3D…</div>}>
              <IsoCanvas progressRef={progressRef} mobile={mobile} onActor={setActor} />
            </Suspense>
          </div>

          <div className="iso-overlays">
            <div className={`iso-scene iso-scene-1 ${scene === 0 ? "is-current" : ""}`} aria-hidden={scene !== 0}>
              <p className="iso-kicker">Exemple · Huile d'argan · Taroudant</p>
              <h1 className="iso-h1">
                Chaque carton <br />
                laisse une <span>trace.</span>
              </h1>
              <p className="iso-lead">
                Une bouteille d'huile d'argan quitte la coopérative Amal. Le registre garde chaque
                étape, du carton à la boutique.
              </p>
              <div className="iso-actions">
                <MotionLink className="iso-btn iso-btn-primary" href="/verifier">
                  Vérifier un produit
                </MotionLink>
                <Button variant="ghost" className="iso-btn iso-btn-ghost" onClick={() => goTo(0.5)}>
                  Entrer dans la coopérative
                </Button>
              </div>
              <p className="iso-hint">Faites défiler pour traverser le décor.</p>
            </div>

            <div className={`iso-scene iso-scene-2 ${scene === 1 ? "is-current" : ""}`} aria-hidden={scene !== 1}>
              <p className="iso-kicker">01 · Coopérative Amal · Taroudant</p>
              <h2 className="iso-h2">Dix bouteilles entrent dans le carton.</h2>
              <p className="iso-body">
                Amina remplit chaque bouteille, colle son étiquette et la pose dans le carton
                n° 118. Un code secret est imprimé une seule fois.
              </p>
              <p className="iso-tip">Faites glisser la bouteille pour lire son étiquette.</p>
            </div>

            <div className={`iso-scene iso-scene-3 ${scene === 2 ? "is-current" : ""}`} aria-hidden={scene !== 2}>
              <p className="iso-kicker">02 · Enregistrement</p>
              <h2 className="iso-h2">Le carton se ferme. Son empreinte part sur la chaîne.</h2>
              <p className="iso-body">
                Amina signe dans son portefeuille. La chaîne écrit une ligne : le carton 118
                existe, avec ses dix empreintes de codes.
              </p>
            </div>

            <Receipt />
          </div>

          <nav className="iso-rail" aria-label="Étapes de l'histoire">
            {STORY_SCENES.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className={`iso-rail-item ${scene === i ? "is-active" : ""}`}
                aria-current={scene === i ? "step" : undefined}
                onClick={() => goTo(s.target)}
              >
                <span className="iso-rail-num">{s.step}</span>
                <span className="iso-rail-label">{s.label}</span>
              </button>
            ))}
          </nav>

          <a className="iso-skip" href="#apres-histoire">
            Passer l'histoire
          </a>

          {actor ? <ActorCard id={actor} onClose={closeActor} /> : null}
        </div>
      </section>
      <div id="apres-histoire" aria-hidden="true" />
    </>
  );
}
