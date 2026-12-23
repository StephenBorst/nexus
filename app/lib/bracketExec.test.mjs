// The Bracket Ticket places the trade (PR 3): the whole run against a fake Orderly + Lab. No network: every reply is a
// plain object, every call recorded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  runBracket, outcomeView, submitGate, submitLock, staleSources, staleLine, confirmLines, closeOrder, closeResult,
  entryFrom, bracketResting, fillInside, brokenRunView, STALE_MS, STALE_WORDS, FILL_TRIES,
} from "./bracketExec.mjs";
import { ticketOrders, TICKET_TAG, TICKET_SOURCE, TIME_STOP_H } from "./bracketTicket.mjs";
import { ACCOUNT_FRESH_MS } from "./priceFeedWatch.mjs";
import { ticketView, hourlyFromTv, rulesFromInfo } from "./bracketView.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const NOW = Date.UTC(2026, 11, 11, 7, 0);
const PLAN = { coin: "ETH", symbol: "PERP_ETH_USDC", side: "LONG", qty: 0.5, stop: 96.4, target: 105.4, leverage: 3, currentLeverage: 3, entryText: "$100.00", stopText: "$96.40", targetText: "$105.40" };
const ok = (data) => ({ success: true, data });
const filledList = (price = 100.05, qty = 0.5) => ok({ rows: [{ order_id: 777, status: "FILLED", average_executed_price: price, executed_quantity: qty }] });
const restingList = (stop = 96.4) => ok({ rows: [{ symbol: "PERP_ETH_USDC", algo_type: "POSITIONAL_TP_SL", algo_status: "NEW", child_orders: [{ algo_type: "TAKE_PROFIT", trigger_price: 105.4 }, { algo_type: "STOP_LOSS", trigger_price: stop }] }] });

