// Run: node --test workers/nexus-lab-api/paperJudge.test.mjs
// The 30-trade paper judgment end to end (paperJudge.mjs): agent state in, a FINAL verdict recorded once.
import test from "node:test";
import assert from "node:assert/strict";
import { runPaperJudge, handlePaperJudge, liveJudgment, PJUDGE_KEY } from "./paperJudge.mjs";
import { PTAPE_KEY } from "./paperTape.mjs";
import { PAPER_JUDGMENTS, judgeWindow } from "../../app/lib/paperJudge.mjs";
import { entryKey, exitKeyOf } from "../../app/lib/paperTape.mjs";

const RULE = PAPER_JUDGMENTS.level_reclaim;
const W = RULE.wallet.toLowerCase();
const H = 3600000;
const T0 = Date.UTC(2026, 10, 5, 6);

function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  const puts = [], gets = [];
  return { m, puts, gets, async get(k) { gets.push(k); return m.has(k) ? m.get(k) : null; }, async put(k, v) { m.set(k, v); puts.push(k); } };
}
const row = (i, over = {}) => {
  const opened = T0 + i * 10 * H;
  return { id: `paper_${i}`, symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 100, exit_price: 101, sl_percent: 1, reason: "TP",
    opened_at: new Date(opened).toISOString(), closed_at: new Date(opened + 5 * H).toISOString(), ...over };
};
function setup(n, { exit = 101 } = {}) {
  const rows = Array.from({ length: n }, (_, i) => row(i, { exit_price: exit }));
  const state = { started_at: T0 - H, paper_trades: rows.slice().reverse(), paper_agg: { trades: n } };
  const checks = {};
  for (const t of rows) { checks[entryKey(t.symbol, Date.parse(t.opened_at))] = { verdict: "ON_TAPE" }; checks[exitKeyOf(t)] = { verdict: "ON_TAPE" }; }
  const config = { mode: "PAPER", signalMode: "LEVEL_RECLAIM", symbols: ["PERP_ETH_USDC"], maxTradesPerDay: 24 };
  const env = {
    // ETH's recorded funding (oi:hist) at 0% over the run: read, never missing (borst's ruling 2026-12-06), moves no number.
    NEXUS_AGENT: kv({ [`agent:state:${W}`]: state, [`agent:config:${W}`]: config,
      "oi:hist:PERP_ETH_USDC": Array.from({ length: 900 }, (_, k) => ({ t: T0 - 20 * H + k * H, funding: 0 })) }),
    LAB_STORE: kv({ [PTAPE_KEY(W)]: { v: 1, checks } }),
  };
  // One graded event a minute before each entry: every entry pairs, nothing is missed.
  const events = rows.map((t) => ({ coin: "ETH", t: Date.parse(t.opened_at) - 60000, side: "LONG" }));
  return { env, state, eventsFor: async () => events, after: judgeWindow("level_reclaim", state)?.readableAt + 1 };
}

test("before 30 trades the job only counts: no tape, funding or events read, nothing written", async () => {
  const { env, eventsFor } = setup(6);
  let asked = 0;
  const r = await runPaperJudge(env, { eventsFor: async () => { asked++; return []; } });
  assert.deepEqual(r.level_reclaim, { verdict: "ACCRUING", count: 6 });
  assert.equal(asked, 0);
  assert.equal(env.LAB_STORE.puts.length, 0);
  assert.ok(env.NEXUS_AGENT.gets.every((k) => k.startsWith("agent:state:")));
  void eventsFor;
});

test("at 30 with parity clean the verdict is recorded once, with its trades, and never rewritten", async () => {
  const { env, eventsFor, after } = setup(30);
  const r = await runPaperJudge(env, { eventsFor, nowMs: () => after });
  assert.deepEqual(r.level_reclaim, { verdict: "PASS", recorded: true, now: true });
  const rec = JSON.parse(env.LAB_STORE.m.get(PJUDGE_KEY("level_reclaim")));
  assert.equal(rec.verdict, "PASS");
  assert.equal(rec.trades.length, 30);
  assert.equal(rec.parityReport.verdict, "CLEAN");
  assert.equal(rec.parityReport.counts.matched, 30);
  assert.ok(rec.judgedAt);

  // The state moves on (31 more trades, all losers): the recorded verdict stands.
  const worse = setup(61, { exit: 90 });
  env.NEXUS_AGENT.m.set(`agent:state:${W}`, JSON.stringify(worse.state));
  const again = await runPaperJudge(env, { eventsFor, nowMs: () => after + 100 * H });
  assert.deepEqual(again.level_reclaim, { verdict: "PASS", recorded: true });
  assert.equal(env.LAB_STORE.puts.filter((k) => k === PJUDGE_KEY("level_reclaim")).length, 1, "written once");

  const res = await handlePaperJudge(["signals", "paper-judge", "level_reclaim"], new Request("https://og.example/signals/paper-judge/level_reclaim"), env);
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.deepEqual([body.recorded, body.verdict, body.trades.length], [true, "PASS", 30]);
  assert.match(body.line, /^Passed at 30 trades: \+95 bps a trade/);
  // badge bar v2: the PASS carries its random-entry check, run once with it. No candle:hist here = UNREAD, the badge waits.
  assert.equal(rec.randomCheck.verdict, "UNREAD");
  assert.equal(rec.randomCheck.seed, 20261120);
  assert.match(body.badgeLine, /random-entry check is unread/);
});

