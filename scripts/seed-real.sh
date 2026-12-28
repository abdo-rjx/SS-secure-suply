#!/usr/bin/env bash
# Seed the NORMAL local database (no demo mode, no demo banner, no demo panel).
#
#   bash scripts/dev.sh        # in another terminal: PostgreSQL, Anvil, contract, backend, frontend
#   bash scripts/seed-real.sh  # fills accounts and data through the real API + real Anvil transactions
#
# Creates 2 cooperatives, 2 transporters, 2 sellers and 2 clients with invented
# names and @example.com emails, plus 4 products, cartons and orders in all
# states, one dispute, some sold units and complete histories. The admin account
# is created with scripts/create-admin.sh (random password written to
# .dev/ACCOUNTS.md, gitignored) or, if it already exists, its password is asked
# (hidden) so the seed can log in as admin.
#
# Writes .dev/ACCOUNTS.md and .dev/seed-real-accounts.json (both inside the
# gitignored .dev/ directory).
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

say() { printf '\n== %s ==\n' "$*"; }
ok() { printf '  ok  %s\n' "$*"; }
die() { printf '\nERROR: %s\n' "$*" >&2; exit 1; }

if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi
[ -n "${ADMIN_EMAIL:-}" ] || die "ADMIN_EMAIL is empty. Set it in .env."
case "$ADMIN_EMAIL" in
  *@*.*) ;;
  *) die "ADMIN_EMAIL is not a valid email: $ADMIN_EMAIL" ;;
esac

RPC_PORT="${RPC_PORT:-8545}"
API_PORT="${API_PORT:-8080}"
WEB_PORT="${WEB_PORT:-5173}"
PG_PORT="${PG_PORT:-55432}"
RPC_URL="${RPC_URL:-http://127.0.0.1:$RPC_PORT}"
API_URL="${API_URL:-http://127.0.0.1:$API_PORT}"
WEB_URL="${WEB_URL:-http://localhost:$WEB_PORT}"
SITE_URL="${SITE_URL:-$WEB_URL}"
DATABASE_URL="${DATABASE_URL:-postgres://postgres@127.0.0.1:$PG_PORT/traceability}"
DEV_DIR="${DEV_DIR:-$ROOT/.dev}"
ADDR_FILE="$DEV_DIR/contract-address"

for tool in node npm psql curl cast; do
  command -v "$tool" >/dev/null 2>&1 || die "Missing tool: $tool"
done

say "Check the normal dev stack (scripts/dev.sh)"
curl -sf "$API_URL/api/health" >/dev/null 2>&1 || die "Backend is not running at $API_URL. Start it first with: bash scripts/dev.sh"
cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1 || die "Anvil is not running at $RPC_URL. Start it first with: bash scripts/dev.sh"
CONTRACT_ADDRESS="${CONTRACT_ADDRESS:-$(tr -d '[:space:]' < "$ADDR_FILE" 2>/dev/null || true)}"
[ -n "$CONTRACT_ADDRESS" ] || die "Contract address not found in $ADDR_FILE. Start scripts/dev.sh first."
ok "backend $API_URL, Anvil $RPC_URL, contract $CONTRACT_ADDRESS"
[ -d "$ROOT/frontend/node_modules" ] || die "frontend/node_modules is missing. Start scripts/dev.sh first (it runs npm ci)."

# Schema must exist (backend applies migrations at startup).
psql "$DATABASE_URL" -tAc "SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='users'" 2>/dev/null | grep -q 1 \
  || die "Database $DATABASE_URL is not initialized. Start scripts/dev.sh first."
NON_ADMIN_USERS="$(psql "$DATABASE_URL" -tAc "SELECT count(*) FROM users WHERE lower(email) <> lower('$ADMIN_EMAIL')" | tr -d '[:space:]')"
if [ "$NON_ADMIN_USERS" != "0" ]; then
  die "The database already contains $NON_ADMIN_USERS non-admin accounts. Seed from zero: bash scripts/reset.sh (type yes), bash scripts/dev.sh, then bash scripts/seed-real.sh."
fi

ADMIN_EXISTS="$(psql "$DATABASE_URL" -tAc "SELECT count(*) FROM users WHERE lower(email) = lower('$ADMIN_EMAIL')" | tr -d '[:space:]')"
if [ "$ADMIN_EXISTS" = "0" ]; then
  say "Create the admin account with scripts/create-admin.sh (random password, Argon2id)"
  ADMIN_PASSWORD="$(node -e "console.log(require('node:crypto').randomBytes(12).toString('hex'))")"
  printf '%s\n' "$ADMIN_PASSWORD" | bash "$ROOT/scripts/create-admin.sh" --password-stdin || die "Admin creation failed"
  ok "Admin created for $ADMIN_EMAIL"
else
  say "Admin account already exists for $ADMIN_EMAIL"
  if [ -n "${REAL_ADMIN_PASSWORD:-}" ]; then
    ADMIN_PASSWORD="$REAL_ADMIN_PASSWORD"
  else
    [ -t 0 ] || die "Admin already exists: set REAL_ADMIN_PASSWORD or run interactively to type the admin password."
    read -r -s -p "Mot de passe administrateur existant : " ADMIN_PASSWORD
    printf '\n'
  fi
  [ -n "$ADMIN_PASSWORD" ] || die "Empty admin password."
fi
export ADMIN_PASSWORD

say "Seed real accounts and data (real API calls + real Anvil transactions)"
API_URL="$API_URL" RPC_URL="$RPC_URL" CONTRACT_ADDRESS="$CONTRACT_ADDRESS" \
  SITE_URL="$SITE_URL" ADMIN_EMAIL="$ADMIN_EMAIL" ADMIN_PASSWORD="$ADMIN_PASSWORD" \
  DEV_DIR="$DEV_DIR" \
  node "$ROOT/frontend/scripts/seed-real.mjs" || die "Seed failed"
unset ADMIN_PASSWORD

say "Done"
ok "Accounts and codes: $DEV_DIR/ACCOUNTS.md (gitignored)"
ok "Machine-readable accounts: $DEV_DIR/seed-real-accounts.json"
