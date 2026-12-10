// The autopsy engine (docs/research/autopsy-rules.md). Run: node --test app/lib/autopsy.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  AUTOPSY_RULES, AUTOPSY_SPLITS, AUTOPSY_SIGNATURE, AUTOPSY_RULES_SHA256, SHADOW_LINE, autopsy, autopsyText, runSplit, shuffleShare, mulberry32,
} from "./autopsy.mjs";
import { mulberry32 as backtestMulberry } from "../../workers/nexus-lab-api/stressGrading.mjs";

const PAGE = readFileSync(new URL("../../docs/research/autopsy-rules.md", import.meta.url), "utf8");
const DAY = 86400000;
const T0 = Date.UTC(2026, 10, 20, 0, 0, 0);
const REC = Date.UTC(2026, 11, 10, 15, 30, 0);

// A synthetic run, never a real one: trade i opens at T0 + i days, hour `hour`, held 10h.
function trade(i, { side = "LONG", reason = "SL", net = -100, hour = 9 } = {}) {
  const o = T0 + i * DAY + hour * 3600000;
  return { n: i + 1, symbol: "PERP_ETH_USDC", side, reason, openedAt: new Date(o).toISOString(),
    closedAt: new Date(o + 10 * 3600000).toISOString(), moveBps: net + 5, feesBps: 5, fundingBps: 0, netBps: net, exactNetBps: net, r: net / 250 };
}
const verdict = (trades, over = {}) => ({ axis: "made_up_read", verdict: "FAIL", trades, meanNetBps: trades.reduce((a, t) => a + t.netBps, 0) / trades.length, ...over });

// 15 trades with BTC's trend (+120 bps), 15 against (−150 bps); other context flat/unread.
function trendRun() {
  const trades = [], ctx = new Map();
  for (let i = 0; i < 30; i++) {
    const withTrend = i % 2 === 0;
    const t = trade(i, { net: withTrend ? 120 : -150, reason: withTrend ? "TP" : "SL" });
    trades.push(t);
    ctx.set(t.n, { trend: withTrend ? "UP" : "DOWN", volPct: null, fundingRate: null, maeR: 0.3, mfeR: withTrend ? 1.5 : 0.6 });
  }
  return { j: verdict(trades), ctxOf: (t) => ctx.get(t.n) };
}

test("the page states every number the engine uses", () => {
  for (const s of ["at least 8 trades", "at least 100 bps", "above 0 bps", "At most 3 candidates", "2,000 reshuffles",
    "mulberry32 20261210", "under 20% of the 2,000 reshuffles", "60 kept events or 120 days", "13:00–20:59 UTC", "+0.5R", "top half"]) {
    assert.ok(PAGE.includes(s), `page says "${s}"`);
  }
  assert.equal(AUTOPSY_RULES.minBucket, 8);
  assert.equal(AUTOPSY_RULES.gapMinBps, 100);
  assert.equal(AUTOPSY_RULES.keptAboveBps, 0);
  assert.equal(AUTOPSY_RULES.maxShufflePct, 20);
  assert.equal(AUTOPSY_RULES.maxCandidates, 3);
  assert.equal(AUTOPSY_RULES.shuffles, 2000);
  assert.equal(AUTOPSY_RULES.seed, 20261210);
  assert.deepEqual([...AUTOPSY_RULES.usHours], [13, 21]);
  assert.deepEqual({ ...AUTOPSY_RULES.shadow }, { keptEventsMax: 60, maxDays: 120 });
  assert.equal(AUTOPSY_SPLITS.length, 5, "five checks, fixed on the page");
});

test("nothing records while the page is unsigned", () => {
  const unsigned = /## Sign-off\s+_Unsigned\._/.test(PAGE);
  assert.equal(AUTOPSY_SIGNATURE === "pending", unsigned, "AUTOPSY_SIGNATURE follows the page's Sign-off");
});

