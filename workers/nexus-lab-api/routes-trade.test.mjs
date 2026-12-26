// POST /trade and /close-position (routes-trade.mjs + tradeRun.mjs) against a stand-in Orderly that can refuse, time out,
// part-fill and lose replies. The deployed handler, the real lock object, a real Ed25519 signature on every call; no
// network. Then every fault mixed at random over 600 seeded runs, retries included.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import bs58 from "bs58";
import { privateKeyToAccount } from "viem/accounts";
import { handleTrade, exitLevel, sizeFor } from "./routes-trade.mjs";
import { entryBody, workingExits, REPEAT_MS, NO_STOP } from "./tradeRun.mjs";
import { NO_STOP_LIMIT } from "./limitRun.mjs";
import { orderRequest } from "../../app/lib/simpleTicket.mjs";
import { NexusLock } from "./lock.mjs";
import { newKeyMaterial, addKeyMessage, keyRecord, V2_KEY } from "./v2Keys.mjs";
import { aesGcmEncrypt } from "./seedVault.mjs";
import { newTradingSession } from "../../app/lib/tradingSession.mjs";

const T0 = Date.UTC(2026, 11, 26, 12, 3), BTC = "PERP_BTC_USDC", WALLET = "0x00000000000000000000000000000000000000aa", SIG = "0x" + "ab".repeat(65);
const TIMEOUT = Symbol("never arrived"), LOST = Symbol("done, reply lost");
const r8 = (n) => parseFloat(n.toFixed(8));
const REFUSED = (message = "refused") => [400, { success: false, code: -1103, message }];
const HTML = [403, "<html>challenge</html>"], GATEWAY = [502, { success: false, message: "bad gateway" }];

/**
 * Orderly as the routes see it. `rule(kind, ctx, x)` returns a fault for one request, or nothing.
 * `shape`: how a filled BRACKET's stop is listed. "root" = its own TP_SL row; "nested" = inside the bracket; "bare" = as
 * "root", with none of our ids on the algo rows (Orderly's docs don't list the field).
 * `created`: where the create reply puts an algo order's id (`data.order_id` as documented, or `data.rows`).
 * `flags: false`: a waiting order's stop carries no is_activated, so only where it sits says it isn't on.
 * `armPartial`: is a part-filled limit's stop on while the rest still waits? Orderly doesn't say, so both are run.
 * A limit order past the mark fills at once; any other waits until `x.fillResting(qty)`.
 */
function orderly({ rule = () => {}, shape = "root", pos = 0, mode = "CROSS", algos = [], mark = 1000, created = "id", armPartial = false, flags = true } = {}) {
  const x = { pos, mode, orders: [], brackets: [], algos: [...algos], posts: [], leverage: [], cancels: [], calls: [], nextId: 100, mark, fee: 0 };
  const ok = (data) => [200, { success: true, data }];
  const fill = (o, want, f) => {
    const waits = o.order_type === "LIMIT" && (o.side === "BUY" ? o.order_price < x.mark : o.order_price > x.mark);
    const got = waits || f.kill ? 0 : f.fill === undefined ? want : Math.min(want, f.fill);
    if (got > 0) x.pos = r8(x.pos + (o.side === "BUY" ? got : -got));
    return got;
  };
  const WAITS = ["NEW", "PARTIAL_FILLED"];
  const statusOf = (o, want, got, f) => (got >= want ? "FILLED" : o.order_type === "LIMIT" && !f.kill ? (got > 0 ? "PARTIAL_FILLED" : "NEW") : "CANCELLED");
  /** Put a bracket's stop where Orderly would once it protects something. */
  const arm = (b) => {
    const g = b.group;
    if (!g || g.armed) return;
    g.armed = true; g.quantity = b.total_executed_quantity || g.quantity; g.root_algo_status = b.algo_status;
    g.child_orders.forEach((c) => { c.is_activated = true; });
    if (shape !== "nested") { b.child_orders = []; x.algos.push(g); }
  };
  /** A waiting order fills (all of it, or `qty` more). */
  x.fillResting = (qty) => {
    const o = [...x.orders, ...x.brackets].find((r) => WAITS.includes(r.status ?? r.algo_status));
    if (!o) return null;
    const got = Math.min(qty ?? Infinity, r8(o.quantity - o.total_executed_quantity));
    o.total_executed_quantity = r8(o.total_executed_quantity + got); o.average_executed_price = o.price;
    x.pos = r8(x.pos + (o.side === "BUY" ? got : -got));
    const state = o.total_executed_quantity >= o.quantity ? "FILLED" : "PARTIAL_FILLED";
    if (o.algo_type) { o.algo_status = state; if (state === "FILLED" || armPartial) arm(o); } else o.status = state;
    return o;
  };
  /** Cancel one waiting order. A part that had filled keeps its stop (unless the fault says Orderly dropped it). */
  const cancelEntry = (o, f) => {
    if (o.algo_type) {
      o.algo_status = "CANCELLED";
      if (o.total_executed_quantity > 0 && !f.dropStop) arm(o);
      else if (o.group && !o.group.armed) o.child_orders = [];
    } else o.status = "CANCELLED";
  };
  x.handle = (method, path, qs, body) => {
    const fault = (kind, ctx) => rule(kind, ctx, x);
    x.calls.push(`${method} ${path}`);
    if (path === `/v1/public/futures/${BTC}`) return ok({ mark_price: x.mark });
    if (path === `/v1/public/info/${BTC}`) return fault("info") ?? ok({ base_tick: 0.001, base_min: 0.001, min_notional: 10, quote_tick: 0.1, base_imr: 0.05, price_range: 0.03, price_scope: 0.6 });
    if (path === "/v1/client/holding") return fault("holding") ?? ok({ holding: [{ token: "USDC", holding: x.usdc ?? 10_000 }] });
    if (path === "/v1/client/leverage") { x.leverage.push(body); return fault("leverage", body) ?? ok({}); }
    if (path === "/v1/positions") return fault("positions") ?? ok({ rows: x.pos ? [{ symbol: BTC, position_qty: x.pos, average_open_price: 990, mark_price: x.mark, unsettled_pnl: 1, margin_mode: x.mode, leverage: x.posLeverage }] : [] });
    if (path === "/v1/order" && method === "POST") {
      const f = fault(body.reduce_only ? "close" : "entry", body) ?? {};
      x.posts.push(body);
      if (Array.isArray(f) || f === TIMEOUT) return f;
      const room = body.side === "BUY" ? -x.pos : x.pos;
      if (body.reduce_only && !(room > 0)) return REFUSED("reduce only rejected");
      const o = { ...body, order_id: x.nextId++, symbol: BTC, type: body.order_type, price: body.order_price ?? null, quantity: body.order_quantity, created_time: Date.now() };
      const got = fill(o, body.reduce_only ? Math.min(body.order_quantity, room) : body.order_quantity, f);
      Object.assign(o, { status: statusOf(o, body.order_quantity, got, f), total_executed_quantity: got, average_executed_price: got ? x.mark + 1 : null });
      x.orders.unshift(o);
      return f.lost ? LOST : ok({ order_id: o.order_id });
    }
    if (path === "/v1/algo/order" && method === "POST") {
      const f = fault("entry", body) ?? {};
      x.posts.push(body);
      if (Array.isArray(f) || f === TIMEOUT) return f;
      const got = fill(body, body.quantity, f), id = x.nextId++, tpslId = x.nextId++;
      const b = { algo_order_id: id, root_algo_order_id: id, symbol: BTC, algo_type: "BRACKET", type: body.order_type, order_type: body.order_type, price: body.price ?? null, side: body.side, reduce_only: false,
        quantity: body.quantity, algo_status: statusOf(body, body.quantity, got, f), total_executed_quantity: f.noExecuted ? 0 : got, average_executed_price: got ? x.mark + 1 : null, client_order_id: body.client_order_id, margin_mode: "CROSS", created_time: Date.now(), child_orders: [] };
      const waiting = WAITS.includes(b.algo_status) && body.order_type === "LIMIT";
      if ((got > 0 || waiting) && !f.noStop) {
        const legs = body.child_orders[0].child_orders.map((c) => ({ ...c, algo_order_id: x.nextId++, algo_status: "NEW", ...(flags ? { is_activated: false } : {}) }));
        b.group = { algo_order_id: tpslId, root_algo_order_id: id, root_algo_status: b.algo_status, symbol: BTC, algo_type: "TP_SL", algo_status: "NEW", margin_mode: "CROSS", quantity: waiting ? body.quantity : got, child_orders: legs };
        b.child_orders = [b.group];
        if (f.hideStop) b.group.hidden = true;
        if (!waiting || (got > 0 && armPartial)) arm(b);
      }
      x.brackets.unshift(b);
      return f.lost ? LOST : ok(created === "rows" ? { rows: [{ order_id: id, algo_type: "BRACKET", client_order_id: body.client_order_id }] } : { order_id: id });
    }
    const shown = ({ group: _g, ...b }) => ({ ...b, child_orders: b.child_orders.filter((g) => !g.hidden) });
    const listed = () => [...x.brackets.map(shown), ...x.algos.filter((g) => !g.hidden)].map((o) => { if (shape !== "bare") return o; const { client_order_id: _, ...rest } = o; return rest; });
    if (path === "/v1/algo/orders") return fault("algos", qs) ?? ok({ rows: listed() });
    if (path.startsWith("/v1/algo/client/order/")) { const f = fault("byId"); if (f) return f; const b = x.brackets.find((o) => o.client_order_id === path.split("/").pop()); return b ? ok(shown(b)) : REFUSED("not found"); }
    if (path === "/v1/algo/order" && method === "DELETE") {
      const id = qs.get("order_id"); x.cancels.push(id);
      const f = fault("cancelAlgo") ?? {};
      if (Array.isArray(f) || f === TIMEOUT) return f;
      const b = x.brackets.find((o) => String(o.algo_order_id) === id);
      if (f.race && b) x.fillResting(f.race === true ? undefined : f.race);
      if (b && WAITS.includes(b.algo_status)) {
        cancelEntry(b, f);
        if (f.orphan && b.group && !b.group.armed) { b.group.armed = true; x.algos.push(b.group); } // the stop stays listed on its own
      }
      else if (!f.race || f.dropStop) { // a cancel that lost the race to a fill is assumed refused; `dropStop` = it takes the stop anyway
        x.algos = x.algos.filter((a) => String(a.algo_order_id) !== id && String(a.root_algo_order_id) !== id);
        if (b) b.child_orders = [];
      }
      return f.lost ? LOST : ok({});
    }
    if (path.startsWith("/v1/algo/order/")) {
      const f = fault("order"); if (f) return f;
      const id = path.split("/").pop(), b = x.brackets.find((o) => String(o.algo_order_id) === id), g = x.algos.find((o) => String(o.algo_order_id) === id);
      return b ? ok(shown(b)) : g ? ok(g) : REFUSED("order not found");
    }
    if (path === "/v1/orders") return fault("orders") ?? ok({ rows: x.orders });
    if (path.startsWith("/v1/order/")) { const f = fault("order"); if (f) return f; const o = x.orders.find((o) => String(o.order_id) === path.split("/").pop()); return o ? ok(o) : REFUSED("order not found"); }
    if (path === "/v1/order" && method === "DELETE") {
      const id = qs.get("order_id"); x.cancels.push(id);
      const f = fault("cancel") ?? {};
      if (Array.isArray(f) || f === TIMEOUT) return f;
      if (f.race) x.fillResting(f.race === true ? undefined : f.race);
      const o = x.orders.find((r) => String(r.order_id) === id);
      if (o && WAITS.includes(o.status)) cancelEntry(o, f);
      return f.lost ? LOST : ok({ status: "CANCEL_SENT" });
    }
    throw new Error(`unhandled ${method} ${path}`);
  };
  /** Is a stop resting that covers the whole position? */
  x.stopped = () => [...x.brackets.flatMap((b) => b.child_orders), ...x.algos].some((g) => g.child_orders?.some((c) => c.algo_type === "STOP_LOSS") && g.quantity >= Math.abs(x.pos) * 0.999);
  x.entries = () => [...x.orders.filter((o) => !o.reduce_only), ...x.brackets].filter((o) => o.average_executed_price);
  x.waiting = () => [...x.orders, ...x.brackets].filter((o) => WAITS.includes(o.status ?? o.algo_status));
  /** Every TP / SL anywhere: inside an order or beside it. */
  x.exits = () => [...new Set([...x.brackets.flatMap((b) => b.child_orders), ...x.algos])];
  return x;
}

