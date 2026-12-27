#!/usr/bin/env bash
# =============================================================================
# Update Nexternel to the latest release:
#
#   cd ~/nexternel && ./scripts/update.sh
#
# - keeps your settings (.env), backups, device files and camera list untouched
# - saves a safety copy of your settings in backups/ first
# - removes files the new version no longer uses
# - downloads all of the new version's parts first; until they are here nothing is touched
# - starts the new version; if it does not answer, the previous one (still on the server) comes back
#
# Options: NEXTERNEL_SOURCE (a release .tar.gz URL or file), FORCE=1 (reinstall the same version)
# Your home data lives in the databases; Nexternel's automatic backups protect it.
# =============================================================================
set -euo pipefail

# In the log (not on a terminal) every line gets its time, in UTC; the screen shows it in the home's time.
# The step lines ("==>") stay as they are, because Nexternel reads the step from them, and are followed by
# a line with the time the step began.
if [ -z "${UPDATE_STAMPED:-}" ] && [ ! -t 1 ]; then
  export UPDATE_STAMPED=1
  set +e
  bash "$0" "$@" 2>&1 | while IFS= read -r line || [ -n "$line" ]; do
    TZ=UTC printf -v now '%(%Y-%m-%dT%H:%M:%SZ)T' -1
    case "$line" in
      *'==>'*) printf '%s\n%s (step)\n' "$line" "$now" ;;
      UPDATE-SUMMARY*) printf '%s\n' "$line" ;;
      *) printf '%s %s\n' "$now" "$line" ;;
    esac
  done
  exit "${PIPESTATUS[0]}"
fi
# Plain byte order for sort and comm, whatever the machine's language settings.
export LC_ALL=C

RELEASE_URL="https://github.com/reynsys/nexternel/releases/latest/download/nexternel.tar.gz"
SOURCE="${NEXTERNEL_SOURCE:-$RELEASE_URL}"

say() { printf '\033[1;32m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m X\033[0m  %s\n' "$*" >&2; exit 1; }

cd "$(dirname "$0")/.."
DIR="$PWD"
[ -f docker-compose.yml ] && [ -f .env ] || die "Run this inside your Nexternel folder (it has docker-compose.yml and .env)."

as_docker() {
  if docker info >/dev/null 2>&1; then bash -c "$1"; else sg docker -c "$1"; fi
}

CURRENT="$(cat VERSION 2>/dev/null || echo "an older version")"
TMP="$(mktemp -d)"

# What the update used: the whole computer's processor and memory every 3 seconds, and the disk before and
# after. Written as one line at the end, whatever the result. Never a reason for an update to fail.
disk_used() { df -Pk "$DIR" 2>/dev/null | awk 'NR == 2 { print $3 }'; }
BEGAN="$(date +%s)"
DISK_BEFORE="$(disk_used || true)"
watch_use() {
  local a b c d e f g h total idle last_total=0 last_idle=0 free
  while [ -d "$TMP" ]; do
    read -r _ a b c d e f g h _ </proc/stat || return 0
    total=$((a + b + c + d + e + f + g + h)); idle=$((d + e))
    free="$(awk '/^MemAvailable/ { print $2 }' /proc/meminfo)"
    [ "$last_total" -eq 0 ] || [ "$total" -le "$last_total" ] \
      || echo "$((100 - 100 * (idle - last_idle) / (total - last_total))) $free" >>"$TMP/use"
    last_total=$total; last_idle=$idle
    sleep 3
  done
}
watch_use >/dev/null 2>&1 &
WATCHER=$!
summary() {
  local all
  kill "$WATCHER" 2>/dev/null || true
  all="$(awk '/^MemTotal/ { print $2 }' /proc/meminfo)"
  awk -v began="$BEGAN" -v ended="$(date +%s)" -v all="$all" -v before="${DISK_BEFORE:-0}" -v after="$(disk_used || echo 0)" '
    { n++; cpu += $1; if ($1 > top) top = $1; if (low == "" || $2 < low) low = $2 }
    END {
      printf "UPDATE-SUMMARY {\"began\":%d,\"ended\":%d,\"cpuAverage\":%s,\"cpuHighest\":%s,\"memoryHighestKb\":%s,\"memoryKb\":%d,\"diskBeforeKb\":%d,\"diskAfterKb\":%d}\n",
        began, ended, n ? int(cpu / n + 0.5) : "null", n ? top : "null", n ? all - low : "null", all, before, after
    }' "$TMP/use" 2>/dev/null || true
}
touch "$TMP/use"
trap 'summary; rm -rf "$TMP"' EXIT
# Never stop silently: say which step failed.
trap 'printf "\033[1;31m X\033[0m  The update stopped at line %s (%s). Nothing after that step was changed.\n" "$LINENO" "$BASH_COMMAND" >&2' ERR
mkdir -p "$TMP/new"

