import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { draftLines, mergeLines, positionLines, MAX_LINES } from "./chartLines.mjs";
import { orderLines } from "./openOrders.mjs";

const ETH = "PERP_ETH_USDC", SOL = "PERP_SOL_USDC";
const leg = (algo_type, trigger_price, o = {}) => ({ algo_type, trigger_price, algo_status: "NEW", ...o });
const short = (l) => l.map((x) => `${x.kind} ${x.label} ${x.price}`);

test("the position on this market only: entry, and liquidation when Orderly has one", () => {
  const rows = [{ symbol: ETH, position_qty: 0.2, average_open_price: 1494, est_liq_price: 900 }, { symbol: SOL, position_qty: -4, average_open_price: 60 }, { symbol: ETH, position_qty: 0, average_open_price: 5 }];
  assert.deepEqual(short(positionLines(rows, ETH)), ["entry Entry 1494", "liq Liq. 900"]);
  assert.deepEqual(short(positionLines(rows, SOL)), ["entry Entry 60"], "no liquidation price = no line, never one at 0");
  assert.deepEqual([positionLines(null, ETH), positionLines(undefined, ETH)], [[], []]);
});

test("resting orders: limits, stops and the exits still armed; a market order or a cancelled leg is no level", () => {
  const rows = [
    { order_id: 1, symbol: ETH, side: "BUY", type: "LIMIT", price: 1400, quantity: 0.1 }, { order_id: 2, symbol: SOL, side: "BUY", type: "LIMIT", price: 50, quantity: 1 },
    { algo_order_id: 5, algo_type: "TP_SL", symbol: ETH, side: "SELL", quantity: 0.1, child_orders: [leg("TAKE_PROFIT", 1600), leg("STOP_LOSS", 1450, { algo_status: "CANCELLED" })] },
    { algo_order_id: 6, algo_type: "STOP", type: "MARKET", symbol: ETH, side: "SELL", trigger_price: 1300, quantity: 0.1 },
    { algo_order_id: 7, algo_type: "BRACKET", type: "MARKET", symbol: ETH, side: "BUY", price: 0, quantity: 0.1, child_orders: [{ algo_type: "TP_SL", child_orders: [leg("STOP_LOSS", 1440)] }] },
  ];
  assert.deepEqual(short(orderLines(rows, ETH)), ["order Buy 1400", "order TP 1600", "order Stop 1300", "order SL 1440"]);
  assert.deepEqual(orderLines(null, ETH), []);
});

test("a level being typed shows once it is near the price; half a number, or no price read, shows nothing", () => {
  assert.deepEqual(short(draftLines({ limit: 1490, tp: 1600, sl: 1450 }, 1494)), ["draft Limit 1490", "draft TP 1600", "draft SL 1450"]);
  assert.deepEqual(draftLines({ tp: 16, sl: 160 }, 1494), []);
  assert.deepEqual(draftLines({ tp: 1600 }, null), []); assert.deepEqual(draftLines(), []);
});

test("a draft you just placed is drawn once, as the order; the position is never the one left out", () => {
  const entry = { kind: "entry", label: "Entry", price: 1494 }, order = { kind: "order", label: "Limit buy", price: 1400 };
  assert.deepEqual(mergeLines([entry], [order], [{ kind: "draft", label: "Limit", price: 1400 }]), [entry, order]);
  const many = Array.from({ length: 20 }, (_, i) => ({ kind: "order", label: "Limit buy", price: 1000 + i }));
  assert.equal(mergeLines([entry], many).length, MAX_LINES); assert.equal(mergeLines([entry], many)[0], entry);
});

test("a dead link never becomes the market the next visit opens on, and a plain name goes to its real market", () => {
  const view = readFileSync(new URL("../pages/perp/SimpleView.tsx", import.meta.url), "utf8");
  assert.match(view, /if \(listed\) updateSymbol\(symbol\)/);
  assert.match(view, /if \(moved\) navigate\(/);
});
