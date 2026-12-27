#!/usr/bin/env bash
# Create the administrator account from the terminal.
#
#   bash scripts/create-admin.sh                 password typed hidden (twice)
#   printf '%s' "$PW" | bash scripts/create-admin.sh --password-stdin
#
# The admin email is ADMIN_EMAIL from .env (or the environment). The password
# is hashed with Argon2id by the backend `manage` binary, never printed and
# never logged. Nobody can create an admin through the sign-up page.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

PASSWORD_STDIN=0
for arg in "$@"; do
  case "$arg" in
    --password-stdin) PASSWORD_STDIN=1 ;;
    -h|--help) sed -n '2,11p' "$0"; exit 0 ;;
    *) die "Unknown argument: $arg" ;;
  esac
done

if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi

[ -n "${ADMIN_EMAIL:-}" ] || die "ADMIN_EMAIL is empty. Set it in .env (the email of the administrator)."
DATABASE_URL="${DATABASE_URL:-postgres://postgres@127.0.0.1:${PG_PORT:-55432}/traceability}"

if [ "$PASSWORD_STDIN" -eq 1 ]; then
  IFS= read -r PW || true
else
  read -r -s -p "Mot de passe administrateur (10 caractères minimum) : " PW
  printf '\n'
  read -r -s -p "Confirmer le mot de passe : " PW2
  printf '\n'
  [ "$PW" = "$PW2" ] || die "Les mots de passe ne correspondent pas."
  unset PW2
fi
[ -n "${PW:-}" ] || die "Empty password."
if [ "${#PW}" -lt 10 ]; then
  unset PW
  die "The password must contain at least 10 characters."
fi

printf 'Building the account management binary...\n'
(cd "$ROOT/backend" && cargo build --quiet --bin manage) || { unset PW; die "cargo build failed"; }

printf '%s\n' "$PW" | env DATABASE_URL="$DATABASE_URL" \
  "$ROOT/backend/target/debug/manage" create-admin \
  --email "$ADMIN_EMAIL" --name "Administrateur" --password-stdin
STATUS=$?
unset PW
exit "$STATUS"
