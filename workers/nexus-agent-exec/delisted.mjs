// A market Orderly has delisted (borst 2026-12-22, before WLD's delisting on 2026-12-23 08:00 UTC).
//
// Orderly answers a delisted market with HTTP 200 `{ success: true, timestamp }` and NO `data` (read live 2026-12-22 on
// FTM, MATIC, AI16Z, BLUR), and drops it from GET /v1/public/info. A PAPER position left in one had no price left to
// move, so its stop and target could never fire: it sat until its max hold (168h), kept its run from trading, and its
// row's funding couldn't be read (a HELD verdict). exec now closes it at the last mark it read, reason DELISTED.
//
// It must never close a healthy position because Orderly had a bad minute, so BOTH must hold, on every check:
//   1. the market's own endpoint answers 2xx with that exact shape, and
//   2. the full market list answers 2xx, is a real list, and doesn't carry the market.
// for DELIST_CONFIRM_MS, at least DELIST_MIN_CHECKS checks, none further apart than DELIST_MAX_GAP_MS. ANY other answer (a
// price, 429, 5xx, timeout, challenge page, error body, short list) starts the count again from zero.
// Only a PAPER position is closed by this. A live one is settled by Orderly itself: its owner and ops are told, and no live entry
// opens in a market both witnesses call gone (2026-12-26, index.js livePrice / noPrice).
import { OrderlyError } from "../nexus-lab-api/orderlyGet.mjs";

export const DELIST_CONFIRM_MS = 10 * 60_000;
export const DELIST_MIN_CHECKS = 10;            // exec ticks once a minute
export const DELIST_MAX_GAP_MS = 3 * 60_000;    // a stalled worker can't turn two looks into ten minutes
export const MIN_LISTED = 50;                   // 145 listed on 2026-12-22: a shorter "list" isn't the market list
const ALWAYS_LISTED = ["PERP_BTC_USDC", "PERP_ETH_USDC"];

/** A read Orderly refused or never answered (429, timeout, challenge page): it says nothing about the market. */
export const refusedRead = (e) => e instanceof OrderlyError;

/** GET /v1/public/futures/{symbol}, a 2xx body: Orderly's answer for a market it no longer has. */
export const answersWithoutMarket = (body) =>
  !!body && typeof body === "object" && !Array.isArray(body) && body.success === true && body.data == null && body.code == null;

/** GET /v1/public/info, a 2xx body: true only when it is the whole market list and `symbol` isn't on it. */
export function absentFromList(body, symbol) {
  const rows = body?.success === true ? body.data?.rows : null;
  if (!symbol || !Array.isArray(rows) || rows.length < MIN_LISTED) return false;
  const listed = new Set(rows.map((r) => r?.symbol));
  return ALWAYS_LISTED.every((s) => listed.has(s)) && !listed.has(symbol);
}

/**
 * Both witnesses, now. `get(path)` must THROW on anything but a 2xx JSON answer; a throw = false (not seen), never a guess.
 * The list is asked for only once the market's own answer has the shape.
 */
export async function delistedNow(symbol, get) {
  try {
    if (!answersWithoutMarket(await get(`/v1/public/futures/${symbol}`))) return false;
    return absentFromList(await get("/v1/public/info"), symbol);
  } catch { return false; }
}

/** The running count kept on the position (`pos.delist`): { since, last, n }, or null the moment a check doesn't hold. */
export function nextDelist(prev, seen, now) {
  if (!seen) return null;
  const running = prev && Number.isFinite(prev.since) && Number.isFinite(prev.last) && now >= prev.last && now - prev.last <= DELIST_MAX_GAP_MS;
  return running ? { since: prev.since, last: now, n: (Number(prev.n) || 0) + 1 } : { since: now, last: now, n: 1 };
}

export const delistConfirmed = (d) => !!d && d.n >= DELIST_MIN_CHECKS && d.last - d.since >= DELIST_CONFIRM_MS;
