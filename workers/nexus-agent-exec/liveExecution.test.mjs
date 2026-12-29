// The DEPLOYED worker (index.js) against a stand-in Orderly that can refuse, time out, part-fill and lose replies
// (borst 2026-12-24). Three failures it must survive: a stop that won't go on, the same signal fired twice, and a part fill.
// Then the same three, plus lost KV writes, mixed at random over 250 seeded runs. No network: every fetch lands here.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { pid } from "node:process";
import { fileURLToPath } from "node:url";
import bs58 from "bs58";
import { defaultPicks, forkAgentConfig } from "../../app/lib/forkConfig.mjs";
import { NexusLock, LOCK_KEYS, holdLease } from "../nexus-lab-api/lock.mjs";
import { handleAgentKill } from "../nexus-lab-api/routes-kill.mjs";
import { handleAgentStop, switchOn } from "../nexus-lab-api/agentSwitch.mjs";
import { HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { handleAgentTap } from "../nexus-lab-api/routes-tap.mjs";
import { breakevenPct, tapKey, tradeIdOf } from "../../app/lib/tradeTaps.mjs";
import { agentStory } from "../../app/lib/agentStory.mjs";
import { skipLogView } from "../../app/lib/skipLog.mjs";
import { troubleSeverity } from "../../app/lib/liveCheckView.mjs";

// index.js is an ES module without a package "type", which Node won't import by that name: run a byte-for-byte copy.
async function loadWorker() {
  const copy = fileURLToPath(new URL(`./.index.live-test-${pid}.mjs`, import.meta.url));
  writeFileSync(copy, readFileSync(new URL("./index.js", import.meta.url)));
  try { return (await import(copy)).default; } finally { rmSync(copy, { force: true }); }
}
const worker = await loadWorker();

const MIN = 60_000, T0 = Date.UTC(2026, 11, 24, 12), ETH = "PERP_ETH_USDC", WLD = "PERP_WLD_USDC", MARK = 2000;
const ADDR = "0x00000000000000000000000000000000000000aa";
const r8 = (n) => parseFloat(n.toFixed(8));
const TIMEOUT = Symbol("no answer"), LOST = Symbol("done, reply lost");

/** Orderly, as far as exec can see it. `rule(kind, ctx)` returns a fault for a request, or nothing. */
function orderly(rule = () => {}) {
  const x = { pos: 0, avg: 0, orders: [], algos: [], trades: [], history: [], sent: [], stopPosts: 0, stopCancels: 0, nextId: 100, mark: MARK, fills: 0,
    // The market as PR D's checks see it. `pub` = a public price that differs from the real one; `spread` in dollars; `depth` in ETH a level.
    pub: null, row: {}, info: {}, spread: 0.2, depth: 500, collateral: 50_000, others: [], leverage: [], reads: [],
    // 1m: `dead` = Orderly refuses every request this key signs; `keep` = exits outlive the position; `strict` = a reduce-only order over what is open is refused.
    dead: false, keyInfo: {}, keep: false, strict: false, liq: null, free: 5000,
    // 1n: `down` = nothing on Orderly answers; `maint` = its status page says maintenance; `signed` = requests this key signed; `lagPos` = the size a trailing position read still shows.
    down: false, maint: false, page: true, signed: 0, lagPos: null };
  const minute = () => (x.clock() - T0) / MIN, shown = (o) => !(o.showAt > minute()); // an order Orderly took and doesn't list yet
  const hiddenIds = () => new Set(x.orders.filter((o) => !shown(o)).map((o) => o.order_id));
  const ok = (data) => [200, { success: true, data }];
  const fill = (side, qty, price, order_id) => x.trades.unshift({ id: x.nextId++, symbol: ETH, side, order_id, executed_price: price, executed_quantity: qty, executed_timestamp: x.clock(), fee: 0, realized_pnl: 0 });
  // Closed by someone other than exec: Orderly's stop, its owner by hand, a liquidation. `shown: false` = no list has it yet.
  x.outside = (price, qty = Math.abs(x.pos), { fired = false, shown = true } = {}) => {
    const side = x.pos > 0 ? "SELL" : "BUY", show = () => { fill(side, qty, price, x.nextId++); };
    x.pos = r8(x.pos + (side === "BUY" ? qty : -qty));
    if (Math.abs(x.pos) < 1e-9) { x.pos = 0; if (!x.keep) x.algos = []; }
    if (fired) x.stopFired = true;
    if (shown) show();
    return show;
  };
  const apply = (o, qty) => {
    const signed = o.side === "BUY" ? qty : -qty;
    const at = x.slip == null ? (o.reduce_only ? x.mark - 2 : x.mark + 1) : x.mark * (1 + (o.side === "BUY" ? x.slip : -x.slip) / 1e4); // x.slip = this fill, in bps worse than the mark
    fill(o.side, qty, at, o.order_id);
    if (!o.reduce_only) x.avg = x.mark;
    x.pos = r8(x.pos + signed);
    o.total_executed_quantity = r8((o.total_executed_quantity || 0) + qty); o.average_executed_price = at;
    if (Math.abs(x.pos) < 1e-9) { x.pos = 0; if (!x.keep) x.algos = []; } // Orderly drops a position's stop with the position
    x.fills++;
  };
  x.apply = apply;
  x.handle = (method, path, q, body) => {
    const fault = (kind, ctx) => rule(kind, ctx, x);
    x.reads.push(path);
    if (x.candles && path === "/tv/history") { const end = Math.floor(x.clock() / 3_600_000) * 3600, t = Array.from({ length: 1200 }, (_, i) => end - (1200 - i) * 3600); return [200, { s: "ok", t, o: t.map(() => 2000), h: t.map(() => 2020), l: t.map(() => 1980), c: t.map(() => 2000), v: t.map(() => 1) }]; }
    const open = path.startsWith("/v1/public") || path === "/v1/get_orderly_key";
    if (!open) x.signed++;
    if (path === "/v1/public/system_info") return !x.page ? [403, "<html>challenge</html>"] : x.maint ? ok({ status: 2, msg: "System is under maintenance." }) : x.down ? [503, "<html>unavailable</html>"] : ok({ status: 0, msg: "System is functioning properly." });
    if (x.down) return [503, "<html>unavailable</html>"];
    if (path === "/v1/get_orderly_key") { const f = fault("keyinfo"); return f ?? (x.keyInfo ? ok({ orderly_key: q.get("orderly_key"), key_status: "ACTIVE", scope: "read,trading", expiration: T0 + 30 * 24 * 60 * MIN, ...x.keyInfo }) : [200, { success: false, code: -1607, message: "Account not found." }]); }
    if (x.dead && !path.startsWith("/v1/public")) return [401, { success: false, code: -1002, message: "orderly-key is invalid or expired" }];
    if (path === `/v1/public/futures/${ETH}`) {
      const f = fault("public"); if (f) return f;
      return ok({ mark_price: x.pub ?? x.mark, index_price: x.mark, "24h_amount": 5e6, ...x.row });
    }
    if (path === `/v1/public/futures/${WLD}`) return [200, { success: true }]; // delisted: Orderly's exact answer for one
    if (path === "/v1/public/info") return ok({ rows: ["PERP_BTC_USDC", ETH, ...Array.from({ length: 60 }, (_, i) => `PERP_C${i}_USDC`)].map((symbol) => ({ symbol })) });
    if (path === `/v1/public/info/${ETH}`) return ok({ base_tick: 0.001, base_min: 0.001, min_notional: 10, quote_tick: 0.01, base_imr: 0.01, base_mmr: 0.006, imr_factor: 1.724e-7, status: "ACTIVE", ...x.info });
    if (path === "/v1/client/info") { const f = fault("fees"); return f ?? ok({ futures_taker_fee_rate: 5, rwa_taker_fee_rate: 6 }); }
    if (path === "/v1/client/leverage") { const f = fault("leverage", body); if (f) return f; x.leverage.push(body.leverage); return ok({}); }
    if (path === `/v1/orderbook/${ETH}`) {
      const f = fault("book"); if (f) return f;
      const side = (s) => Array.from({ length: 5 }, (_, i) => ({ price: x.mark + s * (x.spread / 2 + i * 0.1), quantity: x.depth }));
      return ok({ asks: side(1), bids: side(-1) });
    }
    if (path === "/v1/positions") { const f = fault("account"); return f ?? ok({ total_collateral_value: x.collateral, free_collateral: x.free, rows: x.others }); }
    if (path.startsWith("/v1/position/")) { const f = fault("position"); return f ?? ok({ symbol: ETH, position_qty: x.lagPos?.until > minute() ? x.lagPos.qty : x.pos, average_open_price: x.avg, mark_price: x.mark, ...(x.liq === null ? {} : { est_liq_price: x.liq }) }); }
    if (path === "/v1/order" && method === "POST") {
      const exit = !!body.reduce_only;
      const f = fault(exit ? "close" : "entry", body) ?? {};
      if (Array.isArray(f) || f === TIMEOUT) return f;
      const room = body.side === "BUY" ? -x.pos : x.pos;
      if (exit && !(room > 0)) return [400, { success: false, code: -1105, message: "reduce only rejected" }];
      if (exit && x.strict && body.order_quantity > room + 1e-9) return [400, { success: false, code: -1105, message: "reduce only quantity over the position" }];
      const o = { ...body, order_id: x.nextId++, quantity: body.order_quantity, status: "NEW", total_executed_quantity: 0, average_executed_price: null, symbol: ETH, ...(f.lag ? { showAt: minute() + f.lag } : {}) };
      if (f.lag && f.posLag) x.lagPos = { until: minute() + f.lag, qty: x.pos };
      x.orders.unshift(o); x.sent.push(o);
      const want = exit ? Math.min(body.order_quantity, room) : body.order_quantity;
      const got = f.fill === undefined ? want : Math.min(want, f.fill);
      if (got > 0) apply(o, got);
      o.status = got >= body.order_quantity ? "FILLED" : f.working ? "PARTIAL_FILLED" : "CANCELLED";
      return f.reply ?? (f.lost ? LOST : ok({ order_id: o.order_id, client_order_id: body.client_order_id }));
    }
    if (path === "/v1/order" && method === "DELETE") {
      const o = x.orders.find((r) => String(r.order_id) === q.get("order_id"));
      if (o && o.status !== "FILLED") o.status = "CANCELLED";
      return ok({ status: "CANCEL_SENT" });
    }
    if (path === "/v1/orders") {
      const f = fault("orders"); if (f) return f;
      return ok({ rows: x.orders.filter((o) => shown(o) && (!q.get("status") || ["NEW", "PARTIAL_FILLED"].includes(o.status))).slice(0, Number(q.get("size")) || 25) });
    }
    if (path.startsWith("/v1/client/order/")) { // a missing one = Orderly's documented "The data does not exist"
      const f = fault("byid") ?? fault("orders"); if (f) return f;
      const o = x.orders.find((r) => shown(r) && r.client_order_id === path.split("/").pop());
      return o ? ok(o) : [500, { success: false, code: -1000, message: "The data does not exist." }];
    }
    if (path === "/v1/trades") { const f = fault("trades"); return f ?? ok({ rows: x.trades.filter((t) => t.executed_timestamp >= Number(q.get("start_t")) && !hiddenIds().has(t.order_id)) }); }
    if (path === "/v1/position_history") { const f = fault("history"); return f ?? ok({ rows: x.history }); }
    if (path.startsWith("/v1/order/")) { const f = fault("order"); if (f) return f; return ok(x.orders.find((o) => String(o.order_id) === path.split("/").pop())); }
    if (path === "/v1/algo/order" && method === "POST") {
      x.stopPosts++;
      const f = fault("stop", body) ?? {};
      if (Array.isArray(f) || f === TIMEOUT) return f;
      if (x.algos.length) return [400, { success: false, code: -1, message: "one position TP/SL per market" }];
      const a = { algo_order_id: x.nextId++, symbol: ETH, algo_type: "POSITIONAL_TP_SL", margin_mode: "CROSS", root_algo_status: "NEW", child_orders: body.child_orders };
      if (!f.hidden) x.algos.push(a);
      return f.lost ? LOST : ok({ order_id: a.algo_order_id });
    }
    if (path === "/v1/algo/order" && method === "DELETE") { x.stopCancels++; x.algos = x.algos.filter((a) => String(a.algo_order_id) !== q.get("order_id")); return ok({}); }
    if (path === "/v1/algo/orders") { const f = fault("algos"); return f ?? ok({ rows: x.algos }); }
    if (path.startsWith("/v1/algo/order/")) return ok({ root_algo_status: x.stopFired ? "FILLED" : "CANCELLED" });
    throw new Error(`unhandled ${method} ${path}`);
  };
  return x;
}

const CONFIG = { mode: "AUTONOMOUS", signalMode: "FUNDING_ONLY", symbols: [ETH], capitalPerTrade: 400, leverage: 5, tpPercent: 6, slPercent: 4, maxHoldHours: 24, maxDailyLossUsdc: 1000, maxTradesPerDay: 20 };

/** One account + one agent. `tick()` runs the worker once; `at` moves the clock a minute a tick. */
function world({ rule, config = {}, signal = {}, state = {}, lock = true, kvRule = () => {} } = {}) {
  const kv = new Map(), told = [], ledger = [], locks = new Map();
  const x = orderly(rule);
  const w = { kv, x, told, ledger, minute: 0 };
  x.clock = () => T0 + w.minute * MIN;
  w.KV = {
    get: async (k) => { const f = kvRule("get", k, w); if (f instanceof Error) throw f; return f !== undefined ? f : kv.get(k) ?? null; },
    put: async (k, v) => { const f = kvRule("put", k, w); if (f instanceof Error) throw f; kv.set(k, v); },
    delete: async (k) => void kv.delete(k),
  };
  kv.set("agent:users", JSON.stringify([ADDR]));
  kv.set(`agent:config:${ADDR}`, JSON.stringify({ ...CONFIG, ...config }));
  kv.set(`agent:key:${ADDR}`, JSON.stringify({ tradingKey: bs58.encode(new Uint8Array(32).fill(7)), accountId: "0xacc" }));
  kv.set(`agent:state:${ADDR}`, JSON.stringify({ active: true, last_reset: T0, funnel_live_sent: true, ...state }));
  kv.set(`tg:chat:${ADDR}`, "owner");
  w.signal = (s = {}) => kv.set(`agent:signal:${ADDR}`, JSON.stringify({ symbol: ETH, direction: "LONG", confidence: 80, timestamp: T0, sourceT: T0 - 5 * MIN, ...signal, ...s }));
  w.signal();
  const ns = {
    idFromName: (k) => k,
    get: (k) => {
      if (!locks.has(k)) { const m = new Map(); locks.set(k, new NexusLock({ storage: { get: async (a) => m.get(a), put: async (a, b) => void m.set(a, b), delete: async (a) => void m.delete(a) } })); }
      // One request at a time, as a Durable Object's input gate has it: two runs asking in the same instant can't both be first.
      return { fetch: (u) => { if (lock === "down") return Promise.reject(new Error("lock down")); const l = locks.get(k), r = (l.gate ?? Promise.resolve()).then(() => l.fetch(new Request(u))); l.gate = r.catch(() => {}); return r; } };
    },
  };
  w.env = { NEXUS_AGENT: w.KV, TELEGRAM_TOKEN: "t", OPS_TELEGRAM_CHAT_ID: "ops", SUPABASE_URL: "https://db", SUPABASE_SERVICE_KEY: "k", ...(lock ? { NEXUS_LOCK: ns } : {}) };
  // Supabase: takes every row, unless a test swaps `w.db`.
  w.take = (row) => { ledger.push(row); return [201, {}]; };
  w.db = (method, q, row) => (method === "POST" ? w.take(row) : [200, ledger.filter((r) => [...q].every(([k, v]) => (v === "is.null" ? r[k] == null : !v.startsWith("eq.") || v === `eq.${r[k]}`))).map((_, i) => ({ id: i }))]);
  w.state = () => JSON.parse(kv.get(`agent:state:${ADDR}`));
  w.entries = () => x.sent.filter((o) => !o.reduce_only);
  w.closes = () => x.sent.filter((o) => o.reduce_only);
  return w;
}

async function run(w, fn) {
  const real = { fetch: globalThis.fetch, st: globalThis.setTimeout, log: console.log, err: console.error, warn: console.warn };
  mock.timers.enable({ apis: ["Date"], now: T0 + w.minute * MIN });
  globalThis.setTimeout = (f, ms, ...a) => { (w.waits ??= []).push(ms); return real.st(f, 0, ...a); };
  console.log = console.error = console.warn = () => {};
  globalThis.fetch = async (u, init = {}) => {
    const url = new URL(String(u));
    if (url.host === "api.telegram.org") { w.told.push(JSON.parse(init.body)); return new Response("{}"); }
    if (url.host === "db") { const [status, body] = w.db(init.method || "GET", url.searchParams, init.body ? JSON.parse(init.body) : null); return new Response(JSON.stringify(body), { status }); }
    const a = w.x.handle(init.method || "GET", url.pathname, url.searchParams, init.body ? JSON.parse(init.body) : null);
    if (a === TIMEOUT || a === LOST) throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    return new Response(typeof a[1] === "string" ? a[1] : JSON.stringify(a[1]), { status: a[0], headers: a[2] ?? {} });
  };
  try { return await fn(); }
  finally { mock.timers.reset(); globalThis.fetch = real.fetch; globalThis.setTimeout = real.st; console.log = real.log; console.error = real.err; console.warn = real.warn; }
}
const once = (w) => worker.scheduled({ cron: w.cron ?? "* * * * *" }, w.env, { waitUntil() {} });
const tick = (w, n = 1) => run(w, async () => { for (let i = 0; i < n; i++) { mock.timers.setTime(T0 + w.minute * MIN); await once(w); w.minute++; } });
const REFUSED = [400, { success: false, code: -1103, message: "stop refused" }];
const LIMITED = [429, { success: false, code: -1003, message: "rate limit exceeded" }];

test("the ordinary entry: one order with our id, its stop seen on Orderly, state = the fill", async () => {
  const w = world(); await tick(w);
  const [o] = w.entries(), p = w.state().current_position;
  assert.equal(w.entries().length, 1); assert.equal(w.closes().length, 0);
  assert.match(o.client_order_id, /^nx[0-9a-f]{32}$/);
  assert.equal(p.qty, 1); assert.equal(p.entry_price, 2001); assert.equal(p.entry_fill, "exchange"); assert.equal(p.order_id, o.order_id);
  assert.equal(w.x.algos.length, 1);
  assert.equal(p.backstop.trigger, 1880.94, "1.5× the 4% stop, from the real fill");
  assert.equal(w.x.algos[0].child_orders[0].reduce_only, true);
  assert.equal(w.kv.has(`agent:entry:${ADDR}`), false, "the note is gone once the position is saved");
  await tick(w, 3);
  assert.equal(w.entries().length, 1);
});

// ── 1. The stop won't go on ─────────────────────────────────────────────────────────────────────────────────
test("stop refused: closed in the same tick, reduce-only, exactly what filled; recorded, owner + ops told", async () => {
  const w = world({ rule: (k) => (k === "stop" ? REFUSED : k === "entry" ? { fill: 0.6 } : undefined) }); await tick(w);
  assert.equal(w.x.stopPosts, 5, "bounded");
  assert.deepEqual(w.closes().map((o) => [o.side, o.quantity, o.reduce_only]), [["SELL", 0.6, true]]);
  assert.equal(w.x.pos, 0);
  const s = w.state();
  assert.equal(s.current_position, null);
  assert.equal(s.live_incidents[0].kind, "no_stop"); assert.equal(s.live_incidents[0].detail, "stop refused");
  assert.equal(w.ledger.length, 1); assert.equal(w.ledger[0].reason, "NO_STOP"); assert.equal(w.ledger[0].qty, 0.6);
  const alerts = w.told.filter((m) => /no stop could be set/.test(m.text));
  assert.deepEqual(alerts.map((m) => m.chat_id), ["owner", "ops"]);
  await tick(w, 20);
  assert.equal(w.entries().length, 1, "the same signal isn't tried again");
});

test("a rate limit or a timeout on the stop is ridden out: no close", async () => {
  for (const bad of [LIMITED, TIMEOUT, [503, {}]]) {
    let n = 0;
    const w = world({ rule: (k) => (k === "stop" && ++n < 4 ? bad : undefined) }); await tick(w);
    assert.equal(w.x.algos.length, 1); assert.equal(w.closes().length, 0); assert.ok(w.state().current_position.backstop.id);
  }
});

test("the stop landed but its reply was lost: found by its trigger, kept, never placed twice", async () => {
  const w = world({ rule: (k) => (k === "stop" ? { lost: true } : undefined) }); await tick(w);
  assert.equal(w.x.algos.length, 1); assert.equal(w.closes().length, 0);
  assert.equal(w.state().current_position.backstop.recovered, true);
});

test("Orderly takes the stop but never shows it: not protected, so closed, and that stop is cancelled", async () => {
  const w = world({ rule: (k) => (k === "stop" ? { hidden: true } : undefined) }); await tick(w);
  assert.equal(w.x.pos, 0); assert.equal(w.state().current_position, null); assert.ok(w.x.stopCancels >= 1);
});

test("the stop can't be READ back either: closed (a guess isn't protection)", async () => {
  let filled = false;
  const w = world({ rule: (k) => { if (k === "entry") filled = true; return k === "algos" && filled ? LIMITED : undefined; } }); await tick(w);
  assert.equal(w.x.pos, 0); assert.equal(w.state().current_position, null);
});

test("no stop AND no close: said at once, retried every tick until flat, booked once", async () => {
  let down = true;
  const w = world({ rule: (k) => (down && (k === "stop" || k === "close") ? LIMITED : undefined) }); await tick(w);
  assert.equal(w.x.pos, 1); assert.ok(w.told.some((m) => /OPEN WITH NO STOP/.test(m.text)));
  assert.equal(w.state().current_position.close_progress.reason, "NO_STOP");
  await tick(w, 2); assert.equal(w.x.pos, 1);
  down = false; await tick(w);
  assert.equal(w.x.pos, 0); assert.equal(w.state().current_position, null);
  assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty]), [["NO_STOP", 1]]);
});

