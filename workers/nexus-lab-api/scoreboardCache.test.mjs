// The scoreboard is built by its crons only; a request reads the stored copy and can never start a rebuild.
// Run: node --test workers/nexus-lab-api/scoreboardCache.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rebuildScoreboard, serveScoreboard, catchupDue, lastGoodKey, ANY_LAST_GOOD_KEY, SCOREBOARD_TTL_S, SCOREBOARD_LASTGOOD_TTL_S, SCOREBOARD_REBUILD_MINUTE, SCOREBOARD_CRON, SCOREBOARD_CATCHUP_MINUTE, SCOREBOARD_CATCHUP_CRON, SCOREBOARD_CATCHUP_AFTER_MS } from "./scoreboardCache.mjs";

function fakeKv() {
  const m = new Map(), ttl = new Map();
  return {
    m, ttl,
    async get(k) { return m.has(k) ? m.get(k) : null; },
    async put(k, v, o) { m.set(k, v); ttl.set(k, o?.expirationTtl); },
    expire(k) { m.delete(k); },
  };
}
const KEY = "axisbt:v26:min20";
const NOW = Date.parse("2026-12-24T06:00:00Z");
const ago = (min) => new Date(NOW - min * 60_000).toISOString();

test("a stored copy is served as is, however old: serving takes no builder and writes nothing", async () => {
  const kv = fakeKv();
  await kv.put(KEY, JSON.stringify({ asOf: ago(119), axes: [1] }));
  kv.put = async () => assert.fail("a request writes nothing");
  assert.deepEqual(await serveScoreboard(kv, KEY, { now: NOW }), { asOf: ago(119), axes: [1] });
});

test("a build stores the served copy and both last-good copies; a failed build overwrites nothing", async () => {
  const kv = fakeKv();
  const body = JSON.stringify({ asOf: "b" });
  assert.deepEqual(await rebuildScoreboard(kv, KEY, async () => ({ asOf: "b" })), { asOf: "b" });
  for (const k of [KEY, lastGoodKey(KEY), ANY_LAST_GOOD_KEY]) assert.equal(kv.m.get(k), body);
  assert.deepEqual([KEY, lastGoodKey(KEY), ANY_LAST_GOOD_KEY].map((k) => kv.ttl.get(k)), [SCOREBOARD_TTL_S, SCOREBOARD_LASTGOOD_TTL_S, SCOREBOARD_LASTGOOD_TTL_S]);
  await assert.rejects(rebuildScoreboard(kv, KEY, async () => { throw new Error("boom"); }), /boom/);
  assert.equal(kv.m.get(KEY), body);
});

test("the served copy gone = the last good one, marked stale with its age", async () => {
  const kv = fakeKv();
  await rebuildScoreboard(kv, KEY, async () => ({ asOf: ago(180), axes: [1] }));
  kv.expire(KEY);
  const out = await serveScoreboard(kv, KEY, { now: NOW });
  assert.deepEqual(out.axes, [1]);
  assert.equal(out.stale, true);
  assert.equal(out.staleReason, "waiting for the next scheduled build: this copy was built 180 min ago");
  assert.equal(kv.m.get(KEY), undefined);
});

test("a deploy that bumps the key: the previous version's board, marked stale, until the first build under the new key", async () => {
  const kv = fakeKv(), NEXT = "axisbt:v27:min20";
  await rebuildScoreboard(kv, KEY, async () => ({ asOf: ago(10), axes: [1] }));
  const out = await serveScoreboard(kv, NEXT, { now: NOW });
  assert.equal(out.stale, true);
  assert.deepEqual(out.axes, [1]);
  assert.equal(await catchupDue(kv, NEXT, NOW), true, "and the catch-up run builds it");
  await rebuildScoreboard(kv, NEXT, async () => ({ asOf: ago(0), axes: [2] }));
  assert.deepEqual(await serveScoreboard(kv, NEXT, { now: NOW }), { asOf: ago(0), axes: [2] });
});

