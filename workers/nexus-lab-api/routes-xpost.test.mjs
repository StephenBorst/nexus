// Run: node --test workers/nexus-lab-api/routes-xpost.test.mjs
// GET /x/post/:id reads one public post for "Import from X". No real network: fetch is injected.
import test from "node:test";
import assert from "node:assert/strict";
import { handleXPost, shapeXPost, FX_API } from "./routes-xpost.mjs";

const ID = "1600000000000000000";
const req = (path, { origin = "https://trade.nexustradinglabs.com", method = "GET", ip = "1.2.3.4" } = {}) =>
  new Request(`https://og.nexustradinglabs.com${path}`, { method, headers: { ...(origin ? { Origin: origin } : {}), "CF-Connecting-IP": ip } });
const parts = (path) => new URL(`https://x${path}`).pathname.split("/").filter(Boolean);
const FX = { code: 200, tweet: { id: ID, text: "Shorted $BTC here $45,060, Stops 45,510", author: { screen_name: "trader_01" }, created_timestamp: 1 } };
const reply = (status, body) => async () => new Response(JSON.stringify(body), { status });
const noLimit = () => false;
async function call(path, deps = {}, opts) {
  const r = await handleXPost(parts(path), req(path, opts), {}, { cache: null, over: noLimit, ...deps });
  return r && { status: r.status, body: await r.json() };
}

test("not our route = null", async () => {
  assert.equal(await handleXPost(["x", "other"], req("/x/other"), {}, { cache: null }), null);
  assert.equal(await handleXPost(["intel", "post"], req("/intel/post"), {}, { cache: null }), null);
});

test("a good read: the canonical link, the post's text, its time from the id", async () => {
  const seen = [];
  const r = await call(`/x/post/${ID}`, { fetchImpl: async (u) => { seen.push(u); return reply(200, FX)(); } });
  assert.equal(r.status, 200);
  const { postedAt, ...rest } = r.body;
  assert.deepEqual(rest, { id: ID, handle: "trader_01", text: FX.tweet.text, url: `https://x.com/trader_01/status/${ID}` });
  assert.equal(new Date(postedAt).toISOString().slice(0, 10), "2022-12-06");
  assert.deepEqual(seen, [FX_API + ID], "only fxtwitter, only this id");
});

test("bad ids never reach the network", async () => {
  const fetchImpl = async () => { throw new Error("no network for a bad id"); };
  for (const p of ["/x/post/abc", "/x/post/20", `/x/post/${ID}/extra`, "/x/post/", "/x/post/12345678901234567890123"]) {
    const r = await call(p, { fetchImpl });
    assert.equal(r.status, 400, p);
    assert.equal(r.body.error, "bad_id");
  }
});

test("failures are named, never a post", async () => {
  assert.deepEqual((await call(`/x/post/${ID}`, { fetchImpl: reply(404, {}) })).body, { error: "not_found" });
  assert.deepEqual((await call(`/x/post/${ID}`, { fetchImpl: reply(200, { code: 404, message: "NOT_FOUND" }) })).body, { error: "not_found" });
  assert.equal((await call(`/x/post/${ID}`, { fetchImpl: reply(500, {}) })).body.error, "unread");
  assert.equal((await call(`/x/post/${ID}`, { fetchImpl: async () => { throw new Error("timeout"); } })).status, 502);
  assert.equal((await call(`/x/post/${ID}`, { fetchImpl: async () => new Response("<html>", { status: 200 }) })).body.error, "unread");
  // A reply about another post, or with a handle that isn't one, is off-shape.
  assert.equal((await call(`/x/post/${ID}`, { fetchImpl: reply(200, { tweet: { ...FX.tweet, id: "1700000000000000000" } }) })).body.error, "unread");
  assert.equal((await call(`/x/post/${ID}`, { fetchImpl: reply(200, { tweet: { ...FX.tweet, author: { screen_name: "a/b" } } }) })).body.error, "unread");
});

test("other sites' pages, other methods and bursts are refused", async () => {
  const fetchImpl = reply(200, FX);
  assert.equal((await call(`/x/post/${ID}`, { fetchImpl }, { origin: "https://evil.example" })).status, 403);
  assert.equal((await call(`/x/post/${ID}`, { fetchImpl }, { method: "POST" })).status, 405);
  assert.equal((await call(`/x/post/${ID}`, { fetchImpl, over: () => true })).status, 429);
});

test("a good read is cached; a failed one is not", async () => {
  const store = new Map();
  const cache = { match: async (k) => store.get(k.url)?.clone() ?? null, put: async (k, v) => { store.set(k.url, v); } };
  let n = 0;
  const ok = async () => { n++; return reply(200, FX)(); };
  await handleXPost(parts(`/x/post/${ID}`), req(`/x/post/${ID}`), {}, { cache, over: noLimit, fetchImpl: ok });
  const again = await handleXPost(parts(`/x/post/${ID}`), req(`/x/post/${ID}`), {}, { cache, over: noLimit, fetchImpl: ok });
  assert.equal(n, 1);
  assert.equal((await again.json()).handle, "trader_01");
  const other = "1700000000000000000";
  await handleXPost(parts(`/x/post/${other}`), req(`/x/post/${other}`), {}, { cache, over: noLimit, fetchImpl: reply(500, {}) });
  assert.equal(store.size, 1);
});

test("shapeXPost caps the text", () => {
  const p = shapeXPost(ID, { tweet: { ...FX.tweet, text: "a".repeat(5000) } });
  assert.equal(p.text.length, 2000);
});