test("a live position from before this rule, or adopted, gets a stop or is closed", async () => {
  const w = world({ rule: (k) => (k === "stop" ? REFUSED : undefined) });
  w.x.pos = -1; w.x.avg = 2000; await tick(w); // a ghost: open on Orderly, unknown to the agent
  assert.equal(w.x.pos, 0); assert.deepEqual(w.closes().map((o) => o.side), ["BUY"]);
  assert.equal(w.entries().length, 0);
});

test("no stop distance at all, or no lock: no order is ever sent", async () => {
  for (const o of [{ config: { slPercent: 0 } }, { config: { slPercent: null } }, { lock: false }, { lock: "down" }]) {
    const w = world(o); await tick(w, 2); assert.equal(w.x.sent.length, 0, JSON.stringify(o));
  }
});

test("the owner's live pause: no order while it is on or unreadable; an open position is still managed", async () => {
  const on = world(); on.kv.set("ops:halt:live", JSON.stringify({ on: true, reason: "test" })); await tick(on, 2);
  assert.equal(on.x.sent.length, 0);
  const unread = world({ kvRule: (op, k) => (k === "ops:halt:live" ? new Error("KV 500") : undefined) }); await tick(unread, 2);
  assert.equal(unread.x.sent.length, 0);
  const open = world(); await tick(open); open.kv.set("ops:halt:live", JSON.stringify({ on: true })); open.x.mark = 1900; await tick(open);
  assert.equal(open.x.pos, 0);
});

test("a DCA entry gets a stop too, beyond the whole ladder", async () => {
  const dca = { maxSafetyOrders: 3, safetyOrderStepPct: 2, safetyOrderStepScale: 1.5, safetyOrderVolumeScale: 1.5 };
  const w = world({ config: { dcaEnabled: true, dca } }); await tick(w);
  const p = w.state().current_position;
  assert.ok(p.dca); assert.equal(w.x.algos.length, 1);
  assert.ok(p.backstop.trigger < p.base_entry_price * (1 - 0.095), "past the last safety order (−9.5%)");
});

// ── 1b. The stop is looked for again (every 3 minutes) ─────────────────────────────────────────────────────────
const stopReads = (w) => w.reads ?? 0;
test("the stop is looked for every 3 minutes, not every tick, and nothing is placed while it rests", async () => {
  let w = null; w = world({ rule: (k) => { if (k === "algos") w.reads = stopReads(w) + 1; } }); await tick(w);
  const n = stopReads(w); await tick(w, 9);
  assert.equal(stopReads(w) - n, 3); assert.equal(w.x.stopPosts, 1); assert.equal(w.closes().length, 0);
});

test("the stop disappears: put back at the same price, recorded, owner + ops told once", async () => {
  const w = world(); await tick(w); const first = w.state().current_position.backstop;
  w.x.algos = []; await tick(w, 4);
  const p = w.state().current_position;
  assert.equal(w.x.algos.length, 1); assert.equal(p.backstop.trigger, first.trigger); assert.notEqual(p.backstop.id, first.id);
  assert.equal(w.closes().length, 0); assert.equal(w.state().live_incidents[0].kind, "stop_gone");
  assert.deepEqual(w.told.filter((m) => /was gone, so the agent put it back/.test(m.text)).map((m) => m.chat_id), ["owner", "ops"]);
  await tick(w, 9); assert.equal(w.x.stopPosts, 2);
});

test("the stop disappears and can't go back on: closed, booked NO_STOP, said", async () => {
  let gone = false;
  const w = world({ rule: (k) => (k === "stop" && gone ? REFUSED : undefined) }); await tick(w);
  gone = true; w.x.algos = []; await tick(w, 4);
  assert.equal(w.x.pos, 0); assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty]), [["NO_STOP", 1]]);
  assert.ok(w.told.some((m) => /no stop could be set/.test(m.text)));
});

test("its stop leg was switched off: that order is cancelled and a working one placed", async () => {
  const w = world(); await tick(w); w.x.algos[0].child_orders[0].is_activated = false; await tick(w, 4);
  assert.ok(w.x.stopCancels >= 1); assert.equal(w.x.algos.length, 1); assert.equal(w.x.algos[0].child_orders[0].is_activated, true); assert.equal(w.closes().length, 0);
});

test("the owner moved the stop, even into profit: kept and recorded, never replaced", async () => {
  const w = world(); await tick(w); w.x.mark = 2080; w.x.algos[0].child_orders[0].trigger_price = 2050; await tick(w, 4);
  assert.equal(w.state().current_position.backstop.trigger, 2050); assert.equal(w.x.stopPosts, 1); assert.equal(w.closes().length, 0);
});

test("the list can't be read: never taken as gone, asked every tick, said once after 15 minutes", async () => {
  let bad = false, asked = 0;
  const w = world({ rule: (k) => { if (k === "algos" && bad) { asked++; return LIMITED; } } }); await tick(w);
  bad = true; await tick(w, 25);
  assert.equal(w.x.pos, 1); assert.equal(w.x.stopPosts, 1); assert.ok(asked >= 20);
  assert.equal(w.told.filter((m) => /Can't check the stop/.test(m.text) && m.chat_id === "owner").length, 1);
  bad = false; await tick(w); assert.equal(w.state().current_position.backstop.unreadSince, undefined);
});

test("the stop is gone because it FIRED: nothing new is placed, and the close is said", async () => {
  const w = world(); await tick(w, 3); w.x.algos = []; w.x.stopFired = true; await tick(w);
  assert.equal(w.x.stopPosts, 1); assert.equal(w.state().current_position.backstop.firedAt > 0, true);
  w.x.outside(1880, 1); await tick(w);
  assert.equal(w.state().current_position, null); assert.ok(w.told.some((m) => /Backstop stop closed LONG ETH/.test(m.text)));
});

// ── 1c. Two forced closes in a day ─────────────────────────────────────────────────────────────────────────────
const nextSignal = (w, by) => { w.minute += by; w.signal({ timestamp: T0 + w.minute * MIN, sourceT: T0 + w.minute * MIN }); };
test("the second forced close in 24h switches the agent off, flat, and says so; the first doesn't", async () => {
  const w = world({ rule: (k) => (k === "stop" ? REFUSED : undefined) }); await tick(w);
  assert.equal(w.state().active, true); assert.equal(w.state().forced_closes.length, 1);
  nextSignal(w, 60); await tick(w);
  const s = w.state();
  assert.equal(w.entries().length, 2); assert.equal(s.active, false); assert.equal(s.current_position, null); assert.equal(w.x.pos, 0); assert.equal(s.auto_pause.count, 2);
  assert.deepEqual(w.told.filter((m) => /paused itself/.test(m.text)).map((m) => m.chat_id), ["owner", "ops"]);
  nextSignal(w, 60); await tick(w, 3); assert.equal(w.entries().length, 2, "nothing opens while it is paused");
  // Its owner switches it on again (lab-api sets active): the mark goes, the count stays, a third pauses it at once.
  w.kv.set(`agent:state:${ADDR}`, JSON.stringify({ ...w.state(), active: true })); nextSignal(w, 60); await tick(w);
  assert.equal(w.entries().length, 3); assert.equal(w.state().active, false); assert.equal(w.state().auto_pause.count, 3);
});

test("two forced closes more than 24h apart don't pause it; ordinary stops never count", async () => {
  let refuse = true;
  const w = world({ rule: (k) => (k === "stop" && refuse ? REFUSED : undefined) }); await tick(w);
  nextSignal(w, 24 * 60); await tick(w); assert.equal(w.state().active, true); assert.equal(w.state().forced_closes.length, 1);
  refuse = false;
  for (let i = 0; i < 3; i++) { w.x.mark = MARK; nextSignal(w, 60); await tick(w); w.x.mark = 1900; await tick(w); }
  assert.deepEqual(w.ledger.slice(2).map((r) => r.reason), ["SL", "SL", "SL"]); assert.equal(w.state().active, true);
});

// ── 1d. The trade always reaches the record ───────────────────────────────────────────────────────────────────
test("a table with a fixed list of reasons: the forced close is saved whole, with its order ids and its real reason", async () => {
  const w = world({ rule: (k) => (k === "stop" ? REFUSED : undefined) });
  w.db = (m, q, row) => (m === "GET" ? [200, []] : ["TP", "SL", "TIMEOUT", "TP_PARTIAL"].includes(row.reason) ? w.take(row) : [400, { code: "23514", message: 'violates check constraint "agent_trades_reason_check"' }]);
  await tick(w); const [r] = w.ledger;
  assert.equal(w.ledger.length, 1); assert.equal(r.reason, "SL"); assert.match(r.strategy, / · NO_STOP$/);
  assert.ok(r.entry_order_id && r.close_order_id); assert.equal(w.state().unsaved_trades, undefined);
});

test("the database is down at the close: the trade waits and is saved once it answers, even after the agent paused", async () => {
  let down = true;
  const w = world({ rule: (k) => (k === "stop" ? REFUSED : undefined), state: { forced_closes: [T0 - MIN] } }), db = w.db;
  w.db = (...a) => (down ? [503, {}] : db(...a));
  await tick(w, 7); assert.equal(w.ledger.length, 0); assert.equal(w.state().active, false); assert.equal(w.state().unsaved_trades.length, 1);
  assert.equal(w.told.filter((m) => /isn't on the live record yet/.test(m.text) && m.chat_id === "owner").length, 1);
  down = false; await tick(w, 31);
  assert.deepEqual(w.ledger.map((r) => r.reason), ["NO_STOP"]); assert.equal(w.state().unsaved_trades, undefined);
});

test("the row landed but the reply was lost: found, never saved twice", async () => {
  const w = world({ rule: (k) => (k === "stop" ? REFUSED : undefined) }), db = w.db; let n = 0;
  w.db = (m, q, row) => { const r = db(m, q, row); return m === "POST" && ++n === 1 ? [504, {}] : r; };
  await tick(w, 5); assert.equal(w.ledger.length, 1); assert.equal(w.state().unsaved_trades, undefined);
});

// ── 1e. TWAP is closed ─────────────────────────────────────────────────────────────────────────────────────────
const twap = () => ({ status: "ACTIVE", symbol: ETH, side: "BUY", leverage: 2, totalNotional: 100, startedAt: T0 - MIN, intervalMs: MIN, slices: [0, 1].map((i) => ({ seq: i, qty: 0.02, notionalEst: 50, offsetMs: 0, done: false })) });
function twapWorld(o) {
  const w = world(o); w.kv.delete(`agent:signal:${ADDR}`);
  w.kv.set("twap:users", JSON.stringify([ADDR])); w.kv.set(`twap:key:${ADDR}`, w.kv.get(`agent:key:${ADDR}`)); w.kv.set(`twap:${ADDR}`, JSON.stringify(twap()));
  return w;
}
test("TWAP is closed: a running one sends nothing more and is stopped, whatever its agent is doing; its owner is told once", async () => {
  for (const o of [{}, { config: { mode: "PAPER" } }, { state: { active: false } }]) {
    const w = twapWorld(o); await tick(w, 2);
    const t = JSON.parse(w.kv.get(`twap:${ADDR}`));
    assert.equal(w.x.sent.length, 0); assert.equal(t.status, "CANCELLED"); assert.equal(t.stoppedBy, "closed");
    assert.equal(w.told.filter((m) => /TWAP on ETH stopped at 0 of 2/.test(m.text)).length, 1); assert.deepEqual(JSON.parse(w.kv.get("twap:users")), []);
  }
});

// ── 1f. Who may open a trade, and how big (2026-12-26, app/lib/agentEntryRules.mjs) ────────────────────────────────────
const D = `agent:directive:${ADDR}`, HOOK = `agent:webhook_signal:${ADDR}`, BTC = "PERP_BTC_USDC";
const order = (o = {}) => ({ id: "d1", status: "ARMED", symbol: ETH, direction: "SHORT", entryType: "LIMIT", entryPrice: 3000, entryTolerancePct: 0.1, stopLoss: 3100, takeProfit1: 2800, validUntil: T0 + 600 * MIN, createdAt: T0, ...o });
const withOrder = (o, opts) => { const w = world(opts); w.kv.set(D, JSON.stringify(order(o))); return w; };
const hook = (w, o = {}) => w.kv.set(HOOK, JSON.stringify({ symbol: ETH, direction: "LONG", action: "BUY", timestamp: T0 + w.minute * MIN, ...o }));
const said = (w, re) => w.told.filter((m) => re.test(m.text)).length;

test("bug 1: a direct order is waiting, so the strategy's own signal and a webhook open nothing", async () => {
  for (const o of [{}, { resumeSignals: true }]) {
    const w = withOrder(o); await tick(w, 2);
    assert.equal(w.x.sent.length, 0); assert.equal(w.state().active, true); assert.equal(JSON.parse(w.kv.get(D)).status, "ARMED");
    hook(w); await tick(w);
    assert.equal(w.x.sent.length, 0); assert.match(w.state().last_skip.reason, /short ETH order is still waiting/);
  }
});

test("bug 1: an expired or cancelled direct order switches the agent off and nothing opens in its place", async () => {
  for (const [o, words] of [[{ validUntil: T0 - 1 }, /expired without filling/], [{ status: "CANCELLED", cancelledAt: T0 - 1 }, /You cancelled/]]) {
    const w = withOrder(o); hook(w); await tick(w, 30);
    assert.equal(w.x.sent.length, 0);
    const s = w.state(); assert.equal(s.active, false); assert.match(s.direct_order.line, words);
    assert.equal(JSON.parse(w.kv.get(D)).status, "DONE"); assert.equal(said(w, words), 1);
  }
});

test("bug 1: an order Orderly didn't fill ends the same way: one try, then the agent is off", async () => {
  const w = withOrder({ entryType: "MARKET", direction: "LONG", stopLoss: 1960, takeProfit1: 2100 }, { rule: (k) => (k === "entry" ? { fill: 0 } : undefined) });
  await tick(w, 30);
  assert.equal(w.entries().length, 1); assert.equal(w.x.pos, 0); assert.equal(w.state().active, false); assert.equal(JSON.parse(w.kv.get(D)).status, "DONE");
});

test("asked to carry on: the expired order ends, the strategy waits out its 15 minutes, then trades", async () => {
  const w = withOrder({ validUntil: T0 - 1, resumeSignals: true }); await tick(w, 5);
  assert.equal(w.x.sent.length, 0); assert.equal(w.state().active, true); assert.equal(w.state().direct_order, undefined);
  w.signal({ timestamp: T0 + 16 * MIN }); w.minute = 16; await tick(w);
  assert.equal(w.entries().length, 1);
});

test("switched back on after an order ended: the old order doesn't switch it off again, and a stale copy opens nothing", async () => {
  const w = withOrder({ status: "CANCELLED", cancelledAt: T0 - MIN }, { state: { activated_at: T0 } }); await tick(w, 2);
  assert.equal(w.x.sent.length, 0); assert.equal(w.state().active, true);
  await tick(w, 1); assert.equal(w.entries().length, 1); assert.equal(w.state().active, true); assert.equal(said(w, /Direct order over/), 0);
});

test("a direct order fills, then its stop fires on Orderly: the agent is off, the strategy doesn't take its place", async () => {
  const w = withOrder({ entryType: "MARKET", direction: "LONG", stopLoss: 1960, takeProfit1: 2100 }); await tick(w);
  assert.equal(w.entries().length, 1); assert.equal(w.state().current_position.direction, "LONG");
  w.x.outside(1880, 1, { fired: true }); await tick(w, 30);
  assert.equal(w.entries().length, 1); assert.equal(w.state().active, false); assert.equal(JSON.parse(w.kv.get(D)).status, "DONE");
});

test("bug 6: a webhook, a direct order or the strategy outside the agent's markets opens nothing", async () => {
  const list = { config: { symbols: [BTC] } };
  const w = world(list); w.kv.delete(`agent:signal:${ADDR}`); hook(w); await tick(w);
  assert.equal(w.x.sent.length, 0); assert.match(w.state().last_skip.reason, /ETH isn’t in this agent’s markets/);
  const s = world(list); await tick(s); assert.equal(s.x.sent.length, 0);
  const d = withOrder({ entryType: "MARKET", direction: "LONG", stopLoss: 1960, takeProfit1: 2100 }, list); await tick(d);
  assert.equal(d.x.sent.length, 0); assert.equal(d.state().active, false); assert.match(d.state().direct_order.line, /isn’t in this agent’s markets/);
  const ok = world(); ok.kv.delete(`agent:signal:${ADDR}`); hook(ok); await tick(ok); assert.equal(ok.entries().length, 1, "on the list = as before");
});

test("bug 6: autocopy passes over a leader's trade outside the list and takes one inside it", async () => {
  const L = "0x00000000000000000000000000000000000000bb", copy = { autocopy: { enabled: true, leaders: [L] } };
  const lead = (w) => { w.kv.delete(`agent:signal:${ADDR}`); w.kv.set(`agent:state:${L}`, JSON.stringify({ active: true, current_position: { symbol: ETH, direction: "LONG", entry_price: 2000, opened_at: T0 - MIN } })); return w; };
  const off = lead(world({ config: { ...copy, symbols: [BTC] } })); await tick(off, 3); assert.equal(off.x.sent.length, 0);
  assert.match(off.state().last_skip.reason, /ETH isn’t in this agent’s markets/);
  const on = lead(world({ config: copy })); await tick(on); assert.equal(on.entries().length, 1);
});

test("bug 8: a direct order bigger than the agent, or with a stop past 5%, is refused at the fill; nothing is sent", async () => {
  const ok = { entryType: "MARKET", direction: "SHORT", stopLoss: 2060, takeProfit1: 1900 };
  for (const [o, words] of [[{ leverage: 50, capitalPerTrade: 5000, stopLoss: 3000, takeProfit1: 1500 }, /leverage/], [{ leverage: 6 }, /asks for 6× leverage/], [{ capitalPerTrade: 401 }, /asks for \$401 margin/], [{ stopLoss: 2200 }, /most a stop can be is 5%/]]) {
    const w = withOrder({ ...ok, ...o }); await tick(w, 3);
    assert.equal(w.x.sent.length, 0, JSON.stringify(o)); assert.equal(w.state().active, false); assert.match(w.state().direct_order.line, words);
  }
  const w = withOrder({ ...ok, leverage: 5, capitalPerTrade: 400 }); await tick(w); assert.equal(w.entries().length, 1); assert.equal(w.entries()[0].quantity, 1);
});

test("Basis fade live (a /proof strategy): one order, its stop on Orderly, never sent twice", async () => {
  const w = world({ config: { signalMode: "BASIS_FADE" } }); await tick(w, 4);
  assert.equal(w.entries().length, 1); assert.equal(w.x.algos.length, 1); assert.equal(w.closes().length, 0);
  w.x.mark = 1900; await tick(w); assert.equal(w.x.pos, 0, "its stop still closes it");
});

test("a live agent saved with limits past the range is held; exits carry on; paper isn't asked", async () => {
  for (const bad of [{ leverage: 50 }, { slPercent: 12 }, { maxHoldHours: 5000 }]) {
    const w = world({ config: bad }); await tick(w); assert.equal(w.x.sent.length, 0, JSON.stringify(bad));
    const p = world({ config: { ...bad, mode: "PAPER" } }); await tick(p); assert.ok(p.state().current_position, `paper ${JSON.stringify(bad)}`);
  }
});

test("house paper runs meet none of the new checks: same trade, no added reads or writes, even off its own list", async () => {
  const HOUSE = HOUSE_PAPER_IDS.oi_div_reversal;
  const go = async (symbols) => {
    const w = world(); w.kv.clear(); w.kv.set("agent:users", JSON.stringify([HOUSE]));
    w.kv.set(`agent:config:${HOUSE}`, JSON.stringify({ ...CONFIG, mode: "PAPER", signalMode: "BASIS_FADE", symbols }));
    w.kv.set(`agent:state:${HOUSE}`, JSON.stringify({ active: true, last_reset: T0 }));
    w.kv.set(`agent:signal:${HOUSE}`, JSON.stringify({ symbol: ETH, direction: "LONG", confidence: 80, timestamp: T0, sourceT: T0 - 5 * MIN }));
    await tick(w); return JSON.parse(w.kv.get(`agent:state:${HOUSE}`));
  };
  for (const s of [await go([ETH]), await go([BTC])]) { assert.equal(s.current_position?.direction, "LONG"); assert.equal(s.last_skip, undefined); }
});

test("an Arena agent (paper, its builder's own signals, no list) still takes any market from its webhook", async () => {
  const w = world({ config: { mode: "PAPER", signalMode: "EXTERNAL", symbols: [], arena: true } }); w.kv.delete(`agent:signal:${ADDR}`); hook(w); await tick(w);
  assert.equal(w.state().current_position?.symbol, ETH);
});

// ── 1g. A close the agent didn't make counts like any other (2026-12-26, outsideClose.mjs) ─────────────────────────────
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, `${why ?? ""} ${a} ≠ ${b}`);
const incident = (w, kind) => (w.state().live_incidents || []).filter((i) => i.kind === kind).length;

test("bug 2: Orderly's stop closes it: the real fill counts in the day and the streak, and is on the record", async () => {
  const w = world(); await tick(w, 3); w.x.outside(1880, 1, { fired: true }); await tick(w);
  const s = w.state(), [r] = w.ledger;
  assert.equal(s.current_position, null); near(s.daily_pnl, -121); assert.equal(s.loss_streak, 1);
  assert.equal(w.ledger.length, 1); assert.equal(r.reason, "SL"); assert.equal(r.exit_price, 1880); near(r.pnl, -121);
  assert.equal(r.closed_at, new Date(T0 + 3 * MIN).toISOString(), "Orderly's own time"); assert.ok(r.entry_order_id && r.close_order_id);
  assert.equal(said(w, /Backstop stop closed LONG ETH<\/b> at \$1880\nP&L −\$121\.00/), 1);
  await tick(w, 5); assert.equal(w.ledger.length, 1); near(w.state().daily_pnl, -121);
});

test("bug 2: closed by hand at a loss past the daily limit: nothing opens for the rest of the day", async () => {
  const w = world({ config: { maxDailyLossUsdc: 100 } }); await tick(w, 3); w.x.outside(1890); await tick(w);
  near(w.state().daily_pnl, -111); assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty, r.exit_price]), [["OUTSIDE", 1, 1890]]);
  nextSignal(w, 60); await tick(w, 3);
  assert.equal(w.entries().length, 1); assert.equal(w.state().last_skip.by, "daily_loss_usd");
});

