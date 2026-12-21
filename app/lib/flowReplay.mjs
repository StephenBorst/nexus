// FLOW MAP replay, the pure half (borst 2026-12-20, Part B). The Flow Map page reads the hourly positions behind its live map only when the
// Replay toggle asks (?replay=1 on the shown window's own URL, #844), and draws a frame of them as the dots. Everything that is not drawing
// lives here: the URL, the check on what came back, the frames (the sorted unique `at` stamps across coins), the dots at one frame, the
// frame labels, the step and the reduced-motion read. No fetch, no React. A frame holds only readings the worker recorded for that exact hour:
// a coin with no reading at a frame is left off it, a skipped hour is simply not a frame, and nothing is interpolated or stamped by hand.
// A description of where each market sat, never a call.
import { FLOW_DEFAULT_WINDOW, flowWindowId, flowWindowUrl, flowPayloadWindow } from "./flowWindow.mjs";

const HOUR_MS = 3_600_000;

/** The media query that means "this person asks for less motion". */
export const REPLAY_QUERY = "(prefers-reduced-motion: reduce)";
/** How long auto-play rests on a frame before it moves to the next one. */
export const REPLAY_STEP_MS = 700;

/** The line under the scrub bar while a frame is up. */
export const REPLAY_HINT = "Replay: each dot is where that market sat at this hour, from recorded hourly readings. A market with no reading at an hour is left off it. Trails are earlier recorded hours only.";
/** Shown with the bar when the device asks for less motion: auto-play is off, the slider still works. */
export const REPLAY_REDUCED_NOTE = "Auto-play is off because your device asks for less motion. Drag the slider to step through the hours.";
/** The one line shown instead of the bar when the replay cannot be drawn; the live map stays up under each. */
export const REPLAY_NOTES = Object.freeze({
  loading: "Reading the hourly replay\u2026 showing the live map meanwhile.",
  failed: "Couldn\u2019t read the hourly replay right now, so this is the live map. It retries on its own.",
  absent: "The hourly replay isn\u2019t available yet, so this is the live map.",
  mismatch: "The replay that came back is for another window, so this is the live map.",
  thin: "Not enough hourly history recorded yet to replay, so this is the live map.",
});

/**
 * @typedef {{ x: number, y: number, at: number }} ReplayReading one recorded hourly position (units on [-1, 1]) with its real epoch-ms stamp
 * @typedef {{ frames: number[], coins: string[], byCoin: Map<string, ReplayReading[]> }} ReplaySeries
 *   frames: sorted unique stamps across coins; coins: in the payload's own order; byCoin: each coin's readings, oldest first
 * @typedef {{ state: "idle" | "loading" | "failed" | "unavailable" | "ready", note: string | null, series: any, payload: any }} ReplayStatus
 * @typedef {{ rel: number, clock: string, text: string }} ReplayLabel
 */

/**
 * The URL the replay is read from: the shown window's own URL (4h is the bare base) plus replay=1. Nothing else is ever appended.
 * @param {string} base the Flow Map URL (FLOW_URL)
 * @param {unknown} windowId the window on screen; anything unknown is 4h
 * @returns {string}
 */
export function replayUrl(base, windowId) {
  const u = flowWindowUrl(base, windowId);
  return `${u}${u.includes("?") ? "&" : "?"}replay=1`;
}

/**
 * Whether the device asks for less motion. Safe where matchMedia does not exist (it reads as no preference).
 * @param {((q: string) => { matches: boolean }) | null | undefined} [mm] matchMedia, injectable for tests
 * @returns {boolean}
 */
export function replayReducedMotion(mm = typeof matchMedia === "function" ? matchMedia : null) {
  try { return !!(mm && mm(REPLAY_QUERY).matches); } catch { return false; }
}

/** A reading the plot can place: a real stamp and two finite units inside the frame. */
const usable = (t) => !!t && Number.isFinite(t.at) && Number.isFinite(t.x) && Number.isFinite(t.y) && Math.abs(t.x) <= 1 && Math.abs(t.y) <= 1;

