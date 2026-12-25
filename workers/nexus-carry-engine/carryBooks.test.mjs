// The two paper books: one difference, one clock, one start, and neither can stop the other.
// node --test workers/nexus-carry-engine/carryBooks.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import worker from "./index.js";
import { SECTORS, buildTargetBook, keepUnlessBetter, sectorMap, bookIsNeutral } from "./carryBasket.mjs";
import { freshState, stepPaper, slotOf } from "./carryPaper.mjs";
import { runLive } from "./carryLiveExec.mjs";
import { BOOKS, EPOCH, REBALANCE_UTC_HOUR, START_KEY, bookConfig } from "./carryBooks.mjs";

const H = 3600_000, DAY = 24 * H, T0 = Date.parse("2026-12-25T19:00:31Z"), TOKEN = "t".repeat(20);
const COINS = Object.values(SECTORS).flat(), LOW = "carry:state:low-turnover", HOUR1 = REBALANCE_UTC_HOUR;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 1e-4, `${m}: ${a} vs ${b}`);
const dice = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** The deployed worker on a made-up market, a made-up clock and a KV that can be told to fail. */
function rig(t, { seed = 11, quotes = true } = {}) {
  const rnd = dice(seed), m = {}, asked = [], bad = { get: () => false, put: () => false };
  const env = { CARRY_ADMIN_TOKEN: TOKEN, CARRY: {
    get: async (k) => { if (bad.get(k)) throw new Error("KV get down"); return m[k] ?? null; },
    put: async (k, v) => { if (bad.put(k)) throw new Error("KV put down"); m[k] = v; },
    delete: async (k) => { delete m[k]; } } };
  const x = { env, m, asked, bad, quotes, now: T0, mark: Object.fromEntries(COINS.map((c) => [c, 1 + rnd() * 100])), rate: Object.fromEntries(COINS.map((c) => [c, (rnd() - 0.5) / 500])) };
  x.move = () => { for (const c of COINS) { x.mark[c] *= 1 + (rnd() - 0.5) / 50; x.rate[c] += (rnd() - 0.5) / 4000; } };
  const real = { fetch: globalThis.fetch, now: Date.now, error: console.error, log: console.log };
  t.after(() => { globalThis.fetch = real.fetch; Date.now = real.now; console.error = real.error; console.log = real.log; });
  console.error = console.log = () => {}; Date.now = () => x.now;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url); asked.push({ host: u.host, path: u.pathname, method: init.method || "GET", headers: Object.keys(init.headers || {}).join().toLowerCase() });
    if (u.host.startsWith("ws-")) {
      if (!x.quotes) throw new Error("socket refused");
      const on = {};
      return { webSocket: { accept() {}, close() {}, addEventListener: (k, f) => { on[k] = f; }, send: (s) => { const { params } = JSON.parse(s), p = x.mark[params.symbol.slice(5, -5)];
        queueMicrotask(() => on.message({ data: JSON.stringify({ event: "request", data: { symbol: params.symbol, bids: [[p * 0.999, 5]], asks: [[p * 1.001, 5]] } }) })); } } };
    }
    const rows = COINS.map((c) => ({ symbol: `PERP_${c}_USDC`, mark_price: x.mark[c], last_funding_rate: x.rate[c], funding_period: 8, open_interest: 10, "24h_amount": 1000 }));
    return { ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify({ success: true, data: { rows } }) };
  };
  x.cron = async (cron = "0 * * * *") => { let p; await worker.scheduled({ cron }, env, { waitUntil: (q) => { p = q; } }); await p; };
  x.read = async (path) => (await worker.fetch(new Request(`https://x${path}`), env)).json();
  x.state = (k = "carry:state") => JSON.parse(m[k]);
  return x;
}

