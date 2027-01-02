// GET /feed from its stored copy: hit, miss, age, invalidation, writes, and the same reply as a build from scratch.
// Run: node --test workers/nexus-lab-api/feedCache.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { handleFeed } from "./routes-feed.mjs";
import { handleProfile } from "./routes-lab.mjs";
import { FEED_CHANGED_KEY, FEED_FRESH_MS, FEED_FULL_KEY, FEED_MAX_MS, publicCalls, stampFeedChanged } from "./feedCache.mjs";
import { editLabRecord, prepareSeal } from "./labWrite.mjs";
import { RESOLVED_FEED_KEY } from "./resolutions.mjs";
import { XHANDLES_KEY } from "../../app/lib/xHandle.mjs";

const W = "0x" + "a1".repeat(20), W2 = "0x" + "b2".repeat(20), AG = "0x" + "c3".repeat(20), T = 1_800_000_000_000;
const call = (id, o = {}) => ({ id, symbol: "PERP_BTC_USDC", direction: "LONG", entryPrice: 100, stopLoss: 95, takeProfit1: 110, status: "ACTIVE", createdAt: T - 9e5, isPublic: true, ...o });

/** A KV of 1,000 keys a page, like Cloudflare's, that counts what it is asked and can be told to fail. */
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  const x = {
    m, lists: 0, puts: [], fail: () => false,
    async get(k, type) { if (x.fail(k)) throw new Error("kv down"); const v = m.get(k) ?? null; return v && type === "json" ? JSON.parse(v) : v; },
    async put(k, v, o) { if (x.fail(`put ${k}`)) throw new Error("429"); x.puts.push([k, o]); m.set(k, v); },
    async delete(k) { m.delete(k); },
    async list({ prefix, cursor }) {
      x.lists++;
      const all = [...m.keys()].filter((k) => k.startsWith(prefix)).sort(), from = Number(cursor || 0), to = from + 1000;
      return { keys: all.slice(from, to).map((name) => ({ name })), list_complete: to >= all.length, ...(to < all.length ? { cursor: String(to) } : {}) };
    },
  };
  return x;
}
const STORE = () => kv({
  [`lab:${W}`]: { theses: [call("a"), call("private", { isPublic: false }), call("copy", { duplicateOf: "z" })], notes: { a: "mine" } },
  [`lab:${W2}`]: { theses: [call("b", { createdAt: T - 5e5 })] },
  [`profile:${W}`]: { pfp: "p.png", displayName: "Ann" },
  [`agent:feed:${AG}`]: [call("g", { createdAt: T - 7e5 })],
  [RESOLVED_FEED_KEY]: [{ kind: "RESOLUTION", thesisId: "r", createdAt: T - 6e5 }], // a result names its call, it has no id of its own
});
async function ask(store, now, { bg = [], url = "https://og.nexustradinglabs.com/feed", origin } = {}) {
  const r = await handleFeed(["feed"], new Request(url, origin ? { headers: { Origin: origin } } : {}), { LAB_STORE: store }, { now: () => now, waitUntil: (p) => bg.push(p) });
  return { status: r.status, headers: Object.fromEntries(r.headers), text: await r.text() };
}
const ids = (r) => JSON.parse(r.text).feed.map((t) => t.id ?? t.thesisId);
const copies = (store) => store.puts.filter(([k]) => k === FEED_FULL_KEY);
const quiet = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
const at = async (now, fn) => { const real = Date.now; Date.now = () => now; try { return await fn(); } finally { Date.now = real; } };
const post = (env, id, now) => at(now, async () => {
  const had = JSON.parse(env.LAB_STORE.m.get(`lab:${W}`) || "null");
  const { commit } = await prepareSeal(env, W, had?.theses || [], [call(id, { createdAt: now })], now, { add: true });
  await commit({ theses: [], notes: {} });
});

test("a miss builds and stores; a hit is the same bytes, headers included, with nothing listed and nothing written", async () => {
  const store = STORE(), miss = await ask(store, T);
  assert.deepEqual(ids(miss), ["b", "r", "g", "a"]);
  assert.equal(copies(store).length, 1);
  store.lists = 0; store.puts.length = 0;
  const hit = await ask(store, T + FEED_FRESH_MS - 1);
  assert.deepEqual(hit, miss);
  assert.deepEqual([store.lists, store.puts.length], [0, 0]);
});

