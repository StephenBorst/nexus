// The Bracket Ticket's after-fees line (bracketNetRR.mjs) and where it sits in the ticket. Run: node --test app/lib/bracketNetRR.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bracketNetRR, feeLine, FEE_DRAG_WARN_PCT } from "./bracketNetRR.mjs";
import { ASSUMED_TAKER_BPS } from "./paperCosts.mjs";
import { ticketView, hourlyFromTv, rulesFromInfo } from "./bracketView.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const near = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
const LONG = { side: "LONG", entry: 100, stop: 98, target: 103 };
const SHORT = { side: "SHORT", entry: 100, stop: 102, target: 97 };

test("long: gross 1.50, after a 3 bps taker fee on each leg 1.43; fees are ~3% of the stop distance", () => {
  const r = bracketNetRR(LONG);
  near(r.grossRR, 1.5);
  near(r.netRR, 2.9391 / 2.0594); // win 3 - 0.03 - 0.0309, loss 2 + 0.03 + 0.0294
  near(r.dragPct, 2.97);
  assert.equal(r.feeBps, ASSUMED_TAKER_BPS);
  assert.equal(r.feeSource, "assumed");
  assert.equal(r.warn, false);
});

test("short: the mirror, with each leg's own price in its fee", () => {
  const r = bracketNetRR(SHORT);
  near(r.grossRR, 1.5);
  near(r.netRR, 2.9409 / 2.0606);
  near(r.dragPct, (0.03 + 0.0306) / 2 * 100);
  assert.equal(r.warn, false);
});

test("a passed fee rate is used and labelled as given; zero fee means net equals gross", () => {
  const r = bracketNetRR({ ...LONG, feeBps: 2.5 });
  assert.equal(r.feeBps, 2.5);
  assert.equal(r.feeSource, "account");
  const z = bracketNetRR({ ...LONG, feeBps: 0 });
  near(z.netRR, z.grossRR, 1e-12);
  assert.equal(z.dragPct, 0);
  assert.equal(z.feeSource, "account");
  assert.equal(bracketNetRR({ ...LONG, feeBps: -1 }).feeSource, "assumed", "a negative rate is not used");
  assert.equal(bracketNetRR({ ...LONG, feeBps: "abc" }).feeBps, ASSUMED_TAKER_BPS);
  assert.equal(bracketNetRR({ ...LONG, feeBps: 500 }).feeBps, ASSUMED_TAKER_BPS, "over 100 bps is a typo, not a rate");
});

test("tight stop: the quiet note appears from 25% of the stop distance, not before", () => {
  assert.equal(FEE_DRAG_WARN_PCT, 25);
  const tight = bracketNetRR({ side: "LONG", entry: 100, stop: 99.9, target: 100.15 });
  near(tight.dragPct, 59.97, 0.01);
  assert.equal(tight.warn, true);
  assert.equal(feeLine(tight).warn, "Fees eat ~60% of your stop distance.");
  assert.equal(bracketNetRR({ side: "LONG", entry: 100, stop: 99.77, target: 100.35 }).warn, true, "26% of the stop");
  assert.equal(bracketNetRR({ side: "LONG", entry: 100, stop: 99.76, target: 100.36 }).warn, false, "just under 25%");
  assert.equal(feeLine(bracketNetRR(LONG)).warn, null);
});

test("fees larger than the target leave a negative after-fees ratio, said as a number", () => {
  const r = bracketNetRR({ side: "LONG", entry: 100, stop: 99.9, target: 100.04 });
  assert.ok(r.netRR < 0);
  assert.match(feeLine(r).row.value, /\u2212\d\.\d\d after$/);
});

test("zero, invalid and mis-sided inputs: null, never a number from nothing", () => {
  assert.equal(bracketNetRR(), null);
  assert.equal(bracketNetRR({}), null);
  assert.equal(bracketNetRR({ ...LONG, side: null }), null);
  assert.equal(bracketNetRR({ ...LONG, side: "BUY" }), null);
  for (const k of ["entry", "stop", "target"]) {
    for (const bad of [0, -5, NaN, null, undefined, "", "x"]) assert.equal(bracketNetRR({ ...LONG, [k]: bad }), null, `${k}=${String(bad)}`);
  }
  assert.equal(bracketNetRR({ ...LONG, stop: 100 }), null, "entry equals stop: no risk to divide by");
  assert.equal(bracketNetRR({ ...LONG, target: 100 }), null, "no reward");
  assert.equal(bracketNetRR({ ...LONG, stop: 101 }), null, "a long's stop above its entry");
  assert.equal(bracketNetRR({ ...LONG, target: 99 }), null, "a long's target below its entry");
  assert.equal(bracketNetRR({ ...SHORT, stop: 99 }), null, "a short's stop below its entry");
  assert.equal(bracketNetRR({ ...SHORT, target: 101 }), null, "a short's target above its entry");
  assert.equal(feeLine(null), null);
});

