// workers/nexus-lab-api/edgeJsonCache.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  PUBLIC_JSON_CACHE_MAP,
  getPublicJsonTtl,
  isPublicJsonCacheEligible,
  makeJsonCacheKey,
  shouldPutJsonCache,
  withCorsHeaders,
  toStoredJson,
  applyEdgeCacheControl,
} from "./edgeJsonCache.mjs";
import { readFileSync } from "node:fs";
import { edgeCachedFetch } from "./edgeFetch.mjs";
import { json } from "./shared.mjs";

test("PUBLIC_JSON_CACHE_MAP has the 7 verified public read-only routes with expected TTLs", () => {
  assert.equal(PUBLIC_JSON_CACHE_MAP.get("/calls/pulse"), 120);
  assert.equal(PUBLIC_JSON_CACHE_MAP.get("/theses/leaderboard"), 60);
  assert.equal(PUBLIC_JSON_CACHE_MAP.get("/arena/paper/root"), 30);
  assert.equal(PUBLIC_JSON_CACHE_MAP.get("/intel/evidence"), 30);
  assert.equal(PUBLIC_JSON_CACHE_MAP.get("/intel/table"), 30);
  assert.equal(PUBLIC_JSON_CACHE_MAP.get("/intel/wire"), 30);
  assert.equal(PUBLIC_JSON_CACHE_MAP.get("/intel/funding-venues"), 30);
  assert.equal(PUBLIC_JSON_CACHE_MAP.size, 7);
});

test("getPublicJsonTtl returns ttl only for GET on exact routes", () => {
  assert.equal(getPublicJsonTtl("GET", "/calls/pulse"), 120);
  assert.equal(getPublicJsonTtl("POST", "/calls/pulse"), null);
  assert.equal(getPublicJsonTtl("GET", "/theses/unknown"), null);
  assert.equal(getPublicJsonTtl("GET", "/withdraw/prepare"), null);
});

test("isPublicJsonCacheEligible enforces method, auth headers, and query parameters", () => {
  // Valid GET
  const req1 = new Request("https://og.nexustradinglabs.com/theses/leaderboard", { method: "GET" });
  assert.equal(isPublicJsonCacheEligible(req1), true);

  // POST method rejected
  const reqPost = new Request("https://og.nexustradinglabs.com/theses/leaderboard", { method: "POST" });
  assert.equal(isPublicJsonCacheEligible(reqPost), false);

  // Authorization header rejected
  const reqAuth = new Request("https://og.nexustradinglabs.com/theses/leaderboard", {
    method: "GET",
    headers: { Authorization: "Bearer test" }
  });
  assert.equal(isPublicJsonCacheEligible(reqAuth), false);

  // User/wallet query params rejected
  const reqWallet = new Request("https://og.nexustradinglabs.com/theses/leaderboard?wallet=0x123", { method: "GET" });
  assert.equal(isPublicJsonCacheEligible(reqWallet), false);

  const reqUser = new Request("https://og.nexustradinglabs.com/arena/paper/root?operator=0xabc", { method: "GET" });
  assert.equal(isPublicJsonCacheEligible(reqUser), false);

  // Non-allowlisted route rejected
  const reqOther = new Request("https://og.nexustradinglabs.com/account", { method: "GET" });
  assert.equal(isPublicJsonCacheEligible(reqOther), false);
});

test("makeJsonCacheKey normalizes to GET Request", () => {
  const key = makeJsonCacheKey("https://og.nexustradinglabs.com/intel/table");
  assert.equal(key.method, "GET");
  assert.equal(key.url, "https://og.nexustradinglabs.com/intel/table");
});

test("shouldPutJsonCache only accepts 200 responses with application/json Content-Type", () => {
  const okJson = new Response("{}", { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" } });
  assert.equal(shouldPutJsonCache(okJson), true);

  const err404 = new Response("{}", { status: 404, headers: { "Content-Type": "application/json" } });
  assert.equal(shouldPutJsonCache(err404), false);

  const html = new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html" } });
  assert.equal(shouldPutJsonCache(html), false);

  const noCt = new Response("{}", { status: 200 });
  assert.equal(shouldPutJsonCache(noCt), false);
});

test("withCorsHeaders dynamically re-applies incoming request CORS headers on cache hit", () => {
  const cachedResp = new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "https://trade.nexustradinglabs.com",
    }
  });

  const incomingReq = new Request("https://og.nexustradinglabs.com/calls/pulse", {
    headers: { Origin: "http://localhost:5173" }
  });

  const adapted = withCorsHeaders(cachedResp, incomingReq);
  assert.equal(adapted.headers.get("Access-Control-Allow-Origin"), "http://localhost:5173");
  assert.equal(adapted.headers.get("Content-Type"), "application/json");
});

