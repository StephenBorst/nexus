// Every market's filter chips and sort list (borst 2026-12-25). Pure, tested (marketFilters.test.mjs).
// A chip keeps the rows one stated fact is true of. Each fact is the rule another screen already uses, never a new line:
//   Watchlist      the coins starred on this device (yourCoinsFirst's pins, small markets included)
//   Smart wallets  a side by the 2× rule (smartLean)
//   High OI/Vol    past the Intel tape's stated line (oiVolPast)
//   High fee       12% a year or more, either way: the Crowd board's own line (STRETCH_FLOOR_PCT_YR)
//   News           a headline named the coin in the last day
// A chip whose source didn't load says so: never "none", never 0.
import { FUNDING_PERIODS_PER_YEAR } from "./funding.mjs";
import { STRETCH_FLOOR_PCT_YR } from "./marketQuotes.mjs";

export const MARKET_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }),
  Object.freeze({ id: "watch", label: "Watchlist" }),
  Object.freeze({ id: "smart", label: "Smart wallets", source: "smart", missing: "The top wallets didn’t load, so there is nothing to filter by right now.", empty: "No coin right now where the top wallets sit clearly on one side." }),
  Object.freeze({ id: "oiVol", label: "High OI/Vol", empty: "No coin past the open interest line right now." }),
  Object.freeze({ id: "fee", label: "High fee", source: "funding", missing: "The fees didn’t load, so there is nothing to filter by right now.", empty: `No fee at ${STRETCH_FLOOR_PCT_YR}% a year or more right now.` }),
  Object.freeze({ id: "news", label: "News", source: "news", missing: "The headlines didn’t load, so there is nothing to filter by right now.", empty: "No headline has named a listed coin in the last day." }),
]);

const PASS = {
  watch: (r) => !!r.pinned,
  smart: (r) => r.smart?.side === "LONG" || r.smart?.side === "SHORT",
  oiVol: (r) => !!r.oiVolPast,
  fee: (r) => r.funding8hPct != null && Math.abs(r.funding8hPct) * FUNDING_PERIODS_PER_YEAR >= STRETCH_FLOOR_PCT_YR,
  news: (r) => (r.news ?? 0) > 0,
};
const keep = (rows, id) => (PASS[id] ? (rows || []).filter(PASS[id]) : rows || []);

/** yourCoinsFirst's answer with one chip on: a starred coin has to pass it too; the order is untouched. */
export function filterView(view, id) {
  return { ...view, pinned: keep(view?.pinned, id), rest: keep(view?.rest, id) };
}

/** chip → how many rows it keeps; null = its source didn't load. @returns {Record<string, number | null>} */
export function filterCounts(view, unread = []) {
  return Object.fromEntries(MARKET_FILTERS.map((f) => {
    const v = filterView(view, f.id);
    return [f.id, f.source && unread.includes(f.source) ? null : v.pinned.length + v.rest.length];
  }));
}

/** Said when a chip keeps nothing; null for All. */
export function filterEmpty(id, unread = []) {
  if (id === "watch") return "Nothing on your watchlist yet. Tap ☆ on a coin to add it.";
  const f = MARKET_FILTERS.find((x) => x.id === id);
  if (!f || id === "all") return null;
  return f.source && unread.includes(f.source) ? f.missing : f.empty;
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
