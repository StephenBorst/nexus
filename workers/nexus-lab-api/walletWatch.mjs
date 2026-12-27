// Follow a wallet's moves (2026-11-14, borst: "follow a wallet's moves"). A trader who stars a tracked wallet on Smart
// Money (POST /smart/watchlist, sm:wl:{caller}) gets a note when that wallet opens or closes a position: the bell, plus
// the phone under the `wallets` push switch (OFF by default) and Telegram when linked (appendNotification). Every note
// carries the wallet's graded record (X-Ray tier from its tracked snapshots), so you know whether it's worth hearing.
//
// Source: sm:ord:events, the OPEN/CLOSE diff of the Orderly wallets on the Smart Money board (routes-smart.mjs
// updateOrderlyFeed, built hourly). Runner on lab-api's */5 cron: READS the events, its own cursor and every saved
// watchlist; WRITES only its cursor + the notes. The first run only sets the cursor (nothing old replays). Trades, signs
// and moves nothing.
//
// Reliability (2026-12-27, walletWatch + storageReliability tests): everything is read before the cursor moves, and anything
// unread throws, so the moves wait for the next run instead of being skipped for good. One run at a time (NexusLock), each note
// claimed once. The lists are found by their own keys: the index they used to be found through held 500 people and dropped the rest.
import { xrayTrack } from "./logic.mjs";
import { listAllKeys } from "./kvList.mjs";
import { readJsonStrict, readSeriesStrict } from "./strictRead.mjs";
import { withLock, LOCK_KEYS, LockBusy, LockError, claimOnce } from "./lock.mjs";

export const WL_PREFIX = "sm:wl:";
const RETIRED_INDEX = "sm:wl:index"; // still stored: its entries are the watchers themselves, never a watchlist
export const CURSOR_KEY = "sm:follow:cursor:v1";
export const NOTES_PER_WALLET_RUN = 5;

