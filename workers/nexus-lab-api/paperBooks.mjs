// ── Orderly's order books, once a minute, and what each closed paper trade would have lost to slippage (borst 2026-12-25) ──
// Rules: app/lib/bookCost.mjs. Two jobs on the minute cron:
//   every minute   the top of each traded coin's book → pbook:snap:{minute} in LAB_STORE. One key a minute, never read back before it is
//                  written, kept SNAP_DAYS: longer than a paper trade can stay open (168h).
//   hourly, :46    each closed paper trade opened since the books began → what its two legs cost, once, into pbook:fills:{2026Q4}. Never
//                  trimmed, never rewritten.
// Read-only at Orderly (one public socket, no key). READS the bots' records and writes only pbook:*: exec, the ledger, the judge and
// every published number know nothing of it. Shown beside the record on /proof (routes-story.mjs).
import { connectWs, readQuotes } from "../nexus-carry-engine/carryQuotes.mjs";
import { NEAR_MIN, bookKey, compactBook, crossBps, exitOrders, legSizes, minuteOf } from "../../app/lib/bookCost.mjs";
import { BASKET_COINS } from "./relativeReversal.mjs";
import { chunkOf } from "./histArchive.mjs";
import { readJsonStrict, readSeriesStrict, SeriesUnread } from "./strictRead.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { json } from "./shared.mjs";

export const BOOK_COINS = BASKET_COINS;                  // what every paper bot trades (a delisted one is refused by Orderly and skipped)
export const SNAP_DAYS = 9, FILLS_RUN_MINUTE = 46;       // after the :44 ledger
export const MIN_BOOKS = 9;                              // of 11: fewer is a failed minute
export const FILLS_PER_RUN = 300;
export const GIVE_UP_MS = 2 * 3600_000;                  // a minute with no book is final by then
export const STATE_KEY = "pbook:state:v1";
export const snapKey = (minute) => `pbook:snap:${minute}`;
export const fillsKey = (chunk) => `pbook:fills:${chunk}`;

const isDoc = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const why = (e) => String(e?.message || e).slice(0, 120);
const coinOf = (symbol) => String(symbol || "").replace(/^PERP_/, "").replace(/_USDC$/, "");

/** One minute's books. ok = enough of them were read for the job to be stamped. */
export async function snapBooks(env, { now = Date.now(), connect = connectWs, timeoutMs } = {}) {
  const books = await readQuotes(BOOK_COINS, { connect, read: compactBook, ...(timeoutMs ? { timeoutMs } : {}) });
  const n = Object.keys(books).length;
  if (n) await env.LAB_STORE.put(snapKey(minuteOf(now)), JSON.stringify(books), { expirationTtl: SNAP_DAYS * 86_400 });
  return { ok: n >= MIN_BOOKS, n };
}

/** The coin's book at that minute, else the nearest one. Null = there is none. THROWS when a stored minute can't be read. */
async function bookNear(kv, cache, coin, minute) {
  for (let d = 0; d <= NEAR_MIN; d++) for (const m of d ? [minute + d, minute - d] : [minute]) {
    if (!cache.has(m)) cache.set(m, await readJsonStrict(kv, snapKey(m), { empty: {}, isShape: isDoc }));
    const book = cache.get(m)[coin];
    if (book) return { book, minute: m };
  }
  return null;
}

/** One closed trade → its stored record: what each leg cost, or `none` = the leg that has no book. */
export async function costOf(kv, cache, key, row) {
  const size = legSizes(row), coin = coinOf(row.symbol);
  if (!size) return { k: key, none: "size" };
  const legs = [["in", size.buyIn, [[size.entryUsd, row.opened_at]]], ["out", !size.buyIn, exitOrders(row)]], out = { k: key };
  for (const [name, buy, orders] of legs) {
    let cost = 0, all = 0; // a trade closed in parts: each close on the book of its own minute, averaged by size
    for (const [usd, at] of orders) {
      const near = await bookNear(kv, cache, coin, minuteOf(at)), c = near && crossBps(near.book, buy, usd);
      if (!c) return { k: key, none: name };
      cost += c.bps * usd; all += usd;
      Object.assign(out, { [name]: orders.length > 1 ? cost / all : c.bps, [`${name}At`]: near.minute * 60_000 }, c.thin ? { thin: true } : {});
    }
  }
  return out;
}

