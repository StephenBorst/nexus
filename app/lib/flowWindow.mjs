// FLOW MAP timeframes, the frontend half (borst 2026-12-20, Part A). Pure helpers for the 1h / 4h / 24h selector: which window a
// chip means, the URL to read it from, and, the part that matters, WHICH payload the map may draw under that chip.
// The page opens on the 4h map from the one read it always made (GET /intel/flow, unchanged). A 1h or 24h map is read only once
// a chip asks for it, and it is drawn only when the payload says it IS that window (`payload.window`, which the worker sets on
// every non-default response, #844). A payload with no `window`, or another one (a worker that has not rolled over yet, an old
// cached copy), is never drawn under that chip: the 4h map stays up and the chip says it is not available yet.

/** @typedef {"1h" | "4h" | "24h"} FlowWindowId */

/** The window the page opens on, and the only one the default URL serves. @type {FlowWindowId} */
export const FLOW_DEFAULT_WINDOW = "4h";

/** The chips, in order. @type {readonly FlowWindowId[]} */
export const FLOW_WINDOW_IDS = /** @type {readonly FlowWindowId[]} */ (Object.freeze(["1h", "4h", "24h"]));

/** A window as its chip prints it: 1H · 4H · 24H, the case Simple Trade's own candle sizes use. @param {FlowWindowId} id */
export const flowWindowLabel = (id) => id.toUpperCase();

/**
 * A window id, strictly allowlisted: exactly "1h", "4h" or "24h" (case and edge spaces ignored); anything else is 4h.
 * @param {unknown} v the raw value
 * @returns {FlowWindowId}
 */
export function flowWindowId(v) {
  const k = typeof v === "string" ? v.trim().toLowerCase() : "";
  return FLOW_WINDOW_IDS.find((id) => id === k) ?? FLOW_DEFAULT_WINDOW;
}

/**
 * The URL one window is read from. 4h IS the base URL, byte for byte (no query at all), so the default read never changes;
 * 1h and 24h add the one allowlisted param.
 * @param {string} base the Flow Map URL (FLOW_URL)
 * @param {unknown} windowId a window id; anything unknown is 4h
 * @returns {string}
 */
export function flowWindowUrl(base, windowId) {
  const w = flowWindowId(windowId);
  return w === FLOW_DEFAULT_WINDOW ? base : `${base}${base.includes("?") ? "&" : "?"}window=${w}`;
}

/**
 * The window a served payload says it is: its own `window` string, or null when it has none (the default 4h payload carries none).
 * @param {unknown} payload a Flow Map body
 * @returns {string | null}
 */
export function flowPayloadWindow(payload) {
  const w = payload && typeof payload === "object" ? /** @type {{ window?: unknown }} */ (payload).window : null;
  return typeof w === "string" ? w : null;
}

/**
 * What the map may draw for the window the user asked for.
 *   4h        : the default payload, always (ready).
 *   1h / 24h  : the window's own payload only when it says it is exactly that window.
 *               not read yet (alt undefined)          -> loading, 4h stays up
 *               read failed (alt null)                -> unavailable, 4h stays up
 *               read, but `window` absent or another  -> unavailable, 4h stays up (never drawn under the wrong chip)
 * `shown` is the window of the map that is actually drawn, so the active chip, the copy and the share text always match the dots.
 * @template {{ window?: unknown }} T
 * @param {unknown} want the window the user asked for
 * @param {T | null | undefined} base the default (4h) payload; undefined = not read yet, null = the read failed
 * @param {T | null | undefined} alt the payload read for `want`; undefined = not read yet, null = the read failed
 * @returns {{ want: FlowWindowId, shown: FlowWindowId, flow: T | null, state: "ready" | "loading" | "unavailable" }}
 */
export function flowWindowView(want, base, alt) {
  const w = flowWindowId(want);
  const bw = flowPayloadWindow(base);
  const dflt = base != null && (bw === null || bw === FLOW_DEFAULT_WINDOW) ? base : null;
  if (w === FLOW_DEFAULT_WINDOW) return { want: w, shown: FLOW_DEFAULT_WINDOW, flow: dflt, state: "ready" };
  if (alt === undefined) return { want: w, shown: FLOW_DEFAULT_WINDOW, flow: dflt, state: "loading" };
  if (alt != null && flowPayloadWindow(alt) === w) return { want: w, shown: w, flow: alt, state: "ready" };
  return { want: w, shown: FLOW_DEFAULT_WINDOW, flow: dflt, state: "unavailable" };
}

/**
 * The one line under the chips when the asked-for window cannot be drawn.
 * @param {unknown} windowId the window that is not available
 * @returns {string}
 */
export function flowWindowNote(windowId) {
  return `${flowWindowId(windowId)} isn’t available yet, so this is still the 4h map. It retries on its own.`;
}
