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

test("a coin listed only under a venue name is a row too: short name, own symbol, same floor; the plain market wins its coin", () => {
  const V = (coin, tail, o) => ({ ...fut(coin, o), symbol: `PERP_${coin}_USDC_${tail}` });
  const futures = [...FUT, V("SAMSUNG", "mythos", { oi: 1800 }), V("KORU", "mythos", { oi: 400 }), V("TINY", "mythos", { oi: 1 }), V("BTC", "mythos", { oi: 9000 }), V("TWO", "a", { oi: 9000 }), V("TWO", "b", { oi: 9000 })];
  const t = marketTable({ futures, ...SOURCES, periods: { ...PERIODS, PERP_KORU_USDC_mythos: 4 }, now: NOW });
  assert.deepEqual(t.rows.map((r) => r.coin), ["BTC", "RAY", "XAU"], "the Runs board and the Flow map read `rows`: unchanged");
  assert.ok(t.rows.every((r) => !("symbol" in r)));
  assert.deepEqual(t.venue.map((r) => [r.coin, r.symbol]), [["SAMSUNG", "PERP_SAMSUNG_USDC_mythos"], ["KORU", "PERP_KORU_USDC_mythos"]]);
  assert.deepEqual([t.venue[1].funding8hPct, t.venue[1].fundingPeriodH, t.venue[0].funding8hPct], [0.02, 4, null], "its own period; unknown = unread");
  assert.deepEqual([t.others.map((r) => r.coin), t.leftOut], [["DUST", "TINY"], 2], "small ones of both kinds are counted, and can be pinned");
  const v = yourCoinsFirst(t, ["KORU"], "coin", "asc");
  assert.deepEqual([v.pinned.map((r) => r.coin), v.rest.map((r) => r.coin), v.missing], [["KORU"], ["BTC", "RAY", "SAMSUNG", "XAU"], []], "one list");
  assert.deepEqual(yourCoinsFirst({ rows: t.rows }, []).rest.length, 3, "a copy saved before this has no `venue`");
});

test("OI vs volume is marked only on a market that trades", () => {
  const t = marketTable({ futures: [fut("A", { oi: 1000, vol: 50_000 }), fut("B", { oi: 2000, vol: 120_000 })], ...SOURCES, now: NOW });
  const a = t.rows.find((r) => r.coin === "A"), b = t.rows.find((r) => r.coin === "B");
  assert.equal(a.oiVol, 2);
  assert.equal(a.oiVolPast, false);
  assert.equal(b.oiVolPast, true);
});

test("OI/Vol enforces a $25K 24h volume floor for both display and asc/desc sorting (raw server ratios included)", () => {
  // marketTable computation: exact boundary $24,999 vs $25,000 + thin markets like MU/KORU/XAU/SPX500
  const built = marketTable({
    futures: [
      fut("MU", { mark: 100, oi: 840, vol: 646 }),         // OI $84k, vol $646 (< $25K)
      fut("KORU", { mark: 100, oi: 411, vol: 594 }),       // OI $41.1k, vol $594 (< $25K)
      fut("XAU", { mark: 100, oi: 630, vol: 1_000 }),      // OI $63k, vol $1k (< $25K)
      fut("SPX500", { mark: 100, oi: 3270, vol: 10_000 }), // OI $327k, vol $10k (< $25K)
      fut("EDGE", { mark: 100, oi: 500, vol: 24_999 }),    // just below $25K floor
      fut("FLOOR", { mark: 100, oi: 500, vol: 25_000 }),   // at $25K floor -> 2.0×
      fut("LIQ", { mark: 100, oi: 1200, vol: 100_000 }),   // liquid -> 1.2×
    ],
    ...SOURCES,
    now: NOW,
  }).rows;
  const byCoin = new Map(built.map((r) => [r.coin, r]));
  for (const c of ["MU", "KORU", "XAU", "SPX500", "EDGE"]) {
    assert.equal(byCoin.get(c).oiVol, null, `${c} built oiVol null`);
    assert.equal(oiVolCell(byCoin.get(c)), "—", `${c} cell renders —`);
    assert.equal(sortValue(byCoin.get(c), "oiVol"), null, `${c} sortValue null`);
  }
  assert.equal(oiVolCell(byCoin.get("FLOOR")), "2.0×");
  assert.equal(oiVolCell(byCoin.get("LIQ")), "1.2×");

  // Also defend against pre-served raw oiVol ratios from an older worker response
  const rawServed = [
    { coin: "MU", oiUsd: 84_000, volUsd: 646, oiVol: 130.2 },
    { coin: "KORU", oiUsd: 41_100, volUsd: 594, oiVol: 69.2 },
    { coin: "XAU", oiUsd: 63_000, volUsd: 1_000, oiVol: 63.0 },
    { coin: "SPX500", oiUsd: 327_000, volUsd: 10_000, oiVol: 32.7 },
    { coin: "NOVOL", oiUsd: 90_000, volUsd: null, oiVol: 15.0 },
    { coin: "FLOOR", oiUsd: 50_000, volUsd: 25_000, oiVol: 2.0 },
    { coin: "LIQ", oiUsd: 120_000, volUsd: 100_000, oiVol: 1.2 },
  ];
  for (const thin of ["MU", "KORU", "XAU", "SPX500", "NOVOL"]) {
    const r = rawServed.find((x) => x.coin === thin);
    assert.equal(oiVolCell(r), "—", `${thin} raw server row renders —`);
    assert.equal(sortValue(r, "oiVol"), null, `${thin} raw server row sorts as null`);
  }
  // Descending: liquid rows highest first, thin "—" rows at the bottom (tie-broken by OI desc)
  assert.deepEqual(
    sortTable(rawServed, "oiVol", "desc").map((r) => r.coin),
    ["FLOOR", "LIQ", "SPX500", "NOVOL", "MU", "XAU", "KORU"],
  );
  // Ascending: liquid rows lowest first, thin "—" rows STILL at the bottom (never on top)
  assert.deepEqual(
    sortTable(rawServed, "oiVol", "asc").map((r) => r.coin),
    ["LIQ", "FLOOR", "SPX500", "NOVOL", "MU", "XAU", "KORU"],
  );
});

