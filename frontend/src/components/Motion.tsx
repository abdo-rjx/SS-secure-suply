import {
  animate,
  motion,
  useInView,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from "motion/react";
import {
  useEffect,
  useRef,
  useState,
  type AnchorHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

/** Magnetic pointer helper. Only writes motion values (transform). */
export function useMagnet<T extends HTMLElement>() {
  const reduce = useReducedMotion();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 320, damping: 22, mass: 0.45 });
  const sy = useSpring(y, { stiffness: 320, damping: 22, mass: 0.45 });

  function onPointerMove(e: ReactPointerEvent<T>) {
    if (reduce || e.pointerType === "touch") return;
    const rect = e.currentTarget.getBoundingClientRect();
    x.set((e.clientX - (rect.left + rect.width / 2)) * 0.22);
    y.set((e.clientY - (rect.top + rect.height / 2)) * 0.3);
  }
  function onPointerLeave() {
    x.set(0);
    y.set(0);
  }
  return { style: { x: sx, y: sy }, onPointerMove, onPointerLeave };
}

/** Pill anchor with the same magnetic pull, lift and squash as Button. */
export function MotionLink({
  className,
  children,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement>) {
  const reduce = useReducedMotion();
  const magnet = useMagnet<HTMLAnchorElement>();
  return (
    <motion.a
      className={cx("btn-pill", className)}
      {...(props as any)}
      style={magnet.style}
      onPointerMove={magnet.onPointerMove}
      onPointerLeave={magnet.onPointerLeave}
      whileHover={reduce ? undefined : { scale: 1.035 }}
      whileTap={reduce ? undefined : { scale: 0.94 }}
      transition={{ type: "spring", stiffness: 420, damping: 24 }}
    >
      {children}
    </motion.a>
  );
}

/** Words reveal one by one when the heading enters the viewport. */
export function WordReveal({
  text,
  className,
  wordClassName,
  delay = 0,
}: {
  text: string;
  className?: string;
  wordClassName?: string;
  delay?: number;
}) {
  const reduce = useReducedMotion();
  const words = text.split(" ");
  if (reduce) return <span className={className}>{text}</span>;
  return (
    <motion.span
      className={className}
      initial="hidden"
      whileInView="show"
      viewport={{ once: true, amount: 0.4 }}
      transition={{ staggerChildren: 0.035, delayChildren: delay }}
    >
      {words.map((word, i) => (
        <motion.span
          key={`${word}-${i}`}
          className={cx("inline-block", wordClassName)}
          variants={{
            hidden: { opacity: 0, y: "0.45em" },
            show: { opacity: 1, y: 0 },
          }}
          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        >
          {word}
          {i < words.length - 1 ? "\u00a0" : ""}
        </motion.span>
      ))}
    </motion.span>
  );
}

/** Slow vertical parallax on scroll. Transform only. */
export function Parallax({
  children,
  className,
  strength = 36,
}: {
  children: ReactNode;
  className?: string;
  strength?: number;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], [strength, -strength]);
  return (
    <motion.div ref={ref} className={className} style={reduce ? undefined : { y }}>
      {children}
    </motion.div>
  );
}

/** Section enters with a small scale-up and fade. */
export function ScaleIn({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, scale: 0.95, y: 18 }}
      whileInView={{ opacity: 1, scale: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1], delay }}
    >
      {children}
    </motion.div>
  );
}

/** Card that tilts under the mouse. Transform only, off for reduced motion. */
export function TiltCard({
  children,
  className,
  max = 7,
}: {
  children: ReactNode;
  className?: string;
  max?: number;
}) {
  const reduce = useReducedMotion();
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 260, damping: 20, mass: 0.5 });
  const sry = useSpring(ry, { stiffness: 260, damping: 20, mass: 0.5 });

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (reduce || e.pointerType === "touch") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    ry.set(px * max * 2);
    rx.set(-py * max * 2);
  }
  function onPointerLeave() {
    rx.set(0);
    ry.set(0);
  }
  return (
    <motion.div
      className={className}
      style={reduce ? undefined : { rotateX: srx, rotateY: sry, transformPerspective: 900 }}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      {children}
    </motion.div>
  );
}

/** Number counts up once it enters the viewport. Final value stays exact. */
export function CountUp({
  value,
  className,
  duration = 0.9,
}: {
  value: number | null;
  className?: string;
  duration?: number;
}) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const [shown, setShown] = useState(value === null ? null : 0);

  useEffect(() => {
    if (value === null) {
      setShown(null);
      return;
    }
    if (reduce || !inView) {
      if (reduce) setShown(value);
      return;
    }
    const controls = animate(0, value, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (v) => setShown(Math.round(v)),
      onComplete: () => setShown(value),
    });
    return () => controls.stop();
  }, [value, inView, reduce, duration]);

  return (
    <span ref={ref} className={cx("tabular-nums", className)}>
      {shown === null ? "—" : shown.toLocaleString("fr-FR")}
    </span>
  );
}

