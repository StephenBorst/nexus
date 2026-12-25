// A market that drops off Orderly must never move the carry record (WLD, 2026-12-23 08:00 UTC: equity jumped $9.22).
// node --test workers/nexus-carry-engine/carryDelisted.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./index.js";
import { freshState, stepPaper, DELIST_CONFIRM_MS } from "./carryPaper.mjs";
import { DELIST_CONFIRM_MS as EXEC_CONFIRM_MS } from "../nexus-agent-exec/delisted.mjs";

const H = 3600_000, T0 = 1_798_000_000_000;
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.011, `${m}: ${a} vs ${b}`); // the record is rounded to cents
const without = (o, k) => Object.fromEntries(Object.entries(o).filter(([x]) => x !== k));
const FUNDING = { WLD: 0.0004, FET: -0.0004, TAO: 0.0001, BTC: -0.0002, SOL: 0.0002 };
const MARK = { WLD: 0.25, FET: 0.08, TAO: 160, BTC: 50_000, SOL: 60 };
const drop = (snap, coin, delisted) => ({ funding: without(snap.funding, coin), mark: without(snap.mark, coin), ...(delisted ? { delisted: [coin] } : {}) });
/** A book short WLD at 0.25 and 10% under water on it. */
function losing(config = {}) {
  let s = stepPaper(freshState({ capital: 1000, ...config }), { funding: FUNDING, mark: MARK }, T0).state;
  assert.equal(s.book.legs.find((l) => l.symbol === "WLD")?.side, -1);
  const snap = { funding: FUNDING, mark: { ...MARK, WLD: 0.275 } };
  const r = stepPaper(s, snap, T0 + H);
  near(r.tick.unrealizedPrice, -25, "250 short, 10% against it");
  return { s: r.state, snap, equity: r.tick.equity };
}
/** What the legs still listed earn in an hour. */
const listedFunding = (s, hours) => s.book.legs.filter((l) => l.symbol !== "WLD").reduce((a, l) => a - l.side * l.funding * (hours / 8) * l.notional, 0);

test("the hour a market vanishes, equity moves only by the other legs' funding", () => {
  const { s, snap, equity } = losing();
  const r = stepPaper(s, drop(snap, "WLD"), T0 + 2 * H);
  near(r.tick.equity, equity + listedFunding(s, 1), "no jump");
  assert.equal(r.state.book.legs.length, 4, "not confirmed gone: still held, at its last price");
});

test("confirmed gone: closed at the last price we saw, once, with no fee and no jump", () => {
  const { s, snap, equity } = losing();
  const first = stepPaper(s, drop(snap, "WLD", true), T0 + 2 * H);
  assert.deepEqual(first.tick.delisted, [], "one look never closes a leg");
  const r = stepPaper(first.state, drop(snap, "WLD", true), T0 + 3 * H);
  const [c] = r.tick.delisted;
  assert.deepEqual([c.symbol, c.side, c.exitPx, c.pricedAt, c.t, c.pnl], ["WLD", -1, 0.275, T0 + H, T0 + 3 * H, -25]);
  near(r.state.cumRealizedPrice, -25, "the loss is booked");
  near(r.tick.equity, equity + listedFunding(s, 2), "no jump");
  assert.equal(r.state.cumFees, s.cumFees);
  assert.ok(!r.state.book.legs.some((l) => l.symbol === "WLD"));
  const later = stepPaper(r.state, drop(snap, "WLD", true), T0 + 4 * H);
  assert.equal(later.state.delisted.length, 1, "booked once");
  near(later.state.cumRealizedPrice, -25, "booked once");
  assert.equal(DELIST_CONFIRM_MS, EXEC_CONFIRM_MS, "one rule with the paper agents");
});

test("two looks a few seconds apart don't confirm; a look that doesn't hold starts again", () => {
  const { s, snap } = losing();
  let st = stepPaper(s, drop(snap, "WLD", true), T0 + 2 * H).state;
  st = stepPaper(st, drop(snap, "WLD", true), T0 + 2 * H + 5000).state;
  assert.equal(st.book.legs.length, 4);
  st = stepPaper(st, drop(snap, "WLD"), T0 + 3 * H).state;             // Orderly's answer no longer says "gone"
  st = stepPaper(st, drop(snap, "WLD", true), T0 + 4 * H).state;       // so this is a first look
  assert.equal(st.book.legs.length, 4);
});

