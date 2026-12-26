# PROGRESS

## Current phase
Phase 7 — DONE. Browser E2E tests (Playwright) added after Phase 7. Waiting for the user's manual test.

## Done tasks
- Phase 0: tools checked, skeleton created, memory files, builds pass.
- Phase 1:
  - Removed Counter sample.
  - Installed OpenZeppelin Contracts v5.7.0 (commit cab19933c33c2ad1d4c7a84864a3601dddfd16f3) in `contracts/lib/openzeppelin-contracts` (no `.git`).
  - Pinned solc 0.8.39 and remapping in `contracts/foundry.toml`.
  - Added the user's extra rules to `docs/SPEC.md` section 5 and to `docs/DECISIONS.md`.
  - Wrote `contracts/src/Traceability.sol` (Ownable2Step, roles, cartons, orders, disputes, units, History event).
  - Wrote tests: `Base.t.sol` (fixtures + test-only harness), `ActorCarton.t.sol` (32), `Order.t.sol` (75), `Dispute.t.sol` (22), `Unit.t.sol` (35), `Flow.t.sol` (5), `ForceCancel.t.sol` (22). 191 tests.
  - Fix 1 (stuck orders): `forceCancelOrder(orderId)` (admin only) added to contract, SPEC section 5 and DECISIONS; action `ORDER_FORCE_CANCELLED`.
  - Fix 2 (role change): `lastRole` mapping; `setActor` refuses a removed wallet with another role (`RoleMismatch`); SPEC section 5 and DECISIONS updated.
  - `forge test`: 191 passed, 0 failed. `forge coverage`: src/Traceability.sol 100% lines, statements, branches and functions.
- Phase 2:
  - Added backend dependencies (exact versions in `backend/Cargo.toml`, lock file committed).
  - Migration `backend/migrations/20261224000001_init.sql`: `users`, `sessions`, `wallet_nonces`, `actor_requests`, `public_id_counters`. Unique partial index on active wallet; one request per user.
  - `backend/src/config.rs`: env config (`DATABASE_URL`, `GOOGLE_CLIENT_ID`, `ADMIN_EMAIL`, `SITE_URL`, `CHAIN_ID`, optional `GOOGLE_JWKS_URL`, `COOKIE_SECURE`). `.env.example` updated.
  - `backend/src/auth/google.rs`: Google ID token check (RS256, JWKS by `kid` with cache, issuer, audience, expiry, verified email).
  - `backend/src/auth/session.rs`: random session token (stored as SHA-256), CSRF token, cookies, `CurrentUser` and `AdminUser` extractors.
  - `backend/src/wallet_msg.rs`: address and tx hash validation, EIP-4361 message, EIP-191 signature check with alloy-primitives.
  - Routes: `POST /api/auth/google`, `GET /api/auth/me`, `POST /api/auth/logout`, `POST /api/wallet/nonce`, `POST /api/wallet/verify`, `POST /api/onboarding`, `GET /api/admin/requests`, `POST /api/admin/requests/{id}/approve`, `/reject`, `/suspend`, `GET /api/health`; CSRF middleware; CORS for `SITE_URL`.
  - Tests `backend/tests/api.rs`: 17 tests, all pass (`cargo test`). `cargo build` has 0 warnings.
  - Smoke test: binary started on `127.0.0.1:18080`, migrations applied, `GET /api/health` -> 200 `{"status":"ok"}`, `GET /api/auth/me` without cookie -> 401 `{"error":"unauthorized","message":"not_signed_in"}`.
