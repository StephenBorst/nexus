// ── What Simple's chart is told to show (borst 2026-12-30), and the older candles it asks for ──────────────────────────────
// TradingView Lightweight Charts owns the drawing, the zoom and the fingers (app/components/candleEngine.ts). Here: bars in its
// shape, what changed since the last read, which prices the axis has to fit, and where our own labels sit.
// Pure, tested (chartView.test.mjs). The reads: app/hooks/useCandles.ts.

import { dedupeBars, ORDERLY_TV } from "./fourHourBars.mjs";
import { LINE_STRETCH, MAX_BARS, MIN_SLOT, TAG_GAP, axisPrice, barsFrom, placeTags } from "./candleChart.mjs";

/** @typedef {{ t: number, o: number, h: number, l: number, c: number, v: number|null }} Bar */
/** @typedef {import("./chartLines.mjs").Line} Line */

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** @param {Bar} b */
export const toCandle = (b) => ({ time: b.t / 1000, open: b.o, high: b.h, low: b.l, close: b.c });
/** Unread volume is a gap, never a 0. @param {Bar} b @param {string} up @param {string} down */
export const toVolume = (b, up, down) => (b.v == null ? { time: b.t / 1000 } : { time: b.t / 1000, value: b.v, color: b.c >= b.o ? up : down });

/**
 * What to hand the library: everything (`all`), or only the candles from `from` on. Older candles in front, a tape that started over
 * and a corrected old candle need everything; a tick or a new candle is one write, so nothing on screen moves.
 * @param {Bar[]} had @param {Bar[]} next @returns {{ all: boolean, from: number }}
 */
export function barsChange(had, next) {
  if (!had.length || next.length < had.length || had[0].t !== next[0].t) return { all: true, from: 0 };
  const same = (a, b) => a.t === b.t && a.o === b.o && a.h === b.h && a.l === b.l && a.c === b.c && a.v === b.v;
  let from = 0;
  while (from < had.length && same(had[from], next[from])) from++;
  return from < had.length - 1 || (from < had.length && had[from].t !== next[from].t) ? { all: true, from: 0 } : { all: false, from };
}

/** Pixels a candle opens on: as many as fit, a short tape at a normal width on the right. */
export const defaultSlot = (plotW, n) => (plotW > 0 && n > 0 ? Math.min(plotW / Math.min(n, clamp(Math.floor(plotW / MIN_SLOT), 2, MAX_BARS)), 14) : 6);

/** The library's smallest price step. A market whose tick isn't read yet gets one from its price. */
export const minMoveOf = (tick, price) => (tick > 0 ? tick : price > 0 ? 10 ** (Math.floor(Math.log10(price)) - 4) : 0.01);

/** `position` = candles between the right edge and the newest one, under zero when scrolled back: the → button shows. */
export const isBack = (position) => position <= -1;

/** Less than a screen of candles left of the plot: time to read older ones. @param {{ from: number, to: number } | null} range */
export const wantsOlder = (range) => !!range && range.from < range.to - range.from;

/**
 * Who a finger moving up or down belongs to. Auto-fit: the page, unless it landed on the price axis (`armed`). Set by hand: the chart.
 * @param {boolean} auto @param {boolean} [armed]
 */
export const yMode = (auto, armed = false) => ({ name: auto ? "auto" : "manual", vertTouchDrag: !auto || armed });

/**
 * The prices auto-fit shows: the candles, the live mark, and the nearest of your levels. One that would flatten the candles stays out.
 * @param {number} lo @param {number} hi @param {{ mark?: number|null, live?: boolean, lines?: Line[] }} o
 */
export function fitRange(lo, hi, { mark = null, live = true, lines = [] }) {
  if (mark != null && (live || Math.max(hi, mark) - Math.min(lo, mark) <= (hi - lo) * LINE_STRETCH)) { lo = Math.min(lo, mark); hi = Math.max(hi, mark); }
  const room = (hi - lo) * LINE_STRETCH, lo0 = lo, hi0 = hi, away = (p) => Math.max(lo0 - p, p - hi0, 0);
  for (const l of [...lines].sort((a, b) => away(a.price) - away(b.price))) {
    const a = Math.min(lo, l.price), b = Math.max(hi, l.price);
    if (b - a <= room) { lo = a; hi = b; }
  }
  return { lo, hi };
}

/**
 * Your levels' labels, on their lines and pushed apart; one past an edge waits there with an arrow.
 * @param {Line[]} lines @param {(price: number) => number|null} toY @param {number} plotH @param {number|null} tick
 */
export function placeLevels(lines, toY, plotH, tick) {
  if (!(plotH > 0)) return [];
  return placeTags(lines.flatMap((l) => {
    const y = toY(l.price);
    if (y == null) return [];
    const off = y < 0 ? "↑" : y > plotH ? "↓" : "", label = `${l.label} ${axisPrice(l.price, tick)}${off && ` ${off}`}`;
    return [{ kind: l.kind, label, y: off ? null : y, at: off === "↑" ? 0 : off ? plotH : y, w: Math.ceil(label.length * 6.1 + 10) }];
  }), plotH);
}

/** The countdown sits under the mark's badge, or over it at the bottom; null = the mark is off the axis. */
export function clockAt(y, plotH) {
  if (y == null || y < 0 || y > plotH) return null;
  return Math.round((y + TAG_GAP > plotH - 6 ? y - TAG_GAP : y + TAG_GAP) * 10) / 10;
}

/**
 * One line on the chart a level: moved while it is typed, taken off when it goes, never stacked.
 * @param {{ createPriceLine: (o: any) => any, removePriceLine: (l: any) => void }} series @param {Map<string, any>} held
 * @param {Line[]} lines @param {(l: Line) => any} style
 */
export function syncLines(series, held, lines, style) {
  const next = new Map(), seen = new Map();
  for (const l of lines) { const k = `${l.kind} ${l.label}`, n = seen.get(k) ?? 0; seen.set(k, n + 1); next.set(`${k} ${n}`, l); }
  for (const [k, line] of held) if (!next.has(k)) { series.removePriceLine(line); held.delete(k); }
  for (const [k, l] of next) { const line = held.get(k); if (line) line.applyOptions(style(l)); else held.set(k, series.createPriceLine(style(l))); }
}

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
  const shift = tf.id === "1W" ? 4 * DAY : 0, d = new Date(now), y = d.getUTCFullYear();
  // months and years close on the calendar, not after a fixed number of days
  const end = tf.id === "1Mo" ? Date.UTC(y, d.getUTCMonth() + 1, 1) : tf.id === "1Y" ? Date.UTC(y + 1, 0, 1) : null;
  const s = Math.ceil((end != null ? end - now : tf.step - ((now - shift) % tf.step)) / 1000);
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
