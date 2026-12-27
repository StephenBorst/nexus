// Price alerts: the runner (lab-api */5 cron, beside runMarketWatch). Rules: app/lib/priceAlerts.mjs.
// READS each wallet's alert list (`palert:{w}`, written only by routes-pricealerts.mjs) and Orderly's public 1-minute
// bars for the coins with an armed alert, once per coin per run (paced). WRITES only `palert:fired:{w}` (the runner
// never rewrites a list a person may be editing), its cursor and `palert:gone:v1`, then notifies. Trades, signs and moves nothing.
//
// Once: one run at a time (a lease), each alert claimed before it is sent (storage can be a minute behind), and the
// stamp saved BEFORE any send. A stamp that can't be read is never "not fired yet".
// Not lost: whatever couldn't be read holds the cursor, so the next run looks at the same minutes again (up to 6h). A
// message that didn't go out is owed on the stamp (`due`) and tried again for an hour.
// Not stuck: a market Orderly removed ends its alerts (`gone` on the stamp), and their owners are told once.
import { mergeFired, isArmed, crossedIn, alertMessage, alertGoneMessage, normChannels } from "../../app/lib/priceAlerts.mjs";
import { mapLimit, ORDERLY_CONCURRENCY } from "./orderlyGet.mjs";
import { readBars, goneMarkets } from "./alertBars.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { withLock, claimOnce, LockBusy, LOCK_KEYS } from "./lock.mjs";

export const PRICE_INDEX_KEY = "palert:index";
export const PRICE_CURSOR_KEY = "palert:cursor:v1";
export const PRICE_GONE_KEY = "palert:gone:v1"; // { COIN: { since, last, n } }: markets that look removed, until sure
export const priceListKey = (w) => `palert:${String(w).toLowerCase()}`;
export const priceFiredKey = (w) => `palert:fired:${String(w).toLowerCase()}`;
export const PRICE_WATCH_WALLETS_MAX = 500;
const MIN = 60_000;
const LOOKBACK_MAX_MS = 6 * 60 * MIN; // a cron that was down for hours still sees the wicks it missed (up to 6h)
const LEASE_MS = 9 * MIN;             // a run that died holds up one run at most
const RETRY_FOR_MS = 60 * MIN;        // after that a price alert is old news
const TELEGRAM_DOWN_AFTER = 3;        // this many wallets in one run it failed for = down: the rest wait for the next run
const WRITE_GAP_MS = 1100;            // storage takes one write a second to one key
// Removed = both of Orderly's answers say so (goneMarkets) on 3 runs in a row over ~10 minutes; one other answer starts again.
const GONE_CHECKS = 3, GONE_CONFIRM_MS = 9 * MIN, GONE_GAP_MS = 12 * MIN;

const isMap = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** Three stored documents, read so that a failure throws instead of reading as "none" (strictRead.mjs). */
export const readPriceIndex = (kv) => readJsonStrict(kv, PRICE_INDEX_KEY, { empty: [], isShape: Array.isArray });
export const readPriceList = (kv, w) => readJsonStrict(kv, priceListKey(w), { empty: [], isShape: Array.isArray });
export const readPriceFired = (kv, w) => readJsonStrict(kv, priceFiredKey(w), { empty: {}, isShape: isMap });

/**
 * One run, or { skipped } while another is still going.
 * @param {object} env
 * @param {(wallet: string, notif: object, opts: object) => Promise<{ telegram?: string }>} notify  appendNotification
 */
export async function runPriceWatch(env, notify, opts = {}) {
  try { return await withLock(env, LOCK_KEYS.priceWatch(), () => watch(env, notify, opts), { ttlMs: LEASE_MS, waitMs: 0 }); }
  catch (e) { if (e instanceof LockBusy) return { skipped: "another run is still going" }; throw e; }
}

/** The coins that are gone for sure, and the count so far for those that only look it. */
async function confirmedGone(kv, missing, now, getGone) {
  const before = await readJsonStrict(kv, PRICE_GONE_KEY, { empty: {}, isShape: isMap });
  const seen = missing.length ? await getGone(missing) : new Set();
  const next = {};
  for (const c of seen) {
    const p = before[c], running = p && now - p.last <= GONE_GAP_MS;
    next[c] = running ? { since: p.since, last: now, n: p.n + 1 } : { since: now, last: now, n: 1 };
  }
  if (JSON.stringify(next) !== JSON.stringify(before)) await kv.put(PRICE_GONE_KEY, JSON.stringify(next));
  return new Set(Object.keys(next).filter((c) => next[c].n >= GONE_CHECKS && now - next[c].since >= GONE_CONFIRM_MS));
}

const note = (a, stamp, now) => ({
  id: `price_${a.id}`,
  type: "price_alert",
  message: stamp.gone ? alertGoneMessage(a) : alertMessage(a, stamp),
  url: `/lab?tab=intel&market=${a.coin}`,
  coin: a.coin, level: a.level, alertId: a.id,
  ...(stamp.gone ? { endedAt: stamp.at } : { dir: a.dir, firedAt: stamp.at, firedPx: stamp.px }),
  createdAt: now,
  read: false,
});