test("book 1 holds the target book, always: its switch threshold is 0 and that is the default", () => {
  assert.equal(BOOKS[0].minSwitchBps, 0);
  assert.equal(stepPaper(freshState(), { funding: {}, mark: {} }, T0).state.config.minSwitchBps, 0, "left out = 0");
  const rnd = dice(5), mark = Object.fromEntries(COINS.map((c) => [c, 10]));
  let s = freshState(bookConfig(BOOKS[0], { capital: 1000 }));
  for (let d = 0; d < 300; d++) {
    const funding = Object.fromEntries(COINS.map((c) => [c, Math.round((rnd() - 0.5) * 20) / 1e5])); // coarse on purpose: many ties
    s = stepPaper(s, { funding, mark }, T0 + d * DAY).state;
    assert.deepEqual(s.book.legs.map((l) => [l.symbol, l.side, l.notional]), buildTargetBook(funding, sectorMap(), { capital: 1000 }).legs.map((l) => [l.symbol, l.side, l.notional]), `day ${d}`);
  }
});

test("the switch rule: 2 bps better is enough, less is not, on both sides", () => {
  const sm = { A: "S", B: "S", C: "S", D: "S" }, held = [{ sector: "S", side: 1, symbol: "A" }, { sector: "S", side: -1, symbol: "D" }];
  const pick = (f, h = held, min = 2) => keepUnlessBetter(buildTargetBook(f, sm, { capital: 100 }), h, f, min).map((l) => l.symbol).join("");
  assert.equal(pick({ A: 0.0003, B: 0.0001, C: 0.0006, D: 0.0006 }), "BD", "exactly 2 bps better: switch");
  assert.equal(pick({ A: 0.0003, B: 0.00010001, C: 0.0006, D: 0.0006 }), "AD", "a hair less: keep");
  assert.equal(pick({ A: 0, B: 0.0001, C: 0.0008, D: 0.0006 }), "AC", "a short wants the higher rate");
  assert.equal(pick({ A: 0, B: 0.0001, C: 0.00079, D: 0.0006 }), "AD");
  assert.equal(pick({ A: 0.0003, B: 0.00029, C: 0.0006, D: 0.0006 }, held, 0), "BD", "0 = always the target");
  assert.equal(pick({ B: 0.0001, C: 0.0002, D: 0.0006 }), "BD", "a held coin with no funding can't be compared: replaced");
  assert.equal(pick({ A: 0.0009, B: 0.0008, C: 0.0008, D: 0.0001 }, [{ sector: "S", side: 1, symbol: "A" }, { sector: "S", side: -1, symbol: "D" }]), "DA", "never one coin on both sides");
  assert.throws(() => keepUnlessBetter(buildTargetBook({ A: 0, B: 1, C: 2, D: 3 }, sm, { perSide: 2 }), [], {}, 2), /perSide 1/);
});

test("400 random days: every kept coin was within 2 bps, every new one at least 2 better, always neutral, less turnover", () => {
  const rnd = dice(9), mark = Object.fromEntries(COINS.map((c) => [c, 10])), rate = Object.fromEntries(COINS.map((c) => [c, (rnd() - 0.5) / 1000]));
  let [a, b] = BOOKS.map((k) => freshState(bookConfig(k, { capital: 1000 })));
  for (let d = 0; d < 400; d++) {
    for (const c of COINS) rate[c] += (rnd() - 0.5) / 8000;
    const funding = { ...rate }, had = new Map(b.book.legs.map((l) => [l.sector + l.side, l.symbol]));
    [a, b] = [a, b].map((s) => stepPaper(s, { funding, mark }, T0 + d * DAY).state);
    assert.ok(bookIsNeutral(b.book.legs).neutral);
    assert.equal(new Set(b.book.legs.map((l) => l.symbol)).size, 12);
    const want = new Map(a.book.legs.map((l) => [l.sector + l.side, l.symbol]));
    for (const l of b.book.legs) {
      const was = had.get(l.sector + l.side), gain = (from, to) => l.side * (funding[from] - funding[to]) * 1e4;
      const bothTarget = [1, -1].every((s) => b.book.legs.some((q) => q.sector === l.sector && q.side === s && q.symbol === want.get(l.sector + s)));
      if (was === l.symbol) assert.ok(gain(was, want.get(l.sector + l.side)) < 2 + 1e-6, `kept ${was} on day ${d}`);
      else if (was) assert.ok(gain(was, l.symbol) >= 2 - 1e-6 || bothTarget, `took ${l.symbol} on day ${d}`);
    }
  }
  assert.ok(b.cumTurnover < a.cumTurnover / 2, `${b.cumTurnover} vs ${a.cumTurnover}`);
});

