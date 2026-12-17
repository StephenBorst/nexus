// Unit tests for edge cache helpers
import test from "node:test";
import assert from "node:assert/strict";
import { isOgPngRoute, makeEdgeCacheKey, shouldPutEdgeCache } from "./edgeOgCache.mjs";

test("isOgPngRoute matches only GET on /og/*.png", () => {
  assert.equal(isOgPngRoute("GET", "/og/record.png"), true);
  assert.equal(isOgPngRoute("GET", "/og/board.png"), true);
  assert.equal(isOgPngRoute("GET", "/og/read/BTC.png"), true);
  assert.equal(isOgPngRoute("GET", "/og/xray/0x123.png"), true);
  assert.equal(isOgPngRoute("GET", "/og/identity/0x123.png"), true);
  assert.equal(isOgPngRoute("GET", "/og/thesis/0x123/1.png"), true);
  assert.equal(isOgPngRoute("GET", "/og/arena/0x123.png"), true);
  assert.equal(isOgPngRoute("GET", "/og/alert.png"), true);

  // Non-PNG or non-GET routes must be false
  assert.equal(isOgPngRoute("POST", "/og/record.png"), false);
  assert.equal(isOgPngRoute("GET", "/og/board"), false);
  assert.equal(isOgPngRoute("GET", "/share/record"), false);
  assert.equal(isOgPngRoute("GET", "/calls/pulse"), false);
  assert.equal(isOgPngRoute("GET", "/feed"), false);
  assert.equal(isOgPngRoute("GET", "/"), false);
});

test("makeEdgeCacheKey preserves query params and normalizes to GET", () => {
  const req = makeEdgeCacheKey("https://og.nexustradinglabs.com/og/record.png?v=2026-12-17");
  assert.equal(req.method, "GET");
  assert.equal(req.url, "https://og.nexustradinglabs.com/og/record.png?v=2026-12-17");
});

test("shouldPutEdgeCache verifies 200 status and image/png content-type", () => {
  const okPng = new Response(new Uint8Array([1, 2, 3]), {
    status: 200,
    headers: { "Content-Type": "image/png" }
  });
  assert.equal(shouldPutEdgeCache(okPng), true);

  const notFound = new Response("not found", {
    status: 404,
    headers: { "Content-Type": "image/png" }
  });
  assert.equal(shouldPutEdgeCache(notFound), false);

  const okSvg = new Response("<svg></svg>", {
    status: 200,
    headers: { "Content-Type": "image/svg+xml" }
  });
  assert.equal(shouldPutEdgeCache(okSvg), false);

  const serverErr = new Response("error", {
    status: 500,
    headers: { "Content-Type": "image/png" }
  });
  assert.equal(shouldPutEdgeCache(serverErr), false);
});