const readState = (kv) => readJsonStrict(kv, STATE_KEY, { isShape: (v) => v.since > 0 && isDoc(v.chunks) });
async function readChunk(kv, id, atLeast) {
  const rows = await readSeriesStrict(kv, fillsKey(id));
  if (rows.length < atLeast) throw new SeriesUnread(fillsKey(id), `holds ${rows.length} rows, ${atLeast} were stored`);
  return rows;
}

/** The hourly job. `bots` = every bot's record ({ axis, rows, unread }); an unread bot waits for the next run. */
export async function runBookFills(env, { lock, bots, now = Date.now() } = {}) {
  if (typeof lock !== "function") throw new Error("runBookFills needs the NexusLock lease");
  const kv = env.LAB_STORE;
  return lock(LOCK_KEYS.paperBooks(), async () => {
    const state = await readState(kv);
    if (!state) {
      // Counting starts at a minute whose books are stored, and is written once.
      const m = minuteOf(now) - 1;
      if (!(await kv.get(snapKey(m)))) return { ok: false, waiting: "no books yet" };
      await kv.put(STATE_KEY, JSON.stringify({ since: m * 60_000, chunks: {} }));
      return { ok: true, since: m * 60_000, added: 0 };
    }
    const chunks = {}, known = new Set(), cache = new Map(), errors = [];
    for (const [id, n] of Object.entries(state.chunks)) for (const r of (chunks[id] = await readChunk(kv, id, n))) known.add(r.k);
    const due = bots.filter((b) => !b.unread).flatMap((b) => b.rows.map((row) => ({ key: bookKey(b.axis, row), row })))
      .filter(({ key, row }) => !known.has(key) && Date.parse(row.opened_at) >= state.since && Date.parse(row.closed_at) <= now).slice(0, FILLS_PER_RUN);
    let added = 0, none = 0;
    const touched = new Set();
    for (const { key, row } of due) {
      try {
        const rec = await costOf(kv, cache, key, row);
        if (rec.none && now - Date.parse(row.closed_at) < GIVE_UP_MS) continue;
        const id = chunkOf(Date.parse(row.closed_at));
        (chunks[id] ??= []).push(rec); touched.add(id); added++; if (rec.none) none++;
      } catch (e) { errors.push(why(e)); }
    }
    for (const id of touched) await kv.put(fillsKey(id), JSON.stringify(chunks[id]));
    if (touched.size) await kv.put(STATE_KEY, JSON.stringify({ ...state, chunks: Object.fromEntries(Object.entries(chunks).map(([id, r]) => [id, r.length])) }));
    return { ok: !errors.length, added, none, errors: errors.slice(0, 3) };
  });
}

/** { since, byKey } for the story: since null = not started. THROWS when a stored part can't be read. */
export async function readBookCosts(env) {
  const state = await readState(env.LAB_STORE);
  if (!state) return { since: null, byKey: new Map() };
  const rows = (await Promise.all(Object.entries(state.chunks).map(([id, n]) => readChunk(env.LAB_STORE, id, n)))).flat();
  return { since: state.since, byKey: new Map(rows.map((r) => [r.k, r])) };
}

/** GET /signals/book-costs[/:strategy] — every stored cost as it was worked out, so anyone can check the column. */
export async function handleBookCosts(parts, request, env, { now = Date.now() } = {}) {
  if (!(parts[0] === "signals" && parts[1] === "book-costs" && parts.length <= 3 && request.method === "GET")) return null;
  try {
    const { since, byKey } = await readBookCosts(env);
    const rows = [...byKey.values()].filter((r) => !parts[2] || r.k.startsWith(`${parts[2]}|`));
    let latest = null;
    for (let m = minuteOf(now); latest == null && m > minuteOf(now) - 5; m--) if (await env.LAB_STORE.get(snapKey(m))) latest = m * 60_000;
    return json({ since, latestBooks: latest, count: rows.length, rows: rows.slice(-1000),
      note: "in / out = what a market order at $100 of risk loses to the order book on each leg, in bps against the middle price. inAt / outAt = the minute of the book used. none = the leg with no book: the trade is left out. Not in any published total." }, request);
  } catch (e) { console.error("[pbook] read failed:", why(e)); return json({ error: "unread" }, request, 503); }
}
