#!/usr/bin/env python3
"""Prepare the CC0 Kenney low-poly models used on the isometric public site.

Source packs (all Creative Commons CC0, https://kenney.nl/assets):
  city-kit-industrial, city-kit-commercial, city-kit-roads, car-kit,
  nature-kit, watercraft-kit

Run from the project root:
  python3 scripts/prepare-models.py /path/to/extracted/kenney/packs

For each pack this copies a small selection of GLB files into
frontend/public/models/kenney/<pack>/ and rewrites the pack colormap texture
into the site palette (olive, dark green, cream, sand, burnt orange, white).
The texture keeps its per-pixel shading; only the hues change.

The script only reads from the source folder and writes the public model
folder. Re-run it only when you change the model selection or the palette.
"""
from __future__ import annotations

import colorsys
import shutil
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "frontend" / "public" / "models" / "kenney"

PALETTE = {
    "olive": (0x60, 0x6C, 0x38),
    "olive_dark": (0x4A, 0x54, 0x2B),
    "dark": (0x28, 0x36, 0x18),
    "cream": (0xFE, 0xFA, 0xE0),
    "cream_shade": (0xEC, 0xE3, 0xBC),
    "sand": (0xDD, 0xA1, 0x5E),
    "sand_shade": (0xC6, 0x8C, 0x4C),
    "burnt": (0xBC, 0x6C, 0x25),
    "burnt_dark": (0x8F, 0x51, 0x1C),
    "white": (0xFF, 0xFF, 0xFF),
}

# Selected models per pack (Kenney "GLB format"/"GLTF format" file names).
SELECTION = {
    "city-kit-industrial": (
        "GLB format",
        [
            "building-b", "building-c", "building-e", "building-f",
            "building-g", "building-i", "building-k",
            "shipping-container-a", "shipping-container-b", "shipping-container-c",
            "detail-tank", "water-tower", "chimney-medium",
        ],
    ),
    "city-kit-commercial": (
        "GLB format",
        [
            "building-a", "building-e", "building-f", "building-g",
            "low-detail-building-a", "low-detail-building-c",
            "low-detail-building-d", "low-detail-building-e",
            "low-detail-building-h", "low-detail-building-wide-a",
            "low-detail-building-wide-b", "detail-awning", "detail-awning-wide",
        ],
    ),
    "city-kit-roads": (
        "GLB format",
        ["road-straight", "road-square", "road-curve", "road-crossroad", "road-end", "road-side"],
    ),
    "car-kit": ("GLB format", ["delivery", "box", "truck"]),
    "watercraft-kit": ("GLB format", ["ship-cargo-b", "cargo-container-a", "boat-tug-a"]),
    "nature-kit": (
        "GLTF format",
        [
            "tree_default", "tree_default_dark", "tree_cone", "tree_cone_dark",
            "tree_tall", "tree_thin", "plant_bush", "grass_large",
            "rock_smallA", "rock_smallB", "stump_old",
        ],
    ),
}


def classify(h: float, s: float, v: float, pack: str) -> tuple[int, int, int]:
    """Map one source colour to the site palette. h is in degrees."""
    if s < 0.16:  # grays: structure, asphalt, metal
        if v > 0.90:
            return PALETTE["white"]
        if v > 0.72:
            return PALETTE["cream"]
        if v > 0.42:
            return PALETTE["olive"] if pack != "city-kit-roads" else PALETTE["dark"]
        return PALETTE["dark"]
    if 185 <= h <= 260:  # blues: windows, facades, hulls
        if v > 0.86:
            return PALETTE["white"]
        if v > 0.68:
            return PALETTE["cream"]
        return PALETTE["olive"]
    if 260 < h <= 335:  # purples / pinks: accents
        return PALETTE["sand"] if v > 0.8 else PALETTE["burnt"]
    if 70 <= h < 185:  # greens / teals
        if pack == "car-kit":
            return PALETTE["burnt"]  # the truck body becomes the orange hero colour
        return PALETTE["olive"] if v > 0.5 else PALETTE["olive_dark"]
    if 36 <= h < 70:  # yellow / gold
        return PALETTE["sand"]
    # orange / red / brown (0..36 or 335..360)
    if pack == "car-kit" and v > 0.93 and s < 0.35:
        return PALETTE["white"]  # headlights
    if 15 <= h < 36:
        if v > 0.86:
            return PALETTE["cream_shade"]
        if v > 0.66:
            return PALETTE["sand"] if pack != "watercraft-kit" else PALETTE["burnt"]
        return PALETTE["burnt_dark"]
    return PALETTE["burnt"]


def lum(rgb: tuple[int, int, int]) -> float:
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


def recolor_colormap(src: Path, dst: Path, pack: str) -> None:
    """Recolour a 512x512 Kenney swatch atlas cell by cell, keeping shading."""
    im = Image.open(src).convert("RGB")
    w, h = im.size
    cell_w = w // 8
    cell_h = h // 8
    out = im.copy()
    src_px = im.load()
    dst_px = out.load()
    for row in range(8):
        for col in range(8):
            x0, y0 = col * cell_w, row * cell_h
            pixels = [
                src_px[x0 + x, y0 + y]
                for x in range(0, cell_w, 2)
                for y in range(0, cell_h, 2)
            ]
            mean = tuple(sum(p[i] for p in pixels) / len(pixels) for i in range(3))
            if max(mean) < 12:
                continue  # unused black cell, keep it
            hh, ss, vv = colorsys.rgb_to_hsv(*(c / 255 for c in mean))
            target = classify(hh * 360, ss, vv, pack)
            base_l = max(lum(mean), 1.0)
            for x in range(x0, x0 + cell_w):
                for y in range(y0, y0 + cell_h):
                    p = src_px[x, y]
                    ratio = max(0.72, min(1.16, lum(p) / base_l))
                    dst_px[x, y] = tuple(
                        max(0, min(255, int(round(c * ratio)))) for c in target
                    )
    dst.parent.mkdir(parents=True, exist_ok=True)
    out.save(dst, optimize=True)


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    src_root = Path(sys.argv[1])
    copied = 0
    for pack, (fmt, names) in SELECTION.items():
        pack_src = src_root / pack
        model_dir = pack_src / "Models" / fmt
        if not model_dir.is_dir():
            print(f"missing pack folder: {model_dir}")
            return 1
        out_dir = OUT / pack
        out_dir.mkdir(parents=True, exist_ok=True)
        # Recoloured colormap (GLB files load Textures/colormap.png relative to the GLB).
        tex = model_dir / "Textures" / "colormap.png"
        if tex.exists():
            out_tex = out_dir / "Textures" / "colormap.png"
            out_tex.parent.mkdir(parents=True, exist_ok=True)
            recolor_colormap(tex, out_tex, pack)
        missing = []
        for name in names:
            f = model_dir / f"{name}.glb"
            if not f.exists():
                missing.append(name)
                continue
            shutil.copyfile(f, out_dir / f"{name}.glb")
            copied += 1
        if missing:
            print(f"{pack}: skipped missing {missing}")
        # Keep the CC0 license text next to the models.
        lic = pack_src / "License.txt"
        if lic.exists():
            shutil.copyfile(lic, out_dir / "License.txt")
    print(f"copied {copied} models into {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
