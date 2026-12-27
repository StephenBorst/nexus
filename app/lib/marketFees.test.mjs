// The account's fee on THIS market: crypto or RWA (borst 2026-12-26). Run: node --test app/lib/marketFees.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { marketFees } from "./marketFees.mjs";
import { accountTakerBps } from "./bracketNetRR.mjs";
import { bracketLiqEst } from "./bracketLiqEst.mjs";
import { maxOrderQty, simpleTicket } from "./simpleTicket.mjs";
import { breakevenPrice } from "./simpleStop.mjs";
import { positionCards } from "./simpleTrade.mjs";

const ETH = "PERP_ETH_USDC", NVDA = "PERP_NVDA_USDC", QQQ = "PERP_QQQ_USDC_mythos", XAUT = "PERP_XAUT_USDC_mythos";
const list = { [NVDA]: { symbol: NVDA, status: "close" }, [QQQ]: { symbol: QQQ, status: "open" } }; // Orderly's list, as the SDK keys it
const crypto = { futures_taker_fee_rate: 5, futures_maker_fee_rate: 2 };
const both = { ...crypto, rwa_taker_fee_rate: 8, rwa_maker_fee_rate: 3 };
const rules = { quote_tick: 0.01, base_tick: 0.001, base_min: 0.001, base_max: 5000, min_notional: 10, price_range: 0.03, price_scope: 0.6, base_imr: 0.05, base_mmr: 0.025, imr_factor: 0 };

test("a market on Orderly's list pays the RWA rate, any other the crypto one, open or closed", () => {
  assert.deepEqual(marketFees(both, NVDA, list), { taker: 8, maker: 3 }, "a closed session changes nothing");
  assert.deepEqual(marketFees(both, QQQ, list), { taker: 8, maker: 3 }, "a venue market, by its full name");
  assert.deepEqual(marketFees(both, "PERP_QQQ_USDC", list), { taker: 5, maker: 2 }, "never matched by coin");
  assert.deepEqual(marketFees(both, ETH, list), { taker: 5, maker: 2 });
  assert.deepEqual(marketFees(both, XAUT, list), { taker: 5, maker: 2 }, "a gold token isn't on the list");
  assert.deepEqual(marketFees(both, "PERP_NEW_USDC", { ...list, PERP_NEW_USDC: {} }), { taker: 8, maker: 3 }, "a new listing needs no change here");
  assert.deepEqual(marketFees({ ...both, rwa_taker_fee_rate: "2.5", rwa_maker_fee_rate: -0.1 }, NVDA, list), { taker: 2.5, maker: -0.1 }, "text and a maker rebate");
  assert.deepEqual(marketFees({ ...both, rwa_taker_fee_rate: 0 }, NVDA, list), { taker: 0, maker: 3 }, "a stated 0 is a rate");
});

test("no RWA rate on the account: the crypto one, each side on its own; nothing at all is unread, never 0", () => {
  for (const gone of [undefined, null, "", "abc", NaN, true]) {
    assert.deepEqual(marketFees({ ...both, rwa_taker_fee_rate: gone, rwa_maker_fee_rate: gone }, NVDA, list), { taker: 5, maker: 2 }, String(gone));
  }
  assert.deepEqual(marketFees({ ...both, rwa_taker_fee_rate: null }, NVDA, list), { taker: 5, maker: 3 });
  for (const markets of [list, {}, null, undefined]) for (const info of [null, undefined, {}]) {
    assert.deepEqual(marketFees(info, NVDA, markets), { taker: null, maker: null });
  }
  assert.deepEqual(marketFees({ rwa_taker_fee_rate: 8 }, ETH, list), { taker: null, maker: null }, "a crypto market never borrows the RWA rate");
});

test("until the list is read, the higher of the two: no fee understated, whichever kind the market turns out to be", () => {
  const cheap = { ...crypto, rwa_taker_fee_rate: 1, rwa_maker_fee_rate: 0 };
  for (const unread of [null, undefined]) for (const s of [ETH, NVDA]) {
    assert.deepEqual(marketFees(both, s, unread), { taker: 8, maker: 3 });
    assert.deepEqual(marketFees(cheap, s, unread), { taker: 5, maker: 2 });
    assert.deepEqual(marketFees(crypto, s, unread), { taker: 5, maker: 2 });
  }
});

const ticket = (symbol, accountInfo, o = {}) => simpleTicket({
  symbol, side: "LONG", type: "MARKET", sizeText: "1000", currentLeverage: 5, marginMode: "CROSS", mark: 200, infos: { [symbol]: rules }, rwaMarkets: list,
  accountInfo, collateral: 500, positions: [], slippage: 1, waiting: null, ...o,
});
const fact = (t, label) => t.facts.find((f) => f.label === label).value;

test("Simple: fee, exits' P&L, max size and liquidation are the RWA rate's on NVDA and the crypto one's on ETH", () => {
  const wide = { ...crypto, rwa_taker_fee_rate: 50, rwa_maker_fee_rate: 20 }; // far apart, so a cent shows it
  const nvda = ticket(NVDA, wide, { slText: "190" }), eth = ticket(ETH, wide, { slText: "190" });
  assert.deepEqual([fact(nvda, "Est. fee"), fact(eth, "Est. fee")], ["$5.00", "$0.50"]);
  assert.deepEqual([nvda.sl.text, eth.sl.text], ["−$59.75", "−$50.98"], "the way out costs the same rate");
  const rest = { type: "LIMIT", priceText: "199" };
  assert.deepEqual([fact(ticket(NVDA, wide, rest), "Est. fee"), fact(ticket(ETH, wide, rest), "Est. fee")], ["$2.00", "$0.20"], "a resting limit pays the maker rate");
  // the same market with the RWA rate as its only rate = what the picker has to give
  const as = (r) => ({ futures_taker_fee_rate: r, futures_maker_fee_rate: r });
  assert.equal(fact(nvda, "Est. liq. price"), fact(ticket(NVDA, as(50)), "Est. liq. price"));
  assert.notEqual(fact(nvda, "Est. liq. price"), fact(eth, "Est. liq. price"));
  assert.equal(nvda.maxText, ticket(NVDA, as(50)).maxText);
  assert.notEqual(nvda.maxText, eth.maxText);
  assert.deepEqual(ticket(NVDA, crypto), ticket(NVDA, crypto, { rwaMarkets: {} }), "no RWA rate on the account: exactly the ticket as it was");
});

