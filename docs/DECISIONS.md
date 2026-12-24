# DECISIONS

Format: choice — reason — exact version.

## Phase 0
- Stack is locked by section 2 of the spec.
- Foundry — contract toolchain — forge/anvil/cast 1.11.0 (solc 0.8.39, forge-std from `forge init`).
- Rust — backend language — rustc/cargo 1.97.1 (edition 2021, deps added in Phase 2).
- Node 22.23.4 / npm 10.9.9.
- Frontend skeleton versions (pinned, lock file committed):
  - react 19.3.1, react-dom 19.3.1
  - vite 8.4.6, @vitejs/plugin-react 6.4.0
  - typescript 7.1.2 (needs `/// <reference types="vite/client" />` for CSS imports)
  - tailwindcss 4.3.5, @tailwindcss/vite 4.3.5 (Tailwind v4 plugin setup, no tailwind.config.js)
  - @types/react 19.3.4, @types/react-dom 19.3.0
- PostgreSQL 18.3 already installed and active on localhost:5432.
- `.env` is gitignored; `.env.example` kept up to date.