test("applyEdgeCacheControl adds public Cache-Control header if missing or private", () => {
  const resp1 = new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  const modified1 = applyEdgeCacheControl(resp1, 60);
  assert.equal(modified1.headers.get("Cache-Control"), "public, max-age=60, s-maxage=60, stale-while-revalidate=30");

  const resp2 = new Response("{}", {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=120" }
  });
  const modified2 = applyEdgeCacheControl(resp2, 120);
  assert.equal(modified2.headers.get("Cache-Control"), "public, max-age=120");
});

// ── One site can't poison another's CORS header (2026-12-22) ──────────────────────────────────────────────────────
// Through the DEPLOYED worker's own fetch wrapper with a fake edge cache that, like Cloudflare's, ignores Vary.
const LANDING = "https://nexustradinglabs.com", APP = "https://trade.nexustradinglabs.com";

test("the stored copy carries no caller's origin; a public * survives", () => {
  const of = (o) => new Response("{}", { headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": o } });
  assert.equal(toStoredJson(of(APP)).headers.get("Access-Control-Allow-Origin"), null);
  assert.equal(toStoredJson(of("*")).headers.get("Access-Control-Allow-Origin"), "*");
  const hit = withCorsHeaders(of("*"), new Request("https://og.nexustradinglabs.com/calls/pulse", { headers: { Origin: LANDING } }));
  assert.deepEqual([hit.headers.get("Access-Control-Allow-Origin"), hit.headers.get("Vary")], ["*", null]);
});

test("whoever warms the cache, each origin gets its own answer, miss and hit", async () => {
  const saved = globalThis.caches;
  // the two routes' own replies: the pulse sets "*", a board goes through json()'s cors(request)
  const routes = {
    "/calls/pulse": () => new Response("{}", { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=120", "Access-Control-Allow-Origin": "*" } }),
    "/theses/leaderboard": (r) => json({ rows: [] }, r),
  };
  const deployed = edgeCachedFetch(async (r) => routes[new URL(r.url).pathname](r));
  const get = (path, origin) => deployed(new Request(`https://og.nexustradinglabs.com${path}`, { headers: { Origin: origin } }), {}, {});
  try {
    for (const [first, second] of [[LANDING, APP], [APP, LANDING]]) {
      const edge = new Map();
      let hits = 0;
      globalThis.caches = { default: {
        match: async (r) => { const c = edge.get(r.url); if (c) hits++; return c?.clone(); },
        put: async (r, res) => { edge.set(r.url, res); },
      } };
      for (const origin of [first, second, first]) {
        const r = await get("/calls/pulse", origin);
        assert.equal(r.status, 200);
        assert.equal(r.headers.get("Access-Control-Allow-Origin"), "*", `pulse for ${origin}, warmed by ${first}`);
      }
      assert.equal(hits, 2, "the second and third came from the edge");
      // An app-only board: the app is echoed, another site never is, and a browser keeps the two apart.
      for (const origin of [first, second, first]) {
        const r = await get("/theses/leaderboard", origin);
        assert.equal(r.status, 200);
        assert.equal(r.headers.get("Access-Control-Allow-Origin"), APP);
        assert.match(r.headers.get("Vary") || "", /Origin/);
      }
      const local = await get("/theses/leaderboard", "http://localhost:5173");
      assert.equal(local.headers.get("Access-Control-Allow-Origin"), "http://localhost:5173", "worked out per request, not read off the copy");
      assert.equal(edge.get("https://og.nexustradinglabs.com/theses/leaderboard").headers.get("Access-Control-Allow-Origin"), null);
    }
  } finally { globalThis.caches = saved; }
});

test("index.js serves through this wrapper", () => {
  assert.match(readFileSync(new URL("./index.js", import.meta.url), "utf8"), /^worker\.fetch = edgeCachedFetch\(worker\.fetch\.bind\(worker\)\);$/m);
});