test("max size: a higher fee leaves less room, and an unread rate is still no size", () => {
  const max = (o) => maxOrderQty({ side: "LONG", symbol: NVDA, mark: 200, leverage: 5, collateral: 500, positions: [], infos: { [NVDA]: rules }, accountInfo: both, rwaMarkets: list, ...o });
  assert.ok(max({}) < max({ rwaMarkets: {} }));
  assert.equal(max({ accountInfo: crypto }), max({ rwaMarkets: {} }));
  assert.equal(max({ accountInfo: {} }), null);
});

test("Bracket Ticket: its rate and its liquidation estimate follow the market; the trust checks still apply to the one picked", () => {
  const read = (symbol, info = both, o = {}) => accountTakerBps({ connected: true, loading: false, info, symbol, rwaMarkets: list, ...o });
  assert.deepEqual([read(NVDA), read(ETH), read(NVDA, crypto)], [8, 5, 5]);
  assert.equal(read(NVDA, both, { connected: false }), null);
  assert.equal(read(NVDA, { ...both, rwa_taker_fee_rate: 900 }), null, "out of range = the stated estimate, not another rate");
  const liq = (symbol) => bracketLiqEst({ symbol, plan: { symbol, side: "LONG", qty: 5 }, mark: 200, rules, accountInfo: both, totalCollateral: 300, rows: [], takerFeeBps: read(symbol) }).price;
  assert.ok(liq(NVDA) > liq(ETH), "a bigger fee leaves less behind a long, so it liquidates sooner");
});

test("Breakeven: each open position's stop pays back its own market's fee", () => {
  const row = (symbol) => ({ symbol, position_qty: 2, mark_price: 210, average_open_price: 200, est_liq_price: null, margin_mode: "CROSS" });
  const rows = [row(ETH), row(NVDA)], ticks = { [ETH]: 0.01, [NVDA]: 0.01 };
  const takerBps = Object.fromEntries(rows.map((r) => [r.symbol, marketFees(both, r.symbol, list).taker]));
  const at = Object.fromEntries(positionCards(rows, { ticks, takerBps }).map((c) => [c.coin, c.stop.breakeven]));
  assert.deepEqual(at, { ETH: "200.21", NVDA: "200.33" });
  assert.equal(Number(at.NVDA), breakevenPrice({ side: "LONG", entry: 200, takerBps: 8, tick: 0.01 }));
  const left = (Number(at.ETH) - 200) - (8 / 1e4) * (Number(at.ETH) + 200);
  assert.ok(left < 0, "what it used to do: a crypto-rate breakeven on NVDA still loses");
  assert.equal(positionCards(rows, { ticks })[0].stop.breakeven, null, "an unread rate offers none");
});

test("the check and the units are Orderly's own: its order form's rule, and one bps conversion for both sets", () => {
  const sdk = (p) => readFileSync(new URL(`../../node_modules/@orderly.network/${p}/dist/index.js`, import.meta.url), "utf8");
  const form = sdk("ui-order-entry").match(/var FeesWidget = [\s\S]*?\n};/)[0];
  assert.match(form, /useRwaSymbolsInfoStore\(\)/);
  assert.match(form, /isRwa = info\?\.\[symbol\] !== void 0/);
  assert.match(form, /taker: isRwa \? rwaTakerFee : takerFee,\s*maker: isRwa \? rwaMakerFee : makerFee/);
  const hooks = sdk("hooks");
  assert.match(hooks, /RWA_SYMBOLS_INFO_QUERY_KEY = "\/v1\/public\/rwa\/info"/);
  for (const f of ["takerFeeBps", "makerFeeBps", "rwaTakerFeeBps", "rwaMakerFeeBps"]) assert.ok(hooks.includes(`formatFractionAsPercent(bpsToFraction(${f}))`), f);
  for (const f of ["futures_taker_fee_rate", "futures_maker_fee_rate", "rwa_taker_fee_rate", "rwa_maker_fee_rate"]) assert.ok(hooks.includes(`return accountInfo?.${f};`), f);
});

test("wiring: nothing in the app reads an account fee rate past this file, and all three screens hand it Orderly's list", () => {
  const root = new URL("../", import.meta.url);
  const files = readdirSync(root, { recursive: true }).filter((f) => /\.(mjs|tsx?|jsx?)$/.test(f) && !/\.test\./.test(f) && !f.endsWith("marketFees.mjs"));
  const read = files.filter((f) => /[.\[]["']?(futures|rwa)_(taker|maker)_fee_rate/.test(readFileSync(new URL(f, root), "utf8")));
  assert.deepEqual(read, [], "read it through marketFees");
  for (const f of ["hooks/useBracketTicket.ts", "pages/perp/SimpleTicket.tsx", "pages/perp/SimplePositions.tsx"]) {
    assert.match(readFileSync(new URL(f, root), "utf8"), /rwaMarkets = useRwaSymbolsInfoStore\(\)/, f);
  }
});
