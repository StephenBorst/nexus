// globalPositioning.mjs — the outside-venue recorder; no network. Run: node --test workers/nexus-lab-api/globalPositioning.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { hlRows, okxFundingRows, runGlobalPositioning, readHlPositioning, handleGlobalPositioning, hlKey, okxFundKey, GPOS_COINS, GPOS_RUN_MINUTES,
  GPOS_STATE_KEY, HL_INFO_URL, HL_TRIES, OKX_FUNDING_COINS, STALE_MS } from "./globalPositioning.mjs";
import { ARCHIVE_KEYS } from "./histArchive.mjs";
import { okxOiKey } from "./okxOi.mjs";
import { READ_SERIES } from "./registeredReadLive.mjs";
import { JOBS } from "./jobBeats.mjs";

const MIN = 60_000, H = 3600_000;
const T0 = Date.UTC(2026, 11, 24, 6, 3);
const lock = (_k, fn) => fn();
const kv = (m = {}) => ({ m, puts: [], get: async (k) => m[k] ?? null, async put(k, v) { this.puts.push(k); m[k] = v; } });
const ctx = (o = {}) => ({ funding: "0.0000125", openInterest: "100.5", markPx: "2000", premium: "0.0003", dayNtlVlm: "5000000.5", oraclePx: "1999", ...o });
const hl = (coins = GPOS_COINS, over = {}) => [{ universe: coins.map((name) => ({ name })) }, coins.map((c) => ctx(over[c]))];
const res = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });

/** Both venues. `hlReply(n)` may throw or return a Response; OKX settles every 8h, 92 days deep. */
function net({ now = T0, hlReply = () => res(hl()), okxRefuse = () => false } = {}) {
  const calls = { hl: 0, okx: [] };
  const fetchImpl = async (url, init) => {
    assert.ok(init?.signal instanceof AbortSignal, "every request can be cut off");
    if (url === HL_INFO_URL) { calls.hl++; assert.equal(init.body, '{"type":"metaAndAssetCtxs"}'); return hlReply(calls.hl); }
    const coin = new URL(url).searchParams.get("instId").replace("-USDT-SWAP", "");
    calls.okx.push(coin);
    if (okxRefuse(coin)) return res({ code: "50011", msg: "Too Many Requests" });
    const top = Math.floor(now / (8 * H)) * 8 * H;
    return res({ code: "0", data: Array.from({ length: 278 }, (_, i) => ({ fundingTime: String(top - i * 8 * H), fundingRate: "0.9", realizedRate: "0.0001" })) });
  };
  return { calls, fetchImpl };
}
const run = (k, now, n = net({ now }), o = {}) => runGlobalPositioning({ NEXUS_AGENT: k }, { lock, clock: () => now, fetchImpl: n.fetchImpl, sleep: async () => {}, random: () => 0, ...o });
const rowsOf = (k, c, q = "2026Q4") => JSON.parse(k.m[hlKey(c, q)] || "[]");
const get = async (k, path, now = T0) => { const r = await handleGlobalPositioning(path.split("?")[0].split("/"), new Request(`https://og.nexustradinglabs.com/${path}`), { NEXUS_AGENT: k }, { now }); return { status: r.status, body: await r.json() }; };

test("Hyperliquid rows: matched by position, so lists of different length are refused whole; unread is never 0", () => {
  const r = hlRows(hl(["ETH", "BTC", "SOL", "DOGE"], { BTC: { openInterest: "7" }, SOL: { premium: null, dayNtlVlm: "" }, DOGE: { funding: null } }), ["BTC", "ETH", "SOL", "DOGE", "ZRO"], 5);
  assert.deepEqual(r.rows.BTC, { t: 5, oi: 7, mark: 2000, funding: 0.0000125, premium: 0.0003, vol: 5000000.5 });
  assert.equal(r.rows.ETH.oi, 100.5);
  assert.deepEqual([r.rows.SOL.premium, r.rows.SOL.vol], [null, null]);
  assert.deepEqual([r.bad, r.unlisted], [["DOGE"], ["ZRO"]]);
  const short = hl(["BTC", "ETH"]); short[1].pop();
  for (const bad of [short, null, {}, [], [{ universe: [] }, []], { error: "x" }]) assert.equal(hlRows(bad, ["BTC"], 5), null);
  const gone = hl(["BTC"]); gone[0].universe[0].isDelisted = true;
  assert.deepEqual(hlRows(gone, ["BTC"], 5).unlisted, ["BTC"]);
  assert.equal(hlRows(hl(["BTC"], { BTC: { funding: "0" } }), ["BTC"], 5).rows.BTC.funding, 0, "a real zero rate is data");
  assert.deepEqual(hlRows(hl(["BTC"], { BTC: { openInterest: "0" } }), ["BTC"], 5).bad, ["BTC"]);
});

