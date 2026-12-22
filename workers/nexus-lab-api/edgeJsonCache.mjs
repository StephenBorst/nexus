// workers/nexus-lab-api/edgeJsonCache.mjs
// Pure helper for edge caching high-latency public read-only JSON routes.
// NOTE: Must NOT use parts[N] === "..." so tools/routes/routeInventory.test.mjs stays green.
import { cors } from "./shared.mjs";

export const PUBLIC_JSON_CACHE_MAP = new Map([
  ["/calls/pulse", 120],
  ["/theses/leaderboard", 60],
  ["/arena/paper/root", 30],
  ["/intel/evidence", 30],
  ["/intel/table", 30],
  ["/intel/wire", 30],
  ["/intel/funding-venues", 30],
]);

/** Returns the TTL in seconds if allowlisted for edge caching, else null. */
export function getPublicJsonTtl(method, pathname) {
  if (method !== "GET") return null;
  const p = String(pathname || "");
  return PUBLIC_JSON_CACHE_MAP.get(p) ?? null;
}

/** Determines if an incoming request is eligible for edge JSON caching. */
export function isPublicJsonCacheEligible(request) {
  if (request.method !== "GET") return false;
  if (request.headers.get("Authorization") || request.headers.get("authorization")) return false;

  const url = new URL(request.url);
  const ttl = getPublicJsonTtl(request.method, url.pathname);
  if (ttl === null) return false;

  // Bypass cache if query contains user-specific params
  const sp = url.searchParams;
  if (sp.has("wallet") || sp.has("address") || sp.has("operator") || sp.has("user")) {
    return false;
  }

  return true;
}

/** Normalizes the request to a clean GET cache key. */
export function makeJsonCacheKey(url) {
  return new Request(url, { method: "GET" });
}

/** Determines if a response may be saved to edge cache. */
export function shouldPutJsonCache(response) {
  if (!response || response.status !== 200) return false;
  const ct = response.headers.get("Content-Type") || response.headers.get("content-type") || "";
  return ct.startsWith("application/json");
}

const ACAO = "Access-Control-Allow-Origin";

/**
 * CORS for THIS request on a response that may be shared through a cache. The route's own "*" (a public read any site
 * may make, e.g. /calls/pulse for the landing) is kept: it is the same for every caller. Anything else is worked out
 * from this request's Origin and marked `Vary: Origin`: nexustradinglabs.com and trade.nexustradinglabs.com are one site
 * to a browser, so they share its HTTP cache too. Until 2026-12-22 a hit overwrote the "*" with the app's origin, and
 * the landing's record panel was blocked for as long as the copy lived.
 */
export function withCorsHeaders(response, request) {
  const headers = new Headers(response.headers);
  if (headers.get(ACAO) !== "*") {
    for (const [k, v] of Object.entries(cors(request))) headers.set(k, v);
    const vary = headers.get("Vary");
    if (!/(^|,)\s*(origin|\*)\s*(,|$)/i.test(vary || "")) headers.set("Vary", vary ? `${vary}, Origin` : "Origin");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * The copy that goes into the edge cache: no caller's origin on it (Cloudflare's Cache API ignores Vary, so one stored
 * copy answers every origin). Only a "*" is stored; `withCorsHeaders` fills in the rest per request.
 */
export function toStoredJson(response) {
  const headers = new Headers(response.headers);
  if (headers.get(ACAO) !== "*") headers.delete(ACAO);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * Attaches the appropriate public edge Cache-Control header if not already set.
 */
export function applyEdgeCacheControl(response, ttl) {
  const nextHeaders = new Headers(response.headers);
  const existingCc = nextHeaders.get("Cache-Control") || nextHeaders.get("cache-control");
  if (!existingCc || !existingCc.includes("public")) {
    nextHeaders.set("Cache-Control", `public, max-age=${ttl}, s-maxage=${ttl}, stale-while-revalidate=30`);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  });
}
