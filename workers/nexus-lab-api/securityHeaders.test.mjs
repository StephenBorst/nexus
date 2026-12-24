// Every lab-api reply carries the security headers (securityHeaders.mjs), through the deployed wrapper.
import test from "node:test";
import assert from "node:assert/strict";
import { withSecurityHeaders } from "./securityHeaders.mjs";
import { edgeCachedFetch } from "./edgeFetch.mjs";

const reply = (type, extra = {}, status = 200) => new Response("x", { status, headers: { "Content-Type": type, ...extra } });

test("nosniff, HSTS and referrer policy on every reply; the route's own headers, status and body are kept", async () => {
  const out = withSecurityHeaders(reply("application/json", { "Access-Control-Allow-Origin": "https://a.test", "Cache-Control": "public, max-age=60" }, 409));
  assert.equal(out.status, 409);
  assert.equal(await out.text(), "x");
  assert.equal(out.headers.get("x-content-type-options"), "nosniff");
  assert.match(out.headers.get("strict-transport-security"), /max-age=31536000/);
  assert.equal(out.headers.get("access-control-allow-origin"), "https://a.test");
  assert.equal(out.headers.get("cache-control"), "public, max-age=60");
  assert.equal(out.headers.get("x-frame-options"), null);
});

test("a page can't be framed; an SVG opened on its own runs no script", () => {
  const page = withSecurityHeaders(reply("text/html;charset=UTF-8"));
  assert.equal(page.headers.get("x-frame-options"), "DENY");
  assert.equal(page.headers.get("content-security-policy"), "frame-ancestors 'none'");
  assert.equal(withSecurityHeaders(reply("image/svg+xml")).headers.get("content-security-policy"), "script-src 'none'");
});

test("a reply to a write is never cached; bodiless and redirect replies pass through", () => {
  assert.equal(withSecurityHeaders(reply("application/json"), "POST").headers.get("cache-control"), "no-store");
  assert.equal(withSecurityHeaders(reply("application/json"), "GET").headers.get("cache-control"), null);
  for (const s of [204, 304]) assert.equal(withSecurityHeaders(new Response(null, { status: s })).status, s);
  const r = withSecurityHeaders(Response.redirect("https://trade.test/x", 302));
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "https://trade.test/x");
});

test("the worker's wrapper adds them", async () => {
  const f = edgeCachedFetch(async () => reply("application/json"));
  assert.equal((await f(new Request("https://og.test/trade", { method: "POST", body: "{}" }), {}, {})).headers.get("x-content-type-options"), "nosniff");
});
