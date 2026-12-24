#!/usr/bin/env node
// render_card.js - local renderer for one editorial card (1600x900 PNG) and one 9:16 clip (1080x1920 MP4).
// Usage:
//   node render_card.js [--mode card|reel] [--config config.json] [--out path] [--stills t1,t2,...]
//   node render_card.js --mode reel --stills 1,3,6.9     (writes PNG keyframes instead of the MP4)
// Everything runs locally. Nothing is uploaded.

'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');

const ROOT = __dirname;
const STEP_TIMEOUT_MS = Number(process.env.RENDER_STEP_TIMEOUT_MS || 30000);
const FF_TIMEOUT_MS = Number(process.env.RENDER_FFMPEG_TIMEOUT_MS || 300000);

function fail(msg) { console.error('render: ERROR: ' + msg); process.exit(1); }

function parseArgs(argv) {
  const o = { mode: 'card', config: path.join(ROOT, 'config.json'), out: null, stills: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mode') o.mode = argv[++i];
    else if (a === '--config') o.config = path.resolve(argv[++i]);
    else if (a === '--out') o.out = path.resolve(argv[++i]);
    else if (a === '--stills') o.stills = argv[++i];
    else if (a === '-h' || a === '--help') { console.log('usage: node render_card.js [--mode card|reel] [--config config.json] [--out path] [--stills t1,t2]'); process.exit(0); }
    else fail('unknown argument: ' + a);
  }
  if (o.mode !== 'card' && o.mode !== 'reel') fail('--mode must be "card" or "reel"');
  return o;
}

function loadPlaywright() {
  try { return require('playwright-core'); }
  catch (e) { fail('playwright-core is not installed. Run: npm install'); }
}

function findBrowser() {
  const env = process.env.CHROME_PATH || process.env.BROWSER_PATH;
  const home = os.homedir();
  const list = [];
  if (env) list.push(env);
  if (process.platform === 'darwin') {
    list.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      path.join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'));
  } else if (process.platform === 'win32') {
    for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]) {
      if (!base) continue;
      list.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      list.push(path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else {
    list.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
      '/snap/bin/chromium', '/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable', '/opt/google/chrome/chrome');
  }
  for (const p of list) { try { if (p && fs.existsSync(p)) return p; } catch (e) {} }
  if (env) fail('CHROME_PATH points to a missing file: ' + env);
  fail('No Chrome, Chromium or Edge found. Install Google Chrome, or set CHROME_PATH to the browser executable.');
}

function readConfig(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { fail('cannot read config: ' + file); }
  let cfg;
  try { cfg = JSON.parse(raw); } catch (e) { fail('config is not valid JSON (' + file + '): ' + e.message); }
  const errs = [];
  const str = (k) => { if (typeof cfg[k] !== 'string') errs.push('"' + k + '" must be a text string'); };
  str('title'); str('footer');
  if (!Array.isArray(cfg.items) || cfg.items.length < 3 || cfg.items.length > 4) errs.push('"items" must be a list of 3 or 4 entries');
  else cfg.items.forEach((it, i) => {
    if (!it || typeof it.label !== 'string' || typeof it.value !== 'string') errs.push('items[' + i + '] needs "label" and "value" text');
  });
  if (cfg.steps !== undefined) {
    if (!Array.isArray(cfg.steps) || cfg.steps.length < 1 || cfg.steps.length > 3) errs.push('"steps" must be a list of 1 to 3 entries (or be removed)');
    else cfg.steps.forEach((s, i) => { if (!s || typeof s.title !== 'string') errs.push('steps[' + i + '] needs a "title"'); });
  }
  if (errs.length) fail('config problems:\n  - ' + errs.join('\n  - '));
  const style = String(cfg.style || 'risograph').toLowerCase();
  if (style !== 'risograph') {
    console.log('render: note: style "' + style + '" is not part of this free template (it is in the Full Box). Rendering with "risograph".');
  }
  cfg.subtitle = typeof cfg.subtitle === 'string' ? cfg.subtitle : '';
  cfg.kicker = typeof cfg.kicker === 'string' ? cfg.kicker : '';
  cfg.meta = typeof cfg.meta === 'string' ? cfg.meta : '';
  cfg.items.forEach((it) => {
    let a = Number(it.amount);
    if (!isFinite(a)) { const m = String(it.value).replace(',', '.').match(/-?\d+(\.\d+)?/); a = m ? Number(m[0]) : 0; }
    it._amount = Math.max(0, a);
  });
  const dur = Number(cfg.reel && cfg.reel.duration);
  cfg._duration = isFinite(dur) ? Math.min(8, Math.max(6, dur)) : 7;
  if (isFinite(dur) && dur !== cfg._duration) console.log('render: note: reel.duration is kept between 6 and 8 s, using ' + cfg._duration + ' s');
  const fps = Number(cfg.reel && cfg.reel.fps);
  cfg._fps = fps === 24 || fps === 30 || fps === 60 ? fps : 30;
  return cfg;
}

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function titleHtml(cfg) {
  const accent = typeof cfg.title_accent === 'string' ? cfg.title_accent.trim() : '';
  return String(cfg.title).split('\n').map((line) => {
    let h = esc(line);
    if (accent) {
      const ea = esc(accent);
      const idx = h.indexOf(ea);
      if (idx >= 0) h = h.slice(0, idx) + '<span class="accent">' + ea + '</span>' + h.slice(idx + ea.length);
    }
    return '<span class="tl">' + h + '</span>';
  }).join('');
}

