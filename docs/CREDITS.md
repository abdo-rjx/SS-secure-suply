# CREDITS

## Isometric public site (Step 1, December 2026)

### 3D models (all CC0, recoloured to the site palette)

| Pack | Source | License | Files used |
|---|---|---|---|
| City Kit (Industrial) 1.0 | https://kenney.nl/assets/city-kit-industrial | CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/) | `frontend/public/models/kenney/city-kit-industrial/` (13 GLB) |
| City Kit (Commercial) 2.1 | https://kenney.nl/assets/city-kit-commercial | CC0 1.0 | `frontend/public/models/kenney/city-kit-commercial/` (13 GLB) |
| City Kit (Roads) | https://kenney.nl/assets/city-kit-roads | CC0 1.0 | `frontend/public/models/kenney/city-kit-roads/` (6 GLB, prepared, not placed in Step 1) |
| Car Kit 3.1 | https://kenney.nl/assets/car-kit | CC0 1.0 | `frontend/public/models/kenney/car-kit/` (delivery, box, truck) |
| Watercraft Kit | https://kenney.nl/assets/watercraft-kit | CC0 1.0 | `frontend/public/models/kenney/watercraft-kit/` (ship-cargo-b, cargo-container-a, boat-tug-a) |
| Nature Kit | https://kenney.nl/assets/nature-kit | CC0 1.0 | `frontend/public/models/kenney/nature-kit/` (trees, bush, grass, rocks, stump) |

Each pack's original `License.txt` is copied next to its models. `scripts/prepare-models.py` copies the selection and
rewrites the 512×512 colormap to the palette (olive, dark green, cream, sand, burnt orange, white). The originals were
not modified in shape. Own geometry built for this project: argan bottle, shipping carton with flaps and tape, QR label,
worker figure, ground, road, water and pedestal.

### Code and fonts

| Item | Source | License | Use |
|---|---|---|---|
| GSAP 3.15.1 + ScrollTrigger | https://gsap.com/ | Standard "No Charge" GSAP License (free, commercial use allowed; https://gsap.com/standard-license) | pinned, scrubbed story (`frontend/src/story/Story.tsx`) |
| @react-three/fiber 9.8.2 | https://github.com/pmndrs/react-three-fiber | MIT | orthographic 3D canvas |
| @react-three/drei 10.7.9 | https://github.com/pmndrs/drei | MIT | `useGLTF`, `useTexture`, `useCursor` |
| three 0.188.0 | https://threejs.org/ | MIT | 3D renderer |
| Archivo Variable (`@fontsource-variable/archivo` 6.0.0) | https://fonts.google.com/specimen/Archivo | SIL OFL 1.1 | headline font fallback (the files planned for `assets/fonts/` were not provided) |

Work Sans, IBM Plex Mono and Newsreader remain loaded from Google Fonts (SIL OFL 1.1). The reference images
`assets/reference/site.png`, `font.png` and `colors.png` are style references only; nothing was copied from them.


Every third-party component used in the frontend, with source, license and file.
Components written by us are marked "own" (no third-party code copied).

## Used third-party code

| Component | Source URL | License | File |
|---|---|---|---|
| Modal open / close (CSS) | https://transitions.dev/transitions/modal-open-close/ | MIT (core transitions library, see https://transitions.dev/pro.html) | `frontend/src/index.css` (`.t-modal`, `.is-open`), used by `Modal` in `frontend/src/ui.tsx` |

The copied CSS was read in full before use: no network request, no tracking,
no `dangerouslySetInnerHTML`, no `eval`, no browser storage. It keeps its own
`prefers-reduced-motion` guard. The HTML/React part was adapted to our modal
(mount/unmount instead of `.is-closing` timeout).

## Own components (written by us)

| Component | File | Note |
|---|---|---|
| Landing hero, animated carton SVG, scroll route, journey cards, real-data counters | `frontend/src/pages/Landing.tsx` | Own simple version. No hover.dev code copied. |
| Landing background glow (`glow-drift`) | `frontend/src/index.css`, `Landing.tsx` | Own simple CSS gradient effect (one background effect on the landing page). No originkit.dev code copied. |
| Seal stamp animation | `frontend/src/index.css` (`.seal-stamp`) | Own. |
| Reveal wrapper | `frontend/src/components/Reveal.tsx` | Own, uses the installed `motion` (`motion/react`). Respects `prefers-reduced-motion`. |
| Bar chart and stat cards | `frontend/src/components/Charts.tsx` | Own simple SVG/div charts. No evilcharts/Recharts code or dependency. Real data only. |
| Skeleton, toast, tabs, stepper progress | `frontend/src/ui.tsx`, `frontend/src/pages/Auth.tsx` | Own simple versions. No transitions.dev snippets copied (only the modal CSS above was fetched). |

## Sources checked but not copied

