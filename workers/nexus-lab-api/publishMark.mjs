// ── The market price at the moment a call is published ───────────────────────────────────────
// gradeCall decides whether a call's entry was "the market" when it was posted. Without a recorded
// price it can only ask whether the entry sits inside the posting HOUR's range, and an hourly range
// leaves up to an hour of hindsight: a caller could post at 14:50 with the entry at 14:05's low and
// be graded as filled. So the first publish reads Orderly's live mark for that market and the
// registry keeps it (callLock.mjs `publishMark`). gradeCall then fills a call at the post only if
// its entry is within ENTRY_AT_MARK_PCT of that mark; any other entry waits for a later hour to
// trade it, as before. A publish is never blocked on Orderly: a read that fails leaves no mark, and the
// call waits for a later minute to trade its entry (`markUnread`, 2027-01-01).
// `last` = the last traded price (Orderly's newest 1-minute bar): the grade runs on traded prices, and on a
// thin market those can sit a little off the mark, so the fill is the worst of entry, mark and last trade.
import { orderlyGet } from "./orderlyGet.mjs";
import { normalizeSymbol } from "./logic.mjs";
import { atMark } from "../../app/lib/entryAtMark.mjs";

const ORDERLY = "https://api-evm.orderly.org";
/** At most this many markets get a mark per save (each is one Orderly read on the save's path). */
export const MAX_MARKS_PER_SAVE = 5;
/** A newest bar older than this says nothing about the price now. */
export const LAST_TRADE_MAX_AGE_S = 180;

/**
 * Orderly's mark price for a call's market and, when it traded in the last few minutes, its last trade. null when the mark can't
 * be read, or when the two are further apart than the band (no one price to fill at). Never throws.
 * @returns {Promise<{px:number, at:number, src:"orderly-mark", last?:number}|null>}
 */
export async function readPublishMark(symbol, { fetchImpl = globalThis.fetch, sleep, now = Date.now, log } = {}) {
  const perp = normalizeSymbol(symbol);
  if (!perp) return null;
  try {
    const opts = { tries: 2, fetchImpl, ...(sleep ? { sleep } : {}), ...(log ? { log } : {}) };
    const sec = Math.floor(now() / 1000), sym = encodeURIComponent(perp);
    const [body, bars] = await Promise.all([
      orderlyGet(`${ORDERLY}/v1/public/futures/${sym}`, opts),
      orderlyGet(`${ORDERLY}/tv/history?symbol=${sym}&resolution=1&from=${sec - 600}&to=${sec}`, opts).catch(() => null),
    ]);
    const px = Number(body?.data?.mark_price);
    if (!(px > 0) || !Number.isFinite(px)) return null;
    const n = Array.isArray(bars?.t) ? bars.t.length - 1 : -1, close = Number(bars?.c?.[n]);
    const last = n >= 0 && sec - Number(bars.t[n]) <= LAST_TRADE_MAX_AGE_S && close > 0 && Number.isFinite(close) ? close : null;
    if (last != null && !atMark(last, px)) return null;
    return { px, at: now(), src: "orderly-mark", ...(last != null ? { last } : {}) };
  } catch {
    return null;
  }
}

/**
 * Marks for the calls a save publishes for the first time: { [id]: mark }. One read per market
 * (up to MAX_MARKS_PER_SAVE markets, in the order the calls appear); calls past that, or whose read
 * failed, get null: asked for and not read.
 * @param {object[]} incoming the save's calls · @param {string[]} ids the ids it publishes anew
 * @param {(symbol:string)=>Promise<object|null>} readMark
 */
export async function marksForPublishes(incoming, ids, readMark) {
  if (typeof readMark !== "function" || !ids?.length) return {};
  const want = new Set(ids), out = {};
  const bySym = new Map();                       // perp → the ids published on it
  for (const t of Array.isArray(incoming) ? incoming : []) {
    if (!t || !want.has(t.id)) continue;
    const perp = normalizeSymbol(t.symbol);
    if (!perp) continue;
    if (!bySym.has(perp)) { if (bySym.size >= MAX_MARKS_PER_SAVE) { out[t.id] = null; continue; } bySym.set(perp, []); }
    bySym.get(perp).push(t.id);
  }
  for (const [perp, list] of bySym) {          // sequential: a handful of reads, kind to the 10 req/s limit
    const m = await readMark(perp);
    for (const id of list) out[id] = m && Number(m.px) > 0 ? { px: Number(m.px), at: Number(m.at), src: m.src, ...(Number(m.last) > 0 ? { last: Number(m.last) } : {}) } : null;
  }
  return out;
}