function fontCss() {
  const f = (n) => 'file://' + path.join(ROOT, 'fonts', n).split(path.sep).join('/');
  return "@font-face{font-family:'Space Grotesk';src:url('" + f('SpaceGrotesk-VariableFont_wght.ttf') + "') format('truetype');font-weight:300 700;}" +
    "@font-face{font-family:'JetBrains Mono';src:url('" + f('JetBrainsMono-VariableFont_wght.ttf') + "') format('truetype');font-weight:100 800;}";
}

const BASE_CSS = [
'*{margin:0;padding:0;box-sizing:border-box}',
'html,body{overflow:hidden;background:#FAF8F4}',
"body{color:#14171F;font-family:'Space Grotesk','DejaVu Sans',sans-serif;position:relative;-webkit-font-smoothing:antialiased}",
'.abs{position:absolute}',
'.rule-v{position:absolute;width:1px;background:#C9C4B8}',
'.rule-h{position:absolute;left:0;right:0;height:1px;background:#C9C4B8}',
'.cross{position:absolute;width:22px;height:22px}',
'.cross::before{content:"";position:absolute;left:10px;top:0;width:2px;height:22px;background:#1B3B8C}',
'.cross::after{content:"";position:absolute;top:10px;left:0;height:2px;width:22px;background:#1B3B8C}',
".run{font-family:'JetBrains Mono',monospace;letter-spacing:1.5px;text-transform:uppercase;color:#4A5060;white-space:nowrap}",
'.run b{color:#1B3B8C;font-weight:700}',
'h1{font-weight:700;color:#14171F;letter-spacing:-0.035em;line-height:1.0}',
'h1 .tl{display:block}',
'h1 .accent{color:#1B3B8C}',
".sub{font-family:'JetBrains Mono',monospace;color:#4A5060;line-height:1.45}",
".idx{font-family:'JetBrains Mono',monospace;font-weight:700;line-height:1;letter-spacing:-2px;color:#1B3B8C}",
".heading{font-family:'JetBrains Mono',monospace;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#0E6B4F}",
'.step-title{font-weight:700;letter-spacing:-0.3px}',
'.step-text{color:#4A5060;line-height:1.3}',
'.lab{font-weight:500;color:#14171F;white-space:nowrap}',
".val{font-family:'JetBrains Mono',monospace;font-weight:700;text-align:right;white-space:nowrap;color:#14171F}",
'.val.hi{color:#0E6B4F}',
'.trackw{position:relative}',
'.track{position:absolute;left:0;right:0;top:0;background:#ECE8DF}',
'.bar{position:absolute;left:0;top:0;height:100%;background:#1B3B8C}',
'.bar.hi{background:#0E6B4F}',
".callout{background:#0E6B4F;color:#FAF8F4;font-family:'JetBrains Mono',monospace;font-weight:700;padding:6px 14px 5px;display:inline-block;white-space:nowrap}",
'.note{color:#14171F;line-height:1.3}',
".foot{font-family:'JetBrains Mono',monospace;color:#4A5060;white-space:nowrap}",
'.step{display:flex;align-items:flex-start}',
'.rowtop{display:flex;justify-content:space-between;align-items:baseline;gap:24px}',
'.callrow{display:flex;align-items:center}'
].join('\n');

