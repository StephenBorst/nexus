// okxLiq.mjs — every forced close OKX publishes, by the hour, recorded and read by nothing; no network. Run: node --test workers/nexus-lab-api/okxLiq.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { liqGaps, liqOrders, contractSizes, newestTaken, runOkxLiq, readOkxLiq, handleOkxLiq, liqKey, LIQ_COINS, LIQ_STATE_KEY, LIQ_RUN_MINUTES, MAX_CALLS, DEPTH_H, GAP_MS, BUDGET_MS } from "./okxLiq.mjs";
import { OKX_OI_RUN_MINUTE } from "./okxOi.mjs";
import { TAKER_RUN_MINUTE } from "./okxTaker.mjs";
import { BASIS_RUN_MINUTES } from "./basisRecorder.mjs";
import { ARCHIVE_COINS, ARCHIVE_KEYS } from "./histArchive.mjs";
import { READ_SERIES, BRAIN_READS, seriesFor } from "./registeredReadLive.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { JOBS } from "./jobBeats.mjs";

const MIN = 60_000, H = 3600_000, DAY = 24 * H;
const HOUR = Date.UTC(2027, 0, 1, 4), NOW = HOUR + LIQ_RUN_MINUTES[0] * MIN, NEWEST = HOUR - H; // 22 hours back is over a quarter end
const lock = (_k, fn) => fn();
const quiet = { sleep: async () => {}, random: () => 0 };
const kv = (m = {}) => ({ m, puts: [], get: async (k) => m[k] ?? null, async put(k, v) { this.puts.push(k); m[k] = v; } });
const SIZE = { BTC: 0.01, ETH: 0.1 }, PX = { BTC: 50_000, ETH: 2_000 };
const TOO_MANY = { code: "50011", msg: "Too Many Requests" };

