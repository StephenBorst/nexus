import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOOKS, START_KEY } from "../nexus-carry-engine/carryBooks.mjs";
import { BEAT_PREFIX, JOBS } from "../nexus-lab-api/jobBeats.mjs";
import { APP_URL, BEATS, CARRY_START_KEY, HOUR, MIN, MONITOR_BEAT_KEY, healthyText, report, runChecks } from "./monitor.mjs";

const T = Date.UTC(2026, 11, 24, 4, 20);
const kv = (o = {}) => { const m = new Map(Object.entries(o)); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } }; };
const down = { get: async () => { throw new Error("KV down"); }, put: async () => { throw new Error("KV down"); }, delete: async () => {} };
const beats = (over = {}) => ({ "ops:brain:heartbeat": String(T - 3 * MIN), "ops:exec:heartbeat": String(T - MIN), "ops:exec:paper:heartbeat": String(T - MIN), "ops:exec:paper:own:heartbeat": String(T - MIN), "ops:labapi:beat:m1": String(T - 4 * MIN), "ops:labapi:beat:digest": String(T - 31 * MIN), ...over });
const carry = (over = {}) => kv({ "carry:state": JSON.stringify({ lastTickTs: T - 20 * MIN }), "carry:state:low-turnover": JSON.stringify({ lastTickTs: T - 20 * MIN }), ...over });
const web = (over = {}) => async (url) => { const r = over[url] ?? (url === APP_URL ? [200, '<div id="root"></div>'] : [200, '{"checks":[]}']); if (r instanceof Error) throw r; return new Response(r[1], { status: r[0] }); };
const run = (env, o = {}) => runChecks(env, { now: T, fetchImpl: web(), wait: async () => {}, ...o });
const state = (checks) => Object.fromEntries(checks.map((c) => [c.id, c.state]));
const box = (ok = true) => { const out = []; return { out, send: async (t) => { if (ok) out.push(t); return ok; } }; };

test("all well: every check is ok, and the live carry executor is off until it really runs", async () => {
  assert.deepEqual(state(await run({ NEXUS_AGENT: kv(beats()), CARRY: carry() })), { brain: "ok", exec: "ok", paper: "ok", paper_schedule: "ok", labapi: "ok", digest: "ok", carry: "ok", carry_low: "ok", carry_live: "off", api: "ok", app: "ok" });
});

test("a late heartbeat is an alert; a missing or unreadable one is unread, never healthy", async () => {
  const late = await run({ NEXUS_AGENT: kv(beats({ "ops:exec:heartbeat": String(T - 12 * MIN) })), CARRY: carry() });
  assert.equal(state(late).exec, "bad"); assert.match(late.find((c) => c.id === "exec").msg, /<b>12 min<\/b>/);
  const blind = await run({ NEXUS_AGENT: down, CARRY: kv() });
  assert.deepEqual(["brain", "exec", "labapi", "carry"].map((id) => state(blind)[id]), ["unread", "unread", "unread", "unread"]);
  const s = healthyText(blind);
  assert.match(s, /not everything could be read/); assert.doesNotMatch(s, /every check passed/);
});

test("the owner alerts dying: nobody else can say it, so the monitor does, after 150 minutes, and says when they are back", async () => {
  const at = async (ago) => { const c = await run({ NEXUS_AGENT: kv(beats({ "ops:labapi:beat:digest": ago == null ? "" : String(T - ago * MIN) })), CARRY: carry() }); return c.find((x) => x.id === "digest"); };
  assert.equal((await at(120)).state, "ok", "one missed hourly run is forgiven");
  assert.equal((await at(150)).state, "ok");
  const dead = await at(151);
  assert.equal(dead.state, "bad");
  assert.match(dead.msg, /Owner alerts stopped: their last full run was <b>151 min<\/b> ago/);
  assert.equal((await at(null)).state, "unread", "never stamped (the first hour after this ships) is not an outage");
  const env = { NEXUS_AGENT: kv({ "ops:alert:heartbeat": String(T) }) }, b = box();
  await report(env, [dead], { now: T, send: b.send }); await report(env, [await at(1)], { now: T + 20 * MIN, send: b.send });
  assert.deepEqual([b.out.length, /owner alerts is back to normal/.test(b.out[1])], [2, true]);
  const job = JOBS.find((j) => j.id === "digest"), beat = BEATS.find((x) => x.id === "digest");
  assert.deepEqual([beat.key, beat.maxMin, job.alert], [`${BEAT_PREFIX}digest`, job.maxMin, undefined], "same stamp, same limit; the job never claims it can alert about itself");
});

test("each carry book is its own alert: stopped, broken, or never started", async () => {
  const at = async (over) => { const c = await run({ NEXUS_AGENT: kv(beats()), CARRY: carry(over) }); return { s: state(c), low: c.find((x) => x.id === "carry_low").msg }; };
  const late = await at({ "carry:state:low-turnover": JSON.stringify({ lastTickTs: T - 91 * MIN }) });
  assert.deepEqual([late.s.carry, late.s.carry_low], ["ok", "bad"]);
  assert.match(late.low, /Carry book stopped updating: no hourly tick of the low-turnover carry record in <b>91 min<\/b>/);
  assert.deepEqual([(await at({ "carry:state": JSON.stringify({ lastTickTs: T - 91 * MIN }) })).s].map((s) => [s.carry, s.carry_low]), [["bad", "ok"]]);
  const start = (ago) => ({ [CARRY_START_KEY]: JSON.stringify({ t: T - ago * MIN }) });
  for (const broken of ["", "{not json", "{}"]) {
    assert.equal((await at({ "carry:state:low-turnover": broken, ...start(200) })).s.carry_low, "bad", `"${broken}" long after the start`);
    assert.equal((await at({ "carry:state:low-turnover": broken, ...start(30) })).s.carry_low, "ok", "its first tick may still come");
    assert.equal((await at({ "carry:state:low-turnover": broken })).s.carry_low, "unread", "no start on record: nothing is claimed");
  }
  assert.equal(CARRY_START_KEY, START_KEY, "the key the engine writes");
  assert.deepEqual(BEATS.filter((b) => b.store === "CARRY").map((b) => b.key), BOOKS.map((b) => b.key), "every book is watched");
});

