// The Bracket Ticket's rules (PR 1 of 4). No network, no orders: every input is a plain object.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ticketLevels, ticketSize, snapAway, snapQtyDown, bookImpact, ticketReadiness, unreadLine, ticketFrame, ticketOrders,
  ticketCall, timeStopLine, TICKET_SOURCES, TICKET_RISK_MAX_USD, TIME_STOP_H, CONTRACT_LINE, TICKET_SOURCE,
} from "./bracketTicket.mjs";
import { gradedExitLevelsFromHourly } from "./gradedExit.mjs";
import { R_CONTRACT } from "./rContract.mjs";
import { timeStopPlan, callRR } from "./callMath.mjs";
import { CALL_SOURCES } from "./callLink.mjs";
import { backstopOrder } from "../../workers/nexus-agent-exec/backstop.mjs";

// 100 hourly bars around 100 with a steady 2-wide range: a stable 4h ATR
const HOURLY = Array.from({ length: 100 }, (_, i) => ({ t: 1_700_000_000 + i * 3600, h: 101, l: 99, c: 100 + (i % 2 ? 0.2 : -0.2) }));
const RULES = { base_tick: 0.01, base_min: 0.01, min_notional: 10, quote_tick: 0.01 };

test("levels: the shared ruler, snapped away from the entry, target ≥ 1.5R of the snapped stop", () => {
  const lv = gradedExitLevelsFromHourly(HOURLY);
  assert.ok(lv, "the fixture has an ATR");
  const long = ticketLevels({ hourly: HOURLY, mark: 100.03, side: "LONG", quoteTick: 0.01 });
  assert.equal(long.ok, true);
  assert.ok(long.stop < 100.03 && long.target > 100.03);
  assert.ok(Math.abs(100.03 - long.stop) >= 100.03 * lv.slPercent / 100 - 1e-9, "the stop is never tighter than the contract");
  assert.ok(callRR({ direction: "LONG", entryPrice: long.entry, stopLoss: long.stop, takeProfit1: long.target }) >= R_CONTRACT.rMultiple - 1e-9, "never short of 1.5R");
  const short = ticketLevels({ hourly: HOURLY, mark: 100.03, side: "SHORT", quoteTick: 0.01 });
  assert.ok(short.stop > 100.03 && short.target < 100.03);
  assert.equal(snapAway(1.234, 0.01, true), 1.24);
  assert.equal(snapAway(1.234, 0.01, false), 1.23);
  assert.equal(snapAway(1.23, 0.01, true), 1.23, "already on the step stays");
});

test("levels: no bars or no mark = unread by name, never a guessed stop", () => {
  assert.deepEqual(ticketLevels({ hourly: [], mark: 100, side: "LONG" }), { ok: false, unread: "atr" });
  assert.deepEqual(ticketLevels({ hourly: null, mark: 100, side: "LONG" }), { ok: false, unread: "atr" });
  assert.deepEqual(ticketLevels({ hourly: HOURLY, mark: null, side: "LONG" }), { ok: false, unread: "mark" });
  assert.deepEqual(ticketLevels({ hourly: HOURLY, mark: 0, side: "LONG" }), { ok: false, unread: "mark" });
});

test("size: risk ÷ stop distance, snapped DOWN (never more risk than typed)", () => {
  const s = ticketSize({ riskUsd: 25, entry: 100, stop: 97, rules: RULES, leverage: 5, freeCollateral: 1000 });
  assert.equal(s.ok, true);
  assert.equal(s.qty, 8.33);
  assert.ok(s.riskUsd <= 25);
  assert.equal(s.riskUsd, 24.99);
  assert.equal(s.notional, 833);
  assert.equal(s.margin, 166.6);
  assert.equal(snapQtyDown(0.30000000000000004, 0.1), 0.3, "float noise doesn't lose a step");
  assert.equal(snapQtyDown(1.23456, 0.001), 1.234);
});

test("size: below the market's minimum = a refusal naming the smallest risk that works", () => {
  const s = ticketSize({ riskUsd: 1, entry: 100, stop: 90, rules: { base_tick: 0.01, base_min: 0.01, min_notional: 10 }, leverage: 5, freeCollateral: 1000 });
  assert.equal(s.ok, true, "0.1 units × $100 = $10: exactly the minimum, allowed");
  const t = ticketSize({ riskUsd: 1, entry: 100, stop: 50, rules: { base_tick: 0.01, base_min: 0.01, min_notional: 10 }, leverage: 5, freeCollateral: 1000 });
  assert.equal(t.ok, false);
  assert.match(t.reason, /smallest risk that works is \$5\.00/);
});

