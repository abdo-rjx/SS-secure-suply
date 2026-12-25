#!/usr/bin/env bash
# Seed the local Anvil chain and the PostgreSQL database with test actors and
# a product sheet. Local development only.
#
# Required environment:
#   DATABASE_URL        PostgreSQL URL (database must exist)
#   CONTRACT_ADDRESS    deployed Traceability contract address
# Optional:
#   RPC_URL             default http://127.0.0.1:8545
#   DEMO_COOP_EMAIL     default coop@trace.local
#   DEMO_TRANSPORTER_EMAIL default transporter@trace.local
#   DEMO_SELLER_EMAIL   default seller@trace.local
#   DEMO_PRODUCT_NAME   default Huile d’argan
#   DEMO_PRODUCT_ORIGIN default Essaouira
#   DEMO_PRODUCT_DESC   default Huile d’argan bio pressee a froid
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"

RPC_URL="${RPC_URL:-http://127.0.0.1:8545}"
: "${DATABASE_URL:?set DATABASE_URL}"
: "${CONTRACT_ADDRESS:?set CONTRACT_ADDRESS}"

# Anvil default accounts (public test keys, local chain only).
ADMIN_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
COOP_KEY="0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
TRN_KEY="0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"
SEL_KEY="0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6"

COOP_ADDR="0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
TRN_ADDR="0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"
SEL_ADDR="0x90F79bf6EB2c4f870365E785982E1f101E93b906"

DEMO_COOP_EMAIL="${DEMO_COOP_EMAIL:-coop@trace.local}"
DEMO_TRANSPORTER_EMAIL="${DEMO_TRANSPORTER_EMAIL:-transporter@trace.local}"
DEMO_SELLER_EMAIL="${DEMO_SELLER_EMAIL:-seller@trace.local}"
DEMO_PRODUCT_NAME="${DEMO_PRODUCT_NAME:-Huile d’argan}"
DEMO_PRODUCT_ORIGIN="${DEMO_PRODUCT_ORIGIN:-Essaouira}"
DEMO_PRODUCT_DESC="${DEMO_PRODUCT_DESC:-Huile d’argan bio pressee a froid}"

send() {
  local key="$1"; shift
  cast send --rpc-url "$RPC_URL" --private-key "$key" "$CONTRACT_ADDRESS" "$@" >/dev/null
}

echo "1/3 Grant on-chain roles (admin = anvil account 0)"
send "$ADMIN_KEY" "setActor(address,uint8)" "$COOP_ADDR" 1 || true
send "$ADMIN_KEY" "setActor(address,uint8)" "$TRN_ADDR" 2 || true
send "$ADMIN_KEY" "setActor(address,uint8)" "$SEL_ADDR" 3 || true

echo "2/3 Insert approved actors in the database"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<SQL
INSERT INTO public_id_counters (prefix, last_value) VALUES ('COOP', 0), ('TRN', 0), ('SEL', 0)
  ON CONFLICT (prefix) DO NOTHING;

INSERT INTO users (google_sub, email, name, wallet_address)
VALUES
  ('seed-coop', lower('$DEMO_COOP_EMAIL'), 'Cooperative Atlas', lower('$COOP_ADDR')),
  ('seed-transporter', lower('$DEMO_TRANSPORTER_EMAIL'), 'Transport Sahel', lower('$TRN_ADDR')),
  ('seed-seller', lower('$DEMO_SELLER_EMAIL'), 'Boutique Medina', lower('$SEL_ADDR'))
ON CONFLICT (google_sub) DO NOTHING;

INSERT INTO actor_requests (user_id, role, business_name, wallet_address, status, public_id, reviewed_at)
VALUES
  ((SELECT id FROM users WHERE google_sub = 'seed-coop'), 'cooperative', 'Cooperative Atlas', lower('$COOP_ADDR'), 'approved', 'COOP-001', now()),
  ((SELECT id FROM users WHERE google_sub = 'seed-transporter'), 'transporter', 'Transport Sahel', lower('$TRN_ADDR'), 'approved', 'TRN-001', now()),
  ((SELECT id FROM users WHERE google_sub = 'seed-seller'), 'seller', 'Boutique Medina', lower('$SEL_ADDR'), 'approved', 'SEL-001', now())
ON CONFLICT (user_id) DO NOTHING;

UPDATE public_id_counters SET last_value = GREATEST(last_value, 1) WHERE prefix IN ('COOP','TRN','SEL');
SQL

echo "3/3 Insert the demo product sheet"
PRODUCT_HASH=$(cast keccak "v1
$DEMO_PRODUCT_NAME
$DEMO_PRODUCT_DESC
$DEMO_PRODUCT_ORIGIN")
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<SQL
INSERT INTO product_sheets (cooperative_address, name, description, origin, content_hash)
VALUES (lower('$COOP_ADDR'), '$DEMO_PRODUCT_NAME', '$DEMO_PRODUCT_DESC', '$DEMO_PRODUCT_ORIGIN', '$PRODUCT_HASH')
ON CONFLICT (cooperative_address, content_hash) DO NOTHING;
SQL

echo "Seed done."
echo "  Admin wallet (contract owner): anvil account 0  0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
echo "  Cooperative:  COOP-001  $COOP_ADDR  ($DEMO_COOP_EMAIL)"
echo "  Transporter:  TRN-001   $TRN_ADDR  ($DEMO_TRANSPORTER_EMAIL)"
echo "  Seller:       SEL-001   $SEL_ADDR  ($DEMO_SELLER_EMAIL)"
echo "  Product hash: $PRODUCT_HASH ($DEMO_PRODUCT_NAME)"
echo "Note: the @trace.local emails cannot sign in with Google. To log in as these"
echo "actors, re-run with DEMO_COOP_EMAIL / DEMO_TRANSPORTER_EMAIL / DEMO_SELLER_EMAIL"
echo "set to your own Google accounts, or link real wallets and approve them in the admin UI."
