import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { draftLines } from "./chartLines.mjs";
import { orderCard, orderCards, orderLines } from "./openOrders.mjs";
import { positionFlags, positionRisk, riskDesk, riskLine } from "./riskDesk.mjs";
import { positionCard } from "./simpleTrade.mjs";
import { confirmStop, runRemove, runStop, sameStop, stopLine, trailBox, trailHow, trailRequest, TRAIL_PCTS } from "./simpleStopRun.mjs";
import { trailCard } from "./simpleStop.mjs";
import { readTrail, trailOf, trailOn } from "./trailStop.mjs";

const ETH = "PERP_ETH_USDC", opt = { tick: 0.01, takerBps: 5 };
const pos = (o = {}) => ({ symbol: ETH, position_qty: 0.5, mark_price: 1500, average_open_price: 1468.44, est_liq_price: null, margin_mode: "CROSS", ...o });
const short = (o = {}) => pos({ position_qty: -0.5, ...o });
/** A trailing stop as Orderly lists it. */
const order = (o = {}) => ({ algo_order_id: 60, symbol: ETH, algo_type: "TRAILING_STOP", type: "MARKET", side: "SELL", quantity: 0.5, reduce_only: true, margin_mode: "CROSS", algo_status: "NEW", root_algo_status: "NEW", is_activated: true, is_triggered: false, callback_rate: 0.02, extreme_price: 1500, created_time: 1, ...o });
const plan = (n = 2, o = {}) => ({ symbol: ETH, side: "LONG", mode: "CROSS", size: 0.5, by: "pct", n, tick: 0.01, mark: 1500, exit: "TRAIL", ...o });
const usd = (n, o = {}) => plan(n, { by: "usd", ...o });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test("one resting order: how far behind, from its high or low, and where that is now", () => {
  assert.deepEqual([trailOf({ callback_rate: "0.007" }), trailOf({ callback_value: 30 }), trailOf({ callback_rate: 0 }), trailOf({})], [{ by: "pct", n: 0.7 }, { by: "usd", n: 30 }, null, null]);
  near(readTrail(order({ extreme_price: 1600 }), 1500).level, 1568);
  near(readTrail(order({ extreme_price: 1600 }), 1650).level, 1617); // the mark is already past the high Orderly last sent
  near(readTrail(order({ side: "BUY", extreme_price: 1400, callback_rate: null, callback_value: 25 }), 1450).level, 1425);
  near(readTrail(order({ extreme_price: null }), 1500).level, 1470);
  assert.equal(readTrail(order({ extreme_price: null })).level, null, "no high and no mark: no level is made up");
  const waiting = readTrail(order({ activated_price: 1600, is_activated: false, extreme_price: null }), 1500);
  assert.deepEqual([waiting.started, waiting.from, waiting.level], [false, 1600, null]);
  assert.equal(readTrail(order({ algo_type: "STOP" })), null);
});

test("the position's own: right market, side, margin, reduce only, still working; the one that covers it first", () => {
  const p = { symbol: ETH, long: true, size: 0.5, mode: "CROSS", mark: 1500 };
  for (const o of [{ symbol: "PERP_SOL_USDC" }, { side: "BUY" }, { margin_mode: "ISOLATED" }, { reduce_only: false }, { root_algo_status: "CANCELLED" }, { is_triggered: true }, { total_executed_quantity: 0.1 }]) assert.equal(trailOn([order(o)], p), null, JSON.stringify(o));
  const t = trailOn([order({ algo_order_id: 1, quantity: 0.1, created_time: 9 }), order({ algo_order_id: 2, created_time: 3 }), order({ algo_order_id: 3, created_time: 5, root_algo_status: "REPLACED" })], p);
  assert.deepEqual([t.id, t.covers, t.others], [3, true, 2]);
  assert.equal(trailOn(null, p), null);
});

