#!/usr/bin/env bash
# =============================================================================
# Clear Docker's leftovers. Every update runs this when it has finished; it is safe to run by hand:
#
#   cd ~/nexternel && ./scripts/tidy-docker.sh
#
# - Nexternel's own parts from the versions before this one.
# - build files: up to V5.22.1 every home built Nexternel itself and kept about 2 GB for it. They are
#   cleared once, together with the parts that were built here.
# - old versions of the programs Nexternel downloads (postgres, esphome, …) that this version no
#   longer names. Never an image a container (running or stopped) was made from, and never other
#   software's images: only other versions of the programs Nexternel uses.
# Never fails: whatever Docker refuses is left as it is.
# =============================================================================
set -u
export LC_ALL=C
cd "$(dirname "$0")/.." || exit 0
[ -f docker-compose.yml ] || exit 0

free_space() { df -h . 2>/dev/null | awk 'NR == 2 { print $4 }'; }
BEFORE="$(free_space)"

why() { tr '\n' ' ' | cut -c1-200; }

# 1. Nexternel's own parts: only the ones this version names stay (they are named by fingerprint).
#    Docker itself refuses to remove one that a container still uses.
SETTINGS="$(docker compose config 2>/dev/null)" || SETTINGS=""
OWN="$(printf '%s\n' "$SETTINGS" | sed -nE 's/^ +image: "?([^" ]+)@(sha256:[0-9a-f]{64})"?$/\1 \2/p')"
if [ -n "$OWN" ]; then
  KEEP="$(printf '%s\n' "$OWN" | awk '{ print $2 }' | sort -u)"
  for repo in $(printf '%s\n' "$OWN" | awk '{ print $1 }' | sed -E 's/:[^:/]+$//' | sort -u); do
    docker images --digests --format '{{.Repository}} {{.Digest}}' 2>/dev/null | sort -u | while read -r name digest; do
      [ "$name" = "$repo" ] && [ "$digest" != "<none>" ] || continue
      printf '%s\n' "$KEEP" | grep -qxF "$digest" && continue
      docker rmi "$repo@$digest" >/dev/null 2>&1 && echo "Removed a part of the previous version"
    done
  done
  # Built on this server by an earlier version: "<folder>-api" and so on, and the build files with them.
  PROJECT="$(printf '%s\n' "$SETTINGS" | sed -n 's/^name: //p' | head -1)"
  BUILT=0
  for part in api ui plugins local-name door-link; do
    docker image inspect "$PROJECT-$part:latest" >/dev/null 2>&1 || continue
    docker rmi "$PROJECT-$part:latest" >/dev/null 2>&1 && BUILT=1
  done
  if [ "$BUILT" = 1 ]; then
    echo "Removed the parts that were built on this server"
    ERR="$(docker builder prune -af 2>&1 >/dev/null)" || echo "Old build files not cleared: $(printf '%s' "$ERR" | why)"
  fi
fi

# 2. Images no name points to any more.
ERR="$(docker image prune -f 2>&1 >/dev/null)" || echo "Old unnamed images not cleared: $(printf '%s' "$ERR" | why)"

# 3. Old versions of the programs Nexternel uses.
plain() { sed -E 's#^docker\.io/##; s#^library/##'; }
WANTED="$(
  {
    awk '$1 == "image:" { print $2 }' docker-compose.yml           # every program, every profile
    sed -nE 's/.*UPDATER_IMAGE = "([^"]+)".*/\1/p' apps/api/src/system/updates.ts 2>/dev/null  # runs updates
    echo alpine:3.20                                               # update.sh's settings copy
  } | tr -d "\"'\r" | plain | sort -u
)"
# What Nexternel's parts are made from came with building here: every version of it may go.
PROGRAMS="$(
  {
    printf '%s\n' "$WANTED"
    sed -nE 's/^FROM[[:space:]]+(--platform=[^[:space:]]+[[:space:]]+)?([^[:space:]]+).*/\2/p' apps/*/Dockerfile 2>/dev/null | plain
  } | sed -E 's/:[^:/]+$//' | sort -u
)"
# Without a list of containers nothing can be judged safe: stop here.
if ! CONTAINERS="$(docker ps -aq 2>/dev/null)"; then
  echo "Old program versions kept: Docker did not list its containers ($(docker ps -aq 2>&1 >/dev/null | why))."
  exit 0
fi
if ! USED="$(printf '%s\n' "$CONTAINERS" | xargs -r docker inspect --format '{{.Image}}' 2>/dev/null | sort -u)" \
  || { [ -n "$CONTAINERS" ] && [ -z "$USED" ]; }; then
  echo "Old program versions kept: Docker did not say which images its containers use."
  exit 0
fi
if [ -n "$WANTED" ]; then
  docker images --no-trunc --format '{{.Repository}} {{.Tag}} {{.ID}}' 2>/dev/null | while read -r repo tag id; do
    [ -n "$tag" ] && [ "$tag" != "<none>" ] || continue
    name="$(printf '%s\n' "$repo" | plain)"
    printf '%s\n' "$PROGRAMS" | grep -qxF "$name" || continue
    printf '%s\n' "$WANTED" | grep -qxF "$name:$tag" && continue
    printf '%s\n' "$USED" | grep -qxF "$id" && continue
    if ERR="$(docker rmi "$repo:$tag" 2>&1 >/dev/null)"; then echo "Removed the old $name:$tag"
    else echo "Kept $name:$tag: $(printf '%s' "$ERR" | why)"; fi
  done
fi

echo "Docker's leftovers cleared (free space: $BEFORE before, $(free_space) now)."
exit 0
