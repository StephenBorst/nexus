// The coin's OWN recent character, named so it never reads as the market regime (borst 2026-12-11, PR A of the Lab
// synthesis audit). Two "regime" vocabularies used to share one word: the Lab bar's market regime (BTC 4h trend · vol
// rank · macro window, /intel/regime) and the per-coin label the grader stamps on a call (lab-api logic.mjs
// classifyRegime: the 48 hourly bars before the call, TREND_UP / TREND_DOWN / CHOP and CALM / NORMAL / VOLATILE). The
// Thesis Read and the Advisor said "ETH is in a downtrend · volatile tape" beside a bar that said "BTC 4h UP", so a
// trader saw two regimes that disagreed. Now "regime" is only the bar; this line always names the coin and its window.
// Pure, tested (coinRegime.test.mjs).

/** The window classifyRegime reads (REGIME.LOOKBACK 48 hourly bars), in words. */
export const COIN_WINDOW = "last 48h";

const TREND = Object.freeze({ TREND_UP: "trending up", TREND_DOWN: "trending down", CHOP: "choppy" });
const VOL = Object.freeze({ CALM: "calm", NORMAL: "normal volatility", VOLATILE: "volatile" });

/** "trending up" | "choppy" | … ; an unknown label = null (never the raw code). */
export function coinTrendWord(trend) { return TREND[trend] ?? null; }
/** "calm" | "normal volatility" | "volatile" ; unknown = null. */
export function coinVolWord(vol) { return VOL[vol] ?? null; }

/**
 * "ETH’s own last 48h: trending down, volatile (−3.2%)." The coin and the window always named; a missing part is left
 * out, never guessed; nothing readable = null.
 * @param {string} coin  bare ticker
 * @param {{ trend?: string, vol?: string, movePct?: number }|null} regime  classifyRegime's output
 */
export function coinRegimeLine(coin, regime) {
  if (!regime) return null;
  const t = coinTrendWord(regime.trend), v = coinVolWord(regime.vol);
  if (!t && !v) return null;
  const words = [t, v].filter(Boolean).join(", ");
  const m = Number(regime.movePct);
  const move = Number.isFinite(m) ? ` (${m > 0 ? "+" : m < 0 ? "−" : ""}${Math.abs(m)}%)` : "";
  return `${String(coin || "").toUpperCase()}’s own ${COIN_WINDOW}: ${words}${move}.`;
}

/** "Your record when ETH’s own last 48h was trending down: +0.4R over 6." ; no bucket = null. */
export function coinRecordLine(coin, regime, bucket) {
  const t = coinTrendWord(regime?.trend);
  if (!t || !bucket || !(Number(bucket.calls) > 0)) return null;
  const r = Number(bucket.avgR);
  if (!Number.isFinite(r)) return null;
  return `Your record when ${String(coin || "").toUpperCase()}’s own ${COIN_WINDOW} was ${t}: ${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r)}R over ${bucket.calls}.`;
}
