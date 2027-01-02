// The house caller for a read switched live (readHouseCaller.mjs): posts nothing until then, from its own wallet only. No read
// is wired (borst 2027-01-01); the rules are tested on a made-up wiring (WIRED).
// Run: node --test workers/nexus-lab-api/readHouseCaller.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateReadHouseCalls, runReadHouseCallers, handleReadHouse, readHouseAddress, readHouseRunDue, READ_HOUSE_RUN_MINUTES } from "./readHouseCaller.mjs";
import { houseProof } from "./callDedupe.mjs";

const KEY = "axisbt:test";
const WALLET = "0x65eca27cb89fd50063300c9be32b6107c912c0c8";
const HOUSE1 = "0x76a22635ecd0e86c555ccd2202d250d82f3bb17b";
const NOW = Date.UTC(2026, 11, 30, 5, 8);
const EV = Date.UTC(2026, 11, 30, 5);
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return { m, async get(k) { return m.has(k) ? m.get(k) : null; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); },
    async list({ prefix }) { return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }; } };
}
const BOARD = { asOf: "2026-12-30T04:53:00Z", pipeline: { reads: [{ axis: "btc_lead_lag", live: true, numbers: {} }] } };
const WIRED = { reads: { btc_lead_lag: "BTC impulse, lagging alt follows" }, sold: ["btc_lead_lag"] };
const LIVE = { live: (axis) => axis === "btc_lead_lag" };
const envWith = ({ address = WALLET, board = BOARD } = {}) => ({
  HOUSE_READ_CALLER_ADDRESS: address, LAB_STORE: kv(board ? { [KEY]: board } : {}), NEXUS_AGENT: kv({}),
});
const deps = (o = {}) => ({ scorecardKey: KEY, ...WIRED, now: () => NOW, lock: (_e, _k, fn) => fn(),
  read: async () => [{ symbol: "ETH", side: "LONG", event_at: new Date(EV).toISOString(), reason: "x" }],
  readMark: async () => ({ px: 2500, at: NOW, src: "orderly-mark" }), readAtr: async () => 0.02, ...o });

test("today: no read is wired, so a run does nothing and the status route lists none, live switch or not", async () => {
  const env = envWith();
  const { reads: _r, sold: _s, ...bare } = deps(LIVE);
  assert.deepEqual(await generateReadHouseCalls(env, "btc_lead_lag", bare), { skipped: "not_a_house_read" });
  assert.deepEqual(await runReadHouseCallers(env, { scorecardKey: KEY }), {});
  const b = await (await handleReadHouse(["signals", "read-house"], new Request("https://og.test/signals/read-house"), env, { scorecardKey: KEY, ...LIVE })).json();
  assert.deepEqual([b.enabled, b.reads], [false, {}]);
  assert.deepEqual([...env.LAB_STORE.m.keys()], [KEY], "nothing written");
});