test("a missing tick is not a delisting: the leg comes back at the live price and its funding covers the gap", () => {
  const { s, snap } = losing();
  const straight = stepPaper(stepPaper(s, snap, T0 + 2 * H).state, snap, T0 + 3 * H);
  const gap = stepPaper(stepPaper(s, drop(snap, "WLD"), T0 + 2 * H).state, snap, T0 + 3 * H);
  assert.equal(gap.state.book.legs.length, 4);
  near(gap.tick.equity, straight.tick.equity, "same record as if the tick had never been missed");
  near(gap.state.cumFunding, straight.state.cumFunding, "same funding");
});

test("a rebalance while it is missing also closes at the last price, not at entry", () => {
  const { s, snap, equity } = losing({ makerFeeBps: 0 });               // price only: its fills would cost 7.5 cents
  const r = stepPaper(s, drop(snap, "WLD"), T0 + 25 * H);
  assert.ok(r.tick.rebalanced && !r.state.book.legs.some((l) => l.symbol === "WLD"));
  near(r.state.cumRealizedPrice, -25, "the loss is booked");
  near(r.tick.equity, equity + listedFunding(s, 24), "no jump");
});

test("a sector that drops out resizes the other legs without rescaling the P&L they already have", () => {
  const f = { WLD: 0.0004, FET: -0.0004, BTC: -0.0002, SOL: 0.0002 }, m = without(MARK, "TAO");
  const s = stepPaper(freshState({ capital: 1000, makerFeeBps: 0 }), { funding: f, mark: m }, T0).state;
  const up = { funding: f, mark: { ...m, BTC: 55_000 } };              // long BTC +10% on 250
  const before = stepPaper(s, up, T0 + H);
  const r = stepPaper(before.state, drop(up, "WLD"), T0 + 25 * H);     // AI is down to one coin: 4 legs → 2, 250 → 500 each
  assert.deepEqual(r.state.book.legs.map((l) => [l.symbol, l.notional]), [["BTC", 500], ["SOL", 500]]);
  near(r.tick.equity, before.tick.equity + listedFunding(before.state, 24), "the +25 stays 25, it doesn't become 50");
});

test("400 random tapes: a vanished leg never moves equity by more than the listed legs did", () => {
  let z = 7; const rnd = () => (z = (z * 48271) % 2147483647) / 2147483647;
  for (let k = 0; k < 400; k++) {
    const mark = Object.fromEntries(Object.keys(MARK).map((c) => [c, 1 + rnd() * 100])), funding = Object.fromEntries(Object.keys(MARK).map((c) => [c, (rnd() - 0.5) / 1000]));
    let s = stepPaper(freshState({ capital: 1000, makerFeeBps: 0 }), { funding, mark }, T0).state;
    const moved = Object.fromEntries(Object.entries(mark).map(([c, p]) => [c, p * (0.7 + rnd() * 0.6)]));
    const a = stepPaper(s, { funding, mark: moved }, T0 + H); s = a.state;
    const coin = s.book.legs[Math.floor(rnd() * s.book.legs.length)].symbol;
    const zero = Object.fromEntries(Object.keys(funding).map((c) => [c, 0])); // no funding: ANY change in equity is a jump
    for (const hours of [2, 3, 26, 50]) {
      s = stepPaper(s, drop({ funding: zero, mark: moved }, coin, true), T0 + hours * H).state;
      near(s.equityCurve.at(-1).equity, a.tick.equity, `tape ${k}, ${coin}, hour ${hours}`);
    }
  }
});