test("a trailing stop that covers the position is its stop on every screen: never 'no stop' beside it", () => {
  const at = (o, row = {}) => positionRisk(pos({ est_liq_price: 1000, ...row }), { orders: [order(o)] });
  assert.deepEqual([at({}).stop.kind, at({}).stop.trailing, at({}).stop.price, at({}).stop.loss], ["full", true, 1470, 15]);
  assert.deepEqual(positionFlags(at({})), []);
  assert.match(positionFlags(positionRisk(pos()))[0].text, /No stop resting/);
  assert.match(riskLine(at({})), /trailing stop loses \$15\.00/);
  assert.equal(at({ quantity: 0.2 }).stop.kind, "partial");
  assert.equal(at({ activated_price: 1600, is_activated: false }).stop.kind, "none", "it protects nothing until it starts");
  // beside a fixed stop: whichever the price reaches first
  assert.equal(at({}, { full_tp_sl: { sl_trigger_price: 1400 } }).stop.price, 1470);
  const fixed = at({}, { full_tp_sl: { sl_trigger_price: 1480 } }).stop;
  assert.deepEqual([fixed.price, fixed.trailing], [1480, undefined]);
  const past = at({}, { est_liq_price: 1480 });
  assert.match(positionFlags(past)[0].text, /trailing stop is still past liquidation\. Liquidation comes first until/);
  assert.doesNotMatch(riskLine(past), /never fires/, "it can still climb past it");
  const desk = riskDesk([pos({ est_liq_price: 1000 })], { equity: 1000, orders: [order()] });
  assert.deepEqual([desk.unstopped, desk.atStops, desk.flags], [[], 15, []]);
  assert.equal(positionRisk(short({ mark_price: 1400 }), { orders: [order({ side: "BUY", extreme_price: 1400 })] }).stop.price, 1428);
});

test("the card, the open order and the chart say the same level", () => {
  const line = (o, row = pos()) => trailCard(row, { ...opt, orders: [order(o)] }).line;
  const l = line({});
  assert.equal(`${l.lead}${l.pnl.lead}${l.pnl.text}${l.pnl.tail}`, "Trailing stop 2% under the high, now at $1,470.00: about +$0.05 after fees");
  assert.equal(line({ side: "BUY", callback_rate: null, callback_value: 30, extreme_price: 1400 }, short({ mark_price: 1400 })).lead, "Trailing stop $30.00 over the low, now at $1,430.00");
  assert.deepEqual([line({ quantity: 0.2 }).lead, line({ quantity: 0.2 }).pnl], ["Trailing stop 2% under the high, now at $1,470.00 on part of the position", null]);
  assert.equal(line({ activated_price: 1600, is_activated: false }).lead, "Trailing stop 2% behind, once the price reaches $1,600.00");
  assert.deepEqual([trailCard(pos(), opt).label, trailCard(pos(), { ...opt, orders: [order()] }).label], ["Trail", "Move trail"]);
  const card = positionCard(pos(), { ...opt, orders: [order()] });
  assert.deepEqual([card.flag, card.trail.label, card.stop.line, card.stop.label], [null, "Move trail", null, "Set a stop"]);
  assert.deepEqual([orderCard(order(), 0.01).title, orderCard(order({ reduce_only: true }), 0.01).detail], ["Trailing stop sell", "2% under the high · now $1,470.00 · 0.5 ETH · reduce only"]);
  assert.match(orderCard(order({ activated_price: 1600, is_activated: false }), 0.01).detail, /^2% behind, from \$1,600\.00 · /);
  assert.deepEqual(orderLines([order(), order({ activated_price: 1600, is_activated: false })], ETH), [{ kind: "order", label: "Trail", price: 1470 }]);
  // the price made a new high since Orderly's list was read: the card, the row and the chart all follow the live mark
  assert.match(line({}, pos({ mark_price: 1600 })).lead, /now at \$1,568\.00$/);
  assert.match(orderCards([order()], { symbol: ETH, ticks: { [ETH]: 0.01 }, live: { [ETH]: { mark_price: 1600 } } })[0].detail, /now \$1,568\.00/);
  assert.equal(orderLines([order()], ETH, 1600)[0].price, 1568);
  assert.deepEqual(draftLines({ trail: 1455 }, 1500), [{ kind: "draft", label: "Trail", price: 1455 }]);
});

