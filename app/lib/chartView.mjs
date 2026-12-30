// ── Where Simple's chart is looking (borst 2026-12-30): how far back, how many candles, and the older ones it asks for ──────
// A view is { count, back, from }: candles across the plot (null = the default for the width), candles scrolled back from the
// newest, and the newest candle's time when that was set. Counting from the NEWEST end is what keeps the picture still while
// older candles are put in front; `from` keeps it still when a new candle opens.
// Pure, tested (chartView.test.mjs). The fingers are app/hooks/useChartGestures.ts, the reads app/hooks/useCandles.ts.

import { dedupeBars, ORDERLY_TV } from "./fourHourBars.mjs";
import { barsFrom } from "./candleChart.mjs";

/** @typedef {{ count: number|null, back: number, from: number|null, yScale?: number|null, priceCenter?: number|null }} View */
/** @typedef {{ t: number, o: number, h: number, l: number, c: number, v: number|null }} Bar */

/** @type {Readonly<Required<View>>} */
export const LIVE_VIEW = Object.freeze({ count: null, back: 0, from: null, yScale: null, priceCenter: null });
export const MIN_COUNT = 12;
export const MAX_COUNT = 600;
const MIN_ZOOM_SLOT = 1.5;

/** Manual Y-scale bounds (1 = auto-fit span; >1 = taller candles / narrower range; <1 = flatter candles / wider range). */
export const MIN_Y_SCALE = 0.1;
export const MAX_Y_SCALE = 12;
export const AXIS_DRAG_SENS = 0.008;
export const PINCH_MIN_SPAN = 24;
export const PINCH_Y_SLOP = 10;
export const PINCH_PAN_SLOP = 14;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
/** At the start of a market's history, half the plot stays filled. */
const limit = (back, bars, count) => clamp(back, 0, bars.length - Math.ceil(Math.min(count, bars.length) / 2));

const validYScale = (s) => (typeof s === "number" && Number.isFinite(s) && s > 0 ? clamp(s, MIN_Y_SCALE, MAX_Y_SCALE) : null);

/** Keep manual price scale valid and overlap visible candles so panning never produces a blank canvas. */
export function clampPriceCenter(center, span, candleLo, candleHi) {
  if (!Number.isFinite(candleLo) || !Number.isFinite(candleHi)) return Number.isFinite(center) ? center : 0;
  const mid = (candleLo + candleHi) / 2;
  if (!Number.isFinite(span) || !(span > 0)) return mid;
  const c = Number.isFinite(center) ? center : mid;
  const candleSpan = Math.max(0, candleHi - candleLo);
  const keep = candleSpan > 0 ? Math.min(span, candleSpan) * 0.25 : 0;
  const lo = candleLo + keep - span / 2;
  const hi = candleHi - keep + span / 2;
  return clamp(c, lo, hi);
}

/** Reset only manual Y scaling back to auto-fit while keeping current X zoom and scroll position. @returns {View} */
export function resetY(view) {
  if (!view) return LIVE_VIEW;
  return { count: view.count ?? null, back: view.back ?? 0, from: view.from ?? null, yScale: null, priceCenter: null };
}

/** Compute Y-zoom multiplier from vertical drag distance on the price axis (up / negative dy = stretch > 1, down = compress < 1). */
export function axisDragFactor(dy) {
  if (!Number.isFinite(dy)) return 1;
  return Math.exp(-dy * AXIS_DRAG_SENS);
}

/**
 * Compute independent X/Y pinch scale factors and two-finger vertical pan from a gesture-start snapshot.
 * Guards against near-zero division and accidental Y-unlock on diagonal horizontal pinches.
 */
