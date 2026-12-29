// The go-live check and starting by name on the DEPLOYED worker (index.js, whole) against a stand-in Orderly (borst 2026-12-27).
// Real sessions, real confirmation signatures, a real Ed25519 check on every signed read. No network: anything not expected here throws.
import test from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { AsyncLocalStorage } from "node:async_hooks";
import bs58 from "bs58";
import { privateKeyToAccount } from "viem/accounts";
import { NexusLock } from "./lock.mjs";
import { newKeyMaterial, addKeyMessage, keyRecord, V2_KEY } from "./v2Keys.mjs";
import { aesGcmEncrypt } from "./seedVault.mjs";
import { newTradingSession } from "../../app/lib/tradingSession.mjs";
import { armingStamp, scaledDailyLoss } from "../../app/lib/liveArming.mjs";
import { HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { defaultPicks, forkAgentConfig, forkCoins } from "../../app/lib/forkConfig.mjs";
import { STRATEGIES } from "../../app/lib/agentSentence.mjs";
import { READ_MS, runLiveCheck } from "./liveCheck.mjs";
import { onto } from "../../app/lib/strategyStart.mjs";

// The one thing node can't load is the card renderer's wasm, which nothing here draws with.
registerHooks({ resolve: (s, c, next) => (s.endsWith(".wasm") ? { url: "stub:wasm", shortCircuit: true } : next(s, c)), load: (u, c, next) => (u === "stub:wasm" ? { format: "module", source: "export default {}", shortCircuit: true } : next(u, c)) });
const { default: worker } = await import("./index.js");

// Many worlds at once: each request meets its own stand-in Orderly.
const here = new AsyncLocalStorage();
globalThis.fetch = async (u, init = {}) => {
  const url = new URL(String(u)), x = here.getStore();
  if (url.host === "ws-evm.orderly.org") return { webSocket: x.socket() };
  if (url.host !== "api-evm.orderly.org") throw new Error(`outside request ${url.host}`);
  return new Response(JSON.stringify(x.http(url, init)));
};
console.log = console.error = console.warn = () => {};

const owner = privateKeyToAccount("0x" + "a1".repeat(32)), A = owner.address.toLowerCase(), other = privateKeyToAccount("0x" + "b2".repeat(32));
const ENC = Buffer.alloc(32, 9).toString("base64"), BTC = "PERP_BTC_USDC", ETH = "PERP_ETH_USDC", SOL = "PERP_SOL_USDC";
const LIVE = { mode: "AUTONOMOUS", signalMode: "FUNDING_ONLY", symbols: [BTC, SOL], capitalPerTrade: 50, leverage: 5, tpPercent: 3, slPercent: 2, maxHoldHours: 24, maxDailyLossUsdc: 20, maxTradesPerDay: 5 };
const MARKS = { [BTC]: 100_000, [ETH]: 2000, [SOL]: 100 };
const OLD_SIG = await owner.signMessage({ message: "nexus-trading-key-v1" });

function orderly() {
  const x = { free: 500, scope: "read,trading", status: "ACTIVE", expiration: Date.now() + 20 * 86_400_000, info: {}, row: {}, bookMid: {}, gone: [], down: null, calls: [], listed: new Set(), badSig: 0 };
  const names = [BTC, ETH, SOL, ...Array.from({ length: 60 }, (_, i) => `PERP_C${i}_USDC`)], ok = (data) => ({ success: true, data });
  const rows = (f) => ({ rows: names.filter((s) => !x.gone.includes(s)).map(f) });
  x.http = (url, init) => {
    const path = url.pathname + url.search, h = new Headers(init.headers), method = init.method || "GET";
    x.calls.push(`${method} ${url.pathname}`);
    if (x.down === "all" || x.down === url.pathname) throw new Error("no answer");
    if (h.get("orderly-key")) {
      const raw = bs58.decode(h.get("orderly-key").slice(8)), key = createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]), format: "der", type: "spki" });
      if (!verify(null, Buffer.from(`${h.get("orderly-timestamp")}${method}${path}`), key, Buffer.from(h.get("orderly-signature"), "base64url"))) x.badSig++;
    }
    if (url.pathname === "/v1/get_orderly_key") return x.listed.has(url.searchParams.get("orderly_key")) ? ok({ orderly_key: "k", key_status: x.status, scope: x.scope, expiration: x.expiration }) : { success: false, code: -1607, message: "Account not found." };
    if (url.pathname === "/v1/positions" && h.get("orderly-key")) return ok({ free_collateral: x.free, total_collateral_value: x.free, rows: [] });
    if (url.pathname === "/v1/public/info") return ok(rows((symbol) => ({ symbol, status: "ACTIVE", base_tick: 0.00001, base_min: 0.00001, min_notional: 10, base_imr: 0.02, ...x.info[symbol] })));
    if (url.pathname === "/v1/public/futures") return ok(rows((symbol) => ({ symbol, mark_price: MARKS[symbol] ?? 1, index_price: MARKS[symbol] ?? 1, "24h_amount": 5e6, ...x.row[symbol] })));
    if (url.pathname.startsWith("/v1/orderbook/") && h.get("orderly-key")) { const b = x.book(url.pathname.split("/").at(-1)), side = (l) => l.map(([price, quantity]) => ({ price, quantity })); return ok({ bids: side(b.bids), asks: side(b.asks) }); }
    throw new Error(`unexpected ${method} ${path}`);
  };
  x.book = (s) => { const mid = (MARKS[s] ?? 1) * (1 + (x.bookMid[s] || 0) / 10_000), side = (d) => [1, 2, 3].map((i) => [mid * (1 + d * i * 0.0001), 1e6 / mid]); return { bids: side(-1), asks: side(1) }; };
  x.socket = () => {
    x.calls.push("WS"); if (x.down === "all" || x.down === "ws") throw new Error("no socket");
    const on = {};
    return { accept() {}, close() {}, addEventListener: (k, f) => { on[k] = f; }, send: (raw) => { const m = JSON.parse(raw), symbol = m.params.symbol; queueMicrotask(() => on.message({ data: JSON.stringify(x.gone.includes(symbol) ? { id: m.id, success: false } : { id: m.id, event: "request", data: { symbol, ...x.book(symbol) } }) })); } };
  };
  return x;
}

