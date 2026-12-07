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

// ── Unread-sources rule (2026-12-06): a failed source is listed "unread" (never "n/a"), a read with an unread source is
// never cached, and the next request recovers. OKX and Orderly replies are faked; nothing touches the network. ──────────
const okxOk = (data) => ({ code: "0", data });
const okxErr = { code: "50011", msg: "Too Many Requests", data: [] };
const reply = (v) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => v, text: async () => JSON.stringify(v) });
// routes: [[regex, value | () => value | () => Error]]; an Error is thrown (a network failure); an unfaked URL throws.
const fakeNet = (routes) => {
  const calls = [];
  const f = async (url) => {
    const u = String(url);
    calls.push(u);
    for (const [re, fn] of routes) {
      if (!re.test(u)) continue;
      const v = typeof fn === "function" ? fn(u) : fn;
      if (v instanceof Error) throw v;
      return reply(v);
    }
    throw new Error(`unfaked ${u}`);
  };
  f.calls = calls;
  return f;
};
const withFetch = async (f, run) => { const real = globalThis.fetch; globalThis.fetch = f; try { return await run(); } finally { globalThis.fetch = real; } };
const flakyKv = (init, badKey) => { const k = kv(init); const g = k.get; k.get = async (key) => { if (key === badKey) throw new Error("kv 429"); return g(key); }; return k; };
const marketCall = async (env, path) => {
  const { handleCoinMarketReads } = await import("./routes-coinreads.mjs");
  const r = await handleCoinMarketReads(path.split("/").filter(Boolean), new Request(`https://x.test/${path}`), env);
  return r && { status: r.status, body: await r.json() };
};

test("liqmap: OKX failing = unread [okx], never cached; the next request recovers and caches", async () => {
  const st = { okx: "err" };
  const candles = Array.from({ length: 300 }, (_, i) => { const c = 3000 + Math.sin(i / 9) * 60; return [String(1.7e12 - i * 3600e3), String(c), String(c + 5), String(c - 5), String(c), "1000"]; });
  const net = fakeNet([[/market\/candles/, () => (st.okx === "ok" ? okxOk(candles) : st.okx === "empty" ? okxOk([]) : st.okx === "throw" ? new Error("network down") : okxErr)]]);
  const LAB = kv(), env = { NEXUS_AGENT: kv(), LAB_STORE: LAB };
  await withFetch(net, async () => {
    // an error code, and a network failure: both unread, neither cached
    for (const mode of ["err", "throw"]) {
      st.okx = mode;
      const r = await marketCall(env, "intel/liqmap/ETH");
      assert.equal(r.body.available, false, mode);
      assert.deepEqual(r.body.unread, ["okx"], mode);
      assert.equal(LAB.m.has("liqmap:ETH:v1"), false, `${mode}: nothing cached`);
    }
    // OKX answered "no candles for this coin": a real empty answer, not an unread source
    st.okx = "empty";
    assert.deepEqual((await marketCall(env, "intel/liqmap/ETH")).body, { coin: "ETH", available: false });
    assert.equal(LAB.m.has("liqmap:ETH:v1"), false);
    // recovery
    st.okx = "ok";
    const ok = (await marketCall(env, "intel/liqmap/ETH")).body;
    assert.equal(ok.available, true);
    assert.equal(ok.unread, undefined);
    assert.deepEqual(LAB.puts, [["liqmap:ETH:v1", { expirationTtl: 300 }]]);
  });
});

test("liquidations: OKX failing = unread [okx], current null, never cached; recovers; a failed liq:hist = unread [liq_history] with null history", async () => {
  const st = { okx: false };
  const liq = () => (st.okx ? okxOk([{ details: [{ posSide: "long", sz: "10", bkPx: "2900", ts: String(Date.now()) }] }]) : okxErr);
  const net = fakeNet([[/liquidation-orders/, liq]]);
  const hist = Array.from({ length: 80 }, (_, i) => ({ t: i, longMag: 1000 + i, shortMag: 500, count: 3 }));
  const LAB = kv(), AG = kv({ "liq:hist:ETH": JSON.stringify(hist) });
  const env = { NEXUS_AGENT: AG, LAB_STORE: LAB };
  await withFetch(net, async () => {
    const a = (await marketCall(env, "intel/liquidations/ETH")).body;
    assert.equal(a.current, null);
    assert.equal(a.flush, null);
    assert.deepEqual(a.unread, ["okx"]);
    assert.equal(a.points, 80, "the recorded history was read fine");
    assert.equal(a.history.length, 72);
    assert.equal(LAB.m.has("liq:cur:ETH"), false, "a failed read is never cached");
    st.okx = true;
    const b = (await marketCall(env, "intel/liquidations/ETH")).body;
    assert.deepEqual(b.unread, []);
    assert.equal(b.current.longMag, 29000);
    assert.deepEqual(LAB.puts, [["liq:cur:ETH", { expirationTtl: 60 }]]);
    // history unread (the get fails, or the value is corrupt): null, never [] and never "n/a"; no flush without it
    for (const AG2 of [flakyKv({}, "liq:hist:ETH"), kv({ "liq:hist:ETH": "{oops" })]) {
      const c = (await marketCall({ NEXUS_AGENT: AG2, LAB_STORE: kv() }, "intel/liquidations/ETH")).body;
      assert.deepEqual(c.unread, ["liq_history"]);
      assert.equal(c.history, null);
      assert.equal(c.points, null);
      assert.equal(c.flush, null);
      assert.equal(c.current.longMag, 29000, "the live read is still served");
    }
    // a series not recorded yet is genuinely empty, not unread
    const d = (await marketCall({ NEXUS_AGENT: kv(), LAB_STORE: kv() }, "intel/liquidations/ETH")).body;
    assert.deepEqual([d.unread, d.history, d.points], [[], [], 0]);
  });
});

