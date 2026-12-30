import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIRST_BARS, TIMEFRAMES, VOL_SHARE, barAt, barsFrom, candleUrl, candlesOk, coins, chartLayout, chartNote, niceStep, readout, timeframeOf, timeLabel, zoneOffsetMs } from "./candleChart.mjs";

const HOUR = 3_600_000, T0 = Date.UTC(2026, 11, 20);
const tf = (id) => timeframeOf(id);
const reply = (n, step, start = T0, px = (i) => 1500 + 20 * Math.sin(i / 5)) => {
  const b = { s: "ok", t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < n; i++) { const o = px(i), c = px(i + 1); b.t.push((start + i * step) / 1000); b.o.push(o); b.c.push(c); b.h.push(Math.max(o, c) + 2); b.l.push(Math.min(o, c) - 2); b.v.push(1); }
  return b;
};

test("seven candle sizes; anything else stored on the device opens on 15m", () => {
  assert.deepEqual(TIMEFRAMES.map((t) => t.label), ["1m", "5m", "15m", "1h", "4h", "1D", "1W"]);
  for (const v of [null, "", "3m", "4H"]) assert.equal(timeframeOf(v).id, "15m");
  assert.equal(timeframeOf("1D").id, "1D");
});

test("the address holds still (4 hours on 1m, else all day), ends after now, and asks for enough bars", () => {
  for (const t of TIMEFRAMES) {
    const a = candleUrl("PERP_ETH_USDC", t, T0 + 1), b = candleUrl("PERP_ETH_USDC", t, T0 + (t.id === "1m" ? 4 : 24) * HOUR - 1);
    assert.equal(a, b, t.id);
    const q = new URL(a).searchParams, from = Number(q.get("from")) * 1000, to = Number(q.get("to")) * 1000;
    assert.ok(to > T0 + 24 * HOUR, "a bar opening right now is inside the window");
    assert.ok(T0 - from >= (FIRST_BARS - 1) * t.step, `${t.id} asks far enough back`);
    assert.equal(q.get("resolution"), t.id === "4h" ? "60" : t.res, "Orderly serves no 4h bars");
  }
});

test("an unread reply is null, never an empty chart; a market with no candles says so", () => {
  for (const bad of [null, {}, { s: "error" }, { s: "ok" }, "<html>"]) { assert.equal(candlesOk(bad), false); assert.equal(barsFrom(bad, tf("15m")), null); }
  assert.deepEqual(barsFrom({ s: "no_data" }, tf("15m")), []);
  assert.equal(chartNote(null, undefined), "Reading candles…");
  assert.match(chartNote(null, null), /Couldn’t read/);
  assert.match(chartNote([], {}), /No candles/);
  assert.equal(chartNote([{}], {}), null);
});

test("4h candles are built from hourly ones on UTC boundaries", () => {
  const bars = barsFrom(reply(12, HOUR), tf("4h"));
  assert.deepEqual(bars.map((b) => b.t), [T0, T0 + 4 * HOUR, T0 + 8 * HOUR]);
  const hours = barsFrom(reply(12, HOUR), tf("1h")).slice(0, 4);
  assert.deepEqual([bars[0].o, bars[0].c, bars[0].h, bars[0].l], [hours[0].o, hours[3].c, Math.max(...hours.map((b) => b.h)), Math.min(...hours.map((b) => b.l))]);
});

test("everything drawn stays inside the box, at any size, on any market", () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 300; k++) {
    const t = TIMEFRAMES[k % 7], base = 10 ** (rnd() * 11 - 6), n = 1 + Math.floor(rnd() * 170), tick = 10 ** Math.floor(Math.log10(base) - 4);
    const bars = barsFrom(reply(n, t.id === "4h" ? HOUR : t.step, T0, (i) => base * (1 + 0.05 * Math.sin(i * rnd()))), t);
    const width = 300 + Math.floor(rnd() * 900), height = [224, 320, 400][k % 3], mark = base * (0.9 + rnd() * 0.2);
    const v = chartLayout({ bars, width, height, mark, tick, tf: t, zone: "America/Denver" });
    const ys = [...(v.up + v.down).matchAll(/[MV](?:([\d.-]+) )?([\d.-]+)/g)];
    for (const m of ys) { assert.ok(+m[2] >= -1 && +m[2] <= v.plotH + 1.5, `y ${m[2]} of ${v.plotH}`); if (m[1]) assert.ok(+m[1] >= -2 && +m[1] <= v.plotW + 2, `x ${m[1]} of ${v.plotW}`); }
    assert.equal(v.bars.length, Math.min(bars.length, v.bars.length));
    assert.equal(v.bars.at(-1).t, bars.at(-1).t, "the newest candle is always on screen");
    assert.ok(v.mark.y >= 0 && v.mark.y <= v.plotH, "the mark is always on screen");
    assert.ok(!/NaN|Infinity/.test(JSON.stringify([v.up, v.down, v.prices, v.times])));
    for (const p of v.prices) if (p.label) assert.ok(Math.abs(p.y - v.mark.y) >= 13, "no axis number under the mark's tag");
    for (let i = 1; i < v.times.length; i++) assert.ok(v.times[i].x - v.times[i - 1].x >= 50, "time labels never overlap");
  }
});