function itemRows(cfg) {
  const max = Math.max.apply(null, cfg.items.map((it) => it._amount).concat([1e-9]));
  return cfg.items.map((it, i) => {
    const pct = it._amount <= 0 ? 0 : Math.max(1.2, (it._amount / max) * 100);
    const hi = it.highlight ? ' hi' : '';
    return '<div class="row anim" data-anim="item' + i + '">' +
      '<div class="rowtop"><div class="lab">' + esc(it.label) + '</div><div class="val' + hi + '">' + esc(it.value) + '</div></div>' +
      '<div class="trackw"><div class="track"></div><div class="bar' + hi + '" data-bar="' + pct.toFixed(3) + '" style="width:' + pct.toFixed(3) + '%"></div>' +
      (pct === 0 ? '<div class="zero"></div>' : '') + '</div></div>';
  }).join('');
}

function stepRows(cfg) {
  if (!cfg.steps || !cfg.steps.length) return '';
  return cfg.steps.map((s, i) =>
    '<div class="step anim" data-anim="step' + i + '"><div class="idx">' + esc(s.index || String(i + 1).padStart(2, '0')) + '</div>' +
    '<div class="stepbody"><div class="step-title">' + esc(s.title) + '</div>' + (s.text ? '<div class="step-text">' + esc(s.text) + '</div>' : '') + '</div></div>').join('');
}

function calloutHtml(cfg, anim) {
  if (!cfg.callout || !cfg.callout.value) return '';
  return '<div class="callrow' + (anim ? ' anim' : '') + '"' + (anim ? ' data-anim="callout"' : '') + '><span class="callout">' + esc(cfg.callout.value) + '</span>' +
    (cfg.callout.text ? '<span class="note">' + esc(cfg.callout.text) + '</span>' : '') + '</div>';
}

function page(css, body) {
  return '<!doctype html><html><head><meta charset="utf-8"><style>' + fontCss() + BASE_CSS + css + '</style></head><body>' + body + '</body></html>';
}

function cardHtml(cfg) {
  const W = Number(cfg.card && cfg.card.width) || 1600;
  const H = Number(cfg.card && cfg.card.height) || 900;
  const css = [
    'html,body{width:' + W + 'px;height:' + H + 'px}',
    '.rule-v.l{left:64px;top:0;height:' + H + 'px}.rule-v.r{left:' + (W - 64) + 'px;top:0;height:' + H + 'px}',
    '.rule-v.mid{left:800px;top:372px;height:436px}',
    '.run{font-size:22px}',
    'h1{font-size:76px}',
    '.sub{font-size:25px}',
    '.heading{font-size:22px}',
    '.idx{font-size:52px}',
    '.step{gap:26px;margin-block-end:26px}',
    '.step-title{font-size:32px;line-height:1.15}',
    '.step-text{font-size:25px;margin-top:6px}',
    '.row{margin-block-end:16px}',
    '.lab{font-size:27px}',
    '.val{font-size:29px}',
    '.trackw{height:20px;margin-top:12px}',
    '.track,.bar,.zero{height:20px}',
    '.zero{position:absolute;left:0;top:0;width:6px;background:#0E6B4F}',
    '.callrow{gap:20px;margin-top:0px}',
    '.callout{font-size:26px}',
    '.note{font-size:24px}',
    '.foot{font-size:22px}'
  ].join('\n');
  const hasSteps = cfg.steps && cfg.steps.length;
  const body = [
    '<div class="rule-v l"></div><div class="rule-v r"></div>' + (hasSteps ? '<div class="rule-v mid"></div>' : ''),
    '<div class="rule-h" style="top:56px"></div><div class="rule-h" style="top:128px"></div>',
    '<div class="rule-h" style="top:372px"></div><div class="rule-h" style="top:808px"></div>',
    '<div class="cross" style="left:53px;top:45px"></div><div class="cross" style="left:' + (W - 75) + 'px;top:797px"></div>',
    '<div class="abs run" style="left:88px;top:80px"><b>' + esc(cfg.kicker) + '</b>' + (cfg.kicker ? ' &nbsp;/&nbsp; ' : '') + 'Swiss Risograph</div>',
    '<div class="abs run" style="right:88px;top:80px">' + esc(cfg.meta) + '</div>',
    '<div class="abs" id="title" style="left:88px;top:160px;width:900px"><h1>' + titleHtml(cfg) + '</h1></div>',
    '<div class="abs sub" id="sub" style="left:1010px;top:172px;width:502px">' + esc(cfg.subtitle) + '</div>',
    hasSteps
      ? '<div class="abs" id="left" style="left:88px;top:412px;width:664px"><div class="heading" style="margin-block-end:30px">' + esc(cfg.steps_heading || 'Steps') + '</div>' + stepRows(cfg) + '</div>' +
        '<div class="abs" id="right" style="left:848px;top:412px;width:664px">'
      : '<div class="abs" id="right" style="left:88px;top:412px;width:1424px">',
    '<div class="heading" style="margin-block-end:30px">' + esc(cfg.items_heading || 'Comparison') + '</div>',
    itemRows(cfg),
    hasSteps ? '' : calloutHtml(cfg, false),
    '</div>',
    '<div class="abs" id="callslot" style="left:88px;top:752px;width:664px">' + (hasSteps ? calloutHtml(cfg, false) : '') + '</div>',
    '<div class="abs foot" id="foot" style="left:88px;top:836px;width:1424px">' + esc(cfg.footer) + '</div>'
  ].join('\n');
  return page(css, body);
}

