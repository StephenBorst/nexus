import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { positionRisk } from "./riskDesk.mjs";
import { profitCard, removeRequest, stopCard, stopRequest } from "./simpleStop.mjs";
import { confirmStop, profitBox, runRemove, runStop, sameStop, stopLine } from "./simpleStopRun.mjs";

const ETH = "PERP_ETH_USDC", opt = { tick: 0.01, takerBps: 5 };
const pos = (o = {}) => ({ symbol: ETH, position_qty: 0.5, mark_price: 1500, average_open_price: 1468.44, est_liq_price: null, margin_mode: "CROSS", ...o });
const leg = (algo_type, trigger_price, o = {}) => ({ algo_order_id: algo_type === "STOP_LOSS" ? 72 : 71, algo_type, trigger_price, type: "CLOSE_POSITION", algo_status: "NEW", is_activated: true, ...o });
const whole = (legs, o = {}) => ({ algo_order_id: 70, symbol: ETH, algo_type: "POSITIONAL_TP_SL", margin_mode: "CROSS", root_algo_status: "NEW", child_orders: legs, ...o });
const sized = (quantity, legs, o = {}) => whole(legs.map((l) => ({ ...l, type: "MARKET" })), { algo_type: "TP_SL", algo_order_id: 80, quantity, ...o });
const tp = (price = 1600, o = {}) => ({ symbol: ETH, side: "LONG", mode: "CROSS", size: 0.5, price, exit: "TP", ...o });
const sl = (price = 1450) => { const { exit: _, ...p } = tp(price); return p; };
/** A position row the way the SDK hands it over: the position's own order, and the newest sized one. */
const seen = (rows, o = {}) => {
  const read = (x) => ({ tp_trigger_price: x?.child_orders.find((c) => c.algo_type === "TAKE_PROFIT")?.trigger_price, sl_trigger_price: x?.child_orders.find((c) => c.algo_type === "STOP_LOSS")?.trigger_price, algo_order: x });
  const parts = rows.filter((r) => r.algo_type === "TP_SL").sort((a, b) => (b.created_time ?? 0) - (a.created_time ?? 0));
  return pos({ full_tp_sl: read(rows.find((r) => r.algo_type === "POSITIONAL_TP_SL")), partial_tp_sl: { ...read(parts[0]), order_num: parts.length }, ...o });
};

test("the box: what the price typed leaves after fees, on both sides, and what is in the way", () => {
  const b = profitBox(pos(), { ...opt, text: "1600" });
  assert.deepEqual([b.ready, b.label, b.preview.text, b.preview.tone, b.preview.tail, b.draft], [true, "Set take profit at $1,600.00", "+$65.01", "up", " after fees.", 1600]);
  assert.deepEqual(b.plan, tp());
  assert.equal(confirmStop(b.plan, 0.01), "Confirm take profit at $1,600.00");
  const short = profitBox(pos({ position_qty: -0.5, mark_price: 1400 }), { ...opt, text: "1300" });
  assert.deepEqual([short.ready, short.preview.tone, short.plan.side], [true, "up", "SHORT"]);
  assert.equal(profitBox(pos({ average_open_price: 1700 }), { ...opt, text: "1600" }).preview.tone, "down", "above the price but under your entry: it says you lose");
  const resting = seen([sized(0.5, [leg("TAKE_PROFIT", 1600)])]);
  for (const [row, x, label] of [
    [pos(), { text: "" }, "Enter a take profit price"], [pos(), { text: "1500" }, "Take profit is below the price"], [pos(), { text: "1400" }, "Take profit is below the price"],
    [pos({ position_qty: -0.5 }), { text: "1600" }, "Take profit is above the price"], [pos(), { text: "1600", waiting: "Waiting for a live price…" }, "Waiting for a live price…"],
    [pos(), { text: "1600", tick: null }, "Reading ETH’s order rules…"], [resting, { text: "1600" }, "Already at $1,600.00"], [pos({ position_qty: 0 }), { text: "1600" }, "Reading your position…"],
  ]) { const v = profitBox(row, { ...opt, ...x }); assert.deepEqual([v.label, v.ready, v.plan], [label, false, null], label); }
  assert.equal(profitBox(resting, { ...opt, text: "1650" }).label, "Move take profit to $1,650.00");
  assert.equal(sameStop(b.plan, { ...sl(1600) }), false, "an armed take profit never confirms a stop at the same price");
});