test("bug 2: two losing closes made by hand start the losing-streak pause; a win resets the count", async () => {
  const go = async (prices) => {
    const w = world({ config: { maxConsecutiveLosses: 2, cooldownHours: 12 } });
    for (const p of prices) { nextSignal(w, 30); await tick(w, 3); w.x.outside(p); await tick(w); }
    nextSignal(w, 60); await tick(w); return w;
  };
  const paused = await go([1990, 1985]); assert.equal(paused.entries().length, 2); assert.equal(paused.state().last_skip.by, "loss_streak");
  const fine = await go([1990, 2050, 1985]); assert.equal(fine.entries().length, 4); near(fine.state().daily_pnl, -11 + 49 - 16);
});

test("the closing fill isn't listed yet: the record is kept, nothing opens, and it is booked once when it shows", async () => {
  const w = world(); await tick(w, 3); const show = w.x.outside(1900, 1, { shown: false });
  nextSignal(w, 20); await tick(w, 5);
  assert.ok(w.state().current_position.gone); assert.equal(w.state().daily_pnl || 0, 0); assert.equal(w.ledger.length, 0); assert.equal(w.entries().length, 1);
  show(); await tick(w, 3);
  assert.equal(w.state().current_position, null); near(w.state().daily_pnl, -101); assert.equal(w.ledger.length, 1); assert.equal(w.state().loss_streak, 1);
});

test("nobody will say how it closed: after ten minutes the loss counts at the worst price known, said once, never on the record", async () => {
  for (const [bad, mark, want] of [[LIMITED, 1850, -151], [TIMEOUT, 1850, -151], [[200, { success: true, data: { rows: [] } }], 1850, -151], [LIMITED, 2100, -1]]) {
    const w = world({ rule: (k) => (k === "trades" || k === "history" ? bad : undefined), state: { loss_streak: 1 } }); await tick(w, 3);
    w.x.outside(1890, 1, { shown: false }); w.x.mark = mark; await tick(w, 9);
    assert.ok(w.state().current_position); assert.equal(w.x.sent.length, 1);
    await tick(w, 3);
    const s = w.state(); assert.equal(s.current_position, null); near(s.daily_pnl, want, String(mark)); assert.equal(w.ledger.length, 0);
    assert.equal(incident(w, "close_unread"), 1); assert.equal(s.loss_streak, 2);
    assert.deepEqual(w.told.filter((m) => /Couldn't read how LONG ETH closed/.test(m.text)).map((m) => m.chat_id), ["owner", "ops"]);
  }
});

test("a liquidation: named, priced from the account's position history, counted", async () => {
  const w = world({ signal: { direction: "SHORT" } }); await tick(w, 3); w.x.outside(2300, 1, { shown: false });
  w.x.history = [{ symbol: ETH, position_status: "closed", type: "liquidated", side: "SHORT", avg_close_price: -2310, close_timestamp: T0 + 3 * MIN, closed_position_qty: -1 }];
  await tick(w);
  const pnl = w.state().daily_pnl; assert.ok(pnl < -300 && pnl > -312, `${pnl}`);
  assert.deepEqual(w.ledger.map((r) => [r.reason, r.exit_price]), [["LIQUIDATED", 2310]]); assert.equal(said(w, /Orderly liquidated SHORT ETH/), 1);
});

test("a target slice, then the rest closed by hand: the slice isn't read twice, and the streak judges the whole trade", async () => {
  const w = world({ config: { takeProfits: [{ pct: 3, sizePct: 50 }, { pct: 9, sizePct: 50 }] } }); await tick(w);
  w.x.mark = 2080; await tick(w, 2); w.x.outside(1990); await tick(w);
  assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty, r.exit_price, r.exit_seq]), [["TP_PARTIAL", 0.5, 2078, 1], ["OUTSIDE", 0.5, 1990, 2]]);
  assert.equal(new Set(w.ledger.map((r) => r.parent_id)).size, 1);
  near(w.state().daily_pnl, 38.5 - 5.5); assert.equal(w.state().loss_streak, 0, "+38.5 − 5.5 is a winning trade");
});

test("part closed by hand, the rest by the agent: both parts count, once each", async () => {
  const w = world(); await tick(w, 3); w.x.outside(1950, 0.6); w.x.mark = 1900; await tick(w, 3);
  near(w.state().daily_pnl, 0.6 * -51 + 0.4 * -103); assert.equal(w.state().loss_streak, 1); assert.equal(w.ledger.length, 2);
  const blind = world({ rule: (k) => (k === "trades" || k === "history" ? LIMITED : undefined) }); await tick(blind, 3);
  blind.x.outside(1950, 0.6); blind.x.mark = 1900; await tick(blind, 3);
  near(blind.state().daily_pnl, -103, "unread = counted at the agent's own exit price"); assert.equal(blind.ledger.length, 1); assert.equal(incident(blind, "close_unread"), 1);
});

test("the agent closed it and lost the note: found on the record by its order, counted once, not announced as someone else's", async () => {
  let fail = false;
  const w = world({ kvRule: (op, k, me) => (fail && op === "put" && k === `agent:state:${ADDR}` && me.x.pos === 0 ? new Error("KV 500") : undefined) }); await tick(w, 3);
  fail = true; w.x.mark = 1900; await tick(w); fail = false;
  assert.equal(w.ledger.length, 1); assert.ok(w.state().current_position, "the close never reached the state");
  await tick(w, 3);
  assert.equal(w.state().current_position, null); assert.equal(w.ledger.length, 1); near(w.state().daily_pnl, -103); assert.equal(w.state().loss_streak, 1);
  assert.equal(said(w, /not by the agent/), 0);
});

test("an entry whose tick died, closed on Orderly before the next one: the trade and its loss count, once", async () => {
  let fail = true;
  const w = world({ kvRule: (op, k, me) => (fail && op === "put" && k === `agent:state:${ADDR}` && me.x.fills ? new Error("KV 500") : undefined) });
  await tick(w); fail = false; w.x.outside(1880); await tick(w, 6);
  const s = w.state(); assert.equal(s.current_position, null); near(s.daily_pnl, -121); assert.equal(s.trades_today, 1); assert.equal(w.ledger.length, 1); assert.equal(w.entries().length, 1);
});

test("an entry note that outlives its trade is never booked again", async () => {
  const w = world(); await tick(w); const cid = w.entries()[0].client_order_id;
  w.x.mark = 1900; await tick(w); near(w.state().daily_pnl, -103);
  w.kv.set(`agent:entry:${ADDR}`, JSON.stringify({ at: T0, mark: MARK, cid, plan: { symbol: ETH, direction: "LONG", slPercent: 4 } })); await tick(w, 5);
  near(w.state().daily_pnl, -103); assert.equal(w.state().trades_today, 1); assert.equal(w.kv.has(`agent:entry:${ADDR}`), false);
});

test("KILL on a position that is already gone doesn't wait for its fill", async () => {
  const w = world({ rule: (k) => (k === "trades" || k === "history" ? LIMITED : undefined) }); await tick(w, 3);
  w.x.outside(1890, 1, { shown: false }); w.x.mark = 1890; w.kv.set(`agent:kill:${ADDR}`, "1"); await tick(w);
  assert.equal(w.state().active, false); assert.equal(w.state().current_position, null); assert.equal(w.kv.has(`agent:key:${ADDR}`), false); near(w.state().daily_pnl, -111);
});

test("one wrong \"flat\" from Orderly: the position is kept, managed, and has its stop again", async () => {
  let lie = false;
  const w = world({ rule: (k) => (k === "position" && lie ? [200, { success: true, data: { position_qty: 0 } }] : undefined) }); await tick(w, 3);
  lie = true; await tick(w, 2); lie = false; await tick(w);
  const p = w.state().current_position; assert.equal(p.gone, undefined); assert.equal(p.entry_price, 2001); assert.equal(w.x.algos.length, 1); assert.equal(p.backstop.id, w.x.algos[0].algo_order_id);
  assert.equal(w.ledger.length, 0); assert.equal(w.state().daily_pnl || 0, 0);
  w.x.mark = 1900; await tick(w); assert.equal(w.x.pos, 0); assert.equal(w.ledger.length, 1);
});

test("turned round by hand with one bigger order: ours closed and counted first", async () => {
  const w = world(); await tick(w, 3); w.x.outside(1950, 1); w.x.trades[0].executed_quantity = 3; w.x.pos = -2; w.x.avg = 1950; await tick(w);
  near(w.state().daily_pnl, -51); assert.deepEqual(w.ledger.map((r) => [r.reason, r.direction, r.qty]), [["OUTSIDE", "LONG", 1]]);
});

test("a table with a fixed list of reasons still takes these closes whole, the real word kept", async () => {
  const w = world(); w.db = (m, q, row) => (m === "GET" ? [200, []] : ["TP", "SL", "TIMEOUT", "TP_PARTIAL"].includes(row.reason) ? w.take(row) : [400, { code: "23514", message: "agent_trades_reason_check" }]);
  await tick(w, 3); w.x.outside(1890); await tick(w);
  assert.equal(w.ledger.length, 1); assert.equal(w.ledger[0].reason, "SL"); assert.match(w.ledger[0].strategy, / · OUTSIDE$/); assert.equal(w.ledger[0].exit_price, 1890);
});

// ── 1h. No trade risks more than what is left of the day (2026-12-26, dailyBudget.mjs) ─────────────────────────────────
// A full-size trade here is $2,000 with a 4% stop: $81.20 lost at its stop, fees in and out included.
const spent = (pnl, o = {}) => ({ state: { daily_pnl: pnl }, config: { maxDailyLossUsdc: 100, ...o } });
const atStop = (o) => o.quantity * MARK * 0.0406;

test("bug 7: a trade that could lose more than what is left is made smaller before the order goes out, and says so", async () => {
  for (const source of ["strategy", "webhook", "direct order"]) {
    const w = world(spent(-60));
    if (source !== "strategy") w.kv.delete(`agent:signal:${ADDR}`);
    if (source === "webhook") hook(w);
    if (source === "direct order") w.kv.set(D, JSON.stringify(order({ entryType: "MARKET", direction: "LONG", stopLoss: 1920, takeProfit1: 2100 })));
    await tick(w);
    assert.equal(w.entries().length, 1, source); const [o] = w.entries();
    assert.equal(o.quantity, 0.492, source); assert.ok(atStop(o) <= 40, source);
    const p = w.state().current_position; assert.equal(p.qty, 0.492); assert.equal(p.cut.line, "Made smaller, $2,000 to $984: $40 was left of the day’s loss limit.");
    assert.equal(said(w, /OPEN LONG ETH[\s\S]*Made smaller/), 1); assert.equal(w.x.algos.length, 1);
  }
});

test("bug 7: when even the smallest order risks too much, nothing is sent; said once, and a direct order ends", async () => {
  const w = world(spent(-99.7)); await tick(w, 5);
  assert.equal(w.x.sent.length, 0); assert.equal(w.state().last_skip.by, "daily_budget"); assert.equal(w.state().last_skip.at, T0, "written once");
  assert.equal(w.state().last_skip.reason, "$0.30 is left of the day’s $100 loss limit, too little for the smallest ETH trade with this stop");
  const d = withOrder({ entryType: "MARKET", direction: "LONG", stopLoss: 1960, takeProfit1: 2100 }, spent(-99.9)); await tick(d, 3);
  assert.equal(d.x.sent.length, 0); assert.equal(d.state().active, false); assert.match(d.state().direct_order.line, /wasn’t placed: \$0\.10 is left/);
});

test("bug 7: the first trade of the day meets the limit too, and a day of stops can't close below it", async () => {
  const w = world({ config: { maxDailyLossUsdc: 150 } });
  for (let i = 0; i < 6; i++) { w.x.mark = MARK; nextSignal(w, 30); await tick(w, 3); if (w.x.pos) w.x.outside(1920.96); await tick(w); }
  assert.ok(w.entries().length >= 2 && w.entries().length < 6, `${w.entries().length}`); assert.equal(w.entries()[0].quantity, 1); assert.ok(w.entries()[1].quantity < 1);
  assert.ok(w.state().daily_pnl >= -150 && w.state().daily_pnl < -140, `${w.state().daily_pnl}`);
  const big = world({ config: { maxDailyLossUsdc: 20 } }); await tick(big); assert.equal(big.entries()[0].quantity, 0.246);
});

test("bug 7: a DCA ladder counts whole: base and safety orders are cut by the same share", async () => {
  const dca = { maxSafetyOrders: 2, safetyOrderStepPct: 2, safetyOrderStepScale: 1, safetyOrderVolumeScale: 1 };
  const w = world(spent(-60, { dcaEnabled: true, dca })); await tick(w);
  w.x.mark = 1955; await tick(w); w.x.mark = 1915; await tick(w);
  const sizes = w.entries().map((o) => o.quantity); assert.equal(sizes.length, 3); assert.ok(sizes.every((q) => q < 0.18), `${sizes}`);
  const p = w.state().current_position; assert.ok(p.total_qty * p.avg_entry * 0.0406 <= 40.5, `${p.total_qty * p.avg_entry * 0.0406}`);
});

test("a trade that fits is untouched, a green day has more room, and an agent saved long ago needs nothing new", async () => {
  for (const o of [{}, spent(-10), spent(50, { maxDailyLossUsdc: 40 })]) {
    const w = world(o); await tick(w); assert.equal(w.entries()[0].quantity, 1); assert.equal(w.state().current_position.cut, undefined);
  }
});

test("paper is sized as before, house run or a person's own, however little is left", async () => {
  const p = world(spent(-99.7, { mode: "PAPER" })); await tick(p); assert.equal(p.state().current_position.qty, 1); assert.equal(p.state().current_position.cut, undefined);
  const HOUSE = HOUSE_PAPER_IDS.oi_div_reversal, w = world(); w.kv.clear(); w.kv.set("agent:users", JSON.stringify([HOUSE]));
  w.kv.set(`agent:config:${HOUSE}`, JSON.stringify({ ...CONFIG, mode: "PAPER", maxDailyLossUsdc: 100 }));
  w.kv.set(`agent:state:${HOUSE}`, JSON.stringify({ active: true, last_reset: T0, daily_pnl: -99.7 }));
  w.kv.set(`agent:signal:${HOUSE}`, JSON.stringify({ symbol: ETH, direction: "LONG", confidence: 80, timestamp: T0, sourceT: T0 - 5 * MIN }));
  await tick(w); w.x.mark = 1900; await tick(w);
  const s = JSON.parse(w.kv.get(`agent:state:${HOUSE}`)), [row] = s.paper_trades;
  assert.equal(row.qty, 1); assert.equal(row.reason, "SL"); near(s.daily_pnl, -99.7 - 100);
  assert.deepEqual(Object.keys(row).filter((k) => ["parent_id", "exit_seq", "cut"].includes(k)), []); assert.equal(s.last_entry_cid, undefined); assert.equal(w.x.sent.length, 0);
});

// ── 2. The same signal twice ────────────────────────────────────────────────────────────────────────────────
test("two ticks at the same instant: one order", async () => {
  const w = world(); await run(w, () => Promise.all([once(w), once(w), once(w)]));
  assert.equal(w.entries().length, 1); assert.equal(w.x.pos, 1);
});

test("a tick handed an old, flat copy of the state: still one order, even after the first trade is closed", async () => {
  const w = world(); const old = w.kv.get(`agent:state:${ADDR}`); await tick(w);
  for (const flat of [false, true]) {
    if (flat) w.x.outside(1900);
    w.kv.set(`agent:state:${ADDR}`, old); w.minute += flat ? 11 : 0; w.signal({ timestamp: T0 + w.minute * MIN }); // same read, fresh stamp
    await tick(w); assert.equal(w.entries().length, 1, `flat=${flat}`);
  }
});

test("the order's reply is lost: it is looked up, never sent again", async () => {
  const w = world({ rule: (k) => (k === "entry" ? { lost: true } : undefined) }); await tick(w);
  assert.equal(w.entries().length, 1); assert.equal(w.state().current_position.qty, 1); assert.equal(w.x.algos.length, 1);
});

test("the reply is lost and Orderly goes quiet: the next tick picks the order up with its own plan and protects it", async () => {
  let quiet = false;
  const w = world({ rule: (k) => { if (k === "entry") { quiet = true; return { lost: true }; } return quiet && k !== "close" ? TIMEOUT : undefined; } });
  await tick(w);
  assert.equal(w.state().current_position ?? null, null); assert.ok(w.kv.has(`agent:entry:${ADDR}`));
  await tick(w); assert.equal(w.entries().length, 1, "unknown = nothing new opens");
  quiet = false; await tick(w);
  const p = w.state().current_position;
  assert.equal(p.qty, 1); assert.equal(p.slPercent, 4); assert.equal(p.adopted, undefined); assert.equal(w.x.algos.length, 1);
  assert.equal(w.entries().length, 1); assert.equal(w.kv.has(`agent:entry:${ADDR}`), false);
});

test("the state write fails after the fill: the next tick picks the same position up, no second order", async () => {
  let fail = true;
  const w = world({ kvRule: (op, k, me) => (op === "put" && fail && k === `agent:state:${ADDR}` && me.x.fills ? new Error("KV 500") : undefined) });
  await tick(w); assert.equal(w.x.pos, 1); assert.equal(w.x.algos.length, 1, "protected before the write");
  fail = false; await tick(w);
  assert.equal(w.entries().length, 1); assert.equal(w.state().current_position.qty, 1); assert.equal(w.x.algos.length, 1);
});

test("the note can't be written: nothing is sent", async () => {
  const w = world({ kvRule: (op, k) => (op === "put" && k.startsWith("agent:entry:") ? new Error("KV 500") : undefined) });
  await tick(w); assert.equal(w.x.sent.length, 0);
});

test("Orderly isn't provably empty here: no entry", async () => {
  for (const [name, kind] of [["position unread", "position"], ["orders unread", "orders"], ["stops unread", "algos"]]) {
    const w = world({ rule: (k) => (k === kind ? LIMITED : undefined) }); await tick(w); assert.equal(w.x.sent.length, 0, name);
  }
  const resting = world(); resting.x.orders.push({ order_id: 9, status: "NEW", symbol: ETH }); await tick(resting);
  assert.equal(resting.x.sent.length, 0); assert.match(resting.state().last_skip.reason, /open order is already resting/);
  const stop = world(); stop.x.algos.push({ algo_order_id: 8, symbol: ETH }); await tick(stop); assert.equal(stop.x.sent.length, 0);
});

