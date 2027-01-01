// Dry run on the DEPLOYED worker (index.js) against a stand-in Orderly (borst 2026-12-26, Agent Tier 2 #2). What it has to prove:
// a dry run agent is asked everything a live one is, and nothing of it ever reaches Orderly: no order, no leverage, no stop, no
// cancel, not even a signed read, with a real key sitting in the store, whatever fails. And house paper runs don't change.
// No network: every fetch lands here, and `x.private` keeps every request that wasn't a public read.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { pid } from "node:process";
import { fileURLToPath } from "node:url";
import bs58 from "bs58";
import { NexusLock } from "../nexus-lab-api/lock.mjs";
import { HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { skipLogView } from "../../app/lib/skipLog.mjs";
import { needsLivePass, PAPER_CRONS, PAPER_CLAIM_MS } from "./passes.mjs";
import { sealed, isSealed } from "./dryRun.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { readPaperConfig } from "../../app/lib/housePaper.mjs";
import { handleAgentTap } from "../nexus-lab-api/routes-tap.mjs";
import { coinCheck } from "../nexus-lab-api/liveCheck.mjs";
import { compactBook } from "../../app/lib/orderBook.mjs";
import { tapKey, tradeIdOf } from "../../app/lib/tradeTaps.mjs";
import { defaultPicks, forkAgentConfig, styleExit } from "../../app/lib/forkConfig.mjs";

async function loadWorker() { // index.js has no package "type": run a byte-for-byte copy, as liveExecution.test.mjs does
  const copy = fileURLToPath(new URL(`./.index.dry-test-${pid}.mjs`, import.meta.url));
  writeFileSync(copy, readFileSync(new URL("./index.js", import.meta.url)));
  try { return (await import(copy)).default; } finally { rmSync(copy, { force: true }); }
}
const worker = await loadWorker();

const MIN = 60_000, T0 = Date.UTC(2026, 11, 26, 12), ETH = "PERP_ETH_USDC", ADDR = "0x00000000000000000000000000000000000000aa";
const CONFIG = { mode: "dry_run", signalMode: "FUNDING_ONLY", symbols: [ETH], capitalPerTrade: 400, leverage: 5, tpPercent: 6, slPercent: 4, maxHoldHours: 24, maxDailyLossUsdc: 1000, maxTradesPerDay: 20 };
const TIMEOUT = Symbol("no answer");

/** Orderly from outside: its public pages and its public socket. `rule(kind)` returns a fault, or nothing. */
function orderly(rule) {
  const x = { mark: 2000, index: null, row: {}, info: {}, spread: 0.2, depth: 500, private: [], sockets: 0 };
  const ok = (data) => [200, { success: true, data }];
  x.http = (method, path, headers) => {
    if (method !== "GET" || !path.match(/^\/(v1\/public|tv)\//) || headers["orderly-key"]) {
      x.private.push(`${method} ${path}`);
      // What a live agent would be told, so an order that got out would go all the way.
      if (path.startsWith("/v1/position/")) return ok({ symbol: ETH, position_qty: x.pos ?? 0, average_open_price: 2000, mark_price: x.mark });
      return ok(path === "/v1/positions" ? { total_collateral_value: 50_000, rows: [] } : { rows: [], order_id: 1 });
    }
    if (path === `/v1/public/futures/${ETH}`) return rule("price") ?? ok({ mark_price: x.mark, index_price: x.index ?? x.mark, "24h_amount": 5e6, ...x.row });
    if (path === `/v1/public/info/${ETH}`) return rule("info") ?? ok({ base_tick: 0.001, base_min: 0.001, min_notional: 10, quote_tick: 0.01, base_imr: 0.01, base_mmr: 0.006, imr_factor: 1.724e-7, status: "ACTIVE", ...x.info });
    if (path === "/v1/public/info") return ok({ rows: [{ symbol: ETH }] });
    if (path === "/tv/history") { // the hourly bars the house exit and a fork's exits size their stop from
      const n = 100, now = Math.floor(Date.now() / 3_600_000) * 3600, at = Array.from({ length: n }, (_, i) => now - (n - 1 - i) * 3600);
      return [200, { s: "ok", t: at, o: at.map(() => 2000), h: at.map(() => 2015), l: at.map(() => 1985), c: at.map(() => 2000), v: at.map(() => 1) }];
    }
    throw new Error(`unhandled ${method} ${path}`);
  };
  x.socket = () => {
    x.sockets++;
    const on = {}, fault = rule("book");
    const ws = { accept() {}, close() {}, addEventListener: (k, f) => { on[k] = f; }, send: (raw) => {
      const m = JSON.parse(raw);
      if (m.params?.type !== "orderbook") { x.private.push(`socket ${raw}`); return; }
      if (fault === TIMEOUT) return;
      if (fault === "closed") { queueMicrotask(() => on.close()); return; }
      const side = (s) => Array.from({ length: 5 }, (_, i) => [x.mark + s * (x.spread / 2 + i * 0.1), x.depth]);
      queueMicrotask(() => on.message({ data: JSON.stringify(fault === "refused" ? { id: m.id, success: false } : { id: m.id, event: "request", success: true, data: { symbol: m.params.symbol, asks: side(1), bids: side(-1) } }) }));
    } };
    if (fault === "down") throw new Error("socket refused");
    return ws;
  };
  return x;
}

function world({ rule = () => undefined, config = {}, signal = {}, state = {}, key = true, address = ADDR, kvRule = () => undefined, lock = true } = {}) {
  const kv = new Map(), told = [], ledger = [], posted = [], locks = new Map(), ops = [];
  const x = orderly(rule), w = { kv, x, told, ledger, posted, ops, minute: 0, address };
  const io = (op) => (k, v) => { ops.push(`${op} ${k}`); const f = kvRule(op, k, w); if (f instanceof Error) throw f; return op === "get" ? kv.get(k) ?? null : op === "put" ? void kv.set(k, v) : void kv.delete(k); };
  w.KV = { get: async (k) => io("get")(k), put: async (k, v) => io("put")(k, v), delete: async (k) => io("delete")(k) };
  kv.set("agent:users", JSON.stringify([address]));
  kv.set(`agent:config:${address}`, JSON.stringify({ ...CONFIG, ...config }));
  if (key) kv.set(`agent:key:${address}`, JSON.stringify({ tradingKey: bs58.encode(new Uint8Array(32).fill(7)), accountId: "0xacc" }));
  kv.set(`agent:state:${address}`, JSON.stringify({ active: true, last_reset: T0, ...state }));
  kv.set(`tg:chat:${address}`, "owner");
  w.signal = (s = {}) => kv.set(`agent:signal:${address}`, JSON.stringify({ symbol: ETH, direction: "LONG", confidence: 80, timestamp: T0 + w.minute * MIN, sourceT: T0 + (w.minute - 5) * MIN, ...signal, ...s }));
  w.signal();
  const ns = { idFromName: (k) => k, get: (k) => {
    if (!locks.has(k)) { const m = new Map(); locks.set(k, new NexusLock({ storage: { get: async (a) => m.get(a), put: async (a, b) => void m.set(a, b), delete: async (a) => void m.delete(a) } })); }
    return { fetch: async (u) => locks.get(k).fetch(new Request(u)) };
  } };
  w.env = { NEXUS_AGENT: w.KV, TELEGRAM_TOKEN: "t", OPS_TELEGRAM_CHAT_ID: "ops", SUPABASE_URL: "https://db", SUPABASE_SERVICE_KEY: "k", ...(lock ? { NEXUS_LOCK: ns } : {}) };
  w.state = () => JSON.parse(kv.get(`agent:state:${address}`));
  w.log = () => skipLogView(w.state().skip_log);
  w.text = () => w.log().map((r) => r.text);
  w.set = (patch) => kv.set(`agent:config:${address}`, JSON.stringify({ ...JSON.parse(kv.get(`agent:config:${address}`)), ...patch }));
  return w;
}

async function run(w, fn) {
  const real = { fetch: globalThis.fetch, st: globalThis.setTimeout, log: console.log, err: console.error, warn: console.warn };
  mock.timers.enable({ apis: ["Date"], now: T0 + w.minute * MIN });
  globalThis.setTimeout = (f, ms, ...a) => real.st(f, 0, ...a);
  console.log = console.error = console.warn = () => {};
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(String(u));
    if (url.host === "api.telegram.org") { w.told.push(JSON.parse(init.body)); return new Response("{}"); }
    if (url.host === "db") { if ((init.method || "GET") !== "GET") w.ledger.push(init.body); return new Response("[]"); }
    if (url.host === "hook") { w.posted.push(init.body); return new Response("{}"); }
    if (url.host === "ws-evm.orderly.org") return { webSocket: w.x.socket() };
    const a = w.x.http(init.method || "GET", url.pathname, new Headers(init.headers).has("orderly-key") ? { "orderly-key": 1 } : {});
    if (a === TIMEOUT) throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
    return new Response(JSON.stringify(a[1]), { status: a[0] });
  };
  try { return await fn(); }
  finally { mock.timers.reset(); globalThis.fetch = real.fetch; globalThis.setTimeout = real.st; console.log = real.log; console.error = real.err; console.warn = real.warn; }
}
/** One minute at a time, on the paper pass (where a dry run lives) unless `cron` says otherwise. */
const tick = (w, n = 1, cron = null) => run(w, async () => {
  for (let i = 0; i < n; i++) { mock.timers.setTime(T0 + w.minute * MIN); await worker.scheduled({ cron: cron ?? PAPER_CRONS[w.minute % 2] }, w.env, { waitUntil() {} }); w.minute++; }
});
/** Nothing left the building, and nothing went on a record. */
const clean = (w, why = "") => {
  assert.deepEqual(w.x.private, [], `Orderly was only read in public ${why}`);
  assert.deepEqual(w.ledger, [], `the live record is untouched ${why}`);
  assert.deepEqual(w.posted, [], `no callback ${why}`);
  const s = w.state(); assert.equal(s.paper_trades, undefined, why); assert.equal(s.paper_agg, undefined, why); assert.equal(s.live_slip, undefined, why);
  assert.ok(![...w.kv.keys()].some((k) => /^(agent:entry|agent:feed|arena:paper)/.test(k)), why);
  for (const r of w.log()) assert.doesNotMatch(`${r.text} ${r.detail}`, /[A-Za-z0-9]_[A-Za-z0-9]|-gated|undefined|NaN/, r.text);
};

test("opens nothing for real: the whole live path, then 'Would have opened', with a key in the store and without one", async () => {
  for (const key of [true, false]) {
    const w = world({ key, config: { callbackUrl: "https://hook/x", webhookSecret: "s".repeat(16) } }); await tick(w);
    assert.equal(w.state().before_dry.day.last_reset, T0, "the real day is set aside first"); assert.deepEqual(w.log(), []);
    await tick(w);
    const p = w.state().current_position, [r] = w.log();
    assert.deepEqual([p.symbol, p.direction, p.paper, p.dry, p.qty, p.leverage, p.order_id], [ETH, "LONG", true, true, 1, 5, null]);
    assert.ok(p.entry_price > 2000 && p.entry_price < 2000.2, "the mark plus what crossing the book costs");
    assert.equal(r.text, "Would have opened ETH long");
    assert.match(r.detail, /^\$2,000 at 5× · in at \$2,000\.1 · stop \$1,920\.1 · target \$2,120\.11 · book cost under 1 bps .*$/);
    assert.equal(w.x.sockets, 1, "the real order book, from the public socket");
    assert.equal(w.told.length, 1); assert.match(w.told[0].text, /Dry run, no order placed/);
    await tick(w, 5); assert.equal(w.log().length, 1, "holding says nothing new"); clean(w);
  }
});

test("the seal: under it no trading key can be opened, so no request can be signed; every key read goes through that one door", () => {
  const env = { A: 1 }, s = sealed(env);
  assert.equal(isSealed(s), true); assert.equal(isSealed(env), false, "the real env is never marked"); assert.equal(s.A, 1); assert.equal(isSealed({ ...s }), true);
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /const keyIo = \(address, env\) => \{\s*if \(isSealed\(env\)\) throw/);
  const opens = src.match(/resolveKeyRecord\([^;]*/g).filter((l) => !l.startsWith("resolveKeyRecord, ")); // the import
  assert.ok(opens.length >= 6); for (const l of opens) assert.match(l, /keyIo\(address, env\)/, l);
  assert.equal((src.match(/decryptTradingKey\(/g) || []).length, 2, "defined once, called once: inside keyIo");
  assert.match(src, /if \(started\) env = sealed\(env\);/);
});

test("Tier 1's checks all hold a dry run back, in words, and nothing opens", async () => {
  const day = (o) => ({ before_dry: { at: T0, day: {} }, ...o });
  const cases = [
    [/^Skipped ETH: spread too wide \(\d+ bps\)$/, {}, (x) => { x.spread = 14; }],
    [/^Skipped ETH: order book too thin for a \$2,000 trade$/, {}, (x) => { x.depth = 0.01; }],
    [/^Skipped ETH: too little trading \(\$5,000 in 24 hours\)$/, {}, (x) => { x.row = { "24h_amount": 5000 }; }],
    [/^Skipped ETH: its price looked wrong \(33\.33% away from its index\)$/, {}, (x) => { x.index = 3000; }],
    [/^Skipped ETH: it isn’t open for trading on Orderly$/, {}, (x) => { x.info = { status: "SUSPENDED" }; }],
    [/^Skipped ETH: its order book couldn’t be read$/, { rule: (k) => (k === "book" ? "down" : undefined) }],
    [/^Skipped ETH: its order book couldn’t be read$/, { rule: (k) => (k === "book" ? "refused" : undefined) }],
    [/^Skipped ETH: its order book couldn’t be read$/, { rule: (k) => (k === "book" ? TIMEOUT : undefined) }],
    [/^Skipped ETH: its price couldn’t be read$/, { rule: (k) => (k === "price" ? TIMEOUT : undefined) }],
    [/^Skipped ETH: Orderly would liquidate it before its stop \(near /, { config: { leverage: 20, slPercent: 4, capitalPerTrade: 100 } }],
    [/^Skipped ETH: only \$3 is left of the day’s \$50 loss cap$/, { config: { maxDailyLossUsdc: 50, capitalPerTrade: 3000 }, state: day({ daily_pnl: -47 }) }, (x) => { x.info = { min_notional: 500 }; }],
    [/^Skipped ETH: it isn’t in this agent’s markets$/, { config: { symbols: ["PERP_BTC_USDC"] } }],
    [/^Skipped ETH: 15 minute wait after the last trade$/, { state: day({ last_trade_time: T0 }) }],
    [/^Skipped ETH: the trade is below Orderly’s smallest order \(\$10\)$/, { config: { capitalPerTrade: 1 } }],
    [/^Skipped ETH: it would take your total position past your \$100 limit$/, { config: { maxPortfolioDeltaUsd: 100 } }],
    [/^New trades on hold: daily trade cap reached \(3 of 3\)$/, { config: { maxTradesPerDay: 3 }, state: day({ trades_today: 3 }) }],
    [/^New trades on hold: daily loss cap reached \(−\$60\.00 of \$50\)$/, { config: { maxDailyLossUsdc: 50 }, state: day({ daily_pnl: -60 }) }],
    [/^Skipped ETH and 2 more: outside its trading hours \(Asia session; it trades US\)$/, { signal: { symbol: null, direction: "NONE", skipped: [{ by: "session", symbol: ETH, direction: "LONG", n: { now: "ASIA", allowed: ["US"], more: 2 } }] } }],
  ];
  for (const [want, o, market] of cases) {
    const w = world(o); market?.(w.x); await tick(w, 4);
    assert.match(w.text().join("\n"), want); assert.equal(w.state().current_position ?? null, null, String(want));
    assert.equal(w.text().length, 1, `said once, not every minute: ${w.text()}`); clean(w, String(want));
  }
});

test("the go-live check and exec agree on every market: what it passes opens on the next tick, what it refuses doesn't", async () => {
  const cases = [
    {}, { x: { mark: 2061 } }, { row: { "24h_amount": 9_999 } }, { row: { "24h_amount": 39_000 } }, { row: { "24h_amount": 41_000 } }, { row: { "24h_amount": null } }, { x: { index: 1900 } }, { x: { index: 1950 } }, { x: { spread: 5.9 } }, { x: { spread: 6.2 } },
    { x: { depth: 0.05 } }, { x: { depth: 0.3 } }, { info: { status: "SUSPENDED" } }, { info: { base_imr: 0.5 } }, { info: { base_imr: null } }, { config: { capitalPerTrade: 1, leverage: 2 } }, { info: { base_min: 2 } }, { info: { min_notional: 5000 } },
    { config: { leverage: 1, capitalPerTrade: 15 } }, { config: { dcaEnabled: true, dca: { maxSafetyOrders: 3, safetyOrderStepPct: 1, safetyOrderStepScale: 1, safetyOrderVolumeScale: 1.5 } } },
  ];
  let opened = 0;
  for (const c of cases) {
    const w = world({ config: c.config }); Object.assign(w.x, c.x); Object.assign(w.x.row, c.row); Object.assign(w.x.info, c.info);
    let sent; const ws = w.x.socket(); ws.addEventListener("message", (e) => { sent = JSON.parse(e.data).data; }); ws.send(JSON.stringify({ params: { type: "orderbook", symbol: ETH } })); await new Promise((r) => setImmediate(r));
    const many = (first) => ({ success: true, data: { rows: [first, { symbol: "PERP_BTC_USDC" }, ...Array.from({ length: 60 }, (_, i) => ({ symbol: `PERP_C${i}_USDC` }))] } }), at = (path) => w.x.http("GET", path, {})[1].data;
    const said = coinCheck({ symbol: ETH, config: { ...CONFIG, ...c.config }, info: many({ symbol: ETH, ...at(`/v1/public/info/${ETH}`) }), futures: many({ symbol: ETH, ...at(`/v1/public/futures/${ETH}`) }), book: compactBook(sent) });
    await tick(w, 2);
    const did = !!w.state().current_position; opened += did;
    assert.equal(!said.why, did, `${JSON.stringify(c)}: the check says ${said.why ?? "fine"}, exec did: ${w.text()}`);
  }
  assert.ok(opened >= 6 && cases.length - opened >= 8, `${opened} of ${cases.length}`);
});

// Every strategy on /proof as Paper runs it, the wide stop, a fork of each with its own exits, and the modes that name one.
const R_SIZED = { exitContract: "R_CONTRACT", maxHoldHours: 168, leverage: 3, takeProfits: [] };
const PAPER_ONLY = [
  ...REGISTERED_READS.map((r) => [r.axis, readPaperConfig(r.axis)]),
  ["wide stop", { ...readPaperConfig("quiet_reclaim"), exitContract: "R_CONTRACT_WIDE" }],
  ...REGISTERED_READS.filter((r) => r.status !== "stopped").flatMap((r) => ["scale", "trail"].map((s) => [`fork of ${r.axis}, ${s}`, forkAgentConfig(r.axis, { ...defaultPicks(r.axis), exit: styleExit(r.axis, s) }).config])),
  ["Basis fade", { ...CONFIG, signalMode: "BASIS_FADE" }], ["Level reclaim", { ...CONFIG, signalMode: "LEVEL_RECLAIM" }], ["OI reversal", { ...CONFIG, signalMode: "OI_DIV_4H" }],
  ["$10 a trade", { ...CONFIG, ...R_SIZED, riskPerTradeUsd: 10 }],
];
// The world here quotes ETH alone, so a strategy with one other coin of its own (quiet_runner_btc / _sol) is asked on ETH.
const asRun = (config, mode) => ({ signalMode: undefined, tpPercent: undefined, slPercent: undefined, ...config, ...(config.symbols?.includes(ETH) ? {} : { symbols: [ETH] }), mode });

test("every strategy is open in a dry run: it opens on its own exit, closes on it, and sends nothing", async () => {
  assert.ok(REGISTERED_READS.length >= 35 && PAPER_ONLY.length > 100);
  for (const [name, config] of PAPER_ONLY) {
    const w = world({ config: asRun(config, "dry_run") }); await tick(w, 2);
    const p = w.state().current_position;
    assert.equal(w.text()[0], "Would have opened ETH long", `${name}: ${w.text()}`); assert.ok(p.dry && p.paper && p.slPercent > 0, name);
    if (config.forkExit) assert.ok(p.exit_plan, `${name}: on the fork's exits`);
    if (config.exitContract) assert.ok(p.slPercent > 1 && p.slPercent < 10, `${name}: a stop from the market`);
    const to = p.entry_price * (1 - (p.slPercent + 0.3) / 100); // walked down, so no step looks like a wild price
    for (let i = 1; i <= 3; i++) { w.x.mark = p.entry_price + (to - p.entry_price) * i / 3; await tick(w); }
    assert.equal(w.text()[0], "Would have closed ETH long at its stop", name); clean(w, name);
  }
});

const stillPaper = (c) => !(c.signalMode === "BASIS_FADE" || (c.signalMode === "REGISTERED_READ" && !["R_CONTRACT_WIDE", "R_CONTRACT_RUNNER", "R_CONTRACT_TREND"].includes(c.exitContract)));

test("the strategies still paper-only, live: exec opens none of them and sends no order, key or no key", async () => {
  for (const mode of ["AUTONOMOUS", "ASSISTED"]) for (const [name, config] of PAPER_ONLY.filter(([, c]) => stillPaper(c))) {
    const w = world({ config: asRun(config, mode) }); await tick(w, 2, "* * * * *");
    assert.equal(w.state().current_position ?? null, null, `${mode} ${name}`);
    assert.deepEqual(w.x.private.filter((r) => !r.startsWith("GET ")), [], `${mode} ${name}`);
    if (mode === "AUTONOMOUS") assert.match(w.text()[0], /isn’t enabled for live yet$|aren’t enabled for live yet$/, `${name}: ${w.text()}`);
  }
});

test("a waiting direct order holds the strategy back, then the dry run takes that order alone", async () => {
  const w = world(); const order = { id: "d1", status: "ARMED", symbol: ETH, direction: "SHORT", entryType: "LIMIT", entryPrice: 2100, entryTolerancePct: 0.1, maxChasePct: 1, stopLoss: 2160, takeProfit1: 1980, validUntil: T0 + 600 * MIN };
  w.kv.set(`agent:directive:${ADDR}`, JSON.stringify(order));
  w.kv.set(`agent:webhook_signal:${ADDR}`, JSON.stringify({ symbol: ETH, direction: "LONG", timestamp: T0 })); await tick(w);
  w.kv.set(`agent:webhook_signal:${ADDR}`, JSON.stringify({ symbol: ETH, direction: "LONG", timestamp: T0 })); await tick(w, 2);
  assert.deepEqual(w.text(), ["Skipped ETH: your short ETH order is still waiting, and it goes first"]);
  w.x.mark = 2100; await tick(w);
  assert.equal(w.text()[0], "Would have opened ETH short"); clean(w);
});

test("its day's loss budget cuts the size, as it would live", async () => {
  const w = world({ config: { maxDailyLossUsdc: 40 } }); await tick(w, 2);
  assert.ok(w.state().current_position.qty < 0.5); assert.match(w.log()[0].detail, /made smaller to fit the day’s loss cap/); clean(w);
});

test("every way out: stop, target, time limit, webhook, half off at the first target, KILL, DEACTIVATE", async () => {
  const opened = async (o) => { const w = world(o); await tick(w, 2); assert.equal(w.text()[0], "Would have opened ETH long"); return w; };
  const w1 = await opened(); w1.x.mark = 1915; await tick(w1); // −4.3%: inside the 5% jump rule
  assert.equal(w1.text()[0], "Would have closed ETH long at its stop"); assert.ok(w1.log()[0].pnl < -85 && w1.state().daily_pnl === w1.log()[0].pnl); clean(w1);
  const w2 = await opened(); w2.x.mark = 2080; await tick(w2); w2.x.mark = 2125; await tick(w2);
  assert.equal(w2.text()[0], "Would have closed ETH long at its target"); assert.ok(w2.log()[0].pnl > 120); clean(w2);
  const w3 = await opened({ config: { maxHoldHours: 1 } }); w3.minute += 60; await tick(w3); assert.match(w3.text()[0], /at its time limit$/); clean(w3);
  const w4 = await opened(); w4.kv.set(`agent:webhook_signal:${ADDR}`, JSON.stringify({ action: "CLOSE", timestamp: T0 })); await tick(w4); assert.match(w4.text()[0], /at a webhook close$/); clean(w4);
  const w5 = await opened({ config: { takeProfits: [{ pct: 2, sizePct: 50 }, { pct: 6, sizePct: 50 }] } }); w5.x.mark = 2045; await tick(w5);
  assert.equal(w5.text()[0], "Would have taken part profit on ETH long"); assert.equal(w5.state().current_position.remaining_qty, 0.5); clean(w5);
  const w6 = await opened(); w6.kv.set(`agent:kill:${ADDR}`, "1"); await tick(w6); assert.match(w6.text()[0], /at the kill switch$/); assert.equal(w6.state().active, false); clean(w6);
  const w7 = await opened(); w7.kv.set(`agent:stop:${ADDR}`, JSON.stringify({ at: T0 + w7.minute * MIN })); await tick(w7);
  assert.equal(w7.state().active, true, "an open trade is managed to its own exit"); w7.x.mark = 1915; await tick(w7, 2); assert.equal(w7.state().active, false); clean(w7);
});

test("the owner's taps on a dry run trade: the stop moves and half comes off on its own book, nothing is sent, and the log says who asked", async () => {
  const tap = async (w, action) => assert.equal((await handleAgentTap({ kv: w.KV, address: ADDR, now: T0 + w.minute * MIN, body: { action, trade: tradeIdOf(w.state().current_position) } })).status, 200);
  for (const key of [true, false]) for (const direction of ["LONG", "SHORT"]) {
    const w = world({ key, signal: { direction }, config: { tpPercent: 20, callbackUrl: "https://hook/x", webhookSecret: "s".repeat(16) } }), way = direction === "LONG" ? 1 : -1, name = `ETH ${direction.toLowerCase()}`;
    await tick(w, 2); w.x.mark = 2000 + way * 40; await tick(w); await tap(w, "half"); await tap(w, "breakeven"); await tick(w, 4);
    const p = w.state().current_position, [r] = w.log();
    assert.equal(r.text, `Would have taken half off ${name}, as you asked`); assert.match(r.detail, /^out at \$.* · book cost .* · before fees and funding$/); assert.ok(r.pnl > 19 && r.pnl < 20);
    assert.deepEqual([p.remaining_qty, p.halves, p.taps.half.ok, p.taps.breakeven.ok], [0.5, 1, true, true], "once, however often the ask is read"); clean(w);
    w.x.mark = 2000; await tick(w);
    assert.equal(w.text()[0], `Would have closed ${name} at its break-even stop`); assert.equal(w.text().length, 3); assert.equal(w.state().current_position, null);
    assert.ok(Math.abs(w.state().daily_pnl - w.log()[0].pnl - r.pnl) < 1e-9, "the day counts both parts once"); clean(w);
  }
  const no = world(); await tick(no, 2); no.x.mark = 1990; await tap(no, "breakeven"); await tick(no, 3);
  assert.equal(no.told.filter((m) => /Stop not moved to break-even: dry run ETH LONG/.test(m.text)).length, 1); clean(no);
});

test("one wild price closes nothing; the same one a minute later does", async () => {
  const w = world(); await tick(w, 2); w.x.mark = 1000; await tick(w);
  assert.ok(w.state().current_position); assert.match(w.text()[0], /^Held ETH: its price jumped/);
  w.x.mark = 2000; await tick(w); assert.ok(w.state().current_position); assert.equal(w.state().current_position.price_doubt, undefined);
  w.x.mark = 1000; await tick(w, 2); assert.match(w.text()[0], /^Would have closed ETH long at its stop/); clean(w);
});

test("DCA: each safety order asks the market first, and is only written down", async () => {
  const dca = { maxSafetyOrders: 2, safetyOrderStepPct: 2, safetyOrderStepScale: 1, safetyOrderVolumeScale: 1 };
  const w = world({ config: { dcaEnabled: true, dca } }); await tick(w, 2); w.x.mark = 1955; w.x.spread = 14; await tick(w);
  assert.match(w.text()[0], /^Skipped a safety order on ETH: spread too wide/); assert.equal(w.state().current_position.filled_safety_orders, 0);
  w.x.spread = 0.2; await tick(w); assert.equal(w.text()[0], "Would have added to ETH long"); assert.equal(w.state().current_position.filled_safety_orders, 1); clean(w);
});

test("its losses stay its own: the real day's counts come back when it ends, and a trade still open goes", async () => {
  const w = world({ state: { daily_pnl: -12, trades_today: 2, loss_streak: 1, last_signal_key: "k" } }); await tick(w, 2); w.x.mark = 1915; await tick(w);
  assert.ok(w.state().daily_pnl < -80); assert.equal(w.state().trades_today, 1);
  w.minute += 20; w.signal(); w.x.mark = 2000; await tick(w, 1); assert.ok(w.state().current_position?.dry);
  w.set({ mode: "PAPER" }); w.kv.set(`agent:signal:${ADDR}`, JSON.stringify({ direction: "NONE", timestamp: T0 })); await tick(w);
  const s = w.state(); assert.deepEqual([s.daily_pnl, s.trades_today, s.loss_streak, s.last_signal_key, s.current_position, s.before_dry], [-12, 2, 1, "k", null, undefined]);
  assert.ok(w.text().length >= 3, "the log stays"); clean(w);
});

test("mode spelled another way is still a dry run, never live", async () => {
  for (const mode of ["DRY_RUN", "Dry run", " dry-run ", "dryrun"]) { const w = world({ config: { mode } }); await tick(w, 2); assert.equal(w.text()[0], "Would have opened ETH long", mode); clean(w, mode); }
});

test("no lock, no start: it waits, and still sends nothing", async () => {
  const w = world({ lock: false }); await tick(w, 3); assert.deepEqual(w.log(), []); assert.equal(w.state().before_dry, undefined); clean(w);
});

test("400 seeded runs with prices, books, storage and settings failing at random: never one request that wasn't public", async () => {
  const rnd = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let opened = 0, closed = 0, skipped = 0;
  for (let i = 0; i < 400; i++) {
    const r = rnd(i + 1), pick = (a) => a[Math.floor(r() * a.length)], bad = r() < 0.7;
    const w = world({
      rule: (k) => (bad && r() < 0.15 ? (k === "book" ? pick(["down", "closed", "refused", TIMEOUT]) : pick([TIMEOUT, [500, { success: false }], [429, { success: false, code: -1003 }], [200, { success: true }]])) : undefined),
      kvRule: (op, k) => (bad && r() < 0.02 && !/users/.test(k) ? new Error("KV 500") : undefined),
      signal: { direction: pick(["LONG", "SHORT"]) },
      config: { tpPercent: pick([1, 3]), slPercent: pick([1, 2.5]), maxHoldHours: pick([1, 24]), ...(r() < 0.3 ? { dcaEnabled: true, dca: { maxSafetyOrders: 2, safetyOrderStepPct: 0.8, safetyOrderStepScale: 1, safetyOrderVolumeScale: 1 } } : {}), ...(r() < 0.3 ? { trailingStopPct: 0.5, takeProfits: [{ pct: 0.5, sizePct: 50 }, { pct: 3, sizePct: 50 }] } : {}), ...(r() < 0.2 ? { breakevenTriggerPct: 0.4 } : {}), ...(r() < 0.2 ? { maxPortfolioDeltaUsd: 5000 } : {}) },
    });
    for (let m = 0; m < 14; m++) {
      w.x.mark = Math.round(w.x.mark * (1 + (r() - 0.5) * 0.03) * 100) / 100; w.x.spread = r() < 0.1 ? 12 : 0.2;
      if (r() < 0.2) w.minute += 15;
      if (!w.state().current_position) w.signal();
      if (r() < 0.04) w.kv.set(`agent:kill:${ADDR}`, "1");
      if (w.state().current_position && r() < 0.15) w.kv.set(tapKey(pick(["half", "breakeven"]), ADDR), JSON.stringify({ at: T0 + w.minute * MIN, trade: tradeIdOf(w.state().current_position) }));
      if (r() < 0.05) w.kv.set(`agent:webhook_signal:${ADDR}`, JSON.stringify(r() < 0.5 ? { action: "CLOSE", timestamp: T0 + w.minute * MIN } : { symbol: ETH, direction: "SHORT", timestamp: T0 + w.minute * MIN }));
      await tick(w, 1, r() < 0.1 ? "* * * * *" : null);
      if (r() < 0.05) w.kv.set(`agent:state:${ADDR}`, JSON.stringify({ ...w.state(), active: true }));
    }
    clean(w, `run ${i}`); assert.ok((w.state().skip_log ?? []).length <= 50);
    for (const t of w.text()) { if (/^Would have opened/.test(t)) opened++; else if (/^Would have closed/.test(t)) closed++; else if (/^(Skipped|New trades)/.test(t)) skipped++; }
  }
  assert.ok(opened > 300 && closed > 250 && skipped > 100, `it really traded: ${opened} opened, ${closed} closed, ${skipped} skipped`);
});

test("a live trade still open when the switch slips through: finished as the live trade it is, before any dry run starts", async () => {
  const live = { symbol: ETH, direction: "LONG", entry_price: 2000, qty: 1, remaining_qty: 1, opened_at: T0 - 60 * MIN, current_price: 2000, slPercent: 4, tpPercent: 6, takeProfits: [{ pct: 6, sizePct: 100 }], paper: false, backstop: { id: 9, trigger: 1880, checkedAt: T0 } };
  assert.equal(needsLivePass(ADDR, JSON.stringify({ current_position: live }), JSON.stringify(CONFIG)), true, "first in line, with the live agents");
  const w = world({ state: { current_position: live } }); w.x.pos = 1; await tick(w, 1, "* * * * *");
  assert.equal(w.state().before_dry, undefined); assert.equal(w.state().current_position.paper, false); assert.ok(w.x.private.some((p) => p.includes("/v1/position/")), "it is still looked after with its key");
});

test("a dry run waits behind real money: the paper pass, whatever an old live run left", () => {
  const live = (state, config = CONFIG) => needsLivePass(ADDR, JSON.stringify(state), JSON.stringify(config));
  assert.equal(live({}), false); assert.equal(live({ current_position: { paper: true, dry: true } }), false); assert.equal(live({ backstop_cleanup: [{ id: 1 }] }), false);
  assert.equal(live({ unsaved_trades: [{}] }), true, "a real closed trade not saved yet still goes first");
  assert.equal(live({}, { ...CONFIG, mode: "AUTONOMOUS" }), true); assert.equal(live({}, { ...CONFIG, mode: undefined }), true, "an agent with no mode saved behaves as before");
  assert.ok(PAPER_CLAIM_MS > 0);
});

test("live slippage (2026-12-27) never touches a dry run: same reads, writes, trades and log with terrible live fills on its record", async () => {
  const bad = { live_slip: [1, 2, 3].map((i) => ({ t: T0 - i, symbol: ETH, kind: "entry", bps: 900 })), slip_pause: { at: T0 - 1, kind: "fill", symbol: ETH, bps: 900 } };
  const go = async (state) => { const w = world({ state }); await tick(w, 3); w.x.mark = 1900; await tick(w, 3); const { live_slip, slip_pause, ...s } = w.state(); return { ops: w.ops, s, text: w.text(), private: w.x.private }; };
  const plain = await go({}); assert.deepEqual([plain.text[0], plain.text.at(-1), plain.s.active], ["Would have closed ETH long at its stop", "Would have opened ETH long", true]);
  assert.deepEqual(await go(bad), plain);
});

test("house paper runs: no log, no extra read, no extra write, whatever holds them back", async () => {
  const address = Object.values(HOUSE_PAPER_IDS)[0].toLowerCase(), house = (o) => world({ address, key: false, ...o, config: { mode: "PAPER", ...o.config } });
  const cases = [
    ["cap reached", { state: { trades_today: 20 } }, 1], ["cooldown", { state: { last_trade_time: T0 } }, 0], ["weak signal", { signal: { confidence: 10 } }, 0], ["old signal", { config: { maxSignalAgeSec: 1 }, signal: { timestamp: T0 - 5 * MIN } }, 0],
    ["too small", { config: { capitalPerTrade: 1 } }, 0], ["exit settings", { config: { exitContract: "R_CONTRACT", maxHoldHours: 5 } }, 0], ["price unread", { rule: (k) => (k === "price" ? TIMEOUT : undefined) }, 0], ["exposure", { config: { maxPortfolioDeltaUsd: 100 } }, 0],
    ["filters", { signal: { symbol: null, direction: "NONE", skipped: [{ by: "session", symbol: ETH, direction: "LONG", n: {} }] } }, 0],
  ];
  for (const [name, o, writes] of cases) {
    const w = house(o); await tick(w, 5);
    assert.equal(w.state().skip_log, undefined, name); assert.equal(w.ops.filter((k) => k === `put agent:state:${address}`).length, writes, name);
    assert.equal(w.x.sockets, 0, name);
  }
  const w = house({}); await tick(w, 3); const p = w.state().current_position;
  assert.deepEqual([p.entry_price, p.entry_fill, p.paper, p.dry, w.state().skip_log, w.x.sockets], [2000, "paper", true, undefined, undefined, 0], "at the mark, as always");
  const odd = house({ config: { mode: "dry_run" } }); await tick(odd, 3); assert.equal(odd.state().current_position ?? null, null, "a house run is paper or nothing"); assert.deepEqual(odd.x.private, []);
});

test("KV: a held agent writes its record once a reason, not once a minute", async () => {
  const w = world(); w.x.spread = 14; await tick(w); w.ops.length = 0; await tick(w, 9);
  assert.equal(w.ops.filter((k) => k.startsWith("put agent:state")).length, 1);
  assert.deepEqual([...new Set(w.ops.filter((k) => k.startsWith("put ")).map((k) => k.split(" ")[1].split(":0x")[0]))].filter((k) => !k.startsWith("ops:")), ["agent:state"], "no key of its own");
});
