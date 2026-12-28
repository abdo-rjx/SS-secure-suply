#!/usr/bin/env bash
# DEMO MODE — local only, no Google Client ID, no MetaMask.
#
#   bash scripts/demo-mode.sh            start everything (seeds once)
#   bash scripts/demo-mode.sh --reset    delete .demo/ and start again from zero
#
# Uses its own ports and its own data in .demo/ (PostgreSQL cluster, Anvil state,
# contract address, logs, codes). Your normal scripts/dev.sh data in .dev/ and
# your .env file are never modified.
#
# Safety: refuses to start when APP_ENV=production or when the chain ID is not 31337.
# The local token signer listens on 127.0.0.1 only. The backend runs unmodified:
# it accepts tokens from the Playwright test JWKS (existing test RSA key) and
# GOOGLE_CLIENT_ID is a local demo value. Nothing is deployed.
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

say() { printf '\n== %s ==\n' "$*"; }
ok() { printf '  ok  %s\n' "$*"; }
die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

RESET=0
for arg in "$@"; do
  case "$arg" in
    --reset) RESET=1 ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) die "Unknown argument: $arg (use --reset or no argument)" ;;
  esac
done

# ---------------------------------------------------------------- 0. safety
# Read APP_ENV and CHAIN_ID from the current environment, or from .env (read only).
env_value() {
  local name="$1"
  if [ -n "${!name:-}" ]; then
    printf '%s' "${!name}"
    return
  fi
  if [ -f "$ROOT/.env" ]; then
    grep -E "^[[:space:]]*${name}=" "$ROOT/.env" | tail -1 | cut -d= -f2- | tr -d '"'"'"' \r' || true
  fi
}
APP_ENV_VALUE="$(env_value APP_ENV)"
CHAIN_ID_VALUE="$(env_value CHAIN_ID)"
if [ "$(printf '%s' "$APP_ENV_VALUE" | tr '[:upper:]' '[:lower:]')" = "production" ]; then
  die "Demo mode refuses to start: APP_ENV=production. Demo mode is local only."
fi
if [ -n "$CHAIN_ID_VALUE" ] && [ "$CHAIN_ID_VALUE" != "31337" ]; then
  die "Demo mode refuses to start: CHAIN_ID=$CHAIN_ID_VALUE (only 31337 is allowed)."
fi

# Demo-only ports (normal dev stack uses 8545/8080/5173/55432 and can run at the same time).
RPC_PORT=8546
API_PORT=8081
WEB_PORT=5174
PG_PORT=55433
JWKS_PORT=18092
SIGNER_PORT=18093
RPC_URL="http://127.0.0.1:$RPC_PORT"
API_URL="http://localhost:$API_PORT"
WEB_URL="http://localhost:$WEB_PORT"
JWKS_URL="http://127.0.0.1:$JWKS_PORT/.well-known/jwks.json"
SIGNER_URL="http://127.0.0.1:$SIGNER_PORT"
DEMO_GOOGLE_CLIENT_ID="demo-client-id.apps.googleusercontent.com"
DEMO_ADMIN_EMAIL="admin@demo.test"
DATABASE_URL="postgres://postgres@127.0.0.1:$PG_PORT/demo"

DEMO_DIR="$ROOT/.demo"
PGDATA="$DEMO_DIR/pgdata"
RUN_DIR="$DEMO_DIR/run"
LOG_DIR="$DEMO_DIR/logs"
STATE_FILE="$DEMO_DIR/anvil-state.json"
ADDR_FILE="$DEMO_DIR/contract-address"
ADMIN_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
ADMIN_ADDR="0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"

port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

# ---------------------------------------------------------------- 0b. stop / reset
stop_demo() {
  local name pid
  for name in frontend backend signer jwks anvil; do
    [ -f "$DEMO_DIR/$name.pid" ] || continue
    pid=$(cat "$DEMO_DIR/$name.pid" 2>/dev/null || true)
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  sleep 0.5
  if [ -f "$PGDATA/PG_VERSION" ] && pg_ctl -D "$PGDATA" status >/dev/null 2>&1; then
    pg_ctl -D "$PGDATA" -m fast stop >/dev/null 2>&1 || true
  fi
}

if [ "$RESET" -eq 1 ]; then
  say "Reset: stopping demo mode and deleting .demo/"
  stop_demo
  rm -rf "$DEMO_DIR"
  ok ".demo/ deleted. Your .dev/ data and .env are untouched."
