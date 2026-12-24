# PROGRESS

## Current phase
Phase 0 — Setup — DONE (waiting for user "OK" before Phase 1)

## Done tasks
- Created memory files (`docs/SPEC.md`, `docs/PROGRESS.md`, `docs/DECISIONS.md`).
- Checked tools: forge/anvil/cast 1.11.0 (installed via foundryup), cargo/rustc 1.97.1, node 22.23.4, npm 10.9.9, psql 18.3 (server active), git 2.56.1, solc 0.8.39.
- Created `/contracts` (Foundry skeleton with forge-std + Counter sample), `/backend` (Rust crate skeleton), `/frontend` (Vite + React + TS + Tailwind v4 skeleton).
- Root `.gitignore`, `.env.example`.
- `forge test` PASS (2 tests), `cargo build` PASS, `npm run build` PASS.

## Next task
- Phase 1: smart contract and tests.

## Open problems
- None.

## Commands that work
- `export PATH="$HOME/.foundry/bin:$PATH"`
- `cd contracts && forge test`
- `cd backend && cargo build`
- `cd frontend && npm run build`
- PostgreSQL is active on localhost:5432. Database not created yet (Phase 2).