const box = (row = pos(), x = {}) => trailBox(row, { ...opt, orders: [], ...x });
test("the box: percent or dollars, where it starts, and what closing there leaves", () => {
  const b = box(pos(), { text: "2" });
  assert.deepEqual([b.ready, b.label, b.draft, b.plan], [true, "Set 2% trailing stop", 1470, plan()]);
  assert.equal(`${b.preview.lead}${b.preview.text}${b.preview.tail}`, "Starts at $1,470.00 and follows ETH up, never down. Closing there leaves about +$0.05 after fees.");
  assert.equal(confirmStop(b.plan, 0.01), "Confirm 2% trailing stop");
  const d = box(pos(), { text: "30", by: "usd" });
  assert.deepEqual([d.label, d.draft, d.plan.by, confirmStop(d.plan, 0.01)], ["Set $30.00 trailing stop", 1470, "usd", "Confirm $30.00 trailing stop"]);
  const s = box(short({ mark_price: 1400 }), { text: "1" });
  assert.deepEqual([s.draft, s.plan.side, s.preview.tone], [1414, "SHORT", "up"]);
  assert.match(s.preview.lead, /down, never up/);
  assert.deepEqual([trailHow(true).includes("highest"), trailHow(false).includes("lowest")], [true, true]);
  const cases = [
    [{ text: "" }, "Enter how far behind"], [{ text: "0" }, "Enter how far behind"], [{ text: "2", waiting: "Waiting for a live price…" }, "Waiting for a live price…"], [{ text: "2", tick: null }, "Reading ETH’s order rules…"],
    [{ text: "2", orders: null }, "Reading your open orders…"], [{ text: "5.1" }, "A trail is 0.1% to 5%"], [{ text: "0.05" }, "A trail is 0.1% to 5%"], [{ text: "1500", by: "usd" }, "That’s the whole price"],
    [{ text: "2", orders: [order()] }, "Already trailing by 2%"],
  ];
  for (const [x, label] of cases) { const v = box(pos(), x); assert.deepEqual([v.label, v.ready, v.plan], [label, false, null], label); }
  for (const t of ["0.1", "5"]) assert.equal(box(pos(), { text: t }).ready, true);
  assert.match(box(pos(), { text: "8" }).why, /Orderly’s limits\. For a wider one, switch to \$\./);
  assert.equal(box(pos({ position_qty: 0 }), { text: "2" }).label, "Reading your position…");
});

test("the box says what else could close it first", () => {
  assert.match(box(pos({ est_liq_price: 1480 }), { text: "2" }).note, /Liquidation comes first for now, at about \$1,480\.00/);
  assert.equal(box(pos({ est_liq_price: 1480 }), { text: "2" }).ready, true, "it can still climb past it");
  assert.match(box(pos({ full_tp_sl: { sl_trigger_price: 1400 } }), { text: "2" }).note, /^Your stop at \$1,400\.00 stays too: whichever is hit first closes the position\.$/);
  assert.equal(box(pos(), { text: "2" }).note, null);
});

test("moving one: measured from the high it already hangs from, never one that would close you at once", () => {
  const orders = [order({ extreme_price: 1530 })]; // the price came back 1.96% from the high
  const wide = box(pos(), { text: "3", orders });
  assert.deepEqual([wide.label, wide.draft, wide.ready], ["Move trailing stop to 3%", 1484.1, true]);
  assert.match(wide.preview.lead, /^Moves to \$1,484\.10 /);
  const tight = box(pos(), { text: "1", orders });
  assert.deepEqual([tight.label, tight.ready, tight.draft], ["Too tight right now", false, null]);
  assert.equal(tight.why, "ETH is already that far under its $1,530.00 high, so this would close you at once.");
  assert.deepEqual(wide.chips.map((c) => c.off), [true, false, false, false]);
  assert.deepEqual([wide.resting.n, wide.locked], [2, "Set in percent. To change that, remove it first."]);
  assert.equal(box(pos(), { text: "30", by: "pct", orders: [order({ callback_rate: null, callback_value: 25 })] }).by, "usd", "the box follows the one that rests");
  const part = box(pos(), { text: "2", orders: [order({ quantity: 0.2 })] });
  assert.deepEqual([part.label, part.ready], ["Trail the whole position", true]);
  assert.match(box(pos(), { text: "2.5", orders: [order({ activated_price: 1600, is_activated: false })] }).note, /starts once the price reaches \$1,600\.00/);
});

test("chips: Pro's four, in percent or as the dollars they come to; every one can be set", () => {
  assert.deepEqual(box().chips.map((c) => c.text), TRAIL_PCTS.map(String));
  assert.deepEqual(box(pos(), { by: "usd" }).chips.map((c) => c.text), ["15.00", "30.00", "45.00", "75.00"]);
  for (const by of ["pct", "usd"]) for (const row of [pos(), short()]) for (const c of box(row, { by }).chips) { const v = box(row, { by, text: c.text }); assert.ok(v.ready && v.chips.find((x) => x.pct === c.pct).on); }
  assert.ok(sameStop(box(pos(), { text: "2" }).plan, box(pos({ mark_price: 1510 }), { text: "2" }).plan), "a moving price never lapses the confirm step");
  assert.equal(sameStop(plan(2), usd(2)), false); assert.equal(sameStop(plan(2), plan(3)), false);
});

