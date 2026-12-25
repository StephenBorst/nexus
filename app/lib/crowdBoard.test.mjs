// The Crowd board: one row a coin (borst 2026-12-24). Run: node --test app/lib/crowdBoard.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { CROWD_NOTE, HIGH_FEE_PCT_YR, crowdEmpty, crowdFilter, crowdRows, feeHistory, feeRank, feeSchedule, rankText, tagLine } from "./crowdBoard.mjs";

const T = (coin, fee, smart = null, o = {}) => ({ coin, funding8hPct: fee, fundingPeriodH: 8, oiUsd: 100_000, volUsd: 50_000, smart, ...o });
const TABLE = { unread: [], rows: [
  T("BTC", 0.01, { long: 2, short: 17, side: "SHORT" }, { oiUsd: 1e7 }),
  T("TRX", 0.0123, { long: 1, short: 3, side: "SHORT" }),
  T("PEPE", -0.0196, { long: 0, short: 5, side: "SHORT" }),
  T("XRP", 0.02, { long: 3, short: 3, side: "NONE" }),
  T("XAU", 0.0467, null, { fundingPeriodH: 4 }),
  T("BNB", 0, { long: 0, short: 6, side: "SHORT" }),
  T("NEW", null),
] };
const by = (rows) => Object.fromEntries(rows.map((r) => [r.key, r]));

test("one row a coin, the biggest fee first either way, an unread fee last", () => {
  const rows = crowdRows({ table: TABLE });
  assert.deepEqual(rows.map((r) => r.key), ["XAU", "XRP", "PEPE", "TRX", "BTC", "BNB", "NEW"]);
  const r = by(rows);
  assert.equal(r.TRX.feeText, "+0.0123%");
  assert.equal(r.TRX.paysText, "longs pay 13%/yr");
  assert.equal(r.PEPE.paysText, "shorts pay 21%/yr");
  assert.equal(r.BNB.paysText, "nobody pays");
  assert.deepEqual([r.NEW.feeText, r.NEW.paysText], ["—", "fee unread"], "unread is never 0");
  assert.equal(r.BTC.walletsText, "17S · 2L");
  assert.equal(r.XAU.walletsText, "none");
  assert.equal(r.XAU.every, "4h");
  assert.equal(r.BTC.every, null);
});

test("Divergent needs a high fee AND a wallet side: Orderly's base rate is no crowd", () => {
  const r = by(crowdRows({ table: TABLE }));
  assert.equal(HIGH_FEE_PCT_YR, 12);
  assert.equal(r.BTC.tag, null, "+0.01% per 8h is what every quiet coin pays");
  assert.equal(r.TRX.tag, "DIVERGENT", "longs pay, wallets short");
  assert.equal(r.PEPE.tag, "SAME", "shorts pay, wallets short");
  assert.equal(r.XRP.tag, null, "3 against 3 is no side");
  assert.equal(r.XAU.tag, null, "no tracked wallet on it");
  assert.equal(tagLine(r.TRX), "Longs are paying to stay in while most top wallets sit short.");
  assert.equal(tagLine(r.PEPE), "Shorts are paying, and most top wallets sit short with them.");
  assert.equal(tagLine(r.BTC), null);
});

test("the filters keep the order and say why they are empty", () => {
  const rows = crowdRows({ table: TABLE });
  assert.equal(crowdFilter(rows, "all").length, 7);
  assert.deepEqual(crowdFilter(rows, "divergent").map((r) => r.key), ["TRX"]);
  assert.deepEqual(crowdFilter(rows, "high").map((r) => r.key), ["XAU", "XRP", "PEPE", "TRX"]);
  assert.equal(crowdFilter(rows, "nope").length, 7);
  const calm = crowdRows({ table: { unread: [], rows: [T("BTC", 0.01)] } });
  assert.match(crowdEmpty(calm, "divergent"), /No coin right now/);
  assert.match(crowdEmpty(calm, "high"), /12% a year/);
  const noWallets = crowdRows({ table: { unread: ["smart"], rows: [T("BTC", 0.05)] } });
  assert.equal(noWallets[0].walletsText, "unread");
  assert.match(crowdEmpty(noWallets, "divergent"), /didn’t load/, "unread wallets are not 'nobody disagrees'");
  assert.match(crowdEmpty([], "all"), /Couldn’t load/);
});

