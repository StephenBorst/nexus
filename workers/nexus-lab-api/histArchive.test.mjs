// The retention fix (borst 2026-12-22): a "since registration" record never changes because the 2,200-row window rolled.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runHistArchive, historyReader, mergeRows, chunkOf, chunkKey, MANIFEST_KEY, ARCHIVE_KEYS, ARCHIVE_COINS, ARCHIVE_EVERY_MS } from "./histArchive.mjs";
import { nextLedger, checkHistory, historyItems, slowBuildItems, ledgerRows, LEDGER_KEY, SETTLED_MS } from "./historyLedger.mjs";
import { runScorecard } from "./axisbt.mjs";
import { fingerprintTapes3 } from "./readFingerprint.mjs";
import { READ_SERIES, registeredReadLive } from "./registeredReadLive.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";

const H = 3600_000, DAY = 24 * H, CAP = 2200;
const lock = (_k, fn) => fn();
function kv(init = {}) {
  const m = new Map(Object.entries(init)); let failOn = null;
  return { m, failOn: (re) => { failOn = re; }, get: async (k) => { if (failOn?.test(k)) throw new Error("kv down"); return m.get(k) ?? null; }, put: async (k, v) => { if (failOn?.test(k)) throw new Error("kv down"); m.set(k, v); } };
}
const KEY = "oi:hist:PERP_BTC_USDC";
const T0 = Date.UTC(2026, 8, 13);
const row = (i) => ({ t: T0 + i * H, price: 100 + i, oi: 1000 + i, funding: 0 });
const seq = (a, b) => Array.from({ length: b - a }, (_, i) => row(a + i));

test("rows that roll off the window are still read, across quarters, exactly as recorded", async () => {
  const NEXUS_AGENT = kv(); const env = { NEXUS_AGENT };
  let hot = [];
  for (let i = 0; i < 3000; i++) {
    hot.push(row(i)); if (hot.length > CAP) hot.splice(0, hot.length - CAP);
    if (i % 6 === 5) { NEXUS_AGENT.m.set(KEY, JSON.stringify(hot)); if (i > 2100 || i % 600 === 5) await runHistArchive(env, { now: T0 + i * H, lock, keys: [KEY] }); }
  }
  NEXUS_AGENT.m.set(KEY, JSON.stringify(hot));
  assert.equal(JSON.parse(NEXUS_AGENT.m.get(KEY)).length, CAP, "the window itself is untouched");
  assert.deepEqual(await historyReader(NEXUS_AGENT)(KEY), seq(0, 3000));
  assert.deepEqual(Object.keys(JSON.parse(NEXUS_AGENT.m.get(MANIFEST_KEY)).series[KEY].chunks), ["2026Q3", "2026Q4", "2027Q1"]);
});

test("nothing rolled off, or never archived: the stored window, unchanged", async () => {
  const NEXUS_AGENT = kv({ [KEY]: JSON.stringify(seq(0, 50)) });
  const r0 = historyReader(NEXUS_AGENT);
  assert.deepEqual(await r0(KEY), seq(0, 50));
  assert.deepEqual((await r0.status()).unarchived, [KEY]);
  await runHistArchive({ NEXUS_AGENT }, { now: T0 + 50 * H, lock, keys: [KEY] });
  const r1 = historyReader(NEXUS_AGENT);
  assert.deepEqual(await r1(KEY), seq(0, 50));
  assert.deepEqual((await r1.status()).unarchived, []);
  assert.deepEqual(await r1("oi:hist:PERP_NEW_USDC"), [], "a series not recorded yet is empty, as before");
});

async function rolled() {
  const NEXUS_AGENT = kv({ [KEY]: JSON.stringify(seq(0, 1000)) });
  await runHistArchive({ NEXUS_AGENT }, { now: T0 + 1000 * H, lock, keys: [KEY] });
  NEXUS_AGENT.m.set(KEY, JSON.stringify(seq(500, 1003)));
  return NEXUS_AGENT;
}

test("a missing, short, corrupt or unreadable archive THROWS: never a shorter history", async () => {
  const ck = chunkKey(KEY, "2026Q3");
  for (const [why, hurt] of [
    ["gone", (k) => k.m.delete(ck)], ["short", (k) => k.m.set(ck, JSON.stringify(seq(0, 10)))],
    ["corrupt", (k) => k.m.set(ck, "{oops")], ["unreadable", (k) => k.failOn(/2026Q3/)],
    ["manifest unreadable", (k) => k.failOn(/manifest/)], ["manifest corrupt", (k) => k.m.set(MANIFEST_KEY, "[]")],
    ["a hole before the window", (k) => k.m.set(KEY, JSON.stringify(seq(1100, 1200)))],
    ["the window emptied", (k) => k.m.delete(KEY)],
  ]) {
    const k = await rolled(); assert.equal((await historyReader(k)(KEY)).length, 1003); hurt(k);
    await assert.rejects(() => historyReader(k)(KEY), (e) => e.name === "Error" && e.key !== undefined, why);
  }
});

