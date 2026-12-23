// ── Simple Trade's candle chart (borst 2026-12-23): our own, drawn from Orderly's public bars ────────────────────────
// A few SVG paths instead of TradingView's ~930 KB iframe. Everything the chart prints or draws is worked out here, so the
// component (app/components/CandleChart.tsx) formats nothing. Indicators, drawing tools and pan / zoom stay in Pro.
//
// The candles are Orderly's bars exactly as it sends them. Never "carry" the newest one with /futures' 24h_close: that number
// lags (BTC read 47,000 there while its bar and the mark were at 47,215), and it drew a drop that never happened. The dashed
// line and its tag are the live MARK, the same number the header prints and positions are valued at.
// Pure, tested (candleChart.test.mjs).

import { hourlyBarsFromTv, dedupeBars, fourHourBars, ORDERLY_TV } from "./fourHourBars.mjs";
import { tickPrice, decimalsOf } from "./tickPrice.mjs";

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;

/** `res` = what Orderly is asked for; it serves no 4h bars, so those are built from 1h ones (fourHourBars.mjs). */
export const TIMEFRAMES = Object.freeze([
  { id: "15m", label: "15m", res: "15", step: 15 * MIN, words: "15-minute" },
  { id: "1h", label: "1h", res: "60", step: HOUR, words: "1-hour" },
  { id: "4h", label: "4h", res: "60", step: 4 * HOUR, words: "4-hour" },
  { id: "1D", label: "1D", res: "1D", step: DAY, words: "daily" },
]);
export const TIMEFRAME_KEY = "nx_simple_tf_v1";
/** What this device last picked, else 15m (what the Pro chart opens on). */
export const timeframeOf = (id) => TIMEFRAMES.find((t) => t.id === id) || TIMEFRAMES[0];

export const CANDLES_EVERY_MS = 15_000;
/** The most candles a wide screen shows; a phone shows fewer (MIN_SLOT px each). */
export const MAX_BARS = 160;
export const MIN_SLOT = 5;

/** One URL a UTC day per market + timeframe (its end sits two days ahead), so every refresh asks the same address. */
export function candleUrl(symbol, tf, now) {
  const to = (Math.floor(now / DAY) + 2) * DAY;
  return `${ORDERLY_TV}?symbol=${encodeURIComponent(symbol)}&resolution=${tf.res}&from=${(to - 2 * DAY - MAX_BARS * tf.step) / 1000}&to=${to / 1000}`;
}

/** A reply worth keeping: Orderly's bars, or its "no data" for a market with none. */
export const candlesOk = (b) => !!b && (b.s === "no_data" || (b.s === "ok" && Array.isArray(b.t) && Array.isArray(b.c)));

/** The bars of a reply, oldest first; null = unread. */
export function barsFrom(body, tf) {
  if (!candlesOk(body)) return null;
  let bars;
  try { bars = dedupeBars(hourlyBarsFromTv(body)); } catch { return null; }
  return (tf.id === "4h" ? fourHourBars(bars) : bars).slice(-MAX_BARS);
}

/** 1 / 2 / 2.5 / 5 × 10^k: the smallest round step that gives at most `max` lines across `span`. */
export function niceStep(span, max) {
  const raw = span / max, p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => Number((m * p).toPrecision(2))).find((s) => s >= raw * (1 - 1e-9)) ?? 10 * p;
}

