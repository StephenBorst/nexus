// The Flow Map's rules (app/lib/flowMap.mjs) and the page that draws them (app/pages/lab/FlowMap.tsx).
// Run: node --test app/lib/flowMap.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  flowMap, coinFlow, changeAt, rowsByHour, quadrantOf, axisCap, fundingRing,
  FLOW_NOTE, QUADRANTS, FLOW_STALE_MS, FLOW_TRAIL_H,
} from "./flowMap.mjs";

const H = 3_600_000;
const NOW = Date.parse("2026-12-11T14:10:00Z");
const TOP = Date.parse("2026-12-11T14:00:00Z");
// hourly rows ending at 14:00: price and OI from functions of the hour offset (k = 0 now, k = 1 an hour ago, …)
const series = (price, oi, hours = 8, end = TOP) => Array.from({ length: hours }, (_, i) => {
  const k = hours - 1 - i;
  return { t: end - k * H + 60_000, price: price(k), oi: oi(k), funding: 0.0001 };
});
const row = (coin, extra = {}) => ({ coin, funding8hPct: 0.01, reads: [], ...extra });

test("four quadrants, plain words, and a zero sits on an axis", () => {
  assert.deepEqual(QUADRANTS.map((q) => q.label), ["New longs", "Short covering", "New shorts", "Long liquidation"]);
  assert.equal(quadrantOf(1, 1), "NEW_LONGS");
  assert.equal(quadrantOf(1, -1), "SHORT_COVERING");
  assert.equal(quadrantOf(-1, 1), "NEW_SHORTS");
  assert.equal(quadrantOf(-1, -1), "LONG_LIQUIDATION");
  assert.equal(quadrantOf(0, 1), null);
  assert.equal(quadrantOf(1, 0), null);
  assert.equal(FLOW_NOTE, "A description, not a signal.");
});

test("the 4h change reads both ends; the FIRST row in an hour wins; OI ≤ 0 is unread, never flat", () => {
  const m = rowsByHour([
    { t: TOP, price: 110, oi: 1100 }, { t: TOP + 20 * 60_000, price: 999, oi: 9 }, // a second row in the same hour loses
    { t: TOP - 4 * H, price: 100, oi: 1000 },
    { t: TOP - 5 * H, price: 100, oi: 0 }, // the brain stores an unread OI as 0
  ]);
  const c = changeAt(m, Math.round(TOP / H));
  assert.ok(Math.abs(c.x - 10) < 1e-9 && Math.abs(c.y - 10) < 1e-9);
  assert.equal(m.get(Math.round((TOP - 5 * H) / H)).oi, null);
  assert.equal(changeAt(m, Math.round((TOP - H) / H)), null, "an end with OI 0 is no change at all");
});

test("a coin: drawn with its trail, or LISTED with why — never at zero", () => {
  const up = coinFlow(series((k) => 100 - k, (k) => 1000 - 10 * k), NOW);
  assert.ok(up.now.x > 0 && up.now.y > 0);
  assert.equal(up.trail.length, FLOW_TRAIL_H, "three earlier points, oldest first");
  assert.equal(up.at, TOP);
  assert.deepEqual(coinFlow(null, NOW), { unread: "OI history unread" });
  assert.deepEqual(coinFlow([], NOW), { notRecorded: true });
  assert.deepEqual(coinFlow(undefined, NOW), { notRecorded: true });
  assert.match(coinFlow(series(() => 100, () => 1000, 8, TOP - 5 * H), NOW).unread, /last OI row 5h old/);
  assert.ok(NOW - (TOP - 3 * H) > FLOW_STALE_MS);
  assert.deepEqual(coinFlow(series(() => 100, () => 1000, 3), NOW), { unread: "no row 4h earlier" });
  assert.deepEqual(coinFlow(series(() => 100, (k) => (k === 0 ? 0 : 1000)), NOW), { unread: "open interest not read" });
});