test("the chips move the price from your entry, the right way for the side, on the tick, and only where one can rest", () => {
  const long = profitBox(pos({ mark_price: 1470 }), opt).chips, short = profitBox(pos({ position_qty: -0.5, mark_price: 1465 }), opt).chips;
  assert.deepEqual(long.map((c) => [c.pct, c.text, c.off]), [[2, "1497.81", false], [5, "1541.86", false], [10, "1615.28", false]]);
  assert.deepEqual(short.map((c) => [c.pct, Number(c.text), c.off]), [[2, 1439.07, false], [5, 1395.02, false], [10, 1321.6, false]]);
  assert.deepEqual(profitBox(pos({ mark_price: 1545 }), opt).chips.map((c) => c.off), [true, true, false], "a price already passed would fire at once");
  assert.equal(profitBox(pos({ mark_price: 1470 }), { ...opt, text: long[1].text }).chips[1].on, true);
  assert.deepEqual([long[0].say, short[0].say], ["Take profit 2% above your entry price", "Take profit 2% below your entry price"]);
  for (const c of long) assert.equal(profitBox(pos({ mark_price: 1470 }), { ...opt, text: c.text }).ready, true);
});

test("nothing resting: its own order, sized to the position, and the position's slot stays free for a stop", () => {
  const r = stopRequest([], tp());
  assert.deepEqual(r.body, {
    algo_type: "TP_SL", trigger_price_type: "MARK_PRICE", symbol: ETH, margin_mode: "CROSS", reduce_only: true, quantity: 0.5,
    child_orders: [{ algo_type: "TAKE_PROFIT", reduce_only: true, side: "SELL", trigger_price: 1600, symbol: ETH, is_activated: true, type: "MARKET" }],
  });
  assert.equal(stopRequest([], tp(1400, { side: "SHORT" })).body.child_orders[0].side, "BUY");
  assert.equal(stopRequest([sized(0.5, [leg("TAKE_PROFIT", 1600)])], sl()).body.algo_type, "POSITIONAL_TP_SL");
});

test("a stop is already resting: the take profit goes in beside it, and the card shows both", () => {
  const beside = stopRequest([whole([leg("STOP_LOSS", 1400)])], tp());
  assert.deepEqual([beside.how, beside.body.algo_type, beside.body.quantity, beside.sized], ["place", "TP_SL", 0.5, true]);
  const besideSized = stopRequest([sized(0.5, [leg("STOP_LOSS", 1400)])], tp());
  assert.deepEqual([besideSized.how, besideSized.body.algo_type], ["place", "POSITIONAL_TP_SL"], "two sized orders and the SDK hands over the newest only: the stop would drop off the card");
  for (const rows of [[whole([leg("STOP_LOSS", 1400)]), sized(0.5, [leg("TAKE_PROFIT", 1600)])], [sized(0.5, [leg("STOP_LOSS", 1400)]), whole([leg("TAKE_PROFIT", 1600)])], [whole([leg("STOP_LOSS", 1400), leg("TAKE_PROFIT", 1600)])]]) {
    const row = seen(rows);
    assert.deepEqual([stopCard(row, opt).line.lead, profitCard(row, opt).line.lead, stopCard(row, opt).pro, profitCard(row, opt).pro], ["Stop at $1,400.00", "Take profit at $1,600.00", null, null]);
    assert.equal(positionRisk(row).stop.price, 1400);
  }
});

