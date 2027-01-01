// okxOi.mjs — the OKX open-interest recorder and who reads it; no network. Run: node --test workers/nexus-lab-api/okxOi.test.mjs
import { BRAIN_READS, seriesFor } from "./registeredReadLive.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { okxOiRows, newestClosed, isLate, OKX_OI_LATE_MS as LATE_MS, runOkxOi, handleOkxOi, okxOiKey, OKX_OI_STATE_KEY, OKX_OI_COINS, OKX_OI_RUN_MINUTE, PAGE, DEPTH_H, MAX_PAGES } from "./okxOi.mjs";
import { ARCHIVE_COINS } from "./histArchive.mjs";
import { JOBS } from "./jobBeats.mjs";

const H = 3600_000;
const NOW = Date.UTC(2026, 11, 22, 4, 11);
const lock = (_k, fn) => fn();
const quiet = { sleep: async () => {}, random: () => 0 };
const kv = (m = {}) => ({ m, get: async (k) => m[k] ?? null, put: async (k, v) => { m[k] = v; } });
const val = (t) => 1000 + (t / H) % 500;
const raw = (t, v = val(t)) => [String(t), String(v * 100), String(v), String(v * 50)];

// OKX as it answers: newest first, ≤ 100, `end` exclusive, 1,440 bars deep, the newest one still forming.
function okx({ now = NOW, gone = () => false, refuse = () => false, value = val } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const q = new URL(url).searchParams, coin = q.get("instId").replace("-USDT-SWAP", ""), end = Number(q.get("end"));
    calls.push({ coin, end });
    const body = refuse(coin, calls.length) ? { code: "50011", msg: "Too Many Requests" } : { code: "0", data: [] };
    const top = Math.floor(now / H) * H;
    if (body.data) for (let i = 0; i < 1440 && body.data.length < Number(q.get("limit")); i++) { const t = top - i * H; if (t < end && !gone(t)) body.data.push(raw(t, value(t))); }
    return { status: 200, headers: { get: () => null }, text: async () => JSON.stringify(body) };
  };
  return { fetchImpl, calls };
}
const DEEP = 1439;   // every closed bar the fake serves: the last page brings the few past DEPTH_H too
const rowsOf = (k, c) => JSON.parse(k.m[okxOiKey(c)] || "[]");

test("rows: closed bars only, ascending, coins + dollars; a zero, a blank or an off-hour row is never data", () => {
  const t = Date.UTC(2026, 11, 22, 3);
  const got = okxOiRows([raw(t + H, 9), raw(t, 8.123456), raw(t - H, 7), raw(t - 2 * H, 0), [String(t - 3 * H)], raw(t - 4 * H + 60_000, 5), null], NOW);
  assert.deepEqual(got, [{ t: t - H, coin: 7, usd: 350 }, { t, coin: 8.1235, usd: 406 }]);
  assert.deepEqual(okxOiRows({ msg: "nope" }, NOW), []);
  assert.equal(newestClosed(Date.UTC(2026, 11, 22, 4, 4)), Date.UTC(2026, 11, 22, 2), "03:00's bar isn't taken in the first 5 minutes after it closes");
  assert.equal(newestClosed(NOW), t);
});

test("the first runs backfill OKX's 60 days, then an hour costs one page a coin", async () => {
  const k = kv(), coins = ["BTC", "ETH"];
  const a = okx();
  const r = await runOkxOi({ NEXUS_AGENT: k }, { now: NOW, lock, coins, fetchImpl: a.fetchImpl, ...quiet });
  assert.deepEqual([r.ok, r.missing, r.added], [true, 0, 2 * DEEP]);
  const rows = rowsOf(k, "BTC");
  assert.equal(rows.at(-1).t, newestClosed(NOW));
  assert.ok(rows.every((x, i) => i === 0 || x.t - rows[i - 1].t === H), "no hole, no duplicate");
  const b = okx({ now: NOW + H });
  const r2 = await runOkxOi({ NEXUS_AGENT: k }, { now: NOW + H, lock, coins, fetchImpl: b.fetchImpl, ...quiet });
  assert.deepEqual([r2.added, b.calls.length], [2, 2]);
  assert.equal(rowsOf(k, "BTC").length, DEEP + 1, "nothing is trimmed");
});

