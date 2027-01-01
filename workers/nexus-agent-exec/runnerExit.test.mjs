// The runner exit on the DEPLOYED worker (index.js), on paper, minute by minute against a stand-in Orderly: half off at 2R, the
// stop to break-even, the rest at 5R, and ONE row on the record whatever way it ends (docs/research/quiet-runner.md). Then the
// row goes through the readers that count it, price it and check it. No network: every fetch lands here.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { pid } from "node:process";
import { fileURLToPath } from "node:url";
import { readPaperConfig, HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { legsOf } from "../../app/lib/paperTape.mjs";
import { paperRun } from "../../app/lib/paperRun.mjs";
import { tradeUsd } from "../../app/lib/marketStory.mjs";
import { paperExcursion } from "../../app/lib/excursion.mjs";

async function loadWorker() {
  const copy = fileURLToPath(new URL(`./.index.runner-test-${pid}.mjs`, import.meta.url));
  writeFileSync(copy, readFileSync(new URL("./index.js", import.meta.url)));
  try { return (await import(copy)).default; } finally { rmSync(copy, { force: true }); }
}
const worker = await loadWorker();

const MIN = 60_000, H = 3_600_000, T0 = Date.UTC(2027, 0, 4, 12), ETH = "PERP_ETH_USDC", READ = "quiet_runner_eth";
const HOUSE = HOUSE_PAPER_IDS[READ], USER = "0x00000000000000000000000000000000000000ab";
const MARK = 2000, SL = 2.4; // hourly bars of ±1% = a 4h ATR of 2%, so 1.2× = 2.4% = 1R
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

function world(config = readPaperConfig(READ), addr = HOUSE, direction = "LONG") {
  const kv = new Map(), w = { kv, minute: 0, mark: MARK }, sign = direction === "LONG" ? 1 : -1;
  const env = { NEXUS_AGENT: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k) } };
  kv.set("agent:users", JSON.stringify([addr]));
  kv.set(`agent:signal:${addr}`, JSON.stringify({ symbol: ETH, direction, confidence: 80, timestamp: T0, sourceT: T0 - 5 * MIN }));
  kv.set(`agent:config:${addr}`, JSON.stringify(config)); kv.set(`agent:state:${addr}`, JSON.stringify({ active: true, last_reset: T0, started_at: T0 }));
  w.state = () => JSON.parse(kv.get(`agent:state:${addr}`));
  const answer = (url) => {
    const ok = (data) => ({ success: true, data });
    if (url.pathname === `/v1/public/futures/${ETH}`) return ok({ mark_price: w.mark, index_price: w.mark });
    if (url.pathname === `/v1/public/info/${ETH}`) return ok({ base_tick: 0.0001, base_min: 0.0001, min_notional: 10, quote_tick: 0.01 });
    if (url.pathname === "/tv/history") {
      const from = Number(url.searchParams.get("from")), to = Number(url.searchParams.get("to")), t = [];
      for (let x = Math.ceil(from / 3600) * 3600; x <= to; x += 3600) t.push(x);
      return { s: "ok", t, o: t.map(() => MARK), h: t.map(() => MARK * 1.01), l: t.map(() => MARK * 0.99), c: t.map(() => MARK) };
    }
    throw new Error(`unhandled ${url.pathname}`);
  };
  /** One minute at each price (in R from the entry, in the trade's favour), in order. */
  w.at = async (...rs) => {
    const real = { fetch: globalThis.fetch, st: globalThis.setTimeout, log: console.log, err: console.error, warn: console.warn };
    mock.timers.enable({ apis: ["Date"], now: T0 + w.minute * MIN });
    globalThis.setTimeout = (f, ms, ...a) => real.st(f, 0, ...a);
    console.log = console.error = console.warn = () => {};
    globalThis.fetch = async (u) => new Response(JSON.stringify(answer(new URL(String(u)))));
    try {
      for (const r of rs) {
        w.mark = MARK * (1 + sign * r * SL / 100);
        mock.timers.setTime(T0 + w.minute * MIN);
        await worker.scheduled({ cron: "*/2 * * * *" }, env, { waitUntil() {} });
        w.minute++;
      }
    } finally { mock.timers.reset(); globalThis.fetch = real.fetch; globalThis.setTimeout = real.st; Object.assign(console, { log: real.log, error: real.err, warn: real.warn }); }
  };
  return w;
}
const R = (row) => row.pnl_percent / SL;

test("at entry: the stop from the coin's ATR, half at 2R, the rest at 5R, break-even armed at 2R", async () => {
  const w = world(); await w.at(0);
  const p = w.state().current_position;
  assert.equal(p.slPercent, SL); assert.deepEqual(p.takeProfits, [{ pct: 4.8, sizePct: 50 }, { pct: 12, sizePct: 50 }]);
  assert.deepEqual(p.exit_plan, { maxHoldHours: 168, breakevenTriggerPct: 4.8, breakevenBufferPct: 0.05, trailingStopPct: 0, trailActivatePct: 0, targetsFirst: true });
  assert.equal(p.one_row, true); assert.equal(p.paper, true); assert.equal("fork_of" in p, false);
});