/** Thin reading progress bar fixed at the top of the viewport. */
export function ScrollProgress() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 180, damping: 30, mass: 0.3 });
  return (
    <motion.div
      aria-hidden="true"
      className="pointer-events-none fixed left-0 right-0 top-0 z-[80] h-[3px] origin-left bg-accent"
      style={{ scaleX }}
    />
  );
}

/** Floating QR that tilts toward the cursor from anywhere on the page. */
export function FloatingQR() {
  const reduce = useReducedMotion();
  const rx = useMotionValue(0);
  const ry = useMotionValue(0);
  const srx = useSpring(rx, { stiffness: 140, damping: 18, mass: 0.6 });
  const sry = useSpring(ry, { stiffness: 140, damping: 18, mass: 0.6 });

  useEffect(() => {
    if (reduce) return;
    function onMove(e: PointerEvent) {
      const nx = e.clientX / window.innerWidth - 0.5;
      const ny = e.clientY / window.innerHeight - 0.5;
      ry.set(nx * 26);
      rx.set(-ny * 22);
    }
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, [reduce, rx, ry]);

  return (
    <motion.a
      href="/verifier"
      aria-label="Ouvrir la page de vérification"
      className="fixed bottom-6 right-6 z-20 hidden w-[150px] flex-col items-center gap-2 rounded-3xl border-2 border-[#283618] bg-white p-3 text-[#283618] shadow-[0_18px_36px_-16px_rgba(40,54,24,0.55)] lg:flex"
      style={reduce ? undefined : { rotateX: srx, rotateY: sry, transformPerspective: 700 }}
    >
      <img
        src="/textures/qr-carton.png"
        alt=""
        aria-hidden="true"
        className="h-24 w-24 rounded-xl"
        loading="lazy"
      />
      <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.14em]">
        Scanner un carton
      </span>
    </motion.a>
  );
}

const ROUTE_SEGMENTS = [
  { d: "M 40 160 H 260", from: [40, 160], to: [260, 160], a: 0, b: 0.222 },
  { d: "M 260 160 V 70", from: [260, 160], to: [260, 70], a: 0.222, b: 0.313 },
  { d: "M 260 70 H 600", from: [260, 70], to: [600, 70], a: 0.313, b: 0.657 },
  { d: "M 600 70 V 150", from: [600, 70], to: [600, 150], a: 0.657, b: 0.737 },
  { d: "M 600 150 H 860", from: [600, 150], to: [860, 150], a: 0.737, b: 1 },
];

/** Scroll-driven route with a small truck that drives along it. */
export function RouteTruck() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 85%", "end 45%"] });
  const p = useSpring(scrollYProgress, { stiffness: 120, damping: 26, mass: 0.4 });
  const x = useTransform(p, ROUTE_SEGMENTS.flatMap((s) => [s.a, s.b]), ROUTE_SEGMENTS.flatMap((s) => [s.from[0], s.to[0]]));
  const y = useTransform(p, ROUTE_SEGMENTS.flatMap((s) => [s.a, s.b]), ROUTE_SEGMENTS.flatMap((s) => [s.from[1], s.to[1]]));
  const tx = useTransform(x, (v) => v - 26);
  const ty = useTransform(y, (v) => v - 34);

  return (
    <div ref={ref} className="iso-route">
      <svg viewBox="0 0 900 220" role="img" aria-label="Route du carton 118, de Taroudant à Casablanca">
        <path d="M 40 160 H 260 V 70 H 600 V 150 H 860" fill="none" stroke="rgba(40,54,24,0.16)" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
        <motion.path
          d="M 40 160 H 260 V 70 H 600 V 150 H 860"
          fill="none"
          stroke="#bc6c25"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeDasharray="0 1"
          style={{ pathLength: reduce ? 1 : p }}
        />
        <circle cx="40" cy="160" r="9" fill="#283618" />
        <circle cx="860" cy="150" r="9" fill="#bc6c25" />
        <motion.g style={reduce ? { x: 808, y: 108 } : { x: tx, y: ty }}>
          <rect x="0" y="12" width="52" height="24" rx="6" fill="#283618" />
          <rect x="0" y="12" width="18" height="24" rx="6" fill="#bc6c25" />
          <rect x="44" y="16" width="14" height="16" rx="4" fill="#dda15e" />
          <circle cx="12" cy="38" r="6" fill="#283618" stroke="#fefae0" strokeWidth="2" />
          <circle cx="40" cy="38" r="6" fill="#283618" stroke="#fefae0" strokeWidth="2" />
        </motion.g>
      </svg>
      <div className="iso-route-labels">
        <span>Taroudant · Coopérative Amal</span>
        <span>Oulad Teïma</span>
        <span>Casablanca · Boutique Atlas</span>
      </div>
    </div>
  );
}

/** Smooth entry for every page change. Transform and opacity only. */
export function PageFade({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  if (reduce) return <>{children}</>;
  return (
    <motion.div
      initial={{ opacity: 0, y: 10, scale: 0.995 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