const SEED = new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(Buffer.from(SIG.slice(2), "hex"))));
const PUB = await (async () => {
  const k = await crypto.subtle.importKey("pkcs8", Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20, ...SEED]), { name: "Ed25519" }, true, ["sign"]);
  return createPublicKey({ key: await crypto.subtle.exportKey("jwk", k), format: "jwk" });
})();

function world(o = {}) {
  const x = orderly(o), locks = new Map(), waits = [];
  const w = { x, waits, now: T0, lock: o.lock ?? true };
  const ns = { idFromName: (k) => k, get: (k) => {
    if (!locks.has(k)) { const m = new Map(); locks.set(k, new NexusLock({ storage: { get: async (a) => m.get(a), put: async (a, b) => void m.set(a, b), delete: async (a) => void m.delete(a) } })); }
    return { fetch: async (u) => { if (w.lock === "down") throw new Error("lock down"); return locks.get(k).fetch(new Request(u)); } };
  } };
  w.env = { LAB_STORE: { get: async (k) => (k === `user:${WALLET}` ? JSON.stringify({ accountId: "0xacc", orderlyKey: "ed25519:" + bs58.encode(new Uint8Array(32)) }) : null) }, ...(w.lock === "none" ? {} : { NEXUS_LOCK: ns }) };
  w.post = async (path, body, { auth = { walletAddress: WALLET, walletSig: SIG }, ctx } = {}) => {
    const real = { fetch: globalThis.fetch, log: console.log, err: console.error, warn: console.warn };
    console.log = console.error = console.warn = () => {};
    mock.timers.enable({ apis: ["Date"], now: w.now });
    globalThis.fetch = async (u, init = {}) => {
      const url = new URL(String(u)), method = init.method || "GET";
      if (!url.pathname.startsWith("/v1/public/")) { // signed with the wallet's own key, over exactly what is sent
        const h = init.headers, sig = Buffer.from(h["orderly-signature"], "base64url");
        assert.ok(verify(null, Buffer.from(h["orderly-timestamp"] + method + url.pathname + url.search + (init.body ?? "")), w.pub ?? PUB, sig), `bad signature on ${method} ${url.pathname}`);
      }
      const a = x.handle(method, url.pathname, url.searchParams, init.body ? JSON.parse(init.body) : null);
      if (a === TIMEOUT || a === LOST) throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
      return new Response(typeof a[1] === "string" ? a[1] : JSON.stringify(a[1]), { status: a[0] });
    };
    try {
      const res = await handleTrade(path.split("/"), new Request(`https://og.nexustradinglabs.com/${path}`, { method: "POST", body: JSON.stringify({ ...auth, ...body }) }), w.env, { ctx, wait: async (ms) => void waits.push(ms) });
      return { status: res.status, ...(await res.json()) };
    } finally { mock.timers.reset(); globalThis.fetch = real.fetch; Object.assign(console, { log: real.log, error: real.err, warn: real.warn }); }
  };
  w.trade = (b = {}, o2) => w.post("trade", { symbol: "BTC", side: "BUY", notional: 50, leverage: 5, ...b }, o2);
  w.close = (b = {}, o2) => w.post("close-position", { symbol: "BTC", ...b }, o2);
  w.limit = (b = {}, o2) => w.trade({ orderType: "LIMIT", price: 900, ...b }, o2);
  w.status = (orderId, b = {}) => w.post("order-status", { orderId, ...b });
  w.cancel = (orderId, b = {}) => w.post("cancel", { orderId, symbol: "BTC", ...b });
  return w;
}
const STOP = { stopLoss: 950, takeProfit: 1100 };
const on = (kind, f) => (k) => (k === kind ? f : undefined);
/** The fault for the first `n` requests of that kind only. */
const first = (kind, f, n = 1) => { let i = 0; return (k) => (k === kind && i++ < n ? f : undefined); };

// ── The skill's calls today ──
test("a plain trade with no stop still works, and says so in words", async () => {
  const w = world(), r = await w.trade();
  assert.equal(r.status, 200);
  assert.deepEqual([r.ok, r.symbol, r.side, r.quantity, r.leverage, r.filledQty, r.avgPrice, r.stop], [true, BTC, "BUY", 0.05, 5, 0.05, 1001, null]);
  assert.equal(r.warning, NO_STOP);
  assert.match(r.message, /^Bought 0\.05 BTC at \$1,001\.0\. No stop set\./);
  assert.equal(r.order.data.order_id, 100, "the order id sits where the skill reads it");
  for (const k of ["markPrice", "qtyStep", "minNotional", "validNotional", "actualNotional", "notional", "mode"]) assert.ok(k in r, k);
  const { client_order_id: id, ...body } = w.x.posts[0];
  assert.match(id, /^nx[0-9a-f]{32}$/);
  assert.deepEqual(body, { symbol: BTC, order_type: "MARKET", side: "BUY", reduce_only: false, order_quantity: 0.05, margin_mode: "CROSS" });
  assert.deepEqual(w.x.leverage, [{ symbol: BTC, leverage: 5 }], "this market's leverage only, never the whole account's");
});

