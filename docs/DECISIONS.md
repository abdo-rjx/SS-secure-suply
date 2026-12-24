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

## Phase 1
- SPEC addition (user request, written in `docs/SPEC.md` section 5):
  - `createOrder`: sender must be an approved cooperative or seller; transporter must be an approved transporter.
  - `acceptOrder`, `releaseToTransporter` and the confirm functions fail if a party to the order has been removed.
- OpenZeppelin Contracts — `Ownable2Step` and `Ownable` — v5.7.0, commit `cab19933c33c2ad1d4c7a84864a3601dddfd16f3`, vendored in `contracts/lib/openzeppelin-contracts` (directory without `.git`). Reason: latest stable release at install time.
- Solidity — pinned `solc = "0.8.39"` in `contracts/foundry.toml`. Reason: reproducible builds; same compiler that `forge` installed.
- Contract — single contract `Traceability is Ownable2Step` in `contracts/src/Traceability.sol`.
- Roles — `enum Role { None, Cooperative, Transporter, Seller }`; admin is the contract owner only.
  `setActor` refuses to overwrite an existing role (one wallet has one role); admin must `removeActor` first.
- IDs — `uint256` counters starting at 1: `cartonCount`, `orderCount`. Invalid id or 0 reverts with `NotFound`.
- Unit storage — units keyed by `keccak256` code hash: `{cartonId, owner, exists, sold, offeredTo}`. Nothing is deleted. A used hash stays used forever (also after carton cancellation).
- Activation — boolean on the carton. Set to `true` only in `confirmReception`. `openCarton` needs it.
- `confirmReception` also sets `unit.owner = buyer` for the carton units; `openCarton` re-sets the same owner and marks carton `Opened`.
- Dispute — `reportProblem` stores the order state before the dispute in `order.previousState` and sets cartons `Blocked`. `resolveProblem(orderId, true)` restores the order state and carton states: previous `ReadyForPickup` -> cartons `Reserved`; previous `InTransit` or `AwaitingReception` -> cartons `InTransit`. `resolveProblem(orderId, false)` sets order and cartons `Cancelled`.
- `addStep` — `stepType` and `place` are `string`; only `bytes(place).length <= 64` is checked (per spec). No step storage; the `STEP_ADDED` History event carries `abi.encode(stepType, place)`.
- History event — one event for every state change:
  `event History(uint256 indexed cartonId, uint256 indexed orderId, bytes32 indexed codeHash, bytes32 action, address actor, uint64 timestamp, bytes data);`
  `action` is an ASCII code (e.g. `"CARTON_CREATED"`). `data` is ABI-encoded per action; encodings are documented next to the action constants in the contract.
  Reason: matches spec wording ("a history event with carton ID or code hash, order ID, action, actor and block time") and gives the indexer one event to decode.
- `acceptOrder` — rejects duplicate carton ids (second use sees state `Reserved`), not owned cartons, non-InStock cartons, different origins, wrong count, and removed parties.
- Error `NotCartonOrigin(uint256 cartonId, address caller)` (carton origin check) is separate from `NotOriginCooperative(uint256 orderId, address caller)` (order origin check).
- Tests — forge-std `Test`; no enum `assertEq` overload in forge-std, so enum comparisons cast to `uint8`.
- `openCarton` activation guard test — a test-only `TraceabilityHarness` subclass in `contracts/test/Base.t.sol` writes storage to build an "InStock, seller-owned, not activated" carton (unreachable in normal flow). No test hook in production contract.
- Role restore (user request, written in `docs/SPEC.md` section 5): a removed wallet can only be restored to the same role it had before. `lastRole[account]` stores the role held at removal; `setActor` reverts with `RoleMismatch(account, previousRole, requestedRole)` if a removed account asks for another role. `removeActor` writes `lastRole`; `setActor` does not clear it. A wallet that was never removed has `lastRole == None` and can get any role.
- Stuck orders (user request, written in `docs/SPEC.md` section 5): `forceCancelOrder(orderId)` is `onlyOwner`. It refuses Completed, Rejected and Cancelled with `InvalidOrderState`, and refuses when no party was removed with `NoRemovedParty(orderId)`. Removed party check: sender no longer Cooperative or Seller, buyer no longer Seller, transporter no longer Transporter, or (only when `order.cartonIds` is not empty) origin no longer Cooperative. Effect: order -> `Cancelled`; cartons -> `Cancelled` if the order is `Disputed`, `InTransit` or `AwaitingReception`, otherwise (Requested, Accepted, ReadyForPickup) cartons -> `InStock`. A Disputed order always cancels cartons, even when `previousState` is `ReadyForPickup`.
- History action `ORDER_FORCE_CANCELLED` — `cartonId = 0`, `orderId` set, `data = abi.encode(uint256[] cartonIds, bool cartonsCancelled)`. `actor` is the admin. One event per order, like `resolveProblem`.
- Test result — see `docs/PROGRESS.md`.