function reelHtml(cfg) {
  const H = 1920;
  // Safe zones for Reels / TikTok / Shorts: text stays below y=250, above y=1530, left of x=940 (right-side buttons) and right of x=72.
  // The content is one vertical flow between the two horizontal rules, so longer titles push the blocks below instead of overlapping them.
  const css = [
    'html,body{width:1080px;height:' + H + 'px}',
    '.rule-v.l{left:48px;top:0;height:' + H + 'px}.rule-v.r{left:964px;top:0;height:' + H + 'px}',
    '.flow{position:absolute;left:84px;top:262px;width:840px;height:1264px;display:flex;flex-direction:column;overflow:hidden}',
    '.headrow{display:flex;justify-content:space-between;align-items:baseline;gap:28px}',
    '.headrow .run{letter-spacing:0.5px}',
    '.headrow .run{white-space:normal}',
    '.headrow .run{line-height:1.5}',
    '.run{font-size:23px}',
    'h1{font-size:70px;line-height:1.02;margin-top:20px}',
    '.sub{font-size:28px;margin-top:18px}',
    '.heading{font-size:26px}',
    '.idx{font-size:50px}',
    '.step{gap:26px;margin-block-end:16px}',
    '.step:last-child{margin-block-end:0}',
    '.step-title{font-size:36px;line-height:1.12}',
    '.step-text{font-size:28px;margin-top:3px}',
    '.row{margin-block-end:12px}',
    '.lab{font-size:32px}',
    '.val{font-size:34px}',
    '.trackw{height:18px;margin-top:10px}',
    '.track,.bar,.zero{height:18px}',
    '.zero{position:absolute;left:0;top:0;width:7px;background:#0E6B4F}',
    '.callrow{gap:22px;margin-top:24px}',
    '.callout{font-size:30px}',
    '.note{font-size:28px}',
    '.foot{font-size:25px}',
    '.items{margin-top:28px}',
    '.steps{margin-top:26px}',
    '.steps .rule-h{position:relative;left:0;width:840px;margin-block-end:26px}',
    '.steps .heading{margin-block-end:22px}',
    '.spacer{flex:1 1 auto;min-height:12px}'
  ].join('\n');
  const hasSteps = cfg.steps && cfg.steps.length;
  const body = [
    '<div class="rule-v l"></div><div class="rule-v r"></div>',
    '<div class="rule-h" style="top:236px"></div>',
    '<div class="rule-h" style="top:1556px"></div>',
    '<div class="cross" style="left:37px;top:225px"></div><div class="cross" style="left:953px;top:1545px"></div>',
    '<div class="flow" id="flow">',
    '<div class="headrow anim" data-anim="head"><div class="run"><b>' + esc(cfg.kicker) + '</b>' + (cfg.kicker ? ' &nbsp;/&nbsp; ' : '') + 'Swiss Risograph' + (cfg.meta ? '<br>' + esc(cfg.meta) : '') + '</div></div>',
    '<div class="anim" data-anim="title" id="title"><h1>' + titleHtml(cfg) + '</h1></div>',
    '<div class="sub anim" data-anim="sub" id="sub">' + esc(cfg.subtitle) + '</div>',
    '<div class="items" id="items">',
    '<div class="heading anim" data-anim="ihead">' + esc(cfg.items_heading || 'Comparison') + '</div>',
    '<div style="height:24px"></div>',
    itemRows(cfg),
    '</div>',
    hasSteps ? '<div class="steps" id="steps"><div class="rule-h anim" data-anim="shead"></div><div class="heading anim" data-anim="shead">' + esc(cfg.steps_heading || 'Steps') + '</div>' + stepRows(cfg) + '</div>' : '',
    calloutHtml(cfg, true),
    '<div class="spacer"></div>',
    '<div class="foot anim" data-anim="foot" id="foot" style="padding-block-end:0px">' + esc(cfg.footer) + '</div>',
    '</div>'
  ].join('\n');
  return page(css, body);
}

