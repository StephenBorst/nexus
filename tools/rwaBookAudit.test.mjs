// The RWA book audit: its flag is the deployed pause's own arithmetic, what wasn't read is said, and it can only read.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { auditOf, nameOf, readBooks, report } from "./rwa-book-audit.mjs";
import { compactBook } from "../app/lib/orderBook.mjs";
import { slipRecord } from "../app/lib/slippage.mjs";
import { slipBreach } from "../app/lib/slippagePause.mjs";

const T = Date.UTC(2026, 11, 28, 6, 30), XAU = "PERP_XAU_USDC";
const book = (bid, ask, qty = 1000) => compactBook({ bids: [[bid, qty]], asks: [[ask, qty]] });
const audit = (b, o = {}) => auditOf({ symbol: XAU, hours: { status: "open", next_open: T }, row: { mark_price: 100, index_price: 100, "24h_amount": 5e6 }, book: b, ...o });

test("spread, the gap to the mark on each side, and what $100 and $500 cost", () => {
  const a = audit(compactBook({ bids: [[99.9, 2], [99.5, 100]], asks: [[100.1, 2], [100.5, 1]] }));
  assert.deepEqual([a.spread, a.bid, a.mid, a.ask, a.day, a.open], [20, -10, 0, 10, 5e6, true]);
  assert.deepEqual(a.cost[100].buy, { bps: 10, thin: false }); assert.equal(a.cost[500].buy.thin, true, "only about $300 on offer"); assert.equal(a.cost[500].sell.thin, false);
  assert.ok(a.cost[500].sell.bps > 20); assert.equal(a.entry, "depth");
});

