import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readout, timeframeOf } from "./candleChart.mjs";
import {
  HISTORY_START, PAGE_BARS, barsChange, clockAt, defaultSlot, fitRange, isBack, joinBars, loadOlder, minMoveOf, placeLevels, strip,
  syncLines, timeLeft, toCandle, toVolume, wantsOlder, yMode,
} from "./chartView.mjs";

const HOUR = 3_600_000, T0 = Date.UTC(2026, 11, 20), tf = timeframeOf("1h");
const make = (n, start = T0, step = HOUR) => Array.from({ length: n }, (_, i) => ({ t: start + i * step, o: 100 + (i % 7), h: 110, l: 90, c: 101 + (i % 5), v: 1 }));
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("bars in the library's shape: seconds, and unread volume is a gap, never 0", () => {
  const b = { t: T0, o: 1, h: 3, l: 0.5, c: 2, v: 7 };
  assert.deepEqual(toCandle(b), { time: T0 / 1000, open: 1, high: 3, low: 0.5, close: 2 });
  assert.deepEqual(toVolume(b, "up", "down"), { time: T0 / 1000, value: 7, color: "up" });
  assert.equal(toVolume({ ...b, c: 0.6 }, "up", "down").color, "down");
  assert.deepEqual(toVolume({ ...b, v: null }, "up", "down"), { time: T0 / 1000 });
});

test("a tick or a new candle is one write; older candles in front, a correction or a new tape hand over everything", () => {
  const had = make(10), tick = [...had.slice(0, 9), { ...had[9], c: 55 }], opened = [...tick, ...make(1, T0 + 10 * HOUR)];
  assert.deepEqual(barsChange(had, had), { all: false, from: 10 });
  assert.deepEqual(barsChange(had, tick), { all: false, from: 9 });
  assert.deepEqual(barsChange(had, opened), { all: false, from: 9 }, "the closed candle's last word, then the new one");
  for (const next of [[...make(5, T0 - 5 * HOUR), ...had], had.slice(0, 5), [{ ...had[0], h: 200 }, ...had.slice(1)], make(10, T0 + 99 * HOUR)]) assert.equal(barsChange(had, next).all, true);
  assert.equal(barsChange([], had).all, true);
});

test("how it opens, when it is scrolled back, and when older candles are read", () => {
  assert.ok(Math.abs(defaultSlot(288, 500) - 288 / 57) < 1e-9);
  assert.equal(defaultSlot(1200, 500), 1200 / 160);
  assert.equal(defaultSlot(288, 4), 14, "a new listing isn't stretched");
  assert.ok(defaultSlot(0, 0) > 0);
  assert.deepEqual([minMoveOf(0.1, 5), minMoveOf(null, 1500), minMoveOf(null, undefined)], [0.1, 0.1, 0.01]);
  assert.deepEqual([0, 0.4, -0.5, -1, -40].map(isBack), [false, false, false, true, true]);
  assert.deepEqual([wantsOlder({ from: 340, to: 400 }), wantsOlder({ from: 20, to: 80 }), wantsOlder({ from: -5, to: 50 }), wantsOlder(null)], [false, true, true, false]);
});

test("up and down: the page's on auto-fit, the chart's once the axis is set by hand, always the axis's own when it starts there", () => {
  assert.deepEqual(yMode(true), { name: "auto", vertTouchDrag: false });
  assert.deepEqual(yMode(true, true), { name: "auto", vertTouchDrag: true }, "the library drops an axis drag without it");
  assert.deepEqual(yMode(false), { name: "manual", vertTouchDrag: true });
  assert.deepEqual(yMode(false, true), { name: "manual", vertTouchDrag: true });
});

test("auto-fit: the mark always at the live edge, near levels in, a far liquidation never flattens the candles", () => {
  const line = (price) => ({ kind: "order", label: "TP", price });
  assert.deepEqual(fitRange(90, 110, { mark: 130 }), { lo: 90, hi: 130 });
  assert.deepEqual(fitRange(90, 110, { mark: 130, live: false }), { lo: 90, hi: 110 });
  assert.deepEqual(fitRange(90, 110, { mark: 115, live: false }), { lo: 90, hi: 115 });
  assert.deepEqual(fitRange(90, 110, { lines: [line(30), line(118)] }), { lo: 90, hi: 118 });
});

test("labels sit on their lines, never overlap or leave the plot; a level past an edge waits there with an arrow", () => {
  const toY = (p) => 200 - p, line = (label, price) => ({ kind: "order", label, price });
  assert.deepEqual(placeLevels([line("TP", 500), line("Entry", 100), line("SL", -50)].map((l) => ({ ...l, price: l.price })), toY, 200, 1).map((t) => [t.y, t.label.slice(-1)]), [[null, "↑"], [100, "0"], [null, "↓"]]);
  for (let k = 1; k <= 8; k++) {
    const tags = placeLevels(Array.from({ length: k }, (_, i) => line(`L${i}`, 100 + i)), toY, 200, 1);
    tags.forEach((t, i) => { assert.ok(t.at >= 7 && t.at <= 193); if (i) assert.ok(t.at - tags[i - 1].at >= 14.8); });
  }
  assert.deepEqual([placeLevels([line("TP", 1)], () => null, 200, 1), placeLevels([line("TP", 1)], toY, 0, 1)], [[], []]);
  assert.deepEqual([clockAt(50, 200), clockAt(190, 200), clockAt(-1, 200), clockAt(null, 200)], [65, 175, null, null]);
});

