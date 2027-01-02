#!/usr/bin/env node
// ── Palette drift guard ───────────────────────────────────────────────────────
// The Lab/Feed/Intel accumulated ~100 distinct hexes because every surface typed
// its own colours ("#ff4c6a" instead of the canonical "#f7525f"). Cleaning that up
// once doesn't stop it recurring — this does.
//
// It scans app/ for hex literals (and the pages the workers render, below) and fails on any colour that is NOT:
//   1. derived from app/config/theme.ts (the allowlist is PARSED from the tokens,
//      never re-typed here — otherwise the guard itself would drift), or
//   2. in APPROVED_EXTRAS below (documented, deliberate exceptions), or
//   3. already recorded in tools/palette-baseline.json.
//
// The baseline is a RATCHET: existing legacy colours are grandfathered so the check
// is green today, but any NEW off-palette hex fails. Shrink the baseline over time;
// never grow it without a reason.
//
//   node tools/check-palette.mjs                  # check (exit 1 on new drift)
//   node tools/check-palette.mjs --update-baseline # accept current state
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const SCAN_DIR = join(ROOT, "app");
const THEME = join(ROOT, "app/config/theme.ts");
const BASELINE = join(ROOT, "tools/palette-baseline.json");

// Deliberate exceptions — each one needs a reason.
const APPROVED_EXTRAS = {
  "#ffffff": "pure white — occasional hard contrast",
  "#8e8e93": "phone bottom nav inactive icon + label (borst 2026-12-21 spec)",
  "#000000": "pure black",
  "#0a0a0f": "PWA manifest background",
};

const hexes = (s) => (s.match(/#[0-9a-fA-F]{6}\b/g) ?? []).map((h) => h.toLowerCase());

// ⚠️ rgb()/rgba() literals bypass a hex-only scan — that is exactly how the legacy
// teal (rgba(56,210,199,…)) survived the 69→0 collapse. So scan them too, but only
// HUED ones: grayscale/white/black rgba are legitimate scrims and overlays.
const CHROMA_MIN = 7; // max-min channel spread before we call it a colour
function rgbLiterals(s) {
  const out = [];
  const re = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const r = +m[1], g = +m[2], b = +m[3];
    if (Math.max(r, g, b) - Math.min(r, g, b) < CHROMA_MIN) continue; // grayscale — fine
    out.push(`rgb(${r},${g},${b})`);
  }
  return out;
}
const hexToRgbKey = (h) => {
  const n = parseInt(h.slice(1), 16);
  return `rgb(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255})`;
};
// Every colour on a line, in both notations, normalized for comparison.
const colorsIn = (s) => [...hexes(s), ...rgbLiterals(s)];

// Allowlist is PARSED from the tokens so it can never disagree with them. Each
// token is allowed in BOTH notations (#3ecf8e and rgb(62,207,142)).
function allowedFromTheme() {
  const src = readFileSync(THEME, "utf8");
  const hs = hexes(src);
  return new Set([...hs, ...hs.map(hexToRgbKey)]);
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { if (name !== "node_modules") walk(p, out); }
    else if (/\.(tsx?|css)$/.test(name)) out.push(p);
  }
  return out;
}

const allowed = allowedFromTheme();
for (const h of Object.keys(APPROVED_EXTRAS)) { allowed.add(h); allowed.add(hexToRgbKey(h)); }

let baseline = {};
try { baseline = JSON.parse(readFileSync(BASELINE, "utf8")); } catch { /* first run */ }

const found = new Map(); // hex -> [{file,line}]
for (const file of walk(SCAN_DIR)) {
  const rel = relative(ROOT, file).replace(/\\/g, "/");
  readFileSync(file, "utf8").split("\n").forEach((line, i) => {
    for (const h of colorsIn(line)) {
      if (allowed.has(h)) continue;
      if (!found.has(h)) found.set(h, []);
      found.get(h).push(`${rel}:${i + 1}`);
    }
  });
}

if (process.argv.includes("--update-baseline")) {
  const next = {};
  for (const [h, sites] of [...found].sort()) next[h] = sites.length;
  writeFileSync(BASELINE, JSON.stringify(next, null, 2) + "\n");
  console.log(`baseline updated: ${Object.keys(next).length} legacy colours, ${[...found.values()].flat().length} usages`);
  process.exit(0);
}

