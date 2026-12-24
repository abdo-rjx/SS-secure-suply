# PROGRESS

## Current phase
Phase 2 — Backend: migrations, Google auth, wallet linking, onboarding, admin, with tests — DONE (waiting for user "OK" before Phase 3)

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

## Next task
- Wait for user "OK". Then Phase 3: indexer, code generation, verification, alerts, with a test proving Rust and Solidity produce the same hash.

## Open problems
- The system PostgreSQL on localhost:5432 rejected `postgres:postgres` (password authentication failed). I did not change the system database. I verified Phase 2 with a temporary PostgreSQL cluster on port 55432 (`initdb` + `pg_ctl`, trust auth). To run the backend locally, put real credentials in `.env` `DATABASE_URL` and create the database `traceability`. To recreate a temporary test cluster:
  - `initdb -D /tmp/trace-pg -U postgres --auth=trust -E UTF8`
  - `pg_ctl -D /tmp/trace-pg -o "-p 55432 -k /tmp -h 127.0.0.1" -l /tmp/trace-pg.log start`
  - `createdb -h 127.0.0.1 -p 55432 -U postgres traceability`
  - `cd backend && DATABASE_URL=postgres://postgres@127.0.0.1:55432/traceability cargo test`
- Note: `openCarton` activated guard cannot be reached through the normal flow (a seller-owned carton is always activated). It is tested with a test-only harness contract in `contracts/test/Base.t.sol` that writes storage directly. The production contract has no test hook.
- `backend` does not yet verify the admin `tx_hash` on chain (no indexer yet). Format is checked and stored; chain verification comes in Phase 3.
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
