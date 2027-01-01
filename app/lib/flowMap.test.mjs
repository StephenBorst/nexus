// The Flow Map's rules (app/lib/flowMap.mjs) and the page that draws them (app/pages/lab/FlowMap.tsx).
// Run: node --test app/lib/flowMap.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  flowMap, coinFlow, changeAt, rowsByHour, quadrantOf, axisCap, fundingRing, okxLine, OKX_LEGEND,
  FLOW_NOTE, QUADRANTS, FLOW_STALE_MS, FLOW_TRAIL_H,
  FLOW_WINDOWS, FLOW_HEAD, FLOW_REPLAY_H, flowWindow, flowReplay, flowCopy,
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
  assert.equal(FLOW_NOTE, "A description of the move.");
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
  assert.equal(fundingRing(row("A", { funding8hPct: -0.0574, fundingPeriodH: 4 })).text, "Funding −0.0574% / 8h (charged every 4h) · shorts pay · past the stated line");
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
  assert.equal(btc.paperLine, "A strategy holds an open paper trade here");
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
  const text = JSON.stringify(m).split(FLOW_NOTE).join("").replace(/A label on the market\. Not measured\./, "").replace(/Not measured\./g, "");
  assert.doesNotMatch(text, /\b(signal|bullish|bearish|buy|sell|edge|crowded|should|proven|squeeze|trap|graded)\b/i);
  assert.match(m.sub, /Not measured\./);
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
  assert.match(code, /Open \{p\.coin\}/, "the selected coin's one-line card opens its drawer");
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
  assert.equal(FLOW_HEAD, "4h price vs. OI");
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
  assert.equal(btc.paperLine, "2 strategies hold an open paper trade here", "paper and paperLine are untouched");
  assert.deepEqual(eth.paperReads, []);
  assert.equal(eth.paper, 0);
  const un = flowMap({ table: { rows: [row("BTC", { reads: null })], unread: ["reads"] }, regime: null, hists: { BTC: hists.BTC }, now: NOW });
  assert.equal(un.points[0].paperReads, null);
  assert.equal(un.points[0].paper, null);
});

// ── 1h / 4h / 24h windows, per-window floors, the opt-in replay series (borst 2026-12-20) ────────────────────────────

test("4h golden: the default payload is byte-for-byte the frozen 4h shape (copy updated 2026-12-23: brand pass, then 'strategies')", () => {
  const g = JSON.parse(readFileSync(new URL("./flowMapGolden4h.json", import.meta.url), "utf8"));
  assert.equal(JSON.stringify(flowMap(g.input)), g.output, "no params = the frozen 4h payload, every byte");
  assert.equal(JSON.stringify(flowMap({ ...g.input, window: "4h", replay: false })), g.output, "an explicit 4h is the same bytes");
  assert.equal(JSON.stringify(flowMap({ ...g.input, window: "bogus", replay: "yes" })), g.output, "junk falls back to the default, never to a new shape");
  const m = JSON.parse(g.output);
  assert.ok(!("window" in m) && !("replay" in m) && m.points.every((p) => !("replay" in p)), "no new key on the default payload");
  assert.equal(m.head, FLOW_HEAD);
  assert.equal(m.axes.x, "Price, 4h");
  assert.match(m.scale, /^Scale: price ±2% across · open interest ±2% up/);
  assert.ok(m.points.length >= 10 && m.points.some((p) => p.offScale) && m.points.some((p) => p.paper > 0) && m.groups.some((x) => x.id === "ON_AXIS"), "the fixture exercises the off-scale, paper, flat and trail paths");
});