/** A fake Orderly + Lab: each slot is a reply, an Error to throw, or a function of the call count. */
function fakeIo(over = {}) {
  const calls = [];
  const slot = (name, dflt) => async (arg) => {
    calls.push([name, arg]);
    const n = calls.filter((c) => c[0] === name).length;
    const v = name in over ? over[name] : dflt;
    const out = typeof v === "function" ? v(n, arg) : v;
    if (out instanceof Error) throw out;
    return out;
  };
  const io = {
    labAuth: slot("labAuth", { ok: true }),
    setLeverage: slot("setLeverage", ok({})),
    placeOrder: slot("placeOrder", ok({ order_id: 777 })),
    readOrders: slot("readOrders", filledList()),
    placeAlgo: slot("placeAlgo", ok({ rows: [{ order_id: 9 }] })),
    readAlgo: slot("readAlgo", restingList()),
    postCall: slot("postCall", { ok: true }),
    wait: async () => {},
    now: () => NOW,
  };
  return { io, calls, names: () => calls.map((c) => c[0]) };
}
const refused = (message, status = 400) => Object.assign(new Error(message), { status, code: -1000 });
const PLAIN = /[a-z]+_[a-z]+|\bedge\b|proven|guarantee|should|\bPR\b|undefined|NaN|\[object/i;

test("happy path: signature → entry → fill read back → stop/target placed and seen resting → graded call", async () => {
  const f = fakeIo();
  const steps = [];
  const o = await runBracket(PLAN, { ...f.io, onStep: (k) => steps.push(k) });
  assert.equal(o.kind, "done");
  assert.deepEqual(f.names(), ["labAuth", "placeOrder", "readOrders", "placeAlgo", "readAlgo", "postCall"], "the signature comes before any order; leverage already 3× = not touched");
  assert.deepEqual(steps, ["sign", "entry", "fill", "bracket", "verify", "call"]);
  const bodies = ticketOrders(PLAN);
  assert.deepEqual(f.calls[1][1], bodies.entry, "the entry is PR 1's body exactly");
  assert.equal(f.calls[1][1].order_tag, TICKET_TAG);
  assert.deepEqual(f.calls[3][1], bodies.bracket, "the stop/target is PR 1's body exactly");
  assert.ok(f.calls[3][1].child_orders.every((c) => c.reduce_only === true && c.type === "CLOSE_POSITION"));
  const call = f.calls[5][1];
  assert.equal(call.entryPrice, 100.05, "the call's entry = the fill, not the mark");
  assert.equal(call.stopLoss, 96.4);
  assert.equal(call.takeProfit1, 105.4);
  assert.equal(call.timeStopH, TIME_STOP_H);
  assert.equal(call.startedFrom, TICKET_SOURCE);
  assert.equal(call.isPublic, true);
  assert.deepEqual(o.call, { posted: true, id: call.id });
  const v = outcomeView(o, (p) => `$${p.toFixed(2)}`);
  assert.equal(v.tone, "ok");
  assert.equal(v.title, "Placed: long 0.5 ETH at $100.05.");
  assert.equal(v.close, null);
  assert.match(v.lines.join(" "), /rest on Orderly/);
  assert.match(v.lines.join(" "), /graded call is posted/);
});

test("leverage: set first when it differs; refused = nothing placed", async () => {
  const f = fakeIo();
  await runBracket({ ...PLAN, currentLeverage: 10 }, f.io);
  assert.deepEqual(f.names().slice(0, 3), ["labAuth", "setLeverage", "placeOrder"]);
  assert.equal(f.calls[1][1], 3);
  const g = fakeIo({ setLeverage: { success: false, message: "leverage too high" } });
  const o = await runBracket({ ...PLAN, currentLeverage: 10 }, g.io);
  assert.equal(o.kind, "not_placed");
  assert.ok(!g.names().includes("placeOrder"), "no order after a refused leverage change");
  assert.match(outcomeView(o).lines[0], /refused the leverage change on ETH: leverage too high/);
});

test("signature declined = nothing placed, no order sent", async () => {
  const f = fakeIo({ labAuth: { ok: false, error: "User rejected the request." } });
  const o = await runBracket(PLAN, f.io);
  assert.equal(o.kind, "not_placed");
  assert.deepEqual(f.names(), ["labAuth"]);
  const v = outcomeView(o);
  assert.equal(v.title, "Nothing was placed.");
  assert.match(v.lines[0], /User rejected the request/);
});

test("entry refused by Orderly = nothing placed; entry with no answer = check your position, never 'nothing placed'", async () => {
  const f = fakeIo({ placeOrder: { success: false, message: "Insufficient margin" } });
  const o = await runBracket(PLAN, f.io);
  assert.equal(o.kind, "not_placed");
  assert.ok(!f.names().includes("placeAlgo"));
  assert.match(outcomeView(o).lines[0], /Insufficient margin/);
  const g = fakeIo({ placeOrder: refused("order value too small") });
  assert.equal((await runBracket(PLAN, g.io)).kind, "not_placed", "an HTTP refusal is an answer");
  const h = fakeIo({ placeOrder: new TypeError("Failed to fetch") });
  const u = await runBracket(PLAN, h.io);
  assert.equal(u.kind, "entry_unknown");
  const v = outcomeView(u);
  assert.equal(v.tone, "alarm");
  assert.doesNotMatch(v.title + v.lines.join(" "), /Nothing was placed/);
  assert.match(v.lines.join(" "), /may still have reached Orderly/);
  assert.match(v.lines.join(" "), /Don’t press place twice/);
});

test("PARTIAL FAILURE: the entry filled, the stop/target was refused → an unmistakable alarm naming the open position", async () => {
  const f = fakeIo({ placeAlgo: { success: false, message: "Trigger price is invalid" }, readAlgo: ok({ rows: [] }) });
  const o = await runBracket(PLAN, f.io);
  assert.equal(o.kind, "unprotected");
  assert.equal(f.names().filter((n) => n === "placeAlgo").length, 2, "tried twice");
  assert.equal(o.bracket.placed, false);
  const v = outcomeView(o, (p) => `$${p.toFixed(2)}`);
  assert.equal(v.tone, "alarm");
  assert.equal(v.title, "UNPROTECTED POSITION: ETH LONG HAS NO STOP.");
  const text = v.lines.join(" ");
  assert.match(text, /Your long 0\.5 ETH \(filled at \$100\.05\) is OPEN on Orderly with NO stop and NO target\./, "the exact position");
  assert.match(text, /stop \$96\.40, target \$105\.40\) was not placed: Trigger price is invalid/, "what failed, in Orderly's words");
  assert.match(text, /close it below, or set a stop on the Trade page \(in Pro\)/);
  assert.deepEqual(v.close, { qty: 0.5, label: "Close 0.5 ETH now (market, reduce-only)" }, "a one-tap close of exactly the fill");
  assert.match(text, /graded call is posted/, "a confirmed entry is still logged as its call");
  assert.deepEqual(closeOrder({ symbol: "PERP_ETH_USDC", side: "LONG", qty: 0.5 }), { symbol: "PERP_ETH_USDC", order_type: "MARKET", side: "SELL", order_quantity: 0.5, reduce_only: true, order_tag: TICKET_TAG });
  assert.match(closeResult(ok({}), null, { coin: "ETH", qty: 0.5 }), /^Close sent/);
  assert.match(closeResult(null, new Error("rate limit"), { coin: "ETH", qty: 0.5 }), /didn’t go through \(rate limit\)\. Close ETH on the Trade page now\./);
  // the stop/target that throws (no answer) is the same alarm
  const g = fakeIo({ placeAlgo: new TypeError("Failed to fetch"), readAlgo: new TypeError("Failed to fetch") });
  assert.equal((await runBracket(PLAN, g.io)).kind, "unprotected");
});

