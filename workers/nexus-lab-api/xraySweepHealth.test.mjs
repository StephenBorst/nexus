// Run: node --test workers/nexus-lab-api/xraySweepHealth.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sweepOk, nextFailing, sweepItems, SWEEP_LAST_KEY, DOWN_STREAK, WALLET_ALERT_RUNS } from "./xraySweepHealth.mjs";
import { sweepTrackedXray, snapshotXray, xrayAggregate, readXrayHist } from "./routes-smart.mjs";
import { JOBS, alertJobs } from "./jobBeats.mjs";
import { jobAlerts, alertsFor } from "../../app/lib/opsDigest.mjs";

const addr = (n) => "0x" + n.toString(16).padStart(40, "0");
const kv = (seed = {}) => {
  const m = new Map(Object.entries(seed));
  return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); },
    list: async ({ prefix = "" } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) };
};
const full = { markets: 3, totalRealized: 100, totalUnrealized: 0, totalWins: 2, totalLosses: 1, totalOpen: 0, brokersFailed: [] };
const T0 = 1_790_000_000_000, HALF_DAY = 12 * 3600e3;
const envWith = (n) => ({ LAB_STORE: kv({ "sm:wl:0xowner": JSON.stringify(Array.from({ length: n }, (_, i) => addr(i + 1))) }) });
const sweep = (env, aggregate, at = T0, more = {}) => sweepTrackedXray(env, { aggregate, warm: async () => ({ traders: [] }), hlNow: () => at, sleep: async () => {}, ...more });
const down = () => { throw new Error("ord-dash 503"); };

test("the real aggregate with the indexer fully down is a failed read, never a wallet with no record", async () => {
  const env = envWith(1);
  const dead = () => xrayAggregate(addr(1), { dash: async () => down() });
  assert.equal((await dead()).markets, 0, "the shape that used to slip past the partial check");
  const s = await snapshotXray(env, addr(1), null, { aggregate: dead });
  assert.deepEqual([s.partial, s.down, s.why], [true, true, "no Orderly venue answered"]);
  assert.equal((await readXrayHist(env, addr(1))).length, 0);
  // A wallet every venue answered for with no rows is simply not an Orderly trader: not a failure.
  const none = await snapshotXray(env, addr(1), null, { aggregate: () => xrayAggregate(addr(1), { dash: async () => ({ data: { rows: [] } }) }) });
  assert.ok(!none.partial && !none.failed);
});

test("an indexer outage ends the Orderly half after a few wallets, is recorded, and isn't a good sweep", async () => {
  const env = envWith(40);
  let reads = 0;
  const r = await sweep(env, (a) => { reads++; return xrayAggregate(a, { dash: async () => down() }); });
  assert.equal(reads, DOWN_STREAK, "stops asking a dead indexer, no second try per wallet");
  assert.deepEqual([r.aborted, r.partial, sweepOk(r)], [true, DOWN_STREAK, false]);
  assert.equal(JSON.parse(env.LAB_STORE.m.get(SWEEP_LAST_KEY)).aborted, true);
});

test("a thrown read or a failed save is counted, not swallowed", async () => {
  const env = envWith(3);
  const r = await sweep(env, async (a) => { if (a === addr(2)) throw new Error("boom"); return full; });
  assert.deepEqual([r.snapped, r.failed, sweepOk(r)], [2, 1, true]);
  assert.deepEqual(r.failing.map((f) => [f.wallet, f.venue, f.runs]), [[addr(2), "orderly", 1]]);
  const bad = envWith(2), put = bad.LAB_STORE.put;
  bad.LAB_STORE.put = async (k, v) => { if (k.startsWith("xray:hist:")) throw new Error("kv down"); return put(k, v); };
  const r2 = await sweep(bad, async () => full);
  assert.deepEqual([r2.snapped, r2.failed, sweepOk(r2)], [0, 2, false]);
});

test("a second sweep the same day stores nothing and is still a good sweep", async () => {
  const env = envWith(3);
  const real = Date.now;
  try {
    Date.now = () => T0; await sweep(env, async () => full, T0);
    Date.now = () => T0 + HALF_DAY; const r = await sweep(env, async () => full, T0 + HALF_DAY);
    assert.deepEqual([r.snapped, r.failing.length, sweepOk(r)], [0, 0, true], "fresh rows are not failures");
  } finally { Date.now = real; }
});