/**
 * The frames of a replay payload. Each coin's readings are kept as recorded (a reading with no real stamp or position is dropped, a
 * repeated stamp counts once); the frames are the sorted unique stamps across coins. A coin with no usable reading is not in the series.
 * @param {unknown} points the payload's points, each optionally carrying `replay`
 * @returns {ReplaySeries}
 */
export function replayBuild(points) {
  /** @type {string[]} */
  const coins = [];
  /** @type {Map<string, ReplayReading[]>} */
  const byCoin = new Map();
  /** @type {Set<number>} */
  const stamps = new Set();
  for (const p of Array.isArray(points) ? points : []) {
    if (!p || typeof p.coin !== "string" || byCoin.has(p.coin) || !Array.isArray(p.replay)) continue;
    const seen = new Set();
    /** @type {ReplayReading[]} */
    const list = [];
    for (const t of p.replay) {
      if (!usable(t) || seen.has(t.at)) continue;
      seen.add(t.at);
      list.push({ x: t.x, y: t.y, at: t.at });
    }
    if (list.length === 0) continue;
    list.sort((a, b) => a.at - b.at);
    coins.push(p.coin);
    byCoin.set(p.coin, list);
    for (const t of list) stamps.add(t.at);
  }
  return { frames: [...stamps].sort((a, b) => a - b), coins, byCoin };
}

/**
 * What the page may do with the replay read.
 *   idle        : Replay is off.
 *   loading     : asked, nothing back yet (data undefined).
 *   failed      : the read failed (data null).
 *   unavailable : a body came back that cannot be replayed: it is not `replay: true` (an old worker ignores the param), it names another
 *                 window, or it holds fewer than two recorded hours.
 *   ready       : `series` and `payload` are the thing to draw.
 * The live map stays up in every state but ready.
 * @param {{ on: boolean, data: unknown, windowId: unknown }} input data is useFeed's: undefined = reading, null = unread, else the body
 * @returns {ReplayStatus}
 */
export function replayStatus({ on, data, windowId }) {
  if (!on) return { state: "idle", note: null, series: null, payload: null };
  if (data === undefined) return { state: "loading", note: REPLAY_NOTES.loading, series: null, payload: null };
  if (data === null || typeof data !== "object") return { state: "failed", note: REPLAY_NOTES.failed, series: null, payload: null };
  const w = flowWindowId(windowId);
  const pw = flowPayloadWindow(data);
  const named = w === FLOW_DEFAULT_WINDOW ? pw === null || pw === FLOW_DEFAULT_WINDOW : pw === w;
  if (!named) return { state: "unavailable", note: REPLAY_NOTES.mismatch, series: null, payload: null };
  if (/** @type {{ replay?: unknown }} */ (data).replay !== true) return { state: "unavailable", note: REPLAY_NOTES.absent, series: null, payload: null };
  const series = replayBuild(/** @type {{ points?: unknown }} */ (data).points);
  if (series.frames.length < 2) return { state: "unavailable", note: REPLAY_NOTES.thin, series: null, payload: null };
  return { state: "ready", note: null, series, payload: data };
}

/**
 * The frame a stored position resolves to: null or non-finite = the newest; else the latest frame at or before it (the first when it
 * is before them all). Keeps the scrubber put when a refresh adds an hour. null when there are no frames.
 * @param {number[]} frames sorted unique stamps
 * @param {number | null | undefined} at a stamp the user left the scrubber on
 * @returns {number | null}
 */
export function replayFrameAt(frames, at) {
  if (!Array.isArray(frames) || frames.length === 0) return null;
  if (typeof at !== "number" || !Number.isFinite(at)) return frames[frames.length - 1];
  let hit = frames[0];
  for (const f of frames) { if (f <= at) hit = f; else break; }
  return hit;
}

/**
 * The slider position of a frame (0 when it is not one).
 * @param {number[]} frames sorted unique stamps
 * @param {number | null | undefined} at a frame stamp
 * @returns {number}
 */
export function replayIndex(frames, at) {
  const i = Array.isArray(frames) && typeof at === "number" ? frames.indexOf(at) : -1;
  return i < 0 ? 0 : i;
}