/** `n` orders in the hour at `t`, `tie` to a millisecond, longs and shorts mixed. `whale` = all of one trader, so all in one of OKX's buckets. */
const burst = (t, n, tie = 1, whale = false) => Array.from({ length: n }, (_, i) => ({ ts: t + 7 + Math.floor(i / tie) * Math.max(1, Math.floor((H - 20) / Math.ceil(n / tie))), side: i % 3 ? "long" : "short", sz: 1 + (i % 5), b: whale ? 9 : (i * 37) % 64 }));
/** A few orders in every hour for days, more wherever `extra` says so. */
const tape = (extra = {}, per = 3, end = NOW + 2 * DAY) => {
  const out = [];
  for (let t = HOUR - 2 * DAY; t < end; t += H) out.push(...burst(t, extra[t] ?? per, 2));
  return out;
};
// OKX as measured on 2027-01-01: `after` exclusive, nothing older than 24 hours, newest first, and only the newest two of each
// of its 64 buckets in one answer. So a page skips orders and reaches further back, without a word.
const BUCKETS = 64;
function pageOf(rows, limit) {
  const per = Math.ceil(limit / BUCKETS), seen = {};
  return rows.filter((o) => (seen[o.b] = (seen[o.b] || 0) + 1) <= per).slice(0, limit);
}
function okx({ now = NOW, tapes, refuse = () => null, answer = (d) => d, sizes = SIZE } = {}) {
  const calls = [], by = {};
  for (const [c, rows] of Object.entries(tapes || { BTC: tape(), ETH: tape() })) by[c] = [...rows].sort((a, b) => b.ts - a.ts);
  const fetchImpl = async (url) => {
    const u = new URL(url), q = u.searchParams, reply = (j) => ({ status: 200, headers: { get: () => null }, text: async () => JSON.stringify(j) });
    assert.equal(q.get("instType"), "SWAP");
    if (u.pathname === "/api/v5/public/instruments") {
      return reply(refuse({ coin: "sizes" }, 0) || { code: "0", data: Object.entries(sizes).map(([c, v]) => ({ instId: `${c}-USDT-SWAP`, ctVal: String(v), ctMult: "1", ctValCcy: c, ctType: "linear" })) });
    }
    assert.equal(u.pathname, "/api/v5/public/liquidation-orders");
    assert.deepEqual([q.get("state"), q.get("limit")], ["filled", "100"]);
    const coin = q.get("uly").replace("-USDT", ""), after = Number(q.get("after")), call = { coin, after };
    calls.push(call);
    const bad = refuse(call, calls.length);
    if (bad) return reply(bad);
    const top = Math.min(after - 1, now), d = answer(pageOf(by[coin].filter((o) => o.ts <= top && o.ts > now - DAY), 100), call);
    return reply({ code: "0", data: d.length ? [{ instId: `${coin}-USDT-SWAP`, details: d.map((o) => ({ ts: String(o.ts), posSide: o.side, sz: String(o.sz), bkPx: String(PX[coin] ?? 10) })) }] : [] });
  };
  return { fetchImpl, calls };
}
const run = (k, { now = NOW, net = okx({ now }), coins = ["BTC", "ETH"], ...o } = {}) => runOkxLiq({ NEXUS_AGENT: k }, { now, lock, coins, fetchImpl: net.fetchImpl, ...quiet, ...o });
const get = async (k, path, now = NOW) => { const r = await handleOkxLiq(path.split("?")[0].split("/"), new Request(`https://og.nexustradinglabs.com/${path}`), { NEXUS_AGENT: k }, { now }); return { status: r.status, body: await r.json() }; };
const stateOf = (k) => JSON.parse(k.m[LIQ_STATE_KEY]);
/** A store as it stands after its first run, an hour ago: one hour stored, one owed. */
const settled = async (tapes) => { const k = kv(); await run(k, { now: NOW - H, net: okx({ tapes, now: NOW - H }) }); k.puts.length = 0; return k; };
/** What an hour has to add up to, straight from the tape. */
const truth = (rows, t, coin) => {
  const z = { t, long: 0, short: 0, longUsd: 0, shortUsd: 0, nLong: 0, nShort: 0 };
  for (const o of rows) if (o.ts >= t && o.ts < t + H) { z[o.side] += o.sz; z[`${o.side}Usd`] += o.sz * PX[coin]; z[o.side === "long" ? "nLong" : "nShort"]++; }
  for (const s of ["long", "short"]) { z[s] = Number((z[s] * SIZE[coin]).toPrecision(9)); z[`${s}Usd`] = Math.round(z[`${s}Usd`] * SIZE[coin]); }
  return z;
};
const bare = ({ late, ...r }) => r;
const assertTrue = async (k, coin, rows, hours) => {
  const got = await readOkxLiq(k, coin);
  assert.equal(got.length, hours, `${coin}: ${got.length} hours`);
  for (const r of got) assert.deepEqual(bare(r), truth(rows, r.t, coin), new Date(r.t).toISOString());
};

test("the stand-in hides orders the way OKX does: paging by 100 loses most of a big trader's cascade", () => {
  const rows = burst(NEWEST, 300, 1, true).concat(burst(NEWEST, 60)).sort((a, b) => b.ts - a.ts), page = pageOf(rows, 100);
  assert.ok(page.length < 70 && page.filter((o) => o.b === 9).length === 2);
});

test("every hour adds up to every order in it: past 100 an hour, one trader's whole cascade, two to a millisecond", async () => {
  for (const [n, tie, whale] of [[1, 1], [99, 1], [101, 1], [347, 2], [500, 1, true], [400, 2, true]]) {
    const rows = [...tape(), ...burst(NEWEST, n, tie, whale)], tapes = { BTC: rows, ETH: tape() }, k = await settled(tapes);
    const r = await run(k, { net: okx({ tapes }) });
    assert.deepEqual([r.ok, r.unfinished], [true, []], `${n}/${tie}`);
    await assertTrue(k, "BTC", rows, 2);
    await assertTrue(k, "ETH", tape(), 2);
  }
});

