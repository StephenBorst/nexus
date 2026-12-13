import test from "node:test";
import assert from "node:assert/strict";
import {
  GUARDRAIL_LIMITS, GUARDRAIL_FIELDS, activeGuardrails, guardrailConfigRefusal, closeR, guardAfterClose,
  evaluateAgentGuardrails, capHold, holdUpdate, holdLine, guardrailSummary, guardrailBlueprintLine, pauseWindows,
  recordedPause, utcClock, durationText, dayResetsAt, HOUR_MS, DAY_MS,
} from "./agentGuardrails.mjs";
import { housePaperConfig, housePaperWideConfig, HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS } from "./housePaper.mjs";

const T0 = Date.parse("2026-12-13T09:14:00Z");
const RISKED = { riskPerTradeUsd: 10, exitContract: "R_CONTRACT", mode: "PAPER" };
const STREAK = { maxConsecutiveLosses: 3, cooldownHours: 12 };

// ── Off by default ────────────────────────────────────────────────────────────────────────────────────────────────
test("a config without the fields switches nothing on and blocks nothing, whatever the state says", () => {
  for (const cfg of [{}, null, undefined, { maxDailyLossUsdc: 30, maxTradesPerDay: 4 }, RISKED]) {
    assert.deepEqual(activeGuardrails(cfg), { dailyR: null, streak: null });
    const st = { daily_r: -99, daily_pnl: -999, cooldown_until: T0 + DAY_MS, cooldown_losses: 9, last_reset: T0 };
    assert.equal(evaluateAgentGuardrails(cfg, st, T0).allowed, true);
    assert.equal(guardrailConfigRefusal(cfg), null);
  }
});

test("0, null, empty and false are off; the summary says none", () => {
  const off = { maxDailyLossR: 0, maxConsecutiveLosses: null, cooldownHours: "" };
  assert.equal(guardrailConfigRefusal(off), null);
  assert.deepEqual(activeGuardrails({ ...off, ...RISKED }), { dailyR: null, streak: null });
  assert.equal(guardrailSummary(off), "None on");
  assert.equal(guardrailBlueprintLine(off), "Breakers: none on.");
});

test("every house run's config (both stops) switches no breaker on", () => {
  const runs = [
    ...Object.keys(HOUSE_PAPER_IDS).map((r) => housePaperConfig(r)),
    ...Object.keys(HOUSE_PAPER_WIDE_IDS).map((r) => housePaperWideConfig(r)),
  ];
  assert.ok(runs.length >= 27);
  for (const cfg of runs) {
    for (const k of GUARDRAIL_FIELDS) assert.equal(cfg[k], undefined, `${cfg.read} ${k}`);
    assert.deepEqual(activeGuardrails(cfg), { dailyR: null, streak: null });
  }
});

// ── Validation (lab-api) ──────────────────────────────────────────────────────────────────────────────────────────
test("guardrailConfigRefusal: bounds, whole numbers, types, and the pairs each breaker needs", () => {
  assert.equal(guardrailConfigRefusal({ ...RISKED, maxDailyLossR: 3, ...STREAK }), null);
  assert.equal(guardrailConfigRefusal({ ...RISKED, maxDailyLossR: GUARDRAIL_LIMITS.maxDailyLossR.min }), null);
  assert.equal(guardrailConfigRefusal({ ...RISKED, maxDailyLossR: GUARDRAIL_LIMITS.maxDailyLossR.max }), null);
  assert.match(guardrailConfigRefusal({ ...RISKED, maxDailyLossR: 0.25 }), /between 0.5 and 20/);
  assert.match(guardrailConfigRefusal({ ...RISKED, maxDailyLossR: 21 }), /between/);
  assert.match(guardrailConfigRefusal({ ...RISKED, maxDailyLossR: -3 }), /between/);
  assert.match(guardrailConfigRefusal({ ...RISKED, maxDailyLossR: "3" }), /must be a number/);
  assert.match(guardrailConfigRefusal({ ...RISKED, maxDailyLossR: Infinity }), /must be a number/);
  assert.match(guardrailConfigRefusal({ maxDailyLossR: 3 }), /needs fixed-risk sizing/);
  assert.match(guardrailConfigRefusal({ maxDailyLossR: 3, riskPerTradeUsd: 0 }), /needs fixed-risk sizing/);
  assert.match(guardrailConfigRefusal({ maxConsecutiveLosses: 3 }), /needs cooldownHours/);
  assert.equal(guardrailConfigRefusal({ cooldownHours: 12 }), null, "hours alone is inert");
  assert.match(guardrailConfigRefusal({ maxConsecutiveLosses: 2.5, cooldownHours: 12 }), /whole number/);
  assert.match(guardrailConfigRefusal({ maxConsecutiveLosses: 21, cooldownHours: 12 }), /between 1 and 20/);
  assert.match(guardrailConfigRefusal({ maxConsecutiveLosses: 3, cooldownHours: 169 }), /between 1 and 168/);
  assert.match(guardrailConfigRefusal({ maxConsecutiveLosses: 3, cooldownHours: 0.5 }), /between 1 and 168/);
});

