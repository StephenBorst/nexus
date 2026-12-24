// The one-order rule and the confirmed stop, on their own (liveOrder.mjs, backstop.mjs attachStop). The whole worker against a
// failing Orderly: liveExecution.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { CID_MAX, FILL_POLLS, entryStamp, entryOrderId, clientOrderId, orderView, findByCid, entryBlock, sendOrder, trimQty, filledPosition } from "./liveOrder.mjs";
import { attachStop, dcaStopPct, backstopTrigger, stopPctOf, BACKSTOP_MAX_TRIES } from "./backstop.mjs";

const A = "0xAbC0000000000000000000000000000000000001", cfg = { signalMode: "FUNDING_ONLY" };
const sig = { symbol: "PERP_ETH_USDC", direction: "LONG", timestamp: 5000, sourceT: 4000 };

test("the order id: the same for the same signal, whenever it is asked; different for anything else", async () => {
  const id = await entryOrderId(A, cfg, sig);
  assert.match(id, /^nx[0-9a-f]{32}$/); assert.ok(id.length <= CID_MAX);
  assert.equal(await entryOrderId(A.toLowerCase(), cfg, { ...sig, timestamp: 9999 }), id, "keyed to the read's own time, not when the tick ran");
  const others = await Promise.all([
    entryOrderId(A.slice(0, -1) + "2", cfg, sig), entryOrderId(A, { signalMode: "OI_ONLY" }, sig),
    entryOrderId(A, cfg, { ...sig, symbol: "PERP_SOL_USDC" }), entryOrderId(A, cfg, { ...sig, direction: "SHORT" }), entryOrderId(A, cfg, { ...sig, sourceT: 4001 }),
  ]);
  assert.equal(new Set([id, ...others]).size, 6);
});

test("the signal's time: the directive's id, the copied position, the alert, the read; none = no order", async () => {
  assert.equal(entryStamp({ source: "DIRECTIVE", timestamp: 1, directive: { id: "d1" } }), "d:d1");
  assert.equal(entryStamp({ source: "COPY", timestamp: 1, key: "k" }), "c:k");
  assert.equal(entryStamp({ source: "WEBHOOK", timestamp: 7, sourceT: 3 }), "t:7");
  assert.equal(entryStamp({ timestamp: 7 }), "t:7");
  for (const s of [null, {}, { source: "DIRECTIVE", timestamp: 1 }, { source: "COPY", timestamp: 1 }, { timestamp: "x" }]) assert.equal(entryStamp(s), null);
  assert.equal(await entryOrderId(A, cfg, { symbol: "X", direction: "LONG" }), null);
  assert.equal(await clientOrderId("close", A, undefined), null);
});

test("an order row: executed size from whichever field Orderly sends; unknown is never 0", () => {
  assert.deepEqual(orderView({ order_id: 1, status: "CANCELLED", total_executed_quantity: 0.3, average_executed_price: 10 }), { id: 1, cid: null, status: "CANCELLED", done: true, executed: 0.3, price: 10 });
  assert.equal(orderView({ order_id: 1, status: "FILLED", executed: "2" }).executed, 2);
  assert.equal(orderView({ order_id: 1, status: "FILLED", quantity: 4 }).executed, 4);
  assert.equal(orderView({ order_id: 1, status: "CANCELLED", quantity: 4 }).executed, null);
  assert.equal(orderView({ status: "FILLED" }), null);
});

test("'not there' is only ever a list Orderly answered without our id", () => {
  assert.deepEqual(findByCid({ success: true, data: { rows: [] } }, "a"), { found: false });
  for (const r of [null, {}, { success: false, code: -1000 }, { success: true, data: {} }]) assert.equal(findByCid(r, "a"), null);
  assert.equal(findByCid({ success: true, data: { rows: [{ client_order_id: "a", order_id: 3, status: "NEW" }] } }, "a").order.id, 3);
});

test("entryBlock: flat and empty, both read, or no entry", () => {
  const none = { success: true, data: { rows: [] } }, one = { success: true, data: { rows: [{}] } };
  assert.equal(entryBlock({ positionQty: 0, orders: none, algos: none }), null);
  for (const b of [{ positionQty: null }, { positionQty: 0.1 }, { orders: null }, { orders: one }, { algos: { success: false } }, { algos: one }]) assert.ok(entryBlock({ positionQty: 0, orders: none, algos: none, ...b }));
});

const io = (o) => ({ posts: 0, cancels: 0, sleep: async () => {}, list: async () => ({ success: true, data: { rows: [] } }), get: async () => null, async cancel() { this.cancels++; }, async post() { this.posts++; return { success: true, data: { order_id: 1 } }; }, ...o });
const row = (o) => ({ success: true, data: { order_id: 1, client_order_id: "c", ...o } });

test("sendOrder: part filled and cancelled by Orderly = exactly what executed", async () => {
  const x = io({ get: async () => row({ status: "CANCELLED", total_executed_quantity: 0.4, average_executed_price: 9 }) });
  assert.deepEqual(await sendOrder({ cid: "c", body: {}, io: x }), { state: "filled", orderId: 1, qty: 0.4, price: 9 });
});

