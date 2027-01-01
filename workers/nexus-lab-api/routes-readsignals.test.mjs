// GET /signals/read/:axis (routes-readsignals.mjs): nothing is on the sold list (borst 2027-01-01), so every read is 404. The
// gate for a listed one is tested on a made-up list: no signals at all until the registry says the read is live, re-checked
// each request. Run: node --test workers/nexus-lab-api/routes-readsignals.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { handleReadSignals, SOLD_CACHE_KEY } from "./routes-readsignals.mjs";

const KEY = "axisbt:test";
const T = Date.UTC(2026, 11, 30, 5, 10);
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return { m, async get(k) { return m.has(k) ? m.get(k) : null; }, async put(k, v) { m.set(k, v); } };
}
const BOARD = { asOf: "2026-12-30T04:53:00Z", pipeline: { reads: [{ axis: "btc_lead_lag", live: true, numbers: { events: 150, meanR: 0.45, beatsRandomPct: 96.8 } }] } };
const LIVE = { live: (axis) => axis === "btc_lead_lag" };
const req = () => new Request("https://og.test/signals/read/btc_lead_lag");
const call = (env, o = {}) => handleReadSignals(["signals", "read", "btc_lead_lag"], req(), env, { scorecardKey: KEY, now: () => T, sold: ["btc_lead_lag"], ...o });

test("today: btc_lead_lag is off the list: 404 not_sold, no signals, live switch and a cached copy or not", async () => {
  const env = { LAB_STORE: kv({ [KEY]: BOARD, [SOLD_CACHE_KEY("btc_lead_lag")]: { at: new Date(T).toISOString(), signals: [{ symbol: "ETH", side: "LONG" }] } }), NEXUS_AGENT: kv({}) };
  const res = await call(env, { ...LIVE, sold: undefined, read: async () => { throw new Error("must not run"); } });
  const b = await res.json();
  assert.deepEqual([res.status, b.error, "signals" in b], [404, "not_sold", false]);
});

test("listed, not switched live: 403 not_live, no signals, the read is never run, whatever the board or old verdicts say", async () => {
  let ran = 0;
  const env = { LAB_STORE: kv({ [KEY]: BOARD, "pjudge:btc_lead_lag": { verdict: "PASS", randomCheck: { verdict: "BEAT", pctBeaten: 99 } } }), NEXUS_AGENT: kv({}) };
  const res = await call(env, { read: async () => { ran++; return []; } });
  assert.equal(res.status, 403);
  const b = await res.json();
  assert.deepEqual([b.live, b.error, "signals" in b, "cleared" in b], [false, "not_live", false, false]);
  assert.equal(ran, 0);
});

test("switched live: 200 with the record and the brain's rows, cached 5 min; `cleared` stays for the deployed handler", async () => {
  let ran = 0;
  const env = { LAB_STORE: kv({ [KEY]: BOARD }), NEXUS_AGENT: kv({}) };
  const read = async () => { ran++; return [{ symbol: "ETH", side: "LONG", event_at: "2026-12-30T05:00:00.000Z", reason: "x" }]; };
  const b = await (await call(env, { read, ...LIVE })).json();
  assert.deepEqual([b.ok, b.live, b.cleared, b.grade.live, b.grade.cleared, b.signals[0].side], [true, true, true, true, true, "LONG"]);
  await call(env, { read, ...LIVE });
  assert.equal(ran, 1, "second call within 5 min serves the cache");
  assert.ok(env.LAB_STORE.m.has(SOLD_CACHE_KEY("btc_lead_lag")));
});

test("a cached copy is never served once the switch is off", async () => {
  const env = { LAB_STORE: kv({ [KEY]: BOARD, [SOLD_CACHE_KEY("btc_lead_lag")]: { at: new Date(T).toISOString(), signals: [{ symbol: "ETH", side: "LONG" }] } }), NEXUS_AGENT: kv({}) };
  assert.equal((await call(env, LIVE)).status, 200);
  const off = await call(env);
  assert.equal(off.status, 403); assert.ok(!("signals" in (await off.json())));
});

test("unread board or unbound store: 503, nothing sold, live or not", async () => {
  assert.equal((await call({ LAB_STORE: kv({}), NEXUS_AGENT: kv({}) }, LIVE)).status, 503);
  assert.equal((await call({ LAB_STORE: null, NEXUS_AGENT: kv({}) }, LIVE)).status, 503);
});

test("the last-good board copy is read when the live key is gone; other routes pass through", async () => {
  const env = { LAB_STORE: kv({ [`${KEY}:lastgood`]: BOARD }), NEXUS_AGENT: kv({}) };
  assert.equal((await call(env, { read: async () => [], ...LIVE })).status, 200);
  assert.equal(await handleReadSignals(["signals", "basis"], req(), env, { scorecardKey: KEY }), null);
});