test("an entry Orderly refuses may be tried again next tick (nothing was placed)", async () => {
  let n = 0;
  const w = world({ rule: (k) => (k === "entry" && ++n === 1 ? [400, { success: false, code: -1101, message: "margin" }] : undefined) });
  await tick(w); assert.equal(w.x.pos, 0); await tick(w); assert.equal(w.x.pos, 1); assert.equal(w.entries().length, 1);
});

// ── 3. Part fills ───────────────────────────────────────────────────────────────────────────────────────────
test("a part fill: state, risk and every exit use what filled", async () => {
  const w = world({ rule: (k) => (k === "entry" ? { fill: 0.413 } : undefined) }); await tick(w);
  const p = w.state().current_position;
  assert.equal(p.qty, 0.413); assert.equal(p.remaining_qty, 0.413); assert.equal(w.x.algos.length, 1);
  assert.equal(w.x.algos[0].child_orders[0].type, "CLOSE_POSITION", "the stop closes what is open, whatever its size");
  w.x.mark = 2130; await tick(w); // past the 6% target
  assert.deepEqual(w.closes().map((o) => o.quantity), [0.413]); assert.equal(w.x.pos, 0);
  assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty, r.exit_price]), [["TP", 0.413, 2128]]);
});

test("a remainder still working is cancelled before anything is booked", async () => {
  const w = world({ rule: (k) => (k === "entry" ? { fill: 0.25, working: true } : undefined) }); await tick(w);
  assert.equal(w.entries()[0].status, "CANCELLED"); assert.equal(w.state().current_position.qty, 0.25);
});

test("nothing filled: no position, and this signal has had its one order", async () => {
  const w = world({ rule: (k) => (k === "entry" ? { fill: 0 } : undefined) }); await tick(w, 20);
  assert.equal(w.entries().length, 1); assert.equal(w.state().current_position ?? null, null); assert.equal(w.x.stopPosts, 0);
});

test("a part-filled close sends the rest and books the whole once, at the average price", async () => {
  let n = 0;
  const w = world({ rule: (k) => (k === "close" && ++n === 1 ? { fill: 0.3 } : undefined) }); await tick(w);
  w.x.mark = 1900; await tick(w);
  assert.deepEqual(w.closes().map((o) => o.quantity), [1, 0.7]);
  assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty]), [["SL", 1]]); assert.equal(w.x.pos, 0);
});

test("a close whose reply is lost is found and booked at its real price, not sent again", async () => {
  const w = world({ rule: (k) => (k === "close" ? { lost: true } : undefined) }); await tick(w);
  w.x.mark = 1900; await tick(w);
  assert.equal(w.closes().length, 1); assert.deepEqual(w.ledger.map((r) => [r.qty, r.exit_price]), [[1, 1898]]);
});

test("part of it was closed by hand: the exit is sized to what is left, never more", async () => {
  const w = world(); await tick(w);
  w.x.outside(1950, 0.6); w.x.mark = 1900; await tick(w);
  assert.equal(w.closes()[0].quantity, 0.4); assert.equal(w.x.pos, 0);
  assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty, r.exit_price, r.exit_seq]), [["OUTSIDE", 0.6, 1950, 1], ["SL", 0.4, 1898, 2]]);
});

test("a part-filled target slice leaves the true remainder on the runner", async () => {
  const w = world({ config: { takeProfits: [{ pct: 3, sizePct: 50 }, { pct: 9, sizePct: 50 }] }, rule: (k, b) => (k === "close" && b.order_quantity === 0.5 ? { fill: 0.2 } : undefined) });
  await tick(w); w.x.mark = 2080; await tick(w);
  assert.equal(w.state().current_position.remaining_qty, 0.8); assert.equal(w.x.pos, 0.8); assert.equal(w.ledger[0].qty, 0.2);
});

test("KILL on an entry a dead tick left behind: found and closed before the key goes", async () => {
  const w = world({ kvRule: (op, k, me) => (op === "put" && !me.alive && k === `agent:state:${ADDR}` && me.x.fills ? new Error("KV 500") : undefined) });
  await tick(w); w.alive = true; assert.equal(w.x.pos, 1);
  w.kv.set(`agent:kill:${ADDR}`, "1"); await tick(w);
  assert.equal(w.x.pos, 0); assert.equal(w.kv.has(`agent:key:${ADDR}`), false); assert.equal(w.state().active, false);
});

test("KILL while another tick is placing an entry: that same minute closes what it opened, once", async () => {
  const w = world({ rule: (k, b, x) => { if (k === "entry" && !x.killed) { x.killed = true; w.kv.set(`agent:kill:${ADDR}`, "1"); w.second = once(w); } } });
  await run(w, async () => { await once(w); await w.second; });
  assert.equal(w.x.pos, 0); assert.equal(w.kv.has(`agent:key:${ADDR}`), false); assert.equal(w.state().active, false); assert.equal(w.entries().length, 1); assert.equal(w.closes().length, 1); assert.equal(w.ledger[0].reason, "KILLED");
});

test("PAPER sends nothing, takes no lock and writes no note", async () => {
  const w = world({ config: { mode: "PAPER" }, lock: "down" }); w.cron = "*/2 * * * *"; await tick(w);
  const p = w.state().current_position;
  assert.equal(p.paper, true); assert.equal(p.entry_price, MARK); assert.equal(p.entry_fill, "paper"); assert.equal(p.qty, 1); assert.equal(p.order_id, null);
  assert.equal(p.backstop, undefined); assert.equal(w.x.sent.length, 0);
  w.x.mark = 2130; await tick(w);
  assert.equal(w.state().paper_trades[0].qty, 1); assert.equal(w.state().paper_trades[0].reason, "TP"); assert.equal(w.x.sent.length, 0);
});

// ── 1i. Switching off (Tier 1 PR C, 2026-12-26): DEACTIVATE is a request exec carries out; KILL never gives up; no close without one ──
const off = (w) => handleAgentStop({ kv: w.KV, address: ADDR, now: T0 + w.minute * MIN });
const isOff = (w) => { const s = w.state(); assert.equal(s.active, false); assert.equal(s.current_position ?? null, null); assert.equal(w.kv.has(`agent:key:${ADDR}`), false); assert.equal(w.kv.has(`agent:stop:${ADDR}`), false); };

test("DEACTIVATE with a trade open: managed to its own stop, counted, then off with the key gone; nothing else opens", async () => {
  const w = world({ config: { maxTradesPerDay: 20 } }); await tick(w); await off(w); await tick(w, 5);
  assert.equal(w.state().stopping, T0 + MIN); assert.equal(w.state().current_position.qty, 1); assert.equal(w.kv.has(`agent:key:${ADDR}`), true, "the key that closes it stays"); assert.equal(w.x.algos.length, 1);
  w.x.mark = 1900; await tick(w);
  assert.equal(w.x.pos, 0); assert.equal(w.ledger[0].reason, "SL"); near(w.state().daily_pnl, -103);
  w.x.mark = MARK; w.signal({ timestamp: T0 + 7 * MIN, sourceT: T0 + 6 * MIN }); await tick(w, 2);
  isOff(w); assert.equal(w.entries().length, 1); assert.equal(w.x.algos.length, 0);
  assert.ok(w.told.some((t) => /The agent is off/.test(t.text)));
});

test("DEACTIVATE lands while an entry is being placed: the trade is still managed, not orphaned", async () => {
  const w = world({ rule: (k) => { if (k === "entry" && !w.asked) { w.asked = true; void off(w); } } }); await tick(w, 2);
  assert.equal(w.x.pos, 1); assert.equal(w.state().current_position.qty, 1); assert.ok(w.state().stopping); assert.equal(w.x.algos.length, 1);
  w.x.mark = 1900; await tick(w, 2); assert.equal(w.x.pos, 0); assert.equal(w.ledger.length, 1); await tick(w); isOff(w);
});

test("DEACTIVATE after a tick died mid-entry: the order is found, managed and closed before the agent goes off", async () => {
  const w = world({ kvRule: (op, k, me) => (op === "put" && !me.alive && k === `agent:state:${ADDR}` && me.x.fills ? new Error("KV 500") : undefined) });
  await tick(w); w.alive = true; assert.equal(w.x.pos, 1); await off(w); await tick(w, 2);
  assert.equal(w.state().current_position.qty, 1); assert.ok(w.state().stopping);
  w.x.mark = 1900; await tick(w, 2); assert.equal(w.x.pos, 0); isOff(w);
});

test("DEACTIVATE while flat: off in one tick, a waiting direct order, a webhook and a fresh signal all open nothing", async () => {
  const w = world();
  w.kv.set(`agent:directive:${ADDR}`, JSON.stringify({ id: "d1", status: "ARMED", symbol: ETH, direction: "SHORT", entryType: "MARKET", stopLoss: 2060, takeProfit1: 1900, validUntil: T0 + 600 * MIN, createdAt: T0 }));
  w.kv.set(`agent:webhook_signal:${ADDR}`, JSON.stringify({ symbol: ETH, direction: "LONG", timestamp: T0 }));
  await off(w); await tick(w); isOff(w); assert.equal(w.x.sent.length, 0); assert.equal(w.kv.has(`agent:directive:${ADDR}`), false);
  await tick(w, 3); assert.equal(w.x.sent.length, 0);
});

test("DEACTIVATE while flat never picks up a position its owner opens by hand", async () => {
  const w = world(); w.x.pos = 2; w.x.avg = MARK; await off(w); await tick(w, 2);
  isOff(w); assert.equal(w.x.pos, 2); assert.equal(w.x.sent.length, 0);
});

test("DEACTIVATE with no lock to be had: nothing opens and the key stays until it can be sure", async () => {
  const w = world({ lock: "down" }); await off(w); await tick(w, 3);
  assert.equal(w.kv.has(`agent:key:${ADDR}`), true); assert.equal(w.x.sent.length, 0);
});

test("switched on again while it was winding down: it carries on", async () => {
  const w = world(); await tick(w); await off(w); await tick(w); assert.ok(w.state().stopping);
  await switchOn({ kv: w.KV, address: ADDR, now: T0 + w.minute * MIN }); await tick(w);
  assert.equal(w.state().stopping, undefined); assert.equal(w.state().active, true); assert.equal(w.state().current_position.qty, 1);
  w.x.mark = 1900; await tick(w, 3); assert.equal(w.state().active, true); assert.equal(w.kv.has(`agent:key:${ADDR}`), true);
});

test("KILL during a wind-down closes at once and clears both requests", async () => {
  const w = world(); await tick(w); await off(w); await tick(w); w.kv.set(`agent:kill:${ADDR}`, "1"); await tick(w);
  isOff(w); assert.equal(w.x.pos, 0); assert.equal(w.ledger[0].reason, "KILLED"); assert.equal(w.kv.has(`agent:kill:${ADDR}`), false);
});

test("DEACTIVATE on paper: the paper trade runs to its own exit and stays on the record; then off", async () => {
  const w = world({ config: { mode: "PAPER" } }); await tick(w); await off(w); await tick(w); assert.equal(w.state().current_position.paper, true);
  w.x.mark = 1900; await tick(w, 2); isOff(w); assert.equal(w.state().paper_trades[0].reason, "SL"); assert.equal(w.x.sent.length, 0);
});

test("a house paper run never even reads the stop request", async () => {
  const id = Object.values(HOUSE_PAPER_IDS)[0], read = [], w = world({ kvRule: (op, k) => { if (op === "get") read.push(k); } });
  w.kv.set("agent:users", JSON.stringify([id])); w.kv.set(`agent:state:${id}`, JSON.stringify({ active: true, last_reset: T0, current_position: null })); w.kv.set(`agent:config:${id}`, JSON.stringify({ ...CONFIG, mode: "PAPER" })); w.kv.set(`agent:stop:${id}`, JSON.stringify({ at: T0 }));
  await tick(w); assert.ok(read.includes(`agent:kill:${id}`)); assert.ok(!read.some((k) => k.startsWith("agent:stop:"))); assert.equal(JSON.parse(w.kv.get(`agent:state:${id}`)).active, true);
});

