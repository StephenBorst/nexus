// GET /intel/flow (routes-flow.mjs). Run: node --test workers/nexus-lab-api/routes-flow.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { composeFlow, handleFlow, FLOW_CACHE_KEY } from "./routes-flow.mjs";

const H = 3_600_000;
const NOW = Date.parse("2026-12-11T14:10:00Z");
const TOP = Date.parse("2026-12-11T14:00:00Z");
const kv = (init = {}, failing = new Set()) => {
  const m = new Map(Object.entries(init));
  const gets = [];
  return { m, gets, get: async (k) => { gets.push(k); if (failing.has(k)) throw new Error("kv down"); return m.get(k) ?? null; }, put: async (k, v) => { m.set(k, v); } };
};
const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
const dispatch = (b) => async (p) => (p in b ? ok(b[p]) : new Response("x", { status: 503 }));
const hist = (dir) => JSON.stringify(Array.from({ length: 6 }, (_, i) => ({ t: TOP - (5 - i) * H, price: 100 + dir * i, oi: 1000 + dir * 10 * i, funding: 0 })));
const TABLE = { rows: [{ coin: "BTC", funding8hPct: 0.01, reads: [] }, { coin: "ETH", funding8hPct: -0.01, reads: [] }, { coin: "TAO", funding8hPct: 0.01, reads: [] }, { coin: "ZEC", funding8hPct: 0.01, reads: [] }], unread: [] };
const REGIME = { trend: { state: "UP" }, vol: { state: "NORMAL" }, macro: { state: "CLEAR" } };

test("reads the table, the regime and each table coin's oi:hist; a failed get = that coin unread", async () => {
  const agent = kv({ "oi:hist:PERP_BTC_USDC": hist(1), "oi:hist:PERP_ETH_USDC": hist(-1) }, new Set(["oi:hist:PERP_ZEC_USDC"]));
  const f = await composeFlow({ NEXUS_AGENT: agent, LAB_STORE: kv() }, { dispatch: dispatch({ "/intel/table": TABLE, "/intel/regime": REGIME }), now: NOW });
  assert.deepEqual(f.points.map((p) => [p.coin, p.quadrant]), [["BTC", "NEW_LONGS"], ["ETH", "LONG_LIQUIDATION"]]);
  assert.deepEqual(f.unreadCoins, [{ coin: "ZEC", what: "Open interest", why: "OI history unread" }]);
  assert.deepEqual(f.notRecorded.coins, ["TAO"]);
  assert.deepEqual(f.unread, []);
  assert.equal(agent.gets.filter((k) => k === "oi:hist:PERP_ZEC_USDC").length, 2, "a failed get is retried once (readSeriesStrict)");
  assert.ok(agent.gets.every((k) => k.startsWith("oi:hist:")), "reads oi:hist only; writes nothing there");
});

test("no table = nothing drawn, named, and never cached; a good map is cached 60 s", async () => {
  const env = { NEXUS_AGENT: kv(), LAB_STORE: kv() };
  const req = new Request("https://og.nexustradinglabs.com/intel/flow");
  const res = await handleFlow(["intel", "flow"], req, env, { dispatch: dispatch({}), now: NOW });
  const b = await res.json();
  assert.deepEqual(b.points, []);
  assert.ok(b.unread.includes("markets"));
  assert.ok(!env.LAB_STORE.m.has(FLOW_CACHE_KEY));

  const env2 = { NEXUS_AGENT: kv({ "oi:hist:PERP_BTC_USDC": hist(1) }), LAB_STORE: kv() };
  await handleFlow(["intel", "flow"], req, env2, { dispatch: dispatch({ "/intel/table": TABLE, "/intel/regime": REGIME }), now: NOW });
  assert.ok(env2.LAB_STORE.m.has(FLOW_CACHE_KEY));
  assert.equal(await handleFlow(["intel", "table"], req, env2, {}), null, "other paths are not ours");
  assert.equal(await handleFlow(["intel", "flow"], new Request(req.url, { method: "POST" }), env2, {}), null);
});

test("the served map stamps every point and trail point, and names the reads holding a paper trade", async () => {
  const table = { rows: [{ coin: "BTC", funding8hPct: 0.01, reads: [{ axis: "btc_lead_lag", side: "LONG" }] }, { coin: "ETH", funding8hPct: -0.01, reads: [] }], unread: [] };
  const env = { NEXUS_AGENT: kv({ "oi:hist:PERP_BTC_USDC": hist(1), "oi:hist:PERP_ETH_USDC": hist(-1) }), LAB_STORE: kv() };
  const f = await composeFlow(env, { dispatch: dispatch({ "/intel/table": table, "/intel/regime": REGIME }), now: NOW });
  const btc = f.points.find((p) => p.coin === "BTC");
  assert.equal(btc.at, TOP);
  // six hourly rows: the 4h change exists at TOP and TOP - 1h only, so the hours 2 and 3 back are skipped and the stamp shows it
  assert.deepEqual(btc.trail.map((p) => p.at), [TOP - H]);
  assert.deepEqual(btc.paperReads, [{ axis: "btc_lead_lag", side: "LONG" }]);
  assert.equal(btc.paper, 1);
  assert.deepEqual(f.points.find((p) => p.coin === "ETH").paperReads, []);
  const un = await composeFlow(env, { dispatch: dispatch({ "/intel/table": { rows: [{ coin: "BTC", funding8hPct: 0.01, reads: null }], unread: ["reads"] }, "/intel/regime": REGIME }), now: NOW });
  assert.equal(un.points[0].paperReads, null);
});
