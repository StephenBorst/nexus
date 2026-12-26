// The price routes end to end (Orderly faked), and the first piece of the skill drift check: every field the published
// Bankr skill says these routes return is really there. Run: node --test workers/nexus-lab-api/routes-marketdata.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleMarketData } from "./routes-marketdata.mjs";

const ROW = { index_price: 68.943, mark_price: 68.922, est_funding_rate: 0.00001996, last_funding_rate: 0.00002905, next_funding_time: 1798272000000, open_interest: 2978.86, "24h_open": 70.817, "24h_close": 68.946, "24h_high": 70.926, "24h_low": 68.506, "24h_volume": 3976.03, "24h_amount": 276546.24932 };
const INFO = { data: { rows: [{ symbol: "PERP_BTC_USDC", funding_period: 8 }, { symbol: "PERP_HYPE_USDC", funding_period: 4 }] } };
const env = () => { const m = new Map(); return { LAB_STORE: { get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } } }; };
const market = { success: true, data: ROW };
const orderly = (reply = market, info = INFO) => async (url) => { const r = url.endsWith("/info") ? info : reply; if (r instanceof Error) throw r; return r; };
const ask = async (name, query, get) => {
  const res = await handleMarketData(name, new Request(`https://og.nexustradinglabs.com/${name}${query}`), env(), { get });
  return { status: res.status, body: await res.json() };
};

test("the funding interval is the market's own, from Orderly's list", async () => {
  for (const name of ["24h-stats", "funding-rate"]) {
    const hype = (await ask(name, "?symbol=HYPE", orderly())).body, btc = (await ask(name, "?symbol=btc", orderly())).body;
    assert.deepEqual([hype.fundingIntervalHours, btc.fundingIntervalHours], [4, 8]);
    assert.deepEqual([hype.fundingRateAnnualPct, btc.fundingRateAnnualPct], [6.36, 3.18], "the same rate, twice as often");
  }
});

test("the interval list failing keeps the rest of the reply, with no yearly figure", async () => {
  const { status, body } = await ask("24h-stats", "?symbol=HYPE", orderly(market, new Error("429")));
  assert.equal(status, 200);
  assert.equal(body.lastPrice, 68.946);
  assert.deepEqual([body.fundingIntervalHours, body.fundingRateAnnualPct], [null, null]);
});

test("not found only when Orderly says so; a failed read is 502, never 'not found'", async () => {
  const of = async (reply) => { const r = await ask("24h-stats", "?symbol=NOPE", orderly(reply)); return [r.status, r.body.error]; };
  assert.deepEqual(await of({ success: false, code: -1005, message: "invalid symbol" }), [404, "symbol not found"]);
  assert.deepEqual(await of({ success: true }), [404, "symbol not found"], "a delisted market answers with no data");
  assert.deepEqual(await of({ success: false, code: -1003, message: "rate limit" }), [502, "market data unread"]);
  assert.deepEqual(await of(new Error("network")), [502, "market data unread"]);
  assert.equal((await ask("24h-stats", "", orderly())).status, 400);
  assert.equal((await ask("24h-stats", "?symbol=../info", async () => assert.fail("asked Orderly"))).status, 404);
});

test("DRIFT CHECK: every field the published skill lists for these routes is in the reply, with a value", async () => {
  const page = readFileSync(new URL("../../nexus-trading-labs/references/market-data.md", import.meta.url), "utf8");
  for (const name of ["mark-price", "funding-rate", "24h-stats"]) {
    const listed = page.split(`/${name}?symbol=`)[1]?.match(/Returns `\{([^}]+)\}`/)?.[1].split(",").map((s) => s.trim()).filter(Boolean);
    assert.ok(listed?.length >= 5, `${name}: the skill page no longer lists its fields as "Returns \`{ … }\`"`);
    const { body } = await ask(name, "?symbol=HYPE", orderly());
    for (const field of listed) assert.ok(body[field] != null, `/${name}: the skill promises ${field}, the server doesn't send it`);
  }
});