export function pinchMetrics(start, cur, state = {}) {
  const dx0 = Math.abs(start.dx), dy0 = Math.abs(start.dy);
  const dx = Math.abs(cur.dx), dy = Math.abs(cur.dy);
  const xFactor = dx0 >= PINCH_MIN_SPAN && dx >= PINCH_MIN_SPAN ? dx / dx0 : 1;
  const yDelta = Math.abs(dy - dy0);
  const xDelta = Math.abs(dx - dx0);
  const panDy = cur.midY - start.midY;
  const panDx = Math.abs(cur.midX - start.midX);
  const yUnlocked = Boolean(state.yUnlocked)
    || (dy0 >= PINCH_MIN_SPAN && dy >= PINCH_MIN_SPAN && yDelta >= PINCH_Y_SLOP && yDelta >= xDelta * 0.45);
  const yFactor = yUnlocked && dy0 >= PINCH_MIN_SPAN && dy >= PINCH_MIN_SPAN ? dy / dy0 : 1;
  const yPanActive = Boolean(state.yPanActive)
    || Boolean(state.hasManualY)
    || yUnlocked
    || (Math.abs(panDy) >= PINCH_PAN_SLOP && Math.abs(panDy) > xDelta && Math.abs(panDy) > panDx);
  return { xFactor, yFactor, yUnlocked, yPanActive, midX: cur.midX, midY: cur.midY, anchorY: start.midY, panDy };
}

/** Candles between the right edge and the newest one, counting any that opened since the view was set. */
export function backOf(view, bars) {
  if (!(view.back > 0) || !bars?.length) return 0;
  let opened = 0;
  if (view.from != null) while (opened < bars.length && bars[bars.length - 1 - opened].t > view.from) opened++;
  return view.back + opened;
}

/** Scrolled far enough back that the newest candle is off the edge: the → button shows. */
export const isBack = (view, bars) => backOf(view, bars) >= 1;

/** Visible candle high/low range for a target back/count slice, used to keep manual Y center safely on the candles. */
function sliceBounds(bars, back, count, plotW) {
  const n = bars.length, slot = count ? plotW / count : plotW / Math.max(2, n);
  const first = Math.max(0, Math.floor(n - 1 - back - plotW / slot + 1e-6) + 1);
  const last = Math.max(first, Math.min(n, Math.ceil(n - back - 1e-6)) - 1);
  let lo = Infinity, hi = -Infinity;
  for (let i = first; i <= last; i++) {
    const b = bars[i];
    if (b.l < lo) lo = b.l;
    if (b.h > hi) hi = b.h;
  }
  return Number.isFinite(lo) && Number.isFinite(hi) ? { lo, hi } : null;
}

function keepYOnSlice(view, nextBack, nextCount, layout, bars) {
  const yScale = validYScale(view.yScale);
  if (yScale == null) return { yScale: null, priceCenter: null };
  const bounds = sliceBounds(bars, nextBack, nextCount ?? layout.plotW / layout.slot, layout.plotW);
  const span = layout.priceHi - layout.priceLo;
  const priceCenter = bounds
    ? clampPriceCenter(view.priceCenter ?? (layout.priceHi + layout.priceLo) / 2, span, bounds.lo, bounds.hi)
    : view.priceCenter ?? null;
  return { yScale, priceCenter };
}

/** The chart dragged `dx` px; to the right = back in time. @returns {View} */
export function panBy(view, dx, layout, bars) {
  if (!layout || !bars?.length) return view;
  const count = view.count ?? null;
  const back = limit(backOf(view, bars) + dx / layout.slot, bars, layout.plotW / layout.slot);
  return { count, back, from: bars[bars.length - 1].t, ...keepYOnSlice(view, back, count, layout, bars) };
}

/** Zoomed by `factor` (over 1 = closer) around `px`, which stays put; at the live edge the newest candle stays put. @returns {View} */
export function zoomBy(view, factor, px, layout, bars) {
  if (!layout || !bars?.length || !(factor > 0)) return view;
  const count = clamp(layout.plotW / layout.slot / factor, MIN_COUNT, Math.min(MAX_COUNT, layout.plotW / MIN_ZOOM_SLOT));
  const slot = layout.plotW / count, right = clamp(layout.plotW - px, 0, layout.plotW), back = backOf(view, bars);
  const nextBack = back < 1 ? 0 : limit(back + right / layout.slot - right / slot, bars, count);
  return { count, back: nextBack, from: bars[bars.length - 1].t, ...keepYOnSlice(view, nextBack, count, layout, bars) };
}

