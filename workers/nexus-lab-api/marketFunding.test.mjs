// The period + range reads behind a coin's funding (marketFunding.mjs). Run: node --test workers/nexus-lab-api/marketFunding.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fundingPeriods, outsideRange, outsideRanges, FUNDING_KEEP_MS } from "./marketFunding.mjs";
import { handleMarket, handleMarkets } from "./routes-market.mjs";

const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const info = { data: { rows: [{ symbol: "PERP_HYPE_USDC", funding_period: 4 }, { symbol: "PERP_X_USDC", funding_period: null }] } };
const hist = (rates) => ({ data: { rows: rates.map((funding_rate) => ({ funding_rate })) } });
const RATES = Array.from({ length: 40 }, (_, i) => (i - 20) / 1e5);
const boom = async () => { throw new Error("429"); };
const AVAX = { coin: "AVAX", symbol: "PERP_AVAX_USDC", price: 10, change24hPct: 1, rate: 0.0009, fundingAnnualPct: 98.55 };

test("periods: read once in 6 h; a failed refresh keeps the last list; never read = null", async () => {
  const s = kv(); let n = 0;
  const get = async () => { n++; return info; };
  assert.deepEqual(await fundingPeriods(s, { get, now: 1 }), { PERP_HYPE_USDC: 4 });
  await fundingPeriods(s, { get, now: 2 });
  assert.equal(n, 1);
  assert.deepEqual(await fundingPeriods(s, { get: boom, now: FUNDING_KEEP_MS + 5 }), { PERP_HYPE_USDC: 4 });
  assert.equal(await fundingPeriods(kv(), { get: boom }), null);
});

test("range: the rate NOW against the coin's settled rates; kept 6 h; failed, slow or too short = null", async () => {
  const s = kv(); let n = 0;
  const get = async (u) => { n++; assert.match(u, /funding_rate_history\?symbol=PERP_AVAX_USDC/); return hist(RATES); };
  assert.equal(await outsideRange(s, AVAX, { get, now: 1 }), true);
  assert.equal(await outsideRange(s, { ...AVAX, rate: 0 }, { get, now: 2 }), false, "judged on the live rate, not the stored one");
  assert.equal(n, 1);
  assert.equal(await outsideRange(kv(), AVAX, { get: boom }), null);
  assert.equal(await outsideRange(kv(), AVAX, { get: () => new Promise(() => {}), waitMs: 5 }), null);
  assert.equal(await outsideRange(kv(), AVAX, { get: async () => hist([1, 2]) }), null);
});

test("many coins: Orderly is asked only past the floor, and only for a coin the board didn't test", async () => {
  const asked = [];
  const board = { markets: [{ coin: "ETH", stretched: true }], quotes: [AVAX, { ...AVAX, coin: "ETH", symbol: "PERP_ETH_USDC" }, { ...AVAX, coin: "SUI", symbol: "PERP_SUI_USDC", fundingAnnualPct: 5 }] };
  const out = await outsideRanges(kv(), board, ["AVAX", "ETH", "SUI", "NOPE"], { get: async (u) => { asked.push(u); return hist(RATES); }, mapOpts: { gapMs: 0 } });
  assert.deepEqual(out, { AVAX: true });
  assert.equal(asked.length, 1);
});

test("the coin panel and the Watching list price a coin the board skipped", async () => {
  const dispatch = async (p) => (p === "/intel/mispriced" ? new Response(JSON.stringify({ markets: [], quotes: [AVAX] })) : new Response("{}"));
  const get = async () => hist(RATES);
  const req = (p) => new Request(`https://og.nexustradinglabs.com${p}`);
  const m = await (await handleMarket(["intel", "market", "AVAX"], req("/intel/market/AVAX"), { LAB_STORE: kv() }, { dispatch, get, now: 1 })).json();
  assert.equal(m.price, 10);
  assert.match(m.lenses.find((l) => l.id === "funding").line, /^Longs pay 98\.\d%\/yr, stretched past its own range/);
  const w = await (await handleMarkets(["intel", "markets"], req("/intel/markets?coins=AVAX"), { LAB_STORE: kv() }, { dispatch, get, now: 1 })).json();
  assert.deepEqual([w.coins[0].price, w.coins[0].change24hPct, w.coins[0].snap.stretched, w.coins[0].snap.fundAnnual], [10, 1, true, 98.55]);
});

test("index.js puts the quotes on the board's reply from the same snapshot", () => {
  assert.match(readFileSync(new URL("./index.js", import.meta.url), "utf8"), /const board = mispricedBoard\(rows\);[\s\S]{0,300}board\.quotes = marketQuotes\(rows, await fundingPeriods\(env\.LAB_STORE\)\);/);
});
