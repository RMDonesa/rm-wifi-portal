#!/usr/bin/env bash
# Upload portal files to the MikroTik router. LIVE: clients see the change at once.
#   ./scripts/push.sh                     dry run: lists files changed vs git HEAD
#   ./scripts/push.sh --apply             uploads them
#   ./scripts/push.sh --apply file ...    uploads the named files (paths relative to portal/),
#                                         e.g. setting.json, which git ignores
# Router settings come from router.env (copy router.env.example). The router's current copy
# of every file is saved to .raw/pre-push-<timestamp>/ first, and the rollback command is printed.
# Files you delete locally are NOT removed from the router (do that in Winbox > Files).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f router.env ] && . ./router.env
HOST="${ROUTER_SSH:-admin@192.168.88.1}"
DIR="${ROUTER_DIR:-hotspot}"; DIR="${DIR#/}"; DIR="${DIR%/}"

APPLY=0; FROM=""
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1; shift ;;
    --from) FROM="${2%/}"; shift 2 ;;
    -h|--help) sed -n '2,9p' "$0"; exit 0 ;;
    *) break ;;
  esac
done
SRC="${FROM:-portal}"

FILES=()
if [ $# -gt 0 ]; then
  for f in "$@"; do FILES+=("${f#portal/}"); done
else
  while IFS= read -r line; do
    st="${line:0:2}"; p="${line:3}"
    case "$st" in *D*) continue ;; esac
    case "$p" in *" -> "*) p="${p##* -> }" ;; esac
    p="${p#\"}"; p="${p%\"}"
    if [ -d "$p" ]; then
      while IFS= read -r g; do FILES+=("${g#portal/}"); done < <(find "$p" -type f ! -name .DS_Store)
    else
      FILES+=("${p#portal/}")
    fi
  done < <(git status --porcelain -- portal/)
fi
[ ${#FILES[@]} -gt 0 ] || { echo "Nothing changed in portal/ vs git HEAD. Name files to force (e.g. setting.json)."; exit 0; }

KEEP=()
for f in "${FILES[@]}"; do
  case "$f" in data/*|*.backup|*/.duckversions/*|.duckversions/*|setting.example.json) echo "  skip $f"; continue ;; esac
  if [ ! -f "$SRC/$f" ]; then
    if [ -n "$FROM" ]; then echo "  skip $f (not in backup: it was new; remove it in Winbox if needed)"; continue; fi
    echo "Not a file: $SRC/$f"; exit 1
  fi
  KEEP+=("$f")
done
[ ${#KEEP[@]} -gt 0 ] || { echo "Nothing to upload."; exit 0; }
FILES=("${KEEP[@]}")

echo "Target: $HOST:/$DIR   Source: $SRC/"
for f in "${FILES[@]}"; do echo "  $f"; done
if [ "$APPLY" -ne 1 ]; then echo "Dry run. Re-run with --apply to upload."; exit 0; fi

BK=".raw/pre-push-$(date +%Y%m%d-%H%M%S)"
BATCH="$(mktemp /tmp/rwp-sftp-XXXXXX)"
trap 'rm -f "$BATCH"' EXIT
for f in "${FILES[@]}"; do
  mkdir -p "$BK/$(dirname "$f")"
  printf '%s\n' "-get \"/$DIR/$f\" \"$BK/$f\"" >> "$BATCH"
done
for f in "${FILES[@]}"; do
  printf '%s\n' "put \"$SRC/$f\" \"/$DIR/$f\"" >> "$BATCH"
done

echo "Connecting to $HOST (backup to $BK/ and upload in one session)..."
FAIL=0
if ! sftp -o ConnectTimeout=8 -o BatchMode=no -b "$BATCH" "$HOST"; then
  echo "FAILED during upload (new folder? create it first in Winbox > Files)."
  FAIL=1
fi
for f in "${FILES[@]}"; do [ -f "$BK/$f" ] || echo "  (new on router) $f"; done
[ "$FAIL" -eq 0 ] && echo "Done. Test on a phone (forget the network or use a private tab; portals are cached)."
echo "Rollback: ./scripts/push.sh --apply --from $BK ${FILES[*]}"
exit $FAIL
