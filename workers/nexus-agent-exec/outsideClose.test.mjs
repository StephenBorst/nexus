// How a position the agent didn't close is read from Orderly (outsideClose.mjs). The whole worker: liveExecution.test.mjs 1g.
import test from "node:test";
import assert from "node:assert/strict";
import { closingFills, closedPosition, outsideClose, ownExits, tradesPath, historyPath, worstPrice, dustOf } from "./outsideClose.mjs";
import { EXIT_WORDS } from "../../app/lib/agentStory.mjs";
import { PARKED_REASONS } from "../../app/lib/tradeReason.mjs";
import { OUTSIDE, LIQUIDATED } from "./outsideClose.mjs";

const S = "PERP_ETH_USDC", T = 1_000_000;
const pos = { symbol: S, direction: "LONG", opened_at: T, base_tick: 0.001 };
const f = (o) => ({ id: o.t, symbol: S, side: "SELL", order_id: o.t, executed_price: 100, executed_quantity: 1, executed_timestamp: T + o.t, ...o });
const ok = (rows) => ({ success: true, data: { rows } });

test("the closing fills: this market, the closing side, since it opened, oldest first, only up to what was held", () => {
  const rows = [f({ t: 30, executed_price: 90, executed_quantity: 5 }), f({ t: 10, executed_price: 110, executed_quantity: 0.4 }), f({ t: 5, side: "BUY" }), f({ t: 6, symbol: "PERP_BTC_USDC" }), f({ t: -1 }), f({ t: 7, executed_price: 0 })];
  const r = closingFills(ok(rows), { pos, need: 1 });
  assert.equal(r.qty, 1); assert.ok(Math.abs(r.price - (0.4 * 110 + 0.6 * 90)) < 1e-9); assert.equal(r.at, T + 30); assert.equal(r.orderId, 30);
  const s = closingFills(ok([f({ t: 1, side: "BUY", executed_quantity: 2 })]), { pos: { ...pos, direction: "SHORT" }, need: 2 }); assert.equal(s.qty, 2);
});

test("exec's own exits and a fill listed twice are never read as someone else's close", () => {
  const rows = [f({ t: 1 }), f({ t: 2, executed_price: 80 }), f({ t: 2, executed_price: 80 })];
  const ours = ownExits({ ...pos, exit_orders: [1] }, []);
  assert.deepEqual(closingFills(ok(rows), { pos, need: 2, ours }), { qty: 1, price: 80, at: T + 2, orderId: 2, orders: ["2"] });
  const slip = [{ symbol: S, kind: "partial", t: T + 1, order_id: "1" }, { symbol: S, kind: "entry", t: T, order_id: "2" }, { symbol: S, kind: "close", t: T - 5, order_id: "2" }];
  assert.deepEqual([...ownExits(pos, slip)], ["1"], "a position opened before exit_orders existed: from its recorded fills");
});

test("unreadable is null, missing is not zero: neither is ever a price", () => {
  for (const bad of [null, undefined, {}, { success: false, data: { rows: [] } }, { success: true, data: {} }]) {
    assert.equal(closingFills(bad, { pos, need: 1 }), null); assert.equal(closedPosition(bad, pos), null);
    assert.equal(outsideClose({ trades: bad, history: bad, pos, need: 1, ours: new Set() }), null);
  }
  assert.equal(outsideClose({ trades: ok([]), history: ok([]), pos, need: 1 }), null);
  assert.equal(outsideClose({ trades: ok([f({ t: 1, executed_quantity: 0.4 })]), history: ok([]), pos, need: 1 }), null, "part of it shown = not known yet");
  assert.equal(outsideClose({ trades: ok([f({ t: 1, executed_quantity: 0.9999 })]), history: null, pos, need: 1 }).price, 100, "dust isn't a missing piece");
  assert.equal(dustOf({}), 1e-8);
});

test("the position history: this trade's own row, liquidations named, a short's signed prices", () => {
  const row = (o) => ({ symbol: S, side: "LONG", position_status: "closed", avg_close_price: 95, close_timestamp: T + 50, ...o });
  assert.deepEqual(closedPosition(ok([row({ close_timestamp: T - 1, avg_close_price: 1 }), row({ side: "SHORT" }), row({ position_status: "open" }), row({ type: "liquidated" })]), pos), { found: true, price: 95, at: T + 50, liquidated: true });
  assert.equal(closedPosition(ok([row({ position_status: undefined, status: "closed", side: "SHORT", avg_close_price: -95 })]), { ...pos, direction: "SHORT" }).price, 95);
  const both = outsideClose({ trades: ok([f({ t: 1, executed_price: 94 })]), history: ok([row({ type: "liquidated" })]), pos, need: 1 });
  assert.equal(both.price, 94, "the fill comes first"); assert.equal(both.liquidated, true);
  assert.equal(outsideClose({ trades: null, history: ok([row()]), pos, need: 1 }).price, 95);
});

test("the worst price known, by side; the paths Orderly documents; words for both reasons", () => {
  assert.equal(worstPrice(pos, [100, null, 90, NaN, 0]), 90); assert.equal(worstPrice({ direction: "SHORT" }, [100, 90]), 100); assert.equal(worstPrice(pos, [null]), null);
  assert.equal(tradesPath(S, 5.7), "/v1/trades?symbol=PERP_ETH_USDC&start_t=5&size=500"); assert.equal(historyPath(S), "/v1/position_history?symbol=PERP_ETH_USDC&limit=20");
  for (const w of [OUTSIDE, LIQUIDATED]) { assert.ok(EXIT_WORDS[w]); assert.ok(PARKED_REASONS.includes(w), "kept in `strategy` when the table refuses the word"); }
});
