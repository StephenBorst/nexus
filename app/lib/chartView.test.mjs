import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TIMEFRAMES, chartLayout, readout, timeframeOf } from "./candleChart.mjs";
import { HISTORY_START, LIVE_VIEW, MAX_COUNT, MIN_COUNT, PAGE_BARS, backOf, isBack, joinBars, loadOlder, panBy, strip, timeLeft, wantsOlder, zoomBy } from "./chartView.mjs";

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

test("a finger up or down is the page's; a lifted finger always lets go; nothing floats over the candles", () => {
  const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8"), g = src("hooks/useChartGestures.ts"), ui = src("components/CandleChart.tsx");
  for (const e of ["touchend", "touchcancel", "blur"]) assert.match(g, new RegExp(`addEventListener\\("${e}"`));
  assert.match(g, /mode === "page"\) return;/);
  assert.match(ui, /className="nx-ohlc"/);
  assert.doesNotMatch(ui, /setTimeout|PICK_MS|whiteSpace: "pre"/);
});
