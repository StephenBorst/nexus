// orderlyCrowd.mjs — who holds Orderly's open interest; no network. Run: node --test workers/nexus-lab-api/orderlyCrowd.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { crowdRows, tradersRows, runOrderlyCrowd, readOrderlyCrowd, handleOrderlyCrowd, crowdKey, CROWD_COINS, CROWD_RUN_MINUTES, CROWD_STATE_KEY,
  CROWD_LEASE_MS, MAX_PAGES, PAGE_ROWS, QUERY_URLS, READ_BUDGET_MS, TIMEOUT_MS, TRADERS_OI_URL, TRIES } from "./orderlyCrowd.mjs";
import { ARCHIVE_KEYS } from "./histArchive.mjs";
import { READ_SERIES } from "./registeredReadLive.mjs";
import { JOBS, alertJobs } from "./jobBeats.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { jobAlerts } from "../../app/lib/opsDigest.mjs";

console.error = () => {}; // orderlyGet and the route log their failures; the tests make plenty
const MIN = 60_000, H = 3600_000, T0 = Date.UTC(2026, 11, 26, 6, 2);
const lock = (_k, fn) => fn();
const kv = (m = {}) => ({ m, puts: [], get: async (k) => m[k] ?? null, async put(k, v) { this.puts.push(k); m[k] = v; } });
const pos = (coin, side, notional, address = "0xa", o = {}) => ({ address, account_id: `${address}-acct`, symbol: `PERP_${coin}_USDC`, side, notional: String(notional), mark_price: "100", margin_mode: "CROSS", ...o });
const book = (coins = CROWD_COINS) => coins.flatMap((c) => [pos(c, "LONG", 600, "0xw"), pos(c, "LONG", 400, "0xb"), pos(c, "SHORT", 1000, "0xc")]);
const tr = (coins = CROWD_COINS) => coins.map((c) => ({ symbol: `PERP_${c}_USDC`, long_oi: 10.5, short_oi: -4 }));
const res = (body, status = 200) => ({ ok: status < 400, status, headers: { get: () => null }, json: async () => body, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
const page = (rows, total = rows.length, next_cursor = null) => res({ success: true, data: { rows, total_positions: total, next_cursor } });

function net({ positions = () => page(book()), traders = () => res({ success: true, data: { rows: tr() } }) } = {}) {
  const calls = { pos: [], tr: 0 };
  return { calls, fetchImpl: async (url, init) => {
    assert.ok(init?.signal instanceof AbortSignal, "every request can be cut off");
    if (url === TRADERS_OI_URL) return traders(++calls.tr);
    assert.ok(QUERY_URLS.includes(url)); assert.equal(init.method, "POST");
    const body = JSON.parse(init.body);
    assert.deepEqual([body.type, body.limit], ["platformPositions", PAGE_ROWS]);
    calls.pos.push({ url, cursor: body.cursor ?? null });
    return positions(calls.pos.length, body);
  } };
}
const run = (k, now = T0, n = net(), o = {}) => runOrderlyCrowd({ NEXUS_AGENT: k }, { lock, clock: () => now, fetchImpl: n.fetchImpl, sleep: async () => {}, random: () => 0, ...o });
const rowsOf = (k, s, c, q = "2026Q4") => JSON.parse(k.m[crowdKey(s, c, q)] || "[]");
const get = async (k, path, now = T0) => { const r = await handleOrderlyCrowd(path.split("?")[0].split("/"), new Request(`https://og.nexustradinglabs.com/${path}`), { NEXUS_AGENT: k }, { now }); return { status: r.status, body: await r.json() }; };

test("shares: one wallet's accounts are added up, each side on its own; the biggest three", () => {
  const rows = [pos("BTC", "LONG", 300, "0xa"), pos("BTC", "LONG", 200, "0xa", { account_id: "other-builder" }), pos("BTC", "LONG", 250, "0xb"), pos("BTC", "LONG", 150, "0xc"), pos("BTC", "LONG", 100, "0xd"),
    pos("BTC", "SHORT", 900, "0xa"), pos("BTC", "SHORT", 100, "0xb"), pos("ETH", "LONG", 5), pos("BTC", "LONG", 9e9, "0xz", { symbol: "PERP_BTC_USDC_mythos" })];
  const r = crowdRows(rows, ["BTC", "ETH", "SOL"], 7);
  assert.deepEqual(r.rows.BTC, { t: 7, mark: 100, long: 1000, short: 1000, nl: 4, ns: 2, l1: 0.5, l3: 0.9, s1: 0.9, s3: 1 });
  assert.deepEqual([r.rows.ETH.short, r.rows.ETH.ns, r.rows.ETH.s1, r.rows.ETH.s3], [0, 0, null, null], "a share of nothing isn't 0%");
  assert.deepEqual([r.unlisted, r.bad], [["SOL"], []]);
  assert.equal(crowdRows([pos("BTC", "LONG", 5, null)], ["BTC"], 7).rows.BTC.nl, 1, "no address: the account stands in for the wallet");
  for (const o of [{ notional: null }, { notional: "x" }, { side: "?" }, { mark_price: "" }, { address: null, account_id: null }])
    assert.deepEqual(crowdRows([...rows, pos("BTC", "LONG", 50, "0xe", o)], ["BTC"], 7).bad, ["BTC"], "one unusable position is never a quiet undercount");
});

test("traders: the short side comes negative and is kept positive; unread is never 0", () => {
  const r = tradersRows([{ symbol: "PERP_BTC_USDC", long_oi: 2, short_oi: -3 }, { symbol: "PERP_ETH_USDC", long_oi: 0, short_oi: 0 }, { symbol: "PERP_SOL_USDC", long_oi: null, short_oi: -1 }, { symbol: "PERP_ARB_USDC", long_oi: 1, short_oi: 1 }], ["BTC", "ETH", "SOL", "ARB", "WLD"], 7);
  assert.deepEqual(r, { rows: { BTC: { t: 7, long: 2, short: 3 }, ETH: { t: 7, long: 0, short: 0 } }, unlisted: ["WLD"], bad: ["SOL", "ARB"] });
});

test("one row a coin an hour in both series; the hour's later runs ask nothing; no address is stored", async () => {
  const k = kv(), a = net(), r = await run(k, T0, a);
  assert.deepEqual([r.ok, r.added, r.errors], [true, { pos: CROWD_COINS.length, tr: CROWD_COINS.length }, []]);
  assert.deepEqual(rowsOf(k, "pos", "BTC"), [{ t: T0, mark: 100, long: 1000, short: 1000, nl: 2, ns: 1, l1: 0.6, l3: 1, s1: 1, s3: 1 }]);
  assert.deepEqual(rowsOf(k, "tr", "BTC"), [{ t: T0, long: 10.5, short: 4 }]);
  assert.equal(k.puts.at(-1), CROWD_STATE_KEY, "the state is written last");
  assert.ok(!JSON.stringify(k.m).includes("0x"));
  const b = net(), puts = k.puts.length;
  assert.deepEqual(await run(k, T0 + 7 * MIN, b), { ok: true, skipped: "nothing due" });
  assert.deepEqual([b.calls.pos.length, b.calls.tr, k.puts.length], [0, 0, puts]);
  await run(k, T0 + H);
  assert.deepEqual(rowsOf(k, "pos", "BTC").map((x) => x.t), [T0, T0 + H]);
});

test("a long list is read to its end; a list we can't finish, or that comes up short, is no reading at all", async () => {
  const all = book(), k = kv();
  const two = net({ positions: (_n, b) => (b.cursor ? page(all.slice(25), all.length) : page(all.slice(0, 30), all.length, "next")) }); // 5 rows on both pages
  assert.equal((await run(k, T0, two)).ok, true);
  assert.deepEqual(two.calls.pos.map((c) => c.cursor), [null, "next"]);
  assert.equal(rowsOf(k, "pos", "BTC")[0].long, 1000, "a position seen on two pages counts once");
  for (const positions of [() => page(all.slice(0, 30), all.length), () => page(all, all.length, "forever"), () => page([], 0), () => page(all, null)]) {
    const x = kv(), n = net({ positions }), r = await run(x, T0, n);
    assert.deepEqual([r.ok, r.added], [false, { pos: 0, tr: CROWD_COINS.length }]);
    assert.ok(n.calls.pos.length <= MAX_PAGES && /^positions: /.test(r.errors[0]));
    assert.ok(!x.puts.some((p) => p.startsWith("orpos:pos:")));
  }
});

test("Cloudflare's 403 page and a 429 are asked again on the other hostname; what still fails stores nothing", async () => {
  const k = kv(), flaky = net({ positions: (n) => (n === 1 ? res("<html>Just a moment", 403) : n === 2 ? res({}, 429) : page(book())) });
  assert.equal((await run(k, T0, flaky)).ok, true);
  assert.deepEqual(flaky.calls.pos.map((c) => c.url), [QUERY_URLS[0], QUERY_URLS[1], QUERY_URLS[0]]);
  const before = { ...k.m };
  for (const positions of [() => res("<html>", 403), () => { throw new Error("aborted due to timeout"); }, () => res({ success: false, code: "X" }), () => res({ message: "down" }, 503)]) {
    const n = net({ positions, traders: positions }), r = await run(k, T0 + H, n);
    assert.equal(r.ok, false);
    assert.ok(r.errors.length === 2 && n.calls.pos.length <= TRIES);
    assert.equal(k.m[crowdKey("pos", "BTC", "2026Q4")], before[crowdKey("pos", "BTC", "2026Q4")]);
  }
  const { body } = await get(k, "intel/orderly-positioning", T0 + 3 * H);
  assert.deepEqual([body.coins.BTC.positions.at, body.coins.BTC.positions.ageMin, body.coins.BTC.positions.stale], [T0, 180, true]);
});

test("a slow Orderly: the run is cut off inside its lease, and stores nothing for that series", async () => {
  assert.ok(READ_BUDGET_MS + 15_000 < CROWD_LEASE_MS); // the waits between tries are the only time spent past the budget
  const k = kv(); let at = T0;
  const n = net({ positions: () => { at += TIMEOUT_MS; throw new Error("aborted due to timeout"); } });
  const all = net({ positions: (i) => { at += 60_000; return page(book(), CROWD_COINS.length * 3, `c${i}`); } });
  const r = await run(k, T0, n, { clock: () => at });
  assert.deepEqual([r.ok, r.added.pos, n.calls.pos.length], [false, 0, 4]);
  at = T0 + H;
  assert.match((await run(k, T0, all, { clock: () => at })).errors[0], /out of time/);
  assert.equal(all.calls.pos.length, 3);
});

test("one series failing never costs the other, and the next run asks only for the missing one", async () => {
  const k = kv(), r = await run(k, T0, net({ traders: () => res("<html>", 403) }));
  assert.deepEqual([r.ok, r.added], [false, { pos: CROWD_COINS.length, tr: 0 }]);
  const n = net(), again = await run(k, T0 + 7 * MIN, n);
  assert.deepEqual([again.ok, again.added, n.calls.pos.length], [true, { tr: CROWD_COINS.length }, 0]);
  assert.deepEqual([rowsOf(k, "pos", "ETH")[0].t, rowsOf(k, "tr", "ETH")[0].t], [T0, T0 + 7 * MIN], "each row carries its own time");
});

test("one coin's bad numbers: the others are kept, the hour isn't done, the first reading is never rewritten; a delisted coin is no failure", async () => {
  const k = kv(), bad = book().map((p) => (p.symbol === "PERP_SOL_USDC" ? { ...p, mark_price: null } : p));
  const r = await run(k, T0, net({ positions: () => page(bad) }));
  assert.deepEqual([r.ok, r.added.pos, r.errors], [false, CROWD_COINS.length - 1, ["no usable numbers for SOL"]]);
  await run(k, T0 + 7 * MIN);
  assert.deepEqual([rowsOf(k, "pos", "SOL")[0].t, rowsOf(k, "pos", "BTC").map((x) => x.t)], [T0 + 7 * MIN, [T0]]);
  const left = CROWD_COINS.filter((c) => c !== "WLD"), gone = net({ positions: () => page(book(left)), traders: () => res({ success: true, data: { rows: tr(left) } }) });
  assert.equal((await run(k, T0 + H, gone)).ok, true);
  assert.deepEqual((await get(k, "intel/orderly-positioning", T0 + H)).body.unlisted, { positions: ["WLD"], traders: ["WLD"] });
});

test("a chunk that is unread, or shorter than what was stored, is never written over; nor is a corrupt state", async () => {
  const k = kv(), key = crowdKey("pos", "BTC", "2026Q4");
  await run(k, T0); await run(k, T0 + H);
  const full = k.m[key];
  for (const v of ["{}", "not json", JSON.stringify(JSON.parse(full).slice(0, 1))]) {
    k.m[key] = v;
    const r = await run(k, T0 + 2 * H);
    assert.equal(r.ok, false); assert.equal(k.m[key], v);
  }
  k.m[key] = full;
  assert.equal((await run(k, T0 + 2 * H + MIN)).ok, true);
  assert.equal(rowsOf(k, "pos", "BTC").length, 3);
  const broken = kv({ [CROWD_STATE_KEY]: "{}" });
  await assert.rejects(run(broken), /corrupt/);
  assert.deepEqual(broken.puts, []);
  await assert.rejects(runOrderlyCrowd({ NEXUS_AGENT: kv() }), /lease/);
});

test("a new quarter starts a new chunk, and a reader gets both as one series", async () => {
  const k = kv(), end = Date.UTC(2026, 11, 31, 23, 2);
  await run(k, end); await run(k, end + H);
  assert.deepEqual([rowsOf(k, "pos", "SOL").length, rowsOf(k, "pos", "SOL", "2027Q1").length], [1, 1]);
  assert.deepEqual((await readOrderlyCrowd(k, "tr", "SOL")).map((r) => r.t), [end, end + H]);
  assert.deepEqual((await readOrderlyCrowd(k, "tr", "SOL", { from: end + 1 })).map((r) => r.t), [end + H]);
  assert.deepEqual(await readOrderlyCrowd(k, "pos", "NOPE"), []);
});

test("the route: last readings, one coin's two series, one unread is named and the other served", async () => {
  const k = kv();
  assert.equal((await get(k, "intel/orderly-positioning")).body.coins.BTC.positions, null, "nothing recorded yet is null, never 0");
  await run(k, T0 - 40 * 24 * H); await run(k, T0);
  const { body } = await get(k, "intel/orderly-positioning");
  assert.deepEqual(body.coins.BTC.positions, { at: T0, ageMin: 0, stale: false, mark: 100, long: { usd: 1000, wallets: 2, top1: 0.6, top3: 1 }, short: { usd: 1000, wallets: 1, top1: 1, top3: 1 } });
  assert.deepEqual(body.coins.BTC.traders, { at: T0, ageMin: 0, stale: false, longCoins: 10.5, shortCoins: 4 });
  const count = async (q) => (await get(k, `intel/orderly-positioning/btc${q}`)).body.positions.length;
  assert.deepEqual([await count(""), await count("?days=60"), await count("?days=x")], [1, 2, 1]);
  assert.equal((await get(k, "intel/orderly-positioning/NOPE")).status, 404);
  k.m[crowdKey("tr", "BTC", "2026Q4")] = "broken";
  const one = await get(k, "intel/orderly-positioning/BTC");
  assert.deepEqual([one.status, one.body.traders, one.body.unread, one.body.positions.length], [200, null, ["traders"], 1]);
  k.m[CROWD_STATE_KEY] = "broken";
  assert.equal((await get(k, "intel/orderly-positioning")).status, 503);
});

test("no strategy, grader, bot or archive touches it, and it writes only its own keys", async () => {
  const root = new URL("../../", import.meta.url);
  const users = ["app", "workers"].flatMap((d) =>
    readdirSync(new URL(d, root), { recursive: true }).map(String).filter((f) => /\.(mjs|js|ts|tsx)$/.test(f) && !f.includes("node_modules") && !/\.test\.mjs$/.test(f))
      .filter((f) => /orderlyCrowd|orderly-positioning|orpos/.test(readFileSync(new URL(`${d}/${f}`, root), "utf8"))).map((f) => `${d}/${f}`)).sort();
  assert.deepEqual(users, ["index.js", "jobBeats.mjs", "lock.mjs", "orderlyCrowd.mjs"].map((f) => `workers/nexus-lab-api/${f}`));
  assert.ok(![...ARCHIVE_KEYS, ...Object.values(READ_SERIES).map((keyOf) => keyOf("BTC"))].some((x) => x.startsWith("orpos:")));
  const k = kv();
  await run(k);
  assert.ok(k.puts.length === 2 * CROWD_COINS.length + 1 && k.puts.every((x) => x.startsWith("orpos:")));
});

test("wired once, on minutes no other job has; stamped only when the hour is recorded; a stall alerts the owner once, then says it's back", () => {
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.equal(src.match(/runOrderlyCrowd\(env/g).length, 1);
  assert.match(src, /const r = await runOrderlyCrowd\(env[\s\S]{0,180}if \(r\.ok\) await stampJob\(env, "orpos"\)/);
  const taken = readdirSync(new URL(".", import.meta.url)).filter((f) => /\.mjs$/.test(f) && !/test|orderlyCrowd/.test(f))
    .flatMap((f) => [...readFileSync(new URL(f, import.meta.url), "utf8").matchAll(/_RUN_MINUTES? = (?:Object\.freeze\(\[)?([\d, ]+)/g)].flatMap((m) => m[1].split(",").map(Number)));
  assert.ok(taken.length > 10 && CROWD_RUN_MINUTES.every((m) => m % 5 !== 0 && !taken.includes(m)));
  assert.equal(LOCK_KEYS.orderlyCrowd(), "orpos:run");
  const at = (h) => alertJobs({ ...Object.fromEntries(JOBS.map((j) => [j.id, T0])), orpos: T0 - h * H }, T0);
  assert.equal(at(2).find((j) => j.id === "orpos").late, false);
  assert.match(jobAlerts([], at(4))[0].text, /wallet-concentration recorder hasn't finished a run in 4h\. Orderly keeps no past/);
  assert.deepEqual(jobAlerts(["orpos"], at(4)), []);
  assert.match(jobAlerts(["orpos"], at(0))[0].text, /running again/);
});
