import { useMemo, useRef, useState, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import { useCursor } from "@react-three/drei";
import * as THREE from "three";
import { COLORS } from "./palette";
import { KenneyModel, type Pack } from "./models";
import { BottleFleet, Carton, DragBottle, Worker, type ProgressRef } from "./Objects";
import type { ActorId } from "./poses";

type V3 = [number, number, number];

function Hotspot({
  id,
  onActor,
  children,
}: {
  id: ActorId;
  onActor: (id: ActorId | null) => void;
  children: ReactNode;
}) {
  const [hovered, setHovered] = useState(false);
  useCursor(hovered);
  return (
    <group
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
      }}
      onPointerOut={() => setHovered(false)}
      onClick={(e) => {
        e.stopPropagation();
        onActor(id);
      }}
    >
      {children}
    </group>
  );
}

function Tree({
  type = "tree_default",
  position,
  scale = 1,
  sway = true,
  phase = 0,
}: {
  type?: "tree_default" | "tree_default_dark" | "tree_cone" | "tree_cone_dark" | "tree_tall" | "tree_thin";
  position: V3;
  scale?: number;
  sway?: boolean;
  phase?: number;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current || !sway) return;
    const t = clock.getElapsedTime();
    ref.current.rotation.z = Math.sin(t * 0.9 + phase) * 0.045;
    ref.current.rotation.x = Math.cos(t * 0.7 + phase) * 0.03;
  });
  return (
    <group ref={ref} position={position}>
      <KenneyModel pack="nature-kit" name={type} scale={scale} />
    </group>
  );
}

function BobbingShip({
  animate,
  position,
  rotation,
  scale,
}: {
  animate: boolean;
  position: V3;
  rotation: V3;
  scale: number;
}) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current || !animate) return;
    const t = clock.getElapsedTime();
    ref.current.position.y = position[1] + Math.sin(t * 0.6) * 0.045;
    ref.current.rotation.z = Math.sin(t * 0.45) * 0.022;
    ref.current.rotation.x = Math.cos(t * 0.38) * 0.012;
  });
  return (
    <group ref={ref} position={position} rotation={rotation}>
      <KenneyModel pack="watercraft-kit" name="ship-cargo-b" scale={scale} />
    </group>
  );
}

function Waves({ animate, mobile }: { animate: boolean; mobile: boolean }) {
  const count = mobile ? 4 : 9;
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const bases = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        x: 7.2 + ((i * 3.7) % 15),
        z: -8.8 - ((i * 2.3) % 6.5),
        phase: i * 1.3,
        len: 0.7 + (i % 3) * 0.35,
      })),
    [count],
  );
  useFrame(({ clock }) => {
    if (!animate) return;
    const t = clock.getElapsedTime();
    refs.current.forEach((m, i) => {
      if (!m) return;
      const b = bases[i];
      const span = 4;
      const x = b.x + Math.sin(t * 0.35 + b.phase) * span * 0.5;
      m.position.x = Math.max(6.8, Math.min(23.2, x));
    });
  });
  return (
    <group>
      {bases.map((b, i) => (
        <mesh
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          position={[b.x, 0.07, b.z]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[b.len, 0.07]} />
          <meshBasicMaterial color={COLORS.cream} transparent opacity={0.78} />
        </mesh>
      ))}
    </group>
  );
}

