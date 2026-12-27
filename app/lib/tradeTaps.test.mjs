// The tap controls' rules (tradeTaps.mjs): which trade an ask is for, when break-even is allowed, how half is cut.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TAP_KINDS, TAP_TTL_MS, HALF_REASON, breakevenNow, breakevenPct, breakevenProblem, halfOf, tapAsked, tapBlocked, tapFailedText, tapHint, tapKey, tapResults, tradeIdOf } from "./tradeTaps.mjs";
import { breakevenArmed, evaluateExit } from "../../workers/nexus-agent-exec/logic.mjs";
import { breakevenPrice } from "./simpleStop.mjs";
import { agentExitMap } from "./agentExitMap.mjs";
import { isSlice, PARKED_REASONS } from "./tradeReason.mjs";

const T = Date.UTC(2026, 11, 28), POS = { symbol: "PERP_ETH_USDC", direction: "LONG", opened_at: T, entry_price: 2000, current_price: 2040, pnl_percent: 2, qty: 1, slPercent: 3, tpPercent: 6, base_tick: 0.001, base_min: 0.001, min_notional: 10 };
const ask = (o = {}) => JSON.stringify({ at: T + 1000, trade: tradeIdOf(POS), ...o });

test("an ask is for one trade, once, and not for ever", () => {
  const at = (raw, pos = POS, now = T + 2000) => tapAsked(raw, pos, "half", now);
  assert.deepEqual(at(ask()), { at: T + 1000, late: false });
  assert.equal(at(ask(), { ...POS, opened_at: T + 5 }), null, "another trade on the same market");
  assert.equal(at(ask(), { ...POS, direction: "SHORT" }), null);
  assert.equal(at(ask(), { ...POS, taps: { half: { at: T + 1000, ok: true } } }), null, "done already: KV can hand the ask back for a minute");
  assert.ok(at(ask({ at: T + 1001 }), { ...POS, taps: { half: { at: T + 1000, ok: true } } }), "a new tap is a new ask");
  assert.equal(at(ask(), POS, T + 1001 + TAP_TTL_MS).late, true);
  for (const bad of [null, "", "{", "null", "1", ask({ at: "x" }), ask({ trade: undefined })]) assert.equal(at(bad), null, String(bad));
  assert.equal(tapAsked(ask(), null, "half"), null);
  assert.notEqual(tapKey("half", "0x1"), tapKey("breakeven", "0x1"), "two taps in one minute never write over each other");
});

test("break-even pays back both fees, on either side: the same price the Trade page gives", () => {
  for (const [direction, sign] of [["LONG", 1], ["SHORT", -1]]) for (const bps of [2.5, 3, 6]) {
    const price = 2000 * (1 + sign * breakevenPct(direction, bps) / 100);
    assert.ok(Math.abs(price - breakevenPrice({ side: direction, entry: 2000, takerBps: bps, tick: 0.0001 })) < 0.003, `${direction} ${bps}`);
  }
  assert.equal(breakevenPct("LONG", null), breakevenPct("LONG", 3), "an unread fee is the assumed one, never 0");
});

test("break-even only tightens, and only once the price is past it", () => {
  const be = breakevenPct("LONG"), why = (o, pnl, exits = {}) => breakevenProblem({ ...POS, ...o }, pnl, exits, be);
  assert.equal(why({}, 1), null); assert.equal(why({}, 0.01), "not_yet"); assert.equal(why({}, -2), "not_yet");
  assert.equal(why({ be_tap: { pct: be } }, 1), "better", "there already");
  assert.equal(why({ trail_stop: 0.8 }, 2, { trailingStopPct: 1 }), "better", "the trail locks in more");
  assert.equal(why({ trail_stop: 0.8 }, 2, { trailingStopPct: 0 }), null, "a trail switched off since is no stop");
  assert.equal(why({ trail_stop: -0.5 }, 2, { trailingStopPct: 1 }), null);
});

test("with no tap the break-even stop is the agent's own rule, tick for tick", () => {
  for (const trigger of [0, 1, 2]) for (const buffer of [undefined, 0.3]) for (const armed of [undefined, false, true]) for (const pnl of [-1, 0.5, 1, 1.5, 2.5]) {
    const pos = { be_armed: armed }, exits = { breakevenTriggerPct: trigger, breakevenBufferPct: buffer };
    const be = breakevenNow(pos, pnl, exits);
    assert.equal(be.armed, breakevenArmed(pos, pnl, trigger)); assert.equal(be.bufferPct, Number(buffer) || 0);
  }
});

