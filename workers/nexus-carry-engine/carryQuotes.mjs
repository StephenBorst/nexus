// ── nexus-carry-engine · THE REAL BID AND ASK AT EACH PAPER FILL ─────────────
// A paper fill books an ASSUMED cost. This writes down what crossing would really have met: Orderly's own best bid and ask,
// read right after the rebalance, beside 24h volume and open interest. Telemetry only: no price, size or choice reads it.
//
// Orderly's REST order book needs an account key. Its public WebSocket doesn't: one "request" per market answers with the whole
// book as it is now, the same request its app makes. (The `@bbo` stream only speaks when a quote changes, and thin markets go quiet.)
// Some listed markets have nobody quoting at all (MNT, 2026-12-25): that is an answer, "empty", and never the same as a failed read.
// Whatever fails, a quote is null and says so: never 0, never a guess, and never a reason for a book not to run.
import { liquidityFromFutures } from "./carryLive.mjs";

export { liquidityFromFutures };
// The stream id every signed-out browser uses (@orderly.network/net COMMON_ID). It names no account.
export const WS_URL = "https://ws-evm.orderly.org/ws/stream/OqdphuyCtYWxwzhxyLLjOWNdFP7sQt8RPWzmb5xY";
export const QUOTES_TIMEOUT_MS = 8_000;

/** Cloudflare's way to open a WebSocket from a Worker. */
export async function connectWs(url = WS_URL, signal) {
  const ws = (await fetch(url, { headers: { Upgrade: "websocket" }, signal })).webSocket;
  if (!ws) throw new Error("no websocket");
  ws.accept();
  return ws;
}

const pos = (v) => (Number(v) > 0 ? Number(v) : null);
const best = (levels, pick) => levels.map(([p, q]) => [pos(p), pos(q)]).filter(([p, q]) => p && q).reduce((a, l) => (!a || pick(l[0], a[0]) ? l : a), null);

/** One snapshot reply → { bid, ask, bidUsd, askUsd }: a side with nobody on it is null. Null for a reply that isn't a book, or a crossed one. */
export function quoteOf(data) {
  if (!Array.isArray(data?.bids) || !Array.isArray(data?.asks)) return null;
  const bid = best(data.bids, (a, b) => a > b), ask = best(data.asks, (a, b) => a < b);
  if (bid && ask && ask[0] < bid[0]) return null;
  return { bid: bid?.[0] ?? null, ask: ask?.[0] ?? null, bidUsd: bid ? bid[0] * bid[1] : null, askUsd: ask ? ask[0] * ask[1] : null };
}

/** { ticker: quote } for every market that answered in time. Never throws. `read` = what to keep of a book (lab-api's paperBooks.mjs keeps more of it). */
export async function readQuotes(tickers, { connect = connectWs, timeoutMs = QUOTES_TIMEOUT_MS, now = Date.now, read = quoteOf } = {}) {
  const want = new Set(tickers), out = {};
  if (!want.size) return out;
  const stop = new AbortController();
  let ws, timer, late = false;
  try {
    await Promise.race([
      new Promise((done) => { timer = setTimeout(() => { late = true; stop.abort(); done(); }, timeoutMs); }),
      (async () => {
        const sock = await connect(WS_URL, stop.signal);
        if (late) { try { sock.close(); } catch { /* already gone */ } return; }
        ws = sock;
        await new Promise((done) => {
          ws.addEventListener("close", done);
          ws.addEventListener("error", done);
          ws.addEventListener("message", (e) => {
            let m; try { m = JSON.parse(e.data); } catch { return; }
            if (m?.event === "ping") { ws.send(JSON.stringify({ event: "pong", ts: now() })); return; }
            // A market Orderly doesn't list is refused by id: unread, and nothing to wait for.
            if (m?.success === false && want.delete(String(m.id).split("@")[0]) && !want.size) { done(); return; }
            const t = m?.event === "request" && /^PERP_(.+)_USDC$/.exec(m.data?.symbol || "")?.[1];
            if (!t || !want.delete(t)) return;
            const q = read(m.data);
            if (q) out[t] = { ...q, at: now() };
            if (!want.size) done();
          });
          for (const t of want) ws.send(JSON.stringify({ id: `${t}@orderbook`, event: "request", params: { type: "orderbook", symbol: `PERP_${t}_USDC` } }));
        });
      })(),
    ]);
  } catch (e) { console.error("carry quotes unread:", String(e?.message || e)); }
  clearTimeout(timer);
  try { ws?.close(); } catch { /* already gone */ }
  return out;
}

const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);
/** Write what was read onto each fill (in place). `quote`: "two-sided", "empty" (nobody on one side or both: no trade there), or "unread".
 *  `spreadBps` = the whole bid-ask gap over the middle price: crossing costs half of it. */
export function stampFills(fills, quotes = {}, liq = {}) {
  for (const f of fills) {
    const q = quotes[f.symbol], l = liq[f.symbol], two = q?.bid != null && q?.ask != null;
    Object.assign(f, {
      quote: two ? "two-sided" : q ? "empty" : "unread",
      bid: q?.bid ?? null, ask: q?.ask ?? null, spreadBps: two ? r2((q.ask - q.bid) / ((q.ask + q.bid) / 2) * 1e4) : null,
      bidUsd: r2(q?.bidUsd), askUsd: r2(q?.askUsd), quoteAt: q?.at ?? null,
      vol24h: r2(l?.vol24h), oi: r2(l?.oi),
    });
  }
  return fills;
}
