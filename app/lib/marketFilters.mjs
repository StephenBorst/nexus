// Every market's filter chips and sort list (borst 2026-12-25). Pure, tested (marketFilters.test.mjs).
// A chip keeps the rows one stated fact is true of. Each fact is the rule another screen already uses, never a new line:
//   Watchlist      the coins starred on this device (yourCoinsFirst's pins, small markets included)
//   Smart wallets  a side by the 2× rule (smartLean)
//   High OI/Vol    past the Intel tape's stated line (oiVolPast)
//   High fee       12% a year or more, either way (STRETCH_FLOOR_PCT_YR)
//   Divergent      a high fee paid by one side while the top wallets sit on the other (crowdBoard.mjs)
// A chip whose source didn't load says so: never "none", never 0.
import { HIGH_FEE_PCT_YR, feeRow } from "./crowdBoard.mjs";
import { WATCH_NONE } from "./watchlist.mjs";

export const MARKET_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }),
  Object.freeze({ id: "watch", label: "Watchlist" }),
  Object.freeze({ id: "smart", label: "Smart wallets", needs: ["smart"], missing: "The top wallets didn’t load, so there is nothing to filter by right now.", empty: "No coin right now where the top wallets sit clearly on one side." }),
  Object.freeze({ id: "fee", label: "High fee", needs: ["funding"], missing: "The fees didn’t load, so there is nothing to filter by right now.", empty: `No fee at ${HIGH_FEE_PCT_YR}% a year or more right now.` }),
  Object.freeze({ id: "divergent", label: "Divergent", needs: ["funding", "smart"], missing: "The fees or the top wallets didn’t load, so there is nothing to compare right now.", empty: "No coin right now where the paying side and the top wallets sit on opposite sides." }),
  Object.freeze({ id: "oiVol", label: "High OI/Vol", empty: "No coin past the open interest line right now." }),
]);

const PASS = {
  watch: (r) => !!r.pinned,
  smart: (r) => r.smart?.side === "LONG" || r.smart?.side === "SHORT",
  oiVol: (r) => !!r.oiVolPast,
  fee: (r) => feeRow(r).high,
  divergent: (r) => feeRow(r).tag === "DIVERGENT",
};
const blind = (f, unread) => (f.needs || []).some((x) => unread.includes(x));
const keep = (rows, id) => (PASS[id] ? (rows || []).filter(PASS[id]) : rows || []);

/** yourCoinsFirst's answer with one chip on: a starred coin has to pass it too; the order is untouched. */
export function filterView(view, id) {
  return { ...view, pinned: keep(view?.pinned, id), rest: keep(view?.rest, id) };
}

/** chip → how many rows it keeps; null = its source didn't load. @returns {Record<string, number | null>} */
export function filterCounts(view, unread = []) {
  return Object.fromEntries(MARKET_FILTERS.map((f) => {
    const v = filterView(view, f.id);
    return [f.id, blind(f, unread) ? null : v.pinned.length + v.rest.length];
  }));
}

/** Said when a chip keeps nothing; null for All. */
export function filterEmpty(id, unread = []) {
  if (id === "watch") return WATCH_NONE;
  const f = MARKET_FILTERS.find((x) => x.id === id);
  if (!f || id === "all") return null;
  return blind(f, unread) ? f.missing : f.empty;
}

/** The sort pill's list: the table's own sort keys (marketTable.mjs sortValue). "Paper trades" is the order it opens in. */
export const MARKET_SORTS = Object.freeze([
  Object.freeze({ id: "reads", label: "Paper trades" }),
  Object.freeze({ id: "vol", label: "24h vol" }),
  Object.freeze({ id: "oiVol", label: "OI/Vol" }),
  Object.freeze({ id: "smart", label: "Top wallets" }),
  Object.freeze({ id: "funding", label: "Fee" }),
  Object.freeze({ id: "change", label: "24h %" }),
  Object.freeze({ id: "oi", label: "Open bets" }),
  Object.freeze({ id: "coin", label: "Name" }),
]);

/** The sort and filter this device last picked on Every market. When a filter is active, the list holds vertical space
 *  through load so a short filtered result cannot move what sits under it (CLS). */
export const SORT_KEY = "nx_market_sort_v1";
export const FILTER_KEY = "nx_market_filter_v1";
/** @returns {{ col: string, dir: string } | null} null = nothing kept, or something unknown: the table opens as it always did */
export function parseSort(raw) {
  let v = null;
  try { v = JSON.parse(raw); } catch { /* nothing kept */ }
  return MARKET_SORTS.some((s) => s.id === v?.col) && ["asc", "desc"].includes(v?.dir) ? { col: v.col, dir: v.dir } : null;
}
/** @returns {string | null} null = nothing kept, or an unknown chip: the table opens on All */
export function parseFilter(raw) {
  return MARKET_FILTERS.some((f) => f.id === raw) ? raw : null;
}