test("the deployed worker, end to end: 4h funding, then WLD leaves Orderly exactly as it did", async (t) => {
  const TOKEN = "t".repeat(20), m = {};
  const env = { CARRY: { get: async (k) => m[k] ?? null, put: async (k, v) => { m[k] = v; } }, CARRY_ADMIN_TOKEN: TOKEN };
  const period = { TAO: 4 }, filler = Array.from({ length: 60 }, (_, i) => ({ symbol: `PERP_X${i}_USDC`, funding_period: 8 }));
  let mark = { ...MARK, ETH: 1500 }, listed = true, now = T0;
  const coins = () => Object.keys(mark).filter((c) => listed || c !== "WLD");
  const answer = (path) => {
    if (path === "/v1/public/futures") return { success: true, data: { rows: coins().map((c) => ({ symbol: `PERP_${c}_USDC`, mark_price: mark[c], last_funding_rate: { ...FUNDING, ETH: 0 }[c] })) } };
    if (path === "/v1/public/info") return { success: true, data: { rows: [...coins().map((c) => ({ symbol: `PERP_${c}_USDC`, funding_period: period[c] ?? 8 })), ...filler] } };
    return { success: true, timestamp: now }; // a delisted market: 200, success, no data
  };
  const real = { fetch: globalThis.fetch, now: Date.now };
  t.after(() => { globalThis.fetch = real.fetch; Date.now = real.now; });
  globalThis.fetch = async (url) => ({ ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(answer(new URL(url).pathname)) });
  Date.now = () => now;
  const tick = async () => (await worker.fetch(new Request("https://x/carry/tick", { method: "POST", headers: { "x-carry-token": TOKEN } }), env)).json();
  const read = async (p) => (await worker.fetch(new Request(`https://x${p}`), env)).json();

  await tick();
  const legs = (await read("/carry/status")).book;
  assert.equal(legs.find((l) => l.symbol === "WLD").side, -1);
  mark = { ...mark, WLD: 0.275 }; now += H;
  const before = await tick();
  listed = false; now += H;
  const hour1 = await tick(); now += H;
  const hour2 = await tick();
  const quiet = Math.abs(before.summary.cumFunding) + 0.05;
  for (const x of [hour1, hour2]) assert.ok(Math.abs(x.tick.equity - before.tick.equity) < 3 * quiet, `equity ${before.tick.equity} → ${x.tick.equity}`);
  assert.deepEqual((await read("/carry/record")).delisted.map((d) => [d.symbol, d.exitPx, d.pnl]), [["WLD", 0.275, -25]]);
  assert.equal((await read("/carry/live/status")).armed, false, "nothing here arms live money");
  now += 24 * H; await tick();
  assert.equal((await read("/carry/status")).book.find((l) => l.symbol === "TAO").funding, 0.0002, "TAO's 4h rate, per 8 hours");
});

test("the deployed worker restarts the paper record once, and keeps the old one", async (t) => {
  const TOKEN = "t".repeat(20), m = {};
  const env = { CARRY: { get: async (k) => m[k] ?? null, put: async (k, v) => { m[k] = v; } }, CARRY_ADMIN_TOKEN: TOKEN };
  const old = stepPaper(freshState({ capital: 1000 }), { funding: FUNDING, mark: MARK }, T0).state;
  m["carry:state"] = JSON.stringify(old); // no epoch: the record from before the restart
  const answer = (path) => (path === "/v1/public/futures"
    ? { success: true, data: { rows: Object.keys(MARK).map((c) => ({ symbol: `PERP_${c}_USDC`, mark_price: MARK[c], last_funding_rate: FUNDING[c] })) } }
    : { success: true, data: { rows: Object.keys(MARK).map((c) => ({ symbol: `PERP_${c}_USDC`, funding_period: 8 })) } });
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (url) => ({ ok: true, status: 200, headers: new Headers(), text: async () => JSON.stringify(answer(new URL(url).pathname)) });
  const call = async (p, init) => (await worker.fetch(new Request(`https://x${p}`, init), env)).json();
  const tick = () => call("/carry/tick", { method: "POST", headers: { "x-carry-token": TOKEN } });

  assert.equal((await call("/carry/archive")).error, "not_found");
  await tick();
  const fresh = await call("/carry/record");
  assert.equal(fresh.equityCurve.length, 1);
  assert.equal(fresh.summary.rebalances, 1);
  assert.equal((await call("/carry/archive?epoch=2026-12-25")).summary.startedTs, T0, "the old record, as it was");
  assert.equal((await call("/carry/archive")).error, "not_found", "the plain address is the FIRST record's, never this one");
  const kept = m["carry:archive:2026-12-25"];
  await tick();
  assert.equal((await call("/carry/record")).equityCurve.length, 2, "one restart only");
  assert.equal(m["carry:archive:2026-12-25"], kept, "the archive is never written again");
});