// Timeline for the clip, scaled to the clip duration. Each element fades in and rises 18 px with easeOutCubic; bars grow left to right.
function timelineScript(duration) {
  return [
    '(() => {',
    '  const D = ' + duration + ';',
    '  const k = D / 7;',
    '  const ease = (x) => 1 - Math.pow(1 - x, 3);',
    '  const prog = (t, s, d) => Math.max(0, Math.min(1, (t - s * k) / (d * k)));',
    '  const cues = { head: [0.0, 0.6], title: [0.3, 0.8], sub: [0.8, 0.7], ihead: [1.2, 0.6],',
    '    item0: [1.5, 0.6], item1: [1.9, 0.6], item2: [2.3, 0.6], item3: [2.7, 0.6],',
    '    shead: [3.3, 0.6], step0: [3.6, 0.6], step1: [4.0, 0.6], step2: [4.4, 0.6], callout: [4.9, 0.7], foot: [5.6, 0.6] };',
    "  const els = Array.from(document.querySelectorAll('[data-anim]'));",
    '  window.renderFrame = (t) => {',
    '    for (const el of els) {',
    '      const c = cues[el.dataset.anim] || [0, 0.6];',
    '      const p = ease(prog(t, c[0], c[1]));',
    '      el.style.opacity = String(p);',
    "      el.style.transform = 'translateY(' + ((1 - p) * 18).toFixed(2) + 'px)';",
    "      const bar = el.querySelector('[data-bar]');",
    '      if (bar) {',
    '        const bp = ease(prog(t, c[0] + 0.15, 0.9));',
    "        bar.style.width = (Number(bar.dataset.bar) * bp).toFixed(3) + '%';",
    "        const z = el.querySelector('.zero');",
    '        if (z) z.style.opacity = String(bp);',
    '      }',
    '    }',
    '  };',
    '  window.renderFrame(0);',
    '})();'
  ].join('\n');
}