test("a malformed stored config reads as OFF in exec, never as a block", () => {
  const st = { daily_r: -50, cooldown_until: T0 + HOUR_MS, last_reset: T0 };
  for (const bad of [{ maxDailyLossR: "x", ...RISKED }, { maxDailyLossR: 99, ...RISKED }, { maxDailyLossR: 3 }, { maxConsecutiveLosses: 3 }, { maxConsecutiveLosses: 3, cooldownHours: 999 }]) {
    assert.equal(evaluateAgentGuardrails(bad, st, T0).allowed, true, JSON.stringify(bad));
  }
});

// ── Counters at close ─────────────────────────────────────────────────────────────────────────────────────────────
test("closeR: P&L ÷ the dollars risked; unknown risk = null", () => {
  assert.equal(closeR(-10, 10), -1);
  assert.equal(closeR(15, 10), 1.5);
  assert.equal(closeR(-10, 0), null);
  assert.equal(closeR(-10, undefined), null);
  assert.equal(closeR(null, 10), null);
});

test("guardAfterClose: daily R adds up, the streak counts losses and resets on anything else", () => {
  let s = {};
  s = { ...s, ...guardAfterClose(s, {}, { pnl: -10, riskUsd: 10, at: T0 }) };
  assert.deepEqual([s.daily_r, s.loss_streak], [-1, 1]);
  s = { ...s, ...guardAfterClose(s, {}, { pnl: -5, riskUsd: 10, at: T0 + 1 }) };
  assert.deepEqual([s.daily_r, s.loss_streak], [-1.5, 2]);
  s = { ...s, ...guardAfterClose(s, {}, { pnl: 0, riskUsd: 10, at: T0 + 2 }) };
  assert.deepEqual([s.daily_r, s.loss_streak], [-1.5, 0], "a $0 close is not a loss");
  s = { ...s, ...guardAfterClose(s, {}, { pnl: -3, riskUsd: undefined, at: T0 + 3 }) };
  assert.deepEqual([s.daily_r, s.loss_streak], [-1.5, 1], "an unsized loss counts for the streak, not for R");
  s = { ...s, ...guardAfterClose(s, {}, { pnl: 15, riskUsd: 10, at: T0 + 4 }) };
  assert.deepEqual([s.daily_r, s.loss_streak], [0, 0]);
  assert.equal(s.cooldown_until, undefined, "no pause with the breaker off");
});

test("the Nth loss in a row starts the pause from that close and restarts the streak", () => {
  let s = {};
  for (let i = 0; i < 2; i++) s = { ...s, ...guardAfterClose(s, STREAK, { pnl: -1, at: T0 + i }) };
  assert.equal(s.cooldown_until, undefined);
  const close = T0 + 5 * 60_000;
  s = { ...s, ...guardAfterClose(s, STREAK, { pnl: -1, at: close }) };
  assert.equal(s.cooldown_from, close);
  assert.equal(s.cooldown_until, close + 12 * HOUR_MS);
  assert.equal(s.cooldown_losses, 3);
  assert.equal(s.loss_streak, 0);
  // the next loss after the pause starts a new count, not a new pause
  s = { ...s, ...guardAfterClose(s, STREAK, { pnl: -1, at: close + 13 * HOUR_MS }) };
  assert.equal(s.loss_streak, 1);
  assert.equal(s.cooldown_from, close);
});

test("a streak of 1 pauses after every loss", () => {
  const p = guardAfterClose({}, { maxConsecutiveLosses: 1, cooldownHours: 1 }, { pnl: -1, at: T0 });
  assert.equal(p.cooldown_until, T0 + HOUR_MS);
});

