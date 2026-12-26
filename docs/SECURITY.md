# SECURITY REVIEW

Review of the implementation against `docs/SPEC.md` sections 5 (smart contract) and
6 (backend). Written at the end of Phase 7. It lists what is enforced, how it was
checked, and the known limits.

## Smart contract (SPEC section 5)

| Requirement | Status | Evidence |
|---|---|---|
| Admin is `Ownable2Step` owner | Done | `Traceability is Ownable2Step`; admin functions are `onlyOwner`. Two-step ownership transfer from OpenZeppelin 5.7.0. |
| Roles in `mapping(address => Role)` | Done | `setActor` / `removeActor`; one wallet has one role (`ActorAlreadyHasRole`, `RoleMismatch` on restore to another role). |
| Custom errors | Done | No `require` strings; all failures use custom errors. |
| Every function checks caller role, ownership and current state | Done | Every state-changing function uses `onlyRole` (or `onlyOwner`) and checks `msg.sender` against the stored party (sender / buyer / transporter / origin / owner) plus the order/carton state. 193 Foundry tests cover success, forbidden caller and wrong state for every function. |
| Carton states exactly `InStock, Reserved, InTransit, Opened, Blocked, Cancelled` | Done | `enum CartonState`. |
| Order states exactly `Requested ... Disputed` | Done | `enum OrderState`. |
| `setActor` / `removeActor` rules; removed wallet restored only to same role | Done | `lastRole` mapping, `RoleMismatch`. |
| `createCarton` 1..10 hashes, none used, carton InStock | Done | `InvalidUnitCount`, `UnitAlreadyUsed`. |
| `cancelCarton` origin cooperative, owner, InStock | Done | `NotCartonOrigin`, `CartonNotOwned`, `InvalidCartonState`. |
| `createOrder` quantity 1..10, buyer not sender, sender and transporter approved | Done | Spec additions from Phase 1 are enforced (`InvalidSender`, `InvalidTransporter`, `BuyerIsSender`). |
| `acceptOrder` exact quantity, InStock, owned by sender, same origin | Done | `WrongCartonCount`, `InvalidCartonState`, `CartonNotOwned`, `CartonsDifferentOrigin`. |
| Removed party blocks `acceptOrder`, `releaseToTransporter`, confirm functions | Done | `_requireParties`; tested for each function. |
| `reportProblem` / `resolveProblem` restore previous states | Done | `order.previousState` stored; cartons `Blocked` then restored or cancelled. |
| `forceCancelOrder` admin only, only with a removed party, never Completed/Rejected/Cancelled | Done | `NoRemovedParty`, `InvalidOrderState`; cartons InStock before pickup, Cancelled after pickup or when Disputed. |
| `openCarton` activated + InStock; `offerUnit`/`cancelOffer`/`acceptUnit` two-step; `markSold` | Done | Tested; `openCarton` activation guard is reachable only via the test harness (documented). |
| History event on every change with carton/order/codeHash, action, actor, block time | Done | One `History` event per state change. |
| Nothing is deleted | Done | No delete or clear of units, cartons or orders; a used unit hash stays used forever (also after cancellation). |
| No unbounded loops | Done | Loops are bounded by 10 (unit hashes / carton ids / carton list). |
| Ownership changes only when receiver confirms | Done | `confirmReception` and `acceptUnit` are the only ownership transfers. |

Additional notes:
- The contract holds no funds and makes no external calls, so there is no reentrancy surface.
- `addStep` stores nothing on-chain; it emits a `History` event with ABI-encoded `stepType` and `place` (limit 64 bytes checked). Anyone can read events; no secret is in them.
- Unit codes are never sent on-chain, only `keccak256(canonical code)`. The chain cannot reveal a code.

## Backend (SPEC section 6)