const short = (a) => `${String(a).slice(0, 6)}…${String(a).slice(-4)}`;
const usdK = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}k` : `$${Math.round(v)}`);
const fmtPx = (v) => `$${Number(v).toLocaleString("en-US", { maximumFractionDigits: Number(v) >= 100 ? 2 : 4 })}`;

/**
 * Every saved watchlist: [{ caller, watch: [addresses, lower case] }]. `strict` = the first list that can't be read throws (the move
 * alerts: a person must not be skipped in silence); otherwise it is left out and counted in `unread` (the sweeps).
 */
export async function readWatchlists(kv, { strict = false } = {}) {
  const lists = [];
  let unread = 0;
  for (const { name } of await listAllKeys(kv, WL_PREFIX)) {
    if (name === RETIRED_INDEX) continue;
    const caller = name.slice(WL_PREFIX.length);
    try {
      const watch = (await readSeriesStrict(kv, name)).filter((a) => /^0x[a-f0-9]{40}$/i.test(a)).map((a) => a.toLowerCase());
      lists.push({ caller, watch });
    } catch (e) {
      // One that doesn't parse can never be read again: it must not hold everyone's alerts for good.
      if (strict && !/corrupt/.test(String(e?.message))) throw e;
      unread++; console.error("[watchlist] not read:", String(e?.message || e));
    }
  }
  return { lists, unread };
}

/** The events newer than the cursor, oldest first, and the next cursor. First run (cursor null): none, cursor = newest. */
export function newEvents(events, cursor) {
  const list = (Array.isArray(events) ? events : []).filter((e) => e && e.addr && Number.isFinite(Number(e.ts)));
  const newest = list.reduce((m, e) => Math.max(m, Number(e.ts)), cursor ?? 0);
  if (cursor == null) return { fresh: [], cursor: newest };
  return { fresh: list.filter((e) => Number(e.ts) > cursor).sort((a, b) => a.ts - b.ts), cursor: newest };
}

/** "CONSISTENT tier over 21 tracked days" | "no tracked record yet" | "couldn't be read just now". */
export function recordWords(track) {
  if (track === "unread") return "couldn't be read just now";
  if (!track || !track.tier) return "no tracked record yet";
  const days = Number(track.daysTracked);
  return `${track.tier} tier${Number.isFinite(days) && days > 0 ? ` over ${days} tracked day${days === 1 ? "" : "s"}` : ""}`;
}

/** The note's text: the move, then the wallet's graded record. Never "copy this". */
export function moveMessage(ev, track) {
  const verb = ev.type === "OPEN" ? "opened" : "closed";
  const size = Number(ev.szUsd) > 0 ? `${usdK(Number(ev.szUsd))} ` : "";
  const at = Number(ev.price) > 0 ? ` at ${fmtPx(ev.price)}` : "";
  return `${short(ev.addr)} ${verb} a ${size}${String(ev.side).toLowerCase()} on ${ev.sym}${ev.type === "OPEN" ? at : ""}. Its record: ${recordWords(track)} (X-Ray).`;
}

/**
 * @param {object} env
 * @param {(wallet: string, notif: object) => Promise<unknown>} notify  appendNotification
 * @param {{ readHist: (address: string) => Promise<object[]>, now?: number }} deps
 */
export async function runWalletWatch(env, notify, deps = {}) {
  const run = () => walletPass(env, notify, deps);
  try { return await withLock(env, LOCK_KEYS.walletWatch(), run, { ttlMs: 240_000, waitMs: 0 }); }
  catch (e) {
    if (e instanceof LockBusy) return { events: 0, sent: 0, skipped: "busy" };
    if (!(e instanceof LockError)) throw e;
    console.error("[push] wallet watch: lock out of reach, running without it:", String(e?.message || e));
    return run();
  }
}

async function walletPass(env, notify, { readHist, now = Date.now() } = {}) {
  const kv = env.LAB_STORE;
  const [events, cursor] = await Promise.all([readSeriesStrict(kv, "sm:ord:events"), readJsonStrict(kv, CURSOR_KEY, { isShape: Number.isFinite })]);
  const { fresh, cursor: next } = newEvents(events, cursor);
  const watchers = new Map(); // mover → callers
  if (fresh.length) {
    const movers = new Set(fresh.map((e) => String(e.addr).toLowerCase()));
    for (const { caller, watch } of (await readWatchlists(kv, { strict: true })).lists) {
      for (const k of watch) {
        if (!movers.has(k)) continue;
        if (!watchers.has(k)) watchers.set(k, []);
        watchers.get(k).push(caller);
      }
    }
  }
  // Everything needed is in hand: only now is this run's place saved. Before anything is sent: a crash loses a note, never repeats one.
  if (next !== cursor) await kv.put(CURSOR_KEY, JSON.stringify(next));
  if (!fresh.length) return { events: 0, sent: 0 };
  if (!watchers.size) return { events: fresh.length, sent: 0 };

  const tracks = new Map();
  for (const m of watchers.keys()) {
    try { const h = await readHist(m); tracks.set(m, h && h.length >= 2 ? xrayTrack(h) : null); } catch { tracks.set(m, "unread"); }
  }
  const perCaller = new Map();
  let sent = 0;
  for (const ev of fresh) {
    const m = String(ev.addr).toLowerCase();
    for (const caller of watchers.get(m) ?? []) {
      const n = perCaller.get(caller) ?? 0;
      if (n >= NOTES_PER_WALLET_RUN) continue;
      perCaller.set(caller, n + 1);
      const id = `wallet_${m}_${ev.sym}_${ev.side}_${ev.type}_${ev.ts}`;
      if (!(await claimOnce(env, LOCK_KEYS.walletMove(caller, id)))) continue; // a run that still reads the old place has it
      try {
        await notify(caller, {
          id,
          type: "wallet_move",
          message: moveMessage(ev, tracks.get(m)),
          url: `/analyze?address=${m}`,
          createdAt: now,
        });
        sent++;
      } catch (e) { console.error("[push] wallet move not sent:", String(e?.message || e)); /* one failed note never stops the rest */ }
    }
  }
  return { events: fresh.length, sent };
}