test("one call records every coin once an hour; the hour's later runs ask nothing", async () => {
  const k = kv(), a = net();
  const r = await run(k, T0, a);
  assert.deepEqual([r.ok, r.added, r.funding, a.calls.hl], [true, 19, 3 * 278, 1]);
  assert.deepEqual(rowsOf(k, "BTC").map((x) => x.t), [T0], "stamped when we had it, not at the top of the hour");
  const b = net(), puts = k.puts.length;
  assert.deepEqual(await run(k, T0 + 4 * MIN, b), { ok: true, skipped: "nothing due" });
  assert.deepEqual([b.calls.hl, b.calls.okx.length, k.puts.length], [0, 0, puts]);
  await run(k, T0 + H);
  assert.equal(rowsOf(k, "BTC").length, 2);
  assert.equal(k.puts.at(-1), GPOS_STATE_KEY, "the state is written last");
});

test("an upstream failure stores no row and moves nothing: the last reading is served with its age", async () => {
  const k = kv();
  await run(k, T0);
  const before = k.m[hlKey("BTC", "2026Q4")];
  const down = [() => { throw new Error("The operation was aborted due to timeout"); }, () => res({}, 503), () => res("nope"), () => res(null), () => ({ ...res(null), json: async () => { throw new Error("not JSON"); } })];
  for (const [i, hlReply] of down.entries()) {
    const n = net({ hlReply }), r = await run(k, T0 + (i + 1) * H, n);
    assert.equal(r.ok, false);
    assert.ok(r.error && n.calls.hl <= HL_TRIES);
    assert.equal(k.m[hlKey("BTC", "2026Q4")], before);
  }
  const now = T0 + 5 * H, { status, body } = await get(k, "intel/global-positioning", now);
  const x = body.coins.BTC.hyperliquid;
  assert.deepEqual([status, x.at, x.ageMin, x.stale, x.oiCoins, x.oiUsd, x.fundingAnnualPct], [200, T0, 300, true, 100.5, 201000, 10.95]);
  assert.match(body.error, /not JSON/);
  assert.equal((await get(k, "intel/global-positioning", T0 + STALE_MS)).body.coins.BTC.hyperliquid.stale, false);
  assert.equal((await run(k, now + H)).ok, true, "and the next good run carries on");
});

test("retries: a timeout then an answer is one row; a refusal (4xx) isn't hammered", async () => {
  const k = kv(), a = net({ hlReply: (n) => { if (n < 3) throw new Error("timeout"); return res(hl()); } });
  assert.deepEqual([(await run(k, T0, a)).ok, a.calls.hl], [true, 3]);
  const b = net({ hlReply: () => res({}, 403) });
  assert.match((await run(kv(), T0, b)).error, /HTTP 403/);
  assert.equal(b.calls.hl, 1);
});

test("one coin's bad numbers leave the others recorded; the next run fills only that coin", async () => {
  const k = kv();
  const r = await run(k, T0, net({ hlReply: () => res(hl(GPOS_COINS, { ETH: { openInterest: null } })) }));
  assert.deepEqual([r.ok, r.added, rowsOf(k, "ETH").length], [false, 18, 0]);
  const r2 = await run(k, T0 + 4 * MIN, net({ hlReply: () => res(hl(GPOS_COINS, { BTC: { openInterest: "999" } })) }));
  assert.deepEqual([r2.ok, r2.added], [true, 1]);
  assert.equal(rowsOf(k, "BTC")[0].oi, 100.5, "the hour's first reading is never rewritten");
});

