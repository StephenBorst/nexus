// okxTaker.mjs — OKX's hourly taker flow, recorded and read by nothing; no network. Run: node --test workers/nexus-lab-api/okxTaker.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { takerRows, newestSettled, runOkxTaker, readOkxTaker, handleOkxTaker, takerKey, SERIES, TAKER_COINS, TAKER_STATE_KEY, TAKER_RUN_MINUTE, MAX_PAGES, OVERLAP_H } from "./okxTaker.mjs";
import { OKX_OI_RUN_MINUTE } from "./okxOi.mjs";
import { ARCHIVE_COINS, ARCHIVE_KEYS, chunkOf } from "./histArchive.mjs";
import { READ_SERIES } from "./registeredReadLive.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { JOBS } from "./jobBeats.mjs";

const MIN = 60_000, H = 3600_000;
const HOUR = Date.UTC(2027, 0, 5, 4), NOW = HOUR + TAKER_RUN_MINUTE * MIN, NEWEST = HOUR - H; // its 60 days reach back over a quarter end
const lock = (_k, fn) => fn();
const quiet = { sleep: async () => {}, random: () => 0 };
const kv = (m = {}) => ({ m, puts: [], get: async (k) => m[k] ?? null, async put(k, v) { this.puts.push(k); m[k] = v; } });
const hourly = (rows) => rows.every((r, i) => !i || r.t - rows[i - 1].t === H);
const buyOf = (t) => 10 + (t / H) % 7, sellOf = (t) => 5 + (t / H) % 11;

// OKX as probed on 2027-01-01: newest first, [time, sell, buy], the newest bar still forming. Perp: 1,440 bars deep, 100 a page,
// begin and end both left out. Spot: 720 deep, all in one answer, begin and end both included.
function okx({ now = NOW, gone = () => false, refuse = () => null, buy = buyOf } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    const u = new URL(url), q = u.searchParams, perp = u.pathname.endsWith("taker-volume-contract");
    assert.ok(perp ? q.get("unit") === "0" && q.get("limit") === "100" : u.pathname.endsWith("/taker-volume") && q.get("instType") === "SPOT");
    assert.equal(q.get("period"), "1H");
    const coin = perp ? q.get("instId").replace("-USDT-SWAP", "") : q.get("ccy"), begin = Number(q.get("begin")), end = Number(q.get("end"));
    const call = { series: perp ? "perp" : "spot", coin };
    calls.push(call);
    const bad = refuse(call, calls.length);
    const data = [], top = Math.floor(now / H) * H;
    if (!bad) for (let i = 0; i < (perp ? 1440 : 720) && data.length < (perp ? 100 : 720); i++) {
      const t = top - i * H;
      if ((perp ? t > begin && t < end : t >= begin && t <= end) && !gone(t, call)) data.push([String(t), String(sellOf(t)), String(buy(t))]);
    }
    return { status: 200, headers: { get: () => null }, text: async () => JSON.stringify(bad || { code: "0", data }) };
  };
  return { fetchImpl, calls };
}
const TOO_MANY = { code: "50011", msg: "Too Many Requests" };
const run = (k, { now = NOW, net = okx({ now }), coins = ["BTC", "ETH"], ...o } = {}) => runOkxTaker({ NEXUS_AGENT: k }, { now, lock, coins, fetchImpl: net.fetchImpl, ...quiet, ...o });
const get = async (k, path, now = NOW) => { const r = await handleOkxTaker(path.split("?")[0].split("/"), new Request(`https://og.nexustradinglabs.com/${path}`), { NEXUS_AGENT: k }, { now }); return { status: r.status, body: await r.json() }; };

