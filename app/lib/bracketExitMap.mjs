// Bracket Ticket exit map adapter (borst 2026-12-18):
// Adapts Bracket Ticket levels, prices and time stop into agentExitMap input shape.
// Display-only: hand trades place native orders directly on Orderly, so the agent backstop is suppressed.
import { agentExitMap } from "./agentExitMap.mjs";
import { TIME_STOP_H } from "./bracketTicket.mjs";

export function exitMapProps(plan, mark) {
  if (!plan) return null;
  const slPct = Math.abs(plan.entry - plan.stop) / plan.entry * 100;
  const tpPct = Math.abs(plan.target - plan.entry) / plan.entry * 100;
  const currentPrice = mark ?? plan.entry;
  const pnlPercent = plan.side === "SHORT"
    ? ((plan.entry - currentPrice) / plan.entry) * 100
    : ((currentPrice - plan.entry) / plan.entry) * 100;

  return {
    position: {
      symbol: plan.symbol,
      direction: plan.side,
      entry_price: plan.entry,
      current_price: currentPrice,
      slPercent: slPct,
      takeProfits: [{ pct: tpPct, sizePct: 100 }],
      opened_at: Date.now(),
      pnl_percent: pnlPercent,
      paper: true,
    },
    config: {
      maxHoldHours: TIME_STOP_H,
      slPercent: slPct,
      tpPercent: tpPct,
    },
  };
}

export function bracketExitMap({ symbol, side, entry, stop, target, mark, now = Date.now() }) {
  if (!symbol || !side || !entry || !stop || !target) return null;
  const props = exitMapProps({ symbol, side, entry, stop, target }, mark);
  if (!props) return null;
  props.position.opened_at = now;

  const map = agentExitMap({ position: props.position, config: props.config, now });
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