- Phase 3:
  - Migration `backend/migrations/20261224000002_phase3.sql`: `indexer_state`, `chain_events` (unique `tx_hash` + `log_index`), `used_tx_hashes`, `unit_verifications`, `alerts`.
  - `backend/src/chain.rs`: `ChainClient` trait + `RpcChain` (JSON-RPC over existing `reqwest`, no new dependency): `eth_chainId`, `owner()`, `eth_getTransactionReceipt`, `eth_blockNumber`, `eth_getLogs`, `units(bytes32)`, `cartons(uint256)`. `HistoryEvent::decode`.
  - `backend/src/codes.rs`: 16 random bytes (`getrandom`) -> 26-char Crockford Base32; normalize input (spaces/hyphens ignored, uppercase, I/L->1, O->0); hash = keccak256 of the canonical ASCII code. `POST /api/codes/generate` returns `{codes, hashes}` once for an approved cooperative; codes are never stored or logged.
  - Shared test vector `contracts/test/vectors/code_hash_vector.json` read by `contracts/test/HashVector.t.sol` and by the Rust test `codes::tests::shared_rust_solidity_hash_vector`.
  - `backend/src/admin_tx.rs`: approve/suspend/reactivate verify the `tx_hash` on chain: chain id, successful receipt, contract address, sender is contract owner, `History` event with `ACTOR_SET` (approve/reactivate) or `ACTOR_REMOVED` (suspend) for the actor wallet and role. `used_tx_hashes` refuses a reused hash (`tx_hash_already_used`, 409).
  - `POST /api/admin/requests/{id}/reactivate`: suspended actor, same wallet and role only; keeps public ID.
  - `backend/src/verify.rs` + `POST /api/verify`: public, rate limited (60 s fixed window per IP, `VERIFY_RATE_LIMIT`, default 30 -> 429 `too_many_requests`). Reads `units` and `cartons` from the contract every time (works when the indexer is late). Result order: CANCELLED, BLOCKED, NOT_ACTIVATED, SOLD, ORIGINAL; UNKNOWN when unit does not exist. History from `chain_events`. Holder/origin show business name, public ID, role and wallet; never email.
  - Anti-copy: sold unit verified more than `VERIFY_SOLD_THRESHOLD` (default 3) times, or any unit more than `VERIFY_ANY_THRESHOLD` (default 20) times -> `warning`/`anti_copy_alert` true and an `alerts` row.
  - `backend/src/indexer.rs`: `poll_once` scans blocks in batches, inserts with `ON CONFLICT (tx_hash, log_index) DO NOTHING`, saves `last_block` in the same DB transaction per batch. Background loop started in `main.rs`. `main.rs` serves with `into_make_service_with_connect_info::<SocketAddr>()`.
  - Tests: `backend/tests/common/mod.rs` (`MockChain`), `backend/tests/api.rs` updated (17 tests), `backend/tests/phase3.rs` (9 tests: verify order/precedence/no email, contract state with late indexer, rate limit 429, anti-copy thresholds, codes rules, admin tx failures, suspend/reactivate/same-role/hash reuse, indexer restart/duplicates/missed blocks). Unit tests in `chain.rs` (3) and `codes.rs` (4).
  - `cargo test`: 33 passed, 0 failed (7 unit + 17 api + 9 phase3). `forge test`: 193 passed, 0 failed (191 + 2 HashVector). `cargo build`: 0 warnings.
- Phase 4:
  - Backend support (migration `backend/migrations/20261224000003_phase4.sql`): `product_sheets` table; `POST /api/products` (approved cooperative, content hash `keccak256("v1\n<name>\n<description>\n<origin>")`, new content = new version), `GET /api/products?cooperative=...` and `GET /api/products/{hash}` public; `GET /api/actors` public list of approved actors without email. Tests `backend/tests/phase4.rs` (4).
  - Frontend dependencies added with exact versions: wagmi 3.7.12, viem 2.58.15, @tanstack/react-query 5.108.9, motion 15.0.3, lenis 1.3.32, qrcode 1.5.4, html5-qrcode 2.3.9, @types/qrcode 1.5.6 (React 19.3.1, Vite 8.4.6, TypeScript 7.1.2, Tailwind 4.3.5 unchanged).
  - Frontend source: `src/config.ts` (Anvil chain from env, wagmi config), `src/api.ts` (fetch with cookies + CSRF, French error messages), `src/abi.ts` (generated from contract artifact), `src/chain.ts` (chain reads, labels), `src/useChainData.ts` (5 s polling + actors), `src/wallet-ui.tsx` (MetaMask connect, network check/switch/add chain, tx states, French contract error messages), `src/action.tsx`, `src/ui.tsx`, pages `Auth.tsx`, `AdminDashboard.tsx`, `CooperativeDashboard.tsx`, `TransporterDashboard.tsx`, `SellerDashboard.tsx`, `OrderParts.tsx`, `App.tsx`, `main.tsx`.
  - Login with Google Identity Services (ID token -> `POST /api/auth/google`), wallet link by signing the backend EIP-4361 message with `personal_sign`, onboarding form with the three roles, pending/rejected/suspended status page.
  - Admin dashboard: requests by status (pending/approved/suspended/rejected/all); approve calls `setActor` in MetaMask then sends the tx hash to `POST /api/admin/requests/{id}/approve`; reject with optional reason (no tx); suspend calls `removeActor` then POST suspend; reactivate calls `setActor` with the same role then POST reactivate; orders section lists active on-chain orders and calls `forceCancelOrder(orderId)`.
  - Cooperative dashboard: product sheets (create/list), create carton (POST `/api/codes/generate`, then `createCarton`; codes shown once in a modal, never logged, discarded if the tx fails), cancel carton, sender order actions (accept with exact carton selection, reject, release), dispute resolution.
  - Transporter dashboard: decline transport, confirm pickup, add logistic step (type + place, 64-byte check), confirm delivery, report problem.
  - Seller dashboard: create order (approved sender + transporter selects from `/api/actors`), buyer actions (cancel, confirm reception), resale sender actions, open received carton, list units with mark sold / offer / cancel offer / accept offered unit, report problem.
  - All data is read from the Anvil contract with viem and from the backend; no mock data. Contract writes are signed by the user in MetaMask; the backend holds no private key.
  - `contracts/foundry.toml`: enabled `optimizer = true`, `optimizer_runs = 200` (build setting only). Unoptimized runtime bytecode exceeded 24,576 bytes and could not deploy on default Anvil. After the change: runtime 15,892 B, initcode 16,165 B, `forge test` still 193 passed.
  - Checks: `cd frontend && npm run build` passes (Vite warning only about a chunk > 500 kB); `npm run dev` on 127.0.0.1:5173 serves HTTP 200; `forge test` 193 passed; `cargo build` 0 warnings; `cargo test` 37 passed, 0 failed (7 unit + 17 api + 9 phase3 + 4 phase4). Real Anvil smoke test with viem: deployed contract, ran a full flow with cast (actors, carton, order, pickup, reception, open, mark sold), then viem reads returned `counts 1 1 carton 1 state 3 activated true units 1 order 1 state 5 unit sold true`.

