// ── The trend study's answer on each /proof row, and the dimming rule it alone can arm (borst 2026-12-11, PR B) ────────
// The question "does a read do worse against BTC's 4h trend?" is the signed trend-gate study
// (docs/research/trend-gate-prereg.md), served as `trendGate` on /intel/axis-backtest. So a /proof row never dims a read
// because the market regime looks wrong for it: that would be a claim the study hasn't made (at writing, every judged
// read came back "no difference"). Instead:
//   trendCheckLine   the study's own verdict for the read, in words, or its counts while it collects
//   regimeFit        dims a row ONLY when the study judged that read "worse against BTC's trend" (AGAINST_WORSE) AND
//                    BTC's 4h trend right now is against the read's one side. Built and test-pinned; armed by data alone.
// A two-sided read is never dimmed (one of its sides is always "against"). Pure, tested (trendCheck.test.mjs).

const TREND_WORDS = Object.freeze({
  NO_DIFFERENCE: "no difference with vs against BTC’s 4h trend",
  AGAINST_WORSE: "worse against BTC’s 4h trend",
  WITH_WORSE: "worse with BTC’s 4h trend",
  LOWER_STILL_POSITIVE: "lower against BTC’s 4h trend, still positive",
  NOT_ENOUGH: "not enough events with and against BTC’s 4h trend",
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (iso) => {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};
const int = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);

/**
 * The trend check's line for one read.
 * @param {any} gate the served `trendGate` (null / undefined / { error } = unread)
 * @param {string} axis the read
 * @returns {string | null} null = the read isn't in the study (registered after it began)
 */
export function trendCheckLine(gate, axis) {
  if (!gate || typeof gate !== "object" || gate.error || !gate.reads || typeof gate.reads !== "object") return "Trend check: unread.";
  const r = gate.reads[axis];
  if (!r) return null;
  if (r.verdict && TREND_WORDS[r.verdict]) {
    const when = day(r.judgedAt);
    return `Trend check: ${TREND_WORDS[r.verdict]}${when ? ` (judged ${when})` : ""}.`;
  }
  if (r.status === "REFUSED") return "Trend check: couldn’t be computed.";
  const c = r.counts || {};
  const waiting = int(c.pending);
  return `Trend check: collecting · ${int(c.WITH)} with / ${int(c.AGAINST)} against BTC’s 4h trend${waiting ? ` · ${waiting} waiting on their 168h` : ""}.`;
}

/** The study's verdict id for a read, or null (unread, not in the study, or still collecting). */
export function trendVerdictOf(gate, axis) {
  const v = gate && !gate.error ? gate.reads?.[axis]?.verdict : null;
  return typeof v === "string" && TREND_WORDS[v] ? v : null;
}

/**
 * Whether a row is dimmed for fighting BTC's trend right now. Only the study's AGAINST_WORSE arms it.
 * @param {{ verdict: string|null, side: string|null, btcTrend: string|null }} a
 *   verdict = trendVerdictOf(...), side = the read's registered side (LONG / SHORT / BOTH), btcTrend = /intel/regime trend
 * @returns {{ dim: boolean, why: string | null }}
 */
export function regimeFit({ verdict, side, btcTrend }) {
  if (verdict !== "AGAINST_WORSE") return { dim: false, why: null };
  const against = (side === "LONG" && btcTrend === "DOWN") || (side === "SHORT" && btcTrend === "UP");
  if (!against) return { dim: false, why: null };
  return {
    dim: true,
    why: `Dimmed: its trend check judged it worse against BTC’s 4h trend, and BTC’s 4h trend is ${btcTrend} now. A ${side.toLowerCase()} read.`,
  };
}
