import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as card from "./simpleStop.mjs";
import * as run_ from "./simpleStopRun.mjs";
import { positionRisk } from "./riskDesk.mjs";
import { backstopOrder } from "../../workers/nexus-agent-exec/backstop.mjs";

const S = { ...card, ...run_ };
const ETH = "PERP_ETH_USDC";
const pos = (o = {}) => ({ symbol: ETH, position_qty: 0.5, mark_price: 1500, average_open_price: 1468.44, est_liq_price: null, margin_mode: "CROSS", ...o });
const opt = { tick: 0.01, takerBps: 5 };
const box = (o = {}, x = {}) => S.stopBox(pos(o), { ...opt, ...x });
const leg = (algo_type, trigger_price, o = {}) => ({ algo_order_id: algo_type === "STOP_LOSS" ? 72 : 71, algo_type, trigger_price, type: "CLOSE_POSITION", algo_status: "NEW", is_activated: true, ...o });
const whole = (legs, o = {}) => ({ algo_order_id: 70, symbol: ETH, algo_type: "POSITIONAL_TP_SL", margin_mode: "CROSS", root_algo_status: "NEW", child_orders: legs, ...o });
const sized = (quantity, legs, o = {}) => whole(legs.map((l) => ({ ...l, type: "MARKET" })), { algo_type: "TP_SL", algo_order_id: 80, quantity, ...o });
const plan = (price = 1450, o = {}) => ({ symbol: ETH, side: "LONG", mode: "CROSS", size: 0.5, price, ...o });
const list = (rows, total = rows.length) => ({ success: true, data: { rows, meta: { total } } });

test("breakeven pays back both taker fees, never a tick short, on both sides and at any price", () => {
  for (const [entry, tick] of [[1468.44, 0.01], [46198.2, 0.1], [0.0039744, 0.0000001], [59.137, 0.001]]) for (const bps of [0, 2.5, 5, 10]) for (const side of ["LONG", "SHORT"]) {
    const p = S.breakevenPrice({ side, entry, takerBps: bps, tick }), net = (x) => (side === "LONG" ? 1 : -1) * (x - entry) - (bps / 1e4) * (x + entry), away = side === "LONG" ? -tick : tick;
    assert.ok(net(p) >= -entry * 1e-9, `${side} ${entry} at ${bps}: ${p} leaves ${net(p)}`);
    assert.ok(net(p + away) < entry * 1e-9, "and the next tick back would lose");
  }
  assert.equal(S.breakevenPrice({ side: "LONG", entry: 1468.44, takerBps: 5, tick: 0.01 }), 1469.91);
  for (const bad of [{ takerBps: null }, { entry: 0 }, { tick: null }]) assert.equal(S.breakevenPrice({ side: "LONG", entry: 1468.44, takerBps: 5, tick: 0.01, ...bad }), null, "never a guessed fee");
});

test("the box: the price typed, what it leaves after fees, and what is in the way", () => {
  const b = box({}, { text: "1450" });
  assert.deepEqual([b.ready, b.label, b.preview.text, b.preview.tone, b.preview.tail], [true, "Set stop at $1,450.00", "−$9.95", "down", " after fees."]);
  assert.deepEqual(b.plan, { symbol: ETH, side: "LONG", mode: "CROSS", size: 0.5, price: 1450 });
  assert.equal(S.confirmStop(b.plan, 0.01), "Confirm stop at $1,450.00");
  assert.equal(box({}, { text: "1450", takerBps: null }).preview.tail, " before fees.");
  const cases = [
    [{}, { text: "" }, "Enter a stop price"], [{}, { text: "." }, "Enter a stop price"], [{}, { text: "1450", waiting: "Waiting for a live price…" }, "Waiting for a live price…"],
    [{}, { text: "1450", tick: null }, "Reading ETH’s order rules…"], [{}, { text: "1500" }, "Stop is above the price"], [{}, { text: "1600" }, "Stop is above the price"],
    [{ position_qty: -0.5 }, { text: "1450" }, "Stop is below the price"], [{ est_liq_price: 1400 }, { text: "1400" }, "Stop is past liquidation"],
    [{ position_qty: -0.5, est_liq_price: 1600 }, { text: "1650" }, "Stop is past liquidation"], [{ full_tp_sl: { sl_trigger_price: 1450 } }, { text: "1450" }, "Already at $1,450.00"], [{ position_qty: 0 }, { text: "1450" }, "Reading your position…"],
  ];
  for (const [o, x, label] of cases) { const v = box(o, x); assert.deepEqual([v.label, v.ready, v.plan], [label, false, null], label); }
  assert.equal(box({ full_tp_sl: { sl_trigger_price: 1450 } }, { text: "1460" }).label, "Move stop to $1,460.00");
  assert.equal(box({}, { text: "1600" }).preview, null, "no P&L for a stop that can't rest there");
});