test("the cron starts no run while nothing is wired; wiring a read brings its four minutes back", () => {
  const due = (reads) => Array.from({ length: 60 }, (_, m) => m).filter((m) => readHouseRunDue(m, reads));
  assert.deepEqual(due(), []);
  assert.deepEqual(due(WIRED.reads), [...READ_HOUSE_RUN_MINUTES]);
  assert.match(readFileSync(new URL("./index.js", import.meta.url), "utf8"), /if \(readHouseRunDue\(minute\)\) \{/, "the worker asks it");
});

test("wired, not switched live: nothing read, nothing posted, dry run included", async () => {
  let ran = 0;
  for (const dryRun of [false, true]) {
    const env = envWith();
    const r = await generateReadHouseCalls(env, "btc_lead_lag", deps({ dryRun, read: async () => { ran++; return []; } }));
    assert.equal(r.skipped, "not_live");
    assert.ok(![...env.LAB_STORE.m.keys()].some((k) => k.startsWith("lab:")));
  }
  assert.equal(ran, 0);
});

test("no address = off; an unread board = off, live or not", async () => {
  assert.equal((await generateReadHouseCalls(envWith({ address: "" }), "btc_lead_lag", deps(LIVE))).skipped, "HOUSE_READ_CALLER_ADDRESS not set");
  assert.equal((await generateReadHouseCalls(envWith({ board: null }), "btc_lead_lag", deps(LIVE))).skipped, "board_unread");
});

test("live: the event posts once as a public call under the new house wallet, never house-1's", async () => {
  const env = envWith();
  const r = await generateReadHouseCalls(env, "btc_lead_lag", deps(LIVE));
  assert.equal(r.house, WALLET);
  assert.equal(r.posted.length, 1);
  assert.deepEqual({ ...r.posted[0], id: undefined }, { id: undefined, symbol: "ETH", direction: "LONG", entry: 2500, tp: 2590, sl: 2440 });
  const rec = JSON.parse(env.LAB_STORE.m.get(`lab:${WALLET}`));
  assert.equal(rec.theses.length, 1);
  assert.equal(rec.theses[0].timeStopH, 168);
  assert.ok(!env.LAB_STORE.m.has(`lab:${HOUSE1}`), "house-1's wallet is untouched");
  const again = await generateReadHouseCalls(env, "btc_lead_lag", deps(LIVE));
  assert.deepEqual(again.posted, []);
  assert.equal(JSON.parse(env.LAB_STORE.m.get(`lab:${WALLET}`)).theses.length, 1, "one call per event");
  assert.deepEqual(houseProof(rec.theses[0].id, env), { owner: WALLET, evidence: "house id (houseread-…) minted by HOUSE_READ_CALLER_ADDRESS" });
});

test("live, dry run: previews the call, writes nothing; the cron logs only what ran", async () => {
  const env = envWith();
  const r = await generateReadHouseCalls(env, "btc_lead_lag", deps({ dryRun: true, ...LIVE }));
  assert.equal(r.dryRun, true); assert.equal(r.candidates.length, 1);
  assert.ok(!env.LAB_STORE.m.has(`lab:${WALLET}`));
  const off = envWith();
  const out = await runReadHouseCallers(off, { scorecardKey: KEY, reads: WIRED.reads });
  assert.equal(out.btc_lead_lag.skipped, "not_sold", "wired alone isn't enough: it must be on the sold list too");
  assert.ok(!off.LAB_STORE.m.has("house:lastrun:read-btc_lead_lag"));
});

test("status route: says off and why, never the read's signals", async () => {
  const res = await handleReadHouse(["signals", "read-house"], new Request("https://og.test/signals/read-house"), envWith(), { scorecardKey: KEY, ...WIRED });
  const b = await res.json();
  assert.equal(b.wallet, WALLET); assert.equal(b.enabled, false);
  assert.equal(b.reads.btc_lead_lag.live, false); assert.match(b.reads.btc_lead_lag.line, /not switched live/);
  assert.ok(!JSON.stringify(b).includes("signals\""));
});

test("config: the new house wallet is set and is not house-1's, and it's left out of the people/engine counts", () => {
  const toml = readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /^HOUSE_READ_CALLER_ADDRESS = "0x65eca27cb89fd50063300c9be32b6107c912c0c8"$/m);
  assert.equal(readHouseAddress({ HOUSE_READ_CALLER_ADDRESS: WALLET.toUpperCase().replace("0X", "0x") }), WALLET);
  assert.equal(toml.toLowerCase().split(HOUSE1).length - 1, 1, "house-1's wallet stands in one place: the engine list (2026-12-26)");
  const engines = toml.match(/^ENGINE_CALLER_ADDRESSES = "(.*)"$/m)[1].toLowerCase();
  assert.ok(!engines.includes(WALLET)); assert.ok(engines.includes(HOUSE1));
  for (const f of ["routes-pulse.mjs", "weeklyScorecard.mjs"]) {
    assert.match(readFileSync(new URL(`./${f}`, import.meta.url), "utf8"), /exclude: \[[^\]]*env\.HOUSE_READ_CALLER_ADDRESS\]/, f);
  }
  for (const m of READ_HOUSE_RUN_MINUTES) assert.ok(![41, 47, 49, 53].includes(m), `minute ${m} clashes with an hourly job`);
});
