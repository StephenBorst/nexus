// What /proof's market block and the weekly review (tools/review/engineReview.mjs) read off the scoreboard (borst
// 2026-11-17): the market the strategies ran in, and one side of a strategy's new-data record against a random entry on
// that side. Pure; display only. A side is compared with its random entry, never with zero.

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const r2 = (v) => (num(v) == null ? null : Math.round(v * 100) / 100);
export const fmtR = (v) => (num(v) == null ? "—" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(2)}R`);
const pctTxt = (p) => (num(p) == null ? "—" : `${Math.round(p)}%`);
const lower = (s) => s.toLowerCase();

/** One side of a read's out-of-sample block: events, its mean R, the random entry's median R, % of replays beaten. */
export function sideStat(o, side) {
  const s = o?.sides?.[side], rb = o?.random?.bySide?.[side];
  const n = s?.events ?? 0;
  if (!n) return null;
  return { n, meanR: r2(s?.r?.meanR), randomR: r2(rb?.randomMedianR), pct: num(rb?.pctBeaten) };
}

/** One plain sentence per side, by rule.  */
export function sideWords(side, s) {
  if (!s) return null;
  const S = side === "LONG" ? "Longs" : "Shorts", w = lower(side);
  if (s.n < 10 || s.pct == null) return `${S}: ${s.n} event${s.n === 1 ? "" : "s"}, too few to compare.`;
  if (s.pct >= 95) return `${S} beat random ${w}s (${pctTxt(s.pct)} of replays)${s.meanR != null && s.meanR < 0 ? ", and still lost money" : ""}.`;
  if (s.meanR != null && s.meanR > 0 && s.pct < 50) return `${S} made money but trailed random ${w}s (${pctTxt(s.pct)}): the market did the work.`;
  if (s.meanR != null && s.meanR < 0 && s.pct >= 50) return `${S} lost less than random ${w}s (${pctTxt(s.pct)}), but lost.`;
  if (s.pct <= 5) return `${S} did worse than random ${w}s (${pctTxt(s.pct)}).`;
  return `${S} look like random ${w}s (${pctTxt(s.pct)}).`;
}

/** What a random long / short earned on the board's whole window. Null when unread (never a 0). */
export function tideOf(board) {
  const L = board?.tide?.LONG?.meanR, S = board?.tide?.SHORT?.meanR;
  if (num(L) == null || num(S) == null) return null;
  return { long: r2(L), short: r2(S), from: board.tide.from ?? null, to: board.tide.to ?? null, markets: board.tide.markets ?? null };
}

/** BTC's own 30-day return and the regime window's day counts (the scoreboard's `regimeWindow.regime`). */
export function btcRegime(board) {
  const rg = board?.regimeWindow?.regime;
  const days = Array.isArray(rg?.days) ? rg.days : [];
  const last = days[days.length - 1];
  if (!last || num(last.retPct) == null) return null;
  return { day: last.day, ret30: r2(last.retPct), state: last.state ?? null, counts: rg.counts ?? null, since: days[0]?.day ?? null };
}
