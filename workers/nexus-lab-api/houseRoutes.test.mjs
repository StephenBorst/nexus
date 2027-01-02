// GET /signals/house and /signals/catalyst-house on the DEPLOYED worker (index.js, whole): while the house callers are off a
// visit answers "off" and reads no market; switched on, the dry preview is back. Run: node --test workers/nexus-lab-api/houseRoutes.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// The one thing node can't load is the card renderer's wasm, which nothing here draws with.
registerHooks({ resolve: (s, c, next) => (s.endsWith(".wasm") ? { url: "stub:wasm", shortCircuit: true } : next(s, c)), load: (u, c, next) => (u === "stub:wasm" ? { format: "module", source: "export default {}", shortCircuit: true } : next(u, c)) });
const { default: worker } = await import("./index.js");

const fetched = [];
globalThis.fetch = async (u) => { fetched.push(String(u)); throw new Error("no network in tests"); };
const HOUSE = "0x" + "a1".repeat(20), CATALYST = "0x" + "b2".repeat(20);

/** One GET, with every KV key it read or wrote. */
async function ask(path, vars, store = {}) {
  const read = [], wrote = [];
  const LAB_STORE = { get: async (k) => { read.push(k); return store[k] ?? null; }, put: async (k) => { wrote.push(k); }, list: async () => ({ keys: [], list_complete: true }) };
  fetched.length = 0;
  const res = await worker.fetch(new Request(`https://og.test${path}`), { LAB_STORE, NEXUS_AGENT: LAB_STORE, HOUSE_CALLER_ADDRESS: HOUSE, HOUSE_CATALYST_ADDRESS: CATALYST, ...vars }, { waitUntil() {}, passThroughOnException() {} });
  return { status: res.status, body: await res.json(), read, wrote, fetched: [...fetched] };
}

test("off: both routes say so, keep the last run, and read no board, no market and no record", async () => {
  for (const [path, kind] of [["/signals/house", "house"], ["/signals/catalyst-house", "catalyst-house"]]) {
    const last = { at: "2026-10-11T18:00:00.000Z", line: "no post" };
    const r = await ask(path, {}, { [`house:lastrun:${kind}`]: JSON.stringify(last) });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { skipped: "house caller is off", enabled: false, lastRun: last }, path);
    assert.deepEqual([r.read, r.wrote, r.fetched], [[`house:lastrun:${kind}`], [], []], path);
  }
});

test("switched on: the dry preview runs again, and still writes nothing", async () => {
  const on = { HOUSE_SIGNALS_ENABLED: "true" };
  const house = await ask("/signals/house", on, { "intel:mispriced:v1": JSON.stringify({ asOfMs: Date.now(), markets: [] }) });
  assert.deepEqual([house.body.enabled, house.body.note], [true, "no fade signal right now"]);
  const cat = await ask("/signals/catalyst-house", on, { "intel:catalystboard:v1": JSON.stringify({ catalysts: [] }) });
  assert.deepEqual([cat.body.enabled, cat.body.dryRun, cat.body.candidates], [true, true, []]);
  assert.deepEqual([...house.wrote, ...cat.wrote], []);
});
