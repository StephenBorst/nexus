// GET /signals/story: reads the whole record, says what it couldn't read, never writes a bot's state. Fake KV; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { composeStory, handleStory, STORY_CACHE_KEY } from "./routes-story.mjs";
import { REGIME_KEY } from "./regime.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { paperCostsRead } from "./paperCostsRead.mjs";
import { HOUSE_PAPER_IDS, YARDSTICK_IDS } from "../../app/lib/housePaper.mjs";
import { ledgerChunkKey } from "../../app/lib/runLedger.mjs";
import { storyOk } from "../../app/lib/feedSources.mjs";

const H = 3_600_000, NOW = Date.UTC(2026, 11, 22, 12), SYM = "PERP_ETH_USDC", W = HOUSE_PAPER_IDS.session_fade;
const iso = (t) => new Date(t).toISOString();
const row = (n) => ({ symbol: SYM, direction: "LONG", entry_price: 100, exit_price: 103, sl_percent: 2, qty: 1, pnl: 3, reason: "TP", opened_at: iso(NOW - (n * 2 + 1) * H), closed_at: iso(NOW - n * 2 * H) });
const kv = () => { const m = new Map(), puts = []; return { m, puts, fail: () => false, async get(k) { if (this.fail(k)) throw new Error("kv 500"); return m.get(k) ?? null; }, async put(k, v) { puts.push(k); m.set(k, v); }, async delete(k) { m.delete(k); } }; };
function envOf() {
  const env = { NEXUS_AGENT: kv(), LAB_STORE: kv(), PAPER_TAKER_FEE_BPS: "2.5" };
  for (const r of REGISTERED_READS) {
    const w = (r.paperWallet || HOUSE_PAPER_IDS[r.axis]).toLowerCase();
    env.NEXUS_AGENT.m.set(`agent:state:${w}`, JSON.stringify({ started_at: NOW - 40 * 24 * H, paper_trades: [], paper_agg: { trades: 0 }, current_position: null }));
  }
  env.NEXUS_AGENT.m.set(`oi:hist:${SYM}`, JSON.stringify(Array.from({ length: 1000 }, (_, i) => ({ t: NOW - (1000 - i) * H, price: 100, funding: 0 }))));
  env.LAB_STORE.m.set(REGIME_KEY, JSON.stringify({ builtAt: NOW - 60_000, trend: { state: "DOWN" } }));
  return env;
}
const req = new Request("https://og.nexustradinglabs.com/signals/story");
const ask = (env) => handleStory(["signals", "story"], req, env, { now: NOW });

test("past 50 trades the permanent ledger's rows count too", async () => {
  const env = envOf(), all = Array.from({ length: 80 }, (_, i) => row(i));
  env.NEXUS_AGENT.m.set(`agent:state:${W}`, JSON.stringify({ started_at: NOW - 40 * 24 * H, paper_trades: all.slice(0, 50), paper_agg: { trades: 80 }, current_position: { paper: true, symbol: SYM, direction: "SHORT" } }));
  env.LAB_STORE.m.set(ledgerChunkKey(W, 0), JSON.stringify([...all].reverse()));
  const s = await composeStory(env, { now: NOW });
  assert.equal(s.windows[1].sides[0].closed, 80);
  assert.equal(s.families.find((f) => f.key === "session").bots, "6 strategies · 1 open");
  assert.equal(s.regime, "BTC 4h DOWN");
  assert.deepEqual(s.bots, { total: REGISTERED_READS.length, open: 1, unread: 0 }, "the landing's count, never hardcoded");
  assert.ok(storyOk(s), "the client accepts it");
  env.LAB_STORE.fail = (k) => k.startsWith("pledger:");
  assert.deepEqual((await composeStory(env, { now: NOW })).unread, ["session_fade"], "an unread ledger is an unread bot, never a short record");
});

test("a failed state read is unread; unread claims fail the build; a stale regime is unread", async () => {
  const env = envOf();
  env.NEXUS_AGENT.fail = (k) => k === `agent:state:${W}`;
  env.LAB_STORE.m.set(REGIME_KEY, JSON.stringify({ builtAt: NOW - 3 * H, trend: { state: "UP" } }));
  const s = await composeStory(env, { now: NOW });
  assert.deepEqual(s.unread, ["session_fade"]);
  assert.equal(s.regime, "BTC 4h unread");
  env.LAB_STORE.fail = (k) => k.includes("paperwallets");
  assert.equal((await ask(env)).status, 503);
});

