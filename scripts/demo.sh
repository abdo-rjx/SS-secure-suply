#!/usr/bin/env bash
# Demo script: run the full carton journey on Anvil as the test actors.
# Cooperative creates a carton (2 units), seller orders, transporter carries it
# with a step, seller receives, opens and sells unit 1. Prints every tx hash.
#
# Required: CONTRACT_ADDRESS (after scripts/seed.sh)
# Optional: RPC_URL (default http://127.0.0.1:8545)
#           BACKEND_URL (if set, verify the sold code through POST /api/verify)
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"

RPC_URL="${RPC_URL:-http://127.0.0.1:8545}"
: "${CONTRACT_ADDRESS:?set CONTRACT_ADDRESS}"

ADMIN_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
COOP_KEY="0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
TRN_KEY="0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"
SEL_KEY="0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6"

COOP_ADDR="0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
TRN_ADDR="0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"
SEL_ADDR="0x90F79bf6EB2c4f870365E785982E1f101E93b906"

DEMO_PRODUCT_NAME="${DEMO_PRODUCT_NAME:-Huile d’argan}"
DEMO_PRODUCT_ORIGIN="${DEMO_PRODUCT_ORIGIN:-Essaouira}"
DEMO_PRODUCT_DESC="${DEMO_PRODUCT_DESC:-Huile d’argan bio pressee a froid}"

# Two test codes. CODE_A is the shared test vector from contracts/test/vectors.
CODE_A="51PB1X9SFP0WC2JEJBBHPQX3WG"
CODE_B="7K3M9QW2XZ5RT8VY1BCDFGJNPQ"
HASH_A=$(cast keccak "$CODE_A")
HASH_B=$(cast keccak "$CODE_B")
PRODUCT_HASH=$(cast keccak "v1
$DEMO_PRODUCT_NAME
$DEMO_PRODUCT_DESC
$DEMO_PRODUCT_ORIGIN")

send() {
  local label="$1"; local key="$2"; shift 2
  local out
  out=$(cast send --rpc-url "$RPC_URL" --private-key "$key" "$CONTRACT_ADDRESS" "$@" 2>&1)
  local hash
  hash=$(echo "$out" | grep -oE '0x[0-9a-f]{64}' | head -1)
  echo "  $label -> ${hash:-FAILED}"
  [ -n "$hash" ]
}

echo "Demo: full journey (codes $CODE_A and $CODE_B)"
echo "1. Cooperative creates a carton with 2 units"
send "createCarton" "$COOP_KEY" "createCarton(bytes32,bytes32[])" "$PRODUCT_HASH" "[$HASH_A,$HASH_B]"

echo "2. Seller orders 1 carton from the cooperative"
send "createOrder" "$SEL_KEY" "createOrder(address,address,uint8)" "$COOP_ADDR" "$TRN_ADDR" 1

echo "3. Cooperative accepts the order with carton #1 and releases it"
send "acceptOrder" "$COOP_KEY" "acceptOrder(uint256,uint256[])" 1 "[1]"
send "releaseToTransporter" "$COOP_KEY" "releaseToTransporter(uint256)" 1

echo "4. Transporter picks up, adds a step, delivers"
send "confirmPickup" "$TRN_KEY" "confirmPickup(uint256)" 1
send "addStep" "$TRN_KEY" "addStep(uint256,string,string)" 1 "Transport" "Port de Casablanca"
send "confirmDelivery" "$TRN_KEY" "confirmDelivery(uint256)" 1

echo "5. Seller confirms reception, opens the carton and marks unit A sold"
send "confirmReception" "$SEL_KEY" "confirmReception(uint256)" 1
send "openCarton" "$SEL_KEY" "openCarton(uint256)" 1
send "markSold" "$SEL_KEY" "markSold(bytes32)" "$HASH_A"

echo "6. Final on-chain read"
cast call --rpc-url "$RPC_URL" "$CONTRACT_ADDRESS" "units(bytes32)(uint256,address,bool,bool,address)" "$HASH_A"

if [ -n "${BACKEND_URL:-}" ]; then
  echo "7. Public verification through the backend"
  # Wait for the indexer to catch up with the events.
  sleep 4
  RESP=$(curl -sS -X POST "$BACKEND_URL/api/verify" \
    -H 'Content-Type: application/json' \
    -d "{\"code\":\"$CODE_A\",\"scan_id\":\"demo-$(date +%s)\"}")
  echo "  POST /api/verify -> $RESP"
  echo "$RESP" | grep -q '"result":"SOLD"' || { echo "FAIL: expected result SOLD"; exit 1; }
  echo "$RESP" | grep -q 'UNIT_SOLD' || { echo "FAIL: expected UNIT_SOLD in history"; exit 1; }
  echo "  PASS: result SOLD with unit history"
fi

echo "Demo done."