| Requirement | Status | Evidence |
|---|---|---|
| Holds NO private keys | Done | Backend never signs transactions. Every state change is signed by the actor in MetaMask; the backend only reads the chain and stores tx hashes for admin actions. |
| Google ID token verified server-side | Done | `auth/google.rs`: RS256 only, `kid` lookup in Google JWKS with cache, issuer check, audience (`GOOGLE_CLIENT_ID`), expiry with 30 s leeway, `email_verified` required. Production is the default mode (fail closed): when `APP_ENV` is unset or empty it is treated as `production`, which refuses any non-default `GOOGLE_JWKS_URL` at startup (`validate_jwks_url`). A test JWKS is accepted only with an explicit non-production `APP_ENV`. |
| Sessions in HttpOnly, Secure, SameSite cookies | Done | `sid` cookie HttpOnly + Secure + SameSite=Lax + Path=/; 24 h expiry. Database stores only SHA-256 of the token. `cookie_secure` defaults to true (`COOKIE_SECURE=false` only for local HTTP dev). |
| CSRF protection | Done | Per-session `csrf` cookie must match `X-CSRF-Token` on every state-changing request with a session (login route exempt: no session yet). |
| Check role and ownership on every protected route | Done | Extractors `CurrentUser` / `AdminUser`; routes check approved actor role (cooperative-only, actor required) and filter on the caller's own wallet (reports, alerts). Admin routes check `ADMIN_EMAIL`. |
| Validate every input | Done | Codes (26 Crockford chars after normalization), hashes (0x + 64 hex), addresses, tx hashes, roles, business names (1..120), product fields, message <= 500, scan_id 1..100 printable ASCII, quantity 1..10; errors are 400 with stable codes. |
| Parameterized queries only | Done | All SQL goes through `sqlx` bind parameters; no string-built SQL. |
| Indexer idempotent, resumes after restart | Done | Unique `(tx_hash, log_index)` with `ON CONFLICT DO NOTHING`; `last_block` saved in the same DB transaction per batch. Tested (duplicates and missed blocks) and in the live E2E (18 chain logs = 18 rows). |
| Chain is the source of truth | Done | `POST /api/verify` reads `units` and `cartons` from the contract on every call; history comes from indexed events. Tests cover a late indexer. |
| Result order UNKNOWN, CANCELLED, BLOCKED, NOT_ACTIVATED, SOLD, ORIGINAL | Done | Implemented in `verify.rs` and tested. |
| Anti-copy alert: sold unit > 3 scans or any unit > 20 scans, configurable, cooperative notified | Done | `VERIFY_SOLD_THRESHOLD` (3), `VERIFY_ANY_THRESHOLD` (20), alert row per code and kind, shown in the verify response and in the cooperative dashboard. Page refresh de-duplicated with `scan_id`. No email is sent (no notification service was requested). No GPS. |
| Public responses: business names and IDs, never emails or phone numbers | Done | Verify, actors, products, reports and alerts never return emails; test `no_raw_unit_code_is_stored_or_returned` and phase 3/5 tests check responses. |
| Admin reactivation with same role, tx verified on chain | Done | `reactivate` requires a verified `ACTOR_SET` event for the same wallet and role; approve/suspend/reactivate all verify chain id, receipt success, contract address, contract owner sender, `History` event payload, and single-use tx hash. |
| No raw unit code stored anywhere | Done | Only `keccak256` hashes in DB and API; `scan_id` stored as SHA-256; frontend sessionStorage key hashed; codes never logged. Checked in the audit before Phase 6 and by a test. |
| Rate limit on `POST /api/verify` | Done | 60 s fixed window per client address (`VERIFY_RATE_LIMIT`, default 30) -> 429 `too_many_requests`. |

## Known limits

1. **The chain cannot prove the physical product is genuine.** A valid code proves that a
   unit was registered and its history, not that the bottle in the hand is the original.
   A copied label or a resealed carton is detected only by the status rules and the
   anti-copy alert. Physical sealing is outside the software (SPEC section 4).
2. **Rate limiting is in-memory.** It resets on backend restart and does not work across
   several backend instances. It uses the socket peer address, so behind a reverse proxy
   every client shares the proxy address unless the proxy setup is changed.
3. **No session revocation list.** Sessions expire after 24 h; logout deletes the row only
   for that session. Suspending an actor does not delete that user's existing session; the
   role and status checks on each request still block actor-only routes, but `/api/auth/me`
   and the customer space stay usable.
