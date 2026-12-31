import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIRST_BARS, TIMEFRAMES, axisPrice, barsFrom, candleUrl, candlesOk, coins, chartNote, readout, timeframeOf, timeLabel } from "./candleChart.mjs";

const HOUR = 3_600_000, T0 = Date.UTC(2026, 11, 20);
const tf = (id) => timeframeOf(id);
const reply = (n, step, start = T0, px = (i) => 1500 + 20 * Math.sin(i / 5)) => {
  const b = { s: "ok", t: [], o: [], h: [], l: [], c: [], v: [] };
  for (let i = 0; i < n; i++) { const o = px(i), c = px(i + 1); b.t.push((start + i * step) / 1000); b.o.push(o); b.c.push(c); b.h.push(Math.max(o, c) + 2); b.l.push(Math.min(o, c) - 2); b.v.push(1); }
  return b;
};

test("eleven candle sizes; anything else stored on the device opens on 15m", () => {
  assert.deepEqual(TIMEFRAMES.map((t) => t.label), ["1M", "5M", "15M", "30M", "1H", "4H", "12H", "1D", "1W", "1MO", "1Y"]);
  for (const v of [null, "", "3m", "4H"]) assert.equal(timeframeOf(v).id, "15m");
  assert.equal(timeframeOf("1D").id, "1D");
});

test("the address holds still (4 hours on 1m, else all day), ends after now, and asks for enough bars", () => {
  for (const t of TIMEFRAMES) {
    const a = candleUrl("PERP_ETH_USDC", t, T0 + 1), b = candleUrl("PERP_ETH_USDC", t, T0 + (t.id === "1m" ? 4 : 24) * HOUR - 1);
    assert.equal(a, b, t.id);
    const q = new URL(a).searchParams, from = Number(q.get("from")) * 1000, to = Number(q.get("to")) * 1000;
    assert.ok(to > T0 + 24 * HOUR, "a bar opening right now is inside the window");
    assert.ok(t.step > 7 * 24 * HOUR ? from <= Date.UTC(2023, 8, 1) : T0 - from >= (FIRST_BARS - 1) * t.step, `${t.id} asks far enough back`);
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

test("hours are the viewer's own, midnight shows the date, daily and 4h candles keep their UTC day", () => {
  const z = "America/Denver"; // UTC-7 in December
  assert.equal(timeLabel(T0 + 7 * HOUR, tf("15m"), z), "Dec 20");
  assert.equal(timeLabel(T0 + 11 * HOUR, tf("15m"), z), "04:00");
  assert.equal(timeLabel(T0, tf("1D"), z), "Dec 20", "not Dec 19, 17:00 in Denver");
  assert.deepEqual([timeLabel(T0, tf("1W"), z, 1), timeLabel(T0, tf("1W"), z, 2)], ["Dec 2026", "Dec 20"], "two weeks of one month never read the same");
  assert.deepEqual([axisPrice(1546.5, 0.01), axisPrice(-3, 0.01), axisPrice(0, 0.01)], ["1,546.50", "", ""], "no price under zero");
});

test("months and years: stray monthly bars fold into their month, years are built from months", () => {
  const t = [Date.UTC(2025, 11, 1), Date.UTC(2025, 11, 1, 13, 30), Date.UTC(2026, 0, 1), Date.UTC(2026, 1, 1)].map((x) => x / 1000);
  const body = { s: "ok", t, o: [1, 2, 3, 4], h: [5, 2, 9, 6], l: [1, 2, 2, 3], c: [2, 2, 4, 5], v: [10, 0, 20, 30] };
  assert.deepEqual(barsFrom(body, tf("1Mo")).map((b) => [b.t, b.c, b.v]), [[Date.UTC(2025, 11, 1), 2, 10], [Date.UTC(2026, 0, 1), 4, 20], [Date.UTC(2026, 1, 1), 5, 30]]);
  assert.deepEqual(barsFrom(body, tf("1Y")).map((b) => [b.t, b.o, b.h, b.l, b.c, b.v]), [[Date.UTC(2025, 0, 1), 1, 5, 1, 2, 10], [Date.UTC(2026, 0, 1), 3, 9, 2, 5, 50]]);
  assert.deepEqual([timeLabel(Date.UTC(2026, 0, 1), tf("1Y")), timeLabel(Date.UTC(2026, 0, 1), tf("1Mo"))], ["2026", "Jan 2026"]);
});

test("what a picked candle says", () => {
  const r = readout({ t: T0, o: 100, h: 104, l: 99, c: 102 }, 0.01, tf("1h"), "UTC");
  assert.deepEqual([r.when, r.change, r.up, r.cells.slice(0, 4).flat().join(" ")], ["Dec 20, 00:00", "+2.00%", true, "O 100.00 H 104.00 L 99.00 C 102.00"]);
  assert.equal(readout({ t: T0, o: 100, h: 104, l: 99, c: 98 }, 0.01, tf("1h"), "UTC").change, "−2.00%");
  assert.equal(readout({ t: T0, o: 5, h: 5, l: 5, c: 5 }, 0.01, tf("1h"), "UTC").up, null);
  assert.equal(readout(null, 0.01, tf("1h")), null);
});

test("volume: summed into the 4h candle, and unread is never 0", () => {
  const src = reply(12, HOUR); src.v = src.v.map((_, i) => i + 1);
  assert.deepEqual(barsFrom(src, tf("4h")).map((b) => b.v), [10, 26, 42]);
  assert.deepEqual(barsFrom(src, tf("1h")).map((b) => b.v), src.v);
  const bare = barsFrom({ ...src, v: undefined }, tf("1h"));
  assert.equal(bare[0].v, null);
  assert.equal(barsFrom({ ...src, v: src.v.map((x, i) => (i ? x : null)) }, tf("1h"))[0].v, null);
  assert.equal(readout(bare[0], 0.01, tf("1h"), "UTC", "ETH").cells[4][1], "—");
  assert.equal(readout({ t: T0, o: 1, h: 1, l: 1, c: 1, v: 38_240 }, 0.01, tf("1h"), "UTC", "ETH").cells[4][1], "38.2K ETH");
  assert.deepEqual([null, 0, 0.0312, 412.4, 999.9, 1_240_000, 2.5e9].map(coins), ["—", "0", "0.0312", "412", "1000", "1.24M", "2.5B"]);
});

test("the component draws, it doesn't compute; the page scrolls under a thumb; its height is fixed in CSS", () => {
  const ui = readFileSync(new URL("../components/CandleChart.tsx", import.meta.url), "utf8"), css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /Math\.|toFixed|toLocaleString|preventDefault|onTouchMove|onWheel/);
  assert.doesNotMatch(ui, /24h_close|useLiveRows/, "candles are Orderly's bars only: its 24h close lags and drew a drop that never happened");
  assert.match(css, /\.nx-candles \{ position: relative; height: 269px; touch-action: pan-y;/);
});
