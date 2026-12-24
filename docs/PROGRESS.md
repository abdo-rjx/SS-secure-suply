# PROGRESS

## Current phase
Phase 4 — Frontend: login, onboarding, admin and three role dashboards, connected to Anvil — IN PROGRESS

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

## Next task
- Wait for user "OK". Then Phase 4 (frontend): login, onboarding, admin and three role dashboards, connected to Anvil.
- Phase 4 in progress:
  - Backend support (migration `20261224000003_phase4.sql`): `product_sheets` table; `POST /api/products` (approved cooperative, content hash `keccak256("v1\n<name>\n<description>\n<origin>")`, new content = new version), `GET /api/products/{hash}` public; `GET /api/actors` public list of approved actors without email. Tests `backend/tests/phase4.rs` (4) pass; full `cargo test` 37 passed.
- Phase 4 note: the admin screen needs a `forceCancelOrder` action (call `forceCancelOrder(orderId)` from the admin wallet and submit a transaction hash where the flow asks for one).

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

## Commands that work
- `export PATH="$HOME/.foundry/bin:$PATH"`
- `cd contracts && forge build`
- `cd contracts && forge test`
- `cd backend && cargo build`
- `cd backend && DATABASE_URL=... cargo test` (needs PostgreSQL and the target database)
- `cd backend && DATABASE_URL=... GOOGLE_CLIENT_ID=... ADMIN_EMAIL=... cargo run`
- `cd frontend && npm run build`
- PostgreSQL is active on localhost:5432 (password for user postgres is not known to me).
