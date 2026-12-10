// The Lab feed (Live Spine phase 1). Run: node --test app/lib/labFeed.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createLabFeed, feedAge, WAKE_MIN_AGE_MS } from "./labFeed.mjs";

const flush = () => new Promise((r) => setTimeout(r, 0));
function memStorage() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; }

function harness({ replies = {}, hidden = false, storage = memStorage() } = {}) {
  let clock = 1_800_000_000_000;
  const calls = [];
  const timers = new Map();
  let nextId = 1;
  const state = { hidden };
  const fetchImpl = async (url) => {
    calls.push(url);
    const r = typeof replies[url] === "function" ? replies[url]() : replies[url];
    if (r instanceof Error) throw r;
    if (r == null) return { ok: false, json: async () => null };
    return { ok: true, json: async () => r };
  };
  const feed = createLabFeed({
    fetchImpl, storage, now: () => clock, isHidden: () => state.hidden,
    setTimer: (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id; },
    clearTimer: (id) => timers.delete(id),
  });
  return { feed, calls, timers, storage, state, tick: (ms) => { clock += ms; }, now: () => clock, fire: () => { for (const t of timers.values()) t.fn(); } };
}

test("one request per URL however many components watch it", async () => {
  const h = harness({ replies: { "/wire": { rows: [], builtAt: 1 } } });
  h.feed.watch("/wire", { everyMs: 60_000 });
  h.feed.watch("/wire", { everyMs: 60_000 });
  h.feed.watch("/wire", { everyMs: 30_000 });
  await flush();
  assert.equal(h.calls.length, 1, "the in-flight read is shared");
  assert.deepEqual(h.feed._timers(), { "/wire": 30_000 }, "one timer, the shortest interval asked");
});

test("a hidden tab fetches nothing; coming back refreshes at once", async () => {
  const h = harness({ replies: { "/a": { x: 1 }, "/b": { y: 2 } }, hidden: true });
  h.feed.watch("/a"); h.feed.watch("/b");
  h.fire();
  await flush();
  assert.equal(h.calls.length, 0, "hidden: no first read, no timer reads");
  h.state.hidden = false;
  h.feed.wake();
  await flush();
  assert.deepEqual(h.calls.sort(), ["/a", "/b"]);
});

test("wake skips a URL read moments ago, but retries a failed one", async () => {
  let fail = false;
  const h = harness({ replies: { "/a": () => (fail ? null : { x: 1 }) } });
  h.feed.watch("/a");
  await flush();
  h.feed.wake();
  await flush();
  assert.equal(h.calls.length, 1, "read just now: a resume doesn't double-fetch");
  h.tick(WAKE_MIN_AGE_MS);
  h.feed.wake();
  await flush();
  assert.equal(h.calls.length, 2);
  fail = true;
  h.fire(); await flush();
  h.feed.wake(); await flush();
  assert.equal(h.calls.length, 4, "a failed read is retried on wake whatever its age");
});

test("a failed read never replaces data", async () => {
  let reply = { rows: [1], builtAt: 5 };
  const h = harness({ replies: { "/wire": () => reply } });
  h.feed.watch("/wire", { valid: (b) => Array.isArray(b?.rows) });
  await flush();
  reply = null; h.fire(); await flush();
  assert.deepEqual(h.feed.get("/wire").data, { rows: [1], builtAt: 5 });
  assert.ok(h.feed.get("/wire").failedAt != null);
  reply = { error: "boom" }; h.fire(); await flush();
  assert.deepEqual(h.feed.get("/wire").data, { rows: [1], builtAt: 5 }, "an invalid body is a failure too");
  reply = new Error("network"); h.fire(); await flush();
  assert.deepEqual(h.feed.get("/wire").data, { rows: [1], builtAt: 5 });
});

test("the saved copy is drawn at once, marked as a copy, then replaced by the live read", async () => {
  const storage = memStorage();
  const builtAt = 1_800_000_000_000 - 3600_000;
  storage.setItem("k", JSON.stringify({ rows: ["old"], builtAt }));
  let release;
  const h = harness({ storage });
  // a live read that answers only when the test says so
  const slow = createLabFeed({ storage, now: h.now, isHidden: () => false, setTimer: () => 1, clearTimer: () => {},
    fetchImpl: async () => ({ ok: true, json: () => new Promise((r) => { release = () => r({ rows: ["new"], builtAt: 1_800_000_000_000 }); }) }) });
  slow.watch("/wire", { copyKey: "k", valid: (b) => Array.isArray(b?.rows) });
  assert.deepEqual(slow.get("/wire").data.rows, ["old"]);
  assert.equal(slow.get("/wire").source, "copy");
  assert.equal(feedAge(slow.get("/wire"), { now: h.now() }).text, "saved copy from 1h ago");
  await flush(); release(); await flush(); await flush();
  assert.deepEqual(slow.get("/wire").data.rows, ["new"]);
  assert.equal(slow.get("/wire").source, "live");
  assert.equal(JSON.parse(storage.getItem("k")).rows[0], "new", "the good read becomes the next saved copy");
});

test("unwatching the last watcher stops the timer", () => {
  const h = harness({ replies: { "/a": { x: 1 } } });
  const u1 = h.feed.watch("/a", { everyMs: 10_000 });
  const u2 = h.feed.watch("/a", { everyMs: 60_000 });
  u1();
  assert.deepEqual(h.feed._timers(), { "/a": 60_000 }, "back to the remaining watcher's interval");
  u2();
  assert.deepEqual(h.feed._timers(), {});
  assert.equal(h.timers.size, 0);
});

test("feedAge: reading, unread, live, copy, not refreshing", () => {
  const now = 1_800_000_000_000;
  assert.equal(feedAge(undefined, { now }).state, "reading");
  assert.deepEqual(feedAge({ data: null, failedAt: now }, { now }), { state: "unread", text: "unread right now" });
  assert.equal(feedAge({ data: {}, builtAt: now - 12_000, receivedAt: now, source: "live", failedAt: null }, { now }).text, "updated 12s ago");
  assert.equal(feedAge({ data: {}, builtAt: null, receivedAt: now, source: "live", failedAt: null }, { now }).text, "updated now");
  // the server's own build time is the age, not the poll's
  assert.equal(feedAge({ data: {}, builtAt: now - 50 * 60_000, receivedAt: now, source: "live", failedAt: null }, { now }).text, "updated 50m ago");
  // one failure right after a good read isn't "not refreshing"; three intervals of failure is
  assert.equal(feedAge({ data: {}, builtAt: now - 30_000, receivedAt: now - 30_000, source: "live", failedAt: now }, { now, everyMs: 60_000 }).state, "live");
  assert.deepEqual(feedAge({ data: {}, builtAt: now - 4 * 60_000, receivedAt: now - 4 * 60_000, source: "live", failedAt: now }, { now, everyMs: 60_000 }),
    { state: "stale", text: "updated 4m ago · couldn’t refresh" });
  assert.equal(feedAge({ data: {}, builtAt: now - 7200_000, receivedAt: null, source: "copy", failedAt: now }, { now }).text, "saved copy from 2h ago · couldn’t refresh");
});
