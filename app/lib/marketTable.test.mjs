// The market table (app/lib/marketTable.mjs). Run: node --test app/lib/marketTable.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  yourCoinsFirst, marketTable, sortTable, sortValue, nextSort, smartLean, TABLE_COLUMNS, TABLE_MIN_OI_USD, TABLE_MAX, DEFAULT_SORT,
  fundingCell, fundingEvery, oiVolCell, volCell, gapCell, smartCell, forecastCell, newsCell, readsCell, usdShort,
} from "./marketTable.mjs";

const NOW = Date.parse("2026-11-20T18:00:00Z");
const fut = (coin, { mark = 100, oi = 10_000, vol = 2_000_000, open = 100, f = 0.0001 } = {}) =>
  ({ symbol: `PERP_${coin}_USDC`, mark_price: mark, open_interest: oi, "24h_amount": vol, "24h_open": open, last_funding_rate: f });
const FUT = [
  fut("BTC", { mark: 60_000, oi: 250, vol: 14_000_000, open: 64_000, f: 0.0001 }),   // OI $15M
  fut("RAY", { mark: 1.28, oi: 115_000, vol: 150_000, open: 1.38, f: -0.000624 }),   // OI $147k, shorts pay past the line
  fut("XAU", { mark: 3530, oi: 25, vol: 50_000, open: 3680, f: 0.0001126 }),         // OI $88k
  fut("DUST", { mark: 1, oi: 1000, vol: 500 }),                                       // OI $1k: left out
  { symbol: "SPOT_X_USDC", mark_price: 1 },
];
const PERIODS = { PERP_BTC_USDC: 8, PERP_RAY_USDC: 8, PERP_XAU_USDC: 8, PERP_DUST_USDC: 8, PERP_A_USDC: 8, PERP_B_USDC: 8 };
const SOURCES = {
  periods: PERIODS,
  venues: { rows: [{ coin: "BTC", gap: 12.4 }, { coin: "RAY", gap: -40 }] },
  smart: { consensus: { BTC: { long: 1, short: 12 }, RAY: { long: 1, short: 1 } } },
  forecasts: { markets: [{ coin: "BTC", divergence: true }, { coin: "BTC", divergence: false }] },
  news: { items: [{ coins: ["BTC", "NAS100"], publishedAt: NOW - 3600_000 }, { coins: ["BTC"], publishedAt: null, firstSeenAt: NOW - 600_000 }, { coins: ["BTC"], publishedAt: NOW - 2 * 86400_000 }] },
  paperRuns: { spot_absorb: { open: { coin: "SOL", side: "SHORT" } }, oi_div_reversal_4h: { open: { coin: "BTC", side: "LONG" } }, x: { open: null } },
};

test("one row per perp over the OI floor, biggest first; the thin and the non-perp are left out and counted", () => {
  const t = marketTable({ futures: FUT, ...SOURCES, now: NOW });
  assert.deepEqual(t.rows.map((r) => r.coin), ["BTC", "RAY", "XAU"]);
  assert.equal(t.leftOut, 1);
  assert.deepEqual(t.others.map((r) => r.coin), ["DUST"], "the thin ones are kept for pins, not shown");
  assert.deepEqual(t.unread, []);
  assert.ok(TABLE_MIN_OI_USD === 30_000 && TABLE_MAX === 40);
});

test("each input in its own column, with the stated lines marked", () => {
  const [btc, ray] = marketTable({ futures: FUT, ...SOURCES, now: NOW }).rows;
  assert.equal(btc.change24hPct, -6.25);
  assert.equal(btc.funding8hPct, 0.01);
  assert.equal(btc.fundingPast, null);
  assert.equal(ray.fundingPast, "SHORTS");
  assert.equal(btc.oiVol, 1.07);
  assert.equal(ray.oiVol, 0.98);
  assert.equal(btc.gap, 12.4);
  assert.deepEqual(btc.smart, { long: 1, short: 12, side: "SHORT" });
  assert.deepEqual(ray.smart, { long: 1, short: 1, side: "NONE" });
  assert.deepEqual(btc.forecast, { divergent: 1, total: 2 });
  assert.equal(ray.forecast, null);
  assert.equal(btc.news, 2, "a story older than a day doesn't count; an undated one counts by when it was first seen");
  assert.equal(ray.news, 0);
  assert.deepEqual(btc.reads, [{ axis: "oi_div_reversal_4h", side: "LONG" }]);
});

