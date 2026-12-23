// A price at the market's own step (moved here from bracketView.mjs, 2026-12-23, so Simple Trade can print one without
// loading the Bracket Ticket's rules). Pure.

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** Decimal places of a price or size step: 0.01 → 2, 1e-7 → 7, 1 → 0. */
export function decimalsOf(step) {
  const s = String(step);
  if (/e-/i.test(s)) return Number(s.split(/e-/i)[1]) || 0;
  const i = s.indexOf(".");
  return i < 0 ? 0 : s.length - i - 1;
}

/** The same price as text for a price box: no "$", no thousands commas. "" = not read. */
export function inputPrice(p, tick) {
  const v = num(p);
  return v > 0 && num(tick) > 0 ? v.toFixed(decimalsOf(tick)) : "";
}

/** A price at the market's own step, so a snapped level prints exactly as it will be sent. "—" = not read. */
export function tickPrice(p, tick) {
  const v = num(p);
  if (v == null || !(v > 0)) return "—";
  const dp = num(tick) > 0 ? decimalsOf(tick) : v >= 1 ? 2 : 6;
  return `$${v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}