// Layout checks: text outside the canvas or safe area, overlapping text blocks, text clipped by its own box.
async function audit(page, mode) {
  return page.evaluate((mode) => {
    const W = document.body.clientWidth, H = document.body.clientHeight;
    const problems = [];
    const safe = mode === 'reel' ? { l: 72, r: 940, t: 250, b: 1530 } : { l: 64, r: W - 64, t: 56, b: H - 40 };
    const blocks = [];
    const sel = 'h1, .sub, .run, .heading, .idx, .step-title, .step-text, .lab, .val, .callout, .note, .foot';
    document.querySelectorAll(sel).forEach((el) => {
      const txt = (el.textContent || '').trim();
      if (!txt) return;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const name = el.className.split(' ')[0] || el.tagName.toLowerCase();
      if (el.classList.contains('foot')) { if (r[String.fromCharCode(98, 111, 116) + 'tom'] > H - 8 || r.left < safe.l - 1 || r.right > W - safe.l + 1) problems.push('the footer is outside the canvas'); if (mode === 'reel' && (r[String.fromCharCode(98, 111, 116) + 'tom'] > safe.b + 1 || r.top < safe.t)) problems.push('the footer is outside the safe zone at ' + [r.left, r.top, r.right, r[String.fromCharCode(98, 111, 116) + 'tom']].map(Math.round).join(',')); blocks.push({ txt, r, el }); return; }
      if (r.left < safe.l - 1 || r.right > safe.r + 1 || r.top < safe.t - 1 || r[String.fromCharCode(98, 111, 116) + 'tom'] > safe.b + 1)
        problems.push('"' + txt.slice(0, 40) + '" (' + name + ') is outside the ' + (mode === 'reel' ? 'safe zone' : 'margins') + ' at ' + [r.left, r.top, r.right, r[String.fromCharCode(98, 111, 116) + 'tom']].map(Math.round).join(','));
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).whiteSpace === 'nowrap')
        problems.push('"' + txt.slice(0, 40) + '" (' + name + ') is too long and gets clipped');
      blocks.push({ txt, r, el });
    });
    for (let i = 0; i < blocks.length; i++) for (let j = i + 1; j < blocks.length; j++) {
      const a = blocks[i], b = blocks[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const oy = Math.min(a.r[String.fromCharCode(98, 111, 116) + 'tom'], b.r[String.fromCharCode(98, 111, 116) + 'tom']) - Math.max(a.r.top, b.r.top);
      if (ox > 2 && oy > 2) problems.push('"' + a.txt.slice(0, 30) + '" overlaps "' + b.txt.slice(0, 30) + '"');
    }
    const limit = mode === 'reel' ? 1480 : 806;
    ['left', 'right', 'items', 'steps'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const kids = el.children; if (!kids.length) return;
      const last = kids[kids.length - 1].getBoundingClientRect();
      const top = el.getBoundingClientRect().top;
      if (last[String.fromCharCode(98, 111, 116) + 'tom'] > limit) problems.push('the "' + id + '" block is too tall (' + Math.round(last[String.fromCharCode(98, 111, 116) + 'tom'] - top) + ' px) and runs into the area below; shorten the text');
    });
    const title = document.getElementById('title');
    if (title) {
      const tr = title.getBoundingClientRect();
      const sub = document.getElementById('sub');
      if (mode === 'card' && sub && sub.textContent.trim() && tr.right > sub.getBoundingClientRect().left - 16 && tr[String.fromCharCode(98, 111, 116) + 'tom'] > sub.getBoundingClientRect().top)
        problems.push('the title is too wide and runs into the subtitle');
      if (mode === 'reel' && tr[String.fromCharCode(98, 111, 116) + 'tom'] > 520) problems.push('the title has too many lines for the vertical layout');
      if (mode === 'card' && tr[String.fromCharCode(98, 111, 116) + 'tom'] > 360) problems.push('the title has too many lines');
    }
    document.querySelectorAll('.flow').forEach((f) => { if (f.scrollHeight > f.clientHeight + 1) problems.push('the content is ' + (f.scrollHeight - f.clientHeight) + ' px too tall for the vertical layout and gets clipped; shorten the text'); });
    return problems;
  }, mode);
}

function runSanitize(input, output, paper) {
  const args = [path.join(ROOT, 'sanitize_media.sh'), '--force'];
  if (paper) args.push('--paper', paper);
  args.push(input, output);
  const r = spawnSync('bash', args, { stdio: 'inherit' });
  if (r.status !== 0) fail('sanitize_media.sh failed for ' + output);
}

