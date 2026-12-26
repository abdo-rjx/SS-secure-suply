import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useTexture } from "@react-three/drei";
import * as THREE from "three";
import { COLORS } from "./palette";
import {
  FILL_END,
  FILL_START,
  FLAP_END,
  FLAP_START,
  QR_END,
  QR_START,
  smoothRange,
} from "./poses";

export interface ProgressRef {
  current: { p: number };
}

/** World anchors shared with the camera poses and the DOM overlays. */
export const CARTON_POS: [number, number, number] = [-14.0, 0, 4.6];
export const CRATE_POS: [number, number, number] = [-11.2, 0, 5.5];
export const PEDESTAL_POS: [number, number, number] = [-16.4, 0, 6.1];

const CARTON_W = 2.9;
const CARTON_D = 1.8;
const CARTON_H = 1.35;
const PALLET_H = 0.14;
const TOP_Y = PALLET_H + CARTON_H;

function mat(color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.95, metalness: 0, ...opts });
}

/* ------------------------------------------------------------------ */
/* Own argan bottle (built for this project, no third-party model).   */
/* ------------------------------------------------------------------ */
export function ArganBottle({
  qrTexture,
}: {
  qrTexture?: THREE.Texture;
}) {
  const materials = useMemo(
    () => ({
      glass: mat(COLORS.burnt, { flatShading: true }),
      glassDark: mat(COLORS.burntDark, { flatShading: true }),
      cap: mat(COLORS.dark, { flatShading: true }),
      label: mat(COLORS.cream, { flatShading: true }),
      band: mat(COLORS.dark, { flatShading: true }),
    }),
    [],
  );
  return (
    <group>
      <mesh material={materials.glass} castShadow position={[0, 0.42, 0]}>
        <cylinderGeometry args={[0.24, 0.24, 0.84, 10]} />
      </mesh>
      <mesh material={materials.glass} castShadow position={[0, 0.94, 0]}>
        <cylinderGeometry args={[0.1, 0.24, 0.2, 10]} />
      </mesh>
      <mesh material={materials.glassDark} castShadow position={[0, 1.12, 0]}>
        <cylinderGeometry args={[0.09, 0.09, 0.18, 10]} />
      </mesh>
      <mesh material={materials.cap} castShadow position={[0, 1.27, 0]}>
        <cylinderGeometry args={[0.115, 0.115, 0.14, 10]} />
      </mesh>
      <mesh material={materials.label} position={[0, 0.47, 0]}>
        <cylinderGeometry args={[0.247, 0.247, 0.46, 12, 1, true]} />
      </mesh>
      <mesh material={materials.band} position={[0, 0.66, 0]}>
        <cylinderGeometry args={[0.25, 0.25, 0.06, 12, 1, true]} />
      </mesh>
      {qrTexture ? (
        <mesh position={[0, 0.45, 0.252]}>
          <planeGeometry args={[0.3, 0.3]} />
          <meshBasicMaterial map={qrTexture} toneMapped={false} />
        </mesh>
      ) : null}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Ten bottles move from a crate into the carton as the story scrolls.*/
/* ------------------------------------------------------------------ */
export function BottleFleet({ progressRef, still }: { progressRef: ProgressRef; still: boolean }) {
  const qrTexture = useTexture("/textures/qr-carton.png");
  qrTexture.colorSpace = THREE.SRGBColorSpace;
  const refs = useRef<(THREE.Group | null)[]>([]);
  const bottom = useMemo(() => mat(COLORS.sand), []);
  const wall = useMemo(() => mat(COLORS.sandSoft), []);

  const slots = useMemo(
    () =>
      Array.from({ length: 10 }, (_, i) => {
        const col = i % 5;
        const row = Math.floor(i / 5);
        return {
          crate: [CRATE_POS[0] + (col - 2) * 0.46, 0.16, CRATE_POS[2] + (row - 0.5) * 0.5] as const,
          carton: [CARTON_POS[0] + (col - 2) * 0.52, PALLET_H + 0.08, CARTON_POS[2] + (row - 0.5) * 0.42] as const,
        };
      }),
    [],
  );

  useFrame(() => {
    const p = progressRef.current.p;
    slots.forEach((slot, i) => {
      const g = refs.current[i];
      if (!g) return;
      const t = smoothRange(p, FILL_START + i * 0.006, FILL_START + 0.11 + i * 0.006);
      const x = slot.crate[0] + (slot.carton[0] - slot.crate[0]) * t;
      const z = slot.crate[2] + (slot.carton[2] - slot.crate[2]) * t;
      const baseY = slot.crate[1] + (slot.carton[1] - slot.crate[1]) * t;
      g.position.set(x, baseY + Math.sin(Math.PI * t) * 0.95, z);
      g.rotation.z = Math.sin(Math.PI * t) * 0.25;
      g.rotation.x = Math.sin(Math.PI * t) * -0.12;
    });
  });

  // In still mode the values are still set by the first rendered frame.
  useEffect(() => {
    if (!still) return;
    const p = progressRef.current.p;
    slots.forEach((slot, i) => {
      const g = refs.current[i];
      if (!g) return;
      const t = smoothRange(p, FILL_START + i * 0.006, FILL_START + 0.11 + i * 0.006);
      g.position.set(
        slot.crate[0] + (slot.carton[0] - slot.crate[0]) * t,
        slot.crate[1] + (slot.carton[1] - slot.crate[1]) * t + Math.sin(Math.PI * t) * 0.95,
        slot.crate[2] + (slot.carton[2] - slot.crate[2]) * t,
      );
    });
  }, [progressRef, slots, still]);

  return (
    <group>
      {/* Crate holding the bottles before they go into the carton */}
      <group position={[CRATE_POS[0], 0, CRATE_POS[2]]}>
        <mesh material={bottom} position={[0, 0.07, 0]} receiveShadow castShadow>
          <boxGeometry args={[2.5, 0.12, 1.35]} />
        </mesh>
        {([-1.2, 1.2] as const).map((x) => (
          <mesh key={x} material={wall} position={[x, 0.22, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.08, 0.34, 1.35]} />
          </mesh>
        ))}
        {([-0.64, 0.64] as const).map((z) => (
          <mesh key={z} material={wall} position={[0, 0.22, z]} castShadow receiveShadow>
            <boxGeometry args={[2.5, 0.34, 0.08]} />
          </mesh>
        ))}
        <mesh material={bottom} position={[0, 0.012, 0]} receiveShadow>
          <boxGeometry args={[2.36, 0.02, 1.2]} />
        </mesh>
      </group>
      {slots.map((_, i) => (
        <group
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          position={[slots[i].crate[0], slots[i].crate[1], slots[i].crate[2]]}
        >
          <group scale={0.82}>
            <ArganBottle qrTexture={i === 0 ? qrTexture : undefined} />
          </group>
        </group>
      ))}
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Own shipping carton with animated flaps, tape and QR label.        */
/* ------------------------------------------------------------------ */
export function Carton({ progressRef }: { progressRef: ProgressRef }) {
  const qrTexture = useTexture("/textures/qr-carton.png");
  qrTexture.colorSpace = THREE.SRGBColorSpace;
  const ears = useRef<(THREE.Group | null)[]>([]);
  const longs = useRef<(THREE.Group | null)[]>([]);
  const qrRef = useRef<THREE.Group>(null);
  const tapeRef = useRef<THREE.Mesh>(null);

  const mats = useMemo(
    () => ({
      card: mat(COLORS.sand, { flatShading: true }),
      flap: mat(COLORS.sandSoft, { flatShading: true }),
      tape: mat(COLORS.burnt, { flatShading: true }),
      white: mat(COLORS.white, { flatShading: true }),
      cream: mat(COLORS.cream, { flatShading: true }),
    }),
    [],
  );

  useFrame(() => {
    const p = progressRef.current.p;
    const close = smoothRange(p, FLAP_START, FLAP_END);
    const earOpen = 2.05 * (1 - smoothRange(close, 0, 0.42));
    const longOpen = 1.95 * (1 - smoothRange(close, 0.34, 1));
    if (ears.current[0]) ears.current[0].rotation.z = -earOpen;
    if (ears.current[1]) ears.current[1].rotation.z = earOpen;
    if (longs.current[0]) longs.current[0].rotation.x = longOpen;
    if (longs.current[1]) longs.current[1].rotation.x = -longOpen;
    const qr = smoothRange(p, QR_START, QR_END);
    if (qrRef.current) {
      const s = Math.max(0.0001, qr);
      qrRef.current.scale.set(s, s, s);
      qrRef.current.visible = qr > 0.001;
    }
    if (tapeRef.current) {
      const t = smoothRange(p, FLAP_END - 0.03, FLAP_END + 0.03);
      tapeRef.current.scale.z = Math.max(0.0001, t);
      tapeRef.current.visible = t > 0.001;
    }
  });

  const wallT = 0.08;
  return (
    <group position={CARTON_POS}>
      {/* White pallet */}
      <mesh material={mats.white} position={[0, PALLET_H / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[3.25, PALLET_H, 2.15]} />
      </mesh>
      <group position={[0, PALLET_H, 0]}>
        {/* Bottom and walls */}
        <mesh material={mats.card} position={[0, 0.04, 0]} castShadow receiveShadow>
          <boxGeometry args={[CARTON_W, 0.08, CARTON_D]} />
        </mesh>
        <mesh material={mats.card} position={[0, CARTON_H / 2, CARTON_D / 2 - wallT / 2]} castShadow receiveShadow>
          <boxGeometry args={[CARTON_W, CARTON_H, wallT]} />
        </mesh>
        <mesh material={mats.card} position={[0, CARTON_H / 2, -CARTON_D / 2 + wallT / 2]} castShadow receiveShadow>
          <boxGeometry args={[CARTON_W, CARTON_H, wallT]} />
        </mesh>
        <mesh material={mats.card} position={[CARTON_W / 2 - wallT / 2, CARTON_H / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[wallT, CARTON_H, CARTON_D - wallT * 2]} />
        </mesh>
        <mesh material={mats.card} position={[-CARTON_W / 2 + wallT / 2, CARTON_H / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[wallT, CARTON_H, CARTON_D - wallT * 2]} />
        </mesh>

        {/* Ear flaps on the short sides */}
        <group ref={(el) => { ears.current[0] = el; }} position={[CARTON_W / 2, CARTON_H, 0]}>
          <mesh material={mats.flap} position={[-0.24, 0.03, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.48, 0.06, CARTON_D]} />
          </mesh>
        </group>
        <group ref={(el) => { ears.current[1] = el; }} position={[-CARTON_W / 2, CARTON_H, 0]}>
          <mesh material={mats.flap} position={[0.24, 0.03, 0]} castShadow receiveShadow>
            <boxGeometry args={[0.48, 0.06, CARTON_D]} />
          </mesh>
        </group>

        {/* Long flaps on the front and back */}
        <group ref={(el) => { longs.current[0] = el; }} position={[0, CARTON_H, CARTON_D / 2]}>
          <mesh material={mats.flap} position={[0, 0.03, -CARTON_D / 4]} castShadow receiveShadow>
            <boxGeometry args={[CARTON_W, 0.06, CARTON_D / 2]} />
          </mesh>
        </group>
        <group ref={(el) => { longs.current[1] = el; }} position={[0, CARTON_H, -CARTON_D / 2]}>
          <mesh material={mats.flap} position={[0, 0.03, CARTON_D / 4]} castShadow receiveShadow>
            <boxGeometry args={[CARTON_W, 0.06, CARTON_D / 2]} />
          </mesh>
        </group>

        {/* Tape strip appears when the carton is closed */}
        <mesh ref={tapeRef} material={mats.tape} position={[0, CARTON_H + 0.07, 0]} visible={false}>
          <boxGeometry args={[0.34, 0.03, CARTON_D + 0.04]} />
        </mesh>

        {/* QR sticker on the front wall */}
        <group ref={qrRef} position={[0.42, CARTON_H * 0.52, CARTON_D / 2 + 0.045]} visible={false}>
          <mesh material={mats.cream} castShadow>
            <boxGeometry args={[1.1, 1.08, 0.03]} />
          </mesh>
          <mesh position={[0, 0, 0.018]}>
            <planeGeometry args={[0.9, 0.9]} />
            <meshBasicMaterial map={qrTexture} toneMapped={false} />
          </mesh>
        </group>
        {/* Plain label on the other visible wall */}
        <mesh material={mats.cream} position={[CARTON_W / 2 + 0.045, CARTON_H * 0.55, 0.1]} rotation={[0, Math.PI / 2, 0]}>
          <boxGeometry args={[0.95, 0.7, 0.03]} />
        </mesh>
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Hero bottle the visitor can drag to find the QR on its label.      */
/* ------------------------------------------------------------------ */
export function DragBottle() {
  const qrTexture = useTexture("/textures/qr-carton.png");
  qrTexture.colorSpace = THREE.SRGBColorSpace;
  const spin = useRef<THREE.Group>(null);
  const rotY = useRef(-1.15);
  const drag = useRef({ down: false, lastX: 0, vel: 0 });

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!drag.current.down) return;
      const dx = e.clientX - drag.current.lastX;
      drag.current.lastX = e.clientX;
      rotY.current += dx * 0.013;
      drag.current.vel = dx * 0.06;
    };
    const up = () => {
      if (!drag.current.down) return;
      drag.current.down = false;
      document.body.style.cursor = "";
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, []);

  useFrame((_, dt) => {
    if (!drag.current.down && Math.abs(drag.current.vel) > 0.001) {
      rotY.current += drag.current.vel * dt * 3;
      drag.current.vel *= 0.92;
    }
    if (spin.current) spin.current.rotation.y = rotY.current;
  });

  const pedestal = useMemo(
    () => ({
      base: mat(COLORS.white, { flatShading: true }),
      top: mat(COLORS.olive, { flatShading: true }),
    }),
    [],
  );

  return (
    <group position={PEDESTAL_POS}>
      <mesh material={pedestal.base} position={[0, 0.16, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.62, 0.7, 0.32, 10]} />
      </mesh>
      <mesh material={pedestal.top} position={[0, 0.335, 0]} receiveShadow>
        <cylinderGeometry args={[0.58, 0.58, 0.03, 10]} />
      </mesh>
      <group
        ref={spin}
        position={[0, 0.35, 0]}
        rotation={[0, rotY.current, 0]}
        onPointerDown={(e) => {
          e.stopPropagation();
          drag.current.down = true;
          drag.current.lastX = e.clientX;
          drag.current.vel = 0;
          document.body.style.cursor = "grabbing";
        }}
        onPointerOver={(e) => {
          if (!drag.current.down) {
            e.stopPropagation();
            document.body.style.cursor = "grab";
          }
        }}
        onPointerOut={() => {
          if (!drag.current.down) document.body.style.cursor = "";
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <group scale={1.45}>
          <ArganBottle qrTexture={qrTexture} />
        </group>
      </group>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Simple low-poly worker walking in the courtyard.                   */
/* ------------------------------------------------------------------ */
export function Worker({
  from,
  to,
  speed = 0.5,
  phase = 0,
  shirt = COLORS.olive,
  pants = COLORS.dark,
  animate = true,
}: {
  from: [number, number];
  to: [number, number];
  speed?: number;
  phase?: number;
  shirt?: string;
  pants?: string;
  animate?: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const legs = useRef<(THREE.Mesh | null)[]>([]);
  const mats = useMemo(
    () => ({
      shirt: mat(shirt, { flatShading: true }),
      pants: mat(pants, { flatShading: true }),
      skin: mat(COLORS.sand, { flatShading: true }),
      cap: mat(COLORS.burnt, { flatShading: true }),
    }),
    [shirt, pants],
  );

  useFrame(({ clock }) => {
    if (!group.current) return;
    const t = animate ? clock.getElapsedTime() * speed + phase : phase;
    const u = (Math.sin(t) + 1) / 2;
    group.current.position.set(from[0] + (to[0] - from[0]) * u, 0, from[1] + (to[1] - from[1]) * u);
    group.current.position.y = Math.abs(Math.sin(t * 6)) * 0.035;
    const dir = Math.cos(t) >= 0 ? 1 : -1;
    const angle = Math.atan2((to[0] - from[0]) * dir, (to[1] - from[1]) * dir);
    group.current.rotation.y = angle;
    const swing = animate ? Math.sin(t * 6) * 0.5 : 0.15;
    if (legs.current[0]) legs.current[0].rotation.x = swing;
    if (legs.current[1]) legs.current[1].rotation.x = -swing;
  });

  const angle = Math.atan2(to[0] - from[0], to[1] - from[1]);
  return (
    <group
      ref={group}
      position={[from[0] + (to[0] - from[0]) * 0.5, 0, from[1] + (to[1] - from[1]) * 0.5]}
      rotation={[0, angle, 0]}
    >
      <mesh
        ref={(el) => { legs.current[0] = el; }}
        material={mats.pants}
        position={[-0.09, 0.2, 0]}
        castShadow
      >
        <boxGeometry args={[0.12, 0.4, 0.13]} />
      </mesh>
      <mesh
        ref={(el) => { legs.current[1] = el; }}
        material={mats.pants}
        position={[0.09, 0.2, 0]}
        castShadow
      >
        <boxGeometry args={[0.12, 0.4, 0.13]} />
      </mesh>
      <mesh material={mats.shirt} position={[0, 0.62, 0]} castShadow>
        <boxGeometry args={[0.38, 0.46, 0.25]} />
      </mesh>
      <mesh material={mats.skin} position={[0, 1.0, 0]} castShadow>
        <sphereGeometry args={[0.15, 8, 6]} />
      </mesh>
      <mesh material={mats.cap} position={[0, 1.13, 0]} castShadow>
        <cylinderGeometry args={[0.16, 0.17, 0.09, 8]} />
      </mesh>
    </group>
  );
}
