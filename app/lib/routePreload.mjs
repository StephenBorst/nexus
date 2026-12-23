// Phone first load, Phase 1 (borst 2026-12-16): start the landing route's own chunks the moment the runtime config is in,
// beside the wallet connector's chunk, instead of after it. Measured on a mid-tier phone profile (4x CPU, Slow 4G):
// every route waits behind the wallet connector (Privy, ~614 KB gzip), and the route's chunk was only requested once that
// arrived, then queued behind the copilot / drawer / wallet extras (/proof painted at 22 s with a 34 KB page chunk).
//
// Pure: a path in, the loader keys main.tsx should start out. main.tsx owns the loaders (the SAME functions lazy() uses,
// memoised, so a chunk downloads once). A path with no entry here preloads nothing: the router still loads it as before.

import { DEFAULT_TRADE_MODE } from "./tradeMode.mjs";

/** The loader keys main.tsx defines (each one = one lazy() route component). */
export const PRELOAD_KEYS = Object.freeze([
  "index", "perpLayout", "perpIndex", "perpSymbol", "perpPro", "perpSimple",
  "labLayout", "lab",
  "proofLayout", "proof", "paperRun", "autopsy", "graveyard", "timeline", "studies",
  "tokenLayout", "token",
]);

/**
 * Strip the app's base path and any trailing slash; lower-case only the first segment (routes are case-sensitive below it).
 * @param {string} pathname
 * @param {string} [base]
 */
function segmentsOf(pathname, base = "/") {
  let p = typeof pathname === "string" ? pathname : "/";
  const b = typeof base === "string" && base !== "/" ? base.replace(/\/+$/, "") : "";
  if (b && (p === b || p.startsWith(b + "/"))) p = p.slice(b.length) || "/";
  return p.split("/").filter(Boolean);
}

/**
 * The route chunks a cold load of `pathname` needs before it can paint, in the order the router renders them.
 * @param {string} pathname window.location.pathname
 * @param {string} [base] the router's basename (import.meta.env.BASE_URL)
 * @param {"simple" | "pro"} [tradeMode] the Trade view this device opens on (tradeMode.mjs): only that one is preloaded
 * @returns {string[]} keys from PRELOAD_KEYS
 */
export function routeChunksFor(pathname, base = "/", tradeMode = DEFAULT_TRADE_MODE) {
  const s = segmentsOf(pathname, base);
  const [top, a, b, c] = s;
  const view = tradeMode === "pro" ? "perpPro" : "perpSimple";
  // "/" redirects to /perp/<default symbol> (pages/Index.tsx), so Trade's chunks are what it paints.
  if (!top) return ["index", "perpLayout", "perpSymbol", view];
  if (top === "perp") return a ? ["perpLayout", "perpSymbol", view] : ["perpLayout", "perpIndex"];
  if (top === "lab") return s.length === 1 ? ["labLayout", "lab"] : [];
  if (top === "token") return s.length <= 2 ? ["tokenLayout", "token"] : [];
  if (top === "proof") {
    if (!a) return ["proofLayout", "proof"];
    if (a === "paper" && b && !c) return ["proofLayout", "paperRun"];
    if (a === "paper" && b && c === "autopsy" && s.length === 4) return ["proofLayout", "autopsy"];
    if (s.length === 2 && (a === "graveyard" || a === "timeline" || a === "studies")) return ["proofLayout", a];
    return [];
  }
  return [];
}

/**
 * Wrap a dynamic import so every caller shares one download. A failed load is NOT kept: the next caller (the route's
 * lazy()) fetches fresh, exactly as it would have without the preload, so a network blip during preload is never worse.
 * @template T
 * @param {() => Promise<T>} load
 * @returns {() => Promise<T>}
 */
export function shareLoad(load) {
  /** @type {Promise<T> | undefined} */
  let p;
  return () => {
    if (!p) p = load().catch((e) => { p = undefined; throw e; });
    return p;
  };
}
