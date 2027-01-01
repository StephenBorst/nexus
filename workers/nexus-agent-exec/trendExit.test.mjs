// The trend exit on the DEPLOYED worker (index.js), on paper, against a stand-in Orderly and the recorded hours it reads: no target, the
// stop, the daily vote, the 7 days counted from the signal's own time, and the wait after a stop (docs/research/slow-trend.md). No
// network: every fetch lands here.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { pid } from "node:process";
import { fileURLToPath } from "node:url";
import { readPaperConfig, HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { SEED_CLOSES } from "../../app/lib/slowTrendCloses.mjs";
import { voteOn, dayOf } from "../../app/lib/slowTrend.mjs";
import { paperRun, paperRunLine, paperRunSnapshotHtml, tallyWords } from "../../app/lib/paperRun.mjs";
import { tradeUsd } from "../../app/lib/marketStory.mjs";
import { legsOf } from "../../app/lib/paperTape.mjs";
import { agentExitMap } from "../../app/lib/agentExitMap.mjs";
import { skipLogView } from "../../app/lib/skipLog.mjs";
import { restoreReason } from "../../app/lib/tradeReason.mjs";

async function loadWorker() {
  const copy = fileURLToPath(new URL(`./.index.trend-test-${pid}.mjs`, import.meta.url));
  writeFileSync(copy, readFileSync(new URL("./index.js", import.meta.url)));
  try { return (await import(copy)).default; } finally { rmSync(copy, { force: true }); }
}
const worker = await loadWorker();

const MIN = 60_000, H = 3_600_000, D = 24 * H, T0 = Date.UTC(2027, 0, 4), ETH = "PERP_ETH_USDC", READ = "slow_trend_eth";
const HOUSE = HOUSE_PAPER_IDS[READ], USER = "0x00000000000000000000000000000000000000ab", MARK = 2000;
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
// Far above or below every frozen close = that vote, whatever the lookbacks see.
const TOP = Math.max(...SEED_CLOSES.ETH) * 2, LOW = Math.min(...SEED_CLOSES.ETH) / 2;
/** Recorded hours from Dec 31: one 23:00 UTC candle a day is all the vote reads. closes[i] = the close of Jan 1 + i. */
const recorded = (closes) => JSON.stringify(closes.map((c, i) => ({ t: Date.UTC(2027, 0, 1 + i, 23), o: c, h: c, l: c, c, v: 1 })));
const UP = (n) => Array.from({ length: n }, () => TOP);

function world({ config = readPaperConfig(READ), addr = HOUSE, direction = "LONG", closes = UP(30) } = {}) {
  const kv = new Map(), w = { kv, mark: MARK, reads: 0 };
  const env = { NEXUS_AGENT: { get: async (k) => { if (k === `candle:hist:${ETH}`) { w.reads++; if (w.broken) throw new Error("KV down"); } return kv.get(k) ?? null; }, put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k) } };
  kv.set("agent:users", JSON.stringify([addr])); kv.set(`agent:config:${addr}`, JSON.stringify(config));
  kv.set(`agent:state:${addr}`, JSON.stringify({ active: true, last_reset: T0, started_at: T0 }));
  w.record = (c) => kv.set(`candle:hist:${ETH}`, recorded(c)); w.record(closes);
  w.signal = (side, day) => kv.set(`agent:signal:${addr}`, JSON.stringify(side ? { symbol: ETH, direction: side, confidence: 80, timestamp: T0 + day * D + 5 * MIN, sourceT: T0 + day * D } : { symbol: null, direction: "NONE", confidence: 0, timestamp: T0 + 400 * D, reason: "waiting" }));
  w.signal(direction, 0);
  w.state = () => JSON.parse(kv.get(`agent:state:${addr}`)); w.pos = () => w.state().current_position ?? null;
  w.tape = () => ({ h: MARK * 1.01, l: MARK * 0.99, c: MARK });
  const answer = (url) => {
    const ok = (data) => ({ success: true, data });
    if (url.pathname === `/v1/public/futures/${ETH}`) return ok({ mark_price: w.mark, index_price: w.mark });
    if (url.pathname === `/v1/public/info/${ETH}`) return ok({ base_tick: 0.0001, base_min: 0.0001, min_notional: 10, quote_tick: 0.01 });
    if (url.pathname === "/tv/history") {
      const from = Number(url.searchParams.get("from")), to = Number(url.searchParams.get("to")), t = [];
      for (let x = Math.ceil(from / 3600) * 3600; x <= to; x += 3600) t.push(x);
      const b = t.map((x) => w.tape(x * 1000));
      return { s: "ok", t, o: t.map(() => MARK), h: b.map((x) => x.h), l: b.map((x) => x.l), c: b.map((x) => x.c) };
    }
    throw new Error(`unhandled ${url.pathname}`);
  };
  /** One pass of the worker, `day` days and `min` minutes after the start, at a price this many % from the entry. */
  w.at = async (day, min, pct = 0) => {
    const sig = JSON.parse(kv.get(`agent:signal:${addr}`)); if (sig.symbol) kv.set(`agent:signal:${addr}`, JSON.stringify({ ...sig, timestamp: T0 + day * D + (min - (min % 5)) * MIN })); // the brain writes it again every 5 minutes
    const real = { fetch: globalThis.fetch, st: globalThis.setTimeout, log: console.log, err: console.error, warn: console.warn };
    mock.timers.enable({ apis: ["Date"], now: T0 + day * D + min * MIN });
    globalThis.setTimeout = (f, ms, ...a) => real.st(f, 0, ...a);
    console.log = console.error = console.warn = () => {};
    globalThis.fetch = async (u) => new Response(JSON.stringify(answer(new URL(String(u)))));
    w.mark = MARK * (1 + pct / 100);
    try { await worker.scheduled({ cron: "*/2 * * * *" }, env, { waitUntil() {} }); }
    finally { mock.timers.reset(); globalThis.fetch = real.fetch; globalThis.setTimeout = real.st; Object.assign(console, { log: real.log, error: real.err, warn: real.warn }); }
  };
  return w;
}