test("the fee board adds the venue-suffixed markets, by the market's own symbol, and marks the coins with a full read", () => {
  const board = { markets: [
    { symbol: "PERP_SPY_USDC_mythos", coin: "SPY_USDC_MYTHOS", funding8hPct: 0.0156, oiUsd: 152_449 },
    { symbol: "PERP_TRX_USDC", coin: "TRX", funding8hPct: 0.5, oiUsd: 1, smartMoney: { side: "LONG", long: 9, short: 0 } },
  ] };
  const r = by(crowdRows({ table: TABLE, board }));
  assert.deepEqual([r.SPY_USDC_MYTHOS.label, r.SPY_USDC_MYTHOS.symbol, r.SPY_USDC_MYTHOS.fullRead], ["SPY", "PERP_SPY_USDC_mythos", true]);
  assert.deepEqual([r.TRX.feeText, r.TRX.fullRead, r.BTC.fullRead], ["+0.0123%", true, false], "the table's row wins; one row a coin");
  assert.equal(by(crowdRows({ board })).TRX.tag, "SAME", "the table unread: the fee board still draws, by the same 2x rule");
  assert.deepEqual(crowdRows({}), []);
});

const HOUR = 3_600_000, T0 = Date.UTC(2026, 11, 24, 4);
const hist = (rates, h = 8) => rates.map((r, i) => ({ funding_rate: r, funding_rate_timestamp: T0 - i * h * HOUR, next_funding_time: T0 - (i - 1) * h * HOUR }));

test("the percentile: the latest charge among the coin's own; ties count half; short or unread history says so", () => {
  const up = feeHistory(hist(Array.from({ length: 100 }, (_, i) => (100 - i) / 1e6)));
  assert.equal(feeRank(up), 99, "the highest yet, never '100th'");
  assert.equal(rankText(up), "99th pct");
  assert.equal(up.days, 33);
  assert.equal(feeRank(feeHistory(hist(Array(60).fill(0.0001)))), 50, "always the same charge = the middle, not the top");
  assert.equal(rankText(feeHistory(hist([0.1, 0.2]))), "short history");
  assert.equal(rankText(undefined), "—", "still reading: a quiet dash, never dots in a column of numbers");
  assert.equal(rankText(null), "rank unread");
  assert.equal(feeHistory([]), null);
  assert.equal(feeHistory([{ funding_rate: null, funding_rate_timestamp: 1 }]), null, "a missing rate is not 0");
  const of = (k) => rankText({ rates: [k, ...Array.from({ length: 199 }, (_, i) => i)] });
  assert.match(of(21.5), /^\d+(st|nd|rd|th) pct$/);
  assert.deepEqual([1, 2, 3, 11, 21].map((p) => rankText({ rates: [p - 1.5, ...Array.from({ length: 99 }, (_, i) => i)] })), ["1st pct", "2nd pct", "3rd pct", "11th pct", "21st pct"]);
});

test("the schedule: how often, when next, the estimate, what $1,000 costs a day, the range", () => {
  const xau = by(crowdRows({ table: TABLE })).XAU;
  const h = feeHistory(hist(Array.from({ length: 100 }, (_, i) => (i === 0 ? 0.00023364 : 0.00005 + i / 1e6)), 4));
  const lines = Object.fromEntries(feeSchedule(xau, { live: { next_funding_time: T0 + 4 * HOUR, est_funding_rate: 0.0002 }, history: h, now: T0 + 2.5 * HOUR }).map((l) => [l.label, l.value]));
  assert.equal(lines.Charged, "every 4 hours");
  assert.equal(lines["Next charge"], "08:00 UTC · in 1h 30m");
  assert.equal(lines["Estimate for it"], "+0.0200% · longs pay");
  assert.equal(lines["On $1,000"], "a long pays about $1.40 a day", "0.0467% three times a day");
  assert.equal(lines["Last 17 days"], "+0.0051% to +0.0234% a charge");
  const bare = Object.fromEntries(feeSchedule(by(crowdRows({ table: TABLE })).NEW, { now: T0 }).map((l) => [l.label, l.value]));
  assert.deepEqual([bare["Next charge"], bare["Estimate for it"], bare["On $1,000"]], ["unread", "unread", undefined]);
  const mythos = { ...xau, periodH: null };
  assert.equal(feeSchedule(mythos, { history: h, now: T0 })[0].value, "every 4 hours", "the market's own charges say how often");
  assert.equal(feeSchedule(mythos, { now: T0 })[0].value, "how often: unread", "never an assumed 8 hours");
});

test("facts, never a side to take", () => {
  assert.doesNotMatch(CROWD_NOTE, /buy|sell|should|edge|fade|overcrowd/i);
  assert.match(CROWD_NOTE, /aren’t measured/);
});
