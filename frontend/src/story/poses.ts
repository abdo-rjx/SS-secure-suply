/** Camera poses and story ranges for the isometric scroll story (Step 1: scenes 1–3). */

export interface Pose {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  /** Multiplier applied to the base orthographic zoom. */
  zoom: number;
}

interface Keyframe {
  at: number;
  pose: Pose;
  /** Phone framing: same continuous path, tighter framing and higher scene. */
  mobile?: Pose;
}

const P = (
  x: number,
  y: number,
  z: number,
  tx: number,
  ty: number,
  tz: number,
  zoom: number,
): Pose => ({ x, y, z, tx, ty, tz, zoom });

function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const lerp = (u: number, v: number) => u + (v - u) * t;
  return {
    x: lerp(a.x, b.x),
    y: lerp(a.y, b.y),
    z: lerp(a.z, b.z),
    tx: lerp(a.tx, b.tx),
    ty: lerp(a.ty, b.ty),
    tz: lerp(a.tz, b.tz),
    zoom: lerp(a.zoom, b.zoom),
  };
}

/** One continuous camera path: overview → cooperative yard → carton close-up. */
const KEYFRAMES: Keyframe[] = [
  { at: 0.0, pose: P(33, 29, 33, -0.5, 1.4, -2, 0.92), mobile: P(33, 29, 33, -6.2, 5.4, 0.4, 1.0) },
  { at: 0.26, pose: P(31.5, 27.8, 31.5, -0.8, 1.3, -2, 0.97), mobile: P(31.5, 27.8, 31.5, -6.4, 5.2, 0.3, 1.04) },
  { at: 0.38, pose: P(2.4, 13.5, 20.6, -13.2, 1.0, 4.9, 2.35), mobile: P(2.4, 13.5, 20.6, -13.2, -2.4, 5.1, 1.72) },
  { at: 0.62, pose: P(1.6, 12.4, 19.4, -13.4, 1.0, 5.0, 2.55), mobile: P(1.6, 12.4, 19.4, -13.4, -2.4, 5.2, 1.84) },
  { at: 0.72, pose: P(-5.6, 8.8, 13.1, -13.8, 1.2, 4.9, 3.55), mobile: P(-5.6, 8.8, 13.1, -13.8, -1.6, 5.0, 2.55) },
  { at: 1.0, pose: P(-6.1, 8.4, 12.6, -13.9, 1.2, 4.9, 3.85), mobile: P(-6.1, 8.4, 12.6, -13.9, -1.6, 5.0, 2.8) },
];

function smoothstep(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

export function samplePose(progress: number, mobile = false): Pose {
  const p = Math.min(1, Math.max(0, progress));
  const poseOf = (k: Keyframe) => (mobile && k.mobile ? k.mobile : k.pose);
  const first = KEYFRAMES[0];
  const last = KEYFRAMES[KEYFRAMES.length - 1];
  if (p <= first.at) return poseOf(first);
  if (p >= last.at) return poseOf(last);
  for (let i = 0; i < KEYFRAMES.length - 1; i++) {
    const a = KEYFRAMES[i];
    const b = KEYFRAMES[i + 1];
    if (p >= a.at && p <= b.at) {
      const t = smoothstep((p - a.at) / (b.at - a.at));
      return lerpPose(poseOf(a), poseOf(b), t);
    }
  }
  return poseOf(last);
}

/** Clickable actors of the isometric world. */
export type ActorId = "coop" | "truck" | "shop" | "ship";

export interface StoryScene {
  id: string;
  step: string;
  label: string;
  /** Progress value the rail button scrolls to. */
  target: number;
}

export const STORY_SCENES: StoryScene[] = [
  { id: "ensemble", step: "01", label: "Vue d'ensemble", target: 0.02 },
  { id: "cooperative", step: "02", label: "Coopérative", target: 0.5 },
  { id: "enregistrement", step: "03", label: "Enregistrement", target: 0.9 },
];

/** Scene index from raw scroll progress (used for overlays and the rail). */
export function sceneFromProgress(p: number): number {
  if (p < 0.33) return 0;
  if (p < 0.67) return 1;
  return 2;
}

/** Fixed progress values for the reduced-motion still scenes. */
export const STILL_PROGRESS = [0.04, 0.6, 0.95] as const;

/* Animation ranges inside the scrubbed story. */
export const FILL_START = 0.4;
export const FILL_END = 0.62;
export const FLAP_START = 0.645;
export const FLAP_END = 0.765;
export const QR_START = 0.75;
export const QR_END = 0.84;

export function range(p: number, a: number, b: number): number {
  return Math.min(1, Math.max(0, (p - a) / (b - a)));
}

export function smoothRange(p: number, a: number, b: number): number {
  return smoothstep(range(p, a, b));
}