test("only the switch rule differs, and it is what the rule page froze", () => {
  const [a, b] = BOOKS.map((k) => bookConfig(k, { capital: 1000, perSide: 1, makerFeeBps: 1.5, minFundingSpread: 0 }));
  assert.deepEqual({ ...b, minSwitchBps: 0 }, a);
  assert.deepEqual([b.minSwitchBps, b.rebalanceUtcHour, a.rebalanceUtcHour], [2, 1, 1]);
  const doc = readFileSync(new URL("../../docs/research/carry-low-turnover.md", import.meta.url), "utf8");
  assert.match(doc, /at least \*\*2 bps per 8 hours\*\* better/); assert.match(doc, /no minimum hold/i); assert.match(doc, /\*\*01:00 UTC\*\*/); assert.match(doc, new RegExp(EPOCH));
  const toml = readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8");
  for (const line of ['CARRY_CAPITAL = "1000"', 'CARRY_PERSIDE = "1"', 'CARRY_MAKER_BPS = "1.5"']) assert.ok(toml.includes(line), line);
});

test("the clock: 90 days of early and late timers rebalance at 01:00 UTC, once a day; the old rule drifted", () => {
  const run = (config, skip = () => false) => {
    const rnd = dice(3), at = [], mark = Object.fromEntries(COINS.map((c) => [c, 10])), funding = Object.fromEntries(COINS.map((c, i) => [c, i / 1e5]));
    let s = freshState(config);
    for (let h = 0; h < 90 * 24; h++) {
      const now = Date.parse("2026-12-25T19:00:00Z") + h * H + Math.round((rnd() - 0.2) * 40_000); // 8 s early to 32 s late
      if (skip(h)) continue;
      const r = stepPaper(s, { funding, mark }, now); s = r.state;
      if (r.tick.rebalanced) at.push(new Date(Math.round(now / H) * H).toISOString());
    }
    return at;
  };
  const fixed = run(bookConfig(BOOKS[0], {}));
  assert.equal(fixed[0], "2026-12-25T19:00:00.000Z", "opens at once");
  assert.ok(fixed.slice(1).every((x) => x.endsWith("T01:00:00.000Z")));
  assert.equal(new Set(fixed.map((x) => x.slice(0, 10))).size, fixed.length); assert.equal(fixed.length, 91);
  const missed = run(bookConfig(BOOKS[1], {}), (h) => h === 30); // the 01:00 tick of the second day never ran
  assert.deepEqual(missed.slice(1, 4), ["2026-12-26T01:00:00.000Z", "2026-12-27T02:00:00.000Z", "2026-12-28T01:00:00.000Z"], "taken an hour late, back on time the next day");
  assert.ok(new Set(run({ rebalanceHours: 24 }).map((x) => x.slice(11, 13))).size > 3, "24h since the last one wanders");
  assert.equal(slotOf(Date.parse("2027-01-01T00:54:59Z"), HOUR1) + 1, slotOf(Date.parse("2027-01-01T00:55:00Z"), HOUR1));
});

test("the restart: both open on one snapshot at one time, and the record before is kept", async (t) => {
  const x = rig(t);
  const old = { ...freshState({ capital: 1000 }), epoch: "2026-12-24", startedTs: 5, lastTickTs: T0 - H, lastRebalTs: T0 - H, equityCurve: [{ t: 5, equity: 1001, funding: 0, price: 1 }] };
  x.m["carry:state"] = JSON.stringify(old); x.m["carry:archive:2026-12-24"] = "the first record";
  await x.cron();
  const a = x.state(), b = x.state(LOW);
  assert.deepEqual([a.startedTs, b.startedTs, a.epoch, b.epoch], [T0, T0, EPOCH, EPOCH]);
  assert.deepEqual(a.book, b.book); assert.equal(a.book.legs.length, 12); assert.equal(a.rebalances, 1);
  assert.equal(x.m[`carry:archive:${EPOCH}`], JSON.stringify(old)); assert.equal(x.m["carry:archive:2026-12-24"], "the first record");
  x.now += H; x.move(); await x.cron();
  assert.equal(x.state().startedTs, T0, "one restart only"); assert.equal(x.state(LOW).equityCurve.length, 2);
});

