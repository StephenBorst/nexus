// Price + funding for every listed market (marketQuotes.mjs). Run: node --test app/lib/marketQuotes.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { marketQuotes, quoteOf, quoteStretched } from "./marketQuotes.mjs";
import { composeMarket } from "./marketRead.mjs";
import { marketSnapshot, marketTransitions } from "./marketAlerts.mjs";

const row = (symbol, o = {}) => ({ symbol, mark_price: 10, "24h_open": 8, last_funding_rate: 0.0001, open_interest: 1, ...o });
const P = { PERP_AVAX_USDC: 8, PERP_HYPE_USDC: 4, PERP_NATGAS_USDC_mythos: 8, PERP_XAU_USDC: 8 };

test("a thin market has a quote; the yearly figure uses the market's own funding period", () => {
  const q = marketQuotes([row("PERP_AVAX_USDC"), row("PERP_HYPE_USDC")], P);
  assert.deepEqual(q[0], { coin: "AVAX", symbol: "PERP_AVAX_USDC", price: 10, change24hPct: 25, rate: 0.0001, fundingAnnualPct: 10.95 });
  assert.equal(q[1].fundingAnnualPct, 21.9, "paid every 4 h = twice the 8 h figure");
});

test("an unread period or rate gives no yearly figure, never an assumed one; no price = no quote", () => {
  assert.equal(marketQuotes([row("PERP_AVAX_USDC")], null)[0].fundingAnnualPct, null);
  assert.equal(marketQuotes([row("PERP_AVAX_USDC", { last_funding_rate: null })], P)[0].fundingAnnualPct, null);
  assert.equal(marketQuotes([row("PERP_AVAX_USDC", { "24h_open": 0 })], P)[0].change24hPct, null);
  assert.deepEqual(marketQuotes([row("PERP_AVAX_USDC", { mark_price: 0 }), row("SPOT_ETH_USDC")], P), []);
  assert.deepEqual(marketQuotes(null, P), []);
});

test("the plain market wins; a venue-only coin uses its one venue market, two = neither", () => {
  const q = { quotes: marketQuotes([row("PERP_XAU_USDC_mythos", { mark_price: 99 }), row("PERP_XAU_USDC"), row("PERP_NATGAS_USDC_mythos"), row("PERP_ZZ_USDC_mythos"), row("PERP_ZZ_USDC_other")], P) };
  assert.equal(quoteOf(q, "XAU").price, 10);
  assert.equal(quoteOf(q, "NATGAS").symbol, "PERP_NATGAS_USDC_mythos");
  assert.equal(quoteOf(q, "ZZ"), null);
  assert.equal(quoteOf({ markets: [] }, "XAU"), null);
});

test("stretched = outside the range AND past 12%/yr; past the floor with no range read = unknown, not false", () => {
  assert.equal(quoteStretched({ fundingAnnualPct: 30 }, true), true);
  assert.equal(quoteStretched({ fundingAnnualPct: -30 }, false), false);
  assert.equal(quoteStretched({ fundingAnnualPct: 5 }, true), false);
  assert.equal(quoteStretched({ fundingAnnualPct: 30 }, null), null);
  assert.equal(quoteStretched({ fundingAnnualPct: null }, true), null);
});

test("the coin panel reads a coin the board skipped, and says where its funding sits", () => {
  const read = (annual, outside) => {
    const m = composeMarket({ coin: "AVAX", mispriced: { markets: [], quotes: [{ coin: "AVAX", price: 12.5, change24hPct: 3, fundingAnnualPct: annual }] }, outside });
    return { m, line: m.lenses.find((l) => l.id === "funding").line };
  };
  const a = read(9.7, false);
  assert.equal(a.line, "Longs pay 9.7%/yr, within its own range.");
  assert.deepEqual([a.m.price, a.m.change24hPct, a.m.facts.fundAnnual, a.m.facts.stretched], [12.5, 3, 9.7, false]);
  assert.equal(read(5, true).line, "Longs pay 5.0%/yr, outside its usual range but small.");
  assert.match(read(-40, true).line, /^Shorts pay 40\.0%\/yr, stretched past its own range\. The fade \(long\)/);
  assert.equal(read(40, null).line, "Longs pay 40.0%/yr. Its usual range wasn’t read.");
  assert.equal(read(40, null).m.facts.stretched, null);
  assert.equal(read(null, true).line, "Unread right now.");
});

test("alerts: a coin the board skipped can fire; the first look after a blind one is a baseline, never a burst", () => {
  const board = (f) => ({ mispriced: { markets: [], quotes: [{ coin: "AVAX", price: 1, fundingAnnualPct: f }] } });
  const calm = marketSnapshot("AVAX", board(8));
  const hot = marketSnapshot("AVAX", { ...board(40), outside: { AVAX: true } });
  assert.deepEqual([calm.stretched, calm.fundAnnual, hot.stretched, hot.fundAnnual], [false, 8, true, 40]);
  assert.deepEqual(marketTransitions("AVAX", calm, hot).events, [{ kind: "FUNDING_STRETCH", coin: "AVAX", fundAnnual: 40 }]);
  const blind = { stretched: false, fundAnnual: null };
  const first = marketTransitions("AVAX", blind, hot);
  assert.deepEqual(first.events, []);
  assert.deepEqual([first.seen.stretched, first.seen.fundAnnual], [true, 40]);
  assert.equal(marketSnapshot("AVAX", { mispriced: { markets: [], quotes: [] } }).stretched, null, "not listed = unread, not calm");
});