test("badge bar v2: a PASS is stored with its 300 replays from the coins' hourly tape, once", async () => {
  const { env, eventsFor, after } = setup(30);
  // ETH's recorded hours across the run's window and a week past it, flat and quiet: random entries net ~ −5 bps of fees
  const bars = [];
  for (let t = T0 - 100 * H; t <= T0 + 520 * H; t += H) {
    const c = 100 * (1 + 0.004 * Math.sin(t / H / 7));
    bars.push({ t, o: c, h: c * 1.003, l: c * 0.997, c });
  }
  env.NEXUS_AGENT.m.set("candle:hist:PERP_ETH_USDC", JSON.stringify(bars));
  await runPaperJudge(env, { eventsFor, nowMs: () => after });
  const rec = JSON.parse(env.LAB_STORE.m.get(PJUDGE_KEY("level_reclaim")));
  assert.equal(rec.randomCheck.runs, 300);
  assert.equal(rec.randomCheck.means.length, 300);
  assert.equal(rec.randomCheck.judgedMeanBps, 94.975, "move − fees, no funding (+100 bps move, 2.5 + 2.525 fees)");
  assert.equal(rec.randomCheck.verdict, "BEAT");
  assert.equal(rec.randomCheck.pctBeaten, 100);
});

test("an unmatched entry is DRIFT: HELD, nothing recorded", async () => {
  const { env, after } = setup(30);
  const r = await runPaperJudge(env, { eventsFor: async () => [], nowMs: () => after });
  assert.equal(r.level_reclaim.verdict, "HELD");
  assert.equal(env.LAB_STORE.puts.length, 0);
  const j = await liveJudgment(env, "level_reclaim", { eventsFor: async () => [], nowMs: after });
  assert.equal(j.parityReport.unmatchedTrades.length, 30);
});

test("parity isn't read before its window has settled", async () => {
  const { env, eventsFor, state } = setup(30);
  let asked = 0;
  const j = await liveJudgment(env, "level_reclaim", { eventsFor: async (...a) => { asked++; return eventsFor(...a); }, nowMs: judgeWindow("level_reclaim", state).readableAt - 1 });
  assert.equal(j.verdict, "PENDING");
  assert.equal(asked, 0);
});

test("the route: 404 for a read with no judgment, 405 for a write, null for another path", async () => {
  const { env } = setup(6);
  assert.equal((await handlePaperJudge(["signals", "paper-judge", "session_momentum"], new Request("https://x/"), env)).status, 404);
  assert.equal((await handlePaperJudge(["signals", "paper-judge", "level_reclaim"], new Request("https://x/", { method: "POST" }), env)).status, 405);
  assert.equal(await handlePaperJudge(["signals", "paper-run", "level_reclaim"], new Request("https://x/"), env), null);
  const body = await (await handlePaperJudge(["signals", "paper-judge", "level_reclaim"], new Request("https://x/"), env)).json();
  assert.deepEqual([body.verdict, body.count, body.recorded], ["ACCRUING", 6, false]);
});

// borst 2026-11-27, option (a): a claimed paper wallet replaces its read's house run in the judgment. btc_lead_lag's claim
// reached the code on 2026-11-28 (pipelineRecords.mjs), so its own wallet is judged with or without a stored claim.
test("a read whose wallet is in code: judged on that wallet, never its house run, whatever the stored claims say", async () => {
  const { PAPER_CLAIMS_KEY } = await import("../../app/lib/paperClaim.mjs");
  const OWN = "0x1f74e1ec61427c9ba3f95d7f406a195b7fbdeeeb", HOUSE = "0x97371cec6dc63aa0e9c0747110e5e3042b6217a5";
  const other = { btc_lead_lag: { axis: "btc_lead_lag", wallet: "0x" + "7".repeat(40), at: "2026-11-28T00:00:00Z", startedAt: "2026-11-27T23:00:00Z" } };
  for (const claims of [other, {}]) {
    const env = { NEXUS_AGENT: kv({}), LAB_STORE: kv({ [PAPER_CLAIMS_KEY]: claims }) };
    const r = await runPaperJudge(env, { eventsFor: async () => [] });
    assert.ok("btc_lead_lag" in r, "its own page judges it");
    assert.ok("rsi_reset_deep" in r, "other house runs still are");
    assert.ok(env.NEXUS_AGENT.gets.includes(`agent:state:${OWN}`), "reads its own wallet");
    assert.ok(!env.NEXUS_AGENT.gets.includes(`agent:state:${HOUSE}`), "never the house run");
    assert.ok(!env.NEXUS_AGENT.gets.includes(`agent:state:${"0x" + "7".repeat(40)}`), "never a stored claim over the code");
    const res = await handlePaperJudge(["signals", "paper-judge", "btc_lead_lag"], new Request("https://og.test/x"), env);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).wallet, OWN);
  }
});