test("a book that couldn't start with the other opens on the same snapshot an hour later", async (t) => {
  const x = rig(t);
  x.bad.put = (k) => k === LOW;
  await x.cron();
  assert.equal(x.state().book.legs.length, 12); assert.equal(x.m[LOW], undefined);
  const opened = x.state().book.legs.map((l) => [l.symbol, l.side, l.entryPx, l.entryTs]);
  x.bad.put = () => false; x.now += H; x.move(); await x.cron();
  const a = x.state(), b = x.state(LOW);
  assert.deepEqual(b.book.legs.map((l) => [l.symbol, l.side, l.entryPx, l.entryTs]), opened);
  assert.equal(b.startedTs, a.startedTs); near(b.equityCurve.at(-1).equity, a.equityCurve.at(-1).equity, "and has caught up");
  assert.ok(b.day.fills.every((f) => f.spreadBps === null && f.vol24h === null), "nobody read that quote: null");
  // the start itself can't be stored: neither opens, so they can't open apart
  const y = rig(t); y.bad.put = (k) => k === START_KEY; await y.cron();
  assert.deepEqual([y.m["carry:state"], y.m[LOW]], [undefined, undefined]);
});

test("each book fails alone, and a record that can't be read is never written over", async (t) => {
  for (const [hurt, fine] of [["carry:state", LOW], [LOW, "carry:state"]]) {
    for (const how of ["broken", "unread", "unsaved"]) {
      const x = rig(t); await x.cron();
      if (how === "broken") x.m[hurt] = '{"book":';
      if (how === "unread") x.bad.get = (k) => k === hurt;
      if (how === "unsaved") x.bad.put = (k) => k === hurt;
      const was = x.m[hurt], last = x.state(fine).lastTickTs;
      x.now += H; x.move(); await x.cron();
      assert.equal(x.m[hurt], was, `${hurt} ${how}: untouched`);
      assert.equal(x.state(fine).lastTickTs, last + H, `${hurt} ${how}: ${fine} ticked`);
    }
  }
});

test("40 days: one permanent row a day that adds up to the record, through a KV outage, for both books", async (t) => {
  const x = rig(t);
  for (let h = 0; h < 40 * 24; h++) {
    x.bad.put = h > 200 && h < 260 ? (k) => k.startsWith("carry:days:") : () => false; // the ledger is down for 2½ days
    x.bad.get = h > 400 && h < 430 ? (k) => k.startsWith("carry:days:") : () => false;
    await x.cron(); x.move(); x.now += H;
  }
  for (const { id, key } of BOOKS) {
    const s = x.state(key), { days, open } = await x.read(`/carry/days?book=${id}`), sum = (k) => days.reduce((a, d) => a + d[k], 0);
    assert.ok(s.equityCurve.length === 400 && days.length === 40, `${id}: ${days.length} rows, while the curve keeps 400 hours`);
    assert.deepEqual(days.map((d) => d.n), days.map((_, i) => i + 1)); assert.equal(open.n, 41);
    assert.ok(days.slice(1).every((d, i) => d.from === days[i].to && new Date(d.from).getUTCHours() === HOUR1), "no gap, no overlap, one clock");
    for (const k of ["funding", "price", "fees", "turnover"]) near(sum(k), days.at(-1).cum[k], `${id} ${k}`);
    for (const d of days) {
      assert.equal(d.legs.length, 12);
      for (const k of ["funding", "price"]) near(d.legs.reduce((a, l) => a + l[k], 0), d[k], `${id} day ${d.n}: ${k} by leg`);
      near(d.fills.reduce((a, f) => a + f.notional, 0), d.turnover, "turnover = its fills"); near(d.turnover * 1.5 / 1e4, d.fees, "costs = 1.5 bps of it");
      near(d.pureCarry, d.funding - d.fees, "funding less costs"); near(d.net, d.funding + d.price - d.fees, "net");
      assert.ok(d.fills.every((f) => Math.abs(f.spreadBps - 20) < 0.01 && f.vol24h === 1000 && f.oi > 0), `day ${d.n}: every fill has its real gap, volume and open interest`);
    }
    near(s.cumTurnover * 1.5 / 1e4, s.cumFees, "the record's own costs");
  }
  assert.ok(x.state(LOW).cumTurnover < x.state().cumTurnover);
  const stored = Object.entries(x.m).filter(([k]) => k.startsWith("carry:days:")).map(([k]) => k.split(":").at(-1));
  assert.deepEqual([...new Set(stored)].sort(), ["2026-12", "2027-01", "2027-02"]);
  x.bad.get = (k) => k.startsWith("carry:days:"); assert.match((await x.read("/carry/days")).error, /series_unread/, "an unread month is an error, never a short list");
});

