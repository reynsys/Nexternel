#!/usr/bin/env bash
# =============================================================================
# Clear Docker's leftovers. Every update runs this when it has finished; it is safe to run by hand:
#
#   cd ~/nexternel && ./scripts/tidy-docker.sh
#
# - build files: Docker keeps every step of every build, about 1 GB more with each update. The
#   newest 2 GB stay, so the next update is still quick; the rest is cleared.
# - old versions of the programs Nexternel downloads (postgres, esphome, …) that this version no
#   longer names. Never an image a container (running or stopped) was made from, and never other
#   software's images: only other versions of the programs Nexternel uses.
# Never fails: whatever Docker refuses is left as it is.
# =============================================================================
set -u
export LC_ALL=C
cd "$(dirname "$0")/.." || exit 0
[ -f docker-compose.yml ] || exit 0
KEEP_BUILD="${KEEP_BUILD:-2gb}"

free_space() { df -h . 2>/dev/null | awk 'NR == 2 { print $4 }'; }
BEFORE="$(free_space)"

# 1. Images no tag points to any more, then the old build files
#    (newer Docker calls the amount to keep --max-used-space, older Docker --keep-storage).
why() { tr '\n' ' ' | cut -c1-200; }
ERR="$(docker image prune -f 2>&1 >/dev/null)" || echo "Old unnamed images not cleared: $(printf '%s' "$ERR" | why)"
ERR="$(docker builder prune -f --max-used-space "$KEEP_BUILD" 2>&1 >/dev/null)" \
  || ERR="$(docker builder prune -f --keep-storage "$KEEP_BUILD" 2>&1 >/dev/null)" \
  || echo "Old build files not cleared: $(printf '%s' "$ERR" | why)"

# 2. Old versions of the programs Nexternel uses.
plain() { sed -E 's#^docker\.io/##; s#^library/##'; }
WANTED="$(
  {
    awk '$1 == "image:" { print $2 }' docker-compose.yml           # every program, every profile
    sed -nE 's/^FROM[[:space:]]+([^[:space:]]+).*/\1/p' apps/*/Dockerfile 2>/dev/null  # what builds start from
    sed -nE 's/.*UPDATER_IMAGE = "([^"]+)".*/\1/p' apps/api/src/system/updates.ts 2>/dev/null  # runs updates
    echo alpine:3.20                                               # update.sh's settings copy
  } | tr -d "\"'\r" | plain | sort -u
)"
PROGRAMS="$(printf '%s\n' "$WANTED" | sed -E 's/:[^:/]+$//' | sort -u)"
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
