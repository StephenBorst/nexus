// The brain stamps each hourly oi:hist row with the market's funding period (`fp`), run on the deployed worker.
// Run: node --test workers/nexus-agent-brain/fundingPeriod.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import worker from "./index.js";
import { FLOW_MAP_PERPS } from "../../app/lib/recordedUniverse.mjs";
import { heldFundingBps, fundingByHour } from "../../app/lib/funding.mjs";

const NOW = Date.UTC(2026, 11, 24, 12, 1), H = 3_600_000;
const reply = (b) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });

async function run({ info, seed = {} }) {
  const m = new Map(Object.entries(seed)), asked = [];
  const env = { NEXUS_AGENT: { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } } };
  const real = { fetch: globalThis.fetch, now: Date.now, setTimeout: globalThis.setTimeout, error: console.error, log: console.log, warn: console.warn };
  Date.now = () => NOW;
  globalThis.setTimeout = (f) => real.setTimeout(f, 0);
  console.error = console.log = console.warn = () => {};
  globalThis.fetch = async (u) => {
    const url = String(u?.url ?? u); asked.push(url);
    if (url.endsWith("/v1/public/info")) return info();
    if (url.includes("/v1/public/futures/")) return reply({ success: true, data: { mark_price: 60, open_interest: 10, last_funding_rate: 0.0001 } });
    return reply({ s: "no_data" });
  };
  try { await worker.scheduled({}, env); } finally {
    globalThis.fetch = real.fetch; Date.now = real.now; globalThis.setTimeout = real.setTimeout;
    console.error = real.error; console.log = real.log; console.warn = real.warn;
  }
  return { rows: (c) => JSON.parse(m.get(`oi:hist:PERP_${c}_USDC`) || "[]"), infoReads: asked.filter((u) => u.endsWith("/v1/public/info")).length };
}
const PERIODS = [{ symbol: "PERP_BTC_USDC", funding_period: 8 }, { symbol: "PERP_HYPE_USDC", funding_period: 1 }];

test("each new row carries its market's period; one read covers every market; stored rows are untouched", async () => {
  const old = { t: NOW - H, price: 59, oi: 9, funding: 0.0001 };
  const r = await run({ info: () => reply({ success: true, data: { rows: PERIODS } }), seed: { "oi:hist:PERP_HYPE_USDC": JSON.stringify([old]) } });
  assert.deepEqual(r.rows("BTC"), [{ t: NOW, price: 60, oi: 10, funding: 0.0001, fp: 8 }]);
  assert.deepEqual(r.rows("HYPE"), [old, { t: NOW, price: 60, oi: 10, funding: 0.0001, fp: 1 }]);
  assert.ok(!("fp" in r.rows("ETH")[0]), "a market Orderly's list doesn't name gets no stamp");
  assert.equal(r.infoReads, 1);
  const paid = heldFundingBps(fundingByHour(r.rows("HYPE"), "PERP_HYPE_USDC"), Math.round((NOW - H) / H), 2, "LONG");
  assert.ok(Math.abs(paid - (0.25 + 1)) < 1e-9, "the older hour stays at 4h, the new one is hourly");
});

test("a failed period read never costs the hour its price", async () => {
  const r = await run({ info: () => { throw new Error("down"); } });
  assert.deepEqual(r.rows("BTC"), [{ t: NOW, price: 60, oi: 10, funding: 0.0001 }]);
  assert.ok(r.rows("HYPE").length === 1);
});

test("no row due, no period read", async () => {
  const seed = Object.fromEntries(["BTC", "ETH", "SOL", "BNB", "XRP", "LINK", "DOGE", "AVAX", "HYPE", "ARB", "WLD", "SUI", "ZEC", "NEAR", "PUMP", "ENA", "ONDO", "INJ", "ZRO", "XAU", "NVDA", "NAS100", "SPX500"].map((c) => [`oi:hist:PERP_${c}_USDC`, JSON.stringify([{ t: NOW, price: 1, oi: 1, funding: 0 }])]));
  assert.equal((await run({ info: () => reply({}), seed })).infoReads, 0);
});

test("gold, NVDA, NAS100 and SPX500 are recorded with nobody watching them; old rows stay and the hours nobody kept stay empty", async () => {
  assert.deepEqual([...FLOW_MAP_PERPS], ["PERP_XAU_USDC", "PERP_NVDA_USDC", "PERP_NAS100_USDC", "PERP_SPX500_USDC"]);
  const old = { t: NOW - 2467 * H, price: 59, oi: 9, funding: 0 };
  const r = await run({ info: () => reply({ success: true, data: { rows: [] } }), seed: { "oi:hist:PERP_SPX500_USDC": JSON.stringify([old]) } });
  for (const c of ["XAU", "NVDA", "NAS100"]) assert.deepEqual(r.rows(c), [{ t: NOW, price: 60, oi: 10, funding: 0.0001 }], c);
  assert.deepEqual(r.rows("SPX500"), [old, { t: NOW, price: 60, oi: 10, funding: 0.0001 }]);
  assert.deepEqual(r.rows("CL"), [], "no oil");
});
