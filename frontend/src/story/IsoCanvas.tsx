import { Suspense, useEffect, useMemo } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { COLORS } from "./palette";
import { samplePose, type ActorId } from "./poses";
import { World } from "./World";
import { preloadModels } from "./models";
import type { ProgressRef } from "./Objects";

function CameraRig({
  progressRef,
  stillP,
  mobile,
}: {
  progressRef: ProgressRef;
  stillP?: number;
  mobile: boolean;
}) {
  const camera = useThree((s) => s.camera) as THREE.OrthographicCamera;
  const size = useThree((s) => s.size);
  const target = useMemo(() => new THREE.Vector3(), []);

  useFrame(() => {
    const p = stillP ?? progressRef.current.p;
    const pose = samplePose(p, mobile);
    // Orthographic zoom that fits the world on desktop and keeps the scene readable on phones.
    const base = Math.min(
      size.width / (mobile ? 32 : 58),
      size.height / (mobile ? 52 : 36),
    );
    camera.position.set(pose.x, pose.y, pose.z);
    target.set(pose.tx, pose.ty, pose.tz);
    camera.lookAt(target);
    const zoom = base * pose.zoom;
    if (Math.abs(camera.zoom - zoom) > 0.001) {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
    }
  });
  return null;
}

export default function IsoCanvas({
  progressRef,
  stillP,
  mobile,
  onActor,
}: {
  progressRef: ProgressRef;
  stillP?: number;
  mobile: boolean;
  onActor: (id: ActorId | null) => void;
}) {
  const still = stillP !== undefined;

  useEffect(() => {
    if (!still) preloadModels();
  }, [still]);

  const shadowSize = mobile || still ? 1024 : 2048;

  return (
    <Canvas
      orthographic
      flat
      shadows="variance"
      dpr={still ? 1 : mobile ? [1, 1.5] : [1, 2]}
      frameloop={still ? "demand" : "always"}
      camera={{ position: [33, 29, 33], zoom: 25, near: -150, far: 500 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      onPointerMissed={() => onActor(null)}
      style={{ position: "absolute", inset: 0, touchAction: "pan-y" }}
    >
      <color attach="background" args={[COLORS.cream]} />
      <hemisphereLight args={[COLORS.white, COLORS.sand, 0.35]} />
      <ambientLight intensity={0.5} />
      <directionalLight
        position={[-20, 36, 16]}
        intensity={1.35}
        castShadow
        shadow-mapSize-width={shadowSize}
        shadow-mapSize-height={shadowSize}
        shadow-camera-left={-30}
        shadow-camera-right={30}
        shadow-camera-top={28}
        shadow-camera-bottom={-28}
        shadow-camera-near={1}
        shadow-camera-far={110}
        shadow-bias={-0.0006}
        shadow-normalBias={0.04}
        shadow-radius={7}
        shadow-blurSamples={12}
      />
      <CameraRig progressRef={progressRef} stillP={stillP} mobile={mobile} />
      <Suspense fallback={null}>
        <World progressRef={progressRef} still={still} mobile={mobile} onActor={onActor} />
      </Suspense>
    </Canvas>
  );
}
