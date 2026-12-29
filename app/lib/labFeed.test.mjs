// The Lab feed (Live Spine phase 1). Run: node --test app/lib/labFeed.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createLabFeed, feedAge, WAKE_MIN_AGE_MS, CHASE_MS } from "./labFeed.mjs";

const flush = () => new Promise((r) => setTimeout(r, 0));
function memStorage() { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; }

function harness({ replies = {}, hidden = false, storage = memStorage() } = {}) {
  let clock = 1_800_000_000_000;
  const calls = [];
  const timers = new Map();
  const laters = [];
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
    later: (fn, ms) => { laters.push({ fn, ms }); },
  });
  return { feed, calls, laters, timers, storage, state, tick: (ms) => { clock += ms; }, now: () => clock, fire: () => { for (const t of timers.values()) t.fn(); } };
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
  // one failure right after a good read is said at once ("retrying"), never silent; three intervals of failure is
  // "not refreshing"
  assert.deepEqual(feedAge({ data: {}, builtAt: now - 30_000, receivedAt: now - 30_000, source: "live", failedAt: now }, { now, everyMs: 60_000 }),
    { state: "retrying", text: "updated 30s ago · couldn’t refresh, retrying" });
  assert.deepEqual(feedAge({ data: {}, builtAt: now - 4 * 60_000, receivedAt: now - 4 * 60_000, source: "live", failedAt: now }, { now, everyMs: 60_000 }),
    { state: "stale", text: "updated 4m ago · couldn’t refresh" });
  assert.equal(feedAge({ data: {}, builtAt: now - 7200_000, receivedAt: null, source: "copy", failedAt: now }, { now }).text, "saved copy from 2h ago · couldn’t refresh");
});

// ── Spine S2 (2026-12-11) ──────────────────────────────────────────────────────────────────────────────────────────────

test("hidden tab: the timer fires and nothing is fetched; a wake while still hidden fetches nothing", async () => {
  const h = harness({ replies: { "/table": { rows: [1], builtAt: 1 }, "/board": { axes: [] } } });
  h.feed.watch("/table", { everyMs: 60_000 });
  h.feed.watch("/board", { everyMs: 300_000 });
  await flush();
  assert.equal(h.calls.length, 2);
  h.state.hidden = true;
  h.tick(10 * 60_000);
  h.fire(); h.fire(); h.fire();
  h.feed.wake();
  await flush();
  assert.equal(h.calls.length, 2, "no read while the tab is hidden, however long");
  // a new component mounting in a hidden tab doesn't read either
  h.feed.watch("/other", { everyMs: 60_000 });
  await flush();
  assert.equal(h.calls.length, 2);
});

test("app resume: every watched board refreshes at once, including one that never read and one on a saved copy", async () => {
  const storage = memStorage();
  storage.setItem("copy", JSON.stringify({ rows: ["old"], builtAt: 1_800_000_000_000 - 60_000 }));
  let up = false;
  const h = harness({ storage, replies: {
    "/wire": () => (up ? { rows: ["new"], builtAt: 1_800_000_100_000 } : null),
    "/table": { rows: [1], builtAt: 2 },
    "/board": () => (up ? { axes: [1] } : new Error("down")),
  } });
  h.feed.watch("/wire", { everyMs: 60_000, copyKey: "copy" });
  h.feed.watch("/table", { everyMs: 60_000 });
  h.feed.watch("/board", { everyMs: 300_000 });
  await flush();
  assert.equal(h.feed.get("/wire").source, "copy", "the saved copy stays drawn while the live read fails");
  assert.equal(h.feed.get("/board").data, null, "a board that never read is unread");
  h.state.hidden = true;
  h.tick(120_000);
  up = true;
  h.state.hidden = false;
  const before = h.calls.length;
  h.feed.wake(); // what useAppResumeReconnect's wakeLabFeed() calls
  await flush();
  assert.deepEqual(h.calls.slice(before).sort(), ["/board", "/table", "/wire"]);
  assert.equal(h.feed.get("/wire").source, "live");
  assert.deepEqual(h.feed.get("/board").data, { axes: [1] });
});

test("unreadable sources: an error reply, a bad body and a thrown fetch are all unread, never empty data", async () => {
  const h = harness({ replies: { "/err": null, "/bad": { nope: true }, "/throw": new Error("offline") } });
  const ok = (b) => Array.isArray(b?.rows);
  for (const u of ["/err", "/bad", "/throw"]) h.feed.watch(u, { everyMs: 60_000, valid: ok });
  await flush();
  const now = h.now();
  for (const u of ["/err", "/bad", "/throw"]) {
    const e = h.feed.get(u);
    assert.equal(e.data, null, `${u} holds no data`);
    assert.ok(e.failedAt != null, `${u} marks the failure`);
    assert.deepEqual(feedAge(e, { now }), { state: "unread", text: "unread right now" });
  }
});

