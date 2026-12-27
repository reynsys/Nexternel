#!/usr/bin/env bash
# =============================================================================
# The setup code of a new Nexternel: made once, kept in .env as SETUP_CODE.
# The first setup screen asks for it only when it is opened from the internet
# (apps/api/src/auth/setup-code.ts). Called by generate-env.sh and update.sh.
# =============================================================================
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || exit 0
if grep -qE '^SETUP_CODE=.+' .env; then exit 0; fi
# No characters that look alike (0 O, 1 I L).
CODE="$(LC_ALL=C tr -dc 'A-HJKMNP-Z2-9' </dev/urandom | head -c 8 || true)"
[ "${#CODE}" -eq 8 ] || { echo "Could not make a setup code." >&2; exit 1; }
printf '\n# Asked by the first setup screen when it is opened from the internet.\nSETUP_CODE=%s-%s\n' "${CODE:0:4}" "${CODE:4:4}" >>.env