test("a failed source = its column unread (null) and named, never 0", () => {
  const t = marketTable({ futures: FUT, now: NOW });
  assert.deepEqual(t.unread, ["funding", "venues", "smart", "forecasts", "news", "reads"]);
  const btc = t.rows[0];
  for (const k of ["gap", "smart", "forecast", "news", "reads"]) assert.equal(btc[k], null, k);
  assert.equal(newsCell(btc), "unread");
  assert.equal(readsCell(btc), "unread");
  assert.deepEqual(marketTable({ futures: null }), { rows: [], venue: [], others: [], leftOut: 0, unread: ["markets"] });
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
  // the sheet and the table never move the baseline: no markSeen / writeWatch in either
  const ui = readFileSync(new URL("../pages/lab/CoinSheet.tsx", import.meta.url), "utf8");
  assert.match(ui, /sinceLook\(/);
  assert.doesNotMatch(ui + readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8"), /markSeen|writeWatch/);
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

test("the lean point and the funding word", async () => {
  const m = await import("./marketTable.mjs");
  assert.deepEqual(m.leanPoint({ long: 3, short: 11, side: "SHORT" }), { pos: 0.214, side: "SHORT" });
  assert.deepEqual(m.leanPoint({ long: 2, short: 2, side: "NONE" }), { pos: 0.5, side: "NONE" });
  assert.equal(m.leanPoint({ long: 0, short: 0 }), null);
  assert.equal(m.leanPoint(null), null);
  assert.equal(m.fundingWord({ fundingPast: "LONGS" }), "stretched long");
  assert.equal(m.fundingWord({ fundingPast: "SHORTS" }), "stretched short");
  assert.equal(m.fundingWord({ fundingPast: null }), null, "only past the stated line");
  assert.ok(m.TABLE_INTRO.startsWith("One row per coin"));
});

test("the table's marks claim nothing; the wallets' split bar wears its sides (2026-12-28)", () => {
  const ui = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /Crowded Short|Spot-Led|Crowded Long/, "no ungraded verdict words");
  assert.match(ui, /<SplitMark /);
  const marks = readFileSync(new URL("../pages/lab/marketMarks.tsx", import.meta.url), "utf8");
  assert.match(marks, /function SplitMark/);
  assert.match(marks, /\$\{1 - p\.pos\} 0 0`, background: sideColor\("SHORT"\)[\s\S]*\$\{p\.pos\} 0 0`, background: sideColor\("LONG"\)/, "short on the left as the counts read, long on the right");
  assert.match(ui, /\{TABLE_INTRO\}/, "the intro lives in the columns drawer");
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

test("a market on /markets finds its row by Orderly's own symbol; a venue's second copy of a coin finds none", async () => {
  const { priceCell } = await import("./marketTable.mjs"), { rowForSymbol } = await import("./marketRows.mjs");
  const table = { rows: [{ coin: "TRUMP" }], venue: [{ coin: "SAMSUNG", symbol: "PERP_SAMSUNG_USDC_mythos" }], others: [{ coin: "TINY" }] };
  assert.equal(rowForSymbol(table, "PERP_TRUMP_USDC").coin, "TRUMP");
  assert.equal(rowForSymbol(table, "PERP_SAMSUNG_USDC_mythos").coin, "SAMSUNG");
  assert.equal(rowForSymbol(table, "PERP_TINY_USDC").coin, "TINY", "a small market opens too");
  assert.equal(rowForSymbol(table, "PERP_TRUMP_USDC_mythos"), null, "never the plain coin's numbers for another market");
  assert.equal(rowForSymbol(table, "PERP_SAMSUNG_USDC"), null);
  assert.equal(rowForSymbol(null, "PERP_TRUMP_USDC"), null, "table unread");
  assert.deepEqual([64321.4, 12.345, 0.012345].map(priceCell), ["64,321", "12.35", "0.0123"]);
});
