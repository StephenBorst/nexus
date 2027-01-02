// /agents/live has one poller per page (2027-01-02): LiveAlerts watches LIVE_URL through the page's feed, every 30 s like the server's own copy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLabFeed } from "./labFeed.mjs";
import { pollWhileVisible } from "./visiblePoll.mjs";
import { NOTIF_KEY, notificationsOn } from "./liveNotify.mjs";
import { LIVE_EVERY_MS, LIVE_URL, liveOk } from "./feedSources.mjs";

test("two readers of the live positions cost one request every 30 s, none in a hidden tab, and a failed read keeps the last positions", async () => {
  const calls = [], timers = [];
  let hidden = false, body = { count: 1, positions: [{ wallet: "0x1" }] };
  const feed = createLabFeed({
    fetchImpl: async (u) => { calls.push(u); return { ok: true, status: 200, json: async () => body }; },
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {}, isHidden: () => hidden, storage: null,
  });
  const flush = () => new Promise((r) => setImmediate(r));
  const opts = { everyMs: LIVE_EVERY_MS, valid: liveOk };
  feed.watch(LIVE_URL, opts); feed.watch(LIVE_URL, opts);
  await flush();
  assert.deepEqual(calls, ["https://og.nexustradinglabs.com/agents/live"]);
  assert.deepEqual(timers.map((t) => t.ms), [30_000]);
  body = { error: "kv down" };
  timers[0].fn(); await flush();
  assert.equal(calls.length, 2);
  assert.equal(feed.get(LIVE_URL).data.positions.length, 1, "an unread reply never becomes an empty list");
  hidden = true;
  timers[0].fn(); await flush();
  assert.equal(calls.length, 2);
});

const browser = (stored, permission) => ({ localStorage: { getItem: (k) => (k === NOTIF_KEY ? stored : null) }, Notification: { permission } });

test("a hidden tab keeps reading only when notifications are turned on AND the browser grants them", async () => {
  for (const [stored, permission, reads] of [
    ["on", "granted", true],
    ["on", "denied", false], ["on", "default", false],       // turned on here, then taken back in the browser
    [null, "granted", false], ["off", "granted", false],     // the browser allows them, this person never asked for them
    [null, "default", false],
  ]) {
    const win = browser(stored, permission), what = `${stored} + ${permission}`;
    assert.equal(notificationsOn(win), reads, what);

    // the shared 30 s feed: new positions
    const calls = [], timers = [];
    const feed = createLabFeed({
      fetchImpl: async (u) => { calls.push(u); return { ok: true, status: 200, json: async () => ({ positions: [] }) }; },
      setTimer: (fn) => timers.push(fn), clearTimer: () => {}, isHidden: () => true, storage: null,
    });
    feed.watch(LIVE_URL, { everyMs: LIVE_EVERY_MS, valid: liveOk, whileHidden: () => notificationsOn(win) });
    feed.watch("/other", { everyMs: 30_000 });
    const flush = () => new Promise((r) => setImmediate(r));
    await flush(); timers.forEach((t) => t()); await flush();
    assert.deepEqual(calls, reads ? [LIVE_URL, LIVE_URL] : [], `${what}: and no other board comes along`);

    // the calls check: a new call from someone you follow
    let polls = 0, tick;
    pollWhileVisible(() => { polls++; }, 20_000, { doc: { hidden: true }, setTimer: (fn) => { tick = fn; }, clearTimer: () => {}, whileHidden: () => notificationsOn(win) });
    tick();
    assert.equal(polls, reads ? 1 : 0, what);
  }
});

test("taking the permission back stops a hidden tab on its next tick; no notifications or no storage = off", async () => {
  const win = browser("on", "granted");
  let polls = 0, tick;
  pollWhileVisible(() => { polls++; }, 20_000, { doc: { hidden: true }, setTimer: (fn) => { tick = fn; }, clearTimer: () => {}, whileHidden: () => notificationsOn(win) });
  tick(); win.Notification.permission = "denied"; tick();
  assert.equal(polls, 1);
  assert.equal(notificationsOn({ localStorage: { getItem: () => "on" } }), false);
  assert.equal(notificationsOn({ Notification: { permission: "granted" }, get localStorage() { throw new Error("blocked"); } }), false);
});

test("LiveAlerts reads it there and nowhere else", () => {
  const src = readFileSync(new URL("../components/LiveAlerts.tsx", import.meta.url), "utf8");
  assert.match(src, /useFeed<.+>\(LIVE_URL, \{ everyMs: LIVE_EVERY_MS, valid: liveOk, whileHidden: notificationsOn \}\)/);
  assert.match(src, /pollWhileVisible\(poll, 20000, \{ whileHidden: notificationsOn \}\)/);
  assert.match(src, /if \(notificationsOn\(\)\) \{\s*try \{\s*new Notification\(/, "the same rule sends it");
  assert.doesNotMatch(src, /\/agents\/live`/);
  assert.match(src, /if \(seen\.current === null\) \{ seen\.current = new Set\(keys\); return; \}/, "the first list is the baseline, never an alert");
});