test("a take profit alone no longer sends you to Pro for a stop: the stop goes in beside it", () => {
  const r = stopRequest([whole([leg("TAKE_PROFIT", 1600)])], sl());
  assert.deepEqual([r.how, r.body.algo_type, r.body.quantity, r.body.child_orders.map((c) => c.algo_type)], ["place", "TP_SL", 0.5, ["STOP_LOSS"]]);
});

test("moving edits its own leg; the newest covering one when several rest, so it is never doubled", () => {
  const both = stopRequest([whole([leg("STOP_LOSS", 1400), leg("TAKE_PROFIT", 1550)])], tp());
  assert.deepEqual([both.how, both.was, both.body], ["move", 1550, { order_id: 70, child_orders: [{ order_id: 71, trigger_price: 1600 }] }]);
  const two = stopRequest([whole([leg("STOP_LOSS", 1400)]), sized(0.2, [leg("TAKE_PROFIT", 1520)], { created_time: 1 }), sized(0.5, [leg("TAKE_PROFIT", 1550)], { algo_order_id: 81, created_time: 2 })], tp());
  assert.deepEqual([two.how, two.body.order_id, two.others], ["move", 81, 1]);
  assert.equal(stopRequest([whole([leg("STOP_LOSS", 1400), leg("TAKE_PROFIT", 1550, { is_activated: false })])], tp()).how, "move", "a leg that was switched off comes back on by its new trigger, as the SDK does");
  assert.equal(stopRequest([whole([leg("TAKE_PROFIT", 1550, { type: "LIMIT", price: 1551 })])], tp()).how, "pro");
  assert.equal(profitCard(seen([whole([leg("TAKE_PROFIT", 1550, { type: "LIMIT" })])]), opt).pro, "Change the take profit in Pro →");
});

test("the card: a take profit on part of the position, or one it can't make out, is never 'none'", () => {
  assert.equal(profitCard(pos(), opt).line, null);
  assert.equal(profitCard(pos(), opt).label, "Take profit");
  assert.equal(profitCard(seen([sized(0.5, [leg("TAKE_PROFIT", 1600)])]), opt).label, "Move TP");
  assert.equal(profitCard(seen([sized(0.2, [leg("TAKE_PROFIT", 1600)])]), opt).line.lead, "Take profit at $1,600.00 on part of the position");
  assert.equal(profitCard(seen([whole([leg("STOP_LOSS", 1400)]), sized(0.5, [leg("TAKE_PROFIT", 1600)], { created_time: 1 }), sized(0.1, [leg("STOP_LOSS", 1300)], { created_time: 2 })]), opt).line.lead, "More than one TP / SL order is resting: see Open orders");
  assert.equal(profitCard(seen([whole([leg("TAKE_PROFIT", 1600, { is_activated: false })])]), opt).line, null);
});

test("taking it off cancels its order only when nothing else is armed in it", () => {
  assert.deepEqual(removeRequest([sized(0.5, [leg("TAKE_PROFIT", 1600)]), whole([leg("STOP_LOSS", 1400)])], tp()), { how: "cancel", id: 80 });
  assert.deepEqual(removeRequest([whole([leg("STOP_LOSS", 1400), leg("TAKE_PROFIT", 1600)])], tp()), { how: "off", body: { order_id: 70, child_orders: [{ order_id: 71, is_activated: false }] } });
  assert.deepEqual(removeRequest([whole([leg("STOP_LOSS", 1400, { is_activated: false }), leg("TAKE_PROFIT", 1600)])], tp()), { how: "cancel", id: 70 });
  assert.equal(removeRequest([whole([leg("STOP_LOSS", 1400)])], tp()).how, "gone");
  assert.equal(removeRequest([whole([leg("TAKE_PROFIT", 1600)], { is_triggered: true })], tp()).how, "pro");
});

