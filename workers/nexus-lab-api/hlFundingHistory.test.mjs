// hlFundingHistory.mjs — Hyperliquid's settled funding, paced; no network. Run: node --test workers/nexus-lab-api/hlFundingHistory.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { hlFundingRows, runHlFunding, readHlFunding, hlFundingStatus, hlFundKey, HLFUND_RUN_MINUTES, HLFUND_STATE_KEY, HL_INFO_URL,
  PAGE_GAP_MS, PAGE_ROWS, PAGES_PER_RUN, REFRESH_MS } from "./hlFundingHistory.mjs";
import { GPOS_RUN_MINUTES, handleGlobalPositioning } from "./globalPositioning.mjs";
import { OKX_OI_COINS } from "./okxOi.mjs";
import { LOCK_KEYS } from "./lock.mjs";

const MIN = 60_000, H = 3600_000, DAY = 24 * H, T0 = Date.UTC(2026, 11, 24, 6, 14);
const lock = (_k, fn) => fn();
const kv = (m = {}) => ({ m, puts: [], get: async (k) => m[k] ?? null, async put(k, v) { this.puts.push(k); m[k] = v; } });
const row = (coin, t) => ({ coin, fundingRate: "0.0000125", premium: "-0.0001", time: t });

/** Hyperliquid as probed live: hourly rows from startTime (inclusive), 500 at most, a few ms past the hour. */
function net({ now, fail = () => null, listed = () => 0 } = {}) {
  const n = { calls: [], sleeps: [], open: 0, most: 0 };
  n.sleep = async (ms) => { n.sleeps.push(ms); };
  n.fetchImpl = async (url, init) => {
    assert.equal(url, HL_INFO_URL);
    assert.ok(init.signal instanceof AbortSignal);
    const q = JSON.parse(init.body);
    assert.equal(q.type, "fundingHistory");
    n.calls.push(q); n.most = Math.max(n.most, ++n.open);
    await null; n.open--;
    const bad = fail(q, n.calls.length);
    if (bad) { if (bad instanceof Error) throw bad; return bad; }
    const out = [];
    for (let t = Math.ceil((Math.max(q.startTime, listed(q.coin)) - 121) / H) * H + 121; t <= now && out.length < PAGE_ROWS; t += H) out.push(row(q.coin, t));
    return { ok: true, status: 200, json: async () => out };
  };
  return n;
}
const run = (k, now, n = net({ now }), o = {}) => runHlFunding({ NEXUS_AGENT: k }, { lock, clock: () => now, fetchImpl: n.fetchImpl, sleep: n.sleep, ...o });
const hourly = (rows) => rows.every((r, i) => !i || Math.floor(r.t / H) - Math.floor(rows[i - 1].t / H) === 1);

test("one run = one coin's 90 days: 5 pages, one at a time, spaced, one write a chunk, state last", async () => {
  const k = kv(), n = net({ now: T0 });
  const r = await run(k, T0, n);
  assert.deepEqual([r.ok, r.pages, r.added, r.caughtUp, r.of], [true, 5, 2160, 1, 19]);
  assert.deepEqual([new Set(n.calls.map((c) => c.coin)).size, n.most, n.sleeps], [1, 1, Array(4).fill(PAGE_GAP_MS)]);
  assert.equal(new Set(k.puts).size, k.puts.length, "no key written twice in a run");
  assert.equal(k.puts.at(-1), HLFUND_STATE_KEY);
  const rows = await readHlFunding(k, n.calls[0].coin);
  assert.ok(rows.length === 2160 && hourly(rows), "page joins leave no hole and no duplicate");
  assert.deepEqual(rows[0], { t: rows[0].t, rate: 0.0000125, premium: -0.0001 });
  assert.ok((20 + PAGE_ROWS / 20) * PAGES_PER_RUN <= 1200 / 4, "a quarter of the minute's weight at most");
});

