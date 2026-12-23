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
  const page = src("pages/perp/Symbol.tsx"), simple = src("pages/perp/SimpleView.tsx") + src("pages/perp/SimplePositions.tsx") + src("components/CandleChart.tsx") + src("pages/perp/MarketPicker.tsx");
  assert.doesNotMatch(page, /from "\.\/(ProView|SimpleView)"/, "only through views.ts, which loads them on demand");
  assert.doesNotMatch(page + simple, /@orderly\.network\/(trading|ui-|markets|chart)/, "the full Orderly page is Pro's alone");
  assert.match(src("pages/perp/ProView.tsx"), /<TradingPage/);
  assert.doesNotMatch(src("pages/perp/ProView.tsx"), /SimpleView|CandleChart/);
});

test("both views carry the switch, and Simple has no strip above its chart", () => {
  for (const v of ["ProView", "SimpleView"]) assert.match(src(`pages/perp/${v}.tsx`), /<TradeModeSwitch \/>/, v);
  const s = src("pages/perp/SimpleView.tsx");
  assert.doesNotMatch(s, /LabPulseChip|MarketStripBar|PositionRiskLine|TwapPanel/);
  assert.ok(s.indexOf("<CandleChart") < s.indexOf("<TimeStopReminder"), "a reminder never pushes the chart down");
});

test("Simple is read only: nothing in it can place, change or cancel an order", () => {
  for (const f of ["pages/perp/SimpleView.tsx", "pages/perp/SimplePositions.tsx", "pages/perp/MarketPicker.tsx", "components/CandleChart.tsx"]) {
    assert.doesNotMatch(src(f), /useMutation|useOrderEntry|\/v1\/(order|algo|client)|walletSig|closeOrder|fetch\(/, f);
  }
});