test("leverage over the market's max is lowered and said; already right = not touched", async () => {
  const w = world(), r = await w.trade({ leverage: 50 });
  assert.deepEqual([r.ok, r.leverage], [true, 20]);
  assert.match(r.message, /highest leverage is 20x, so 20x was used, not 50x/);
  const held = world({ pos: 0.1 }); held.x.posLeverage = 5;
  assert.equal((await held.trade()).ok, true);
  assert.equal(held.x.leverage.length, 0);
});

test("what can't be a trade is refused before anything is sent", async () => {
  for (const [b, error] of [[{ side: "LONG" }, "bad_side"], [{ notional: -5 }, "bad_size"], [{ notional: "x" }, "bad_size"], [{ notional: 5 }, "below_min_notional"], [{ orderType: "LIMIT" }, "price_required"], [{ orderType: "STOP" }, "bad_order_type"], [{ price: 900 }, "price_without_limit"],
    [{ stopLoss: 1010 }, "bad_stop"], [{ stopLoss: 1000 }, "bad_stop"], [{ stopLoss: "abc" }, "bad_stop"], [{ takeProfit: 990 }, "bad_target"], [{ side: "SELL", stopLoss: 950 }, "bad_stop"], [{ side: "SELL", takeProfit: 1100 }, "bad_target"],
    [{ symbol: "??" }, "bad_symbol"], [{ clientOrderId: "a b" }, "bad_client_order_id"], [{ reduceOnly: true, stopLoss: 950 }, "bad_stop"], [{ notional: 2_000_000 }, "insufficient_margin"]]) {
    const w = world(), r = await w.trade(b);
    assert.deepEqual([r.ok, r.error, r.status], [false, error, 400], JSON.stringify(b));
    assert.match(r.message, /^Nothing was placed/, error);
    assert.equal(w.x.posts.length + w.x.leverage.length, 0, error);
  }
  const w = world(), none = await w.trade({}, { auth: {} }), stranger = await w.trade({}, { auth: { walletAddress: "0x" + "1".repeat(40), walletSig: SIG } });
  assert.deepEqual([none.status, none.error, stranger.status, stranger.error], [401, "walletSig_required", 401, "wallet_not_registered"]);
  assert.deepEqual([(await w.close({}, { auth: {} })).status, w.x.calls.length], [401, 0], "and Orderly is never asked");
  assert.equal(await handleTrade(["trade"], new Request("https://x/trade"), {}), null, "GET isn't this route");
  assert.equal((await world({ rule: on("info", TIMEOUT) }).trade()).status, 502, "no market rules = no guess at the size");
});

test("a 24h session trades and closes with the wallet's stored key, with no extra signature to ask for", async () => {
  const alice = privateKeyToAccount("0x" + "a1".repeat(32)), wallet = alice.address.toLowerCase(), enc = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
  const mat = await newKeyMaterial(), w = world(), kv = new Map();
  kv.set(V2_KEY(wallet), JSON.stringify(keyRecord({ sealed: await aesGcmEncrypt(mat.secret, enc), accountId: "0xacc", message: addKeyMessage({ orderlyKey: mat.orderlyKey, now: T0 }), now: T0 })));
  Object.assign(w.env, { AUTH_V2_KEYS: "true", AGENT_ENC_KEY: enc, NEXUS_AGENT: { get: async (k) => kv.get(k) ?? null } });
  w.pub = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(bs58.decode(mat.orderlyKey.slice(8))).toString("base64url") }, format: "jwk" });
  const s = newTradingSession({ address: alice.address, now: T0 }), session = { session: s.session, issued: s.issued, expires: s.expires, sig: await alice.signMessage({ message: s.message }) };
  const auth = { walletAddress: alice.address, session }, r = await w.trade(STOP, { auth });
  assert.deepEqual([r.ok, r.stop?.confirmed], [true, true], r.message ?? r.error);
  assert.equal((await w.close({}, { auth })).ok, true);
  assert.equal(w.x.pos, 0);
  const both = await w.trade({}, { auth: { ...auth, walletSig: SIG } }), stale = await w.trade({}, { auth: { ...auth, session: { ...session, sig: SIG } } });
  assert.deepEqual([both.error, stale.error, w.x.posts.length], ["pick_one_auth", "session_required", 2]);
});

// ── The stop travels with the trade ──
test("stop and target go inside the entry, and are read back, however Orderly lists them", async () => {
  for (const shape of ["root", "nested", "bare"]) for (const side of ["BUY", "SELL"]) {
    const w = world({ shape }), r = await w.trade({ side, ...(side === "BUY" ? STOP : { stopLoss: 1050, takeProfit: 900 }) });
    assert.equal(r.ok, true, `${shape} ${side}: ${r.message}`);
    assert.deepEqual([r.stop, r.target, r.warning], [{ price: side === "BUY" ? 950 : 1050, confirmed: true }, { price: side === "BUY" ? 1100 : 900, confirmed: true }, undefined]);
    assert.equal(w.x.posts.length, 1, "one order, not a trade and then a stop");
    assert.equal(w.x.posts[0].algo_type, "BRACKET");
    assert.ok(w.x.stopped());
  }
});

test("the order body is the Trade page's own, minus its tag and slippage cap", () => {
  const plan = { symbol: BTC, side: "LONG", type: "MARKET", qty: 0.05, tp: 1100, sl: 950, slippagePct: 1 };
  for (const [side, tp, sl] of [["LONG", 1100, 950], ["SHORT", 900, 1050], ["LONG", null, 950], ["LONG", null, null]]) {
    const { path, body: { order_tag: _t, slippage: _s, client_order_id: _c, ...page } } = orderRequest({ ...plan, side, tp, sl }, "id");
    const ours = entryBody({ symbol: BTC, side: side === "LONG" ? "BUY" : "SELL", qty: 0.05, stop: sl, target: tp });
    assert.deepEqual([ours.algo ? "algo" : "order", ours.body], [path, page]);
  }
});

test("levels are put on the market's own price step", () => {
  assert.deepEqual(exitLevel("949.97", { kind: "stop", side: "BUY", mark: 1000, tick: 0.1 }), { price: 950 });
  assert.deepEqual(exitLevel(0, { kind: "stop", side: "BUY", mark: 1000, tick: 0.1 }), { price: null }, "0 = none, as before");
  assert.equal(sizeFor(10, { mark: 58.6, step: 0.01, minNotional: 10, baseMin: 0.01 }), 0.18, "flooring would land at $9.96");
});

// ── Bug 6: leverage ──
test("leverage refused, or no answer = nothing is placed", async () => {
  for (const f of [REFUSED("max leverage exceeded"), TIMEOUT, GATEWAY, HTML]) {
    const w = world({ rule: first("leverage", f) }), r = await w.trade(STOP);
    assert.deepEqual([r.ok, r.error, w.x.posts.length, w.x.pos], [false, "leverage_refused", 0, 0]);
    assert.equal((await w.trade(STOP)).ok, true, "and the next try isn't blocked");
  }
});

// ── Bug 2: a stop that isn't there ──
test("Orderly never lists the stop = the trade is closed again, reduce-only, and never called a success", async () => {
  for (const f of [{ noStop: true }, { hideStop: true }]) for (const side of ["BUY", "SELL"]) {
    const w = world({ rule: first("entry", f) }), r = await w.trade({ side, stopLoss: side === "BUY" ? 950 : 1050 });
    assert.deepEqual([r.ok, r.status, r.error, r.stop.confirmed, w.x.pos], [false, 409, "closed_no_stop", false, 0]);
    assert.match(r.message, /closed again.*Nothing from this trade is open/);
    assert.equal(w.x.posts[1].reduce_only, true);
  }
});

test("a momentary hiccup reading the list never closes a good trade", async () => {
  for (const f of [TIMEOUT, GATEWAY, HTML, REFUSED("rate limit")]) {
    let armed = false, n = 0;
    const w = world({ rule: (k) => { if (k === "entry") armed = true; return armed && k === "algos" && n++ < 4 ? f : undefined; } }), r = await w.trade(STOP);
    assert.deepEqual([r.ok, w.x.pos, w.x.posts.length], [true, 0.05, 1], r.message);
  }
});

test("the list never answers = still unconfirmed after every retry, so it is closed; a late stop is cleared away", async () => {
  let sent = false, closed = false;
  const w = world({ rule: (k) => { if (k === "entry") sent = true; if (k === "close") closed = true; return sent && !closed && k === "algos" ? TIMEOUT : undefined; } });
  const r = await w.trade(STOP);
  assert.deepEqual([r.error, w.x.pos, w.x.stopped()], ["closed_no_stop", 0, false], "no stop is left waiting for the next position");
  assert.match(r.message, /couldn’t be read/);
  assert.ok(w.waits.reduce((a, b) => a + b, 0) >= 6000, "it looked for over six seconds first");
});