## Phase 2
- Backend crate `backend` (edition 2021, rustc/cargo 1.97.1). Exact versions pinned in `backend/Cargo.toml`, lock file committed: axum 0.8.9, tokio 1.55.0, sqlx 0.9.1 (`runtime-tokio`, `tls-rustls`, `postgres`, `macros`, `migrate`, `uuid`, `chrono`, `json`), serde 1.0.230, serde_json 1.0.157, jsonwebtoken 12.0.0 (`rust_crypto`, `use_pem`), reqwest 0.13.5 (`json`, `rustls`, no default features), alloy-primitives 1.8.1 (`std`, `serde`, `k256`), sha2 0.11.3, hex 0.4.3, subtle 2.6.1, getrandom 0.4.4, thiserror 2.0.24, chrono 0.4.46, uuid 1.30.0, tower-http 0.7.1 (`cors`, `trace`), dotenvy 0.15.7; dev: tower 0.5.3 (`util`), http-body-util 0.1.5, k256 0.13.4 (sign test messages).
- Google ID token check — server-side with `jsonwebtoken`: RS256 only, `kid` lookup in Google JWKS (cached in memory, fetched from `GOOGLE_JWKS_URL`, default `https://www.googleapis.com/oauth2/v3/certs`), issuer `accounts.google.com` or `https://accounts.google.com`, audience = `GOOGLE_CLIENT_ID`, expiry checked (30 s leeway), `email_verified` must be `true`. Email stored lowercase. Tests use a static test RSA key, so no network call is needed.
- Sessions — opaque random 32-byte token in cookie `sid` (HttpOnly, Secure, SameSite=Lax, Path=/, 24 h). Database stores only SHA-256 of the token (`sessions.token_hash`). A second cookie `csrf` (not HttpOnly, Secure, SameSite=Lax) carries the per-session CSRF token. Every state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) with a session must send header `X-CSRF-Token` equal to the session token; the Google login route is exempt because no session exists yet. `SESSION_SECRET` from the Phase 0 `.env.example` is not used and was removed from `.env.example`.
- Wallet linking — one wallet per account, fixed once linked (`users.wallet_address UNIQUE`, lowercase 0x hex, zero address refused). `POST /api/wallet/nonce` returns an EIP-4361 message (domain from `SITE_URL`, Chain ID from `CHAIN_ID`, random 16-byte hex nonce, 10 min expiry). Only the newest unused nonce per user is valid; a failed signature does not consume the nonce. `POST /api/wallet/verify` recovers the signer with alloy-primitives EIP-191 (`recover_address_from_msg`, 65-byte 0x signature) and stores the wallet. One wallet belongs to one account: `wallet_taken` (409).
- Onboarding — `POST /api/onboarding` needs a linked wallet. Role is one of `cooperative`, `transporter`, `seller`; business name is trimmed, 1..=120 characters. One request per account (`actor_requests.user_id UNIQUE`); a rejected account cannot re-apply. Statuses: `pending`, `approved`, `rejected`, `suspended`.
- Admin — admin is the signed-in user whose email equals `ADMIN_EMAIL` (case-insensitive). The backend holds no private keys. Approve and suspend take the `tx_hash` of the on-chain transaction the admin sent from their own wallet (`setActor` / `removeActor`): 0x + 64 hex; the backend validates the format and stores it in `actor_requests.tx_hash` (latest transaction). The chain is checked in Phase 3 (indexer). Reject takes an optional reason (max 500 characters) and no transaction.
- Public IDs — assigned at approval from `public_id_counters` (`COOP`, `TRN`, `SEL`), format `COOP-001`, `TRN-001`, `SEL-001`. Rejected requests do not use a number. Counter update and status change are in one transaction with `FOR UPDATE`.
- Admin routes: `GET /api/admin/requests` (default `status=pending`; `status=all` or one valid status), `POST /api/admin/requests/{id}/approve`, `/reject`, `/suspend`. Non-admin signed-in users get 403 `admin_only`. Admin list responses include the applicant email; this route is not public.
- Server binding — `127.0.0.1:PORT` (default 8080), CORS allows only `SITE_URL` with credentials. Migrations run at startup with `sqlx::migrate!("./migrations")`. `.env` is loaded with dotenvy if present.
- Test database — tests use `#[sqlx::test(migrations = "./migrations")]`; each test gets its own database created from `DATABASE_URL` (the database in `DATABASE_URL` must exist and the user needs CREATEDB).
- Test result — see `docs/PROGRESS.md`.