async function world({ v2 = true, agentKey = null, config = null, state = null } = {}) {
  const m = new Map(), writes = [], x = orderly(), locks = new Map();
  const kv = { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { writes.push(k); m.set(k, v); }, delete: async (k) => { writes.push(`-${k}`); m.delete(k); }, list: async () => ({ keys: [], list_complete: true }) };
  const ns = { idFromName: (k) => k, get: (k) => { if (!locks.has(k)) { const s = new Map(); locks.set(k, new NexusLock({ storage: { get: async (a) => s.get(a), put: async (a, b) => void s.set(a, b), delete: async (a) => void s.delete(a) } })); } return { fetch: async (u, i) => locks.get(k).fetch(new Request(u, i)) }; } };
  const w = { x, m, writes, env: { NEXUS_AGENT: kv, LAB_STORE: kv, NEXUS_LOCK: ns, AUTH_V2_KEYS: "true", AGENT_ENC_KEY: ENC } };
  const mat = await newKeyMaterial();
  w.key = mat; x.listed.add(mat.orderlyKey);
  if (v2) m.set(V2_KEY(A), JSON.stringify(keyRecord({ sealed: await aesGcmEncrypt(mat.secret, ENC), accountId: "0xacc", message: addKeyMessage({ orderlyKey: mat.orderlyKey }) })));
  if (agentKey) m.set(`agent:key:${A}`, JSON.stringify(agentKey));
  if (config) m.set(`agent:config:${A}`, JSON.stringify(config));
  if (state) m.set(`agent:state:${A}`, JSON.stringify(state));
  const s = newTradingSession({ address: A }), session = { session: s.session, issued: s.issued, expires: s.expires, sig: await owner.signMessage({ message: s.message }) };
  w.call = async (method, path, body, auth = { session }) => {
    return here.run(x, async () => {
      const r = await worker.fetch(new Request(`https://og.nexustradinglabs.com/agent/${path}`, { method, headers: { "Content-Type": "application/json", Origin: "https://trade.nexustradinglabs.com" }, body: method === "GET" ? undefined : JSON.stringify({ ...body, ...auth }) }), w.env, { waitUntil() {} });
      return { status: r.status, body: await r.json() };
    });
  };
  /** The Lab's own two steps: send, and when the server asks for the confirmation, sign it and send again. */
  w.live = async (method, path, body, action) => {
    const r = await w.call(method, path, body);
    if (r.body.error !== "challenge_required") return { ...r, asked: false };
    const c = await worker.fetch(new Request(`https://og.nexustradinglabs.com/auth/challenge?wallet=${A}&action=${action}`, { headers: { "CF-Connecting-IP": crypto.randomUUID() } }), w.env, { waitUntil() {} }).then((q) => q.json());
    return { ...(await w.call(method, path, { ...body, nonce: c.nonce, v2Sig: await owner.signMessage({ message: c.challenge }) })), asked: true };
  };
  w.agent = () => Object.fromEntries([...m].filter(([k]) => k.startsWith("agent:")));
  w.config = () => JSON.parse(m.get(`agent:config:${A}`) ?? "null");
  return w;
}
const golive = (config) => ({ config, confirm: "GO LIVE", armingStamp: armingStamp(config) });
const paper = { ...LIVE, mode: "PAPER" }, on = { active: true, last_reset: 1 };
const order = { mode: "AUTONOMOUS", confirm: "GO LIVE", directive: { symbol: BTC, direction: "LONG", entryPrice: 100_000, stopLoss: 98_000, takeProfit1: 104_000 } };
/** Every way an agent starts placing real orders: [name, world, request]. */
const WAYS = [
  ["activate", {}, (w) => w.live("PUT", A, golive(LIVE), "agent.activate")],
  ["restart", { config: LIVE, state: { active: false } }, (w) => w.live("PUT", A, golive(LIVE), "agent.activate")],
  ["save", { config: paper, state: on }, (w) => w.live("PUT", `${A}/config`, golive(LIVE), "agent.config")],
  ["chat", {}, (w) => w.live("POST", `${A}/bankr/activate`, { mode: "AUTONOMOUS", confirm: "GO LIVE", config: LIVE }, "agent.activate")],
  ["chat mode", { config: paper, state: on }, (w) => w.live("POST", `${A}/bankr/mode`, { mode: "AUTONOMOUS", confirm: "GO LIVE" }, "agent.mode")],
  ["direct order", { config: LIVE, state: { active: false } }, (w) => w.live("POST", `${A}/directive`, order, "agent.activate")],
];