export function World({
  progressRef,
  still,
  mobile,
  onActor,
}: {
  progressRef: ProgressRef;
  still: boolean;
  mobile: boolean;
  onActor: (id: ActorId | null) => void;
}) {
  const sway = !still;
  const slab = useMemo(
    () => ({
      ground: new THREE.MeshStandardMaterial({ color: COLORS.cream, roughness: 1 }),
      rim: new THREE.MeshStandardMaterial({ color: COLORS.white, roughness: 1 }),
      sand: new THREE.MeshStandardMaterial({ color: COLORS.sandSoft, roughness: 1 }),
      white: new THREE.MeshStandardMaterial({ color: COLORS.white, roughness: 1 }),
      water: new THREE.MeshStandardMaterial({ color: COLORS.olive, roughness: 0.9 }),
      pad: new THREE.MeshStandardMaterial({ color: COLORS.cream3, roughness: 1 }),
      road: new THREE.MeshStandardMaterial({ color: COLORS.dark, roughness: 1 }),
    }),
    [],
  );

  // Clean dashed centre line on the east-west road at z = 9.6
  const roadDashes = useMemo(() => {
    const xs: number[] = [];
    for (let x = -23; x <= 23; x += 2.4) xs.push(x);
    return xs;
  }, []);

  // Decorative trees and bushes (fewer on phones).
  const trees: { type: "tree_default" | "tree_default_dark" | "tree_cone" | "tree_cone_dark" | "tree_tall" | "tree_thin"; pos: V3; scale: number; mobile?: boolean }[] = [
    { type: "tree_default", pos: [-18.6, 0, 7.4], scale: 1.05, mobile: true },
    { type: "tree_cone_dark", pos: [-11.4, 0, 7.7], scale: 1.0, mobile: true },
    { type: "tree_tall", pos: [-23.4, 0, 1.2], scale: 1.1, mobile: true },
    { type: "tree_thin", pos: [-5.8, 0, 12.6], scale: 1.0, mobile: true },
    { type: "tree_default_dark", pos: [23.2, 0, 2.6], scale: 1.1, mobile: true },
    { type: "tree_cone", pos: [5.4, 0, 12.5], scale: 0.95, mobile: true },
    { type: "tree_default", pos: [-23.2, 0, -6.4], scale: 1.15 },
    { type: "tree_cone", pos: [-24.2, 0, 12.4], scale: 1.05 },
    { type: "tree_tall", pos: [-16.8, 0, 13.4], scale: 1.15 },
    { type: "tree_default_dark", pos: [-9.4, 0, 12.4], scale: 0.95 },
    { type: "tree_cone_dark", pos: [-1.8, 0, 13.6], scale: 1.1 },
    { type: "tree_default", pos: [2.6, 0, 12.2], scale: 0.95 },
    { type: "tree_thin", pos: [10.6, 0, 13.4], scale: 1.1 },
    { type: "tree_cone", pos: [16.2, 0, 12.8], scale: 1.0 },
    { type: "tree_default", pos: [22.4, 0, 12.6], scale: 1.1 },
    { type: "tree_cone_dark", pos: [-8.4, 0, -9.4], scale: 1.05 },
    { type: "tree_default", pos: [-11.4, 0, -10.4], scale: 0.95 },
    { type: "tree_thin", pos: [23.4, 0, 7.4], scale: 0.95 },
  ];

  return (
    <group>
      {/* Ground slab: cream top, white rim, soft sand patches */}
      <mesh material={slab.rim} position={[0, -0.34, -1]} receiveShadow>
        <boxGeometry args={[50.8, 0.6, 34.8]} />
      </mesh>
      <mesh material={slab.ground} position={[0, -0.3, -1]} receiveShadow>
        <boxGeometry args={[50, 0.6, 34]} />
      </mesh>
      {/* Sand fields south of the road */}
      <mesh material={slab.sand} position={[-15, 0.012, 13.2]} receiveShadow>
        <boxGeometry args={[13, 0.03, 3.4]} />
      </mesh>
      <mesh material={slab.sand} position={[14.5, 0.012, 13.4]} receiveShadow>
        <boxGeometry args={[15, 0.03, 3.0]} />
      </mesh>
      {/* Cooperative courtyard pad */}
      <mesh material={slab.sand} position={[-13.2, 0.012, 4.2]} receiveShadow>
        <boxGeometry args={[9.6, 0.03, 6.6]} />
      </mesh>
      {/* City pad */}
      <mesh material={slab.white} position={[-1.4, 0.012, -13.6]} receiveShadow>
        <boxGeometry args={[16.5, 0.03, 6.2]} />
      </mesh>
      {/* Shop pad */}
      <mesh material={slab.white} position={[19.2, 0.012, 5.0]} receiveShadow>
        <boxGeometry args={[5.6, 0.03, 5.4]} />
      </mesh>
      {/* Harbor basin */}
      <mesh material={slab.white} position={[15, 0.01, -12.2]} receiveShadow>
        <boxGeometry args={[18.8, 0.04, 9.8]} />
      </mesh>
      <mesh material={slab.water} position={[15, 0.025, -12.2]} receiveShadow>
        <boxGeometry args={[18.2, 0.04, 9.2]} />
      </mesh>
      <Waves animate={sway} mobile={mobile} />

      {/* Road: one dark green strip with a cream dashed line */}
      <group>
        <mesh material={slab.road} position={[0, 0.035, 9.6]} receiveShadow>
          <boxGeometry args={[49.4, 0.07, 2.1]} />
        </mesh>
        {roadDashes.map((x) => (
          <mesh key={x} material={slab.white} position={[x, 0.075, 9.6]}>
            <boxGeometry args={[1.15, 0.015, 0.16]} />
          </mesh>
        ))}
      </group>

      {/* --- Cooperative Amal (clickable) --- */}
      <Hotspot id="coop" onActor={onActor}>
        <KenneyModel pack="city-kit-industrial" name="building-b" position={[-18.4, 0, -4.6]} rotation={[0, 0.2, 0]} scale={2.1} />
        <KenneyModel pack="city-kit-industrial" name="building-c" position={[-12.4, 0, -4.9]} rotation={[0, -0.25, 0]} scale={1.9} />
        <KenneyModel pack="city-kit-industrial" name="building-k" position={[-21.8, 0, -0.2]} rotation={[0, Math.PI / 2, 0]} scale={1.55} />
        {!mobile ? (
          <>
            <KenneyModel pack="city-kit-industrial" name="building-i" position={[-8.8, 0, -6.8]} rotation={[0, -0.1, 0]} scale={1.55} />
            <KenneyModel pack="city-kit-industrial" name="chimney-medium" position={[-20.6, 0, -9.2]} scale={1.6} />
            <KenneyModel pack="city-kit-industrial" name="water-tower" position={[-22.8, 0, -7.2]} scale={1.65} />
          </>
        ) : null}
        <KenneyModel pack="city-kit-industrial" name="detail-tank" position={[-8.2, 0, -4.2]} scale={1.55} />
      </Hotspot>

      {/* Containers around the cooperative yard */}
      <KenneyModel pack="city-kit-industrial" name="shipping-container-a" position={[-22.0, 0, 4.5]} rotation={[0, 0.15, 0]} scale={1.35} />
      <KenneyModel pack="city-kit-industrial" name="shipping-container-c" position={[-21.7, 0, 6.1]} rotation={[0, -0.08, 0]} scale={1.35} />
      {!mobile ? (
        <KenneyModel pack="city-kit-industrial" name="shipping-container-b" position={[-8.2, 0, 7.9]} rotation={[0, 0.35, 0]} scale={1.25} />
      ) : null}

      {/* --- Carton story objects --- */}
      <Carton progressRef={progressRef} />
      <BottleFleet progressRef={progressRef} still={still} />
      <DragBottle />

      {/* --- Truck (clickable) --- */}
      <Hotspot id="truck" onActor={onActor}>
        <KenneyModel pack="car-kit" name="delivery" position={[-6.8, 0.07, 9.6]} rotation={[0, -Math.PI / 2, 0]} scale={1.5} />
      </Hotspot>

      {/* --- Shop (clickable) --- */}
      <Hotspot id="shop" onActor={onActor}>
        <KenneyModel pack="city-kit-commercial" name="building-f" position={[19.4, 0, 4.2]} rotation={[0, -Math.PI / 2, 0]} scale={2.0} />
        <KenneyModel pack="city-kit-commercial" name="detail-awning-wide" position={[19.4, 0, 6.3]} scale={1.6} />
      </Hotspot>
      <KenneyModel pack="car-kit" name="box" position={[17.2, 0, 6.6]} rotation={[0, 0.4, 0]} scale={0.5} />

      {/* --- Port and ship (clickable) --- */}
      <Hotspot id="ship" onActor={onActor}>
        <BobbingShip animate={sway} position={[15.0, 0.06, -12.2]} rotation={[0, Math.PI / 2 - 0.18, 0]} scale={2.25} />
      </Hotspot>
      <KenneyModel pack="watercraft-kit" name="boat-tug-a" position={[8.0, 0.06, -14.6]} rotation={[0, 0.7, 0]} scale={1.35} />
      <KenneyModel pack="city-kit-industrial" name="shipping-container-b" position={[7.2, 0, -6.0]} rotation={[0, 0.1, 0]} scale={1.35} />
      <KenneyModel pack="city-kit-industrial" name="shipping-container-a" position={[9.7, 0, -6.1]} rotation={[0, -0.05, 0]} scale={1.35} />
      {!mobile ? (
        <KenneyModel pack="city-kit-industrial" name="shipping-container-c" position={[12.2, 0, -6.0]} rotation={[0, 0.08, 0]} scale={1.35} />
      ) : null}

      {/* --- City skyline behind the road --- */}
      {!mobile ? (
        <>
          <KenneyModel pack="city-kit-commercial" name="low-detail-building-a" position={[-7.4, 0, -14.6]} scale={1.5} />
          <KenneyModel pack="city-kit-commercial" name="low-detail-building-d" position={[-5.8, 0, -15.6]} scale={1.85} />
          <KenneyModel pack="city-kit-commercial" name="low-detail-building-c" position={[-2.0, 0, -15.6]} scale={1.4} />
          <KenneyModel pack="city-kit-commercial" name="low-detail-building-wide-b" position={[3.8, 0, -15.0]} scale={1.35} />
          <KenneyModel pack="city-kit-commercial" name="building-a" position={[-6.2, 0, -11.8]} rotation={[0, 0.2, 0]} scale={1.2} />
          <KenneyModel pack="city-kit-commercial" name="building-g" position={[0.4, 0, -11.6]} rotation={[0, -0.15, 0]} scale={1.15} />
        </>
      ) : null}
      <KenneyModel pack="city-kit-commercial" name="low-detail-building-e" position={[-4.0, 0, -14.2]} scale={1.6} />
      <KenneyModel pack="city-kit-commercial" name="low-detail-building-h" position={[1.0, 0, -14.6]} scale={1.75} />
      <KenneyModel pack="city-kit-commercial" name="low-detail-building-wide-a" position={[4.6, 0, -12.6]} scale={1.35} />

      {/* --- Trees (swaying), bushes and rocks --- */}
      {trees
        .filter((t) => !mobile || t.mobile)
        .map((t, i) => (
          <Tree key={i} type={t.type} position={t.pos} scale={t.scale} sway={sway} phase={i * 0.9} />
        ))}
      {!mobile ? (
        <>
          <KenneyModel pack="nature-kit" name="plant_bush" position={[-22.2, 0, 12.6]} scale={1.2} />
          <KenneyModel pack="nature-kit" name="plant_bush" position={[1.6, 0, 14.6]} rotation={[0, 1.2, 0]} scale={1.1} />
          <KenneyModel pack="nature-kit" name="grass_large" position={[-7.2, 0, 12.4]} scale={1.1} />
          <KenneyModel pack="nature-kit" name="grass_large" position={[20.2, 0, 12.8]} rotation={[0, 0.8, 0]} scale={1.1} />
          <KenneyModel pack="nature-kit" name="rock_smallA" position={[-13.5, 0, 13.8]} rotation={[0, 0.5, 0]} scale={1.2} />
          <KenneyModel pack="nature-kit" name="rock_smallB" position={[9.4, 0, 13.0]} rotation={[0, 1.4, 0]} scale={1.1} />
          <KenneyModel pack="nature-kit" name="stump_old" position={[-24.2, 0, -3.6]} scale={1.2} />
        </>
      ) : null}

      {/* --- Small life: two workers in the courtyard --- */}
      <Worker
        from={[-15.9, 2.3]}
        to={[-12.0, 2.6]}
        speed={0.45}
        phase={0.4}
        shirt={COLORS.olive}
        animate={!still}
      />
      <Worker
        from={[-16.2, 7.0]}
        to={[-12.6, 7.4]}
        speed={0.38}
        phase={2.4}
        shirt={COLORS.burnt}
        animate={!still}
      />
      {!mobile ? (
        <Worker
          from={[-10.4, 3.9]}
          to={[-9.2, 7.6]}
          speed={0.4}
          phase={4.1}
          shirt={COLORS.dark}
          pants={COLORS.olive}
          animate={!still}
        />
      ) : null}
    </group>
  );
}

/** Kept for callers that only need the pack type. */
export type { Pack };
