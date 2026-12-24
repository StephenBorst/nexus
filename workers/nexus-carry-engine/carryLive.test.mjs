// node --test workers/nexus-carry-engine/carryLive.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { snapshotFromFutures, coverage, fundingPeriods, PERIODS_KEY, PERIODS_FRESH_MS } from "./carryLive.mjs";
import { buildTargetBook, legFundingPnl, sectorMap } from "./carryBasket.mjs";
import { freshState, stepPaper } from "./carryPaper.mjs";

const rows = [
  { symbol: "PERP_BTC_USDC", mark_price: "65000", last_funding_rate: "-0.00012" },
  { symbol: "PERP_ETH_USDC", mark_price: "3200", last_funding_rate: "0.00008" },
  { symbol: "PERP_SOL_USDC", mark_price: "150", est_funding_rate: "0.0002" }, // fallback to est
  { symbol: "PERP_DOGE_USDC", mark_price: "0.12", last_funding_rate: "-0.0001" },
  { symbol: "PERP_WIF_USDC", mark_price: "2.1", last_funding_rate: "0.0003" },
  { symbol: "PERP_NAS100_USDC", mark_price: "20000", last_funding_rate: "0.0" }, // index perp, not in universe
  { symbol: "PERP_ZZZ_USDC", mark_price: "1", last_funding_rate: "0.001" },       // unknown ticker
  { symbol: "PERP_LINK_USDC", mark_price: "0", last_funding_rate: "0.0001" },     // bad mark → dropped
  { symbol: "PERP_AAVE_USDC", mark_price: "90", last_funding_rate: null },        // no funding → dropped
];
const P8 = Object.fromEntries(rows.map((r) => [r.symbol, 8]));

test("snapshotFromFutures keeps universe names with a valid mark + funding", () => {
  const snap = snapshotFromFutures(rows, P8);
  assert.deepEqual(Object.keys(snap.funding).sort(), ["BTC", "DOGE", "ETH", "SOL", "WIF"]);
  assert.equal(snap.mark.AAVE, 90, "no funding = not ranked, but still priced: a held leg needs its mark");
  assert.equal(snap.funding.BTC, -0.00012);
  assert.equal(snap.funding.SOL, 0.0002, "est_funding_rate used when last is absent");
  assert.equal(snap.mark.ETH, 3200);
});

test("snapshotFromFutures drops index perps, unknown tickers, bad marks, and missing funding", () => {
  const snap = snapshotFromFutures(rows, P8);
  assert.ok(!("NAS100" in snap.funding), "index perp excluded from universe");
  assert.ok(!("ZZZ" in snap.funding), "unknown ticker excluded");
  assert.ok(!("LINK" in snap.funding), "zero mark dropped");
  assert.ok(!("AAVE" in snap.funding), "null funding dropped");
});

test("snapshotFromFutures is safe on empty / garbage input", () => {
  assert.deepEqual(snapshotFromFutures(null), { funding: {}, mark: {} });
  assert.deepEqual(snapshotFromFutures([{}, { symbol: "BTCUSD" }]), { funding: {}, mark: {} });
});

test("coverage counts names and tradable sectors (≥2 names)", () => {
  const snap = snapshotFromFutures(rows, P8);
  const cov = coverage(snap);
  assert.equal(cov.names, 5);
  // L1: BTC,ETH,SOL (3) ; MEME: DOGE,WIF (2) → both tradable
  assert.equal(cov.perSector.L1, 3);
  assert.equal(cov.perSector.MEME, 2);
  assert.equal(cov.tradableSectors, 2);
});

// ── funding by the market's own period (2026-12-24) ──────────────────────────────────────────────────────────────────
const market = (t, rate) => ({ symbol: `PERP_${t}_USDC`, mark_price: "10", last_funding_rate: String(rate) });
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-12, `${m}: ${a} vs ${b}`);

test("8h, 4h, 2h and 1h markets that pay the same money a day get the same rate", () => {
  const snap = snapshotFromFutures([market("BTC", 0.0008), market("TIA", 0.0004), market("ETH", 0.0002), market("SOL", 0.0001)],
    { PERP_BTC_USDC: 8, PERP_TIA_USDC: 4, PERP_ETH_USDC: 2, PERP_SOL_USDC: 1 });
  for (const t of ["BTC", "TIA", "ETH", "SOL"]) near(snap.funding[t], 0.0008, t);
});

