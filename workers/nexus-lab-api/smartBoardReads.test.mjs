// A failed fetch on the Smart Money board is never "this wallet is flat" (borst 2026-12-22). No network: fetch is stubbed.
// Run: node --test workers/nexus-lab-api/smartBoardReads.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { warmBoard, handleSmart } from "./routes-smart.mjs";
import { CARRY_MAX_MS, LAST_GOOD_KEY } from "./smartBoardReads.mjs";

const H = 3600_000, T0 = Date.UTC(2026, 11, 22, 4, 17);
const SEED = Array.from({ length: 10 }, (_, i) => ({ a: `0x${String(i).repeat(40)}`, p: 1000 - i, r: 0.1 }));
const kv = (m = {}) => ({ m, puts: [], bad: new Set(),
  async get(k) { if (this.bad.has(k)) throw new Error("kv down"); return m[k] ?? null; },
  async put(k, v, o) { this.puts.push([k, o]); m[k] = v; } });
const envOf = () => ({ LAB_STORE: kv({ "sm:watch": JSON.stringify({ seed: SEED }), "sm:orderly_coins": JSON.stringify(["BTC", "ETH"]) }), NEXUS_AGENT: kv() });
const hlState = (positions) => ({ marginSummary: { accountValue: "5000" }, assetPositions: positions.map(([coin, szi]) => ({ position: { coin, szi: String(szi), positionValue: "50000", entryPx: "100" } })) });
const ordRow = (i, coin, holding) => ({ address: `0x${"abcdef"[i].repeat(40)}`, account_id: `acc${i}`, symbol: `PERP_${coin}_USDC`, holding, holding_value: holding * 90000, total_realized_pnl: "100", average_entry_price: "90000" });