async function watch(env, notify, { now = Date.now(), getBars = readBars, getGone = goneMarkets, mapOpts, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const kv = env.LAB_STORE;
  const wallets = (await readPriceIndex(kv)).slice(0, PRICE_WATCH_WALLETS_MAX);
  if (!wallets.length) return { wallets: 0, coins: 0, fired: 0 };
  const cursor = Number(await kv.get(PRICE_CURSOR_KEY)) || 0;
  const from = Math.max(cursor ? cursor - 2 * MIN : now - 15 * MIN, now - LOOKBACK_MAX_MS);

  let held = 0; // wallets or alerts this run couldn't finish: the cursor stays for them
  const by = new Map(); // wallet → { fired, armed[], due[] }
  for (const w of wallets) {
    try {
      const fired = await readPriceFired(kv, w);
      const all = mergeFired(await readPriceList(kv, w), fired);
      const armed = all.filter(isArmed), due = all.filter((a) => fired[a.id]?.due);
      if (armed.length || due.length) by.set(w, { fired, armed, due });
    } catch (e) { held++; console.error(`[price-watch] ${w.slice(0, 10)} unread:`, String(e?.message || e)); }
  }
  const coinList = [...new Set([...by.values()].flatMap((x) => x.armed.map((a) => a.coin)))];
  const barsBy = new Map();
  await mapLimit(coinList, ORDERLY_CONCURRENCY, async (c) => { barsBy.set(c, await getBars(c, from, now, 1)); }, mapOpts);
  const missing = coinList.filter((c) => !barsBy.get(c)?.length);
  let gone = new Set();
  try { gone = await confirmedGone(kv, missing, now, getGone); } catch (e) { console.error("[price-watch] removed-market check failed:", String(e?.message || e)); }

  let firedN = 0, ended = 0, owed = 0, telegramDown = 0;
  for (const [w, { fired, armed, due }] of by) {
    const next = { ...fired };
    const save = async () => { try { await kv.put(priceFiredKey(w), JSON.stringify(next)); } catch { await sleep(WRITE_GAP_MS); await kv.put(priceFiredKey(w), JSON.stringify(next)); } };
    let sends = 0;
    /** Send what this stamp still owes, and leave on it only what didn't go. */
    const deliver = async (a) => {
      const { due: was, dueAt = now, ...stamp } = next[a.id];
      next[a.id] = stamp;
      const ch = normChannels(a.channels), telegramOnly = was === "telegram";
      if (telegramOnly && !ch.telegram) return;
      if (was && now - dueAt > RETRY_FOR_MS) { console.error(`[price-watch] gave up on ${a.id} (${was}) after an hour`); return; }
      const wait = ch.telegram && telegramDown >= TELEGRAM_DOWN_AFTER;
      let left = wait ? "telegram" : null;
      if (!(telegramOnly && wait)) {
        if (sends++) await sleep(WRITE_GAP_MS);
        try {
          const r = await notify(w, note(a, stamp, now), telegramOnly ? { list: false, push: false, telegram: true } : { push: ch.phone, telegram: ch.telegram && !wait });
          if (r?.telegram === "retry") { left = "telegram"; telegramDown++; }
          if (!telegramOnly) stamp.gone ? ended++ : firedN++;
        } catch (e) { left = "all"; console.error(`[price-watch] notify ${w.slice(0, 10)} failed`, String(e?.message || e)); } // the list refused it: nothing was sent
      }
      if (left) { next[a.id] = { ...stamp, due: left, dueAt }; owed++; }
    };
    try {
      const news = [];
      for (const a of armed) {
        const hit = crossedIn(a, barsBy.get(a.coin)); // no bars = stays armed, looked at again next run
        if (!hit && !gone.has(a.coin)) continue;
        if (!(await claimOnce(env, LOCK_KEYS.priceAlert(w, a.id)))) { held++; continue; } // sent minutes ago: that stamp just isn't visible yet
        next[a.id] = hit ? { at: hit.at, px: hit.px } : { at: now, gone: true };
        news.push(a);
      }
      if (news.length) await save();
      const saved = JSON.stringify(next);
      for (const a of [...due, ...news]) await deliver(a);
      if (JSON.stringify(next) !== saved) { if (news.length) await sleep(WRITE_GAP_MS); await save(); }
    } catch (e) { held++; console.error(`[price-watch] ${w.slice(0, 10)} failed:`, String(e?.message || e)); }
  }
  // A coin whose bars couldn't be read keeps the cursor where it was, so the next run re-reads the minutes it missed
  // (up to LOOKBACK_MAX_MS). Re-reading is safe: a fired alert never fires twice.
  const unread = missing.filter((c) => !gone.has(c));
  if (!unread.length && !held) await kv.put(PRICE_CURSOR_KEY, String(now));
  return { wallets: by.size, coins: coinList.length, fired: firedN, ended, owed, held, unread };
}
