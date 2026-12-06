#!/usr/bin/env bash
# Download the portal folder from the MikroTik router into portal/ (read-only on the router).
#   ./scripts/pull.sh
# Router settings come from router.env (copy router.env.example).
# - Full raw copy, including data/ with per-user files -> .raw/portal/ (git-ignored)
# - Copy without per-user data                          -> portal/
# Then review with `git diff` before committing: pulling overwrites local edits.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f router.env ] && . ./router.env
HOST="${ROUTER_SSH:-admin@192.168.88.1}"
DIR="${ROUTER_DIR:-hotspot}"; DIR="${DIR#/}"; DIR="${DIR%/}"
TMP="$(mktemp -d /tmp/rwp-pull-XXXXXX)"
trap 'rm -rf "$TMP"' EXIT

echo "Downloading $HOST:/$DIR ..."
# macOS scp uses SFTP by default; fall back to the legacy SCP protocol (-O).
if ! scp -q -r -o ConnectTimeout=8 "$HOST:/$DIR" "$TMP/" 2>/dev/null; then
  rm -rf "${TMP:?}"/*
  scp -q -r -O -o ConnectTimeout=8 "$HOST:/$DIR" "$TMP/"
fi
SRCDIR="$TMP/$(basename "$DIR")"
[ -n "$(ls -A "$SRCDIR" 2>/dev/null)" ] || { echo "Download is empty, aborting."; exit 1; }

rm -rf .raw/portal; mkdir -p .raw/portal; cp -R "$SRCDIR/." .raw/portal/
mkdir -p portal
rsync -a --delete --exclude data/ --exclude '*.backup' --exclude .DS_Store --exclude .duckversions/ \
  --exclude setting.example.json "$SRCDIR/" portal/
echo "Pulled into portal/. Review with: git diff --stat"
