// The ×1095 constant and its one application. Pins the arithmetic the Lab's funding
// copy claims, and the "never clamp" rule that copy exists to justify.
// Run: node --test app/lib/funding.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { FUNDING_PERIODS_PER_YEAR, annualFundingPct, finiteOrNull, fundingFlow } from "./funding.mjs";

test("the multiplier is three periods a day", () => {
  assert.equal(FUNDING_PERIODS_PER_YEAR, 1095);
  assert.equal(FUNDING_PERIODS_PER_YEAR, 3 * 365);
});

test("annualFundingPct takes a raw decimal rate and returns percent/yr", () => {
  // The venue reports 0.0001 for "0.01% per 8h".
  assert.ok(Math.abs(annualFundingPct(0.0001) - 10.95) < 1e-9);
  // The real USDJPY print the board's copy is written around.
  assert.ok(Math.abs(annualFundingPct(-0.00188) - -205.86) < 1e-9);
  assert.equal(annualFundingPct(0), 0);
});

test("an extreme rate is never squashed into a comfortable range", () => {
  // The guard against 'fix the display by fixing the number'.
  assert.ok(annualFundingPct(-0.005) < -500, "-0.5%/8h really is worse than -500%/yr");
  assert.ok(annualFundingPct(0.02) > 2000, "and the upside is just as unbounded");
});

test("absent data yields null, never a silent 0%", () => {
  // Number(null) is 0 — annualizing it would report a paying crowd as a free one.
  assert.equal(annualFundingPct(null), null);
  assert.equal(annualFundingPct(undefined), null);
  assert.equal(annualFundingPct(""), null);
  assert.equal(annualFundingPct(NaN), null);
  assert.equal(annualFundingPct("not a rate"), null);
});

test("it reproduces the hand-written sites it replaces", () => {
  // The call sites spelled the same arithmetic two ways: `* 1095 * 100` (most of them) and
  // `* 3 * 365 * 100` (a header since removed). Those are NOT bit-identical — float multiplication
  // doesn't associate, so 0.0001 gives 10.95 one way and 10.950000000000001 the other. Both
  // round to the same displayed number, but it is a neat illustration of why one literal
  // written out in eight places is a liability. This module is the `* 1095` form.
  for (const r of [0.0001, -0.00188, 0.01, -0.0005, 0]) {
    assert.equal(annualFundingPct(r), r * 1095 * 100, `exact vs the x1095 form, rate ${r}`);
    assert.ok(Math.abs(annualFundingPct(r) - r * 3 * 365 * 100) < 1e-9, `within a ULP of the x3x365 form, rate ${r}`);
  }
});

// ── finiteOrNull — the guard that keeps NaN out of the UI entirely ───────────
// The board's funding cell used to render the literal string "NaN%/yr" when a rate was
// unreadable, and a NaN also poisoned the row score and both sort comparators. These pin
// the coercion that fix rests on: absent/garbage becomes null (checkable), never 0 (a lie)
// and never NaN (contagious).
test("finiteOrNull: a real number passes through untouched", () => {
  assert.equal(finiteOrNull(0.0001), 0.0001);
  assert.equal(finiteOrNull(-206), -206);
  assert.equal(finiteOrNull(0), 0, "a genuine zero is DATA, not absence");
  assert.equal(finiteOrNull("0.5"), 0.5, "numeric strings are readable rates");
});

test("finiteOrNull: absent or unreadable becomes null, never 0 and never NaN", () => {
  for (const v of [null, undefined, "", NaN, "abc", {}, Infinity, -Infinity]) {
    assert.equal(finiteOrNull(v), null, `${String(v)} is not a readable rate`);
  }
});

test("finiteOrNull is the same guard annualFundingPct applies", () => {
  // If these ever diverge, "is there a readable rate" means two things again.
  for (const v of [null, undefined, "", NaN, "abc", 0, 0.0001, -0.00188]) {
    assert.equal(annualFundingPct(v) == null, finiteOrNull(v) == null, `agreement on ${String(v)}`);
  }
});

// Who pays is a property of the RATE; your side only decides pay vs earn.
test("fundingFlow: positive funding — longs pay, shorts collect", () => {
  assert.deepEqual(fundingFlow("LONG", 0.01), { payer: "LONG", youPay: true });
  // The regression: a short fading positive funding (the house fade) was told it pays.
  assert.deepEqual(fundingFlow("SHORT", 0.01), { payer: "LONG", youPay: false });
});