test("the close can't be confirmed either = check your positions, loudly, never ok", async () => {
  for (const f of [REFUSED("system busy"), TIMEOUT, GATEWAY]) {
    const w = world({ rule: (k) => (k === "entry" ? { noStop: true } : k === "close" ? f : undefined) }), r = await w.trade(STOP);
    assert.deepEqual([r.ok, r.status, r.error, r.openQty], [false, 502, "check_positions", 0.05]);
    assert.match(r.message, /LONG MAY BE OPEN WITH NO STOP.*0\.05 BTC still open.*Check your positions/);
  }
});

test("the close loses its reply but went through = closed, once", async () => {
  const w = world({ rule: (k) => (k === "entry" ? { noStop: true } : k === "close" ? { lost: true } : undefined) }), r = await w.trade(STOP);
  assert.deepEqual([r.error, w.x.pos, w.x.posts.length], ["closed_no_stop", 0, 2]);
});

test("a close that part-fills keeps going; one that can't finish says what is left", async () => {
  const w = world({ rule: (k) => (k === "entry" ? { noStop: true } : k === "close" ? { fill: 0.02 } : undefined) }), r = await w.trade(STOP);
  assert.deepEqual([r.error, w.x.pos, w.x.posts.length], ["closed_no_stop", 0, 4]);
  const s = world({ rule: (k) => (k === "entry" ? { noStop: true } : k === "close" ? { fill: 0.01 } : undefined) }), q = await s.trade(STOP);
  assert.deepEqual([q.error, q.openQty, s.x.pos], ["check_positions", 0.02, 0.02]);
});

test("the auto-close takes off what this trade added, not the position that was there", async () => {
  for (const pos of [0.3, 0.02]) {
    const w = world({ pos, rule: first("entry", { noStop: true }) }), r = await w.trade(STOP);
    assert.deepEqual([r.error, w.x.pos, w.x.posts[1].order_quantity], ["closed_no_stop", pos, 0.05]);
  }
});

test("your own stop at the same price doesn't pass for this trade's", async () => {
  const mine = { algo_order_id: 7, root_algo_order_id: 7, symbol: BTC, algo_type: "TP_SL", algo_status: "NEW", margin_mode: "CROSS", quantity: 1, child_orders: [{ algo_type: "STOP_LOSS", trigger_price: 950, algo_status: "NEW", is_activated: true }] };
  const w = world({ pos: 1, algos: [mine], rule: first("entry", { noStop: true }) }), r = await w.trade(STOP);
  assert.deepEqual([r.error, w.x.pos, w.x.algos.length], ["closed_no_stop", 1, 1], "and it is left alone");
});

test("a part-filled entry keeps the stop Orderly sized to it", async () => {
  const w = world({ rule: first("entry", { fill: 0.03 }) }), r = await w.trade(STOP);
  assert.deepEqual([r.ok, r.filledQty, w.x.pos], [true, 0.03, 0.03], r.message);
  assert.match(r.message, /The rest didn’t fill/);
});

test("a stop with an opposite position open is refused: the trade would only shrink it", async () => {
  const w = world({ pos: -1 }), r = await w.trade(STOP);
  assert.deepEqual([r.error, w.x.posts.length], ["opposite_position", 0]);
});

test("which rows count as a working stop", () => {
  const leg = (o = {}) => ({ algo_type: "STOP_LOSS", trigger_price: 950, algo_status: "NEW", ...o }), g = (o = {}, l = {}) => ({ algo_order_id: 1, symbol: BTC, algo_type: "TP_SL", algo_status: "NEW", quantity: 1, child_orders: [leg(l)], ...o });
  const stops = (rows) => workingExits(rows, BTC).filter((x) => x.stop).length;
  assert.equal(stops([g()]), 1);
  for (const dead of [g({ algo_status: "CANCELLED" }), g({}, { algo_status: "REJECTED" }), g({}, { is_activated: false }), g({}, { trigger_price: null }), g({ symbol: "PERP_ETH_USDC" }), g({ algo_status: undefined, root_algo_status: "CANCELLED" })]) assert.equal(stops([dead]), 0, JSON.stringify(dead));
  const bracket = (o) => ({ algo_order_id: 9, symbol: BTC, algo_type: "BRACKET", algo_status: "FILLED", quantity: 1, child_orders: [g()], ...o });
  assert.deepEqual([stops([bracket()]), stops([bracket({ algo_status: "CANCELLED" })]), stops([bracket({ algo_status: "CANCELLED", total_executed_quantity: 0.4 })])], [1, 0, 1]);
});

// ── Bug 4: never twice ──
test("the reply is lost but the trade went in: it is found, and a retry never places a second", async () => {
  for (const extra of [{}, STOP]) for (const shape of ["root", "nested", "bare"]) {
    const w = world({ shape, rule: first("entry", { lost: true }) }), r = await w.trade(extra);
    assert.deepEqual([r.ok, w.x.pos], [true, 0.05], `${shape}: ${r.message}`);
    w.x.mark = 1050; // the price moved and the first trade's margin is in use: neither may turn a retry into "nothing was placed"
    w.x.usdc = 1;
    const again = await w.trade(extra);
    assert.deepEqual([again.ok, again.alreadyPlaced, again.filledQty, w.x.posts.length, w.x.pos], [true, true, 0.05, 1, 0.05], again.message);
    assert.match(again.message, /already on, so it wasn’t placed again/);
  }
});

test("a retry with the stop left off, other leverage or 'BTC' spelled out is still the same trade", async () => {
  const w = world();
  await w.trade(STOP);
  for (const b of [{}, { leverage: 3 }, { symbol: BTC }, { notional: "50" }, { side: "buy" }]) assert.equal((await w.trade(b)).alreadyPlaced, true, JSON.stringify(b));
  assert.equal(w.x.posts.length, 1);
  assert.equal((await w.trade({ notional: 60 })).alreadyPlaced, undefined, "another size is another trade");
  assert.equal(w.x.posts.length, 2);
});

test("no answer at all: nothing is claimed, and the retry only looks", async () => {
  const w = world({ rule: first("entry", TIMEOUT) }), r = await w.trade(STOP);
  assert.deepEqual([r.ok, r.status, r.error], [false, 502, "check_positions"]);
  const again = await w.trade(STOP);
  assert.deepEqual([again.error, again.status, w.x.posts.length], ["still_checking", 409, 1]);
  w.now += REPEAT_MS + 1;
  assert.equal((await w.trade(STOP)).ok, true, "ten minutes on, with nothing there, it can be placed");
  assert.equal(w.x.pos, 0.05);
});

test("the lists never answer after the order: the position is the last witness", async () => {
  let sent = false;
  const w = world({ rule: (k) => { if (k === "entry") { sent = true; return { lost: true }; } return sent && ["orders", "order"].includes(k) ? TIMEOUT : undefined; } }), r = await w.trade();
  assert.deepEqual([r.ok, r.filledQty, r.avgPrice, w.x.posts.length], [true, 0.05, null, 1]);
});

test("a bracket row that says FILLED without a size is never read as 'nothing filled'", async () => {
  const w = world({ rule: first("entry", { noExecuted: true }) }), r = await w.trade(STOP);
  assert.deepEqual([r.ok, r.filledQty, w.x.pos], [true, 0.05, 0.05], r.message);
});

test("two of the same request at once place one trade", async () => {
  const w = world(), real = w.post; let inner;
  // the second arrives while the first is waiting on Orderly's list
  const x = w.x, handle = x.handle; let once = false;
  x.handle = (...a) => { if (!once && a[1] === "/v1/algo/order") { once = true; inner = handleTrade(["trade"], new Request("https://x/trade", { method: "POST", body: JSON.stringify({ walletAddress: WALLET, walletSig: SIG, symbol: "BTC", side: "BUY", notional: 50, leverage: 5, ...STOP }) }), w.env, { wait: async () => {} }); } return handle(...a); };
  const r = await real("trade", { symbol: "BTC", side: "BUY", notional: 50, leverage: 5, ...STOP });
  await inner;
  assert.deepEqual([r.ok, x.posts.length, x.pos], [true, 1, 0.05]);
});

test("a second one on purpose: a new clientOrderId, or ten minutes later; the same id never twice", async () => {
  const w = world();
  assert.equal((await w.trade()).ok, true);
  assert.equal((await w.trade({ clientOrderId: "second" })).alreadyPlaced, undefined);
  assert.equal(w.x.pos, 0.1);
  w.now += REPEAT_MS * 6;
  assert.equal((await w.trade({ clientOrderId: "second" })).alreadyPlaced, true, "an hour later too");
  assert.equal(w.x.pos, 0.1);
  const { usdc } = w.x; w.x.usdc = 1; w.x.mark = 940; // the lock is long gone, the margin is used up and the price is past the stop
  assert.equal((await w.trade({ clientOrderId: "second", leverage: 1 })).alreadyPlaced, true, "asked whether it already went through before anything else");
  assert.equal((await w.trade({ clientOrderId: "second", stopLoss: 950 })).error, "check_positions", "never 'nothing was placed'");
  Object.assign(w.x, { usdc, mark: 1000 });
  assert.equal((await w.trade()).alreadyPlaced, undefined);
  assert.equal(w.x.pos, 0.15);
});

