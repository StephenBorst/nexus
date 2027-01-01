// Every market's filter chips and sort pill. Run: node --test app/lib/marketFilters.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MARKET_FILTERS, MARKET_SORTS, filterView, filterCounts, filterEmpty, parseChip, parseSort } from "./marketFilters.mjs";
import { nextSort, sortTable, sortValue, yourCoinsFirst, DEFAULT_SORT } from "./marketTable.mjs";
import { HIGH_FEE_PCT_YR, feeRow } from "./crowdBoard.mjs";

const row = (coin, o = {}) => ({ coin, oiUsd: 1000, reads: [], smart: null, oiVolPast: false, funding8hPct: 0.01, news: 0, change24hPct: 0, ...o });
const TABLE = {
  rows: [
    row("BTC", { oiUsd: 900, smart: { long: 2, short: 11, side: "SHORT" }, news: 9, change24hPct: -1 }),
    row("ETH", { oiUsd: 800, smart: { long: 3, short: 3, side: "NONE" }, funding8hPct: -0.02, change24hPct: 4 }),
    row("ARB", { oiUsd: 700, smart: { long: 4, short: 1, side: "LONG" }, oiVolPast: true, change24hPct: 2 }),
    row("NEW", { oiUsd: 600, funding8hPct: null, change24hPct: null }),
  ],
  others: [row("TINY", { oiUsd: 5, smart: { long: 5, short: 0, side: "LONG" } })],
};
const coins = (v) => [...v.pinned, ...v.rest].map((r) => r.coin);
const view = (watched = [], col, dir) => yourCoinsFirst(TABLE, watched, col, dir);

test("the chips, in borst's order; each keeps the rows its one fact is true of, in the table's order", () => {
  assert.deepEqual(MARKET_FILTERS.map((f) => f.label), ["All", "Watchlist", "Smart wallets", "High fee", "Divergent", "High OI/Vol"]);
  assert.deepEqual(coins(filterView(view(), "all")), ["BTC", "ETH", "ARB", "NEW"]);
  assert.deepEqual(coins(filterView(view(), "smart")), ["BTC", "ARB"], "a 3 to 3 split is no side");
  assert.deepEqual(coins(filterView(view(), "oiVol")), ["ARB"]);
  assert.deepEqual(coins(filterView(view(), "fee")), ["ETH"], "either way; an unread fee is not a high one");
  assert.deepEqual(coins(filterView(view(), "nope")), ["BTC", "ETH", "ARB", "NEW"]);
});

test("your watchlist: its own chip, small markets included; a starred coin has to pass the other chips too", () => {
  const v = view(["ETH", "TINY", "GONE"]);
  assert.deepEqual(coins(filterView(v, "watch")), ["ETH", "TINY"]);
  assert.deepEqual(coins(filterView(v, "smart")), ["TINY", "BTC", "ARB"], "ETH is starred and has no side: gone; TINY stays on top");
  assert.deepEqual(filterView(v, "smart").missing, ["GONE"], "filtered out is never called unlisted");
  assert.deepEqual(filterCounts(v), { all: 5, watch: 2, smart: 3, oiVol: 1, fee: 1, divergent: 0 });
});

test("Divergent: a high fee paid by one side, the top wallets by the 2x rule on the other", () => {
  const S = (side) => ({ long: side === "LONG" ? 6 : 1, short: side === "LONG" ? 1 : 6, side });
  const rows = [row("AGAINST", { funding8hPct: 0.03, smart: S("SHORT") }), row("WITH", { funding8hPct: -0.03, smart: S("SHORT") }), row("QUIET", { smart: S("SHORT") }), row("SPLIT", { funding8hPct: 0.03, smart: { long: 3, short: 3, side: "NONE" } })];
  const v = yourCoinsFirst({ rows, others: [] }, []);
  assert.deepEqual(coins(filterView(v, "divergent")), ["AGAINST"]);
  assert.deepEqual(filterCounts(v).divergent, 1);
  for (const u of ["smart", "funding"]) { assert.equal(filterCounts(v, [u]).divergent, null, `${u} unread`); assert.match(filterEmpty("divergent", [u]), /didn’t load/); }
});

test("a source that didn't load is said, never counted as 0", () => {
  const n = filterCounts(view(), ["smart", "funding"]);
  assert.deepEqual([n.smart, n.fee, n.divergent, n.oiVol], [null, null, null, 1]);
  for (const f of MARKET_FILTERS.filter((x) => x.id !== "all")) assert.ok(filterEmpty(f.id, []), f.id);
  for (const f of MARKET_FILTERS.filter((x) => x.needs)) { assert.match(filterEmpty(f.id, f.needs), /didn’t load/); assert.doesNotMatch(filterEmpty(f.id, []), /didn’t load/); }
  assert.equal(filterEmpty("all"), null);
});

test("the High fee chip and the rate a year on a row agree at the line and either side of it", () => {
  for (const yr of [-40, -HIGH_FEE_PCT_YR, -11.9, 0, 10.95, 11.99, HIGH_FEE_PCT_YR, 90]) {
    const fee = yr / 1095;
    const crowd = feeRow(row("X", { funding8hPct: fee })).high;
    assert.equal(coins(filterView({ pinned: [], rest: [row("X", { funding8hPct: fee })] }, "fee")).length === 1, crowd, `${yr}%/yr`);
  }
});

