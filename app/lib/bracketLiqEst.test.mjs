// The Bracket Ticket's liquidation estimate (borst 2026-12-23): Orderly's formula on the ticket's OWN market, the same on
// /lab (no order book anywhere) and on /perp when the page shows another coin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { order, positions as orderly } from "@orderly.network/perp";
import { bracketLiqEst, imrFactorOf } from "./bracketLiqEst.mjs";
import { confirmLines } from "./bracketExec.mjs";
import { ticketView, hourlyFromTv, rulesFromInfo } from "./bracketView.mjs";

const root = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const code = (p) => root(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// Two markets with Orderly's real margin rules (/v1/public/info, 2026-12-23 for ETH; BTC-like numbers for the page's coin).
const ETH = rulesFromInfo({ success: true, data: { symbol: "PERP_ETH_USDC", base_tick: 0.0001, quote_tick: 0.01, base_min: 0.0001, min_notional: 10, base_imr: 0.01, base_mmr: 0.006, imr_factor: 0.0000001724 } });
const SOL = rulesFromInfo({ success: true, data: { symbol: "PERP_SOL_USDC", base_tick: 0.01, quote_tick: 0.001, base_min: 0.01, min_notional: 10, base_imr: 0.05, base_mmr: 0.025, imr_factor: 0.000002 } });
const info = { imr_factor: { PERP_ETH_USDC: 0.0000001724, PERP_SOL_USDC: 0.000002, PERP_BTC_USDC: 0.0000000937 } };
const plan = (symbol, side, qty) => ({ symbol, side, qty });
const eth = (o = {}) => ({ symbol: "PERP_ETH_USDC", plan: plan("PERP_ETH_USDC", "LONG", 1), mark: 2000, rules: ETH, accountInfo: info, totalCollateral: 100, rows: [], takerFeeBps: 2.5, ...o });

test("the price is the one where collateral meets maintenance margin, both sides, small and large, with other positions", () => {
  const other = { symbol: "PERP_BTC_USDC", position_qty: -0.01, mark_price: 60000, mmr: 0.0055, margin_mode: "CROSS" };
  for (const side of ["LONG", "SHORT"]) for (const [qty, collateral] of [[1, 100], [3, 400], [200, 9000], [2000, 200000]]) for (const rows of [[], [other]]) {
    const r = bracketLiqEst(eth({ plan: plan("PERP_ETH_USDC", side, qty), totalCollateral: collateral, rows }));
    assert.equal(r.state, "price", `${side} ${qty} ${collateral}`);
    assert.ok(side === "LONG" ? r.price < 2000 : r.price > 2000);
    // worked out by hand, without Orderly's code: equity at that price against the maintenance margin at that price
    const q = side === "LONG" ? qty : -qty, notional = qty * r.price;
    const equity = collateral - qty * 2000 * 0.00025 + q * (r.price - 2000);
    const mmr = Math.max(0.006, (0.006 / 0.01) * 0.0000001724 * notional ** 0.8);
    const mm = notional * mmr + (rows.length ? 0.01 * 60000 * 0.0055 : 0);
    assert.ok(Math.abs(equity - mm) / (qty * 2000) < 2e-4, `${side} ${qty}: equity ${equity} vs margin ${mm}`);
  }
});

test("it is the number Orderly shows once the position is open; the order form's own estimate is too far away on a short", () => {
  const qty = 1, mark = 2000, collateral = 100, fee = qty * mark * 0.00025;
  const mmr = orderly.MMR({ baseMMR: 0.006, baseIMR: 0.01, IMRFactor: 0.0000001724, positionNotional: qty * mark });
  const open = orderly.liqPrice({ symbol: "PERP_ETH_USDC", markPrice: mark, totalCollateral: collateral - fee, positionQty: -qty, positions: [], MMR: mmr, baseMMR: 0.006, baseIMR: 0.01, IMRFactor: 0.0000001724 });
  const mine = bracketLiqEst(eth({ plan: plan("PERP_ETH_USDC", "SHORT", qty) })).price;
  assert.equal(mine, open);
  const form = order.estLiqPrice({ markPrice: mark, baseIMR: 0.01, baseMMR: 0.006, IMR_Factor: 0.0000001724, totalCollateral: collateral, positions: [],
    orderFee: order.orderFee({ qty: -qty, price: mark, futuresTakeFeeRate: 0.00025 }), newOrder: { qty: -qty, price: mark, symbol: "PERP_ETH_USDC" } });
  assert.ok(form - mine > mark * 0.01, "why the order form's formula isn't used: it would pass a short stop that sits past liquidation");
});

// ---- the ticket, end to end on its own reads ----
const T0 = 1_700_000_000;
/** 100 hourly bars around `p`, each `w` wide, so the ticket builds a real ATR stop. */
const bars = (p, w) => { const tv = { s: "ok", t: [], o: [], h: [], l: [], c: [] }; for (let i = 0; i < 100; i++) { tv.t.push(T0 + i * 3600); tv.o.push(p); tv.h.push(p * (1 + w)); tv.l.push(p * (1 - w)); tv.c.push(p); } return hourlyFromTv(tv); };
const ticket = ({ symbol, coin, side, mark, rules, risk, leverage, collateral = 100, rows = [], accountInfo = info }) => {
  const liqFor = (pl) => bracketLiqEst({ symbol, plan: pl, mark, rules, accountInfo, totalCollateral: collateral, rows, takerFeeBps: 2.5 });
  const v = ticketView({ coin, symbol, side, riskUsd: String(risk), leverage, hourly: bars(mark, 0.012), mark, rules, freeCollateral: collateral, equity: collateral, rows, account: { balance: true, positions: true, note: null }, read: null, now: Date.UTC(2026, 11, 23), liqFor });
  assert.equal(v.ready, true, `${coin} ${side} is a plan the ticket would place: ${JSON.stringify(v.blockers)} ${v.unread}`);
  const est = liqFor(v.plan);
  return { v, est, conf: confirmLines({ ...v.plan, currentLeverage: leverage, liqText: est.price ? `$${est.price.toFixed(2)}` : null }, est) };
};

test("/lab: nothing on the page streams an order book, and the estimate, the note and the block still work", () => {
  for (const side of ["LONG", "SHORT"]) {
    const ok = ticket({ symbol: "PERP_ETH_USDC", coin: "ETH", side, mark: 2000, rules: ETH, risk: 5, leverage: 10 });
    assert.equal(ok.conf.blocked, null, `${side}: room to spare`);
    if (side === "SHORT") assert.match(ok.conf.liq, /^Orderly’s liquidation estimate for this order: \$/);
    const past = ticket({ symbol: "PERP_ETH_USDC", coin: "ETH", side, mark: 2000, rules: ETH, risk: 95, leverage: 60 });
    assert.equal(past.est.state, "price");
    assert.match(past.conf.blocked, /stop is past Orderly’s liquidation estimate/, `${side}: liquidation comes first, so it can’t be placed`);
    assert.match(past.v.liqNote, /^Your stop sits past Orderly’s estimated liquidation/, `${side}: the ticket says it before the confirm step`);
  }
});

test("/perp with another coin on the page: the ticket's coin is judged on its own price, rules and size", () => {
  // the page is on BTC; the drawer's ticket is on SOL
  const page = { symbol: "PERP_BTC_USDC", ask: 60010, bid: 59990 };
  const sol = ticket({ symbol: "PERP_SOL_USDC", coin: "SOL", side: "LONG", mark: 100, rules: SOL, risk: 50, leverage: 20 });
  const eq = bracketLiqEst({ symbol: "PERP_SOL_USDC", plan: sol.v.plan, mark: 100, rules: SOL, accountInfo: info, totalCollateral: 100, rows: [], takerFeeBps: 2.5, askAndBid: [[page.ask, page.bid]], pageSymbol: page.symbol });
  assert.deepEqual(eq, sol.est, "the page's book is not an input");
  assert.ok(sol.est.price > 80 && sol.est.price < 100, `a SOL price, not a BTC one: ${sol.est.price}`);
  // what the ticket used to do: the page's BTC ask priced the SOL order, and the answer was nowhere near
  const old = order.estLiqPrice({ markPrice: 100, baseIMR: 0.05, baseMMR: 0.025, IMR_Factor: 0.000002, totalCollateral: 100, positions: [],
    orderFee: order.orderFee({ qty: sol.v.plan.qty, price: page.ask, futuresTakeFeeRate: 0.00025 }), newOrder: { qty: sol.v.plan.qty, price: page.ask, symbol: "PERP_SOL_USDC" } });
  assert.ok(old > 1000, `the old number for a $100 coin: ${old}`);
  // a cross position on the page's coin still counts: it shares the collateral
  const btc = { symbol: "PERP_BTC_USDC", position_qty: 0.01, mark_price: 60000, mmr: 0.0055, margin_mode: "CROSS" };
  const base = { symbol: "PERP_SOL_USDC", plan: sol.v.plan, mark: 100, rules: SOL, accountInfo: info, totalCollateral: 100, takerFeeBps: 2.5 };
  assert.ok(bracketLiqEst({ ...base, rows: [btc] }).price > sol.est.price, "less room with another position open");
  assert.equal(bracketLiqEst({ ...base, rows: [{ ...btc, margin_mode: "ISOLATED" }] }).price, sol.est.price, "an isolated one carries its own margin");
});

test("a plan for another market is unread on this ticket, never estimated on this market's numbers", () => {
  const r = bracketLiqEst(eth({ plan: plan("PERP_SOL_USDC", "LONG", 1) }));
  assert.equal(r.state, "unread");
  assert.match(confirmLines({ symbol: "PERP_SOL_USDC", coin: "SOL", side: "LONG", qty: 1, stop: 90 }, r).blocked, /can’t be checked/);
});

test("unread is named and blocks; a covered position is 'none' and doesn't", () => {
  const cases = [
    [{ mark: null }, "the live price"], [{ rules: null }, "this market’s margin rules"], [{ rules: { ...ETH, base_mmr: null } }, "this market’s margin rules"],
    [{ totalCollateral: null }, "your collateral"], [{ totalCollateral: 0 }, "your collateral"], [{ rows: null }, "your open positions"],
    [{ rows: [{ symbol: "PERP_BTC_USDC", position_qty: 1, mark_price: 60000 }] }, "your open positions"],
  ];
  for (const [over, word] of cases) {
    const r = bracketLiqEst(eth(over));
    assert.deepEqual([r.state, r.price, r.missing], ["unread", null, [word]], JSON.stringify(over));
    const c = confirmLines({ symbol: "PERP_ETH_USDC", coin: "ETH", side: "LONG", qty: 1, stop: 1900 }, r);
    assert.ok(c.liq.includes(word));
    assert.ok(c.blocked, "no check, no order");
  }
  for (const junk of [undefined, {}, eth({ plan: null }), eth({ plan: plan("PERP_ETH_USDC", null, 1) }), eth({ plan: plan("PERP_ETH_USDC", "LONG", 0) })]) assert.equal(bracketLiqEst(junk).state, "unread");
  const covered = bracketLiqEst(eth({ totalCollateral: 5000 }));
  assert.deepEqual(covered, { state: "none", price: null, missing: [] }, "a long the account covers down to zero");
  const c = confirmLines({ symbol: "PERP_ETH_USDC", coin: "ETH", side: "LONG", qty: 1, stop: 1900 }, covered);
  assert.equal(c.blocked, null);
  assert.match(c.liq, /^No liquidation price on this order/);
});

test("the margin factor: the account's own, else the market's public one, else unread", () => {
  assert.equal(imrFactorOf(info, ETH, "PERP_ETH_USDC"), 0.0000001724);
  assert.equal(imrFactorOf({ imr_factor: { PERP_ETH_USDC: 0.5 } }, ETH, "PERP_ETH_USDC"), 0.5);
  assert.equal(imrFactorOf(undefined, ETH, "PERP_ETH_USDC"), 0.0000001724);
  assert.equal(imrFactorOf(undefined, null, "PERP_ETH_USDC"), null);
});

test("wiring: the ticket reads no order book and owns no order-entry form, so neither page can feed it", () => {
  for (const f of ["app/lib/bracketLiqEst.mjs", "app/hooks/useBracketTicket.ts", "app/hooks/useBracketExec.ts", "app/components/BracketTicket.tsx"]) {
    // useOrderbookStream would be worse than the bug: it writes into the page's own order form
    assert.doesNotMatch(code(f), /useOrderEntry|useOrderbookStream|orderbook:update|useEventEmitter|useMaxQty/, f);
  }
  const hook = code("app/hooks/useBracketTicket.ts");
  assert.match(hook, /bracketLiqEst\(\{\s*symbol, plan, mark, rules, accountInfo: accountInfo\.data as object \| undefined, totalCollateral: equity, rows: openRows, takerFeeBps,\s*\}\)/);
  assert.match(hook, /const mark = markOf\(live, symbol\)/, "the mark of exactly this market");
  assert.match(hook, /rulesUrl\(symbol\)/);
});

test("the formula is the installed SDK's: one version, the one its hooks use", () => {
  const want = JSON.parse(root("node_modules/@orderly.network/hooks/package.json")).dependencies["@orderly.network/perp"];
  assert.equal(JSON.parse(root("package.json")).dependencies["@orderly.network/perp"], want, "an SDK bump moves both");
  assert.equal(JSON.parse(root("node_modules/@orderly.network/perp/package.json")).version, want);
});
