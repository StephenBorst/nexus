// The trade chart's colours (app/lib/chartTheme.mjs). Run: node --test app/lib/chartTheme.test.mjs
// borst 2026-12-11: true neutral structure on the trade view; green / red only for price action.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import {
  CHART_COLOR_CONFIG, CHART_OVERRIDES, CHART_STUDIES_OVERRIDES, TV_CSS_VARS, TV_TRADE_VARS, CHART_BG, CHART_UP, CHART_DOWN,
  isNeutral, isPriceAction, PHONE_CHART_OFF } from "./chartTheme.mjs";

const root = (p) => new URL(`../../${p}`, import.meta.url);
const read = (p) => readFileSync(root(p), "utf8");

test("every structural chart colour is a true neutral; green / red only on price action", () => {
  assert.ok(isNeutral(CHART_BG));
  assert.equal(CHART_UP, "#3ecf8e", "C.pos");
  assert.equal(CHART_DOWN, "#f7525f", "C.neg");
  const priceKeys = new Set(["upColor", "downColor", "pnlUpColor", "pnlDownColor", "volumeUpColor", "volumeDownColor"]);
  for (const [k, v] of Object.entries(CHART_COLOR_CONFIG)) {
    if (priceKeys.has(k)) assert.ok(isPriceAction(v), `${k} is price action: ${v}`);
    else assert.ok(isNeutral(v), `${k} is structural, must be neutral: ${v}`);
  }
  for (const [k, v] of Object.entries(CHART_OVERRIDES)) {
    if (k === "paneProperties.backgroundType") continue;
    assert.ok(isNeutral(v), `${k} must be neutral: ${v}`);
  }
  for (const v of Object.values(CHART_STUDIES_OVERRIDES)) assert.ok(isPriceAction(v), `volume = price action: ${v}`);
  for (const [k, v] of Object.entries(TV_CSS_VARS)) assert.ok(isNeutral(v), `${k} must be neutral: ${v}`);
  assert.ok(isPriceAction(TV_TRADE_VARS["--up"]) && isPriceAction(TV_TRADE_VARS["--down"]), "in-chart buy / sell = brand green / red");
  // The SDK's tinted defaults never come back through these keys.
  for (const bad of ["#131519", "#16141c", "#26232f", "#2b2833", "#333948", "#008676", "#d92d6b", "#0c3e3a", "#5a1e36"]) {
    assert.ok(!JSON.stringify({ CHART_COLOR_CONFIG, CHART_OVERRIDES, TV_CSS_VARS, TV_TRADE_VARS }).toLowerCase().includes(bad), bad);
  }
});

test("public/tradingview/chart.css carries exactly the module's variables, once, with nothing tinted left", () => {
  const css = read("public/tradingview/chart.css");
  const blocks = css.match(/\.theme-dark:root\s*\{[^}]*\}/g) || [];
  assert.equal(blocks.length, 1, "one theme block (a second one used to override the first with a purple)");
  const vars = Object.fromEntries([...blocks[0].matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  assert.deepEqual(vars, { ...TV_CSS_VARS, ...TV_TRADE_VARS });
  for (const m of css.matchAll(/#[0-9a-fA-F]{6}\b/g)) assert.ok(isNeutral(m[0]) || isPriceAction(m[0]), `chart.css ${m[0]}`);
});

test("the SDK gets these colours, merged last; public/config.js agrees on the background", () => {
  const cfg = read("app/utils/config.tsx");
  assert.match(cfg, /colorConfig: \{ \.\.\.getColorConfig\(\), \.\.\.CHART_COLOR_CONFIG \}/, "ours win over the env");
  assert.match(cfg, /overrides: \{ \.\.\.CHART_OVERRIDES \}/);
  assert.match(cfg, /studiesOverrides: \{ \.\.\.CHART_STUDIES_OVERRIDES \}/);
  const env = /"VITE_TRADING_VIEW_COLOR_CONFIG":\s*"((?:[^"\\]|\\.)*)"/.exec(read("public/config.js"));
  assert.ok(env, "the env colour config is present");
  assert.equal(JSON.parse(JSON.parse(`"${env[1]}"`)).chartBG, CHART_BG);
});

test("Orderly's structural tokens are true neutrals (R = G = B)", () => {
  const css = read("app/styles/theme.css");
  const toks = [...css.matchAll(/(--oui-(?:color-(?:base-\d+|fill|fill-active)|gradient-(?:secondary|neutral)-(?:start|end))):\s*(\d+)\s+(\d+)\s+(\d+)/g)];
  assert.ok(toks.length >= 16, `read ${toks.length} structural tokens`);
  for (const [, name, r, g, b] of toks) assert.ok(r === g && g === b, `${name}: ${r} ${g} ${b}`);
});

test("the palette check covers the trade view's colour sources and fails on a tint", () => {
  const src = read("tools/check-palette.mjs");
  for (const f of ["app/styles/theme.css", "public/tradingview/chart.css", "app/lib/chartTheme.mjs", "public/config.js"]) {
    assert.ok(src.includes(`"${f}"`), `check-palette reads ${f}`);
  }
  const ok = spawnSync(process.execPath, ["tools/check-palette.mjs"], { cwd: new URL("../../", import.meta.url), encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
});

test("phone layout only: a vertical thumb drag scrolls the page; the wheel, sideways pan and pinch are untouched", () => {
  assert.deepEqual([...PHONE_CHART_OFF], ["vert_touch_drag_scroll"]);
  assert.match(read("app/utils/config.tsx"), /\.\.\.\(isMobile \? \{ disabled_features: \[\.\.\.PHONE_CHART_OFF\] \} : \{\}\)/);
  assert.match(read("public/tradingview/charting_library/charting_library.d.ts"), /"vert_touch_drag_scroll"/, "the library still has the switch");
  const css = read("public/tradingview/chart.css");
  assert.match(css, /\.chart-markup-table\.pane,[\s\S]*touch-action: pan-y pinch-zoom !important;/, "pane declares pan-y up front");
  assert.doesNotMatch(css, /price-axis-container[^}]*touch-action/, "price axis keeps scale drag");
});