| Source | License / result | Why not copied |
|---|---|---|
| https://www.hover.dev | Free components: license at https://www.hover.dev/license allows use, modification, commercial use and no attribution; paid components need Hover Pro. | I did not fetch the source code of the individual free components, so I did not rewrite them from memory. The landing hero, cards and navigation are our own. You can paste a free hover.dev component (for example an "Animated navbar" or "Hero section" from https://www.hover.dev/components/heros) if you want that exact one. |
| https://transitions.dev | Core transitions library is MIT. | Only "Modal open / close" source was fetched. For toast open/close, tabs sliding, skeleton loader and reveal, stepper progress, success check, error state shake we use own simple versions. You can paste those snippets from https://transitions.dev/library.html. |
| https://bencho.dev | No license page found (the `/license` path returns the home page). | License could not be confirmed, so no code was used. Playful interactions (toast, button press) are our own. You can paste a bencho.dev block yourself if its terms allow it. |
| https://evilcharts.com | MIT (GitHub: https://github.com/legions-developer/evilcharts). | Charts are built on Recharts and Apache ECharts. We did not add that dependency; dashboard charts are our own simple bars. You can paste an evilcharts component if you accept installing Recharts. |
| https://originkit.dev | No license page found (`/license` returns 404). | License could not be confirmed, so no code was used. The landing background effect is our own. You can paste one originkit background/text effect yourself if its terms allow it. |

No API key, Pro plan or paid service was requested or used. No new dependency was added.

## Real photos (used in the app, redesign Direction A)

Real photographs only. No AI-generated people. Licenses were checked on the source file pages
(Wikimedia Commons API `extmetadata`: `LicenseShortName`, `Artist`).
The files are copied to `docs/mockups/assets/` (mockups) and `frontend/public/photos/` (app); the app shows the
credit under the photo and in the footer.

| File | Subject | Author | License | Source |
|---|---|---|---|---|
| `frontend/public/photos/coop-women-bw.jpg` (aussi `docs/mockups/assets/coop-women-bw.jpg`) | Two women of an argan cooperative cracking argan nuts (black and white). **Used in the app** on the landing page. | Catalin Dordea | CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/) | https://commons.wikimedia.org/wiki/File:Argan_Oil_Cooperative_01.jpg |
| `frontend/public/photos/qr-exemple.png` | QR code of the fictional example bottle (generated locally with the `qrcode` package, not a photo). **Used in the app** on the landing product label. | own | project code | generated locally |
| `docs/mockups/assets/coop-woman-color.jpg` | A woman of an argan cooperative with a basket of argan nuts (colour) | Catalin Dordea | CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/) | https://commons.wikimedia.org/wiki/File:Argan_Oil_Cooperative_02.jpg |
| `docs/mockups/assets/saffron-jar.jpg` | Saffron threads in a glass jar (reserve, not used) | ulleo | CC0 (https://creativecommons.org/publicdomain/zero/1.0/) | https://commons.wikimedia.org/wiki/File:Saffron_threads_in_a_glass_jar_(Viora_Saffron_packaging).jpg |

Changes: the photo was copied from the Wikimedia thumbnail (1280 px wide) and is shown in the app with
`object-fit: cover`; the adapted image stays under CC BY-SA 4.0. The credit line must stay visible.

Photos checked and not used (visible commercial brand on the label):
- Unsplash, "Argan oil product display with bottle, oil drop, and nuts", Ela De Pure, Unsplash License (https://unsplash.com/license), https://unsplash.com/photos/fBD9esMHVpo
- Pexels, "Boxes of Argan Oil", Kader D. Kahraman, Pexels License (https://www.pexels.com/license/), https://www.pexels.com/photo/boxes-of-argan-oil-17312557

## Own logo (step 2)

`frontend/public/logo.svg` is an original SVG drawn for this project: an argan nut in an ink
circle (paper background, ink outline, saffron-red accent) with a small wobble filter. It
reuses the hand-drawn mark style of the `docs/mockups/` illustrations; no third-party logo,
icon or font outline was copied. It is used in the header brand mark, as the page favicon,
and at the top of `README.md`.

## Own illustrations (redesign mockups, step 2)

The argan nut mark, the hand-drawn argan oil bottle, the carton and arrow sketch and the route line in
`docs/mockups/*.html` are drawn for this project as SVG with a turbulence/displacement wobble filter.
No third-party illustration or icon was copied. The QR codes in `docs/mockups/assets/qr-a.png` and
`qr-b.png` were generated locally with the already installed `qrcode` package for the fictional example code.

## Fonts in the app (redesign Direction A)

Loaded from Google Fonts, all SIL Open Font License 1.1:
Newsreader, Work Sans, IBM Plex Mono, Caveat (`frontend/index.html`). The mockup direction B fonts
(Archivo, Space Mono) are not loaded in the app. Fraunces and Inter are no longer loaded.

## Own illustrations in the app (redesign Direction A)

`frontend/src/pages/Landing.tsx` contains the bottle sketch (`BottleSketch`), the scribble arrow
(`ScribbleArrow`) and the product label drawn in JSX/CSS; the QR image inside the label is
`frontend/public/photos/qr-exemple.png`. All are original to this project.

No API key, Pro plan or paid service was requested or used. No new dependency was added for the mockups.
