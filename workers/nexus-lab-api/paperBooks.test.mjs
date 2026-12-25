// The order books kept each minute and the slippage worked out from them (paperBooks.mjs). Fake KV and socket; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { BOOK_COINS, GIVE_UP_MS, STATE_KEY, SNAP_DAYS, fillsKey, handleBookCosts, readBookCosts, runBookFills, snapBooks, snapKey } from "./paperBooks.mjs";
import { minuteOf } from "../../app/lib/bookCost.mjs";
import { housePaperConfig, HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";

const MIN = 60_000, H = 60 * MIN, T0 = Date.UTC(2026, 11, 25, 18);
const kv = () => ({ m: new Map(), ttl: new Map(), puts: [], fail: () => false, async get(k) { if (this.fail(k)) throw new Error("kv 500"); return this.m.get(k) ?? null; }, async put(k, v, o) { this.puts.push(k); this.ttl.set(k, o?.expirationTtl); this.m.set(k, v); } });
const lock = (_k, fn) => fn();
const run = (env, bots, now) => runBookFills(env, { lock, bots, now });
/** Orderly's socket: every coin's book but WLD's, which it refuses the way it really does. */
const socket = ({ silent = [] } = {}) => async () => { const on = {}; return { addEventListener: (k, f) => { on[k] = f; }, close() {}, send(s) { const m = JSON.parse(s), sym = m.params?.symbol; if (!sym || silent.includes(sym)) return;
  queueMicrotask(() => on.message({ data: JSON.stringify(sym.includes("WLD") ? { id: m.id, success: false, errorMsg: `invalid symbol ${sym}` } : { event: "request", id: m.id, success: true, data: { symbol: sym, bids: [[99.9, 1000]], asks: [[100.1, 1000]] } }) })); } }; };
const trade = (opened, closed, over = {}) => ({ symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 100, exit_price: 100, sl_percent: 2, reason: "SL", opened_at: new Date(opened).toISOString(), closed_at: new Date(closed).toISOString(), ...over });
const books = (bid, ask) => JSON.stringify({ ETH: { b: [[bid, 1000]], a: [[ask, 1000]] } });
async function started() { const env = { LAB_STORE: kv() }; env.LAB_STORE.m.set(snapKey(minuteOf(T0) - 1), books(99, 101)); await run(env, [], T0); return env; }

test("every minute: one key, gone after the longest trade could need it; a delisted coin is refused, not waited for", async () => {
  const env = { LAB_STORE: kv() }, t = Date.now();
  assert.deepEqual(await snapBooks(env, { now: T0, connect: socket() }), { ok: true, n: 10 });
  assert.ok(Date.now() - t < 2000, "WLD's refusal ends the wait");
  const key = snapKey(minuteOf(T0));
  assert.deepEqual(env.LAB_STORE.puts, [key]);
  assert.equal(env.LAB_STORE.ttl.get(key), SNAP_DAYS * 86_400);
  assert.ok(SNAP_DAYS * 24 > 168 + GIVE_UP_MS / H);
  const quiet = await snapBooks(env, { now: T0 + MIN, connect: socket({ silent: ["PERP_BTC_USDC", "PERP_ETH_USDC"] }), timeoutMs: 30 });
  assert.deepEqual(quiet, { ok: false, n: 8 });
  for (const id of Object.keys(HOUSE_PAPER_IDS)) for (const s of housePaperConfig(id).symbols) assert.ok(BOOK_COINS.includes(String(s).replace(/^PERP_|_USDC$/g, "")), `${id} trades ${s}`);
});

test("it counts from the first stored books, prices each leg on its own minute, and never works a trade out twice", async () => {
  const env = { LAB_STORE: kv() };
  assert.deepEqual(await run(env, [], T0), { ok: false, waiting: "no books yet" });
  env.LAB_STORE.m.set(snapKey(minuteOf(T0) - 1), books(99, 101));
  assert.equal((await run(env, [], T0)).since, T0 - MIN);
  env.LAB_STORE.m.set(snapKey(minuteOf(T0 + H)), books(99.9, 100.1));
  env.LAB_STORE.m.set(snapKey(minuteOf(T0 + 2 * H) + 2), books(99.5, 100.5));
  const old = trade(T0 - H, T0 + H), mine = trade(T0 + H + 20_000, T0 + 2 * H + 5_000), bots = [{ axis: "a", rows: [old, mine] }, { axis: "b", unread: true }];
  assert.deepEqual(await run(env, bots, T0 + 3 * H), { ok: true, added: 1, none: 0, errors: [] });
  const [r] = JSON.parse(env.LAB_STORE.m.get(fillsKey("2026Q4")));
  assert.deepEqual([r.in, r.out, r.inAt, r.outAt], [10, 50, T0 + H, T0 + 2 * H + 2 * MIN], "the exit used the nearest minute");
  const n = env.LAB_STORE.puts.length;
  assert.equal((await run(env, bots, T0 + 4 * H)).added, 0);
  assert.equal(env.LAB_STORE.puts.length, n, "nothing written");
  assert.equal((await readBookCosts(env)).byKey.size, 1);
});

test("no book: it waits, then the trade is recorded as left out; a failed read decides nothing", async () => {
  const env = await started(), bots = [{ axis: "a", rows: [trade(T0 + H, T0 + 2 * H)] }];
  assert.equal((await run(env, bots, T0 + 3 * H)).added, 0, "too early to give up");
  env.LAB_STORE.fail = (k) => k.startsWith("pbook:snap:");
  const bad = await run(env, bots, T0 + 9 * H);
  assert.deepEqual([bad.ok, bad.added], [false, 0]);
  env.LAB_STORE.fail = () => false;
  assert.deepEqual(await run(env, bots, T0 + 9 * H), { ok: true, added: 1, none: 1, errors: [] });
  assert.equal(JSON.parse(env.LAB_STORE.m.get(fillsKey("2026Q4")))[0].none, "in");
});

test("a chunk that reads short or not at all stops the run: stored costs are never written over", async () => {
  const env = await started();
  env.LAB_STORE.m.set(STATE_KEY, JSON.stringify({ since: T0, chunks: { "2026Q4": 3 } }));
  await assert.rejects(run(env, [{ axis: "a", rows: [trade(T0, T0 + H)] }], T0 + 9 * H), /3 were stored/);
  await assert.rejects(readBookCosts(env));
  const res = await handleBookCosts(["signals", "book-costs"], new Request("https://x/signals/book-costs"), env, { now: T0 });
  assert.equal(res.status, 503);
});

test("the public route serves the raw costs, one strategy or all", async () => {
  const env = await started();
  env.LAB_STORE.m.set(snapKey(minuteOf(T0 + H)), books(99, 101));
  await run(env, ["a", "ab"].map((axis) => ({ axis, rows: [trade(T0 + H, T0 + H + MIN)] })), T0 + 2 * H);
  const ask = async (...p) => (await handleBookCosts(["signals", "book-costs", ...p], new Request("https://x/"), env, { now: T0 + H + 2 * MIN })).json();
  assert.deepEqual([(await ask()).count, (await ask("a")).count, (await ask()).latestBooks], [2, 1, T0 + H]);
});

test("only the column reads it: no bot, judge, ledger, scoreboard or order path names it", () => {
  const files = [["workers/nexus-lab-api", new Set(["paperBooks.mjs", "routes-story.mjs", "index.js", "lock.mjs", "jobBeats.mjs"])], ["workers/nexus-agent-exec", new Set()], ["workers/nexus-agent-brain", new Set()], ["app/lib", new Set(["bookCost.mjs", "marketStory.mjs", "openBoard.mjs"])]];
  for (const [dir, ok] of files) for (const f of readdirSync(new URL(`../../${dir}/`, import.meta.url)).filter((x) => /\.m?js$/.test(x) && !x.includes(".test."))) {
    if (!ok.has(f)) assert.doesNotMatch(readFileSync(new URL(`../../${dir}/${f}`, import.meta.url), "utf8"), /pbook:|paperBooks|bookCost/, `${dir}/${f}`);
  }
});
