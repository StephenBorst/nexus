// What the three public price routes say about one market: GET /24h-stats, /mark-price and /funding-rate (rules here,
// reads in workers/nexus-lab-api/routes-marketdata.mjs). The Bankr skill and other agents read these, so every number's
// NAME says its unit: Usd = dollars, Base = coins, Pct = percent, PerInterval = one funding payment, Annual = a year.
//
// The funding interval is the market's OWN (8, 4 or 1 h, from Orderly via marketFunding.mjs `fundingPeriods`), never
// assumed: an unread interval = no yearly figure. An unread number is null, never 0 and never left out.
//
// The older names (volume24h, change24h, openInterest, fundingRate, fundingRatePct) stay: a published skill reads them.
// Until 2026-12-26 lastPrice, change24h and volume24h read fields Orderly doesn't send, so they were missing from every
// reply. Pure, tested (marketStats.test.mjs).
import { annualize } from "./crossFunding.mjs";
import { finiteOrNull, fundingFlow } from "./funding.mjs";
import { liveChange24h } from "./livePrice.mjs";
import { coinLabel } from "./ticker.mjs";

const price = (v) => { const n = finiteOrNull(v); return n != null && n > 0 ? n : null; }; // no trade = no price, never 0
const amount = (v) => { const n = finiteOrNull(v); return n != null && n >= 0 ? n : null; }; // 0 traded is a real answer
const round = (v, d) => (v == null ? null : Number(v.toFixed(d)));
const pctOf = (rate) => round(rate == null ? null : rate * 100, 6);

/** "btc" | "PERP_BTC_USDC" | "perp_samsung_usdc_MYTHOS" → Orderly's own symbol, or null when it can't be one. */
export function marketSymbol(raw) {
  const s = String(raw ?? "").trim();
  const full = /^PERP_([A-Z0-9]+)_USDC(_[A-Z0-9]+)?$/i.exec(s);
  if (full) return `PERP_${full[1].toUpperCase()}_USDC${(full[2] || "").toLowerCase()}`;
  return /^[A-Z0-9]+$/i.test(s) ? `PERP_${s.toUpperCase()}_USDC` : null;
}

/** The plain line: what one payment costs, how often, what that is a year, and who pays it. */
function fundingLine(rate, hours, annual) {
  if (rate == null) return "Funding rate unread.";
  const each = `${Math.abs(pctOf(rate))}% of position value`;
  const who = { LONG: "longs pay shorts", SHORT: "shorts pay longs" }[fundingFlow(null, rate).payer] ?? "nobody pays";
  if (annual == null) return `${each} per funding payment, ${who}. How often it is charged is unread, so no yearly figure.`;
  return `${each} every ${hours}h (about ${Math.abs(annual)}% a year), ${who}.`;
}

/** The funding half, the same on both routes that carry it. `row` = Orderly's futures or funding_rate row. */
function fundingFields(row, periodH) {
  const rate = finiteOrNull(row?.last_funding_rate), est = finiteOrNull(row?.est_funding_rate);
  const h = finiteOrNull(periodH), hours = h != null && h > 0 ? h : null;
  const annual = annualize(rate, hours);
  return {
    fundingRate: rate, // older name: a decimal per payment, the same number as fundingRatePerInterval
    fundingIntervalHours: hours,
    fundingRatePerInterval: rate,
    fundingRatePerIntervalPct: pctOf(rate),
    fundingRateAnnualPct: annual,
    estFundingRatePerInterval: est, // Orderly's running estimate of the NEXT payment
    estFundingRatePerIntervalPct: pctOf(est),
    estFundingRateAnnualPct: annualize(est, hours),
    nextFundingTime: finiteOrNull(row?.next_funding_time),
    fundingSummary: fundingLine(rate, hours, annual),
  };
}

/** Prices, open interest and volume: the same on /mark-price and /24h-stats, so the two can't disagree. */
function priceFields(row, symbol) {
  const mark = price(row?.mark_price), oi = amount(row?.open_interest), usd = amount(row?.["24h_amount"]);
  return {
    symbol,
    baseAsset: coinLabel(symbol),
    markPrice: mark,
    indexPrice: price(row?.index_price),
    lastPrice: price(row?.["24h_close"]), // the last trade: Orderly's futures row has no other field for it
    openInterest: oi, // older name: coins
    openInterestBase: oi,
    openInterestUsd: oi == null || mark == null ? null : round(oi * mark, 2),
    volume24h: usd, // older name: dollars
    volume24hUsd: usd,
    volume24hBase: amount(row?.["24h_volume"]),
  };
}

/** GET /mark-price */
export const markPriceReply = (row, symbol) => priceFields(row, symbol);

/** GET /24h-stats. The 24h change is Orderly's own open → last trade, the number the app's price tape prints. */
export function statsReply(row, symbol, periodH) {
  const change = round(liveChange24h({ [symbol]: row }, symbol), 2);
  return {
    ...priceFields(row, symbol),
    change24h: change, // older name: percent
    change24hPct: change,
    open24h: price(row?.["24h_open"]),
    high24h: price(row?.["24h_high"]),
    low24h: price(row?.["24h_low"]),
    ...fundingFields(row, periodH),
  };
}

/** GET /funding-rate */
export function fundingReply(row, symbol, periodH) {
  const f = fundingFields(row, periodH);
  return {
    symbol,
    ...f,
    fundingRatePct: f.fundingRate == null ? null : `${(f.fundingRate * 100).toFixed(6)}%`, // older name: text, per payment
    estFundingRate: f.estFundingRatePerInterval, // older name
  };
}
