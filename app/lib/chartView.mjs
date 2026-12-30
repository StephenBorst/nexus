// ── Where Simple's chart is looking (borst 2026-12-30): how far back, how many candles, and the older ones it asks for ──────
// A view is { count, back, from }: candles across the plot (null = the default for the width), candles scrolled back from the
// newest, and the newest candle's time when that was set. Counting from the NEWEST end is what keeps the picture still while
// older candles are put in front; `from` keeps it still when a new candle opens.
// Pure, tested (chartView.test.mjs). The fingers are app/hooks/useChartGestures.ts, the reads app/hooks/useCandles.ts.

import { dedupeBars, ORDERLY_TV } from "./fourHourBars.mjs";
import { barsFrom } from "./candleChart.mjs";

/** @typedef {{ count: number|null, back: number, from: number|null }} View */
/** @typedef {{ t: number, o: number, h: number, l: number, c: number, v: number|null }} Bar */

/** @type {Readonly<View>} */
export const LIVE_VIEW = Object.freeze({ count: null, back: 0, from: null });
export const MIN_COUNT = 12;
export const MAX_COUNT = 600;
const MIN_ZOOM_SLOT = 1.5;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
/** At the start of a market's history, half the plot stays filled. */
const limit = (back, bars, count) => clamp(back, 0, bars.length - Math.ceil(Math.min(count, bars.length) / 2));

/** Candles between the right edge and the newest one, counting any that opened since the view was set. */
export function backOf(view, bars) {
  if (!(view.back > 0) || !bars?.length) return 0;
  let opened = 0;
  if (view.from != null) while (opened < bars.length && bars[bars.length - 1 - opened].t > view.from) opened++;
  return view.back + opened;
}

/** Scrolled far enough back that the newest candle is off the edge: the → button shows. */
export const isBack = (view, bars) => backOf(view, bars) >= 1;

/** The chart dragged `dx` px; to the right = back in time. @returns {View} */
export function panBy(view, dx, layout, bars) {
  if (!layout || !bars?.length) return view;
  return { count: view.count, back: limit(backOf(view, bars) + dx / layout.slot, bars, layout.plotW / layout.slot), from: bars[bars.length - 1].t };
}

/** Zoomed by `factor` (over 1 = closer) around `px`, which stays put; at the live edge the newest candle stays put. @returns {View} */
export function zoomBy(view, factor, px, layout, bars) {
  if (!layout || !bars?.length || !(factor > 0)) return view;
  const count = clamp(layout.plotW / layout.slot / factor, MIN_COUNT, Math.min(MAX_COUNT, layout.plotW / MIN_ZOOM_SLOT));
  const slot = layout.plotW / count, right = clamp(layout.plotW - px, 0, layout.plotW), back = backOf(view, bars);
  return { count, back: back < 1 ? 0 : limit(back + right / layout.slot - right / slot, bars, count), from: bars[bars.length - 1].t };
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