- Phase 5:
  - Migration `backend/migrations/20261224000004_phase5.sql`: `verification_scans` (one row per `code_hash` + `scan_id`), `saved_products` (unique `user_id` + `code_hash`), `reports` (`user_id` nullable, `code_hash`, `carton_id`, `cooperative_address`, `message`, `created_at`).
  - `POST /api/verify` accepts optional `scan_id` (1..100 printable ASCII chars; else 400 `invalid_scan_id`). The same `scan_id` for the same code does not increment `unit_verifications` or trigger alerts (page refresh). A new `scan_id` counts as a new scan. Calls without `scan_id` keep the old behaviour.
  - `backend/src/routes/customer.rs`: `POST /api/customer/saved` and `GET /api/customer/saved` (signed-in user, unit must exist on chain, idempotent), `POST /api/reports` (public, login optional, message max 500, unknown code accepted with null carton/cooperative), `GET /api/cooperative/reports` and `GET /api/cooperative/alerts` (approved cooperative only, own wallet only, never reporter identity or email).
  - Frontend `pages/VerificationPage.tsx` at `/verifier`: reads code from `location.hash`, removes it with `history.replaceState`, then calls `POST /api/verify` with a `scan_id` kept in `sessionStorage` per code (refresh reuses it, a new scan or re-entry creates a new one). Camera scan with `html5-qrcode` (`facingMode: environment`); refused/missing camera shows a French message and manual entry always works. Result shown as a stamped seal (green/amber/red) with origin, holder, vertical history timeline, optional Google login, save product and report suspicious product.
  - Frontend `pages/CustomerSpace.tsx`: signed-in Google user without actor request gets an "Espace client" with saved products, a link to the verifier, and an "Inscrire mon activité" button that opens the existing wallet-link/onboarding flow. Existing actor flow is unchanged after that button.
  - `pages/CooperativeDashboard.tsx`: QR codes are generated only in the carton creation modal with `qrcode.toDataURL` using `SITE_URL/verifier#<code>` (`VITE_SITE_URL`, default `window.location.origin`); printable sheet with product name and carton id, print CSS (`@media print`), `beforeunload` warning and confirm on close, copy/print buttons. New "Signalements et alertes" section lists client reports and anti-copy alerts from the two cooperative endpoints.
  - `frontend/src/config.ts`: `SITE_URL`, `verifierUrl(code)`. `frontend/src/index.css`: print sheet rules and seal animation. `.env.example`: `VITE_SITE_URL=http://localhost:5173`.
  - Tests `backend/tests/phase5.rs` (4): refresh with same `scan_id` not counted then new `scan_id` counted + invalid ids; saved products auth/existing code/idempotent; anonymous and logged-in reports visible only to the owning cooperative and no identity leak; cooperative alerts own only.
  - Checks: `cargo build` 0 warnings; `cargo test` 41 passed, 0 failed (7 unit + 17 api + 9 phase3 + 4 phase4 + 4 phase5). `npm run build` passes (Vite chunk warning only). Dev server serves `/`, `/verifier`, `/verifier/` with HTTP 200.
  - Audit before Phase 6: the first Phase 5 build used `trace-scan-id:<normalized code>` in `sessionStorage`, which stored the raw code key. Fixed: key is now `trace-scan-id:<sha256(canonical code)>`; old raw-code keys are purged on load. The backend now stores only `sha256(scan_id)` in `verification_scans.scan_id`. Test `no_raw_unit_code_is_stored_or_returned` checks all Phase 5 tables, `unit_verifications`, and the API responses; `cargo test` now 42 passed, 0 failed (7 + 17 + 9 + 4 + 5).

