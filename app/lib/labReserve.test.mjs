// The Lab holds a board's loaded height while it reads (labReserve.mjs, the /lab layout-shift pass, borst 2026-12-17).
// Run: node --test app/lib/labReserve.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HERO_READING_MIN_H_MOBILE, LAB_WIDE_PX, heroReadingMinHeight, PHONE_CHART, phoneChartHeight, openBoardMinHeight } from "./labReserve.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("no story block on the Lab (borst 2026-12-22): Runs open it, the story lives on /proof", () => {
  const lab = read("../pages/lab/index.tsx");
  assert.doesNotMatch(lab, /LabStatusBar|FamilyStrip/);
  assert.match(lab, />Definitions<\/Link>/, "a quiet definitions link in the footer");
  assert.equal(HERO_READING_MIN_H_MOBILE, 520);
  assert.deepEqual([heroReadingMinHeight(true, true), heroReadingMinHeight(false, true), heroReadingMinHeight(false, false)], [520, "100vh", undefined], "stacked on a tablet or small laptop holds a screen (0.42 before)");
});

test("the Hero Table's reading line holds its room wherever the Wire sits under it; its failure line doesn't", () => {
  const src = read("../pages/lab/HeroTable.tsx");
  assert.match(src, /\{!hero && !failed && <div style=\{\{[^}]*minHeight: heroReadingMinHeight\(isMobile, stacked\)[^}]*\}\}>Reading every market…<\/div>\}/);
  assert.equal(LAB_WIDE_PX, 1280);
  assert.match(src, /const stacked = useIsMobile\(LAB_WIDE_PX\)/);
  assert.match(read("../pages/lab/index.tsx"), /const wide = !useIsMobile\(LAB_WIDE_PX\)/, "one breakpoint for both");
  assert.doesNotMatch(src.split("\n").find((l) => l.includes("Couldn’t read the table")) || "", /minHeight/);
});

