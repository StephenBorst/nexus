// ── X-Ray: the margin ratio the live Orderly book prints (borst 2027-01-02) ─────────────────────────────────────────
// Orderly's margin ratio = collateral ÷ position size. HIGHER is safer, and a position is closed when it falls to the
// market's own maintenance rate (5% on most Orderly markets, under 1% on BTC). An account with nothing open is served a
// flat 10 (1000%), which says nothing, so only accounts with an open position count. Pure, tested (xrayMargin.test.mjs).

/** Under this = danger. Most Orderly markets ask for 10% to open and close you out at 5%. */
export const MARGIN_DANGER = 0.1;
/** Under this = caution. */
export const MARGIN_WATCH = 0.2;

export const MARGIN_NOTE = "Margin ratio is collateral ÷ position size: lower is riskier. This is the lowest across accounts with an open position.";

/**
 * The lowest ratio across accounts that hold a position, or null: nothing open, or one of those accounts came back
 * with no ratio (the API serves an unread one as 0), when the lowest can't be known.
 * @param {{ accounts?: { account_id: string, margin_ratio: number }[], positions?: { account_id: string, position_qty: number }[] } | null | undefined} book
 * @returns {number | null}
 */
export function lowestMargin(book) {
  const open = new Set((book?.positions || []).filter((p) => p.position_qty !== 0).map((p) => p.account_id));
  const ratios = (book?.accounts || []).filter((a) => open.has(a.account_id)).map((a) => a.margin_ratio);
  if (!ratios.length || ratios.some((m) => !Number.isFinite(m) || m === 0)) return null;
  return Math.min(...ratios);
}

/** @param {number | null} m @returns {"none" | "danger" | "watch" | "ok"} */
export const marginTone = (m) => (m == null ? "none" : m < MARGIN_DANGER ? "danger" : m < MARGIN_WATCH ? "watch" : "ok");

/** One decimal where it is tight, whole percents above. Cut, never rounded up: 9.96% in red must not print as 10%. @param {number | null} m */
export const marginText = (m) => {
  if (m == null) return "—";
  const pct = m * 100;
  return m < MARGIN_WATCH ? `${(Math.floor(pct * 10 + 1e-9) / 10).toFixed(1)}%` : `${Math.floor(pct + 1e-9)}%`;
};
