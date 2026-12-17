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

/**
 * Re-applies the incoming request CORS headers onto a cached response
 * so an edge HIT across origins (e.g. nexustradinglabs.com vs trade.nexustradinglabs.com)
 * always returns the correct Access-Control-Allow-Origin.
 */
export function withCorsHeaders(response, request) {
  const nextHeaders = new Headers(response.headers);
  const corsHeaders = cors(request);
  for (const [k, v] of Object.entries(corsHeaders)) {
    nextHeaders.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  });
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
