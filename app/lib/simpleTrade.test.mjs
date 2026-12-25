import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SOCKET_FRESH_MS, change24h, headerMark, marketName, marketRows, marketStats, money, positionCard, positionCards, positionsNote } from "./simpleTrade.mjs";
import { TRADING_ENABLED } from "./bracketView.mjs";
import { tickPrice as viaBracket } from "./bracketView.mjs";
import { tickPrice } from "./tickPrice.mjs";

const NOW = 1_800_000_000_000;
const pos = (o = {}) => ({ symbol: "PERP_ETH_USDC", position_qty: 2, mark_price: 1500, average_open_price: 1400, est_liq_price: 1000, leverage: 5, margin_mode: "CROSS", unrealized_pnl_ROI: 0.3571, ...o });

test("one price: the socket's mark while it is talking, else the public read, never an old socket over a fresh read", () => {
  const row = { mark_price: 1501 };
  assert.equal(headerMark({ socket: 1500, socketAt: NOW - 1000, row, now: NOW }), 1500);
  assert.equal(headerMark({ socket: 1400, socketAt: NOW - SOCKET_FRESH_MS - 1, row, now: NOW }), 1501);
  assert.equal(headerMark({ socket: 1400, socketAt: null, row, now: NOW }), 1501);
  assert.equal(headerMark({ socket: undefined, socketAt: NOW, row: undefined, now: NOW }), null);
  assert.equal(headerMark({ socket: 0, socketAt: NOW, row: { mark_price: 0 }, now: NOW }), null, "never $0");
});

test("the 24h change is signed, coloured by its own sign, and unread is a dash", () => {
  const at = (o, c) => change24h({ "24h_open": o, "24h_close": c });
  assert.deepEqual(at(100, 103.62), { text: "+3.62%", tone: "up" });
  assert.deepEqual(at(100, 97), { text: "−3.00%", tone: "down" });
  assert.deepEqual(at(100, 100.001), { text: "0.00%", tone: "flat" });
  for (const r of [undefined, {}, { "24h_open": 0, "24h_close": 5 }]) assert.deepEqual(change24h(r), { text: "—", tone: "flat" });
});

test("the market list: busiest first, search by ticker, an exact match on top, the venue suffix never printed", () => {
  const row = (symbol, amount, mark = 2.5) => [symbol, { symbol, mark_price: mark, "24h_amount": amount, "24h_open": 2, "24h_close": 2.5 }];
  const rows = Object.fromEntries([row("PERP_ETH_USDC", 5), row("PERP_BTC_USDC", 9), row("PERP_ETHFI_USDC", 50), row("PERP_NATGAS_USDC_mythos", 1), row("PERP_DEAD_USDC", 99, 0)]);
  const names = (query) => marketRows(rows, { query }).map((r) => r.coin);
  assert.deepEqual(names(""), ["ETHFI", "BTC", "ETH", "NATGAS"], "a market with no price is left out");
  assert.deepEqual(names("eth"), ["ETH", "ETHFI"]);
  assert.deepEqual(names(" eth-perp "), ["ETH", "ETHFI"]);
  assert.deepEqual(names("zzz"), []);
  assert.equal(marketRows(rows, { query: "natgas" })[0].symbol, "PERP_NATGAS_USDC_mythos", "a pick opens the listed market exactly");
  assert.equal(marketName("PERP_NATGAS_USDC_mythos"), "NATGAS-PERP");
  assert.equal(marketRows(rows, { ticks: { PERP_BTC_USDC: 0.1 }, query: "btc" })[0].price, "$2.5");
  assert.deepEqual(marketRows(undefined), []);
});

test("a position card: P&L at the mark, signed both ways, and a side is a word", () => {
  const long = positionCard(pos(), { tick: 0.01 });
  assert.deepEqual([long.side, long.terms, long.pnl, long.pnlTone, long.pnlPct], ["Long", "5×", "+$200.00", "up", "+35.7%"]);
  assert.deepEqual(long.facts.map((f) => [f.label, f.value]), [["Size", "$3,000"], ["Entry", "$1,400.00"], ["Liquidation", "$1,000.00"]]);
  assert.equal(long.facts[2].note, "33.3% away");
  const short = positionCard(pos({ position_qty: -2, est_liq_price: 2000, unrealized_pnl_ROI: -0.3571, margin_mode: "ISOLATED" }), { tick: 0.01 });
  assert.deepEqual([short.side, short.terms, short.pnlTone, short.pnlPct], ["Short", "5× · isolated", "down", "−35.7%"]);
  assert.match(short.pnl, /^[−-]\$200/);
  const flat = positionCard(pos({ mark_price: 1400 }));
  assert.deepEqual([flat.pnlTone, flat.pnlPct], ["flat", null], "$0 is neither green nor red");
  const unread = positionCard(pos({ average_open_price: null, est_liq_price: null }));
  assert.deepEqual([unread.pnl, unread.pnlTone, unread.facts[1].value, unread.facts[2].value, unread.facts[2].note], ["—", "flat", "—", "—", null]);
  assert.equal(positionCard(pos({ position_qty: 0 })), null);
});