test("no quotes: every number in both books is the same, and the fills say null", async (t) => {
  const run = async (quotes) => { const x = rig(t, { quotes }); for (let h = 0; h < 60; h++) { await x.cron(); x.move(); x.now += H; } return BOOKS.map((b) => x.state(b.key)); };
  const withQ = await run(true), without = await run(false);
  const bare = (s) => JSON.stringify(s, (k, v) => (["quote", "bid", "ask", "spreadBps", "bidUsd", "askUsd", "quoteAt"].includes(k) ? undefined : v));
  assert.deepEqual(without.map(bare), withQ.map(bare));
  for (const s of without) assert.ok(s.day.fills.every((f) => f.spreadBps === null && f.vol24h === 1000));
});

test("CARRY_LIVE stays off: not in the config or any workflow, and neither cron signs or sends an order", async (t) => {
  const wf = new URL("../../.github/workflows/", import.meta.url);
  for (const f of readdirSync(wf)) assert.doesNotMatch(readFileSync(new URL(f, wf), "utf8").replace(/#.*$/gm, ""), /CARRY_LIVE/, f);
  assert.doesNotMatch(readFileSync(new URL("./wrangler.toml", import.meta.url), "utf8").replace(/#.*$/gm, ""), /CARRY_LIVE/);
  const x = rig(t); Object.assign(x.env, { CARRY_TRADING_KEY: "k", CARRY_ACCOUNT_ID: "a" }); // even with a key present
  for (let h = 0; h < 30; h++) { await x.cron(); await x.cron("*/5 * * * *"); x.move(); x.now += H; }
  assert.deepEqual([...new Set(x.asked.map((a) => `${a.method} ${a.path.replace(/stream\/.*/, "stream")}`))].sort(), ["GET /v1/public/futures", "GET /v1/public/info", "GET /ws/stream"]);
  assert.ok(x.asked.every((a) => !/orderly-|signature/.test(a.headers)));
  for (const v of [undefined, "", "false", "1", "TRUE", true]) assert.deepEqual(await runLive({ ...x.env, CARRY_LIVE: v }, {}), { skipped: "disarmed" });
  assert.equal(x.m["carry:live:state"], undefined);
});

test("the routes: each book by name, an unknown one refused, a reset opens both together again", async (t) => {
  const x = rig(t); await x.cron();
  assert.equal((await x.read("/carry/record")).book, "current");
  assert.deepEqual((await x.read("/carry/record?book=low-turnover")).rule, { minSwitchBps: 2, minHoldDays: 0, rebalanceUtcHour: 1 });
  assert.equal((await x.read("/carry/record?book=nope")).error, "unknown_book");
  assert.deepEqual(Object.keys((await x.read("/carry/health")).books), BOOKS.map((b) => b.id));
  const s = (await x.read("/carry/record")).summary; near(s.pureCarry, s.cumFunding - s.cumFees, "pure carry"); assert.equal(s.cumTurnover, 1000);
  x.now += 3 * H; x.move();
  await worker.fetch(new Request("https://x/carry/reset", { method: "POST", headers: { "x-carry-token": TOKEN } }), x.env);
  x.now += H; await x.cron();
  assert.deepEqual([x.state().startedTs, x.state(LOW).startedTs], [x.now, x.now]); assert.deepEqual(x.state().book, x.state(LOW).book);
});