test("per-window floors on their own ladders; 4h keeps ± 0.5% and its original rungs", () => {
  assert.deepEqual(Object.keys(FLOW_WINDOWS), ["1h", "4h", "24h"]);
  const tiny = [0.01, 0.02];
  assert.equal(axisCap(tiny), 0.5, "the default call is the 4h call");
  assert.equal(axisCap(tiny, FLOW_WINDOWS["4h"].minCap, FLOW_WINDOWS["4h"].nice), 0.5);
  assert.equal(axisCap(tiny, FLOW_WINDOWS["1h"].minCap, FLOW_WINDOWS["1h"].nice), 0.2, "1h floor ± 0.2%");
  assert.equal(axisCap(tiny, FLOW_WINDOWS["24h"].minCap, FLOW_WINDOWS["24h"].nice), 1.5, "24h floor ± 1.5%");
  assert.equal(axisCap([0.25], FLOW_WINDOWS["1h"].minCap, FLOW_WINDOWS["1h"].nice), 0.3, "the 1h ladder has a 0.3 rung between 0.2 and 0.5");
  assert.equal(axisCap([1.05]), 2, "4h ladder unchanged: 1.2% still rounds up to 2, never to a new 1.5 rung");
  assert.equal(axisCap([1.05], FLOW_WINDOWS["24h"].minCap, FLOW_WINDOWS["24h"].nice), 1.5);
  assert.equal(axisCap([1.6], FLOW_WINDOWS["24h"].minCap, FLOW_WINDOWS["24h"].nice), 2);
  assert.equal(axisCap([400]), 500, "past the ladder: the same fallback");
});

test("window and replay params: a strict allowlist, junk falls back, nothing else gets through", () => {
  for (const ok of ["1h", "4h", "24h"]) assert.equal(flowWindow(ok), ok);
  assert.equal(flowWindow(" 24H "), "24h");
  for (const bad of [undefined, null, "", "5h", "1", "24", "1h;drop", "__proto__", "constructor", "toString", "4h,24h", ["1h"], {}, 4]) assert.equal(flowWindow(bad), "4h", String(bad));
  for (const ok of ["1", "true", " TRUE "]) assert.equal(flowReplay(ok), true);
  for (const bad of [undefined, null, "", "0", "false", "yes", "2", 1, true]) assert.equal(flowReplay(bad), false, String(bad));
});

// a long hourly series: price and OI move steadily, so every window has a real change at every hour
const long = (n = 60) => series((k) => 100 - 0.05 * k, (k) => 1000 - 2 * k, n);

test("1h and 24h: their own floor, scale words and copy; the 4h wording is untouched", () => {
  const hists = { BTC: long(), WLD: series(() => 100, (k) => 1000 - 2 * k, 60) };
  const table = { rows: [row("BTC"), row("WLD")], unread: [] };
  const h1 = flowMap({ table, regime: null, hists, now: NOW, window: "1h" });
  assert.equal(h1.window, "1h");
  assert.equal(h1.head, "1h price vs. OI");
  assert.match(h1.sub, /^Where each market moved over 1 hour: price across, open interest up\./);
  assert.deepEqual([h1.axes.x, h1.axes.y, h1.axes.xCap, h1.axes.yCap], ["Price, 1h", "Open interest, 1h", "0.2%", "0.3%"], "the 1h floor, 0.2%, is not stuck at 0.5%");
  assert.match(h1.points.find((p) => p.coin === "BTC").line, /· 1h to 14:00 UTC$/);
  assert.equal(h1.points.find((p) => p.coin === "WLD").where, "Flat (1h)");
  assert.equal(h1.groups.find((g) => g.id === "ON_AXIS").label, "Flat (1h)");
  assert.ok(h1.legend.includes("Dot = now · tap a dot to see its trail: the rolling 1h change as it read 1, 2 and 3 hours ago"));

  const d24 = flowMap({ table, regime: null, hists, now: NOW, window: "24h" });
  assert.equal(d24.window, "24h");
  assert.equal(d24.head, "24h price vs. OI");
  assert.match(d24.sub, /over 24 hours:/);
  assert.deepEqual([d24.axes.x, d24.axes.xCap, d24.axes.yCap], ["Price, 24h", "1.5%", "10%"], "the 24h floor is 1.5%");
  assert.equal(d24.points[0].trail.length, 3, "the trail stays the change as it read 1, 2 and 3 hours ago");
  assert.ok(d24.legend.some((l) => /the rolling 24h change as it read 1, 2 and 3 hours ago/.test(l)));
  assert.ok(!d24.legend.some((l) => /the same 4h change/.test(l)), "no 4h wording on a 24h map");

  const d4 = flowMap({ table, regime: null, hists, now: NOW });
  assert.ok(d4.legend.includes("Dot = now · tap a dot to see its trail: the same 4h change 1, 2 and 3 hours ago"));
  assert.equal(d4.head, FLOW_HEAD);
  assert.equal(d4.groups.find((g) => g.id === "ON_AXIS").label, "Flat (4h)");
  assert.equal(flowCopy("4h").head, FLOW_HEAD);
  assert.equal(flowCopy("nope").head, FLOW_HEAD);
});