say "Getting the latest Nexternel…"
if [ -f "$SOURCE" ]; then
  tar -xzf "$SOURCE" -C "$TMP/new" --strip-components=1   # from the button: Nexternel has checked its signature
else
  # Only what Nexternel's own key signed is installed. The key is the one this version came with.
  curl -fsSL -o "$TMP/new.tar.gz" "$SOURCE"
  curl -fsSL -o "$TMP/new.sig" "$SOURCE.sig" || die "The download has no signature, so it was not installed."
  { echo "-----BEGIN PUBLIC KEY-----"
    sed -nE 's/^export const RELEASE_KEY = "([^"]+)".*/\1/p' apps/api/src/system/release-key.ts
    echo "-----END PUBLIC KEY-----"; } >"$TMP/key.pem"
  base64 -d "$TMP/new.sig" >"$TMP/new.sig.raw" 2>/dev/null || true
  openssl pkeyutl -verify -pubin -inkey "$TMP/key.pem" -rawin -in "$TMP/new.tar.gz" -sigfile "$TMP/new.sig.raw" >/dev/null 2>&1 \
    || die "The download is not signed by Nexternel, so it was not installed."
  tar -xzf "$TMP/new.tar.gz" -C "$TMP/new" --strip-components=1
fi
[ -f "$TMP/new/VERSION" ] && [ -f "$TMP/new/.release-files" ] || die "The download is not a Nexternel release."
NEW="$(cat "$TMP/new/VERSION")"

if [ "$NEW" = "$CURRENT" ] && [ "${FORCE:-}" != "1" ]; then
  say "Nexternel $CURRENT is already the latest version."
  exit 0
fi
say "Updating $CURRENT → $NEW"

# 0. Everything the new version needs. This version keeps running, and nothing in this folder changes, until
# it is all here; without internet the update simply stops.
say "Downloading Nexternel $NEW (this version keeps running)…"
as_docker "bash '$TMP/new/scripts/get-parts.sh' '$TMP/new/docker-compose.yml' '$DIR'" \
  || die "Nexternel $NEW could not be downloaded. Nothing was changed; $CURRENT is still running."

# Files the user (or Nexternel at run time) owns: never replaced by a release.
KEEP_IF_PRESENT=(go2rtc/go2rtc.yaml mosquitto/config/mosquitto.conf caddy/Caddyfile)
for f in "${KEEP_IF_PRESENT[@]}"; do
  if [ -f "$f" ]; then rm -f "$TMP/new/$f"; fi
done

# 1. Safety copy of settings (some files are written by Nexternel's services, so read them via Docker).
STAMP="$(date +%Y-%m-%d-%H%M)"
mkdir -p backups
# ESPHome's build cache (esphome/.esphome) is rebuilt automatically and can be very large: skip it.
as_docker "docker run --rm -v '$DIR':/n alpine:3.20 tar -czf /n/backups/pre-update-$STAMP.tar.gz -C /n --exclude=esphome/.esphome .env mosquitto/config esphome go2rtc" \
  && say "Settings saved in backups/pre-update-$STAMP.tar.gz"

# Nexternel's code folders belong to the release (never your data). Build output is left alone,
# and so are private skin packs.
CODE_DIRS=(apps packages db)
list_code_files() {
  # Only folders that exist (an installation made by copying files may lack some, e.g. db/).
  local dirs=() d
  for d in "${CODE_DIRS[@]}"; do [ -d "$d" ] && dirs+=("$d"); done
  [ "${#dirs[@]}" -gt 0 ] || return 0
  { find "${dirs[@]}" -type f -not -path "*/node_modules/*" -not -path "*/dist/*" \
      -not -path "apps/ui/src/skins/local/*" 2>/dev/null || true; } | sort -u
}

# 2. Copy of the current release files, to put back if the update fails.
# Everything in the code folders, plus the previous release's own files (or, on the first update of
# an installation made by copying files, the usual top-level ones).
CURRENT_FILES="$(
  {
    list_code_files
    if [ -f .release-files ]; then cat .release-files; else ls -1 docker-compose.yml install.sh package.json package-lock.json 2>/dev/null; fi
  } | sort -u
)"
printf '%s\n' "$CURRENT_FILES" > "$TMP/current-files"
tar -czf "$TMP/previous.tar.gz" --ignore-failed-read -T "$TMP/current-files" 2>/dev/null || true

