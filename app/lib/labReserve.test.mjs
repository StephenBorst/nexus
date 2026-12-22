// The Lab holds a board's loaded height while it reads (labReserve.mjs, the /lab layout-shift pass, borst 2026-12-17).
// Run: node --test app/lib/labReserve.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STATUS_BAR_MIN_H, HERO_READING_MIN_H_MOBILE, PHONE_CHART, PROOF_RUNS_MIN_H, phoneChartHeight, statusBarMinHeight } from "./labReserve.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the status bar holds its loaded height in every state (collapsing on unread jumped the page: CLS 0.73)", () => {
  assert.equal(statusBarMinHeight(true), 113);
  assert.equal(statusBarMinHeight(false), 44);
  assert.deepEqual(STATUS_BAR_MIN_H, { mobile: 113, desktop: 44 });
  assert.equal(HERO_READING_MIN_H_MOBILE, 520);
});

test("the status bar renders while reading (it used to return null, then pop in 114 px tall)", () => {
  const src = read("../pages/lab/LabStatusBar.tsx");
  assert.doesNotMatch(src, /regime === undefined && pipeline === undefined\) return null/);
  assert.match(src, /minHeight: statusBarMinHeight\(isMobile\),\n\s*display: "flex", flexWrap: "wrap", alignItems: "center", alignContent: "center"/);
  assert.match(src, /Regime · reading…/);
});

test("the Hero Table's reading line holds the phone reserve; its failure line doesn't", () => {
  const src = read("../pages/lab/HeroTable.tsx");
  assert.match(src, /\{!hero && !failed && <div style=\{\{[^}]*minHeight: isMobile \? HERO_READING_MIN_H_MOBILE : undefined[^}]*\}\}>Reading every market…<\/div>\}/);
  assert.doesNotMatch(src.split("\n").find((l) => l.includes("Couldn’t read the table")) || "", /minHeight/);
});

test("Trade holds the height this device's chart will draw at: the dragged one, else the SDK's default", () => {
  assert.equal(phoneChartHeight(null), 354);
  assert.equal(phoneChartHeight("280"), 280);
  for (const [raw, want] of [["20", 234], ["9000", 354], ["junk{", 354], ["null", 354], ['"280"', 354]]) assert.equal(phoneChartHeight(raw), want, raw);
  assert.match(read("../pages/perp/Symbol.tsx"), /<div className="nx-trade-hold" style=\{\{ "--nx-chart-h": `\$\{chartHeight\}px` \}/);
});

test("the SDK still draws the phone Trade page the way the hold rules expect (re-measure after an SDK bump)", () => {
  const sdk = read("../../node_modules/@orderly.network/trading/dist/index.mjs");
  assert.ok(sdk.includes(`MaxHeight = ${PHONE_CHART.max};`) && sdk.includes(`MinHeight = ${PHONE_CHART.min};`) && sdk.includes(`Key = "${PHONE_CHART.key}";`));
  for (const hook of ['cn("oui-trading-topTab", props.className)', 'className: "oui-rounded-xl oui-bg-base-9",\n          style: { height: `${height + 16}px` }', '"oui-trading-orderBookAndEntry oui-mx-1 oui-grid oui-gap-1"']) assert.ok(sdk.includes(hook), hook);
});

test("the holds end once the chart is in: a collapsed or shortened chart leaves no gap", () => {
  const css = read("../styles/index.css");
  // Collapsed = the tab row is there and no content is, so neither rule matches.
  assert.match(css, /\.oui-trading-topTab:not\(:has\(\.oui-tab-trigger\)\) \{ min-height/);
  assert.match(css, /\[id\$="-content-chart"\]\[data-state="active"\]:empty \{ min-height/);
  assert.match(css, /> \.oui-bg-base-9:is\(:empty, \[style\*="height: 16px"\]\) \{ min-height/);
});

test("/proof holds its paper-run card, age line and table while they read; a failed read says so", () => {
  const lead = read("../pages/proof/FeaturedLead.tsx");
  assert.deepEqual(PROOF_RUNS_MIN_H, { mobile: 188, desktop: 230 });
  assert.match(lead, /minHeight: isMobile \? PROOF_RUNS_MIN_H\.mobile : PROOF_RUNS_MIN_H\.desktop/);
  assert.match(lead, /paperRuns === undefined \? "Reading the paper runs…" : "Couldn’t read the paper runs right now\."/);
  assert.match(read("../pages/proof/index.tsx"), /minHeight: 24 \}\}>\s*<FeedAgeLine/);
  assert.match(read("../pages/proof/ReadTable.tsx"), /minHeight: scorecard\?\.failed \? undefined : "100vh"/);
});
