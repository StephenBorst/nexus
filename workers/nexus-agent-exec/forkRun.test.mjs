// A fork on the DEPLOYED worker (index.js), on paper, minute by minute against a stand-in Orderly: its exits come from the
// coin's ATR at entry and stay fixed, half comes off on time, the trail follows, the trade carries the fork's name, and a
// house run beside it trades exactly as before (app/lib/forkExit.mjs). No network: every fetch lands here.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { pid } from "node:process";
import { fileURLToPath } from "node:url";
import { forkAgentConfig, defaultPicks, styleExit } from "../../app/lib/forkConfig.mjs";
import { settleFork } from "../../app/lib/forkExit.mjs";
import { readPaperConfig, HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { wholeTrades } from "../../app/lib/forkRecord.mjs";

async function loadWorker() {
  const copy = fileURLToPath(new URL(`./.index.fork-test-${pid}.mjs`, import.meta.url));
  writeFileSync(copy, readFileSync(new URL("./index.js", import.meta.url)));
  try { return (await import(copy)).default; } finally { rmSync(copy, { force: true }); }
}
const worker = await loadWorker();

const MIN = 60_000, H = 3_600_000, T0 = Date.UTC(2026, 11, 28, 12), ETH = "PERP_ETH_USDC", READ = "range_z_fade";
const ADDR = "0x00000000000000000000000000000000000000aa", HOUSE = HOUSE_PAPER_IDS[READ];
const MARK = 2000, SL = 2.4; // hourly bars of ±1% = a 4h ATR of 2%, so 1.2× = 2.4% = 1R

function world(configs, { bars = true } = {}) {
  const kv = new Map(), w = { kv, minute: 0, mark: MARK };
  const env = { NEXUS_AGENT: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k) } };
  kv.set("agent:users", JSON.stringify(Object.keys(configs)));
  w.signal = (s = {}) => { for (const a of Object.keys(configs)) kv.set(`agent:signal:${a}`, JSON.stringify({ symbol: ETH, direction: "LONG", confidence: 80, timestamp: T0 + w.minute * MIN, sourceT: T0 - 5 * MIN, ...s })); };
  for (const [a, c] of Object.entries(configs)) { kv.set(`agent:config:${a}`, JSON.stringify(c)); kv.set(`agent:state:${a}`, JSON.stringify({ active: true, last_reset: T0, started_at: T0 })); }
  w.signal();
  w.state = (a = ADDR) => JSON.parse(kv.get(`agent:state:${a}`));
  const answer = (url) => {
    const ok = (data) => ({ success: true, data });
    if (url.pathname === `/v1/public/futures/${ETH}`) return ok({ mark_price: w.mark, index_price: w.mark });
    if (url.pathname === `/v1/public/info/${ETH}`) return ok({ base_tick: 0.0001, base_min: 0.0001, min_notional: 10, quote_tick: 0.01 });
    if (url.pathname === "/tv/history") {
      if (!bars) return { s: "no_data" };
      const from = Number(url.searchParams.get("from")), to = Number(url.searchParams.get("to")), t = [];
      for (let x = Math.ceil(from / 3600) * 3600; x <= to; x += 3600) t.push(x);
      return { s: "ok", t, o: t.map(() => MARK), h: t.map(() => MARK * 1.01), l: t.map(() => MARK * 0.99), c: t.map(() => MARK) };
    }
    throw new Error(`unhandled ${url.pathname}`);
  };
  /** One minute at each price (in R from the entry), in order. */
  w.at = async (...rs) => {
    const real = { fetch: globalThis.fetch, st: globalThis.setTimeout, log: console.log, err: console.error, warn: console.warn };
    mock.timers.enable({ apis: ["Date"], now: T0 + w.minute * MIN });
    globalThis.setTimeout = (f, ms, ...a) => real.st(f, 0, ...a);
    console.log = console.error = console.warn = () => {};
    globalThis.fetch = async (u) => new Response(JSON.stringify(answer(new URL(String(u)))));
    try {
      for (const r of rs) {
        w.mark = MARK * (1 + r * SL / 100);
        mock.timers.setTime(T0 + w.minute * MIN);
        await worker.scheduled({ cron: "*/2 * * * *" }, env, { waitUntil() {} });
        w.minute++;
      }
    } finally { mock.timers.reset(); globalThis.fetch = real.fetch; globalThis.setTimeout = real.st; Object.assign(console, { log: real.log, error: real.err, warn: real.warn }); }
  };
  return w;
}
const fork = (change) => settleFork(forkAgentConfig(READ, { ...defaultPicks(READ), ...change }).config, null, T0 - H);
const scale = fork({ exit: styleExit(READ, "scale") }), trail = fork({ exit: styleExit(READ, "trail") });

test("at entry: the stop, targets and break-even come from the coin's own ATR, and the trade says whose fork it is", async () => {
  const w = world({ [ADDR]: scale }); await w.at(0);
  const p = w.state().current_position;
  assert.equal(p.slPercent, SL); assert.deepEqual(p.takeProfits, [{ pct: 2.4, sizePct: 50 }, { pct: 4.8, sizePct: 50 }]);
  assert.deepEqual(p.exit_plan, { maxHoldHours: 168, breakevenTriggerPct: 2.4, breakevenBufferPct: 0.05, trailingStopPct: 0, trailActivatePct: 0, targetsFirst: true });
  assert.equal(p.fork_of, READ); assert.equal(p.fork_at, T0 - H); assert.equal(p.paper, true);
});

