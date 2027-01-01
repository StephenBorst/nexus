// ── One paper trade that closed in parts, kept as ONE row (2027-01-01) ─────────────────────────────────────────────────
// The runner exit (rContract.mjs R_CONTRACT_RUNNER) takes half off at 2R and closes the rest later. Every public record counts
// rows as trades, so that trade is one row: `qty` is the whole size, `exit_price` the size-weighted average of its closes, `pnl`
// the sum, and `legs` keeps each close as it happened, for the checks that need a real price and a real minute (the tape, the
// order book, funding). Written by exec alone. A row with no `legs` is an ordinary trade: nothing here touches it.
// A fork's or a person's own scale-out still books one row per close (TP_PARTIAL), as before. Pure; tested: tradeLegs.test.mjs.
import { heldFundingByPart } from "./funding.mjs";

const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };

/** The row's closes [{ px, qty, at (ms), reason, pct }] oldest first, or null: an ordinary row, or parts that can't be read. */
export function rowLegs(row) {
  if (!Array.isArray(row?.legs) || row.legs.length < 2) return null;
  const legs = row.legs.map((l) => ({ px: Number(l?.px), qty: Number(l?.qty), at: ms(l?.at), reason: l?.reason ?? null, pct: Number(l?.pct) > 0 ? Number(l.pct) : null }));
  return legs.every((l) => l.px > 0 && l.qty > 0 && l.at != null) ? legs : null;
}

/** exec, when part of a position closes: that close, kept on the position until the rest is done. */
export const legOf = ({ px, qty, at, reason, pct }) => ({ px, qty, at: new Date(at).toISOString(), reason, ...(pct > 0 ? { pct } : {}) });

/** exec, at the last close: the closes as one trade. `pnl` = every part's own, already worked out. */
export function oneTrade(legs, pnl, { entry, direction }) {
  const qty = legs.reduce((s, l) => s + l.qty, 0), exit = legs.reduce((s, l) => s + l.px * l.qty, 0) / qty;
  return { qty: Number(qty.toFixed(10)), exit_price: exit, pnl, pnl_percent: (exit / entry - 1) * 100 * (direction === "SHORT" ? -1 : 1), legs };
}

/** What one closed paper row paid, in bps of its entry size: a row that closed in parts (`legs`, tradeLegs.mjs) part by part. */
export function rowFundingBps(fmap, row, openedMs, closedMs, side) {
  const hours = (at) => Math.max(1, Math.round((at - openedMs) / 3_600_000));
  const legs = rowLegs(row), total = legs?.reduce((s, l) => s + l.qty, 0);
  return heldFundingByPart(fmap, Math.round(openedMs / 3_600_000), legs ? legs.map((l) => [l.qty / total, hours(l.at)]) : [[1, hours(closedMs)]], side);
}
