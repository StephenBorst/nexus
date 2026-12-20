// flowFilters.mjs: the Flow Map's client-side filter chips (All / Watchlist / Paper reads / Stretched funding), how they dim, how
// they sit beside Traps, and the 1-tap share (PR 5b). Pure views over points the map already holds.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  FLOW_FILTERS, FILTER_DIM, FILTER_DIM_WITH_TRAPS, FLOW_SHARE_URL, WATCH_EMPTY, WATCH_NONE_ON_MAP,
  flowFilterSet, flowFilterNote, flowDim, flowShareText, flowShareHref,
} from "./flowFilters.mjs";
import { trapSet, TRAPS_DIM, TRAPS_LABEL } from "./flowTraps.mjs";
import { xShareHref } from "./xShare.mjs";
import { SITE } from "./callPageMeta.mjs";
import { tabFromParams } from "./labModes.mjs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const pt = (coin, quadrant, extra = {}) => ({ coin, quadrant, paper: null, funding: null, ...extra });
const POINTS = [
  pt("BTC", "NEW_LONGS", { paper: 2 }),
  pt("ETH", "NEW_SHORTS", { funding: { state: "past", sign: 1 } }), // longs stuck (a Traps coin)
  pt("SOL", "NEW_LONGS", { funding: { state: "past", sign: -1 } }), // shorts stuck (a Traps coin)
  pt("HYPE", "SHORT_COVERING", { funding: { state: "in", sign: 1 } }),
  pt("ZEC", "LONG_LIQUIDATION", { paper: 1, funding: { state: "past", sign: 1 } }), // stretched, but not a Traps coin
  pt("TAO", null),
];
const sorted = (s) => [...s].sort();

test("the chips: All, Watchlist, Paper reads, Stretched funding, in that order, frozen; Traps is not one of them", () => {
  assert.deepEqual(FLOW_FILTERS.map((f) => f.id), ["all", "watch", "paper", "stretched"]);
  assert.deepEqual(FLOW_FILTERS.map((f) => f.label), ["All", "Watchlist", "Paper reads", "Stretched funding"]);
  assert.ok(Object.isFrozen(FLOW_FILTERS) && FLOW_FILTERS.every(Object.isFrozen));
  assert.ok(!FLOW_FILTERS.some((f) => /traps/i.test(f.id + f.label)), "Traps keeps its own toggle");
});

test("All (and an id nobody knows) is no filter at all: null, so nothing is dimmed", () => {
  assert.equal(flowFilterSet(POINTS, "all", ["BTC"]), null);
  assert.equal(flowFilterSet(POINTS), null);
  assert.equal(flowFilterSet(POINTS, "nonsense"), null);
  assert.equal(flowFilterSet(null, "all"), null);
});

test("Paper reads: the coins whose point holds a paper count above zero (p.paper)", () => {
  assert.deepEqual(sorted(flowFilterSet(POINTS, "paper")), ["BTC", "ZEC"]);
  assert.equal(flowFilterSet([pt("A", null, { paper: 0 }), pt("B", null, { paper: null }), pt("C", null, {})], "paper").size, 0);
});

test("Stretched funding: funding.state === 'past', either side paying; 'in' and an unread ring do not count", () => {
  assert.deepEqual(sorted(flowFilterSet(POINTS, "stretched")), ["ETH", "SOL", "ZEC"]);
  assert.equal(flowFilterSet([pt("A", null, { funding: { state: "in", sign: 1 } }), pt("B", null)], "stretched").size, 0);
});

test("Watchlist: the watchlist's coins that are on the map; case, PERP_ names and junk are normalised, never thrown on", () => {
  assert.deepEqual(sorted(flowFilterSet(POINTS, "watch", ["ETH", "tao", "NOTONMAP"])), ["ETH", "TAO"]);
  assert.deepEqual([...flowFilterSet(POINTS, "watch", ["PERP_BTC_USDC"])], ["BTC"]);
  for (const w of [[], null, undefined, ["", null, 7, "!!"]]) assert.equal(flowFilterSet(POINTS, "watch", w).size, 0, JSON.stringify(w));
});

