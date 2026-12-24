// The house paper setup job (housePaperSetup.mjs): fake KV, no network. Creates each run once, keeps the user list,
// never rewrites a config or a state, and does nothing with the switch off. Plus the two guards: the agent routes refuse
// every change to a house run, exec refuses any non-paper entry for one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ensureHousePaper } from "./housePaperSetup.mjs";
import { isStopped } from "../../app/lib/readPipeline.mjs";
import { HOUSE_PAPER_IDS, HOUSE_PAPER_WIDE_IDS, YARDSTICK_IDS, housePaperConfig, housePaperWideConfig, yardstickConfig } from "../../app/lib/housePaper.mjs";

function fakeKV(init = {}) {
  const m = new Map(Object.entries(init));
  const puts = [];
  return { m, puts, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { puts.push(k); m.set(k, v); } };
}
// every run the job sets up: the house contract's runs (a stopped read has none) + the wide stop's (exit-wide-stop-prereg.md)
const RUNNING = Object.entries(HOUSE_PAPER_IDS).filter(([read]) => !isStopped(read));
const N = RUNNING.length + Object.keys(HOUSE_PAPER_WIDE_IDS).length + Object.keys(YARDSTICK_IDS).length;
const ALL_IDS = [...Object.values(HOUSE_PAPER_IDS), ...Object.values(HOUSE_PAPER_WIDE_IDS), ...Object.values(YARDSTICK_IDS)];

test("off unless HOUSE_PAPER_RUNS = true: writes nothing", async () => {
  const kv = fakeKV();
  assert.equal((await ensureHousePaper({ NEXUS_AGENT: kv })).off, true);
  assert.equal(kv.puts.length, 0);
});

test("first run: every house run gets its config, a fresh record and a place on agent:users; others keep theirs", async () => {
  const kv = fakeKV({ "agent:users": JSON.stringify(["0xabc"]) });
  const now = Date.UTC(2026, 10, 20, 12);
  const r = await ensureHousePaper({ NEXUS_AGENT: kv, HOUSE_PAPER_RUNS: "true" }, { now });
  assert.equal(r.created.length, N);
  assert.deepEqual(r.issues, []);
  for (const [read, id] of RUNNING) {
    assert.deepEqual(JSON.parse(kv.m.get(`agent:config:${id}`)), housePaperConfig(read));
    const st = JSON.parse(kv.m.get(`agent:state:${id}`));
    assert.equal(st.started_at, now);
    assert.equal(st.active, true);
    assert.equal(st.current_position, null);
  }
  const users = JSON.parse(kv.m.get("agent:users"));
  assert.equal(users[0], "0xabc", "an existing user is kept");
  assert.equal(users.length, N + 1);
  // only house keys and the user list are written
  for (const k of kv.puts) assert.ok(k === "agent:users" || ALL_IDS.some((id) => k.endsWith(id)), k);
  for (const [read, id] of Object.entries(HOUSE_PAPER_WIDE_IDS)) {
    assert.deepEqual(JSON.parse(kv.m.get(`agent:config:${id}`)), housePaperWideConfig(read));
    assert.equal(JSON.parse(kv.m.get(`agent:state:${id}`)).started_at, now);
  }
  for (const [name, id] of Object.entries(YARDSTICK_IDS)) {
    assert.deepEqual(JSON.parse(kv.m.get(`agent:config:${id}`)), yardstickConfig(name));
    assert.equal(JSON.parse(kv.m.get(`agent:state:${id}`)).started_at, now);
  }
});

