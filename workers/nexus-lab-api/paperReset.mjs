// POST /agent/:a/paper/reset, the state it leaves (borst 2026-12-24). Pure; index.js reads and writes. Tests: paperReset.test.mjs.
//
// The day's loss and trade counts are what the daily limits are checked against. The reset used to zero them on ANY agent, so on a
// live one a 24h session alone could wipe the day and trade past the limits. They now go back to zero only for a PAPER agent;
// anything else (live, assisted, a mode that couldn't be read) keeps its day.

/** Changes `state` in place. @returns {number} paper trades cleared */
export function resetPaperRecord(state, { mode, now }) {
  const cleared = (state.paper_trades || []).length;
  // A reset is public, not silent: record what was wiped (the lifetime figures as they stood) and count it. The log is capped.
  const wiped = state.paper_agg && Number(state.paper_agg.trades) > 0 ? state.paper_agg : null;
  state.paper_resets = (Number(state.paper_resets) || 0) + 1;
  state.paper_reset_log = [
    ...(Array.isArray(state.paper_reset_log) ? state.paper_reset_log : []),
    { at: now, cleared, wiped: wiped ? { trades: wiped.trades, wins: wiped.wins, net: wiped.net, firstTradeAt: wiped.firstTradeAt, lastTradeAt: wiped.lastTradeAt } : null },
  ].slice(-50);
  state.paper_trades = [];
  state.paper_agg = null; // the lifetime totals too, or the card keeps reporting trades the user just wiped
  if (state.current_position?.paper) state.current_position = null;
  if (mode === "PAPER") { state.daily_pnl = 0; state.daily_r = 0; state.trades_today = 0; }
  state.paper_reset_at = now; // when the clean record starts: the parity check's default window opens here
  return cleared;
}