test("the tape strip, coin logos and the text font hold still while the Lab loads", () => {
  const tape = read("../components/NexusTicker.tsx");
  assert.doesNotMatch(tape, /return null;\n\n  \/\/ Doubled track/, "the strip draws before its prices");
  assert.match(tape, /height: thin \? 24 : 30/);
  assert.match(tape, /style\.visibility = "hidden"/); assert.doesNotMatch(tape, /style\.display = "none"/);
  const logo = read("../components/CoinLogo.tsx");
  assert.match(logo, /const box: React\.CSSProperties = \{ width: size, height: size/, "a missing logo's letter takes the logo's own box");
  assert.equal((logo.match(/style=\{\{ \.\.\.box|style=\{box\}/g) || []).length, 2, "both the image and the letter wear it");
  const html = read("../../index.html"), css = read("../styles/fonts.css");
  for (const w of ["Medium", "SemiBold"]) {
    assert.ok(css.includes(`/fonts/Manrope/Manrope-${w}.woff2`));
    assert.match(html, new RegExp(`<link rel="preload" href="/fonts/Manrope/Manrope-${w}\\.woff2" as="font" type="font/woff2" crossorigin fetchpriority="low" />`));
  }
});

test("Trade holds the height this device's chart will draw at: the dragged one, else the SDK's default", () => {
  assert.equal(phoneChartHeight(null), 354);
  assert.equal(phoneChartHeight("280"), 280);
  for (const [raw, want] of [["20", 234], ["9000", 354], ["junk{", 354], ["null", 354], ['"280"', 354]]) assert.equal(phoneChartHeight(raw), want, raw);
  assert.match(read("../pages/perp/ProView.tsx"), /<div className="nx-trade-hold" style=\{\{ "--nx-chart-h": `\$\{chartHeight\}px` \}/);
});

test("the SDK still draws the phone Trade page the way the hold rules expect (re-measure after an SDK bump)", () => {
  const sdk = read("../../node_modules/@orderly.network/trading/dist/index.mjs");
  assert.ok(sdk.includes(`MaxHeight = ${PHONE_CHART.max};`) && sdk.includes(`MinHeight = ${PHONE_CHART.min};`) && sdk.includes(`Key = "${PHONE_CHART.key}";`));
  for (const hook of ['cn("oui-trading-topTab", props.className)', 'className: "oui-rounded-xl oui-bg-base-9",\n          style: { height: `${height + 16}px` }', '"oui-trading-orderBookAndEntry oui-mx-1 oui-grid oui-gap-1"']) assert.ok(sdk.includes(hook), hook);
});

test("the holds end once the chart is in: a collapsed or shortened chart leaves no gap", () => {
  const css = read("../styles/index.css");
  assert.doesNotMatch(css, /\.nx-trade-hold \{[^}]*min-height/, "no floor once loaded: a folded chart on a tall tablet left 330 px empty");
  // Collapsed = the tab row is there and no content is, so neither rule matches.
  assert.match(css, /\.oui-trading-topTab:not\(:has\(\.oui-tab-trigger\)\) \{ min-height/);
  assert.match(css, /\[id\$="-content-chart"\]\[data-state="active"\]:empty \{ min-height/);
  assert.match(css, /> \.oui-bg-base-9:is\(:empty, \[style\*="height: 16px"\]\) \{ min-height/);
});

test("desktop Trade: each hold lives only while its part is missing, and the SDK still draws those parts", () => {
  const css = read("../styles/index.css"), at = css.indexOf(".nx-trade-hold .oui-trading-riskRate-container"), block = css.slice(at, css.indexOf("\n}", at));
  assert.equal(css.slice(0, at).match(/@media [^{]*\{/g).at(-1), "@media (min-width: 1024px) {", "only Orderly’s desktop page gets these");
  // Orderly swaps pages at 1024 px: the phone holds must reach every screen that draws the phone page, tablets included.
  assert.equal(css.slice(0, css.indexOf(".nx-trade-hold:not(:has(.oui-trading-dataList-tabs .oui-tab-trigger)) { min-height: 100vh; }")).match(/@media [^{]*\{/g).at(-1), "@media (max-width: 1023.98px) {");
  assert.ok(read("../../node_modules/@orderly.network/ui/dist/index.mjs").includes('useMediaQuery("(max-width: 1023.98px)")'));
  const rules = block.trim().split("\n").map((l) => l.trim());
  assert.equal(rules.length, 3);
  for (const r of rules) assert.match(r, /:has\(> \.inner-content:empty\) \{ min-height|:not\(:has\(input\)\) \{ min-height/, "never a height on a part that has drawn");
  const sdk = read("../../node_modules/@orderly.network/trading/dist/index.mjs");
  for (const hook of ['className: "oui-trading-riskRate-container"', 'className: "oui-trading-assetsView-container ', '"inner-content oui-transition-transform"']) assert.ok(sdk.includes(hook), hook);
  assert.ok(read("../../node_modules/@orderly.network/markets-core/dist/index.mjs").includes('className: "oui-expandMarkets-header oui-flex '));
});

test("the open board holds its exact loaded height while it reads, and every row and strip has one height", () => {
  const ui = read("../components/OpenBoard.tsx"), agree = read("../components/Agreements.tsx");
  assert.match(ui, /minHeight: !board && story !== null \? openBoardMinHeight\(isMobile, BOARD_FIRST\) : undefined/, "held while reading, never around a failure line");
  for (const re of [/height: h, boxSizing: "border-box"/, /height: BOARD_HEAD_H\.mobile/, /height: BOARD_HEAD_H\.desktop/, /height: YARD_TITLE_H/, /height: 44/]) assert.match(ui, re);
  assert.equal(openBoardMinHeight(false, 12), 40 + 50 * 14 + 44 + 40);
  assert.equal(openBoardMinHeight(true, 12), 96 + 104 * 14 + 44 + 40);
  assert.match(agree, /height: AGREE_H/);
});