test("the scale: one outlier can't squash the rest, and it's drawn on the edge, hollow, labelled", () => {
  assert.equal(axisCap([0.1, 0.2]), 0.5, "never narrower than ± 0.5%");
  const hists = {};
  const rows = [];
  for (let i = 0; i < 10; i++) { const c = `C${i}`; rows.push(row(c)); hists[c] = series((k) => 100 * (1 + 0.0025 * (4 - k)), (k) => 1000 * (1 + 0.004 * (4 - k))); }
  rows.push(row("WILD")); hists.WILD = series((k) => 100 * (1 + 0.1 * (4 - k)), (k) => 1000 * (1 + 0.004 * (4 - k)));
  const m = flowMap({ table: { rows, unread: [] }, regime: null, hists, now: NOW });
  const wild = m.points.find((p) => p.coin === "WILD");
  assert.equal(wild.pos.x, 1);
  assert.equal(wild.offScale, true);
  assert.match(wild.label, /off the scale, drawn on the border/);
  assert.match(wild.line, /^WILD · price \+\d+\.\d{2}% · open interest \+\d+\.\d{2}% · 4h to 14:00 UTC$/);
  assert.ok(m.points.filter((p) => p.coin !== "WILD").every((p) => Math.abs(p.pos.x) < 1), "the rest keep their spread");
});

test("the funding ring: from the table's own column; amber only past the stated line; unread = no ring, listed", () => {
  assert.equal(fundingRing(row("A", { funding8hPct: null })), null);
  assert.deepEqual(fundingRing(row("A", { funding8hPct: 0.01 })), { state: "in", sign: 1, text: "Funding +0.0100% / 8h · longs pay" });
  assert.equal(fundingRing(row("A", { funding8hPct: 0.12 })).state, "past");
  const s = fundingRing(row("A", { funding8hPct: -0.05 }));
  assert.equal(s.state, "past");
  assert.equal(s.sign, -1);
  assert.match(s.text, /shorts pay · past the stated line/);

  const m = flowMap({ table: { rows: [row("BTC", { funding8hPct: null })], unread: [] }, regime: null, hists: { BTC: series((k) => 100 - k, (k) => 1000 + k) }, now: NOW });
  assert.equal(m.points[0].funding, null, "drawn without a ring");
  assert.deepEqual(m.unreadCoins, [{ coin: "BTC", what: "Funding", why: "funding unread, drawn without a ring" }]);
});

test("the whole map: quadrant groups, the paper diamond, the regime backdrop, and every unread coin named", () => {
  const rows = [
    row("BTC", { reads: [{ axis: "btc_lead_lag", side: "LONG" }] }),
    row("ETH"), row("SOL"), row("XRP"), row("ZEC"), row("TAO"), row("NEAR"),
  ];
  const hists = {
    BTC: series((k) => 100 - k, (k) => 1000 - 10 * k),          // price ↑ OI ↑
    ETH: series((k) => 100 - k, (k) => 1000 + 10 * k),          // price ↑ OI ↓
    SOL: series((k) => 100 + k, (k) => 1000 - 10 * k),          // price ↓ OI ↑
    XRP: series((k) => 100 + k, (k) => 1000 + 10 * k),          // price ↓ OI ↓
    ZEC: null,                                                   // the read failed
    TAO: [],                                                     // never recorded
    NEAR: series(() => 100, () => 1000, 8, TOP - 6 * H),         // stale
  };
  const regime = { trend: { state: "DOWN" }, vol: { state: "EXTREME" }, macro: { state: "CLEAR" }, builtAt: NOW };
  const m = flowMap({ table: { rows, unread: [] }, regime, hists, now: NOW });
  assert.equal(m.note, FLOW_NOTE);
  assert.equal(m.plotted, 4);
  assert.equal(m.total, 7);
  assert.deepEqual(m.groups.map((g) => [g.label, g.coins]), [["New longs", ["BTC"]], ["Short covering", ["ETH"]], ["New shorts", ["SOL"]], ["Long liquidation", ["XRP"]]]);
  const btc = m.points.find((p) => p.coin === "BTC");
  assert.equal(btc.paper, 1);
  assert.equal(btc.paperLine, "A read holds an open paper trade here");
  assert.equal(m.points.find((p) => p.coin === "ETH").paperLine, null);
  assert.deepEqual(m.unreadCoins, [{ coin: "ZEC", what: "Open interest", why: "OI history unread" }, { coin: "NEAR", what: "Open interest", why: "last OI row 6h old" }]);
  assert.deepEqual(m.notRecorded.coins, ["TAO"]);
  assert.match(m.notRecorded.line, /No open-interest history recorded for 1 market on the table: TAO/);
  assert.equal(m.regime.line, "Regime · BTC 4h DOWN · Vol EXTREME · Macro CLEAR");
  assert.equal(m.regime.vol, "EXTREME");
  assert.deepEqual(m.unread, []);
  for (const p of m.points) for (const u of [p.pos, ...p.trail]) assert.ok(Math.abs(u.x) <= 1 && Math.abs(u.y) <= 1, "positions are units on [-1, 1]");
});

