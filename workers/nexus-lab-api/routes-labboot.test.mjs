// GET /lab/boot (routes-labboot.mjs, the /lab first paint). Run: node --test workers/nexus-lab-api/routes-labboot.test.mjs
// No network: every source is the injected dispatch; the per-location cache is a Map.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleLabBoot, BOOT_TTL_S } from "./routes-labboot.mjs";

const ORIGIN = "https://trade.nexustradinglabs.com";
const req = (method = "GET") => new Request("https://og.nexustradinglabs.com/lab/boot", { method, headers: { origin: ORIGIN } });
const reply = (status, body) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const SOURCES = () => ({
  "/intel/regime": () => reply(200, { line: "Regime · BTC 4h UP · Vol NORMAL · Macro CLEAR", note: "A label on the market, not a signal. Not graded.", stale: false }),
  "/signals/story": () => reply(200, { v: 1, title: "This week both sides lost money.", windows: ["This week", "30 days"].map((label) => ({ label, sides: [{ usd: "−$1" }, { usd: "−$2" }] })) }),
  "/intel/table": () => reply(200, { hero: { views: [{ id: "active", label: "Active", count: 3, groupCount: 2, groups: [{ coin: "BTC", reads: "2 long", stage: "Edge · 2 open" }, { coin: "ETH", reads: "1 short", stage: "Lead · 1 open" }] }] } }),
});
function setup(over = {}) {
  const src = { ...SOURCES(), ...over };
  const asked = [];
  const dispatch = async (path) => { asked.push(path); const f = src[path]; return f ? f() : reply(404, { error: "not found" }); };
  return { asked, dispatch };
}
const memCache = () => {
  const m = new Map();
  return { m, match: async (k) => (m.has(k) ? new Response(m.get(k)) : undefined), put: async (k, r) => { m.set(k, await r.text()); } };
};
const get = (deps, method) => handleLabBoot(["lab", "boot"], req(method), {}, { cache: null, now: 1_800_000_000_000, ...deps });

test("not our route → null; GET/HEAD only", async () => {
  const { dispatch } = setup();
  assert.equal(await handleLabBoot(["lab", "snapshot"], req(), {}, { dispatch }), null);
  assert.equal(await handleLabBoot(["lab", "boot", "x"], req(), {}, { dispatch }), null);
  assert.equal((await get({ dispatch }, "POST")).status, 405);
  const head = await get({ dispatch }, "HEAD");
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("one small reply: three pre-written lines, read in-process, CORS + public cache", async () => {
  const { dispatch, asked } = setup();
  const res = await get({ dispatch });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=30");
  const text = await res.text();
  assert.ok(text.length < 2_500, `${text.length} B`);
  const b = JSON.parse(text);
  assert.deepEqual(asked.sort(), ["/intel/regime", "/intel/table", "/signals/story"]);
  assert.equal(b.builtAt, 1_800_000_000_000);
  assert.deepEqual(b.unread, []);
  assert.equal(b.regime.line, "Regime · BTC 4h UP · Vol NORMAL · Macro CLEAR");
  assert.equal(b.story.title, "This week both sides lost money.");
  assert.equal(b.active.groups[1].coin, "ETH");
});

test("a failed, odd or slow source = that part null and named, never cached; the rest still served", async () => {
  const cache = memCache();
  const { dispatch } = setup({
    "/intel/regime": () => reply(503, { error: "down" }),
    "/signals/story": () => { throw new Error("boom"); },
    "/intel/table": () => new Promise((r) => setTimeout(() => r(reply(200, {})), 200)),
  });
  const res = await get({ dispatch, cache, timeoutMs: 20 });
  const b = await res.json();
  assert.deepEqual(b.unread, ["regime", "story", "active"]);
  assert.equal(b.regime, null); assert.equal(b.story, null); assert.equal(b.active, null);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=10");
  await new Promise((r) => setTimeout(r, 250));
  assert.equal(cache.m.size, 0, "nothing unread is cached");
});

test("good reads are shared from the per-location cache, under their own keys", async () => {
  const cache = memCache();
  const one = setup();
  await get({ dispatch: one.dispatch, cache });
  assert.equal(cache.m.size, 3);
  assert.ok([...cache.m.keys()].every((k) => /\/boot\.(regime|story|active)$/.test(k)));
  const two = setup();
  const b = await (await get({ dispatch: two.dispatch, cache })).json();
  assert.deepEqual(two.asked, [], "served from the cache");
  assert.equal(b.story.title, "This week both sides lost money.");
  assert.equal(BOOT_TTL_S, 60);
});

test("wired in index.js, read-only", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /import \{ handleLabBoot \} from "\.\/routes-labboot\.mjs";/);
  assert.match(src, /await handleLabBoot\(parts, request, env,/);
  const mine = readFileSync(new URL("./routes-labboot.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(mine, /\.put\(|NEXUS_AGENT|LAB_STORE/, "reads only; the Cache API is written by readPart for good reads");
});
