import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_TRADE_MODE, TRADE_MODES, TRADE_MODE_KEY, readTradeMode, tradeModeOf } from "./tradeMode.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("Simple is what every device opens on until it picks Pro", () => {
  assert.equal(DEFAULT_TRADE_MODE, "simple");
  assert.deepEqual(TRADE_MODES.map((m) => m.label), ["Simple", "Pro"]);
  for (const v of [null, undefined, "", "Simple", "PRO", "{}", "default"]) assert.equal(tradeModeOf(v), "simple", String(v));
  assert.equal(tradeModeOf("pro"), "pro");
  assert.equal(readTradeMode({ getItem: (k) => (k === TRADE_MODE_KEY ? "pro" : null) }), "pro");
  assert.equal(readTradeMode({ getItem: () => { throw new Error("blocked"); } }), "simple");
});

test("each view is its own chunk: Simple never pulls in Orderly's trading page, Pro never pulls in Simple", () => {
  const page = src("pages/perp/Symbol.tsx"), simple = src("pages/perp/SimpleView.tsx") + src("pages/perp/SimplePositions.tsx") + src("components/CandleChart.tsx") + src("pages/perp/MarketPicker.tsx") + src("pages/perp/SimpleTicket.tsx") + src("pages/perp/SimpleOpenOrders.tsx") + src("hooks/useSimpleOrders.ts");
  assert.doesNotMatch(page, /from "\.\/(ProView|SimpleView)"/, "only through views.ts, which loads them on demand");
  assert.doesNotMatch(page + simple, /@orderly\.network\/(trading|ui-(?!connector)|markets|chart)/, "the full Orderly page is Pro's alone");
  assert.match(src("pages/perp/ProView.tsx"), /<TradingPage/);
  assert.doesNotMatch(src("pages/perp/ProView.tsx"), /SimpleView|CandleChart/);
});

test("both views carry the switch, and Simple opens with the shared desk rows and LAB strip (borst 2026-12-27)", () => {
  for (const v of ["ProView", "SimpleView"]) assert.match(src(`pages/perp/${v}.tsx`), /<TradeModeSwitch \/>/, v);
  const s = src("pages/perp/SimpleView.tsx");
  assert.match(s, /nx-desk-row nx-simple-shared"><TradeDeskFirst \/><TradeDeskSwitch desk="perps" \/>/);
  assert.match(s, /nx-simple-shared"><LabPulseChip \/>/);
  assert.doesNotMatch(s, /MarketStripBar|PositionRiskLine|TwapPanel/);
  assert.ok(s.indexOf("<CandleChart") < s.indexOf("<TimeStopSlot"), "a reminder never pushes the chart down");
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

test("your open orders are drawn, and downloaded, only for an account that can trade", () => {
  assert.match(src("pages/perp/views.ts"), /SimpleOpenOrders = lazy\(/);
  assert.match(src("pages/perp/SimpleView.tsx"), /\{canTrade && <Suspense fallback=\{null\}><SimpleOpenOrders /);
  assert.match(src("pages/perp/SimpleView.tsx"), /const canTrade = tradingOn\(/);
});

test("only the switch is remembered: being sent to Pro for one job doesn't change what the device opens on", () => {
  assert.match(src("pages/perp/TradeModeSwitch.tsx"), /setTradeMode\(m\.id as TradeMode\)/);
  for (const f of ["SimpleTicket", "SimplePositions"]) assert.deepEqual(src(`pages/perp/${f}.tsx`).match(/setTradeMode\([^)]*\)/g), ['setTradeMode("pro", false)'], f);
  assert.match(src("hooks/useTradeMode.ts"), /if \(remember\) try \{ localStorage\.setItem/);
});

test("an exit only Pro can change opens Pro on that coin", () => {
  assert.match(src("pages/perp/SimplePositions.tsx"), /\["sl", \{ \.\.\.p\.stop, [^\n]*\["tp", \{ \.\.\.p\.profit, [\s\S]*?if \(x\.pro\) return[^\n]*?onPick\(p\.symbol\); setTradeMode\("pro", false\)[^\n]*?\{x\.pro\}/);
  // Pro reads the market off the address. A copy kept at mount opened the old coin after a hand-off or a link.
  assert.match(src("pages/perp/ProView.tsx"), /const symbol = useParams\(\)\.symbol!/);
  assert.doesNotMatch(src("pages/perp/ProView.tsx"), /setSymbol/);
});

test("desktop: chart and ticket side by side from 1024px, bottoms lined up, and nothing the ticket does stretches the chart", () => {
  const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8"), wide = css.slice(css.indexOf("the chart and the ticket are two panels side by side"));
  assert.match(wide, /grid-template-rows: auto auto 1fr/);
  assert.match(wide, /\.nx-ticket \{ grid-column: 2; grid-row: 2 \/ span 2; align-self: start/);
  // borst 2026-12-26: the ticket card comes down to the chart card's bottom edge, facts/button anchored there.
  assert.match(wide, /\.nx-ticket \{[^}]*min-height: calc\(clamp\(470px, calc\(100dvh - 442px\), 640px\) \+ 78px\)/);
  assert.match(wide, /\.nx-ticket \.nx-ticket-spacer \{ display: block; flex: 1 1 auto; min-height: 0; \}/);
  assert.match(wide, /\.nx-candles \{ height: clamp\(\d+px, calc\(100dvh - \d+px\), \d+px\)/, "the window alone sets the chart's height, so it never moves while the page loads");
  const v = src("pages/perp/SimpleView.tsx");
  assert.ok(v.indexOf('"nx-simple-chart"') < v.indexOf("<SimpleTicket") && v.indexOf("<SimpleTicket") < v.indexOf('"nx-simple-book"'), "a phone keeps chart, ticket, positions");
  assert.match(css, /html:has\(\.nx-simple\) \.nx-tv-credit, [^{]*\{ display: none; \}/, "these candles are ours, not TradingView's");
  assert.match(src("utils/config.tsx"), /nx-tv-credit/);
});

test("the full screen chart: our own layer (an iPhone has none), Esc and one button close it, nothing behind it can be reached", () => {
  const v = src("pages/perp/SimpleView.tsx"), css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.doesNotMatch(v, /requestFullscreen/);
  assert.match(v, /useEscapeKey\(\(\) => setFull\(0\), full > 0\)/); assert.match(v, /useOverlayLock\(full > 0\)/);
  assert.match(v, /style=\{full \? \{ height: full \} : undefined\}/, "the page keeps its place under it");
  assert.match(css, /html:has\(\.nx-chart-full\) #root \{ visibility: hidden; \}/);
  assert.match(css, /\.nx-chart-full \.nx-candles \{[^}]*touch-action: none/, "there a finger reads candles in any direction; on the page it still scrolls");
});