test("the route: stored once, only its own cache key written; a mostly unread build is served but never stored", async () => {
  const env = envOf();
  assert.equal((await ask(env)).status, 200);
  assert.deepEqual([env.LAB_STORE.puts, env.NEXUS_AGENT.puts], [[STORY_CACHE_KEY], []]);
  const bad = envOf(); bad.NEXUS_AGENT.fail = (k) => k.startsWith("agent:state:");
  assert.equal((await (await ask(bad)).json()).unread.length, REGISTERED_READS.length);
  assert.deepEqual(bad.LAB_STORE.puts, []);
  assert.equal(await handleStory(["signals", "story", "x"], req, env), null);
});

test("the open board reads the same whole record; a yardstick with no state yet is new, not unread; no total counts it", async () => {
  const env = envOf(), all = Array.from({ length: 80 }, (_, i) => row(i));
  env.NEXUS_AGENT.m.set(`agent:state:${W}`, JSON.stringify({ started_at: NOW - 40 * 24 * H, paper_trades: all.slice(0, 50), paper_agg: { trades: 80 }, current_position: null }));
  env.LAB_STORE.m.set(ledgerChunkKey(W, 0), JSON.stringify([...all].reverse()));
  const s = await composeStory(env, { now: NOW }), r = s.board.rows.find((x) => x.axis === "session_fade");
  assert.equal(r.closed, 80);
  assert.equal(r.name, "NY open drive (13–15 UTC), faded");
  const costs = await paperCostsRead(env, W);
  assert.deepEqual([costs.trades, costs.lifetimeTrades, costs.ledger], [80, 80, "read"], "the Agent tab's after-fees line reads the same rows");
  assert.deepEqual(s.board.yardsticks.map((y) => [y.axis, y.unread, y.closed]), [["coin_flip", false, 0], ["family_agreement", false, 0]]);
  env.NEXUS_AGENT.m.set(`agent:state:${YARDSTICK_IDS.coin_flip}`, JSON.stringify({ started_at: NOW - 24 * H, paper_trades: [row(1)], paper_agg: { trades: 1 }, current_position: null }));
  const t = await composeStory(env, { now: NOW });
  assert.equal(t.board.yardsticks[0].closed, 1);
  assert.deepEqual([t.windows, t.families, t.unread], [s.windows, s.families, s.unread]);
  // unread ledger: the line falls back to the last 50 and says 80 were made
  env.LAB_STORE.fail = (k) => k.startsWith("pledger:");
  const short = await paperCostsRead(env, W);
  assert.deepEqual([short.trades, short.lifetimeTrades, short.ledger], [50, 80, "unread"]);
});

test("a pre-start fill and open position count nowhere; Since is the counting start", async () => {
  // quiet_reclaim counts from 2026-12-25; at NOW (Dec 22) a fill and an open position from before
  // that start stay in the ledger but out of the board, the open count and the agreement line.
  const env = envOf(), w = HOUSE_PAPER_IDS.quiet_reclaim.toLowerCase();
  env.NEXUS_AGENT.m.set(`agent:state:${w}`, JSON.stringify({
    started_at: NOW - 24 * H, paper_trades: [row(1)], paper_agg: { trades: 1 },
    current_position: { paper: true, symbol: SYM, direction: "LONG", opened_at: iso(NOW - H) },
  }));
  const s = await composeStory(env, { now: NOW });
  const r = s.board.rows.find((x) => x.axis === "quiet_reclaim");
  assert.deepEqual([r.closed, r.open, r.since, r.days], [0, null, "Since Dec 25", "0 days"]);
  assert.equal(s.bots.open, 0, "the pre-start position is not held, for any total");
  assert.equal(s.consensus.none, "No two families hold the same side of a coin right now.");
});

test("any site may read it, on success and on failure (the landing draws it)", async () => {
  for (const origin of ["https://nexustradinglabs.com", "https://trade.nexustradinglabs.com"]) {
    const r = new Request(req.url, { headers: { Origin: origin } }), env = envOf();
    const go = () => handleStory(["signals", "story"], r, env, { now: NOW });
    assert.equal((await go()).headers.get("Access-Control-Allow-Origin"), "*", origin);
    env.LAB_STORE.m.clear(); env.LAB_STORE.fail = (k) => k.includes("paperwallets");
    const bad = await go();
    assert.deepEqual([bad.status, bad.headers.get("Access-Control-Allow-Origin")], [503, "*"], origin);
  }
});