test("a refused place whose stop/target is in fact resting (a lost reply) counts as placed", async () => {
  const f = fakeIo({ placeAlgo: refused("timeout"), readAlgo: restingList() });
  assert.equal((await runBracket(PLAN, f.io)).kind, "done");
  const g = fakeIo({ readAlgo: ok({ rows: [] }) });
  const o = await runBracket(PLAN, g.io);
  assert.equal(o.kind, "unverified", "accepted but not seen resting: said, never called done");
  assert.match(outcomeView(o).lines[0], /couldn’t see them resting yet/);
});

test("a fill already past a level: no stop/target placed there, the alarm says so, no call", async () => {
  const f = fakeIo({ readOrders: filledList(96.0) });
  const o = await runBracket(PLAN, f.io);
  assert.equal(o.kind, "unprotected");
  assert.ok(!f.names().includes("placeAlgo"));
  assert.ok(!f.names().includes("postCall"));
  const v = outcomeView(o, (p) => `$${p}`);
  assert.match(v.lines.join(" "), /fill landed past your stop or target/);
  assert.match(v.lines.join(" "), /No call was posted/);
});

test("the fill can't be read back: the stop/target still goes on, no call is posted, and it says so", async () => {
  const f = fakeIo({ readOrders: ok({ rows: [] }) });
  const o = await runBracket(PLAN, f.io);
  assert.equal(o.kind, "unconfirmed");
  assert.equal(f.names().filter((n) => n === "readOrders").length, FILL_TRIES);
  assert.ok(f.names().includes("placeAlgo"));
  assert.ok(!f.names().includes("postCall"), "a call posts only on a confirmed fill");
  assert.match(outcomeView(o).lines.join(" "), /No call was posted: the fill couldn’t be confirmed/);
  const g = fakeIo({ readOrders: ok({ rows: [] }), placeAlgo: { success: false, message: "no position" }, readAlgo: ok({ rows: [] }) });
  const u = await runBracket(PLAN, g.io);
  assert.equal(u.kind, "unconfirmed_unprotected");
  const v = outcomeView(u, (p) => `$${p}`);
  assert.equal(v.tone, "alarm");
  assert.match(v.title, /CHECK YOUR ETH POSITION NOW: IT MAY HAVE NO STOP\./);
  assert.ok(v.close);
});

