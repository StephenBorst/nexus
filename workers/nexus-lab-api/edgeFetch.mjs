// The edge cache in front of the worker: GET /og/*.png (edgeOgCache.mjs) and the public read-only JSON boards
// (edgeJsonCache.mjs). Moved out of index.js 2026-12-22 so a test runs the deployed wrapper. One stored copy answers every
// origin, so the copy carries no caller's CORS header and each reply gets its own, on a miss and on a hit.
import { isOgPngRoute, makeEdgeCacheKey, shouldPutEdgeCache } from "./edgeOgCache.mjs";
import { isPublicJsonCacheEligible, getPublicJsonTtl, makeJsonCacheKey, withCorsHeaders, toStoredJson, shouldPutJsonCache, applyEdgeCacheControl } from "./edgeJsonCache.mjs";
import { withSecurityHeaders } from "./securityHeaders.mjs";

/** @param {(request: Request, env: any, ctx: any) => Promise<Response>} originalFetch */
export function edgeCachedFetch(originalFetch) {
  const cached = cachedFetch(originalFetch);
  return async (request, env, ctx) => withSecurityHeaders(await cached(request, env, ctx), request.method);
}

function cachedFetch(originalFetch) {
  return async function (request, env, ctx) {
    const cache = typeof caches !== "undefined" ? caches.default : null;
    const urlObj = new URL(request.url);
    const isOgPng = isOgPngRoute(request.method, urlObj.pathname);
    const isJsonEligible = isPublicJsonCacheEligible(request);
    const jsonTtl = isJsonEligible ? getPublicJsonTtl(request.method, urlObj.pathname) : null;

    const edgeKey = isOgPng ? makeEdgeCacheKey(request.url)
      : isJsonEligible ? makeJsonCacheKey(request.url)
      : null;

    if (cache && edgeKey) {
      try {
        const cached = await cache.match(edgeKey);
        if (cached) {
          return isJsonEligible ? withCorsHeaders(cached, request) : cached;
        }
      } catch { /* edge cache match fail-soft */ }
    }

    let response = await originalFetch(request, env, ctx);

    if (cache && edgeKey) {
      if (isOgPng && shouldPutEdgeCache(response)) {
        try {
          const putPromise = cache.put(edgeKey, response.clone());
          if (ctx && typeof ctx.waitUntil === "function") {
            try { ctx.waitUntil(putPromise); } catch { /* fail-soft */ }
          } else {
            await putPromise;
          }
        } catch { /* edge cache put fail-soft */ }
      } else if (isJsonEligible && shouldPutJsonCache(response) && jsonTtl !== null) {
        try {
          response = withCorsHeaders(applyEdgeCacheControl(response, jsonTtl), request);
          const putPromise = cache.put(edgeKey, toStoredJson(response.clone()));
          if (ctx && typeof ctx.waitUntil === "function") {
            try { ctx.waitUntil(putPromise); } catch { /* fail-soft */ }
          } else {
            await putPromise;
          }
        } catch { /* edge cache put fail-soft */ }
      }
    }

    return response;
  };
}