4. **No CSP and external scripts.** `index.html` loads Google Identity Services and Google
   Fonts from the network. A strict Content-Security-Policy would need to allow those origins.
5. **No email or push alerts.** `alerts` rows are stored and visible in the cooperative
   dashboard; no one is contacted outside the app.
6. **Admin reject has no on-chain transaction.** A pending applicant has no role on chain,
   so there is nothing to verify for a reject. Approve, suspend and reactivate are verified.
7. **Local dev keys are public.** The Anvil default private keys in `scripts/` are the public
   test keys. They must never be used on Sepolia or with real funds. `scripts/seed.sh`
   inserts test actors with `@trace.local` emails that cannot log in with Google.
8. **Frontend state checks are not a security boundary.** Hiding a button is convenience;
   the contract and backend enforce every rule. A user can always call the chain directly,
   and the contract rejects it.
9. **Toml/NPM supply chain.** Versions are pinned and lock files are committed; dependency
   audits (`cargo audit`, `npm audit`) were not run in this project.
10. **Contract is not formally audited or fuzzed.** Coverage is 100% in Phase 1 with 193
    Foundry tests, including forbidden callers and wrong states, but there is no invariant
    or fuzz campaign beyond the test vectors.
11. **HTTPS in development.** Local Anvil and `http://localhost` are plain HTTP; cookies use
    Secure by default, and `COOKIE_SECURE=false` is only for local development. Test JWKS is
    only allowed outside production mode: production is the default when `APP_ENV` is
    unset or empty, and it refuses a custom `GOOGLE_JWKS_URL`. Set `APP_ENV=development`
    only for local development.
12. **Sepolia deployment still has trust assumptions.** The admin key controls the contract
    owner wallet; losing it loses admin control. No deployment was done in Phase 7.

## Attacker review — contract, admin_tx, auth, wallet, verification, indexer (redesign step 3)

Re-read as an attacker: `contracts/src/Traceability.sol`, `backend/src/admin_tx.rs`,
`auth/google.rs`, `auth/session.rs`, `wallet_msg.rs`, `routes/wallet.rs`,
`routes/onboarding.rs`, `routes/admin.rs`, `routes/verify.rs`, `verify.rs`, `indexer.rs`,
`routes/customer.rs`, `chain.rs` and the frontend verifier. Method: for each finding write a
failing test first, then fix it and re-run the test. No security check or test was removed.

### Fixed

| # | Finding | Attack | Test written first (failed) | Fix |
|---|---|---|---|---|
| F1 | Verification history leaked sibling units' actions. The query matched `code_hash = $1 OR carton_id = $2`; every unit-level event also carries its carton id, so an unsold ORIGINAL unit showed "Unité vendue" when another unit of the same carton was sold. | A buyer scans unit A (unsold, status ORIGINAL) and reads "Unité vendue" in its history, which is false for that unit. | `backend/tests/phase3.rs::verify_history_keeps_carton_events_and_only_own_unit_events` — failed with `[CARTON_CREATED, CARTON_OPENED, UNIT_SOLD]` for unit A. | `verify.rs`: carton-level events are matched with `carton_id = $2 AND code_hash = 0x00…00`; unit events only with `code_hash = $1`. Test now passes and the sold unit B still shows its own `UNIT_SOLD`. |
| F2 | `POST /api/reports` was public, unauthenticated, unlimited: each call inserts a database row and makes two chain RPC calls (`unit_info`, `carton_info`). | A script floods reports with no rate limit to fill the `reports` table and load the RPC. | `backend/tests/phase5.rs::public_reports_are_rate_limited` — third report returned 201 instead of 429. | `app.rs`: the same per-IP limiter now also covers `POST /api/reports`, in a separate `reports:` bucket, with the configured `VERIFY_RATE_LIMIT` (default 30 per 60 s). Over the limit -> 429 `rate_limited`. |
| F3 | Rate limiter map grew forever. Entries were never removed, so every new client IP added one map entry for the process lifetime. | Many distinct source IPs slowly grow backend memory. | `backend/src/state.rs::tests::expired_rate_limit_entries_are_pruned` — map length 101 instead of 1. | `state.rs`: `check()` drops entries whose 60 s window has ended before counting. |
| F4 | `addStep` limited `place` to 64 bytes but not `stepType`. A transporter is the only caller of their own InTransit order, but a valid call could emit an arbitrarily large string in event data, which the indexer stores in `chain_events.data`. | An approved transporter bloats chain event data and the indexer table with oversized `stepType` values. | `contracts/test/Order.t.sol::test_addStep_revertsWhenStepTypeTooLong` — call did not revert. | `Traceability.sol`: new error `StepTypeTooLong(uint256)` and check `bytes(stepType).length <= 64` (same bound as `place`, documented in `docs/DECISIONS.md`). `test_addStep_success_stepTypeOf64Bytes` covers the boundary. Frontend ABI regenerated and French message added. |