test("a chunk that is unread, or shorter than what was stored, is never written over", async () => {
  const k = kv();
  await run(k, T0); await run(k, T0 + H);
  const key = hlKey("BTC", "2026Q4"), good = k.m[key], read = k.get;
  delete k.m[key];
  const r = await run(k, T0 + 2 * H);
  assert.deepEqual([r.ok, k.m[key]], [false, undefined]);
  assert.match(r.error, /BTC: .*holds 0 rows, 2 were stored/);
  await assert.rejects(readHlPositioning(k, "BTC"), /2 were stored/, "a reader gets an error, not a shorter history");
  k.m[key] = good;
  k.get = async (x) => { if (x === key) throw new Error("kv down"); return read(x); };
  assert.equal((await run(k, T0 + 2 * H + 4 * MIN)).ok, false);
  assert.equal(k.m[key], good);
  k.get = read;
  assert.equal((await run(k, T0 + 2 * H + 34 * MIN)).ok, true);
  assert.equal(rowsOf(k, "BTC").length, 3);
  const broken = kv({ [GPOS_STATE_KEY]: "{broken" });
  await assert.rejects(run(broken, T0), /corrupt/);
  assert.deepEqual(broken.puts, []);
});

test("a new quarter starts a new chunk, and a reader gets both as one series", async () => {
  const k = kv(), end = Date.UTC(2026, 11, 31, 23, 3);
  await run(k, end); await run(k, end + H);
  assert.deepEqual([rowsOf(k, "SOL").length, rowsOf(k, "SOL", "2027Q1").length], [1, 1]);
  assert.deepEqual((await readHlPositioning(k, "SOL")).map((r) => r.t), [end, end + H]);
  assert.deepEqual((await readHlPositioning(k, "SOL", { from: end + 1 })).map((r) => r.t), [end + H]);
  assert.deepEqual((await readHlPositioning(k, "SOL", { to: end })).map((r) => r.t), [end]);
  assert.deepEqual(await readHlPositioning(k, "NOPE"), []);
});

test("OKX funding: the rate paid, asked only when a settlement is due, refilled after an outage, one coin's refusal its own", async () => {
  assert.deepEqual(okxFundingRows([{ fundingTime: "20", realizedRate: "0.2", fundingRate: "0.9" }, { fundingTime: "10", fundingRate: "0.1" }, { fundingTime: "30", fundingRate: "" }, { fundingTime: "99", fundingRate: "1" }, null], 50), [{ t: 10, rate: 0.1 }, { t: 20, rate: 0.2 }]);
  const k = kv(), rows = (c) => JSON.parse(k.m[okxFundKey(c)] || "[]");
  const a = net({ okxRefuse: (c) => c === "ETH" });
  const r = await run(k, T0, a);
  assert.equal(r.ok, true, "OKX never holds back Hyperliquid's hour");
  assert.match(r.okxErrors.join(), /^ETH: .*50011/);
  assert.deepEqual([rows("BTC").length, rows("ETH").length], [278, 0]);
  const b = net({ now: T0 + H });                       // 07:03: nothing new to settle until 08:00
  await run(k, T0 + H, b);
  assert.deepEqual(b.calls.okx, ["ETH"], "only the refused coin");
  const late = T0 + 50 * H, c = net({ now: late });      // two days down: every settlement comes back
  await run(k, late, c);
  assert.deepEqual(c.calls.okx, [...OKX_FUNDING_COINS]);
  assert.ok(rows("BTC").every((x, i, all) => i === 0 || x.t - all[i - 1].t === 8 * H), "no hole, no duplicate");
  assert.equal(rows("BTC").length, 278 + 7);
});