// ── the run, against a small Orderly with its two rules: one position order a position, and no leg added by an edit ──
const http = (status, message = "") => Object.assign(new Error(message), { status });
function orderly(rows = [], { fail = null, lands = true, readFails = 0 } = {}) {
  const sent = []; let reads = 0, id = 90;
  const stops = () => rows.flatMap((r) => r.child_orders.filter((c) => c.algo_type === "STOP_LOSS" && c.is_activated !== false).map((c) => `${c.algo_order_id}@${c.trigger_price}`)).join();
  const before = stops(), lost = [];
  const land = (fn) => { if (lands) fn(); lost.push(stops()); if (fail) throw fail; return { success: true, data: {} }; };
  const find = (n) => { const o = rows.find((r) => r.algo_order_id === n); if (!o) throw http(400, "no such order"); return o; };
  return { sent, rows, stopsHeld: () => lost.every((x) => x === before), stops, io: {
    read: async () => { reads += 1; if (reads <= readFails) throw http(500); return { success: true, data: { rows: structuredClone(rows), meta: { total: rows.length } } }; },
    place: async (b) => { sent.push(["place", b]); return land(() => {
      if (b.algo_type === "POSITIONAL_TP_SL" && rows.some((r) => r.algo_type === b.algo_type)) throw http(400, "Maximum 1 untriggered POSITIONAL_TP_SL");
      rows.push({ ...b, algo_order_id: id++, created_time: id, root_algo_status: "NEW", child_orders: b.child_orders.map((c) => ({ ...c, algo_order_id: id++ })) });
    }); },
    edit: async (b) => { sent.push(["edit", b]); return land(() => { for (const c of b.child_orders) { const x = find(b.order_id).child_orders.find((y) => y.algo_order_id === c.order_id); if (!x) throw http(400, "no such leg"); if (c.trigger_price) Object.assign(x, { trigger_price: c.trigger_price, is_activated: true }); else x.is_activated = c.is_activated; } }); },
    cancel: async (n) => { sent.push(["cancel", n]); return land(() => { rows.splice(rows.indexOf(find(n)), 1); }); },
    wait: async () => {},
  } };
}
const run = async (o, p = tp()) => { const r = await runStop(p, o.io); return { ...stopLine(r, 0.01), kind: r.kind }; };
const off = async (o, p = tp()) => { const r = await runRemove(p, o.io); return { ...stopLine(r, 0.01), kind: r.kind }; };

test("set, move, take off, set again: said only once Orderly's own list shows it, and the stop never changes", async () => {
  for (const rows of [[], [whole([leg("STOP_LOSS", 1400)])], [sized(0.5, [leg("STOP_LOSS", 1400)])], [whole([leg("STOP_LOSS", 1400), leg("TAKE_PROFIT", 1700)])], [sized(0.5, [leg("STOP_LOSS", 1400), leg("TAKE_PROFIT", 1700)])]]) {
    const o = orderly(structuredClone(rows));
    assert.equal((await run(o)).kind, "set");
    assert.equal((await run(o, tp(1650))).text, "Take profit moved to $1,650.00.");
    assert.equal((await run(o, tp(1650))).text, "Your take profit is already at $1,650.00.");
    assert.deepEqual([(await off(o)).text, removeRequest(o.rows, tp()).how], ["Take profit removed.", "gone"]);
    assert.equal((await run(o)).kind, "set");
    assert.equal(o.rows.flatMap((r) => r.child_orders).filter((c) => c.algo_type === "TAKE_PROFIT" && c.is_activated !== false).length, 1, "never two");
    assert.equal(o.stopsHeld(), true);
  }
  assert.equal((await run(orderly())).text, "Take profit set at $1,600.00. It covers 0.5 ETH: set it again if you add to the position.");
});

test("then a stop on top of it, and a move of each: one of each, always", async () => {
  const o = orderly();
  await run(o); assert.equal((await run(o, sl())).text, "Stop set at $1,450.00.");
  await run(o, tp(1700)); await run(o, sl(1460));
  assert.deepEqual(o.rows.map((r) => [r.algo_type, r.child_orders.map((c) => c.trigger_price)]), [["TP_SL", [1700]], ["POSITIONAL_TP_SL", [1460]]]);
});