test("the ten minutes hold across a clock boundary, even if the lock forgot", async () => {
  const w = world(); w.now = T0 - (T0 % REPEAT_MS) + REPEAT_MS - 1000; // one second before the slot turns
  await w.trade();
  const fresh = world(); fresh.x.orders = w.x.orders; fresh.x.pos = w.x.pos; // a new lock that knows nothing
  fresh.now = w.now + 5 * 60_000;
  assert.equal((await fresh.trade()).alreadyPlaced, true);
  assert.equal(fresh.x.posts.length, 0);
});

test("after it was closed again, or closed by you, a retry doesn't reopen it", async () => {
  const w = world({ rule: first("entry", { noStop: true }) });
  assert.equal((await w.trade(STOP)).error, "closed_no_stop");
  const r = await w.trade(STOP);
  assert.deepEqual([r.ok, r.error, w.x.pos], [false, "already_placed", 0]);
  assert.match(r.message, /new `clientOrderId`/);
});

test("a retry whose stop has gone missing says so instead of ok", async () => {
  const w = world(); await w.trade(STOP); w.x.algos = [];
  const r = await w.trade(STOP);
  assert.deepEqual([r.ok, r.error, w.x.pos], [false, "check_positions", 0.05], "and closes nothing: you may have taken it off yourself");
});

test("refused, or none of it filled = nothing placed, and the next try is free to go", async () => {
  for (const f of [REFUSED("margin insufficient"), { fill: 0 }]) for (const extra of [{}, STOP]) {
    const w = world({ rule: first("entry", f) }), r = await w.trade(extra);
    assert.deepEqual([r.ok, r.error], [false, Array.isArray(f) ? "order_rejected" : "not_filled"]);
    const again = await w.trade(extra);
    assert.deepEqual([again.ok, again.alreadyPlaced, w.x.pos], [true, undefined, 0.05], again.message);
  }
});

test("no lock, or Orderly's lists unread = no trade", async () => {
  for (const lock of ["down", "none"]) { const w = world({ lock }); assert.deepEqual([(await w.trade()).error, w.x.posts.length], ["lock_unavailable", 0]); }
  for (const kind of ["positions", "orders", "algos"]) { const w = world({ rule: on(kind, TIMEOUT) }), r = await w.trade(STOP); assert.deepEqual([r.ok, r.status, w.x.posts.length], [false, 502, 0], kind); }
});

test("a caller that hangs up doesn't stop the check halfway", async () => {
  const kept = [], w = world();
  await w.trade(STOP, { ctx: { waitUntil: (p) => kept.push(p) } });
  assert.equal(kept.length, 1);
});

// ── Bug 5: closes ──
test("closePosition closes the real position, whatever dollars were typed, and can't open the other side", async () => {
  for (const pos of [0.3, -0.3]) for (const go of [(w) => w.trade({ side: pos > 0 ? "SELL" : "BUY", notional: 50, closePosition: true }), (w) => w.trade({ side: pos > 0 ? "SELL" : "BUY", notional: 5000, closePosition: true }), (w) => w.close()]) {
    const w = world({ pos }), r = await go(w);
    assert.deepEqual([r.ok, r.quantity, r.closeSide, r.closedQty, w.x.pos, w.x.posts[0].reduce_only, w.x.posts[0].order_quantity], [true, 0.3, pos > 0 ? "SELL" : "BUY", 0.3, 0, true, 0.3]);
    assert.equal(w.x.leverage.length, 0);
  }
  const w = world({ pos: 0.3 }), r = await w.trade({ side: "BUY", closePosition: true });
  assert.deepEqual([r.error, w.x.pos], ["wrong_side", 0.3]);
  assert.equal((await world().close()).error, "no_open_position");
  assert.equal((await world({ pos: 0.3 }).trade({ side: "SELL", closePosition: "false", clientOrderId: "x" })).closeSide, undefined, "the word false isn't a yes");
});

test("an isolated position is closed as isolated", async () => {
  const w = world({ pos: 0.3, mode: "ISOLATED" });
  assert.equal((await w.close()).ok, true);
  assert.equal(w.x.posts[0].margin_mode, "ISOLATED");
});

test("a close that part-fills, is refused, loses its reply or gets no answer", async () => {
  const part = world({ pos: 0.3, rule: on("close", { fill: 0.05 }) }), p = await part.close();
  assert.deepEqual([p.ok, p.error, p.closedQty, p.openQty, part.x.pos], [false, "partly_closed", 0.15, 0.15, 0.15]);
  const once = world({ pos: 0.3, rule: first("close", { fill: 0.1 }) }), o = await once.close();
  assert.deepEqual([o.ok, once.x.pos, once.x.posts.length], [true, 0, 2]);
  const no = world({ pos: 0.3, rule: on("close", REFUSED("busy")) }), n = await no.close();
  assert.deepEqual([n.ok, n.error, n.openQty], [false, "check_positions", 0.3]);
  const lost = world({ pos: 0.3, rule: on("close", { lost: true }) }), l = await lost.close();
  assert.deepEqual([l.ok, lost.x.pos, lost.x.posts.length], [true, 0, 1]);
  const never = world({ pos: 0.3, rule: on("close", TIMEOUT) }), t = await never.close();
  assert.deepEqual([t.ok, t.error], [false, "check_positions"]);
  assert.equal((await world({ pos: 0.3, rule: on("positions", TIMEOUT) }).close()).error, "positions_unread");
});

test("closing takes the position's leftover stop with it, never one inside a waiting order", async () => {
  const w = world(); await w.trade(STOP);
  const waiting = { algo_order_id: 900, symbol: BTC, algo_type: "BRACKET", algo_status: "NEW", quantity: 1, child_orders: [{ algo_order_id: 901, symbol: BTC, algo_type: "TP_SL", algo_status: "NEW", quantity: 1, child_orders: [{ algo_type: "STOP_LOSS", trigger_price: 800, algo_status: "NEW" }] }] };
  w.x.algos.push(waiting);
  assert.equal((await w.close()).ok, true);
  assert.deepEqual(w.x.algos, [waiting]);
});

test("reduceOnly takes size off once, never more than is open", async () => {
  const w = world({ pos: 0.3 }), r = await w.trade({ side: "SELL", reduceOnly: true });
  assert.deepEqual([r.ok, r.filledQty, w.x.pos, r.warning], [true, 0.05, 0.25, undefined]);
  assert.equal((await w.trade({ side: "SELL", reduceOnly: true })).alreadyPlaced, true);
  assert.equal(w.x.pos, 0.25);
  const big = world({ pos: 0.03 });
  await big.trade({ side: "SELL", reduceOnly: true });
  assert.equal(big.x.pos, 0);
  assert.equal((await world({ pos: 0.3 }).trade({ side: "BUY", reduceOnly: true })).error, "no_open_position");
});

// ── Everything at once ──
test("600 seeded runs of mixed faults and retries: never twice, never the other side, never a false ok", async () => {
  const seen = {};
  for (let seed = 1; seed <= 600; seed++) {
    let a = seed * 0x9e3779b1 >>> 0;
    const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const p = 0.05 + rnd() * 0.45, side = rnd() < 0.5 ? "BUY" : "SELL", dir = side === "BUY" ? 1 : -1, base = rnd() < 0.3 ? dir * 0.2 : 0, wantStop = rnd() < 0.75;
    let sent = false;
    const rule = (kind) => {
      if (rnd() > (sent || kind === "entry" ? p : p * 0.06)) return undefined; // most faults come once an order is out: that is where money is
      if (kind === "entry") sent = true;
      if (kind === "entry" || kind === "close") return [TIMEOUT, REFUSED(), GATEWAY, HTML, { lost: true }, { fill: 0.02 }, { fill: 0 }, { lost: true, fill: 0.02 }, ...(kind === "entry" ? [{ noStop: true }, { noStop: true, lost: true }, { hideStop: true }] : [])][Math.floor(rnd() * (kind === "entry" ? 11 : 8))];
      return [TIMEOUT, GATEWAY, HTML, REFUSED("rate limit")][Math.floor(rnd() * 4)];
    };
    const w = world({ rule, pos: base, shape: ["root", "nested", "bare"][seed % 3] });
    const req = { side, ...(wantStop ? { stopLoss: dir > 0 ? 950 : 1050 } : {}) };
    for (let n = 0; n < 1 + Math.floor(rnd() * 3); n++) {
      const entriesBefore = w.x.entries().length, r = await w.trade(req), at = `seed ${seed} try ${n}: ${r.error ?? "ok"} pos ${w.x.pos} · ${r.message}`;
      seen[r.error ?? "ok"] = (seen[r.error ?? "ok"] ?? 0) + 1;
      assert.ok(w.x.entries().length <= 1, `placed twice · ${at}`);
      assert.ok(dir * (w.x.pos - base) > -1e-9, `went past where it started · ${at}`);
      assert.ok(dir * (w.x.pos - base) < 0.05 + 1e-9, `bigger than asked · ${at}`);
      for (const o of w.x.posts.slice(1)) if (o.side !== side) assert.equal(o.reduce_only, true, at);
      if (r.ok) {
        assert.ok(dir * (w.x.pos - base) > 0, `ok with nothing open · ${at}`);
        if (wantStop) assert.equal(r.stop.confirmed, true, at);
        const covers = [...w.x.brackets.flatMap((b) => b.child_orders), ...w.x.algos].some((g) => !g.hidden && g.quantity >= Math.abs(w.x.pos - base) * 0.999);
        if (wantStop) assert.ok(covers, `ok with no stop · ${at}`); else assert.equal(r.warning, NO_STOP, at);
      }
      if (/^Nothing was placed/.test(r.message)) assert.equal(w.x.entries().length, entriesBefore, `placed after all · ${at}`);
      if (r.error === "closed_no_stop") assert.equal(r8(w.x.pos - base), 0, at);
      w.now += 30_000;
    }
  }
  for (const k of ["ok", "closed_no_stop", "check_positions", "still_checking", "leverage_refused", "order_rejected", "not_filled", "already_placed"]) assert.ok(seen[k] > 0, `never reached: ${k} (${JSON.stringify(seen)})`);
});