test("rows: OKX sends sell before buy; settled bars only; a blank, a zero side or a bad number is never stored", () => {
  const t = NEWEST;
  assert.deepEqual(takerRows([[String(t + H), "1", "2"], [String(t), "3.00000000004", "4"], [String(t - H), "0.5", "5"]], NOW), [{ t: t - H, buy: 5, sell: 0.5 }, { t, buy: 4, sell: 3 }]);
  for (const bad of [[t, "", "4"], [t, null, "4"], [t, "3"], [t, "-1", "4"], [t, "0", "4"], [t, "3", "0"], [t, "x", "4"], [t + MIN, "3", "4"], [null, "3", "4"], null]) assert.deepEqual(takerRows([bad], NOW), [], JSON.stringify(bad));
  assert.deepEqual(takerRows({ msg: "nope" }, NOW), []);
  assert.deepEqual([24, 25].map((m) => newestSettled(HOUR + m * MIN)), [NEWEST - H, NEWEST], "an hour is taken 25 minutes after it closes, not before");
});

test("the backfill takes everything OKX still serves, over a quarter end, with no hole; then an hour costs one small page a series", async () => {
  const k = kv(), net = okx();
  const r = await run(k, { net });
  assert.deepEqual([r.ok, r.missing, r.behind], [true, 0, []]);
  assert.deepEqual(["perp", "spot"].map((s) => net.calls.filter((c) => c.series === s && c.coin === "BTC").length), [15, 1], "perp in pages of 100, spot in one");
  for (const [series, { depthH }] of Object.entries(SERIES)) {
    const rows = await readOkxTaker(k, series, "ETH");
    assert.ok(hourly(rows) && rows.length === depthH && rows.at(-1).t === NEWEST, `${series} ${rows.length}`);
    assert.deepEqual(rows.at(-1), { t: NEWEST, buy: buyOf(NEWEST), sell: sellOf(NEWEST) });
  }
  assert.deepEqual(Object.keys(k.m).filter((x) => x.includes("perp:BTC")).sort(), [takerKey("perp", "BTC", "2026Q4"), takerKey("perp", "BTC", "2027Q1")]);
  assert.equal(k.puts.at(-1), TAKER_STATE_KEY);
  const next = okx({ now: NOW + H }), before = k.puts.length;
  const r2 = await run(k, { now: NOW + H, net: next });
  assert.deepEqual([r2.added, next.calls.length, k.puts.length - before], [4, 4, 5], "one page and one write a series, and the state");
  assert.equal((await readOkxTaker(k, "perp", "BTC")).length, SERIES.perp.depthH + 1, "nothing is trimmed");
});

test("every window asked for fits one OKX answer", () => {
  for (const s of Object.values(SERIES)) assert.ok(s.depthH > OVERLAP_H && s.pageH >= OVERLAP_H);
  assert.ok(SERIES.perp.pageH <= 100 && SERIES.perp.depthH < 1440 && SERIES.spot.pageH <= 720 && SERIES.spot.depthH < 720);
});

test("perp refused, spot fine: each keeps its own hours; a refused hour comes back, marked late only past 2 hours", async () => {
  const k = kv();
  await run(k);
  const noPerp = (c) => (c.series === "perp" ? TOO_MANY : null);
  await run(k, { now: NOW + H, net: okx({ now: NOW + H, refuse: noPerp }) });
  const mid = (await get(k, "intel/okx-taker")).body.coins.BTC;
  assert.match(mid.perp.error, /50011.*3 tries/);
  assert.deepEqual([mid.perp.missing, mid.spot.missing, mid.spot.error], [1, 0, null]);
  for (const i of [2, 3]) await run(k, { now: NOW + i * H, net: okx({ now: NOW + i * H, refuse: noPerp }) });
  const r = await run(k, { now: NOW + 4 * H });
  assert.deepEqual([r.ok, r.missing], [true, 0]);
  const perp = await readOkxTaker(k, "perp", "BTC"), lateOf = (rows) => rows.filter((x) => x.late).map((x) => (x.t - NEWEST) / H);
  assert.ok(hourly(perp));
  assert.deepEqual([lateOf(perp), lateOf(await readOkxTaker(k, "spot", "BTC"))], [[1, 2], []], "+3 came 1h28 after its close: in time. The backfill is history, not lateness");
  const long = await run(k, { now: NOW + 12 * H, net: okx({ now: NOW + 12 * H, refuse: noPerp }) });
  assert.deepEqual([long.ok, long.behind], [false, ["perp:BTC", "perp:ETH"]], "over 6 hours behind = no heartbeat");
});