test("what is sent: one reduce-only order the size of the position; a move edits its distance and nothing else", () => {
  assert.deepEqual(trailRequest([], plan()).body, { symbol: ETH, algo_type: "TRAILING_STOP", type: "MARKET", trigger_price_type: "MARK_PRICE", quantity: 0.5, side: "SELL", reduce_only: true, margin_mode: "CROSS", callback_rate: "0.02" });
  const s = trailRequest([], usd(30, { side: "SHORT", mode: "ISOLATED" })).body;
  assert.deepEqual([s.side, s.margin_mode, s.callback_value, "callback_rate" in s], ["BUY", "ISOLATED", "30.00", false]);
  for (const [n, rate] of [[0.1, "0.001"], [0.7, "0.007"], [2.3, "0.023"], [5, "0.05"]]) assert.equal(trailRequest([], plan(n)).body.callback_rate, rate);
  const move = trailRequest([order()], plan(3));
  assert.deepEqual([move.how, move.was, move.body], ["move", "2%", { order_id: 60, callback_rate: "0.03", margin_mode: "CROSS" }]);
  assert.deepEqual(trailRequest([order({ quantity: 0.2 })], plan(2)).body, { order_id: 60, callback_rate: "0.02", quantity: 0.5, margin_mode: "CROSS" });
  assert.equal(trailRequest([order()], plan(2)).how, "same");
  assert.deepEqual([trailRequest([order()], usd(30)).how, trailRequest([order({ extreme_price: 1530 })], plan(1)).how], ["unit", "tight"]);
  assert.equal(trailRequest([order({ activated_price: 1600, is_activated: false })], plan(0.1)).how, "move", "one that hasn't started can't be hit");
});

// ── the run, against a small Orderly ──
const http = (status, message = "") => Object.assign(new Error(message), { status });
function orderly(rows = [], { fail = null, lands = true, readFails = 0, total } = {}) {
  const sent = []; let reads = 0, id = 90;
  const land = (fn) => { if (lands) fn(); if (fail) throw fail; return { success: true, data: {} }; };
  return { sent, rows, io: {
    read: async () => { reads += 1; if (reads <= readFails) throw http(500); return { success: true, data: { rows: structuredClone(rows), meta: { total: total ?? rows.length } } }; },
    place: async (b) => { sent.push(["place", b]); return land(() => rows.push(order({ callback_rate: null, ...b, algo_order_id: id++, created_time: id }))); },
    edit: async ({ order_id, ...b }) => { sent.push(["edit", b]); return land(() => Object.assign(rows.find((r) => r.algo_order_id === order_id), b, { root_algo_status: "REPLACED" })); },
    cancel: async (n) => { sent.push(["cancel", n]); return land(() => rows.splice(rows.findIndex((r) => r.algo_order_id === n), 1)); },
    wait: async () => {},
  } };
}
const run = async (o, p = plan()) => { const r = await runStop(p, o.io); return { ...stopLine(r, 0.01), kind: r.kind }; };
const off = async (o, p = plan()) => { const r = await runRemove(p, o.io); return { ...stopLine(r, 0.01), kind: r.kind }; };
const stops = [{ algo_order_id: 70, symbol: ETH, algo_type: "POSITIONAL_TP_SL", margin_mode: "CROSS", root_algo_status: "NEW", child_orders: [{ algo_order_id: 72, algo_type: "STOP_LOSS", trigger_price: 1400, is_activated: true }] }];

test("set, move, again, remove: said only once Orderly's own list shows it, never two, and a stop beside it is never touched", async () => {
  for (const p of [plan, usd]) {
    const o = orderly(structuredClone(stops)), [a, b, first, second] = p === plan ? [2, 3, "2%", "3%"] : [30, 45, "$30.00", "$45.00"];
    assert.equal((await run(o, p(a))).text, `Trailing stop set at ${first}. It covers 0.5 ETH: set it again if you add to the position.`);
    assert.equal((await run(o, p(b))).text, `Trailing stop moved to ${second}.`);
    assert.equal((await run(o, p(b))).text, `Your trailing stop is already at ${second}.`);
    assert.equal(o.rows.length, 2);
    assert.equal((await off(o, p(b))).text, "Trailing stop removed.");
    assert.deepEqual([o.rows, o.sent.map((s) => s[0])], [stops, ["place", "edit", "cancel"]]);
    assert.equal((await off(o, p(b))).kind, "removed");
  }
});