test("breakeven is offered only where it can rest, and only when it beats the stop already there", () => {
  const at = (o) => S.stopCard(pos(o), opt);
  assert.equal(at({}).breakeven, "1469.91");
  assert.equal(box({}, { text: "1469.91" }).preview.tone === "down", false);
  assert.equal(at({ mark_price: 1469.91 }).breakeven, null, "at the mark it would fire at once");
  assert.equal(at({ mark_price: 1469 }).breakeven, null, "above the entry but not past the fees");
  assert.equal(at({ position_qty: -0.5 }).breakeven, null);
  assert.equal(at({ position_qty: -0.5, mark_price: 1400 }).breakeven, "1466.97");
  assert.equal(at({ full_tp_sl: { sl_trigger_price: 1450 } }).breakeven, "1469.91");
  for (const sl of [1469.91, 1480]) assert.equal(at({ full_tp_sl: { sl_trigger_price: sl } }).breakeven, null, "never a step back");
  assert.equal(S.stopCard(pos(), { ...opt, takerBps: null }).breakeven, null);
  assert.equal(box({ mark_price: 1469 }).breakeven.note, "Breakeven after fees is $1,469.91. ETH isn’t past it yet.");
});

test("the card says where the stop rests and what it leaves; an order only Pro can change says so", () => {
  const at = (o) => S.stopCard(pos(o), opt);
  assert.deepEqual([at({}).label, at({}).line, at({}).pro], ["Set a stop", null, null]);
  const c = at({ full_tp_sl: { sl_trigger_price: 1450, algo_order: whole([leg("STOP_LOSS", 1450)]) } });
  assert.equal(`${c.line.lead}${c.line.pnl.lead}${c.line.pnl.text}${c.line.pnl.tail}`, "Stop at $1,450.00: about −$9.95 after fees");
  assert.deepEqual([c.label, c.pro], ["Move stop", null]);
  assert.deepEqual([at({ full_tp_sl: { algo_order: whole([leg("TAKE_PROFIT", 1600)]) } }).pro, at({ full_tp_sl: { algo_order: whole([leg("TAKE_PROFIT", 1600)]) } }).label], [null, "Set a stop"], "a take profit alone never sends you to Pro for a stop");
  assert.equal(at({ full_tp_sl: { sl_trigger_price: 1450, algo_order: whole([leg("STOP_LOSS", 1450, { type: "LIMIT", price: 1449 })]) } }).pro, "Change the stop in Pro →");
  assert.equal(S.stopCard(pos({ position_qty: 0 }), opt), null);
});

test("a stop leg that was switched off is not a stop, whatever price is still on it", () => {
  const off = pos({ full_tp_sl: { sl_trigger_price: 1450, algo_order: whole([leg("TAKE_PROFIT", 1600), leg("STOP_LOSS", 1450, { is_activated: false })]) } });
  assert.equal(positionRisk(off).stop.kind, "none");
  assert.deepEqual([S.stopCard(off, opt).label, S.stopCard(off, opt).pro], ["Set a stop", null]);
});

test("nothing resting: Orderly's position stop, field for field the one our agent rests", () => {
  for (const [side, qty] of [["LONG", 0.5], ["SHORT", 0.5]]) assert.deepEqual(S.stopRequest([], plan(1450, { side, size: qty })).body, backstopOrder({ symbol: ETH, direction: side, triggerPrice: 1450 }));
  assert.equal(S.stopRequest([], plan(1450, { mode: "ISOLATED" })).body.margin_mode, "ISOLATED");
});