// ── The gate ──────────────────────────────────────────────────────────────────────────────────────────────────────
test("daily R stop: passes above the limit, blocks AT and past it, lifts with the day's reset", () => {
  const cfg = { ...RISKED, maxDailyLossR: 3 };
  const day = { last_reset: T0, daily_pnl: -30 };
  assert.equal(evaluateAgentGuardrails(cfg, { ...day, daily_r: -2.99 }, T0 + HOUR_MS).allowed, true);
  const at = evaluateAgentGuardrails(cfg, { ...day, daily_r: -3 }, T0 + HOUR_MS);
  assert.equal(at.allowed, false);
  assert.equal(at.blockedBy, "daily_loss_r");
  assert.equal(at.until, T0 + DAY_MS);
  assert.equal(at.reason, "Daily stop reached: −3.0R (−$30.00) against a −3R limit · resets 09:14 UTC");
  assert.equal(evaluateAgentGuardrails(cfg, { ...day, daily_r: -4.2 }, T0 + HOUR_MS).blockedBy, "daily_loss_r");
  assert.equal(evaluateAgentGuardrails(cfg, { ...day, daily_r: 1.5 }, T0).allowed, true);
  // exec zeroes daily_r at the reset: the next tick is free
  assert.equal(evaluateAgentGuardrails(cfg, { last_reset: T0 + DAY_MS, daily_r: 0 }, T0 + DAY_MS + 1).allowed, true);
  // no day started yet
  assert.match(evaluateAgentGuardrails(cfg, { daily_r: -3 }, T0).reason, /resets 24h after the day began/);
});

test("losing-streak pause: blocks until the stored time, then lifts at exactly that time", () => {
  const until = T0 + 8 * HOUR_MS + 20 * 60_000;
  const st = { cooldown_until: until, cooldown_losses: 3 };
  const v = evaluateAgentGuardrails(STREAK, st, T0);
  assert.equal(v.allowed, false);
  assert.equal(v.blockedBy, "loss_streak");
  assert.equal(v.reason, "Pause: 3 losing closes in a row · resumes 17:34 UTC");
  assert.equal(v.until, until);
  assert.equal(evaluateAgentGuardrails(STREAK, st, until - 1).allowed, false);
  assert.equal(evaluateAgentGuardrails(STREAK, st, until).allowed, true);
  assert.equal(evaluateAgentGuardrails({}, st, T0).allowed, true, "switched off = no pause, even mid-pause");
});

test("the daily R stop is checked first when both hold", () => {
  const cfg = { ...RISKED, maxDailyLossR: 2, ...STREAK };
  const v = evaluateAgentGuardrails(cfg, { daily_r: -3, last_reset: T0, cooldown_until: T0 + HOUR_MS }, T0);
  assert.equal(v.blockedBy, "daily_loss_r");
});

test("the reason carries no countdown: the same hold reads the same on every tick", () => {
  const st = { cooldown_until: T0 + 6 * HOUR_MS, cooldown_losses: 3 };
  assert.equal(evaluateAgentGuardrails(STREAK, st, T0).reason, evaluateAgentGuardrails(STREAK, st, T0 + HOUR_MS).reason);
});

test("capHold: the existing daily caps in the same words", () => {
  const st = { trades_today: 4, daily_pnl: -31.2, last_reset: T0 };
  assert.equal(capHold({ blocked: false }, st, {}, T0).allowed, true);
  const t = capHold({ blocked: true, reason: "max trades reached" }, st, { maxTradesPerDay: 4 }, T0);
  assert.deepEqual([t.blockedBy, t.reason, t.until], ["daily_trades", "Daily trade cap reached: 4 of 4 · resets 09:14 UTC", T0 + DAY_MS]);
  const l = capHold({ blocked: true, reason: "max daily loss reached" }, st, { maxDailyLossUsdc: 30 }, T0);
  assert.equal(l.reason, "Daily stop reached: −$31.20 against a −$30 limit · resets 09:14 UTC");
});

// ── The hold record ───────────────────────────────────────────────────────────────────────────────────────────────
test("holdUpdate: one write per hold, a new one when the breaker or its lift time changes", () => {
  const v = evaluateAgentGuardrails(STREAK, { cooldown_until: T0 + HOUR_MS, cooldown_losses: 3 }, T0);
  const rec = holdUpdate(null, v, T0);
  assert.deepEqual(rec, { by: "loss_streak", reason: v.reason, at: T0, until: T0 + HOUR_MS });
  assert.equal(holdUpdate(rec, v, T0 + 60_000), null, "the next tick writes nothing");
  assert.ok(holdUpdate(rec, { ...v, until: T0 + 2 * HOUR_MS }, T0 + 60_000), "a new pause is a new record");
  assert.ok(holdUpdate(rec, capHold({ blocked: true, reason: "max trades reached" }, { last_reset: T0 }, {}, T0), T0), "another breaker is a new record");
  assert.equal(holdUpdate(rec, { allowed: true }, T0), null);
});