test("live-check: a plain answer to all of it, and nothing is switched on", async () => {
  const w = await world({ config: LIVE }), r = await w.call("POST", `${A}/live-check`, {});
  assert.equal(r.status, 200); assert.equal(r.body.ready, true);
  assert.deepEqual(r.body.items.map((i) => `${i.id} ${i.status}`), ["settings pass", "key pass", "funds pass", "market pass", "price pass"]);
  assert.equal(r.body.items[2].line, "You have $500 free on Orderly. That covers $50 margin for a trade plus the $20 daily loss limit.");
  assert.equal(r.body.items[3].line, "BTC and SOL are open, with enough trading and a deep enough order book.");
  assert.deepEqual(w.writes, []); assert.equal(w.x.badSig, 0); assert.ok(w.x.calls.every((c) => /^GET |^WS$/.test(c)), "only ever reads");
  assert.ok(!JSON.stringify(r.body).includes(w.key.secret) && !JSON.stringify(r.body).includes("0xacc"));
  // what-if settings ride over the saved ones, and are not saved
  const more = await w.call("POST", `${A}/live-check`, { config: { capitalPerTrade: 600 } });
  assert.equal(more.body.ready, false); assert.match(more.body.items.find((i) => i.id === "funds").line, /^You have \$500 free on Orderly\. This needs \$620: \$600 margin for a trade plus the \$20 daily loss limit\. Add funds, or lower one of them\.$/);
  assert.deepEqual(w.writes, []);
});
test("live-check with probe: one read for an order that never was, raw, and nothing else changes", async () => {
  const w = await world({ config: LIVE }), inner = w.x.http, asked = []; w.x.http = (url, init) => { if (!url.pathname.startsWith("/v1/client/order/")) return inner(url, init); asked.push(`${init.method || "GET"} ${url.pathname}`); return { success: false, code: -1006, message: "The data does not exist." }; };
  const plain = await w.call("POST", `${A}/live-check`, {}); assert.equal(plain.body.probe, undefined); assert.deepEqual(asked, []);
  const r = await w.call("POST", `${A}/live-check`, { probe: true }); assert.deepEqual(asked, ["GET /v1/client/order/nexus-probe-nonexistent-0"]);
  assert.equal(r.body.probe.known, "missing"); assert.equal(r.body.probe.code, -1006); assert.equal(r.body.ready, true); assert.deepEqual(w.writes, []);
  assert.equal((await w.call("POST", `${A}/live-check`, { probe: true }, {})).status, 401); assert.equal(asked.length, 1);
  const none = await world({ v2: false, config: LIVE }); assert.equal((await none.call("POST", `${A}/live-check`, { probe: true })).body.probe, null);
});
test("live-check: for the owner only, and a balance never reaches a public page", async () => {
  const w = await world({ config: LIVE });
  assert.equal((await w.call("POST", `${A}/live-check`, {}, {})).status, 401);
  assert.equal((await w.call("POST", `${A}/live-check`, {}, { walletSig: await other.signMessage({ message: "nexus-trading-key-v1" }) })).status, 401);
  assert.deepEqual(w.x.calls, [], "Orderly isn't asked for a stranger");
  assert.doesNotMatch(JSON.stringify((await w.call("GET", `${A}/preflight`)).body), /free on Orderly/);
  assert.equal((await (await world()).call("POST", `${A}/live-check`, {})).body.error, "no_agent");
});
test("live-check with no key yet still answers about the markets, and says what it couldn't see", async () => {
  const w = await world({ v2: false, config: LIVE }), r = (await w.call("POST", `${A}/live-check`, {})).body;
  assert.equal(r.ready, false);
  assert.deepEqual(r.items.map((i) => `${i.id} ${i.status}`), ["settings pass", "key block", "funds warn", "market pass", "price pass"]);
  const p = (await (await world({ config: { ...forkAgentConfig("quiet_reclaim", defaultPicks("quiet_reclaim")).config } })).call("POST", `${A}/live-check`, {})).body;
  assert.doesNotMatch(p.items[0].line, /Paper and Dry run only/); assert.equal(p.ready, false);
  const o = (await (await world({ config: { ...LIVE, signalMode: "OI_DIV_4H" } })).call("POST", `${A}/live-check`, {})).body;
  assert.match(o.items[0].line, /Paper and Dry run only/); assert.equal(o.ready, false);
});

