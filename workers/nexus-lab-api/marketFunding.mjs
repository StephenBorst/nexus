// The two Orderly reads behind a coin's funding line (rules app/lib/marketQuotes.mjs, borst 2026-12-23): each market's
// funding period, and whether its rate sits outside its own usual range (the board's quartile test, fundingStretched,
// over Orderly's last 100 settled rates). Both kept 6 h in LAB_STORE. A failed read is null, never "normal".
import { fundingStretched } from "./logic.mjs";
import { mapLimit, orderlyGet, ORDERLY_CONCURRENCY } from "./orderlyGet.mjs";
import { quoteOf, STRETCH_FLOOR_PCT_YR } from "../../app/lib/marketQuotes.mjs";

const ORDERLY = "https://api-evm.orderly.org";
export const FUNDING_KEEP_MS = 6 * 3600_000;
export const PERIODS_KEY = "fund:periods:v1";
export const rangeKey = (symbol) => `fund:range:v1:${symbol}`;
const RANGE_WAIT_MS = 2_500; // a slow Orderly read never holds the coin panel

const stored = async (kv, key) => { try { return JSON.parse((await kv.get(key)) || "null"); } catch { return null; } };

/** symbol → funding period in hours. A failed refresh serves the last list (a period rarely changes); none yet = null. */
export async function fundingPeriods(kv, { get = orderlyGet, now = Date.now() } = {}) {
  const hit = await stored(kv, PERIODS_KEY);
  if (hit?.p && now - hit.at < FUNDING_KEEP_MS) return hit.p;
  try {
    const rows = (await get(`${ORDERLY}/v1/public/info`))?.data?.rows ?? [];
    const p = Object.fromEntries(rows.filter((r) => r?.symbol && Number(r.funding_period) > 0).map((r) => [r.symbol, Number(r.funding_period)]));
    if (Object.keys(p).length) {
      try { await kv.put(PERIODS_KEY, JSON.stringify({ at: now, p })); } catch { /* best-effort */ }
      return p;
    }
  } catch { /* the last list */ }
  return hit?.p ?? null;
}

/** true = outside the coin's own p25–p75 of settled rates, false = inside, null = its history wasn't read. */
export async function outsideRange(kv, quote, { get = orderlyGet, now = Date.now(), waitMs = RANGE_WAIT_MS } = {}) {
  if (!quote?.symbol || typeof quote.rate !== "number") return null;
  let hit = await stored(kv, rangeKey(quote.symbol));
  if (!(Array.isArray(hit?.rates) && now - hit.at < FUNDING_KEEP_MS)) {
    let timer;
    const read = (async () => {
      const rows = (await get(`${ORDERLY}/v1/public/funding_rate_history?symbol=${quote.symbol}&page=1&size=100`))?.data?.rows ?? [];
      return rows.map((r) => Number(r?.funding_rate)).filter(Number.isFinite);
    })().catch(() => null);
    const rates = await Promise.race([read, new Promise((r) => { timer = setTimeout(() => r(null), waitMs); })]);
    clearTimeout(timer);
    if (!rates?.length) return null;
    hit = { at: now, rates };
    try { await kv.put(rangeKey(quote.symbol), JSON.stringify(hit), { expirationTtl: 86_400 }); } catch { /* best-effort */ }
  }
  return fundingStretched([...hit.rates, quote.rate]); // the test compares the LAST value: the rate now
}

/** COIN → outsideRange, only where it can decide something: funding past the floor on a coin the board didn't test. */
export async function outsideRanges(kv, board, coins, { mapOpts, ...deps } = {}) {
  const out = {};
  const ask = coins.map((coin) => quoteOf(board, coin)).filter((q) => q && Math.abs(q.fundingAnnualPct ?? 0) >= STRETCH_FLOOR_PCT_YR
    && !(board?.markets ?? []).some((m) => m?.coin === q.coin && typeof m.stretched === "boolean"));
  await mapLimit(ask, ORDERLY_CONCURRENCY, async (q) => { out[q.coin] = await outsideRange(kv, q, deps); }, mapOpts);
  return out;
}
