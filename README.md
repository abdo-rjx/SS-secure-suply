# Traçabilité — supply-chain traceability platform

Solidity smart contract (Foundry), Rust backend (Axum, SQLx, PostgreSQL, Alloy) and React
frontend (Vite, Tailwind, wagmi + viem, Motion). French UI. Everyone can verify a unit by
QR code or typed code without an account; cooperatives, transporters and sellers sign
their own transactions in MetaMask.

Read `docs/SPEC.md` for the full specification, `docs/DECISIONS.md` for technical choices,
`docs/PROGRESS.md` for the state, `docs/SECURITY.md` for the security review, `docs/CREDITS.md`
for design credits and `docs/DEPLOY_SEPOLIA.md` for the (not executed) Sepolia steps.

## Prerequisites

- Foundry (forge, anvil, cast) 1.11.0 — `PATH="$HOME/.foundry/bin:$PATH"`
- Rust / cargo 1.97.1
- Node 22 and npm 10
- PostgreSQL 18

## 1. Quick start (local development)

```bash
cp .env.example .env   # fill only GOOGLE_CLIENT_ID and ADMIN_EMAIL
bash scripts/dev.sh
```

`scripts/dev.sh` checks the tools and `.env`, starts PostgreSQL (local cluster in
`.dev/pgdata`), starts Anvil (state in `.dev/anvil-state.json`), deploys the contract
at the first start, writes the contract address for backend and frontend, starts both,
and stops everything cleanly on `Ctrl+C`. Data (database, chain, contract) is kept
between restarts. `bash scripts/reset.sh` starts from zero and asks for confirmation.

Open http://localhost:5173. `/` shows the landing page, `/verifier` is the public
verification page, "Espace acteur" opens the Google login.

The manual test steps (accounts, clicks, expected results) are in
`docs/TEST_GUIDE.md` (French).

Advanced/manual runs (without `dev.sh`): install dependencies with
`cd contracts && forge build`, `cd backend && cargo build`, `cd frontend && npm ci`.
The backend reads `DATABASE_URL`, `GOOGLE_CLIENT_ID`, `ADMIN_EMAIL`, `APP_ENV`,
`RPC_URL`, `CHAIN_ID`, `CONTRACT_ADDRESS`, `SITE_URL`, `PORT`, `COOKIE_SECURE=false`;
the frontend reads `VITE_API_URL`, `VITE_RPC_URL`, `VITE_CHAIN_ID`,
`VITE_CONTRACT_ADDRESS`, `VITE_GOOGLE_CLIENT_ID`, `VITE_SITE_URL`. The full production
value list is in `docs/DEPLOY_SEPOLIA.md`.

## 5. Seed and demo scripts (test accounts)

Test accounts (local Anvil default accounts, public keys — local only):

| Role | Anvil account | Address | Seeded email |
|---|---|---|---|
| Admin / contract owner | 0 | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | `ADMIN_EMAIL` |
| Cooperative (COOP-001) | 1 | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | `coop@trace.local` |
| Transporter (TRN-001) | 2 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | `transporter@trace.local` |
| Seller (SEL-001) | 3 | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` | `seller@trace.local` |

- `scripts/seed.sh` grants the on-chain roles from the admin key and inserts the approved
  actors and one product sheet in PostgreSQL. Override the emails with
  `DEMO_COOP_EMAIL`, `DEMO_TRANSPORTER_EMAIL`, `DEMO_SELLER_EMAIL` if you want to log in with
  your own Google accounts.
- `scripts/demo.sh` runs the full journey on chain (create carton with 2 units, order,
  accept, release, pickup, logistic step, delivery, reception, open, sell) and prints every
  transaction hash; with `BACKEND_URL` set it also verifies the sold code through
  `POST /api/verify` and checks for `SOLD`.
- `scripts/e2e-anvil.sh` runs everything from a fresh chain on temporary ports: deploy,
  backend with a fast indexer, seed, demo, refusal checks (wrong wallet, skipped step, fake
  code, cancelled carton) and an indexer-vs-chain count. It needs an empty PostgreSQL
  database in `DATABASE_URL`:

```bash
createdb -h 127.0.0.1 -p 55432 -U postgres trace_e2e
DATABASE_URL=postgres://postgres@127.0.0.1:55432/trace_e2e RPC_PORT=18545 API_PORT=18080 \
  bash scripts/e2e-anvil.sh
```

- `scripts/e2e-ui.sh` runs Playwright browser tests on a fresh Anvil chain, a test database,
  the real backend and the Vite frontend. A local test wallet provider simulates MetaMask
  and locally signed ID tokens with a test JWKS simulate Google (no login bypass in
  production code). It covers onboarding, admin approval, product, carton, order, transport,
  reception, sale and public verification, plus fake code, wrong wallet, rejected
  transaction and refused camera. It needs an EMPTY database:

```bash
cd frontend && npx playwright install chromium && cd ..
createdb -h 127.0.0.1 -p 55432 -U postgres trace_ui
DATABASE_URL=postgres://postgres@127.0.0.1:55432/trace_ui bash scripts/e2e-ui.sh
```

  Screenshots (360 px and desktop, light and dark) are written to `docs/screenshots/`
  (gitignored).

- Production mode is the default (fail closed): if `APP_ENV` is unset or empty, the
  backend uses production mode and refuses any non-default `GOOGLE_JWKS_URL` (only the
  real Google certs URL is accepted). For local development set `APP_ENV=development`
  (already in `.env.example`).

## 6. Tests

```bash
export PATH="$HOME/.foundry/bin:$PATH"
cd contracts && forge test
cd ../backend && DATABASE_URL=postgres://postgres@127.0.0.1:55432/traceability cargo test
cd ../frontend && npm run build
```

Expected: 193 Foundry tests pass, 46 backend tests pass (11 unit + 17 api + 9 phase3 +
4 phase4 + 5 phase5), frontend build passes (Vite chunk-size warning only), and 9 Playwright
tests pass with `scripts/e2e-ui.sh`.

## 7. Structure

```
contracts/  Solidity contract (Traceability.sol), Foundry tests, shared hash vector
backend/    Axum API, SQLx migrations, Google auth, wallet linking, indexer, verifier
frontend/   React app: landing, verifier, login/onboarding, admin and role dashboards
docs/       SPEC, PROGRESS, DECISIONS, SECURITY, CREDITS, DEPLOY_SEPOLIA, screenshots/
scripts/    dev.sh, reset.sh, seed.sh, demo.sh, e2e-anvil.sh, e2e-ui.sh
frontend/e2e/  Playwright tests, test wallet helper, fake GIS script, test JWKS server
```
