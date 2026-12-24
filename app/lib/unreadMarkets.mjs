// ── A market our strategies trade that has gone unread: who it touches, and what the owner is told (borst 2026-12-24) ────
// Orderly delisted WLD on 2026-12-23. Nothing broke and nothing said so, and xs_regime_momo could never trade again. So the
// owner's hourly Telegram job (opsDigest.mjs) now looks at every market a RUNNING strategy trades, and says it once when
// one has had no reading for UNREAD_AFTER_MS, naming the strategies that can't trade at all without it.
//
// Pure: no fetch, no KV. The reads are lab-api's (workers/nexus-lab-api/unreadMarkets.mjs). Tested in unreadMarkets.test.mjs.
// It alerts and nothing else: a strategy is still stopped by hand (readPipeline.mjs `status`).

const H = 3_600_000;
export const UNREAD_AFTER_MS = 12 * H;
const NAMES_MAX = 6;

const newest = (rows) => { let t = null; for (const r of rows || []) { const x = Number(r?.t); if (Number.isFinite(x) && (t == null || x > t)) t = x; } return t; };

/** When a market was last fully read, from the two series the brain records every hour: its price row and its closed candle
 *  (`t` = the candle's open). The older of the two, since a strategy needs both. null = one of them was never recorded. */
export function lastReadAt(oiRows, candleRows) {
  const o = newest(oiRows), c = newest(candleRows);
  return o == null || c == null ? null : Math.min(o, c + H);
}

/** Every market these strategies need: the ones they trade, and the ones their group is built from. */
export const watchedMarkets = (strategies) => [...new Set(strategies.flatMap((s) => [...s.markets, ...(s.group?.markets || [])]))].sort();

/**
 * The markets with no reading for UNREAD_AFTER_MS, and what each one does to the strategies that use it.
 *   stuck = can't trade at all now: every market it trades is unread, or its group has too few left to make a value
 *   skip  = keeps trading its other markets
 * @param {Array<{ name: string, markets: string[], group?: { markets: string[], min: number } | null }>} strategies running ones only
 * @param {Record<string, number | null | undefined>} lastRead symbol → when it was last read; null = never; undefined = the
 *   record couldn't be read, so nothing is claimed about it (`failed`)
 */
export function unreadMarkets(strategies, lastRead, now) {
  const watched = watchedMarkets(strategies);
  const failed = watched.filter((m) => lastRead[m] === undefined);
  const gone = new Set(watched.filter((m) => lastRead[m] !== undefined && (lastRead[m] === null || now - lastRead[m] > UNREAD_AFTER_MS)));
  const isStuck = (s) => s.markets.every((m) => gone.has(m)) || (!!s.group && s.group.markets.filter((m) => !gone.has(m)).length < s.group.min);
  const rows = [...gone].map((market) => {
    const users = strategies.filter((s) => s.markets.includes(market) || s.group?.markets.includes(market));
    return { market, lastReadAt: lastRead[market], stuck: users.filter(isStuck).map((s) => s.name), skip: users.filter((s) => !isStuck(s)).map((s) => s.name) };
  });
  return { rows, failed };
}

const coin = (m) => m.replace(/^PERP_/, "").replace(/_USDC$/, "");
const names = (list) => (list.length > NAMES_MAX ? `${list.slice(0, NAMES_MAX).join(", ")} and ${list.length - NAMES_MAX} more` : list.join(", "));
const utc = (t) => new Date(t).toISOString().slice(0, 16).replace("T", " ");

/** One unread market in one or two sentences. */
export function unreadLine(r, now) {
  const since = r.lastReadAt == null ? "it has never been read" : `not read since ${utc(r.lastReadAt)} UTC (${Math.floor((now - r.lastReadAt) / H)}h)`;
  const why = r.delisted ? "Orderly has delisted it, " : "";
  const stuck = r.stuck.length ? ` Can't trade at all without it: ${names(r.stuck)}. Stop ${r.stuck.length === 1 ? "it" : "them"} or fix the read.` : "";
  const skip = r.skip.length ? ` ${r.skip.length} running ${r.skip.length === 1 ? "strategy skips" : "strategies skip"} it and ${r.skip.length === 1 ? "trades its" : "trade their"} other markets.` : "";
  const btc = r.market === "PERP_BTC_USDC" ? " Several strategies also take their trend from BTC: treat them all as waiting." : "";
  const check = r.delisted ? "" : " Not confirmed as delisted, so check the brain's logs.";
  return `${coin(r.market)}: ${why}${since}.${stuck}${skip}${btc}${check}`;
}

/**
 * What changed since the last run, once each: a market gone unread, a strategy newly stuck on it, a delisting confirmed, or
 * the market being read again. `prev` = unreadState() of the last run (null = no run before this one: only what is stuck now).
 */
export function unreadAlerts(prev, found, now) {
  if (!found) return [];
  const out = [], here = new Set(found.rows.map((r) => r.market));
  for (const r of found.rows) {
    const was = prev?.[r.market];
    const news = !prev ? r.stuck.length > 0 : !was || (r.delisted && !was.delisted) || r.stuck.some((n) => !was.stuck.includes(n));
    if (news) out.push({ key: `unread:${r.market}`, text: unreadLine(r, now) });
  }
  for (const m of Object.keys(prev || {})) {
    if (!here.has(m) && found.watched.includes(m) && !found.failed.includes(m)) out.push({ key: `unread:${m}:OK`, text: `${coin(m)} is being read again.` });
  }
  return out;
}

/** What the next run compares with. A market whose record couldn't be read this run keeps what was known about it, and so does
 *  everything when the whole check failed: neither is ever taken for "read again" or alerted twice. */
export function unreadState(prev, found) {
  if (!found) return prev ?? null;
  const kept = Object.fromEntries(Object.entries(prev || {}).filter(([m]) => found.failed.includes(m)));
  return { ...kept, ...Object.fromEntries(found.rows.map((r) => [r.market, { delisted: !!r.delisted || !!prev?.[r.market]?.delisted, stuck: r.stuck }])) };
}
