// One paper trade closed in parts, as one row (tradeLegs.mjs). Run: node --test app/lib/tradeLegs.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { legOf, oneTrade, rowFundingBps, rowLegs } from "./tradeLegs.mjs";
import { heldFundingBps } from "./funding.mjs";
import { paperCostReread } from "./paperCosts.mjs";
import { exitOrders, legSizes } from "./bookCost.mjs";
import { legsOf, exitLevel } from "./paperTape.mjs";

const H = 3_600_000, T = Date.UTC(2027, 0, 5), SYM = "PERP_BTC_USDC", iso = (h) => new Date(T + h * H).toISOString();
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const plain = { id: "paper_1", symbol: SYM, direction: "LONG", entry_price: 100, exit_price: 103, qty: 2, pnl: 6, reason: "TP", sl_percent: 2, tp_percent: 3, opened_at: iso(0), closed_at: iso(8) };
const LEGS = [legOf({ px: 104, qty: 1.5, at: T + 4 * H, reason: "TP_PARTIAL", pct: 4 }), legOf({ px: 110, qty: 0.5, at: T + 20 * H, reason: "TP", pct: 10 })];
const split = { ...plain, ...oneTrade(LEGS, 6 + 5, { entry: 100, direction: "LONG" }), closed_at: iso(20) };

test("the whole trade: size, average price and money are the parts' own, either side", () => {
  assert.equal(split.qty, 2); near(split.exit_price, 105.5); near(split.pnl_percent, 5.5); near(split.pnl, split.qty * (split.exit_price - 100));
  near(oneTrade([{ px: 96, qty: 1 }, { px: 100, qty: 1 }], 4, { entry: 100, direction: "SHORT" }).pnl_percent, 2);
});

test("an ordinary row, or parts that can't be read, is never taken as a split one", () => {
  for (const legs of [undefined, null, [], [LEGS[0]], "x", [LEGS[0], null], [LEGS[0], { ...LEGS[1], px: 0 }], [LEGS[0], { ...LEGS[1], at: "never" }]]) assert.equal(rowLegs({ ...plain, legs }), null);
  assert.deepEqual(rowLegs(split).map((l) => [l.px, l.qty, l.at, l.pct]), [[104, 1.5, T + 4 * H, 4], [110, 0.5, T + 20 * H, 10]]);
});

test("funding: each part pays until it closes; an ordinary row pays exactly what it did; a hole is unread, never free", () => {
  const h0 = T / H, fmap = new Map(Array.from({ length: 24 }, (_, i) => [h0 + i, 0.0008])); // 1 bp an hour
  near(rowFundingBps(fmap, split, T, T + 20 * H, "LONG"), 0.75 * 4 + 0.25 * 20); near(rowFundingBps(fmap, split, T, T + 20 * H, "SHORT"), -8);
  assert.equal(rowFundingBps(fmap, plain, T, T + 8 * H, "LONG"), heldFundingBps(fmap, h0, 8, "LONG"));
  assert.equal(rowFundingBps(new Map([[h0, 0.0008]]), split, T, T + 20 * H, "LONG"), null); assert.equal(rowFundingBps(null, split, T, T + 20 * H, "LONG"), null);
});

test("fees: one entry and the dollars really closed, so the average price costs the same as the parts", () => {
  const out = paperCostReread([split], { feeBps: 10 });
  near(out.feesUsd, Math.round((200 + 104 * 1.5 + 110 * 0.5) * 0.001 * 100) / 100); assert.equal(out.trades, 1); assert.equal(out.grossUsd, 11);
});

test("the order book: each close at its own minute and size, adding up to the one exit", () => {
  const orders = exitOrders(split), s = legSizes(split);
  assert.deepEqual(orders.map((o) => o[1]), [T + 4 * H, T + 20 * H]); near(orders[0][0] + orders[1][0], s.exitUsd, 1e-6); near(orders[0][0], s.entryUsd * 0.75 * 1.04, 1e-6);
  assert.deepEqual(exitOrders(plain), [[legSizes(plain).exitUsd, plain.closed_at]]); assert.equal(exitOrders({ ...split, sl_percent: 0 }), null);
});

test("the tape: the parts are checked, the average never; an ordinary row asks exactly what it did", () => {
  assert.deepEqual(legsOf(split).map((l) => [l.key, l.px]), [[`e:${SYM}:${T}`, 100], ["x:paper_1:1", 104], ["x:paper_1", 110]]);
  assert.deepEqual(legsOf(plain).slice(1), [{ key: "x:paper_1", kind: "exit", symbol: SYM, t: T + 8 * H, px: 103, level: exitLevel(plain) }]);
});