test("a run never shrinks a chunk, a failed series is named and retried the next hour, and the rest still run", async () => {
  const k = await rolled(), B = "sm:hist:BTC", env = { NEXUS_AGENT: k };
  k.m.set(B, JSON.stringify(seq(0, 5)));
  const chunk = k.m.get(chunkKey(KEY, "2026Q4"));
  k.m.set(KEY, "{oops");
  const now = T0 + 1000 * H + ARCHIVE_EVERY_MS;
  const r = await runHistArchive(env, { now, lock, keys: [KEY, B] });
  assert.equal(r.ok, false); assert.equal(r.failed.length, 1); assert.match(r.failed[0], /^oi:hist:PERP_BTC_USDC/); assert.equal(r.added, 5);
  assert.equal(k.m.get(chunkKey(KEY, "2026Q4")), chunk);
  k.m.set(KEY, JSON.stringify(seq(500, 1010)));
  assert.equal((await runHistArchive(env, { now: now + H, lock, keys: [KEY, B] })).ok, true, "due again at once after a failure");
  assert.equal((await runHistArchive(env, { now: now + 2 * H, lock, keys: [KEY, B] })).skipped, "not due");
  assert.deepEqual(await historyReader(k)(KEY), seq(0, 1010));
  // a chunk that lost rows is never written over with what the window still has
  k.m.set(chunkKey(KEY, "2026Q4"), JSON.stringify([]));
  const hurt = await runHistArchive(env, { now: now + 9 * H, lock, keys: [KEY] });
  assert.match(hurt.failed[0], /archive 2026Q4 holds 0 rows/);
  // an unreadable manifest stops the run: a fresh one would forget every older chunk
  k.failOn(/manifest/); await assert.rejects(() => runHistArchive(env, { now: now + 20 * H, lock, keys: [KEY] }));
});

test("two different rows for one hour are both kept, in order (the last one still wins for the grader)", () => {
  const a = { t: 1, c: 4.817 }, b = { t: 1, c: 4.773 };
  assert.deepEqual(mergeRows([], [a, { t: 2 }, b]).rows, [a, { t: 2 }, b], "order as recorded");
  assert.equal(mergeRows([a, b], [a, b]).added, 0);
  assert.deepEqual(mergeRows([{ t: 5 }], [{ t: 4 }, { t: 6 }]).rows.map((r) => r.t), [4, 5, 6]);
  assert.equal(chunkOf(Date.UTC(2026, 11, 31, 23)), "2026Q4"); assert.equal(chunkOf(Date.UTC(2027, 0, 1)), "2027Q1");
});

test("the whole scorecard after the window rolled 800 hours = the scorecard on history that never rolled; the window alone isn't", async () => {
  const full = fingerprintTapes3().basketSets, start = full[0].candleHist[0].t;
  const NEXUS_AGENT = kv(), env = { NEXUS_AGENT };
  const keys = [], put = (n) => { for (const cs of full) for (const [k, keyOf] of Object.entries(READ_SERIES)) {
    const rows = (cs[k] || []).filter((r) => r.t < start + n * H); keys.push(keyOf(cs.coin)); NEXUS_AGENT.m.set(keyOf(cs.coin), JSON.stringify(rows.slice(-CAP))); } };
  for (const n of [2200, 2900, 3000]) { put(n); if (n < 3000) assert.equal((await runHistArchive(env, { now: start + n * H, lock, keys: [...new Set(keys)] })).ok, true); }
  const read = historyReader(NEXUS_AGENT), viaArchive = [], windowOnly = [];
  for (const { coin } of full) {
    const a = { coin }, w = { coin };
    for (const [k, keyOf] of Object.entries(READ_SERIES)) { a[k] = await read(keyOf(coin)); w[k] = JSON.parse(NEXUS_AGENT.m.get(keyOf(coin))); }
    viaArchive.push(a); windowOnly.push(w);
  }
  const never = full.map((cs) => ({ coin: cs.coin, ...Object.fromEntries(Object.keys(READ_SERIES).map((k) => [k, cs[k] || []])) }));
  assert.deepEqual(viaArchive, never);
  const registered = REGISTERED_READS.map((r) => ({ axis: r.axis, fromMs: start + 700 * H }));
  const card = (sets) => runScorecard(sets, { horizons: [4, 12, 24], minSamples: 20, registered }).axes;
  const want = card(never), got = card(viaArchive), old = card(windowOnly);
  assert.deepEqual(got, want);
  const oos = (axes) => Object.fromEntries(axes.filter((a) => a.oos).map((a) => [a.name, JSON.stringify(a.oos)]));
  const o = oos(old), w = oos(want);
  assert.ok(Object.keys(w).filter((k) => w[k] !== o[k]).length > 10, "the bug this fixes: the window alone changes most records");
  // and the tripwire sees exactly that
  const now = start + 3000 * H, rowsOf = (sets) => ledgerRows(registered, sets, null, "main");
  const l1 = await nextLedger(null, rowsOf(never), now);
  assert.equal((await nextLedger(l1, rowsOf(viaArchive), now + H)).found.length, 0);
  assert.ok((await nextLedger(l1, rowsOf(windowOnly), now + H)).found.length > 10);
});