test("a run that breaks somewhere unexpected is an alarm to check the position, never silence", () => {
  const v = brokenRunView("PERP_ETH_USDC", "x is not a function");
  assert.equal(v.tone, "alarm");
  assert.equal(v.title, "CHECK YOUR ETH POSITION NOW.");
  assert.match(v.lines[0], /stopped partway \(x is not a function\)\. An entry may already be open/);
  const ui = src("components/BracketTicket.tsx");
  assert.match(ui, /catch \(e\) \{[\s\S]{0,200}brokenRunView\(v\.coin, errText\(e\)\)/, "the component catches and shows it");
});

test("an entry Orderly cancelled with nothing executed: nothing open, nothing else placed", async () => {
  const f = fakeIo({ readOrders: ok({ rows: [{ order_id: 777, status: "CANCELLED", executed_quantity: 0 }] }) });
  const o = await runBracket(PLAN, f.io);
  assert.equal(o.kind, "not_filled");
  assert.ok(!f.names().includes("placeAlgo") && !f.names().includes("postCall"));
});

test("a call the Lab won't save is said, the trade outcome unchanged", async () => {
  const f = fakeIo({ postCall: { ok: false, error: "Save failed. Check your connection." } });
  const o = await runBracket(PLAN, f.io);
  assert.equal(o.kind, "done");
  assert.match(outcomeView(o).lines.join(" "), /No call was posted: Save failed/);
});

test("DOUBLE SUBMIT: one run per ticket; a second tap while it runs, or after, does nothing", async () => {
  const lock = submitLock();
  assert.equal(lock.take(), true);
  assert.equal(lock.take(), false, "a second tap in the same frame");
  assert.equal(lock.busy, true);
  lock.release();
  assert.equal(lock.take(), false, "never re-armed after a run");
  assert.equal(lock.used, true);
  // the button itself: off while in flight and after
  assert.deepEqual(submitGate({ ready: true, side: "LONG", inFlight: true }), { enabled: false, label: "Placing… don’t close this panel" });
  assert.equal(submitGate({ ready: true, side: "LONG", started: true }).enabled, false);
  assert.equal(submitGate({ ready: true, side: "LONG", confirming: true }).enabled, false);
  assert.deepEqual(submitGate({ ready: true, side: "LONG" }), { enabled: true, label: "Place bracket" });
  // the component takes the lock before anything runs
  const ui = src("components/BracketTicket.tsx");
  assert.match(ui, /!lock\.current\.take\(\)\) return;/);
  assert.match(ui, /lock = useRef\(submitLock\(\)\)/);
});

const T0 = Math.floor(NOW / 1000) - 99 * 3600;
const TV = { s: "ok", t: [], o: [], h: [], l: [], c: [] };
for (let i = 0; i < 100; i++) { TV.t.push(T0 + i * 3600); TV.o.push(100); TV.h.push(101); TV.l.push(99); TV.c.push(100 + (i % 2 ? 0.2 : -0.2)); }
const VIEW = {
  coin: "ETH", symbol: "PERP_ETH_USDC", side: "LONG", riskUsd: "10", leverage: 3, hourly: hourlyFromTv(TV), mark: 100,
  rules: rulesFromInfo({ success: true, data: { base_tick: 0.001, quote_tick: 0.01, base_min: 0.001, min_notional: 10, base_imr: 0.05 } }),
  freeCollateral: 1000, rows: [], equity: 1000, account: { balance: true, positions: true, note: null }, read: null, now: NOW,
};