test("OI vs volume is marked only on a market that trades", () => {
  const t = marketTable({ futures: [fut("A", { oi: 1000, vol: 50_000 }), fut("B", { oi: 2000, vol: 120_000 })], ...SOURCES, now: NOW });
  const a = t.rows.find((r) => r.coin === "A"), b = t.rows.find((r) => r.coin === "B");
  assert.equal(a.oiVol, 2);
  assert.equal(a.oiVolPast, false);
  assert.equal(b.oiVolPast, true);
});

test("a failed source = its column unread (null) and named, never 0", () => {
  const t = marketTable({ futures: FUT, now: NOW });
  assert.deepEqual(t.unread, ["funding", "venues", "smart", "forecasts", "news", "reads"]);
  const btc = t.rows[0];
  for (const k of ["gap", "smart", "forecast", "news", "reads"]) assert.equal(btc[k], null, k);
  assert.equal(newsCell(btc), "unread");
  assert.equal(readsCell(btc), "unread");
  assert.deepEqual(marketTable({ futures: null }), { rows: [], others: [], leftOut: 0, unread: ["markets"] });
});

test("the 2× smart rule", () => {
  assert.equal(smartLean({ long: 1, short: 2 }).side, "SHORT");
  assert.equal(smartLean({ long: 3, short: 5 }).side, "NONE");
  assert.equal(smartLean({ long: 0, short: 1 }).side, "NONE");
  assert.equal(smartLean(null), null);
});

test("sorting: by size either way for funding; 24h vol in dollars; nulls last both ways; ties by OI", () => {
  const rows = marketTable({ futures: FUT, ...SOURCES, now: NOW }).rows;
  assert.deepEqual(sortTable(rows, "funding", "desc").map((r) => r.coin), ["RAY", "XAU", "BTC"]);
  const vol = [...rows].map((r) => (r.coin === "XAU" ? { ...r, volUsd: null } : r));
  const byVol = sortTable(vol, "vol", "desc").map((r) => r.coin);
  assert.equal(byVol[2], "XAU", "an unread volume sorts last");
  assert.deepEqual(sortTable(vol, "vol", "asc").map((r) => r.coin), [byVol[1], byVol[0], "XAU"]);
  assert.deepEqual(sortTable(rows, "coin", "asc").map((r) => r.coin), ["BTC", "RAY", "XAU"]);
  assert.deepEqual(sortTable(rows).map((r) => r.coin), ["BTC", "RAY", "XAU"]);
  assert.deepEqual(DEFAULT_SORT, { col: "reads", dir: "desc" }, "engine-first by default (borst 2026-11-29)");
  assert.equal(sortValue(rows[0], "nope"), null);
});

test("header taps: a new column biggest first (coin A→Z), the same column flips", () => {
  assert.deepEqual(nextSort({ col: "oi", dir: "desc" }, "funding"), { col: "funding", dir: "desc" });
  assert.deepEqual(nextSort({ col: "funding", dir: "desc" }, "funding"), { col: "funding", dir: "asc" });
  assert.deepEqual(nextSort({ col: "oi", dir: "desc" }, "coin"), { col: "coin", dir: "asc" });
});