test("a stop that covers the position is edited in place, its take profit untouched", () => {
  const edit = (id) => ({ order_id: id, child_orders: [{ order_id: 72, trigger_price: 1450 }] });
  const both = S.stopRequest([whole([leg("TAKE_PROFIT", 1600), leg("STOP_LOSS", 1400)])], plan());
  assert.deepEqual([both.how, both.was, both.body], ["move", 1400, edit(70)]);
  assert.deepEqual(S.stopRequest([sized(0.5, [leg("STOP_LOSS", 1400)])], plan()).body, edit(80), "the exits Simple's own ticket makes carry a size");
  assert.equal(S.stopRequest([whole([leg("STOP_LOSS", 1450)])], plan()).how, "same");
  assert.deepEqual(S.stopRequest([whole([leg("STOP_LOSS", 1400, { is_activated: false })])], plan()).body, edit(70), "switched back on by its new trigger, as the SDK does");
});

test("a smaller stop, or several, stay; the position stop goes in beside them", () => {
  const half = S.stopRequest([sized(0.2, [leg("STOP_LOSS", 1400)])], plan());
  assert.deepEqual([half.how, half.others, half.body.algo_type], ["place", 1, "POSITIONAL_TP_SL"]);
  assert.deepEqual([S.stopRequest([sized(0.5, [leg("STOP_LOSS", 1400)]), sized(0.5, [leg("STOP_LOSS", 1300)])], plan()).how, S.stopRequest([sized(0.5, [leg("TAKE_PROFIT", 1600)])], plan()).others], ["place", 0]);
  const beside = S.stopRequest([whole([leg("STOP_LOSS", 1400)]), sized(0.5, [leg("STOP_LOSS", 1300)])], plan());
  assert.deepEqual([beside.how, beside.body.order_id, beside.others], ["move", 70, 1]);
});

test("never touched: a stop that fired, one with a limit price", () => {
  for (const o of [whole([leg("TAKE_PROFIT", 1600, { is_triggered: true })], { is_triggered: true }), whole([leg("STOP_LOSS", 1400, { type: "LIMIT" })]), whole([leg("STOP_LOSS", 1400, { is_triggered: true })]), whole([leg("STOP_LOSS", 1400, { algo_status: "FILLED" })]), whole([leg("STOP_LOSS", 1400)], { trigger_time: 5 })]) {
    const r = S.stopRequest([o], plan());
    assert.deepEqual([r.how, r.body], ["pro", undefined]);
  }
});

test("what is resting is this position's own, and a list that isn't whole is unread", () => {
  const rows = [whole([leg("STOP_LOSS", 1400)]), whole([], { symbol: "PERP_SOL_USDC" }), whole([], { margin_mode: "ISOLATED" }), whole([], { root_algo_status: "CANCELLED" }), whole([], { algo_type: "BRACKET" })];
  assert.equal(S.restingExits(list(rows), plan()).length, 1);
  assert.equal(S.restingExits(list(rows, 101), plan()), null);
  for (const r of [null, {}, { success: false, data: { rows: [] } }, { success: true, data: {} }]) assert.equal(S.restingExits(r, plan()), null);
});

// ── the run ──
const http = (status, message = "") => Object.assign(new Error(message), { status });
/** A small Orderly: `place` / `edit` change the list unless told to refuse, lose the reply, or stay silent. */
function orderly(rows = [], { fail = null, lands = true, readFails = 0, laterReadFails = false } = {}) {
  const sent = []; let reads = 0;
  const land = (fn) => { if (lands) fn(); if (fail) throw fail; return { success: true, data: {} }; };
  return { sent, io: {
    read: async () => { reads += 1; if (reads <= readFails || (laterReadFails && reads > 1)) throw http(500); return list(structuredClone(rows)); },
    place: async (b) => { sent.push(["place", b]); return land(() => rows.push({ ...b, algo_order_id: 90, root_algo_status: "NEW", child_orders: b.child_orders.map((c) => ({ ...c, algo_order_id: 91 })) })); },
    edit: async (b) => { sent.push(["edit", b]); return land(() => { for (const c of b.child_orders) rows.flatMap((r) => r.child_orders).find((x) => x.algo_order_id === c.order_id).trigger_price = c.trigger_price; }); },
    wait: async () => {},
  } };
}
const run = async (o, p = plan()) => { const r = await S.runStop(p, o.io); return { ...S.stopLine(r, 0.01), kind: r.kind, sent: o.sent }; };

