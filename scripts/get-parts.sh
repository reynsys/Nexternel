#!/usr/bin/env bash
# =============================================================================
# Download every part a version of Nexternel needs. Changes nothing that runs:
#
#   get-parts.sh <docker-compose.yml of that version> <the Nexternel folder>
#
# Used by the installer and by every update, before anything is touched. A part that is already here is not
# downloaded again. Nexternel's own parts are named with their fingerprint (@sha256:…), so Docker refuses
# one that is damaged or was swapped. Only the optional parts this home uses (COMPOSE_PROFILES) are included.
# =============================================================================
set -uo pipefail
FILE="$1" DIR="$2"
IMAGES="$(docker compose -f "$FILE" --project-directory "$DIR" --env-file "$DIR/.env" config --images)" || exit 1
[ -n "$IMAGES" ] || { echo "error: this version names no parts"; exit 1; }
# alpine: update.sh's settings copy
for image in $(printf '%s\nalpine:3.20\n' "$IMAGES" | sort -u); do
  docker image inspect "$image" >/dev/null 2>&1 && continue
  name="${image%@*}"
  for try in 1 2 3; do
    if docker pull -q "$image" >/dev/null; then echo "Downloaded ${name##*/}"; continue 2; fi
    [ "$try" = 3 ] || { echo "Trying ${name##*/} again"; sleep 5; }
  done
  echo "error: ${name##*/} could not be downloaded"
  exit 1
done
