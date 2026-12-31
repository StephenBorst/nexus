// ── Simple Trade's candle chart (borst 2026-12-23): Orderly's public bars, and every word printed around them ────────
// TradingView Lightweight Charts draws them (app/components/candleEngine.ts, its own chunk). What it is told to show, and older
// candles: chartView.mjs. Indicators and drawing tools stay in Pro.
//
// The candles are Orderly's bars exactly as it sends them. Never "carry" the newest one with /futures' 24h_close: that number
// lags (BTC read 47,000 there while its bar and the mark were at 47,215), and it drew a drop that never happened. The dashed
// line and its tag are the live MARK, the same number the header prints and positions are valued at.
// Pure, tested (candleChart.test.mjs).

import { hourlyBarsFromTv, dedupeBars, fourHourBars, ORDERLY_TV } from "./fourHourBars.mjs";
import { tickPrice } from "./tickPrice.mjs";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, WEEK = 7 * DAY;
// the longest a month and a year run: `step` only has to reach far enough back and spot a hole, never to place a candle
const MONTH = 31 * DAY, YEAR = 366 * DAY;

/** `res` = what Orderly is asked for; it serves no yearly bars, so those are built from monthly ones; 4h ones are built from 1h (fourHourBars.mjs). */
export const TIMEFRAMES = Object.freeze([
  { id: "1m", label: "1M", res: "1", step: MIN, words: "1-minute" },
  { id: "5m", label: "5M", res: "5", step: 5 * MIN, words: "5-minute" },
  { id: "15m", label: "15M", res: "15", step: 15 * MIN, words: "15-minute" },
  { id: "30m", label: "30M", res: "30", step: 30 * MIN, words: "30-minute" },
  { id: "1h", label: "1H", res: "60", step: HOUR, words: "1-hour" },
  { id: "4h", label: "4H", res: "60", step: 4 * HOUR, words: "4-hour" },
  { id: "12h", label: "12H", res: "12h", step: 12 * HOUR, words: "12-hour" },
  { id: "1D", label: "1D", res: "1D", step: DAY, words: "daily" },
  { id: "1W", label: "1W", res: "1W", step: WEEK, words: "weekly" },
  { id: "1Mo", label: "1MO", res: "1M", step: MONTH, words: "monthly" },
  { id: "1Y", label: "1Y", res: "1M", step: YEAR, words: "yearly" },
]);
/** The toolbar's four pills, each opening its own sizes. */
export const TF_GROUPS = Object.freeze([
  { id: "M", words: "Minute", tfs: ["1m", "5m", "15m", "30m"] },
  { id: "H", words: "Hour", tfs: ["1h", "4h", "12h"] },
  { id: "D", words: "Day and week", tfs: ["1D", "1W"] },
  { id: "Y", words: "Month and year", tfs: ["1Mo", "1Y"] },
]);

/** Bars rolled up into calendar months or years (UTC). Orderly's monthly reply also carries stray mid-day bars: they fold into their month. */
export function calendarBars(bars, unit) {
  const out = [];
  for (const b of bars) {
    const d = new Date(b.t), t = Date.UTC(d.getUTCFullYear(), unit === "year" ? 0 : d.getUTCMonth(), 1), last = out[out.length - 1];
    if (last?.t !== t) out.push({ ...b, t });
    else { last.h = Math.max(last.h, b.h); last.l = Math.min(last.l, b.l); last.c = b.c; if (b.v != null) last.v = (last.v ?? 0) + b.v; }
  }
  return out;
}
export const TIMEFRAME_KEY = "nx_simple_tf_v1";
/** What this device last picked, else 15m (what the Pro chart opens on). */
export const timeframeOf = (id) => TIMEFRAMES.find((t) => t.id === id) || TIMEFRAMES[2];

export const CANDLES_EVERY_MS = 15_000;
/** The most candles a wide screen opens on; a phone opens on fewer (MIN_SLOT px each). Zoom goes past both (chartView.mjs). */
export const MAX_BARS = 160;
export const MIN_SLOT = 5;
/** Candles in the live read, re-read every 15 s; older ones come a page at a time (chartView.mjs loadOlder). */
export const FIRST_BARS = 500;
/** The O / H / L / C line's height, out of the chart box's own. */
export const STRIP_H = 16;

/** One URL a UTC day per market + timeframe (its end sits two days ahead), so every refresh asks the same address. 1m moves every 4 h, or by evening each refresh would carry a day of minutes. */
export function candleUrl(symbol, tf, now) {
  const every = tf.step < 5 * MIN ? 4 * HOUR : DAY, start = Math.floor(now / every) * every, to = start + 2 * DAY;
  // months and years: 500 of them would reach back before 1970, so ask from where Orderly's candles start
  const from = tf.step >= MONTH ? Date.UTC(2023, 0, 1) : start - FIRST_BARS * tf.step;
  return `${ORDERLY_TV}?symbol=${encodeURIComponent(symbol)}&resolution=${tf.res}&from=${from / 1000}&to=${to / 1000}`;
}

/** A reply worth keeping: Orderly's bars, or its "no data" for a market with none. */
export const candlesOk = (b) => !!b && (b.s === "no_data" || (b.s === "ok" && Array.isArray(b.t) && Array.isArray(b.c)));

