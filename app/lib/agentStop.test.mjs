import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stopAsked, deactivateWarning, deactivatedMessage, stoppingLine } from "./agentStop.mjs";
import { agentStory } from "./agentStory.mjs";

const live = { symbol: "PERP_ETH_USDC", direction: "LONG", paper: false, entry_price: 2000, opened_at: Date.now() };

test("a stop counts until the agent is switched on again; one that can't be read still stops it", () => {
  const raw = JSON.stringify({ at: 1000 });
  assert.equal(stopAsked(null, {}), null);
  assert.deepEqual(stopAsked(raw, {}), { at: 1000 });
  assert.deepEqual(stopAsked(raw, { activated_at: 900 }), { at: 1000 });
  assert.equal(stopAsked(raw, { activated_at: 1001 }), null, "an old copy of a request taken back");
  for (const bad of ["not json", "{}", "1"]) assert.ok(stopAsked(bad, {}), bad);
});

test("DEACTIVATE asks only when a live trade is open, and says the agent finishes it", () => {
  assert.equal(deactivateWarning(null), null);
  assert.equal(deactivateWarning({ ...live, paper: true }), null, "paper moves no money");
  assert.match(deactivateWarning(live), /live ETH LONG open[\s\S]*lets the agent finish this trade[\s\S]*press KILL/);
  assert.doesNotMatch(deactivateWarning(live), /safety orders/);
  assert.match(deactivateWarning({ ...live, dca: {} }), /so do its planned safety orders/);
});

test("the reply never says it is off while it isn't, nor that a trade was closed", () => {
  assert.match(deactivatedMessage(null), /switches off within about a minute/);
  assert.match(deactivatedMessage({ ...live, direction: "SHORT" }), /manages your ETH SHORT until it closes, then switches off/);
  assert.match(deactivatedMessage({ ...live, paper: true }), /your paper ETH LONG/);
});

test("the Agent tab's status line: switching off, and a KILL Orderly hasn't confirmed", () => {
  assert.equal(stoppingLine({ active: true }), null);
  assert.equal(stoppingLine({ active: false, stopping: 5, kill_attempts: 3 }), null);
  const line = (s) => agentStory({ config: { mode: "AUTONOMOUS" }, state: { active: true, ...s } }).lines.find((l) => l.k === "status").text;
  assert.match(line({ stopping: 5, current_position: live }), /Switching off: it opens nothing new, and manages the ETH LONG until it closes/);
  assert.match(line({ stopping: 5 }), /about a minute/);
  assert.match(line({ stopping: 5, kill_attempts: 1, current_position: live }), /KILL is closing the ETH LONG\. Orderly hasn’t confirmed it after 1 try;/);
  assert.match(line({ kill_attempts: 12 }), /what became of the last order/);
  assert.match(line({}), /^Live:/);
});

test("AgentView asks first, uses these words, and offers to carry on while it switches off", () => {
  const src = readFileSync(new URL("../pages/lab/AgentView.tsx", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("async function deactivateAgent({ ask = true }"), src.indexOf("async function saveConfig("));
  assert.match(fn, /deactivateWarning\(/); assert.match(fn, /window\.confirm\(/); assert.match(fn, /deactivatedMessage\(/);
  assert.doesNotMatch(fn, /current_position: null/, "the screen never drops a trade that is still open");
  assert.match(src, /agentState\?\.stopping \? \([\s\S]{0,160}KEEP RUNNING/);
  assert.match(src, /active: data\.state\?\.active === true && !data\.state\?\.stopping/, "carrying on goes through the go-live step again");
});