## Phase 6 baseline (before design)
- Baseline test counts before Phase 6: `forge test` 193 passed, 0 failed; `cargo test` 42 passed, 0 failed (7 unit + 17 api + 9 phase3 + 4 phase4 + 5 phase5); `npm run build` passes. Git tag `before-design`.

## Phase 6 (design only) — DONE
- No contract, API, database, business logic or security change. Same palette, fonts and SPEC section 7 rules. No new dependency added.
- Design system: motion tokens (`--dur-quick` 150 ms, `--dur-calm` 200 ms) in `frontend/src/index.css`; `Modal` uses the MIT Transitions.dev modal open/close CSS plus Escape key and backdrop close; `Button` press scale (transform only); new own `Skeleton`, `Toast`, `Tabs` in `ui.tsx`; `Reveal` (motion, reduced-motion safe) and own `BarChart` / `StatCard` in `components/`.
- Landing page (`pages/Landing.tsx`, lazy-loaded): hero with animated carton, own soft background glow (one effect), scroll journey with SVG route that draws itself (motion `useScroll` + `pathLength`, static full path under reduced motion), 4 stop cards that reveal on scroll, counters from real data only (contract `cartonCount`/`orderCount` via viem, approved actors via `/api/actors`; shows `—` when unavailable; verification count is not public so it shows a note, not a fake number), Lenis smooth scroll only when reduced motion is off. App shows Landing for visitors at `/`; "Espace acteur" opens the Google login page, which has a "Retour à l'accueil" link. `/verifier` is still routed first.
- Verification page: `VerificationPage` is lazy-loaded and `html5-qrcode` is imported only when the user opens the camera (verifier chunk 14.9 kB gzip 5.8 kB; camera chunk separate). Seal stamp animation kept as the one strong moment (42 ms result readable immediately, label text in seal). History timeline items reveal on scroll with motion (reduced motion off).
- Login/onboarding: two-step stepper (`StepProgress`), rise-in on pages, customer space unchanged logic.
- Dashboards: calm 150-200 ms transitions; real-data stock cards and bar charts (cartons by state, orders by state) on cooperative, seller, transporter and admin dashboards; admin status filter uses the own `Tabs` component. No decoration hides data.
- Credits: `docs/CREDITS.md` lists each component with source URL, license and file, plus the sources checked but not copied (hover.dev, bencho.dev, evilcharts.com, originkit.dev, other transitions.dev items) and their reasons.
- Checks: `npm run build` passes after each page commit (Vite chunk-size warning only, from wagmi/viem); `forge test` 193 passed, 0 failed; `cargo test` 42 passed, 0 failed (same as baseline). Tag `after-design`.
- Not browser-verified: landing visuals, scroll route drawing, counter animation, Lenis scroll, modal/toast/tab animation, seal look, charts layout on mobile, dark/light contrast, camera capture. The dev server was started and served `/` and `/verifier` with HTTP 200.

## Phase 7 (without Sepolia deployment) — DONE
- `docs/SECURITY.md`: review against SPEC sections 5 and 6 with evidence for each rule and 12 known limits (physical genuineness cannot be proven, in-memory rate limit, no email alerts, no CSP, local dev keys are public, etc.).
- `scripts/seed.sh`: grants on-chain roles for Anvil accounts 1/2/3 from the admin key and inserts approved actors (COOP-001, TRN-001, SEL-001) and a product sheet in PostgreSQL (emails overridable with DEMO_*_EMAIL).
- `scripts/demo.sh`: full journey on chain with test actors, prints every tx hash; with BACKEND_URL also verifies the sold code via `POST /api/verify`.
- `scripts/e2e-anvil.sh`: fresh Anvil on temporary ports, deploy, backend with 200 ms indexer, seed, demo, refusal checks (wrong wallet, skipped step, fake code UNKNOWN, cancelled carton CANCELLED), indexer-vs-chain count. Run result: E2E PASSED; 18 chain History logs = 18 `chain_events` rows; verify returned `SOLD` with `CARTON_CREATED`, `CARTON_OPENED`, `UNIT_SOLD` and origin COOP-001 / holder SEL-001.
- `README.md`: exact commands from a clean clone (install, env, database incl. temp cluster recipe, Anvil + deploy, backend, frontend, seed/demo/e2e scripts, tests, structure).
- `docs/DEPLOY_SEPOLIA.md`: prepared deployment steps and env values; NOT executed, no key requested.
- Final checks after Phase 7: `forge test` 193 passed, 0 failed; `cargo test` 42 passed, 0 failed (same counts as the `before-design` baseline); `npm run build` passes.