test("flow: each missing OKX read is named, a partial snapshot is never cached, the Orderly price and the histories are named too; recovers", async () => {
  const st = { basis: true, cvd: true, ob: true, tv: "ok" };
  const now = () => String(Date.now());
  const net = fakeNet([
    [/ticker\?instId=ETH-USDT-SWAP/, () => (st.basis ? okxOk([{ last: "3003" }]) : okxErr)],
    [/ticker\?instId=ETH-USDT$/, () => (st.basis ? okxOk([{ last: "3000" }]) : okxErr)],
    [/market\/trades/, () => (st.cvd ? okxOk([{ ts: now(), sz: "2", px: "3000", side: "buy" }, { ts: now(), sz: "1", px: "3000", side: "sell" }]) : okxErr)],
    [/market\/books/, () => (st.ob ? okxOk([{ bids: [["3000", "10"], ["2999", "10"]], asks: [["3001", "1"]] }]) : okxErr)],
    [/tv\/history/, () => (st.tv === "ok" ? { s: "ok", o: [3000, 3001], c: [3001, 3002] } : st.tv === "no_data" ? { s: "no_data" } : new Error("orderly 502"))],
  ]);
  const init = { "basis:hist:ETH": JSON.stringify([{ t: 1, basisPct: 0.1 }]), "cvd:hist:ETH": JSON.stringify([{ t: 1, buy: 2, sell: 1 }]) };
  const run = async (AG = kv(init), LAB = kv()) => ({ LAB, r: (await marketCall({ NEXUS_AGENT: AG, LAB_STORE: LAB }, "intel/flow/ETH")).body });
  await withFetch(net, async () => {
    // all landed: nothing unread, cached once
    let { LAB, r } = await run();
    assert.deepEqual(r.unread, []);
    assert.equal(r.basis.basisPct, 0.1);
    assert.equal(r.basisPoints, 1);
    assert.deepEqual(LAB.puts, [["flow:cur:ETH", { expirationTtl: 60 }]]);

    // the order book failed: named, and the partial snapshot is not cached
    st.ob = false;
    ({ LAB, r } = await run());
    assert.deepEqual(r.unread, ["okx_orderbook"]);
    assert.equal(r.ob, null);
    assert.equal(LAB.m.has("flow:cur:ETH"), false, "a snapshot with an unread source is never cached");
    st.ob = true;
    ({ LAB, r } = await run());
    assert.deepEqual(r.unread, [], "the next request recovers");
    assert.equal(LAB.m.has("flow:cur:ETH"), true);

    // all of OKX down: all three named, nothing cached, and no Orderly price was asked for (no CVD to pair it with)
    st.basis = st.cvd = st.ob = false;
    const before = net.calls.filter((u) => /tv\/history/.test(u)).length;
    ({ LAB, r } = await run());
    assert.deepEqual(r.unread, ["okx_basis", "okx_cvd", "okx_orderbook"]);
    assert.equal(LAB.m.size, 0);
    assert.equal(net.calls.filter((u) => /tv\/history/.test(u)).length, before);
    st.basis = st.cvd = st.ob = true;

    // the Orderly price move failed (throw): named as orderly_price, no divergence signal; "no_data" is an answer, not unread
    st.tv = "down";
    ({ r } = await run());
    assert.deepEqual(r.unread, ["orderly_price"]);
    assert.equal(r.cvdSignal, null);
    st.tv = "no_data";
    ({ r } = await run());
    assert.deepEqual(r.unread, []);
    st.tv = "ok";

    // a history that can't be read is null (points null too), named; the other history is untouched
    ({ r } = await run(flakyKv(init, "basis:hist:ETH")));
    assert.deepEqual(r.unread, ["basis_history"]);
    assert.equal(r.basisHistory, null);
    assert.equal(r.basisPoints, null);
    assert.equal(r.cvdPoints, 1);
    ({ r } = await run(kv({ ...init, "cvd:hist:ETH": "{oops" })));
    assert.deepEqual(r.unread, ["cvd_history"]);
    assert.equal(r.cvdHistory, null);
    assert.equal(r.cvdPoints, null);
    assert.equal(r.basisPoints, 1);
  });
});

test("baserate: Orderly candles failing = unread [orderly], never cached", async () => {
  const net = fakeNet([[/./, () => new Error("network down")]]);
  const LAB = kv();
  await withFetch(net, async () => {
    const r = (await marketCall({ NEXUS_AGENT: kv(), LAB_STORE: LAB }, "intel/baserate/ETH")).body;
    assert.equal(r.available, false);
    assert.deepEqual(r.unread, ["orderly"]);
    assert.equal(LAB.m.size, 0, "a failed read is never cached");
  });
});