test("fundingFlow: negative funding — shorts pay, longs collect", () => {
  assert.deepEqual(fundingFlow("SHORT", -0.0123), { payer: "SHORT", youPay: true });
  assert.deepEqual(fundingFlow("LONG", -0.0123), { payer: "SHORT", youPay: false });
});

test("fundingFlow: reads the form's string rates", () => {
  assert.deepEqual(fundingFlow("SHORT", "0.0045"), { payer: "LONG", youPay: false });
  assert.deepEqual(fundingFlow("LONG", "-0.02"), { payer: "SHORT", youPay: false });
});

test("fundingFlow: zero or unreadable → nobody pays (never a default side)", () => {
  for (const v of [0, "0", null, undefined, "", NaN, "abc"]) {
    assert.deepEqual(fundingFlow("LONG", v), { payer: null, youPay: null }, `${String(v)}`);
    assert.deepEqual(fundingFlow("SHORT", v), { payer: null, youPay: null }, `${String(v)}`);
  }
});

test("fundingFlow: unknown side → the payer is still known, pay-vs-earn isn't", () => {
  assert.deepEqual(fundingFlow(undefined, 0.01), { payer: "LONG", youPay: null });
  assert.deepEqual(fundingFlow("long", -0.01), { payer: "SHORT", youPay: null }, "case is not guessed");
});

// ── heldFundingBps: funding a graded-exit trade paid while open ──────────────────────────────
import { fundingByHour, heldFundingBps, FUNDING_CARRY_H } from "./funding.mjs";
const H = 3600000, BTC = "PERP_BTC_USDC";
const flat = (rate, from, to) => fundingByHour(Array.from({ length: to - from }, (_, i) => ({ t: (from + i) * H, funding: rate })), BTC);

test("a long at +0.01%/8h for 8h pays 1 bp; a short collects it", () => {
  const f = flat(0.0001, 100, 200);
  assert.ok(Math.abs(heldFundingBps(f, 120, 8, "LONG") - 1) < 1e-9);
  assert.ok(Math.abs(heldFundingBps(f, 120, 8, "SHORT") + 1) < 1e-9);
});

test("168h at +0.01%/8h = 21 bps paid (21 funding periods)", () => {
  assert.ok(Math.abs(heldFundingBps(flat(0.0001, 0, 400), 50, 168, "LONG") - 21) < 1e-9);
});

test("negative funding pays longs", () => {
  assert.ok(heldFundingBps(flat(-0.0002, 0, 100), 10, 8, "LONG") < 0);
});

test("a gap shorter than the carry window is filled from the last rate; a longer one returns null", () => {
  const rows = [{ t: 10 * H, funding: 0.0001 }, { t: (10 + FUNDING_CARRY_H) * H, funding: 0.0001 }];
  assert.ok(heldFundingBps(fundingByHour(rows, BTC), 10, FUNDING_CARRY_H + 1, "LONG") > 0);
  const gappy = [{ t: 10 * H, funding: 0.0001 }, { t: (10 + FUNDING_CARRY_H + 5) * H, funding: 0.0001 }];
  assert.equal(heldFundingBps(fundingByHour(gappy, BTC), 10, FUNDING_CARRY_H + 6, "LONG"), null);
});

test("a rate recorded just before entry covers the first hour; none at all = null", () => {
  assert.ok(heldFundingBps(fundingByHour([{ t: 5 * H, funding: 0.0001 }], BTC), 8, 2, "LONG") > 0);
  assert.equal(heldFundingBps(new Map(), 8, 2, "LONG"), null);
  assert.equal(heldFundingBps(flat(0.0001, 0, 10), 5, 0, "LONG"), null);
});

test("unreadable funding rows are skipped, never read as 0", () => {
  const f = fundingByHour([{ t: 1 * H, funding: null }, { t: 2 * H, funding: "" }, { t: 3 * H, funding: 0.0003 }], BTC);
  assert.deepEqual([...f.entries()], [[3, 0.0003]]);
});

