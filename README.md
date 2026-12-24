# FrameLocal (free starter)

Clean editorial cards and short vertical 9:16 clips, rendered locally with code.
No design app, no cloud rendering, no subscription. One `config.json`, two commands.

The style is flat and editorial: warm paper, ink, cobalt and emerald, thin grid lines, Space Grotesk headlines and JetBrains Mono numbers. No gradients, glow, 3D or drop shadows.

![Example card](examples/example_card.png)

The example clip is `examples/example_reel_9x16.mp4` (1080x1920, 7 s, H.264).

## Quick start

```bash
npm install
bash check_env.sh
node render_card.js
```

That writes `out/card.png`. For the vertical clip:

```bash
bash render_reel.sh
```

That writes `out/reel_9x16.mp4`. On Windows, run the two `.sh` helpers from Git Bash or WSL, or use `node render_card.js --mode reel` directly.

## What you need

- Node.js 18 or newer
- Google Chrome, Chromium or Microsoft Edge (set `CHROME_PATH` if it is installed somewhere unusual)
- FFmpeg with libx264 (only for the clip)
- Python 3 with Pillow (only for metadata cleanup)

`bash check_env.sh` checks all of this and prints the one command that fixes anything missing.

## Edit the text

Open `config.json` and change the text fields:

| field | what it is |
|---|---|
| `kicker` | small label at the upper left, e.g. "Example data" |
| `meta` | small label at the upper right |
| `title` | headline; use `\n` for a line break |
| `title_accent` | a word or phrase in the title that is set in cobalt |
| `subtitle` | short line under or beside the title |
| `items` | 3 or 4 rows with `label`, `value` and optional `amount` (sets the bar length) and `highlight` |
| `steps` | up to 3 steps with `index`, `title` and `text` |
| `callout` | a small highlighted value with a note |
| `footer` | source or note at the lower edge |
| `style` | `"risograph"` in this free template |
| `reel.duration` | clip length, 6 to 8 seconds |

If `amount` is missing, the number is read from `value`. Bars are scaled to the largest amount.

After each render the script checks the layout and prints a warning if text is too long, overlaps or leaves the safe area. Shorten the text if you see one.

## Output

- Card: 1600x900 PNG.
- Clip: 1080x1920 MP4, 30 fps, H.264, no audio. Text stays inside the safe zones of Reels, TikTok and Shorts (clear of the top bar, the caption area and the buttons on the right). Elements fade in and rise slightly, bars grow from left to right, and the last frame holds so it can be read.
- The card and the clip go through `sanitize_media.sh`, which writes a copy without EXIF, text chunks, container metadata or encoder tags.

Useful options:

```bash
node render_card.js --config my.json --out out/my_card.png
node render_card.js --mode reel --out out/my_clip.mp4
node render_card.js --mode reel --stills 1,3,6.9     # PNG keyframes instead of the clip
bash sanitize_media.sh input.png clean_copy.png
```

## Coding agents

`SKILL.md` is a ready skill file for coding agents such as Cursor or Claude Code. Put this folder in your project and ask: "render a card and 9:16 clip from my notes using this template".

## What is in the free template

- One style: Swiss Risograph.
- One card layout (1600x900) and one vertical clip layout (1080x1920).
- Environment check, metadata cleanup, bundled open fonts (SIL Open Font License).

## Full Box

The Full Box adds the Scholarly Serif style and extra presets, more layouts, and a guided setup.
Pre-order: https://app.lava.top/framelocal

## License

The code is MIT licensed. Space Grotesk and JetBrains Mono are licensed under the SIL Open Font License 1.1 (see `fonts/OFL.txt`).