test("it starts at its first run, no backfill; then a quiet hour costs a few calls a coin, and a run with nothing owed costs none", async () => {
  const k = kv(), first = await run(k);
  assert.equal(first.added, 2);
  assert.equal(k.puts.at(-1), LIQ_STATE_KEY, "the state is written last");
  const again = okx({ now: NOW + 5 * MIN }), before = k.puts.length;
  assert.deepEqual([await run(k, { now: NOW + 5 * MIN, net: again }), again.calls.length, k.puts.length], [{ skipped: "nothing owed", ok: true }, 0, before]);
  const next = okx({ now: NOW + H });
  await run(k, { now: NOW + H, net: next });
  assert.deepEqual([next.calls.length, k.puts.length - before], [6, 3], "two milliseconds with orders and the one that ends the hour, a coin; one write a coin, and the state");
  await assertTrue(k, "BTC", tape(), 2);
  await run(k, { now: NOW + 9 * H, net: okx({ now: NOW + 9 * H }) });
  await assertTrue(k, "BTC", tape(), 10);
  assert.deepEqual([newestTaken(HOUR + 19 * MIN), newestTaken(HOUR + 20 * MIN)], [NEWEST - H, NEWEST], "an hour is taken 20 minutes after it closes, not before");
});

test("a chunk a quarter: an outage over the quarter's end fills both", async () => {
  const k = kv(), at = Date.UTC(2026, 11, 31, 22) + 31 * MIN;
  await run(k, { now: at, net: okx({ now: at }) });
  await run(k, { now: at + 5 * H, net: okx({ now: at + 5 * H }) });
  assert.deepEqual(Object.keys(k.m).filter((x) => x.includes("BTC")).sort(), [liqKey("BTC", "2026Q4"), liqKey("BTC", "2027Q1")]);
  await assertTrue(k, "BTC", tape(), 6);
});

test("a cascade too big for one run: capped, never stored half counted, carried on to the exact total, and the other coins lose nothing", async () => {
  const size = MAX_CALLS * 2 + 321, tapes = { BTC: [...tape({ [NEWEST]: 0 }), ...burst(NEWEST, size, 1, true)], ETH: tape() };
  const k = await settled(tapes), first = okx({ tapes }), r1 = await run(k, { net: first });
  assert.ok(first.calls.length <= MAX_CALLS && first.calls.length > MAX_CALLS - 20 && r1.calls <= MAX_CALLS);
  assert.deepEqual(r1.unfinished, [`BTC:${new Date(NEWEST).toISOString().slice(0, 13)}`]);
  assert.equal((await readOkxLiq(k, "BTC")).at(-1).t, NEWEST - H, "no total until it is whole");
  await assertTrue(k, "ETH", tape(), 2);
  assert.equal((await get(k, "intel/okx-liq")).body.coins.BTC.unfinished, 1);
  let calls = first.calls.length;
  for (const m of [5, 11]) { const net = okx({ tapes, now: NOW + m * MIN }); await run(k, { now: NOW + m * MIN, net }); calls += net.calls.length; }
  await assertTrue(k, "BTC", tapes.BTC, 2);
  assert.ok(calls < size + 20, "what was counted is not asked for again");
  assert.deepEqual(stateOf(k).coins.BTC.half, {});
});

test("an hour left half counted isn't counted twice when the next hour's walk runs into it", async () => {
  const rows = tape({ [NEWEST]: 300, [NEWEST + H]: 40 }), tapes = { BTC: rows, ETH: tape() }, k = await settled(tapes);
  let n = 0;
  await run(k, { net: okx({ tapes, refuse: (c) => (c.coin === "BTC" && ++n > 60 ? TOO_MANY : null) }) });
  const half = stateOf(k).coins.BTC.half[NEWEST];
  assert.ok(half.nLong + half.nShort > 50 && half.nLong + half.nShort < 300);
  await run(k, { now: NOW + H, net: okx({ tapes, now: NOW + H }) });
  await assertTrue(k, "BTC", rows, 3);
});

