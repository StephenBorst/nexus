// TWAP and a live agent never share a wallet (twapGate.mjs): the rule, and that every door asks it before it writes.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { liveAgentOn, twapBlocked, twapRunning, TWAP_OPEN } from "./twapGate.mjs";
import { liveArmingRefusal, twapRefusal } from "./liveArming.mjs";

const kv = (o) => ({ get: async (k) => { const v = o[k.split(":").slice(0, -1).join(":")]; if (v instanceof Error) throw v; return v === undefined ? null : typeof v === "string" ? v : JSON.stringify(v); } });
test("live = an AUTONOMOUS agent that is on, or any live position; paper and stopped agents don't count", () => {
  assert.equal(liveAgentOn({ active: true }, { mode: "AUTONOMOUS" }), true);
  assert.equal(liveAgentOn({ active: true, current_position: { paper: false } }, { mode: "ASSISTED" }), true);
  assert.equal(liveAgentOn({ active: true, current_position: { paper: true } }, { mode: "PAPER" }), false);
  assert.equal(liveAgentOn({ active: false }, { mode: "AUTONOMOUS" }), false); assert.equal(liveAgentOn(null, null), false);
});
test("a kill still closing a live position blocks a TWAP; one that gave up doesn't lock its owner out for good", async () => {
  const st = { active: false, current_position: { paper: false } };
  assert.equal(liveAgentOn(st, { mode: "AUTONOMOUS" }, true), true); assert.equal(liveAgentOn(st, { mode: "AUTONOMOUS" }), false);
  assert.equal(await twapBlocked(kv({ "agent:state": st, "agent:kill": "1" }), "0x1"), true); assert.equal(await twapBlocked(kv({ "agent:state": st }), "0x1"), false);
  assert.equal(await twapBlocked(kv({ "agent:state": st, "agent:kill": new Error("x") }), "0x1"), null);
});
test("an unread or broken record is never free", async () => {
  assert.equal(await twapBlocked(kv({ "agent:state": new Error("x") }), "0x1"), null); assert.equal(await twapBlocked(kv({ "agent:config": "{" }), "0x1"), null);
  assert.equal(await twapBlocked(kv({}), "0x1"), false); assert.equal(await twapRunning(kv({ twap: { status: "ACTIVE" } }), "0x1"), true);
  assert.equal(await twapRunning(kv({ twap: new Error("x") }), "0x1"), null); assert.equal(await twapRunning(kv({ twap: { status: "COMPLETE" } }), "0x1"), false);
});
test("going live is refused while a TWAP runs, or when that can't be read", () => {
  const cfg = { maxDailyLossUsdc: 5, maxTradesPerDay: 4, capitalPerTrade: 30, leverage: 3, slPercent: 2, maxHoldHours: 24 }, ok = { killPending: false, halt: { on: false } };
  assert.equal(liveArmingRefusal(cfg, { ...ok, twapActive: false }), null);
  assert.equal(liveArmingRefusal(cfg, { ...ok, twapActive: true }).code, "twap_active"); assert.equal(twapRefusal({ twapActive: null }).code, "twap_unread");
});
test("TWAP stays closed until its slices go through sendOrder", () => {
  const exec = readFileSync(new URL("../../workers/nexus-agent-exec/index.js", import.meta.url), "utf8");
  const fire = exec.slice(exec.indexOf("async function processTwap"), exec.indexOf("async function processUser"));
  assert.ok(fire.indexOf("if (!TWAP_OPEN)") > 0 && fire.indexOf("if (!TWAP_OPEN)") < fire.indexOf("orderlyRequest("));
  if (TWAP_OPEN) assert.match(fire, /sendOrder\(/, "open it only once each slice is a checked order");
});
test("lab-api and exec ask before anything is stored or sent", () => {
  const api = readFileSync(new URL("../../workers/nexus-lab-api/index.js", import.meta.url), "utf8"), exec = readFileSync(new URL("../../workers/nexus-agent-exec/index.js", import.meta.url), "utf8");
  const start = api.slice(api.indexOf('parts[2] === "start"')); assert.ok(start.indexOf("twapBlocked(") > 0 && start.indexOf("twapBlocked(") < start.indexOf("TWAP_KV.put("));
  assert.match(api, /twapActive \};\s+\} catch \{ return \{ killPending: null, halt: null, twapActive: null \}/);
  const dir = api.slice(api.indexOf('parts[2] === "directive"')); assert.ok(dir.indexOf("liveTwapRefusal(await liveArmCtx())") > 0 && dir.indexOf("liveTwapRefusal(await liveArmCtx())") < dir.indexOf("AGENT_KV.put("));
  const fire = exec.slice(exec.indexOf("async function processTwap")); assert.ok(fire.indexOf("twapBlocked(") > 0 && fire.indexOf("twapBlocked(") < fire.indexOf("orderlyRequest("));
});