## Browser E2E tests (Playwright) — DONE
- Production guard, fail closed: new `APP_ENV` setting. If `APP_ENV` is unset or empty it is treated as `production` (`resolve_app_env`); production mode refuses any `GOOGLE_JWKS_URL` other than the default Google certs URL (`validate_jwks_url`). Local setup: `.env.example` sets `APP_ENV=development`; `scripts/e2e-ui.sh` sets `APP_ENV=test`. 4 unit tests in `backend/src/config.rs`, including `unset_or_empty_app_env_fails_closed_as_production`. Also fixed config parsing: an empty `GOOGLE_JWKS_URL=` now falls back to the default instead of an empty URL.
- Playwright 1.66.1 (dev dependency, exact) with Chromium installed locally. `frontend/playwright.config.ts`, `frontend/e2e/helpers.ts`, `frontend/e2e/flow.spec.ts`, `frontend/e2e/jwks-server.mjs`, fixture test RSA key `frontend/e2e/fixtures/test-rsa-key.pem` (test only).
- Test wallet: injected EIP-1193 provider (`window.ethereum`) forwards requests to a Node binding; viem signs with Anvil default keys; preflight `eth_call` decodes contract custom errors; a flag makes `eth_sendTransaction` reject with code 4001. No login bypass or test hook in production code.
- Google: `accounts.google.com/gsi/client` is intercepted with a fake button returning a locally RS256-signed ID token; the backend fetches the public key from the local test JWKS server (`GOOGLE_JWKS_URL`, `APP_ENV=test`). Admin email `admin@test.local`.
- `scripts/e2e-ui.sh`: fresh Anvil (18546), deploy, JWKS server (18082), backend with 200 ms indexer, Vite dev server (5173), then Playwright. Needs an existing EMPTY PostgreSQL database (`DATABASE_URL`). Real run result: 9 Playwright tests passed; full flow through the UI (onboarding 3 roles, admin approval via MetaMask tx, product, carton, order, accept/release, pickup, logistic step, delivery, reception, open carton, sale) plus errors (fake code UNKNOWN, wrong wallet Unauthorized, rejected transaction, refused camera) and public verifier via `/verifier#<code>`.
- Screenshots: 18 pages/states × 360/1440 × light/dark = 72 PNG in `docs/screenshots/` (gitignored). Capture helper checks horizontal page overflow and clipped header children at 360 px.
- Bugs found and fixed from tests/screenshots:
  1. Verifier did not react to a same-page fragment navigation (`/verifier#<code>` while `/verifier` was already open): the code stayed in the address bar and the page did not verify. Now a `hashchange` listener processes the fragment and strips it.
  2. Refused camera showed the generic failure message because `html5-qrcode` rejects with a plain string, not the DOMException. `cameraErrorMessage` now inspects both object and text.
  3. Empty `GOOGLE_JWKS_URL=` (from `.env.example`) produced an empty JWKS URL; now falls back to Google default.
  4. Mobile 360 px header: actor dashboard header wrapped to 3 rows, landing "Espace acteur" and "Vérifier" were clipped. Header now stays on one row on mobile (user info hidden below `sm`), landing hides the secondary "Vérifier" link below `sm`; CTA heading uses `text-balance`.
  5. French labels: Status page showed raw role/status (`cooperative`, `approved`) and the cooperative footer showed `Statut : approved`; now French labels.
- Frontend lazy vendor note: no production code test hooks; test-only fixtures stay in `frontend/e2e/`.