test("nothing stored, or nothing readable, fails loudly: never an empty board, never a build", async () => {
  await assert.rejects(serveScoreboard(fakeKv(), KEY), /no stored scoreboard could be read; it is built on a schedule, at :33 or :53/);
  await assert.rejects(serveScoreboard({ get: async () => { throw new Error("kv down"); } }, KEY), /no stored scoreboard/);
});

test("the catch-up builds only when the hourly run was missed", async () => {
  const kv = fakeKv();
  assert.equal(await catchupDue(kv, KEY, NOW), true, "no copy");
  await kv.put(KEY, JSON.stringify({ asOf: ago(40) }));
  assert.equal(await catchupDue(kv, KEY, NOW), false, "the :53 run landed");
  await kv.put(KEY, JSON.stringify({ asOf: ago(100) }));
  assert.equal(await catchupDue(kv, KEY, NOW), true, "the :53 run was missed");
  await kv.put(KEY, JSON.stringify({}));
  assert.equal(await catchupDue(kv, KEY, NOW), true, "a copy with no date");
  const gap = (SCOREBOARD_CATCHUP_MINUTE - SCOREBOARD_REBUILD_MINUTE + 60) * 60_000;
  assert.ok(SCOREBOARD_CATCHUP_AFTER_MS > gap && SCOREBOARD_CATCHUP_AFTER_MS < gap + 3600_000);
  assert.ok(SCOREBOARD_TTL_S * 1000 > 3600_000 + gap, "the served copy outlives one missed hourly build, up to the catch-up");
});

test("lab-api wires it: only the two scoreboard crons build, and no request can", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  const crons = JSON.parse(readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8").match(/^crons = (\[.*\])$/m)[1]);
  assert.deepEqual([SCOREBOARD_CRON, SCOREBOARD_CATCHUP_CRON], ["53 * * * *", "33 * * * *"]);
  assert.ok(crons.includes(SCOREBOARD_CRON) && crons.includes(SCOREBOARD_CATCHUP_CRON), "both triggers are deployed");
  // Cloudflare's 15 min of CPU is for a trigger that runs hourly at most: the rebuild sits on those two only.
  const at = src.indexOf("async scheduled(event, env, ctx)"), end = src.indexOf("async fetch(request, env, ctx)");
  const cron = src.slice(at, end);
  const own = cron.indexOf("if (event.cron === SCOREBOARD_CRON || event.cron === SCOREBOARD_CATCHUP_CRON) {"), minuteCron = cron.indexOf('if (event.cron === "* * * * *") {');
  assert.ok(own > 0 && own < minuteCron);
  assert.match(cron.slice(own, minuteCron), /SCOREBOARD_CATCHUP_CRON && !\(await catchupDue\(env\.LAB_STORE, axisbtCacheKey\(20\)\)\)\) return;[\s\S]*rebuildScoreboard\(env\.LAB_STORE, axisbtCacheKey\(20\), \(\) => buildAxisScorecard\(env, 20, timing\)\)[\s\S]*stampJob\(env, "scoreboard"\)[\s\S]*\n {6}return;\n {4}\}/);
  assert.equal(src.split("buildAxisScorecard(").length - 1, 2, "its definition and that one cron call: nothing under fetch");
  assert.equal(src.split("rebuildScoreboard(").length - 1, 1);
  assert.match(src.slice(end), /serveScoreboard\(env\.LAB_STORE, CACHE\)/);
  assert.match(src.slice(end), /const CACHE = axisbtCacheKey\(20\);/, "one board: a request can't name another (?min= used to start a full build per value)");
  for (const m of [SCOREBOARD_REBUILD_MINUTE, SCOREBOARD_CATCHUP_MINUTE]) assert.ok(![17, 41, 47].includes(m) && m % 5 !== 0,
    "its own minute: not the hourly jobs, the tape, the judge or a push-alert minute");
});