test("junk points never throw: a real filter over nothing is an empty Set, not null", () => {
  for (const bad of [null, undefined, "x", [null, undefined, 3, {}]]) {
    const s = flowFilterSet(bad, "paper");
    assert.ok(s instanceof Set && s.size === 0);
  }
});

test("dimming: lit coins and a filter-free map stay at 1; a miss dims; a pinned or hovered coin is never dimmed", () => {
  const lit = flowFilterSet(POINTS, "paper");
  assert.equal(flowDim(lit, "BTC", false), 1, "a lit coin");
  assert.equal(flowDim(null, "ETH", false), 1, "no filter");
  assert.equal(flowDim(undefined, "ETH", false), 1);
  assert.equal(flowDim(lit, "ETH", false), FILTER_DIM, "a miss");
  assert.equal(flowDim(lit, "ETH", true), 1, "a pinned miss stays fully readable");
  assert.equal(flowDim(new Set(), "ETH", true), 1, "even when the filter lights nothing");
  assert.equal(flowDim(lit, "ETH", false, true), FILTER_DIM_WITH_TRAPS);
  assert.ok(FILTER_DIM > TRAPS_DIM && FILTER_DIM < 0.45, "fainter than the pinned-readout dim (0.45), but brighter than Traps' own dim");
  assert.ok(FILTER_DIM_WITH_TRAPS > FILTER_DIM && FILTER_DIM_WITH_TRAPS < 1);
});

test("Traps coexists: the two dims multiply, lit by both is full, and nothing ever vanishes (quadrant context stays)", () => {
  const traps = trapSet(POINTS);
  assert.deepEqual(sorted(traps), ["ETH", "SOL"]);
  // the page: the chip's wrapper opacity times Traps' own wrapper opacity, per coin
  const opacity = (chip, coin) => flowDim(flowFilterSet(POINTS, chip), coin, false, true) * (!traps.has(coin) ? TRAPS_DIM : 1);
  assert.equal(opacity("stretched", "ETH"), 1, "lit by the chip and by Traps");
  assert.equal(opacity("paper", "ETH"), FILTER_DIM_WITH_TRAPS, "Traps lit it, the chip did not");
  assert.equal(opacity("stretched", "ZEC"), TRAPS_DIM, "the chip lit it, Traps did not");
  assert.equal(opacity("paper", "HYPE"), FILTER_DIM_WITH_TRAPS * TRAPS_DIM, "neither lit it");
  const order = [opacity("stretched", "ETH"), opacity("paper", "ETH"), opacity("stretched", "ZEC"), opacity("paper", "HYPE")];
  assert.deepEqual([...order].sort((a, b) => b - a), order, "lit both > Traps only > chip only > neither");
  assert.ok(Math.min(...order) > 0.1, "the dimmest coin is still on the plot");
  assert.equal(TRAPS_LABEL, "Traps", "Traps keeps its own word");
});

test("0 matches: one plain line, and an empty watchlist gets its own", () => {
  assert.equal(flowFilterNote("watch", 0, 0), WATCH_EMPTY);
  assert.equal(flowFilterNote("watch", 0, 3), WATCH_NONE_ON_MAP);
  assert.equal(flowFilterNote("paper", 0, 0), "No market holds a paper read right now.");
  assert.equal(flowFilterNote("stretched", 0, 0), "No market has funding past its stated line right now.");
  assert.equal(flowFilterNote("watch", 2, 3), null, "a match: nothing to say");
  assert.equal(flowFilterNote("paper", 1, 0), null);
  assert.equal(flowFilterNote("all", 0, 0), null, "All never explains itself");
  assert.equal(flowFilterNote(), null);
  assert.equal(flowFilterNote("nonsense", 0, 0), null);
  assert.match(WATCH_EMPTY, /^Your watchlist is empty\./);
});

