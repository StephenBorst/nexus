// node --test workers/nexus-carry-engine/carryQuotes.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { liquidityFromFutures, quoteOf, readQuotes, stampFills } from "./carryQuotes.mjs";

const book = (symbol, bids, asks) => ({ event: "request", id: "x", success: true, data: { symbol, ts: 1, bids, asks } });
/** A stand-in for Orderly's public socket: `reply(symbol)` → a message, or null for silence. */
function socket(reply, { ping = false } = {}) {
  const on = {}, sent = [];
  const ws = { sent, closed: false, addEventListener: (k, f) => { on[k] = f; }, close() { this.closed = true; },
    send(s) { const m = JSON.parse(s); sent.push(m); if (m.event !== "request") return; queueMicrotask(() => { if (ping) on.message({ data: '{"event":"ping"}' }); const r = reply(m.params.symbol); if (r) on.message({ data: typeof r === "string" ? r : JSON.stringify(r) }); }); },
    drop: () => on.close() };
  return ws;
}

test("the best of each side, whatever the order; an empty side is null; a crossed book or a reply that is no book is no quote", () => {
  assert.deepEqual(quoteOf({ bids: [[99, 1], [100, 2]], asks: [[102, 3], [101, 4]] }), { bid: 100, ask: 101, bidUsd: 200, askUsd: 404 });
  for (const d of [null, {}, { bids: [] }, { bids: "x", asks: [] }, { bids: [[2, 1]], asks: [[1, 1]] }]) assert.equal(quoteOf(d), null);
  const askOnly = { bid: null, ask: 1, bidUsd: null, askUsd: 1 };
  for (const bids of [[], [[0, 1]], [[1, 0]]]) assert.deepEqual(quoteOf({ bids, asks: [[1, 1]] }), askOnly);
  assert.deepEqual(quoteOf({ bids: [], asks: [] }), { bid: null, ask: null, bidUsd: null, askUsd: null }, "MNT's real reply on 2026-12-25");
});

test("one request a market, a ping is answered, the socket is closed", async () => {
  const ws = socket((s) => book(s, [[99, 1]], [[101, 1]]), { ping: true });
  const q = await readQuotes(["BTC", "1000PEPE"], { connect: async () => ws, now: () => 7 });
  assert.deepEqual(q, { BTC: { bid: 99, ask: 101, bidUsd: 99, askUsd: 101, at: 7 }, "1000PEPE": { bid: 99, ask: 101, bidUsd: 99, askUsd: 101, at: 7 } });
  assert.deepEqual(ws.sent.filter((m) => m.event === "request").map((m) => m.params), [{ type: "orderbook", symbol: "PERP_BTC_USDC" }, { type: "orderbook", symbol: "PERP_1000PEPE_USDC" }]);
  assert.ok(ws.sent.some((m) => m.event === "pong") && ws.closed);
});

test("every failure ends in time, keeps what was read, and throws nothing", async () => {
  const quiet = console.error; console.error = () => {};
  try {
    const some = socket((s) => (s.includes("BTC") ? book(s, [[99, 1]], [[101, 1]]) : null));
    assert.deepEqual(Object.keys(await readQuotes(["BTC", "MNT"], { connect: async () => some, timeoutMs: 30 })), ["BTC"], "one market is silent");
    const cut = socket(() => null); setTimeout(() => cut.drop(), 5);
    assert.deepEqual(await readQuotes(["BTC"], { connect: async () => cut }), {}, "the socket closes");
    assert.deepEqual(await readQuotes(["BTC"], { connect: async () => { throw new Error("403"); } }), {});
    assert.deepEqual(await readQuotes(["BTC"], { connect: () => new Promise(() => {}), timeoutMs: 20 }), {}, "it never opens");
    assert.deepEqual(await readQuotes(["BTC"], { connect: async () => socket(() => "<html>"), timeoutMs: 20 }), {});
    assert.deepEqual(await readQuotes(["BTC"], { connect: async () => socket(() => book("PERP_ETH_USDC", [[1, 1]], [[2, 1]])), timeoutMs: 20 }), {}, "another market's book is never used");
    assert.deepEqual(await readQuotes([], { connect: () => assert.fail("nothing to ask") }), {});
  } finally { console.error = quiet; }
});

test("what lands on a fill: the whole gap in bps, volume and open interest in dollars; unread is null, never 0", () => {
  const liq = liquidityFromFutures([{ symbol: "PERP_BTC_USDC", mark_price: 50_000, open_interest: 2, "24h_amount": 4_000_000 }, { symbol: "PERP_WIF_USDC", mark_price: 1, open_interest: 0, "24h_amount": 0 }, { symbol: "PERP_ETH_USDC" }, { symbol: "PERP_NOPE_USDC", mark_price: 1 }, {}]);
  assert.deepEqual(liq, { BTC: { vol24h: 4_000_000, oi: 100_000 }, WIF: { vol24h: 0, oi: 0 }, ETH: { vol24h: null, oi: null } });
  const none = { bid: null, ask: null, spreadBps: null, bidUsd: null, askUsd: null };
  const [a, b, c] = stampFills([{ symbol: "BTC", px: 1 }, { symbol: "ETH", px: 1 }, { symbol: "WIF", px: 1 }], { BTC: { bid: 99.9, ask: 100.1, bidUsd: 10, askUsd: 20, at: 5 }, WIF: { ...quoteOf({ bids: [], asks: [] }), at: 5 } }, liq);
  assert.deepEqual(a, { symbol: "BTC", px: 1, quote: "two-sided", bid: 99.9, ask: 100.1, spreadBps: 20, bidUsd: 10, askUsd: 20, quoteAt: 5, vol24h: 4_000_000, oi: 100_000 });
  assert.deepEqual(b, { symbol: "ETH", px: 1, quote: "unread", ...none, quoteAt: null, vol24h: null, oi: null });
  assert.deepEqual(c, { symbol: "WIF", px: 1, quote: "empty", ...none, quoteAt: 5, vol24h: 0, oi: 0 }, "nobody quoting is its own answer, not a failed read");
});