test("the paper brain and the grader read one history: same live answer from archive + window as from full history", () => {
  // smart_consensus_2x's 24h cooldown chain: where the series starts decides which hours fire, for months.
  const now = T0 + 3000 * H, sm = Array.from({ length: 3000 }, (_, i) => ({ t: T0 + i * H, side: "LONG", long: 6, short: 1 }));
  const set = (from) => [{ coin: "BTC", oiHist: seq(0, 3000), candleHist: [], smHist: sm.slice(from) }];
  const fires = (from) => Array.from({ length: 24 }, (_, h) => registeredReadLive("smart_consensus_2x", set(from), now - h * H).BTC.side);
  assert.notDeepEqual(fires(805), fires(0), "a different start = different trade hours, 91 days later");
  const src = readFileSync(new URL("../nexus-agent-brain/index.js", import.meta.url), "utf8");
  assert.match(src, /const readHistory = historyReader\(env\.NEXUS_AGENT\);[\s\S]{0,300}cs\[k\] = await readHistory\(READ_SERIES\[k\]\(coin\)\)/);
});

test("ledger: quiet while events only accrue; a lost, added or re-graded settled event is recorded once and alerted", async () => {
  const now = Date.UTC(2027, 0, 20), from = Date.UTC(2026, 9, 17);
  const ev = (d, r = 1.5, side = "LONG") => ({ coin: "BTC", side, t: from + d * DAY, r });
  const base = [ev(1), ev(2, -1), ev(3), ev(90, null)], LAB = kv();
  const go = (events, at) => checkHistory(LAB, [{ id: "x:main", fromMs: from, events }], at);
  assert.deepEqual((await go(base, now)).changes, []);
  assert.deepEqual((await go([...base, ev(94, null)], now + DAY)).changes, [], "a new, unsettled event is not a change");
  const lost = await go(base.slice(1), now + 2 * DAY);
  assert.deepEqual([lost.changes.length, lost.changes[0].was, lost.changes[0].now], [1, 3, 2]);
  assert.equal((await go(base.slice(1), now + 3 * DAY)).changes.length, 1, "said once, kept on the record");
  const regraded = await go([ev(2, 1.5), ev(3)], now + 4 * DAY);
  assert.deepEqual([regraded.changes[0].was, regraded.changes[0].now], [2, 2]);
  const items = historyItems(regraded, now + 4 * DAY);
  assert.equal(items.length, 2); assert.match(items[0].text, /2 → 2 \(same count, different events or results\)/); assert.match(items[1].text, /3 → 2\./);
  assert.equal(historyItems(regraded, now + 30 * DAY).length, 0);
  assert.equal(historyItems({ error: "x", changes: null })[0].key, "history:unread");
  assert.deepEqual(historyItems(undefined), []);
  const before = LAB.m.get(LEDGER_KEY); LAB.failOn(/ledger/);
  await assert.rejects(() => go(base, now)); assert.equal(LAB.m.get(LEDGER_KEY), before, "an unread ledger is never re-baselined");
  assert.ok(SETTLED_MS > 168 * H);
  assert.equal(slowBuildItems(12_000).length, 0); assert.equal(slowBuildItems(null).length, 0); assert.equal(slowBuildItems(21_000).length, 1);
  assert.equal(slowBuildItems({ ms: 12_000, loadMs: 9_000 }).length, 0);
  assert.match(slowBuildItems({ ms: 25_000, loadMs: 9_000 })[0].text, /took 25 s on the clock \(9 s reading history, 16 s grading and storing\)/);
});

test("wired: the archive covers every series the board loads, and every grader reads through it", () => {
  const src = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  const idx = src("./index.js");
  const build = idx.slice(idx.indexOf("async function buildAxisScorecard"), idx.indexOf("// Main card: the twelve"));
  assert.equal((build.match(/readHistory\(`/g) || []).length, 8); assert.doesNotMatch(build, /readSeriesStrict|AGENT_KV, `/);
  for (const c of build.match(/const COINS = \[(.*?)\]/)[1].match(/[A-Z]+/g)) assert.ok(ARCHIVE_COINS.includes(c), c);
  assert.equal(ARCHIVE_KEYS.length, 19 * 8);
  assert.match(idx, /minute === ARCHIVE_RUN_MINUTE[\s\S]{0,400}if \(r\.ok\) await stampJob\(env, "histarc"\)/);
  for (const f of ["./parityEvents.mjs", "./paperJudge.mjs", "./autopsyJob.mjs", "./routes-rulecheck.mjs"]) assert.match(src(f), /historyReader\(/, f);
  assert.match(src("./opsDigest.mjs"), /historyItems\(board\?\.history, nowMs\)/);
});