test("copy is a description: no call, forecast or advice anywhere in the chips, notes or share text", () => {
  const BAD = /\b(signal|buy|sell|bullish|bearish|squeeze|should|proven|edge|predict|forecast|expect|likely|will|trap)\b/i;
  const strings = [...FLOW_FILTERS.map((f) => f.label), WATCH_EMPTY, WATCH_NONE_ON_MAP, flowFilterNote("paper"), flowFilterNote("stretched"), flowShareText(POINTS), flowShareText([]), flowShareText([pt("A", "NEW_LONGS")])]
    .filter(Boolean);
  assert.ok(strings.length >= 8);
  for (const t of strings) assert.doesNotMatch(t, BAD, t);
});

test("share text: the quadrant split in counts, then nothing else", () => {
  const pts = [pt("A", "NEW_LONGS"), pt("B", "NEW_LONGS"), pt("C", "SHORT_COVERING"), pt("D", "NEW_SHORTS"), pt("E", null)];
  assert.equal(flowShareText(pts), "Nexus Flow Map, 4h price vs open interest across 4 markets: 2 adding longs, 1 short-covering, 1 new shorts, 0 long liquidation.");
  assert.equal(flowShareText([pt("A", "NEW_SHORTS")]), "Nexus Flow Map, 4h price vs open interest across 1 market: 0 adding longs, 0 short-covering, 1 new shorts, 0 long liquidation.");
  assert.equal(flowShareText([]), "Nexus Flow Map, 4h price vs open interest: all markets flat over the last 4h.");
  assert.equal(flowShareText(null), flowShareText([]));
  assert.equal(flowShareText([pt("E", null)]), flowShareText([]), "a map where nothing moved says so");
});

test("share link: built by xShareHref, text first, the Flow Map's own link second; the link lands on the Flow tab", () => {
  const href = flowShareHref(POINTS);
  assert.equal(href, xShareHref(flowShareText(POINTS), FLOW_SHARE_URL));
  const u = new URL(href);
  assert.equal(u.searchParams.get("text"), flowShareText(POINTS));
  assert.equal(u.searchParams.get("url"), FLOW_SHARE_URL);
  assert.deepEqual([...u.searchParams.keys()], ["text", "url"]);
  assert.equal(FLOW_SHARE_URL, SITE + "/lab?tab=flow", "the site's own host");
  assert.equal(tabFromParams(new URL(FLOW_SHARE_URL).searchParams), "flow", "labModes routes ?tab=flow to the Flow Map");
  const lib = src("./flowFilters.mjs");
  assert.match(lib, /import \{ xShareHref \} from "\.\/xShare\.mjs";/);
  assert.doesNotMatch(lib, /intent|twitter\.com|x\.com\//, "no hand-built compose link");
});

test("the page: chips and Traps share one row, only the chips are silver, a dim wrapper that spares the pin, the reset and the share link", () => {
  const tsx = src("../pages/lab/FlowMap.tsx");
  const code = tsx.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.match(code, /import \{[^}]*FLOW_FILTERS[^}]*flowDim[^}]*flowShareHref[^}]*\} from "@\/lib\/flowFilters\.mjs";/);
  assert.match(code, /const \[filter, setFilter\] = useState\("all"\);/, "off by default");
  assert.match(code, /readWatch\(\)\.coins/);
  assert.match(code, /addEventListener\(WATCH_EVENT, sync\)/, "a star in the drawer reaches the chip without a reload");
  assert.match(code, /removeEventListener\(WATCH_EVENT, sync\)/);
  assert.match(code, /const matched = flow \? flowFilterSet\(flow\.points, filter, watched\) : null;/);
  assert.match(code, /matched=\{matched\}/);
  assert.match(code, /opacity=\{flowDim\(matched, p\.coin, on \|\| pinned, trapped !== null\)\}/, "the pinned and the hovered coin are never dimmed by a chip");
  assert.match(code, /opacity=\{trapped && !trapped\.has\(p\.coin\) && !on \? TRAPS_DIM : 1\}/, "Traps keeps its own wrapper");
  const row = code.slice(code.indexOf('aria-label="Filter the markets"'), code.indexOf("{TRAPS_LABEL}"));
  assert.ok(row.length > 200, "found the filter row");
  assert.ok(row.indexOf("FLOW_FILTERS.map(") > -1 && row.indexOf("FLOW_FILTERS.map(") < row.indexOf("aria-pressed={traps}"), "Traps sits in the same row, after the chips");
  assert.equal((row.match(/nx-pill-silver/g) || []).length, 1, "silver on the active chip only");
  assert.match(row, /background: traps \? SIGNAL\.watch : "transparent"/, "Traps stays the amber warning filter");
  assert.match(code, /const filterNote = flow && view === "chart" \? flowFilterNote\(filter, matched \? matched\.size : 0, watched\.length\) : null;/);
  assert.match(code, /setFilter\("all"\)/, "a reset");
  assert.match(code, /href=\{flowShareHref\(flow\.points, shownWin\)\} target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(code, /setSel\([^)]*filter/, "a chip never changes what is pinned");
  assert.doesNotMatch(tsx, /intent|twitter\.com|x\.com\//, "the page builds no compose link of its own");
});

