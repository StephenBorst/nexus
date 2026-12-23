// The Bracket Ticket's stop-vs-liquidation note (borst 2026-12-20). Read-only words on two numbers the ticket already
// holds: the stop it shows and the liquidation estimate for this order (bracketLiqEst.mjs, Orderly's formula, the confirm
// step's source). No leverage formula and no guess: when there is no estimate, or the estimate sits on the wrong side of the
// entry, there is no note. It says something only when the stop is past the estimate, or in the last tenth of the way
// from the entry to it. Never an input to `ready`, `button`, `plan` or the stale-source gate; the confirm step's hard
// block (bracketExec.confirmLines) is separate and untouched.

/** The stop has used this share of the entry-to-liquidation distance or more: the note appears. */
export const LIQ_NEAR_FRACTION = 0.9;

function num(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") { const n = Number(v); return Number.isFinite(n) ? n : null; }
  return null;
}

/**
 * @param {{ side?: unknown, entry?: unknown, stop?: unknown, estLiq?: unknown, format?: (p: number) => string }} o
 *   `estLiq` = the liquidation estimate for this order (its price); `format` = how a price is written (the ticket's tick).
 * @returns {{ kind: "past"|"near", text: string } | null} null = nothing to say (room to spare, or unread).
 */
export function bracketLiqCheck({ side, entry, stop, estLiq, format } = {}) {
  const long = side === "LONG";
  if (!long && side !== "SHORT") return null;
  const e = num(entry), s = num(stop), l = num(estLiq);
  if (!(e > 0) || !(s > 0) || !(l > 0)) return null;
  // a long stops below its entry and is liquidated below it; a short is the mirror. Anything else is not a read to trust.
  if (long ? !(s < e && l < e) : !(s > e && l > e)) return null;
  const used = Math.abs(e - s) / Math.abs(e - l);
  if (!Number.isFinite(used) || used < LIQ_NEAR_FRACTION) return null;
  const at = typeof format === "function" ? format(l) : String(l);
  const past = long ? s <= l : s >= l;
  if (past) {
    return { kind: "past", text: `Your stop sits past Orderly’s estimated liquidation (~${at}). Liquidation would come before the stop fires.` };
  }
  return { kind: "near", text: `Your stop sits ${Math.floor(used * 100)}% of the way from entry to Orderly’s estimated liquidation (~${at}). A fast move could reach liquidation before the stop fires.` };
}