test("a market Orderly steps 8h → 4h → 2h → 1h while we hold it is paid each stretch at the period in force", async () => {
  const m = {}, kv = { get: async (k) => m[k] ?? null, put: async (k, v) => { m[k] = v; } };
  const mk = (h) => async () => ({ data: { rows: ["WIF", "DOGE", "BTC", "SOL"].map((c) => ({ symbol: `PERP_${c}_USDC`, funding_period: c === "WIF" ? h : 8 })) } });
  const rows = [market("WIF", 0.0002), market("DOGE", -0.0002), market("BTC", 0), market("SOL", 0)];
  const H = 3600_000, T0 = 1_798_000_000_000;
  let now = T0, s = stepPaper(freshState({ capital: 1000 }), snapshotFromFutures(rows, await fundingPeriods(kv, mk(8), now)), now, {}).state, before = 0;
  const wif = () => s.book.legs.find((l) => l.symbol === "WIF"), doge = () => s.book.legs.find((l) => l.symbol === "DOGE");
  assert.equal(wif().side, -1);
  for (const h of [8, 4, 2, 1]) {
    now += 2 * H;                                                           // 8 hours in all: no re-rank in between
    s = stepPaper(s, snapshotFromFutures(rows, await fundingPeriods(kv, mk(h), now)), now, {}).state;
    const paid = s.cumFunding - before; before = s.cumFunding;
    near(paid, (2 / h) * 0.0002 * wif().notional + (2 / 8) * 0.0002 * doge().notional, `${h}h`);
  }
});

test("ranking: a 4h market that pays more a day beats an 8h market with the bigger printed rate", () => {
  const f = [market("DOGE", 0.0003), market("WIF", 0.0002), market("1000PEPE", -0.0001)]; // WIF: 0.0002 every 4h = 0.0004 per 8h
  const shorts = (periods) => buildTargetBook(snapshotFromFutures(f, periods).funding, sectorMap()).legs.filter((l) => l.side < 0).map((l) => l.symbol);
  const p = { PERP_DOGE_USDC: 8, PERP_WIF_USDC: 4, PERP_1000PEPE_USDC: 8 };
  assert.deepEqual(shorts(p), ["WIF"]);
  assert.deepEqual(shorts({ ...p, PERP_WIF_USDC: 8 }), ["DOGE"], "read as 8h, as it used to be, the wrong coin was shorted");
});

test("a 2h market pays four times an 8h one at the same printed rate", () => {
  const rows = [{ symbol: "PERP_BTC_USDC", mark_price: 1, last_funding_rate: 0.0001 }];
  assert.equal(snapshotFromFutures(rows, { PERP_BTC_USDC: 2 }).funding.BTC, 0.0004);
});

test("accrual: a day of a 4h market is six payments, a day of an 8h market three", () => {
  const snap = snapshotFromFutures([market("WIF", 0.0002), market("DOGE", 0.0002)], { PERP_WIF_USDC: 4, PERP_DOGE_USDC: 8 });
  near(legFundingPnl(-1, snap.funding.WIF, 24, 1000), 6 * 0.0002 * 1000, "4h");
  near(legFundingPnl(-1, snap.funding.DOGE, 24, 1000), 3 * 0.0002 * 1000, "8h");
});

test("a market with no known period is priced, never ranked, never read as 8h", () => {
  for (const periods of [{}, null, undefined, { PERP_WIF_USDC: 0 }]) {
    const snap = snapshotFromFutures([market("WIF", 0.0002)], periods);
    assert.deepEqual(snap, { funding: {}, mark: { WIF: 10 } });
  }
});

test("fundingPeriods: fresh list reused, stale list re-read, a failed read serves the last one, none yet = {}", async () => {
  const kv = (m = {}) => ({ m, get: async (k) => m[k] ?? null, put: async (k, v) => { m[k] = v; } });
  const store = kv(); let calls = 0, h = 8;
  const get = async (path) => { assert.equal(path, "/v1/public/info"); calls++; return { data: { rows: [{ symbol: "PERP_WIF_USDC", funding_period: h }] } }; };
  const down = async () => { throw new Error("429"); };
  assert.deepEqual(await fundingPeriods(store, get, 1000), { PERP_WIF_USDC: 8 });
  h = 4; // Orderly moves the market to 4h
  assert.deepEqual(await fundingPeriods(store, get, 1000 + PERIODS_FRESH_MS - 1), { PERP_WIF_USDC: 8 });
  assert.equal(calls, 1);
  assert.deepEqual(await fundingPeriods(store, get, 1000 + PERIODS_FRESH_MS), { PERP_WIF_USDC: 4 }, "the next hourly tick has it");
  assert.deepEqual(await fundingPeriods(store, down, 1e12), { PERP_WIF_USDC: 4 });
  assert.deepEqual(await fundingPeriods(store, async () => ({ data: { rows: [] } }), 1e12), { PERP_WIF_USDC: 4 }, "an empty list is a failed read");
  assert.deepEqual(await fundingPeriods(kv({ [PERIODS_KEY]: "{broken" }), down, 1), {});
});