// ── Part A (borst 2026-12-20): the share text names the window that is on screen ──
test("share copy is window-aware: 4h is byte-for-byte what it was; 1h and 24h say their own window and stay factual", () => {
  const mk = (coin, quadrant) => ({ coin, quadrant });
  const pts = [mk("A", "NEW_LONGS"), mk("B", "NEW_LONGS"), mk("C", "SHORT_COVERING"), mk("D", "NEW_SHORTS")];
  const legacy = "Nexus Flow Map, 4h price vs open interest across 4 markets: 2 adding longs, 1 short-covering, 1 new shorts, 0 long liquidation.";
  assert.equal(flowShareText(pts), legacy);
  assert.equal(flowShareText(pts, "4h"), legacy);
  assert.equal(flowShareText(pts, "bogus"), legacy, "an unknown window is 4h, never a new string");
  assert.equal(flowShareText(pts, "1h"), legacy.replace("4h price", "1h price"));
  assert.equal(flowShareText(pts, "24h"), legacy.replace("4h price", "24h price"));
  const flat4 = "Nexus Flow Map, 4h price vs open interest: all markets flat over the last 4h.";
  assert.equal(flowShareText([]), flat4);
  assert.equal(flowShareText([], "4h"), flat4);
  assert.equal(flowShareText([], "1h"), "Nexus Flow Map, 1h price vs open interest: all markets flat over the last 1h.");
  assert.equal(flowShareText([], "24h"), "Nexus Flow Map, 24h price vs open interest: all markets flat over the last 24h.");
  for (const w of ["1h", "4h", "24h"]) {
    for (const text of [flowShareText(pts, w), flowShareText([], w)]) {
      assert.doesNotMatch(text, /\b(signal|bullish|bearish|buy|sell|edge|crowded|should|proven|squeeze|trap|predict|forecast|will)\b/i, text);
      assert.ok(text.length <= 200, "short enough to post");
    }
  }
});

test("the share link keeps its one builder and its one Flow Map URL on every window", () => {
  const pts = [{ coin: "A", quadrant: "NEW_LONGS" }];
  assert.equal(flowShareHref(pts), xShareHref(flowShareText(pts), FLOW_SHARE_URL), "no window: the old link");
  for (const w of ["1h", "4h", "24h"]) assert.equal(flowShareHref(pts, w), xShareHref(flowShareText(pts, w), FLOW_SHARE_URL), w);
  assert.notEqual(flowShareHref(pts, "1h"), flowShareHref(pts, "24h"));
  assert.equal(decodeURIComponent(new URL(flowShareHref(pts, "24h")).searchParams.get("text")), flowShareText(pts, "24h"));
});