## Easy local start and manual test — DONE
- `scripts/dev.sh`: one command for local development. Checks tools (`forge`, `anvil`, `cast`, `cargo`, `node`, `npm`, `psql`, `initdb`, `pg_ctl`, `createdb`, `curl`) and `.env`, with a clear message for each missing tool or value. Starts PostgreSQL (local cluster `.dev/pgdata`, port 55432, socket in `/tmp` because the project path makes the socket path longer than 107 bytes), starts Anvil with `--state .dev/anvil-state.json`, deploys the contract at the first start and reuses it later (`.dev/contract-address`, checked with `cast code`), builds and starts the backend and frontend with the contract address passed as `CONTRACT_ADDRESS` and `VITE_CONTRACT_ADDRESS`, prints the URLs. `Ctrl+C` stops frontend, backend, Anvil (state dumped) and PostgreSQL cleanly.
- State kept between restarts: PostgreSQL data, Anvil blocks/balances/contract, deployed address, logs in `.dev/` (gitignored). `scripts/reset.sh` asks for confirmation (`yes`; any other answer cancels), stops recorded services and deletes `.dev/`.
- `.env.example` now needs only `GOOGLE_CLIENT_ID` and `ADMIN_EMAIL`; optional port overrides (`RPC_PORT`, `API_PORT`, `WEB_PORT`, `PG_PORT`). `dev.sh` sets `APP_ENV=development`, `COOKIE_SECURE=false`, `DATABASE_URL`, `SITE_URL`, `VITE_*`.
- `docs/TEST_GUIDE.md` (French): preparation (Google OAuth client, 4 Google accounts, MetaMask Anvil accounts, `.env`), start/stop/reset, the full manual journey with account, clicks and expected results, refusal cases, persistence.
- Run tests of the scripts:
  - Missing `.env`, empty `GOOGLE_CLIENT_ID`, empty `ADMIN_EMAIL`, missing tools: each prints its clear error and exits 1.
  - Fresh start (no `.dev`): created cluster and database, Anvil, deployed at `0x5FbDB2315678afecb367f032d93F642f64180aa3`, backend health OK, frontend 200, Vite served `VITE_CONTRACT_ADDRESS` = the deployed address, `POST /api/verify` with a fake code returned `UNKNOWN`. Inserted a marker row in PostgreSQL and sent 1 ETH on chain, then sent SIGINT to the process group: all processes stopped, ports free, `anvil-state.json` written, PostgreSQL stopped.
  - Restart: PostgreSQL reused, Anvil resumed at block 2 with the 1 ETH balance, contract reused (`Reusing deployed contract ...`), DB marker still present, health OK, SIGINT stopped everything cleanly without error.
  - `reset.sh`: `no` cancelled (`.dev` kept), `yes` stopped services and deleted `.dev`.
- All tests after the changes: `forge test` 193 passed, 0 failed; `cargo test` 46 passed (11 unit + 17 api + 9 phase3 + 4 phase4 + 5 phase5); `npm run build` passes (Vite chunk-size warning only); `scripts/e2e-anvil.sh` E2E PASSED (18 chain events = 18 rows); `scripts/e2e-ui.sh` 9 Playwright tests passed.
- Not done: real Google sign-in and real MetaMask extension are still to test by hand (guide written for this); no deployment.

## Logo and README — DONE (redesign step 2)
- Original SVG logo `frontend/public/logo.svg` (argan nut, ink, saffron accent); used in `BrandMark`, favicon and README; credited in `docs/CREDITS.md`.
- `README.md` rewritten in French with Mermaid diagrams that match the real code: architecture, carton journey sequence with the exact contract function names, order state machine, and database ER diagram from the migrations. Test counts updated.

## Security attacker review — DONE (redesign step 3)
- Baseline before changes: `forge test` 193 passed, 0 failed; `cargo test` 46 passed (11 unit + 17 api + 9 phase3 + 4 phase4 + 5 phase5); `npm run build` passes.
- Re-read `Traceability.sol`, `admin_tx.rs`, auth (Google/session), wallet linking, verification, indexer, reports and chain client as an attacker; findings and what was not fixed are in `docs/SECURITY.md` (section "Attacker review").
- Four bugs, each with a failing test written first and then fixed:
  1. Verification history showed a sibling unit's `UNIT_SOLD` in the history of an unsold unit (`verify.rs` query). Now carton events need zero `code_hash`, unit events match the verified `code_hash`. Test `verify_history_keeps_carton_events_and_only_own_unit_events`.
  2. Public `POST /api/reports` had no rate limit. Now covered by the per-IP limiter (`reports:` bucket, `VERIFY_RATE_LIMIT`). Test `public_reports_are_rate_limited`.
  3. Rate limiter map never dropped expired entries. Now pruned in `check()`. Unit test `expired_rate_limit_entries_are_pruned`.
  4. Contract `addStep` had no bound on `stepType`. New error `StepTypeTooLong`, limit 64 bytes like `place`. Tests `test_addStep_revertsWhenStepTypeTooLong` and `test_addStep_success_stepTypeOf64Bytes`; `frontend/src/abi.ts` regenerated (195 Foundry tests now).
- Not fixed, documented: client-controlled `scan_id` can suppress anti-copy count (Phase 5 spec), JWKS cache has no TTL, indexer does not rewind on reorg, `/api/auth/google` has no rate limit.
- Checks after fixes: `forge test` 195 passed, 0 failed; `cargo test` 50 passed, 0 failed (13 unit + 17 api + 10 phase3 + 4 phase4 + 6 phase5); `npm run build` passes (Vite chunk warning only). No test removed or weakened.