test("the daily line never claims anchoring or gas while anchoring is off", async () => {
  const checks = await run({ NEXUS_AGENT: kv(beats()), CARRY: carry() }, { extra: [{ id: "anchor", label: "on-chain anchoring", run: async () => ({ id: "anchor", label: "on-chain anchoring", state: "off" }) }] });
  assert.match(healthyText(checks), /every check passed[\s\S]*Off on purpose: .*on-chain anchoring/);
  assert.doesNotMatch(readFileSync(new URL("./index.js", import.meta.url), "utf8") + healthyText(checks), /Anchoring live|gas OK/);
});

test("the web checks: two tries before an alert; a 503 from /health still means the API answered", async () => {
  const env = { NEXUS_AGENT: kv(beats()), CARRY: carry() };
  let n = 0;
  assert.equal(state(await run(env, { fetchImpl: async (u) => { if (u === APP_URL && n++ === 0) throw new Error("reset"); return web()(u); } })).app, "ok");
  assert.equal(state(await run(env, { fetchImpl: web({ [APP_URL]: [200, "<h1>challenge</h1>"] }) })).app, "bad", "a 200 that isn't our page");
  const API = "https://og.nexustradinglabs.com/health";
  assert.equal(state(await run(env, { fetchImpl: web({ [API]: [503, '{"ok":false,"checks":[]}'] }) })).api, "ok");
  assert.equal(state(await run(env, { fetchImpl: web({ [API]: [500, "error code: 1102"] }) })).api, "bad");
});

test("live carry: the kill switch and rejected orders alert only while it runs, and an error can't inject markup", async () => {
  const live = (o, more = {}) => run({ NEXUS_AGENT: kv(beats()), CARRY: carry({ "carry:live:state": JSON.stringify({ ts: T - 5 * MIN, ...o }), ...more }) }).then((c) => c.find((x) => x.id === "carry_live"));
  assert.equal((await live({ results: [] })).state, "ok");
  assert.equal((await live({ results: [] }, { "carry:kill": "1" })).state, "bad");
  assert.match((await live({ results: [{ error: "<b>x" }] })).msg, /&lt;b&gt;x/);
  assert.equal((await live({ ts: T - 48 * HOUR }, { "carry:kill": "1" })).state, "off");
});

test("alerts: once, then every 3 hours; a refused send is tried again; back to normal is said once", async () => {
  const env = { NEXUS_AGENT: kv() }, bad = [{ id: "exec", label: "order worker", state: "bad", msg: "down" }], ok = [{ id: "exec", label: "order worker", state: "ok" }];
  const no = box(false); await report(env, bad, { now: T, send: no.send });
  assert.equal(env.NEXUS_AGENT.m.size, 0, "a refused send leaves no stamp");
  const b = box();
  for (const at of [T, T + 10 * MIN, T + 170 * MIN, T + 181 * MIN]) await report(env, bad, { now: at, send: b.send });
  assert.equal(b.out.length, 2);
  await report(env, [{ ...ok[0], state: "unread" }], { now: T + 190 * MIN, send: b.send });
  await report(env, ok, { now: T + 200 * MIN, send: b.send }); await report(env, ok, { now: T + 210 * MIN, send: b.send });
  assert.equal(b.out.filter((t) => /order worker is back to normal/.test(t)).length, 1);
});

test("a stamp from an old incident is cleared quietly; an unreadable store can't alert every 10 minutes", async () => {
  const env = { NEXUS_AGENT: kv({ "ops:alert:brain": String(T - 60 * 24 * HOUR), "ops:alert:heartbeat": String(T - HOUR) }) }, b = box();
  await report(env, [{ id: "brain", label: "brain", state: "ok" }], { now: T, send: b.send });
  assert.deepEqual([b.out, env.NEXUS_AGENT.m.has("ops:alert:brain")], [[], false]);
  const c = box(), bad = [{ id: "app", label: "app page", state: "bad", msg: "x" }];
  for (let m = 0; m < 60; m += 10) await report({ NEXUS_AGENT: down }, bad, { now: Date.UTC(2026, 11, 24, 5, m), send: c.send });
  assert.equal(c.out.length, 1);
});

test("wiring: the 10-minute cron watches, the hourly one anchors, and the monitor stamps the beat /health reads", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8"), toml = readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /crons = \["0 \* \* \* \*", "\*\/10 \* \* \* \*"\]/);
  assert.match(src, /const ANCHOR_CRON = "0 \* \* \* \*";/);
  assert.match(src, /if \(event\.cron === ANCHOR_CRON\) \{[\s\S]{0,140}runAnchor\(env\)[\s\S]{0,90}return;/);
  assert.ok(readFileSync(new URL("../nexus-lab-api/routes-health.mjs", import.meta.url), "utf8").includes(`key: "${MONITOR_BEAT_KEY}"`));
  assert.doesNotMatch(src, /CARRY\.(put|delete)/, "the carry store is read only here");
});
