// FLOW MAP filters + share (borst 2026-12-20, PR 5b). Pure views over points the Flow Map already holds: no new fetch, no new
// field, no number math. A filter only dims the coins it does not match (it never removes a dot, so every coin keeps its
// quadrant), and a pinned or hovered coin is never dimmed, so its readout stays readable. Still a description of positioning,
// never a signal. Traps (flowTraps.mjs) is its own toggle and keeps its own rules; the two combine (flowDim).
import { marketCoin } from "./marketRead.mjs";
import { flowStorySummary } from "./flowMapStory.mjs";
import { xShareHref } from "./xShare.mjs";
import { FLOW_DEFAULT_WINDOW, flowWindowId } from "./flowWindow.mjs";

/**
 * @typedef {Object} FlowFilterPoint
 * @property {string} coin
 * @property {string | null} [quadrant]
 * @property {number | null} [paper] paper reads held on this market (a count)
 * @property {{ state?: string } | null} [funding] the funding ring; state "past" = past the stated line
 */

/** The chips, in order. "all" is the off state. Traps is not here: it keeps its own toggle and its own colour. */
export const FLOW_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }),
  Object.freeze({ id: "watch", label: "Watchlist" }),
  Object.freeze({ id: "paper", label: "Paper reads" }),
  Object.freeze({ id: "stretched", label: "Stretched funding" }),
]);

/** Opacity of a coin the chip does not match. Fainter than a pinned-readout dim (0.45), brighter than Traps' own (0.2). */
export const FILTER_DIM = 0.3;
/** Same, while Traps is also on: a chip miss that Traps lit stays clearly above the coins neither one lit. */
export const FILTER_DIM_WITH_TRAPS = 0.6;

export const WATCH_EMPTY = "Your watchlist is empty. Tap ☆ in a coin's drawer to add it, then it shows here.";
export const WATCH_NONE_ON_MAP = "None of your watchlist coins are on the map right now.";
/** @type {Record<string, string>} */
const EMPTY_NOTES = {
  paper: "No market holds a paper read right now.",
  stretched: "No market has funding past its stated line right now.",
};

/**
 * Does one point match one chip?
 * @param {FlowFilterPoint | null | undefined} p a Flow Map point
 * @param {string} id a FLOW_FILTERS id
 * @param {Set<string>} watch the watchlist, as marketCoin tickers
 * @returns {boolean}
 */
function hit(p, id, watch) {
  if (!p) return false;
  if (id === "paper") return typeof p.paper === "number" && Number.isFinite(p.paper) && p.paper > 0;
  if (id === "stretched") return !!p.funding && p.funding.state === "past";
  if (id === "watch") return watch.has(marketCoin(p.coin));
  return false;
}

/**
 * The coins a chip lights, as the plot's own coin strings. null = nothing is filtered (All, or an id this file doesn't know),
 * so the caller dims nothing. An empty Set = a real filter that matches no coin.
 * @param {FlowFilterPoint[] | null | undefined} points the Flow Map's points
 * @param {string} [id] a FLOW_FILTERS id
 * @param {string[] | null | undefined} [watchCoins] the watchlist (readWatch().coins)
 * @returns {Set<string> | null}
 */
export function flowFilterSet(points, id = "all", watchCoins = []) {
  if (id === "all" || !FLOW_FILTERS.some((f) => f.id === id)) return null;
  const watch = new Set((Array.isArray(watchCoins) ? watchCoins : []).map((c) => marketCoin(c)).filter(Boolean));
  /** @type {Set<string>} */
  const out = new Set();
  for (const p of Array.isArray(points) ? points : []) if (hit(p, id, watch)) out.add(p.coin);
  return out;
}

/**
 * The one line shown when a chip lights nothing; null when there is nothing to say (All, or at least one match).
 * @param {string} [id] a FLOW_FILTERS id
 * @param {number} [matchCount] how many coins the chip lit
 * @param {number} [watchCount] how many coins are on the watchlist
 * @returns {string | null}
 */
export function flowFilterNote(id = "all", matchCount = 0, watchCount = 0) {
  if (id === "all" || matchCount > 0) return null;
  if (id === "watch") return watchCount > 0 ? WATCH_NONE_ON_MAP : WATCH_EMPTY;
  return Object.prototype.hasOwnProperty.call(EMPTY_NOTES, id) ? EMPTY_NOTES[id] : null;
}

/**
 * The opacity the chip gives one coin: 1 for a lit coin, for no filter, and always for a pinned or hovered coin.
 * @param {Set<string> | null | undefined} matched flowFilterSet's result
 * @param {string} coin the plot's coin string
 * @param {boolean} keep true for the pinned or hovered coin, which is never dimmed
 * @param {boolean} [trapsOn] true while the Traps toggle is also on
 * @returns {number}
 */
export function flowDim(matched, coin, keep, trapsOn = false) {
  if (!matched || keep || matched.has(coin)) return 1;
  return trapsOn ? FILTER_DIM_WITH_TRAPS : FILTER_DIM;
}

// ── Share ──
// The Flow Map's own deep link: the Lab's Flow tab (labModes.mjs: ?tab=flow lands on it).
export const FLOW_SHARE_URL = "https://trade.nexustradinglabs.com/lab?tab=flow";

/**
 * The post text: the quadrant split the map shows right now, counts only. No call, no forecast, no advice.
 * @param {FlowFilterPoint[] | null | undefined} points the Flow Map's points
 * @param {string} [windowId] "1h" | "4h" | "24h"; anything else is 4h (the text is then exactly what it was)
 * @returns {string}
 */
export function flowShareText(points, windowId = FLOW_DEFAULT_WINDOW) {
  const w = flowWindowId(windowId);
  const s = flowStorySummary(Array.isArray(points) ? points : []);
  if (s.moved === 0) return `Nexus Flow Map, ${w} price vs open interest: all markets flat over the last ${w}.`;
  const parts = s.segments.map((seg) => `${seg.count} ${String(/** @type {{ shortLabel?: string }} */ (seg).shortLabel ?? seg.label.toLowerCase())}`);
  return `Nexus Flow Map, ${w} price vs open interest across ${s.moved} ${s.moved === 1 ? "market" : "markets"}: ${parts.join(", ")}.`;
}

/**
 * The compose link for that text, built by xShareHref (the one builder), with the Flow Map link attached.
 * @param {FlowFilterPoint[] | null | undefined} points the Flow Map's points
 * @param {string} [windowId] "1h" | "4h" | "24h"; anything else is 4h
 * @returns {string}
 */
export function flowShareHref(points, windowId = FLOW_DEFAULT_WINDOW) {
  return xShareHref(flowShareText(points, windowId), FLOW_SHARE_URL);
}
