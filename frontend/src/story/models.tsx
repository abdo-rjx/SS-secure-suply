import { useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { ThreeElements } from "@react-three/fiber";
import { COLORS } from "./palette";

export type Pack =
  | "city-kit-industrial"
  | "city-kit-commercial"
  | "city-kit-roads"
  | "car-kit"
  | "watercraft-kit"
  | "nature-kit";

const BASE = "/models/kenney";

export const MODEL_FILES: Record<Pack, string[]> = {
  "city-kit-industrial": [
    "building-b", "building-c", "building-e", "building-f", "building-g",
    "building-i", "building-k", "shipping-container-a", "shipping-container-b",
    "shipping-container-c", "detail-tank", "water-tower", "chimney-medium",
  ],
  "city-kit-commercial": [
    "building-a", "building-e", "building-f", "building-g",
    "low-detail-building-a", "low-detail-building-c", "low-detail-building-d",
    "low-detail-building-e", "low-detail-building-h", "low-detail-building-wide-a",
    "low-detail-building-wide-b", "detail-awning", "detail-awning-wide",
  ],
  "city-kit-roads": [
    "road-straight", "road-square", "road-curve", "road-crossroad", "road-end", "road-side",
  ],
  "car-kit": ["delivery", "box", "truck"],
  "watercraft-kit": ["ship-cargo-b", "cargo-container-a", "boat-tug-a"],
  "nature-kit": [
    "tree_default", "tree_default_dark", "tree_cone", "tree_cone_dark", "tree_tall",
    "tree_thin", "plant_bush", "grass_large", "rock_smallA", "rock_smallB", "stump_old",
  ],
};

export function modelUrl(pack: Pack, name: string): string {
  return `${BASE}/${pack}/${name}.glb`;
}

type GroupProps = ThreeElements["group"];

/**
 * A CC0 Kenney low-poly model, recoloured to the site palette.
 * Textured packs already point to a recoloured colormap.png (see scripts/prepare-models.py).
 * The nature kit has plain material colours, so they are replaced here.
 */
export function KenneyModel({
  pack,
  name,
  position,
  rotation,
  scale,
  tint,
}: {
  pack: Pack;
  name: string;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number | [number, number, number];
  tint?: string;
}) {
  const gltf = useGLTF(modelUrl(pack, name));
  const object = useMemo(() => {
    const root = gltf.scene.clone(true);
    const darkLeaves = name.endsWith("_dark");
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const source = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as
        | THREE.MeshStandardMaterial
        | undefined;
      const mat = new THREE.MeshStandardMaterial({
        color: COLORS.white,
        roughness: 0.96,
        metalness: 0,
      });
      if (pack === "nature-kit") {
        const matName = (source?.name ?? "").toLowerCase();
        if (matName.includes("bark") || matName.includes("wood")) {
          mat.color.set(COLORS.burntDark);
        } else if (matName.includes("leaf")) {
          mat.color.set(darkLeaves ? COLORS.oliveDark : COLORS.olive);
        } else {
          mat.color.set(source?.color ?? new THREE.Color(COLORS.olive));
        }
        mat.flatShading = true;
      } else {
        if (source?.map) mat.map = source.map;
        else if (source?.color) mat.color.copy(source.color);
        if (tint) mat.color.set(tint);
      }
      mesh.material = mat;
    });
    return root;
  }, [gltf.scene, pack, name, tint]);

  const props: GroupProps = {
    position: position ?? [0, 0, 0],
    rotation: rotation ?? [0, 0, 0],
    scale: scale ?? 1,
  };

  return <primitive object={object} {...props} />;
}

export function preloadModels() {
  for (const [pack, names] of Object.entries(MODEL_FILES) as [Pack, string[]][]) {
    for (const name of names) useGLTF.preload(modelUrl(pack, name));
  }
}
