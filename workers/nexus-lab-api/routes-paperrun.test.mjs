// GET /signals/paper-counts: every registered read's paper run as a COUNT (own wallet, else its house run), one request,
// 60 s cache. Fake KV; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handlePaperRun, buildPaperCounts, PAPER_COUNTS_KEY } from "./routes-paperrun.mjs";
import { HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";

function kv(init = {}) {
  const m = new Map(Object.entries(init));
  return { m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); } };
}
const T = Date.UTC(2026, 10, 20, 1, 17, 22);
const state = (n, open = false) => JSON.stringify({
  started_at: T, paper_agg: { trades: n }, current_position: open ? { paper: true, symbol: "PERP_SOL_USDC", direction: "SHORT" } : null,
  paper_trades: Array.from({ length: n }, (_, i) => ({ symbol: "PERP_ETH_USDC", direction: "LONG", opened_at: T + (i * 2 + 1) * 3600000, closed_at: T + (i * 2 + 2) * 3600000, reason: "TP" })),
});

test("every read with a run gets a count; house runs are marked; an unread state is unread, never 0", async () => {
  const agent = kv({
    [`agent:state:${HOUSE_PAPER_IDS.session_fade}`]: state(3, true),
    [`agent:state:${HOUSE_PAPER_IDS.spot_absorb}`]: state(0),
    "agent:state:0x95e26e980e300c34360933b849457f42c6bd7622": state(12),
  });
  const runs = await buildPaperCounts({ NEXUS_AGENT: agent, LAB_STORE: kv() });
  assert.deepEqual(runs.session_fade, { wallet: HOUSE_PAPER_IDS.session_fade, house: true, count: 3, wins: 0, exits: { target: 3, stop: 0, time: 0, other: 0 }, open: true, openCoin: "SOL", openSide: "SHORT" });
  assert.deepEqual(runs.spot_absorb, { wallet: HOUSE_PAPER_IDS.spot_absorb, house: true, count: 0, wins: 0, exits: { target: 0, stop: 0, time: 0, other: 0 }, open: false, openCoin: null, openSide: null });
  assert.equal(runs.level_reclaim.house, false);
  assert.equal(runs.level_reclaim.count, 12);
  assert.equal(runs.btc_lead_lag.unread, true, "no state stored = unread");
  assert.equal(runs.btc_lead_lag.count, undefined);
  assert.deepEqual(runs.sfp_oi_trap, { wallet: HOUSE_PAPER_IDS.sfp_oi_trap, house: true, unread: true }, "signed 2026-12-09: the house run is wired, no state stored yet");
  assert.deepEqual(runs.liquidation_flush_absorb, { wallet: HOUSE_PAPER_IDS.liquidation_flush_absorb, house: true, unread: true }, "signed 2026-12-08: the house run is wired, no state stored yet");
  assert.deepEqual(runs.disbelief_squeeze_long, { wallet: HOUSE_PAPER_IDS.disbelief_squeeze_long, house: true, unread: true }, "signed 2026-12-08: the house run is wired, no state stored yet");
  assert.deepEqual(runs.session_fade_up_normal, { wallet: HOUSE_PAPER_IDS.session_fade_up_normal, house: true, unread: true }, "signed 2026-12-08: the house run is wired, no state stored yet");
  assert.deepEqual(runs.session_momentum_down_extreme, { wallet: HOUSE_PAPER_IDS.session_momentum_down_extreme, house: true, unread: true }, "signed 2026-12-07: the house run is wired, no state stored yet");
  assert.deepEqual(runs.btc_lead_lag_short, { wallet: HOUSE_PAPER_IDS.btc_lead_lag_short, house: true, unread: true }, "signed 2026-12-07: the house run is wired, no state stored yet");
  assert.deepEqual(runs.spot_lead_basis, { wallet: HOUSE_PAPER_IDS.spot_lead_basis, house: true, unread: true }, "signed 2026-12-07: the house run is wired, no state stored yet");
  assert.deepEqual(runs.spot_buys_crowded_perp, { wallet: HOUSE_PAPER_IDS.spot_buys_crowded_perp, house: true, unread: true }, "signed 2026-12-07: the house run is wired, no state stored yet");
  assert.deepEqual(runs.relative_reversal, { wallet: HOUSE_PAPER_IDS.relative_reversal, house: true, unread: true }, "signed 2026-12-18: the house run is wired, no state stored yet");
  // borst 2026-12-22 (docs/research/open-observatory.md): every registered read runs
  for (const r of ["session_momentum", "basis_relative_fade"]) assert.deepEqual(runs[r], { wallet: HOUSE_PAPER_IDS[r], house: true, unread: true });
  assert.equal(Object.keys(runs).length, REGISTERED_READS.length);
  // counts only: no R, no P&L, no size reaches the reply (`wins` is a count of those closed trades, 2026-12-04;
  // openCoin / openSide name where the open trade is, 2026-12-11)
  for (const r of Object.values(runs)) for (const k of Object.keys(r)) assert.ok(["wallet", "house", "count", "wins", "exits", "open", "openCoin", "openSide", "unread"].includes(k), k);
});

