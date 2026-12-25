# CREDITS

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