test("size: the margin must fit the free collateral (95%), else it says how much it needs", () => {
  const s = ticketSize({ riskUsd: 100, entry: 100, stop: 99, rules: RULES, leverage: 2, freeCollateral: 1000 });
  assert.equal(s.ok, false);
  assert.match(s.reason, /needs \$5,000 of margin at 2×; you have \$950\.00 usable/);
});

test("size: bad inputs refuse in words; the cap is the fixed-risk cap", () => {
  assert.match(ticketSize({ riskUsd: 0, entry: 100, stop: 99, rules: RULES, leverage: 3, freeCollateral: 100 }).reason, /at least/);
  assert.match(ticketSize({ riskUsd: TICKET_RISK_MAX_USD + 1, entry: 100, stop: 99, rules: RULES, leverage: 3, freeCollateral: 1e9 }).reason, /capped at \$1,000/);
  assert.match(ticketSize({ riskUsd: 10, entry: 100, stop: 99, rules: {}, leverage: 3, freeCollateral: 100 }).reason, /step size couldn’t be read/);
  assert.match(ticketSize({ riskUsd: 10, entry: 100, stop: 99, rules: RULES, leverage: 3, freeCollateral: null }).reason, /free collateral couldn’t be read/);
});

test("the book after: the risk desk's own math with and without the trade", () => {
  const rows = [{ symbol: "PERP_ETH_USDC", position_qty: 1, mark_price: 3000, est_liq_price: 2000, full_tp_sl: { sl_trigger_price: 2900 } }];
  const out = bookImpact({ rows, equity: 10_000 }, { symbol: "PERP_SOL_USDC", side: "LONG", qty: 10, entry: 100, stop: 97 });
  assert.equal(out.before.atStops, 100);
  assert.equal(out.after.atStops, 130, "the new trade adds its own stop's loss");
  assert.equal(out.lines[0], "At your stops: $100.00 (1% of account) → $130.00 (1.3%)");
  assert.equal(out.lines[1], "Exposure: 0.3× → 0.4× of account");
  assert.match(out.lines[2], /^Net: long \$3,000 → long \$4,000$/);
  assert.ok(out.newFlags.some((f) => /2 longs, no offset/.test(f.text)), "new bunching is said");
  const empty = bookImpact({ rows: [], equity: null }, { symbol: "PERP_SOL_USDC", side: "SHORT", qty: 1, entry: 100, stop: 103 });
  assert.match(empty.lines[0], /→ \$3\.00 \(—\)/, "no equity read = a dash, never 0%");
});

test("readiness: each unread source named; submit stays off until every one reads", () => {
  const levels = ticketLevels({ hourly: HOURLY, mark: 100, side: "LONG", quoteTick: 0.01 });
  const size = ticketSize({ riskUsd: 10, entry: levels.entry, stop: levels.stop, rules: RULES, leverage: 3, freeCollateral: 1000 });
  const all = { atr: true, mark: true, rules: true, balance: true, positions: true };
  assert.equal(ticketReadiness({ reads: all, symbol: "PERP_SOL_USDC", levels, size }).ready, true);
  const r = ticketReadiness({ reads: { ...all, balance: false, atr: undefined }, symbol: "PERP_SOL_USDC", levels, size });
  assert.equal(r.ready, false);
  assert.deepEqual(r.unread, [TICKET_SOURCES.atr, TICKET_SOURCES.balance]);
  assert.equal(unreadLine(r.unread), "Can’t submit: couldn’t read the 4h ATR (Orderly’s hourly bars), your free collateral (Orderly). Nothing is placed until every source reads.");
  assert.equal(unreadLine([]), null);
});

test("readiness: an open position here, a venue market or a refused size blocks, said in words", () => {
  const levels = ticketLevels({ hourly: HOURLY, mark: 100, side: "LONG", quoteTick: 0.01 });
  const all = { atr: true, mark: true, rules: true, balance: true, positions: true };
  const ok = ticketSize({ riskUsd: 10, entry: levels.entry, stop: levels.stop, rules: RULES, leverage: 3, freeCollateral: 1000 });
  assert.match(ticketReadiness({ reads: all, symbol: "PERP_SOL_USDC", position: -2, levels, size: ok }).blockers[0], /already hold a position/);
  assert.match(ticketReadiness({ reads: all, symbol: "PERP_NATGAS_USDC_mythos", levels, size: ok }).blockers[0], /plain USDC perps only/);
  const no = ticketSize({ riskUsd: 0, entry: 100, stop: 99, rules: RULES, leverage: 3, freeCollateral: 1000 });
  const r = ticketReadiness({ reads: all, symbol: "PERP_SOL_USDC", levels, size: no });
  assert.equal(r.ready, false);
  assert.ok(r.blockers.includes(no.reason));
  assert.equal(ticketReadiness({ reads: { ...all, positions: false }, symbol: "PERP_SOL_USDC", position: 5, levels, size: ok }).blockers.length, 0,
    "an unread position is said as unread, never guessed as held");
});