test("OKX refusing everything (50011, or HTTP 429): a few backed-off calls and the run stops; nothing is lost when it answers again", async () => {
  const waits = [], coins = ["BTC", "ETH", "SOL", "XRP", "DOGE", "AVAX", "LINK", "BNB"], sizes = Object.fromEntries(coins.map((c) => [c, 1]));
  const tapes = Object.fromEntries(coins.map((c) => [c, tape()])), k = kv();
  await run(k, { coins, now: NOW - H, net: okx({ tapes, sizes, now: NOW - H }) });
  const net = okx({ tapes, sizes, refuse: (c) => (c.coin === "sizes" ? null : TOO_MANY) });
  const r = await run(k, { net, coins, sleep: async (ms) => { waits.push(ms); } });
  assert.deepEqual([r.stopped, r.added], [true, 0]);
  assert.ok(net.calls.length >= 9 && net.calls.length <= 15, `${net.calls.length} calls`); // 3 in a row, and what the other two lanes had under way
  assert.ok(waits.filter((w) => w >= 500).length >= 6, "every retry backs off");
  assert.ok(coins.some((c) => /50011.*3 tries/.test(stateOf(k).coins[c].error || "")));
  const http = okx({ tapes, sizes }); let n = 0;
  await run(kv(), { coins, net: { fetchImpl: async (url) => (/instruments/.test(url) ? http.fetchImpl(url) : (n++, { status: 429, headers: { get: () => "1" }, text: async () => "slow down" })) } });
  assert.ok(n >= 9 && n <= 15);
  const back = await run(k, { now: NOW + 5 * H, net: okx({ tapes, sizes, now: NOW + 5 * H }), coins });
  assert.equal(back.ok, true);
  const rows = await readOkxLiq(k, "SOL");
  assert.deepEqual([rows.length, rows.filter((x) => x.late).length], [7, 4], "late = came over 2 hours after it closed");
});

test("the pace: never two calls closer than the gap, and the run ends by its clock with its count kept", async () => {
  const rows = tape({ [NEWEST]: 900 }), tapes = { BTC: rows, ETH: rows }, k = await settled(tapes), waits = [];
  await run(k, { net: okx({ tapes }), clock: () => 0, sleep: async (ms) => { waits.push(ms); } });
  waits.sort((a, b) => a - b);
  assert.ok(waits.length > 300 && waits.every((x, i) => x === i * GAP_MS), "every call has its own slot, whichever lane it is in");
  let t = 0;
  const slow = await settled(tapes), few = okx({ tapes });
  await run(slow, { net: { fetchImpl: async (u) => { t += 5_000; return few.fetchImpl(u); } }, clock: () => t, sleep: async (ms) => { t += ms; } });
  assert.ok(few.calls.length <= BUDGET_MS / 5_000 + 3, `${few.calls.length}`);
  assert.ok(stateOf(slow).coins.BTC.half[NEWEST].at < NEWEST + H);
  for (const m of [5, 11]) await run(slow, { now: NOW + m * MIN, net: okx({ tapes, now: NOW + m * MIN }) });
  await assertTrue(slow, "BTC", rows, 2);
});

test("hours OKX no longer holds are counted as lost, never filled in", async () => {
  const k = kv(), all = tape({}, 3, NOW + 4 * DAY), at = (now) => ({ now, net: okx({ now, tapes: { BTC: all, ETH: all } }) });
  await run(k, at(NOW));
  const gaps = (now) => liqGaps({ NEXUS_AGENT: k }, now).then((g) => g.BTC);
  assert.deepEqual(await gaps(NOW + 30 * H), { lost: 30 - DEPTH_H, oldest: NEWEST + 9 * H }, "the owner alerts count them before the recorder is back");
  const r = await run(k, at(NOW + 30 * H));
  assert.equal(r.ok, true);
  assert.deepEqual(await gaps(NOW + 30 * H), { lost: 30 - DEPTH_H, oldest: null }, "and agree with it once it is");
  const s = (await get(k, "intel/okx-liq", NOW + 30 * H)).body.coins.BTC;
  assert.deepEqual([s.lost, s.owed, s.rows, s.from], [30 - DEPTH_H, 0, 1 + DEPTH_H, NEWEST]);
  await assertTrue(k, "BTC", all, 1 + DEPTH_H);
});