test("KILL that Orderly refuses for 25 minutes: never booked, never given up, ops told; it closes the minute Orderly takes it", async () => {
  let down = true;
  const w = world({ rule: (k) => (k === "close" && down ? LIMITED : undefined) }); await tick(w); w.kv.set(`agent:kill:${ADDR}`, "1"); await tick(w, 25);
  assert.equal(w.x.pos, 1); assert.equal(w.ledger.length, 0); assert.equal(w.kv.has(`agent:key:${ADDR}`), true); assert.equal(w.kv.has(`agent:kill:${ADDR}`), true); assert.equal(w.x.algos.length, 1, "its stop still rests");
  assert.deepEqual(w.told.filter((t) => /still isn't closed/.test(t.text)).map((t) => t.chat_id), ["owner", "ops"]);
  down = false; await tick(w); isOff(w); assert.equal(w.x.pos, 0); assert.equal(w.ledger.length, 1); assert.equal(w.ledger[0].reason, "KILLED");
});

test("the key is gone with a trade open: no close is booked, owner + ops are told; a new key carries on", async () => {
  const w = world(); await tick(w); const key = w.kv.get(`agent:key:${ADDR}`); w.kv.delete(`agent:key:${ADDR}`);
  w.x.mark = 1900; await tick(w, 10);
  assert.equal(w.x.pos, 1); assert.equal(w.ledger.length, 0, "nothing closed, nothing booked"); assert.equal(w.state().daily_pnl || 0, 0); assert.equal(w.state().current_position.qty, 1); assert.equal(w.x.algos.length, 1);
  assert.deepEqual(w.told.filter((t) => /can't manage LONG ETH/.test(t.text)).map((t) => t.chat_id), ["owner", "ops"], "once an hour, not every minute");
  w.kv.set(`agent:key:${ADDR}`, key); await tick(w);
  assert.equal(w.x.pos, 0); assert.equal(w.ledger.length, 1); near(w.state().daily_pnl, -103);
});

test("one bad read of the key isn't a lost key: nobody is alarmed", async () => {
  let blind = false;
  const w = world({ kvRule: (op, k) => (blind && op === "get" && k === `agent:key:${ADDR}` ? null : undefined) }); await tick(w);
  blind = true; await tick(w); blind = false; await tick(w, 5);
  assert.ok(!w.told.some((t) => /can't manage/.test(t.text))); assert.equal(w.state().current_position.key_gone, undefined);
});

test("KILL with no key stored: it says it couldn't close, keeps the record, and books nothing", async () => {
  const w = world(); await tick(w); w.kv.delete(`agent:key:${ADDR}`); w.kv.set(`agent:kill:${ADDR}`, "1"); await tick(w);
  assert.equal(w.x.pos, 1); assert.equal(w.ledger.length, 0); assert.equal(w.state().active, false); assert.equal(w.state().current_position.qty, 1);
  assert.deepEqual(w.told.filter((t) => /couldn't close LONG ETH/.test(t.text)).map((t) => t.chat_id), ["owner", "ops"]);
});

// ── 1j. Entry safety (Tier 1 PR D, 2026-12-26): one bad price closes nothing, a bad market opens nothing ──────────────────────
const skip = (w) => w.state().last_skip;

test("one bad price tick (half the real price) closes nothing; the position, its size and its stop are untouched", async () => {
  for (const pub of [1000, 4000, 1900]) { // half, double, and just past the 4% stop
    const w = world(); await tick(w, 2); w.x.pub = pub; await tick(w); w.x.pub = null; await tick(w, 3);
    assert.equal(w.closes().length, 0, `public ${pub}`); assert.equal(w.x.pos, 1); assert.equal(w.ledger.length, 0); assert.equal(w.x.algos.length, 1);
    assert.equal(w.state().current_position.price_doubt, undefined); assert.equal(w.state().current_position.current_price, MARK);
    assert.equal(w.state().live_incidents.filter((i) => i.kind === "price_doubt").length, 1, "kept for the record");
  }
});

test("a bad tick while Orderly's position read is down closes nothing either", async () => {
  let down = false; const w = world({ rule: (k) => (down && k === "position" ? LIMITED : undefined) }); await tick(w, 2);
  down = true; w.x.pub = 1000; await tick(w); w.x.pub = null; await tick(w); down = false; await tick(w, 2);
  assert.equal(w.closes().length, 0); assert.equal(w.x.pos, 1);
});

test("a real crash still exits in the same minute, whatever its size", async () => {
  for (const mark of [1900, 1600, 1000]) { const w = world(); await tick(w, 2); w.x.mark = mark; await tick(w); assert.equal(w.x.pos, 0, `crash to ${mark}`); assert.equal(w.ledger[0].reason, "SL"); }
  const s = world({ signal: { direction: "SHORT" } }); await tick(s, 2); s.x.mark = 2600; await tick(s); assert.equal(s.x.pos, 0);
});

test("a real crash with one of the two prices missing or stuck exits within three minutes", async () => {
  const stuck = world(); await tick(stuck, 2); stuck.x.mark = 1700; stuck.x.pub = MARK; await tick(stuck, 3); assert.equal(stuck.x.pos, 0, "the public price is stuck: our own position's decides");
  let gone = false; const w = world({ rule: (k) => (gone && k === "public" ? LIMITED : undefined) }); await tick(w, 2); gone = true; w.x.mark = 1700; await tick(w, 2); assert.equal(w.x.pos, 0, "no public price at all");
  let own = false; const v = world({ rule: (k) => (own && k === "position" ? LIMITED : undefined) }); await tick(v, 2); own = true; v.x.mark = 1700; await tick(v, 2); own = false; await tick(v, 1); assert.equal(v.x.pos, 0, "no position read");
});

test("the time limit and KILL don't wait for a price that is in doubt", async () => {
  const w = world({ config: { maxHoldHours: 1 } }); await tick(w, 59); w.x.pub = 1000; await tick(w, 2); assert.equal(w.x.pos, 0); assert.equal(w.ledger[0].reason, "TIMEOUT");
  const k = world(); await tick(k, 2); k.x.pub = 1000; k.kv.set(`agent:kill:${ADDR}`, "1"); await tick(k); assert.equal(k.x.pos, 0); assert.equal(k.ledger[0].reason, "KILLED");
});

test("a price nobody else agrees with opens nothing, and the entry goes in once it is right", async () => {
  for (const bad of [{ pub: 1000 }, { pub: 2050 }, { row: { index_price: 1000 } }, { row: { index_price: null } }]) {
    const w = world(); Object.assign(w.x, bad); await tick(w); assert.equal(w.x.sent.length, 0, JSON.stringify(bad)); assert.match(skip(w).by, /^price_/);
    Object.assign(w.x, { pub: null, row: {} }); await tick(w); assert.equal(w.x.pos, 1);
  }
});

test("an unfit market opens nothing and says why: spread, thin book, no volume, closed, unread", async () => {
  const cases = [
    ["spread", { spread: 8 }, /apart/], ["depth", { depth: 0.1 }, /too thin/], ["volume", { row: { "24h_amount": 1362 } }, /only \$1,362 of ETH traded/],
    ["volume", { row: { "24h_amount": 30_000 } }, /more than 5%/], ["volume_unread", { row: { "24h_amount": null } }, /couldn’t be read/],
    ["market_closed", { info: { status: "SUSPENDED" } }, /isn’t open/], ["rules_unread", { info: { base_imr: undefined } }, /rules/],
  ];
  for (const [by, bad, why] of cases) { const w = world(); Object.assign(w.x, bad); await tick(w, 3); assert.equal(w.x.sent.length, 0, by); assert.equal(skip(w).by, `${by}:${ETH}`); assert.match(skip(w).reason, why); assert.equal(w.x.leverage.length, 0, "nothing touched on the account"); }
  for (const [kind, by] of [["book", "book_unread"], ["account", "liq_unread"], ["public", "price_unread"]]) { const w = world({ rule: (k) => (k === kind ? LIMITED : undefined) }); await tick(w); assert.equal(w.x.sent.length, 0, kind); assert.equal(skip(w).by, `${by}:${ETH}`); }
});

test("live entries carry a slippage cap; exits carry none", async () => {
  const w = world(); await tick(w); w.x.mark = 1900; await tick(w);
  assert.equal(w.entries()[0].slippage, 0.005); assert.equal(w.closes().length, 1); assert.equal("slippage" in w.closes()[0], false);
});

test("Orderly refuses the leverage, or doesn't answer: no order", async () => {
  for (const bad of [[400, { success: false, code: -1101, message: "leverage too high" }], TIMEOUT]) {
    let on = true; const w = world({ rule: (k) => (on && k === "leverage" ? bad : undefined) }); await tick(w); assert.equal(w.x.sent.length, 0); assert.equal(skip(w).by, `leverage:${ETH}`);
    on = false; await tick(w); assert.equal(w.x.pos, 1);
  }
});

test("more leverage than the market allows: lowered, the trade smaller, and said", async () => {
  const w = world({ config: { leverage: 5 } }); w.x.info = { base_imr: 0.5, base_mmr: 0.01 }; await tick(w);
  assert.deepEqual(w.x.leverage, [2]); assert.equal(w.x.pos, 0.4, "$400 × 2 at 2,000"); assert.equal(w.state().current_position.leverage, 2);
  assert.ok(w.told.some((t) => /Leverage lowered from 5× to 2×, the most ETH allows/.test(t.text)));
});

test("Orderly would liquidate before the stop: no trade; with room for it, the trade goes in", async () => {
  const w = world(); w.x.collateral = 120; await tick(w); assert.equal(w.x.sent.length, 0); assert.equal(skip(w).by, `liquidation:${ETH}`); assert.match(skip(w).reason, /would liquidate this ETH long near \$1,?89/);
  w.x.collateral = 400; await tick(w); assert.equal(w.x.pos, 1);
  const busy = world(); busy.x.collateral = 400; busy.x.others = [{ symbol: "PERP_BTC_USDC", position_qty: -0.5, mark_price: 100_000, mmr: 0.006 }]; await tick(busy); assert.equal(skip(busy).by, `liquidation:${ETH}`, "the margin other trades hold counts");
});

test("a DCA safety order asks the same of the market, and never touches the exits", async () => {
  const dca = { maxSafetyOrders: 2, safetyOrderStepPct: 2, safetyOrderStepScale: 1, safetyOrderVolumeScale: 1 };
  const w = world({ config: { dcaEnabled: true, dca } }); await tick(w, 2); const n = w.entries().length; w.x.spread = 10; w.x.mark = 1955; await tick(w, 2);
  assert.equal(w.entries().length, n); assert.equal(skip(w).by, `spread:${ETH}`); w.x.spread = 0.2; await tick(w); assert.equal(w.entries().length, n + 1); assert.equal(w.entries()[0].slippage, 0.005);
  w.x.spread = 10; w.x.mark = 2200; await tick(w); assert.equal(w.x.pos, 0, "its target still closes it");
  const down = world({ config: { dcaEnabled: true, dca } }); await tick(down, 2); down.x.spread = 10;
  for (const [mark, open] of [[1950, true], [1905, true], [1880, false]]) { down.x.mark = mark; await tick(down, 2); assert.equal(down.x.pos !== 0, open, `at ${mark}`); } // ladder 2% + 2%, then its 4% stop: ~5.9% down
  assert.equal(down.ledger[0].reason, "SL", "a refused safety order never holds up the final stop");
});

test("a direct order in an unfit market waits, its owner told once, then goes in", async () => {
  const w = world(); w.x.spread = 8;
  w.kv.set(`agent:directive:${ADDR}`, JSON.stringify({ id: "d1", status: "ARMED", symbol: ETH, direction: "LONG", entryType: "MARKET", stopLoss: 1940, takeProfit1: 2100, validUntil: T0 + 600 * MIN, createdAt: T0 }));
  await tick(w, 5); assert.equal(w.x.sent.length, 0); assert.equal(w.state().active, true); assert.equal(w.told.filter((t) => /order is waiting/.test(t.text)).length, 1);
  w.x.spread = 0.2; await tick(w); assert.equal(w.x.pos, 1); assert.equal(JSON.parse(w.kv.get(`agent:directive:${ADDR}`)).status, "LIVE");
});

test("a delisted market: no live entry, owner + ops told once a day; an open live position there is said, never guessed closed", async () => {
  const w = world({ config: { symbols: [ETH, WLD] }, signal: { symbol: WLD } }); await tick(w, 5);
  assert.equal(w.x.sent.length, 0); assert.equal(skip(w).by, "delisted"); assert.deepEqual(w.told.map((t) => t.chat_id), ["owner", "ops"]); assert.match(w.told[0].text, /has delisted WLD/);
  const open = world(); await tick(open);
  const s = open.state(); s.current_position.symbol = WLD; open.kv.set(`agent:state:${ADDR}`, JSON.stringify(s)); open.x.algos[0].symbol = WLD; open.told.length = 0; await tick(open, 15);
  assert.equal(open.x.pos, 1); assert.equal(open.ledger.length, 0); assert.deepEqual(open.told.filter((t) => /delisted WLD and the agent holds a LONG/.test(t.text)).map((t) => t.chat_id), ["owner", "ops"]);
});

test("paper is untouched: no order book, account or second price is read, and it fills and exits on the public price as before", async () => {
  const w = world({ config: { mode: "PAPER", leverage: 5 } }); Object.assign(w.x, { spread: 50, depth: 0.001, row: { "24h_amount": 0, index_price: 1 }, info: { base_imr: 0.5, status: "SUSPENDED" } }); await tick(w, 2);
  const p = w.state().current_position; assert.equal(p.qty, 1); assert.equal(p.leverage, 5); for (const k of ["price_at", "price_doubt", "lev_line"]) assert.equal(k in p, false);
  w.x.pub = 1000; await tick(w); assert.equal(w.state().paper_trades[0].exit_price, 1000); assert.deepEqual([...new Set(w.x.reads)], [`/v1/public/futures/${ETH}`, `/v1/public/info/${ETH}`]);
});

// ── 1k. Taps on the open trade (2026-12-26): Move to BE, Scale out half (app/lib/tradeTaps.mjs) ──
const tapOn = (w, action) => handleAgentTap({ kv: w.KV, address: ADDR, now: T0 + w.minute * MIN, body: { action, trade: tradeIdOf(w.state().current_position) } });
const LONG_HAUL = { tpPercent: 20 };

test("Move to BE: the stop goes to what pays back both fees at the account's own rate, and closes the trade there", async () => {
  const w = world({ config: LONG_HAUL }); await tick(w); w.x.mark = 2040; await tick(w);
  assert.equal((await tapOn(w, "breakeven")).status, 200); await tick(w);
  const p = w.state().current_position, pct = breakevenPct("LONG", 6);
  assert.equal(p.be_tap.pct, pct, "the higher of the two rates: this market's kind isn't known here"); near(p.taps.breakeven.price, 2001 * (1 + pct / 100)); assert.equal(p.taps.breakeven.ok, true);
  assert.equal(w.x.algos.length, 1, "the stop resting on Orderly stays"); assert.equal(w.closes().length, 0);
  w.x.mark = 2006; await tick(w); assert.equal(w.x.pos, 1);
  w.x.mark = 2003; await tick(w, 2); assert.equal(w.x.pos, 0); assert.deepEqual(w.ledger.map((r) => r.reason), ["BE"]); assert.equal(w.closes().length, 1);
});

test("Move to BE before the price is there, or when the stop is already better: nothing moves, its owner is told once, the old stop still works", async () => {
  const w = world(); await tick(w); w.x.mark = 1990; await tick(w); await tapOn(w, "breakeven"); await tick(w, 4);
  const p = w.state().current_position; assert.deepEqual(p.taps.breakeven.why, "not_yet"); assert.equal(p.be_tap, undefined); assert.equal(p.be_armed, false);
  assert.equal(w.told.filter((m) => /Stop not moved/.test(m.text)).length, 1); assert.equal(w.x.pos, 1);
  w.x.mark = 1900; await tick(w); assert.equal(w.ledger[0].reason, "SL");
  const t = world({ config: { ...LONG_HAUL, trailingStopPct: 1, trailActivatePct: 1 } }); await tick(t); t.x.mark = 2060; await tick(t); await tapOn(t, "breakeven"); await tick(t);
  assert.equal(t.state().current_position.taps.breakeven.why, "better");
});

test("the fee rate can't be read: the assumed one is used, never zero", async () => {
  const w = world({ config: LONG_HAUL, rule: (k) => (k === "fees" ? LIMITED : undefined) }); await tick(w); w.x.mark = 2040; await tick(w); await tapOn(w, "breakeven"); await tick(w);
  assert.equal(w.state().current_position.be_tap.pct, breakevenPct("LONG"));
});

test("Scale out half: one reduce-only order for half, booked as executed, the stop still resting; the rest closes whole", async () => {
  const w = world({ config: LONG_HAUL }); await tick(w); w.x.mark = 2040; await tick(w); await tapOn(w, "half"); await tick(w, 4);
  const p = w.state().current_position;
  assert.deepEqual(w.closes().map((o) => [o.side, o.order_quantity, o.reduce_only]), [["SELL", 0.5, true]], "once, however often the ask is read");
  assert.equal(w.x.pos, 0.5); assert.equal(p.remaining_qty, 0.5); assert.equal(p.taps.half.price, 2038); assert.equal(w.x.algos.length, 1);
  assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty, r.exit_seq]), [["HALF", 0.5, 1]]); near(w.state().daily_pnl, 18.5);
  await tapOn(w, "half"); await tick(w, 2); assert.equal(w.x.pos, 0.25, "a second tap is half of what is left");
  w.x.mark = 1900; await tick(w); assert.equal(w.x.pos, 0);
  assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty, r.exit_seq]), [["HALF", 0.5, 1], ["HALF", 0.25, 2], ["SL", 0.25, 3]]); assert.equal(new Set(w.ledger.map((r) => r.parent_id)).size, 1, "one trade");
});

test("half off, then the targets left take their share of the rest", async () => {
  const w = world({ config: { takeProfits: [{ pct: 3, sizePct: 50 }, { pct: 8, sizePct: 50 }] } }); await tick(w); w.x.mark = 2020; await tapOn(w, "half"); await tick(w); assert.equal(w.x.pos, 0.5);
  w.x.mark = 2070; await tick(w, 2); assert.equal(w.x.pos, 0.25); w.x.mark = 2170; await tick(w); assert.equal(w.x.pos, 0);
  assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty]), [["HALF", 0.5], ["TP_PARTIAL", 0.25], ["TP", 0.25]]);
});

test("half whose reply is lost, refused, or whose saved record is lost: never sold twice, never booked if it didn't happen", async () => {
  let n = 0;
  const lost = world({ config: LONG_HAUL, rule: (k) => (k === "close" && !n++ ? { lost: true } : undefined) }); await tick(lost); await tapOn(lost, "half"); await tick(lost, 4);
  assert.equal(lost.x.pos, 0.5); assert.equal(lost.closes().length, 1); assert.equal(lost.ledger.length, 1);
  n = 0;
  const refused = world({ config: LONG_HAUL, rule: (k) => (k === "close" && n++ < 3 ? LIMITED : undefined) }); await tick(refused); await tapOn(refused, "half"); await tick(refused); assert.equal(refused.ledger.length, 0);
  await tick(refused, 4); assert.equal(refused.x.pos, 0.5); assert.equal(refused.ledger.length, 1);
  let bad = 0;
  const kv = world({ config: LONG_HAUL, kvRule: (op, k, me) => (op === "put" && k === `agent:state:${ADDR}` && me.x.fills === 2 && !bad++ ? new Error("KV 500") : undefined) }); await tick(kv); await tapOn(kv, "half"); await tick(kv, 4);
  assert.equal(bad > 0, true); assert.equal(kv.x.pos, 0.5); assert.equal(kv.closes().length, 1); assert.equal(kv.ledger.length, 1); assert.equal(kv.state().current_position.remaining_qty, 0.5);
});

test("an ask left waiting too long, or meant for the last trade, does nothing", async () => {
  const w = world({ config: LONG_HAUL }); await tick(w); await tapOn(w, "half"); await tapOn(w, "breakeven"); w.x.mark = 2040; w.minute += 12; await tick(w);
  assert.equal(w.x.pos, 1); assert.deepEqual([w.state().current_position.taps.half.why, w.state().current_position.taps.breakeven.why], ["late", "late"]);
  const o = world({ config: LONG_HAUL }); await tick(o); await tapOn(o, "half");
  o.kv.set(`agent:state:${ADDR}`, JSON.stringify({ ...o.state(), current_position: { ...o.state().current_position, opened_at: T0 - 5 } })); await tick(o, 3);
  assert.equal(o.x.pos, 1); assert.equal(o.state().current_position.taps, undefined);
});

test("both taps in one minute: the stop moves and half comes off; a stop hit that minute closes it whole", async () => {
  const w = world({ config: LONG_HAUL }); await tick(w); w.x.mark = 2040; await tapOn(w, "breakeven"); await tapOn(w, "half"); await tick(w);
  assert.equal(w.x.pos, 0.5); assert.ok(w.state().current_position.be_tap);
  const s = world(); await tick(s); await tapOn(s, "half"); s.x.mark = 1900; await tick(s); assert.deepEqual(s.ledger.map((r) => [r.reason, r.qty]), [["SL", 1]]);
});

test("taps on paper: same rules, nothing sent; a house paper run is never even asked", async () => {
  const w = world({ config: { ...LONG_HAUL, mode: "PAPER" } }); await tick(w); w.x.mark = 2040; await tapOn(w, "half"); await tapOn(w, "breakeven"); await tick(w);
  assert.equal(w.state().current_position.remaining_qty, 0.5); w.x.mark = 2000; await tick(w);
  assert.deepEqual(w.state().paper_trades.map((t) => [t.reason, t.qty, t.by_hand]), [["BE", 0.5, true], ["HALF", 0.5, undefined]]); assert.equal(w.x.sent.length, 0);
  const id = Object.values(HOUSE_PAPER_IDS)[0], read = [], h = world({ kvRule: (op, k) => { if (op === "get") read.push(k); } }), pos = { symbol: ETH, direction: "LONG", entry_price: 1990, qty: 1, paper: true, opened_at: T0 - MIN, slPercent: 4, tpPercent: 20 };
  h.kv.set("agent:users", JSON.stringify([id])); h.kv.set(`agent:state:${id}`, JSON.stringify({ active: true, last_reset: T0, current_position: pos })); h.kv.set(`agent:config:${id}`, JSON.stringify({ ...CONFIG, ...LONG_HAUL, mode: "PAPER" }));
  for (const k of ["half", "breakeven"]) h.kv.set(tapKey(k, id), JSON.stringify({ at: T0, trade: tradeIdOf(pos) }));
  await tick(h, 2); assert.ok(!read.some((k) => k.startsWith("agent:tap:"))); assert.equal(JSON.parse(h.kv.get(`agent:state:${id}`)).current_position.remaining_qty ?? 1, 1);
});

// ── 1l. Live fills that go bad pause the agent (2026-12-27, slippagePause.mjs) ─────────────────────────────────────────
const slips = (w) => w.state().live_slip.map((r) => [r.kind, r.bps]);
const pauses = (w) => w.told.filter((m) => /paused itself/.test(m.text));
const logged = (w) => skipLogView(w.state().skip_log).filter((r) => /New live trades paused/.test(r.text)).map((r) => r.text);
/** One whole trade: in at `entry` bps worse than the mark, out at its target `exit` bps worse. */
const roundTrip = async (w, entry, exit) => { w.x.mark = MARK; w.x.slip = entry; await tick(w); w.x.mark = 2200; w.x.slip = exit; await tick(w); w.x.mark = MARK; };

test("one entry filled 1.2% worse: owner + ops told at once, its stop still set, the trade run to its own exit, then off", async () => {
  const w = world(); w.x.slip = 120; await tick(w);
  let s = w.state();
  assert.deepEqual(slips(w), [["entry", 120]]); assert.equal(s.active, true); assert.equal(s.current_position.qty, 1); assert.ok(s.current_position.backstop.id, "protected like any other");
  assert.deepEqual(s.slip_pause, { at: T0, symbol: ETH, bps: 120, kind: "fill" });
  assert.deepEqual(logged(w), ["New live trades paused after ETH: it filled 1.2% worse than the price it was decided on (limit 1%)"]);
  assert.deepEqual(pauses(w).map((m) => m.chat_id), ["owner", "ops"]); assert.match(pauses(w)[0].text, /ETH filled 1\.2% worse .* It still manages your long ETH to its exit, then switches off/);
  w.x.slip = 5; await tick(w, 5); assert.equal(w.x.pos, 1, "held, not dumped"); assert.equal(w.state().active, true);
  w.x.mark = 1900; await tick(w); assert.equal(w.x.pos, 0); assert.equal(w.ledger[0].reason, "SL", "its own stop still works");
  nextSignal(w, 60); w.x.mark = MARK; await tick(w, 3); s = w.state();
  assert.equal(s.active, false); assert.equal(w.entries().length, 1, "nothing new opens"); assert.equal(pauses(w).length, 2, "said once"); assert.equal(logged(w).length, 1);
  assert.equal(w.kv.has(`agent:key:${ADDR}`), true, "paused, not killed: its key and settings stay"); assert.match(agentStory({ config: { mode: "AUTONOMOUS" }, state: s, now: Date.UTC(2026, 11, 25) }).lines[0].text, /^Paused itself 2026-12-24 at 12:00 UTC\. ETH filled 1\.2% worse/);
});

test("KILL and a webhook CLOSE work on a paused agent's open trade", async () => {
  const k = world(); k.x.slip = 120; await tick(k); k.kv.set(`agent:kill:${ADDR}`, "1"); await tick(k);
  assert.equal(k.x.pos, 0); assert.equal(k.state().active, false); assert.equal(k.kv.has(`agent:key:${ADDR}`), false);
  const h = world(); h.x.slip = 120; await tick(h); h.kv.set(`agent:webhook_signal:${ADDR}`, JSON.stringify({ action: "CLOSE", symbol: ETH, timestamp: T0 + MIN })); await tick(h);
  assert.equal(h.x.pos, 0); assert.equal(h.ledger[0].reason, "WEBHOOK_CLOSE"); await tick(h); assert.equal(h.state().active, false);
});

test("a bad exit pauses it too: the close is booked as it filled, and the agent is off a minute later", async () => {
  const w = world(); await tick(w); w.x.mark = 1900; w.x.slip = 150; await tick(w);
  assert.equal(w.ledger.length, 1); assert.equal(w.ledger[0].exit_price, 1871.5); assert.match(pauses(w)[0].text, /1\.5% worse .* It holds nothing now/);
  nextSignal(w, 60); w.x.mark = MARK; await tick(w, 2); assert.equal(w.state().active, false); assert.equal(w.entries().length, 1);
});

test("three of the last five fills 0.3% or more worse pause it; two don't, and good fills never do", async () => {
  const w = world(); await roundTrip(w, 35, 2); assert.equal(w.state().slip_pause, undefined);
  nextSignal(w, 60); await roundTrip(w, 3, 40); assert.equal(w.state().slip_pause, undefined, "two of four");
  nextSignal(w, 60); w.x.slip = 31; await tick(w);
  assert.deepEqual(slips(w).map((r) => r[1]), [31, 40, 3, 2, 35]); assert.deepEqual([w.state().slip_pause.kind, w.state().slip_pause.hits, w.state().slip_pause.of], ["repeat", 3, 5]);
  assert.deepEqual(logged(w), ["New live trades paused after ETH: 3 of the last 5 live fills were 0.3% or more worse than the price they were decided on"]);
  const ok = world(); for (let i = 0; i < 6; i++) { if (i) nextSignal(ok, 60); await roundTrip(ok, 25, 28); }
  assert.equal(ok.entries().length, 6); assert.equal(ok.state().slip_pause, undefined); assert.equal(ok.state().active, true); assert.equal(pauses(ok).length, 0);
});

test("switched on again by its owner: it trades, and the old fills aren't counted again; a new bad one is", async () => {
  const w = world(); await roundTrip(w, 120, 2); await tick(w); assert.equal(w.state().active, false);
  w.minute += 60; await switchOn({ kv: w.KV, address: ADDR, now: T0 + w.minute * MIN }); w.minute++; nextSignal(w, 1);
  await roundTrip(w, 40, 40); assert.equal(w.entries().length, 2); assert.equal(w.state().slip_pause, undefined, "the old mark is gone"); assert.equal(w.state().active, true);
  nextSignal(w, 60); w.x.slip = 40; await tick(w); assert.equal(w.state().slip_pause.kind, "repeat"); assert.equal(w.state().slip_pause.of, 3, "since it was switched on");
});

test("a DCA ladder stops adding while paused, and its final stop still closes it", async () => {
  const dca = { maxSafetyOrders: 2, safetyOrderStepPct: 2, safetyOrderStepScale: 1, safetyOrderVolumeScale: 1 };
  const w = world({ config: { dcaEnabled: true, dca, maxHoldHours: 48 } }); w.x.slip = 120; await tick(w); w.x.slip = 0;
  assert.ok(w.state().current_position.dca); w.x.mark = 1970; await tick(w, 3);
  assert.equal(w.entries().length, 1, "no safety order"); assert.match(w.state().last_skip.by, /^slippage_pause/); assert.ok(w.x.pos > 0);
  w.x.mark = 1700; await tick(w, 2); assert.equal(w.x.pos, 0); assert.equal(w.ledger[0].reason, "SL");
  const add = world({ config: { dcaEnabled: true, dca, maxHoldHours: 48 } }); add.x.slip = 0; await tick(add); add.x.mark = 1950; add.x.slip = 130; await tick(add);
  assert.equal(add.entries().length, 2); assert.equal(add.state().slip_pause.bps, 130, "a safety order's own fill counts"); add.x.mark = 1905; await tick(add, 3); assert.equal(add.entries().length, 2);
});