// ── Neutral structure on the trade view (borst 2026-12-11) ──────────────────────────────────────────────────
// The hex scan above reads app/ .ts/.tsx/.css only, so the trade page's real colour sources slipped past it: Orderly's
// "R G B" token triplets, the TradingView chart's CSS + overrides and the chart colours in public/config.js. Their
// STRUCTURAL colours (backgrounds, grid, borders, scale + toolbar text) must be true neutrals (R = G = B); the only
// chroma allowed there is price action, the brand green / red (C.pos / C.neg), solid or dimmed. No baseline: zero drift.
const NEUTRAL_FILES = {
  "app/styles/theme.css": "tokens",          // --oui-color-base-* / fill / gradient-secondary / gradient-neutral triplets
  "public/tradingview/chart.css": "all",    // every colour in the chart iframe's stylesheet
  "app/lib/chartTheme.mjs": "all",          // the chart's colorConfig / overrides / CSS vars (one copy)
  "public/config.js": "chart",              // VITE_TRADING_VIEW_COLOR_CONFIG chartBG
};
const PRICE_ACTION = ["rgb(62,207,142)", "rgb(247,82,95)"];
const toKey = (c) => {
  const h = /^#([0-9a-fA-F]{6})$/.exec(c);
  if (h) return hexToRgbKey("#" + h[1].toLowerCase());
  const m = /(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(c);
  return m ? `rgb(${+m[1]},${+m[2]},${+m[3]})` : null;
};
const isGray = (k) => { const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(k || ""); return !!m && m[1] === m[2] && m[2] === m[3]; };
const neutralDrift = [];
for (const [rel, mode] of Object.entries(NEUTRAL_FILES)) {
  let src;
  try { src = readFileSync(join(ROOT, rel), "utf8"); } catch { neutralDrift.push(`${rel}: unreadable (the neutral check must read it)`); continue; }
  src.split("\n").forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return; // comments name old colours on purpose
    const found = [];
    if (mode === "tokens") {
      const t = /--oui-(?:color-(?:base-\d+|fill|fill-active)|gradient-(?:secondary|neutral)-(?:start|end)):\s*(\d+\s+\d+\s+\d+)/.exec(line);
      if (t) found.push({ c: t[1], structural: true });
    } else if (mode === "chart") {
      const t = /chartBG\\?"\s*:\s*\\?"(#[0-9a-fA-F]{6})/.exec(line);
      if (t) found.push({ c: t[1], structural: true });
    } else {
      for (const m of line.matchAll(/#[0-9a-fA-F]{6}\b|rgba?\([^)]*\)/g)) found.push({ c: m[0], structural: false });
    }
    for (const f of found) {
      if (String(f.c).toLowerCase() === "#050608") continue; // the brand canvas (docs/brand.md)
      const k = toKey(f.c);
      if (isGray(k)) continue;
      if (!f.structural && PRICE_ACTION.includes(k)) continue; // green / red = price action, allowed outside the surfaces
      neutralDrift.push(`${rel}:${i + 1}  ${f.c}  (structural colours must be R = G = B; green / red only for price action)`);
    }
  });
}
if (neutralDrift.length) {
  console.error("✗ tinted structural colour on the trade view\n");
  for (const d of neutralDrift) console.error(`  ${d}`);
  console.error(`\nUse a true neutral grey (R = G = B). Green / red belong to price action only (app/lib/chartTheme.mjs).`);
  process.exit(1);
}

// ── Worker-rendered pages (docs/brand.md) ───────────────────────────────────────────────────────────────────────────
// The app scan reads app/ only, so the small pages and redirects the workers write themselves kept the retired #0a0a0b
// canvas and wore the live-money amber on ordinary errors. Every shipped worker file is read, so a new page is covered
// from its first commit. No baseline. Hard amber (C.warn) is refused too: it means a live-money fault, and no worker page
// shows one. A routine error there wears soft amber (SIGNAL.watch).
const HARD_AMBER = new Set(["#fbbf24", hexToRgbKey("#fbbf24")]);
function workerFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) workerFiles(p, out);
    else if (/\.m?js$/.test(name) && !name.endsWith(".test.mjs")) out.push(p);
  }
  return out;
}
const workerDrift = [];
for (const file of workerFiles(join(ROOT, "workers"))) {
  const rel = relative(ROOT, file).replace(/\\/g, "/");
  readFileSync(file, "utf8").split("\n").forEach((line, i) => {
    for (const c of colorsIn(line)) {
      if (HARD_AMBER.has(c)) workerDrift.push(`${rel}:${i + 1}  ${c}  (live-money faults only: a routine error wears soft amber #e0a458)`);
      else if (!allowed.has(c)) workerDrift.push(`${rel}:${i + 1}  ${c}  (not a token in app/config/theme.ts; the canvas is #050608)`);
    }
  });
}
if (workerDrift.length) {
  console.error("✗ off-brand colour on a worker-rendered page\n");
  for (const d of workerDrift) console.error(`  ${d}`);
  console.error(`\nUse a token's value from app/config/theme.ts (docs/brand.md). There is no baseline for workers.`);
  process.exit(1);
}

// Fail on colours absent from the baseline, or whose usage COUNT grew.
const newHexes = [], grown = [];
for (const [h, sites] of found) {
  if (!(h in baseline)) newHexes.push([h, sites]);
  else if (sites.length > baseline[h]) grown.push([h, sites.length, baseline[h]]);
}

if (!newHexes.length && !grown.length) {
  const legacy = Object.keys(baseline).length;
  console.log(`✓ no new palette drift (${legacy} legacy colours still baselined — shrink me)`);
  process.exit(0);
}

console.error("✗ palette drift detected\n");
for (const [h, sites] of newHexes) {
  console.error(`  NEW off-palette colour ${h}`);
  for (const s of sites.slice(0, 5)) console.error(`      ${s}`);
  if (sites.length > 5) console.error(`      … +${sites.length - 5} more`);
}
for (const [h, now, was] of grown) console.error(`  ${h} usage grew ${was} -> ${now}`);
console.error(`\nUse a token from app/config/theme.ts (C.pos / C.neg / C.warn / C.accent / C.text.*).`);
console.error(`If the colour is genuinely new and intentional, add it to APPROVED_EXTRAS with a reason,`);
console.error(`or run: node tools/check-palette.mjs --update-baseline`);
process.exit(1);