test("UNREAD SOURCE: any of the five unread = the button off, no plan to run", () => {
  assert.equal(ticketView(VIEW).button.enabled, true, "every source read and fresh");
  assert.ok(ticketView(VIEW).plan);
  for (const patch of [{ hourly: null }, { mark: null }, { rules: null }, { account: { balance: false, positions: true, note: null } }, { account: { balance: true, positions: false, note: null } }]) {
    const v = ticketView({ ...VIEW, ...patch });
    assert.equal(v.button.enabled, false, JSON.stringify(patch));
    assert.equal(v.plan, null);
    assert.match(v.unread, /^Can’t submit: couldn’t read/);
  }
});

test("STALE SOURCE: an old read turns the button off and is named", () => {
  const P = NOW - 1_000; // the account socket spoke a second ago
  assert.deepEqual(staleSources({ readAt: { atr: NOW, mark: NOW, rules: NOW }, lastBarT: NOW / 1000, ws: "connected", privateAt: P, now: NOW }), []);
  assert.deepEqual(staleSources({ readAt: { mark: NOW - STALE_MS.mark - 1 }, privateAt: P, now: NOW }), ["mark"]);
  assert.deepEqual(staleSources({ readAt: { atr: NOW - STALE_MS.atr - 1 }, privateAt: P, now: NOW }), ["atr"]);
  assert.deepEqual(staleSources({ readAt: {}, lastBarT: NOW / 1000 - 4 * 3600, privateAt: P, now: NOW }), ["atr"], "Orderly's bars stopped");
  assert.deepEqual(staleSources({ readAt: { rules: NOW - STALE_MS.rules - 1 }, privateAt: P, now: NOW }), ["rules"]);
  assert.deepEqual(staleSources({ ws: "disconnected", privateAt: P, now: NOW }), ["balance", "positions"]);
  assert.deepEqual(staleSources({ readAt: {}, privateAt: P, now: NOW }), [], "never read isn't stale (it's unread)");
  // "connected" isn't proof: a dead account socket the SDK still reports as up holds balance + positions back
  assert.deepEqual(staleSources({ ws: "connected", privateAt: NOW - ACCOUNT_FRESH_MS - 1, now: NOW }), ["balance", "positions"]);
  assert.deepEqual(staleSources({ ws: "connected", privateAt: NOW - ACCOUNT_FRESH_MS, now: NOW }), []);
  assert.deepEqual(staleSources({ ws: "connected", now: NOW }), ["balance", "positions"], "never heard from = stale (fail closed)");
  for (const k of Object.keys(STALE_WORDS)) {
    const v = ticketView({ ...VIEW, stale: [k] });
    assert.equal(v.button.enabled, false, k);
    assert.equal(v.ready, false);
    assert.equal(v.plan, null);
    assert.ok(v.stale.includes(STALE_WORDS[k]), `${k} named`);
  }
  assert.match(staleLine(["mark"]), /^Can’t submit: the mark price \(no fresh price from Orderly in the last 20 seconds\)\. Waiting for a fresh read\.$/);
});

test("the confirm step: the run in words, Orderly's liquidation estimate, a stop past it blocks", () => {
  const at = (price) => ({ state: "price", price, missing: [] });
  const c = confirmLines({ ...PLAN, currentLeverage: 10, liqText: "$70.00" }, at(70));
  assert.match(c.lines[0], /Set ETH leverage to 3× first \(now 10×\)/);
  assert.match(c.lines.join(" "), /Market buy 0\.5 ETH at about \$100\.00/);
  assert.match(c.lines.join(" "), /permanent public call/);
  assert.match(c.lines.join(" "), /can’t be deleted/);
  assert.equal(c.liq, "Orderly’s liquidation estimate for this order: $70.00.");
  assert.equal(c.blocked, null);
  assert.match(confirmLines({ ...PLAN, liqText: "$97" }, at(97)).blocked, /stop is past Orderly’s liquidation estimate/);
  assert.equal(confirmLines({ ...PLAN, side: "SHORT", stop: 104, target: 94 }, at(103)).blocked !== null, true);
  // 2026-12-23: no estimate used to read as a line and go through; an unchecked stop now blocks
  const none = confirmLines(PLAN, null);
  assert.match(none.liq, /^No liquidation estimate yet/);
  assert.match(none.blocked, /can’t be checked against liquidation/);
});

