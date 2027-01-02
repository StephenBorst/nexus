// /agents/live has one poller per page (2027-01-02): LiveAlerts watches LIVE_URL through the page's feed, every 30 s like the server's own copy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createLabFeed } from "./labFeed.mjs";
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

test("LiveAlerts reads it there and nowhere else", () => {
  const src = readFileSync(new URL("../components/LiveAlerts.tsx", import.meta.url), "utf8");
  assert.match(src, /useFeed<.+>\(LIVE_URL, \{ everyMs: LIVE_EVERY_MS, valid: liveOk \}\)/);
  assert.doesNotMatch(src, /\/agents\/live`/);
  assert.match(src, /if \(seen\.current === null\) \{ seen\.current = new Set\(keys\); return; \}/, "the first list is the baseline, never an alert");
});