// ── 3B: limit orders ──────────────────────────────────────────────────────────────────────────────
const LSTOP = { stopLoss: 850, takeProfit: 1100 };

test("a limit order waits with its stop inside it, and nothing calls that stop 'on'", async () => {
  for (const [shape, created] of [["root", "id"], ["nested", "rows"], ["bare", "rows"]]) {
    const w = world({ shape, created }), r = await w.limit(LSTOP);
    assert.deepEqual([r.ok, r.status, r.orderKind, r.filledQty, r.limitPrice, r.quantity, w.x.pos], [true, "resting", "bracket", 0, 900, 0.055, 0], `${shape}: ${r.message}`);
    assert.deepEqual([r.stop, r.target], [{ price: 850, confirmed: false, attached: true }, { price: 1100, confirmed: false, attached: true }]);
    assert.match(r.message, /Limit buy placed: 0\.055 BTC at \$900\.0\. It hasn’t filled yet\..*attached.*switch on when it fills.*doesn’t watch it/);
    assert.equal(r.order.data.order_id, r.orderId);
    const { client_order_id: _, ...body } = w.x.posts[0], { order_tag: _t, client_order_id: _c, ...page } = orderRequest({ symbol: BTC, side: "LONG", type: "LIMIT", qty: 0.055, price: 900, sl: 850, tp: 1100 }, "id").body;
    assert.deepEqual(body, page, "the Trade page's own limit bracket");
    assert.equal(w.x.posts.length, 1);
  }
  const plain = world(), r = await plain.limit();
  assert.deepEqual([r.ok, r.orderKind, r.warning], [true, "limit", NO_STOP_LIMIT]);
  const { client_order_id: _, ...body } = plain.x.posts[0];
  assert.deepEqual(body, { symbol: BTC, order_type: "LIMIT", side: "BUY", reduce_only: false, order_quantity: 0.055, margin_mode: "CROSS", order_price: 900 });
  const sell = await world().limit({ side: "SELL", price: 1100, stopLoss: 1150, takeProfit: 1000 });
  assert.deepEqual([sell.ok, sell.status], [true, "resting"], sell.message);
});

test("a stop or target on the wrong side of the LIMIT price is refused before anything is sent", async () => {
  for (const [b, error, re] of [
    [{ stopLoss: 950 }, "bad_stop", /below your limit price.*\$950\.0.*\$900\.0/], // under the market, over the limit
    [{ stopLoss: 900 }, "bad_stop", /./], [{ takeProfit: 880 }, "bad_target", /above your limit price/], [{ takeProfit: 900 }, "bad_target", /./],
    [{ side: "SELL", price: 1100, stopLoss: 1050 }, "bad_stop", /above your limit price/], [{ side: "SELL", price: 1100, takeProfit: 1150 }, "bad_target", /below your limit price/],
    [{ price: 1020, stopLoss: 1010 }, "bad_stop", /below the price/], // fills at once near 1000: the stop would fire immediately
    [{ price: "abc" }, "bad_price", /isn’t a price/], [{ price: -5 }, "bad_price", /./], [{ price: 0 }, "price_required", /./], [{ price: undefined }, "price_required", /./],
    [{ price: 1100 }, "price_out_of_band", /between \$400\.0 and \$1,030\.0/], [{ price: 100 }, "price_out_of_band", /./], [{ price: 900, notional: 5 }, "below_min_notional", /./],
    [{ closePosition: true }, undefined, /./]]) {
    const w = world(), r = await w.limit(b);
    if (error) { assert.deepEqual([r.ok, r.error, w.x.posts.length], [false, error, 0], JSON.stringify(b) + r.message); assert.match(r.message, re); assert.match(r.message, /^Nothing was placed/); }
    else assert.equal(r.error, "no_open_position", "closing is always at market");
  }
});

test("a price off the market's step is moved in your favour, and the reply says so", async () => {
  for (const [side, asked, got] of [["BUY", 900.07, 900], ["SELL", 1010.03, 1010.1], ["BUY", "900.30000000000004", 900.3]]) {
    const w = world(), r = await w.limit({ side, price: asked });
    assert.deepEqual([r.ok, r.limitPrice, w.x.posts[0].order_price], [true, got, got], r.message);
    assert.equal(/your limit was set at/.test(r.message), Number(asked) !== got);
  }
});

test("Orderly refuses or kills the limit = nothing placed, and the next try is free", async () => {
  for (const [f, error] of [[REFUSED("price out of range"), "order_rejected"], [{ kill: true }, "not_filled"]]) for (const extra of [{}, LSTOP]) {
    const w = world({ rule: first("entry", f) }), r = await w.limit(extra);
    assert.deepEqual([r.ok, r.error, w.x.waiting().length, w.x.pos], [false, error, 0, 0], r.message);
    assert.match(r.message, /^Nothing was placed/);
    assert.deepEqual([(await w.limit(extra)).status, w.x.waiting().length], ["resting", 1]);
  }
});

test("the stop isn't with the order = the order is cancelled, and nothing of it is left", async () => {
  for (const f of [{ noStop: true }, { hideStop: true }]) for (const shape of ["root", "nested"]) {
    const w = world({ shape, rule: first("entry", f) }), r = await w.limit(LSTOP);
    assert.deepEqual([r.ok, r.error, w.x.waiting().length, w.x.pos], [false, "stop_not_attached", 0, 0], r.message);
    assert.deepEqual([(await w.limit(LSTOP)).status, w.x.waiting().length], ["resting", 1]);
  }
  for (const f of [REFUSED("busy"), TIMEOUT, GATEWAY]) {
    const w = world({ rule: (k) => (k === "entry" ? { noStop: true } : k === "cancelAlgo" ? f : undefined) }), r = await w.limit(LSTOP);
    assert.deepEqual([r.ok, r.error], [false, "check_orders"]);
    assert.match(r.message, /COULD FILL WITH NO STOP/);
  }
  const filled = world({ rule: (k) => (k === "entry" ? { noStop: true } : k === "cancelAlgo" ? { race: true } : undefined) }), r = await filled.limit(LSTOP);
  assert.deepEqual([r.ok, r.error, filled.x.pos, filled.x.waiting().length], [false, "closed_no_stop", 0, 0], "it filled during the cancel with no stop: closed again");
});

test("a limit past the market fills at once, with the same stop rules as a market order", async () => {
  const w = world(), r = await w.limit({ price: 1020, ...LSTOP });
  assert.deepEqual([r.ok, r.filledQty, r.stop.confirmed, w.x.pos], [true, 0.049, true, 0.049], r.message);
  assert.match(r.message, /could fill at once/);
  const bare = world({ rule: first("entry", { noStop: true }) }), c = await bare.limit({ price: 1020, ...LSTOP });
  assert.deepEqual([c.error, bare.x.pos], ["closed_no_stop", 0]);
});

