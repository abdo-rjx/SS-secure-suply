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
