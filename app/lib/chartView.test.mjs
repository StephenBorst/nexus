import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TIMEFRAMES, chartLayout, readout, timeframeOf } from "./candleChart.mjs";
import {
  HISTORY_START, LIVE_VIEW, MAX_COUNT, MAX_Y_SCALE, MIN_COUNT, MIN_Y_SCALE, PAGE_BARS,
  PINCH_MIN_SPAN, axisDragFactor, backOf, clampPriceCenter, isBack, joinBars, loadOlder,
  panBy, panYBy, pinchMetrics, pinchView, resetY, scaleYBy, strip, timeLeft, wantsOlder, zoomBy,
} from "./chartView.mjs";

const HOUR = 3_600_000, T0 = Date.UTC(2026, 11, 20), tf = timeframeOf("1h");
const make = (n, start = T0, step = HOUR) => Array.from({ length: n }, (_, i) => ({ t: start + i * step, o: 100 + (i % 7), h: 110, l: 90, c: 101 + (i % 5), v: 1 }));
const draw = (bars, view) => chartLayout({ bars, width: 340, height: 224, mark: 100, tick: 0.01, tf, zone: "UTC", view, clock: true });
const at = (v) => v.bars.map((b) => [b.t, b.x]);

test("older candles put in front, or a new one opening, never move what is on screen", () => {
  const bars = make(400), view = panBy(LIVE_VIEW, 300, draw(bars, LIVE_VIEW), bars), seen = at(draw(bars, view));
  assert.ok(isBack(view, bars) && !isBack(LIVE_VIEW, bars));
  assert.deepEqual(at(draw([...make(500, T0 - 500 * HOUR), ...bars], view)), seen);
  assert.deepEqual(at(draw([...bars, ...make(1, T0 + 400 * HOUR)], view)), seen);
  assert.equal(draw([...bars, ...make(1, T0 + 400 * HOUR)], LIVE_VIEW).bars.at(-1).t, T0 + 400 * HOUR, "live follows the newest");
});

test("pan and zoom stay inside the tape; zoom keeps the candle under the fingers", () => {
  const bars = make(400), live = draw(bars, LIVE_VIEW);
  assert.equal(panBy(LIVE_VIEW, -500, live, bars).back, 0, "never past the newest");
  const far = draw(bars, panBy(LIVE_VIEW, 1e6, live, bars));
  assert.ok(far.first === 0 && far.bars.length >= 10, "half a screen stays filled at the start of history");
  assert.ok(zoomBy(LIVE_VIEW, 1e6, 100, live, bars).count === MIN_COUNT && zoomBy(LIVE_VIEW, 1e-6, 100, live, bars).count <= MAX_COUNT);
  const view = panBy(LIVE_VIEW, 400, live, bars), before = draw(bars, view), px = before.bars[20].x, after = draw(bars, zoomBy(view, 1.6, px, before, bars));
  assert.ok(Math.abs(after.bars.find((b) => b.t === before.bars[20].t).x - px) < 0.5);
  assert.equal(panBy(LIVE_VIEW, 5, null, bars), LIVE_VIEW);
  assert.equal(backOf(LIVE_VIEW, []), 0);
});

test("older pages: asked for near the edge, joined without a hole, widened over an empty stretch, and they end", async () => {
  assert.ok(!wantsOlder(draw(make(400), LIVE_VIEW)) && wantsOlder(draw(make(60), LIVE_VIEW)) && !wantsOlder(null));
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
});

test("the O / H / L / C line fits one row at 360, on dear and cheap coins", () => {
  for (const [p, tick] of [[118_432.1, 0.1], [1546.37, 0.01], [0.00001234, 1e-8]]) for (const width of [336, 516, 900]) {
    const s = strip(readout({ t: T0, o: p, h: p * 1.01, l: p * 0.99, c: p, v: 38_240 }, tick, tf, "UTC", "ETH"), width);
    const chars = s.cells.flat().join("").length + s.change.length + (s.when?.length ?? 0);
    assert.ok(chars * s.size * 0.6 + s.cells.length * 9 <= width, `${p} at ${width}`);
  }
  assert.equal(strip(null, 336), null);
});