test("refused hours are filled on a later run; the coin after a refused one still gets its page", async () => {
  const k = kv(), coins = ["BTC", "ETH"];
  await runOkxOi({ NEXUS_AGENT: k }, { now: NOW, lock, coins, fetchImpl: okx().fetchImpl, ...quiet });
  for (let i = 1; i <= 5; i++) {
    const r = await runOkxOi({ NEXUS_AGENT: k }, { now: NOW + i * H, lock, coins, fetchImpl: okx({ now: NOW + i * H, refuse: (c) => c === "BTC" }).fetchImpl, ...quiet });
    assert.equal(r.missing, i, "ETH is current, BTC names what it lacks");
  }
  assert.match(JSON.parse(k.m[OKX_OI_STATE_KEY]).coins.BTC.error, /50011.*3 tries/);
  const late = await runOkxOi({ NEXUS_AGENT: k }, { now: NOW + 8 * H, lock, coins, fetchImpl: okx({ now: NOW + 8 * H, refuse: (c) => c === "BTC" }).fetchImpl, ...quiet });
  assert.deepEqual([late.ok, late.late], [false, ["BTC"]], "more than 6h behind = no heartbeat");
  const r = await runOkxOi({ NEXUS_AGENT: k }, { now: NOW + 9 * H, lock, coins, fetchImpl: okx({ now: NOW + 9 * H }).fetchImpl, ...quiet });
  assert.deepEqual([r.ok, r.missing], [true, 0]);
  assert.equal(rowsOf(k, "BTC").length, DEEP + 9);
});

test("an hour OKX itself lacks is asked for 3 times, then left missing and still counted; a stored hour is never rewritten", async () => {
  const hole = newestClosed(NOW) - 50 * H, k = kv(), coins = ["BTC"];
  let calls = 0;
  for (let i = 0; i < 6; i++) {
    const o = okx({ now: NOW + i * H, gone: (t) => t === hole, value: (t) => val(t) + i });
    const r = await runOkxOi({ NEXUS_AGENT: k }, { now: NOW + i * H, lock, coins, fetchImpl: o.fetchImpl, ...quiet });
    calls = o.calls.length;
    assert.equal(r.missing, 1);
  }
  assert.equal(calls, 1, "no longer asked for");
  const rows = rowsOf(k, "BTC");
  assert.ok(!rows.some((r) => r.t === hole));
  assert.equal(rows.find((r) => r.t === newestClosed(NOW)).coin, val(newestClosed(NOW)), "the first closed value stays");
  assert.ok(JSON.parse(k.m[OKX_OI_STATE_KEY]).coins.BTC.changed > 0, "and the difference is counted");
});

test("late: more than 2 hours after the bar closed; exactly 2 hours is in time; bars closed before the rule began aren't judged", () => {
  const t = Date.UTC(2026, 11, 22, 3), closed = t + H;
  assert.equal(LATE_MS, 2 * H);
  assert.deepEqual([closed + LATE_MS, closed + LATE_MS + 1].map((at) => isLate(t, at, 0)), [false, true]);
  assert.deepEqual([closed, closed + 1].map((since) => isLate(t, closed + 9 * H, since)), [true, false]);
});

test("a refused hour refilled within 2 hours is unmarked, a later one is stored late for good", async () => {
  const k = kv(), env = { NEXUS_AGENT: k }, coins = ["BTC", "ETH"], first = newestClosed(NOW);
  const run = (i, refuse) => runOkxOi(env, { now: NOW + i * H, lock, coins, fetchImpl: okx({ now: NOW + i * H, refuse }).fetchImpl, ...quiet });
  const btcRefused = (c) => c === "BTC";
  const marked = (c) => rowsOf(k, c).filter((r) => r.late).map((r) => (r.t - first) / H);
  await run(0);
  assert.deepEqual(marked("BTC"), [], "the 60-day backfill is history, not lateness");
  await run(1, btcRefused);
  await run(2);                                        // the hour refused at +1 came one run later: in time
  assert.deepEqual(marked("BTC"), []);
  for (const i of [3, 4, 5, 6]) await run(i, btcRefused);
  const read = async () => (await handleOkxOi(["intel", "okx-oi"], new Request("https://og.nexustradinglabs.com/x"), env)).json();
  const mid = await read();
  assert.deepEqual(mid.coins.BTC.arrivals, { inTime: 2, late: 0, stillMissing: 2 }, "an outage shows before it is refilled");
  await run(7);                                        // refused 4 times: +3, +4, +5 are over 2 hours old, +6 and +7 are not
  assert.deepEqual([marked("BTC"), marked("ETH")], [[3, 4, 5], []]);
  const s = await read();
  assert.equal(s.lateSince, NOW);
  assert.deepEqual([s.coins.BTC.arrivals, s.coins.ETH.arrivals], [{ inTime: 4, late: 3, stillMissing: 0 }, { inTime: 7, late: 0, stillMissing: 0 }]);
  await run(8);
  assert.deepEqual(marked("BTC"), [3, 4, 5], "reading the hour again never clears the mark");
});

