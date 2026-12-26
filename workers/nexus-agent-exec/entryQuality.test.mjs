import test from "node:test";
import assert from "node:assert/strict";
import { marketRefusal, bookOf, maxLeverage, accountOf, liquidationPrice, liquidationRefusal } from "./entryQuality.mjs";
import { bracketLiqEst } from "../../app/lib/bracketLiqEst.mjs";

const reply = (mid, half, q = 100) => ({ success: true, data: { asks: [{ price: mid + half, quantity: q }], bids: [{ price: mid - half, quantity: q }] } });
const ask = (o = {}) => marketRefusal({ coin: "X", mark: 100, notional: 1000, row: { index_price: 100, "24h_amount": 1e6 }, book: bookOf(reply(100, 0.05)), ...o });

test("a fit market passes; every bound is where it says", () => {
  assert.equal(ask(), null);
  assert.equal(ask({ book: bookOf(reply(100, 0.149)) }), null, "29.8 bps apart"); assert.equal(ask({ book: bookOf(reply(100, 0.151)) }).by, "spread");
  assert.equal(ask({ row: { index_price: 97.2, "24h_amount": 1e6 } }), null); assert.equal(ask({ row: { index_price: 97, "24h_amount": 1e6 } }).by, "price_check");
  assert.equal(ask({ row: { index_price: 100, "24h_amount": 20_000 } }), null, "exactly 5% of the day"); assert.equal(ask({ row: { index_price: 100, "24h_amount": 19_999 } }).by, "volume");
  assert.equal(ask({ notional: 100, row: { index_price: 100, "24h_amount": 9_999 } }).by, "volume");
  assert.equal(ask({ dayUsd: 60_000 }).by, "volume", "a ladder counts whole");
});
test("depth is asked both ways: easy to get into and impossible to leave is refused", () => {
  const book = (bidQ, askQ) => bookOf({ success: true, data: { asks: [{ price: 100.05, quantity: askQ }], bids: [{ price: 99.95, quantity: bidQ }] } });
  assert.equal(ask({ book: book(100, 100) }), null); assert.equal(ask({ book: book(1, 100) }).by, "depth"); assert.equal(ask({ book: book(100, 1) }).by, "depth");
});
test("anything unread is a refusal, never a pass", () => {
  assert.equal(ask({ book: null }).by, "book_unread"); assert.equal(ask({ row: null }).by, "price_unread"); assert.equal(ask({ mark: NaN }).by, "price_unread");
  for (const v of [null, undefined, "", "x"]) assert.equal(ask({ row: { index_price: 100, "24h_amount": v } }).by, "volume_unread");
  for (const r of [null, {}, { success: false }, { success: true, data: {} }, { success: true, data: { asks: [], bids: [] } }, reply(100, -1)]) assert.equal(bookOf(r), null);
});
test("the most leverage a market allows", () => {
  for (const [imr, top] of [[0.01, 100], [0.05, 20], [0.1, 10], [0.2, 5], [0, null], [undefined, null], ["x", null]]) assert.equal(maxLeverage({ base_imr: imr }), top);
});
test("the account: other cross trades keep their margin, isolated ones don't count, one unread row = unread", () => {
  const row = (o) => ({ symbol: "A", position_qty: -2, mark_price: 100, mmr: 0.05, ...o }), of = (rows, c = 500) => accountOf({ success: true, data: { total_collateral_value: c, rows } });
  assert.deepEqual(of([row(), row({ margin_mode: "ISOLATED" }), row({ position_qty: 0, mmr: null })]), { collateral: 500, held: 10 });
  assert.equal(of([row({ mmr: null })]), null); assert.equal(of([], null), null); assert.equal(accountOf({ success: false }), null); assert.equal(accountOf({ success: true, data: {} }), null);
});
test("the liquidation estimate is the Bracket Ticket's (Orderly's own formula), 1,500 seeded accounts", () => {
  let s = 11, prices = 0; const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  for (let i = 0; i < 1500; i++) {
    const mark = 10 ** (r() * 5 - 1), notional = 50 + r() * 20_000, direction = r() < 0.5 ? "LONG" : "SHORT", collateral = notional * (0.05 + r() * 1.3);
    const info = { base_imr: [0.01, 0.05, 0.1][Math.floor(r() * 3)], imr_factor: r() * 3e-6 }; info.base_mmr = info.base_imr * 0.55;
    const rows = r() < 0.5 ? [] : [{ symbol: "PERP_BTC_USDC", position_qty: r() - 0.5, mark_price: 1000, mmr: 0.01 }];
    const theirs = bracketLiqEst({ symbol: "S", plan: { symbol: "S", side: direction, qty: notional / mark }, mark, rules: info, totalCollateral: collateral, rows });
    const ours = liquidationPrice({ direction, mark, notional, info, account: accountOf({ success: true, data: { total_collateral_value: collateral, rows } }) });
    if (theirs.state === "none") { assert.equal(ours, 0, `case ${i}`); continue; }
    prices++; assert.ok(Math.abs(ours / theirs.price - 1) < 0.002, `case ${i}: ${ours} vs ${theirs.price}`);
  }
  assert.ok(prices > 700, String(prices));
  assert.equal(liquidationPrice({ direction: "LONG", mark: 100, notional: 100, info: {}, account: { collateral: 1, held: 0 } }), null);
});
test("the stop has to come well before liquidation, on both sides", () => {
  const f = (direction, stop, liq) => liquidationRefusal({ coin: "X", direction, mark: 100, stop, liq })?.by ?? null;
  assert.equal(f("LONG", 94, 90), null); assert.equal(f("LONG", 90.5, 90), "liquidation"); assert.equal(f("LONG", 89, 90), "liquidation");
  assert.equal(f("SHORT", 106, 110), null); assert.equal(f("SHORT", 111, 110), "liquidation");
  assert.equal(f("LONG", 94, 0), null); assert.equal(f("LONG", 94, null), "liq_unread"); assert.equal(f("LONG", 94, 100), "liquidation");
});