test("candles, levels and the countdown stay in the box at any scroll and zoom", () => {
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 300; k++) {
    const t = TIMEFRAMES[k % 7], bars = make(1 + Math.floor(rnd() * 700), T0, t.step), box = { bars, width: 320 + rnd() * 900, height: 208 + rnd() * 500, tick: 0.01, tf: t, zone: "UTC", clock: true };
    let view = LIVE_VIEW, v = chartLayout({ ...box, view });
    for (let j = 0; j < 4; j++) { view = rnd() > 0.5 ? panBy(view, (rnd() - 0.3) * 900, v, bars) : zoomBy(view, 0.4 + rnd() * 2, rnd() * 300, v, bars); v = chartLayout({ ...box, view, mark: 60 + rnd() * 80 }); }
    assert.ok(v.bars.length >= 1 && !/NaN|Infinity|undefined/.test(JSON.stringify(v)));
    assert.ok(v.bars.every((b) => b.x >= -v.slot && b.x <= v.plotW + v.slot));
    assert.ok(v.mark.y >= 0 && v.mark.y <= v.plotH && v.mark.clockY >= 0 && v.mark.clockY <= v.plotH);
  }
});

test("right-hand price axis drag: up stretches candles (narrower span), down compresses (wider span), centered and reversible", () => {
  const bars = make(120), base = draw(bars, LIVE_VIEW);
  const up = axisDragFactor(-80), down = axisDragFactor(80);
  assert.ok(up > 1 && down < 1);
  assert.equal(axisDragFactor(0), 1);
  assert.equal(axisDragFactor(NaN), 1);
  assert.equal(axisDragFactor(Infinity), 1);
  assert.ok(Math.abs(up * down - 1) < 1e-12, "up then equal down returns exact factor 1");

  const stretchedView = scaleYBy(LIVE_VIEW, up, null, base);
  const stretched = draw(bars, stretchedView);
  const compressedView = scaleYBy(LIVE_VIEW, down, null, base);
  const compressed = draw(bars, compressedView);
  assert.ok(stretched.yScaled && compressed.yScaled);
  assert.ok(stretched.priceHi - stretched.priceLo < base.priceHi - base.priceLo, "drag up narrows price span (taller candles)");
  assert.ok(compressed.priceHi - compressed.priceLo > base.priceHi - base.priceLo, "drag down widens price span (flatter candles)");
  const mid = (v) => (v.priceHi + v.priceLo) / 2;
  assert.ok(Math.abs(mid(stretched) - mid(base)) < 1e-6, "axis drag scales around visible center");
  assert.ok(Math.abs(mid(compressed) - mid(base)) < 1e-6);

  // Volume histogram stays bottom-anchored and unchanged by price scaling
  assert.equal(stretched.volUp, base.volUp);
  assert.equal(stretched.volDown, base.volDown);
  assert.equal(compressed.volUp, base.volUp);
});

