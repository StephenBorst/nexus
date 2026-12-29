import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_HANDOFF_TP_PCT,
  DEFAULT_HANDOFF_SL_PCT,
  boardHandoffSide,
  boardTradeHref,
  flowTradeHref,
  parseTradeHandoff,
  stripTradeHandoffParams,
  callTradeHref,
} from "./tradeHandoff.mjs";

const LISTED = ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC", "PERP_NATGAS_USDC_mythos"];

test("boardTradeHref: neutral on Every market / Watchlist / High OI/Vol, directional only when implied", () => {
  const allHref = boardTradeHref({ symbol: "PERP_BTC_USDC", chip: "all", row: { fundingPast: "LONGS", smart: { side: "SHORT" } } });
  const all = parseTradeHandoff(allHref.split("?")[1]);
  assert.equal(all.label, "Boards · Every market");
  assert.equal(all.side, null, "Every market stays strictly neutral");
  assert.equal(all.tpPct, DEFAULT_HANDOFF_TP_PCT);
  assert.equal(all.slPct, DEFAULT_HANDOFF_SL_PCT);

  assert.equal(boardHandoffSide("watch", { fundingPast: "SHORTS", smart: { side: "LONG" } }), null);
  assert.equal(boardHandoffSide("oiVol", { fundingPast: "SHORTS", smart: { side: "LONG" } }), null);

  const feeHref = boardTradeHref({ symbol: "PERP_ETH_USDC", chip: "fee", row: { fundingPast: "LONGS" } });
  const fee = parseTradeHandoff(feeHref.split("?")[1]);
  assert.equal(fee.label, "Boards · Stretched funding");
  assert.equal(fee.side, "SHORT", "fades stretched longs paying funding");

  const feeShort = parseTradeHandoff(boardTradeHref({ symbol: "PERP_SOL_USDC", chip: "fee", row: { fundingPast: "SHORTS" } }).split("?")[1]);
  assert.equal(feeShort.side, "LONG", "fades stretched shorts paying funding");

  const feeNeutral = parseTradeHandoff(boardTradeHref({ symbol: "PERP_SOL_USDC", chip: "fee", row: { fundingPast: null } }).split("?")[1]);
  assert.equal(feeNeutral.side, null);

  const smartHref = boardTradeHref({ symbol: "PERP_BTC_USDC", chip: "smart", row: { smart: { side: "LONG" } } });
  const smart = parseTradeHandoff(smartHref.split("?")[1]);
  assert.equal(smart.label, "Boards · Smart wallets");
  assert.equal(smart.side, "LONG");

  const divHref = boardTradeHref({ symbol: "PERP_BTC_USDC", chip: "divergent", row: { smart: { side: "SHORT" } } });
  const div = parseTradeHandoff(divHref.split("?")[1]);
  assert.equal(div.label, "Boards · Divergent");
  assert.equal(div.side, "SHORT");
});