test("a level typed key by key is one line, moved; cleared, it is gone", () => {
  const live = new Set(), held = new Map(), series = {
    createPriceLine: (o) => { const l = { o, applyOptions(n) { l.o = n; } }; live.add(l); return l; }, removePriceLine: (l) => assert.ok(live.delete(l)),
  };
  const put = (...ls) => syncLines(series, held, ls.map(([kind, label, price]) => ({ kind, label, price })), (l) => ({ price: l.price }));
  const prices = () => [...live].map((l) => l.o.price);
  for (const p of [1500, 1510, 1512]) put(["draft", "TP", p]);
  assert.deepEqual(prices(), [1512]);
  put(["entry", "Entry", 1400], ["order", "TP", 1500], ["order", "TP", 1600]);
  assert.deepEqual(prices().sort(), [1400, 1500, 1600], "two orders with one name are two lines");
  put();
  assert.deepEqual([live.size, held.size], [0, 0]);
});

test("the wiring: auto-fit before new candles, its own chunk, the axis never scrolls the page, the licence's logo stays", () => {
  const e = src("components/candleEngine.ts"), ui = src("components/CandleChart.tsx"), css = src("styles/index.css");
  assert.ok(e.indexOf("if (fresh) scale.applyOptions({ autoScale: true })") < e.indexOf("candles.setData(") && e.includes("if (fresh) scale.applyOptions({ autoScale: true })"));
  assert.match(e, /addEventListener\("touchstart", down, \{ capture: true/);
  assert.match(e, /attributionLogo: false/);
  assert.match(src("components/SiteLinks.tsx"), /href="https:\/\/www\.tradingview\.com\/"/, "the licence link moved off the plot, not away");
  assert.doesNotMatch(src("components/CustomLeftNav.tsx"), /ChartCredit/);
  assert.match(readFileSync(new URL("../../public/licenses.html", import.meta.url), "utf8"), /href="https:\/\/www\.tradingview\.com\/"/);
  assert.match(ui, /import\("@\/components\/candleEngine"\)/);
  assert.doesNotMatch(ui, /from "lightweight-charts"|^import \{.*candleEngine/m);
  assert.match(css, /\.nx-lwc tr:first-child > td:last-child canvas \{ touch-action: none; \}/);
  assert.match(css, /\.nx-lwc canvas \{ touch-action: pan-y; \}/);
});

test("older pages: asked for near the edge, joined without a hole, widened over an empty stretch, and they end", async () => {
  const urls = [], body = (bars) => ({ s: "ok", ...Object.fromEntries(["o", "h", "l", "c", "v"].map((k) => [k, bars.map((b) => b[k])])), t: bars.map((b) => b.t / 1000) });
  const got = await loadOlder("PERP_ETH_USDC", tf, T0, async (u) => { urls.push(u); return urls.length === 1 ? { s: "no_data" } : body(make(3, T0 - 2 * HOUR)); });
  assert.deepEqual([got.bars.map((b) => b.t), got.done, urls.length], [[T0 - 2 * HOUR, T0 - HOUR], false, 2], "the bar at `before` is not read twice");
  assert.ok(new URL(urls[0]).searchParams.get("from") * 1000 === T0 - PAGE_BARS * HOUR);
  assert.deepEqual(await loadOlder("X", tf, T0, async () => ({ s: "no_data" })), { bars: [], done: true });
  assert.deepEqual(await loadOlder("X", tf, HISTORY_START, async () => assert.fail("nothing to ask")), { bars: [], done: true });
  await assert.rejects(loadOlder("X", tf, T0, async () => ({ s: "error" })));
  const a = make(5), b = make(5, T0 + 3 * HOUR).map((x) => ({ ...x, c: 7 }));
  const both = joinBars(a, b, HOUR);
  assert.deepEqual([both.length, both[3].c], [8, 7], "the newest read wins");
  assert.equal(joinBars(a, make(5, T0 + 90 * HOUR), HOUR).length, 5, "a tab that slept keeps no hole");
});

test("the countdown, on every size", () => {
  const left = (id, t) => timeLeft(timeframeOf(id), t);
  assert.equal(left("1m", T0 + 15_000), "00:45"); assert.equal(left("15m", T0 + 28_000), "14:32"); assert.equal(left("1h", T0 + 1000), "59:59");
  assert.equal(left("4h", T0 + 52_000), "3:59:08"); assert.equal(left("1D", T0 + 23.5 * HOUR), "0:30:00");
  assert.equal(left("1W", Date.UTC(2026, 11, 28) - HOUR), "1:00:00", "weeks turn on Monday"); assert.equal(left("1W", Date.UTC(2026, 11, 30)), "5d 00h");
  assert.equal(left("1Mo", Date.UTC(2027, 1, 27)), "2d 00h", "February is short"); assert.equal(left("1Y", Date.UTC(2026, 11, 31, 23)), "1:00:00");
});

test("the O / H / L / C line fits one row at 360, on dear and cheap coins", () => {
  for (const [p, tick] of [[118_432.1, 0.1], [1546.37, 0.01], [0.00001234, 1e-8]]) for (const width of [336, 516, 900]) {
    const s = strip(readout({ t: T0, o: p, h: p * 1.01, l: p * 0.99, c: p, v: 38_240 }, tick, tf, "UTC", "ETH"), width);
    const chars = s.cells.flat().join("").length + s.change.length + (s.when?.length ?? 0);
    assert.ok(chars * s.size * 0.6 + s.cells.length * 9 <= width, `${p} at ${width}`);
  }
  assert.equal(strip(null, 336), null);
});
