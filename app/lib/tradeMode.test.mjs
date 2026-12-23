import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_TRADE_MODE, TRADE_MODES, TRADE_MODE_KEY, readTradeMode, tradeModeOf } from "./tradeMode.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("Pro is what every device opens on until it picks Simple", () => {
  assert.equal(DEFAULT_TRADE_MODE, "pro");
  assert.deepEqual(TRADE_MODES.map((m) => m.label), ["Simple", "Pro"]);
  for (const v of [null, undefined, "", "Simple", "PRO", "{}", "default"]) assert.equal(tradeModeOf(v), "pro", String(v));
  assert.equal(tradeModeOf("simple"), "simple");
  assert.equal(readTradeMode({ getItem: (k) => (k === TRADE_MODE_KEY ? "simple" : null) }), "simple");
  assert.equal(readTradeMode({ getItem: () => { throw new Error("blocked"); } }), "pro");
});

test("each view is its own chunk: Simple never pulls in Orderly's trading page, Pro never pulls in Simple", () => {
  const page = src("pages/perp/Symbol.tsx"), simple = src("pages/perp/SimpleView.tsx") + src("pages/perp/SimplePositions.tsx") + src("components/CandleChart.tsx") + src("pages/perp/MarketPicker.tsx") + src("pages/perp/SimpleTicket.tsx") + src("pages/perp/SimpleOpenOrders.tsx") + src("hooks/useSimpleOrders.ts");
  assert.doesNotMatch(page, /from "\.\/(ProView|SimpleView)"/, "only through views.ts, which loads them on demand");
  assert.doesNotMatch(page + simple, /@orderly\.network\/(trading|ui-(?!connector)|markets|chart)/, "the full Orderly page is Pro's alone");
  assert.match(src("pages/perp/ProView.tsx"), /<TradingPage/);
  assert.doesNotMatch(src("pages/perp/ProView.tsx"), /SimpleView|CandleChart/);
});

test("both views carry the switch, and Simple has no strip above its chart", () => {
  for (const v of ["ProView", "SimpleView"]) assert.match(src(`pages/perp/${v}.tsx`), /<TradeModeSwitch \/>/, v);
  const s = src("pages/perp/SimpleView.tsx");
  assert.doesNotMatch(s, /LabPulseChip|MarketStripBar|PositionRiskLine|TwapPanel/);
  assert.ok(s.indexOf("<CandleChart") < s.indexOf("<TimeStopReminder"), "a reminder never pushes the chart down");
});

test("Simple's orders all go through one hook; its screens hold no order call of their own", () => {
  for (const f of ["SimpleView", "SimplePositions", "SimpleOpenOrders", "SimpleTicket", "MarketPicker"]) {
    assert.doesNotMatch(src(`pages/perp/${f}.tsx`), /useMutation|useOrderEntry|usePositionClose|cancelAllOrders|\/v1\//, f);
  }
  assert.doesNotMatch(src("components/CandleChart.tsx"), /useMutation|\/v1\/order/);
  assert.match(src("pages/perp/SimpleView.tsx"), /useSimpleOrders\(symbol\)[\s\S]*<SimpleTicket key=\{symbol\}/, "the hook outlives a market switch; the form does not");
});

test("what happened to an order is said ABOVE the button: under it, a phone's bottom bar covers it (2026-12-23)", () => {
  const t = src("pages/perp/SimpleTicket.tsx");
  assert.ok(t.indexOf("{orders.line.text}") > 0 && t.indexOf("{orders.line.text}") < t.indexOf("<AuthGuard "));
});