test("flowTradeHref: Traps, Stretched funding, Strategies, Watchlist, Quadrants, and venue symbol resolution", () => {
  const longTrap = { coin: "SOL", quadrant: "NEW_SHORTS", funding: { state: "past", sign: 1 } };
  const tHref = flowTradeHref({ coin: "SOL", point: longTrap, filter: "all", traps: true, listedSymbols: LISTED });
  assert.match(tHref, /^\/perp\/PERP_SOL_USDC\?/);
  const tParsed = parseTradeHandoff(tHref.split("?")[1]);
  assert.equal(tParsed.label, "Flow · Traps");
  assert.equal(tParsed.side, "SHORT");

  const shortTrap = { coin: "BTC", quadrant: "NEW_LONGS", funding: { state: "past", sign: -1 } };
  const stParsed = parseTradeHandoff(flowTradeHref({ coin: "BTC", point: shortTrap, traps: true, listedSymbols: LISTED }).split("?")[1]);
  assert.equal(stParsed.label, "Flow · Traps");
  assert.equal(stParsed.side, "LONG");

  const ambiguousTrap = { coin: "BTC", quadrant: "NEW_LONGS", funding: { state: "past", sign: 0 } };
  const ambParsed = parseTradeHandoff(flowTradeHref({ coin: "BTC", point: ambiguousTrap, traps: true, listedSymbols: LISTED }).split("?")[1]);
  assert.equal(ambParsed.label, "Flow · Traps");
  assert.equal(ambParsed.side, null, "ambiguous trap stays neutral");

  const noTrapPoint = parseTradeHandoff(flowTradeHref({ coin: "ETH", point: null, traps: true, listedSymbols: LISTED }).split("?")[1]);
  assert.equal(noTrapPoint.label, "Flow · Traps");
  assert.equal(noTrapPoint.side, null);

  const stretched = parseTradeHandoff(flowTradeHref({ coin: "ETH", point: { coin: "ETH", funding: { state: "past", sign: 1 } }, filter: "stretched", listedSymbols: LISTED }).split("?")[1]);
  assert.equal(stretched.label, "Flow · Stretched funding");
  assert.equal(stretched.side, "SHORT");

  const strat = parseTradeHandoff(flowTradeHref({ coin: "ETH", point: { coin: "ETH", quadrant: "NEW_LONGS" }, filter: "paper", listedSymbols: LISTED }).split("?")[1]);
  assert.equal(strat.label, "Flow · Strategies");
  assert.equal(strat.side, null);

  const watch = parseTradeHandoff(flowTradeHref({ coin: "ETH", point: { coin: "ETH", quadrant: "NEW_SHORTS" }, filter: "watch", listedSymbols: LISTED }).split("?")[1]);
  assert.equal(watch.label, "Flow · Watchlist");
  assert.equal(watch.side, null);

  const nl = parseTradeHandoff(flowTradeHref({ coin: "BTC", point: { coin: "BTC", quadrant: "NEW_LONGS" }, listedSymbols: LISTED }).split("?")[1]);
  assert.equal(nl.label, "Flow · New longs");
  assert.equal(nl.side, "LONG");

  const sc = parseTradeHandoff(flowTradeHref({ coin: "BTC", point: { coin: "BTC", quadrant: "SHORT_COVERING" }, listedSymbols: LISTED }).split("?")[1]);
  assert.equal(sc.label, "Flow · Short covering");
  assert.equal(sc.side, null);

  const ng = flowTradeHref({ coin: "NATGAS", listedSymbols: LISTED });
  assert.match(ng, /^\/perp\/PERP_NATGAS_USDC_mythos\?/);
});

test("parseTradeHandoff: safely rejects invalid params and ignores margin/leverage/auto-submit keys", () => {
  for (const bad of ["", null, undefined, "???", "?src=evil", "?src=__proto__", "?src=constructor", "?side=long"]) {
    assert.equal(parseTradeHandoff(bad), null, String(bad));
  }
  const h = parseTradeHandoff("?src=flow_traps&side=SHORT&tp=999&sl=-5&margin=50000&leverage=100&submit=1&auto=true");
  assert.equal(h.label, "Flow · Traps");
  assert.equal(h.side, "SHORT");
  assert.equal(h.tpPct, DEFAULT_HANDOFF_TP_PCT, "out-of-range tp falls back safely");
  assert.equal(h.slPct, DEFAULT_HANDOFF_SL_PCT, "out-of-range sl falls back safely");
  assert.deepEqual(Object.keys(h).sort(), ["key", "label", "side", "slPct", "src", "tpPct"]);

  const badSide = parseTradeHandoff("?src=boards_fee&side=yolo&tp=10&sl=1.5");
  assert.equal(badSide.side, null);
  assert.equal(badSide.tpPct, 10);
  assert.equal(badSide.slPct, 1.5);

  const badQuad = parseTradeHandoff("?src=flow_quad&q=nope&side=long");
  assert.equal(badQuad.label, "Flow · Map");
  assert.equal(badQuad.side, "LONG");
});

test("stripTradeHandoffParams: removes only handoff params and keeps unrelated params like guest=1", () => {
  assert.equal(stripTradeHandoffParams("?src=flow_traps&side=short&tp=5&sl=2&q=new_shorts&guest=1"), "?guest=1");
  assert.equal(stripTradeHandoffParams("?src=boards_all&tp=5&sl=2"), "");
  assert.equal(stripTradeHandoffParams(""), "");
});

test("callTradeHref: a Feed call carries its coin and side, never its levels", () => {
  for (const symbol of ["PUMP", "PERP_PUMP_USDC"]) {
    const href = callTradeHref({ symbol, direction: "SHORT" });
    assert.match(href, /^\/perp\/PERP_PUMP_USDC\?/);
    const h = parseTradeHandoff(href.split("?")[1]);
    assert.equal(h.label, "Feed · Call");
    assert.equal(h.side, "SHORT");
    assert.deepEqual([h.tpPct, h.slPct], [DEFAULT_HANDOFF_TP_PCT, DEFAULT_HANDOFF_SL_PCT]);
  }
  assert.equal(parseTradeHandoff(callTradeHref({ symbol: "ETH", direction: "?" }).split("?")[1]).side, null);
});
