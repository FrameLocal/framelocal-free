#!/usr/bin/env bash
# render_reel.sh - render a 6-8 second vertical 1080x1920 (9:16) clip from config.json.
# Usage: bash render_reel.sh [output.mp4] [config.json]
# Extra flags are passed through, e.g.: bash render_reel.sh --stills 1,3,6.9
set -euo pipefail
cd "$(dirname "$0")"
OUT="${1:-out/reel_9x16.mp4}"
CFG="${2:-config.json}"
if [[ "${1:-}" == --* ]]; then
  exec node render_card.js --mode reel "$@"
fi
exec node render_card.js --mode reel --out "$OUT" --config "$CFG"