Checks after the fixes: `forge test` 195 passed, 0 failed; `cargo test` 50 passed, 0 failed
(13 unit + 17 api + 10 phase3 + 4 phase4 + 6 phase5); `npm run build` passes.

### Reviewed, no bug found

- Contract access control and state checks: every state-changing function re-checked against
  `docs/SPEC.md` section 5 (caller role, ownership, order/carton state, removed parties).
  `acceptOrder`, `releaseToTransporter` and the confirm functions call `_requireParties`;
  `declineTransport` needs only the transporter role because it returns cartons to `InStock`.
  No path changes an `Opened` carton, so `acceptUnit` does not need a carton-state check.
- Admin transaction verification: chain id, successful receipt, contract address, sender is
  `owner()`, `History` topic/action/payload (wallet + role), log address, single-use hash.
  The event payload shape (`address`, `Role` low byte) cannot be forged by another contract.
- Auth: Google ID token is RS256 only, `kid` lookup, audience, issuer, expiry with leeway,
  `email_verified`; sessions are opaque 32-byte random tokens stored hashed, HttpOnly,
  SameSite=Lax, Secure by default; CSRF header compared in constant time on every mutating
  request that carries a valid session.
- Wallet linking: nonce is random, bound to user and address, 10 min TTL, only the newest one
  is valid, single use, `FOR UPDATE` transaction; signature is checked with EIP-191 recovery
  against the requested address; a wallet already linked to another user is refused by the
  database unique constraint.
- Verification: contract state is read on every call (late indexer cannot change the result);
  result order is CANCELLED, BLOCKED, NOT_ACTIVATED, SOLD, ORIGINAL, UNKNOWN; public responses
  never include email; the stored scan id is a SHA-256 hash.
- Indexer: idempotent on `(tx_hash, log_index)`, cursor and batch commit in one transaction,
  contract address and `History` topic filtered, `removed` logs skipped.

### Found, not fixed (and why)

1. **Client-controlled `scan_id` can suppress the anti-copy counter.** The same `scan_id` for
   the same code is counted once (a page refresh is not a new scan). A caller who reuses one
   `scan_id` for every request keeps the count at 1 and never triggers an alert. This
   behaviour is required by the Phase 5 spec ("the same `scan_id` … does not increment"), so
   changing it needs your decision. A server-side fingerprint or per-visitor token would be
   the fix. Documented also in the limits below (rate limiting still applies).
2. **JWKS key cache has no TTL or eviction.** Keys are fetched again only when an unknown
   `kid` arrives; an old Google key stays trusted for the process lifetime. Exploiting it
   needs a stolen old Google signing key, so the risk is low. A cache TTL (for example one
   hour) with an HTTP-level test is the fix; not done because it needs a new fetch test and
   has no effect on the current local flow.
3. **Indexer does not rewind on chain reorganisation.** `removed` logs are skipped, but rows
   already indexed stay. On Anvil there is no reorg; a production deployment should re-index
   the last N blocks. Not fixed (out of scope for the local chain).
4. **In-memory rate limit and reverse proxy** (already limit 2 above): the limiter is now
   pruned, but it is still per process and keyed on the socket peer address.
5. **`POST /api/auth/google` has no rate limit.** It only verifies a signed token; failed
   verification does not create a session. Low risk, not fixed.
6. **`addStep` event data is public.** The step type and place are readable by anyone; no
   secret belongs there (the UI already says so). Not a bug, noted.