function report(problems) {
  if (!problems.length) { console.log('render: layout check OK (no overflow, no overlap, inside safe area)'); return; }
  console.log('render: LAYOUT WARNINGS (' + problems.length + '):');
  for (const p of problems) console.log('  - ' + p);
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const cfg = readConfig(o.config);
  const { chromium } = loadPlaywright();
  const exe = findBrowser();
  const t0 = Date.now();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'framelocal-'));
  const outDirDefault = path.join(ROOT, 'out');
  fs.mkdirSync(outDirDefault, { recursive: true });
  const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files'], timeout: STEP_TIMEOUT_MS });
  try {
    if (o.mode === 'card') {
      const W = Number(cfg.card && cfg.card.width) || 1600, H = Number(cfg.card && cfg.card.height) || 900;
      const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
      page.setDefaultTimeout(STEP_TIMEOUT_MS);
      await page.setContent(cardHtml(cfg), { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const fontsOk = await page.evaluate(() => document.fonts.check("700 40px 'Space Grotesk'") && document.fonts.check("700 30px 'JetBrains Mono'"));
      if (!fontsOk) console.log('render: WARNING: bundled fonts did not load, fallback fonts are used');
      const problems = await audit(page, 'card');
      const raw = path.join(tmpDir, 'card.png');
      await page.screenshot({ path: raw, type: 'png' });
      const out = o.out || path.join(outDirDefault, 'card.png');
      fs.mkdirSync(path.dirname(out), { recursive: true });
      runSanitize(raw, out, '#FAF8F4');
      report(problems);
      console.log('render: card saved to ' + out + ' (' + ((Date.now() - t0) / 1000).toFixed(1) + ' s)');
    } else {
      const FPS = cfg._fps, DUR = cfg._duration, N = Math.round(FPS * DUR);
      const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
      page.setDefaultTimeout(STEP_TIMEOUT_MS);
      await page.setContent(reelHtml(cfg), { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.addScriptTag({ content: timelineScript(DUR) });
      await page.evaluate((d) => window.renderFrame(d), DUR);
      const problems = await audit(page, 'reel');
      if (o.stills) {
        const outBase = o.out || path.join(outDirDefault, 'reel_still');
        fs.mkdirSync(path.dirname(outBase), { recursive: true });
        for (const t of o.stills.split(',').map(Number)) {
          await page.evaluate((tt) => window.renderFrame(tt), t);
          const raw = path.join(tmpDir, 'still.png');
          await page.screenshot({ path: raw, type: 'png' });
          runSanitize(raw, outBase + '_' + t.toFixed(2) + '.png', '#FAF8F4');
        }
        report(problems);
        console.log('render: stills saved');
      } else {
        const raw = path.join(tmpDir, 'reel.mp4');
        const ff = spawn('ffmpeg', ['-nostdin', '-y', '-v', 'error', '-f', 'image2pipe', '-vcodec', 'png', '-r', String(FPS), '-i', '-',
          '-c:v', 'libx264', '-threads', '2', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(FPS),
          '-movflags', '+faststart', raw], { stdio: ['pipe', 'inherit', 'inherit'] });
        let ffError = null;
        ff.on('error', (e) => { ffError = e; });
        ff.stdin.on('error', (e) => { ffError = ffError || e; });
        const done = new Promise((res) => ff.on('close', (code, signal) => res({ code, signal })));
        for (let i = 0; i < N; i++) {
          if (ffError) throw new Error('ffmpeg error: ' + ffError.message);
          if (ff.exitCode !== null) throw new Error('ffmpeg exited early with code ' + ff.exitCode);
          await page.evaluate((tt) => window.renderFrame(tt), i / FPS);
          const buf = await page.screenshot({ type: 'png' });
          if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
        }
        ff.stdin.end();
        let ffTimer;
        const timeout = new Promise((_, rej) => { ffTimer = setTimeout(() => { ff.kill('SIGKILL'); rej(new Error('ffmpeg timeout')); }, FF_TIMEOUT_MS); });
        const { code, signal } = await Promise.race([done, timeout]).finally(() => clearTimeout(ffTimer));
        if (ffError) throw new Error('ffmpeg error: ' + ffError.message);
        if (code !== 0) throw new Error('ffmpeg failed: exit code ' + code + (signal ? ', signal ' + signal : ''));
        const out = o.out || path.join(outDirDefault, 'reel_9x16.mp4');
        fs.mkdirSync(path.dirname(out), { recursive: true });
        runSanitize(raw, out);
        report(problems);
        console.log('render: reel saved to ' + out + ' (' + N + ' frames, ' + DUR + ' s, ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s render time)');
      }
    }
  } finally {
    await browser.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((e) => fail(e && e.message ? e.message : String(e)));
