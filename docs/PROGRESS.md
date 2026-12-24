# PROGRESS

## Current phase
Phase 1 — Smart contract and tests — DONE (waiting for user "OK" before Phase 2)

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

## Next task
- Wait for user "OK". Then Phase 2: migrations, Google auth, wallet linking, onboarding, admin, with tests.

## Open problems
- None.
- Note: `openCarton` activated guard cannot be reached through the normal flow (a seller-owned carton is always activated). It is tested with a test-only harness contract in `contracts/test/Base.t.sol` that writes storage directly. The production contract has no test hook.

## Commands that work
- `export PATH="$HOME/.foundry/bin:$PATH"`
- `cd contracts && forge build`
- `cd contracts && forge test`
- `cd backend && cargo build`
- `cd frontend && npm run build`
- PostgreSQL is active on localhost:5432. Database not created yet (Phase 2).