test("Orderly's replies: the fill, the resting stop/target, inside the levels", () => {
  assert.deepEqual(entryFrom(filledList(), 777), { state: "filled", price: 100.05, qty: 0.5 });
  assert.equal(entryFrom({ success: false }, 777), null);
  assert.equal(entryFrom(ok({ rows: [] }), 777).state, "working");
  assert.equal(entryFrom(ok({ rows: [{ order_id: 777, status: "REJECTED" }] }), 777).state, "dead");
  assert.equal(bracketResting(restingList(), { symbol: "PERP_ETH_USDC", stop: 96.4 }), true);
  assert.equal(bracketResting(restingList(95), { symbol: "PERP_ETH_USDC", stop: 96.4 }), false, "someone else's stop isn't ours");
  assert.equal(bracketResting(null, { symbol: "PERP_ETH_USDC", stop: 96.4 }), null, "unreadable is never guessed");
  assert.equal(fillInside({ side: "LONG", price: 100, stop: 96, target: 105 }), true);
  assert.equal(fillInside({ side: "SHORT", price: 100, stop: 96, target: 105 }), false);
});

test("plain words in every outcome and confirm line", async () => {
  const runs = [
    {}, { labAuth: { ok: false, error: "declined" } }, { placeOrder: new TypeError("Failed to fetch") },
    { placeAlgo: { success: false, message: "refused" }, readAlgo: ok({ rows: [] }) }, { readOrders: ok({ rows: [] }) },
    { readOrders: ok({ rows: [] }), placeAlgo: { success: false, message: "refused" }, readAlgo: ok({ rows: [] }) },
    { readOrders: ok({ rows: [{ order_id: 777, status: "CANCELLED" }] }) }, { readAlgo: ok({ rows: [] }) },
  ];
  for (const over of runs) {
    const v = outcomeView(await runBracket(PLAN, fakeIo(over).io), (p) => `$${p}`);
    assert.doesNotMatch(v.title + " " + v.lines.join(" ") + " " + (v.close?.label || ""), PLAIN, JSON.stringify(over));
  }
  assert.doesNotMatch(confirmLines({ ...PLAN, currentLeverage: 5, liqText: "$70" }, { state: "price", price: 70, missing: [] }).lines.join(" "), PLAIN);
});

test("wiring: the hands live in one hook, the component formats nothing and stays ink only", () => {
  const ui = src("components/BracketTicket.tsx");
  assert.doesNotMatch(ui, /Math\.|toFixed|toLocaleString/);
  assert.doesNotMatch(ui, /useMutation|useOrderEntry|\/v1\/|fetch\(/, "no Orderly call of its own");
  assert.doesNotMatch(ui, /C\.pos|C\.neg|C\.warn|SIGNAL|#[0-9a-f]{3,6}\b/i, "ink only");
  assert.match(ui, /role=\{done\.view\.tone === "alarm" \? "alert" : "status"\}/, "an alarm is announced");
  const hook = src("hooks/useBracketExec.ts");
  assert.match(hook, /runBracket\(/);
  assert.match(hook, /useMutation\("\/v1\/order", "POST"\)/);
  assert.match(hook, /useMutation\("\/v1\/algo\/order", "POST"\)/);
  assert.match(hook, /appendToLab\(address, wallet, call\)/);
  const reads = src("hooks/useBracketTicket.ts");
  assert.doesNotMatch(reads, /useMutation|useOrderEntry|\/v1\/order|algo\/order|method:\s*"POST"/, "the reads place nothing");
});
