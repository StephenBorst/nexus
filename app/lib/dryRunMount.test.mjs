// Dry run and the skip log on the Agent tab (borst 2026-12-27): where they sit, and that no screen prints the stored mode.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DRY_RUN, DRY_RUN_LABEL, modeLabel } from "./dryRun.mjs";
import { paperAndDryOnly } from "./liveArming.mjs";

const read = (f) => readFileSync(new URL(`../pages/lab/${f}`, import.meta.url), "utf8");
const view = read("AgentView.tsx");
const at = (s) => { const i = view.indexOf(s); assert.ok(i > 0 && view.indexOf(s, i + 1) < 0, `once: ${s}`); return i; };

test("the Dry run choice sits right under Paper / Assisted / Autonomous", () => {
  const row = at('{ mode: "AUTONOMOUS" as const'), pick = at("<DryRunMode config={config} onPick={setConfig} />"), strategy = at("STRATEGY — SIGNAL MODE");
  assert.ok(row < pick && pick < strategy);
  assert.match(view.slice(row, pick), /\}\)\}\s*<\/div>\s*$/, "nothing between the row and it");
});

test("the skip log sits right above LAST SIGNAL, under the open trade and its three taps", () => {
  const taps = at("<TradeTaps "), log = at("<AgentSkipLog log={agentState.skip_log} mode={config.mode} />"), last = at(">LAST SIGNAL</div>");
  assert.ok(taps < log && log < last && last - log < 300);
});

test("no Agent screen prints the stored mode: every one goes through modeLabel", () => {
  assert.equal(modeLabel(DRY_RUN), "Dry run"); assert.equal(DRY_RUN_LABEL, "Dry run");
  for (const f of ["AgentView.tsx", "AgentStrategyLibrary.tsx", "AgentPanels.tsx"]) {
    const src = read(f);
    assert.doesNotMatch(src, />\s*\{(s\.)?config\.mode\}|\$\{config\.mode|· \{(s\.)?config\.mode\}/, f);
    if (/modeLabel\(/.test(src)) assert.match(src, /import \{[^}]*\bmodeLabel\b[^}]*\} from "@\/lib\/dryRun\.mjs"/, `${f}: strategyNames' own copy calls a dry run "Paper"`);
  }
});

test("what only a live agent needs to hear is not said in a dry run", () => {
  assert.match(view, /liveHalt\?\.halted && !placesNoOrders\(config\.mode\)/);
  assert.match(view, /\{!placesNoOrders\(config\.mode\) && \(\s*<div[^>]*>\s*Live modes trade/);
  assert.match(view, /gradedExitRefusal\(config, placesNoOrders\(config\.mode\)\)/); assert.match(view, /riskSizingRefusal\(config, placesNoOrders\(config\.mode\)\)/);
  assert.match(view, /mode: placesNoOrders\(config\.mode\) \? config\.mode : "PAPER"/, "the house exit keeps a dry run a dry run, and takes a live mode to Paper");
  assert.match(view, /current_position\.dry \? "DRY RUN" : "PAPER"/);
});

test("the quiet line: a paper-only pick in a dry run says so under the choice, and blocks nothing", () => {
  assert.ok(paperAndDryOnly({ mode: DRY_RUN, signalMode: "BASIS_FADE" })); assert.ok(paperAndDryOnly({ mode: DRY_RUN, signalMode: "REGISTERED_READ", read: "level_reclaim" }));
  assert.ok(!paperAndDryOnly({ mode: DRY_RUN, signalMode: "FUNDING_ONLY" }));
  assert.match(read("DryRunMode.tsx"), /\{paperAndDryOnly\(config\) && <p/);
});