test("a state from before this rule: the rule begins at its first run, stored rows and the rest of the backfill stay unmarked", async () => {
  const k = kv(), t = newestClosed(NOW), old = { t: t - 30 * H, coin: 5, usd: 250 };
  k.m[okxOiKey("BTC")] = JSON.stringify([old]);
  k.m[OKX_OI_STATE_KEY] = JSON.stringify({ at: NOW - H, coins: { BTC: { rows: 1, missing: 1429, absent: {} } } });
  await runOkxOi({ NEXUS_AGENT: k }, { now: NOW, lock, coins: ["BTC"], fetchImpl: okx().fetchImpl, ...quiet });
  const rows = rowsOf(k, "BTC"), s = JSON.parse(k.m[OKX_OI_STATE_KEY]);
  assert.deepEqual([rows.length, rows.filter((r) => "late" in r).length, s.lateSince], [DEEP, 0, NOW]);
  assert.deepEqual(rows.find((r) => r.t === old.t), old);
});

test("an hour not published yet is asked for again, however often", async () => {
  const k = kv(), coins = ["INJ"], newest = newestClosed(NOW);
  for (let i = 0; i < 5; i++) await runOkxOi({ NEXUS_AGENT: k }, { now: NOW, lock, coins, fetchImpl: okx({ gone: (t) => t === newest }).fetchImpl, ...quiet });
  await runOkxOi({ NEXUS_AGENT: k }, { now: NOW, lock, coins, fetchImpl: okx().fetchImpl, ...quiet });
  assert.equal(rowsOf(k, "INJ").at(-1).t, newest);
});

test("a run is bounded, and every coin gets its newest page before any backfill", async () => {
  const k = kv(), o = okx();
  const r = await runOkxOi({ NEXUS_AGENT: k }, { now: NOW, lock, fetchImpl: o.fetchImpl, ...quiet });
  assert.equal(r.pages, MAX_PAGES);
  assert.equal(new Set(o.calls.slice(0, OKX_OI_COINS.length).map((c) => c.coin)).size, OKX_OI_COINS.length);
  assert.ok(r.ok, "up to date from the first run, backfill still going");
  let t = 0;
  const cut = await runOkxOi({ NEXUS_AGENT: kv() }, { now: NOW, lock, fetchImpl: okx().fetchImpl, ...quiet, clock: () => (t += 10_000) });
  assert.ok(cut.pages < OKX_OI_COINS.length && !cut.ok, "out of time = stops, says who is late");
});

test("a series or state that can't be read is never rebuilt or overwritten", async () => {
  const seeded = JSON.stringify([{ t: newestClosed(NOW) - 5000 * H, coin: 1, usd: 1 }]);
  const k = kv({ [okxOiKey("BTC")]: seeded }), get = k.get;
  k.get = async (key) => { if (key === okxOiKey("BTC")) throw new Error("kv down"); return get(key); };
  const r = await runOkxOi({ NEXUS_AGENT: k }, { now: NOW, lock, coins: ["BTC", "ETH"], fetchImpl: okx().fetchImpl, ...quiet });
  assert.equal(k.m[okxOiKey("BTC")], seeded);
  assert.deepEqual([r.ok, r.late], [false, ["BTC"]]);
  assert.equal(rowsOf(k, "ETH").length, DEEP);
  const bad = kv({ [OKX_OI_STATE_KEY]: "{broken" });
  await assert.rejects(runOkxOi({ NEXUS_AGENT: bad }, { now: NOW, lock, fetchImpl: okx().fetchImpl, ...quiet }), /corrupt/);
  assert.equal(bad.m[OKX_OI_STATE_KEY], "{broken");
});

