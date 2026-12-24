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
