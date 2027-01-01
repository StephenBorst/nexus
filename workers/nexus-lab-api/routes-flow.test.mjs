// GET /intel/flow (routes-flow.mjs). Run: node --test workers/nexus-lab-api/routes-flow.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { composeFlow, handleFlow, flowCacheKey, FLOW_CACHE_KEY } from "./routes-flow.mjs";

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
  assert.ok(agent.gets.every((k) => /^(oi|okxoi):hist:/.test(k)), "reads the two recorded open-interest series only; writes nothing there");
  assert.ok(!agent.gets.includes("okxoi:hist:TAO"), "never asks for a coin OKX isn't recorded for");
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

// ── ?window= and ?replay=: one cache slot each, the default slot untouched (borst 2026-12-20) ──────────────────────────
const longHist = (dir, n = 60, skipK = []) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ t: TOP - (n - 1 - i) * H, price: 100 + dir * 0.05 * i, oi: 1000 + dir * 2 * i, funding: 0 })).filter((_, i) => !skipK.includes(n - 1 - i)));
const BASE = "https://og.nexustradinglabs.com/intel/flow";
const serve = async (env, qs = "") => (await handleFlow(["intel", "flow"], new Request(BASE + qs), env, { dispatch: dispatch({ "/intel/table": TABLE, "/intel/regime": REGIME }), now: NOW })).json();
const mkEnv = (extra = {}) => ({ NEXUS_AGENT: kv({ "oi:hist:PERP_BTC_USDC": longHist(1), "oi:hist:PERP_ETH_USDC": longHist(-1), ...extra }), LAB_STORE: kv() });

test("cache keys: one slot per (window, replay); the default is still intel:flow:v1; junk can't mint a slot", () => {
  assert.equal(FLOW_CACHE_KEY, "intel:flow:v1");
  assert.equal(flowCacheKey(), FLOW_CACHE_KEY);
  assert.equal(flowCacheKey("4h", false), FLOW_CACHE_KEY);
  assert.equal(flowCacheKey("1h", false), "intel:flow:v1:1h");
  assert.equal(flowCacheKey("24h", false), "intel:flow:v1:24h");
  assert.equal(flowCacheKey("4h", true), "intel:flow:v1:4h:replay");
  assert.equal(flowCacheKey("1h", true), "intel:flow:v1:1h:replay");
  assert.equal(flowCacheKey("24h", true), "intel:flow:v1:24h:replay");
  assert.equal(new Set(["1h", "4h", "24h"].flatMap((w) => [false, true].map((r) => flowCacheKey(w, r)))).size, 6, "six distinct slots, no collision");
  for (const [w, r] of [["evil", "yes"], ["1h;drop", 1], ["__proto__", "true"], [undefined, "1"]]) assert.equal(flowCacheKey(w, r), FLOW_CACHE_KEY, `${w} ${r}`);
});

test("?window= serves that window from its own slot; the default slot never holds another window's map", async () => {
  const env = mkEnv();
  const d = await serve(env);
  const h1 = await serve(env, "?window=1h");
  const h24 = await serve(env, "?window=24h");
  assert.ok(!("window" in d) && !("replay" in d), "no params = the 4h payload, no new keys");
  assert.equal(d.head, "4h price vs. OI");
  assert.equal(d.axes.x, "Price, 4h");
  assert.equal(h1.window, "1h");
  assert.equal(h1.axes.x, "Price, 1h");
  assert.equal(h24.window, "24h");
  assert.equal(h24.axes.xCap, "1.5%");
  assert.deepEqual([...env.LAB_STORE.m.keys()].sort(), ["intel:flow:v1", "intel:flow:v1:1h", "intel:flow:v1:24h"]);
  assert.ok(!("window" in JSON.parse(env.LAB_STORE.m.get(FLOW_CACHE_KEY))), "the default slot still holds the 4h map");
  assert.equal((await serve(env)).head, d.head, "and still serves it");
});