## Visual redesign — DONE (Direction A « Le carnet »)
- No app logic, API, contract or security change. No deployment, no new npm dependency.
- Step 1–2: `docs/DESIGN_DIRECTIONS.md` (12 generic/AI-made points, studied references, verified photo licenses, two directions), `docs/mockups/` with mockups and assets.
- Step 3–4 (applied): Direction A « Le carnet » on all pages. Tokens in `frontend/src/index.css` (Tailwind v4 `@theme inline`, light + dark CSS vars), fonts Newsreader / Work Sans / IBM Plex Mono / Caveat in `frontend/index.html`, `ui.tsx` and `Charts.tsx` rewritten, `Landing.tsx` editorial story of an example argan oil bottle (credited CC BY-SA photo, own bottle/arrow SVGs, round « Exemple » stamp, live real-data strip, 4-step journey, product label with example QR, honest limits), `VerificationPage.tsx` with a big round stamp (`role="img"`, aria-label « Résultat : … »; labels ORIGINAL/SOLD/NOT_ACTIVATED/BLOCKED/CANCELLED/UNKNOWN unchanged), `App.tsx`, `Auth.tsx`, dashboards, `OrderParts.tsx`, `CustomerSpace.tsx`, `wallet-ui.tsx`, `action.tsx` converted to token classes (no hard-coded hex classes left), masthead header with double rule.
- Photos used in the app: `frontend/public/photos/coop-women-bw.jpg` (Catalin Dordea, CC BY-SA 4.0, Wikimedia Commons) and `qr-exemple.png`; credit visible on the landing and in the footer; `docs/CREDITS.md` updated (photos, fonts, own illustrations).
- E2E test selector updated: admin card `div.rounded-2xl` -> `div[data-card]`; no assertion removed or weakened.
- Screenshots checked (72 regenerated, 360/1440, light/dark) and 4 layout defects fixed: admin/seller/cooperative/transporter dashboards and auth pages restyled to the new tokens; landing bottle sketch covered the photo caption (caption padding); order stepper overflowed on 360 px (now 2/4/7-column responsive grid); landing header CTA fits 360 px.
- Checks: `forge test` 195 passed, 0 failed; `cargo test` 50 passed, 0 failed (13 unit + 17 api + 10 phase3 + 4 phase4 + 6 phase5); `npm run build` passes (Vite chunk-size warning only); `scripts/e2e-ui.sh` 9 Playwright tests passed with no layout issue; `scripts/e2e-anvil.sh` E2E PASSED (18 chain events = 18 rows); clean-clone check passed: fresh `git clone` to /tmp, `npm ci` + `npm run build` OK, `forge test` 195 passed, `cargo test` 50 passed against a new empty database (`trace_clone`).

## Results file (automated proof) — DONE
- `GOOGLE_CLIENT_ID` was empty in `.env`, so no manual run and no login bypass. All automated tests were rerun and passed: `forge test` 193, `cargo test` 46, `npm run build`, `scripts/e2e-anvil.sh` E2E PASSED (18 = 18), `scripts/e2e-ui.sh` 9 Playwright tests passed (1.1 min, 72 screenshots regenerated).
- `docs/RESULTS.md` (French): test results, the 5 required features with proof each, 24 main screenshots copied to `docs/images/` (committed, unlike gitignored `docs/screenshots/`). Clearly states real Google login, real MetaMask and real camera were not tested by hand.

## Next task
- Wait for the user's manual test and feedback. Sepolia deployment only after explicit OK.
- How to test Phase 5 by hand:
  1. Use the Phase 4 setup (Anvil, deployed contract, backend, frontend) and add `VITE_SITE_URL=http://localhost:5173` to the frontend env. Restart the backend so migration `20261224000004_phase5.sql` applies.
  2. Log in as an approved cooperative, create a carton: the modal shows QR images, codes, product and carton id. Click "Imprimer la planche" to check the print preview (only the sheet prints). Reload or close the tab: the browser warns before leaving.
  3. Open one QR URL (`http://localhost:5173/verifier#<code>`) in a private window: the code disappears from the address bar, the result seal and history show without login. Reload the page: no new scan is counted (verify in DB `unit_verifications`).
  4. Block or refuse camera access: a French message appears and manual code entry works. Enter the code manually and verify.
  5. On the result, click "Signaler ce produit comme suspect" (without login). Log in with Google as a customer (no actor request): you land in "Espace client"; save a product from the verifier and see it in the list. Log in as the cooperative and open "Signalements et alertes": the report appears; trigger 4 scans of a sold unit to see the anti-copy alert (after the configured threshold).