test("a coin with no order all day: no 0 is made up, no alarm; its quiet hours are real zeros once an order proves the answer. Every coin empty = not ok", async () => {
  const k = kv(), r = await run(k, { net: okx({ tapes: { BTC: tape(), ETH: [] } }) });
  assert.deepEqual([r.ok, r.quiet, r.behind], [true, ["ETH"], []]);
  assert.equal(k.m[liqKey("ETH", "2027Q1")], undefined);
  const one = [{ ts: NEWEST + H + 5 * MIN, side: "long", sz: 2, b: 1 }]; // the only order OKX holds, with nothing under it
  await run(k, { now: NOW + 2 * H, net: okx({ now: NOW + 2 * H, tapes: { BTC: tape(), ETH: one } }) });
  await assertTrue(k, "ETH", one, 3);
  assert.equal((await run(kv(), { net: okx({ tapes: { BTC: [], ETH: [] } }) })).ok, false);
});

test("an answer we can't fully read is never counted: another contract, a blank size, a new side, wrong order, a page that doesn't carry on", async () => {
  const good = { ts: "1000", posSide: "long", sz: "1", bkPx: "5" }, wrap = (...d) => [{ instId: "BTC-USDT-SWAP", details: d }];
  assert.deepEqual(liqOrders(wrap(good), "BTC", 2000), [{ ts: 1000, sz: 1, px: 5, side: "long" }]);
  assert.deepEqual(liqOrders([], "BTC", 2000), []);
  for (const bad of [{ sz: "" }, { sz: null }, { sz: "0" }, { sz: "-1" }, { bkPx: "" }, { bkPx: "x" }, { posSide: "net" }, { posSide: undefined }, { ts: "2000" }, { ts: null }]) assert.equal(liqOrders(wrap(good, { ...good, ...bad }), "BTC", 2000), null, JSON.stringify(bad));
  assert.equal(liqOrders(wrap({ ...good, ts: "900" }, good), "BTC", 2000), null);
  for (const bad of [null, {}, [{ instId: "BTC-USD-SWAP", details: [good] }], [{ instId: "BTC-USDT-SWAP" }]]) assert.equal(liqOrders(bad, "BTC", 2000), null);
  // empty or unreadable halfway through an hour: the hour waits, then reads exactly
  for (const answer of [(d, c) => (c.after % H ? [] : d), (d, c) => (c.after % H ? d.map((o) => ({ ...o, side: "net" })) : d)]) {
    const rows = tape({ [NEWEST]: 50 }), tapes = { BTC: rows, ETH: tape() }, k = await settled(tapes);
    await run(k, { net: okx({ tapes, answer }) });
    assert.equal((await readOkxLiq(k, "BTC")).at(-1).t, NEWEST - H);
    await run(k, { now: NOW + H, net: okx({ tapes, now: NOW + H }) });
    await assertTrue(k, "BTC", rows, 3);
  }
});

