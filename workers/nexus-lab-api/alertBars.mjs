// Orderly's public bars for price alerts (priceWatch.mjs) and their share card (routes-alertshare.mjs). One
// /tv/history read; every caller paces its fan-out (mapLimit). Read-only. A refused or empty read = [] (the caller
// then fires nothing / draws "couldn't read"), never a guess.
import { orderlyGet } from "./orderlyGet.mjs";
import { absentFromList, answersWithoutMarket } from "../nexus-agent-exec/delisted.mjs";

const ORDERLY = "https://api-evm.orderly.org";
// The coins an alert can be set on (marketRead.mjs marketCoin takes the same). It used to want two letters, so S and M had no alerts.
const COIN_RE = /^[A-Z0-9]{1,15}$/;

/** Bars [{t (ms, bar open), o, h, l, c}] oldest first. resolution: 1 | 15 | 60 … (minutes). */
export async function readBars(coin, fromMs, toMs, resolution = 1, { get = orderlyGet } = {}) {
  const c = String(coin || "").toUpperCase();
  if (!COIN_RE.test(c)) return [];
  const url = `${ORDERLY}/tv/history?symbol=PERP_${c}_USDC&resolution=${resolution}&from=${Math.floor(fromMs / 1000)}&to=${Math.ceil(toMs / 1000)}`;
  try {
    const d = await get(url);
    if (!d || d.s !== "ok" || !Array.isArray(d.t)) return [];
    const out = [];
    for (let i = 0; i < d.t.length; i++) {
      const t = Number(d.t[i]) * 1000, o = Number(d.o?.[i]), h = Number(d.h?.[i]), l = Number(d.l?.[i]), cl = Number(d.c?.[i]);
      if (Number.isFinite(t) && h > 0 && l > 0 && cl > 0) out.push({ t, o, h, l, c: cl });
    }
    return out.sort((a, b) => a.t - b.t);
  } catch { return []; }
}

/** The coin's mark now (Orderly public futures row), or null. */
export async function readMark(coin, { get = orderlyGet } = {}) {
  const c = String(coin || "").toUpperCase();
  if (!COIN_RE.test(c)) return null;
  try {
    const d = await get(`${ORDERLY}/v1/public/futures/PERP_${c}_USDC`);
    const m = Number(d?.data?.mark_price);
    return m > 0 ? m : null;
  } catch { return null; }
}

/**
 * Which of these coins Orderly has no market for: the whole market list came back without it AND the market's own address says so
 * (an answer with no data, or "invalid symbol"). A refused, short or odd reply = not gone, never a guess. The agent's own two witnesses.
 * @returns {Promise<Set<string>>}
 */
export async function goneMarkets(coins, { get = orderlyGet } = {}) {
  const gone = new Set();
  try {
    const list = coins.length ? await get(`${ORDERLY}/v1/public/info`) : null;
    for (const c of coins) {
      const symbol = `PERP_${c}_USDC`;
      if (!COIN_RE.test(c) || !absentFromList(list, symbol)) continue;
      try {
        const d = await get(`${ORDERLY}/v1/public/futures/${symbol}`, { httpErrors: "return" });
        if (answersWithoutMarket(d) || (d?.success === false && d.code === -1005)) gone.add(c);
      } catch { /* not seen this time */ }
    }
  } catch { /* the list didn't load: nothing is gone */ }
  return gone;
}