test("later runs: nothing written; a changed config is reported, never rewritten; an existing record is never reset", async () => {
  const kv = fakeKV({ "agent:users": "[]" });
  const env = { NEXUS_AGENT: kv, HOUSE_PAPER_RUNS: "true" };
  await ensureHousePaper(env, { now: 1 });
  const before = kv.puts.length;
  const again = await ensureHousePaper(env, { now: 2 });
  assert.equal(kv.puts.length, before, "a second run writes nothing");
  assert.deepEqual(again.created, []);
  const id = HOUSE_PAPER_IDS.btc_lead_lag;
  kv.m.set(`agent:config:${id}`, JSON.stringify({ ...housePaperConfig("btc_lead_lag"), leverage: 10 }));
  const r = await ensureHousePaper(env, { now: 3 });
  assert.match(r.issues.join(), /btc_lead_lag: stored config differs/);
  assert.equal(JSON.parse(kv.m.get(`agent:config:${id}`)).leverage, 10, "never rewritten");
  // a config gone but its record still there: the config comes back, the record is kept
  const id2 = HOUSE_PAPER_IDS.spot_absorb;
  kv.m.delete(`agent:config:${id2}`);
  await ensureHousePaper(env, { now: 4 });
  assert.equal(JSON.parse(kv.m.get(`agent:state:${id2}`)).started_at, 1);
});

test("a read the owner stops comes off the run list once flat, its record untouched; one holding a trade waits for exec", async () => {
  const kv = fakeKV({ "agent:users": JSON.stringify(["0xabc"]) });
  const env = { NEXUS_AGENT: kv, HOUSE_PAPER_RUNS: "true" };
  await ensureHousePaper(env, { now: 1, stopped: () => false }); // both runs live, as before the switch
  const flat = HOUSE_PAPER_IDS.xs_regime_momo, busy = HOUSE_PAPER_IDS.spot_absorb, wide = HOUSE_PAPER_WIDE_IDS.spot_absorb;
  const record = (id, p) => kv.m.set(`agent:state:${id}`, JSON.stringify({ started_at: 1, current_position: p, paper_trades: [{ reason: "TP" }], paper_agg: { trades: 1 } }));
  record(flat, null); record(busy, { symbol: "PERP_SOL_USDC", paper: true }); record(wide, null);
  const kept = new Map([...kv.m].filter(([k]) => k !== "agent:users")), users = () => JSON.parse(kv.m.get("agent:users"));
  const stopped = (r) => r === "xs_regime_momo" || r === "spot_absorb", before = users().length;

  const r = await ensureHousePaper(env, { now: 2, stopped });
  assert.deepEqual([r.removed.sort(), r.issues, r.created], [[flat, wide].sort(), [], []]);
  assert.equal(users().length, before - 2);
  assert.ok(users().includes(busy) && users().includes("0xabc") && !users().includes(flat));
  assert.deepEqual(new Map([...kv.m].filter(([k]) => k !== "agent:users")), kept, "config, state and trades are not touched");
  const puts = kv.puts.length;
  assert.deepEqual((await ensureHousePaper(env, { now: 3, stopped })).removed, []);
  assert.equal(kv.puts.length, puts, "never put back, and nothing to write");

  // its state can't be read: it stays listed, said; once exec has closed the trade it goes
  const get = kv.get; kv.get = async (k) => { if (k === `agent:state:${busy}`) throw new Error("kv down"); return get(k); };
  assert.match((await ensureHousePaper(env, { now: 4, stopped })).issues.join(), /spot_absorb: stopped, but its record is unread/);
  assert.ok(users().includes(busy));
  kv.get = get; record(busy, null);
  assert.deepEqual((await ensureHousePaper(env, { now: 5, stopped })).removed, [busy]);
});

test("the agent routes refuse every change to a house run, before any owner check; exec refuses a non-paper entry", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const at = src.indexOf('if (parts[0] === "agent" && parts[1]) {');
  const guard = src.indexOf("isHousePaper(address) && request.method !== \"GET\"", at);
  assert.ok(guard > at && guard < src.indexOf("const requireOwner = async (body)", at), "the guard runs before any agent route");
  assert.match(src.slice(guard, guard + 400), /house_paper_readonly[\s\S]*403/);
  const toml = readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /^HOUSE_PAPER_RUNS = "true"$/m);
  const ex = readFileSync(new URL("../nexus-agent-exec/index.js", import.meta.url), "utf8");
  const ep = ex.slice(ex.indexOf("async function enterPosition("));
  assert.match(ep.slice(0, 1200), /if \(isHousePaper\(address\) && !paper\) \{ console\.error\([^\n]*\); return; \}/);
});
