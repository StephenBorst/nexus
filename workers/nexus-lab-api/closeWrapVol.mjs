// The vol word at a paper trade's close (borst 2026-12-07, synthesis pass step 4). No new vol metric: this only reads BTC's
// recorded hourly tape and asks the regime's own helper (regime.mjs regimeAt: 4h ATR-14 against its own last 30 days, rule v2,
// LOW / NORMAL / EXTREME) for the state at the close's own time. Never the live regime; a close past the end of the tape, or
// before 120 bars exist, has no state, so the wrap says "unread" (app/lib/paperCloseWrap.mjs). Read-only. Tests: closeWrapVol.test.mjs.
import { regimeInputs, regimeAt } from "./regime.mjs";

export const VOL_TAPE_KEY = "candle:hist:PERP_BTC_USDC"; // the tape regime.mjs reads (NEXUS_AGENT)

/** (ms) → "LOW" | "NORMAL" | "EXTREME" | null, from BTC's hourly candles. null in = null out (tape unread). Built lazily. */
export function volAtFrom(btcCandles) {
  if (!Array.isArray(btcCandles) || !btcCandles.length) return null;
  let inputs = null;
  return (t) => {
    inputs ||= regimeInputs(btcCandles);
    return regimeAt(t, inputs, null).vol.state ?? null;
  };
}

/** The same, read from the store regime.mjs reads. An unreadable tape = null. */
export async function readVolAt(env) {
  try {
    const kv = env.NEXUS_AGENT || env.LAB_STORE;
    return volAtFrom(JSON.parse((await kv.get(VOL_TAPE_KEY)) || "null"));
  } catch {
    return null;
  }
}