test("the reply's shape is what it was: { feed } alone, the same rows, no private call, note or cache field", async () => {
  const store = STORE();
  for (const r of [await ask(store, T), await ask(store, T + 1)]) {
    const body = JSON.parse(r.text);
    assert.deepEqual(Object.keys(body), ["feed"]);
    assert.deepEqual(body.feed[3], { ...call("a"), wallet: W, pfp: "p.png", displayName: "Ann" });
    assert.deepEqual(body.feed[2], { ...call("g", { createdAt: T - 7e5 }), wallet: AG, agent: true, pfp: null, displayName: "Nexus Agent" });
    assert.deepEqual(body.feed[1], { kind: "RESOLUTION", thesisId: "r", createdAt: T - 6e5, resolution: true });
    assert.equal(r.status, 200); assert.equal(r.headers["cache-control"], undefined, "no browser or proxy is told to keep it");
  }
  // the copy carries no caller's origin: two sites on one copy each get their own CORS answer
  const app = await ask(store, T + 2, { origin: "https://trade.nexustradinglabs.com" }), preview = await ask(store, T + 3, { origin: "https://nexus-trading-lab.pages.dev" });
  assert.equal(app.text, preview.text);
  assert.equal(app.headers["access-control-allow-origin"], "https://trade.nexustradinglabs.com");
  assert.equal(preview.headers["access-control-allow-origin"], "https://nexus-trading-lab.pages.dev");
});

test("age: 30 to 60 s old is served and rebuilt behind the visitor; at 60 s it is never served", async () => {
  const store = STORE(); await ask(store, T);
  store.m.set(`agent:feed:${AG}`, JSON.stringify([call("g2")])); // exec writes this one: nothing stamps it
  const bg = [];
  assert.ok(ids(await ask(store, T + FEED_MAX_MS - 1, { bg })).includes("g"));
  assert.equal(bg.length, 1); await Promise.all(bg);
  assert.ok(ids(await ask(store, T + FEED_MAX_MS)).includes("g2"), "the rebuilt copy");
  store.m.set(`agent:feed:${AG}`, JSON.stringify([call("g3")]));
  const late = [];
  assert.ok(ids(await ask(store, T + 3 * FEED_MAX_MS, { bg: late })).includes("g3"), "a quiet hour: built while they wait, never an old copy");
  assert.equal(late.length, 0);
  assert.deepEqual(copies(store).map(([, o]) => o), Array(3).fill({ expirationTtl: 60 }));
});

test("a call just posted is in the very next read, and every read after it", async () => {
  const store = STORE(), env = { LAB_STORE: store }; await ask(store, T);
  await post(env, "new", T + 5_000);
  for (const s of [5, 6, 20, 64, 65, 66, 90, 126]) assert.ok(ids(await ask(store, T + s * 1000)).includes("new"), `${s} s`);
});

test("a rebuild already running when the call is posted can't bring the old feed back", async () => {
  const store = STORE(), env = { LAB_STORE: store };
  await ask(store, T);
  const old = store.m.get(FEED_FULL_KEY), started = T + 40_000;
  await post(env, "new", started + 500);
  store.m.set(FEED_FULL_KEY, JSON.stringify({ ...JSON.parse(old), builtAt: started })); // it finishes now, from before the post
  for (let t = started + 500; t < started + 2 * FEED_MAX_MS; t += 2_500) assert.ok(ids(await ask(store, t)).includes("new"), `${(t - started) / 1000} s`);
});

test("for a minute after a change nothing is stored; then one copy is again", async () => {
  const store = STORE(); await stampFeedChanged(store, T); store.puts.length = 0;
  for (let s = 0; s < 60; s += 5) await ask(store, T + s * 1000);
  assert.equal(store.puts.length, 0);
  await ask(store, T + 60_000); await ask(store, T + 61_000);
  assert.equal(copies(store).length, 1);
});

