#!/usr/bin/env bash
# Playwright browser E2E tests against a fresh Anvil chain, the real backend
# and a test database. Simulates MetaMask with a local test wallet provider
# and Google with locally signed ID tokens served by a local test JWKS.
#
# Required: DATABASE_URL pointing to an existing EMPTY PostgreSQL database.
# Optional: RPC_PORT (default 18546), API_PORT (default 18081),
#           JWKS_PORT (default 18082), WEB_PORT (default 5173).
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

: "${DATABASE_URL:?set DATABASE_URL to an existing empty PostgreSQL database}"
RPC_PORT="${RPC_PORT:-18546}"
API_PORT="${API_PORT:-18081}"
JWKS_PORT="${JWKS_PORT:-18082}"
WEB_PORT="${WEB_PORT:-5173}"
RPC_URL="http://127.0.0.1:$RPC_PORT"
API_URL="http://localhost:$API_PORT"
WEB_URL="http://localhost:$WEB_PORT"
JWKS_URL="http://127.0.0.1:$JWKS_PORT/.well-known/jwks.json"
GOOGLE_CLIENT_ID="test-client-id.apps.googleusercontent.com"
ADMIN_EMAIL="admin@test.local"

ADMIN_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
ADMIN_ADDR="0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"

ANVIL_PID=""
BACKEND_PID=""
JWKS_PID=""
FRONTEND_PID=""
cleanup() {
  [ -n "$FRONTEND_PID" ] && kill "$FRONTEND_PID" 2>/dev/null || true
  [ -n "$BACKEND_PID" ] && kill "$BACKEND_PID" 2>/dev/null || true
  [ -n "$JWKS_PID" ] && kill "$JWKS_PID" 2>/dev/null || true
  [ -n "$ANVIL_PID" ] && kill "$ANVIL_PID" 2>/dev/null || true
}
trap cleanup EXIT

say() { echo; echo "=== $* ==="; }
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*"; exit 1; }

TABLES=$(psql "$DATABASE_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
[ "$TABLES" = "0" ] || { echo "Database is not empty ($TABLES tables). Use a fresh database."; fail "database not empty"; }

say "0. Start Anvil on port $RPC_PORT and deploy the contract"
anvil --port "$RPC_PORT" --silent >/tmp/e2e-ui-anvil.log 2>&1 &
ANVIL_PID=$!
for i in $(seq 1 40); do
  cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1 && break
  sleep 0.25
done
(cd "$ROOT/contracts" && forge build --quiet)
DEPLOY_OUT=$(cd "$ROOT/contracts" && forge create src/Traceability.sol:Traceability \
  --rpc-url "$RPC_URL" --private-key "$ADMIN_KEY" --broadcast \
  --constructor-args "$ADMIN_ADDR" 2>&1)
CONTRACT_ADDRESS=$(echo "$DEPLOY_OUT" | grep -oE 'Deployed to: 0x[0-9a-fA-F]{40}' | awk '{print $3}')
[ -n "$CONTRACT_ADDRESS" ] || { echo "$DEPLOY_OUT"; fail "deployment"; }
echo "Contract: $CONTRACT_ADDRESS"

say "1. Start the local test JWKS server"
JWKS_PORT="$JWKS_PORT" node "$ROOT/frontend/e2e/jwks-server.mjs" >/tmp/e2e-ui-jwks.log 2>&1 &
JWKS_PID=$!
for i in $(seq 1 40); do
  curl -sf "$JWKS_URL" >/dev/null 2>&1 && break
  sleep 0.25
done
curl -sf "$JWKS_URL" >/dev/null || { cat /tmp/e2e-ui-jwks.log; fail "test JWKS"; }
pass "test JWKS served at $JWKS_URL"

say "2. Build and start the backend (test JWKS, 200 ms indexer)"
(cd "$ROOT/backend" && cargo build --quiet)
DATABASE_URL="$DATABASE_URL" GOOGLE_CLIENT_ID="$GOOGLE_CLIENT_ID" ADMIN_EMAIL="$ADMIN_EMAIL" \
  GOOGLE_JWKS_URL="$JWKS_URL" APP_ENV=test RPC_URL="$RPC_URL" CHAIN_ID=31337 \
  CONTRACT_ADDRESS="$CONTRACT_ADDRESS" SITE_URL="$WEB_URL" COOKIE_SECURE=false \
  PORT="$API_PORT" INDEXER_POLL_INTERVAL_MS=200 \
  "$ROOT/backend/target/debug/backend" >/tmp/e2e-ui-backend.log 2>&1 &
BACKEND_PID=$!
for i in $(seq 1 80); do
  curl -sf "$API_URL/api/health" >/dev/null 2>&1 && break
  sleep 0.25
done
curl -sf "$API_URL/api/health" >/dev/null || { cat /tmp/e2e-ui-backend.log; fail "backend health"; }
pass "backend health OK"

say "3. Start the frontend dev server on port $WEB_PORT"
(cd "$ROOT/frontend" && exec env \
  VITE_API_URL="$API_URL" \
  VITE_RPC_URL="$RPC_URL" \
  VITE_CHAIN_ID=31337 \
  VITE_CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  VITE_GOOGLE_CLIENT_ID="$GOOGLE_CLIENT_ID" \
  VITE_SITE_URL="$WEB_URL" \
  ./node_modules/.bin/vite --host localhost --port "$WEB_PORT" --strictPort --bypass-lock) \
  >/tmp/e2e-ui-frontend.log 2>&1 &
FRONTEND_PID=$!
for i in $(seq 1 80); do
  curl -sf "$WEB_URL" >/dev/null 2>&1 && break
  sleep 0.25
done
curl -sf "$WEB_URL" >/dev/null || { cat /tmp/e2e-ui-frontend.log; fail "frontend server"; }
pass "frontend serves $WEB_URL"

say "4. Run Playwright browser tests"
mkdir -p "$ROOT/docs/screenshots"
set +e
(cd "$ROOT/frontend" && \
  E2E_BASE_URL="$WEB_URL" \
  E2E_RPC_URL="$RPC_URL" \
  E2E_CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  E2E_GOOGLE_CLIENT_ID="$GOOGLE_CLIENT_ID" \
  E2E_ADMIN_EMAIL="$ADMIN_EMAIL" \
  E2E_SCREENSHOTS_DIR="$ROOT/docs/screenshots" \
  npx playwright test "$@")
TEST_EXIT=$?
set -e
if [ "$TEST_EXIT" -ne 0 ]; then
  echo "--- backend log tail ---"; tail -20 /tmp/e2e-ui-backend.log || true
  echo "--- frontend log tail ---"; tail -20 /tmp/e2e-ui-frontend.log || true
  fail "Playwright tests failed (exit $TEST_EXIT)"
fi

say "UI E2E PASSED"