test("the frame: a read is named only when CLEARED; otherwise the house contract + its stage, unnamed", () => {
  const cleared = ticketFrame({ label: "BTC leads, alts follow", stageWord: "Cleared", cleared: true });
  assert.equal(cleared.title, "BTC leads, alts follow");
  assert.equal(cleared.chip, "CLEARED");
  const testing = ticketFrame({ label: "BTC leads, alts follow", stageWord: "Still testing", cleared: false });
  assert.equal(testing.title, "House contract");
  assert.equal(testing.chip, null);
  assert.doesNotMatch(JSON.stringify(testing), /BTC leads/, "never named before it clears");
  assert.match(testing.line, /Its stage: Still testing\. It hasn’t cleared its bar/);
  const lead = ticketFrame({ label: "X", stageWord: "Lead", cleared: undefined });
  assert.equal(lead.title, "House contract", "only cleared === true names it");
  assert.equal(ticketFrame(null).line, CONTRACT_LINE);
  for (const f of [cleared, testing, lead, ticketFrame(null)]) {
    assert.doesNotMatch(`${f.title} ${f.line}`, /\b(edge|proven|guaranteed|should|buy now|sell now|crowded|alpha)\b/i);
  }
});

test("the Orderly bodies: a market entry + ONE reduce-only position TP/SL, the backstop's own shape", () => {
  const o = ticketOrders({ symbol: "PERP_SOL_USDC", side: "LONG", qty: 8.33, stop: 97, target: 104.5 });
  assert.deepEqual(o.entry, { symbol: "PERP_SOL_USDC", order_type: "MARKET", side: "BUY", order_quantity: 8.33, order_tag: "nexus_bracket" });
  assert.equal(o.bracket.algo_type, "POSITIONAL_TP_SL");
  const sl = o.bracket.child_orders.find((c) => c.algo_type === "STOP_LOSS");
  const tp = o.bracket.child_orders.find((c) => c.algo_type === "TAKE_PROFIT");
  for (const c of o.bracket.child_orders) {
    assert.equal(c.reduce_only, true);
    assert.equal(c.type, "CLOSE_POSITION");
    assert.equal(c.side, "SELL");
  }
  assert.equal(sl.trigger_price, 97);
  assert.equal(tp.trigger_price, 104.5);
  // field for field the exec backstop (built as the SDK builds it), plus the take-profit child
  const back = backstopOrder({ symbol: "PERP_SOL_USDC", direction: "LONG", triggerPrice: 97 });
  assert.deepEqual({ ...o.bracket, child_orders: [sl] }, back);
  assert.equal(ticketOrders({ symbol: "PERP_SOL_USDC", side: "SHORT", qty: 1, stop: 103, target: 95.5 }).bracket.child_orders[0].side, "BUY");
});

test("the call: its levels, the contract's 168h time stop, where it started; a bad bracket isn't posted", () => {
  const now = Date.UTC(2026, 11, 11, 14, 20);
  const c = ticketCall({ symbol: "PERP_SOL_USDC", side: "LONG", entry: 100, stop: 97, target: 104.5, qty: 8.33, leverage: 5, now });
  assert.equal(c.ok, true);
  assert.equal(c.call.symbol, "SOL");
  assert.equal(c.call.timeStopH, TIME_STOP_H);
  assert.equal(c.call.startedFrom, TICKET_SOURCE);
  assert.ok(TICKET_SOURCE in CALL_SOURCES, "the server keeps the source id (callLink CALL_SOURCES)");
  assert.deepEqual(timeStopPlan(c.call), { hours: 168 });
  assert.equal(c.call.isPublic, true);
  assert.equal(ticketCall({ symbol: "PERP_SOL_USDC", side: "LONG", entry: 100, stop: 103, target: 104.5, qty: 1, leverage: 5, now }).ok, false);
});

test("the time-stop line: hour 168's close in UTC, and that Orderly won't close it", () => {
  const line = timeStopLine(Date.UTC(2026, 11, 11, 14, 20));
  assert.match(line, /^Orderly has no time stop\./);
  assert.match(line, /graded at Dec 18, 15:00 UTC/, "posting hour 14:00 + 169h = Dec 18 15:00");
  assert.match(line, /stays open until you close it/);
});