for (const side of ["LONG", "SHORT"]) {
  test(`${side}: half off at 2R books nothing yet, then break-even closes ONE row of about +1R with both closes on it`, async () => {
    const w = world(undefined, undefined, side); await w.at(0, 1, 2.01);
    let s = w.state();
    assert.deepEqual(s.paper_trades ?? [], [], "half off isn't a trade"); assert.equal(s.paper_agg?.trades ?? 0, 0);
    assert.ok(s.current_position.remaining_qty < s.current_position.qty && s.daily_pnl > 0, "the day counts the money at once");
    await w.at(3, 1, 0.01); s = w.state();
    assert.equal(s.current_position, null); assert.equal(s.paper_trades.length, 1); assert.equal(s.paper_agg.trades, 1); assert.equal(s.paper_agg.wins, 1);
    const [t] = s.paper_trades;
    assert.equal(t.reason, "BE"); assert.deepEqual(t.legs.map((l) => l.reason), ["TP_PARTIAL", "BE"]); assert.equal(t.legs[0].pct, 4.8);
    near(R(t), (2.01 + 0.01) / 2, 0.01); near(t.qty, t.legs[0].qty + t.legs[1].qty); near(t.pnl, s.daily_pnl, 1e-9); near(s.paper_agg.net, t.pnl, 1e-9);
    near(t.pnl, t.qty * MARK * t.pnl_percent / 100, 1e-6);
    assert.equal(t.legs[1].at, t.closed_at); assert.equal(t.sl_percent, SL);
    for (const k of ["parent_id", "exit_seq", "tp_level", "tp_percent"]) assert.equal(k in t, false, k);
  });
}

test("the rest runs to 5R: one row, +3.5R; stopped first: one plain row, −1R, no parts", async () => {
  const w = world(); await w.at(0, 1.5, 2, 3.5, 4.9, 5);
  const [t, ...more] = w.state().paper_trades;
  assert.equal(more.length, 0); assert.equal(t.reason, "TP"); near(R(t), 3.5, 0.01); assert.equal(t.legs[1].pct, 12);
  const x = world(); await x.at(0, 1.9, -1);
  const [l] = x.state().paper_trades; assert.equal(l.reason, "SL"); near(R(l), -1, 0.01); assert.equal("legs" in l, false);
});

test("out of time after half: one row, closed at the market", async () => {
  const w = world(); await w.at(0, 2); w.minute = 168 * 60 + 1; await w.at(1.2);
  const [t] = w.state().paper_trades; assert.equal(t.reason, "TIMEOUT"); near(R(t), 1.6, 0.01);
});

test("a gap straight past 5R takes half then, and the rest a minute later", async () => {
  const w = world(); await w.at(0, 1.9); await w.at(5.1, 5.1);
  const [t] = w.state().paper_trades; assert.equal(w.state().paper_trades.length, 1); near(R(t), 5.1, 0.02);
});

test("anyone's own paper run books the same one row; live is refused before anything is sent", async () => {
  const w = world(readPaperConfig(READ), USER); await w.at(0, 2, 0);
  assert.equal(w.state().paper_trades.length, 1); assert.equal(w.state().paper_trades[0].legs.length, 2);
  const x = world({ ...readPaperConfig(READ), mode: "AUTONOMOUS" }, USER); await x.at(0); assert.equal(x.state().current_position ?? null, null);
});

test("every reader takes it as one trade: the money, the tape, the page", async () => {
  const w = world(); await w.at(0, 2); w.minute = 10 * 60; await w.at(5);
  const s = w.state(), [t] = s.paper_trades;
  // $100 risked: 3.5R, less fees on both closes, less funding: half stopped paying after the first hour
  const fmap = new Map(Array.from({ length: 30 }, (_, i) => [Math.floor(T0 / H) - 5 + i, 0.0008])); // 0.08% per 8h = 1 bp an hour, paid by longs
  const fee = 2.5 * (1 + t.exit_price / t.entry_price), funding = 0.5 * 1 + 0.5 * 10;
  near(tradeUsd(t, { feeBps: 2.5, fmap }), 100 * (t.pnl_percent * 100 - fee - funding) / (SL * 100), 0.01);
  // the tape checks the entry and each real close, never the average
  const legs = legsOf(t);
  assert.deepEqual(legs.map((l) => l.kind), ["entry", "exit", "exit"]); assert.deepEqual(legs.slice(1).map((l) => l.px), t.legs.map((l) => l.px));
  assert.equal(new Set(legs.map((l) => l.key)).size, 3); assert.ok(legs.slice(1).every((l) => l.level?.side === "TARGET"));
  near(legs[1].level.px, MARK * 1.048); near(legs[2].level.px, MARK * 1.12);
  // the page: one trade, said in words, with both closes and their checks
  const checks = { [legs[1].key]: { verdict: "ON_TAPE", source: "https://x/1" }, [legs[2].key]: { verdict: "NEAR", source: "https://x/2" } };
  const run = paperRun(READ, s, { checks });
  assert.equal(run.count, 1); assert.deepEqual(run.exits, { target: 1, stop: 0, time: 0, other: 0 });
  const [row] = run.trades;
  assert.equal(row.ended, "Half at 2R, the rest at 5R"); near(row.r, 3.5, 0.01);
  assert.deepEqual(row.parts.map((p) => p.tape), ["ON_TAPE", "NEAR"]); assert.equal(row.tape.exit, "NEAR"); assert.equal(row.parts[1].at, row.closedAt);
  // how far it went: to the last close, not to the average of the two
  const bars = Array.from({ length: 12 }, (_, i) => ({ t: Math.floor(T0 / H) * H + i * H, h: MARK * (1 + Math.min(i, 9) * 0.0134), l: MARK * 0.999 }));
  near(paperExcursion(t, bars).mfeR, 5, 0.06);
});