test("a bad fill on part of a trade counts, and the rest runs on", async () => {
  const w = world({ config: { takeProfits: [{ pct: 2, sizePct: 50 }, { pct: 9, sizePct: 50 }] } }); w.x.slip = 0; await tick(w); w.x.mark = 2050; w.x.slip = 110; await tick(w);
  assert.deepEqual(slips(w)[0], ["partial", 110]); assert.equal(w.state().slip_pause.bps, 110); assert.equal(w.x.pos, 0.5); assert.equal(w.state().active, true); assert.equal(pauses(w).length, 2);
});

test("a close that only goes through minutes later is the market moving, not a bad fill: kept, marked late, no pause", async () => {
  let down = false;
  const w = world({ rule: (k) => (down && k === "close" ? LIMITED : undefined) }); w.x.slip = 0; await tick(w);
  down = true; w.x.mark = 1900; await tick(w, 3); down = false; w.x.mark = 1800; await tick(w);
  const [r] = w.state().live_slip; assert.equal(w.x.pos, 0); assert.ok(r.bps > 400); assert.equal(r.late, true); assert.equal(w.state().slip_pause, undefined);
  nextSignal(w, 60); w.x.mark = MARK; await tick(w); assert.equal(w.entries().length, 2, "it carries on");
});

test("the note of a bad fill can't be saved, or its stop won't go on: still protected or closed, still paused, one order", async () => {
  const w = world({ rule: (k) => (k === "stop" ? REFUSED : undefined) }); w.x.slip = 120; await tick(w);
  assert.equal(w.x.pos, 0); assert.equal(w.ledger[0].reason, "NO_STOP"); assert.equal(w.state().slip_pause.bps, 120); assert.equal(pauses(w).length, 2);
  nextSignal(w, 60); await tick(w, 2); assert.equal(w.state().active, false); assert.equal(w.entries().length, 1);
  let fail = true;
  const lost = world({ kvRule: (op, k, me) => (fail && op === "put" && k === `agent:state:${ADDR}` && me.x.fills > 0 ? new Error("KV 500") : undefined) }); lost.x.slip = 120; await tick(lost);
  fail = false; lost.minute += 2; await tick(lost); assert.equal(lost.entries().length, 1); assert.equal(lost.state().slip_pause.bps, 120, "found again with the order");
});

test("assisted, a DEACTIVATE under way, and a fill with no price from Orderly never pause it", async () => {
  const a = world(); await tick(a); a.kv.set(`agent:config:${ADDR}`, JSON.stringify({ ...CONFIG, mode: "ASSISTED" })); a.x.mark = 1900; a.x.slip = 200; await tick(a);
  assert.equal(a.x.pos, 0); assert.equal(a.state().slip_pause, undefined); assert.equal(pauses(a).length, 0);
  const off = world(); await tick(off); await handleAgentStop({ kv: off.KV, address: ADDR, now: T0 + MIN }); off.x.mark = 1900; off.x.slip = 200; await tick(off, 2);
  assert.equal(off.state().active, false); assert.equal(off.state().slip_pause, undefined); assert.equal(off.kv.has(`agent:key:${ADDR}`), false);
});

test("paper and house paper runs: the same reads, writes and record with or without a list of terrible live fills in it", async () => {
  const bad = { live_slip: Array.from({ length: 10 }, (_, i) => ({ t: T0 - i, symbol: ETH, kind: "entry", bps: 900 })), slip_pause: { at: T0 - 1, kind: "fill", symbol: ETH, bps: 900 } };
  const go = async (address, extra) => {
    const ops = [], w = world({ kvRule: (op, k) => void ops.push(`${op} ${k}`) }); w.kv.clear(); w.kv.set("agent:users", JSON.stringify([address]));
    w.kv.set(`agent:config:${address}`, JSON.stringify({ ...CONFIG, mode: "PAPER" })); w.kv.set(`agent:state:${address}`, JSON.stringify({ active: true, last_reset: T0, ...extra }));
    w.kv.set(`agent:signal:${address}`, JSON.stringify({ symbol: ETH, direction: "LONG", confidence: 80, timestamp: T0, sourceT: T0 - 5 * MIN }));
    await tick(w, 2); w.x.mark = 1900; await tick(w, 2);
    const { live_slip, slip_pause, ...s } = JSON.parse(w.kv.get(`agent:state:${address}`)); return { ops, s, sent: w.x.sent.length, told: w.told };
  };
  for (const address of [HOUSE_PAPER_IDS.oi_div_reversal, ADDR]) {
    const plain = await go(address, {}), with_ = await go(address, bad);
    assert.equal(plain.s.paper_trades.length, 1); assert.equal(plain.s.active, true); assert.equal(plain.sent, 0); assert.deepEqual(with_, plain, address);
  }
});

// ── 1m. The account and the agent's record drift apart (borst 2026-12-27): part closes by hand, exits left behind, a dead key, thin margin ──
const HALVES = { takeProfits: [{ pct: 3, sizePct: 50 }, { pct: 9, sizePct: 50 }] }, sumPnl = (w) => w.ledger.reduce((n, r) => n + r.pnl, 0);
const story = (w) => agentStory({ config: { ...CONFIG }, state: w.state(), now: T0 + w.minute * MIN }).lines.map((l) => l.text).join("\n");
const plain = (w) => { for (const t of w.told) assert.doesNotMatch(t.text, /[a-z]_[a-z]|undefined|NaN|null|\[object/, t.text); };

test("part closed by hand: on the record at Orderly's price within a minute, and every later exit is sized to what is left", async () => {
  for (const direction of ["LONG", "SHORT"]) {
    const s = direction === "LONG" ? 1 : -1, w = world({ signal: { direction }, config: HALVES }); w.x.strict = true; await tick(w, 4);
    w.x.outside(MARK - 50 * s, 0.6); await tick(w);
    const p = w.state().current_position; assert.equal(p.remaining_qty, 0.4, "the record says what is open"); assert.equal(w.ledger.length, 1);
    assert.deepEqual([w.ledger[0].reason, w.ledger[0].qty, w.ledger[0].exit_price, w.ledger[0].exit_seq], ["OUTSIDE", 0.6, MARK - 50 * s, 1]);
    near(w.state().daily_pnl, sumPnl(w)); assert.equal(said(w, /Part of .* was closed on Orderly/), 1);
    await tick(w, 5); assert.equal(w.ledger.length, 1); assert.equal(said(w, /Part of/), 1);
    w.x.mark = MARK * (1 + 0.04 * s); await tick(w, 3); // the first target: half of what is left, not half of the first size
    assert.equal(Math.abs(w.x.pos), 0.2); assert.equal(w.state().current_position.remaining_qty, 0.2);
    w.x.mark = MARK * (1 + 0.1 * s); await tick(w, 2);
    assert.equal(w.x.pos, 0); assert.equal(w.state().current_position, null); near(w.ledger.reduce((n, r) => n + r.qty, 0), 1); near(w.state().daily_pnl, sumPnl(w));
    assert.deepEqual(w.ledger.map((r) => r.exit_seq), [1, 2, 3]); assert.equal(new Set(w.ledger.map((r) => r.parent_id)).size, 1); plain(w);
  }
});

test("its fills can't be read yet: a target is still never bigger than what is open, and the part is counted once it shows", async () => {
  let blind = true;
  const w = world({ config: HALVES, rule: (k) => (blind && (k === "trades" || k === "history") ? LIMITED : undefined) }); w.x.strict = true; await tick(w, 4);
  w.x.outside(1950, 0.7); w.x.mark = 2080; await tick(w); assert.equal(w.x.pos, 0, "0.3 was left, under the 0.5 target: all of it goes"); assert.equal(w.closes().length, 1);
  assert.equal(w.state().current_position, null); near(w.ledger[0].qty, 0.3); assert.equal(incident(w, "close_unread"), 1);
  const c = world({ config: HALVES, rule: (k) => (blind && k === "trades" ? LIMITED : undefined) }); await tick(c, 4); c.x.outside(1950, 0.6); await tick(c, 3); assert.equal(c.ledger.length, 0);
  blind = false; await tick(c, 2); assert.equal(c.ledger.length, 1); assert.equal(c.state().current_position.remaining_qty, 0.4);
});

test("a target of the agent's own that filled while its note was lost is never taken for a close by hand, nor sold twice", async () => {
  for (const back of [true, false]) { // price still at the target the next minute, or gone back
    let fail = false;
    const w = world({ config: HALVES, kvRule: (op, k, me) => (fail && op === "put" && k === `agent:state:${ADDR}` && me.x.pos === 0.5 ? new Error("KV 500") : undefined) }); w.x.strict = true; await tick(w, 4);
    fail = true; w.x.mark = 2080; await tick(w); fail = false; assert.equal(w.x.pos, 0.5); assert.equal(w.state().current_position.remaining_qty, 1, "the sale never reached the record");
    if (!back) w.x.mark = 2010; await tick(w, 4);
    assert.equal(w.x.pos, 0.5, "not sold again"); assert.equal(said(w, /not by the agent/), 0); if (back) assert.equal(w.state().current_position.remaining_qty, 0.5);
    w.x.mark = 1900; await tick(w, 2); assert.equal(w.x.pos, 0); assert.equal(w.state().current_position, null);
    near(w.ledger.reduce((n, r) => n + r.qty, 0), 1); near(w.state().daily_pnl, sumPnl(w)); assert.equal(w.ledger.filter((r) => r.reason === "TP_PARTIAL").length, 1);
  }
});

test("one order of the owner's closing it in pieces: each piece once, all of it on the record", async () => {
  const w = world(); await tick(w, 4); const id = 9000, piece = (px, q) => { w.x.outside(px, q); w.x.trades[0].order_id = id; };
  piece(1990, 0.3); await tick(w); piece(1980, 0.3); await tick(w, 2); piece(1970, 0.4); await tick(w, 2);
  assert.equal(w.state().current_position, null); assert.deepEqual(w.ledger.map((r) => [r.qty, r.exit_price]), [[0.3, 1990], [0.3, 1980], [0.4, 1970]]); near(w.state().daily_pnl, sumPnl(w)); assert.equal(w.state().loss_streak, 1);
});

test("part of a DCA ladder closed by hand: counted, and the ladder carries on from what is left", async () => {
  const dca = { maxSafetyOrders: 1, safetyOrderStepPct: 2, safetyOrderStepScale: 1, safetyOrderVolumeScale: 1 };
  const w = world({ config: { dcaEnabled: true, dca } }); w.x.strict = true; await tick(w, 4); const first = w.x.pos;
  w.x.outside(1990, r8(first / 2)); await tick(w, 2); assert.equal(w.state().current_position.total_qty, r8(first / 2)); assert.equal(w.ledger.length, 1);
  w.x.mark = 1955; await tick(w, 2); assert.equal(w.entries().length, 2); assert.equal(w.state().current_position.remaining_qty, w.x.pos);
  w.x.mark = 2200; await tick(w, 2); assert.equal(w.x.pos, 0); assert.equal(w.state().current_position, null); near(w.state().daily_pnl, sumPnl(w));
  near(w.ledger.reduce((n, r) => n + r.qty, 0), w.entries().reduce((n, o) => n + o.total_executed_quantity, 0));
});

const exit = (algo_type, over = {}) => ({ algo_order_id: over.id, symbol: ETH, algo_type, margin_mode: "CROSS", root_algo_status: "NEW", reduce_only: true, child_orders: [{ algo_type: "STOP_LOSS", reduce_only: true, trigger_price: 1950, is_activated: true }], ...over });
const OWNERS = () => [exit("TP_SL", { id: 801, quantity: 1 }), exit("TRAILING_STOP", { id: 802, child_orders: [] }), exit("BRACKET", { id: 803, reduce_only: false }), exit("STOP", { id: 804, reduce_only: false, child_orders: [] })];

test("closed by hand or by the agent: the exits left behind on the empty market go, nothing else does, and the next trade can open", async () => {
  for (const how of ["by hand", "by the agent", "KILL"]) {
    const w = world(); w.x.keep = true; await tick(w, 4); const own = w.x.algos[0].algo_order_id; w.x.algos.push(...OWNERS());
    if (how === "by hand") w.x.outside(1990); else if (how === "KILL") w.kv.set(`agent:kill:${ADDR}`, "1"); else w.x.mark = 1900;
    await tick(w, 2); assert.equal(w.x.pos, 0, how); assert.equal(w.state().current_position, null, how);
    assert.deepEqual(w.x.algos.map((a) => a.algo_order_id), [803, 804], `${how}: orders that could open a trade are the owner's`); assert.ok(own);
    assert.equal(w.ledger.length, 1, how); assert.equal(said(w, /2 old exit orders on ETH/), 1, how); plain(w);
    if (how === "KILL") { assert.equal(w.kv.has(`agent:key:${ADDR}`), false); continue; }
    w.x.algos = []; w.x.mark = MARK; w.minute += 20; w.signal({ timestamp: T0 + w.minute * MIN, sourceT: T0 + w.minute * MIN }); await tick(w); assert.equal(w.entries().length, 2, how);
  }
});
test("exits on a market that isn't empty are never touched, and a list or a cancel that fails is tried again", async () => {
  const w = world(); w.x.keep = true; await tick(w, 4); w.x.algos.push(exit("TP_SL", { id: 801 }));
  await tick(w, 5); assert.equal(w.x.algos.length, 2, "the trade is open: its owner's target stays");
  w.x.outside(1990); w.x.pos = 0.5; w.x.avg = 1990; w.x.trades[0].executed_quantity = 1; // sold, and bought back by hand
  await tick(w, 1); assert.ok(w.x.algos.some((a) => a.algo_order_id === 801));
  let down = true;
  const v = world({ rule: (k) => (down && k === "algos" ? LIMITED : undefined), state: {} }); down = false; v.x.keep = true; await tick(v, 4); v.x.algos.push(exit("TP_SL", { id: 801 }));
  down = true; v.x.outside(1990); await tick(v, 3); assert.equal(v.state().current_position, null); assert.equal(v.x.algos.length, 1); down = false; await tick(v, 2); assert.equal(v.x.algos.length, 0);
});

const EXPIRED = { key_status: "ACTIVE", expiration: T0 };
test("the key expires or is revoked with a trade open: said within minutes in plain words, once an hour, and nothing about the trade is lost", async () => {
  for (const info of [EXPIRED, { key_status: "REMOVED" }, { scope: "read" }, null]) {
    const w = world(); await tick(w, 3); const was = w.state().current_position; w.x.dead = true; w.x.keyInfo = info; w.told.length = 0;
    await tick(w, 30); const p = w.state().current_position;
    assert.equal(p.qty, 1); assert.equal(p.entry_price, was.entry_price); assert.deepEqual(p.backstop.id, was.backstop.id); assert.equal(w.x.algos.length, 1); assert.equal(w.ledger.length, 0); assert.equal(w.state().daily_pnl || 0, 0);
    assert.deepEqual(w.told.map((t) => t.chat_id), ["owner", "ops"], "one message each"); assert.match(w.told[0].text, /can.t manage LONG ETH/); assert.match(w.told[0].text, /Settings/); assert.match(w.told[0].text, /\$1,880/); plain(w);
    assert.match(story(w), /trading key/); await tick(w, 40); assert.equal(w.told.length, 4, "again after an hour");
    w.x.dead = false; w.x.keyInfo = {}; await tick(w); assert.equal(said(w, /works again/), 1); assert.doesNotMatch(story(w), /trading key/);
    w.x.mark = 1900; await tick(w); assert.equal(w.x.pos, 0); assert.equal(w.ledger.length, 1); near(w.state().daily_pnl, -103);
  }
});
test("its stop is due while the key is dead: no order is wasted, its owner hears it, and the close goes out the minute a key works", async () => {
  const w = world(); await tick(w, 3); const sent = w.x.reads.filter((r) => r === "/v1/order").length; w.x.dead = true; w.x.keyInfo = EXPIRED; w.x.mark = 1900; await tick(w, 5);
  assert.equal(w.x.reads.filter((r) => r === "/v1/order").length, sent); assert.equal(w.state().current_position.close_progress.reason, "SL"); assert.equal(said(w, /Still trying to close LONG ETH/), 2, "owner and ops"); assert.match(w.told.at(-1).text + w.told.at(-2).text, /trading key/);
  w.x.dead = false; w.x.keyInfo = {}; w.x.mark = 1990; await tick(w); assert.equal(w.x.pos, 0); assert.equal(w.ledger.length, 1); assert.equal(w.ledger[0].reason, "SL"); assert.equal(w.closes().length, 1);
});
test("Orderly's own stop fires while the key is dead: found and booked once when a key works again, however long that took", async () => {
  for (const due of [false, true]) {
    const w = world(); await tick(w, 3); w.x.dead = true; w.x.keyInfo = null; if (due) w.x.mark = 1900; await tick(w, 3); w.x.mark = 1880; w.x.outside(1880, 1, { fired: true }); await tick(w, 60);
    w.x.dead = false; w.x.keyInfo = {}; await tick(w, 5);
    assert.equal(w.state().current_position, null); assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty, r.exit_price]), [["SL", 1, 1880]]); near(w.state().daily_pnl, -121); assert.equal(w.closes().length, 0);
  }
});
test("flat with a dead key: its owner is told once a day, nothing opens, and it trades again once the key works", async () => {
  const w = world({ config: { maxHoldHours: 24 } }); w.x.dead = true; w.x.keyInfo = EXPIRED; await tick(w, 30);
  assert.equal(w.entries().length, 0); assert.deepEqual(w.told.map((t) => t.chat_id), ["owner"]); assert.match(w.told[0].text, /can.t trade/); assert.match(story(w), /trading key/); plain(w);
  w.x.dead = false; w.x.keyInfo = {}; w.signal({ timestamp: T0 + w.minute * MIN, sourceT: T0 + w.minute * MIN }); await tick(w); assert.equal(w.entries().length, 1); assert.equal(w.state().account_trouble, undefined);
});
test("Orderly won't answer about the position while the key is fine: said after ten minutes, not blamed on the key", async () => {
  let down = false; const w = world({ rule: (k) => (down && k === "position" ? LIMITED : undefined) }); await tick(w, 3); down = true; w.told.length = 0;
  await tick(w, 8); assert.equal(w.told.length, 0); await tick(w, 10); assert.equal(w.told.length, 2); assert.match(w.told[0].text, /hasn.t answered/); assert.doesNotMatch(w.told[0].text, /key/); plain(w);
  down = false; await tick(w); assert.equal(said(w, /answers again/), 1); assert.equal(w.state().account_trouble, undefined);
});
test("a key that was just replaced, or one bad minute of Orderly's key record, raises no alarm", async () => {
  const w = world(); await tick(w, 3); w.told.length = 0; w.x.dead = true; w.x.keyInfo = null; await tick(w, 2); w.x.dead = false; w.x.keyInfo = {}; await tick(w, 3); assert.equal(w.told.length, 0); assert.equal(w.state().account_trouble, undefined);
  let n = 0; const v = world({ rule: (k) => (k === "keyinfo" && n++ % 2 ? LIMITED : undefined) }); await tick(v, 3); v.told.length = 0; v.x.dead = true; v.x.keyInfo = null; await tick(v, 40); assert.equal(v.told.length, 2, "its record unread every other minute: still said once");
  const p = world({}); p.x.dead = true; p.x.keyInfo = null; await tick(p, 5); assert.ok(p.state().account_trouble); p.kv.set(`agent:config:${ADDR}`, JSON.stringify({ ...CONFIG, mode: "PAPER" })); p.cron = "*/2 * * * *"; await tick(p, 2); assert.equal(p.state().account_trouble, undefined, "on paper there is no key to worry about");
});
test("one agent's dead key doesn't cost the next agent its minute", async () => {
  const w = world(), B = "0x00000000000000000000000000000000000000bb"; w.kv.set("agent:users", JSON.stringify([ADDR, B])); await tick(w, 3); w.x.dead = true; w.x.keyInfo = null;
  w.kv.set(`agent:config:${B}`, JSON.stringify({ ...CONFIG, mode: "PAPER" })); w.kv.set(`agent:state:${B}`, JSON.stringify({ active: true, last_reset: T0, current_position: { symbol: ETH, direction: "LONG", paper: true, qty: 1, entry_price: 2000, opened_at: T0, tpPercent: 6, slPercent: 4 } }));
  w.x.mark = 1900; await tick(w, 1); w.cron = "*/2 * * * *"; await tick(w, 1); assert.equal(JSON.parse(w.kv.get(`agent:state:${B}`)).current_position, null); assert.ok(w.state().current_position);
});