test("holdLine: a live hold with a countdown, else the last one from the past day", () => {
  const st = { cooldown_until: T0 + 8 * HOUR_MS + 20 * 60_000, cooldown_losses: 3 };
  const live = holdLine(STREAK, st, T0);
  assert.equal(live.tone, "watch");
  assert.equal(live.text, "Holding new entries. Pause: 3 losing closes in a row · resumes 17:34 UTC (in 8h 20m). Open positions keep their exits.");
  const rec = { by: "loss_streak", reason: "Pause: 3 losing closes in a row · resumes 17:34 UTC", at: T0, until: st.cooldown_until };
  const after = holdLine(STREAK, { ...st, last_skip: rec }, st.cooldown_until + HOUR_MS);
  assert.equal(after.text, "Last hold: Pause: 3 losing closes in a row · resumes 17:34 UTC, from 9h 20m ago.");
  assert.equal(after.tone, undefined);
  assert.equal(holdLine(STREAK, { last_skip: rec }, T0 + 2 * DAY_MS), null, "older than a day = not said");
  assert.equal(holdLine({}, { ...st, last_skip: rec }, T0 + HOUR_MS), null, "switched off mid-pause: no stale 'holding'");
  assert.equal(holdLine({}, {}, T0), null);
});

// ── Words ─────────────────────────────────────────────────────────────────────────────────────────────────────────
test("summary and blueprint line name each breaker that is on", () => {
  const cfg = { ...RISKED, maxDailyLossR: 3, ...STREAK };
  assert.equal(guardrailSummary(cfg), "2 on · −3R daily stop · 12h pause after 3 losses in a row");
  assert.equal(guardrailBlueprintLine(cfg), "Breakers: −3R daily stop, 12h pause after 3 losses in a row.");
  assert.equal(guardrailSummary({ maxConsecutiveLosses: 1, cooldownHours: 2 }), "1 on · 2h pause after 1 loss in a row");
  assert.equal(guardrailSummary({ maxDailyLossR: 2.5, riskPerTradeUsd: 10 }), "1 on · −2.5R daily stop");
  assert.equal(guardrailSummary({ maxDailyLossR: 3 }), "None on", "R stop without fixed risk is not on");
});

test("no market words: the breakers say nothing about price, regime or direction", () => {
  const texts = [
    guardrailSummary({ ...RISKED, maxDailyLossR: 3, ...STREAK }),
    evaluateAgentGuardrails({ ...RISKED, maxDailyLossR: 3 }, { daily_r: -3, last_reset: T0 }, T0).reason,
    evaluateAgentGuardrails(STREAK, { cooldown_until: T0 + 1, cooldown_losses: 3 }, T0).reason,
  ];
  for (const t of texts) assert.doesNotMatch(t, /edge|regime|trend|chop|macro|funding|bull|bear|proven|safe/i, t);
});

test("utcClock + durationText", () => {
  assert.equal(utcClock(T0 + HOUR_MS, T0), "10:14 UTC");
  assert.equal(utcClock(T0 + 3 * DAY_MS, T0), "Dec 16, 09:14 UTC");
  assert.equal(durationText(8 * HOUR_MS + 20 * 60_000 + 59_000), "8h 20m");
  assert.equal(durationText(2 * HOUR_MS), "2h");
  assert.equal(durationText(45 * 60_000), "45m");
  assert.equal(durationText(30_000), "under 1m");
  assert.equal(durationText(-5), "under 1m");
  assert.equal(dayResetsAt({}), null);
});

// ── Parity replay ─────────────────────────────────────────────────────────────────────────────────────────────────
test("pauseWindows replays exec's counters over closed entries, in close order", () => {
  const e = (closedAt, pnl) => ({ closedAt, pnl });
  const rows = [e(T0 + 3 * HOUR_MS, -1), e(T0, -1), e(T0 + HOUR_MS, -1), e(T0 + 2 * HOUR_MS, 5), { closedAt: null, pnl: 0 }];
  // close order: -1, -1, +5, -1 → no 3-loss run
  assert.deepEqual(pauseWindows(rows, STREAK), []);
  const run = [e(T0, -1), e(T0 + HOUR_MS, -2), e(T0 + 2 * HOUR_MS, -3)];
  assert.deepEqual(pauseWindows(run, STREAK), [{ from: T0 + 2 * HOUR_MS, until: T0 + 14 * HOUR_MS, losses: 3 }]);
  assert.deepEqual(pauseWindows(run, {}), [], "breaker off = no windows");
});

test("pauseWindows adds the pause exec recorded (older than the 50-row window), once", () => {
  const rec = recordedPause({ cooldown_from: T0, cooldown_until: T0 + 12 * HOUR_MS, cooldown_losses: 3 });
  assert.deepEqual(rec, { from: T0, until: T0 + 12 * HOUR_MS, losses: 3 });
  assert.deepEqual(pauseWindows([], STREAK, rec), [{ from: T0, until: T0 + 12 * HOUR_MS, losses: 3 }]);
  const run = [{ closedAt: T0 - 2, pnl: -1 }, { closedAt: T0 - 1, pnl: -1 }, { closedAt: T0, pnl: -1 }];
  assert.equal(pauseWindows(run, STREAK, rec).length, 1, "not counted twice");
  assert.equal(recordedPause({}), null);
});