test("two-finger pinch guards: near-zero spans, diagonal horizontal pinch stays auto-fit, vertical pinch anchors midpoint price", () => {
  const bars = make(120), base = draw(bars, LIVE_VIEW);

  // Near-zero span guard: < PINCH_MIN_SPAN never divides or unlocks Y
  const tiny = pinchMetrics({ dx: 10, dy: 10, midX: 120, midY: 100 }, { dx: 60, dy: 60, midX: 120, midY: 100 });
  assert.equal(tiny.xFactor, 1);
  assert.equal(tiny.yFactor, 1);
  assert.equal(tiny.yUnlocked, false);
  assert.ok(PINCH_MIN_SPAN >= 24);

  // Diagonal horizontal pinch: wide horizontal spread with smaller vertical wobble stays auto-fit
  const diag = pinchMetrics({ dx: 140, dy: 40, midX: 150, midY: 100 }, { dx: 220, dy: 70, midX: 150, midY: 102 });
  assert.ok(diag.xFactor > 1.5);
  assert.equal(diag.yUnlocked, false);
  assert.equal(diag.yFactor, 1);
  assert.equal(diag.yPanActive, false);
  const afterDiag = pinchView(LIVE_VIEW, { ...diag, anchorY: diag.anchorY }, base, bars);
  assert.equal(afterDiag.yScale, null, "diagonal horizontal pinch keeps Y auto-fit");
  assert.ok(afterDiag.count < base.plotW / base.slot, "horizontal pinch still zooms X");

  // Explicit vertical pinch (fingers apart) unlocks Y and keeps anchor price fixed at midpoint Y
  const anchorY = 60;
  const vert = pinchMetrics({ dx: 30, dy: 60, midX: 140, midY: anchorY }, { dx: 36, dy: 120, midX: 140, midY: anchorY });
  assert.equal(vert.yUnlocked, true);
  assert.equal(vert.yFactor, 2);
  const priceAt = (v, y) => v.priceHi - ((y - v.plotTop) / v.plotInner) * (v.priceHi - v.priceLo);
  const beforePrice = priceAt(base, anchorY);
  const vView = pinchView(LIVE_VIEW, vert, base, bars);
  const vLayout = draw(bars, vView);
  assert.ok(vLayout.yScaled);
  assert.ok(Math.abs(priceAt(vLayout, anchorY) - beforePrice) < 0.05, "anchor price stays pinned under fingers");
  assert.ok(vLayout.priceHi - vLayout.priceLo < base.priceHi - base.priceLo, "fingers apart = narrower price span / taller candles");

  // Two-finger vertical pan shifts priceCenter naturally without altering Y scale
  const panStart = { dx: 100, dy: 30, midX: 140, midY: 100 };
  const panCur = { dx: 100, dy: 30, midX: 140, midY: 130 };
  const pm = pinchMetrics(panStart, panCur);
  assert.equal(pm.yUnlocked, false);
  assert.equal(pm.yPanActive, true);
  const panned = draw(bars, pinchView(LIVE_VIEW, pm, base, bars));
  assert.ok((panned.priceHi + panned.priceLo) / 2 > (base.priceHi + base.priceLo) / 2, "dragging two fingers down shifts window to higher prices");
  const shifted = draw(bars, panYBy(LIVE_VIEW, 30, base));
  assert.ok((shifted.priceHi + shifted.priceLo) / 2 > (base.priceHi + base.priceLo) / 2);
  assert.deepEqual(panYBy(LIVE_VIEW, NaN, base), LIVE_VIEW);

  // Repeated frames from the same snapshot never exponentially compound
  const frame1 = pinchView(LIVE_VIEW, vert, base, bars);
  const frame2 = pinchView(LIVE_VIEW, vert, base, bars);
  assert.deepEqual(frame1, frame2);
});

test("Y-scale clamping, live ticks preserving manual scale, pan safety, unified mapping, and negative-tick suppression", () => {
  const bars = make(120), base = draw(bars, LIVE_VIEW);

  // Clamped min/max bounds, never NaN/Infinity or flat line
  const maxV = scaleYBy(LIVE_VIEW, 1e9, null, base);
  const minV = scaleYBy(LIVE_VIEW, 1e-9, null, base);
  assert.equal(maxV.yScale, MAX_Y_SCALE);
  assert.equal(minV.yScale, MIN_Y_SCALE);
  assert.ok(Number.isFinite(draw(bars, maxV).priceHi - draw(bars, maxV).priceLo) && draw(bars, maxV).priceHi - draw(bars, maxV).priceLo > 0);
  const minLayout = draw(bars, minV);
  assert.ok(minLayout.prices.every((p) => !p.label || !p.label.startsWith("-")), "no negative axis labels on positive markets");

  // Live candle ticks preserve active manual Y scale rather than resetting to auto-fit
  const manual = scaleYBy(LIVE_VIEW, 2.5, null, base);
  const withLiveTick = [...bars, { t: T0 + 120 * HOUR, o: 102, h: 112, l: 98, c: 108, v: 2 }];
  const tickLayout = draw(withLiveTick, manual);
  assert.equal(tickLayout.yScaled, true);
  assert.ok(Math.abs(manual.yScale - 2.5) < 1e-9);

  // Pan safety: panning into a drastically different price regime clamps priceCenter onto visible candles
  const regime = Array.from({ length: 120 }, (_, i) => ({ t: T0 + i * HOUR, o: i < 60 ? 500 : 100, h: i < 60 ? 510 : 110, l: i < 60 ? 490 : 90, c: i < 60 ? 505 : 105, v: 1 }));
  const rLive = draw(regime, LIVE_VIEW);
  const rZoomed = scaleYBy(LIVE_VIEW, 2, null, rLive);
  const rPanned = panBy(rZoomed, 5000, rLive, regime);
  assert.equal(rPanned.yScale, 2);
  const rPannedLayout = draw(regime, rPanned);
  assert.ok(rPannedLayout.priceHi >= rPannedLayout.candleLo && rPannedLayout.priceLo <= rPannedLayout.candleHi, "visible candles never vanish off-screen");
  assert.ok(Math.abs(clampPriceCenter(1e9, 10, 90, 110) - 112.5) < 1e-6);
  assert.ok(Math.abs(clampPriceCenter(-1e9, 10, 90, 110) - 87.5) < 1e-6);

  // Unified price mapping: lines, candles, and mark all move together when Y-scaled (and out-of-range lines clamp with arrows)
  const line = [{ kind: "entry", label: "Entry", price: 102 }, { kind: "order", label: "TP", price: 108 }];
  const a = chartLayout({ bars, width: 340, height: 224, mark: 102, tick: 0.01, tf, zone: "UTC", lines: line, view: LIVE_VIEW, clock: true });
  const b = chartLayout({ bars, width: 340, height: 224, mark: 102, tick: 0.01, tf, zone: "UTC", lines: line, view: manual, clock: true });
  const inRange = b.lines.find((l) => l.label.startsWith("Entry"));
  const outRange = b.lines.find((l) => l.label.startsWith("TP"));
  assert.ok(inRange && inRange.y != null && Math.abs(inRange.y - b.mark.y) < 0.2, "entry line and mark share exact scaled mapper");
  assert.equal(outRange?.y, null, "line pushed above zoomed window hides dashed stroke");
  assert.ok(outRange?.label.endsWith("↑"), "and keeps edge arrow tag");
  assert.notEqual(a.mark.y, b.mark.y, "mark moved with Y scale");
});

