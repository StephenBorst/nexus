// A delisted market's PAPER position closes at the last mark, and nothing short of Orderly's exact delisted answer can
// close one (borst 2026-12-22). The rules alone, then the DEPLOYED worker (index.js) ticked minute by minute.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
import { pid } from "node:process";
import { fileURLToPath } from "node:url";
import { answersWithoutMarket, absentFromList, delistedNow, nextDelist, delistConfirmed, DELIST_CONFIRM_MS, DELIST_MIN_CHECKS } from "./delisted.mjs";
import { housePaperConfig, HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { judgeTrade, judgePaperRun, PAPER_JUDGMENTS } from "../../app/lib/paperJudge.mjs";
import { fundingByHour } from "../../app/lib/funding.mjs";
import { entryKey, exitKeyOf } from "../../app/lib/paperTape.mjs";
import { paperRun } from "../../app/lib/paperRun.mjs";

const MIN = 60_000, H = 60 * MIN;
const WLD = "PERP_WLD_USDC";
const GONE = { success: true, timestamp: 1797916506914 }; // Orderly's real answer for PERP_FTM_USDC, 2026-12-22
const names = ["PERP_BTC_USDC", "PERP_ETH_USDC", ...Array.from({ length: 100 }, (_, i) => `PERP_C${i}_USDC`)];
const list = (extra = []) => ({ success: true, data: { rows: [...names, ...extra].map((symbol) => ({ symbol })) } });

test("the delisted answer: success with no data, and nothing else", () => {
  assert.equal(answersWithoutMarket(GONE), true);
  for (const b of [null, undefined, "", [], {}, { success: false }, { success: true, data: {} }, { success: true, data: { mark_price: 0.24 } },
    { success: true, data: { mark_price: null } }, { success: false, code: -1005, message: "invalid symbol" }, { success: true, code: -1003 }, { message: "Bad gateway" }])
    assert.equal(answersWithoutMarket(b), false, JSON.stringify(b));
});

test("the list: only a whole market list that doesn't carry the market", () => {
  assert.equal(absentFromList(list(), WLD), true);
  assert.equal(absentFromList(list([WLD]), WLD), false);
  for (const b of [null, GONE, { success: true, data: { rows: [] } }, { success: true, data: { rows: [{ symbol: "PERP_BTC_USDC" }, { symbol: "PERP_ETH_USDC" }] } },
    { success: false, data: list().data }, { success: true, data: { rows: list().data.rows.slice(1) } }])
    assert.equal(absentFromList(b, WLD), false, "a short, empty or odd list proves nothing");
  assert.equal(absentFromList(list(), ""), false);
});

test("both witnesses, and a throw is never a yes", async () => {
  const get = (fut, info) => async (p) => { const v = p.endsWith("/info") ? info : fut; if (v instanceof Error) throw v; return v; };
  assert.equal(await delistedNow(WLD, get(GONE, list())), true);
  assert.equal(await delistedNow(WLD, get(GONE, list([WLD]))), false);
  assert.equal(await delistedNow(WLD, get(new Error("503"), list())), false);
  assert.equal(await delistedNow(WLD, get(GONE, new Error("429"))), false);
});

test("ten unbroken minutes: one miss or a stalled worker starts again", () => {
  let d = null;
  for (let i = 0; i < 10; i++) { d = nextDelist(d, true, i * MIN); assert.equal(delistConfirmed(d), false, `minute ${i}`); }
  d = nextDelist(d, true, DELIST_CONFIRM_MS);
  assert.equal(delistConfirmed(d), true);
  assert.equal(nextDelist(d, false, 11 * MIN), null);
  const stalled = nextDelist({ since: 0, last: 0, n: 9 }, true, 30 * MIN);
  assert.deepEqual(stalled, { since: 30 * MIN, last: 30 * MIN, n: 1 });
  assert.equal(delistConfirmed({ since: 0, last: DELIST_CONFIRM_MS, n: DELIST_MIN_CHECKS - 1 }), false, "enough checks too, not only time");
  assert.equal(delistConfirmed(null), false);
});

// ── The deployed worker ─────────────────────────────────────────────────────────────────────────────────────
// index.js is an ES module without a package "type", which Node won't import by that name: run a byte-for-byte copy.
async function loadWorker() {
  const copy = fileURLToPath(new URL(`./.index.delisted-test-${pid}.mjs`, import.meta.url));
  writeFileSync(copy, readFileSync(new URL("./index.js", import.meta.url)));
  try { return (await import(copy)).default; } finally { rmSync(copy, { force: true }); }
}
const worker = await loadWorker();
const READ = "oi_trend_confirm", ADDR = HOUSE_PAPER_IDS[READ];
const T0 = Date.UTC(2026, 11, 23, 8); // WLD's delisting
const OPENED = T0 - 12 * H;

/** Tick the worker once a minute from T0; `answer(minute, path)` = [status, body | string] | Error. */
async function drive({ minutes, answer, paper = true, extra = {}, from = 0, step = MIN }) {
  const real = { fetch: globalThis.fetch, st: globalThis.setTimeout, log: console.log, err: console.error, warn: console.warn };
  let minute = from;
  const kv = new Map(), orders = [], asked = [];
  const KV = { get: async (k, o) => { const v = kv.get(k) ?? null; return v && (o === "json" || o?.type === "json") ? JSON.parse(v) : v; },
    put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k), list: async () => ({ keys: [], list_complete: true }) };
  kv.set("agent:users", JSON.stringify([ADDR]));
  kv.set(`agent:config:${ADDR}`, JSON.stringify(housePaperConfig(READ)));
  kv.set(`agent:state:${ADDR}`, JSON.stringify({ active: true, started_at: T0 - 90 * 24 * H, last_reset: T0, paper_trades: [], current_position: {
    symbol: WLD, direction: "LONG", entry_price: 0.24, current_price: 0.2407, qty: 625, remaining_qty: 625, leverage: 3, paper, opened_at: OPENED,
    slPercent: 4, tpPercent: 6, takeProfits: [{ pct: 6, closePct: 100 }], ...extra } }));
  mock.timers.enable({ apis: ["Date"], now: T0 });
  globalThis.setTimeout = (f) => real.st(f, 0); // no waiting between a refused read's retries
  console.log = console.error = console.warn = () => {};
  globalThis.fetch = async (u, init) => {
    const { pathname } = new URL(String(u));
    asked.push(pathname);
    if (init?.method === "POST") orders.push(pathname);
    const a = answer(minute, pathname);
    if (a instanceof Error) throw a;
    const [status, body] = a || [200, GONE];
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  };
  const state = () => JSON.parse(kv.get(`agent:state:${ADDR}`));
  try {
    for (; minute < from + minutes; minute++) {
      mock.timers.setTime(T0 + minute * step);
      await worker.scheduled({ cron: "* * * * *" }, { NEXUS_AGENT: KV, LAB_STORE: KV }, { waitUntil() {} });
      if (!state().current_position) break;
    }
    return { state: state(), minute, orders, asked };
  } finally {
    mock.timers.reset(); globalThis.fetch = real.fetch; globalThis.setTimeout = real.st; console.log = real.log; console.error = real.err; console.warn = real.warn;
  }
}
const gone = (_m, p) => (p === "/v1/public/info" ? [200, list()] : [200, GONE]);
const open = (r) => assert.ok(r.state.current_position, `still open (closed at minute ${r.minute})`);

