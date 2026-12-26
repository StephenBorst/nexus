// The price routes' numbers and their units, on Orderly's real replies (BTC 8h, HYPE 4h, read 2026-12-26) and a 1h
// market. Run: node --test app/lib/marketStats.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { marketSymbol, markPriceReply, statsReply, fundingReply } from "./marketStats.mjs";

const BTC = { symbol: "PERP_BTC_USDC", index_price: 48911.6, mark_price: 48913.4, est_funding_rate: 0.0001, last_funding_rate: 0.00010027, next_funding_time: 1798272000000, open_interest: 220.20193, "24h_open": 49733.9, "24h_close": 48991, "24h_high": 50654.8, "24h_low": 48763, "24h_volume": 71.22205, "24h_amount": 3537518.837321 };
const HYPE = { symbol: "PERP_HYPE_USDC", index_price: 68.943, mark_price: 68.922, est_funding_rate: 0.00001996, last_funding_rate: 0.00002905, next_funding_time: 1798272000000, open_interest: 2978.86, "24h_open": 70.817, "24h_close": 68.946, "24h_high": 70.926, "24h_low": 68.506, "24h_volume": 3976.03, "24h_amount": 276546.24932 };

test("BTC /24h-stats: every number, whole, with its unit in its name", () => {
  assert.deepEqual(statsReply(BTC, BTC.symbol, 8), {
    symbol: "PERP_BTC_USDC", baseAsset: "BTC",
    markPrice: 48913.4, indexPrice: 48911.6, lastPrice: 48991,
    openInterest: 220.20193, openInterestBase: 220.20193, openInterestUsd: 10770825.08,
    volume24h: 3537518.837321, volume24hUsd: 3537518.837321, volume24hBase: 71.22205,
    change24h: -1.49, change24hPct: -1.49, open24h: 49733.9, high24h: 50654.8, low24h: 48763,
    fundingRate: 0.00010027, fundingIntervalHours: 8, fundingRatePerInterval: 0.00010027,
    fundingRatePerIntervalPct: 0.010027, fundingRateAnnualPct: 10.98,
    estFundingRatePerInterval: 0.0001, estFundingRatePerIntervalPct: 0.01, estFundingRateAnnualPct: 10.95,
    nextFundingTime: 1798272000000,
    fundingSummary: "0.010027% of position value every 8h (about 10.98% a year), longs pay shorts.",
  });
});

test("HYPE pays every 4h, so its year has twice the payments", () => {
  const f = fundingReply(HYPE, HYPE.symbol, 4);
  assert.deepEqual(f, {
    symbol: "PERP_HYPE_USDC",
    fundingRate: 0.00002905, fundingRatePct: "0.002905%", estFundingRate: 0.00001996,
    fundingIntervalHours: 4, fundingRatePerInterval: 0.00002905, fundingRatePerIntervalPct: 0.002905, fundingRateAnnualPct: 6.36,
    estFundingRatePerInterval: 0.00001996, estFundingRatePerIntervalPct: 0.001996, estFundingRateAnnualPct: 4.37,
    nextFundingTime: 1798272000000,
    fundingSummary: "0.002905% of position value every 4h (about 6.36% a year), longs pay shorts.",
  });
  const s = statsReply(HYPE, HYPE.symbol, 4);
  assert.equal(s.lastPrice, 68.946);
  assert.equal(s.change24hPct, -2.64);
  assert.ok(Math.abs(s.volume24hUsd / s.volume24hBase - s.lastPrice) / s.lastPrice < 0.05, "dollars ÷ coins is about the price");
});

test("a 1h market; a rate shorts pay", () => {
  const f = fundingReply({ ...BTC, last_funding_rate: -0.00016455 }, "PERP_BVIV_USDC_mythos", 1);
  assert.equal(f.fundingRateAnnualPct, -144.15);
  assert.equal(f.fundingSummary, "0.016455% of position value every 1h (about 144.15% a year), shorts pay longs.");
});

test("an unread interval is never assumed: no yearly figure, and the line says so", () => {
  for (const h of [null, undefined, 0]) {
    const f = fundingReply(HYPE, HYPE.symbol, h);
    assert.equal(f.fundingIntervalHours, null);
    assert.equal(f.fundingRateAnnualPct, null);
    assert.equal(f.estFundingRateAnnualPct, null);
    assert.equal(f.fundingRatePerInterval, 0.00002905);
    assert.match(f.fundingSummary, /unread, so no yearly figure/);
  }
});

test("a number Orderly didn't send is null, never 0, NaN or left out", () => {
  const empty = { ...statsReply({}, "PERP_X_USDC", 8), ...fundingReply({}, "PERP_X_USDC", 8) };
  for (const [k, v] of Object.entries(empty)) if (!["symbol", "baseAsset", "fundingIntervalHours", "fundingSummary"].includes(k)) assert.equal(v, null, k);
  assert.equal(empty.fundingSummary, "Funding rate unread.");
  const quiet = statsReply({ ...BTC, "24h_volume": 0, "24h_amount": 0, "24h_close": 0 }, BTC.symbol, 8);
  assert.equal(quiet.volume24hUsd, 0, "no trades is a real zero");
  assert.equal(quiet.lastPrice, null, "a price of 0 is not a price");
});

test("/mark-price and /24h-stats say the same prices and volume", () => {
  const stats = statsReply(BTC, BTC.symbol, 8);
  for (const [k, v] of Object.entries(markPriceReply(BTC, BTC.symbol))) assert.equal(stats[k], v, k);
});

test("symbols: a bare coin, a full symbol in any case, a venue market; anything else is refused", () => {
  assert.equal(marketSymbol(" btc "), "PERP_BTC_USDC");
  assert.equal(marketSymbol("perp_hype_usdc"), "PERP_HYPE_USDC");
  assert.equal(marketSymbol("PERP_SAMSUNG_USDC_MYTHOS"), "PERP_SAMSUNG_USDC_mythos");
  for (const bad of ["", null, "BTC/USD", "../info", "PERP_BTC_USDC?x=1", "PERP_BTC"]) assert.equal(marketSymbol(bad), null, String(bad));
});