test("reset triggers: axis double-tap resets Y only; canvas/Back-to-live/symbol/interval reset both X and Y", () => {
  const bars = make(200), live = draw(bars, LIVE_VIEW);
  const xZoomed = zoomBy(panBy(LIVE_VIEW, 120, live, bars), 2, 160, live, bars);
  const both = scaleYBy(xZoomed, 3, null, draw(bars, xZoomed));
  assert.ok(both.count != null && both.back > 0 && both.yScale === 3);

  const yOnly = resetY(both);
  assert.equal(yOnly.yScale, null);
  assert.equal(yOnly.priceCenter, null);
  assert.equal(yOnly.count, both.count, "Y reset keeps X zoom");
  assert.equal(yOnly.back, both.back, "Y reset keeps horizontal pan");
  assert.equal(yOnly.from, both.from);
  assert.deepEqual(LIVE_VIEW, { count: null, back: 0, from: null, yScale: null, priceCenter: null });

  // Source pins for explicit reset wiring and scoped axis hitbox
  const ui = readFileSync(new URL("../components/CandleChart.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.match(ui, /resetY: \(\) => \{ snap\.current = null; move\(\(w\) => resetY\(w\)\); \}/);
  assert.match(ui, /reset: \(\) => \{ snap\.current = null; move\(\(\) => LIVE_VIEW\); \}/);
  assert.match(ui, /aria-label="Back to the live candle" onClick=\{\(\) => \{ snap\.current = null; move\(\(\) => LIVE_VIEW\); \}\}/);
  assert.match(ui, /const view = held\.key === key \? held\.view : LIVE_VIEW/);
  assert.match(css, /\.nx-chart-axis \{ touch-action: none; cursor: ns-resize;/);
  assert.match(css, /\.nx-candles \{ position: relative; height: 269px; touch-action: pan-y;/);
});

test("a finger up or down is the page's; a lifted finger always lets go; nothing floats over the candles", () => {
  const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8"), g = src("hooks/useChartGestures.ts"), ui = src("components/CandleChart.tsx");
  for (const e of ["touchend", "touchcancel", "blur"]) assert.match(g, new RegExp(`addEventListener\\("${e}"`));
  assert.match(g, /mode === "page"\) return;/);
  assert.match(ui, /className="nx-ohlc"/);
  assert.doesNotMatch(ui, /setTimeout|PICK_MS|whiteSpace: "pre"/);
});