test("every way to go live works when the check passes, after one confirmation", async () => {
  for (const [name, setup, go] of WAYS) {
    const w = await world(setup), r = await go(w);
    assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.body)}`); assert.equal(r.asked, true, name);
    assert.equal(w.config().mode, "AUTONOMOUS", name); assert.deepEqual(JSON.parse(w.m.get(`agent:key:${A}`)).ref, "v2key", `${name}: the key is linked`);
    assert.equal(w.x.badSig, 0, name);
  }
});
test("every way to go live is stopped by each block, before a signature is asked for and with nothing written", async () => {
  const faults = {
    "can withdraw": [(x) => { x.scope = "read,trading,asset"; }, /can do more than trade \(read, trading, asset\)/],
    "read only": [(x) => { x.scope = "read"; }, /can’t place orders/],
    "gone from Orderly": [(x) => { x.listed.clear(); }, /doesn’t list your trading key as active/],
    "expired there": [(x) => { x.expiration = Date.now() - 1; }, /has expired/],
    "no answer about the key": [(x) => { x.down = "/v1/get_orderly_key"; }, /didn’t answer about your trading key/],
    "too little money": [(x) => { x.free = 69.99; }, /You have \$69\.99 free on Orderly\. This needs \$70/],
    "balance unread": [(x) => { x.down = "/v1/positions"; }, /balance on Orderly couldn’t be read/],
    "no market fit": [(x) => { x.row = { [BTC]: { "24h_amount": 900 }, [SOL]: { "24h_amount": 900 } }; }, /Only \$900 of BTC traded in 24 hours; the agent needs \$10,000\./],
    "not listed": [(x) => { x.gone = [SOL]; x.info = { [BTC]: { status: "SUSPENDED" } }; }, /BTC isn’t open for trading on Orderly\./],
    "prices unread": [(x) => { x.down = "/v1/public/futures"; }, /BTC’s price couldn’t be checked\. Try again in a minute\./],
  };
  const real = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => real(f, ms >= 4000 ? ms : 0, ...a); // the reads' own waits between tries
  try {
    await Promise.all(WAYS.flatMap(([name, setup, go]) => Object.entries(faults).map(async ([what, [set, says]]) => {
      const w = await world(setup), at = `${name}, ${what}`; set(w.x);
      const before = JSON.stringify(w.agent()), r = await go(w);
      assert.equal(r.status, 409, at); assert.equal(r.body.error, "live_check_failed", at); assert.equal(r.asked, false, at);
      assert.match(r.body.hint, /^Nothing was changed\. /, at); assert.match(r.body.hint, says, at);
      assert.doesNotMatch(r.body.hint, /[a-z]_[a-z]|undefined|NaN|null/, at);
      assert.equal(JSON.stringify(w.agent()), before, at);
    })));
  } finally { globalThis.setTimeout = real; }
});
test("a warning never stops anyone: one coin gone, or a price gap that could pause the agent", async () => {
  const w = await world(); w.x.gone = [SOL]; w.x.bookMid = { [BTC]: 42 };
  const r = await w.live("PUT", A, golive(LIVE), "agent.activate"); assert.equal(r.status, 200, JSON.stringify(r.body));
  const c = (await w.call("POST", `${A}/live-check`, {})).body;
  assert.equal(c.ready, true);
  assert.equal(c.items.find((i) => i.id === "market" && i.status === "warn").line, "SOL isn’t listed on Orderly. The agent skips it until that changes.");
  const p = c.items.find((i) => i.id === "price"); assert.equal(p.status, "warn"); assert.equal(p.n.gapBps, 42);
  assert.equal(p.line, "BTC’s order book sits 0.42% above Orderly’s price: buying $250 would fill about 0.43% worse than that price. 3 of 5 fills 0.3% or more worse pause the agent.");
});
test("an Orderly that never answers ends in a plain no, inside the Lab's 20 seconds", async () => {
  const hang = (signal) => new Promise((_, no) => signal?.addEventListener("abort", () => no(signal.reason)));
  const real = globalThis.fetch, awake = setInterval(() => {}, 50); globalThis.fetch = (u, i) => hang(i?.signal); // node may exit under a bare AbortSignal.timeout
  try {
    const t = Date.now(), r = await runLiveCheck({ config: LIVE, creds: { secret: (await newKeyMaterial()).secret, accountId: "0xacc", v: 1 } }, { readMs: 100 });
    assert.equal(r.ready, false); assert.ok(r.items.every((i) => i.status === "block" && /couldn’t be|didn’t answer/.test(i.line)), JSON.stringify(r.items));
    // the limits run one after another at most: two tries, then one try at the books
    assert.ok(Date.now() - t < 100 * 3 + 2500, String(Date.now() - t)); assert.ok(READ_MS * 3 + 2500 < 20_000);
  } finally { globalThis.fetch = real; clearInterval(awake); }
});
test("the public socket down: the books are read with the agent's own key instead", async () => {
  const w = await world({ config: LIVE }); w.x.down = "ws";
  const c = (await w.call("POST", `${A}/live-check`, {})).body;
  assert.equal(c.ready, true); assert.ok(w.x.calls.includes(`GET /v1/orderbook/${BTC}`)); assert.equal(w.x.badSig, 0);
});
test("a wallet still on the old signature is asked the same, about the key that signature makes", async () => {
  const derived = await newKeyMaterial({ randomBytes: () => new Uint8Array(0) }).catch(() => null); assert.equal(derived, null);
  const seed = new Uint8Array(await crypto.subtle.digest("SHA-256", Buffer.from(OLD_SIG.slice(2), "hex"))), mat = await newKeyMaterial({ randomBytes: () => seed });
  for (const known of [true, false]) {
    const w = await world({ v2: false }); w.x.listed = new Set(known ? [mat.orderlyKey] : []);
    w.m.set(`user:${A}`, JSON.stringify({ accountId: "0xacc" }));
    const r = await w.call("POST", `${A}/bankr/activate`, { mode: "AUTONOMOUS", confirm: "GO LIVE", config: LIVE }, { walletSig: OLD_SIG });
    if (known) { assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(w.config().mode, "AUTONOMOUS"); }
    else { assert.equal(r.body.error, "live_check_failed"); assert.deepEqual(w.agent(), {}); }
    const put = await w.call("PUT", A, { ...golive(LIVE), tradingKey: mat.secret, accountId: "0xacc" }, { walletSig: OLD_SIG });
    assert.equal(put.status, 200 + (known ? 0 : 209), JSON.stringify(put.body));
  }
});
test("less risk, Assisted, Paper, Dry run, KILL and DEACTIVATE never wait for Orderly", async () => {
  const running = { config: LIVE, state: on, agentKey: { v: 2, ref: "v2key" } }, dry = { ...LIVE, mode: "dry_run" };
  const steps = [
    ["lower size", "PUT", `${A}/config`, golive({ ...LIVE, capitalPerTrade: 20, maxDailyLossUsdc: 10 })],
    ["fewer coins", "PUT", `${A}/config`, golive({ ...LIVE, symbols: [BTC] })],
    ["Assisted", "PUT", `${A}/config`, { config: { ...LIVE, mode: "ASSISTED" } }], ["Assisted by chat", "POST", `${A}/bankr/mode`, { mode: "ASSISTED" }],
    ["Paper", "PUT", A, { config: paper }], ["Dry run", "PUT", A, { config: dry }],
    ["a paper order", "POST", `${A}/directive`, { ...order, mode: "PAPER" }], ["a dry order", "POST", `${A}/directive`, { ...order, mode: "dry_run" }],
    ["KILL", "POST", `${A}/kill`, {}], ["DEACTIVATE", "DELETE", A, {}],
  ];
  for (const [name, method, path, body] of steps) {
    const w = await world(running); w.x.down = "all"; w.x.free = 0;
    const r = await w.call(method, path, body);
    assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.body)}`); assert.deepEqual(w.x.calls, [], name);
  }
  const w = await world(running); w.x.free = 0; // more risk is asked
  assert.equal((await w.live("PUT", `${A}/config`, golive({ ...LIVE, capitalPerTrade: 60 }), "agent.config")).body.error, "live_check_failed");
  const off = await world({ config: paper, state: { active: false } }); off.x.down = "all"; // editing an agent that is off switches nothing on
  assert.equal((await off.live("PUT", `${A}/config`, golive(LIVE), "agent.config")).status, 200); assert.equal(off.m.has(`agent:key:${A}`), false);
});
test("Save from Paper to live with no key set up says so, and stays on Paper", async () => {
  const w = await world({ v2: false, config: paper, state: on }), r = await w.call("PUT", `${A}/config`, golive(LIVE));
  assert.equal(r.status, 409); assert.equal(r.body.error, "key_required"); assert.match(r.body.hint, /Settings → Trading key/); assert.equal(w.config().mode, "PAPER");
});
test("an agent holding its own live trade: that margin is already paid, and a thin balance only warns", async () => {
  const w = await world({ config: LIVE, state: { active: true, current_position: { symbol: BTC, direction: "LONG", paper: false } } }); w.x.free = 15;
  const f = (await w.call("POST", `${A}/live-check`, {})).body.items.find((i) => i.id === "funds");
  assert.equal(f.status, "warn"); assert.equal(f.line, "You have $15 free on Orderly. This needs $20: the $20 daily loss limit. Add funds, or lower it.");
});

