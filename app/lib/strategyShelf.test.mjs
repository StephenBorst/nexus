// strategyShelf: any registered read loads on paper at its exact rule, whatever its stage (borst 2026-11-22).
// Run: node --test app/lib/strategyShelf.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shelfConfig } from "./strategyShelf.mjs";
import * as shelf from "./strategyShelf.mjs";
import { readPaperConfig, housePaperConfig, HOUSE_PAPER_IDS } from "./housePaper.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { gradedExitRefusal } from "./gradedExit.mjs";
import { BRAIN_READS, registeredReadRefusal } from "../../workers/nexus-lab-api/registeredReadLive.mjs";

test("a read loads at its exact rule: the house run's config, loaded on paper", () => {
  for (const { axis, status } of REGISTERED_READS) {
    assert.ok(BRAIN_READS.includes(axis), `${axis}: the brain knows every registered read`);
    if (status === "stopped") { assert.equal(shelfConfig({ kind: "read", id: axis }), null, `${axis}: stopped, nothing to load`); continue; }
    const c = shelfConfig({ kind: "read", id: axis });
    assert.deepEqual(c, { ...readPaperConfig(axis), mode: "PAPER", invertSignal: false });
    assert.equal(c.signalMode, "REGISTERED_READ");
    assert.equal(c.read, axis);
    assert.equal(registeredReadRefusal(c), null);
    assert.equal(gradedExitRefusal(c, true), null, `${axis}: the graded exit, nothing on top`);
    assert.equal(!gradedExitRefusal({ ...c, mode: "AUTONOMOUS" }, false), !/^(quiet_runner|slow_trend)_/.test(axis), `${axis}: may run live, but for the runner and trend exits`);
    assert.equal(registeredReadRefusal({ ...c, mode: "AUTONOMOUS" }), null);
    assert.notEqual(gradedExitRefusal({ ...c, mode: "AUTONOMOUS", signalMode: "OI_DIV_4H" }, false), null);
    if (HOUSE_PAPER_IDS[axis]) assert.deepEqual(readPaperConfig(axis), housePaperConfig(axis), "a user's run = the house run's config");
  }
  assert.equal(shelfConfig({ kind: "read", id: "not_a_read" }), null, "an unknown axis loads nothing");
});

test("the shelf copy: Clone to Paper, on paper, stage beside it, no old gate words (2026-11-22, 2026-12-02)", () => {
  const src = readFileSync(new URL("./strategyShelf.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /Loads only at Paper|loads once the strategy itself reaches Paper|never loads/);
  const agent = readFileSync(new URL("../pages/lab/AgentView.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(agent, /<StrategyShelf/, "the Shelf block left the Agent tab; Proof's Paper → is the one-tap start (#660)");
  // One tap (2026-12-04): Clone loads AND starts on paper, one signature; never over an open position, never live/inverted.
  assert.match(agent, /if \(!placesNoOrders\(cfg\.mode\) \|\| cfg\.invertSignal\) return;/, "startPaper starts paper or a dry run only, never inverted");
  assert.match(agent, /if \(openPosition\) \{[^]*?wasn’t switched/, "an open trade is never switched under");
  assert.match(agent, /onClick=\{\(\) => activateAgent\(\)\}/, "the Activate button never passes its click event as a config");
});

test("the Shelf screen is gone, so its win-rate card, sort and filter code is gone too (cleanup 2026-12-12)", () => {
  // The open board owns win rate, sorting and the side filter (openBoardView.mjs); this module keeps only what Paper → loads.
  for (const name of ["shelfView", "shelfWinRate", "shelfDirection", "shelfGroup", "shelfButtonLabel", "SHELF_SORTS", "STAGE_FILTERS",
    "SORT_WIN_NOTE", "SHELF_EMPTY", "WIN_RATE_MIN_TRADES", "WIN_RATE_WHY", "SIGNALS_FIRED_CAP", "SIGNALS_FIRED_WHY", "DIRECTION_FILTERS", "SHELF_FORCED"]) {
    assert.equal(name in shelf, false, `${name} is no longer exported`);
  }
  assert.deepEqual(Object.keys(shelf).sort(), ["shelfConfig"]);
});

