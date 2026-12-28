#!/usr/bin/env bash
# Playwright test of docs/GUIDE_PROF.md on an ISOLATED normal site:
# fresh Anvil chain, fresh backend, fresh Vite server (no demo mode), database
# filled by scripts/seed-real.sh (real API + real Anvil transactions).
#
# Required: DATABASE_URL pointing to an existing EMPTY PostgreSQL database.
# Optional: RPC_PORT (default 18556), API_PORT (default 18091),
#           WEB_PORT (default 5193).
# Does not touch .dev/ (accounts go to .dev/e2e-guide, gitignored).
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

: "${DATABASE_URL:?set DATABASE_URL to an existing empty PostgreSQL database}"
RPC_PORT="${RPC_PORT:-18556}"
API_PORT="${API_PORT:-18091}"
WEB_PORT="${WEB_PORT:-5193}"
RPC_URL="http://127.0.0.1:$RPC_PORT"
API_URL="http://localhost:$API_PORT"
WEB_URL="http://localhost:$WEB_PORT"

ADMIN_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
ADMIN_ADDR="0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"

if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi
[ -n "${ADMIN_EMAIL:-}" ] || { echo "ADMIN_EMAIL is empty in .env"; exit 1; }

ANVIL_PID=""
BACKEND_PID=""
FRONTEND_PID=""
cleanup() {
  [ -n "$FRONTEND_PID" ] && kill "$FRONTEND_PID" 2>/dev/null || true
  [ -n "$BACKEND_PID" ] && kill "$BACKEND_PID" 2>/dev/null || true
  [ -n "$ANVIL_PID" ] && kill "$ANVIL_PID" 2>/dev/null || true
}
trap cleanup EXIT

say() { echo; echo "=== $* ==="; }
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*"; exit 1; }

TABLES=$(psql "$DATABASE_URL" -tAc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public'")
[ "$TABLES" = "0" ] || { echo "Database is not empty ($TABLES tables). Use a fresh database."; fail "database not empty"; }

say "0. Anvil on port $RPC_PORT (20 accounts) and contract deployment"
anvil --port "$RPC_PORT" --chain-id 31337 --accounts 20 --silent >/tmp/e2e-guide-anvil.log 2>&1 &
ANVIL_PID=$!
for _ in $(seq 1 40); do
  cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1 && break
  sleep 0.25
done
(cd "$ROOT/contracts" && forge build --quiet)
DEPLOY_OUT=$(cd "$ROOT/contracts" && forge create src/Traceability.sol:Traceability \
  --rpc-url "$RPC_URL" --private-key "$ADMIN_KEY" --broadcast \
  --constructor-args "$ADMIN_ADDR" 2>&1)
CONTRACT_ADDRESS=$(echo "$DEPLOY_OUT" | grep -oE 'Deployed to: 0x[0-9a-fA-F]{40}' | awk '{print $3}')
[ -n "$CONTRACT_ADDRESS" ] || { echo "$DEPLOY_OUT"; fail "deployment"; }
pass "contract $CONTRACT_ADDRESS"

say "1. Build and start the backend (password login only, no Google)"
(cd "$ROOT/backend" && cargo build --quiet)
env DATABASE_URL="$DATABASE_URL" GOOGLE_CLIENT_ID="" ADMIN_EMAIL="$ADMIN_EMAIL" \
  APP_ENV=development RPC_URL="$RPC_URL" CHAIN_ID=31337 \
  CONTRACT_ADDRESS="$CONTRACT_ADDRESS" SITE_URL="$WEB_URL" COOKIE_SECURE=false \
  PORT="$API_PORT" INDEXER_POLL_INTERVAL_MS=200 VERIFY_RATE_LIMIT=200 AUTH_RATE_LIMIT=1000 \
  "$ROOT/backend/target/debug/backend" >/tmp/e2e-guide-backend.log 2>&1 &
BACKEND_PID=$!
for _ in $(seq 1 80); do
  curl -sf "$API_URL/api/health" >/dev/null 2>&1 && break
  sleep 0.25
done
curl -sf "$API_URL/api/health" >/dev/null || { cat /tmp/e2e-guide-backend.log; fail "backend health"; }
pass "backend health OK"

say "2. Start the frontend (normal build, no demo mode)"
(cd "$ROOT/frontend" && exec env \
  VITE_API_URL="$API_URL" \
  VITE_RPC_URL="$RPC_URL" \
  VITE_CHAIN_ID=31337 \
  VITE_CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  VITE_GOOGLE_CLIENT_ID="" \
  VITE_SITE_URL="$WEB_URL" \
  ./node_modules/.bin/vite --host localhost --port "$WEB_PORT" --strictPort --bypass-lock) \
  >/tmp/e2e-guide-frontend.log 2>&1 &
FRONTEND_PID=$!
for _ in $(seq 1 80); do
  curl -sf "$WEB_URL" >/dev/null 2>&1 && break
  sleep 0.25
done
curl -sf "$WEB_URL" >/dev/null || { cat /tmp/e2e-guide-frontend.log; fail "frontend server"; }
pass "frontend serves $WEB_URL"

say "3. Seed the normal site with scripts/seed-real.sh"
GUIDE_DEV_DIR="$ROOT/.dev/e2e-guide"
rm -rf "$GUIDE_DEV_DIR"
mkdir -p "$GUIDE_DEV_DIR"
API_URL="$API_URL" RPC_URL="$RPC_URL" CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  SITE_URL="$WEB_URL" DEV_DIR="$GUIDE_DEV_DIR" \
  bash "$ROOT/scripts/seed-real.sh" || fail "seed-real.sh failed"
pass "seed-real.sh finished"

say "4. Run the Playwright guide test"
set +e
(cd "$ROOT/frontend" && \
  E2E_BASE_URL="$WEB_URL" \
  E2E_RPC_URL="$RPC_URL" \
  E2E_CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  E2E_ADMIN_EMAIL="$ADMIN_EMAIL" \
  E2E_API_URL="$API_URL" \
  E2E_GUIDE_ACCOUNTS="$GUIDE_DEV_DIR/seed-real-accounts.json" \
  npx playwright test prof-guide.spec.ts "$@")
TEST_EXIT=$?
set -e
if [ "$TEST_EXIT" -ne 0 ]; then
  echo "--- backend log tail ---"; tail -20 /tmp/e2e-guide-backend.log || true
  echo "--- frontend log tail ---"; tail -20 /tmp/e2e-guide-frontend.log || true
  fail "guide Playwright test failed (exit $TEST_EXIT)"
fi

say "GUIDE E2E PASSED"