test("margin runs down with a trade open: told when Orderly would liquidate before the stop, or when none is free; the exits don't change", async () => {
  const w = world(); w.x.liq = 1200; await tick(w, 3); w.told.length = 0; await tick(w, 10); assert.equal(w.told.length, 0);
  w.x.liq = 1950; await tick(w, 20); assert.deepEqual(w.told.map((t) => t.chat_id), ["owner", "ops"]); assert.match(w.told[0].text, /liquidate/); assert.match(w.told[0].text, /\$1,?950/); assert.match(story(w), /liquidate/); plain(w);
  w.x.liq = 1200; await tick(w); assert.doesNotMatch(story(w), /liquidate/); w.x.liq = 1950; await tick(w, 2); assert.equal(w.told.length, 2, "not again the same hour");
  w.x.liq = 1200; w.x.free = -3; await tick(w, 12); assert.equal(said(w, /no free margin/), 1); assert.match(story(w), /free margin/); await tick(w, 60); assert.equal(said(w, /no free margin/), 1);
  assert.equal(w.x.algos.length, 1); w.x.mark = 1900; await tick(w); assert.equal(w.x.pos, 0); assert.equal(w.ledger.length, 1);
  const s = world({ signal: { direction: "SHORT" } }); s.x.liq = 2060; await tick(s, 3); assert.equal(said(s, /liquidate SHORT ETH/), 2); const none = world(); for (const liq of [0, -5, "x"]) { none.x.liq = liq; await tick(none, 3); } assert.equal(said(none, /liquidate/), 0);
});
test("Orderly refuses a safety order for want of margin: not re-sent every minute, and the final stop still closes the trade", async () => {
  const dca = { maxSafetyOrders: 2, safetyOrderStepPct: 2, safetyOrderStepScale: 1, safetyOrderVolumeScale: 1 }; let poor = false, asked = 0;
  const w = world({ config: { dcaEnabled: true, dca }, rule: (k) => (poor && k === "entry" ? (asked++, [400, { success: false, code: -1101, message: "Insufficient margin after the operation." }]) : undefined) }); await tick(w, 3); poor = true;
  w.x.mark = 1955; await tick(w, 20); assert.ok(asked >= 1 && asked <= 3, `asked ${asked} times in 20 minutes`); assert.ok(w.x.pos > 0); assert.match(JSON.stringify(skipLogView(w.state().skip_log)), /safety order on ETH: Orderly refused the order/);
  w.x.mark = 1880; await tick(w, 2); assert.equal(w.x.pos, 0); assert.equal(w.ledger[0].reason, "SL"); assert.equal(w.state().current_position, null);
});

// ── 1n. Orderly slow, full or away (borst 2026-12-27): no order goes out twice, exits come first, nothing is hammered, nothing is stuck in silence ──
const DCA2 = { dcaEnabled: true, dca: { maxSafetyOrders: 2, safetyOrderStepPct: 2, safetyOrderStepScale: 1, safetyOrderVolumeScale: 1 } };
const GONE = (lag, posLag = true) => ({ lost: true, lag, posLag }), nowSignal = (w, o = {}) => w.signal({ timestamp: T0 + w.minute * MIN, sourceT: T0 + w.minute * MIN, ...o });
const settled = (w, why) => { assert.equal(w.x.pos, 0, why); assert.equal(w.state().current_position, null, why); near(w.ledger.reduce((n, r) => n + r.qty, 0), w.entries().reduce((n, o) => n + o.total_executed_quantity, 0), why); near(w.state().daily_pnl || 0, sumPnl(w), why); };

test("a target or a half-off sale whose reply is lost is sold once, however long Orderly takes to show it", async () => {
  for (const how of ["target", "half"]) for (const posLag of [true, false]) for (const back of [true, false]) {
    let lost = false; const why = `${how} ${posLag} ${back}`;
    const w = world({ config: how === "target" ? HALVES : LONG_HAUL, rule: (k) => (lost && k === "close" ? ((lost = false), GONE(2, posLag)) : undefined) }); await tick(w, 4);
    lost = true; if (how === "target") w.x.mark = 2080; else await run(w, () => tapOn(w, "half")); await tick(w); assert.equal(w.x.pos, 0.5, why);
    if (back) w.x.mark = 2010; await tick(w, 8);
    assert.equal(w.closes().length, 1, `${why}: sold again`); assert.equal(w.x.pos, 0.5, why); assert.equal(w.state().current_position.remaining_qty, 0.5, why); assert.equal(said(w, /not by the agent/), 0, why);
    w.x.mark = 1900; await tick(w, 2); settled(w, why); assert.equal(w.ledger.filter((r) => r.reason === (how === "half" ? "HALF" : "TP_PARTIAL")).length, 1, why); plain(w);
  }
});
test("a sale that never reached Orderly is sent again once that is sure, and once only", async () => {
  let n = 0; const w = world({ config: HALVES, rule: (k) => (k === "close" && !n++ ? TIMEOUT : undefined) }); await tick(w, 4); w.x.mark = 2080; await tick(w, 2); assert.equal(w.x.pos, 1, "not sure yet");
  await tick(w, 4); assert.equal(w.x.pos, 0.5); assert.equal(w.closes().length, 1); assert.equal(w.state().current_position.order_pending, undefined);
});
test("Orderly's own \"try again\" and \"duplicate\" answers are looked up, not taken for a no: one entry", async () => {
  for (const code of [-1011, -1012, -1007]) {
    let n = 0; const w = world({ rule: (k) => (k === "entry" && !n++ ? { ...GONE(3), reply: [400, { success: false, code, message: "internal network error" }] } : undefined) });
    for (let i = 0; i < 6; i++) { nowSignal(w, { sourceT: T0 - 5 * MIN }); await tick(w); }
    assert.equal(w.entries().length, 1, `${code}: ${w.entries().length} entries`); assert.equal(w.x.pos, 1); assert.equal(w.state().current_position.qty, 1); assert.ok(w.state().current_position.tpPercent === 6);
  }
});
test("an order buried under its owner's own orders is still found by its id: a trade that opened and closed unseen is counted", async () => {
  let n = 0; const w = world({ rule: (k) => (k === "entry" && !n++ ? { lost: true } : k === "orders" && n === 1 ? LIMITED : undefined) }); await tick(w); n = 2; assert.equal(w.x.pos, 1);
  for (let i = 0; i < 120; i++) w.x.orders.unshift({ order_id: 5000 + i, client_order_id: null, status: "FILLED", symbol: ETH, quantity: 1, total_executed_quantity: 1 });
  w.x.outside(1880); await tick(w, 5); assert.equal(w.entries().length, 1); assert.equal(w.ledger.length, 1); near(w.state().daily_pnl, -121); assert.equal(w.state().trades_today, 1);
});
test("an entry whose position shows before its order does: protected at once, and what its owner closed in that gap is counted", async () => {
  for (const hand of [false, true]) {
    let n = 0; const w = world({ rule: (k) => (k === "entry" && !n++ ? GONE(5, false) : undefined) }); await tick(w); assert.equal(w.x.pos, 1); if (hand) w.x.outside(1990, 0.5); await tick(w); assert.equal(w.x.algos.length, 1, "a stop rests before its order shows");
    await tick(w, 8); const p = w.state().current_position; assert.equal(p.remaining_qty, hand ? 0.5 : 1); assert.equal(p.order_id, w.entries()[0].order_id); assert.equal(p.entry_open, undefined); assert.equal(said(w, /won.t cancel/), 0);
    w.x.mark = 1900; await tick(w, 2); settled(w, String(hand)); assert.equal(w.entries().length, 1);
  }
});
test("a close whose reply is lost and shows up late: one full close on the record, as the agent's own", async () => {
  for (const posLag of [true, false]) {
    let n = 0; const w = world({ rule: (k) => (k === "close" && !n++ ? GONE(3, posLag) : undefined) }); w.x.strict = true; await tick(w, 4); w.x.mark = 1900; await tick(w, 8);
    settled(w, String(posLag)); assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty]), [["SL", 1]], `position trailing: ${posLag}`); assert.equal(said(w, /not by the agent/), 0);
  }
});
test("a safety order with no clear answer never holds up the ladder's final stop, and what it bought is closed too", async () => {
  for (const landed of [false, true]) {
    let n = 0; const w = world({ config: DCA2, rule: (k) => (k === "entry" && n++ === 1 ? (landed ? GONE(30) : TIMEOUT) : undefined) }); await tick(w, 4); const base = w.x.pos;
    w.x.mark = 1955; await tick(w); if (landed) assert.ok(w.x.pos > base); w.x.lagPos = null; w.x.mark = 1870; await tick(w, 3);
    assert.equal(w.x.pos, 0, `landed ${landed}`); assert.equal(w.state().current_position, null); assert.ok(w.ledger.some((r) => r.reason === "SL"));
  }
});

test("a safety order that may have landed is on the record that same minute, even when the skip line isn't due again", async () => {
  let n = 0; const w = world({ config: DCA2, rule: (k) => (k === "entry" && n++ === 1 ? GONE(3) : undefined) }); await tick(w, 4);
  w.kv.set(`agent:state:${ADDR}`, JSON.stringify({ ...w.state(), last_skip: { by: `order_unsure:${ETH}`, at: T0 + w.minute * MIN } })); w.x.mark = 1955; await tick(w);
  assert.equal(w.state().current_position.order_pending?.add, true); await tick(w, 5); assert.equal(w.entries().length, 2); assert.equal(w.state().current_position.remaining_qty, w.x.pos); assert.equal(w.state().current_position.order_pending, undefined);
});

const FULL = (after) => [429, { success: false, code: -1003, message: "Rate limit exceeded." }, after ? { "retry-after": String(after) } : {}];
test("one 429 is waited out as long as Orderly asks, with jitter, and the minute isn't lost", async () => {
  let n = 0; const w = world({ rule: (k) => (k === "position" && n++ === 0 ? FULL(2) : undefined) }); await tick(w); assert.equal(w.entries().length, 1, "the entry still went in"); assert.ok(w.waits.some((ms) => ms >= 2000 && ms <= 3000), `waited ${w.waits.filter((m) => m > 500)}`);
  n = 1; await tick(w, 2); n = 0; w.x.mark = 1900; await tick(w); assert.equal(w.x.pos, 0); assert.equal(w.state().account_trouble, undefined);
});
test("Orderly keeps saying 429: a few tries a minute, no new trade, and the exit is still sent", async () => {
  let full = false; const w = world({ rule: (k) => (full && k !== "close" && k !== "public" ? FULL() : undefined) }); full = true; let was = w.x.signed; await tick(w, 10);
  assert.equal(w.entries().length, 0); assert.ok(w.x.signed - was <= 40, `${w.x.signed - was} signed requests in 10 minutes`); assert.match(JSON.stringify(skipLogView(w.state().skip_log)) + story(w), /limiting|busy/);
  full = false; nowSignal(w); await tick(w, 3); assert.equal(w.x.pos, 1); full = true; w.x.mark = 1900; await tick(w, 2); assert.equal(w.x.pos, 0, "an exit goes out while everything else is refused");
});
test("an edge page's 429 on the order is a no, not a maybe: nothing pending, tried again next minute", async () => {
  let n = 0; const w = world({ rule: (k) => (k === "entry" && n++ < 1 ? [429, "<html>1015</html>"] : undefined) }); await tick(w); assert.equal(w.kv.has(`agent:entry:${ADDR}`), false); await tick(w); assert.equal(w.entries().length, 1); assert.equal(w.x.pos, 1);
});
test("an outage: a handful of requests a minute, not a storm; the exit goes out the minute Orderly is back", async () => {
  const w = world(); await tick(w, 4); w.told.length = 0; w.x.mark = 1900; w.x.down = true; await tick(w); const was = w.x.signed, all = w.x.reads.length; await tick(w, 30);
  assert.ok(w.x.signed - was <= 30 * 6, `${((w.x.signed - was) / 30).toFixed(1)} signed requests a minute`); assert.ok(w.x.reads.length - all <= 30 * 9, `${((w.x.reads.length - all) / 30).toFixed(1)} requests a minute`); assert.equal(w.ledger.length, 0);
  assert.match(story(w), /hasn.t answered|isn.t answering/); plain(w); w.x.down = false; await tick(w); assert.equal(w.x.pos, 0); await tick(w); settled(w, "back"); assert.equal(w.closes().length, 1); assert.doesNotMatch(story(w), /answer/);
});
test("an outage while flat: asked less and less often, nothing opens, and it trades again within minutes of the return", async () => {
  const w = world(); w.x.down = true; await tick(w, 5); const was = w.x.signed; await tick(w, 60); assert.ok(w.x.signed - was <= 20, `${w.x.signed - was} signed requests in an hour`); assert.equal(w.x.sent.length, 0); assert.match(story(w), /answer/); plain(w);
  w.x.down = false; for (let i = 0; i < 7 && !w.entries().length; i++) { nowSignal(w); await tick(w); } assert.equal(w.entries().length, 1); assert.equal(w.state().account_trouble, undefined); await tick(w, 2); assert.equal([...w.kv.keys()].some((k) => k.includes("orderly")), false, "nothing left behind");
});
test("only its status page can't be read: the agents find out for themselves that Orderly is back", async () => {
  const w = world(); w.x.down = true; await tick(w, 5); w.x.down = false; w.x.page = false; for (let i = 0; i < 7 && !w.entries().length; i++) { nowSignal(w); await tick(w); } assert.equal(w.entries().length, 1);
});
test("maintenance is called maintenance: owner and ops, once, and once more when it is over", async () => {
  const w = world(); await tick(w, 4); w.told.length = 0; w.x.down = w.x.maint = true; await tick(w, 40); const own = w.told.filter((t) => t.chat_id === "owner");
  assert.equal(own.length, 1, own.map((t) => t.text).join("\n")); assert.match(own[0].text, /maintenance/); assert.match(own[0].text, /\$1,880/); assert.match(story(w), /maintenance/); assert.equal(w.told.filter((t) => t.chat_id === "ops").length, 1); plain(w);
  w.x.down = w.x.maint = false; await tick(w, 3); assert.equal(w.told.filter((t) => t.chat_id === "owner" && /answers again/.test(t.text)).length, 1); w.x.mark = 1900; await tick(w); settled(w, "after");
});
test("an entry nobody can say landed or not: shown, said after five minutes, once an hour; then picked up or let go, and said", async () => {
  for (const landed of [true, false]) {
    let dark = false, n = 0; const w = world({ rule: (k) => (k === "entry" && !n++ ? ((dark = true), landed ? { lost: true } : TIMEOUT) : dark && ["orders", "order", "position"].includes(k) ? LIMITED : undefined) }); await tick(w, 4); assert.equal(said(w, /what became of/), 0); assert.match(story(w), /what became of/);
    await tick(w, 20); assert.deepEqual(w.told.filter((t) => /what became of/.test(t.text)).map((t) => t.chat_id), ["owner", "ops"]); assert.match(w.told.find((t) => /what became of/.test(t.text)).text, /LONG ETH/); plain(w); await tick(w, 50); assert.equal(said(w, /what became of/), 4, "again after an hour");
    dark = false; await tick(w, 2); assert.equal(w.entries().length, landed ? 1 : 0); assert.equal(!!w.state().current_position, landed); if (landed) assert.equal(w.x.algos.length, 1); else assert.equal(said(w, /never reached Orderly/), 2, "owner and ops, who both heard it was stuck"); assert.equal(w.state().stuck, undefined); assert.doesNotMatch(story(w), /what became of/);
  }
});
test("an exit Orderly won't take: the Agent tab says so with the reason, the alerts thin out, and it clears when the close goes through", async () => {
  let no = true; const w = world({ rule: (k) => (no && k === "close" ? [400, { success: false, code: -1101, message: "The account is being liquidated." }] : undefined) }); await tick(w, 4); w.x.mark = 1900; await tick(w, 3); w.x.mark = 1990;
  assert.match(story(w), /Closing LONG ETH/i); assert.match(story(w), /being liquidated/); await tick(w, 180); const n = said(w, /Still trying to close LONG ETH/) / 2; assert.ok(n >= 4 && n <= 7, `said ${n} times in 3 hours`); assert.match(w.told.at(-1).text, /being liquidated/); plain(w);
  no = false; await tick(w); settled(w, "taken"); assert.doesNotMatch(story(w), /Closing/); assert.equal(w.closes().length, 1);
});
test("the unfilled rest of an entry won't cancel: said after five minutes", async () => {
  const w = world({ rule: (k) => (k === "entry" ? { fill: 0.4, working: true } : undefined) }), handle = w.x.handle; w.x.handle = (m, p, q, b) => (m === "DELETE" && p === "/v1/order" ? LIMITED : handle(m, p, q, b));
  await tick(w, 3); assert.equal(w.state().current_position.qty, 0.4); assert.equal(said(w, /won.t cancel/), 0); await tick(w, 10); assert.equal(said(w, /won.t cancel/), 2); assert.match(story(w), /won.t cancel/); plain(w); w.x.handle = handle; await tick(w, 2); assert.equal(w.state().current_position.entry_open, undefined); assert.doesNotMatch(story(w), /won.t cancel/);
});
const both = (w) => run(w, async () => { mock.timers.setTime(T0 + w.minute * MIN); await Promise.all([once(w), once(w)]); w.minute++; });
test("a slow minute still closing when the next one starts: one of them works on the trade, and it is closed and counted once", async () => {
  for (const kill of [false, true]) for (const fill of [0.3, 0.6]) {
    let n = 0; const why = `${kill ? "KILL" : "stop"} ${fill}`, w = world({ rule: (k) => (k === "close" && n++ < 2 ? { fill } : undefined) }); await tick(w, 4); w.told.length = 0;
    if (kill) w.kv.set(`agent:kill:${ADDR}`, "1"); else w.x.mark = 1900;
    await both(w); await tick(w, 2); settled(w, why); assert.equal(said(w, /CLOSE LONG ETH/), 1, why); assert.equal(w.ledger.length, 1, `${why}: ${JSON.stringify(w.ledger.map((r) => [r.reason, r.qty]))}`); assert.equal(w.state().loss_streak ?? (kill ? 1 : 0), 1, why);
  }
  const down = world({ rule: () => undefined }); await tick(down, 4); down.env.NEXUS_LOCK = undefined; down.x.mark = 1900; await tick(down); assert.equal(down.x.pos, 0, "a lock nobody can reach never holds an exit back");
});
test("paper agents and house runs are asked nothing new while Orderly is away: same reads, same record", async () => {
  const seen = []; const w = world({ config: { mode: "PAPER" }, kvRule: (op, k) => void seen.push(`${op} ${k}`) }); w.cron = "*/2 * * * *"; await tick(w, 2); w.x.down = true; await tick(w, 5);
  assert.equal(w.x.signed, 0); assert.ok(!seen.some((k) => /orderly/.test(k))); assert.ok(!w.x.reads.includes("/v1/public/system_info")); assert.equal(w.state().account_trouble, undefined); assert.equal(w.state().stuck, undefined);
});

// ── 1o. KILL goes first (borst 2026-12-27): a run in the middle of something else stops for it, and closes in the same minute ────────
const pressNow = (w) => handleAgentKill({ kv: w.KV, env: w.env, address: ADDR }), press = (w) => run(w, () => pressNow(w)); // pressNow = in the middle of a run
/** Cloudflare KV keeps a "nothing there" for up to a minute: a KILL written since is invisible to the run that asked before, and to the next one. */
const staleKill = () => { let seen = null; return (op, k, w) => { if (op !== "get" || !k.startsWith("agent:kill:")) return undefined; if (seen === null || w.minute > seen + 1) { if (w.kv.has(k)) return w.kv.get(k); seen = w.minute; } return null; }; };
/** The fault that presses KILL the first time `kind` is asked for after `w.arm`, then answers `then`. */
const pressAt = (kind, then) => (k, b, x) => { const w = x.w; if (k !== kind || !w.arm) return undefined; if (!w.pressed) { w.pressed = pressNow(w); w.waits = []; w.sentAt = x.signed; } return typeof then === "function" ? then(w) : then; };
const killWorld = (o) => { const w = world({ kvRule: staleKill(), ...o }); w.x.w = w; return w; };
const killed = (w, why) => { isOff(w); settled(w, why); assert.equal(w.kv.has(`agent:kill:${ADDR}`), false, why); assert.equal(w.x.algos.length, 0, why); };
const total = (w) => { const all = w.waits ?? []; return all.filter((ms) => ms !== 10_000).reduce((n, ms) => n + ms, 0); }; // 10 s = the limit on a public read, not a wait

