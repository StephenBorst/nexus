// routes-coinreads.mjs — /intel/persistence/:coin + /intel/beta/:coin, moved unchanged out of index.js (2026-12-06).
// Pins their answers: the cached copy when present, else the rule on oi:hist cached 30 min; BTC beta = self; pass-through.
// Run: node --test workers/nexus-lab-api/routes-coinreads.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { handleCoinReads } from "./routes-coinreads.mjs";
import { deriveSetupMomentum, computeBeta } from "./logic.mjs";

const kv = (init = {}) => { const m = new Map(Object.entries(init)); const puts = []; return { m, puts, get: async (k) => m.get(k) ?? null, put: async (k, v, o) => { puts.push([k, o]); m.set(k, v); } }; };
const series = (n, f) => Array.from({ length: n }, (_, i) => ({ t: 1.7e12 + i * 3600e3, price: 100 + f(i), oi: 1e6 + i * 100, funding: 0.0001 * (i % 5) }));
const go = async (env, path) => { const parts = path.split("/").filter(Boolean); const r = await handleCoinReads(parts, new Request(`https://x.test/${path}`), env); return r && { status: r.status, body: await r.json() }; };

test("persistence: the rule on oi:hist, cached 30 min; a cached copy is served as is", async () => {
  const s = series(200, (i) => Math.sin(i / 7) * 3);
  const AG = kv({ "oi:hist:PERP_ETH_USDC": JSON.stringify(s) }), LAB = kv();
  const r = await go({ NEXUS_AGENT: AG, LAB_STORE: LAB }, "intel/persistence/PERP_ETH_USDC");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, JSON.parse(JSON.stringify({ coin: "ETH", ...deriveSetupMomentum(s) })));
  assert.deepEqual(LAB.puts, [["persist:ETH:v1", { expirationTtl: 1800 }]]);
  LAB.m.set("persist:ETH:v1", JSON.stringify({ cached: true }));
  assert.deepEqual((await go({ NEXUS_AGENT: AG, LAB_STORE: LAB }, "intel/persistence/eth")).body, { cached: true });
});

test("beta: the coin vs BTC on oi:hist, cached; BTC itself answers self", async () => {
  const b = series(200, (i) => Math.sin(i / 5) * 4), c = series(200, (i) => Math.sin(i / 5) * 6 + (i % 3));
  const AG = kv({ "oi:hist:PERP_SOL_USDC": JSON.stringify(c), "oi:hist:PERP_BTC_USDC": JSON.stringify(b) }), LAB = kv();
  const r = await go({ NEXUS_AGENT: AG, LAB_STORE: LAB }, "intel/beta/SOL");
  assert.deepEqual(r.body, JSON.parse(JSON.stringify({ coin: "SOL", ...computeBeta(c, b) })));
  assert.deepEqual(LAB.puts, [["beta:SOL:v1", { expirationTtl: 1800 }]]);
  assert.deepEqual((await go({ NEXUS_AGENT: AG, LAB_STORE: LAB }, "intel/beta/BTC")).body, { coin: "BTC", available: false, self: true });
});

test("anything else passes through", async () => {
  const env = { NEXUS_AGENT: kv(), LAB_STORE: kv() };
  assert.equal(await go(env, "intel/persistence"), null);
  assert.equal(await go(env, "intel/universe"), null);
  assert.equal(await handleCoinReads(["intel", "beta", "ETH"], new Request("https://x.test/", { method: "POST" }), env), null);
});

test("an oi:hist read that fails (or is corrupt) = 503, and nothing is cached", async () => {
  const flaky = (key) => { const AG = kv({ "oi:hist:PERP_BTC_USDC": JSON.stringify(series(50, (i) => i)) }); const g = AG.get; AG.get = async (k) => { if (k === key) throw new Error("kv 429"); return g(k); }; return AG; };
  for (const [path, key, cache] of [["intel/persistence/ETH", "oi:hist:PERP_ETH_USDC", "persist:ETH:v1"], ["intel/beta/ETH", "oi:hist:PERP_ETH_USDC", "beta:ETH:v1"], ["intel/beta/ETH", "oi:hist:PERP_BTC_USDC", "beta:ETH:v1"]]) {
    const LAB = kv();
    const r = await go({ NEXUS_AGENT: flaky(key), LAB_STORE: LAB }, path);
    assert.equal(r.status, 503, `${path} with ${key} unread`);
    assert.equal(r.body.error, "series_unread");
    assert.equal(LAB.m.has(cache), false, "nothing cached");
  }
  const LAB = kv();
  assert.equal((await go({ NEXUS_AGENT: kv({ "oi:hist:PERP_ETH_USDC": "{oops" }), LAB_STORE: LAB }, "intel/persistence/ETH")).status, 503);
  assert.equal(LAB.m.has("persist:ETH:v1"), false);
  // a series not recorded yet is genuinely empty: answered (thin), as before
  assert.equal((await go({ NEXUS_AGENT: kv(), LAB_STORE: kv() }, "intel/persistence/NEW")).status, 200);
});

// Split step 3 (2026-12-06): baserate / liquidations / liqmap / flow moved unchanged. These pin each route's cache key and
// answer shape from stored copies (no network: fetch throws if anything reaches for it).
test("baserate, liquidations, liqmap, flow: same keys, same answers from stored copies; pass-through otherwise", async () => {
  const { handleCoinMarketReads } = await import("./routes-coinreads.mjs");
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("network touched"); };
  try {
    const liqHist = Array.from({ length: 80 }, (_, i) => ({ t: i, longUsd: 1000 + i, shortUsd: 500 }));
    const LAB = kv({
      "baserate:ETH:v1": JSON.stringify({ coin: "ETH", available: true, samples: 12 }),
      "liqmap:ETH:v1": JSON.stringify({ coin: "ETH", available: true, above: [], below: [] }),
      "liq:cur:ETH": JSON.stringify(null),
      "flow:cur:ETH": JSON.stringify({ basis: null, cvd: null, ob: null }),
    });
    const AG = kv({ "liq:hist:ETH": JSON.stringify(liqHist), "basis:hist:ETH": JSON.stringify([{ t: 1, basisPct: -0.1 }]), "cvd:hist:ETH": JSON.stringify([{ t: 1, buy: 1, sell: 2 }]) });
    const env = { NEXUS_AGENT: AG, LAB_STORE: LAB };
    const call = async (path) => { const p = path.split("/").filter(Boolean); const r = await handleCoinMarketReads(p, new Request(`https://x.test/${path}`), env); return r && { status: r.status, body: await r.json() }; };
    assert.deepEqual((await call("intel/baserate/PERP_ETH_USDC")).body, { coin: "ETH", available: true, samples: 12 });
    assert.deepEqual((await call("intel/liqmap/eth")).body, { coin: "ETH", available: true, above: [], below: [] });
    // flow: cached current snapshot + the recorded basis/cvd series (last 72)
    const f = (await call("intel/flow/ETH")).body;
    assert.deepEqual([f.coin, f.basis, f.basisSignal, f.basisPoints, f.cvdPoints], ["ETH", null, null, 1, 1]);
    assert.deepEqual(f.basisHistory, [{ t: 1, basisPct: -0.1 }]);
    assert.equal(await call("intel/universe"), null);
    assert.equal(await call("intel/flow"), null, "no coin = not this route");
  } finally { globalThis.fetch = realFetch; }
});
