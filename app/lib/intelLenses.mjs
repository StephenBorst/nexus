// Lab home's deep boards (borst 2026-11-20: "fold the old lens strip into the table and the coin drawer so those chips
// don't sit as a separate silo"). There is no chip strip any more. Each board opens from where its data already lives:
//   - the Wire: the full news list, the week's calendar, world-event catalysts;
//   - the market table: the full board behind a column (crowd, forecasts), plus the boards no column carries (Exchanges,
//     Q Signals, the raw market tape) on the table's footer line.
// Per coin, every one of them is already a lens in the coin's drawer (app/lib/marketRead.mjs). One board opens at a time,
// under the table; `/lab?lens=<id>` still opens one directly (old links, ⌘K "news"). Rules here, tested.
// Labels are plain words (borst 2026-12-03, plain-language pass): the ids and the sub lines are unchanged, so old links hold.
// "Crowd" (borst 2026-12-24) is Crowd fee + Crowd vs top wallets in one row a coin; their old ids still open it (MOVED).

/** The boards (ids kept from the lens strip so old `?lens=` links still land). `home` = where its opener lives. */
export const INTEL_LENSES = [
  { id: "news", label: "News", sub: "headlines read by our server, tagged by the coins they name", home: "wire" },
  { id: "crowd", label: "Crowd", sub: "what the crowded side pays, beside where the top wallets sit, coin by coin", home: "table", column: "funding" },
  { id: "venues", label: "Exchanges", sub: "the same coin’s funding on Orderly, Hyperliquid and OKX, side by side", home: "table" },
  { id: "catalysts", label: "What could move prices", sub: "liquid prediction-market events mapped to the markets they move here", home: "wire" },
  { id: "calendar", label: "Calendar", sub: "US macro releases and dated world events, by day, in your time zone", home: "wire" },
  { id: "forecast", label: "Prediction bets", sub: "where prediction markets disagree with price, our markets only", home: "table", column: "forecast" },
  { id: "qsignals", label: "Q Signals", sub: "Quotient’s fair value vs the market · PRO, each pull paid by your wallet", home: "table" },
  { id: "tape", label: "Market snapshot", sub: "movers, open interest and long/short, per market", home: "table" },
];

// The pill row on Tools > Market boards, top-down trader flow (borst 2026-12-11): overview -> positioning -> catalysts.
// Pills only: INTEL_LENSES above keeps its own order and every id, so `?lens=<id>` links and the openers don't move.
// "table" is the raw market table (the first pill, so the active pill is in view on a phone without swiping).
export const BOARD_PILL_ORDER = Object.freeze(["table", "tape", "crowd", "venues", "qsignals", "news", "catalysts", "calendar", "forecast"]);
export const BOARD_PILL_DEFAULT = "table";
const TABLE_PILL = Object.freeze({ id: "table", label: "Every market" });

/** The pills in order: { id, label }. Labels come from the registry; "table" is the extra raw-table pill. */
export function boardPills() {
  return BOARD_PILL_ORDER.map((id) => (id === "table" ? TABLE_PILL : { id, label: boardById(id).label }));
}

const IDS = new Set(INTEL_LENSES.map((l) => l.id));

/** Boards folded into another: links already out there keep landing. */
const MOVED = Object.freeze({ funding: "crowd", positioning: "crowd" });

/** A valid board id from a query value (case-insensitive, old names followed), else null. */
export function lensFromQuery(v) {
  const q = String(v ?? "").trim().toLowerCase(), id = Object.hasOwn(MOVED, q) ? MOVED[q] : q;
  return IDS.has(id) ? id : null;
}

/** The board a lab visit opens with: only one named in the link. Lab home itself opens with none (the Wire leads). */
export const initialBoard = (query) => lensFromQuery(query);

/** Opening the open board closes it; another replaces it; an unknown id changes nothing. */
export function toggleBoard(current, tapped) {
  if (!IDS.has(tapped)) return current;
  return current === tapped ? null : tapped;
}

export const boardById = (id) => INTEL_LENSES.find((l) => l.id === id) ?? null;
/** The boards a home offers (wire / table), in registry order. */
export const boardsAt = (home) => INTEL_LENSES.filter((l) => l.home === home);
/** The full board behind a market-table column, or null. */
export const boardForColumn = (col) => INTEL_LENSES.find((l) => l.column === col) ?? null;