// ── Start by name ────────────────────────────────────────────────────────────────────────────────────────────────────────────
test("every running strategy starts by its name and by its slug, as exactly what the sheet stores", async () => {
  for (const s of STRATEGIES.filter((q) => !q.stopped)) for (const mode of ["paper", "dry run"]) {
    const saved = { ...LIVE, invertSignal: true, exitContract: "R_CONTRACT", maxDailyLossR: 3, basisConfirm: "SMART", callbackUrl: "", autocopy: { enabled: true, leaders: [] } };
    const a = await world({ config: saved, state: { active: false } }), b = await world({ config: saved, state: { active: false } });
    const picks = { ...defaultPicks(s.id), mode: mode === "paper" ? "PAPER" : "dry_run" };
    const r = await a.call("POST", `${A}/start`, { strategy: mode === "paper" ? s.name : s.id, mode });
    assert.equal(r.status, 200, `${s.id} ${mode}: ${JSON.stringify(r.body)}`);
    assert.equal((await b.call("PUT", A, { config: onto(saved, forkAgentConfig(s.id, picks).config) })).status, 200);
    assert.deepEqual(a.config(), b.config(), s.id); assert.equal(a.config().mode, picks.mode); assert.equal(a.config().invertSignal, false);
    assert.equal(JSON.parse(a.m.get(`agent:state:${A}`)).active, true); assert.deepEqual(JSON.parse(a.m.get("agent:users")), [A]);
    assert.equal(a.m.has(`agent:key:${A}`), false); assert.deepEqual(a.x.calls, [], "Orderly isn't asked");
    assert.equal(r.body.started.strategy, s.id); assert.doesNotMatch(r.body.message, /[a-z]_[a-z]|undefined|NaN/);
  }
});
test("size and coins of your own make it a fork, whose start only the server sets", async () => {
  const w = await world(), t = Date.now();
  const r = await w.call("POST", `${A}/start`, { strategy: "Quiet reclaim", mode: "dry_run", margin: 50, leverage: "3", coins: ["eth", "PERP_BTC_USDC"] });
  assert.equal(r.status, 200, JSON.stringify(r.body)); const c = w.config();
  assert.deepEqual([c.mode, c.read, c.capitalPerTrade, c.leverage, c.symbols], ["dry_run", "quiet_reclaim", 50, 3, [ETH, BTC]]);
  assert.equal(c.fork.of, "quiet_reclaim"); assert.ok(c.fork.at >= t); assert.equal(c.autocopy, undefined);
  assert.equal(r.body.message, "Your version of Quiet reclaim is on, as a dry run: ETH, BTC, $150 a trade. No real orders."); assert.equal(r.body.started.fork, true);
});
test("nothing said to it can make it live, and nothing it refuses changes anything", async () => {
  const ask = (o) => ({ strategy: "quiet_reclaim", ...o });
  const refused = [
    ...["live", "LIVE", "AUTONOMOUS", "assisted", "ASSISTED", "autonomous", "Go live", "shadow", 1, true, ["PAPER", "live"], { a: 1 }].map((mode) => [ask({ mode }), "paper_and_dry_only"]),
    ...[{ config: LIVE }, { confirm: "GO LIVE" }, { tradingKey: "k" }, { margn: 20 }, { size: 5 }, { fork: { of: "x", at: 1 } }, { symbols: [BTC] }].map((o) => [ask(o), "unknown_field"]),
    [{}, "strategy_required"], [{ strategy: 7 }, "strategy_required"], [{ strategy: "x".repeat(500) }, "strategy_required"], [{ strategy: "moon rocket" }, "unknown_strategy"], [{ strategy: "__proto__" }, "unknown_strategy"], [{ strategy: "constructor" }, "unknown_strategy"],
    [{ strategy: "reclaim" }, "which_strategy"], [{ strategy: "quiet reclaim live on SOL" }, "which_strategy"], [{ strategy: "quiet reclaim, rsi reset" }, "which_strategy"], [{ strategy: "xs_regime_momo" }, "strategy_stopped"], [{ strategy: "Relative momentum" }, "strategy_stopped"],
    [ask({ coins: ["DOGE"] }), "coin_not_offered"], [{ strategy: "rsi reset", coins: "WLD" }, "coin_not_offered"], [ask({ coins: [] }), "cant_run"], [ask({ coins: 5 }), "bad_coins"], [ask({ coins: [{}] }), "bad_coins"],
    ...[0, -5, 9, 1001, "lots", NaN, "1e3", {}].map((margin) => [ask({ margin }), margin !== margin ? null : "cant_run"]), ...[0, 11, 2.5, "3x", -1].map((leverage) => [ask({ leverage }), "cant_run"]), [ask({ margin: 10, leverage: 1 }), "cant_run"],
  ];
  const w = await world({ config: paper, state: { active: false } }), before = JSON.stringify([...w.m]);
  for (const [body, error] of refused) {
    if (!error) continue; // NaN doesn't survive JSON
    const r = await w.call("POST", `${A}/start`, body), at = JSON.stringify(body).slice(0, 80);
    assert.ok(r.status >= 400 && r.status < 500, at); assert.equal(r.body.error, error, `${at} ${JSON.stringify(r.body)}`);
    assert.ok(r.body.hint.length > 10 && !/undefined|NaN|\[object/.test(r.body.hint), `${at}: ${r.body.hint}`);
  }
  assert.equal(JSON.stringify([...w.m]), before); assert.deepEqual(w.x.calls, []);
});
test("it never takes over a live agent, an open trade, a kill still closing or a house run, and only its owner can ask", async () => {
  const body = { strategy: "quiet_reclaim" }, start = async (setup, auth, path = A) => { const w = await world(setup), was = JSON.stringify([...w.m]); const r = await w.call("POST", `${path}/start`, body, auth); return { error: r.body.error, hint: r.body.hint, status: r.status, same: JSON.stringify([...w.m]) === was }; };
  for (const mode of ["AUTONOMOUS", "ASSISTED"]) assert.deepEqual(Object.values(await start({ config: { ...LIVE, mode }, state: on })), ["agent_is_live", "Your agent is live, so nothing was started. Deactivate it first.", 409, true]);
  for (const paperTrade of [true, false]) { const r = await start({ config: paper, state: { active: true, current_position: { symbol: ETH, direction: "SHORT", paper: paperTrade } } }); assert.equal(r.error, "trade_open"); assert.match(r.hint, /open short on ETH/); assert.equal(r.same, true); }
  const k = await world(); k.m.set(`agent:kill:${A}`, "1"); assert.equal((await k.call("POST", `${A}/start`, body)).body.error, "kill_pending"); assert.equal(k.config(), null);
  const house = await start({}, undefined, Object.values(HOUSE_PAPER_IDS)[0]); assert.equal(house.error, "house_paper_readonly"); assert.equal(house.same, true);
  assert.equal((await start({}, {})).status, 401); assert.equal((await start({}, { walletSig: await other.signMessage({ message: "nexus-trading-key-v1" }) })).status, 401);
  const bad = await world({ config: paper }); bad.m.set(`agent:state:${A}`, "{not json"); assert.equal((await bad.call("POST", `${A}/start`, body)).body.error, "agent_unread");
  const old = await world(); assert.equal((await old.call("POST", `${A}/start`, body, { walletSig: OLD_SIG })).status, 200, "a chat still on the old signature"); assert.equal(old.config().mode, "PAPER");
  // stopped while live: starting on paper is fine, and the live settings are gone
  const off = await world({ config: LIVE, state: { active: false } }); assert.equal((await off.call("POST", `${A}/start`, body)).status, 200); assert.equal(off.config().mode, "PAPER");
});
test("start writes nothing by itself: it goes on through PUT /agent, the one way an agent is switched on", () => {
  const route = readFileSync(new URL("./routes-start.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(route, /\.put\(|\.delete\(|AUTONOMOUS/); assert.ok(forkCoins("quiet_reclaim").own.length === 3);
});

// /proof strategies are open for Assisted and Live (borst 2026-12-29): a key and a session are still required.
// The go-live box scales the flat default to the $500 test account before it sends (liveArming.mjs scaledDailyLoss).
const proof = (id, mode) => { const c = forkAgentConfig(id, defaultPicks(id)).config; return { ...c, maxDailyLossUsdc: scaledDailyLoss(c.maxDailyLossUsdc, 500), mode, symbols: [BTC, SOL] }; };
test("the flat daily loss default scales to the balance; a chosen limit stays", () => {
  assert.equal(scaledDailyLoss(1000, 500), 100);
  assert.equal(scaledDailyLoss(1000, 100_000), 1000);
  assert.equal(scaledDailyLoss(250, 500), 250);
  assert.equal(scaledDailyLoss(1000, undefined), 1000);
});
const start = (w, config) => w.live("PUT", A, config.mode === "AUTONOMOUS" ? golive(config) : { config }, "agent.activate");
for (const id of ["oi_coil_break", "basis_fade", "oi_flush_snap"]) for (const mode of ["ASSISTED", "AUTONOMOUS"]) {
  test("/proof " + id + " in " + mode + ": activates with a key, fails closed without one or without a session", async () => {
    const ok = await world(), r = await start(ok, proof(id, mode));
    assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(ok.config().mode, mode);
    const bare = await world({ v2: false }), no = await start(bare, proof(id, mode));
    assert.ok(no.status >= 400, JSON.stringify(no.body)); assert.equal(bare.config(), null);
    const anon = await world(), out = await anon.call("PUT", A, golive(proof(id, mode)), {});
    assert.ok(out.status === 401 || out.status === 403, JSON.stringify(out.body)); assert.equal(anon.config(), null);
  });
}
