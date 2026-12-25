// A coin's fee beside its top wallets, in Every market and its sheet. Run: node --test app/lib/crowdBoard.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { TABLE_COLUMNS } from "./marketTable.mjs";
import { HIGH_FEE_PCT_YR, NO_READ, RANGE_NOTE, TAG_TEXT, feeHistory, feeRow, feeRank, feeSchedule, rankText, rowTag, tagLine } from "./crowdBoard.mjs";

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
const by = (walletsRead = true) => Object.fromEntries(TABLE.rows.map((r) => [r.coin, feeRow(r, walletsRead)]));

test("a row's fee and wallets in words; unread is never 0", () => {
  const r = by();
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
  const r = by();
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

test("the one word beside a row's price: Divergent, else today's headlines, else nothing", () => {
  const r = by(), text = (c, news = 0, x = r[c]) => rowTag({ coin: c, news }, x)?.text ?? null;
  assert.equal(text("TRX", 4), "Divergent", "it comes before the news");
  assert.equal(text("PEPE"), null, "Same side is said in the sheet, not on the row");
  assert.equal(text("BTC", 4), "4 news");
  assert.deepEqual([text("BTC"), text("BTC", null)], [null, null], "none and unread are both no tag (the footer names what didn’t load)");
  assert.equal(text("TRX", 0, by(false).TRX), null, "the wallets didn’t load: no side is claimed");
  assert.equal(by(false).TRX.walletsText, "unread");
});

test("a coin listed only under a venue name keeps its short name and reads its own market", () => {
  const r = feeRow({ coin: "KORU", symbol: "PERP_KORU_USDC_mythos", funding8hPct: -0.29985, fundingPeriodH: 8, oiUsd: 40_352, volUsd: 35_824, smart: null });
  assert.deepEqual([r.key, r.label, r.symbol, r.paysText], ["KORU", "KORU", "PERP_KORU_USDC_mythos", "shorts pay 328%/yr"]);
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
  const xau = by().XAU;
  const h = feeHistory(hist(Array.from({ length: 100 }, (_, i) => (i === 0 ? 0.00023364 : 0.00005 + i / 1e6)), 4));
  const lines = Object.fromEntries(feeSchedule(xau, { live: { next_funding_time: T0 + 4 * HOUR, est_funding_rate: 0.0002 }, history: h, now: T0 + 2.5 * HOUR }).map((l) => [l.label, l.value]));
  assert.equal(lines.Charged, "every 4 hours");
  assert.equal(lines["Next charge"], "08:00 UTC · in 1h 30m");
  assert.equal(lines["Estimate for it"], "+0.0200% · longs pay");
  assert.equal(lines["On $1,000"], "a long pays about $1.40 a day", "0.0467% three times a day");
  assert.equal(lines["Last 17 days"], "+0.0051% to +0.0234% a charge");
  assert.equal(lines.Percentile, "99th of its own last 100 charges", "what Crowd printed on every row is said here");
  const bare = Object.fromEntries(feeSchedule(by().NEW, { now: T0 }).map((l) => [l.label, l.value]));
  assert.deepEqual([bare["Next charge"], bare["Estimate for it"], bare["On $1,000"]], ["unread", "unread", undefined]);
  const mythos = { ...xau, periodH: null };
  assert.equal(feeSchedule(mythos, { history: h, now: T0 })[0].value, "every 4 hours", "the market's own charges say how often");
  assert.equal(feeSchedule(mythos, { now: T0 })[0].value, "how often: unread", "never an assumed 8 hours");
});

test("facts, never a side to take", () => {
  const help = TABLE_COLUMNS.find((c) => c.id === "funding").help;
  for (const t of [help, NO_READ, RANGE_NOTE, ...Object.values(TAG_TEXT)]) assert.doesNotMatch(t, /buy|sell|should|\bedge\b|fade|overcrowd/i);
  assert.match(help, /aren’t measured/);
});