test("at entry: a 5× ATR stop from closed candles, no target at all, its 7 days counted from 00:00 UTC", async () => {
  const w = world();
  w.tape = (ms) => (ms >= T0 ? { h: MARK * 1.5, l: MARK * 0.5, c: MARK } : { h: MARK * 1.01, l: MARK * 0.99, c: MARK }); // a wild hour that isn't over yet
  await w.at(0, 6);
  const p = w.pos(); near(p.slPercent, 10, 0.15); assert.equal(p.tpPercent, null); assert.deepEqual(p.takeProfits, []);
  assert.deepEqual([p.turn, p.no_target, p.hold_from, p.vote_day, p.paper], [true, true, T0, dayOf(T0), true]); assert.equal("exit_plan" in p, false); assert.equal("one_row" in p, false);
});

for (const [side, sign] of [["LONG", 1], ["SHORT", -1]]) test(`${side}: a big win is never taken early; it closes at 00:00 UTC on day 7 and opens again at once, fresh`, async () => {
  const w = world({ direction: side, closes: side === "LONG" ? UP(30) : Array.from({ length: 30 }, () => LOW) });
  await w.at(0, 6); w.signal(null);
  for (let d = 1; d < 7; d++) { await w.at(d, 3, sign * d * 8); assert.ok(w.pos(), `day ${d}, up ${d * 8}%`); }
  await w.at(6, 23 * 60 + 59, sign * 50); assert.ok(w.pos(), "a minute short of 7 days");
  w.signal(side, 7); await w.at(7, 0, sign * 50);
  const [t, ...more] = w.state().paper_trades; assert.equal(more.length, 0); assert.equal(w.pos(), null);
  assert.equal(t.reason, "TIMEOUT"); near(t.pnl_percent, 50, 0.01); near(t.sl_percent, 10, 0.15); assert.equal("tp_percent" in t, false);
  await w.at(7, 10, sign * 50); assert.equal(w.pos(), null, "15 minutes after a close"); await w.at(7, 17, sign * 50);
  const p = w.pos(); assert.equal(p.direction, side); assert.equal(p.hold_from, T0 + 7 * D, "counted from 00:00 again: the wait never adds up"); near(p.entry_price, MARK * (1 + sign * 0.5), 1);
});

test("the vote turns: closed within minutes of the day's close being recorded, and the other side opens", async () => {
  const closes = [TOP, TOP, TOP, TOP, TOP, LOW]; // Jan 1 to 6: Jan 7's vote is the other side
  const w = world({ closes: closes.slice(0, 5) }); await w.at(0, 6); w.signal(null);
  await w.at(1, 4, 2); await w.at(2, 4, 3); assert.ok(w.pos()); assert.equal(w.pos().vote_day, dayOf(T0 + 2 * D));
  await w.at(3, 2, 4); assert.ok(w.pos(), "yesterday's last candle isn't in yet: no vote, nothing happens"); assert.equal(w.pos().vote_day, dayOf(T0 + 2 * D));
  w.record(closes); assert.equal(voteOn("ETH", new Map(closes.map((c, i) => [Date.UTC(2027, 0, 1 + i, 23) / H, { c }])), dayOf(T0 + 3 * D)), "SHORT");
  w.signal("SHORT", 3); await w.at(3, 5, 4);
  const [t] = w.state().paper_trades; assert.equal(t.reason, "TURN"); near(t.pnl_percent, 4, 0.01); assert.equal(w.pos(), null);
  await w.at(3, 21, 4); assert.equal(w.pos().direction, "SHORT");
});