test("an hour OKX hasn't finished (one side 0) isn't stored; the next run takes the whole one, in time", async () => {
  const k = kv(), half = (t) => (t === NEWEST ? 0 : buyOf(t));
  const r = await run(k, { net: okx({ buy: half }) });
  assert.equal(r.missing, 4, "the newest hour of each series, still asked for");
  await run(k, { now: NOW + H });
  const rows = await readOkxTaker(k, "perp", "BTC");
  assert.ok(hourly(rows));
  assert.deepEqual(rows.find((x) => x.t === NEWEST), { t: NEWEST, buy: buyOf(NEWEST), sell: sellOf(NEWEST) });
});

test("a stored hour is never rewritten, and a value OKX changed later is counted", async () => {
  const k = kv();
  await run(k);
  const first = k.m[takerKey("perp", "BTC", "2027Q1")];
  await run(k, { now: NOW + H, net: okx({ now: NOW + H, buy: (t) => buyOf(t) + 1 }) });
  const rows = JSON.parse(k.m[takerKey("perp", "BTC", "2027Q1")]);
  assert.deepEqual(rows.slice(0, -1), JSON.parse(first));
  assert.equal((await get(k, "intel/okx-taker")).body.coins.BTC.perp.changed, OVERLAP_H - 1);
});

test("an hour OKX lacks is asked for 3 times, then left missing and still counted; an empty answer never gives up on anything", async () => {
  const k = kv(), hole = NEWEST - 50 * H, o = { coins: ["BTC"] };
  for (let i = 0; i < 5; i++) await run(k, { ...o, now: NOW + i * H, net: okx({ now: NOW + i * H, gone: (t) => t === hole }) });
  const net = okx({ now: NOW + 5 * H, gone: (t) => t === hole });
  assert.equal((await run(k, { ...o, now: NOW + 5 * H, net })).missing, 2, "the hole, in each series");
  assert.equal(net.calls.length, 2, "no longer asked for");
  const e = kv();
  for (let i = 0; i < 5; i++) assert.equal((await run(e, { ...o, net: okx({ gone: () => true }) })).ok, false);
  assert.match((await get(e, "intel/okx-taker")).body.coins.BTC.spot.error, /without a usable row/);
  assert.equal((await run(e, o)).missing, 0, "all of it comes once OKX answers");
});

test("a run is bounded; all 38 series get their newest page before any backfill; 19 coins are whole within 6 runs", async () => {
  const k = kv(), net = okx();
  const r = await run(k, { net, coins: TAKER_COINS });
  assert.deepEqual([r.ok, r.pages], [true, MAX_PAGES]);
  assert.equal(new Set(net.calls.slice(0, 38).map((c) => c.series + c.coin)).size, 38);
  let t = 0;
  const cut = await run(kv(), { coins: TAKER_COINS, clock: () => (t += 5_000) });
  assert.ok(cut.pages < 38 && !cut.ok, "out of time = stops, and says who is behind");
  for (let i = 1; i < 6; i++) await run(k, { now: NOW + i * H, coins: TAKER_COINS });
  for (const c of TAKER_COINS) for (const s of ["perp", "spot"]) {
    const rows = await readOkxTaker(k, s, c);
    assert.ok(hourly(rows) && rows.length >= SERIES[s].depthH, `${s} ${c} ${rows.length}`);
  }
});