test("a candle that closed higher is up, lower is down, unchanged is up; no box or no bars draws nothing", () => {
  const f = tf("1h"), b = (o, c) => ({ t: T0, o, c, h: 12, l: 8 }), draw = (bars) => chartLayout({ bars, width: 340, height: 224, tf: f });
  assert.ok(draw([b(9, 11)]).up && !draw([b(9, 11)]).down);
  assert.ok(draw([b(11, 9)]).down && !draw([b(11, 9)]).up);
  assert.ok(draw([b(9, 9)]).up);
  assert.equal(draw([]), null); assert.equal(draw(null), null);
  assert.equal(chartLayout({ bars: [b(9, 11)], width: 0, height: 0, tf: f }), null);
  assert.equal(draw([b(9, 11)]).mark, null, "an unread mark draws no line");
});

test("hours are the viewer's own, midnight shows the date, daily and 4h candles keep their UTC day", () => {
  const z = "America/Denver"; // UTC-7 in December
  assert.equal(zoneOffsetMs(T0, z), -7 * HOUR);
  assert.equal(zoneOffsetMs(T0 + 1234, "Asia/Kolkata"), 5.5 * HOUR);
  assert.equal(timeLabel(T0 + 7 * HOUR, tf("15m"), z), "Dec 20");
  assert.equal(timeLabel(T0 + 11 * HOUR, tf("15m"), z), "04:00");
  assert.equal(timeLabel(T0, tf("1D"), z), "Dec 20", "not Dec 19, 17:00 in Denver");
  const labels = chartLayout({ bars: barsFrom(reply(160, HOUR), tf("1h")), width: 340, height: 224, tf: tf("1h"), zone: z }).times.map((t) => t.label);
  assert.ok(labels.length >= 2 && labels.every((l) => /^Dec \d+$/.test(l)) && new Set(labels).size === labels.length, labels.join(" "));
});

test("round steps, the nearest candle, and what a tapped candle says", () => {
  assert.equal(niceStep(100, 5), 20); assert.equal(niceStep(0.00012, 4), 0.00005); assert.equal(niceStep(9, 4), 2.5);
  const v = chartLayout({ bars: barsFrom(reply(50, HOUR), tf("1h")), width: 340, height: 224, tf: tf("1h") });
  assert.equal(barAt(v, -50), 0); assert.equal(barAt(v, 9999), v.bars.length - 1); assert.equal(barAt(v, v.bars[20].x + 1), 20); assert.equal(barAt(null, 3), null);
  const r = readout({ t: T0, o: 100, h: 104, l: 99, c: 102 }, 0.01, tf("1h"), "UTC");
  assert.deepEqual([r.when, r.change, r.up, r.cells.slice(0, 4).flat().join(" ")], ["Dec 20, 00:00", "+2.00%", true, "O 100.00 H 104.00 L 99.00 C 102.00"]);
  assert.equal(readout({ t: T0, o: 100, h: 104, l: 99, c: 98 }, 0.01, tf("1h"), "UTC").change, "−2.00%");
  assert.equal(readout({ t: T0, o: 5, h: 5, l: 5, c: 5 }, 0.01, tf("1h"), "UTC").up, null);
  assert.equal(readout(null, 0.01, tf("1h")), null);
});

