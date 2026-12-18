// Bracket Ticket exit map adapter (borst 2026-12-18):
// Adapts Bracket Ticket levels, prices and time stop into agentExitMap input shape.
// Display-only: hand trades place native orders directly on Orderly, so the agent backstop is suppressed.
import { agentExitMap } from "./agentExitMap.mjs";
import { TIME_STOP_H } from "./bracketTicket.mjs";

export function bracketExitMap({ symbol, side, entry, stop, target, mark, now = Date.now() }) {
  if (!symbol || !side || !entry || !stop || !target) return null;
  const slPct = Math.abs(entry - stop) / entry * 100;
  const tpPct = Math.abs(target - entry) / entry * 100;
  const currentPrice = mark ?? entry;
  const pnlPercent = side === "SHORT"
    ? ((entry - currentPrice) / entry) * 100
    : ((currentPrice - entry) / entry) * 100;

  const position = {
    symbol,
    direction: side,
    entry_price: entry,
    current_price: currentPrice,
    slPercent: slPct,
    takeProfits: [{ pct: tpPct, sizePct: 100 }],
    opened_at: now,
    pnl_percent: pnlPercent,
    paper: true,
  };

  const config = {
    maxHoldHours: TIME_STOP_H,
    slPercent: slPct,
    tpPercent: tpPct,
  };

  const map = agentExitMap({ position, config, now });
  if (!map) return null;

  const timeRowIndex = map.rows.findIndex((r) => r.k === "time");
  if (timeRowIndex >= 0) {
    map.rows[timeRowIndex] = {
      ...map.rows[timeRowIndex],
      text: map.rows[timeRowIndex].text + " Orderly leaves position open until manually closed.",
    };
  }

  return map;
}