test("claims that can't be read: the hourly job records nothing (never a house run judged in a claimed wallet's place)", async () => {
  const env = { NEXUS_AGENT: kv({}), LAB_STORE: { ...kv({}), async get() { throw new Error("kv down"); } } };
  await assert.rejects(runPaperJudge(env, { eventsFor: async () => [] }), /claims_unread/);
});

test("a read whose parity events can't be read records nothing this run, and the run carries on (sweep 2026-12-06)", async () => {
  const { env, after } = setup(30);
  let calls = 0;
  const r = await runPaperJudge(env, { eventsFor: async () => { calls++; throw new Error("series_unread: oi:hist:PERP_ETH_USDC (kv 429)"); }, nowMs: () => after });
  assert.ok(calls >= 1, "the 30-trade run reached its parity read");
  assert.equal(r.level_reclaim.verdict, null);
  assert.match(r.level_reclaim.error, /series_unread/);
  assert.equal(env.LAB_STORE.puts.filter((k) => k.startsWith("pjudge:")).length, 0, "no verdict recorded on unread inputs");
  assert.ok(Object.keys(r).length > 1, "the other reads were still visited");
});

// borst's ruling 2026-12-06: "If a trade's funding can't be read at the 30-trade verdict, the judge retries for up to 6
// hours before judging. Never judge on missing funding data."
test("the hourly job: unread funding waits (stored once), turns HELD at 6h, records nothing; funding read = judged", async () => {
  const { FUNDWAIT_KEY } = await import("./paperJudge.mjs");
  const { env, eventsFor, after } = setup(30);
  const series = env.NEXUS_AGENT.m.get("oi:hist:PERP_ETH_USDC");
  const realGet = env.NEXUS_AGENT.get;
  env.NEXUS_AGENT.get = async (k) => { if (k === "oi:hist:PERP_ETH_USDC") throw new Error("kv 429"); return realGet.call(env.NEXUS_AGENT, k); };
  const r1 = await runPaperJudge(env, { eventsFor, nowMs: () => after });
  assert.equal(r1.level_reclaim.verdict, "PENDING");
  assert.equal(env.LAB_STORE.m.has(PJUDGE_KEY("level_reclaim")), false, "no verdict on missing funding");
  const w1 = JSON.parse(env.LAB_STORE.m.get(FUNDWAIT_KEY("level_reclaim")));
  assert.equal(w1.since, new Date(after).toISOString());
  assert.equal(w1.heldAt, undefined);
  // two hours on: the wait keeps its start, nothing rewritten
  const puts = env.LAB_STORE.puts.length;
  assert.equal((await runPaperJudge(env, { eventsFor, nowMs: () => after + 2 * H })).level_reclaim.verdict, "PENDING");
  assert.equal(env.LAB_STORE.puts.length, puts);
  // six hours on: HELD, stamped once, still nothing recorded
  assert.equal((await runPaperJudge(env, { eventsFor, nowMs: () => after + 6 * H })).level_reclaim.verdict, "HELD");
  const w2 = JSON.parse(env.LAB_STORE.m.get(FUNDWAIT_KEY("level_reclaim")));
  assert.deepEqual([w2.since, w2.heldAt], [w1.since, new Date(after + 6 * H).toISOString()]);
  await runPaperJudge(env, { eventsFor, nowMs: () => after + 7 * H });
  assert.equal(JSON.parse(env.LAB_STORE.m.get(FUNDWAIT_KEY("level_reclaim"))).heldAt, w2.heldAt, "held stamped once");
  assert.equal(env.LAB_STORE.m.has(PJUDGE_KEY("level_reclaim")), false);
  // the series reads again: judged and recorded as usual, the stored wait never inside the record
  env.NEXUS_AGENT.get = realGet;
  assert.ok(series);
  assert.deepEqual((await runPaperJudge(env, { eventsFor, nowMs: () => after + 9 * H })).level_reclaim, { verdict: "PASS", recorded: true, now: true });
  const rec = JSON.parse(env.LAB_STORE.m.get(PJUDGE_KEY("level_reclaim")));
  assert.equal(rec.fundingMissing, 0);
  assert.equal(rec.fundingWaitStored, undefined);
});