test("scale out: half at 1R, then the rest can't lose: it closes at break-even plus the fees", async () => {
  const w = world({ [ADDR]: scale }); await w.at(0, 0.5, 1.01);
  let s = w.state();
  assert.equal(s.paper_trades[0].reason, "TP_PARTIAL"); assert.deepEqual(s.current_position.tp_hits, [0]);
  assert.ok(Math.abs(s.current_position.remaining_qty - s.current_position.qty / 2) <= 0.0001);
  await w.at(0.4); assert.ok(w.state().current_position, "above break-even: still open");
  await w.at(0.01); s = w.state();
  assert.equal(s.current_position, null); assert.equal(s.paper_trades[0].reason, "BE");
  assert.equal(s.paper_trades[0].fork_of, READ); assert.equal(s.paper_trades[0].sl_percent, SL);
  const [t] = wholeTrades(s.paper_trades);
  assert.equal(t.rows.length, 2, "two closes, one trade");
});

test("scale out: the rest runs to 2R", async () => {
  const w = world({ [ADDR]: scale }); await w.at(0, 1.1, 1.6, 2.01);
  assert.deepEqual(w.state().paper_trades.map((t) => t.reason), ["TP", "TP_PARTIAL"]);
});

test("trail: half comes off the minute 1.5R trades even while price keeps making highs, then the stop follows 1R behind", async () => {
  const w = world({ [ADDR]: trail }); await w.at(0, 1.2, 1.55);
  assert.equal(w.state().paper_trades[0].reason, "TP_PARTIAL", "not one minute later");
  assert.ok(w.state().current_position.peak_pnl_pct > 1.5 * SL, "the high it was taken on counts for the trail");
  await w.at(2.5, 3, 2.1); assert.ok(w.state().current_position);
  await w.at(1.99); const [last] = w.state().paper_trades;
  assert.equal(last.reason, "TRAIL"); assert.ok(last.pnl_percent > 1.9 * SL);
});

test("trail: out at 5R at the latest", async () => {
  const w = world({ [ADDR]: trail }); await w.at(0, 1.6, 3, 4.2, 5.01);
  assert.equal(w.state().paper_trades[0].reason, "TP");
});

test("a stop is a stop, and a later edit never moves an open trade", async () => {
  const w = world({ [ADDR]: scale }); await w.at(0);
  w.kv.set(`agent:config:${ADDR}`, JSON.stringify({ ...trail, slPercent: 50, maxHoldHours: 1 }));
  w.minute += 90; await w.at(0.2); assert.ok(w.state().current_position, "its own 168h, not the new 1h");
  await w.at(1.01); assert.equal(w.state().paper_trades[0].reason, "TP_PARTIAL", "its own 1R, not the new 1.5R");
  await w.at(-1.01); assert.equal(w.state().current_position, null);
  const x = world({ [ADDR]: scale }); await x.at(0, -1.01); assert.equal(x.state().paper_trades[0].reason, "SL");
});

test("coins or size only: the original's own exit, still stamped as a fork", async () => {
  const w = world({ [ADDR]: fork({ coins: ["ETH", "BTC"], margin: 200 }) }); await w.at(0);
  const p = w.state().current_position;
  assert.equal(p.exit_plan, undefined); assert.deepEqual(p.takeProfits, [{ pct: 3.6, sizePct: 100 }]); assert.equal(p.fork_of, READ);
  assert.ok(Math.abs(p.qty * MARK - 600) < 1);
});

test("no ATR = no trade, never a made-up stop; a fork's exits never open anything live", async () => {
  const w = world({ [ADDR]: scale }, { bars: false }); await w.at(0); assert.equal(w.state().current_position ?? null, null);
  const x = world({ [ADDR]: { ...scale, mode: "AUTONOMOUS" } }); await x.at(0); assert.equal(x.state().current_position ?? null, null);
});

test("a trade the strategy didn't open isn't the fork's: a webhook entry carries no fork name", async () => {
  const w = world({ [ADDR]: scale }); w.kv.delete(`agent:signal:${ADDR}`);
  w.kv.set(`agent:webhook_signal:${ADDR}`, JSON.stringify({ action: "OPEN", symbol: ETH, direction: "LONG", timestamp: T0 }));
  await w.at(0);
  const p = w.state().current_position;
  assert.equal(p.direction, "LONG"); assert.equal(p.fork_of, undefined);
});

test("a house run beside a fork trades the original exactly: its position and its record carry nothing new", async () => {
  const w = world({ [HOUSE]: readPaperConfig(READ), [ADDR]: scale }); await w.at(0);
  const p = w.state(HOUSE).current_position;
  assert.deepEqual(p.takeProfits, [{ pct: 3.6, sizePct: 100 }]);
  for (const k of ["exit_plan", "fork_of", "fork_at"]) assert.equal(k in p, false);
  await w.at(1.1, 1.51);
  const [t] = w.state(HOUSE).paper_trades;
  assert.equal(t.reason, "TP"); assert.equal(w.state(HOUSE).paper_trades.length, 1);
  assert.deepEqual(Object.keys(t).filter((k) => /fork|exit_plan/.test(k)), []);
});