test("cells in words", () => {
  const [btc, ray] = marketTable({ futures: FUT, ...SOURCES, now: NOW }).rows;
  assert.equal(fundingCell(ray), "−0.0624%");
  assert.equal(fundingCell(btc), "+0.0100%");
  assert.equal(oiVolCell(btc), "1.1×");
  assert.equal(gapCell(ray), "−40 pts", "the coin panel's raw line keeps it");
  assert.equal(volCell(btc), usdShort(btc.volUsd));
  assert.equal(volCell({ volUsd: null }), "—", "unread is never $0");
  assert.equal(smartCell(btc), "12S · 1L");
  assert.equal(forecastCell(btc), "1 of 2");
  assert.equal(forecastCell(ray), "—");
  assert.equal(newsCell(ray), "—");
  assert.equal(usdShort(14_611_816), "$14.6M");
});

test("no combined score: no column sums others, and no copy ranks a coin", () => {
  assert.deepEqual(TABLE_COLUMNS.map((c) => c.id), ["coin", "funding", "oiVol", "vol", "smart", "forecast", "news", "reads", "oi"]);
  const src = readFileSync(new URL("./marketTable.mjs", import.meta.url), "utf8") + readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\bscore\s*[:=(]|conviction|top pick|signal strength|best (coin|trade)/i);
});

test("your coins first: watched coins stay on top whatever the sort; the rest sort normally underneath", () => {
  const t = marketTable({ futures: FUT, ...SOURCES, now: NOW });
  // by OI: BTC, RAY, XAU. Watching XAU keeps it on top.
  let v = yourCoinsFirst(t, ["xau"]);
  assert.deepEqual(v.pinned.map((r) => r.coin), ["XAU"]);
  assert.deepEqual(v.rest.map((r) => r.coin), ["BTC", "RAY"]);
  assert.equal(v.pinned[0].pinned, true);
  // re-sorted by funding (size): RAY leads the rest, the pins still lead the table, sorted among themselves
  v = yourCoinsFirst(t, ["BTC", "XAU"], "funding", "desc");
  assert.deepEqual(v.pinned.map((r) => r.coin), ["XAU", "BTC"]);
  assert.deepEqual(v.rest.map((r) => r.coin), ["RAY"]);
  // a watched thin market still pins (marked thin); a coin Orderly doesn't list is named, not invented
  v = yourCoinsFirst(t, ["DUST", "NOPE", "$BTC"]);
  assert.deepEqual(v.pinned.map((r) => [r.coin, !!r.thin]), [["BTC", false], ["DUST", true]]);
  assert.deepEqual(v.missing, ["NOPE"]);
  // nothing watched = the table as it was
  v = yourCoinsFirst(t, []);
  assert.deepEqual(v.pinned, []);
  assert.deepEqual(v.rest.map((r) => r.coin), ["BTC", "RAY", "XAU"]);
});