test("a stamp gives a body without builtAt its own age, and its saved copy carries it", async () => {
  const storage = memStorage();
  const asOf = "2027-01-15T08:00:00.000Z";
  const h = harness({ storage, replies: { "/board": { axes: [1], asOf } } });
  h.feed.watch("/board", { everyMs: 300_000, copyKey: "board", valid: (b) => Array.isArray(b?.axes), stamp: (b) => Date.parse(b?.asOf ?? "") });
  await flush();
  assert.equal(h.feed.get("/board").builtAt, Date.parse(asOf), "the age is the board's own build, not the poll");
  const saved = JSON.parse(storage.getItem("board"));
  assert.equal(saved.builtAt, Date.parse(asOf));
  assert.deepEqual(saved.axes, [1]);
  // a body with no stamp and no builtAt is never saved (a copy without an age would read as now)
  const h2 = harness({ storage: memStorage(), replies: { "/x": { axes: [] } } });
  h2.feed.watch("/x", { everyMs: 60_000, copyKey: "x" });
  await flush();
  assert.equal(h2.storage.getItem("x"), null);
});

test("every watcher's saved-copy key gets the good read; a second key draws its own copy at once", async () => {
  const storage = memStorage();
  storage.setItem("b", JSON.stringify({ rows: ["copy-b"], builtAt: 1_800_000_000_000 - 1000 }));
  const h = harness({ storage, replies: { "/t": () => null } });
  h.feed.watch("/t", { everyMs: 60_000, copyKey: "b" });
  assert.deepEqual(h.feed.get("/t").data.rows, ["copy-b"], "drawn before any read");
  h.feed.watch("/t", { everyMs: 60_000, copyKey: "a" });
  await flush();
  const h2 = harness({ storage, replies: { "/t": { rows: ["live"], builtAt: 1_800_000_000_000 } } });
  h2.feed.watch("/t", { everyMs: 60_000, copyKey: "a" });
  h2.feed.watch("/t", { everyMs: 60_000, copyKey: "b" });
  await flush();
  assert.deepEqual(JSON.parse(storage.getItem("a")).rows, ["live"]);
  assert.deepEqual(JSON.parse(storage.getItem("b")).rows, ["live"]);
});

test("the shared sources: one key per board, checks that refuse empty or error replies", async () => {
  const src = await import("./feedSources.mjs");
  assert.equal(src.WIRE_COPY, "nx_wire_last_v1", "the Wire keeps the key its saved copies already use");
  assert.equal(src.TABLE_COPY, "nx_table_last_v1");
  assert.equal(src.tableOk({ rows: [] }), false, "an empty table is never drawn as the table");
  assert.equal(src.wireOk({ error: "x" }), false);
  assert.equal(src.boardOk({ axes: [] }), true);
  assert.equal(src.boardOk({ error: "scoreboard_unavailable" }), false);
  assert.equal(src.boardStamp({ asOf: "2026-12-11T00:53:54.874Z" }), Date.parse("2026-12-11T00:53:54.874Z"));
  assert.ok(Number.isNaN(src.boardStamp({})));
  assert.equal(src.statusUrl(null), null);
  assert.equal(src.statusUrl("0xAb"), `${src.API}/theses/status/0xAb`);
  assert.ok(src.PROOF_EVERY_MS >= 60_000);
});

test("chase: an old copy from the server is asked for again in seconds, twice at most; a fresh one is left alone", async () => {
  const T = 1_800_000_000_000, old = { x: 1, builtAt: T - 39 * 60_000 };
  let reply = old;
  const h = harness({ replies: { "/flow": () => reply, "/wire": old } });
  h.feed.watch("/wire", { everyMs: 60_000 });
  await flush();
  assert.equal(h.laters.length, 0, "opt-in only");

  h.feed.watch("/flow", { everyMs: 60_000, chase: true });
  await flush();
  assert.deepEqual(h.laters.map((l) => l.ms), [CHASE_MS[0]]);
  reply = { x: 2, builtAt: T };
  h.laters[0].fn();
  await flush();
  assert.equal(h.feed.get("/flow").data.x, 2, "the rebuilt map lands in seconds, not a minute later");
  assert.equal(h.laters.length, 1, "fresh: no more re-reads");

  reply = old; // a quiet spell again, and this time the rebuild never lands
  for (let i = 0; i < 6; i++) { h.fire(); await flush(); const l = h.laters.at(-1); if (l && !l.done) { l.done = true; l.fn(); await flush(); } }
  assert.equal(h.laters.length, 1 + CHASE_MS.length, "two tries, then the normal timer");

  reply = { x: 3, builtAt: T }; h.fire(); await flush();
  reply = old; h.fire(); await flush();
  h.state.hidden = true;
  const n = h.calls.length;
  h.laters.at(-1).fn();
  await flush();
  assert.equal(h.calls.length, n, "a hidden tab still fetches nothing");
});
