---
name: framelocal
description: Render a clean editorial card (1600x900 PNG) and a short vertical 9:16 clip (1080x1920 MP4) from the user's notes using config.json. Use when the user asks to render a card, chart card or 9:16 clip from notes with this template.
---

# Local Renderer

Turns short notes into one editorial card and one 6-8 second vertical clip, rendered locally.

## Steps

1. Check the environment once: `bash check_env.sh`. If something is missing, run the fix command it prints. If `node_modules/` is missing, run `npm install`.
2. Read the user's notes and fill `config.json`:
   - `title`: at most 2 short lines, use `\n` for the break. `title_accent`: one word from the title to highlight.
   - `subtitle`: one short sentence.
   - `items`: 3 or 4 rows, short `label`, `value` as shown (e.g. "$0"), `amount` as a number for the bar length. Set `"highlight": true` on the key row.
   - `steps`: up to 3 steps, short title and one short line of text. Remove `steps` if the notes have none.
   - `callout`: optional highlighted value plus a short note.
   - `footer`: source line. If the numbers are illustrative, say so (e.g. "Example data").
   - Keep `"style": "risograph"`. Other styles are part of the Full Box.
   - Keep the JSON valid: no comments, no trailing commas.
3. Render:
   - `node render_card.js --out out/card.png`
   - `node render_card.js --mode reel --out out/reel_9x16.mp4`
4. Check the output:
   - If the render prints `LAYOUT WARNINGS`, shorten the text named in the warning and render again.
   - Look at the PNG (and 3-4 frames of the clip, e.g. `node render_card.js --mode reel --stills 1,3,5,6.9`) and confirm nothing is cut off or overlapping.
   - Check the clip: `ffprobe -v error -show_entries stream=codec_name,width,height,pix_fmt,r_frame_rate:format=duration -of default=nw=1 out/reel_9x16.mp4`. Expect h264, 1080x1920, yuv420p, 30 fps, 6-8 s.
5. Report the paths of the finished files.

## Rules

- Keep the flat editorial look: do not add gradients, shadows, glow, 3D or emoji.
- Do not invent numbers. Use the user's numbers, or label illustrative numbers as example data.
- Everything runs locally; do not upload files anywhere.
