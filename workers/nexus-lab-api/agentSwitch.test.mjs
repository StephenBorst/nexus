import test from "node:test";
import assert from "node:assert/strict";
import { handleAgentStop, switchOn, pruneOffAgents, PRUNE_AFTER_MS } from "./agentSwitch.mjs";
import { runningConfig } from "./agentAuth.mjs";
import { stopKey } from "../../app/lib/agentStop.mjs";

const A = "0x1111111111111111111111111111111111111111", NOW = 1_800_000_000_000;
const POS = { symbol: "PERP_ETH_USDC", direction: "LONG", qty: 1 };
function store(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)])), writes = [];
  return { m, writes, get: async (k) => m.get(k) ?? null, put: async (k, v) => { writes.push(k); m.set(k, v); }, delete: async (k) => { writes.push(`-${k}`); m.delete(k); }, json: (k) => JSON.parse(m.get(k) ?? "null") };
}

test("DEACTIVATE leaves the key and the record alone, whatever the agent is doing", async () => {
  for (const pos of [null, POS, { ...POS, paper: true }]) {
    const state = { active: true, current_position: pos };
    const kv = store({ [`agent:state:${A}`]: state, [`agent:key:${A}`]: "sealed", "agent:users": ["0xb"] });
    const { body } = await handleAgentStop({ kv, address: A, now: NOW });
    assert.deepEqual(kv.json(`agent:state:${A}`), state); assert.equal(kv.m.get(`agent:key:${A}`), "sealed");
    assert.deepEqual(kv.json(stopKey(A)), { at: NOW });
    assert.deepEqual(kv.json("agent:users"), ["0xb", A], "back on the list, or exec would never see it");
    assert.equal(body.stopping, true); assert.equal(!!body.warning, !!pos && !pos.paper); assert.equal(!!body.managing, !!pos);
  }
});

test("DEACTIVATE with no record: a leftover key goes, nothing is queued", async () => {
  const kv = store({ [`agent:key:${A}`]: "sealed" });
  assert.equal((await handleAgentStop({ kv, address: A })).body.stopping, undefined);
  assert.equal(kv.m.size, 0);
});

test("switching on takes the stop back; a running agent's open trade is never written over", async () => {
  const kv = store({ [`agent:state:${A}`]: { active: true, stopping: 5, current_position: POS }, [stopKey(A)]: { at: NOW - 1 }, "agent:users": [A] });
  await switchOn({ kv, address: A, now: NOW });
  assert.deepEqual(kv.writes, [`-${stopKey(A)}`]);
  const off = store({ [`agent:state:${A}`]: { active: false, off_at: 1, daily_pnl: -4, current_position: null } });
  const s = await switchOn({ kv: off, address: A, now: NOW });
  assert.equal(s.active, true); assert.equal(s.activated_at, NOW); assert.equal(s.daily_pnl, -4, "the day carries on"); assert.deepEqual(off.json("agent:users"), [A]);
  const fresh = await switchOn({ kv: store(), address: A, now: NOW });
  assert.equal(fresh.started_at, NOW); assert.equal(fresh.active, true);
});

test("an agent switching off counts as stopped: carrying on needs the go-live confirmation again", async () => {
  const cfg = { mode: "AUTONOMOUS" };
  const kv = store({ [`agent:state:${A}`]: { active: true }, [`agent:config:${A}`]: cfg });
  assert.deepEqual(await runningConfig(kv, A), cfg);
  await kv.put(stopKey(A), JSON.stringify({ at: NOW }));
  assert.equal(await runningConfig(kv, A), null);
});

test("only an agent off for a day, with nothing left to do, leaves the list", async () => {
  const old = NOW - PRUNE_AFTER_MS, off = { active: false, off_at: old, current_position: null };
  const states = { a: off, b: { ...off, off_at: old + 1 }, c: { ...off, active: true }, d: { ...off, current_position: POS }, e: { ...off, unsaved_trades: [1] }, f: { ...off, backstop_cleanup: [1] }, g: { active: false }, h: off, i: off, j: off };
  const kv = store({ "agent:users": [...Object.keys(states), "house"], "agent:kill:h": "1", "agent:stop:i": { at: 1 }, "agent:entry:j": { cid: 1 }, ...Object.fromEntries(Object.entries(states).map(([k, v]) => [`agent:state:${k}`, v])) });
  assert.deepEqual(await pruneOffAgents(kv, { now: NOW }), { gone: 1 });
  assert.deepEqual(kv.json("agent:users"), ["b", "c", "d", "e", "f", "g", "h", "i", "j", "house"]);
});