# 3. Remove files the new release no longer has, then copy the new release in.
# Files the previous release had and this one does not, plus anything in the code folders that
# this release lacks (files once copied in by hand, e.g. with FileZilla, which never deletes).
OBSOLETE="$(
  {
    [ -f .release-files ] && comm -23 <(sort -u .release-files) <(sort -u "$TMP/new/.release-files")
    comm -23 <(list_code_files) <(sort -u "$TMP/new/.release-files")
  } | sort -u
)"
printf '%s\n' "$OBSOLETE" | while IFS= read -r f; do
  if [ -n "$f" ] && [ -f "$f" ]; then rm -f -- "$f"; fi
done
tar -C "$TMP/new" -cf - . | tar -C "$DIR" -xf -

# A setup code for servers installed before there was one (kept when there is one).
bash scripts/setup-code.sh || true

# 4. Start the new version; on failure, go back.
say "Starting Nexternel $NEW…"
if as_docker "docker compose up -d --remove-orphans"; then
  API_PORT="$(grep -E '^API_PORT=' .env | tail -1 | cut -d= -f2 | tr -d '\r"' || true)"
  # 5 minutes (ANSWER_TRIES: shorter in the update test, release/test-update.sh).
  for _ in $(seq 1 "${ANSWER_TRIES:-100}"); do
    if curl -sf -m 3 "http://127.0.0.1:${API_PORT:-4000}/api/v1/health" >/dev/null 2>&1; then
      say "Nexternel $NEW is running."
      # Versions before V5.12.12 reloaded the message service with `docker kill -s HUP`, which Docker
      # records as "stopped by hand": after the computer restarts it is then left off. One restart of
      # the message service clears that record (a second or two; devices reconnect by themselves).
      older_than_5_12_12() {
        case "$CURRENT" in
          V[0-9]*) [ "$(printf '%s\n' "$CURRENT" V5.12.12 | sort -V | head -1)" != V5.12.12 ] ;;
          *) true ;;  # no version file: older still
        esac
      }
      if older_than_5_12_12 \
        && as_docker "docker ps -q --filter name=^nexternel-mosquitto\$ | grep -q ."; then
        if as_docker "docker restart nexternel-mosquitto" >/dev/null 2>&1; then
          say "Device messages restarted once, so they start again with the computer."
        else
          say "Device messages could not be restarted: press Restart device messages in Settings → System → Help & troubleshooting."
        fi
      fi
      # Settings copies made before updates: keep the newest 10 (names sort by date). Removed
      # through Docker, because some were written by Docker as another user. Never fails the update.
      OLD_COPIES="$( { ls -1 backups 2>/dev/null | grep -E '^pre-update-[0-9-]+\.tar\.gz$' | sort -r | tail -n +11 | tr '\n' ' '; } || true)"
      if [ -n "$OLD_COPIES" ]; then
        if as_docker "docker run --rm -v '$DIR/backups':/b -w /b alpine:3.20 rm -f -- $OLD_COPIES" >/dev/null 2>&1; then
          say "Older settings copies removed: $(printf '%s' "$OLD_COPIES" | wc -w) (the newest 10 kept)."
        else
          say "Older settings copies kept: they could not be removed."
        fi
      fi
      # The previous version's parts and old program versions: clear them (never fails).
      say "Clearing what the previous version used (Nexternel is already running)…"
      as_docker "bash scripts/tidy-docker.sh" 2>/dev/null || true
      say "Update finished."
      exit 0
    fi
    sleep 3
  done
  # It started but never answered: say so with what it wrote, then go back like any other failure.
  printf '%s\n' "Nexternel $NEW started but did not answer. Its last messages:"
  as_docker "docker compose ps -a; docker compose logs --no-color --tail 60 api" 2>&1 | cut -c1-600 || true
fi

if [ -f "$TMP/previous.tar.gz" ]; then
  say "The update failed — putting $CURRENT back…"
  comm -23 <(sort -u "$TMP/new/.release-files") <(tar -tzf "$TMP/previous.tar.gz" | sort -u) | while IFS= read -r f; do
    if [ -n "$f" ] && [ -f "$f" ]; then rm -f -- "$f"; fi
  done
  tar -xzf "$TMP/previous.tar.gz" -C "$DIR"
  # Its parts are still on the server, also when that version was built here: they are only started again.
  as_docker "docker compose up -d --remove-orphans" && die "Update to $NEW failed; $CURRENT is running again."
fi
die "Update to $NEW failed. Your settings copy is in backups/pre-update-$STAMP.tar.gz."
