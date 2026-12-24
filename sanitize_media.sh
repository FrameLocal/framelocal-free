#!/usr/bin/env bash
# sanitize_media.sh - remove metadata from a .png or .mp4 and write a clean copy.
#
# Usage:
#   bash sanitize_media.sh [--force] [--paper '#RRGGBB'] <input_file> <output_file>
#
#   Input and output must be two different files. The input is never modified.
#   If the output already exists, the script stops unless --force is given.
#   --paper: colour used to fill transparency in PNG files (default '#FAF8F4').
#
#   PNG: pixels are copied into a clean RGB image and saved without text chunks, EXIF or colour
#        profile metadata. EXIF orientation is applied first; transparency is filled with the paper colour.
#   MP4: streams are copied without re-encoding, with container metadata, chapters and encoder tags removed.
#   Exit codes: 0 = done and verified clean; 2 = argument error; 3 = processing or verification error.

set -euo pipefail

die() { echo "sanitize_media: ERROR: $2" >&2; exit "$1"; }

FORCE=0
PAPER="#FAF8F4"
ARGS=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --force) FORCE=1 ;;
    --paper) [ "$#" -ge 2 ] || die 2 "--paper requires a value like '#FAF8F4'"; PAPER="$2"; shift ;;
    --paper=*) PAPER="${1#--paper=}" ;;
    -h|--help) sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    --*) die 2 "unknown option: $1" ;;
    *) ARGS+=("$1") ;;
  esac
  shift
done

[ "${#ARGS[@]}" -eq 2 ] || die 2 "usage: sanitize_media.sh [--force] [--paper '#RRGGBB'] <input_file> <output_file>"
[[ "$PAPER" =~ ^#[0-9A-Fa-f]{6}$ ]] || die 2 "--paper must be '#RRGGBB', got: $PAPER"

IN="${ARGS[0]}"
OUT="${ARGS[1]}"
[ -f "$IN" ] || die 2 "input file not found: $IN"
OUTDIR="$(dirname "$OUT")"
[ -d "$OUTDIR" ] || die 2 "output directory does not exist: $OUTDIR"
[ "$(readlink -f "$IN")" != "$(readlink -m "$OUT")" ] || die 2 "output points to the input file; choose a different output path"
if [ -e "$OUT" ] && [ "$IN" -ef "$OUT" ]; then die 2 "output is the same file as input"; fi
if [ -e "$OUT" ] || [ -L "$OUT" ]; then
  [ "$FORCE" -eq 1 ] || die 2 "output already exists: $OUT (pass --force to replace it)"
  [ -f "$OUT" ] || die 2 "output exists and is not a regular file: $OUT"
fi

ext_of() { printf '%s' "${1##*.}" | tr '[:upper:]' '[:lower:]'; }
EXT="$(ext_of "$OUT")"
IN_EXT="$(ext_of "$IN")"
case "$IN_EXT" in png|mp4) ;; *) die 2 "unsupported input type: .$IN_EXT (supported: png, mp4)" ;; esac
[ "$EXT" = "$IN_EXT" ] || die 2 "output extension .$EXT does not match input .$IN_EXT"

TMP="$(mktemp "$OUTDIR/.sanitize.XXXXXX.$EXT")"
cleanup() { rm -f "$TMP"; }
trap cleanup EXIT

if [ "$EXT" = "png" ]; then
  command -v python3 >/dev/null 2>&1 || die 3 "python3 not installed"
  python3 - "$IN" "$TMP" "$PAPER" <<'PY' || die 3 "PNG sanitization failed (is Pillow installed? run: python3 -m pip install pillow)"
import sys
from PIL import Image, ImageOps
from PIL.PngImagePlugin import PngInfo
src, dst, paper = sys.argv[1], sys.argv[2], sys.argv[3]
paper_rgb = tuple(int(paper[i:i+2], 16) for i in (1, 3, 5))
im = Image.open(src)
im.load()
im = ImageOps.exif_transpose(im)
size = im.size
if im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and "transparency" in im.info) or "transparency" in im.info:
    rgba = im.convert("RGBA")
    bg = Image.new("RGBA", rgba.size, paper_rgb + (255,))
    bg.alpha_composite(rgba)
    im = bg.convert("RGB")
elif im.mode != "RGB":
    im = im.convert("RGB")
clean = Image.frombytes("RGB", size, im.tobytes())
clean.save(dst, format="PNG", pnginfo=PngInfo(), icc_profile=None)
PY
  RESULT="$(python3 - "$TMP" <<'PY' || die 3 "PNG verification failed"
import struct, sys
from PIL import Image
p = sys.argv[1]
data = open(p, "rb").read()
chunks, i = [], 8
while i < len(data):
    n = struct.unpack(">I", data[i:i+4])[0]
    chunks.append(data[i+4:i+8].decode("latin1"))
    i += 12 + n
bad = [c for c in chunks if c in ("tEXt", "zTXt", "iTXt", "eXIf", "tIME")]
im = Image.open(p)
if bad or im.mode != "RGB":
    print("FAIL: " + ",".join(bad or [im.mode])); sys.exit(1)
print("OK, no metadata (PNG chunks: " + " ".join(dict.fromkeys(chunks)) + "; RGB %dx%d)" % im.size)
PY
)"
else
  command -v ffmpeg >/dev/null 2>&1 || die 3 "ffmpeg not installed"
  command -v ffprobe >/dev/null 2>&1 || die 3 "ffprobe not installed"
  ffmpeg -nostdin -v error -y -i "$IN" -map 0 -map_metadata -1 -map_chapters -1 \
    -fflags +bitexact -flags:v +bitexact -flags:a +bitexact -c copy -movflags +faststart -f mp4 "$TMP" \
    || die 3 "ffmpeg failed"
  RESULT="$(python3 - "$TMP" <<'PY' || die 3 "MP4 verification failed"
import json, subprocess, sys
p = sys.argv[1]
j = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_format", "-show_streams", "-show_chapters", "-of", "json", p],
                              capture_output=True, text=True, check=True).stdout)
ignore = {"handler_name", "language", "vendor_id", "major_brand", "minor_version", "compatible_brands"}
found = ["format:" + k for k in j.get("format", {}).get("tags", {}) if k.lower() not in ignore]
for idx, s in enumerate(j.get("streams", [])):
    found += ["stream%d:%s" % (idx, k) for k in s.get("tags", {}) if k.lower() not in ignore]
if j.get("chapters"): found.append("chapters")
raw = open(p, "rb").read()
for m in (b"Lavf", b"Lavc", b"xmpmeta"):
    if m in raw: found.append("bytes:" + m.decode())
if found:
    print("FAIL: " + ", ".join(found)); sys.exit(1)
fm = j["format"]
st = ", ".join("%s:%s %sx%s" % (s.get("codec_type"), s.get("codec_name"), s.get("width", ""), s.get("height", "")) for s in j["streams"])
print("OK, no metadata or encoder tags (%s; duration %.2fs)" % (st, float(fm.get("duration", 0))))
PY
)"
fi

if [ "$FORCE" -eq 1 ]; then mv -f "$TMP" "$OUT"; else ln "$TMP" "$OUT" || die 2 "output appeared during processing: $OUT"; rm -f "$TMP"; fi
trap - EXIT
echo "sanitize_media: done"
echo "  output:   $OUT (copy; input unchanged)"
echo "  metadata: $RESULT"