else
  # Refuse to run on top of a running demo or busy demo ports.
  for pair in "Anvil RPC:$RPC_PORT" "backend API:$API_PORT" "frontend:$WEB_PORT" "PostgreSQL:$PG_PORT" "test JWKS:$JWKS_PORT" "demo signer:$SIGNER_PORT"; do
    name="${pair%%:*}"; port="${pair#*:}"
    if port_busy "$port"; then
      die "Port $port ($name) is already in use. If demo mode is running, stop it first, or run: bash scripts/demo-mode.sh --reset"
    fi
  done
fi

# ---------------------------------------------------------------- 1. tools
for tool in forge anvil cast cargo node npm psql initdb pg_ctl createdb curl; do
  command -v "$tool" >/dev/null 2>&1 || die "Missing tool: $tool"
done
mkdir -p "$RUN_DIR" "$LOG_DIR"

ANVIL_PID=""; PG_STARTED=0; BACKEND_PID=""; FRONTEND_PID=""; SIGNER_PID=""; JWKS_PID=""
cleanup() {
  trap - INT TERM EXIT
  printf '\nStopping demo mode...\n'
  for pid in "$FRONTEND_PID" "$BACKEND_PID" "$SIGNER_PID" "$JWKS_PID"; do
    [ -n "$pid" ] && kill "$pid" 2>/dev/null || true
  done
  if [ -n "$ANVIL_PID" ]; then
    kill -TERM "$ANVIL_PID" 2>/dev/null || true
  fi
  wait 2>/dev/null || true
  if [ "$PG_STARTED" -eq 1 ] && pg_ctl -D "$PGDATA" status >/dev/null 2>&1; then
    pg_ctl -D "$PGDATA" -m fast stop >/dev/null 2>&1 || true
  fi
  rm -f "$DEMO_DIR"/*.pid
  printf 'Stopped. Demo data is kept in .demo/. Start again: bash scripts/demo-mode.sh\n'
  printf 'Start from zero: bash scripts/demo-mode.sh --reset\n'
}
trap cleanup EXIT INT TERM

# ---------------------------------------------------------------- 2. PostgreSQL
say "PostgreSQL demo (data: .demo/pgdata, port $PG_PORT)"
if [ ! -f "$PGDATA/PG_VERSION" ]; then
  printf '  Creating the demo database cluster (first start only)...\n'
  initdb -D "$PGDATA" -U postgres --auth=trust -E UTF8 >"$LOG_DIR/initdb.log" 2>&1 || { tail -20 "$LOG_DIR/initdb.log" >&2; die "initdb failed"; }
fi
if pg_ctl -D "$PGDATA" status >/dev/null 2>&1; then
  ok "PostgreSQL already running"
else
  pg_ctl -D "$PGDATA" -l "$LOG_DIR/postgres.log" -o "-p $PG_PORT -k $RUN_DIR -c listen_addresses=127.0.0.1" start >/dev/null 2>&1 || { tail -20 "$LOG_DIR/postgres.log" >&2; die "PostgreSQL did not start"; }
  PG_STARTED=1
  ok "PostgreSQL started on 127.0.0.1:$PG_PORT"
fi
if ! psql "$DATABASE_URL" -tAc "SELECT 1" >/dev/null 2>&1; then
  createdb -h 127.0.0.1 -p "$PG_PORT" -U postgres demo || die "createdb failed"
  ok "Database 'demo' created"
fi
# Migrations are applied by the backend on startup; the database starts empty.

# ---------------------------------------------------------------- 3. Anvil + contract
say "Anvil demo (chain state: .demo/anvil-state.json, port $RPC_PORT, chain id 31337)"
if port_busy "$RPC_PORT"; then
  die "Anvil port $RPC_PORT is busy"
fi
anvil --port "$RPC_PORT" --chain-id 31337 --accounts 20 --state "$STATE_FILE" --state-interval 1 --silent >"$LOG_DIR/anvil.log" 2>&1 &
ANVIL_PID=$!
echo "$ANVIL_PID" > "$DEMO_DIR/anvil.pid"
for _ in $(seq 1 60); do
  cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1 && break
  sleep 0.25
done
ACTUAL_CHAIN_ID="$(cast chain-id --rpc-url "$RPC_URL" 2>/dev/null | tr -d '[:space:]' || true)"
[ "$ACTUAL_CHAIN_ID" = "31337" ] || die "Refusing to start: chain ID is '${ACTUAL_CHAIN_ID:-unknown}', expected 31337."
ok "Anvil ready (chain id 31337)"

if [ -s "$ADDR_FILE" ]; then
  CONTRACT_ADDRESS="$(cat "$ADDR_FILE")"
  if ! cast code --rpc-url "$RPC_URL" "$CONTRACT_ADDRESS" 2>/dev/null | grep -q '^0x[0-9a-fA-F]'; then
    die "Contract address in .demo/contract-address has no code on this chain. Run: bash scripts/demo-mode.sh --reset"
  fi
  ok "Reusing contract $CONTRACT_ADDRESS"
else
  (cd "$ROOT/contracts" && forge build --quiet) || die "forge build failed"
  DEPLOY_OUT=$(cd "$ROOT/contracts" && forge create src/Traceability.sol:Traceability \
    --rpc-url "$RPC_URL" --private-key "$ADMIN_KEY" --broadcast \
    --constructor-args "$ADMIN_ADDR" 2>&1) || { echo "$DEPLOY_OUT" >&2; die "contract deployment failed"; }
  CONTRACT_ADDRESS=$(echo "$DEPLOY_OUT" | grep -oE 'Deployed to: 0x[0-9a-fA-F]{40}' | awk '{print $3}')
  [ -n "$CONTRACT_ADDRESS" ] || { echo "$DEPLOY_OUT" >&2; die "contract deployment failed"; }
  echo "$CONTRACT_ADDRESS" > "$ADDR_FILE"
  ok "Contract deployed at $CONTRACT_ADDRESS"
fi

# ---------------------------------------------------------------- 4. test JWKS + signer
say "Test JWKS and local token signer (127.0.0.1 only)"
if [ ! -d "$ROOT/frontend/node_modules" ]; then
  printf '  Installing frontend dependencies (npm ci)...\n'
  (cd "$ROOT/frontend" && npm ci) || die "npm ci failed"
fi
JWKS_PORT="$JWKS_PORT" node "$ROOT/frontend/e2e/jwks-server.mjs" >"$LOG_DIR/jwks.log" 2>&1 &
JWKS_PID=$!
echo "$JWKS_PID" > "$DEMO_DIR/jwks.pid"
for _ in $(seq 1 40); do
  curl -sf "$JWKS_URL" >/dev/null 2>&1 && break
  sleep 0.25
done
curl -sf "$JWKS_URL" >/dev/null || { cat "$LOG_DIR/jwks.log" >&2; die "test JWKS did not start"; }
ok "Existing Playwright test JWKS served at $JWKS_URL"

SIGNER_PORT="$SIGNER_PORT" DEMO_GOOGLE_CLIENT_ID="$DEMO_GOOGLE_CLIENT_ID" \
  DEMO_ACCOUNTS_FILE="$DEMO_DIR/demo-accounts.json" \
  node "$ROOT/scripts/demo/signer.mjs" >"$LOG_DIR/signer.log" 2>&1 &
SIGNER_PID=$!
echo "$SIGNER_PID" > "$DEMO_DIR/signer.pid"
for _ in $(seq 1 40); do
  curl -s -o /dev/null "http://127.0.0.1:$SIGNER_PORT/token?email=nobody@demo.test" && break
  sleep 0.25
done
kill -0 "$SIGNER_PID" 2>/dev/null || { cat "$LOG_DIR/signer.log" >&2; die "demo signer did not start"; }
ok "Demo token signer on 127.0.0.1:$SIGNER_PORT (bound to loopback only)"

# ---------------------------------------------------------------- 5. backend
say "Backend (unmodified code, APP_ENV=demo, test JWKS, 200 ms indexer)"
(cd "$ROOT/backend" && cargo build --quiet) || die "cargo build failed"
env DATABASE_URL="$DATABASE_URL" \
  GOOGLE_CLIENT_ID="$DEMO_GOOGLE_CLIENT_ID" \
  ADMIN_EMAIL="$DEMO_ADMIN_EMAIL" \
  GOOGLE_JWKS_URL="$JWKS_URL" \
  APP_ENV=demo \
  RPC_URL="$RPC_URL" \
  CHAIN_ID=31337 \
  CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  SITE_URL="$WEB_URL" \
  COOKIE_SECURE=false \
  PORT="$API_PORT" \
  INDEXER_POLL_INTERVAL_MS=200 \
  VERIFY_RATE_LIMIT=200 \
  AUTH_RATE_LIMIT=200 \
  "$ROOT/backend/target/debug/backend" >"$LOG_DIR/backend.log" 2>&1 &
BACKEND_PID=$!
echo "$BACKEND_PID" > "$DEMO_DIR/backend.pid"
for _ in $(seq 1 120); do
  curl -sf "$API_URL/api/health" >/dev/null 2>&1 && break
  kill -0 "$BACKEND_PID" 2>/dev/null || break
  sleep 0.25
done
if ! curl -sf "$API_URL/api/health" >/dev/null 2>&1; then
  tail -20 "$LOG_DIR/backend.log" >&2 || true
  die "Backend did not start. See .demo/logs/backend.log"
fi
ok "Backend ready at $API_URL"

# ---------------------------------------------------------------- 6. seed
if [ -f "$DEMO_DIR/seed.done" ]; then
  ok "Demo data already seeded (.demo/seed.done). Use --reset to start from zero."
else
  say "Seed: creating fake accounts and data through the real API and real transactions"
  API_URL="$API_URL" RPC_URL="$RPC_URL" SIGNER_URL="$SIGNER_URL" DATABASE_URL="$DATABASE_URL" \
    CONTRACT_ADDRESS="$CONTRACT_ADDRESS" SITE_URL="$WEB_URL" DEMO_DIR="$DEMO_DIR" \
    node "$ROOT/frontend/scripts/demo-seed.mjs" || die "Demo seed failed"
  ok "Seed finished. Codes: .demo/CODES.html"
fi

# ---------------------------------------------------------------- 7. frontend
say "Frontend demo (port $WEB_PORT, demo panel enabled)"
(cd "$ROOT/frontend" && exec env \
  VITE_API_URL="$API_URL" \
  VITE_RPC_URL="$RPC_URL" \
  VITE_CHAIN_ID=31337 \
  VITE_CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  VITE_GOOGLE_CLIENT_ID="$DEMO_GOOGLE_CLIENT_ID" \
  VITE_SITE_URL="$WEB_URL" \
  VITE_DEMO_MODE=true \
  VITE_DEMO_SIGNER_URL="$SIGNER_URL" \
  ./node_modules/.bin/vite --config vite.demo.config.ts --host localhost --port "$WEB_PORT" --strictPort --bypass-lock) \
  >"$LOG_DIR/frontend.log" 2>&1 &
FRONTEND_PID=$!
echo "$FRONTEND_PID" > "$DEMO_DIR/frontend.pid"
for _ in $(seq 1 120); do
  curl -sf "$WEB_URL" >/dev/null 2>&1 && break
  kill -0 "$FRONTEND_PID" 2>/dev/null || break
  sleep 0.25
done
if ! curl -sf "$WEB_URL" >/dev/null 2>&1; then
  tail -20 "$LOG_DIR/frontend.log" >&2 || true
  die "Frontend did not start. See .demo/logs/frontend.log"
fi
ok "Frontend ready at $WEB_URL"

# ---------------------------------------------------------------- 8. ready
cat <<EOF

MODE DÉMO — données fictives (local seulement)

  Application : $WEB_URL
  API         : $API_URL
  Chaîne      : $RPC_URL (Anvil, chain id 31337)
  Contrat     : $CONTRACT_ADDRESS
  Codes       : .demo/CODES.html
  Guide       : docs/DEMO_GUIDE.md
  Logs        : .demo/logs/
  Données     : .demo/ (votre .dev/ et votre .env ne sont pas touchés)

Dans l'application : bouton « Démo » en bas à droite, choisissez un compte.
Bannière visible : « MODE DÉMO — données fictives ».
Arrêt : Ctrl+C. Redémarrage à zéro : bash scripts/demo-mode.sh --reset
EOF

set +e
wait "$FRONTEND_PID"
WAIT_STATUS=$?
set -e
if [ "$WAIT_STATUS" -ne 0 ] && [ "$WAIT_STATUS" -ne 130 ] && [ "$WAIT_STATUS" -ne 143 ]; then
  die "Frontend stopped unexpectedly (exit $WAIT_STATUS). See .demo/logs/frontend.log"
fi