test("the card says what the position costs to hold", () => {
  const funding = { rate: 0.0001, periodH: 8 };
  assert.equal(positionCard(pos(), { funding }).funding, "Funding: you pay about $0.90 a day");
  assert.equal(positionCard(pos({ position_qty: -2 }), { funding }).funding, "Funding: you earn about $0.90 a day");
  assert.equal(positionCard(pos()).funding, "Funding —");
  assert.equal(positionCards([pos()], { funding: { [pos().symbol]: funding } })[0].funding, "Funding: you pay about $0.90 a day");
});

test("close to liquidation is said on the card, the most serious line only", () => {
  assert.equal(positionCard(pos({ est_liq_price: 1450 })).flag.level, "warn");
  assert.equal(positionCard(pos({ est_liq_price: 1380 })).flag.level, "watch");
  assert.equal(positionCard(pos({ est_liq_price: 1450 })).stop.label, "Set a stop", "the button to set one shows whatever the line says");
  assert.equal(positionCard(pos({ full_tp_sl: { sl_trigger_price: 1300 } })).stop.label, "Move stop");
});

test("no stop: until liquidation when there is one, and nothing at all when there isn't", () => {
  assert.match(positionCard(pos({ est_liq_price: 1000 })).flag.text, /^No stop resting on ETH\. The loss is open until liquidation \(about \$[\d,.]+\)\.$/);
  assert.equal(positionCard(pos({ est_liq_price: null })).flag.text, "No stop resting on ETH, so nothing limits the loss.");
});

test("the market on screen comes first, then the biggest; closed rows drop out", () => {
  const rows = [pos({ symbol: "PERP_SOL_USDC", position_qty: 1, mark_price: 60 }), pos({ symbol: "PERP_BTC_USDC", position_qty: 1, mark_price: 47000 }), pos(), pos({ symbol: "PERP_X_USDC", position_qty: 0 })];
  assert.deepEqual(positionCards(rows, { symbol: "PERP_SOL_USDC" }).map((c) => c.coin), ["SOL", "BTC", "ETH"]);
  assert.deepEqual(positionCards(null), []);
});

test("not enabled, reading, unread and flat are four different lines; with no wallet the block is off the page", () => {
  const on = { status: TRADING_ENABLED, loading: false, rows: [], count: 0 };
  const lines = [positionsNote({ ...on, status: TRADING_ENABLED - 1 }), positionsNote({ ...on, loading: true }), positionsNote({ ...on, rows: null }), positionsNote(on)];
  assert.equal(new Set(lines).size, 4);
  assert.equal(lines[3], "No open positions.");
  assert.equal(positionsNote({ ...on, status: -1 }), "No open positions.", "a phone linked by QR trades with no wallet connected");
  assert.match(lines[2], /Couldn’t read/);
  assert.equal(positionsNote({ ...on, rows: [{}], count: 1 }), null);
  assert.match(readFileSync(new URL("../pages/perp/SimplePositions.tsx", import.meta.url), "utf8"), /if \(!address\) return null;/);
});

test("the screens format nothing, green / red is a tone the rules set, and the ticket prints prices with the same function", () => {
  for (const f of ["SimpleView", "SimplePositions", "MarketPicker"]) {
    const s = readFileSync(new URL(`../pages/perp/${f}.tsx`, import.meta.url), "utf8");
    assert.doesNotMatch(s, /Math\.|toFixed|toLocaleString/, f);
    assert.doesNotMatch(s, /C\.pos|C\.neg|#[0-9a-f]{3,6}\b/i, `${f}: colour comes from the tone only`);
  }
  assert.equal(viaBracket, tickPrice);
});

test("the line under the chart: volume, open interest at the mark, funding per market period with its countdown; unread is a dash", () => {
  const row = { "24h_amount": 4_512_695, open_interest: "1558.9163", mark_price: 1571.96, est_funding_rate: 0.000038, next_funding_time: NOW + 100 * 60_000 };
  const line = (r, i) => marketStats(r, i, NOW).map((s) => [s.label, s.value, s.then].filter(Boolean).join(" "));
  assert.deepEqual(line(row, { funding_period: 8 }), ["24h vol $4.51M", "OI $2.45M", "Funding/8h +0.0038% in 1h 40m"]);
  assert.deepEqual(line(row, { funding_period: 4 })[2], "Funding/4h +0.0038% in 1h 40m");
  assert.deepEqual(line(row, { funding_period: 2 })[2], "Funding/2h +0.0038% in 1h 40m");
  assert.deepEqual(line(row, { funding_period: 1 })[2], "Funding/1h +0.0038% in 1h 40m");
  assert.deepEqual(line({ ...row, next_funding_time: NOW - 1 }, { funding_period: 8 })[2], "Funding/8h +0.0038% due now");
  assert.deepEqual(line(undefined, undefined), ["24h vol —", "OI —", "Funding —"]);
  assert.deepEqual([null, "", -1, 0, 950, 812_400, 3.21e9].map(money), ["—", "—", "—", "$0", "$950", "$812K", "$3.21B"]);
});
