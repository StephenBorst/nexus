import { test } from "node:test";
import assert from "node:assert";
import { snapshotFlow, FLOW_COIN_GAP_MS } from "./flow.mjs";

// The hourly CVD snapshot (basis:hist has its own recorder and tests: basisRecorder.test.mjs), without the network: a fake OKX, a fake KV and a virtual clock.
const resp = (body, { status = 200, headers = {} } = {}) => ({
  status,
  headers: { get: (k) => headers[String(k).toLowerCase()] ?? null },
  text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
});
const TRADES = () => resp({ code: "0", data: [{ ts: String(T0 - 1000), side: "buy", sz: "1", px: "100" }] });
const LIMITED = () => resp({ code: "50011", msg: "Too Many Requests" });
const T0 = Date.UTC(2026, 9, 11, 3, 17);

function harness({ script = {}, kvSeed = {} } = {}) {
  let clock = T0;
  const store = new Map(Object.entries(kvSeed).map(([k, v]) => [k, JSON.stringify(v)]));
  const env = { NEXUS_AGENT: { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } } };
  const calls = [];
  let inFlight = 0, maxInFlight = 0;
  const fetchImpl = async (url) => {
    calls.push(url);
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
    await null; // let a sibling request start, so concurrency is observable
    inFlight--;
    const u = new URL(url);
    const q = script[`${u.pathname.split("/").pop()}:${u.searchParams.get("instId")}`];
    if (q && q.length) return q.length > 1 ? q.shift() : q[0];
    if (url.includes("/market/trades")) {
      return resp({ code: "0", data: [{ ts: String(clock - 1000), side: "buy", sz: "2", px: "100" }, { ts: String(clock - 2000), side: "sell", sz: "1", px: "100" }] });
    }
    throw new Error(`unexpected call ${url}`);
  };
  const slept = [];
  const logs = { log: [], error: [] };
  const opts = {
    fetchImpl,
    sleep: async (ms) => { slept.push(ms); clock += ms; },
    random: () => 0,
    clock: () => clock,
    log: { log: (m) => logs.log.push(m), error: (m) => logs.error.push(m) },
  };
  const hist = (k) => JSON.parse(store.get(k) || "[]");
  return { env, opts, calls, slept, logs, hist, maxInFlight: () => maxInFlight };
}

test("snapshot: writes the SAME cvd row shape as before (t + cvd/buy/sell), and never basis", async () => {
  const h = harness();
  const n = await snapshotFlow(h.env, ["BTC", "ETH"], h.opts);
  assert.equal(n, 2);
  assert.deepEqual(h.hist("basis:hist:BTC"), []);
  assert.equal(h.hist("cvd:hist:BTC")[0].t, T0);
  const c = h.hist("cvd:hist:ETH");
  assert.deepEqual(Object.keys(c[0]).sort(), ["buy", "cvd", "sell", "t"]);
  assert.deepEqual([c[0].buy, c[0].sell, c[0].cvd], [200, 100, 100]);
  assert.match(h.logs.log[0], /cvd 2\/2 · spot cvd 2\/2 · retries 0/);
  assert.deepEqual(h.logs.error, []);
});

test("snapshot: a rate-limited call is retried and the hour still lands", async () => {
  const h = harness({ script: { "trades:ETH-USDT-SWAP": [LIMITED(), LIMITED(), TRADES()] } });
  await snapshotFlow(h.env, ["BTC", "ETH"], h.opts);
  assert.equal(h.hist("cvd:hist:ETH").length, 1, "the hour that used to be dropped is now written");
  assert.match(h.logs.log[0], /cvd 2\/2 · spot cvd 2\/2 · retries 2/);
  assert.deepEqual(h.logs.error, []);
});

test("snapshot: a coin that never answers is skipped LOUDLY, and the others still land", async () => {
  const h = harness({ script: { "trades:HYPE-USDT-SWAP": [LIMITED()] } });
  const n = await snapshotFlow(h.env, ["BTC", "HYPE", "SOL"], h.opts);
  assert.equal(h.hist("cvd:hist:HYPE").length, 0);
  assert.equal(h.hist("spotcvd:hist:HYPE").length, 1, "its spot CVD still lands");
  assert.equal(h.hist("cvd:hist:SOL").length, 1, "a later coin is not starved");
  assert.equal(n, 3);
  assert.match(h.logs.log[0], /cvd 2\/3 · spot cvd 3\/3/);
  assert.equal(h.logs.error.length, 1);
  assert.match(h.logs.error[0], /MISSED 1: HYPE cvd: okx 50011 Too Many Requests \(HTTP 200\), 4 tries/);
});

test("snapshot: paced — one call at a time, a gap between coins", async () => {
  const h = harness();
  await snapshotFlow(h.env, ["BTC", "ETH", "SOL", "BNB"], h.opts);
  assert.equal(h.maxInFlight(), 1);
  assert.equal(h.slept.filter((ms) => ms === FLOW_COIN_GAP_MS).length, 3, "one gap between each pair of coins");
  assert.equal(h.calls.length, 8, "2 OKX calls per coin when nothing fails (perp trades, spot trades)");
});

test("snapshot: the hourly guard is unchanged (a row <55 min old blocks a second one)", async () => {
  const h = harness({ kvSeed: { "cvd:hist:BTC": [{ t: T0 - 30 * 60 * 1000, cvd: 1, buy: 1, sell: 0 }] } });
  await snapshotFlow(h.env, ["BTC"], h.opts);
  assert.equal(h.hist("cvd:hist:BTC").length, 1);
});

test("snapshot: spot CVD lands in its own series from the SPOT book, same row shape as cvd:hist", async () => {
  const h = harness({ script: { "trades:BTC-USDT": [resp({ code: "0", data: [
    { ts: String(T0 - 1000), side: "buy", sz: "5", px: "100" }, { ts: String(T0 - 2000), side: "sell", sz: "1", px: "100" },
  ] })] } });
  await snapshotFlow(h.env, ["BTC"], h.opts);
  assert.ok(h.calls.some((u) => u.includes("/market/trades?instId=BTC-USDT&")), "spot trades are read");
  const s = h.hist("spotcvd:hist:BTC");
  assert.equal(s.length, 1);
  assert.deepEqual(Object.keys(s[0]).sort(), ["buy", "cvd", "sell", "t"]);
  assert.deepEqual([s[0].buy, s[0].sell, s[0].cvd], [500, 100, 400]);
  assert.deepEqual(h.hist("cvd:hist:BTC")[0].cvd, 100, "perp CVD is untouched by the spot read");
});

test("snapshot: a spot-trades failure is logged and leaves perp CVD written", async () => {
  const h = harness({ script: { "trades:ETH-USDT": [LIMITED()] } });
  const n = await snapshotFlow(h.env, ["ETH"], h.opts);
  assert.equal(n, 1);
  assert.equal(h.hist("spotcvd:hist:ETH").length, 0);
  assert.equal(h.hist("cvd:hist:ETH").length, 1);
  assert.match(h.logs.log[0], /spot cvd 0\/1/);
  assert.match(h.logs.error[0], /ETH spot cvd: okx 50011/);
});