test("plain English: labels, numbers, no snake_case, no verdict or advice words", () => {
  const l = feeLine(bracketNetRR(LONG));
  assert.equal(l.row.label, "Reward to risk");
  assert.equal(l.row.value, "1.50 before fees \u00b7 1.43 after");
  assert.match(l.row.note, /^Estimate: an assumed taker fee of 3 bps on entry and exit; your account\u2019s rate isn\u2019t read here\. Slippage and funding not included\.$/);
  assert.equal(feeLine(bracketNetRR({ ...LONG, feeBps: 2.5 })).row.note, "At your 2.5 bps taker rate on entry and exit. Slippage and funding not included.");
  const all = [l.row.label, l.row.value, l.row.note, feeLine(bracketNetRR({ side: "LONG", entry: 100, stop: 99.9, target: 100.15 })).warn].join("\n");
  assert.doesNotMatch(all, /[a-z]+_[a-z]+/, "no snake_case");
  assert.doesNotMatch(all, /\b(buy|sell|should|avoid|skip|good|bad|worth|edge|signal|tight)\b/i);
});

// ── in the ticket ──
const T0 = 1_700_000_000;
const TV = { s: "ok", t: [], o: [], h: [], l: [], c: [] };
for (let i = 0; i < 100; i++) { TV.t.push(T0 + i * 3600); TV.o.push(100); TV.h.push(101); TV.l.push(99); TV.c.push(100 + (i % 2 ? 0.2 : -0.2)); }
const HOURLY = hourlyFromTv(TV);
const RULES = rulesFromInfo({ success: true, data: { symbol: "PERP_ETH_USDC", base_tick: 0.001, quote_tick: 0.01, base_min: 0.001, min_notional: 10, base_imr: 0.05 } });
const base = {
  coin: "ETH", symbol: "PERP_ETH_USDC", side: "LONG", riskUsd: "10", leverage: 3, hourly: HOURLY, mark: 100, rules: RULES,
  freeCollateral: 1000, rows: [], equity: 1000, account: { balance: true, positions: true, note: null }, read: null, now: Date.UTC(2026, 11, 20, 3, 20),
};

test("the ticket carries the line when entry, stop and target are valid, for both sides, from the levels it shows", () => {
  for (const side of ["LONG", "SHORT"]) {
    const v = ticketView({ ...base, side });
    const p = v.previewPlan;
    assert.ok(v.fees, side);
    assert.equal(v.fees.row.label, "Reward to risk");
    assert.deepEqual(v.fees, feeLine(bracketNetRR({ side, entry: p.entry, stop: p.stop, target: p.target })));
  }
});

test("no side, an unread mark or an unread ATR: no line", () => {
  assert.equal(ticketView({ ...base, side: null }).fees, null);
  assert.equal(ticketView({ ...base, mark: null }).fees, null);
  assert.equal(ticketView({ ...base, hourly: [] }).fees, null);
});

test("it changes nothing the ticket gates on: ready, button, plan and size are identical with and without it", () => {
  const v = ticketView(base);
  assert.equal(v.ready, true);
  assert.deepEqual(v.button, { enabled: true, label: "Place bracket" });
  assert.deepEqual(v.size.map((r) => r.label), ["Size", "Notional", "Margin at 3\u00d7", "Loss at the stop"]);
  const stale = ticketView({ ...base, stale: ["mark"] });
  assert.equal(stale.ready, false, "the freshness gate still blocks submit");
  assert.equal(stale.button.enabled, false);
  assert.ok(stale.fees, "and the line is still just math on the levels");
  const view = src("lib/bracketView.mjs");
  assert.doesNotMatch(view.split("\n").filter((l) => /^\s*(const (ready|readiness|button|plan|previewPlan)\b|ready,|plan,)/.test(l) || /submitGate\(/.test(l)).join("\n"), /fees|netRR|feeLine/, "no gate line reads it");
});

test("the screen: one read-only block under Size, the note in ink; the order path is untouched", () => {
  const tsx = src("components/BracketTicket.tsx");
  assert.match(tsx, /\{v\.fees && \(/);
  assert.match(tsx, /<Rows rows=\{\[v\.fees\.row\]\} \/>/);
  assert.match(tsx, /\{v\.fees\.warn && <div[^>]*color: C\.text\.bright/);
  assert.doesNotMatch(tsx, /SIGNAL|C\.warn|C\.pos|C\.neg/, "ink only, as the ticket is pinned");
  assert.equal((tsx.match(/v\.fees/g) || []).length, 4);
  assert.doesNotMatch(tsx, /fees[^\n]*(disabled|openConfirm|place\()/);
});
