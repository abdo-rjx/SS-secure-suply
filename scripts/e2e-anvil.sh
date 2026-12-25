#!/usr/bin/env bash
# Full end-to-end test on Anvil: fresh chain, deploy, seed, demo flow, backend
# indexer, public verification, and refusal checks (wrong wallet, skipped step,
# fake code, cancelled carton).
#
# Required: DATABASE_URL pointing to an existing empty PostgreSQL database.
# Optional: RPC_PORT (default 8545), API_PORT (default 18080),
#           CARGO_MANIFEST_DIR auto (backend/).
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

: "${DATABASE_URL:?set DATABASE_URL to an existing PostgreSQL database}"
RPC_PORT="${RPC_PORT:-8545}"
API_PORT="${API_PORT:-18080}"
RPC_URL="http://127.0.0.1:$RPC_PORT"
BACKEND_URL="http://127.0.0.1:$API_PORT"

ADMIN_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
ADMIN_ADDR="0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
COOP_KEY="0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
COOP_ADDR="0x70997970C51812dc3A010C7d01b50e0d17dc79C8"

ANVIL_PID=""
BACKEND_PID=""
cleanup() {
  [ -n "$BACKEND_PID" ] && kill "$BACKEND_PID" 2>/dev/null || true
  [ -n "$ANVIL_PID" ] && kill "$ANVIL_PID" 2>/dev/null || true
}
trap cleanup EXIT

say() { echo; echo "=== $* ==="; }
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*"; exit 1; }

say "0. Start Anvil on port $RPC_PORT and deploy the contract"
anvil --port "$RPC_PORT" --silent >/tmp/e2e-anvil.log 2>&1 &
ANVIL_PID=$!
for i in $(seq 1 40); do
  cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1 && break
  sleep 0.25
done

DEPLOY_OUT=$(cd "$ROOT/contracts" && forge create src/Traceability.sol:Traceability \
  --rpc-url "$RPC_URL" --private-key "$ADMIN_KEY" --broadcast \
  --constructor-args "$ADMIN_ADDR" 2>&1)
CONTRACT_ADDRESS=$(echo "$DEPLOY_OUT" | grep -oE 'Deployed to: 0x[0-9a-fA-F]{40}' | awk '{print $3}')
[ -n "$CONTRACT_ADDRESS" ] || { echo "$DEPLOY_OUT"; fail "deployment"; }
echo "Contract: $CONTRACT_ADDRESS"

say "1. Build and start the backend (indexer poll 200 ms)"
(cd "$ROOT/backend" && cargo build --quiet)
DATABASE_URL="$DATABASE_URL" GOOGLE_CLIENT_ID="e2e-dummy" ADMIN_EMAIL="admin@example.com" \
  RPC_URL="$RPC_URL" CHAIN_ID=31337 CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  SITE_URL="http://localhost:5173" COOKIE_SECURE=false PORT="$API_PORT" \
  INDEXER_POLL_INTERVAL_MS=200 \
  "$ROOT/backend/target/debug/backend" >/tmp/e2e-backend.log 2>&1 &
BACKEND_PID=$!
for i in $(seq 1 80); do
  curl -sf "$BACKEND_URL/api/health" >/dev/null 2>&1 && break
  sleep 0.25
done
curl -sf "$BACKEND_URL/api/health" >/dev/null || { cat /tmp/e2e-backend.log; fail "backend health"; }
pass "backend health OK"

say "2. Seed test actors and product sheet"
RPC_URL="$RPC_URL" CONTRACT_ADDRESS="$CONTRACT_ADDRESS" DATABASE_URL="$DATABASE_URL" \
  bash "$ROOT/scripts/seed.sh"

say "3. Demo flow (cooperative, transporter, seller)"
RPC_URL="$RPC_URL" CONTRACT_ADDRESS="$CONTRACT_ADDRESS" BACKEND_URL="$BACKEND_URL" \
  bash "$ROOT/scripts/demo.sh"

say "4. Refusal checks"
CONTRACT_ADDRESS_ENV="CONTRACT_ADDRESS=$CONTRACT_ADDRESS"

