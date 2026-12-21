// A call's leverage readout. A call with no leverage (an unsized call stores 0) prints nothing at all: no "0.0x", no dash.

/**
 * "5.0x" for a finite leverage above zero, otherwise "".
 * @param {unknown} v the stored leverage
 * @param {number} [dp] decimals, default 1
 * @returns {string} the readout, or "" when there is no leverage to show
 */
export function leverageText(v, dp = 1) {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? `${n.toFixed(dp)}x` : "";
}

/**
 * " · 5.0x" for a header line ("LONG · 5.0x"), or "" when there is no leverage.
 * @param {unknown} v the stored leverage
 * @returns {string} the suffix, or ""
 */
export function leverageSuffix(v) {
  const t = leverageText(v);
  return t ? ` · ${t}` : "";
}

/**
 * " 5.0x" for share text ("ETH LONG 5.0x."), or "" when there is no leverage.
 * @param {unknown} v the stored leverage
 * @returns {string} the inline form, or ""
 */
export function leverageInline(v) {
  const t = leverageText(v);
  return t ? ` ${t}` : "";
}
