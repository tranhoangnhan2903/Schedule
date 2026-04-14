#!/usr/bin/env bash
set -euo pipefail

ROOT="/Users/tranhoangnhan/Documents"
PORT="${1:-9000}"
LOG="/tmp/offline_hdca.log"

cd "$ROOT"
echo "Serving $ROOT on 0.0.0.0:${PORT}"
echo "Press Ctrl+C to stop. Logs: $LOG"
python3 -m http.server "$PORT" --bind 0.0.0.0 --directory "$ROOT" 2>&1 | tee "$LOG"