test("the vote is read once a day, not once a minute; with the history down the stop and the 7 days still work", async () => {
  const w = world(); await w.at(0, 6); w.signal(null); w.reads = 0;
  for (const m of [1, 3, 5, 30, 90, 600, 1200]) await w.at(1, m); assert.equal(w.reads, 1);
  w.broken = true; w.reads = 0;
  for (const m of [61, 62, 63, 119]) await w.at(2, m); assert.equal(w.reads, 0, "past the first hour: once an hour"); await w.at(2, 120); assert.ok(w.reads >= 1); assert.ok(w.pos());
  await w.at(2, 130, -11); assert.equal(w.state().paper_trades[0].reason, "SL");
  const x = world(); await x.at(0, 6); x.signal(null); x.broken = true; await x.at(7, 0, 5); assert.equal(x.state().paper_trades[0].reason, "TIMEOUT");
});

test("after its stop it leaves that side alone until the vote has been the other one, then may come back", async () => {
  const closes = UP(7); const w = world({ closes, addr: USER }); await w.at(0, 6); w.signal(null); await w.at(1, 30, -11);
  const s = w.state(); assert.equal(s.paper_trades[0].reason, "SL"); near(s.paper_trades[0].pnl_percent, -11, 0.01); assert.deepEqual(s.trend_stop, { symbol: ETH, side: "LONG", day: dayOf(T0 + D) });
  w.signal("LONG", 7); w.record(UP(10)); await w.at(7, 6); assert.equal(w.pos(), null, "the same trend: no");
  assert.match(JSON.stringify(skipLogView(w.state().skip_log)), /Skipped ETH: its stop was hit, so it waits for the daily trend to change/);
  const reads = w.reads; await w.at(7, 7); await w.at(7, 8); assert.equal(w.reads, reads, "asked once, not every minute");
  w.signal("LONG", 14); w.broken = true; await w.at(14, 6); assert.equal(w.pos(), null, "unread = no"); w.broken = false;
  const turned = [...UP(11), LOW, ...UP(20)]; w.record(turned); w.signal("LONG", 21); await w.at(21, 6); assert.equal(w.pos().direction, "LONG", "Jan 13 voted the other way");
  // and the other side never waits
  const y = world(); await y.at(0, 6); y.signal(null); await y.at(1, 30, -11); y.signal("SHORT", 2); await y.at(2, 6); assert.equal(y.pos().direction, "SHORT");
  y.signal(null); await y.at(9, 0); assert.equal("trend_stop" in y.state(), false, "a trade closed any other way clears the wait");
});

test("live is refused before anything is sent (a dry run of it: dryRun.test.mjs)", async () => {
  const x = world({ config: { ...readPaperConfig(READ), mode: "AUTONOMOUS" }, addr: USER }); await x.at(0, 6); assert.equal(x.pos(), null);
});

test("every reader: the money, the tape, the page and the exit map say a trend turn in words, and never a target", async () => {
  const closes = [TOP, TOP, TOP, TOP, TOP, LOW], w = world({ closes }); await w.at(0, 6);
  const text = JSON.stringify(agentExitMap({ position: w.pos(), config: readPaperConfig(READ), now: T0 + H })); assert.match(text, /it closes when the daily trend turns/); assert.doesNotMatch(text, /NaN|null%|undefined/);
  w.signal(null); await w.at(3, 5, 4); const s = w.state(), [t] = s.paper_trades; assert.equal(t.reason, "TURN"); assert.equal(restoreReason({ reason: "SL", strategy: "x" }).reason, "SL");
  near(tradeUsd(t, { feeBps: 2.5, fmap: new Map(Array.from({ length: 90 }, (_, i) => [T0 / H + i, 0])) }), 100 * (400 - 2.5 * 2.04) / (t.sl_percent * 100), 0.01);
  assert.deepEqual(legsOf(t).map((l) => l.kind), ["entry", "exit"]); assert.equal(legsOf(t)[1].level ?? null, null);
  const run = paperRun(READ, s); assert.deepEqual(run.exits, { target: 0, stop: 0, time: 0, other: 1 }); near(run.trades[0].r, 0.4, 0.01);
  const said = [tallyWords(run), paperRunLine(run), paperRunSnapshotHtml(run)].join(" "); assert.match(said, /1 closed when the trend turned/); assert.match(said, /0 closed after 7 days/); assert.doesNotMatch(said, /target|NaN|undefined/i);
});