test("unread sources are named; paper unread = no diamond claim either way; no table = nothing drawn", () => {
  const m = flowMap({ table: { rows: [row("BTC", { reads: null })], unread: ["reads"] }, regime: { ok: false }, hists: { BTC: series((k) => 100 - k, (k) => 1000 - k) }, now: NOW });
  assert.deepEqual(m.unread, ["regime", "paper runs"]);
  assert.equal(m.points[0].paper, null);
  assert.equal(m.regime.line, "Regime · unread");
  const none = flowMap({ table: null, regime: null, hists: {}, now: NOW });
  assert.deepEqual(none.points, []);
  assert.deepEqual(none.unread, ["markets", "regime"]);
});

test("words: a description, never a call, a grade or advice", () => {
  const m = flowMap({ table: { rows: [row("BTC", { funding8hPct: 0.2, reads: [{ axis: "x" }] })], unread: [] }, regime: null, hists: { BTC: series((k) => 100 - k, (k) => 1000 - k) }, now: NOW });
  const text = JSON.stringify(m).split(FLOW_NOTE).join("").replace(/A label on the market, not a signal\. Not graded\./, "").replace(/Not graded\./g, "");
  assert.doesNotMatch(text, /\b(signal|bullish|bearish|buy|sell|edge|crowded|should|proven|squeeze|trap|graded)\b/i);
  assert.match(m.sub, /Not graded\./);
});