test("worker: a delisted market's paper position closes after ten minutes, at the last mark, reason DELISTED", async () => {
  const r = await drive({ minutes: 30, answer: gone });
  assert.equal(r.minute, 10);
  const [t] = r.state.paper_trades;
  assert.equal(r.state.paper_trades.length, 1);
  assert.equal(t.reason, "DELISTED");
  assert.equal(t.exit_price, 0.2407);
  assert.equal(t.closed_at, new Date(T0 + 10 * MIN).toISOString());
  assert.equal(r.state.paper_agg.trades, 1, "the run's count moves by one");
  assert.deepEqual(r.orders, [], "paper: nothing is sent");
});

test("worker: a paper DCA position closes the same way", async () => {
  const r = await drive({ minutes: 30, answer: gone, extra: { dca: { maxSafetyOrders: 2, takeProfitPct: 5 }, avg_entry: 0.24, total_qty: 625, filled_safety_orders: 0 } });
  assert.equal(r.minute, 10);
  assert.equal(r.state.paper_trades[0].reason, "DELISTED");
});

test("worker: no Orderly failure ever closes a healthy position, however long it lasts", async () => {
  const failures = {
    "503 with a delisted-shaped body": () => [503, GONE],
    "500 JSON error": () => [500, { success: false, code: -1000, message: "unknown" }],
    "502 HTML page": () => [502, "<html>Bad gateway</html>"],
    "403 challenge page": () => [403, "<html>Just a moment...</html>"],
    "200 challenge page": () => [200, "<html>Just a moment...</html>"],
    "429 rate limit": () => [429, GONE],
    "network error / timeout": () => new Error("The operation was aborted due to timeout"),
    "200 error body": () => [200, { success: false, code: -1003, message: "too many requests" }],
    "price missing, market still listed": (_m, p) => (p === "/v1/public/info" ? [200, list([WLD])] : [200, GONE]),
    "price missing, list refused": (_m, p) => (p === "/v1/public/info" ? [429, list()] : [200, GONE]),
    "price missing, list down with a full body": (_m, p) => (p === "/v1/public/info" ? [503, list()] : [200, GONE]),
    "price missing, list empty": (_m, p) => (p === "/v1/public/info" ? [200, { success: true, data: { rows: [] } }] : [200, GONE]),
    "every endpoint answers empty (an Orderly bug)": () => [200, GONE],
    "data there, mark null": (_m, p) => (p === "/v1/public/info" ? [200, list()] : [200, { success: true, data: { symbol: WLD, mark_price: null } }]),
  };
  for (const [name, answer] of Object.entries(failures)) {
    const r = await drive({ minutes: 40, answer });
    assert.ok(r.state.current_position, name);
    assert.equal(r.state.current_position.delist ?? null, null, `${name}: nothing counted`);
    assert.equal(r.state.paper_trades.length, 0, name);
  }
});

