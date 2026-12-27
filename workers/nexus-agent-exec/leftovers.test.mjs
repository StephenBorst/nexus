import test from "node:test";
import assert from "node:assert/strict";
import { LEFTOVER_TRIES, leftoverExits, sweepLeftovers } from "./leftovers.mjs";

const S = "PERP_ETH_USDC", ok = (rows) => ({ success: true, data: { rows } }), o = (algo_type, x = {}) => ({ algo_order_id: 1, symbol: S, algo_type, root_algo_status: "NEW", ...x });
const leg = (reduce_only, x = {}) => ({ algo_type: "STOP_LOSS", reduce_only, ...x }), ids = (row) => leftoverExits(ok([row]), S);

test("only an order that can do nothing but close is an exit; one that doesn't say so is left alone", () => {
  for (const row of [o("POSITIONAL_TP_SL"), o("TP_SL", { reduce_only: true }), o("TP_SL", { child_orders: [leg(true), leg(true)] }), o("TP_SL", { child_orders: [leg(undefined, { type: "CLOSE_POSITION" })] }), o("TRAILING_STOP", { reduce_only: true }), o("STOP", { reduce_only: true }), o("TP_SL", { reduce_only: true, root_algo_status: undefined, algo_status: "PARTIAL_FILLED" })]) assert.deepEqual(ids(row), [1], JSON.stringify(row));
  for (const row of [o("BRACKET", { reduce_only: true, child_orders: [leg(true)] }), o("STOP"), o("TRAILING_STOP"), o("TP_SL"), o("TP_SL", { child_orders: [leg(true), leg(false)] }), o("TP_SL", { reduce_only: false, child_orders: [leg(true)] }), o("TP_SL", { reduce_only: true, root_algo_status: "FILLED" }), o("TP_SL", { reduce_only: true, symbol: "PERP_BTC_USDC" }), o("TP_SL", { reduce_only: true, margin_mode: "ISOLATED" }), o("TP_SL", { reduce_only: true, algo_order_id: null }), o("LIMIT", { reduce_only: true }), null]) assert.deepEqual(ids(row), [], JSON.stringify(row));
  for (const bad of [null, {}, { success: false }, { success: true, data: {} }]) assert.equal(leftoverExits(bad, S), null);
});
test("nothing goes unless the market reads empty; what can't be read is looked at again, and not for ever", async () => {
  const run = async (list, { orders = ok([o("TP_SL", { reduce_only: true })]), qty = 0, cancel = true } = {}) => { const seen = []; const r = await sweepLeftovers(list, { orders: async () => { seen.push("orders"); if (orders === "throw") throw new Error("x"); return orders; }, qty: async () => { seen.push("qty"); return qty; }, cancel: async (id) => { seen.push(id); return cancel; } }); return { ...r, seen }; };
  const it = [{ symbol: S, tries: 0 }];
  assert.deepEqual(await run(it), { left: [], cancelled: { [S]: 1 }, stuck: [], seen: ["orders", "qty", 1] }, "the list is read before the position");
  for (const x of [{ qty: 0.5 }, { qty: null }, { orders: null }, { orders: "throw" }]) { const r = await run(it, x); assert.deepEqual(r.left, [{ symbol: S, tries: 1 }]); assert.ok(!r.seen.includes(1)); }
  assert.deepEqual((await run([{ symbol: S, tries: LEFTOVER_TRIES - 1 }], { qty: 1 })).left, []); assert.deepEqual((await run(it, { cancel: false })).stuck, [{ id: 1, symbol: S, tries: 0 }]);
  assert.deepEqual((await run([{ symbol: S, tries: 0, skip: 1 }])).seen, ["orders"], "one already cancelled isn't cancelled twice"); assert.deepEqual((await run(null)).left, []);
});