/**
 * The frame after one, or null at the end (auto-play stops there).
 * @param {number[]} frames sorted unique stamps
 * @param {number | null | undefined} at the current frame stamp
 * @returns {number | null}
 */
export function replayNextAt(frames, at) {
  if (!Array.isArray(frames) || typeof at !== "number") return null;
  for (const f of frames) if (f > at) return f;
  return null;
}

/**
 * A frame's label, finished here so the bar only prints it: whole hours back from the newest frame, then the short UTC clock.
 * @param {number} at the frame's stamp
 * @param {number} newestAt the newest frame's stamp
 * @returns {ReplayLabel}
 */
export function replayLabel(at, newestAt) {
  if (!Number.isFinite(at) || !Number.isFinite(newestAt)) return { rel: 0, clock: "", text: "" };
  const rel = Math.max(0, Math.round((newestAt - at) / HOUR_MS));
  const clock = new Date(at).toISOString().slice(11, 16);
  return { rel, clock, text: `${rel === 0 ? "latest" : `\u2212${rel}h`} \u00b7 ${clock} UTC` };
}

/** The same four-way split the worker uses; a position exactly on an axis is in none. */
const quadrantOf = (x, y) => (x === 0 || y === 0 ? null : x > 0 ? (y > 0 ? "NEW_LONGS" : "SHORT_COVERING") : (y > 0 ? "NEW_SHORTS" : "LONG_LIQUIDATION"));

/**
 * The dots at one frame, in the shape the plot already draws. A coin appears only if it has a recorded reading at exactly `at`; its
 * position is that reading, untouched. Its trail is its own earlier recorded readings (up to three, as recorded, gaps and all), never
 * the live trail. Funding rings and paper marks describe now, not that hour, so they are off. The text names the hour, not a percent
 * (the replay carries positions in units, and none is invented).
 * @param {ReplaySeries} series from replayBuild
 * @param {number} at a frame stamp
 * @param {{ quadrants?: Array<{ id?: unknown, label?: unknown }> | null, flatLabel?: string | null }} [meta] the payload's quadrant names
 * @returns {Array<any>}
 */
export function replayFramePoints(series, at, meta = {}) {
  if (!series || !Array.isArray(series.frames) || series.frames.length === 0) return [];
  const names = new Map((Array.isArray(meta.quadrants) ? meta.quadrants : []).map((q) => [q && q.id, q && q.label]));
  const flat = meta.flatLabel || "On an axis";
  const lab = replayLabel(at, series.frames[series.frames.length - 1]);
  const out = [];
  for (const coin of series.coins) {
    const list = series.byCoin.get(coin) || [];
    const i = list.findIndex((t) => t.at === at);
    if (i < 0) continue;
    const cur = list[i];
    const quadrant = quadrantOf(cur.x, cur.y);
    const where = quadrant ? String(names.get(quadrant) ?? quadrant) : flat;
    const offScale = Math.abs(cur.x) >= 1 || Math.abs(cur.y) >= 1;
    const line = `${coin} \u00b7 ${where} \u00b7 ${lab.text}`;
    out.push({
      coin, quadrant, where, at,
      pos: { x: cur.x, y: cur.y },
      trail: list.slice(Math.max(0, i - 3), i).map((t) => ({ x: t.x, y: t.y })),
      offScale,
      line,
      label: `${coin} \u00b7 ${where}${offScale ? " \u00b7 off the scale, drawn on the border" : ""}`,
      detail: line,
      funding: null, paper: null, paperLine: null, paperReads: null,
    });
  }
  return out;
}

/**
 * The note for a pinned coin that has no reading at this frame; null when none is pinned or it is on the frame.
 * @param {string | null | undefined} coin the pinned coin
 * @param {Array<{ coin: string }>} points replayFramePoints at the current frame
 * @returns {string | null}
 */
export function replayMissingNote(coin, points) {
  if (!coin || (Array.isArray(points) && points.some((p) => p.coin === coin))) return null;
  return `${coin} has no recorded reading at this hour.`;
}