test("1h and 24h words stay a description: no call, forecast or advice (copyClaims)", () => {
  const table = { rows: [row("BTC", { funding8hPct: 0.2, reads: [{ axis: "x" }] })], unread: [] };
  for (const window of ["1h", "24h"]) {
    const m = flowMap({ table, regime: null, hists: { BTC: long() }, now: NOW, window, replay: true });
    const text = JSON.stringify(m).split(FLOW_NOTE).join("").replace(/A label on the market\. Not measured\./, "").replace(/Not measured\./g, "");
    assert.doesNotMatch(text, /\b(signal|bullish|bearish|buy|sell|edge|crowded|should|proven|squeeze|trap|graded|predict|forecast)\b/i, window);
    assert.match(m.sub, /Not measured\./);
  }
});

test("coinFlow reads its window: a 24h change needs a row 24h back, and says so when it has none", () => {
  assert.deepEqual(coinFlow(series(() => 100, () => 1000, 20), NOW, 24), { unread: "no row 24h earlier" });
  assert.deepEqual(coinFlow(series(() => 100, () => 1000, 3), NOW, 4), { unread: "no row 4h earlier" }, "the 4h wording is the old wording");
  assert.equal(coinFlow(long(), NOW, 24).trail.length, FLOW_TRAIL_H);
  assert.ok(!("replay" in coinFlow(long(), NOW)), "no replay unless asked");
  assert.equal(coinFlow(long(), NOW, 4, FLOW_REPLAY_H).replay.length, FLOW_REPLAY_H);
});

test("replay: opt-in, up to 24 hourly positions per coin with real stamps; a missing hour is skipped, never invented", () => {
  assert.equal(FLOW_REPLAY_H, 24);
  const gap = long(40).filter((r) => r.t !== TOP - 5 * H + 60_000); // no row at TOP - 5h
  const table = { rows: [row("BTC"), row("ETH"), row("SOL")], unread: [] };
  const hists = { BTC: long(40), ETH: gap, SOL: long(8) };
  const off = flowMap({ table, regime: null, hists, now: NOW });
  assert.ok(off.points.every((p) => !("replay" in p)) && !("replay" in off), "default = no replay anywhere");
  const m = flowMap({ table, regime: null, hists, now: NOW, replay: true });
  assert.equal(m.replay, true);
  assert.ok(!("window" in m), "replay alone is still the 4h window");
  const btc = m.points.find((p) => p.coin === "BTC");
  assert.deepEqual(btc.replay.map((r) => r.at), Array.from({ length: 24 }, (_, i) => TOP - (23 - i) * H), "24 stamps, one hour apart, oldest first, ending at the newest hour");
  assert.equal(btc.replay.at(-1).at, btc.at);
  assert.deepEqual([btc.replay.at(-1).x, btc.replay.at(-1).y], [btc.pos.x, btc.pos.y], "the last replay point IS the dot");
  for (const r of btc.replay) assert.ok(Math.abs(r.x) <= 1 && Math.abs(r.y) <= 1 && Number.isFinite(r.at));
  // ETH has no row at TOP-5h: the 4h changes ending at TOP-5h and at TOP-1h (which starts there) can't be measured
  const eth = m.points.find((p) => p.coin === "ETH").replay.map((r) => r.at);
  assert.equal(eth.length, 22);
  assert.ok(!eth.includes(TOP - 5 * H) && !eth.includes(TOP - H), "the skipped hours are absent, not stamped");
  assert.ok(eth.every((t, i) => i === 0 || (t > eth[i - 1] && (t - eth[i - 1]) % H === 0)), "every stamp is a real hour bucket, in order");
  // a short history gives fewer than 24 ("up to"), never a padded series
  assert.equal(m.points.find((p) => p.coin === "SOL").replay.length, 4);
  // replay on another window
  const w = flowMap({ table, regime: null, hists: { BTC: long(60), ETH: long(60), SOL: long(60) }, now: NOW, window: "24h", replay: true });
  assert.equal(w.window, "24h");
  assert.equal(w.points[0].replay.length, 24);
});

// ── OKX's open interest beside ours, in coins (borst 2027-01-01) ─────────────────────────────────────────────────────
// OKX's `t` is its bar's OPEN: the reading known at 14:00 is the row stamped 13:00.
const okxRows = (coin, hours = 30, end = TOP) => Array.from({ length: hours }, (_, i) => { const k = hours - 1 - i; return { t: end - (k + 1) * H, coin: coin(k), usd: 5e6 + k }; });