import { eightHourRate } from "./funding.mjs";
test("eightHourRate: a 4h market pays twice per 8h, a 1h market eight times; no period or no rate = null", () => {
  assert.equal(eightHourRate(0.0001, 8), 0.0001);
  assert.equal(eightHourRate("-0.0001", 4), -0.0002);
  assert.equal(eightHourRate(0.0001, 1), 0.0008);
  for (const [r, h] of [[0.0001, null], [0.0001, undefined], [0.0001, 0], [null, 8], ["", 8]]) assert.equal(eightHourRate(r, h), null);
});

// ── Each market's own funding period (borst 2026-12-23) ─────────────────────────────────────────────────────────────
import { RECORDED_PERIODS, periodsFromInfo } from "./funding.mjs";
import { readFileSync } from "node:fs";
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
const hours = (n, row) => Array.from({ length: n }, (_, i) => ({ t: (100 + i) * H, funding: 0.0001, ...row(i) }));

test("the same rate costs a 4h market twice, a 1h market eight times, what it costs an 8h one", () => {
  const paid = (fp) => heldFundingBps(fundingByHour(hours(24, () => ({ fp })), BTC), 100, 24, "LONG");
  near(paid(8), 3); near(paid(4), 6); near(paid(2), 12); near(paid(1), 24);
  near(heldFundingBps(fundingByHour(hours(24, () => ({})), "PERP_HYPE_USDC"), 100, 24, "SHORT"), -6);
});

test("a change of period prices each hour by the period in force then: older trades never move", () => {
  const rows = hours(48, (i) => (i < 8 ? {} : i < 24 ? { fp: 4 } : { fp: 1 })); // before the stamp · 4h · 1h
  const f = fundingByHour(rows, "PERP_HYPE_USDC");
  near(heldFundingBps(f, 100, 24, "LONG"), 6);   // all 4h, whatever came later
  near(heldFundingBps(f, 124, 24, "LONG"), 24);  // all 1h
  near(heldFundingBps(f, 120, 8, "LONG"), 1 + 4); // half each
  assert.deepEqual([...fundingByHour(rows.slice(0, 24), "PERP_HYPE_USDC")], [...f].slice(0, 24));
});

test("a row written while the period couldn't be read keeps the last one stamped", () => {
  const f = fundingByHour(hours(3, (i) => (i === 0 ? { fp: 1 } : {})), "PERP_HYPE_USDC");
  for (const v of f.values()) near(v, 0.0008);
});

test("a market nobody knows the period of is unread, never an assumed 8h", () => {
  assert.equal(fundingByHour(hours(24, () => ({})), "PERP_NEWCOIN_USDC").size, 0);
  assert.equal(fundingByHour(hours(24, () => ({}))).size, 0);
  assert.equal(fundingByHour(hours(24, () => ({})), "constructor").size, 0);
  assert.equal(heldFundingBps(fundingByHour(hours(24, () => ({})), "PERP_NEWCOIN_USDC"), 100, 24, "LONG"), null);
});

test("the recorded periods: frozen, and every coin the scoreboard records is in them", async () => {
  const { RECORDED_COINS, HOLDOUT_COINS } = await import("./recordedUniverse.mjs");
  for (const c of [...RECORDED_COINS, ...HOLDOUT_COINS, "ARB", "WLD"]) assert.ok(RECORDED_PERIODS[`PERP_${c}_USDC`], c);
  assert.deepEqual(["HYPE", "ENA", "ONDO", "PUMP", "ZRO", "BTC", "ARB"].map((c) => RECORDED_PERIODS[`PERP_${c}_USDC`]), [4, 4, 4, 4, 4, 8, 8]);
  assert.ok(Object.isFrozen(RECORDED_PERIODS));
  assert.deepEqual(periodsFromInfo([{ symbol: "A", funding_period: 2 }, { symbol: "B", funding_period: 0 }, { symbol: "C" }, null]), { A: 2 });
  assert.deepEqual(periodsFromInfo(undefined), {});
});

test("every place that prices funding names the market", () => {
  for (const f of ["app/lib/paperCosts.mjs", "workers/nexus-lab-api/routes-story.mjs", "workers/nexus-lab-api/shadowCount.mjs", "workers/nexus-lab-api/axisbt.mjs", "tools/explorers/exitBridge.mjs"]) {
    const calls = readFileSync(new URL(`../../${f}`, import.meta.url), "utf8").match(/fundingByHour\([^)\n]*\)/g) || [];
    assert.ok(calls.length && calls.every((c) => c.includes(", ")), `${f}: ${calls}`);
  }
});