test("the route: venues side by side, never spliced; one unread series is named, the rest are served", async () => {
  const k = kv();
  const empty = await get(k, "intel/global-positioning");
  assert.deepEqual([empty.status, empty.body.at, empty.body.coins.BTC], [200, null, { hyperliquid: null, okxFunding: null }], "never read = null, never 0");
  await run(k, T0);
  k.m[okxOiKey("BTC")] = JSON.stringify([{ t: T0 - 40 * 24 * H, coin: 1, usd: 2 }, { t: T0 - H, coin: 3, usd: 6 }]);
  const all = (await get(k, "intel/global-positioning")).body.coins;
  assert.equal(Object.keys(all).length, 19);
  assert.deepEqual([all.BTC.okxFunding.everyH, all.BTC.okxFunding.annualPct, all.DOGE.okxFunding], [8, 10.95, null]);
  const one = (await get(k, "intel/global-positioning/btc")).body;
  assert.deepEqual([one.days, one.hyperliquid.length, one.okxOi, one.unread], [30, 1, [{ t: T0 - H, coin: 3, usd: 6 }], []]);
  assert.equal((await get(k, "intel/global-positioning/BTC?days=9999")).body.days, 90);
  assert.equal((await get(k, "intel/global-positioning/NOPE")).status, 404);
  const read = k.get;
  k.get = async (x) => { if (x === okxOiKey("BTC")) throw new Error("kv down"); return read(x); };
  const part = await get(k, "intel/global-positioning/BTC");
  assert.deepEqual([part.status, part.body.okxOi, part.body.hyperliquid.length, part.body.unread], [200, null, 1, ["okxOi"]]);
  k.get = async () => { throw new Error("kv down"); };
  assert.equal((await get(k, "intel/global-positioning")).status, 503);
  assert.equal((await get(k, "intel/global-positioning/BTC")).status, 503);
  assert.equal(await handleGlobalPositioning(["intel", "news"], new Request("https://og.nexustradinglabs.com/x"), {}), null);
});

test("no strategy, grader, bot or archive touches it: its only users are named here, and it writes only its own keys", async () => {
  const root = new URL("../../", import.meta.url);
  const users = ["workers/nexus-agent-brain", "workers/nexus-agent-exec", "workers/nexus-lab-api", "app"].flatMap((d) =>
    readdirSync(new URL(d, root), { recursive: true }).map(String).filter((f) => /\.(mjs|js|ts|tsx)$/.test(f) && !f.includes("node_modules") && !/\.test\.mjs$/.test(f))
      .filter((f) => /globalPositioning|global-positioning|gpos:/.test(readFileSync(new URL(`${d}/${f}`, root), "utf8"))).map((f) => `${d}/${f}`)).sort();
  assert.deepEqual(users, ["workers/nexus-lab-api/globalPositioning.mjs", "workers/nexus-lab-api/hlFundingHistory.mjs", "workers/nexus-lab-api/index.js", "workers/nexus-lab-api/jobBeats.mjs", "workers/nexus-lab-api/lock.mjs",
    "workers/nexus-lab-api/routes-oivenues.mjs"]); // the coin panel's display (borst 2026-12-24): no rule in it
  const series = Object.values(READ_SERIES).map((keyOf) => keyOf("BTC"));
  assert.ok(![...ARCHIVE_KEYS, ...series].some((x) => x.startsWith("gpos:")));
  const k = kv();
  await run(k, T0);
  assert.ok(k.puts.length > 20 && k.puts.every((x) => x.startsWith("gpos:")));
});

test("wired once, on minutes no other OKX job uses; stamped only when the hour is recorded", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.equal(src.match(/runGlobalPositioning\(env/g).length, 1);
  assert.match(src, /const r = await runGlobalPositioning\(env[\s\S]{0,180}if \(r\.ok\) await stampJob\(env, "gpos"\)/);
  assert.ok(GPOS_RUN_MINUTES.every((m) => m % 5 !== 0 && ![11, 12, 17, 18, 21, 22, 25, 26].includes(m)));
  assert.equal(JOBS.find((j) => j.id === "gpos").alert, undefined, "a line in the digest: nothing trades on it");
});