const TIME_STEPS = { "15m": [1, 2, 3, 4, 6, 12, 24], "1h": [6, 12, 24, 48, 72, 168], "4h": [24, 48, 72, 168, 336, 720], "1D": [168, 336, 720, 1440, 2160] };
const LABEL_GAP = 62;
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
  const at = (o) => new Intl.DateTimeFormat("en-US", { timeZone: intraday ? zone : "UTC", ...o }).format(t);
  const hm = at({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return intraday && hm !== "00:00" ? hm : at({ month: "short", day: "numeric" });
}

/**
 * Everything to draw in a width × height box. null = nothing to draw (no bars, or no box yet).
 * @param {{ bars: {t:number,o:number,h:number,l:number,c:number}[] | null, width: number, height: number, mark?: number | null,
 *   tick?: number | null, tf: (typeof TIMEFRAMES)[number], zone?: string }} o
 */
export function chartLayout({ bars, width, height, mark = null, tick = null, tf, zone }) {
  if (!bars?.length || !(width > 120) || !(height > 60)) return null;
  const m = Number(mark) > 0 ? Number(mark) : null;
  const tag = m == null ? null : plain(m, tick);
  const axisW = Math.max(44, Math.ceil((tag ?? plain(bars.at(-1).c, tick)).length * 6.1 + 12)), timeH = 18;
  const plotW = width - axisW, plotH = height - timeH;
  const shown = bars.slice(-Math.max(2, Math.min(MAX_BARS, Math.floor(plotW / MIN_SLOT))));
  // a short tape (a new listing) sits on the right at a normal width, not stretched across
  const slot = Math.min(plotW / shown.length, 14), x0 = plotW - slot * shown.length;
  let lo = Math.min(...shown.map((b) => b.l)), hi = Math.max(...shown.map((b) => b.h));
  if (m != null) { lo = Math.min(lo, m); hi = Math.max(hi, m); }
  const pad = (hi - lo) * 0.07 || hi * 0.002;
  lo -= pad; hi += pad;
  const y = (p) => r1(((hi - p) / (hi - lo)) * plotH);
  const x = (i) => r1(x0 + slot * (i + 0.5));
  const half = Math.max(1, Math.round(slot * 0.32 * 2) / 2);
  const path = { up: "", down: "" };
  shown.forEach((b, i) => {
    const cx = x(i), top = y(Math.max(b.o, b.c)), bot = Math.max(y(Math.min(b.o, b.c)), top + 1);
    path[b.c >= b.o ? "up" : "down"] += `M${cx} ${y(b.h)}V${top}M${cx} ${bot}V${y(b.l)}M${r1(cx - half)} ${top}h${half * 2}V${bot}h${-half * 2}z`;
  });
  const step = niceStep(hi - lo, height >= 300 ? 7 : 5), dp = Math.min(decimalsOf(step), tick > 0 ? decimalsOf(tick) : 8);
  const prices = [];
  for (let p = Math.ceil(lo / step) * step; p < hi; p += step) {
    const at = y(p);
    // a line too close to the top edge or to the mark's tag keeps its line and drops its number
    const label = at < 8 || at > plotH - 4 || (m != null && Math.abs(at - y(m)) < 13) ? null : p.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
    prices.push({ y: at, label });
  }
  const everyMs = (TIME_STEPS[tf.id].find((h) => ((h * HOUR) / tf.step) * slot >= LABEL_GAP) ?? TIME_STEPS[tf.id].at(-1)) * HOUR;
  const off = tf.step < 4 * HOUR ? zoneOffsetMs(shown.at(-1).t, zone) : 0;
  const times = shown.flatMap((b, i) => ((b.t + off) % everyMs === 0 && x(i) > 18 && x(i) < plotW - 14 ? [{ x: x(i), label: timeLabel(b.t, tf, zone) }] : []));
  return {
    width, height, plotW: r1(plotW), plotH: r1(plotH), up: path.up, down: path.down, prices, times,
    mark: m == null ? null : { y: y(m), label: tag },
    bars: shown.map((b, i) => ({ ...b, x: x(i) })),
  };
}

/** The candle nearest a finger or the pointer. */
export function barAt(layout, px) {
  if (!layout) return null;
  return layout.bars.reduce((best, b, i) => (Math.abs(b.x - px) < Math.abs(layout.bars[best].x - px) ? i : best), 0);
}

/** The two lines shown for a picked candle. `up` null = it closed where it opened. */
export function readout(bar, tick, tf, zone) {
  if (!bar) return null;
  const at = (o) => new Intl.DateTimeFormat("en-US", { timeZone: tf.step < 4 * HOUR ? zone : "UTC", ...o }).format(bar.t);
  const when = tf.step >= DAY ? at({ month: "short", day: "numeric" }) : at({ month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const pct = (bar.c / bar.o - 1) * 100;
  return {
    when, change: `${pct > 0 ? "+" : pct < 0 ? "−" : ""}${Math.abs(pct).toFixed(2)}%`, up: pct === 0 ? null : pct > 0,
    prices: `O ${plain(bar.o, tick)}  H ${plain(bar.h, tick)}  L ${plain(bar.l, tick)}  C ${plain(bar.c, tick)}`,
  };
}

/** What a screen reader hears, and the one line shown when there is nothing to draw. */
export const chartName = (market, tf, mark, tick) => `${market} ${tf.words} candles${Number(mark) > 0 ? `, mark price ${tickPrice(mark, tick)}` : ""}`;
export const chartNote = (bars, data) => (data === undefined ? "Reading candles…" : bars == null ? "Couldn’t read the candles. Trying again." : bars.length ? null : "No candles on this market yet.");