test("removing one of several says another still rests", async () => {
  const o = orderly([order(), order({ algo_order_id: 61, created_time: 2 })]), r = await off(o);
  assert.deepEqual([r.text, o.rows.map((x) => x.algo_order_id)], ["Trailing stop removed. Another one is still resting.", [60]]);
});

test("nothing is sent when it can't be read, would fire at once, or the one resting is in the other unit", async () => {
  for (const f of [run, off]) for (const x of [{ readFails: 1 }, { total: 200 }]) { const o = orderly([order()], x); assert.deepEqual([(await f(o)).kind, o.sent.length], ["unread", 0]); }
  const tight = orderly([order({ extreme_price: 1530 })]);
  assert.deepEqual([(await run(tight, plan(1))).text, tight.sent.length], ["Nothing was sent: ETH has already come back 1%, so it would have closed you at once.", 0]);
  const unit = orderly([order()]);
  assert.deepEqual([(await run(unit, usd(30))).text, unit.sent.length], ["Nothing was sent. The trailing stop resting on ETH is 2% behind: remove it before you set one in dollars.", 0]);
});

test("a refusal says what still protects you; a lost reply is never 'nothing happened'", async () => {
  assert.equal((await run(orderly([], { fail: http(400, "callback rate invalid"), lands: false }))).text, "No trailing stop was set. Orderly refused it: callback rate invalid.");
  assert.equal((await run(orderly([order()], { fail: http(400, "no"), lands: false }), plan(3))).text, "Your trailing stop didn’t move. It’s still at 2%. Orderly said: no.");
  assert.equal((await off(orderly([order()], { fail: http(400, "no"), lands: false }))).text, "Your trailing stop is still there. Orderly said: no.");
  assert.equal((await run(orderly([], { fail: http(502) }))).kind, "set", "lost, but it is there");
  const lost = await run(orderly([], { fail: http(502), lands: false }));
  assert.deepEqual([lost.kind, lost.tone], ["unknown", "alarm"]);
  assert.match(lost.text, /may or may not be at 2%: check Open orders/);
});

test("pinned to Orderly's SDK: the body, its limits, the edit, what cancels it, and one request shared with the positions", () => {
  const src = (p) => readFileSync(new URL(`../../node_modules/@orderly.network/${p}/dist/index.mjs`, import.meta.url), "utf8"), sdk = src("hooks");
  assert.match(sdk, /algo_type: AlgoOrderRootType\.TRAILING_STOP,\s*type: OrderType\.MARKET,\s*trigger_price_type: "MARK_PRICE",\s*quantity: order_quantity,\s*activated_price,\s*callback_value,\s*callback_rate: callback_rate \? new Decimal\(callback_rate\)\.div\(100\)\.toString\(\)/);
  assert.match(sdk, /callbackRate\.lt\(1e-3\) \|\| callbackRate\.gt\(0\.05\)/);
  assert.match(sdk, /order_id: orderId,\s*price: order\.order_price,\s*quantity: [^\n]*,\s*trigger_price: order\.trigger_price,\s*\/\/ trailing stop order fields\s*activated_price: order\.activated_price,\s*callback_value: order\.callback_value,\s*callback_rate: order\.callback_rate/);
  assert.match(src("ui-orders"), /callback_value: isCallbackValue \? value : void 0,\s*callback_rate: isCallbackRate \? `\$\{Number\(value\) \/ 100\}` : void 0/, "Pro never turns one into the other");
  assert.match(sdk, /const \[tpslOrders\] = useOrderStream\(\s*\{\s*symbol: [^\n]*\s*status: OrderStatus\.INCOMPLETE,\s*includes: [^\n]*\s*size: 500/);
  assert.match(readFileSync(new URL("../hooks/useTrailingStops.ts", import.meta.url), "utf8"), /status: OrderStatus\.INCOMPLETE, includes: \[AlgoOrderRootType\.TRAILING_STOP\], size: 500/);
});
