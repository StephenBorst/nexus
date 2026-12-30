// ── Simple Trade's candle chart (borst 2026-12-23): our own, drawn from Orderly's public bars ────────────────────────
// A few SVG paths instead of TradingView's ~930 KB iframe. Everything the chart prints or draws is worked out here, so the
// component (app/components/CandleChart.tsx) formats nothing. Pan, zoom and older candles: chartView.mjs. Indicators and drawing tools stay in Pro.
//
// The candles are Orderly's bars exactly as it sends them. Never "carry" the newest one with /futures' 24h_close: that number
// lags (BTC read 47,000 there while its bar and the mark were at 47,215), and it drew a drop that never happened. The dashed
// line and its tag are the live MARK, the same number the header prints and positions are valued at.
// Pure, tested (candleChart.test.mjs).

import { hourlyBarsFromTv, dedupeBars, fourHourBars, ORDERLY_TV } from "./fourHourBars.mjs";
import { tickPrice, decimalsOf } from "./tickPrice.mjs";
import { MAX_Y_SCALE, MIN_Y_SCALE, backOf, clampPriceCenter } from "./chartView.mjs";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, WEEK = 7 * DAY;

/** `res` = what Orderly is asked for; it serves no 4h bars, so those are built from 1h ones (fourHourBars.mjs). */
export const TIMEFRAMES = Object.freeze([
  { id: "1m", label: "1m", res: "1", step: MIN, words: "1-minute" },
  { id: "5m", label: "5m", res: "5", step: 5 * MIN, words: "5-minute" },
  { id: "15m", label: "15m", res: "15", step: 15 * MIN, words: "15-minute" },
  { id: "1h", label: "1h", res: "60", step: HOUR, words: "1-hour" },
  { id: "4h", label: "4h", res: "60", step: 4 * HOUR, words: "4-hour" },
  { id: "1D", label: "1D", res: "1D", step: DAY, words: "daily" },
  { id: "1W", label: "1W", res: "1W", step: WEEK, words: "weekly" },
]);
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
  return `${ORDERLY_TV}?symbol=${encodeURIComponent(symbol)}&resolution=${tf.res}&from=${(start - FIRST_BARS * tf.step) / 1000}&to=${to / 1000}`;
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
  return (four ? fourHourBars(bars) : bars).map((b) => ({ ...b, v: sum(four ? [0, 1, 2, 3].map((h) => b.t + h * HOUR) : [b.t]) }));
}

/** "1.24M" / "38.2K" / "412" / "0.031": an amount of coins, short. */
export function coins(v) {
  if (v == null) return "—";
  for (const [n, s] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (v >= n) return `${Number((v / n).toPrecision(3))}${s}`;
  return String(Number(v.toPrecision(3)));
}

/** 1 / 2 / 2.5 / 5 × 10^k: the smallest round step that gives at most `max` lines across `span`. */
export function niceStep(span, max) {
  const raw = span / max, p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => Number((m * p).toPrecision(2))).find((s) => s >= raw * (1 - 1e-9)) ?? 10 * p;
}

const TIME_STEPS = { "1m": [1 / 12, 1 / 6, 0.25, 0.5, 1, 2, 3, 4, 6, 12, 24], "5m": [0.25, 0.5, 1, 2, 3, 4, 6, 12], "15m": [1, 2, 3, 4, 6, 12, 24], "1h": [6, 12, 24, 48, 72, 168], "4h": [24, 48, 72, 168, 336, 720], "1D": [168, 336, 720, 1440, 2160], "1W": [4, 8, 13, 26, 52, 104].map((w) => w * 168) };
const LABEL_GAP = 62;
/** Your levels (chartLines.mjs) may stretch the price range this far past the candles' own; one further out waits at the edge. */
export const LINE_STRETCH = 1.8;
const TAG_GAP = 15;
/** The volume bars' share of the plot, along its bottom, behind the candles: a backdrop, so the price range never shrinks for it. */
export const VOL_SHARE = 0.18;
const plain = (p, tick) => tickPrice(p, tick).slice(1); // the axis carries no $ signs
const r1 = (v) => Math.round(v * 10) / 10;

