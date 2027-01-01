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

const flow = (o) => parseTradeHandoff(flowTradeHref({ listedSymbols: LISTED, ...o }).split("?")[1]);

test("flowTradeHref: the side is the button tapped, on every quadrant, filter and trap; nothing on the map picks one", () => {
  const points = [null, ...["NEW_LONGS", "NEW_SHORTS", "SHORT_COVERING", "LONG_LIQUIDATION", null].flatMap((quadrant) =>
    [1, -1, 0].map((sign) => ({ coin: "SOL", quadrant, funding: { state: "past", sign } })))];
  for (const point of points) for (const filter of ["all", "watch", "paper", "stretched"]) for (const traps of [false, true]) {
    for (const side of ["LONG", "SHORT"]) assert.equal(flow({ coin: "SOL", side, point, filter, traps }).side, side);
    assert.equal(flow({ coin: "SOL", side: null, point, filter, traps }).side, null, "no button, no side");
    assert.equal(flow({ coin: "SOL", side: undefined, point, filter, traps }).side, null);
  }
});

test("flowTradeHref: the ticket still says where it came from, and a venue market keeps its own symbol", () => {
  const at = (o) => flow({ coin: "BTC", side: "LONG", point: { quadrant: "NEW_SHORTS" }, ...o }).label;
  assert.equal(at({}), "Flow · New shorts");
  assert.equal(at({ point: { quadrant: "SHORT_COVERING" } }), "Flow · Short covering");
  assert.equal(at({ point: null }), "Flow · Map");
  assert.equal(at({ filter: "stretched" }), "Flow · Stretched funding");
  assert.equal(at({ filter: "paper" }), "Flow · Strategies");
  assert.equal(at({ filter: "watch" }), "Flow · Watchlist");
  assert.equal(at({ filter: "watch", traps: true }), "Flow · Traps");
  assert.match(flowTradeHref({ coin: "BTC", side: "SHORT", listedSymbols: LISTED }), /^\/perp\/PERP_BTC_USDC\?.*side=short/);
  assert.match(flowTradeHref({ coin: "NATGAS", side: "LONG", listedSymbols: LISTED }), /^\/perp\/PERP_NATGAS_USDC_mythos\?/);
});

test("the Flow page: Long and Short are one pair, drawn alike, and no other button there trades", async () => {
  const { readFileSync } = await import("node:fs");
  const tsx = readFileSync(new URL("../pages/lab/FlowMap.tsx", import.meta.url), "utf8");
  assert.equal(tsx.split("flowTradeHref({").length - 1, 1);
  assert.match(tsx, /\(\["LONG", "SHORT"\] as const\)\.map\(\(side\) => \(\s*<button key=\{side\} type="button" className="nx-pill-dark" style=\{sideBtn\}/, "same pill, same size, neither lit");
  assert.match(tsx, /flowTradeHref\(\{ coin: p\.coin, side, point: p,/);
  assert.doesNotMatch(tsx, /net flow/i, "buy and sell pressure isn't recorded, so no net flow is claimed");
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
