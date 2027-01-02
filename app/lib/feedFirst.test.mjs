import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FEED_PAGE, FEED_FIRST_URL, FEED_URL, feedRows, firstOk, firstPage } from "./feedFirst.mjs";
import { handleFeed, FEED_FIRST_KEY } from "../../workers/nexus-lab-api/routes-feed.mjs";

const A = "0xAa" + "1".repeat(38), B = "0xbb" + "2".repeat(38);
const call = (i, o = {}) => ({ id: `c${i}`, wallet: i % 2 ? A : B, symbol: "BTC", createdAt: i, gradedOutcome: i % 3 ? "WIN" : "LOSS", gradedR: i % 3 ? 1.5 : -1, isPublic: true, ...o });
const many = Array.from({ length: 60 }, (_, i) => call(i + 1));
const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the first page is the newest calls, no resolution rows, and the total of all of them", () => {
  const p = firstPage([...many, { id: "r", resolution: true, createdAt: 999 }], 5);
  assert.deepEqual(p.feed.map((t) => t.id), many.slice(-FEED_PAGE).reverse().map((t) => t.id));
  assert.equal(p.total, 60);
  assert.equal(p.builtAt, 5);
  assert.ok(firstOk(p));
});

test("a caller's record covers every call they made, not the ones on the page", () => {
  const p = firstPage(many, 5);
  assert.equal(p.records[A.toLowerCase()].graded, 30);
  assert.equal(p.records[B.toLowerCase()].graded, 30);
});

test("the old server's reply (the whole feed) and an error body are refused, never drawn as a first page or an empty feed", () => {
  assert.equal(firstOk({ feed: many }), false);
  assert.equal(firstOk(firstPage([], 5)), false);
  assert.equal(feedRows({ error: "kv down" }), null);
  assert.equal(feedRows(null), null);
  assert.deepEqual(feedRows({ feed: [] }), []);
});

function kv(init) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    m, lists: 0,
    async get(k) { return m.get(k) ?? null; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); },
    async list({ prefix }) { this.lists++; return { keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }; },
  };
}
const ask = async (store, url, now, bg = []) => {
  const r = await handleFeed(["feed"], new Request(url), { LAB_STORE: store }, { now: () => now, waitUntil: (p) => bg.push(p) });
  return r.json();
};

test("lab-api serves the first page from its stored copy and rebuilds it behind the visitor; the whole feed never comes from that copy", async () => {
  const lab = (n) => ({ theses: many.slice(0, n) });
  const store = kv({ [`lab:${A.toLowerCase()}`]: lab(30) });
  assert.equal((await ask(store, FEED_FIRST_URL, 1e6)).total, 30);
  assert.ok(store.m.has(FEED_FIRST_KEY));

  store.m.set(`lab:${A.toLowerCase()}`, JSON.stringify(lab(31)));
  store.lists = 0;
  assert.equal((await ask(store, FEED_FIRST_URL, 1e6 + 10_000)).total, 30, "fresh: as stored");
  assert.equal(store.lists, 0, "and nothing is listed for it");
  assert.equal((await ask(store, FEED_URL, 1e6 + 10_000)).feed.length, 31, "the whole feed has its own (feedCache.test.mjs)");

  const bg = [];
  assert.equal((await ask(store, FEED_FIRST_URL, 1e6 + 60_000, bg)).total, 30, "old: still answered at once");
  await Promise.all(bg);
  assert.equal((await ask(store, FEED_FIRST_URL, 1e6 + 61_000)).total, 31);
});

test("a private call never reaches the first page, and an empty feed is never stored", async () => {
  const store = kv({ [`lab:${A}`]: { theses: [call(1, { isPublic: false })] } });
  assert.deepEqual((await ask(store, FEED_FIRST_URL, 1e6)).feed, []);
  assert.equal(store.m.has(FEED_FIRST_KEY), false);
});

test("the page: a search or filter waits for the whole feed, a failed read is said, and counts are asked for the calls on screen only", () => {
  const page = src("../pages/feed/index.tsx");
  assert.match(page, /const plain = view === "feed" && filter === "ALL" && dirFilter === "ALL" && !search && sortMode === "latest";/);
  assert.match(page, /const early = whole \|\| !plain \? null : firstCalls;/);
  assert.match(page, /if \(!all\) \{ setError\(true\); return; \}/);
  assert.match(page, /const shownIds = visibleCalls\.map/);
  assert.doesNotMatch(page, /ids = feed\.map/);
  assert.match(src("../components/LiveAlerts.tsx"), /fetch\(FEED_FIRST_URL\)/, "the alert poll doesn't download the whole feed every minute");
});
