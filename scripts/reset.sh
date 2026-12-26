#!/usr/bin/env bash
# Start from zero: stop local dev services and delete all local test data
# (PostgreSQL data, Anvil chain state, deployed contract address, logs).
# Asks for confirmation before deleting anything.
set -euo pipefail
export PATH="$HOME/.foundry/bin:$PATH"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEV_DIR="$ROOT/.dev"

if [ ! -d "$DEV_DIR" ]; then
  echo "Nothing to reset: $DEV_DIR does not exist."
  exit 0
fi

printf 'This deletes all local test data:\n'
printf '  - PostgreSQL data (.dev/pgdata)\n'
printf '  - Anvil chain state and deployed contract (.dev/anvil-state.json, .dev/contract-address)\n'
printf '  - Logs and PID files\n'
printf 'The next scripts/dev.sh starts with an empty database and a new chain.\n\n'
read -r -p "Type 'yes' to confirm: " answer || true
case "$(printf '%s' "${answer:-}" | tr '[:upper:]' '[:lower:]')" in
  yes) ;;
  *)
    echo "Cancelled. Nothing was deleted."
    exit 0
    ;;
esac

echo "Stopping local dev services..."
for name in frontend backend anvil; do
  f="$DEV_DIR/$name.pid"
  [ -f "$f" ] || continue
  pid=$(cat "$f" 2>/dev/null || true)
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then
    kill "$pid" 2>/dev/null || true
  fi
done
sleep 1
if [ -f "$DEV_DIR/pgdata/PG_VERSION" ] && pg_ctl -D "$DEV_DIR/pgdata" status >/dev/null 2>&1; then
  pg_ctl -D "$DEV_DIR/pgdata" -m fast stop >/dev/null 2>&1 || true
fi

rm -rf "$DEV_DIR"
echo "Reset done. Run scripts/dev.sh to start from zero."
