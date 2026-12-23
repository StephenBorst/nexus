import { test } from "node:test";
import assert from "node:assert/strict";
import { orderCard, orderCards, ordersNote } from "./openOrders.mjs";

const ETH = "PERP_ETH_USDC";
const limit = { order_id: 1, symbol: ETH, side: "BUY", type: "LIMIT", price: 2950, quantity: 0.1, total_executed_quantity: 0, status: "NEW", created_time: 5 };
const leg = (algo_type, trigger_price, o = {}) => ({ algo_type, trigger_price, algo_status: "NEW", ...o });

test("a limit order: what, where, how much, how far filled", () => {
  const c = orderCard(limit, 0.01);
  assert.deepEqual([c.coin, c.title, c.detail], ["ETH", "Limit buy", "at $2,950.00 · $295"]);
  assert.deepEqual(c.cancel, { algo: false, id: 1, symbol: ETH });
  assert.match(orderCard({ ...limit, side: "SELL", total_executed_quantity: 0.04, reduce_only: true }, 0.01).detail, /40% filled · reduce only/);
  assert.equal(orderCard(limit, 0.01).title === orderCard({ ...limit, side: "SELL" }, 0.01).title, false);
});

test("exits are named as exits, so a Cancel on your stop never looks like a Cancel on an entry", () => {
  const pair = orderCard({ algo_order_id: 5, algo_type: "TP_SL", symbol: ETH, side: "SELL", quantity: 0.1, child_orders: [leg("TAKE_PROFIT", 3300), leg("STOP_LOSS", 2900)] }, 0.01);
  assert.deepEqual([pair.title, pair.detail], ["TP / SL", "TP $3,300.00 · SL $2,900.00 · closes 0.1 ETH"]);
  const full = orderCard({ algo_order_id: 6, algo_type: "POSITIONAL_TP_SL", symbol: ETH, side: "SELL", quantity: 0, child_orders: [leg("TAKE_PROFIT", 3300, { algo_status: "CANCELLED" }), leg("STOP_LOSS", 2900)] }, 0.01);
  assert.equal(full.detail, "SL $2,900.00 · closes the position", "a leg already gone isn't printed as protection");
  const bracket = orderCard({ algo_order_id: 9, root_algo_order_id: 8, algo_type: "BRACKET", type: "LIMIT", symbol: ETH, side: "BUY", price: 2950, quantity: 0.1, child_orders: [{ algo_type: "TP_SL", child_orders: [leg("STOP_LOSS", 2900)] }] }, 0.01);
  assert.deepEqual([bracket.title, bracket.detail, bracket.cancel.id, bracket.cancel.algo], ["Limit buy", "at $2,950.00 · $295 · SL $2,900.00", 8, true]);
  assert.deepEqual([orderCard({ algo_order_id: 7, algo_type: "STOP", type: "MARKET", symbol: ETH, side: "SELL", quantity: 0.1, trigger_price: 2800 }, 0.01).title, orderCard({ algo_order_id: 7, algo_type: "TRAILING_STOP", symbol: ETH, side: "SELL", quantity: 0.1 }).title], ["Stop sell", "Trailing stop sell"]);
});

test("the market on screen first, then the newest; one row an order; nothing that isn't a perp", () => {
  const rows = [limit, { ...limit, order_id: 2, symbol: "PERP_SOL_USDC", created_time: 9 }, { ...limit, order_id: 3, created_time: 7 }, limit, { ...limit, order_id: 4, symbol: "SPOT_ETH_USDC" }, { symbol: ETH }];
  assert.deepEqual(orderCards(rows, { symbol: ETH }).map((c) => c.cancel.id), [3, 1, 2]);
  assert.deepEqual(orderCards(null), []);
});

test("reading, unread and none are three different lines", () => {
  const lines = [ordersNote({ loading: true, rows: null, count: 0 }), ordersNote({ loading: false, failed: true, rows: null, count: 0 }), ordersNote({ loading: false, rows: [], count: 0 })];
  assert.equal(new Set(lines).size, 3);
  assert.equal(ordersNote({ rows: [limit], count: 1 }), null);
});
