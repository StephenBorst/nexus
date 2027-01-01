// The 12h unread-market alert on the real registry and fake KV, through the owner's hourly job. No network.
// Run: node --test workers/nexus-lab-api/unreadMarkets.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { findUnreadMarkets, runningStrategies } from "./unreadMarkets.mjs";
import { runOpsDigest } from "./opsDigest.mjs";
import { DIGEST_STATE_KEY, digestText } from "../../app/lib/opsDigest.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { watchedMarkets } from "../../app/lib/unreadMarkets.mjs";

const H = 3600_000, NOW = Date.parse("2026-12-24T10:49:00Z"), GONE = Date.parse("2026-12-23T08:00:00Z"), WLD = "PERP_WLD_USDC";
const S = runningStrategies(), MARKETS = watchedMarkets(S);
const withXs = runningStrategies(REGISTERED_READS.map((r) => (r.axis === "xs_regime_momo" ? { ...r, status: "running" } : r)));
function kv(init = {}, broken = "") {
  const m = new Map(Object.entries(init));
  return { m, get: async (k) => { if (broken && k.includes(broken)) throw new Error("kv down"); return m.get(k) ?? null; }, put: async (k, v) => { m.set(k, v); }, list: async () => ({ keys: [] }) };
}
const series = (now, dead = {}) => Object.fromEntries(MARKETS.flatMap((s) => {
  const t = dead[s] ?? now - H;
  return [[`oi:hist:${s}`, JSON.stringify([{ t: t - H }, { t }])], [`candle:hist:${s}`, JSON.stringify([{ t: t - H }])]];
}));
const yes = async () => true, no = async () => false;

test("what is watched: every running strategy's markets, and none of a stopped one's", () => {
  const running = REGISTERED_READS.filter((r) => r.status === "running").map((r) => r.axis);
  assert.deepEqual(S.map((s) => s.name), [...running, "coin_flip", "family_agreement"]);
  assert.ok(!S.some((s) => s.name === "xs_regime_momo"));
  assert.deepEqual(S.find((s) => s.name === "quiet_reclaim").markets, ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"]);
  assert.equal(MARKETS.length, 11);
});

test("WLD's delisting: it would have named xs_regime_momo as stuck; with it stopped, nothing is", async () => {
  const env = { NEXUS_AGENT: kv(series(NOW, { [WLD]: GONE })) };
  const before = await findUnreadMarkets(env, { now: NOW, strategies: withXs, delisted: yes });
  assert.deepEqual(before.rows.map((r) => [r.market, r.stuck, r.delisted]), [[WLD, ["xs_regime_momo"], true]]);
  const now = await findUnreadMarkets(env, { now: NOW, delisted: yes });
  assert.deepEqual(now.rows.map((r) => [r.market, r.stuck, r.lastReadAt]), [[WLD, [], GONE]]);
  assert.ok(now.rows[0].skip.includes("relative_reversal") && !now.rows[0].skip.includes("quiet_reclaim"));
  assert.equal(now.rows[0].skip.length, S.length - 7, "everyone but quiet_reclaim, the three quiet_runner_* and the three slow_trend_* lists it");
});

test("Orderly is asked only about a market past the limit; a failed record is 'couldn't check', never unread or fine", async () => {
  const asked = [], ask = async (m) => { asked.push(m); return false; };
  assert.deepEqual((await findUnreadMarkets({ NEXUS_AGENT: kv(series(NOW)) }, { now: NOW, delisted: ask })).rows, []);
  assert.deepEqual(asked, []);
  const r = await findUnreadMarkets({ NEXUS_AGENT: kv(series(NOW, { [WLD]: GONE }), "oi:hist:PERP_WLD") }, { now: NOW, delisted: ask });
  assert.deepEqual([r.rows, r.failed, asked], [[], [WLD], []]);
});

// ── through the owner's job: what reaches Telegram ──
const KEY = "axisbt:test";
const board = JSON.stringify({ asOf: "2026-12-24T09:53:00Z", pipeline: { reads: REGISTERED_READS.map((r) => ({ axis: r.axis, status: r.status, live: false })) } });
const lastRun = { at: 1, statuses: Object.fromEntries(REGISTERED_READS.map((r) => [r.axis, r.status === "stopped" ? "Stopped" : "Running"])), parity: {}, pending: [] };
const setup = (dead, prev = lastRun) => ({
  TELEGRAM_TOKEN: "t", OPS_TELEGRAM_CHAT_ID: "42",
  LAB_STORE: kv({ [KEY]: board, ...(prev ? { [DIGEST_STATE_KEY]: JSON.stringify(prev) } : {}) }), NEXUS_AGENT: kv(series(NOW, dead)),
});
async function runAt(e, at, { ok = true, delisted = yes } = {}) {
  const sent = [];
  const fetchImpl = async (_u, init) => { sent.push(JSON.parse(init.body).text); return new Response(JSON.stringify({ ok })); };
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => at, fetchImpl, eventsFor: async () => [], revenue: async () => ({ groups: [] }), unreadFor: (env, o) => findUnreadMarkets(env, { ...o, delisted }) });
  return sent;
}

test("the first run after this ships says WLD once, then stays quiet; back on the tape = said once", async () => {
  const e = setup({ [WLD]: GONE });
  const sent = await runAt(e, NOW);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /heads up<\/b>\n· WLD: Orderly has delisted it, not read since 2026-12-23 08:00 UTC \(26h\)\. \d+ running strategies skip it and trade their other markets\.$/);
  assert.deepEqual(await runAt(e, NOW + H / 2), []);
  for (const [k, v] of Object.entries(series(NOW))) e.NEXUS_AGENT.m.set(k, v);
  assert.match((await runAt(e, NOW + H / 2)).join(), /WLD is being read again/);
  assert.deepEqual(await runAt(e, NOW + H / 2), []);
});

test("a message Telegram didn't take is sent again next run", async () => {
  const e = setup({ [WLD]: GONE });
  await runAt(e, NOW, { ok: false });
  assert.match((await runAt(e, NOW + H / 2)).join(), /WLD: Orderly has delisted it/);
});

test("a market that only stopped being recorded isn't called delisted", async () => {
  const sent = await runAt(setup({ PERP_SOL_USDC: NOW - 13 * H }), NOW, { delisted: no });
  assert.match(sent.join(), /SOL: not read since .*Not confirmed as delisted/);
});

test("the daily digest: stuck = 'Needs you'; skipped = one line under Strategies; a failed check says so", async () => {
  const base = { asOf: NOW, statuses: {}, counts: { running: 34, stopped: 1, live: 0 }, paper: [], pending: [], receivers: null };
  const env = { NEXUS_AGENT: kv(series(NOW, { [WLD]: GONE })) };
  const stuck = digestText({ ...base, unread: await findUnreadMarkets(env, { now: NOW, strategies: withXs, delisted: yes }) });
  assert.match(stuck, /<b>Needs you<\/b>\n· WLD: .*Can't trade at all without it: xs_regime_momo/);
  assert.doesNotMatch(stuck, /Nothing waiting on you/);
  const skipped = digestText({ ...base, unread: await findUnreadMarkets(env, { now: NOW, delisted: yes }) });
  assert.match(skipped, /Nothing waiting on you\.[\s\S]*34 running · 0 live · 1 stopped\nWLD: Orderly has delisted it/);
  assert.match(digestText({ ...base, unread: null }), /markets couldn't be checked right now/);
  assert.match(digestText({ ...base, unread: { rows: [], failed: [WLD], watched: MARKETS } }), /Couldn't check: PERP_WLD_USDC\./);
});