test("the sort pill: borst's six plus the opening order and open bets; every one is a real sort key; 24h % puts unread last", () => {
  assert.deepEqual(MARKET_SORTS.map((s) => s.label), ["Paper trades", "24h vol", "OI/Vol", "Top wallets", "Fee", "24h %", "Open bets", "Name"]);
  const full = row("X", { reads: [1], volUsd: 50_000, oiVol: 1, smart: { long: 1, short: 1 } });
  for (const s of MARKET_SORTS) assert.notEqual(sortValue(full, s.id), null, s.id);
  assert.ok(MARKET_SORTS.some((s) => s.id === DEFAULT_SORT.col));
  assert.deepEqual(sortTable(TABLE.rows, "change", "desc").map((r) => r.coin), ["ETH", "ARB", "BTC", "NEW"]);
  assert.deepEqual(sortTable(TABLE.rows, "change", "asc").map((r) => r.coin), ["BTC", "ARB", "ETH", "NEW"]);
  assert.deepEqual(nextSort({ col: "vol", dir: "desc" }, "coin"), { col: "coin", dir: "asc" }, "names start at A");
});

test("on the screen: one row that scrolls sideways with no bar, 44px to tap, the counts hold their width", () => {
  const ui = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.match(ui, /className="nx-chip-rail nx-mkt-tabs"/);
  // compact pills in one toolbar with the sort (borst 2027-01-01): the one that is on is raised, a filter keeping nothing is muted
  assert.match(ui, /className="nx-hit nx-mkt-tab"/);
  assert.doesNotMatch(ui, /nx-pill-(silver|dark)/);
  const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.match(css, /\.nx-mkt-tab \{[^}]*height: 30px;[^}]*border: 1px solid var\(--nx-border\); border-radius: 9999px/);
  assert.match(css, /\.nx-mkt-tab\[aria-pressed="true"\] \{ color: var\(--nx-bright\); background: var\(--nx-raised\)/);
  assert.match(css, /\.nx-mkt-tab\[data-zero\] \{ color: var\(--nx-muted\)/);
  assert.match(ui, /data-zero=\{counts\?\.\[f\.id\] === 0 \? "" : undefined\}/, "0 is muted; unread (—) is not a 0");
  assert.match(ui, /<div className="nx-mkt-bar">[\s\S]*nx-mkt-tabs[\s\S]*<SortPill/, "filters and sort share one row");
  assert.match(ui, /MARKET_FILTERS\.map/);
  assert.match(ui, /aria-pressed=\{chip === f\.id\}/);
  assert.match(ui, /minWidth: "2ch"/, "a count landing late moves nothing");
  assert.match(ui, /<SortPill label="Sort markets" options=\{MARKET_SORTS\}/);
  assert.match(ui, /filterView\(view, chip\)/);
});

test("the last sort is kept on the device, never the chip; anything unknown opens the table as it always did; a link's order wins", () => {
  assert.deepEqual(parseSort('{"col":"vol","dir":"asc"}'), { col: "vol", dir: "asc" });
  for (const bad of [null, "", "{", "[]", '"x"', '{"col":"gone","dir":"asc"}', '{"col":"vol","dir":"up"}']) assert.equal(parseSort(bad), null, String(bad));
  const ui = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.match(ui, /useState<[^>]*>\(\(\) => \(byFee \? \{ \.\.\.FEE_SORT \} : kept\(SORT_KEY, parseSort\) \?\? /, "read before the first draw, so nothing moves");
  assert.equal((ui.match(/localStorage\.setItem/g) || []).length, 1);
  assert.equal((ui.match(/ keep\((SORT|CHIP)_KEY/g) || []).length, 2, "written by a tap on a sort or a chip only");
});

test("the last chip is kept too: read before the first draw, a link wins over it, and a short list holds its height", () => {
  for (const f of MARKET_FILTERS) assert.equal(parseChip(f.id), f.id);
  for (const bad of [null, "", "gone", "ALL"]) assert.equal(parseChip(bad), null);
  const ui = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  assert.match(ui, /useState<string>\(\(\) => \(byFee \|\| params\.get\("play"\) \? null : kept\(CHIP_KEY, parseChip\)\) \?\? "all"\)/);
  assert.match(ui, /minHeight: hold && !unread \? "100vh"/, "two rows where a screen was held moved the page 0.108");
  assert.match(ui, /setHold\(false\); keep\(CHIP_KEY, id\)/, "a tap lets go of the space");
  assert.match(ui, /useLayoutEffect\(\(\) => \{ const on = rail/, "the chip that is on is in view from the first paint");
});

test("under 1080px the Paper trades count rides line 2, so the default order is explained; none open = nothing", () => {
  const ui = readFileSync(new URL("../pages/lab/MarketTable.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.match(ui, /className="nx-mkt-under"[\s\S]{0,600}\{!!r\.reads\?\.length && <span className="nx-mkt-count nx-mkt-paper"[^>]*>\{readsCell\(r\)\} paper<\/span>\}/);
  assert.match(css, /\.nx-mkt-paper \{[^}]*flex-shrink: 0;[^}]*height: 14px;/, "no taller than line 2, so no row grows");
  assert.match(css, /\.nx-mkt-under \{ display: none; \}/, "from 1080px the column says it instead");
});
