// ── The graded events a paper config's parity is checked against ────────────────────────────────────
// One copy for GET /agent/:a/parity and the 30-trade judge (paperJudge.mjs): the same KV series the scoreboard
// reads, the same axis generator (axisbt AXES), per coin in the config. Read-only.
import { AXES, priceByHour, btcRegimeByHour, priceSeries, candlesByHour } from "./axisbt.mjs";
import { READ_SERIES, seriesFor, REGISTERED_READ_MODE, GROUP_READS } from "./registeredReadLive.mjs";
import { historyReader } from "./histArchive.mjs";
import { BASKET_COINS, basketContext } from "./relativeReversal.mjs";
import { BASIS_GROUP_COINS, BASIS_GROUP_READS, basisGroupContext } from "./basisRelativeFade.mjs";
import { XS_READS, xsContext } from "./xsRegimeMomo.mjs";

const coinOf = (s) => String(s).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");

/** @returns {Promise<Array<{coin:string, t:number, side:string}>>} */
export async function parityEvents(kv, config, axis) {
  const gen = AXES.find((a) => a.name === axis)?.gen;
  if (!gen) return [];
  // A series that can't be read throws (strictRead.mjs): parity is then unread, never a DRIFT on missing events.
  // Archive + window (histArchive.mjs), the scoreboard's own history: a graded event never leaves parity by rolling off.
  const readJson = historyReader(kv);
  if (config?.signalMode === REGISTERED_READ_MODE) return registeredReadEvents(readJson, config, gen);
  const coins = [...new Set((config?.symbols || []).map(coinOf))];
  const events = [];
  for (const coin of coins) {
    const [oiHist, basisHist, cvdHist, smHist, liqHist, candleHist] = await Promise.all([
      readJson(`oi:hist:PERP_${coin}_USDC`),
      axis === "level_reclaim" || axis === "oi_div_reversal_4h" ? [] : readJson(`basis:hist:${coin}`), // oi_div reads oi:hist only
      axis === "basis_x_cvd" ? readJson(`cvd:hist:${coin}`) : [],
      axis === "basis_x_smart" ? readJson(`sm:hist:${coin}`) : [],
      axis === "basis_x_liqflush" ? readJson(`liq:hist:${coin}`) : [],
      axis === "level_reclaim" ? readJson(`candle:hist:PERP_${coin}_USDC`) : [],
    ]);
    const cs = { coin, oiHist, basisHist, cvdHist, smHist, liqHist, candleHist };
    for (const e of gen(cs, priceByHour(oiHist), {}) || []) events.push({ coin, t: e.t, side: e.side });
  }
  return events;
}

// A REGISTERED_READ config (house paper runs, registeredReadLive.mjs) trades any registered read, so its parity events
// come from every series the scoreboard loads (READ_SERIES, the same KV keys), called as axisbt buildEvents calls the
// generator: a coin needs an OI price spine, and BTC's set is the context (btc_lead_lag reads it). Only the config's
// coins are returned; BTC is read for context whether or not it is traded. A group read (relative_reversal, xs_regime_momo)
// also reads the 11 main-card coins for its median or ranking, as the scoreboard builds it (every hour, no `asOf`: the graded view).
async function registeredReadEvents(readJson, config, gen) {
  const coins = [...new Set((config?.symbols || []).map(coinOf))];
  const load = async (coin) => {
    const cs = { coin };
    for (const k of seriesFor(config?.read)) cs[k] = await readJson(READ_SERIES[k](coin));
    return cs;
  };
  const sets = [];
  for (const coin of coins) sets.push(await load(coin));
  const btcCs = sets.find((c) => c.coin === "BTC") || (await load("BTC"));
  const btcSeries = priceSeries(btcCs);
  const ctx = { btcMap: btcRegimeByHour(btcSeries), btcPrice: priceByHour(btcSeries), btcCandles: candlesByHour(btcCs.candleHist) };
  if (GROUP_READS.includes(config?.read)) {
    const basket = [];
    for (const c of BASKET_COINS) basket.push(sets.find((s) => s.coin === c) || (c === "BTC" ? btcCs : await load(c)));
    if (XS_READS.includes(config.read)) ctx.xs = xsContext(basket).xs;
    else ctx.basket24 = basketContext(basket).basket24;
  }
  if (BASIS_GROUP_READS.includes(config?.read)) {
    // the nine basis coins, read as the scoreboard reads them (basisRelativeFade.mjs; ARB / WLD carry no basis)
    const group = [];
    for (const c of BASIS_GROUP_COINS) group.push(sets.find((s) => s.coin === c) || (c === "BTC" ? btcCs : await load(c)));
    ctx.basisGroup = basisGroupContext(group).basisGroup;
  }
  const events = [];
  for (const cs of sets) {
    const pmap = priceByHour(cs.oiHist);
    if (pmap.size < 2) continue;
    for (const e of gen(cs, pmap, ctx) || []) if (e && (e.side === "LONG" || e.side === "SHORT")) events.push({ coin: cs.coin, t: e.t, side: e.side });
  }
  return events;
}