test("worker: one failed or healthy answer in the ten minutes starts the count again", async () => {
  const blip = (at, what) => (m, p) => (m === at ? what(p) : gone(m, p));
  for (const what of [() => [503, GONE], () => [429, {}], () => new Error("timeout"), () => [200, { success: true, data: { symbol: WLD, mark_price: 0.2407 } }]]) {
    const r = await drive({ minutes: 40, answer: blip(9, what) });
    assert.equal(r.minute, 20, "ten clean minutes counted from minute 10");
    assert.equal(r.state.paper_trades[0].reason, "DELISTED");
  }
});

test("worker: checks more than three minutes apart never add up", async () => {
  open(await drive({ minutes: 20, answer: gone, step: 4 * MIN }));
});

test("worker: a healthy market is never asked about; its own exits still fire", async () => {
  const r = await drive({ minutes: 5, answer: (_m, p) => [200, p === "/v1/public/info" ? list([WLD]) : { success: true, data: { symbol: WLD, mark_price: 0.2300 } }] });
  assert.equal(r.state.paper_trades[0].reason, "SL");
  assert.ok(!r.asked.includes("/v1/public/info"));
});

test("worker: a LIVE position is never closed by this rule", async () => {
  const r = await drive({ minutes: 30, answer: gone, paper: false });
  open(r);
  assert.equal(r.state.current_position.delist, undefined);
  assert.deepEqual(r.orders, []);
});

// ── What the 30-trade judge does with it ───────────────────────────────────────────────────────────────────
test("the judge counts a DELISTED trade like any other: price move, fees, funding, one of the 30", async () => {
  const { state } = await drive({ minutes: 30, answer: gone });
  const row = state.paper_trades[0];
  const hourly = (sym, until) => { const out = []; for (let t = T0 - 60 * 24 * H; t <= until; t += H) out.push({ t: t + MIN, price: 1, oi: 1, funding: 0.0001, sym }); return out; };
  const wldRows = hourly(WLD, T0 - H); // the last row the brain could write: 07:01
  const fmap = fundingByHour(wldRows);
  const j = judgeTrade(row, { fmap, feeBps: 2.5 });
  assert.equal(j.reason, "DELISTED");
  assert.ok(Number.isFinite(j.fundingBps), "closed within minutes: its funding reads");
  assert.ok(Math.abs(j.moveBps - (0.2407 / 0.24 - 1) * 10_000) < 0.1);
  // Left to the 168h time stop, as before this change, the same trade's funding is unreadable: that read HELD.
  assert.equal(judgeTrade({ ...row, closed_at: new Date(OPENED + 168 * H).toISOString() }, { fmap, feeBps: 2.5 }).fundingBps, null);

  const axis = Object.keys(PAPER_JUDGMENTS).find((a) => String(PAPER_JUDGMENTS[a].wallet).toLowerCase() === ADDR);
  const start = Math.max(Date.parse(PAPER_JUDGMENTS[axis].signedAt), T0 - 10 * 24 * H);
  const others = Array.from({ length: 29 }, (_, i) => ({ id: `p${i}`, symbol: "PERP_BTC_USDC", direction: "LONG", entry_price: 100, exit_price: 101, reason: "TP",
    opened_at: new Date(start + i * 3 * H).toISOString(), closed_at: new Date(start + (i * 3 + 2) * H).toISOString() }));
  const full = { ...state, started_at: start - H, paper_trades: [row, ...others], paper_agg: { trades: 30 } };
  // The tape as the checker leaves it: no 1-minute bar exists after a delisting, so that exit is NO_DATA (final after 3 days).
  const checks = Object.fromEntries(full.paper_trades.flatMap((t) => [[entryKey(t.symbol, Date.parse(t.opened_at)), { verdict: "ON_TAPE" }], [exitKeyOf(t), { verdict: t === row ? "NO_DATA" : "ON_TAPE" }]]));
  const v = judgePaperRun(axis, { state: full, tape: { checks }, oiHistBySymbol: { [WLD]: wldRows, PERP_BTC_USDC: hourly("PERP_BTC_USDC", T0 + H) }, parity: { verdict: "CLEAN" }, nowMs: T0 + 10 * 24 * H });
  assert.equal(v.count, 30);
  assert.equal(v.trades.length, 30);
  assert.equal(v.trades[29].reason, "DELISTED", "it is the 30th trade, not skipped");
  assert.equal(v.trades[29].judged.exit, 0.2407, "no bar to check against: judged at the last mark, counted as unchecked");
  assert.equal(v.fills.unchecked, 1);
  assert.equal(v.fundingMissing, 0);
  assert.equal(v.verdict, "PASS", "a verdict, not HELD");
  const pub = paperRun(READ, full);
  assert.deepEqual(pub.exits, { target: 29, stop: 0, time: 0, other: 1 }, "the public run counts it under other");
});