test("OKX's change is its COINS over the same window, each row placed at the hour it was known", () => {
  const rows = okxRows((k) => 1000 - 10 * k);
  assert.equal(okxLine(rows, TOP, 4), "Open interest on OKX +4.17% · both in coins", "1000 / 960");
  assert.equal(okxLine(rows, TOP, 1), "Open interest on OKX +1.01% · both in coins");
  assert.equal(okxLine(rows, TOP, 24), "Open interest on OKX +31.58% · both in coins");
  // the price doubles and nobody opens anything: dollars double, coins don't move
  assert.equal(okxLine(okxRows(() => 500).map((r, i) => ({ ...r, usd: 500 * (100 + i * 50) })), TOP, 4), "Open interest on OKX 0.00% · both in coins");
  // joined on `t` itself it would read an hour that hasn't closed
  assert.equal(okxLine([...rows, { t: TOP, coin: 9999, usd: 1 }], TOP, 4), okxLine(rows, TOP, 4));
  assert.equal(okxLine(rows.map((r) => ({ ...r, late: true })), TOP, 4), okxLine(rows, TOP, 4), "a row recorded late still describes its hour");
});

test("OKX before its :11 run is an hour behind, and the line says which hours it covers; anything older or missing is said, never 0", () => {
  const rows = okxRows((k) => 1000 - 10 * k);
  assert.equal(okxLine(rows.slice(0, -1), TOP, 4), "Open interest on OKX +4.21% · 4h to 13:00 UTC · both in coins");
  assert.equal(okxLine(rows.slice(0, -3), TOP, 4), "Open interest on OKX: no recent reading");
  assert.equal(okxLine(rows.filter((r) => r.t !== TOP - 5 * H), TOP, 4), "Open interest on OKX: no reading 4h earlier");
  assert.equal(okxLine(null, TOP, 4), "Open interest on OKX: unread");
  assert.equal(okxLine(undefined, TOP, 4), "Open interest on OKX: not recorded");
  assert.equal(okxLine([], TOP, 4), "Open interest on OKX: no recent reading");
  assert.equal(okxLine(okxRows(() => 0), TOP, 4), "Open interest on OKX: no recent reading", "0 coins is an unread hour, never −100%");
});

test("OKX moves no dot: same points, quadrants, axes and groups with it or without it, on every window; its words stay a description", () => {
  const input = { table: { rows: [row("BTC"), row("XAU")], unread: [] }, regime: null, hists: { BTC: series((k) => 100 - k, (k) => 1000 - 5 * k, 30), XAU: series((k) => 100 + k, (k) => 900 + k, 30) }, now: NOW };
  for (const window of ["1h", "4h", "24h"]) for (const replay of [false, true]) {
    const without = flowMap({ ...input, window, replay });
    const withOkx = flowMap({ ...input, window, replay, okx: { BTC: okxRows((k) => 1000 + 50 * k) } });
    assert.match(withOkx.points[0].okx, /^Open interest on OKX −/, "OKX can go the other way, and is just printed");
    assert.ok(withOkx.points[0].detail.includes(withOkx.points[0].okx), "the hover line and the screen reader say it too");
    assert.equal(withOkx.points.find((p) => p.coin === "XAU").okx, "Open interest on OKX: not recorded");
    const strip = (m) => ({ ...m, legend: m.legend.filter((l) => l !== OKX_LEGEND), points: m.points.map(({ okx, detail, ...p }) => p) });
    assert.deepEqual(strip(withOkx), strip(without));
    assert.doesNotMatch(JSON.stringify(withOkx), /\b(bullish|bearish|buy|sell|weak|strong|strength|confirms?|agree|disagree|continu\w*|expect\w*|likely)\b/i);
  }
});

test("our own open interest is in coins too: the brain stores Orderly's count as sent, and dollars only exist once it is multiplied by the price", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(read("../../workers/nexus-agent-brain/index.js"), /price: parseFloat\(d\.mark_price\), oi: parseFloat\(d\.open_interest\) \|\| 0,/);
  assert.match(read("./marketTable.mjs"), /oiUsd = \(n\(r\.open_interest\) \?\? 0\) \* mark/);
});