test("writes are bounded: 50 visitors at once who all miss store one copy; an hour of a read a second, one every 30 s", async () => {
  const store = STORE();
  await Promise.all(Array.from({ length: 50 }, () => ask(store, T)));
  assert.equal(copies(store).length, 1);
  store.puts.length = 0;
  for (let s = 1; s <= 3600; s++) { const bg = []; await ask(store, T + s * 1000, { bg }); await Promise.all(bg); }
  assert.ok(copies(store).length <= 120, `${copies(store).length} copies`);
  assert.ok(store.puts.length <= 240, "and one refresh marker each");
});

test("what stamps: a publish, a name or picture; not a private note, a grade, or a save that changes nothing public", async () => {
  const store = STORE(), env = { LAB_STORE: store }, stamps = () => store.puts.filter(([k]) => k === FEED_CHANGED_KEY).length;
  await post(env, "p1", T); assert.equal(stamps(), 1);
  const rec = JSON.parse(store.m.get(`lab:${W}`));
  const again = await prepareSeal(env, W, rec.theses, [...rec.theses, call("draft", { isPublic: false })], T); await again.commit({ theses: [], notes: { x: "y" } });
  assert.equal(stamps(), 1, "a private draft and a note");
  await editLabRecord(env, W, (theses) => { theses[0].gradedR = 1.5; return 1; });
  assert.equal(stamps(), 1, "a grade waits for the next copy, 60 s at most");
  const r = await handleProfile(["profile", W], new Request("https://x/profile", { method: "PUT", body: JSON.stringify({ displayName: "Eve" }) }), env);
  assert.equal(r.status, 401); assert.equal(stamps(), 1, "an unsigned save stamps nothing");
  assert.equal(publicCalls([call("x", { isPublic: false }), call("y", { duplicateOf: "x" })]), publicCalls(undefined));
  assert.notEqual(publicCalls([call("x")]), publicCalls([call("x", { stopLoss: 94 })]), "any field a card shows");
});

test("a failure is never everyone's feed: an unread part goes to one visitor, an unread record answers nobody, an empty feed isn't kept", async () => quiet(async () => {
  for (const key of [`agent:feed:${AG}`, RESOLVED_FEED_KEY, XHANDLES_KEY]) {
    const store = STORE(); store.fail = (k) => k === key;
    assert.ok(ids(await ask(store, T)).includes("a"), `${key}: the rest still shows`);
    assert.equal(copies(store).length, 0, key);
    store.fail = () => false; assert.equal(ids(await ask(store, T + 1)).length, 4, "the next visitor gets it whole");
  }
  const down = STORE(); down.fail = (k) => k === `lab:${W}`; await assert.rejects(ask(down, T)); assert.equal(copies(down).length, 0);
  const empty = kv(); assert.deepEqual(ids(await ask(empty, T)), []); assert.equal(copies(empty).length, 0);
  // a record that is broken for good is skipped and doesn't switch the copy off
  const broken = STORE(); broken.m.set("agent:feed:0xbad", "{"); await ask(broken, T); assert.equal(copies(broken).length, 1);
}));

test("the cache itself failing costs speed, never the feed or the save", async () => quiet(async () => {
  const store = STORE(); store.fail = (k) => /feed:(full|changed)/.test(k);
  assert.equal(ids(await ask(store, T)).length, 4);
  await post({ LAB_STORE: store }, "new", T); assert.ok(ids(await ask(store, T)).includes("new"));
  store.fail = () => false; store.m.set(FEED_FULL_KEY, "{broken"); assert.equal(ids(await ask(store, T + 1)).length, 5);
}));

test("agent feeds and takes past KV's 1,000 keys a page are read to the end", async () => {
  const many = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`agent:feed:0x${String(i).padStart(40, "0")}`, [call(`g${i}`)]]));
  const store = kv(many);
  assert.equal(ids(await ask(store, T)).length, 1001);
  const takes = kv(Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`takes:base:${String(i).padStart(5, "0")}`, [{ id: `t${i}`, createdAt: i }]])));
  const r = await handleFeed(["takes", "hot"], new Request("https://x/takes/hot"), { LAB_STORE: takes });
  const body = await r.json();
  assert.deepEqual(Object.keys(body), ["takes"]); assert.equal(body.takes.length, 24); assert.equal(body.takes[0].id, "t1000", "the newest, on the second page");
});