test("the page: a dumb renderer of /intel/flow, neutral marks, taps open the drawer, unread listed", () => {
  const src = readFileSync(new URL("../pages/lab/FlowMap.tsx", import.meta.url), "utf8");
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assert.match(code, /import \{[^}]*FLOW_URL[^}]*\} from "@\/lib\/feedSources\.mjs"/);
  assert.match(code, /copyKey: FLOW_COPY/);
  assert.doesNotMatch(code, /toFixed|toLocaleString|\.sort\(|\.filter\(\(p\) =>|signedPct|\* 100\b/, "no number formatting, sorting or picking: the server did it (pixel layout only)");
  // hex check: only approved extras or theme tokens
  assert.doesNotMatch(code, /\bgreen\b|\bred\b/i, "no green / red literals: theme tokens only");
  assert.match(code, /openMarket\(p\.coin\)/);
  assert.match(code, /openMarket\(c\)/);
  assert.match(code, /role="button" tabIndex=\{0\}/);
  assert.match(code, /pressKey\(/);
  assert.match(code, /flow\.note/);
  assert.match(code, /flow\.unreadCoins\.map/);
  assert.match(code, /flow\.notRecorded\.line/);
  assert.match(code, /Unread: \{flow\.unread\.join/);
  assert.match(code, /SIGNAL\.watch/);
  // polish pass (borst 2026-12-11): no spiderweb, no text under a dot, folds closed by default
  assert.match(code, /\{on && path\.length > 1 && <polyline/, "a trail only for the tapped coin");
  assert.doesNotMatch(code, /\{path\.length > 1 && <polyline/, "the full-strength trail is never drawn for every coin at once (the rest wear only the faint ambient segments, pinned in flowMapAlive.test.mjs)");
  assert.match(code, /y: top \? pad\.t - 20 : H - 20, y2: top \? pad\.t - 8 : H - 8/, "quadrant names + their plain axes line sit in the bands outside the plot box");
  assert.match(code, /const \[legendOpen, setLegendOpen\] = useState\(false\)/, "Legend folded by default");
  assert.match(code, /const \[missingOpen, setMissingOpen\] = useState\(false\)/, "the not-drawn list folded by default");
  assert.match(code, /aria-expanded=\{missingOpen\}/);
  assert.match(code, /flow\.grid\.map\(\(g\) => <QuadCell/, "the 2×2 of tappable pills");
  assert.match(code, /Open \{p\.coin\} →/, "the selected coin's one-line card opens its drawer");
  assert.ok(code.indexOf("Unread: {flow.unread.join") < code.indexOf("{legendOpen &&"), "an unread SOURCE stays outside every fold");
  const lab = readFileSync(new URL("../pages/lab/index.tsx", import.meta.url), "utf8");
  assert.match(lab, /\{activeTab === "flow" && <FlowMap \/>\}/, "the Flow Map has its own Lab tab");
  assert.equal((lab.match(/<FlowMap \/>/g) || []).length, 1, "and only there: no scroll past every market to reach it");
});

test("a coin whose price or OI didn't move sits in Flat (4h), with its plain sub-label", async () => {
  const { ON_AXIS, ON_AXIS_LINE } = await import("./flowMap.mjs");
  assert.equal(ON_AXIS, "Flat (4h)");
  assert.equal(ON_AXIS_LINE, "Price or OI didn’t move");
  const m = flowMap({ table: { rows: [row("WLD"), row("BTC")], unread: [] }, regime: null, now: NOW,
    hists: { WLD: series((k) => 100 - k, () => 1000), BTC: series((k) => 100 - k, (k) => 1000 - 10 * k) } });
  const flat = m.groups.find((g) => g.id === "ON_AXIS");
  assert.deepEqual([flat.label, flat.line, flat.coins], ["Flat (4h)", "Price or OI didn’t move", ["WLD"]]);
  assert.equal(m.points.find((p) => p.coin === "WLD").where, "Flat (4h)");
  assert.equal(m.points.find((p) => p.coin === "WLD").quadrant, null, "the logic is unchanged: no quadrant");
  const none = flowMap({ table: { rows: [row("BTC")], unread: [] }, regime: null, now: NOW, hists: { BTC: series((k) => 100 - k, (k) => 1000 - 10 * k) } });
  assert.ok(!none.groups.some((g) => g.id === "ON_AXIS"), "no flat coin = no Flat group");
});

test("the one line, the 2×2 in the plot's own corners, and one count for everything not drawn or partly read", async () => {
  const { FLOW_HEAD } = await import("./flowMap.mjs");
  assert.equal(FLOW_HEAD, "4h price vs. OI · A description, not a signal.");
  const rows = [row("BTC"), row("ETH", { funding8hPct: null }), row("ZEC"), row("TAO")];
  const hists = { BTC: series((k) => 100 - k, (k) => 1000 - 10 * k), ETH: series((k) => 100 + k, (k) => 1000 - 10 * k), ZEC: null, TAO: [] };
  const m = flowMap({ table: { rows, unread: [] }, regime: null, hists, now: NOW });
  assert.equal(m.head, FLOW_HEAD);
  assert.deepEqual(m.grid.map((g) => g.label), ["New shorts", "New longs", "Long liquidation", "Short covering"], "top row = OI up, as on the plot");
  assert.deepEqual(m.grid[1].coins, ["BTC"]);
  assert.deepEqual(m.grid[0].coins, ["ETH"]);
  assert.equal(m.flat, null, "no flat coin = no Flat row");
  assert.equal(m.missing.label, "Not drawn (2) · funding unread (1)", "ZEC unread + TAO unrecorded; ETH drawn without a ring");
  assert.equal(m.missing.count, 3);
  assert.equal(m.unreadCoins.length + m.notRecorded.coins.length, 3, "every reason is still served for the fold");
  assert.equal(m.points.find((p) => p.coin === "ETH").detail, m.points.find((p) => p.coin === "ETH").line, "no ring text when funding is unread");
  assert.match(m.points.find((p) => p.coin === "BTC").detail, /· Funding \+0\.0100% \/ 8h · longs pay$/);
  assert.match(m.scale, /^Scale: price ±\S+% across · open interest ±\S+% up/);
  assert.ok(m.legend.includes(m.sub), "the long description moved into the Legend");
  const clean = flowMap({ table: { rows: [row("BTC")], unread: [] }, regime: null, hists: { BTC: hists.BTC }, now: NOW });
  assert.equal(clean.missing.label, null, "nothing missing = no fold at all");
});

test("every trail point and the point itself carry `at` (the hour bucket, epoch ms); a skipped hour leaves a visible gap", () => {
  const full = coinFlow(series((k) => 100 - k, (k) => 1000 - 10 * k), NOW);
  assert.deepEqual(full.trail.map((p) => p.at), [TOP - 3 * H, TOP - 2 * H, TOP - H], "oldest first, one hour apart");
  assert.equal(full.at, TOP);
  for (const p of full.trail) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), "x and y are untouched");
  // the row at TOP - 2h is missing: that hour's 4h change can't be measured, so the trail skips it and the stamps show a 2h step
  const gap = coinFlow(series((k) => 100 - k, (k) => 1000 - 10 * k).filter((r) => r.t !== TOP - 2 * H + 60_000), NOW);
  assert.deepEqual(gap.trail.map((p) => p.at), [TOP - 3 * H, TOP - H]);
  assert.equal((gap.trail[1].at - gap.trail[0].at) / H, 2, "the elapsed gap is verifiable from the stamps");
  assert.equal(gap.at, TOP);
  // the plotted map keeps the stamps (positions go to units, the stamp does not)
  const m = flowMap({ table: { rows: [row("BTC")], unread: [] }, regime: null, hists: { BTC: series((k) => 100 - k, (k) => 1000 - 10 * k) }, now: NOW });
  const p = m.points[0];
  assert.equal(p.at, TOP);
  assert.deepEqual(p.trail.map((u) => u.at), [TOP - 3 * H, TOP - 2 * H, TOP - H]);
  for (const u of p.trail) assert.ok(Math.abs(u.x) <= 1 && Math.abs(u.y) <= 1);
});

test("paperReads: the open reads on the coin (axis + side), matching the paper count; null when paper runs are unread", () => {
  const reads = [{ axis: "btc_lead_lag", side: "LONG", extra: "dropped" }, { axis: "level_reclaim", side: "SHORT" }];
  const hists = { BTC: series((k) => 100 - k, (k) => 1000 - 10 * k), ETH: series((k) => 100 - k, (k) => 1000 - 10 * k) };
  const m = flowMap({ table: { rows: [row("BTC", { reads }), row("ETH")], unread: [] }, regime: null, hists, now: NOW });
  const btc = m.points.find((p) => p.coin === "BTC");
  const eth = m.points.find((p) => p.coin === "ETH");
  assert.deepEqual(btc.paperReads, [{ axis: "btc_lead_lag", side: "LONG" }, { axis: "level_reclaim", side: "SHORT" }]);
  assert.equal(btc.paperReads.length, btc.paper);
  assert.equal(btc.paperLine, "2 reads hold an open paper trade here", "paper and paperLine are untouched");
  assert.deepEqual(eth.paperReads, []);
  assert.equal(eth.paper, 0);
  const un = flowMap({ table: { rows: [row("BTC", { reads: null })], unread: ["reads"] }, regime: null, hists: { BTC: hists.BTC }, now: NOW });
  assert.equal(un.points[0].paperReads, null);
  assert.equal(un.points[0].paper, null);
});