test("part filled at once: the stop is kept if it's on, else the rest is cancelled and that part is protected or closed", async () => {
  const req = { price: 1020, ...LSTOP };
  const on = world({ armPartial: true, rule: first("entry", { fill: 0.02 }) }), a = await on.limit(req);
  assert.deepEqual([a.ok, a.status, a.filledQty, a.stop.confirmed, on.x.waiting().length], [true, "part_filled", 0.02, true, 1], a.message);
  assert.match(a.message, /Part filled: 0\.02 BTC.*rest is still waiting.*seen on for the filled part/);
  const later = world({ rule: first("entry", { fill: 0.02 }) }), b = await later.limit(req);
  assert.deepEqual([b.ok, b.filledQty, b.stop.confirmed, later.x.waiting().length, later.x.pos], [true, 0.02, true, 0, 0.02], b.message);
  const dropped = world({ rule: (k) => (k === "entry" ? { fill: 0.02 } : k === "cancelAlgo" ? { dropStop: true } : undefined) }), c = await dropped.limit(req);
  assert.deepEqual([c.error, dropped.x.pos, dropped.x.waiting().length], ["closed_no_stop", 0, 0], c.message);
  const stuck = world({ rule: (k) => (k === "entry" ? { fill: 0.02 } : k === "cancelAlgo" ? TIMEOUT : undefined) }), d = await stuck.limit(req);
  assert.deepEqual([d.ok, d.error], [false, "check_orders"]);
  assert.match(d.message, /THAT PART MAY BE OPEN WITH NO STOP/);
  const plain = world({ rule: first("entry", { fill: 0.02 }) }), e = await plain.limit({ price: 1020 });
  assert.deepEqual([e.status, e.filledQty, plain.x.waiting().length, e.warning], ["part_filled", 0.02, 1, NO_STOP]);
});

test("lost reply, no reply, and retries: one order, whatever happens", async () => {
  for (const extra of [{}, LSTOP]) for (const shape of ["root", "bare"]) {
    const w = world({ shape, rule: first("entry", { lost: true }) }), r = await w.limit(extra);
    assert.deepEqual([r.ok, r.status], [true, "resting"], r.message);
    for (const wait of [0, REPEAT_MS * 30]) {
      w.now += wait;
      if (shape === "bare" && extra.stopLoss && wait) continue; // no id on the row and the slot has turned: nothing to match on (said in the PR)
      const again = await w.limit(extra);
      assert.deepEqual([again.ok, again.alreadyPlaced, w.x.posts.length], [true, true, 1], `${shape} ${wait}: ${again.message}`);
    }
  }
  const never = world({ rule: first("entry", TIMEOUT) }), r = await never.limit(LSTOP);
  assert.deepEqual([r.ok, r.error], [false, "check_orders"]);
  assert.deepEqual([(await never.limit(LSTOP)).error, never.x.posts.length], ["still_checking", 1]);
  never.now += REPEAT_MS + 1;
  assert.equal((await never.limit(LSTOP)).status, "resting");
  const w = world(); await w.limit(LSTOP);
  assert.equal((await w.limit({ ...LSTOP, price: 890 })).alreadyPlaced, undefined, "another price is another order");
  assert.equal(w.x.waiting().length, 2);
  const unread = world({ rule: on("algos", TIMEOUT) });
  assert.deepEqual([(await unread.limit()).ok, unread.x.posts.length], [false, 0]);
});

test("reduceOnly limit waits as a way out, never bigger than the position", async () => {
  const w = world({ pos: 0.03 }), r = await w.limit({ side: "SELL", price: 1100, reduceOnly: true });
  assert.deepEqual([r.ok, r.status, w.x.posts[0].reduce_only, w.x.posts[0].order_quantity, r.warning], [true, "resting", true, 0.03, undefined], r.message);
});

// ── /order-status ──
test("order status: waiting, then filled with its stop on, or loudly without one", async () => {
  for (const shape of ["root", "nested"]) {
    const w = world({ shape }), { orderId } = await w.limit(LSTOP), a = await w.status(orderId);
    assert.deepEqual([a.ok, a.orderKind, a.status, a.executedQty, a.filled, a.cancelled, a.price, a.stop], [true, "bracket", "NEW", 0, false, false, 900, { state: "waiting", price: 850 }], a.message);
    const posts = w.x.posts.length, cancels = w.x.cancels.length;
    w.x.fillResting();
    const b = await w.status(orderId);
    assert.deepEqual([b.status, b.filled, b.executedQty, b.stop], ["FILLED", true, 0.055, { state: "on", price: 850 }], `${shape} ${b.message}`);
    w.x.algos = []; w.x.brackets[0].child_orders = [];
    const c = await w.status(orderId);
    assert.equal(c.stop.state, "not_seen");
    assert.match(c.message, /NO STOP SEEN on your BTC/);
    assert.deepEqual([w.x.posts.length, w.x.cancels.length], [posts, cancels], "reading never sends or cancels anything");
    w.x.pos = 0;
    assert.equal((await w.status(orderId)).stop.state, "closed");
  }
  const part = world(), { orderId } = await part.limit(LSTOP);
  part.x.fillResting(0.02);
  const p = await part.status(orderId);
  assert.deepEqual([p.status, p.executedQty, p.stop.state], ["PARTIAL_FILLED", 0.02, "not_seen"], "Orderly doesn't say a part fill is protected, so neither do we");
});

test("order status: a stop list that can't be read is 'not known', never 'no stop'", async () => {
  for (const which of ["POSITIONAL_TP_SL", "page=1"]) {
    let armed = false;
    const w = world({ rule: (k, qs) => (armed && k === "algos" && String(qs).includes(which) ? TIMEOUT : undefined) }), { orderId } = await w.limit(LSTOP);
    w.x.fillResting(); w.x.algos = []; w.x.brackets[0].child_orders = []; armed = true;
    const r = await w.status(orderId);
    assert.deepEqual([r.stop.state, /NO STOP SEEN/.test(r.message)], ["unread", false], `${which}: ${r.message}`);
  }
});

test("order status: a plain order as before, and what it won't guess", async () => {
  const w = world(), { orderId } = await w.limit(), r = await w.status(orderId);
  for (const k of ["orderId", "symbol", "status", "side", "type", "price", "quantity", "executedQty", "avgPrice", "filled", "cancelled", "raw"]) assert.ok(k in r, k);
  assert.deepEqual([r.orderKind, r.type, r.stop], ["limit", "LIMIT", null]);
  assert.deepEqual([(await w.status(999999)).status, (await w.status("abc")).error, (await w.status("")).error], [404, "bad_order_id", "orderId required"]);
  assert.equal((await world({ rule: on("order", TIMEOUT) }).status(100)).error, "orderly_unread");
  const two = world(); await two.limit(LSTOP);
  const id = two.x.brackets[0].algo_order_id;
  two.x.orders.push({ order_id: id, symbol: BTC, status: "NEW", side: "SELL", type: "LIMIT", price: 1200, quantity: 1, total_executed_quantity: 0 });
  assert.equal((await two.status(id)).error, "two_orders");
  assert.equal((await two.status(id, { orderKind: "bracket" })).orderKind, "bracket");
});

// ── /cancel ──
test("cancel takes the waiting order and its stop, and the same order can then be placed again", async () => {
  for (const extra of [{}, LSTOP]) for (const shape of ["root", "nested"]) {
    const w = world({ shape }), { orderId } = await w.limit(extra), r = await w.cancel(orderId);
    assert.deepEqual([r.ok, r.cancelled, r.filledQty, w.x.waiting().length, w.x.exits().length], [true, true, 0, 0, 0], `${shape} ${r.message}`);
    assert.match(r.message, /Cancelled\. Nothing filled/);
    assert.match((await w.cancel(orderId)).message, /already cancelled/);
    const again = await w.limit(extra);
    assert.deepEqual([again.status, again.alreadyPlaced, w.x.waiting().length], ["resting", undefined, 1], again.message);
  }
});

test("cancel never says done unless Orderly shows it done", async () => {
  for (const f of [REFUSED("busy"), TIMEOUT, GATEWAY]) for (const extra of [{}, LSTOP]) {
    const w = world({ rule: (k) => (k === "cancel" || k === "cancelAlgo" ? f : undefined) }), { orderId } = await w.limit(extra), r = await w.cancel(orderId);
    assert.deepEqual([r.ok, r.error, w.x.waiting().length], [false, "check_orders", 1], r.message);
    assert.match(r.message, /MAY STILL BE WAITING/);
  }
  const lost = world({ rule: on("cancel", { lost: true }) }), { orderId } = await lost.limit();
  assert.equal((await lost.cancel(orderId)).cancelled, true, "the reply was lost but the order reads cancelled");
});

test("the cancel race: it filled first", async () => {
  for (const extra of [{}, LSTOP]) {
    const w = world({ rule: (k) => (k === "cancel" || k === "cancelAlgo" ? { race: true } : undefined) }), { orderId } = await w.limit(extra), r = await w.cancel(orderId);
    assert.deepEqual([r.ok, r.error, r.cancelled, r.filledQty, w.x.pos], [false, "already_filled", false, 0.055, 0.055], r.message);
    assert.match(r.message, /filled before the cancel got there/);
    assert.equal(r.stop.state, extra.stopLoss ? "on" : "not_seen");
    assert.equal(w.x.posts.length, 1, "cancel never closes a position");
  }
  const lostStop = world({ rule: on("cancelAlgo", { race: true, dropStop: true }) }), { orderId } = await lostStop.limit(LSTOP), r = await lostStop.cancel(orderId);
  assert.deepEqual([r.error, r.stop.state], ["already_filled", "not_seen"], "if the cancel took the stop with it, that is said");
  assert.match(r.message, /NO STOP SEEN/);
});

