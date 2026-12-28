#!/usr/bin/env bash
# Local development, one command:
#   checks tools and .env, starts PostgreSQL (local cluster in .dev/pgdata),
#   starts Anvil (state in .dev/anvil-state.json), deploys the contract once and
#   reuses it later, writes the contract address for backend and frontend, then
#   starts both. Ctrl+C stops everything cleanly. Data is kept between restarts.
#   scripts/reset.sh starts from zero.
#
# .env only needs ADMIN_EMAIL. GOOGLE_CLIENT_ID is optional (empty = Google hidden).
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

say() { printf '\n== %s ==\n' "$*"; }
ok() { printf '  ok  %s\n' "$*"; }
die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

# ---------------------------------------------------------------- 1. tools
MISSING_TOOLS=0
check_tool() {
  local tool="$1" hint="$2"
  if ! command -v "$tool" >/dev/null 2>&1; then
    printf 'MISSING TOOL: %s — %s\n' "$tool" "$hint" >&2
    MISSING_TOOLS=1
  fi
}
check_tool forge "Foundry is not installed. See https://book.getfoundry.sh/getting-started/installation"
check_tool anvil "Foundry is not installed. See https://book.getfoundry.sh/getting-started/installation"
check_tool cast "Foundry is not installed. See https://book.getfoundry.sh/getting-started/installation"
check_tool cargo "Rust is not installed. See https://rustup.rs"
check_tool node "Node.js 22 is not installed. See https://nodejs.org"
check_tool npm "npm (Node.js 22) is not installed. See https://nodejs.org"
check_tool psql "PostgreSQL is not installed. Example: apt install postgresql"
check_tool initdb "PostgreSQL is not installed. Example: apt install postgresql"
check_tool pg_ctl "PostgreSQL is not installed. Example: apt install postgresql"
check_tool createdb "PostgreSQL is not installed. Example: apt install postgresql"
check_tool curl "curl is not installed. Example: apt install curl"
if [ "$MISSING_TOOLS" -ne 0 ]; then
  die "Install the missing tools listed above, then run scripts/dev.sh again."
fi

# ---------------------------------------------------------------- 2. .env
[ -f "$ROOT/.env" ] || die "Missing file .env. Run: cp .env.example .env, then fill ADMIN_EMAIL (and GOOGLE_CLIENT_ID if you use Google) in .env."
set +e
# shellcheck disable=SC1091
source "$ROOT/.env"
ENV_EXIT=$?
set -e
[ "$ENV_EXIT" -eq 0 ] || die "Cannot read .env. Fix the syntax errors in .env (lines are KEY=value)."
[ -n "${ADMIN_EMAIL:-}" ] || die "ADMIN_EMAIL is empty in .env. Put the email of the admin account there."
case "$ADMIN_EMAIL" in
  *@*.*) ;;
  *) die "ADMIN_EMAIL in .env is not a valid email: $ADMIN_EMAIL" ;;
esac
if [ -n "${GOOGLE_CLIENT_ID:-}" ]; then
  case "$GOOGLE_CLIENT_ID" in
    *.apps.googleusercontent.com) ;;
    *) printf 'WARNING: GOOGLE_CLIENT_ID does not end with .apps.googleusercontent.com. Google sign-in may fail.\n' >&2 ;;
  esac
else
  printf 'Google sign-in is disabled (GOOGLE_CLIENT_ID is empty). Password login works.\n'
fi

RPC_PORT="${RPC_PORT:-8545}"
API_PORT="${API_PORT:-8080}"
WEB_PORT="${WEB_PORT:-5173}"
PG_PORT="${PG_PORT:-55432}"
for pair in "RPC_PORT:$RPC_PORT" "API_PORT:$API_PORT" "WEB_PORT:$WEB_PORT" "PG_PORT:$PG_PORT"; do
  name="${pair%%:*}"
  value="${pair#*:}"
  case "$value" in
    ''|*[!0-9]*) die "$name in .env must be a port number (got: '$value')." ;;
  esac
done
RPC_URL="http://127.0.0.1:$RPC_PORT"
API_URL="http://localhost:$API_PORT"
WEB_URL="http://localhost:$WEB_PORT"

# ---------------------------------------------------------------- 3. setup
DEV_DIR="$ROOT/.dev"
PGDATA="$DEV_DIR/pgdata"
RUN_DIR="$DEV_DIR/run"
LOG_DIR="$DEV_DIR/logs"
STATE_FILE="$DEV_DIR/anvil-state.json"
ADDR_FILE="$DEV_DIR/contract-address"
mkdir -p "$RUN_DIR" "$LOG_DIR"

port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
check_port() {
  local name="$1" port="$2" var="$3"
  if port_busy "$port"; then
    die "Port $port ($name) is already in use. Stop the process that uses it, or set $var=<other port> in .env."
  fi
}

ADMIN_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
ADMIN_ADDR="0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"