test("sweepOk: most wallets on each venue, and no wallets at all is not a good sweep", () => {
  const ok = { watched: 40, partial: 20, failed: 0, hl: { watched: 0, partial: 0 } };
  assert.equal(sweepOk(ok), true);
  assert.equal(sweepOk({ ...ok, failed: 1 }), false);
  assert.equal(sweepOk({ ...ok, partial: 0, hl: { watched: 16, partial: 9 } }), false, "Hyperliquid down alone counts");
  assert.equal(sweepOk({ ...ok, partial: 0, hl: { watched: 16, partial: 0, gap: 16 } }), true, "outrunning HL's window is not a failed read");
  assert.equal(sweepOk({ ...ok, watched: 0, partial: 0 }), false);
  assert.equal(sweepOk(null), false);
});

test("failures in a row: a good read clears a wallet, an aborted sweep keeps the ones it never reached", () => {
  const f = (n, runs) => ({ wallet: addr(n), venue: "orderly", why: "x", runs, since: 1 });
  const k = (...ns) => new Set(ns.map((n) => `orderly:${addr(n)}`));
  const out = nextFailing([f(1, 2), f(2, 3), f(3, 1), f(4, 5)], [{ wallet: addr(1), venue: "orderly", why: "y" }], { reached: k(1, 2), listed: k(1, 2, 3), now: 9 });
  assert.deepEqual(out.map((x) => [x.wallet, x.runs, x.since, x.why]), [[addr(1), 3, 1, "y"], [addr(3), 1, 1, "x"]], "2 read, 4 is no longer watched");
  assert.equal(nextFailing("junk", [{ wallet: addr(1), venue: "hl", why: "y" }], { reached: new Set(), listed: new Set(), now: 9 })[0].runs, 1);
});

test("one wallet stuck while the rest read: named after 4 sweeps, alerted once; a broken sweep names none", async () => {
  const env = envWith(6);
  const agg = async (a) => (a === addr(3) ? { ...full, brokersFailed: ["aden"] } : full);
  let r;
  for (let i = 0; i < WALLET_ALERT_RUNS; i++) {
    if (i) assert.deepEqual(sweepItems(r), [], `quiet after ${i}`);
    r = await sweep(env, agg, T0 + i * HALF_DAY);
  }
  const items = sweepItems(JSON.parse(env.LAB_STORE.m.get(SWEEP_LAST_KEY)));
  assert.equal(items.length, 1);
  assert.match(items[0].text, /^The wallet sweep hasn't read 0x0000…0003 on Orderly for 4 sweeps in a row \(unread: aden\), so its Tracked Record has a hole since 2026-\d\d-\d\d\./);
  const facts = (pending) => ({ asOf: 1, stages: {}, reads: [], paper: [], pending });
  assert.equal(alertsFor({ stages: {}, pending: [] }, facts(items)).length, 1);
  assert.equal(alertsFor({ stages: {}, pending: items.map((i) => i.key) }, facts(items)).length, 0, "said once");
  assert.deepEqual(sweepItems({ ...r, aborted: true }), []);
  assert.deepEqual(sweepItems(null), []);
  const many = { ...r, watched: 40, partial: 9, failing: Array.from({ length: 9 }, (_, i) => ({ wallet: addr(i), venue: "hl", why: "x", runs: 9, since: T0 })) };
  assert.equal(sweepItems(many).length, 6, "5 named + one line for the rest");
});

test("the heartbeat: stamped only after a good sweep; one bad run is forgiven, two in a row alert, then all clear", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /const r = await sweepTrackedXray\(env\);[\s\S]{0,600}if \(sweepOk\(r\)\) await stampJob\(env, "xraysweep"\)/);
  assert.match(readFileSync(new URL("./opsDigest.mjs", import.meta.url), "utf8"), /sweepItems\(await readJson\(env\.LAB_STORE, SWEEP_LAST_KEY\)\)/);
  assert.ok(JOBS.find((j) => j.id === "xraysweep").alert);
  const at = (h) => alertJobs({ xraysweep: T0 - h * 3600e3 }, T0);
  assert.equal(at(24.5).find((j) => j.id === "xraysweep").late, false);
  const late = jobAlerts([], at(27));
  assert.equal(late.length, 1);
  assert.match(late[0].text, /^The wallet sweep hasn't finished a run in 27h\. It counts a run only when it read most/);
  assert.match(jobAlerts(["xraysweep"], at(1))[0].text, /wallet sweep is running again/);
});
