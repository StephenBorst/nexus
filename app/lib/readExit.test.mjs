// Which exit a read trades (readExit.mjs) and the snap exit itself (R_CONTRACT_SNAP). Run: node --test app/lib/readExit.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { R_CONTRACT, R_CONTRACT_SNAP } from "./rContract.mjs";
import { READ_EXITS, exitKeyOfRead, contractOfRead, hasOwnExit, breakEvenPctOf, contractWords, ownExitLine } from "./readExit.mjs";
import { GRADED_EXIT, GRADED_EXIT_SNAP, gradedContractOf, gradedExitLevels, gradedExitRefusal, usesGradedExit } from "./gradedExit.mjs";
import { livePlanRefusal, LIVE_PLAN_LIMITS } from "./liveLift.mjs";
import { riskSizingRefusal } from "./riskSizing.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { readPaperConfig, housePaperPlan, yardstickConfig } from "./housePaper.mjs";
import { tally } from "./marketStory.mjs";
import { paperRun } from "./paperRun.mjs";
import { readTableRows, TABLE_NOTE } from "./readTable.mjs";
import { formatAgentBlueprint } from "./agentBlueprint.mjs";
import { strategyLabel, backtestGateSupport } from "./strategyLabel.mjs";

const SNAP = readPaperConfig("oi_flush_snap");

test("the numbers: the house stop, a 0.75R target, 24 hours; the house contract didn't move", () => {
  assert.deepEqual({ ...R_CONTRACT_SNAP }, { atrMult: 1.2, rMultiple: 0.75, maxHoldH: 24 });
  assert.deepEqual({ ...R_CONTRACT }, { atrMult: 1.2, rMultiple: 1.5, maxHoldH: 168 });
  assert.ok(Object.isFrozen(R_CONTRACT_SNAP) && Object.isFrozen(READ_EXITS));
  assert.deepEqual(gradedExitLevels(0.02, R_CONTRACT_SNAP), { slPercent: 2.4, tpPercent: 1.8 });
  assert.deepEqual([breakEvenPctOf(R_CONTRACT), breakEvenPctOf(R_CONTRACT_SNAP)], [40, 57]);
});

test("one read has its own exit; every other read, preset and odd name is on the house contract", () => {
  assert.deepEqual({ ...READ_EXITS }, { oi_flush_snap: "R_CONTRACT_SNAP" });
  for (const r of REGISTERED_READS) assert.equal(hasOwnExit(r.axis), r.axis === "oi_flush_snap", r.axis);
  for (const x of [undefined, null, "", "toString", "__proto__", "basis_x_cvd", "coin_flip"]) {
    assert.equal(exitKeyOfRead(x), GRADED_EXIT);
    assert.equal(contractOfRead(x), R_CONTRACT);
    assert.equal(ownExitLine(x), null);
  }
  assert.equal(contractOfRead("oi_flush_snap"), R_CONTRACT_SNAP);
  assert.equal(contractWords(R_CONTRACT_SNAP), "stop 1.2× the 4h ATR, target 0.75R, time stop 24h");
  assert.match(ownExitLine("oi_flush_snap"), /pays 0\.75R, so it needs about 57% wins to break even\.$/);
});

test("the paper config carries it, and only it: same coins, size and caps; stored house configs still match", () => {
  const { exitContract, maxHoldHours, read: _r, ...rest } = SNAP;
  const { exitContract: hx, maxHoldHours: hh, read: _s, ...house } = readPaperConfig("range_z_fade");
  assert.deepEqual([exitContract, maxHoldHours, hx, hh], [GRADED_EXIT_SNAP, 24, GRADED_EXIT, 168]);
  assert.deepEqual(rest, house);
  assert.equal(yardstickConfig("coin_flip").exitContract, GRADED_EXIT);
  assert.equal(housePaperPlan("oi_flush_snap", JSON.parse(JSON.stringify(SNAP))).action, "keep");
  assert.equal(housePaperPlan("oi_flush_snap", { ...SNAP, exitContract: GRADED_EXIT, maxHoldHours: 168 }).action, "mismatch");
});

test("paper only: refused live on every path, lift or no lift; extra exit parts refused", () => {
  assert.equal(gradedContractOf(SNAP), R_CONTRACT_SNAP);
  assert.ok(usesGradedExit(SNAP));
  assert.equal(gradedExitRefusal(SNAP, true), null);
  for (const liveLift of [false, true]) assert.match(gradedExitRefusal(SNAP, false, { liveLift }), /never trades live/);
  assert.match(gradedExitRefusal({ ...SNAP, maxHoldHours: 168 }, true), /up to 24h/);
  assert.match(gradedExitRefusal({ ...SNAP, trailingStopPct: 1 }, true), /trailing/);
  assert.ok(livePlanRefusal({ ...SNAP, mode: "AUTONOMOUS", riskPerTradeUsd: 10, maxHoldHours: LIVE_PLAN_LIMITS.maxHoldHours ?? 168 }));
  assert.equal(riskSizingRefusal({ ...SNAP, riskPerTradeUsd: 10 }, true), null);
  assert.ok(riskSizingRefusal({ ...SNAP, riskPerTradeUsd: 10 }, false));
});

test("the screens say its payoff: break-even, table row, paper run, agent words", () => {
  const wins = [{ usd: 70 }, { usd: 70 }];
  assert.equal(Math.round(tally(wins).needPct), 40);
  assert.equal(Math.round(tally(wins, R_CONTRACT_SNAP).needPct), 57);
  const reads = [{ axis: "oi_flush_snap", stage: "REGISTERED", numbers: { events: 0 } }, { axis: "range_z_fade", stage: "REGISTERED", numbers: { events: 0 } }];
  const rows = readTableRows({ axes: [], pipeline: { reads } });
  assert.match(rows.find((r) => r.axis === "oi_flush_snap").exitLine, /0\.75R, time stop 24h/);
  assert.equal(rows.find((r) => r.axis === "range_z_fade").exitLine, null);
  assert.match(TABLE_NOTE, /own exit says so in its row/);
  assert.deepEqual(paperRun("oi_flush_snap", null).contract, R_CONTRACT_SNAP);
  assert.equal("contract" in paperRun("range_z_fade", null), false);
  assert.equal(formatAgentBlueprint(SNAP).lines[1], "Exit: snap contract, stop 1.2× H4 ATR-14, target 0.75R, 24h hold. Paper only.");
  assert.match(strategyLabel(SNAP), /snap exit \(paper only\)$/);
  assert.ok(backtestGateSupport(SNAP).applied.includes("snap exit (H4 ATR stop, 0.75R, 24h)"));
});