ANVIL_PID=""
BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  trap - INT TERM EXIT
  printf '\nStopping local services...\n'
  if [ -n "$FRONTEND_PID" ]; then kill "$FRONTEND_PID" 2>/dev/null || true; fi
  if [ -n "$BACKEND_PID" ]; then kill "$BACKEND_PID" 2>/dev/null || true; fi
  if [ -n "$FRONTEND_PID" ]; then wait "$FRONTEND_PID" 2>/dev/null || true; fi
  if [ -n "$BACKEND_PID" ]; then wait "$BACKEND_PID" 2>/dev/null || true; fi
  if [ -n "$ANVIL_PID" ]; then
    kill -TERM "$ANVIL_PID" 2>/dev/null || true
    wait "$ANVIL_PID" 2>/dev/null || true
  fi
  rm -f "$DEV_DIR"/*.pid
  if [ -f "$PGDATA/PG_VERSION" ] && pg_ctl -D "$PGDATA" status >/dev/null 2>&1; then
    pg_ctl -D "$PGDATA" -m fast stop >/dev/null 2>&1 || true
  fi
  printf 'Stopped. Your data is kept in .dev/ (database, chain state, contract).\n'
  printf 'Run scripts/dev.sh again to resume, or scripts/reset.sh to start from zero.\n'
}
trap cleanup EXIT INT TERM

# ---------------------------------------------------------------- 4. PostgreSQL
say "PostgreSQL (data: .dev/pgdata, port $PG_PORT)"
if pg_ctl -D "$PGDATA" status >/dev/null 2>&1; then
  ok "PostgreSQL already running from a previous start"
else
  check_port "PostgreSQL" "$PG_PORT" "PG_PORT"
  if [ ! -f "$PGDATA/PG_VERSION" ]; then
    printf '  Creating the local database cluster (first start only)...\n'
    if ! initdb -D "$PGDATA" -U postgres --auth=trust -E UTF8 >"$LOG_DIR/initdb.log" 2>&1; then
      tail -20 "$LOG_DIR/initdb.log" >&2 || true
      die "initdb failed. See $LOG_DIR/initdb.log"
    fi
  fi
  if ! pg_ctl -D "$PGDATA" -l "$LOG_DIR/postgres.log" -o "-p $PG_PORT -k /tmp -h 127.0.0.1" -w start >/dev/null; then
    tail -20 "$LOG_DIR/postgres.log" >&2 || true
    tail -20 "$PGDATA"/log/*.log >&2 2>/dev/null || true
    die "PostgreSQL did not start. See $LOG_DIR/postgres.log"
  fi
fi
DATABASE_URL="postgres://postgres@127.0.0.1:$PG_PORT/traceability"
if [ "$(psql "postgres://postgres@127.0.0.1:$PG_PORT/postgres" -U postgres -tAc "SELECT 1 FROM pg_database WHERE datname='traceability'" 2>/dev/null)" != "1" ]; then
  createdb -h 127.0.0.1 -p "$PG_PORT" -U postgres traceability || die "createdb failed on port $PG_PORT"
  ok "Database 'traceability' created"
fi
ok "PostgreSQL ready at 127.0.0.1:$PG_PORT"

# ---------------------------------------------------------------- 5. Anvil
say "Anvil (chain state: .dev/anvil-state.json, port $RPC_PORT)"
check_port "Anvil RPC" "$RPC_PORT" "RPC_PORT"
anvil --port "$RPC_PORT" --chain-id 31337 --state "$STATE_FILE" --silent >"$LOG_DIR/anvil.log" 2>&1 &
ANVIL_PID=$!
echo "$ANVIL_PID" > "$DEV_DIR/anvil.pid"
for _ in $(seq 1 80); do
  cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1 && break
  sleep 0.25
done
if ! cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1; then
  tail -20 "$LOG_DIR/anvil.log" >&2 || true
  die "Anvil did not start on port $RPC_PORT."
fi
ok "Anvil ready at $RPC_URL (chain id 31337)"

# ---------------------------------------------------------------- 6. contract
say "Contract"
CONTRACT_ADDRESS=""
if [ -f "$ADDR_FILE" ]; then
  CANDIDATE=$(tr -d '[:space:]' < "$ADDR_FILE")
  CODE=""
  if [ -n "$CANDIDATE" ]; then
    CODE=$(cast code --rpc-url "$RPC_URL" "$CANDIDATE" 2>/dev/null || true)
  fi
  if [ -n "$CODE" ] && [ "$CODE" != "0x" ]; then
    CONTRACT_ADDRESS="$CANDIDATE"
    ok "Reusing deployed contract $CONTRACT_ADDRESS (kept from the previous start)"
  fi
fi
if [ -z "$CONTRACT_ADDRESS" ]; then
  printf '  Building and deploying the contract (first start only)...\n'
  (cd "$ROOT/contracts" && forge build --quiet) || die "forge build failed."
  DEPLOY_OUT=$(cd "$ROOT/contracts" && forge create src/Traceability.sol:Traceability \
    --rpc-url "$RPC_URL" --private-key "$ADMIN_KEY" --broadcast \
    --constructor-args "$ADMIN_ADDR" 2>&1) || { printf '%s\n' "$DEPLOY_OUT" >&2; die "Contract deployment failed."; }
  CONTRACT_ADDRESS=$(printf '%s\n' "$DEPLOY_OUT" | grep -oE 'Deployed to: 0x[0-9a-fA-F]{40}' | awk '{print $3}' | head -1)
  [ -n "$CONTRACT_ADDRESS" ] || { printf '%s\n' "$DEPLOY_OUT" >&2; die "Could not read the deployed contract address."; }
  printf '%s\n' "$CONTRACT_ADDRESS" > "$ADDR_FILE"
  ok "Deployed Traceability at $CONTRACT_ADDRESS"
fi

# ---------------------------------------------------------------- 7. backend
say "Backend (port $API_PORT)"
if [ ! -d "$ROOT/frontend/node_modules" ]; then
  printf '  Installing frontend dependencies (npm ci)...\n'
  (cd "$ROOT/frontend" && npm ci) || die "npm ci failed in frontend/."
fi
printf '  Building the backend (fast when nothing changed)...\n'
(cd "$ROOT/backend" && cargo build --quiet) || die "cargo build failed in backend/."
check_port "backend API" "$API_PORT" "API_PORT"
env DATABASE_URL="$DATABASE_URL" \
  GOOGLE_CLIENT_ID="${GOOGLE_CLIENT_ID:-}" \
  ADMIN_EMAIL="$ADMIN_EMAIL" \
  APP_ENV=development \
  RPC_URL="$RPC_URL" \
  CHAIN_ID=31337 \
  CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  SITE_URL="$WEB_URL" \
  COOKIE_SECURE=false \
  PORT="$API_PORT" \
  "$ROOT/backend/target/debug/backend" >"$LOG_DIR/backend.log" 2>&1 &
BACKEND_PID=$!
echo "$BACKEND_PID" > "$DEV_DIR/backend.pid"
for _ in $(seq 1 120); do
  curl -sf "$API_URL/api/health" >/dev/null 2>&1 && break
  kill -0 "$BACKEND_PID" 2>/dev/null || break
  sleep 0.25
done
if ! curl -sf "$API_URL/api/health" >/dev/null 2>&1; then
  tail -20 "$LOG_DIR/backend.log" >&2 || true
  die "Backend did not start on port $API_PORT. See $LOG_DIR/backend.log"
fi
ok "Backend ready at $API_URL (health OK)"

# ---------------------------------------------------------------- 8. frontend
say "Frontend (port $WEB_PORT)"
check_port "frontend" "$WEB_PORT" "WEB_PORT"
(cd "$ROOT/frontend" && exec env \
  VITE_API_URL="$API_URL" \
  VITE_RPC_URL="$RPC_URL" \
  VITE_CHAIN_ID=31337 \
  VITE_CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  VITE_GOOGLE_CLIENT_ID="${GOOGLE_CLIENT_ID:-}" \
  VITE_SITE_URL="$WEB_URL" \
  ./node_modules/.bin/vite --host localhost --port "$WEB_PORT" --strictPort) \
  >"$LOG_DIR/frontend.log" 2>&1 &
FRONTEND_PID=$!
echo "$FRONTEND_PID" > "$DEV_DIR/frontend.pid"
for _ in $(seq 1 120); do
  curl -sf "$WEB_URL" >/dev/null 2>&1 && break
  kill -0 "$FRONTEND_PID" 2>/dev/null || break
  sleep 0.25
done
if ! curl -sf "$WEB_URL" >/dev/null 2>&1; then
  tail -20 "$LOG_DIR/frontend.log" >&2 || true
  die "Frontend did not start on port $WEB_PORT. See $LOG_DIR/frontend.log"
fi
ok "Frontend ready at $WEB_URL"

# ---------------------------------------------------------------- 9. ready
cat <<EOF

App ready:
  Frontend : $WEB_URL
  Backend  : $API_URL
  Chain    : $RPC_URL (chain id 31337)
  Contract : $CONTRACT_ADDRESS
  Admin    : $ADMIN_EMAIL
  Logs     : .dev/logs/
  Data     : .dev/ (kept between restarts)

Manual tests: docs/TEST_GUIDE.md
Press Ctrl+C to stop everything.
EOF

set +e
wait "$FRONTEND_PID"
WAIT_STATUS=$?
set -e
if [ "$WAIT_STATUS" -ne 0 ] && [ "$WAIT_STATUS" -ne 130 ] && [ "$WAIT_STATUS" -ne 143 ]; then
  die "Frontend stopped unexpectedly (exit $WAIT_STATUS). See $LOG_DIR/frontend.log"
fi