test("cancelling a part-filled order says what filled and whether it has a stop", async () => {
  const w = world(), { orderId } = await w.limit(LSTOP);
  w.x.fillResting(0.02);
  const r = await w.cancel(orderId);
  assert.deepEqual([r.ok, r.cancelled, r.filledQty, r.stop, w.x.waiting().length, w.x.pos], [true, true, 0.02, { state: "on", price: 850 }, 0, 0.02], r.message);
  const bad = world({ rule: on("cancelAlgo", { dropStop: true }) }), b = await bad.limit(LSTOP);
  bad.x.fillResting(0.02);
  const c = await bad.cancel(b.orderId);
  assert.equal(c.stop.state, "not_seen");
  assert.match(c.message, /0\.02 BTC had already filled.*NO STOP SEEN/);
});

test("a stop left behind by a cancelled order is cancelled too, and said if it won't go", async () => {
  const w = world({ rule: first("cancelAlgo", { orphan: true }) }), { orderId } = await w.limit(LSTOP), r = await w.cancel(orderId);
  assert.deepEqual([r.cancelled, r.leftoverExit, w.x.exits().length], [true, undefined, 0], r.message);
  let n = 0;
  const stuck = world({ rule: (k) => (k !== "cancelAlgo" ? undefined : n++ ? TIMEOUT : { orphan: true }) }), b = await stuck.limit(LSTOP), c = await stuck.cancel(b.orderId);
  assert.deepEqual([c.cancelled, c.leftoverExit], [true, true], c.message);
  assert.match(c.message, /may still be listed under Open orders/);
});

test("another order's waiting stop is never counted as this fill's stop", async () => {
  const w = world({ shape: "nested" }), a = await w.limit();
  w.x.fillResting();
  await w.limit({ ...LSTOP, price: 890, notional: 60 });
  const r = await w.status(a.orderId);
  assert.equal(r.stop.state, "not_seen", r.message);
});

test("a stop still inside a waiting order isn't on, whatever its flags say", async () => {
  const w = world({ shape: "nested", flags: false }), a = await w.limit();
  w.x.fillResting();
  await w.limit({ ...LSTOP, price: 890, notional: 60 });
  assert.equal((await w.status(a.orderId)).stop.state, "not_seen");
  const part = world({ shape: "nested", flags: false, rule: first("entry", { fill: 0.02 }) }), b = await part.limit({ price: 1020, ...LSTOP });
  assert.equal(part.x.waiting().length, 0, `the rest is cancelled, not called protected: ${b.message}`);
});

test("the create reply's other layout is read too", async () => {
  const market = world({ created: "rows", shape: "bare", rule: on("byId", TIMEOUT) }), m = await market.trade(STOP);
  assert.deepEqual([m.ok, m.stop?.confirmed], [true, true], m.message);
  let posted = false;
  const w = world({ created: "rows", rule: (k) => { if (k === "entry") posted = true; return posted && ["algos", "orders", "byId"].includes(k) ? TIMEOUT : undefined; } }), r = await w.limit(LSTOP);
  assert.deepEqual([r.error, r.orderId], ["check_orders", w.x.brackets[0].algo_order_id], r.message);
});

test("cancel won't take a stop away, and the old call shape still works", async () => {
  const w = world(); await w.trade(STOP);
  const stopId = w.x.algos[0].algo_order_id, r = await w.cancel(stopId);
  assert.deepEqual([r.error, w.x.algos.length], ["not_an_order", 1]);
  const p = world(), { order } = await p.limit(), c = await p.post("cancel", { orderId: order.data.order_id, symbol: BTC });
  assert.deepEqual([c.ok, c.orderId], [true, order.data.order_id]);
  assert.equal((await p.post("cancel", { orderId: order.data.order_id }, { auth: {} })).status, 401);
});

// ── Found while cross-checking against what production reads ──
test("closing a position takes the stop of a FINISHED bracket with it, and leaves a waiting order's", async () => {
  for (const shape of ["root", "nested"]) {
    const w = world({ shape }); await w.trade(STOP); await w.limit(LSTOP);
    assert.equal((await w.close()).ok, true);
    assert.deepEqual([w.x.waiting().length, w.x.exits().length], [1, 1], `${shape}: only the waiting order's own stop stays`);
    assert.equal(w.x.exits()[0].root_algo_order_id, w.x.waiting()[0].algo_order_id);
  }
});

// ── Everything at once, for limit orders ──
test("600 seeded runs of limits, fills, cancels and faults: never two waiting, never flipped, never a false ok", async () => {
  const seen = {};
  for (let seed = 1; seed <= 600; seed++) {
    let a = seed * 0x9e3779b1 >>> 0;
    const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pick = (l) => l[Math.floor(rnd() * l.length)];
    const p = 0.05 + rnd() * 0.4, side = rnd() < 0.5 ? "BUY" : "SELL", dir = side === "BUY" ? 1 : -1, wantStop = rnd() < 0.75, marketable = rnd() < 0.4;
    let sent = false;
    const rule = (kind) => {
      if (rnd() > (sent || kind === "entry" ? p : p * 0.05)) return undefined;
      if (kind === "entry") { sent = true; return pick([TIMEOUT, REFUSED(), GATEWAY, HTML, { lost: true }, { kill: true }, { fill: 0.02 }, { lost: true, fill: 0.02 }, { noStop: true }, { noStop: true, lost: true }, { hideStop: true }]); }
      if (kind === "close") return pick([TIMEOUT, REFUSED(), GATEWAY, { lost: true }, { fill: 0.01 }]);
      if (kind === "cancel" || kind === "cancelAlgo") return pick([TIMEOUT, REFUSED(), GATEWAY, { lost: true }, { race: true }, { race: 0.01 }, { dropStop: true }]);
      return pick([TIMEOUT, GATEWAY, HTML, REFUSED("rate limit")]);
    };
    const w = world({ rule, shape: pick(["root", "nested"]), created: pick(["id", "rows"]), armPartial: rnd() < 0.5, flags: rnd() < 0.5 });
    const price = marketable ? (dir > 0 ? 1020 : 980) : dir > 0 ? 900 : 1100;
    const req = { side, price, ...(wantStop ? { stopLoss: dir > 0 ? 850 : 1150 } : {}) };
    let id = null;
    for (let n = 0; n < 6; n++) {
      const act = id === null ? "place" : pick(["place", "status", "cancel", "cancel", "fill", "place"]);
      if (act === "fill") { w.x.fillResting(rnd() < 0.5 ? 0.01 : undefined); continue; }
      const posts = w.x.posts.length, pos = w.x.pos, waited = w.x.waiting().length, filledBefore = w.x.entries().length;
      const r = act === "place" ? await w.limit(req) : act === "status" ? await w.status(id) : await w.cancel(id);
      const at = `seed ${seed} step ${n} ${act}: ${r.error ?? "ok"} pos ${w.x.pos} waiting ${w.x.waiting().length} · ${r.message}`;
      seen[`${act}:${r.error ?? (act === "place" ? r.status : "ok")}`] = 1;
      if (r.orderId && act === "place") id = r.orderId;
      assert.ok(dir * w.x.pos > -1e-9, `flipped · ${at}`);
      for (const o of w.x.posts.slice(1)) if (o.side !== side) assert.equal(o.reduce_only, true, at);
      if (act !== "place") assert.equal(w.x.posts.length, posts, `${act} sent an order · ${at}`);
      if (act === "status") assert.deepEqual([w.x.pos, w.x.waiting().length], [pos, waited], at);
      assert.ok(w.x.waiting().length <= 1, `two waiting at once · ${at}`);
      if (act === "place" && r.ok && !r.alreadyPlaced && r.status === "resting") {
        assert.equal(w.x.waiting().length, 1, at);
        if (wantStop) assert.ok(w.x.exits().some((g) => !g.hidden && g.child_orders.some((c) => c.algo_type === "STOP_LOSS")), `waiting with no stop · ${at}`);
      }
      if (act === "place" && r.ok && wantStop && w.x.pos > 0 === dir > 0 && r.stop?.confirmed) assert.ok(w.x.exits().some((g) => !g.hidden && g.armed !== false), `said on, isn't · ${at}`);
      if (act === "place" && /^Nothing was placed/.test(r.message)) assert.equal(w.x.entries().length, filledBefore, `filled after all · ${at}`);
      if (act === "cancel" && r.ok && r.cancelled) assert.equal(w.x.waiting().filter((o) => (o.order_id ?? o.algo_order_id) === id).length, 0, `still waiting · ${at}`);
      w.now += 30_000;
    }
  }
  for (const k of ["place:resting", "place:part_filled", "place:check_orders", "place:order_rejected", "place:not_filled", "place:stop_not_attached", "place:closed_no_stop", "place:still_checking", "cancel:ok", "cancel:check_orders", "cancel:already_filled"]) assert.ok(seen[k], `never reached: ${k} (${Object.keys(seen)})`);
});