/** How far the viewer's clock sits from UTC at `t`, so "every 4 hours" and "every day" fall on their own hours and midnight. */
export function zoneOffsetMs(t, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(t).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / MIN) * MIN;
}

/** "09:45" / "Dec 23". Intraday in the viewer's own zone; 4h and daily bars are UTC days, so their dates are too. */
export function timeLabel(t, tf, zone) {
  const intraday = tf.step < 4 * HOUR;
  if (tf.step >= WEEK) return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" }).format(t);
  const at = (o) => new Intl.DateTimeFormat("en-US", { timeZone: intraday ? zone : "UTC", ...o }).format(t);
  const hm = at({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return intraday && hm !== "00:00" ? hm : at({ month: "short", day: "numeric" });
}

/**
 * Everything to draw in a width × height box. null = nothing to draw (no bars, or no box yet).
 * @param {{ bars: {t:number,o:number,h:number,l:number,c:number}[] | null, width: number, height: number, mark?: number | null,
 *   tick?: number | null, tf: (typeof TIMEFRAMES)[number], zone?: string, lines?: import("./chartLines.mjs").Line[],
 *   view?: import("./chartView.mjs").View, clock?: boolean }} o  clock = leave room for the countdown by the mark's tag
 */
export function chartLayout({ bars, width, height, mark = null, tick = null, tf, zone, lines = [], view = { count: null, back: 0, from: null, yScale: null, priceCenter: null }, clock = false }) {
  if (!bars?.length || !(width > 120) || !(height > 60)) return null;
  const m = Number(mark) > 0 ? Number(mark) : null;
  const tag = m == null ? null : plain(m, tick);
  const axisW = Math.max(clock ? 52 : 44, Math.ceil((tag ?? plain(bars.at(-1).c, tick)).length * 6.1 + 12)), timeH = 18;
  const plotW = width - axisW, plotH = height - timeH;
  // a short tape (a new listing) sits on the right at a normal width, not stretched across
  const n = bars.length, slot = view.count ? plotW / view.count : Math.min(plotW / Math.min(n, Math.max(2, Math.min(MAX_BARS, Math.floor(plotW / MIN_SLOT)))), 14);
  const back = backOf(view, bars), first = Math.max(0, Math.floor(n - 1 - back - plotW / slot + 1e-6) + 1), last = Math.max(first, Math.min(n, Math.ceil(n - back - 1e-6)) - 1);
  const shown = bars.slice(first, last + 1), x0 = plotW - slot * (n - first - back);
  const candleLo = Math.min(...shown.map((b) => b.l)), candleHi = Math.max(...shown.map((b) => b.h));
  let lo = candleLo, hi = candleHi;
  // the mark is always in view on the live edge; scrolled back, only when it wouldn't flatten the candles
  if (m != null && (back < 1 || Math.max(hi, m) - Math.min(lo, m) <= (hi - lo) * LINE_STRETCH)) { lo = Math.min(lo, m); hi = Math.max(hi, m); }
  // the nearest of your levels come into view; one that would flatten the candles doesn't
  const room = (hi - lo) * LINE_STRETCH, away = (p) => Math.max(lo - p, p - hi, 0);
  for (const l of [...lines].sort((a, b) => away(a.price) - away(b.price))) {
    const a = Math.min(lo, l.price), b = Math.max(hi, l.price);
    if (b - a <= room) { lo = a; hi = b; }
  }
  const pad = (hi - lo) * 0.07 || hi * 0.002 || 1e-6;
  lo -= pad; hi += pad;
  const autoSpan = hi - lo, autoCenter = (lo + hi) / 2;
  const yScale = typeof view.yScale === "number" && Number.isFinite(view.yScale) && view.yScale > 0
    ? Math.min(Math.max(view.yScale, MIN_Y_SCALE), MAX_Y_SCALE)
    : null;
  if (yScale != null) {
    const minSpan = Math.max(autoSpan / MAX_Y_SCALE, tick > 0 ? tick * 2 : 0, Math.abs(autoCenter) * 1e-6, 1e-12);
    const maxSpan = Math.max(autoSpan / MIN_Y_SCALE, minSpan);
    const span = Math.min(Math.max(autoSpan / yScale, minSpan), maxSpan);
    const center = clampPriceCenter(view.priceCenter, span, candleLo, candleHi);
    lo = center - span / 2;
    hi = center + span / 2;
  }
  // leave breathing room above the plot so the live price badge doesn't hug the line over it; levels past an edge keep their own strip
  const HEADROOM = 8, strip = (n) => Math.min(n, 2) * TAG_GAP, top = HEADROOM + strip(lines.filter((l) => l.price > hi).length), inner = plotH - top - strip(lines.filter((l) => l.price < lo).length);
  const y = (p) => r1(top + ((hi - p) / (hi - lo)) * inner);
  const x = (i) => r1(x0 + slot * (i + 0.5));
  const half = slot < 3.5 ? r1(slot * 0.3) : Math.max(1, Math.round(slot * 0.32 * 2) / 2);
  const path = { up: "", down: "" };
  shown.forEach((b, i) => {
    const cx = x(i), top = y(Math.max(b.o, b.c)), bot = Math.max(y(Math.min(b.o, b.c)), top + 1);
    path[b.c >= b.o ? "up" : "down"] += `M${cx} ${y(b.h)}V${top}M${cx} ${bot}V${y(b.l)}M${r1(cx - half)} ${top}h${half * 2}V${bot}h${-half * 2}z`;
  });
  const most = Math.max(0, ...shown.map((b) => b.v ?? 0));
  const vol = { up: "", down: "" };
  if (most > 0) shown.forEach((b, i) => {
    if (!(b.v > 0)) return;
    const h = Math.max(1, r1((b.v / most) * plotH * VOL_SHARE));
    vol[b.c >= b.o ? "up" : "down"] += `M${r1(x(i) - half)} ${r1(plotH)}h${half * 2}v${-h}h${-half * 2}z`;
  });
  const step = niceStep(hi - lo, height >= 300 ? 7 : 5), dp = Math.min(decimalsOf(step), tick > 0 ? decimalsOf(tick) : 8);
  const prices = [];
  const markY = m == null ? null : m > hi ? 8 : m < lo ? r1(plotH - 8) : y(m);
  const clockY = markY == null || !clock ? null : r1(markY + 15 > plotH - 6 ? markY - 15 : markY + 15);
  for (let p = Math.ceil(lo / step) * step; p < hi; p += step) {
    if (candleLo > 0 && p < 0) continue;
    const pv = Object.is(p, -0) || Math.abs(p) < step * 1e-9 ? 0 : p;
    const at = y(pv);
    // a line too close to the top edge or to the mark's tag keeps its line and drops its number
    const label = at < 8 || at > plotH - 4 || (markY != null && Math.abs(at - markY) < 13) || (clockY != null && Math.abs(at - clockY) < 12) ? null : pv.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
    prices.push({ y: at, label });
  }
  const everyMs = (TIME_STEPS[tf.id].find((h) => ((h * HOUR) / tf.step) * slot >= LABEL_GAP) ?? TIME_STEPS[tf.id].at(-1)) * HOUR;
  // weeks open on Mondays, four days after the epoch's Thursday
  const off = tf.step < 4 * HOUR ? zoneOffsetMs(shown.at(-1).t, zone) : tf.step >= WEEK ? -4 * DAY : 0, edge = tf.step >= WEEK ? 26 : 18;
  const times = shown.flatMap((b, i) => ((b.t + off) % everyMs === 0 && x(i) > edge && x(i) < plotW - (edge - 4) ? [{ x: x(i), label: timeLabel(b.t, tf, zone) }] : []));
  return {
    width, height, axisW: r1(axisW), plotW: r1(plotW), plotH: r1(plotH), plotTop: r1(top), plotInner: r1(inner),
    priceLo: lo, priceHi: hi, autoSpan, candleLo, candleHi, yScaled: yScale != null,
    up: path.up, down: path.down, volUp: vol.up, volDown: vol.down, prices, times, slot, first,
    mark: markY == null ? null : { y: markY, label: tag, off: m > hi || m < lo, clockY },
    /** The picked candle's time on the time axis, kept inside the plot. */
    tagW, tagX: (at, words) => r1(Math.max(0, Math.min(at - tagW(words) / 2, plotW - tagW(words)))),
    lines: placeTags(lines.map((l) => {
      const off = l.price > hi ? "↑" : l.price < lo ? "↓" : "";
      const label = `${l.label} ${plain(l.price, tick)}${off && ` ${off}`}`;
      return { kind: l.kind, label, y: off ? null : y(l.price), at: off === "↑" ? 0 : off ? plotH : y(l.price), w: Math.ceil(label.length * 6.1 + 10) };
    }), plotH),
    bars: shown.map((b, i) => ({ ...b, x: x(i), y: y(b.c) })),
  };
}

/**
 * @typedef {{ kind: import("./chartLines.mjs").Line["kind"], label: string, y: number|null, at: number, w: number }} Tag
 * The labels sit on their lines, pushed apart where two would overlap, always inside the plot.
 * @param {Tag[]} tags @param {number} plotH @returns {Tag[]}
 */
function placeTags(tags, plotH) {
  const out = tags.sort((a, b) => a.at - b.at), low = plotH - 8;
  out.forEach((t, i) => { t.at = Math.max(t.at, i ? out[i - 1].at + TAG_GAP : 8); });
  for (let i = out.length - 1; i >= 0; i--) out[i].at = r1(Math.min(out[i].at, low - (out.length - 1 - i) * TAG_GAP, i < out.length - 1 ? out[i + 1].at - TAG_GAP : low));
  return out;
}

const tagW = (words) => Math.ceil(words.length * 6.1 + 10);

/** The candle nearest a finger or the pointer. */
export function barAt(layout, px) {
  if (!layout) return null;
  return layout.bars.reduce((best, b, i) => (Math.abs(b.x - px) < Math.abs(layout.bars[best].x - px) ? i : best), 0);
}

/** What a picked candle says: when, its move, O / H / L / C and what traded (in coins). `up` null = it closed where it opened. */
export function readout(bar, tick, tf, zone, coin = "") {
  if (!bar) return null;
  const at = (o) => new Intl.DateTimeFormat("en-US", { timeZone: tf.step < 4 * HOUR ? zone : "UTC", ...o }).format(bar.t);
  const when = tf.step >= DAY ? at({ month: "short", day: "numeric", year: "numeric" }) : at({ month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const pct = (bar.c / bar.o - 1) * 100;
  return {
    when, change: `${pct > 0 ? "+" : pct < 0 ? "−" : ""}${Math.abs(pct).toFixed(2)}%`, up: pct === 0 ? null : pct > 0,
    cells: [["O", plain(bar.o, tick)], ["H", plain(bar.h, tick)], ["L", plain(bar.l, tick)], ["C", plain(bar.c, tick)], ["Vol", `${coins(bar.v)}${bar.v == null || !coin ? "" : ` ${coin}`}`]],
  };
}

/** What a screen reader hears, and the one line shown when there is nothing to draw. */
export const chartName = (market, tf, mark, tick) => `${market} ${tf.words} candles${Number(mark) > 0 ? `, mark price ${tickPrice(mark, tick)}` : ""}`;
export const chartNote = (bars, data) => (data === undefined ? "Reading candles…" : bars == null ? "Couldn’t read the candles. Trying again." : bars.length ? null : "No candles on this market yet.");