test("volume: summed into the 4h candle, a backdrop inside the plot, and unread is never 0", () => {
  const src = reply(12, HOUR); src.v = src.v.map((_, i) => i + 1);
  assert.deepEqual(barsFrom(src, tf("4h")).map((b) => b.v), [10, 26, 42]);
  assert.deepEqual(barsFrom(src, tf("1h")).map((b) => b.v), src.v);
  const box = { width: 340, height: 224, tick: 0.01, tf: tf("1h"), zone: "UTC" }, v = chartLayout({ ...box, bars: barsFrom(src, tf("1h")) });
  const tall = [...(v.volUp + v.volDown).matchAll(/v-([\d.]+)/g)].map((m) => +m[1]);
  assert.equal(tall.length, 12); assert.ok(Math.max(...tall) <= v.plotH * VOL_SHARE + 0.1 && Math.min(...tall) >= 1);
  const none = { ...src, v: undefined }, bare = barsFrom(none, tf("1h")), w = chartLayout({ ...box, bars: bare });
  assert.deepEqual([bare[0].v, w.volUp + w.volDown, w.up === v.up, w.down === v.down], [null, "", true, true], "the candles are the same with or without it");
  assert.equal(barsFrom({ ...src, v: src.v.map((x, i) => (i ? x : null)) }, tf("1h"))[0].v, null);
  assert.equal(readout(bare[0], 0.01, tf("1h"), "UTC", "ETH").cells[4][1], "—");
  assert.equal(readout({ t: T0, o: 1, h: 1, l: 1, c: 1, v: 38_240 }, 0.01, tf("1h"), "UTC", "ETH").cells[4][1], "38.2K ETH");
  assert.deepEqual([null, 0, 0.0312, 412.4, 999.9, 1_240_000, 2.5e9].map(coins), ["—", "0", "0.0312", "412", "1000", "1.24M", "2.5B"]);
});

test("your levels: near ones come into view, a far one waits at the edge with an arrow, labels never overlap or leave the plot", () => {
  const bars = barsFrom(reply(60, HOUR), tf("1h")), box = { bars, width: 340, height: 224, tick: 0.01, tf: tf("1h"), zone: "UTC" };
  const lo = Math.min(...bars.map((b) => b.l)), hi = Math.max(...bars.map((b) => b.h)), mid = (lo + hi) / 2, mark = mid;
  const line = (label, price, kind = "order") => ({ kind, label, price });
  const near = chartLayout({ ...box, mark, lines: [line("Entry", mid, "entry"), line("TP", hi + (hi - lo) * 0.3)] });
  assert.ok(near.lines.every((l) => l.y > 0 && l.y < near.plotH), "a level just outside the candles is brought into view");
  const bare = chartLayout({ ...box, mark }), tall = (v) => { const ys = [...(v.up + v.down).matchAll(/M[\d.-]+ ([\d.-]+)/g)].map((m) => +m[1]); return Math.max(...ys) - Math.min(...ys); }, far = chartLayout({ ...box, mark, lines: [line("Liq.", lo / 3, "liq"), line("TP", hi * 3)] });
  assert.ok(tall(far) > tall(bare) * 0.8, "a liquidation far away never flattens the candles: it takes one label's height");
  const both = chartLayout({ ...box, mark, lines: [line("Liq.", hi * 3, "liq"), line("TP", hi)] });
  assert.equal(both.lines[1].at, both.lines[1].y, "a label at the edge never pushes another off its own line");
  assert.deepEqual(far.lines.map((l) => [l.y, l.label.slice(-1)]), [[null, "↑"], [null, "↓"]]);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 200; k++) {
    const lines = Array.from({ length: 1 + (k % 8) }, (_, i) => line(`L${i}`, mid * (0.9 + rnd() * 0.2)));
    const v = chartLayout({ ...box, mark, lines });
    assert.equal(v.lines.length, lines.length);
    v.lines.forEach((l, i) => { assert.ok(l.at >= 7 && l.at <= v.plotH - 7); if (i) assert.ok(l.at - v.lines[i - 1].at >= 14.8, "labels stay apart"); if (l.y != null) assert.ok(l.y >= 0 && l.y <= v.plotH); });
    assert.ok(v.mark.y >= 0 && v.mark.y <= v.plotH);
  }
});

test("the component draws, it doesn't compute; the page scrolls under a thumb; its height is fixed in CSS", () => {
  const ui = readFileSync(new URL("../components/CandleChart.tsx", import.meta.url), "utf8"), css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /Math\.|toFixed|toLocaleString|preventDefault|onTouchMove|onWheel/);
  assert.doesNotMatch(ui, /24h_close|useLiveRows/, "candles are Orderly's bars only: its 24h close lags and drew a drop that never happened");
  assert.match(css, /\.nx-candles \{ position: relative; height: 269px; touch-action: pan-y;/);
});