// Every HL wallet long BTC; two Orderly wallets long BTC → 12 long, always. `hl` / `ord` say who fails.
async function run(env, at, { hl = () => false, ord = false, positions = [["BTC", 1]], reply } = {}) {
  const realFetch = globalThis.fetch, realNow = Date.now, realErr = console.error;
  const tries = {};
  Date.now = () => at; console.error = () => {};
  globalThis.fetch = async (url, init) => {
    const u = String(url), res = (b, status = 200) => new Response(JSON.stringify(b), { status });
    if (u.includes("orderly-dashboard")) return ord === "empty" ? res({ data: { rows: [] } }) : ord ? res({}, 503) : res({ data: { rows: [ordRow(0, "BTC", 1), ordRow(1, "BTC", 1)] } });
    if (u.includes("hyperliquid")) {
      const a = JSON.parse(init.body).user; tries[a] = (tries[a] || 0) + 1;
      if (hl(a, tries[a])) return reply ? res(reply) : res({}, 429);
      return res(hlState(positions));
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  try { return { board: await warmBoard(env, { sleep: async () => {}, now: at }), tries }; }
  finally { globalThis.fetch = realFetch; Date.now = realNow; console.error = realErr; }
}
const hist = (env) => JSON.parse(env.NEXUS_AGENT.m["sm:hist:BTC"] || "[]").map((r) => r.long);
const feed = (env) => JSON.parse(env.LAB_STORE.m["sm:ord:events"] || "[]");
const three = new Set(SEED.slice(0, 3).map((s) => s.a));

test("three wallets failing for an hour no longer swing the count by three", async () => {
  const env = envOf();
  await run(env, T0);
  const { board } = await run(env, T0 + H, { hl: (a) => three.has(a) });
  await run(env, T0 + 2 * H);
  assert.deepEqual(hist(env), [12, 12, 12]);
  assert.equal(board.carried, 3);
  assert.equal(board.unread, undefined);
  const t = board.traders.find((x) => x.address === SEED[0].a);
  assert.deepEqual([t.accountValue, t.positions.length, t.carriedFrom], [5000, 1, T0], "its last good reading, dated");
  assert.equal(JSON.parse(env.NEXUS_AGENT.m["sm:hist:BTC"])[1].carried, 3, "the row says how many were carried");
});

test("any mix of failures: a recorded count is the true one or there is no row", async () => {
  const env = envOf(); let seed = 7, rows = 0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 200; i++) {
    const p = rnd(), down = new Set(SEED.filter(() => rnd() < p * 0.9).map((s) => s.a));
    await run(env, T0 + i * H, { hl: (a) => down.has(a), ord: rnd() < 0.3 });
  }
  rows = hist(env);
  assert.ok(rows.length > 60 && rows.length < 200, String(rows.length));
  assert.ok(rows.every((n) => n === 12));
  assert.deepEqual(feed(env), [], "and nobody was reported opening or closing");
});

test("a wallet that answers with no positions IS flat, at once", async () => {
  const env = envOf();
  await run(env, T0);
  const { board } = await run(env, T0 + H, { positions: [] });
  assert.equal(hist(env).at(-1), 2);
  assert.equal(board.carried, undefined);
});

test("a blip is retried; a 200 without a position list is a failure, not a flat wallet", async () => {
  const env = envOf();
  const a = await run(env, T0, { hl: (_a, n) => n === 1 });
  assert.equal(a.board.carried, undefined);
  assert.equal(a.tries[SEED[0].a], 2);
  await run(env, T0 + H, { hl: (x) => three.has(x), reply: { error: "busy" } });
  assert.deepEqual(hist(env), [12, 12]);
});

test("past the carry limit, or with nothing to carry, the hour is skipped: no row, no consensus, short cache", async () => {
  const env = envOf();
  const first = await run(env, T0, { hl: (a) => three.has(a) });
  assert.deepEqual(first.board.unread, [...three]);
  assert.equal(env.NEXUS_AGENT.m["sm:consensus"], undefined);
  assert.deepEqual(env.LAB_STORE.puts.find(([k]) => k === "sm:board:v5")[1], { expirationTtl: 60 });
  await run(env, T0 + H);
  const before = env.NEXUS_AGENT.m["sm:consensus"];
  await run(env, T0 + H + CARRY_MAX_MS, { hl: (a) => three.has(a) });
  assert.deepEqual(hist(env), [12, 12], "exactly at the limit still carries");
  await run(env, T0 + 2 * H + CARRY_MAX_MS, { hl: (a) => three.has(a) });
  assert.deepEqual(hist(env), [12, 12], "a carried reading never renews its own age");
  assert.equal(env.NEXUS_AGENT.m["sm:consensus"], before, "the stored consensus is left to expire, not rewritten");
});

test("an unread Orderly ranking: no mass CLOSE then OPEN in the feed, positions carried", async () => {
  for (const ord of [true, "empty"]) {
    const env = envOf();
    await run(env, T0);
    await run(env, T0 + H, { ord });
    await run(env, T0 + 2 * H);
    assert.deepEqual(hist(env), [12, 12, 12]);
    assert.deepEqual(feed(env), []);
  }
});

test("the tracked list unread: the 24 static wallets are never swapped in for an hour", async () => {
  const env = envOf();
  await run(env, T0);
  env.LAB_STORE.bad.add("sm:watch");
  const { board, tries } = await run(env, T0 + H);
  assert.deepEqual([Object.keys(tries).length, board.unread], [0, ["tracked wallet list"]]);
  assert.deepEqual(hist(env), [12]);
  env.LAB_STORE.bad.clear();
  await run(env, T0 + 2 * H, { hl: (a) => three.has(a) });
  assert.deepEqual(hist(env), [12, 12], "and the last good readings survived that hour");
});

test("an unreadable last-good record isn't replaced by a partial one", async () => {
  const env = envOf();
  await run(env, T0);
  const kept = env.LAB_STORE.m[LAST_GOOD_KEY];
  env.LAB_STORE.bad.add(LAST_GOOD_KEY);
  await run(env, T0 + H, { hl: (a) => three.has(a) });
  assert.equal(env.LAB_STORE.m[LAST_GOOD_KEY], kept);
  assert.deepEqual(hist(env), [12]);
});

test("the /smart/board route builds through the same reads", () => {
  const src = readFileSync(new URL("./routes-smart.mjs", import.meta.url), "utf8");
  assert.equal(typeof handleSmart, "function");
  assert.equal((src.match(/type: "clearinghouseState"/g) || []).length, 1, "one wallet read");
  assert.equal((src.match(/\bbuildBoard\(env/g) || []).length, 3, "defined once, used by the cron and the route");
  assert.ok(!/positions: \[\] \};/.test(src));
});