test("19 runs backfill all 19 coins; then each is asked once a day, and an outage refills", async () => {
  const k = kv();
  let now = T0;
  for (let i = 0; i < 25; i++, now += 20 * MIN) await run(k, now);
  const s = await hlFundingStatus(k);
  assert.deepEqual([s.caughtUp, s.of], [19, 19]);
  const quiet = net({ now });
  assert.deepEqual([await run(k, now, quiet), quiet.calls.length], [{ ok: true, skipped: "nothing due" }, 0]);
  let calls = 0;
  for (const end = now + 10 * DAY; now < end; now += 20 * MIN) { const n = net({ now }); await run(k, now, n); calls += n.calls.length; assert.ok(n.calls.length <= PAGES_PER_RUN); }
  assert.ok(calls <= 19 * 11, `one page a coin a day, asked ${calls}`);
  now += 40 * DAY; // 960 hours down
  for (let i = 0; i < 12; i++, now += 20 * MIN) await run(k, now);
  for (const c of OKX_OI_COINS) {
    const rows = await readHlFunding(k, c);
    assert.ok(hourly(rows) && now - rows.at(-1).t < REFRESH_MS + H, c);
  }
});

test("a failed page: what arrived is kept, the run stops, the next run takes another coin, and the first resumes where it was", async () => {
  for (const bad of [{ ok: false, status: 429 }, new Error("The operation was aborted due to timeout"), { ok: true, json: async () => null }]) {
    const k = kv(), n = net({ now: T0, fail: (_q, i) => (i === 3 ? bad : null) });
    const r = await run(k, T0, n), first = n.calls[0].coin;
    assert.deepEqual([r.ok, r.pages, r.added, r.caughtUp], [false, 3, 1000, 0]);
    assert.ok(r.error);
    const n2 = net({ now: T0 + 20 * MIN });
    await run(k, T0 + 20 * MIN, n2);
    assert.notEqual(n2.calls[0].coin, first);
    const n3 = net({ now: T0 + 40 * MIN });
    await run(k, T0 + 40 * MIN, n3, { coins: [first] });
    assert.equal(n3.calls.length, 3, "only the missing pages");
    const rows = await readHlFunding(k, first);
    assert.ok(hourly(rows) && rows.length === 2160);
    assert.equal((await hlFundingStatus(k)).coins[first].error, null);
  }
});

test("a coin that always fails never blocks the rest", async () => {
  const k = kv();
  let now = T0;
  for (let i = 0; i < 45; i++, now += 20 * MIN) await run(k, now, net({ now, fail: (q) => (q.coin === "BTC" ? { ok: true, json: async () => [] } : null) }));
  const s = await hlFundingStatus(k);
  assert.equal(s.caughtUp, 18);
  assert.match(s.coins.BTC.error, /no funding rows/);
});

test("a coin listed 10 days ago is whole after one page", async () => {
  const k = kv(), n = net({ now: T0, listed: () => T0 - 10 * DAY });
  await run(k, T0, n, { coins: ["BTC"] });
  assert.deepEqual([n.calls.length, (await readHlFunding(k, "BTC")).length], [1, 240]);
});

test("rows: a page with one bad row is refused whole; a real zero is data, a missing premium is null", () => {
  assert.deepEqual(hlFundingRows([{ ...row("BTC", 20), premium: null }, { ...row("BTC", 10), fundingRate: "0" }], "BTC", 50), [{ t: 10, rate: 0, premium: -0.0001 }, { t: 20, rate: 0.0000125, premium: null }]);
  for (const bad of [row("ETH", 10), row("BTC", 99), { ...row("BTC", 10), fundingRate: "" }, row("BTC", null), null]) assert.equal(hlFundingRows([row("BTC", 5), bad], "BTC", 50), null);
  for (const bad of [null, {}, "x"]) assert.equal(hlFundingRows(bad, "BTC", 50), null);
});