test("KILL while a run waits out a full key: that run drops what it was doing and closes, in the same minute, without the wait", async () => {
  const w = killWorld({ rule: pressAt("position", LIMITED) }); await tick(w); w.arm = true; await tick(w); await w.pressed;
  killed(w); assert.deepEqual(w.ledger.map((r) => [r.reason, r.qty]), [["KILLED", 1]]);
  assert.equal(w.closes().length, 1); assert.ok(total(w) < 2_500, `waited ${total(w)} ms`);
});
test("KILL while a stop is being put on: the position is closed as KILLED, not as a stop that failed", async () => {
  const w = killWorld({ rule: pressAt("stop", LIMITED) }); w.arm = true; await tick(w); await w.pressed;
  killed(w); assert.deepEqual(w.ledger.map((r) => r.reason), ["KILLED"]); assert.equal(w.x.stopPosts, 1, "no second try at a stop for a trade that is closing");
  assert.equal(w.state().forced_closes, undefined); assert.ok(!w.told.some((t) => /no stop could be set|OPEN WITH NO STOP/.test(t.text)));
});
test("KILL before an order that opens or adds: it is never sent", async () => {
  const entry = killWorld({ rule: pressAt("book") }); entry.arm = true; await tick(entry); await entry.pressed;
  isOff(entry); assert.equal(entry.x.sent.length, 0); assert.deepEqual(entry.x.leverage, []);
  const dca = { maxSafetyOrders: 3, safetyOrderStepPct: 2, safetyOrderStepScale: 1.5, safetyOrderVolumeScale: 1.5 };
  const add = killWorld({ config: { dcaEnabled: true, dca }, rule: pressAt("book") }); await tick(add); add.x.mark = 1955; add.arm = true; await tick(add); await add.pressed;
  killed(add); assert.equal(add.entries().length, 1); assert.deepEqual(add.ledger.map((r) => r.reason), ["KILLED"]);
  const slice = killWorld({ config: { takeProfits: [{ pct: 3, sizePct: 50 }, { pct: 9, sizePct: 50 }] }, rule: pressAt("position") }); await tick(slice); slice.x.mark = 2080; slice.arm = true; await tick(slice); await slice.pressed;
  killed(slice); assert.deepEqual(slice.ledger.map((r) => [r.reason, r.qty]), [["KILLED", 1]], "the whole of it at once, not half and then the rest");
});
test("KILL the instant an entry goes out: found, closed and off in that same minute, reply lost or not", async () => {
  for (const then of [undefined, { lost: true }]) {
    const w = killWorld({ rule: pressAt("entry", then) }); w.arm = true; await tick(w); await w.pressed; killed(w, JSON.stringify(then)); assert.equal(w.entries().length, 1);
  }
});
test("KILL with another run holding the trade: it waits for it, takes over the moment it lets go, and nothing closes twice", async () => {
  const w = killWorld({}); await tick(w); w.kv.set(`agent:kill:${ADDR}`, "1"); const lease = await holdLease(w.env, LOCK_KEYS.agentLive(ADDR), 90_000); await press(w);
  await run(w, async () => { const st = globalThis.setTimeout; let n = 0; globalThis.setTimeout = (f, ms, ...a) => st(() => (++n === 6 ? lease.release().then(() => f(...a)) : f(...a)), ms); await once(w); }); w.minute++;
  killed(w); assert.equal(w.closes().length, 1);
  const flat = killWorld({ signal: { symbol: "PERP_BTC_USDC" } }); const l2 = await holdLease(flat.env, LOCK_KEYS.agentLive(ADDR), 90_000); await press(flat);
  await run(flat, async () => { const st = globalThis.setTimeout; let n = 0; globalThis.setTimeout = (f, ms, ...a) => st(() => (++n === 6 ? l2.release().then(() => f(...a)) : f(...a)), ms); await once(flat); });
  isOff(flat);
  const two = killWorld({ rule: pressAt("position", LIMITED) }); await tick(two); two.arm = true; await both(two); await two.pressed; killed(two); assert.equal(two.closes().length, 1); assert.equal(two.ledger.length, 1);
});
test("KILL pressed right after a run looked: the next run sees it, though KV still says there is none", async () => {
  const w = killWorld({}); await tick(w); await press(w); await tick(w); killed(w);
  const down = killWorld({ kvRule: () => undefined }); await tick(down); const ns = down.env.NEXUS_LOCK; down.env.NEXUS_LOCK = { idFromName: (k) => k, get: () => ({ fetch: async () => { throw new Error("lock down"); } }) };
  await press(down); await tick(down); killed(down, "the lock is down: KV still carries it"); down.env.NEXUS_LOCK = ns;
});
test("KILL while a run is just looking, or while it fails: it is still carried out before that run ends", async () => {
  const calm = killWorld({ rule: pressAt("public") }); await tick(calm); calm.arm = true; await tick(calm); await calm.pressed; killed(calm);
  let broke = false; const stale = staleKill(), w = killWorld({ rule: pressAt("public"), kvRule: (op, k, me) => (op === "put" && k === `agent:state:${ADDR}` && me.pressed && !broke ? (broke = true, new Error("KV 500")) : stale(op, k, me)) });
  await tick(w); w.arm = true; await tick(w); await w.pressed; assert.ok(broke); killed(w);
});
test("KILL with a safety order nobody has settled: it asks what is open before it closes, so none of it is left behind", async () => {
  const dca = { maxSafetyOrders: 3, safetyOrderStepPct: 2, safetyOrderStepScale: 1.5, safetyOrderVolumeScale: 1.5 }; let n = 0, full = 0;
  const w = killWorld({ config: { dcaEnabled: true, dca }, rule: (k) => (k === "entry" && ++n === 2 ? { lost: true, lag: 9 } : k === "position" && full-- > 0 ? LIMITED : undefined) });
  await tick(w); const one = w.x.pos; w.x.mark = 1955; await tick(w); assert.ok(w.x.pos > one && w.state().current_position.order_pending?.add);
  await press(w); full = 1; await tick(w); killed(w);
});
test("a KILL that is over never comes back: the agent switched on again keeps running, even if its mark couldn't be cleared", async () => {
  const w = killWorld({ kvRule: () => undefined, signal: { symbol: "PERP_BTC_USDC" } }); await press(w); const key = w.kv.get(`agent:key:${ADDR}`), ns = w.env.NEXUS_LOCK;
  w.env.NEXUS_LOCK = { idFromName: (k) => k, get: (k) => { const s = ns.get(k); return { fetch: (u, i) => (/unmark/.test(u) ? Promise.reject(new Error("no answer")) : s.fetch(u, i)) }; } };
  await tick(w); isOff(w); w.kv.set(`agent:key:${ADDR}`, key); w.minute++;
  await switchOn({ kv: w.KV, address: ADDR, now: T0 + w.minute * MIN }); nowSignal(w, { symbol: ETH }); w.minute++; await tick(w, 3);
  assert.equal(w.state().active, true); assert.equal(w.x.pos, 1); assert.equal(w.kv.has(`agent:key:${ADDR}`), true);
});
test("the KILL close itself: no wait for a read it can do without, short waits first, and as long as Orderly asks for", async () => {
  let full = false; const w = killWorld({ kvRule: () => undefined, rule: (k) => (full && k === "position" ? LIMITED : undefined) }); await tick(w); full = true; await press(w); w.waits = []; await tick(w);
  assert.equal(w.x.pos, 0); assert.ok(total(w) < 5_000, `the close went first (${total(w)} ms)`);
  let n = 0; const asks = killWorld({ kvRule: () => undefined, rule: (k) => (k === "close" && ++n <= 2 ? FULL(8) : undefined) }); await tick(asks); await press(asks); asks.waits = []; await tick(asks);
  killed(asks, "8 s twice is still this minute"); assert.equal(asks.waits.filter((ms) => ms >= 8_000 && ms !== 10_000).length, 2);
  let m = 0; const many = killWorld({ kvRule: () => undefined, rule: (k) => (k === "close" && ++m <= 5 ? LIMITED : undefined) }); await tick(many); await press(many); await tick(many); killed(many, "five refusals in a row"); assert.equal(many.closes().length, 1);
});
test("KILL closes before it does anything else: a trade the database hasn't taken waits", async () => {
  const w = killWorld({ kvRule: () => undefined }); await tick(w); const s = w.state(); s.unsaved_trades = [{ row: { user_address: ADDR, symbol: ETH, reason: "SL", qty: 1, pnl: -1, close_order_id: 7 }, at: T0, tries: 1 }]; w.kv.set(`agent:state:${ADDR}`, JSON.stringify(s));
  let first = null; const take = w.db; w.db = (...a) => { first ??= w.x.pos; return take(...a); }; await press(w); await tick(w); assert.equal(first, 0, "flat before the first word to the database"); isOff(w);
});
test("a close Orderly refuses is critical in the status box from the first minute, KILL or not, and says why", async () => {
  const NO = [400, { success: false, code: -1005, message: "order rejected by risk control" }], box = (w) => { const s = w.state(), l = agentStory({ config: CONFIG, state: s, now: T0 + w.minute * MIN }).lines.find((x) => x.k === "trouble"); return [troubleSeverity(s), l?.text ?? null]; };
  for (const kill of [true, false]) {
    let no = true; const w = killWorld({ kvRule: () => undefined, rule: (k) => (k === "close" && no ? NO : undefined) }); await tick(w); if (kill) await press(w); else w.x.mark = 1900; await tick(w);
    const [sev, text] = box(w); assert.equal(sev, "critical", `kill ${kill}`); assert.match(text, /Orderly refused it \(order rejected by risk control\)/); assert.ok(w.state().current_position.close_progress.alerts >= 1);
    no = false; await tick(w); assert.equal(w.x.pos, 0); assert.deepEqual(box(w), ["watch", null]);
  }
  const lost = killWorld({ kvRule: () => undefined }); await tick(lost); lost.kv.delete(`agent:key:${ADDR}`); await press(lost); await tick(lost);
  assert.equal(lost.state().active, false); assert.equal(box(lost)[0], "critical"); assert.match(box(lost)[1], /couldn’t close LONG ETH.*Close it yourself/);
  const gone = killWorld({ kvRule: () => undefined, rule: (k) => (k === "entry" ? { lost: true, lag: 9 } : k === "position" ? TIMEOUT : undefined) }); gone.x.w = gone;
  let hide = false; const unsure = killWorld({ kvRule: () => undefined, rule: (k) => (k === "entry" ? (hide = true, { lost: true, lag: 9 }) : undefined) }); await tick(unsure); await press(unsure); await tick(unsure); assert.ok(hide);
  if (unsure.state().stuck) assert.equal(box(unsure)[0], "critical", "an order nobody can account for, under KILL");
});
test("KILL leaves no exit behind: one it couldn't see at first is looked for again before the key goes", async () => {
  let blind = 0; const w = killWorld({ kvRule: () => undefined, rule: (k, b, x) => (k === "algos" && x.pos === 0 && x.fills && blind++ < 1 ? TIMEOUT : undefined) }); w.x.keep = true; await tick(w);
  w.x.algos.push({ algo_order_id: 900, symbol: ETH, algo_type: "TP_SL", margin_mode: "CROSS", root_algo_status: "NEW", child_orders: [{ type: "MARKET", reduce_only: true }] }); await press(w); await tick(w);
  killed(w); assert.ok(blind >= 2);
  const never = killWorld({ kvRule: () => undefined, rule: (k, b, x) => (k === "algos" && x.pos === 0 && x.fills ? TIMEOUT : undefined) }); await tick(never); await press(never); await tick(never);
  isOff(never); assert.ok(never.told.some((t) => /may still rest on ETH/.test(t.text)), "couldn't look = said");
});
test("paper agents and house runs never ask the lock about a KILL, and a paper KILL works as before", async () => {
  const w = killWorld({ kvRule: () => undefined, config: { mode: "PAPER" } }); w.cron = "*/2 * * * *"; const asked = [], ns = w.env.NEXUS_LOCK; w.env.NEXUS_LOCK = { idFromName: (k) => k, get: (k) => { const s = ns.get(k); return { fetch: (u, i) => { asked.push(`${k} ${u}`); return s.fetch(u, i); } }; } };
  await tick(w, 2); assert.ok(!asked.some((a) => /agentlive/.test(a))); w.kv.set(`agent:kill:${ADDR}`, "1"); await tick(w); assert.equal(w.state().active, false); assert.equal(w.state().paper_trades[0].reason, "KILLED"); assert.equal(w.x.signed, 0);
});

test("KILL at any moment of 300 seeded runs of mixed faults, two at once now and then: flat, off, the key gone last, every fill counted once", async (t) => {
  const rng = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const jitter = Math.random; t.after(() => { Math.random = jitter; });
  const dca = { maxSafetyOrders: 3, safetyOrderStepPct: 2, safetyOrderStepScale: 1.5, safetyOrderVolumeScale: 1.5 }; let mid = 0, fast = 0;
  for (let seed = 1; seed <= 300; seed++) {
    Math.random = rng(-seed); const r = rng(seed * 7), p = 0.05 + r() * 0.3, when = Math.floor(r() * 45); let calm = false, n = 0, at = null;
    const w = killWorld({ ...(seed % 2 ? {} : { kvRule: () => undefined }), config: seed % 5 === 0 ? { dcaEnabled: true, dca } : seed % 5 === 1 ? { takeProfits: [{ pct: 1, sizePct: 50 }, { pct: 9, sizePct: 50 }] } : {},
      rule: (k) => {
        if (++n === when && !calm) { w.pressed = pressNow(w); at = w.minute; if (w.x.pos !== 0) mid++; }
        if (calm || r() >= p) return undefined;
        const f = r(), late = seed > 200;
        if (k === "entry" || k === "close") return late && f < 0.4 ? { lost: true, lag: 1 + Math.floor(r() * 2), posLag: r() < 0.5 } : f < 0.55 ? LIMITED : f < 0.7 ? TIMEOUT : f < 0.85 ? { lost: true } : { fill: r8(Math.ceil(r() * 900) / 1000) };
        return f < 0.6 ? LIMITED : f < 0.8 ? TIMEOUT : k === "stop" ? { lost: true } : [503, "<html>unavailable</html>"];
      } });
    w.x.strict = seed % 3 === 0; w.x.keep = seed % 4 === 0;
    for (let i = 0; i < 4 && w.state().active; i++) { await (r() < 0.3 ? both(w) : tick(w)); w.x.mark = r8(2000 * (1 + (r() - 0.5) * 0.06)); }
    if (at === null) { await press(w); at = w.minute; } else await w.pressed;
    if (w.x.pos === 0 && !w.state().active && at === w.minute - 1) fast++;
    calm = true; await tick(w, seed > 200 ? 10 : 5);
    assert.equal(w.x.pos, 0, `seed ${seed}: still open`); isOff(w); assert.equal(w.kv.has(`agent:kill:${ADDR}`), false, `seed ${seed}`); assert.equal(w.x.algos.length, 0, `seed ${seed}: an exit left behind`);
    const filled = r8(w.entries().reduce((m, o) => m + o.total_executed_quantity, 0)), booked = r8(w.ledger.reduce((m, x) => m + x.qty, 0));
    if (!(w.state().live_incidents || []).some((x) => x.kind === "close_unread")) assert.equal(booked, filled, `seed ${seed}: booked ${booked} of ${filled}`);
  }
  assert.ok(mid > 40 && fast > 20, `it was pressed in the thick of it (${mid} with a trade open, ${fast} over in the same minute)`);
});

// ── All of it at once ───────────────────────────────────────────────────────────────────────────────────────
test("450 seeded runs of mixed faults, some closed by hand, the last 150 with orders that show late and answers that aren't clear: one order a signal, never flipped, all of it settles, every close counted once", async (t) => {
  const rng = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let flattened = 0, recovered = 0, byHand = 0, checked = 0;
  const jitter = Math.random; t.after(() => { Math.random = jitter; });
  for (let seed = 1; seed <= 450; seed++) {
    Math.random = rng(-seed); const r = rng(seed); let calm = false, part = false;
    const p = 0.05 + r() * 0.35, noStops = seed % 4 === 0; // every fourth run: Orderly takes no stop at all
    const w = world({
      signal: { direction: r() < 0.5 ? "LONG" : "SHORT" },
      kvRule: (op, k) => (!calm && op === "put" && /agent:(state|entry):/.test(k) && r() < p / 4 ? new Error("KV 500") : undefined),
      rule: (k) => {
        if (seed <= 250 && ["public", "book", "account", "leverage"].includes(k)) return undefined; // the last 50 runs lose the market reads too
        if (!calm && noStops && k === "stop") return REFUSED;
        if (calm || r() >= p) return undefined;
        const f = r(), late = seed > 300;
        if (late && (k === "entry" || k === "close") && r() < 0.6) {
          const lag = Math.ceil(r() * 3), posLag = r() < 0.5;
          return f < 0.5 ? { lost: true, lag, posLag } : f < 0.8 ? { lag, posLag, reply: [400, { success: false, code: [-1007, -1011, -1012][Math.floor(r() * 3)], message: "try again" }] } : [503, "<html>unavailable</html>"];
        }
        if (k === "entry" || k === "close") return f < 0.25 ? LIMITED : f < 0.45 ? TIMEOUT : f < 0.7 ? { lost: true, ...(r() < 0.5 ? { fill: r8(Math.ceil(r() * 900) / 1000) } : {}) } : { fill: r8(Math.ceil(r() * 900) / 1000), working: r() < 0.3 };
        if (k === "stop") return f < 0.5 ? LIMITED : f < 0.75 ? TIMEOUT : { lost: true };
        return f < 0.5 ? LIMITED : TIMEOUT;
      },
    });
    w.x.strict = seed % 3 === 0; w.x.keep = seed % 5 === 0;
    const long = JSON.parse(w.kv.get(`agent:signal:${ADDR}`)).direction === "LONG";
    for (let i = 0; i < 6; i++) {
      await (i % 3 === 1 ? run(w, async () => { mock.timers.setTime(T0 + w.minute * MIN); await Promise.all([once(w), once(w)]); w.minute++; }) : tick(w));
      const filled = w.entries().filter((o) => o.total_executed_quantity > 0);
      assert.ok(filled.length <= 1, `seed ${seed}: ${filled.length} entries filled`);
      assert.ok(long ? w.x.pos >= 0 : w.x.pos <= 0, `seed ${seed}: flipped to ${w.x.pos}`);
      const s = w.state(), held = s.current_position;
      const listed = w.entries().every((o) => !(o.showAt > w.minute)); // closed by hand before the entry order is even listed: its own test, above
      if (w.x.pos !== 0 && listed && i >= 2 && r() < 0.15) { w.x.outside(1900 + Math.round(r() * 200), r() < 0.3 ? r8(Math.ceil(Math.abs(w.x.pos) * 500) / 1000) : undefined); byHand++; part ||= w.x.pos !== 0; }
      if (w.x.pos !== 0) assert.ok(w.x.algos.length || held?.close_progress || w.kv.has(`agent:entry:${ADDR}`), `seed ${seed}: open, no stop, and nothing under way`);
    }
    calm = true; await tick(w, seed > 300 ? 14 : 4);
    if (w.state().current_position?.backstop?.recovered) recovered++;
    if (seed % 2 && w.x.pos !== 0) { w.x.mark = long ? 1900 : 2100; await tick(w, 3); }
    const s = w.state(), held = s.current_position ?? null;
    if (!held) { // over: the record and the day hold exactly what filled, whoever closed it
      const filled = r8(w.entries().reduce((n, o) => n + o.total_executed_quantity, 0)), booked = r8(w.ledger.reduce((n, x) => n + x.qty, 0));
      const guessed = (s.live_incidents || []).some((x) => x.kind === "close_unread");
      if (!guessed) { assert.equal(booked, filled, `seed ${seed}: booked ${booked} of ${filled}`); near(s.daily_pnl || 0, w.ledger.reduce((n, x) => n + x.pnl, 0), `seed ${seed}: day vs record`); checked += filled > 0; }
      else assert.ok((s.daily_pnl || 0) <= w.ledger.reduce((n, x) => n + x.pnl, 0) + 1e-6, `seed ${seed}: a guess is never a gain`);
    }
    if (!held || !part || (s.current_position.outside_qty > 0)) assert.equal(held ? held.remaining_qty : 0, Math.abs(w.x.pos), `seed ${seed}: the agent's size isn't Orderly's`);
    if (held) assert.equal(w.x.algos.length, 1, `seed ${seed}: settled without a stop`);
    if (s.live_incidents?.length) flattened++;
  }
  assert.ok(flattened > 30 && recovered > 5 && byHand > 60 && checked > 120, `the faults did bite (${flattened} closed for want of a stop, ${recovered} stops found again, ${byHand} by hand, ${checked} books checked)`);
});

test("a registered read places a live order with its stop attached", async () => {
  const config = { ...forkAgentConfig("oi_coil_break", defaultPicks("oi_coil_break")).config, mode: "AUTONOMOUS", symbols: [ETH], maxDailyLossUsdc: 100 };
  const w = world({ config }); w.x.candles = true; await tick(w, 3);
  assert.equal(w.entries().length, 1, JSON.stringify([w.state(), w.x.reads.slice(0, 30), w.told.map((t) => t.text)])); assert.equal(w.x.algos.length, 1); assert.equal(w.closes().length, 0);
});