/**
 * The bars of a reply, oldest first; null = unread. `v` = what traded in the bar, in coins; null = Orderly didn't say (never 0).
 * The volume is put on here: fourHourBars.mjs is shared with the graders and carries prices only.
 */
export function barsFrom(body, tf) {
  if (!candlesOk(body)) return null;
  let bars;
  try { bars = dedupeBars(hourlyBarsFromTv(body)); } catch { return null; }
  const traded = new Map();
  (Array.isArray(body.v) ? body.t : []).forEach((s, i) => { const v = body.v[i] == null || body.v[i] === "" ? NaN : Number(body.v[i]); if (v >= 0) traded.set(Number(s) * 1000, v); });
  const sum = (ts) => { const got = ts.map((t) => traded.get(t)).filter((v) => v != null); return got.length ? got.reduce((a, b) => a + b, 0) : null; };
  const four = tf.id === "4h";
  const out = (four ? fourHourBars(bars) : bars).map((b) => ({ ...b, v: sum(four ? [0, 1, 2, 3].map((h) => b.t + h * HOUR) : [b.t]) }));
  return tf.id === "1Mo" ? calendarBars(out, "month") : tf.id === "1Y" ? calendarBars(out, "year") : out;
}

/** "1.24M" / "38.2K" / "412" / "0.031": an amount of coins, short. */
export function coins(v) {
  if (v == null) return "—";
  for (const [n, s] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (v >= n) return `${Number((v / n).toPrecision(3))}${s}`;
  return String(Number(v.toPrecision(3)));
}

/** Your levels (chartLines.mjs) may stretch the price range this far past the candles' own; one further out waits at the edge. */
export const LINE_STRETCH = 1.8;
export const TAG_GAP = 15;
const plain = (p, tick) => tickPrice(p, tick).slice(1); // the axis carries no $ signs
/** A number on the price axis. Squeezed far enough the axis runs under zero, where no price is. */
export const axisPrice = (p, tick) => (p > 0 ? plain(p, tick) : "");
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * "09:45" / "Dec 23". Intraday in the viewer's own zone; 4h and daily bars are UTC days, so their dates are too.
 * `mark` = the library's tick size (0 year, 1 month, 2 day): weeks inside one month say their day, not the month again.
 * @param {number} t @param {any} tf @param {string} [zone] @param {number} [mark]
 */
export function timeLabel(t, tf, zone, mark = 1) {
  const intraday = tf.step < 4 * HOUR;
  if (tf.step >= YEAR) return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", year: "numeric" }).format(t);
  if (tf.step >= WEEK && mark < 2) return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" }).format(t);
  const at = (o) => new Intl.DateTimeFormat("en-US", { timeZone: intraday ? zone : "UTC", ...o }).format(t);
  const hm = at({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return intraday && hm !== "00:00" ? hm : at({ month: "short", day: "numeric" });
}

/**
 * @typedef {{ kind: import("./chartLines.mjs").Line["kind"], label: string, y: number|null, at: number, w: number }} Tag
 * The labels sit on their lines, pushed apart where two would overlap, always inside the plot.
 * @param {Tag[]} tags @param {number} plotH @returns {Tag[]}
 */
export function placeTags(tags, plotH) {
  const out = tags.sort((a, b) => a.at - b.at), low = plotH - 8;
  out.forEach((t, i) => { t.at = Math.max(t.at, i ? out[i - 1].at + TAG_GAP : 8); });
  for (let i = out.length - 1; i >= 0; i--) out[i].at = r1(Math.min(out[i].at, low - (out.length - 1 - i) * TAG_GAP, i < out.length - 1 ? out[i + 1].at - TAG_GAP : low));
  return out;
}

/** A candle's own time, whole. @param {number} t @param {any} tf @param {string} [zone] */
export function whenLabel(t, tf, zone) {
  const at = (o) => new Intl.DateTimeFormat("en-US", { timeZone: tf.step < 4 * HOUR ? zone : "UTC", ...o }).format(t);
  if (tf.step >= YEAR) return at({ year: "numeric" });
  if (tf.step >= MONTH) return at({ month: "short", year: "numeric" });
  return tf.step >= DAY ? at({ month: "short", day: "numeric", year: "numeric" }) : at({ month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** What a picked candle says: when, its move, O / H / L / C and what traded (in coins). `up` null = it closed where it opened. */
export function readout(bar, tick, tf, zone, coin = "") {
  if (!bar) return null;
  const pct = (bar.c / bar.o - 1) * 100;
  return {
    when: whenLabel(bar.t, tf, zone), change: `${pct > 0 ? "+" : pct < 0 ? "−" : ""}${Math.abs(pct).toFixed(2)}%`, up: pct === 0 ? null : pct > 0,
    cells: [["O", plain(bar.o, tick)], ["H", plain(bar.h, tick)], ["L", plain(bar.l, tick)], ["C", plain(bar.c, tick)], ["Vol", `${coins(bar.v)}${bar.v == null || !coin ? "" : ` ${coin}`}`]],
  };
}

/** What a screen reader hears, and the one line shown when there is nothing to draw. */
export const chartName = (market, tf, mark, tick) => `${market} ${tf.words} candles${Number(mark) > 0 ? `, mark price ${tickPrice(mark, tick)}` : ""}`;
export const chartNote = (bars, data) => (data === undefined ? "Reading candles…" : bars == null ? "Couldn’t read the candles. Trying again." : bars.length ? null : "No candles on this market yet.");