- How to test Phase 4 by hand:
  1. Copy `.env.example` to `.env` and fill backend values (`DATABASE_URL`, `GOOGLE_CLIENT_ID`, `ADMIN_EMAIL`, `SITE_URL=http://localhost:5173`, `RPC_URL=http://127.0.0.1:8545`, `CONTRACT_ADDRESS`) and frontend values (`VITE_API_URL=http://localhost:8080`, `VITE_RPC_URL=http://127.0.0.1:8545`, `VITE_CHAIN_ID=31337`, `VITE_CONTRACT_ADDRESS`, `VITE_GOOGLE_CLIENT_ID`). For plain HTTP dev you can set `COOKIE_SECURE=false`.
  2. Start Anvil on 8545 (default), deploy: `cd contracts && export PATH="$HOME/.foundry/bin:$PATH" && forge create src/Traceability.sol:Traceability --private-key <anvil-key> --rpc-url http://127.0.0.1:8545 --broadcast --constructor-args <owner-address>`; use the `Deployed to` address for `CONTRACT_ADDRESS` and `VITE_CONTRACT_ADDRESS`.
  3. Create the database `traceability`, start backend: `cd backend && DATABASE_URL=... GOOGLE_CLIENT_ID=... ADMIN_EMAIL=... CONTRACT_ADDRESS=... cargo run`.
  4. Start frontend: `cd frontend && npm run dev`. Open http://localhost:5173, sign in with the admin Google account, connect MetaMask on Anvil (chain 31337; use the deployer account as contract owner), then sign in other Google accounts, link Anvil test accounts, onboard, approve, and run the cooperative -> transporter -> seller flow.

## Open problems
- The system PostgreSQL on localhost:5432 rejected `postgres:postgres` (password authentication failed). I did not change the system database. I verified Phase 2 with a temporary PostgreSQL cluster on port 55432 (`initdb` + `pg_ctl`, trust auth). To run the backend locally, put real credentials in `.env` `DATABASE_URL` and create the database `traceability`. To recreate a temporary test cluster:
  - `initdb -D /tmp/trace-pg -U postgres --auth=trust -E UTF8`
  - `pg_ctl -D /tmp/trace-pg -o "-p 55432 -k /tmp -h 127.0.0.1" -l /tmp/trace-pg.log start`
  - `createdb -h 127.0.0.1 -p 55432 -U postgres traceability`
  - `cd backend && DATABASE_URL=postgres://postgres@127.0.0.1:55432/traceability cargo test`
- Note: `openCarton` activated guard cannot be reached through the normal flow (a seller-owned carton is always activated). It is tested with a test-only harness contract in `contracts/test/Base.t.sol` that writes storage directly. The production contract has no test hook.
- Admin `reject` has no on-chain transaction to verify: a pending applicant has no role on chain. Approve, suspend and reactivate verify the `tx_hash` on chain. See `docs/DECISIONS.md` Phase 3.
- `alerts` rows are stored and returned in the verify response, but there is no email or push notification to the cooperative yet (no notification service was requested).
- `SESSION_SECRET` from the Phase 0 `.env.example` is not used (sessions are opaque random tokens stored hashed). It was removed from `.env.example` and noted in `docs/DECISIONS.md`.
- Phase 4/5 not checked in a browser: Google sign-in (needs a real OAuth client id), MetaMask transactions (needs the user's extension), camera scanning, QR print preview and the beforeunload warning were not exercised here. The frontend builds and the dev server serves `/` and `/verifier` with HTTP 200. Phase 5 backend endpoints are covered by Rust integration tests against `MockChain`.
- Live backend + indexer against Anvil (checked): deployed `Traceability` on Anvil 8545, ran 12 transactions (3 `setActor`, `createCarton`, `createOrder`, `acceptOrder`, `releaseToTransporter`, `confirmPickup`, `confirmDelivery`, `confirmReception`, `openCarton`, `markSold`) and compared the 12 on-chain `History` logs with `chain_events`: same count, same block number, log index and tx hash for every event (`block_tx_logindex_match True`), `indexer_state.last_block = 13`, no duplicate rows. Then stopped the backend, sent one more `createOrder` at block 14, restarted the backend: it indexed the missed block (13 rows, `last_block = 14`, match with chain true), `POST /api/verify` returned `result SOLD` with 3 carton/unit history rows.
- Frontend has no URL router yet (not in the locked stack); pages render from session/actor status. Phase 5 will add the `/verifier#<code>` public page.

## Commands that work
- `export PATH="$HOME/.foundry/bin:$PATH"`
- `cd contracts && forge build`
- `cd contracts && forge test`
- `cd backend && cargo build`
- `cd backend && DATABASE_URL=... cargo test` (needs PostgreSQL and the target database)
- `cd backend && DATABASE_URL=... GOOGLE_CLIENT_ID=... ADMIN_EMAIL=... cargo run`
- `cd frontend && npm run build`
- `cd frontend && npm run dev` (open http://localhost:5173)
- `cd contracts && forge create src/Traceability.sol:Traceability --private-key <key> --rpc-url http://127.0.0.1:8545 --broadcast --constructor-args <owner>` (after `anvil`)
- PostgreSQL is active on localhost:5432 (password for user postgres is not known to me).