/** Scale vertical price range by `factor` (>1 = taller candles / narrower range) anchored at `anchorY` (null = plot center). @returns {View} */
export function scaleYBy(view, factor, anchorY, layout) {
  if (!layout || !(factor > 0) || !Number.isFinite(factor)) return view;
  const curSpan = layout.priceHi - layout.priceLo;
  if (!(curSpan > 0) || !Number.isFinite(curSpan)) return view;
  const autoSpan = layout.autoSpan > 0 && Number.isFinite(layout.autoSpan) ? layout.autoSpan : curSpan;
  const curYScale = validYScale(view.yScale) ?? clamp(autoSpan / curSpan, MIN_Y_SCALE, MAX_Y_SCALE);
  const nextYScale = clamp(curYScale * factor, MIN_Y_SCALE, MAX_Y_SCALE);
  const ratio = nextYScale / curYScale;
  const nextSpan = curSpan / ratio;
  const top = layout.plotTop ?? 0;
  const inner = layout.plotInner > 0 ? layout.plotInner : layout.plotH;
  const frac = anchorY != null && inner > 0 ? clamp((anchorY - top) / inner, 0, 1) : 0.5;
  const anchorPrice = layout.priceHi - frac * curSpan;
  const rawCenter = anchorPrice + (frac - 0.5) * nextSpan;
  const priceCenter = clampPriceCenter(rawCenter, nextSpan, layout.candleLo, layout.candleHi);
  return { count: view.count ?? null, back: view.back ?? 0, from: view.from ?? null, yScale: nextYScale, priceCenter };
}

/** Shift manual `priceCenter` vertically by `dy` px (moving fingers down pulls higher prices down into view). @returns {View} */
export function panYBy(view, dy, layout) {
  if (!layout || !Number.isFinite(dy)) return view;
  const curSpan = layout.priceHi - layout.priceLo;
  const inner = layout.plotInner > 0 ? layout.plotInner : layout.plotH;
  if (!(curSpan > 0) || !(inner > 0)) return view;
  const autoSpan = layout.autoSpan > 0 && Number.isFinite(layout.autoSpan) ? layout.autoSpan : curSpan;
  const yScale = validYScale(view.yScale) ?? clamp(autoSpan / curSpan, MIN_Y_SCALE, MAX_Y_SCALE);
  const rawCenter = (layout.priceHi + layout.priceLo) / 2 + (dy / inner) * curSpan;
  const priceCenter = clampPriceCenter(rawCenter, curSpan, layout.candleLo, layout.candleHi);
  return { count: view.count ?? null, back: view.back ?? 0, from: view.from ?? null, yScale, priceCenter };
}

/** Apply a combined two-finger pinch + optional vertical pan from a gesture-start snapshot without compounding drift. @returns {View} */
export function pinchView(baseView, metrics, baseLayout, bars) {
  if (!baseLayout || !bars?.length || !metrics) return baseView;
  let next = baseView;
  if (metrics.xFactor > 0 && Math.abs(metrics.xFactor - 1) > 1e-4) {
    next = zoomBy(next, metrics.xFactor, metrics.midX, baseLayout, bars);
  }
  if (metrics.yUnlocked || metrics.yPanActive) {
    const curSpan = baseLayout.priceHi - baseLayout.priceLo;
    const autoSpan = baseLayout.autoSpan > 0 && Number.isFinite(baseLayout.autoSpan) ? baseLayout.autoSpan : curSpan;
    const curYScale = validYScale(baseView.yScale) ?? (curSpan > 0 ? clamp(autoSpan / curSpan, MIN_Y_SCALE, MAX_Y_SCALE) : 1);
    const factor = metrics.yUnlocked && metrics.yFactor > 0 && Number.isFinite(metrics.yFactor) ? metrics.yFactor : 1;
    const nextYScale = clamp(curYScale * factor, MIN_Y_SCALE, MAX_Y_SCALE);
    const ratio = curYScale > 0 ? nextYScale / curYScale : 1;
    const nextSpan = curSpan / ratio;
    const top = baseLayout.plotTop ?? 0;
    const inner = baseLayout.plotInner > 0 ? baseLayout.plotInner : baseLayout.plotH;
    const frac = inner > 0 ? clamp((metrics.anchorY - top) / inner, 0, 1) : 0.5;
    const anchorPrice = baseLayout.priceHi - frac * curSpan;
    const shift = metrics.yPanActive && inner > 0 && Number.isFinite(metrics.panDy) ? (metrics.panDy / inner) * nextSpan : 0;
    const rawCenter = anchorPrice + (frac - 0.5) * nextSpan + shift;
    const bounds = sliceBounds(bars, backOf(next, bars), next.count ?? baseLayout.plotW / baseLayout.slot, baseLayout.plotW);
    const priceCenter = clampPriceCenter(rawCenter, nextSpan, bounds?.lo ?? baseLayout.candleLo, bounds?.hi ?? baseLayout.candleHi);
    next = { ...next, yScale: nextYScale, priceCenter };
  }
  return next;
}