test("the volume floor, the dollars near the middle, and a middle past the pause's line", () => {
  const day = (v) => audit(book(99.99, 100.01), { row: { mark_price: 100, index_price: 100, "24h_amount": v } }).floor;
  assert.deepEqual([9_999.99, 10_000, 0, null].map(day), [false, true, false, null]);
  const thin = audit(compactBook({ bids: [[99.9, 3], [99.71, 5], [99.6, 1000]], asks: [[100.1, 1000]] })); assert.deepEqual([Math.round(thin.deep.usd), thin.deep.more], [798, false]); // 99.6 is 40 bps away
  assert.equal(audit(book(99.99, 100.01, 1000)).deep.more, true);
  assert.deepEqual([100.29, 100.31, 99.69, 99.71].map((m) => audit(book(m - 0.01, m + 0.01)).gap), [false, true, true, false]); assert.equal(audit(book(99.9, 100.1), { row: undefined }).gap, null);
  const quiet = { ...audit(book(99.99, 100.01), { row: { mark_price: 100, index_price: 100, "24h_amount": 5 } }), name: "QUIET" }, out = report([audit(book(100.35, 100.45)), quiet], { at: T });
  assert.match(out, /Traded \$10,000\+ in 24h, the least an agent enters on: 1 of 2: XAU\n/); assert.match(out, /Middle of the book 30\+ bps from the mark, the pause's own line: XAU\n/); assert.match(out, /QUIET .* under /);
});

test("flagged exactly when three such fills in a row would pause a live agent", () => {
  const pauses = (side, price) => slipBreach([0, 1, 2].map((i) => slipRecord({ t: T - i, symbol: XAU, direction: side === "BUY" ? "LONG" : "SHORT", kind: "entry", mark: 100, fill: { price, source: "exchange" } })), { now: T });
  for (let k = -150; k <= 150; k++) {
    const mid = 100 * (1 + k / 1e4), bid = mid - 0.05, ask = mid + 0.05, a = audit(book(bid, ask));
    for (const [side, price] of [["BUY", ask], ["SELL", bid]]) {
      const flag = a.trips.find((t) => t.side === side), pause = pauses(side, price);
      assert.equal(!!flag, !!pause, `${side} ${k}`); if (flag) { assert.equal(flag.usd, 0); assert.equal(flag.bps >= 100, pause.kind === "fill"); }
    }
    if (Math.abs(a.mid) >= 30) assert.ok(a.trips.length, "a middle 30 bps off always trips one side");
  }
  const deep = audit(compactBook({ bids: [[99.99, 1000]], asks: [[100.01, 1.5], [100.9, 1000]] }));
  assert.deepEqual(deep.trips.map((t) => [t.side, t.usd]), [["BUY", 500]], "fine at the best price and at $100, not at $500");
});

test("what couldn't be read is never a pass or a zero", () => {
  assert.equal(audit(undefined).state, "unread"); assert.equal(audit(null).state, "empty");
  const a = audit(book(99.9, 100.1), { row: undefined, hours: undefined }); assert.deepEqual([a.trips, a.mid, a.day, a.open], [null, null, null, null]);
  const out = report([a, { ...audit(undefined), name: "NVDA" }, { ...audit(null), name: "TSLA" }], { at: T, gone: 27 });
  assert.match(out, /MARK NOT READ, so not checked: XAU/); assert.match(out, /BOOK NOT READ, run it again: 1: NVDA/); assert.match(out, /Nobody quoting on one side or both: 1: TSLA/); assert.match(out, /Left out: 27 /);
  assert.match(out, /XAU +unread +unread .*mark unread/); assert.doesNotMatch(out, /NaN|undefined|null/);
});

test("the printout: UTC time, busiest first, the flag, and where the pause would really misfire", () => {
  const off = { ...audit(book(100.35, 100.45)), name: "OFF" }, shut = { ...audit(book(99.99, 100.01), { hours: { status: "close", next_open: T + 3600_000 }, row: { mark_price: 100, index_price: 100, "24h_amount": 9e6 } }), name: "SHUT" };
  const out = report([off, shut], { at: T, gapMs: 600 }).split("\n");
  assert.match(out[0], /2026-12-28 06:30:00 UTC · 2 markets, 1 in trading hours · marks read 0\.6s after/);
  assert.match(out[4], /^SHUT +shut to 12-28 07:30 +\$9,000,000 +ok +2\.0 +>\$99,990 /); assert.match(out[5], /^OFF +open .*\+35\.0 +\+40\.0 +\+45\.0 +YES buy +ok$/);
  assert.ok(out.some((l) => l === "Both, so the pause would misfire: OFF")); assert.equal(nameOf("PERP_SPY_USDC_mythos"), "SPY (mythos)"); assert.equal(nameOf(XAU), "XAU");
});

test("one socket: answers, an empty book, a refusal and a crossed book all end the wait; silence ends at the clock", async () => {
  const sent = [], S = ["PERP_A_USDC", "PERP_B_USDC", "PERP_C_USDC", "PERP_D_USDC"];
  const fake = (answer) => () => {
    const ws = { closed: 0, close() { ws.closed++; }, send(x) { const m = JSON.parse(x); sent.push(m); if (m.event === "request") queueMicrotask(() => answer(m.params.symbol, (r) => ws.onmessage({ data: JSON.stringify(r) }))); } };
    queueMicrotask(() => ws.onopen()); return ws;
  };
  const got = await readBooks(S, { timeoutMs: 5000, open: fake((symbol, say) => {
    if (symbol === S[0]) { say({ event: "ping" }); say({ event: "request", success: true, data: { symbol, bids: [[1, 9]], asks: [[2, 9]] } }); }
    if (symbol === S[1]) say({ event: "request", success: true, data: { symbol, bids: [], asks: [[2, 9]] } });
    if (symbol === S[2]) say({ id: `${symbol}@orderbook`, success: false, errorMsg: "invalid symbol" });
    if (symbol === S[3]) say({ event: "request", success: true, data: { symbol, bids: [[3, 9]], asks: [[2, 9]] } });
  }) });
  assert.deepEqual([...got], [[S[0], { b: [[1, 9]], a: [[2, 9]] }], [S[1], null]]);
  assert.deepEqual([...new Set(sent.map((m) => m.event))].sort(), ["pong", "request"], "it only ever asks for books");
  assert.equal((await readBooks(S, { timeoutMs: 20, open: fake(() => {}) })).size, 0);
});

test("read only: no key, no signed or posted request, nothing written", () => {
  const src = readFileSync(new URL("./rwa-book-audit.mjs", import.meta.url), "utf8").replace(/^\s*(\/\/|\/?\*).*$/gm, "");
  assert.doesNotMatch(src, /method:|POST|PUT|DELETE|orderly-key|orderly-signature|process\.env|node:fs|writeFile/);
});