test("set and moved are said only once Orderly's own list shows the stop there", async () => {
  const a = await run(orderly());
  assert.deepEqual([a.kind, a.tone, a.text, a.sent.length], ["set", "ok", "Stop set at $1,450.00.", 1]);
  const b = await run(orderly([whole([leg("STOP_LOSS", 1400)])]));
  assert.deepEqual([b.text, b.sent[0][0]], ["Stop moved to $1,450.00.", "edit"]);
  assert.equal((await run(orderly([sized(0.2, [leg("STOP_LOSS", 1400)])]))).text, "Stop set at $1,450.00. Your other TP / SL orders are still resting.");
  const c = await run(orderly([], { lands: false }));
  assert.deepEqual([c.kind, c.text], ["accepted", "Orderly took the stop at $1,450.00. It shows here once it’s resting."]);
});

test("a stop the screen missed is moved, never doubled; the same one again sends nothing", async () => {
  const twice = orderly();
  await run(twice); await run(twice);
  assert.equal(twice.sent.length, 1);
  await run(twice, plan(1460));
  assert.deepEqual(twice.sent.map((s) => s[0]), ["place", "edit"]);
});

test("unread means nothing is sent, a refusal says what still protects you, and a lost reply is never 'nothing happened'", async () => {
  const unread = await run(orderly([], { readFails: 1 }));
  assert.deepEqual([unread.kind, unread.tone, unread.sent.length], ["unread", "alarm", 0]);
  assert.equal((await run(orderly([], { fail: http(400, "trigger price invalid"), lands: false }))).text, "No stop was set. Orderly refused it: trigger price invalid.");
  assert.equal((await run(orderly([whole([leg("STOP_LOSS", 1400)])], { fail: http(400, "no"), lands: false }))).text, "Your stop didn’t move. It’s still at $1,400.00. Orderly said: no.");
  assert.equal((await run(orderly([], { fail: new TypeError("Failed to fetch") }))).kind, "set", "lost, but it is there");
  const lost = await run(orderly([], { fail: http(502), lands: false }));
  assert.deepEqual([lost.kind, lost.tone], ["unknown", "alarm"]);
  assert.match(lost.text, /may or may not be at \$1,450\.00: check Open orders/);
  assert.equal((await run(orderly([], { fail: http(502), laterReadFails: true }))).kind, "unknown");
  const pro = await run(orderly([whole([leg("STOP_LOSS", 1400, { type: "LIMIT" })])]));
  assert.deepEqual([pro.kind, pro.sent.length], ["pro", 0]);
});

test("the box and the run load on the first tap, not with the page", () => {
  const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  assert.match(src("pages/perp/views.ts"), /StopBox = lazy\(\(\) => import\("\.\/StopBox"\)\)/);
  for (const f of ["hooks/useSimpleOrders.ts", "pages/perp/SimplePositions.tsx", "lib/simpleStop.mjs", "lib/simpleTrade.mjs"]) assert.doesNotMatch(src(f), /from "[^"]*simpleStopRun|from "\.\/StopBox"/, f);
});

test("pinned to Orderly's SDK: how it finds, places and edits a position's stop", () => {
  const sdk = readFileSync(new URL("../../node_modules/@orderly.network/hooks/dist/index.mjs", import.meta.url), "utf8");
  assert.match(sdk, /order\.algo_type === AlgoOrderRootType\.POSITIONAL_TP_SL && \(order\.margin_mode \?\? MarginMode\.CROSS\) === marginMode && \(order\.root_algo_status === OrderStatus\.NEW \|\| order\.root_algo_status === OrderStatus\.REPLACED \|\| order\.root_algo_status === OrderStatus\.PARTIAL_FILLED\)/);
  assert.match(sdk, /const orderId = latest\.algo_order_id;/);
  assert.match(sdk, /return doUpdateOrder\(\s*\{\s*order_id: orderId,\s*child_orders: childOrders\s*\}/);
  assert.match(sdk, /const update = \{ order_id: orderId \};/);
  assert.match(sdk, /triggerChanged \|\| oldOrder\.is_activated === false && !configuredPendingLeg\) \{\s*update\.trigger_price = nextTriggerPrice;/);
  assert.match(sdk, /Cannot add a missing TP\/SL child while editing/);
});