test("a chunk that is unread, corrupt or shorter than stored is never written over; the other series carry on", async () => {
  const k = kv(), key = takerKey("perp", "BTC", "2027Q1");
  await run(k);
  const good = k.m[key];
  for (const broken of ["[]", "{nope"]) {
    k.m[key] = broken;
    const r = await run(k, { now: NOW + H });
    assert.equal(k.m[key], broken);
    assert.match((await get(k, "intel/okx-taker")).body.coins.BTC.perp.error, /holds 0 rows|corrupt/);
    assert.ok(r.added <= 3);
    await assert.rejects(readOkxTaker(k, "perp", "BTC"), /were stored|corrupt/);
  }
  const one = await get(k, "intel/okx-taker/BTC");
  assert.deepEqual([one.status, one.body.perp, one.body.unread], [200, null, ["perp"]]);
  k.m[key] = good;
  await run(k, { now: NOW + 2 * H });
  assert.ok(hourly(await readOkxTaker(k, "perp", "BTC")), "nothing was skipped while it was unread");
  const state = kv({ [TAKER_STATE_KEY]: "{broken" });
  await assert.rejects(run(state), /corrupt/);
  assert.deepEqual(state.puts, []);
  assert.equal((await get(state, "intel/okx-taker")).status, 503);
});

test("a run that died before saving its state repeats without duplicates", async () => {
  const k = kv(), o = { coins: ["BTC"] };
  await run(k, o);
  delete k.m[TAKER_STATE_KEY];
  assert.equal((await run(k, o)).added, 0);
  assert.equal((await readOkxTaker(k, "perp", "BTC")).length, SERIES.perp.depthH);
});

test("the route: read-only, both series side by side, days capped, unknown coins refused", async () => {
  const k = kv();
  await run(k);
  const one = await get(k, "intel/okx-taker/btc?days=2");
  assert.deepEqual([one.status, one.body.coin, one.body.perp.length, one.body.spot.length], [200, "BTC", 47, 47]);
  assert.equal((await get(k, "intel/okx-taker/BTC?days=9999")).body.days, 90);
  assert.equal((await get(k, "intel/okx-taker/NOPE")).status, 404);
  assert.equal(await handleOkxTaker(["intel", "okx-taker"], new Request("https://x.test/", { method: "POST" }), {}), null);
  assert.equal((await get(k, "intel/okx-taker")).body.coins.SOL.perp, null, "not recorded yet = null, never 0");
});

test("no strategy, grader, bot, archive job or screen touches it: its only users are named here, and it writes only its own keys", async () => {
  const root = new URL("../../", import.meta.url);
  const users = ["workers", "app", "public", "bankr-x402", "functions"].flatMap((d) =>
    readdirSync(new URL(d, root), { recursive: true }).map(String).filter((f) => /\.(mjs|js|ts|tsx)$/.test(f) && !f.includes("node_modules") && !/\.test\.mjs$/.test(f))
      .filter((f) => /okxTaker|okx-taker|okxtaker/.test(readFileSync(new URL(`${d}/${f}`, root), "utf8"))).map((f) => `${d}/${f}`)).sort();
  assert.deepEqual(users, ["index.js", "jobBeats.mjs", "lock.mjs", "okxTaker.mjs"].map((f) => `workers/nexus-lab-api/${f}`));
  const series = Object.values(READ_SERIES).map((keyOf) => keyOf("BTC"));
  assert.ok(![...ARCHIVE_KEYS, ...series].some((x) => x.startsWith("okxtaker")));
  const k = kv();
  await run(k);
  assert.ok(k.puts.length > 4 && k.puts.every((x) => x.startsWith("okxtaker:")));
});

test("wired once, its own lease, the 19 coins, a minute clear of the other OKX jobs; a late job is a digest line, not an alert", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.equal(src.match(/runOkxTaker\(env/g).length, 1);
  assert.match(src, /minute === TAKER_RUN_MINUTE[\s\S]{0,260}if \(r\.ok\) await stampJob\(env, "okxtaker"\)/);
  assert.ok(![OKX_OI_RUN_MINUTE, 12, 13, 17, 18, 21, 22, 25, 26, 27].includes(TAKER_RUN_MINUTE) && TAKER_RUN_MINUTE % 5 !== 0);
  assert.ok(Object.entries(LOCK_KEYS).filter(([, f]) => { try { return f("x") === LOCK_KEYS.okxTaker(); } catch { return false; } }).length === 1);
  assert.deepEqual(TAKER_COINS, ARCHIVE_COINS);
  assert.equal(JOBS.find((j) => j.id === "okxtaker").alert, undefined);
  assert.equal(chunkOf(NOW), "2027Q1");
});
