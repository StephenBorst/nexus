// The Dec 5 mobile polish pass (borst 2026-12-05): ticker labels, side pills on Smart Money, the ✦ teaser, the Thesis
// grid on a phone in "Desktop site" mode, and folding an unread venue's column. Run: node --test app/lib/mobilePolish5.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coinLabel, perpSymbolOf } from "./ticker.mjs";
import { teaserAllowed, isPhoneScreen, TEASER_KEY } from "./teaser.mjs";
import { venueColumns, unreadVenueNames } from "./crossFunding.mjs";

const src = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const code = (f) => src(f).replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");

test("one ticker label: a Mythos market reads as its base, plain markets unchanged", () => {
  for (const [input, want] of [["BVIV_USDC_MYTHOS", "BVIV"], ["NATGAS_USDC_MYTHOS", "NATGAS"], ["PERP_NATGAS_USDC_mythos", "NATGAS"],
    ["PERP_ETH_USDC", "ETH"], ["ETH", "ETH"], ["eth", "ETH"], ["SPX500", "SPX500"], ["", ""], [null, ""]]) {
    assert.equal(coinLabel(input), want, String(input));
  }
  // display only: reading a market uses the row's own symbol, never the label
  assert.equal(perpSymbolOf({ symbol: "PERP_NATGAS_USDC_mythos", coin: "NATGAS_USDC_MYTHOS" }), "PERP_NATGAS_USDC_mythos");
  assert.equal(perpSymbolOf({ coin: "ETH" }), "PERP_ETH_USDC");
});

test("a coin's sheet and its full read print the label, keep the key", () => {
  const crowd = code("../pages/lab/FundingRead.tsx");
  assert.doesNotMatch(crowd, /(?<!coinLabel\()\$\{m\.coin\}/, "every ${m.coin} in a string is labelled");
  assert.doesNotMatch(crowd, />\{m\.coin\}</, "no raw coin rendered");
  assert.match(crowd, /<ProjectionBand symbol=\{perpSymbolOf\(m\)\} \/>/);
  assert.doesNotMatch(code("../pages/lab/CrowdSheet.tsx"), />\{r\.key\}</, "labels, not keys");
  assert.match(src("../components/CoinLink.tsx"), /\{children \?\? coinLabel\(coin\)\}/, "every coin tap shows the label");
});

test("Smart Money: a side is green / red on its word, through the token; the pill's rim stays neutral (borst 2026-12-28)", () => {
  for (const f of ["../pages/lab/SmartMoneyView.tsx", "../pages/lab/TraderDetail.tsx"]) {
    const s = code(f);
    assert.doesNotMatch(s, /(side|Side|long)\b[^;\n]{0,40}\?\s*"#3ecf8e"\s*:\s*"#f7525f"/, `${f}: the token, never a typed hex`);
    assert.match(s, /color: sideColor\((s|p)\.side\)/, f);
    assert.doesNotMatch(s, /=== "LONG" \? "#3ecf8e"/, f);
  }
  const sm = code("../pages/lab/SmartMoneyView.tsx");
  assert.match(sm, /const SIDE_PILL: React\.CSSProperties = \{[^}]*border: `1px solid \$\{C\.borderStrong\}`/, "a neutral rim");
  assert.match(sm, /borderLeft: `3px solid \$\{C\.borderStrong\}`/, "the shovel card's rule is neutral");
});

test("✦ Meet Nexus: never on a phone (viewport or physical screen), once per device", () => {
  const base = { seen: false, teased: false, teaseOver: false, dragged: false, isMobile: false, screenW: 1440, screenH: 900 };
  assert.equal(teaserAllowed(base), true, "a desktop, first visit");
  for (const [k, v] of [["seen", true], ["teased", true], ["teaseOver", true], ["dragged", true], ["isMobile", true]]) {
    assert.equal(teaserAllowed({ ...base, [k]: v }), false, k);
  }
  for (const [w, h] of [[360, 780], [412, 915], [430, 932], [915, 412]]) {
    assert.equal(teaserAllowed({ ...base, screenW: w, screenH: h }), false, `a ${w}×${h} phone in "Desktop site" mode`);
    assert.equal(isPhoneScreen(w, h), true);
  }
  assert.equal(isPhoneScreen(1024, 768), false, "a tablet / laptop keeps it");
  const na = code("../components/NexusAssistant.tsx");
  assert.match(na, /\{showTeaser && !asTab && \(/, "the teaser never renders beside the phone button");
  assert.match(na, /window\.localStorage\.setItem\(TEASER_KEY, "1"\)/, "shown once, then never again");
  assert.equal(TEASER_KEY, "nexus_ai_teased");
});

test("Thesis Engine: the output card stacks under QUICK CALL on any phone", () => {
  const tv = code("../pages/lab/ThesisView.tsx");
  assert.match(tv, /const stackCols = isMobile \|\| \(typeof window !== "undefined" && isPhoneScreen\(window\.screen\?\.width, window\.screen\?\.height\)\);/);
  assert.match(tv, /gridTemplateColumns: stackCols \? "minmax\(0, 1fr\)" : "minmax\(0, 1fr\) 320px"/);
  assert.match(tv, /position: stackCols \? "static" : "sticky"/);
});

test("Exchanges: an unread venue's column folds; its name rides the line above", () => {
  const rows = [{ coin: "ETH", orderly: 10, hyperliquid: null, okx: 8, gap: 2 }];
  assert.deepEqual(venueColumns(["hyperliquid"], rows).map((v) => v.id), ["okx"]);
  assert.deepEqual(venueColumns([], rows).map((v) => v.id), ["hyperliquid", "okx"]);
  assert.deepEqual(venueColumns(["hyperliquid"], [{ coin: "ETH", hyperliquid: 3, okx: 8 }]).map((v) => v.id), ["hyperliquid", "okx"], "a venue with any number keeps its column");
  assert.equal(unreadVenueNames(["hyperliquid", "okx"]), "Hyperliquid, OKX");
  const fv = code("../pages/lab/FundingVenues.tsx");
  assert.match(fv, /const venues = venueColumns\(board\.unread, board\.rows\);/);
  assert.match(fv, /repeat\(\$\{1 \+ venues\.length\}, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(fv, /\{cell\(r\.hyperliquid\)\}/, "no fixed Hyperliquid column");
});