test("contract sizes: only live linear USDT perps in the coin itself; unread sizes = nothing stored, every hour still there next time", async () => {
  const r = { instId: "BTC-USDT-SWAP", ctVal: "0.01", ctMult: "1", ctValCcy: "BTC", ctType: "linear" };
  assert.deepEqual(contractSizes([r]), { BTC: 0.01 });
  for (const bad of [{ instId: "BTC-USD-SWAP" }, { ctVal: "" }, { ctVal: "0" }, { ctValCcy: "USD" }, { ctType: "inverse" }]) assert.deepEqual(contractSizes([{ ...r, ...bad }]), {});
  const k = await settled(), net = okx({ refuse: (c) => (c.coin === "sizes" ? TOO_MANY : null) });
  await run(k, { net });
  assert.deepEqual([net.calls.length, k.puts], [0, [LIQ_STATE_KEY]]);
  await run(k, { now: NOW + H });
  await assertTrue(k, "BTC", tape(), 3);
  assert.equal((await run(kv(), { net })).ok, false);
});

test("a stored hour is never rewritten", async () => {
  const k = kv(), rows = tape();
  await run(k);
  const first = JSON.parse(k.m[liqKey("BTC", "2027Q1")]);
  await run(k, { now: NOW + H, net: okx({ now: NOW + H, tapes: { BTC: [...rows, { ts: NEWEST + 9, side: "long", sz: 5, b: 1 }], ETH: rows } }) });
  assert.deepEqual(JSON.parse(k.m[liqKey("BTC", "2027Q1")]).slice(0, -1), first);
});

test("a chunk or the state that can't be read, or came back short, is never written over", async () => {
  for (const broken of ["{broken", "[]", null]) {
    const k = kv();
    await run(k);
    const key = liqKey("BTC", "2027Q1"), good = k.m[key];
    k.m[key] = broken;
    await run(k, { now: NOW + H });
    assert.equal(k.m[key], broken);
    await assert.rejects(readOkxLiq(k, "BTC"), /were stored|corrupt/);
    assert.equal((await get(k, "intel/okx-liq/BTC")).status, 503);
    k.m[key] = good;
    await run(k, { now: NOW + 2 * H });
    await assertTrue(k, "BTC", tape(), 3);
  }
  const state = kv({ [LIQ_STATE_KEY]: "{broken" });
  await assert.rejects(run(state), /corrupt/);
  assert.deepEqual(state.puts, []);
  assert.equal((await get(state, "intel/okx-liq")).status, 503);
});

test("a write that failed, or a run that died before saving its state, repeats without counting an order twice", async () => {
  const rows = tape({ [NEWEST]: 300 }), tapes = { BTC: rows, ETH: tape() };
  for (const breaks of [liqKey("BTC", "2027Q1"), LIQ_STATE_KEY]) {
    const k = await settled(tapes), put = k.put;
    let n = 0;
    await run(k, { net: okx({ tapes, refuse: (c) => (c.coin === "BTC" && ++n > 40 ? TOO_MANY : null) }) }); // leaves an hour half counted
    k.put = async function (key, v) { if (key === breaks) throw new Error("kv down"); return put.call(this, key, v); };
    await run(k, { now: NOW + H, net: okx({ tapes, now: NOW + H }) }).catch(() => {});
    k.put = put;
    await run(k, { now: NOW + 2 * H, net: okx({ tapes, now: NOW + 2 * H }) });
    await assertTrue(k, "BTC", rows, 4);
  }
});

test("the route: read-only, days capped, unknown coins refused, a coin not recorded yet is null and never 0", async () => {
  const k = kv();
  await run(k);
  await run(k, { now: NOW + 5 * H });
  const one = await get(k, "intel/okx-liq/btc?days=1", NOW + 26 * H);
  assert.deepEqual([one.status, one.body.coin, one.body.rows.length], [200, "BTC", 2]);
  assert.equal((await get(k, "intel/okx-liq/BTC?days=9999")).body.days, 90);
  assert.equal((await get(k, "intel/okx-liq/NOPE")).status, 404);
  assert.equal(await handleOkxLiq(["intel", "okx-liq"], new Request("https://x.test/", { method: "POST" }), {}), null);
  assert.equal((await get(k, "intel/okx-liq")).body.coins.SOL, null);
});