test("the signed page is unchanged above Results", () => {
  assert.equal(AUTOPSY_SIGNATURE, "signed");
  assert.match(PAGE, /## Sign-off\s+Signed by borst in session 2026-12-10/);
  const above = PAGE.slice(0, PAGE.indexOf("## Results"));
  assert.equal(createHash("sha256").update(above).digest("hex"), AUTOPSY_RULES_SHA256,
    "the signed autopsy rules changed above Results: a new check or bar is a new dated page, signed on its own");
});

test("its mulberry32 is the scoreboard's", () => {
  const a = mulberry32(20261210), b = backtestMulberry(20261210);
  for (let i = 0; i < 50; i++) assert.equal(a(), b());
});

test("only a final PASS / FAIL with trades gets an autopsy", () => {
  const { j, ctxOf } = trendRun();
  for (const v of ["RESET", "ACCRUING", "PENDING", "HELD", "UNREAD"]) assert.equal(autopsy({ ...j, verdict: v }, ctxOf, { name: "Made Up", recordedAt: REC }), null);
  assert.equal(autopsy({ ...j, trades: [] }, ctxOf, { name: "Made Up", recordedAt: REC }), null);
  assert.equal(autopsy(j, ctxOf, { name: "", recordedAt: REC }), null, "a public name is required");
  assert.ok(autopsy({ ...j, verdict: "PASS" }, ctxOf, { name: "Made Up", recordedAt: REC }));
});

test("a wide, well-filled gap becomes ONE shadow candidate keeping the group above zero", () => {
  const { j, ctxOf } = trendRun();
  const a = autopsy(j, ctxOf, { name: "Made Up", recordedAt: REC });
  const trend = a.splits.find((s) => s.id === "btc_trend");
  assert.deepEqual(trend.groups.map((g) => [g.key, g.trades, g.avgNetBps]), [["with", 15, 120], ["against", 15, -150]]);
  assert.equal(trend.gapBps, 270);
  assert.ok(trend.shuffleSharePct < 1, "a perfect separation almost never shows up in reshuffles");
  assert.equal(a.candidates.length, 1, "side split has only longs: one group empty, no candidate");
  const c = a.candidates[0];
  assert.equal(c.name, "Made Up, only with BTC's 4h trend");
  assert.equal(c.keep, "with");
  assert.equal(c.startsAt, "2026-12-11T00:00:00.000Z", "counts from the next 00:00 UTC");
  assert.equal(c.closesBy, new Date(Date.UTC(2026, 11, 11) + 120 * DAY).toISOString());
  assert.equal(c.line, SHADOW_LINE);
});

test("the candidate bar: 8 a group, a 100 bps gap, the kept group above 0", () => {
  const split = AUTOPSY_SPLITS.find((s) => s.id === "btc_trend");
  const make = (nWith, withNet, nAgainst, againstNet) => {
    const ts = [], ctx = new Map();
    for (let i = 0; i < nWith + nAgainst; i++) {
      const w = i < nWith;
      const t = trade(i, { net: w ? withNet : againstNet });
      ts.push(t); ctx.set(t, { trend: w ? "UP" : "DOWN" });
    }
    return runSplit(split, ts, (t) => ctx.get(t));
  };
  assert.equal(make(8, 60, 22, -60).qualifies, true, "8 + 22, gap 120, kept +60");
  assert.equal(make(7, 60, 23, -60).qualifies, false, "7 in a group is too few");
  assert.equal(make(15, 40, 15, -50).qualifies, false, "gap 90 bps is under 100");
  assert.equal(make(15, -10, 15, -150).qualifies, false, "the kept group lost money: nothing to keep");
});

test("a wide gap that reshuffles produce often stays out of the shadow lane (under 20% only)", () => {
  const split = AUTOPSY_SPLITS.find((s) => s.id === "btc_trend");
  // 15 a group, averages +120 / −30 (gap 150 bps, kept group above 0), but each trade swings ±1,000 bps: noise
  const ts = [], ctx = new Map();
  for (let i = 0; i < 30; i++) {
    const w = i < 15;
    const k = i % 15; // per group: 7 at +1,000, 7 at −1,000, 1 flat, so the noise sums to 0
    const t = trade(i, { net: (w ? 120 : -30) + (k < 7 ? 1000 : k < 14 ? -1000 : 0) });
    ts.push(t); ctx.set(t, { trend: w ? "UP" : "DOWN" });
  }
  const gated = runSplit(split, ts, (t) => ctx.get(t));
  assert.ok(gated.gapBps >= 100, `gap ${gated.gapBps}`);
  assert.ok(gated.groups.every((g) => g.trades >= 8));
  assert.ok(gated.shuffleSharePct >= 20, `reshuffles reach it ${gated.shuffleSharePct}% of the time`);
  assert.equal(gated.qualifies, false, "the reshuffle gate alone keeps it out");
  const ungated = runSplit(split, ts, (t) => ctx.get(t), { ...AUTOPSY_RULES, maxShufflePct: 101 });
  assert.equal(ungated.qualifies, true, "every other bar is met");
});

test("unread context sits in neither group and is counted", () => {
  const { j } = trendRun();
  const a = autopsy(j, () => null, { name: "Made Up", recordedAt: REC });
  const trend = a.splits.find((s) => s.id === "btc_trend");
  assert.equal(trend.unread, 30);
  assert.equal(trend.qualifies, false);
  assert.match(trend.text, /30 trades unread for this check/);
  assert.equal(a.candidates.length, 0);
  assert.equal(a.candidatesLine, "No check met the bar for a shadow test.");
});

test("funding: a positive rate charges longs; zero or unread = neither group", () => {
  const f = AUTOPSY_SPLITS.find((s) => s.id === "funding");
  assert.equal(f.label({ side: "LONG" }, { fundingRate: 0.0001 }), "paying");
  assert.equal(f.label({ side: "SHORT" }, { fundingRate: 0.0001 }), "collecting");
  assert.equal(f.label({ side: "LONG" }, { fundingRate: -0.0001 }), "collecting");
  assert.equal(f.label({ side: "SHORT" }, { fundingRate: -0.0001 }), "paying");
  assert.equal(f.label({ side: "LONG" }, { fundingRate: 0 }), null);
  assert.equal(f.label({ side: "LONG" }, { fundingRate: null }), null);
});

test("time of day: 13:00 is in, 21:00 is out", () => {
  const s = AUTOPSY_SPLITS.find((x) => x.id === "session");
  assert.equal(s.label(trade(0, { hour: 12 })), "other");
  assert.equal(s.label(trade(0, { hour: 13 })), "us");
  assert.equal(s.label(trade(0, { hour: 20 })), "us");
  assert.equal(s.label(trade(0, { hour: 21 })), "other");
});

test("volatility splits at the 50th percentile, top half strictly above", () => {
  const v = AUTOPSY_SPLITS.find((x) => x.id === "btc_vol");
  assert.equal(v.label({}, { volPct: 50 }), "low");
  assert.equal(v.label({}, { volPct: 51 }), "high");
  assert.equal(v.label({}, { volPct: null }), null);
});

test("reshuffle share: identical groups always reach the gap; deterministic", () => {
  assert.equal(shuffleShare([1, 1, 1, 1, 1, 1], 3, 0), 100);
  const vals = Array.from({ length: 30 }, (_, i) => (i < 15 ? 100 : -100));
  const a = shuffleShare(vals, 15, 200), b = shuffleShare(vals, 15, 200);
  assert.equal(a, b);
  assert.ok(a < 0.1);
  assert.equal(shuffleShare(vals, 0, 10), null);
});

test("exits, money and path read the verdict's own numbers", () => {
  const { j, ctxOf } = trendRun();
  const a = autopsy(j, ctxOf, { name: "Made Up", recordedAt: REC });
  assert.deepEqual([a.exits.target, a.exits.stop, a.exits.time, a.exits.other], [15, 15, 0, 0]);
  assert.equal(a.exits.medianHoldH, 10);
  assert.equal(a.money.netBps, -15, "the verdict's mean, not a recomputation");
  assert.equal(a.path.ranFirst, 15, "every stopped trade here was up 0.6R first");
  assert.equal(a.path.targetMedianMaeR, 0.3);
});

test("at most 3 candidates, widest gap first", () => {
  const trades = [], ctx = new Map();
  for (let i = 0; i < 30; i++) {
    const g = i % 2 === 0;
    const t = trade(i, { side: g ? "LONG" : "SHORT", net: g ? 200 : -200, hour: g ? 14 : 3 });
    trades.push(t);
    ctx.set(t.n, { trend: g ? "UP" : "UP", volPct: g ? 80 : 20, fundingRate: g ? 0.0001 : 0.0001 });
  }
  const a = autopsy(verdict(trades), (t) => ctx.get(t.n), { name: "Made Up", recordedAt: REC });
  assert.equal(a.candidates.length, 3);
  assert.ok(a.splits.filter((s) => s.qualifies).length >= 4, "more qualify than are kept");
  const gaps = a.candidates.map((c) => a.splits.find((s) => s.id === c.split).gapBps);
  assert.deepEqual(gaps, [...gaps].sort((x, y) => y - x));
});

test("words: plain English, no code names, no verdict or advice words", () => {
  const { j, ctxOf } = trendRun();
  for (const v of ["PASS", "FAIL"]) {
    const a = autopsy({ ...j, verdict: v }, ctxOf, { name: "Made Up", recordedAt: REC });
    for (const line of autopsyText(a)) {
      assert.doesNotMatch(line, /\b[a-z0-9]+_[a-z0-9_]+\b/, `no snake_case: ${line}`);
      assert.doesNotMatch(line, /\b(edge|proven|provably|guarantee\w*|better|worse|should|buy|sell|winner|loser|alpha)\b/i, `banned word: ${line}`);
      assert.doesNotMatch(line, /undefined|NaN|null/, `no broken value: ${line}`);
    }
  }
});

test("same input, same autopsy", () => {
  const { j, ctxOf } = trendRun();
  assert.deepEqual(autopsy(j, ctxOf, { name: "Made Up", recordedAt: REC }), autopsy(j, ctxOf, { name: "Made Up", recordedAt: REC }));
});
