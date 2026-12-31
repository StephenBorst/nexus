// Lab home's deep boards (borst 2026-11-20: "fold the old lens strip into the table and the coin drawer so those chips
// don't sit as a separate silo"). There is no chip strip any more. Each board opens from where its data already lives:
//   - the Wire: the full news list and Macro (the week's calendar, world events, price bets);
//   - the pills over the market table (BOARD_PILL_ORDER), and Exchanges + Q Signals by link.
// Per coin, every one of them is already a lens in the coin's drawer (app/lib/marketRead.mjs). One board opens at a time,
// under the table; `/lab?lens=<id>` still opens one directly (old links, ⌘K "news"). Rules here, tested.
// Labels are plain words (borst 2026-12-03, plain-language pass): the ids and the sub lines are unchanged, so old links hold.
// The Crowd board folded into Every market (borst 2026-12-25): its old links (?lens=crowd / funding / positioning) open that
// table sorted by fee (BY_FEE, feeFirst).

/** The boards (ids kept from the lens strip so old `?lens=` links still land). `home` = where its opener lives. */
export const INTEL_LENSES = [
  { id: "news", label: "News", sub: "headlines read by our server, tagged by the coins they name", home: "wire" },
  { id: "venues", label: "Exchanges", sub: "the same coin’s funding on Orderly, Hyperliquid and OKX, side by side", home: "table" },
  { id: "macro", label: "Macro", sub: "what is scheduled, what the crowd expects, and the markets each event touches", home: "wire" },
  { id: "qsignals", label: "Q Signals", sub: "Quotient’s fair value vs the market · PRO, each pull paid by your wallet", home: "table" },
  { id: "tape", label: "Market snapshot", sub: "movers, open interest and long/short, per market", home: "table" },
];

// The pill row on Boards (borst 2026-12-31): four, so all of them fit a 360px phone without swiping. Calendar, What could move
// prices and Prediction bets are one board, Macro; Q Signals (PRO, paid per pull) opens from a line at its foot.
// Pills only: INTEL_LENSES above keeps its own order and every id, so `?lens=<id>` links and the openers don't move.
// "table" is the raw market table (the first pill, so the active pill is in view on a phone without swiping).
// "venues" (Exchanges) and "qsignals" have no pill; ?lens=venues and ?lens=qsignals still open them.
export const BOARD_PILL_ORDER = Object.freeze(["table", "tape", "macro", "news"]);
export const BOARD_PILL_DEFAULT = "table";
const SNAPSHOT_PILL = Object.freeze({ id: "tape", label: "Snapshot" });
const TABLE_PILL = Object.freeze({ id: "table", label: "Every market" });

/** The pills in order: { id, label }. Labels come from the registry; "table" is the extra raw-table pill. */
export function boardPills() {
  return BOARD_PILL_ORDER.map((id) => (id === "table" ? TABLE_PILL : id === "tape" ? SNAPSHOT_PILL : { id, label: boardById(id).label }));
}

/** The pill lit while a board is open: Q Signals is opened from Macro, so Macro stays lit. */
export const pillOf = (id) => (id === "qsignals" ? "macro" : id);
/** Where Close goes: back to the board it was opened from, else the table (null). */
export const closeTo = (id) => (id === "qsignals" ? "macro" : null);

const IDS = new Set(INTEL_LENSES.map((l) => l.id));

const clean = (v) => String(v ?? "").trim().toLowerCase();
/** Boards that folded into Every market: links already out there keep landing, on that table sorted by fee. */
const BY_FEE = Object.freeze(["crowd", "funding", "positioning"]);
/** Boards that folded into Macro: their links land there. */
const IN_MACRO = Object.freeze(["calendar", "catalysts", "forecast"]);
export const feeFirst = (v) => BY_FEE.includes(clean(v));

/** A valid board id from a query value (case-insensitive, old names followed), else null. */
export function lensFromQuery(v) {
  return feeFirst(v) ? BOARD_PILL_DEFAULT : IN_MACRO.includes(clean(v)) ? "macro" : IDS.has(clean(v)) ? clean(v) : null;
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