test("sendOrder: a rest that won't cancel is 'open' with what filled; nothing filled and not finished is 'unknown'", async () => {
  for (const [got, state] of [[0.4, "open"], [0, "unknown"]]) {
    let reads = 0;
    const x = io({ get: async () => { reads++; return row({ status: "PARTIAL_FILLED", total_executed_quantity: got }); } });
    assert.equal((await sendOrder({ cid: "c", body: {}, io: x })).state, state);
    assert.equal(x.cancels, 1); assert.ok(reads <= FILL_POLLS + 4, "bounded");
  }
});

test("sendOrder: never sent when the list can't be read, the id is held, the lock is down or the note can't be written", async () => {
  const held = { released: 0 }, claim = async () => ({ release: async () => { held.released++; } });
  let x = io({ list: async () => { throw new Error("timeout"); } });
  assert.equal((await sendOrder({ cid: "c", body: {}, io: x })).state, "unread"); assert.equal(x.posts, 0);
  x = io({ claim: async () => null });
  assert.equal((await sendOrder({ cid: "c", body: {}, io: x })).state, "busy"); assert.equal(x.posts, 0);
  x = io({ claim: async () => { throw new Error("lock down"); } });
  await assert.rejects(sendOrder({ cid: "c", body: {}, io: x })); assert.equal(x.posts, 0);
  x = io({ claim, journal: async () => { throw new Error("KV"); } });
  await assert.rejects(sendOrder({ cid: "c", body: {}, io: x })); assert.equal(x.posts, 0); assert.equal(held.released, 1);
  assert.equal((await sendOrder({ cid: null, body: {}, io: io() })).state, "refused");
});

test("sendOrder: a refusal frees the id, unless the list shows our order after all", async () => {
  let released = 0; const claim = async () => ({ release: async () => { released++; } });
  const no = async () => ({ success: false, message: "margin" });
  assert.deepEqual(await sendOrder({ cid: "c", body: {}, io: io({ claim, post: no }) }), { state: "refused", why: "margin" }); assert.equal(released, 1);
  let n = 0;
  const x = io({ claim, post: no, list: async () => ({ success: true, data: { rows: n++ ? [{ order_id: 1, client_order_id: "c", status: "FILLED", total_executed_quantity: 1 }] : [] } }) });
  assert.equal((await sendOrder({ cid: "c", body: {}, io: x })).state, "filled"); assert.equal(released, 1);
});

test("sizes carry no float dust, and a filled position's risk is the filled size's", () => {
  assert.equal(trimQty(0.3 - 0.1), 0.2); assert.equal(trimQty(-0.001), 0);
  const p = filledPosition({ symbol: "X", sizing: "RISK", slPercent: 2 }, { qty: 0.5, price: 100, source: "exchange", orderId: 4, at: 9 });
  assert.equal(p.risk_usd, 1); assert.equal(p.remaining_qty, 0.5); assert.equal(p.order_id, 4);
  assert.equal(filledPosition({ dca: {} }, { qty: 2, price: 7 }).avg_entry, 7);
});

test("attachStop: bounded by tries and by the clock; a stop only counts once Orderly's list shows it", async () => {
  const pos = { symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 100, slPercent: 2 };
  const mk = (o) => { const s = { t: 0, placed: 0 }; return Object.assign(s, { sleep: async (ms) => { s.t += ms; }, now: () => s.t, place: async () => { s.placed++; return { success: true, data: { order_id: 5 } }; }, list: async () => ({ success: true, data: { rows: [] } }), ...o }); };
  let x = mk(); let r = await attachStop({ pos, trigger: 97, io: x });
  assert.equal(r.ok, false); assert.equal(r.id, 5); assert.ok(x.placed <= BACKSTOP_MAX_TRIES);
  x = mk({ place: async () => { x.t += 8000; x.placed++; throw new Error("timeout"); } }); r = await attachStop({ pos, trigger: 97, io: x });
  assert.equal(r.ok, false); assert.ok(x.placed <= 3, "the clock stops it first"); assert.ok(x.t <= 40_000);
  assert.equal((await attachStop({ pos, trigger: null, io: mk() })).ok, false);
});

test("a DCA stop sits past the last add and past exec's own final stop, both sides", () => {
  for (let i = 0; i < 300; i++) {
    const dca = { maxSafetyOrders: i % 6, safetyOrderStepPct: 0.5 + (i % 7) / 2, safetyOrderStepScale: 1 + (i % 4) / 4, safetyOrderVolumeScale: 1 + (i % 3) / 2 };
    const direction = i % 2 ? "LONG" : "SHORT", slPercent = 1 + (i % 9), pct = dcaStopPct({ dca, slPercent, direction });
    if (pct === null) continue;
    let last = 0; for (let k = 1; k <= dca.maxSafetyOrders; k++) last += dca.safetyOrderStepPct * dca.safetyOrderStepScale ** (k - 1);
    assert.ok(pct >= last - 1e-9 && pct > 0);
    const t = backstopTrigger({ direction, entryPrice: 100, slPercent: stopPctOf({ dca, slPercent, direction }), quoteTick: 0.01 });
    if (t !== null) assert.ok(direction === "LONG" ? t < 100 - last : t > 100 + last);
  }
});
