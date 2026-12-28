#!/usr/bin/env bash
# Reset the password of an existing password account from the terminal.
#
#   bash scripts/reset-password.sh                         asks email + hidden password
#   bash scripts/reset-password.sh email@example.com       asks hidden password
#   printf '%s' "$PW" | bash scripts/reset-password.sh --password-stdin email@example.com
#
# All existing sessions of the account are signed out. Google-only accounts
# cannot be reset here: accounts are never merged automatically.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

PASSWORD_STDIN=0
EMAIL=""
for arg in "$@"; do
  case "$arg" in
    --password-stdin) PASSWORD_STDIN=1 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    -*) die "Unknown option: $arg" ;;
    *) EMAIL="$arg" ;;
  esac
done

if [ -z "$EMAIL" ]; then
  read -r -p "E-mail du compte : " EMAIL
fi
[ -n "$EMAIL" ] || die "Email is required."

if [ -f "$ROOT/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$ROOT/.env"
  set +a
fi
DATABASE_URL="${DATABASE_URL:-postgres://postgres@127.0.0.1:${PG_PORT:-55432}/traceability}"

if [ "$PASSWORD_STDIN" -eq 1 ]; then
  IFS= read -r PW || true
else
  read -r -s -p "Nouveau mot de passe (10 caractères minimum) : " PW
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
  "$ROOT/backend/target/debug/manage" reset-password \
  --email "$EMAIL" --password-stdin
STATUS=$?
unset PW
exit "$STATUS"