test("no take profit action ever cancels, edits or replaces a stop, whatever is resting", async () => {
  let seed = 20261223; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  let sent = 0;
  for (let i = 0; i < 1500; i++) {
    let n = 100; const rows = [];
    const legs = () => ["STOP_LOSS", "TAKE_PROFIT"].filter(() => rnd() < 0.6).map((t) => leg(t, t === "STOP_LOSS" ? 1300 + Math.floor(rnd() * 100) : 1550 + Math.floor(rnd() * 100), { algo_order_id: n++, is_activated: rnd() < 0.8, type: rnd() < 0.1 ? "LIMIT" : "MARKET", algo_status: rnd() < 0.1 ? "CANCELLED" : "NEW" }));
    if (rnd() < 0.6) rows.push(whole(legs(), { algo_order_id: n++ }));
    for (let k = Math.floor(rnd() * 3); k > 0; k--) rows.push({ ...whole(legs()), algo_type: "TP_SL", quantity: rnd() < 0.5 ? 0.5 : 0.2, algo_order_id: n++, created_time: n });
    const o = orderly(rows), before = o.stops();
    for (const act of [() => run(o), () => run(o, tp(1700)), () => off(o)]) { const r = await act(); assert.ok(!["refused", "kept"].includes(r.kind), `${r.kind}: ${r.text}`); }
    assert.equal(o.stops(), before); assert.equal(o.stopsHeld(), true); sent += o.sent.length;
  }
  assert.ok(sent > 3000);
});

test("unread sends nothing; a refusal and a lost reply are named as the take profit they are", async () => {
  for (const f of [run, off]) { const o = orderly([], { readFails: 1 }); assert.deepEqual([(await f(o)).kind, o.sent.length], ["unread", 0]); }
  const rest = () => [sized(0.5, [leg("TAKE_PROFIT", 1550)])];
  assert.equal((await run(orderly([], { fail: http(400, "trigger price invalid"), lands: false }))).text, "No take profit was set. Orderly refused it: trigger price invalid.");
  assert.equal((await run(orderly(rest(), { fail: http(400, "no"), lands: false }))).text, "Your take profit didn’t move. It’s still at $1,550.00. Orderly said: no.");
  assert.equal((await off(orderly(rest(), { fail: http(400, "no"), lands: false }))).text, "Your take profit is still there. Orderly said: no.");
  for (const f of [run, off]) {
    assert.ok(["set", "removed"].includes((await f(orderly(rest(), { fail: http(502) }))).kind), "lost, but it happened");
    assert.match((await f(orderly(rest(), { fail: http(502), lands: false }))).text, /The take profit may or may not .*check Open orders/);
  }
});

test("pinned to Orderly's SDK: a sized order's body, switching one leg off, and Pro showing both kinds together", () => {
  const src = (p) => readFileSync(new URL(`../../node_modules/@orderly.network/${p}/dist/index.mjs`, import.meta.url), "utf8"), sdk = src("hooks");
  assert.match(sdk, /algo_type: AlgoOrderRootType\.TP_SL,\s*trigger_price_type: TriggerPriceType\.MARK_PRICE,\s*reduce_only: true,\s*quantity: values\.quantity,\s*symbol: values\.symbol,\s*child_orders,\s*margin_mode/);
  assert.match(sdk, /order_id: Number\(oldOrder\.algo_order_id\),\s*is_activated: false/);
  assert.match(sdk, /partialPositionOrders = orders\?\.filter[\s\S]{0,700}return b\.created_time - a\.created_time;/, "the card gets the newest sized order");
  assert.match(sdk, /tp_trigger_price: full_tp_sl\?\.tp_trigger_price/);
  assert.match(src("ui-tpsl"), /const \{ fullPositionOrder, partialPositionOrders: partialPositionOrders2 \} = findPositionTPSLFromOrders/);
});
