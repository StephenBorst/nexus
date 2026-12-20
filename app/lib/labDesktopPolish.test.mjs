// Lab desktop visual polish (borst 2026-12-19): no redundant kicker, a compact two-column Forecast Divergence card at
// >= 1024px, and the Smart Money wallet strip as one proportional segmented bar.
// Run: node --test app/lib/labDesktopPolish.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripSegments, stripCounts, STAGES, STAGE_WORD } from "./smartLayout.mjs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the Lab header has the tracked-uppercase sans heading (DOM text \"The Lab\") and no THE LAB / DECISION ENGINE eyebrow", () => {
  const h = src("../pages/lab/LabHeader.tsx");
  assert.doesNotMatch(h, /Decision Engine/i);
  assert.doesNotMatch(h, /The Lab ·/);
  assert.match(h, /<h1[^>]*>\s*The Lab\s*<\/h1>/);
});

test("stripSegments: best stage first, share of the board, empty stages dropped", () => {
  const board = ["a", "b", "c", "d", "e", "f", "g", "h"].map((x, i) => ({ address: x, source: i % 2 ? "hl" : "orderly" }));
  const track = {
    a: { scored: true, tier: { tier: "CONSISTENT" } }, b: { scored: true, tier: { tier: "CONSISTENT" } },
    c: { scored: true, tier: { tier: "TRACKED" } },
    d: { scored: true, tier: null }, e: { scored: false }, f: { scored: false }, g: { scored: false }, h: { scored: false },
  };
  const segs = stripSegments(stripCounts(board, track));
  assert.deepEqual(segs.map((s) => s.stage), ["CONSISTENT", "TRACKED", "UNTIERED", "BUILDING"], "no POSITIVE segment: none are positive");
  assert.deepEqual(segs.map((s) => s.count), [2, 1, 1, 4]);
  assert.deepEqual(segs.map((s) => s.pct), [25, 12.5, 12.5, 50]);
  assert.equal(segs.reduce((a, s) => a + s.pct, 0), 100);
  assert.equal(segs[2].word, STAGE_WORD.UNTIERED);
});

test("stripSegments: nothing on the board, junk counts and a one-stage board", () => {
  assert.deepEqual(stripSegments(null), []);
  assert.deepEqual(stripSegments({ byStage: {} }), []);
  assert.deepEqual(stripSegments({ byStage: Object.fromEntries(STAGES.map((s) => [s, 0])) }), []);
  assert.deepEqual(stripSegments({ byStage: { CONSISTENT: -3, POSITIVE: NaN, BUILDING: 5 } }).map((s) => [s.stage, s.pct]), [["BUILDING", 100]]);
});

test("the wallet strip is one 6px bar with 2px gaps and a dot legend, not a box per wallet", () => {
  const v = src("../pages/lab/SmartMoneyView.tsx");
  const strip = v.slice(v.indexOf("function WalletStrip"), v.indexOf("export function SmartMoneyView"));
  assert.match(strip, /gap: 2, height: 6/);
  assert.match(strip, /stripSegments\(counts\)/);
  assert.doesNotMatch(strip, /stages\.map/, "no per-wallet marks");
  assert.match(strip, /width: 6, height: 6, borderRadius: "50%"/, "the legend dots");
  assert.doesNotMatch(v, /stages=\{/, "the call no longer builds a per-wallet stage list");
  const tones = v.slice(v.indexOf("const STAGE_TONE"), v.indexOf("function WalletStrip"));
  for (const s of STAGES) assert.match(tones, new RegExp(s + ": \\{ color: C\\."), s + " has a theme tone");
  assert.equal(new Set([...tones.matchAll(/color: (C\.[\w.]+)/g)].map((m) => m[1])).size, 5, "five distinct tones");
});

test("Forecast Divergence: two columns (about 40/60) from 1024px, stacked below; chart and cone capped", () => {
  const f = src("../pages/lab/ForecastDivergence.tsx");
  assert.match(f, /WIDE_BREAKPOINT = 1024/);
  assert.match(f, /const wide = !useIsMobile\(WIDE_BREAKPOINT\)/);
  assert.match(f, /gridTemplateColumns: "minmax\(0,2fr\) minmax\(0,3fr\)"/);
  assert.match(f, /WIDE_CHART_MAX_H = 210/);
  assert.match(f, /maxHeight: wide \? WIDE_CHART_MAX_H : undefined/);
  assert.match(f, /<ProjectionBand symbol=\{m\.coin\} height=\{WIDE_CONE_H\} showLean=\{false\} \/>/);
  assert.match(f, /gridTemplateColumns: "minmax\(0,1fr\)", gap: isMobile \? 0 : 14/, "the stacked layout is kept for phones and tablets");
  const left = f.slice(f.indexOf("gridTemplateColumns: \"minmax(0,2fr)"), f.indexOf("<ForecastChart coin={m.coin} markPrice={m.markPrice} target={m.target} forecastLean={m.forecastLean} wide"));
  assert.match(left, /\{head\}/);
  assert.match(left, /<ForecastProbLine/);
});

test("the odds gauge is drawn at pixel width: labels 12-13px, height never past 56", () => {
  const f = src("../pages/lab/ForecastDivergence.tsx");
  const g = f.slice(f.indexOf("function OddsTrack"), f.indexOf("// Post a call from this market"));
  assert.match(f, /GAUGE_H = 46, GAUGE_MAX_H = 56/);
  assert.match(g, /maxHeight: GAUGE_MAX_H/);
  assert.match(g, /viewBox=\{\`0 0 \$\{W\} \$\{H\}\`\}/, "viewBox in pixels");
  const sizes = [...g.matchAll(/fontSize="(\d+(?:\.\d+)?)"/g)].map((m) => Number(m[1]));
  assert.ok(sizes.length >= 3 && sizes.every((n) => n >= 12 && n <= 13), "label sizes " + sizes);
  assert.doesNotMatch(g, /width: "100%", height: "auto"/, "no auto-height scaling");
});
