// Why a live trade closed, when the database wouldn't store the word (borst 2026-12-24).
// Supabase `agent_trades` may hold a fixed list of close reasons. exec then saves the row as REASON_FALLBACK with the real word
// at the end of `strategy` (tradeLog.mjs). Written and read back by this one file, so a forced close (NO_STOP) is never shown as
// an ordinary stop. Pure. Tests: tradeReason.test.mjs.

export const REASON_FALLBACK = "SL"; // in the live table since May 2026
const SEP = " · ";

/** Every word the agent books that isn't the fallback. exec's own closes are pinned to this list by test. */
export const PARKED_REASONS = Object.freeze(["NO_STOP", "KILLED", "WEBHOOK_CLOSE", "TIMEOUT", "TRAIL", "BE", "TP", "TP_PARTIAL", "DELISTED", "OUTSIDE", "LIQUIDATED", "HALF", "TURN"]);

/** Part of a trade that is still open: a target of a ladder, or half taken off by the owner's tap (tradeTaps.mjs). */
export const isSlice = (reason) => reason === "TP_PARTIAL" || reason === "HALF";

/** The row the table does take: a known word in `reason`, the real one kept in `strategy`. */
export const parkReason = (row) => ({
  ...row, reason: REASON_FALLBACK,
  ...("strategy" in row ? { strategy: [row.strategy, row.reason].filter(Boolean).join(SEP) } : {}),
});

/** A stored row with its real reason put back. Any other row comes back as it is. */
export function restoreReason(row) {
  if (row?.reason !== REASON_FALLBACK || typeof row.strategy !== "string") return row;
  const parts = row.strategy.split(SEP), word = parts.pop();
  return PARKED_REASONS.includes(word) ? { ...row, reason: word, strategy: parts.join(SEP) || null } : row;
}