test("a chunk that is unread or shorter than stored is never written over, and a reader gets an error", async () => {
  const k = kv(), o = { coins: ["BTC"] };
  await run(k, T0, net({ now: T0 }), o);
  const key = hlFundKey("BTC", "2026Q4"), good = k.m[key], next = T0 + 2 * DAY;
  k.m[key] = "[]";
  const r = await run(k, next, net({ now: next }), o);
  assert.deepEqual([r.ok, k.m[key]], [false, "[]"]);
  assert.match(r.error, /holds 0 rows/);
  await assert.rejects(readHlFunding(k, "BTC"), /were stored/);
  k.m[key] = good;
  assert.equal((await run(k, next + H, net({ now: next + H }), o)).ok, true);
  assert.ok(hourly(await readHlFunding(k, "BTC")), "nothing was skipped while it was unread");
  const broken = kv({ [HLFUND_STATE_KEY]: "{broken" });
  await assert.rejects(run(broken, T0), /corrupt/);
  assert.deepEqual(broken.puts, []);
});

test("a run that died before saving its state repeats without duplicates", async () => {
  const k = kv(), o = { coins: ["BTC"] };
  await run(k, T0, net({ now: T0 }), o);
  delete k.m[HLFUND_STATE_KEY];
  await run(k, T0 + 20 * MIN, net({ now: T0 + 20 * MIN }), o);
  const rows = await readHlFunding(k, "BTC");
  assert.ok(rows.length === 2160 && hourly(rows));
});

test("the route serves the series and how far the backfill is; unread is named", async () => {
  const k = kv();
  await run(k, T0, net({ now: T0 }), { coins: ["BTC"] });
  const get = async (path) => { const r = await handleGlobalPositioning(path.split("?")[0].split("/"), new Request(`https://og.nexustradinglabs.com/${path}`), { NEXUS_AGENT: k }, { now: T0 }); return { status: r.status, body: await r.json() }; };
  const all = (await get("intel/global-positioning")).body.hlFundingHistory;
  assert.deepEqual([all.caughtUp, all.of, all.coins.BTC.rows, all.coins.ETH], [1, 19, 2160, null]);
  assert.equal((await get("intel/global-positioning/BTC?days=90")).body.hlFunding.length, 2160);
  assert.equal((await get("intel/global-positioning/BTC?days=1")).body.hlFunding.length, 24);
  k.m[HLFUND_STATE_KEY] = "{broken";
  const one = await get("intel/global-positioning/BTC");
  assert.deepEqual([one.status, one.body.hlFunding, one.body.unread], [200, null, ["hlFunding"]]);
  assert.equal((await get("intel/global-positioning")).body.hlFundingHistory, null);
});

test("only the recorder, its route and the cron use it; wired once, own lease, own minutes; writes only its own keys", async () => {
  const dir = new URL("./", import.meta.url), brain = new URL("../nexus-agent-brain/", import.meta.url), exec = new URL("../nexus-agent-exec/", import.meta.url);
  const users = [dir, brain, exec].flatMap((d) => readdirSync(d).filter((f) => /\.(mjs|js)$/.test(f) && !f.endsWith(".test.mjs") && /hlFundingHistory|hlfund/.test(readFileSync(new URL(f, d), "utf8")))).sort();
  assert.deepEqual(users, ["globalPositioning.mjs", "hlFundingHistory.mjs", "index.js", "jobBeats.mjs", "lock.mjs"]);
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.equal(src.match(/runHlFunding\(env/g).length, 1);
  assert.ok(HLFUND_RUN_MINUTES.every((m) => m % 5 !== 0 && ![...GPOS_RUN_MINUTES, 8, 11, 17, 21, 23, 25, 29, 33, 35, 38, 41, 44, 47, 49, 51, 53, 58].includes(m)));
  assert.notEqual(LOCK_KEYS.hlFunding(), LOCK_KEYS.globalPositioning());
  const k = kv();
  await run(k, T0);
  assert.ok(k.puts.every((x) => x.startsWith("gpos:hlfund:")));
});
