// ── Dry run, exec's half (borst 2026-12-26, Agent Tier 2 #2; the words and the day's counts: app/lib/dryRun.mjs) ──────────────
// A dry run agent walks the live path in index.js: same limits, same market checks, same stop rules. What keeps it from ever
// placing an order isn't a check at each order, which the next change could miss. Its env is SEALED: the one function that opens
// a trading key throws on a sealed env, and nothing reaches Orderly's private API without that key. So no order, leverage, stop
// or cancel can be sent whatever the code above it does, and the agent needs no key to run.
//
// Two things a live agent reads with its key come from elsewhere: the order book from Orderly's public socket, and the account
// from an assumption (it holds this trade's margin and nothing else).
import { connectWs, WS_URL } from "../nexus-carry-engine/carryQuotes.mjs";
import { compactBook, crossBps, KEEP_USD } from "../../app/lib/orderBook.mjs";
import { stopPctOf } from "./backstop.mjs";

const SEAL = Symbol("dry run");
/** The same env, with every trading key out of reach. A copy: the real one is never marked. */
export const sealed = (env) => ({ ...env, [SEAL]: true });
export const isSealed = (env) => env?.[SEAL] === true;

export const BOOK_TIMEOUT_MS = 6_000;

/** This market's whole order book from the public socket (no account, no key), once a market a pass. null = unread, never "empty". */
export function publicBook(symbol, cache, need = 0) {
  const key = `book:${symbol}`;
  if (!cache.has(key)) cache.set(key, readBook(symbol).catch((e) => { console.error(`[exec] ${symbol} public book unread:`, String(e?.message || e)); return null; }));
  return cache.get(key).then((data) => compactBook(data, Math.max(KEEP_USD, need * 2)));
}

async function readBook(symbol) {
  const stop = new AbortController();
  let ws = null, timer = null, over = false;
  const late = new Promise((_, no) => { timer = setTimeout(() => { over = true; stop.abort(); no(new Error("no answer in time")); }, BOOK_TIMEOUT_MS); });
  const answer = (async () => {
    const sock = await connectWs(WS_URL, stop.signal);
    if (over) { sock.close(); throw new Error("no answer in time"); }
    ws = sock;
    return new Promise((yes, no) => {
      ws.addEventListener("close", () => no(new Error("closed")));
      ws.addEventListener("error", () => no(new Error("socket error")));
      ws.addEventListener("message", (e) => {
        let m; try { m = JSON.parse(e.data); } catch { return; }
        if (m?.event === "ping") ws.send(JSON.stringify({ event: "pong", ts: Date.now() }));
        else if (m?.success === false) no(new Error("refused"));
        else if (m?.event === "request" && m.data?.symbol === symbol) yes(m.data);
      });
      ws.send(JSON.stringify({ id: `${symbol}@orderbook`, event: "request", params: { type: "orderbook", symbol } }));
    });
  })();
  try { return await Promise.race([answer, late]); }
  finally {
    clearTimeout(timer);
    answer.catch(() => {}); // it may still fail after the clock won
    try { ws?.close(); } catch { /* already gone */ }
  }
}

/** What a market order of `usd` would pay to cross the book, in bps of the middle price. null = the book wasn't read. */
export const crossCost = (book, buy, usd) => (book ? crossBps(book, buy, usd)?.bps ?? null : null);
/** The price it would get: the mark, worse by that much. Unread cost = the mark itself, and the log says the cost wasn't read. */
export const fillAt = (mark, buy, bps) => mark * (1 + ((buy ? 1 : -1) * (bps ?? 0)) / 10_000);
/** The account a dry run is checked as: this trade's margin, and no other position. */
export const dryAccount = (margin) => ({ collateral: margin, held: 0 });

/** Its stop and first target as prices, off the entry. A DCA stop sits past the whole ladder, as it would on Orderly. */
export function levelsAt(pos) {
  const away = (pct, sign) => (Number(pct) > 0 ? pos.entry_price * (1 + ((pos.direction === "LONG" ? sign : -sign) * Number(pct)) / 100) : null);
  const targets = pos.dca ? [{ pct: pos.dca.takeProfitPct }] : pos.takeProfits ?? [];
  return { stop: away(stopPctOf(pos), -1), target: away(targets[0]?.pct, 1), more: Math.max(0, targets.length - 1) };
}