/** Less than a screen of candles left of the plot: time to read older ones. */
export const wantsOlder = (layout) => !!layout && layout.first < layout.plotW / layout.slot;

/** Orderly's candles start in October 2023; nothing is asked for before this. */
export const HISTORY_START = Date.UTC(2023, 8, 1);
/** Candles a page. A 4h page is four times as many hourly bars, still under the ~4,000 Orderly sends in one reply. */
export const PAGE_BARS = 900;

export const olderUrl = (symbol, tf, from, before) => `${ORDERLY_TV}?symbol=${encodeURIComponent(symbol)}&resolution=${tf.res}&from=${from / 1000}&to=${before / 1000}`;

/**
 * The candles just before `before`. An empty stretch is not the end: the window widens until it finds some or reaches the start.
 * A reply Orderly cuts short keeps its newest bars, so a page always joins what is on screen. Throws on an unread reply.
 * @param {string} symbol @param {any} tf @param {number} before @param {(url: string) => Promise<any>} getJson
 * @returns {Promise<{ bars: Bar[], done: boolean }>}
 */
export async function loadOlder(symbol, tf, before, getJson) {
  for (let span = PAGE_BARS * tf.step; ; span *= 8) {
    const from = Math.max(HISTORY_START, before - span);
    if (from >= before) return { bars: [], done: true };
    const read = barsFrom(await getJson(olderUrl(symbol, tf, from, before)), tf);
    if (!read) throw new Error("unread candle page");
    const bars = /** @type {Bar[]} */ (read.filter((b) => b.t < before));
    // a widened 4h page can be cut in the middle of a candle: that half one is left for the next page
    if (bars.length) return { bars: tf.id === "4h" && bars.length > PAGE_BARS ? bars.slice(1) : bars, done: from <= HISTORY_START && bars.length <= PAGE_BARS };
    if (from <= HISTORY_START) return { bars: [], done: true };
  }
}

/**
 * What is held + the newest read, which wins where both have a candle. A tab that slept past the live window would leave a hole:
 * then the old candles go, and are read again when someone scrolls there.
 * @param {Bar[]} held @param {Bar[]} live @param {number} step @returns {Bar[]}
 */
export function joinBars(held, live, step) {
  if (!held.length) return live;
  if (!live.length) return held;
  return held[held.length - 1].t + step < live[0].t ? live : dedupeBars([...held, ...live]);
}

const DAY = 86_400_000;
/** Until this candle closes: "04:32", "3:59:08", "2d 14h". Weeks open on Monday 00:00 UTC, like Orderly's. */
export function timeLeft(tf, now) {
  const shift = tf.id === "1W" ? 4 * DAY : 0, s = Math.ceil((tf.step - ((now - shift) % tf.step)) / 1000);
  const two = (n) => String(n).padStart(2, "0"), h = Math.floor(s / 3600);
  if (h >= 24) return `${Math.floor(h / 24)}d ${two(h % 24)}h`;
  return h || tf.step > 3_600_000 ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

/** The line over the candles, sized so all of it fits one row: O / H / L / C / Vol and the move. Wide screens get the time and the coin. */
export function strip(read, width) {
  if (!read || !(width > 0)) return null;
  const wide = width >= 600, cells = read.cells.map(([k, v]) => [k, k === "Vol" && !wide ? v.split(" ")[0] : v]);
  const chars = cells.reduce((n, [k, v]) => n + k.length + v.length, 0) + read.change.length + (wide ? read.when.length : 0);
  return { cells, change: read.change, up: read.up, when: wide ? read.when : null, size: Math.floor(clamp((width - cells.length * 9 - 14) / (chars * 0.605), 7.5, wide ? 11 : 10) * 10) / 10 };
}