test("invalid params fall back to the default map and the default slot; no query string fans out the cache", async () => {
  const env = mkEnv();
  const want = JSON.stringify(await serve(mkEnv()));
  for (const qs of ["?window=5h", "?window=1H%3Bdrop", "?window=__proto__", "?window=constructor", "?replay=yes", "?replay=0", "?replay=false", "?window=4h&replay=false", "?window=1h,24h", "?x=1&y=2", "?window=&replay=", "?window=4h&window=1h", "?window=%00", "?replay=2&window=96h"]) {
    assert.equal(JSON.stringify(await serve(env, qs)), want, qs);
  }
  assert.deepEqual([...env.LAB_STORE.m.keys()], [FLOW_CACHE_KEY], "fourteen junk queries, one slot");
  // however many requests ask, only the six real slots can exist
  const env2 = mkEnv();
  for (const w of ["", "1h", "4h", "24h", "nope"]) for (const r of ["", "1", "true", "0", "yes"]) await serve(env2, `?window=${w}&replay=${r}`);
  assert.equal(env2.LAB_STORE.m.size, 6);
});

test("?replay=1: up to 24 hourly positions per coin with real stamps, a skipped hour absent, in its own slot", async () => {
  const env = mkEnv({ "oi:hist:PERP_ETH_USDC": longHist(-1, 60, [10]) }); // ETH has no row 10 hours back
  const r4 = await serve(env, "?replay=1");
  assert.equal(r4.replay, true);
  assert.ok(!("window" in r4));
  const btc = r4.points.find((p) => p.coin === "BTC");
  assert.deepEqual(btc.replay.map((r) => r.at), Array.from({ length: 24 }, (_, i) => TOP - (23 - i) * H));
  assert.equal(btc.replay.at(-1).at, btc.at);
  assert.equal(btc.replay.at(-1).at, TOP);
  const eth = r4.points.find((p) => p.coin === "ETH").replay.map((r) => r.at);
  assert.equal(eth.length, 22, "a 4h change needs the row 4h back: the ones ending 10h and 6h ago can't be measured");
  assert.ok(!eth.includes(TOP - 10 * H) && !eth.includes(TOP - 6 * H), "no timestamp is made up for a missing hour");
  const r24 = await serve(env, "?window=24h&replay=true");
  assert.equal(r24.window, "24h");
  assert.equal(r24.replay, true);
  assert.equal(r24.points.find((p) => p.coin === "BTC").replay.length, 24);
  assert.deepEqual([...env.LAB_STORE.m.keys()].sort(), ["intel:flow:v1:24h:replay", "intel:flow:v1:4h:replay"], "replay never touches intel:flow:v1");
  const plain = await serve(env);
  assert.ok(plain.points.every((p) => !("replay" in p)), "the plain map has no replay series");
});

test("the first visitor after a quiet hour waits for the table's whole build, never an empty map (8.9 s on 2026-12-31)", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const slow = async (p) => { if (p !== "/intel/table") return ok(REGIME); await new Promise((r) => setTimeout(r, 9_000)); return ok(TABLE); };
  const got = composeFlow({ NEXUS_AGENT: kv({ "oi:hist:PERP_BTC_USDC": hist(1) }), LAB_STORE: kv() }, { dispatch: slow, now: NOW });
  for (let i = 0; i < 20; i++) { await new Promise((r) => setImmediate(r)); t.mock.timers.tick(1_000); }
  const f = await got;
  assert.deepEqual(f.unread, []);
  assert.equal(f.total, TABLE.rows.length);
});

test("OKX's open interest beside ours: its own coins, its own reading, and a failed read never hides the coin or reads as 0", async () => {
  const agent = kv({ "oi:hist:PERP_BTC_USDC": hist(1), "oi:hist:PERP_ETH_USDC": hist(-1), "oi:hist:PERP_TAO_USDC": hist(1), "oi:hist:PERP_ZEC_USDC": hist(1),
    "okxoi:hist:BTC": JSON.stringify([{ t: TOP - 5 * H, coin: 30000, usd: 1 }, { t: TOP - H, coin: 30300, usd: 9 }]) }, new Set(["okxoi:hist:ETH"]));
  const f = await composeFlow({ NEXUS_AGENT: agent, LAB_STORE: kv() }, { dispatch: dispatch({ "/intel/table": TABLE, "/intel/regime": REGIME }), now: NOW });
  assert.deepEqual(Object.fromEntries(f.points.map((p) => [p.coin, p.okx])), {
    BTC: "Open interest on OKX +1.00% · both in coins",
    ETH: "Open interest on OKX: unread",
    TAO: "Open interest on OKX: not recorded",
    ZEC: "Open interest on OKX: no recent reading",
  });
  assert.equal(agent.m.size, 5, "nothing is written to the recorded series");
});
