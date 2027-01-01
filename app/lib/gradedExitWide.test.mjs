// The wide stop (docs/research/exit-wide-stop-prereg.md, signed by borst 2026-12-11): R_CONTRACT_WIDE beside R_CONTRACT,
// one variable moved (the stop's ATR multiple), paper only, never lifted to live, and read by exec, the replay walker,
// the random replays and the scoreboard's exit grader through ONE lookup. Run: node --test app/lib/gradedExitWide.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { R_CONTRACT, R_CONTRACT_WIDE } from "./rContract.mjs";
import { GRADED_EXIT, GRADED_EXIT_WIDE, GRADED_CONTRACTS, gradedContractOf, usesGradedExit, usesWideExit,
  gradedExitLevels, gradedExitLevelsFromHourly, gradedExitRefusal, GRADED_EXIT_MAX_STOP_PCT } from "./gradedExit.mjs";
import { livePlanRefusal, liveLifted, parseLiveLift } from "./liveLift.mjs";
import { riskSizingRefusal } from "./riskSizing.mjs";
import { strategyLabel, backtestGateSupport } from "./strategyLabel.mjs";
import { exitLevelsAt } from "../../workers/nexus-lab-api/backtest.mjs";
import { gradeEventExit } from "../../workers/nexus-lab-api/axisbt.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const WIDE = Object.freeze({ exitContract: GRADED_EXIT_WIDE, mode: "PAPER", maxHoldHours: 168 });
const HOUSE = Object.freeze({ ...WIDE, exitContract: GRADED_EXIT });

test("the wide contract is the signed page's: 2.0× H4 ATR, 1.5R, 168h; only the stop multiple moved", () => {
  assert.deepEqual({ ...R_CONTRACT_WIDE }, { atrMult: 2.0, rMultiple: 1.5, maxHoldH: 168 });
  assert.deepEqual({ ...R_CONTRACT }, { atrMult: 1.2, rMultiple: 1.5, maxHoldH: 168 }, "the house contract is untouched");
  assert.ok(Object.isFrozen(R_CONTRACT_WIDE));
  const page = read("docs/research/exit-wide-stop-prereg.md").replace(/\s+/g, " ");
  assert.match(page, /\| Stop \| 1\.2× H4 ATR-14 \| \*\*2\.0× H4 ATR-14\*\* \|/);
  assert.match(page, /\| Time stop \| 168h \| 168h \|/);
  assert.match(page, /Name: \*\*`R_CONTRACT_WIDE`\*\*/);
  assert.equal(GRADED_EXIT_WIDE, "R_CONTRACT_WIDE");
  assert.deepEqual(Object.keys(GRADED_CONTRACTS), ["R_CONTRACT", "R_CONTRACT_WIDE", "R_CONTRACT_SNAP", "R_CONTRACT_RUNNER", "R_CONTRACT_TREND"]); // the snap exit: readExit.test.mjs · the runner: quietRunner.test.mjs · the trend: slowTrend.test.mjs
});

test("one lookup: the config's exitContract picks its contract; anything else trades neither", () => {
  assert.equal(gradedContractOf(HOUSE), R_CONTRACT);
  assert.equal(gradedContractOf(WIDE), R_CONTRACT_WIDE);
  for (const c of [null, {}, { exitContract: "r_contract_wide" }, { exitContract: "WIDE" }, { exitContract: "toString" }, { exitContract: "__proto__" }]) {
    assert.equal(gradedContractOf(c), null, JSON.stringify(c));
    assert.equal(usesGradedExit(c), false);
  }
  assert.equal(usesGradedExit(WIDE), true);
  assert.equal(usesWideExit(WIDE), true);
  assert.equal(usesWideExit(HOUSE), false);
});

test("levels: the wide stop is 2.0/1.2 of the house stop, the target 1.5× its own stop; the same sanity bound", () => {
  assert.deepEqual(gradedExitLevels(0.02, R_CONTRACT_WIDE), { slPercent: 4, tpPercent: 6 });
  assert.deepEqual(gradedExitLevels(0.02), { slPercent: 2.4, tpPercent: 3.6 }, "the default stays the house contract");
  for (const a of [0.004, 0.0137, 0.03, 0.05]) {
    const h = gradedExitLevels(a), w = gradedExitLevels(a, R_CONTRACT_WIDE);
    assert.ok(Math.abs(w.slPercent / h.slPercent - 2.0 / 1.2) < 0.002, `${a}`);
    assert.ok(Math.abs(w.tpPercent / w.slPercent - 1.5) < 0.002, `${a}`);
  }
  // A stop past 20% is refused on either contract: the wide one hits the bound at a lower ATR.
  const atr = (GRADED_EXIT_MAX_STOP_PCT + 1) / 200;
  assert.equal(gradedExitLevels(atr, R_CONTRACT_WIDE), null);
  assert.ok(gradedExitLevels(atr));
  assert.equal(gradedExitLevelsFromHourly(null, R_CONTRACT_WIDE), null);
});