test("the table reads the device watchlist (no new data, no new source)", () => {
  const ui = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.match(ui, /readWatch\(\)/);
  assert.match(ui, /WATCH_EVENT/);
  assert.match(ui, /yourCoinsFirst\(/);
});

test("activity dots: YOUR open call and YOUR open position, watched coins only, nothing guessed", async () => {
  const { yourMarks, openCallCoins } = await import("./marketTable.mjs");
  const openCalls = openCallCoins({ calls: [{ symbol: "PERP_BTC_USDC" }, { symbol: "SOL" }] });
  assert.deepEqual([...openCalls], ["BTC", "SOL"]);
  const positions = [{ symbol: "PERP_XAU_USDC", position_qty: -0.5 }, { symbol: "PERP_ETH_USDC", position_qty: 0 }, { symbol: "PERP_SOL_USDC", position_qty: 3 }];
  assert.deepEqual(yourMarks(["BTC", "XAU", "ETH", "$SOL"], { openCalls, positions }), {
    BTC: { call: true, position: false }, XAU: { call: false, position: true }, SOL: { call: true, position: true },
  });
  assert.deepEqual(yourMarks(["DOGE"], { openCalls, positions }), {}, "a coin you don't watch gets no dot, even with a call");
  assert.deepEqual(yourMarks(["BTC"], {}), {}, "no wallet / unread = no dots");
  assert.equal(openCallCoins(null), null);
  assert.equal(openCallCoins({ error: "x" }), null);
});

test("moved since you last looked: the Watching panel's baseline to the table's price, read only", async () => {
  const { sinceLook, sinceLookCell } = await import("./marketTable.mjs");
  const s = sinceLook({ price: 102.5 }, { price: 100, at: NOW - 3 * 3600_000, snap: {} });
  assert.deepEqual(s, { pct: 2.5, at: NOW - 3 * 3600_000 });
  assert.deepEqual(sinceLookCell(s, NOW), { move: "+2.50%", ago: "3h ago", dir: 1 });
  assert.deepEqual(sinceLookCell(sinceLook({ price: 80 }, { price: 100, at: NOW - 30 * 60_000 }), NOW), { move: "−20.0%", ago: "30m ago", dir: -1 });
  assert.equal(sinceLook({ price: 100 }, undefined), null, "never looked = no number, not 0");
  assert.equal(sinceLook({ price: 100 }, { price: null, at: NOW }), null);
  assert.equal(sinceLookCell(null, NOW), null);
  // the table never moves the baseline: no markSeen / writeWatch in it
  const ui = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.match(ui, /sinceLook\(/);
  assert.doesNotMatch(ui, /markSeen|writeWatch/);
});

test("tabs over the table: one column + OI, sorted by it, full table under All (visual pass 2026-11-26)", async () => {
  const { TABLE_TABS, tabColumns, TABLE_COLUMNS } = await import("./marketTable.mjs");
  const { INTEL_LENSES } = await import("./intelLenses.mjs");
  assert.deepEqual(TABLE_TABS.map((t) => t.label), ["All columns", "Crowd fee", "24h vol", "How crowded", "Top wallets"], "plain words (2026-12-03)");
  assert.deepEqual(TABLE_TABS.map((t) => t.id), ["all", "funding", "volume", "positioning", "smart"]);
  assert.deepEqual(tabColumns("all"), TABLE_COLUMNS.map((c) => c.id), "All = the full table, unchanged");
  assert.deepEqual(tabColumns("funding"), ["coin", "funding", "oi"]);
  assert.deepEqual(tabColumns("volume"), ["coin", "vol", "oi"]);
  assert.deepEqual(tabColumns("smart"), ["coin", "smart", "oi"]);
  for (const t of TABLE_TABS) if (t.board) assert.ok(INTEL_LENSES.some((l) => l.id === t.board), `${t.id}: its full board exists`);
  const ui = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  // The pills left the screen (borst 2026-12-06): the table shows every column, one view; the rules above stay.
  assert.doesNotMatch(ui, /TABLE_TABS\.map/, "no column pills");
  assert.match(ui, /const tab = "all"/);
  assert.match(ui, /TABLE_COLUMNS\.filter\(\(c\) => shows\(c\.id\)\)/, "headers follow the tab");
  for (const id of ["funding", "oiVol", "vol", "smart", "forecast", "news", "reads", "oi"]) assert.match(ui, new RegExp(`shows\\("${id}"\\)`), `${id} cell follows the tab`);
  assert.match(ui, /rowBadges\(r\)/, "Prediction bets + News ride the row as tags (2026-12-04)");
  assert.match(ui, /const cols = tableColumns\(tab\)/);
  assert.doesNotMatch(ui, /colSpan=\{TABLE_COLUMNS\.length\}/);
});

// borst 2026-11-29 ("engine-first markets table: keep every market"): reads holding a paper trade rise first, most reads
// first, the rest by open interest; nothing hidden by default; "Paper open (N)" is the strict view.
test("engine-first: paper-open coins on top, every other market after by OI", async () => {
  const { paperOpenRows } = await import("./marketTable.mjs");
  const row = (coin, oiUsd, reads) => ({ coin, oiUsd, reads });
  const rows = [row("BTC", 900, []), row("ETH", 800, [{ axis: "a" }]), row("ARB", 50, [{ axis: "b" }, { axis: "c" }]), row("SPX500", 700, []), row("XAU", 600, [])];
  assert.deepEqual(sortTable(rows).map((r) => r.coin), ["ARB", "ETH", "BTC", "SPX500", "XAU"], "most reads first, then OI; nothing dropped");
  assert.equal(sortTable(rows).length, rows.length);
  assert.deepEqual(paperOpenRows(rows).map((r) => r.coin), ["ETH", "ARB"]);
  const pinned = yourCoinsFirst({ rows }, ["BTC"]);
  assert.deepEqual(pinned.pinned.map((r) => r.coin), ["BTC"], "a watched coin stays pinned above the engine coins");
  assert.deepEqual(pinned.rest.map((r) => r.coin), ["ARB", "ETH", "SPX500", "XAU"]);
  // The chip left the raw table with its column pills (borst 2026-12-06): the Hero Table is the home for open runs.
  const ui = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /Paper open \(/);
});

// The phone layout (borst 2026-12-04): #502's overflowWrap "anywhere" on the coin cell let the column collapse to ~32px and
// broke every word in it ("HYP" / "E", a vertical "Call"). No layout harness exists, so the three rules are pinned in source.
test("market table phone fit: coin cell breaks between words only, holds 76px, Call one line, phone = cards, desktop floor 760", () => {
  const src = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /overflowWrap:\s*tight\s*\?\s*"anywhere"/, "the coin cell must not break mid-word");
  assert.match(src, /width: tight \? 76 : undefined, minWidth: tight \? 76 : undefined/, "the coin column needs a real floor");
  assert.match(src, />Call<\/button>/);
  const call = src.slice(src.lastIndexOf("<button", src.indexOf(">Call</button>")), src.indexOf(">Call</button>"));
  assert.match(call, /whiteSpace: "nowrap"/, "Call must never wrap");
  // A phone renders tight 2-line cards (PR #691), so the table and its old 560px phone floor only draw off the phone.
  assert.match(src, /isMobile \? \(/, "a phone draws the cards");
  assert.match(src, /minWidth: tab === "all" \? \(tight \? undefined : 760\) : undefined/, "desktop floor 760, no phone floor");
});

test("the table, level two (2026-12-04): inline tags, the lean point, the range point, the funding word", async () => {
  const m = await import("./marketTable.mjs");
  assert.deepEqual(m.tableColumns("all"), ["coin", "funding", "oiVol", "vol", "smart", "reads", "oi"], "Prediction bets and News leave the column row");
  assert.deepEqual(m.tableColumns("funding"), ["coin", "funding", "oi"]);
  assert.deepEqual(m.rowBadges({ coin: "BTC", forecast: { divergent: 3, total: 20 }, news: 26 }).map((b) => b.text), ["bets 3 of 20", "26 news"]);
  assert.deepEqual(m.rowBadges({ coin: "X", forecast: { divergent: 0, total: 7 }, news: 0 }), [], "zero = no tag");
  assert.deepEqual(m.rowBadges({ coin: "X", forecast: null, news: null }), [], "unread = no tag (the footer names it)");
  assert.deepEqual(m.leanPoint({ long: 3, short: 11, side: "SHORT" }), { pos: 0.214, side: "SHORT" });
  assert.deepEqual(m.leanPoint({ long: 2, short: 2, side: "NONE" }), { pos: 0.5, side: "NONE" });
  assert.equal(m.leanPoint({ long: 0, short: 0 }), null);
  assert.equal(m.leanPoint(null), null);
  assert.deepEqual(m.rangePoint({ mark_price: 75, "24h_low": 50, "24h_high": 100 }), { pos: 0.5, low: 50, high: 100 });
  assert.equal(m.rangePoint({ mark_price: 120, "24h_low": 50, "24h_high": 100 }).pos, 1, "clamped");
  assert.equal(m.rangePoint({ mark_price: 1, "24h_low": 1, "24h_high": 1 }), null, "no range, no point");
  assert.equal(m.rangePoint(undefined), null);
  assert.equal(m.fundingWord({ fundingPast: "LONGS" }), "stretched long");
  assert.equal(m.fundingWord({ fundingPast: "SHORTS" }), "stretched short");
  assert.equal(m.fundingWord({ fundingPast: null }), null, "only past the stated line");
  assert.ok(m.TABLE_INTRO.startsWith("One row per coin"));
});

test("the table's marks stay ink and claim nothing (2026-12-04)", () => {
  const ui = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /Crowded Short|Spot-Led|Crowded Long/, "no ungraded verdict words");
  assert.match(ui, /<LeanMark /);
  assert.match(ui, /<RangeMark /);
  const marks = readFileSync(new URL("../pages/lab/marketMarks.tsx", import.meta.url), "utf8");
  assert.match(marks, /function LeanMark/);
  assert.doesNotMatch(marks, /C\.pos|C\.neg/, "the lean is ink, never green/red");
  assert.match(ui, /\{TABLE_INTRO\}/, "the intro lives in the columns drawer");
});

// The phone's column headers (borst 2026-12-11): sideways scroll must settle with a header just right of the sticky Coin
// column, not half under it. Source-pinned (no layout harness).
test("market table phone: columns snap clear of the sticky Coin column, headers hold a floor", () => {
  const src = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.match(src, /scrollPaddingLeft: tight && coinW > 0 \? coinW : undefined/, "scroll-padding = the measured Coin width");
  assert.match(src, /scrollSnapType: tight \? "x proximity" : undefined/);
  assert.match(src, /minWidth: tight && col !== "coin" \? 72 : undefined, scrollSnapAlign: tight && col !== "coin" \? "start" : undefined/);
  assert.match(src, /width: tight \? 76 : undefined, minWidth: tight \? 76 : undefined/, "the Coin column floor is untouched");
});

test("each market's fee is scaled by its own funding period; an unknown period is unread, never 8h", () => {
  const futures = [fut("S", { f: -0.0002, oi: 9000 }), fut("ONEH", { f: 0.00002, oi: 8000 }), fut("TWOH", { f: 0.0001, oi: 7000 }), fut("BTC", { f: 0.0001, oi: 6000 }), fut("NEWCOIN", { f: 0.0001, oi: 5000 })];
  const periods = { PERP_S_USDC: 4, PERP_ONEH_USDC: 1, PERP_TWOH_USDC: 2, PERP_BTC_USDC: 8 };
  const t = marketTable({ futures, ...SOURCES, periods, now: NOW });
  const by = Object.fromEntries(t.rows.map((r) => [r.coin, r]));
  assert.deepEqual(["S", "ONEH", "TWOH", "BTC", "NEWCOIN"].map((c) => fundingCell(by[c])), ["−0.0400%", "+0.0160%", "+0.0400%", "+0.0100%", "—"]);
  assert.deepEqual(["S", "ONEH", "TWOH", "BTC", "NEWCOIN"].map((c) => fundingEvery(by[c])), ["4h", "1h", "2h", null, null]);
  assert.equal(by.S.fundingPast, "SHORTS", "−0.02% every 4h is −0.04% per 8h: past the −0.03% line it used to sit inside");
  assert.deepEqual(t.unread, []);
  const blind = marketTable({ futures, ...SOURCES, periods: null, now: NOW });
  assert.deepEqual(blind.unread, ["funding"]);
  assert.ok(blind.rows.every((r) => r.funding8hPct === null && r.fundingPast === null));
});