# 4a. Wrong wallet: transporter tries to confirm pickup on a fresh order.
cast send --rpc-url "$RPC_URL" --private-key "$COOP_KEY" "$CONTRACT_ADDRESS" \
  "createCarton(bytes32,bytes32[])" \
  "$(cast keccak 'v1|e2e|refusal|test')" \
  "[$(cast keccak 'REFUSALCODE0000000000000001'),$(cast keccak 'REFUSALCODE0000000000000002')]" >/dev/null
SEL_KEY="0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6"
TRN_ADDR="0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"
cast send --rpc-url "$RPC_URL" --private-key "$SEL_KEY" "$CONTRACT_ADDRESS" \
  "createOrder(address,address,uint8)" "$COOP_ADDR" "$TRN_ADDR" 1 >/dev/null
cast send --rpc-url "$RPC_URL" --private-key "$COOP_KEY" "$CONTRACT_ADDRESS" \
  "acceptOrder(uint256,uint256[])" 2 "[2]" >/dev/null
WRONG_OUT=$(cast send --rpc-url "$RPC_URL" --private-key "$COOP_KEY" "$CONTRACT_ADDRESS" \
  "confirmPickup(uint256)" 2 2>&1 || true)
echo "$WRONG_OUT" | grep -q "Unauthorized\|revert" || fail "wrong wallet was not refused"
pass "wrong wallet refused (cooperative cannot confirmPickup)"

# 4b. Skipped step: transporter tries confirmDelivery before confirmPickup.
SKIP_OUT=$(cast send --rpc-url "$RPC_URL" --private-key "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" \
  "$CONTRACT_ADDRESS" "confirmDelivery(uint256)" 2 2>&1 || true)
echo "$SKIP_OUT" | grep -q "InvalidOrderState\|revert" || fail "skipped step was not refused"
pass "skipped step refused (confirmDelivery before pickup)"

# 4c. Fake code: verification returns UNKNOWN.
FAKE=$(curl -sS -X POST "$BACKEND_URL/api/verify" -H 'Content-Type: application/json' \
  -d '{"code":"00000000000000000000000000","scan_id":"e2e-fake"}')
echo "$FAKE" | grep -q '"result":"UNKNOWN"' || { echo "$FAKE"; fail "fake code not UNKNOWN"; }
pass "fake code -> UNKNOWN"

# 4d. Cancelled carton: verify returns CANCELLED.
cast send --rpc-url "$RPC_URL" --private-key "$COOP_KEY" "$CONTRACT_ADDRESS" \
  "createCarton(bytes32,bytes32[])" \
  "$(cast keccak 'v1|e2e|cancel|test')" \
  "[$(cast keccak '7K3M9QW2XZ5RT8VY1BCDFGJNPC')]" >/dev/null
cast send --rpc-url "$RPC_URL" --private-key "$COOP_KEY" "$CONTRACT_ADDRESS" \
  "cancelCarton(uint256)" 3 >/dev/null
CANCEL=$(curl -sS -X POST "$BACKEND_URL/api/verify" -H 'Content-Type: application/json' \
  -d '{"code":"7K3M9QW2XZ5RT8VY1BCDFGJNPC","scan_id":"e2e-cancel"}')
echo "$CANCEL" | grep -q '"result":"CANCELLED"' || { echo "$CANCEL"; fail "cancelled carton not CANCELLED"; }
pass "cancelled carton -> CANCELLED"

# 4e. Indexer vs chain: count History logs and compare with chain_events rows.
sleep 1
LOG_COUNT=$(cast logs --rpc-url "$RPC_URL" --address "$CONTRACT_ADDRESS" "History(uint256,uint256,bytes32,bytes32,address,uint64,bytes)" 2>/dev/null | grep -c 'blockNumber' || true)
DB_COUNT=$(psql "$DATABASE_URL" -tAc "SELECT count(*) FROM chain_events")
echo "chain History logs: $LOG_COUNT, database chain_events: $DB_COUNT"
[ "$LOG_COUNT" -gt 0 ] && [ "$LOG_COUNT" = "$DB_COUNT" ] || fail "indexer mismatch"
pass "indexer matches chain ($DB_COUNT events)"

say "E2E PASSED"