test("the route serves the cached body for 60 s, then rebuilds; writes are refused", async () => {
  const store = kv();
  const env = { NEXUS_AGENT: kv({ [`agent:state:${HOUSE_PAPER_IDS.session_fade}`]: state(1) }), LAB_STORE: store };
  const res = await handlePaperRun(["signals", "paper-counts"], new Request("https://x/signals/paper-counts"), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  const body = await res.json();
  assert.equal(body.runs.session_fade.count, 1);
  assert.ok(store.m.has(PAPER_COUNTS_KEY));
  store.m.set(PAPER_COUNTS_KEY, JSON.stringify({ ok: true, runs: { cached: true } }));
  assert.deepEqual((await (await handlePaperRun(["signals", "paper-counts"], new Request("https://x/"), env)).json()).runs, { cached: true });
  assert.equal((await handlePaperRun(["signals", "paper-counts"], new Request("https://x/", { method: "POST" }), env)).status, 405);
  // the per-read route now finds a house run
  const one = await handlePaperRun(["signals", "paper-run", "session_fade"], new Request("https://x/"), env);
  assert.equal(one.status, 200);
  assert.equal((await one.json()).house, true);
});

test("wins ride beside the count, over the same closed trades (the shelf card's win rate, 2026-12-04)", async () => {
  const st = (agg, rows) => JSON.stringify({ started_at: T, paper_agg: agg, current_position: null,
    paper_trades: rows.map((pnl, i) => ({ symbol: "PERP_ETH_USDC", direction: "LONG", opened_at: T + (i * 2 + 1) * 3600000, closed_at: T + (i * 2 + 2) * 3600000, reason: pnl > 0 ? "TP" : "SL", pnl })) });
  const agent = kv({
    // lifetime tally = the count: its wins are the wins (rows rolled past the 50-row window don't matter)
    [`agent:state:${HOUSE_PAPER_IDS.session_fade}`]: st({ trades: 10, wins: 4 }, [5, -3]),
    // no tally: counted from the rows (P&L > 0); $0 is not a win
    [`agent:state:${HOUSE_PAPER_IDS.spot_absorb}`]: st(null, [5, -3, 0, 2]),
  });
  const runs = await buildPaperCounts({ NEXUS_AGENT: agent, LAB_STORE: kv() });
  assert.deepEqual([runs.session_fade.count, runs.session_fade.wins], [10, 4]);
  assert.deepEqual([runs.spot_absorb.count, runs.spot_absorb.wins], [4, 2]);
  assert.equal(PAPER_COUNTS_KEY, "paper:counts:v5", "an older cached copy (it still carried a target) is never served as v5");
  assert.deepEqual(runs.spot_absorb.exits, { target: 2, stop: 2, time: 0, other: 0 }, "how each trade ended, in counts");
});

// Silent-error sweep (2026-12-06): unread claims used to read as {} — a claimed read's HOUSE run was counted (and
// cached 60 s) as its run. Now: 503, nothing cached; the paper run page says unread too.
test("claims that can't be read = 503 on paper-counts (nothing cached) and on a paper run page", async () => {
  const store = kv();
  store.get = async (k) => { if (k === "pipeline:paperwallets:v1") throw new Error("kv 429"); return store.m.has(k) ? store.m.get(k) : null; };
  const env = { NEXUS_AGENT: kv({ [`agent:state:${HOUSE_PAPER_IDS.session_fade}`]: state(1) }), LAB_STORE: store };
  const res = await handlePaperRun(["signals", "paper-counts"], new Request("https://x/signals/paper-counts"), env);
  assert.equal(res.status, 503);
  assert.equal(store.m.has(PAPER_COUNTS_KEY), false);
  const run = await handlePaperRun(["signals", "paper-run", "session_fade"], new Request("https://x/signals/paper-run/session_fade"), env);
  assert.equal(run.status, 503);
});

test("a stopped strategy keeps its paper page and its trades, with no 'waiting' line from a check that no longer runs", async () => {
  const signal = JSON.stringify({ direction: "NONE", reason: "no signal", timestamp: 1 });
  const page = async (axis) => {
    const id = HOUSE_PAPER_IDS[axis];
    const env = { NEXUS_AGENT: kv({ [`agent:state:${id}`]: JSON.stringify({ started_at: 1, current_position: null, paper_agg: { trades: 1, wins: 1 }, paper_trades: [{ symbol: "PERP_ETH_USDC", direction: "LONG", opened_at: Date.UTC(2026, 11, 25), closed_at: Date.UTC(2026, 11, 26), reason: "TP", pnl: 1 }] }), [`agent:signal:${id}`]: signal }), LAB_STORE: kv() };
    return (await handlePaperRun(["signals", "paper-run", axis], new Request("https://x/"), env)).json();
  };
  const stopped = await page("xs_regime_momo"), running = await page("session_fade");
  assert.deepEqual([stopped.ok, stopped.count, stopped.trades.length, stopped.quiet], [true, 1, 1, null]);
  assert.equal(running.quiet.stale, true, "a running one's old check still says so");
});