test("no strategy, grader, bot, archive job or screen touches it: its only users are named here, and it writes only its own keys", async () => {
  const root = new URL("../../", import.meta.url);
  const users = ["workers", "app", "public", "bankr-x402", "functions"].flatMap((d) =>
    readdirSync(new URL(d, root), { recursive: true }).map(String).filter((f) => /\.(mjs|js|ts|tsx)$/.test(f) && !f.includes("node_modules") && !/\.test\.mjs$/.test(f))
      .filter((f) => /okxLiq|okx-liq|okxliq/.test(readFileSync(new URL(`${d}/${f}`, root), "utf8"))).map((f) => `${d}/${f}`)).sort();
  // The two opsDigest files are the owner alerts: they count missing hours (liqGaps) and never read a value (readOkxLiq).
  assert.deepEqual(users, ["app/lib/opsDigest.mjs", ...["index.js", "jobBeats.mjs", "lock.mjs", "okxLiq.mjs", "opsDigest.mjs"].map((f) => `workers/nexus-lab-api/${f}`)]);
  assert.match(readFileSync(new URL("./opsDigest.mjs", import.meta.url), "utf8"), /^import \{ liqGaps \} from "\.\/okxLiq\.mjs";$/m);
  assert.ok(![...ARCHIVE_KEYS, ...Object.values(READ_SERIES).map((keyOf) => keyOf("BTC"))].some((x) => x.startsWith("okxliq")));
  const k = kv();
  await run(k);
  assert.ok(k.puts.length === 3 && k.puts.every((x) => x.startsWith("okxliq:")));
});

test("the strategy on liquidations still trades liq:hist, and its recorder is the same hourly read of OKX's newest 100", () => {
  assert.equal(READ_SERIES.liqHist("BTC"), "liq:hist:BTC");
  assert.ok(BRAIN_READS.includes("liquidation_flush_absorb") && seriesFor("liquidation_flush_absorb").includes("liqHist"));
  const old = readFileSync(new URL("./liquidations.mjs", import.meta.url), "utf8"), src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(old, /instType=SWAP&instFamily=\$\{fam\}&state=filled&limit=100`\)/);
  assert.match(old, /hist\.push\(\{ t: now, longMag: liq\.longMag, shortMag: liq\.shortMag, count: liq\.count \}\)/);
  assert.match(src, /const coins = \["BTC", "ETH", "SOL", "BNB", "XRP", "LINK", "DOGE", "AVAX", "HYPE"\];\s+const n = await snapshotLiquidations\(env, coins\)/);
});

test("wired once, its own lease, the 19 coins, minutes clear of the other OKX jobs; it alerts while OKX still holds what was missed", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.equal(src.match(/runOkxLiq\(env/g).length, 1);
  assert.match(src, /LIQ_RUN_MINUTES\.includes\(minute\)[\s\S]{0,260}if \(r\.ok\) await stampJob\(env, "okxliq"\)/);
  assert.ok(LIQ_RUN_MINUTES.every((x) => x % 5 !== 0 && [17, OKX_OI_RUN_MINUTE, TAKER_RUN_MINUTE, ...BASIS_RUN_MINUTES].every((m) => Math.abs(m - x) >= 3)));
  assert.ok(LIQ_RUN_MINUTES.every((x, i) => !i || (x - LIQ_RUN_MINUTES[i - 1]) * MIN > 2 * BUDGET_MS), "one run is long over before the next");
  assert.ok(Object.entries(LOCK_KEYS).filter(([, f]) => { try { return f("x") === LOCK_KEYS.okxLiq(); } catch { return false; } }).length === 1);
  assert.deepEqual([LIQ_COINS, LIQ_COINS.length], [ARCHIVE_COINS, 19]);
  const job = JOBS.find((j) => j.id === "okxliq");
  assert.ok(job.alert && job.maxMin <= 6 * 60 && DEPTH_H * 60 - job.maxMin >= 12 * 60);
});