test("paper only: refused live on every path, with or without a live lift; the hold is 168h", () => {
  assert.equal(gradedExitRefusal(WIDE, true), null);
  assert.match(gradedExitRefusal(WIDE, false), /paper test/);
  assert.match(gradedExitRefusal(WIDE, false, { liveLift: true }), /paper test/, "no lift takes the wide stop live");
  assert.match(gradedExitRefusal({ ...WIDE, maxHoldHours: 24 }, true), /168h/);
  for (const extra of [{ takeProfits: [{ pct: 2, size: 50 }] }, { trailingStopPct: 1 }, { breakevenTriggerPct: 1 }, { dcaEnabled: true }, { volScaledStops: true }]) {
    assert.ok(gradedExitRefusal({ ...WIDE, ...extra }, true), JSON.stringify(extra));
  }
  // The house contract's live lift is unchanged (still disarmed in every wrangler.toml, liveLift.test.mjs).
  assert.equal(gradedExitRefusal(HOUSE, false, { liveLift: true }), null);
});

test("the live plan never accepts the wide stop, even with every other number the plan's", () => {
  const W = "0x1111111111111111111111111111111111111111";
  const plan = { signalMode: "LEVEL_RECLAIM", exitContract: GRADED_EXIT, mode: "LIVE", maxHoldHours: 168, riskPerTradeUsd: 10,
    leverage: 3, capitalPerTrade: 300, maxDailyLossUsdc: 30, maxTradesPerDay: 4, symbols: ["PERP_BTC_USDC"] };
  const wide = { ...plan, exitContract: GRADED_EXIT_WIDE };
  assert.match(livePlanRefusal(wide), /graded exit only/);
  assert.equal(liveLifted(wide, W, parseLiveLift(`${W}@LEVEL_RECLAIM`)), false);
  assert.match(riskSizingRefusal({ ...wide, riskPerTradeUsd: 10 }, false), /./, "fixed-risk sizing stays paper only");
});

test("labels say which contract a config trades", () => {
  assert.match(strategyLabel({ signalMode: "REGISTERED_READ", ...WIDE }), /wide stop \(paper test\)$/);
  assert.match(strategyLabel({ signalMode: "REGISTERED_READ", ...HOUSE }), /house exit$/);
  assert.ok(backtestGateSupport(WIDE).applied.includes("wide stop (2.0× H4 ATR stop, 168h)"));
});

// 100 hourly bars with a steady range, so the H4 ATR is the same at every bar.
const bars = Array.from({ length: 100 }, (_, i) => ({ t: 1_700_000_000 + i * 3600, o: 100, h: 101, l: 99, c: 100 }));

test("the replay walker and the random replays size the stop by the config's contract (exitLevelsAt)", () => {
  const h = exitLevelsAt(bars, 90, { ...HOUSE }), w = exitLevelsAt(bars, 90, { ...WIDE });
  assert.equal(h.skip, false); assert.equal(w.skip, false);
  assert.deepEqual(h.lvl, gradedExitLevelsFromHourly(bars.slice(10, 91)));
  assert.deepEqual(w.lvl, gradedExitLevelsFromHourly(bars.slice(10, 91), R_CONTRACT_WIDE));
  assert.ok(Math.abs(w.lvl.slPercent / h.lvl.slPercent - 2.0 / 1.2) < 0.002);
});

test("the scoreboard's exit grader reads the wide contract too, and its house line is unchanged", () => {
  // The scoreboard's candle map: keyed by hour, t in milliseconds.
  const cbh = new Map(bars.map((b) => [b.t / 3600, { ...b, t: b.t * 1000 }]));
  const ev = bars[90].t / 3600;
  for (let k = 1; k <= 3; k++) cbh.set(ev + k, { t: (ev + k) * 3600000, o: 99, h: 99.5, l: k === 1 ? 97 : 95, c: k === 1 ? 97.5 : 96 });
  const house = gradeEventExit(cbh, ev, "LONG", 100, { exitContract: GRADED_EXIT, maxHoldHours: 168 });
  const wide = gradeEventExit(cbh, ev, "LONG", 100, { exitContract: GRADED_EXIT_WIDE, maxHoldHours: 168 });
  // Bar 1 (low 97) takes the house stop at 97.6 but not the wide one at 96; bar 2 (low 95) takes the wide one.
  assert.equal(house.reason, "SL"); assert.equal(house.holdH, 1);
  assert.equal(wide.reason, "SL"); assert.equal(wide.holdH, 2);
  assert.ok(wide.slPercent > house.slPercent);
  assert.ok(Math.abs(wide.slPercent / house.slPercent - 2.0 / 1.2) < 0.002);
});

test("exec reads the levels through the config's contract, never a hard-coded one", () => {
  const src = read("workers/nexus-agent-exec/index.js");
  assert.match(src, /fetchGradedExitLevels\(symbol, gradedContractOf\(config\) \|\| forkContractOf\(config\), trendAt\)/);
  assert.match(src, /gradedExitLevelsFromHourly\(hourly, contract \|\| undefined\)/);
});