test("a tap never switches on the agent's own bigger buffer before the price earned it", () => {
  const exits = { breakevenTriggerPct: 3, breakevenBufferPct: 1 }, pos = { ...POS, be_armed: true, be_tap: { pct: 0.06, own: false } };
  assert.deepEqual(breakevenNow(pos, 0.5, exits), { armed: true, own: false, bufferPct: 0.06 });
  assert.deepEqual(breakevenNow(pos, 3, exits), { armed: true, own: true, bufferPct: 1 });
  assert.equal(breakevenNow({ ...pos, be_tap: { pct: 0.06, own: true } }, 1.5, exits).bufferPct, 1, "and once earned it stays");
});

test("half: on the market's step, never a part too small to trade", () => {
  const m = { step: 0.001, min: 0.001, minNotional: 10, price: 2000 };
  assert.deepEqual(halfOf({ open: 1, ...m }), { qty: 0.5, left: 0.5 });
  assert.deepEqual(halfOf({ open: 0.011, ...m }), { qty: 0.005, left: 0.006 });
  assert.equal(halfOf({ open: 0.009, ...m }), null, "half is $8"); assert.equal(halfOf({ open: 0.001, ...m }), null);
  assert.deepEqual(halfOf({ open: 7, step: 1, min: 1, price: 1 }), { qty: 3, left: 4 });
  assert.equal(halfOf({ open: 0, ...m }), null);
});

test("what blocks a tap, in words", () => {
  assert.equal(tapBlocked(null, "half").error, "no_open_trade");
  assert.equal(tapBlocked({ ...POS, close_progress: { reason: "TP" } }, "breakeven").error, "closing");
  assert.equal(tapBlocked({ ...POS, dca: {} }, "half").error, "dca"); assert.equal(tapBlocked({ ...POS, dca: {} }, "breakeven"), null);
  assert.equal(tapHint(POS, "breakeven", {}), null); assert.equal(tapHint(POS, "half", {}), null);
  assert.match(tapHint({ ...POS, pnl_percent: -1 }, "breakeven", {}), /isn’t past break-even/);
  assert.match(tapHint({ ...POS, qty: 0.004 }, "half", {}), /smallest order/);
});

test("the answer is said on the card and, when it couldn't be done, to the owner", () => {
  const pos = { ...POS, taps: { breakeven: { at: 1, ok: true, price: 2001.2 }, half: { at: 2, ok: false, why: "small" } } };
  assert.deepEqual(tapResults(pos).map((r) => [r.kind, r.ok, r.text]), [["half", false, "Half not taken off. Half of it is under this market’s smallest order."], ["breakeven", true, "Stop moved to break-even after fees, $2,001.20."]]);
  assert.match(tapFailedText({ ...POS, paper: true }, "breakeven", "not_yet"), /paper ETH LONG[\s\S]*carries on as it was/);
  assert.match(tapFailedText({ ...POS, paper: true, dry: true }, "half", "small"), /: dry run ETH LONG</, "a dry run trade is never called paper");
});

test("the exit map shows the tapped stop at exactly the level the agent closes at", () => {
  for (const direction of ["LONG", "SHORT"]) {
    const pct = breakevenPct(direction), pos = { ...POS, direction, be_armed: true, be_tap: { pct, own: false } };
    const map = agentExitMap({ position: pos, config: { maxHoldHours: 24 }, now: T + 1000 });
    assert.equal(map.active.kind, "break-even stop"); assert.equal(map.active.pct, pct);
    const exit = (pnl) => evaluateExit(pos, pnl, 1, { maxHoldHours: 24, breakevenBufferPct: breakevenNow(pos, pnl, {}).bufferPct });
    assert.equal(exit(pct - 1e-6).reason, "BE"); assert.equal(exit(pct + 1e-6), null);
  }
});

test("half is part of a trade, everywhere closes are counted", () => {
  assert.ok(isSlice(HALF_REASON) && isSlice("TP_PARTIAL") && !isSlice("TP") && PARKED_REASONS.includes(HALF_REASON));
  for (const f of ["app/lib/executionGap.mjs", "app/lib/forkRecord.mjs", "workers/nexus-lab-api/push.mjs"]) assert.doesNotMatch(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"), /reason [!=]== "TP_PARTIAL"/, f);
});

test("the card: one tap each, 44px, and pausing is DEACTIVATE's own request", () => {
  const ui = readFileSync(new URL("../pages/lab/TradeTaps.tsx", import.meta.url), "utf8"), view = readFileSync(new URL("../pages/lab/AgentView.tsx", import.meta.url), "utf8");
  for (const w of ["Move to BE", "Scale out half", "Finish then pause", "Keep running"]) assert.ok(ui.includes(w), w);
  assert.match(ui, /minHeight: 44/); assert.doesNotMatch(ui, /confirm\(|toFixed|C\.pos|C\.neg/);
  assert.match(view, /onPause=\{\(\) => deactivateAgent\(\{ ask: false \}\)\}/);
  assert.deepEqual([...TAP_KINDS], ["breakeven", "half"]);
});