test("the route: completeness per coin, one coin's rows, 404 on an unknown coin, 503 when unread", async () => {
  const k = kv(), env = { NEXUS_AGENT: k }, req = new Request("https://og.nexustradinglabs.com/x");
  await runOkxOi(env, { now: NOW, lock, coins: ["BTC"], fetchImpl: okx().fetchImpl, ...quiet });
  const s = await (await handleOkxOi(["intel", "okx-oi"], req, env)).json();
  assert.deepEqual([s.coins.BTC.rows, s.coins.BTC.missing, s.coins.ETH], [DEEP, 0, null], "never read = null, never 0");
  assert.equal((await (await handleOkxOi(["intel", "okx-oi", "btc"], req, env)).json()).count, DEEP);
  assert.equal((await handleOkxOi(["intel", "okx-oi", "NOPE"], req, env)).status, 404);
  assert.equal(await handleOkxOi(["intel", "news"], req, env), null);
  k.get = async () => { throw new Error("kv down"); };
  assert.equal((await handleOkxOi(["intel", "okx-oi"], req, env)).status, 503);
});

test("two registered reads read it, on paper, and one public route shows it: every reader is named here; wired once, away from the :17 OKX burst", () => {
  const root = new URL("../../", import.meta.url);
  const users = ["workers/nexus-agent-brain", "workers/nexus-agent-exec", "workers/nexus-lab-api", "app"].flatMap((d) =>
    readdirSync(new URL(d, root), { recursive: true }).map(String).filter((f) => /\.(mjs|js|ts|tsx)$/.test(f) && !f.includes("node_modules") && !/\.test\.mjs$/.test(f))
      .filter((f) => /okxOi\.mjs|okxoi:hist|intel\/okx-oi/.test(readFileSync(new URL(`${d}/${f}`, root), "utf8"))).map((f) => `${d}/${f}`)).sort();
  assert.deepEqual(users.filter((f) => !/okxOi\.mjs$|jobBeats\.mjs$|lock\.mjs$/.test(f)), [
    "app/lib/okxOiTime.mjs",                        // when a row was known (its bar's close): for readers outside the registered reads
    "app/lib/readFingerprints.mjs",                 // a comment: tape set 4
    "workers/nexus-lab-api/globalPositioning.mjs",  // its read-only route shows the rows beside Hyperliquid's; no rule in it
    "workers/nexus-lab-api/hlFundingHistory.mjs",   // the coin list only
    "workers/nexus-lab-api/index.js",               // the recorder job, its route, the scoreboard's loader
    "workers/nexus-lab-api/okxLiq.mjs",             // when a row is late: no open interest
    "workers/nexus-lab-api/okxTaker.mjs",           // when a bar is closed, when a row is late: no open interest
    "workers/nexus-lab-api/readFingerprint.mjs",    // a comment: tape set 4
    "workers/nexus-lab-api/registeredReadLive.mjs", // READ_SERIES: brain, parity, archive
    "workers/nexus-lab-api/routes-flow.mjs",        // the Flow Map's tapped coin: its change in coins, display only, no rule in it
    "workers/nexus-lab-api/routes-oivenues.mjs",    // the coin panel's open interest by venue: display only, no rule in it
  ]);
  // the rule itself: two generators name the series, and every other read is loaded without it
  assert.deepEqual(BRAIN_READS.filter((r) => seriesFor(r).includes("okxOiHist")), ["oi_coil_break_okx", "oi_flush_snap"]);
  assert.deepEqual(OKX_OI_COINS, ARCHIVE_COINS);
  assert.equal(OKX_OI_COINS.length, 19);
  assert.ok(Math.abs(OKX_OI_RUN_MINUTE - 17) >= 5 && OKX_OI_RUN_MINUTE % 5 !== 0);
  assert.ok(PAGE === 100 && DEPTH_H < 1440);
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /const r = await runOkxOi\(env[\s\S]{0,160}if \(r\.ok\) await stampJob\(env, "okxoi"\)/);
  assert.ok(!JOBS.find((j) => j.id === "okxoi").alert, "missed hours refill themselves: the daily line is enough");
});
