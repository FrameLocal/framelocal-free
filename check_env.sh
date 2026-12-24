#!/usr/bin/env bash
# check_env.sh - check that this computer can render cards and 9:16 clips.
# Usage: bash check_env.sh
set -uo pipefail
cd "$(dirname "$0")"

MISSING=0
OS="$(uname -s 2>/dev/null || echo unknown)"

ok()   { echo "  [ok]      $1"; }
warn() { echo "  [warn]    $1"; }
bad()  { echo "  [missing] $1"; echo "            fix: $2"; MISSING=$((MISSING+1)); }

install_hint() {
  case "$1" in
    node)   case "$OS" in Darwin) echo "brew install node   (or download Node.js 18+ from https://nodejs.org)";; MINGW*|MSYS*|CYGWIN*) echo "winget install OpenJS.NodeJS.LTS   (or download Node.js 18+ from https://nodejs.org)";; *) echo "sudo apt install nodejs npm   (or install Node.js 18+ from https://nodejs.org)";; esac ;;
    ffmpeg) case "$OS" in Darwin) echo "brew install ffmpeg";; MINGW*|MSYS*|CYGWIN*) echo "winget install Gyan.FFmpeg";; *) echo "sudo apt install ffmpeg";; esac ;;
    python) case "$OS" in Darwin) echo "brew install python";; MINGW*|MSYS*|CYGWIN*) echo "winget install Python.Python.3.12";; *) echo "sudo apt install python3 python3-pil";; esac ;;
    pillow) echo "python3 -m pip install pillow   (on Windows: py -m pip install pillow)";;
    chrome) case "$OS" in Darwin) echo "install Google Chrome from https://www.google.com/chrome/";; MINGW*|MSYS*|CYGWIN*) echo "install Google Chrome or Microsoft Edge";; *) echo "install Google Chrome from https://www.google.com/chrome/ or: sudo apt install chromium";; esac ;;
  esac
}

echo "Checking the local renderer environment..."

# Node.js
if command -v node >/dev/null 2>&1; then
  NV="$(node -v | sed 's/^v//')"; NMAJOR="${NV%%.*}"
  if [ "${NMAJOR:-0}" -ge 18 ] 2>/dev/null; then ok "Node.js $NV"; else bad "Node.js $NV is too old (need 18 or newer)" "$(install_hint node)"; fi
else
  bad "Node.js not found" "$(install_hint node)"
fi

# npm + dependency
if [ -d node_modules/playwright-core ]; then ok "dependency playwright-core installed";
elif command -v npm >/dev/null 2>&1; then bad "dependency playwright-core not installed yet" "npm install";
else bad "npm not found (comes with Node.js)" "$(install_hint node)"; fi

# Browser
BROWSER=""
if [ -n "${CHROME_PATH:-}" ] && [ -f "${CHROME_PATH:-}" ]; then BROWSER="$CHROME_PATH"; fi
if [ -z "$BROWSER" ]; then
  PROGRAMFILES_X86="$(printenv "PROGRAMFILES(X86)" 2>/dev/null || true)"
  for c in "/usr/bin/google-chrome" "/usr/bin/google-chrome-stable" "/usr/bin/chromium" "/usr/bin/chromium-browser" "/snap/bin/chromium" "/usr/bin/microsoft-edge" \
           "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" "/Applications/Chromium.app/Contents/MacOS/Chromium" "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
           "${PROGRAMFILES:-/nonexistent}/Google/Chrome/Application/chrome.exe" "${PROGRAMFILES_X86:-/nonexistent}/Google/Chrome/Application/chrome.exe" \
           "${LOCALAPPDATA:-/nonexistent}/Google/Chrome/Application/chrome.exe" "${PROGRAMFILES_X86:-/nonexistent}/Microsoft/Edge/Application/msedge.exe"; do
    if [ -f "$c" ]; then BROWSER="$c"; break; fi
  done
fi
if [ -n "$BROWSER" ]; then ok "browser found: $BROWSER"; else bad "no Chrome, Chromium or Edge found" "$(install_hint chrome)   (or set CHROME_PATH to the browser executable)"; fi

# FFmpeg
if command -v ffmpeg >/dev/null 2>&1 && command -v ffprobe >/dev/null 2>&1; then
  if ffmpeg -hide_banner -encoders 2>/dev/null | grep libx264 >/dev/null; then ok "ffmpeg with H.264 (libx264)"; else bad "ffmpeg is installed but has no libx264 encoder" "$(install_hint ffmpeg)"; fi
else
  bad "ffmpeg / ffprobe not found (needed for the 9:16 clip)" "$(install_hint ffmpeg)"
fi

# Python + Pillow (metadata cleanup)
PY=""
for c in python3 python py; do if command -v "$c" >/dev/null 2>&1; then PY="$c"; break; fi; done
if [ -n "$PY" ]; then
  ok "$PY found"
  if "$PY" -c "import PIL" >/dev/null 2>&1; then ok "Pillow installed (PNG metadata cleanup)"; else bad "Pillow not installed for $PY" "$(install_hint pillow)"; fi
else
  bad "Python 3 not found (needed for metadata cleanup)" "$(install_hint python)"
fi

# Fonts
if [ -f "fonts/SpaceGrotesk-VariableFont_wght.ttf" ] && [ -f "fonts/JetBrainsMono-VariableFont_wght.ttf" ]; then ok "bundled fonts present"; else bad "bundled fonts missing from fonts/" "unpack the archive again so the fonts/ folder is included"; fi

# bash for helper scripts
if command -v bash >/dev/null 2>&1; then ok "bash found"; else warn "bash not found: on Windows run the .sh helpers from Git Bash or WSL"; fi

echo
if [ "$MISSING" -eq 0 ]; then
  echo "All set. Next: edit config.json, then run"
  echo "  node render_card.js"
  echo "  bash render_reel.sh"
  exit 0
else
  echo "$MISSING item(s) missing. Run the fix command(s) above, then run bash check_env.sh again."
  exit 1
fi
