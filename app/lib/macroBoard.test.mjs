import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BET_ENDING_MS, LATER_MS, TOUCH_NOTE, endingWords, macroRows, macroUnread, priceBets, settledWords } from "./macroBoard.mjs";
import { macroTradeHref, parseTradeHandoff } from "./tradeHandoff.mjs";

const code = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
const NOW = Date.parse("2026-12-31T21:25:00Z"), H = 3_600_000;
// as both routes served them on 2026-12-31
const FED = "Will the Fed increase interest rates by 25 bps after the January 2027 meeting?";
const fedAt = Date.parse("2027-01-28T04:59:00Z");
const calendar = { unread: [], events: [
  { kind: "MACRO", at: Date.parse("2027-01-07T13:30:00Z"), title: "Unemployment Claims", impact: "Medium", forecast: null, previous: null },
  { kind: "MARKET", at: fedAt, title: FED, category: "RATES", yesPct: 90.5, coins: ["BTC", "SPX500", "NAS100"] }] };
const impact = (coin) => ({ coin, market: `PERP_${coin}_USDC`, direction: "SHORT", rationale: "risk-off backdrop", thesis: null });
const catalysts = { catalysts: [
  { question: FED, yesProbPct: 90.5, volumeUsd: 9651134, endDate: "2027-01-28T04:59:00Z", impacts: ["BTC", "SPX500", "NAS100"].map(impact) },
  { question: "Will China invade Taiwan by December 31, 2027?", yesProbPct: 10.5, volumeUsd: 5493107, endDate: "2028-01-01T04:59:00Z", impacts: ["BTC", "SPX500"].map(impact) }] };

test("an event on both boards is one row; the calendar's own rows stay; the far one is Later", () => {
  const { soon, later } = macroRows(calendar, catalysts, NOW);
  assert.deepEqual(soon.map((r) => r.title), ["Unemployment Claims", FED]);
  assert.equal(soon[1].volumeUsd, 9651134, "what only the other board knew");
  assert.deepEqual(soon[1].markets.map((m) => m.symbol), ["PERP_BTC_USDC", "PERP_SPX500_USDC", "PERP_NAS100_USDC"]);
  assert.deepEqual(later.map((r) => r.title), ["Will China invade Taiwan by December 31, 2027?"]);
  assert.ok(later[0].at > NOW + LATER_MS);
});

test("no side survives the merge: the board's untested SHORT never reaches a row, a link or the page", () => {
  const { soon, later } = macroRows(calendar, catalysts, NOW);
  assert.doesNotMatch(JSON.stringify([...soon, ...later]), /SHORT|LONG|risk-off|direction/);
  const href = macroTradeHref("PERP_BTC_USDC");
  assert.match(href, /^\/perp\/PERP_BTC_USDC\?/);
  const h = parseTradeHandoff(href.split("?")[1]);
  assert.equal(h.side, null);
  assert.equal(h.label, "Boards · Macro");
  const page = code("../pages/lab/MacroBoard.tsx");
  assert.doesNotMatch(page, /direction|sideColor|LONG|SHORT|rationale|draftCatalyst/);
  assert.match(page, /to=\{macroTradeHref\(m\.symbol\)\}/);
  assert.match(TOUCH_NOTE, /isn’t measured/);
});

test("one board down still draws the other, and the one that failed is named once", () => {
  assert.equal(macroRows(null, catalysts, NOW).soon.length, 1);
  assert.deepEqual(macroRows(calendar, null, NOW).soon[1].markets.map((m) => m.coin), ["BTC", "SPX500", "NAS100"]);
  assert.deepEqual(macroUnread(null, catalysts), ["macro"]);
  assert.deepEqual(macroUnread({ events: [], unread: ["markets", "bls"] }, null), ["markets", "bls"]);
  assert.deepEqual(macroUnread(undefined, undefined), [], "still reading is not unread");
  assert.deepEqual(macroRows(undefined, undefined, NOW), { soon: [], later: [] });
});

test("an event already closed, undated or untitled is left out", () => {
  const c = (o) => ({ question: "Q", yesProbPct: 5, endDate: "2027-01-05T00:00:00Z", impacts: [], ...o });
  assert.equal(macroRows(null, { catalysts: [c({ endDate: "2026-12-30T00:00:00Z" }), c({ endDate: null }), c({ question: " " })] }, NOW).soon.length, 0);
  assert.equal(macroRows(null, { catalysts: [c({}), c({})] }, NOW).soon.length, 1, "the same event twice in one feed is one row");
});

const bet = (o) => ({ symbol: "PERP_BTC_USDC", markPrice: 49374, forecastProbPct: 30, endDate: new Date(NOW + 5 * 24 * H).toISOString(), ...o });
test("price bets: live, ending within a day (folded), all but settled (left out and counted), never lost", () => {
  const soon = new Date(NOW + BET_ENDING_MS).toISOString();
  const r = priceBets([bet({ id: 1 }), bet({ id: 2, endDate: soon }), bet({ id: 3, forecastProbPct: 0.3 }), bet({ id: 4, forecastProbPct: 99.7 }), bet({ id: 5, forecastProbPct: 0.4 }),
    bet({ id: 6, markPrice: null }), bet({ id: 7, endDate: new Date(NOW - H).toISOString() }), bet({ id: 8, endDate: null })], NOW);
  assert.deepEqual(r.live.map((m) => m.id), [1, 5, 8]);
  assert.deepEqual(r.ending.map((m) => m.id), [2]);
  assert.equal(r.settled, 2);
  assert.equal(endingWords(1), "1 price bet ends within 24 hours");
  assert.equal(endingWords(2), "2 price bets end within 24 hours");
  assert.match(settledWords(28), /^28 price bets left out: the crowd has all but settled them/);
  assert.equal(settledWords(0), "");
  assert.deepEqual(priceBets(null, NOW), { live: [], ending: [], settled: 0 });
});

test("the page: one read of each board through the shared feed, Q Signals is one line at the foot", () => {
  const page = code("../pages/lab/MacroBoard.tsx");
  assert.doesNotMatch(page, /fetch\(|sharedJson/);
  assert.equal(page.split("onClick={onOpenQ}").length - 1, 1);
  assert.ok(page.indexOf("<ForecastDivergence") < page.indexOf("onClick={onOpenQ}"));
});
