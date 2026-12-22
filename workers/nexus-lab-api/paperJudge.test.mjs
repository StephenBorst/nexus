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
  assert.equal((await handlePaperJudge(["signals", "paper-judge", "not_registered"], new Request("https://x/"), env)).status, 404);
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

// ── Strict reads (audit 2026-12-17): a failed / corrupt KV read is never taken for "nothing stored" ──────────────────
const failOn = (store, pred) => {
  const real = store.get;
  store.get = async (k) => { if (pred(k)) throw new Error("kv 503"); return real.call(store, k); };
  return () => { store.get = real; };
};

test("a recorded verdict that can't be read is never re-judged over: nothing written, the run carries on", async () => {
  const { env, eventsFor, after } = setup(30);
  await runPaperJudge(env, { eventsFor, nowMs: () => after });
  const frozen = env.LAB_STORE.m.get(PJUDGE_KEY("level_reclaim"));
  assert.equal(JSON.parse(frozen).verdict, "PASS");
  // The run turns into 30 losers: a re-judge would now write FAIL with a new judgedAt.
  env.NEXUS_AGENT.m.set(`agent:state:${W}`, JSON.stringify(setup(30, { exit: 90 }).state));
  const puts = env.LAB_STORE.puts.length;

  const restore = failOn(env.LAB_STORE, (k) => k === PJUDGE_KEY("level_reclaim"));
  const r = await runPaperJudge(env, { eventsFor, nowMs: () => after + 5 * H });
  assert.equal(r.level_reclaim.verdict, null);
  assert.match(r.level_reclaim.error, /series_unread: pjudge:level_reclaim/);
  assert.ok(Object.keys(r).length > 1, "the other reads were still visited");
  assert.equal(env.LAB_STORE.puts.length, puts, "nothing written");
  assert.equal(env.LAB_STORE.m.get(PJUDGE_KEY("level_reclaim")), frozen, "the frozen record is untouched");
  // the route answers 503, never a live verdict in the record's place
  const res = await handlePaperJudge(["signals", "paper-judge", "level_reclaim"], new Request("https://x/"), env);
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { ok: false, error: "judgment_unread", axis: "level_reclaim" });
  restore();

  // A corrupt record is not "not recorded" either.
  env.LAB_STORE.m.set(PJUDGE_KEY("level_reclaim"), "{not json");
  const r2 = await runPaperJudge(env, { eventsFor, nowMs: () => after + 6 * H });
  assert.match(r2.level_reclaim.error, /corrupt/);
  assert.equal(env.LAB_STORE.m.get(PJUDGE_KEY("level_reclaim")), "{not json", "never overwritten");
  assert.equal(env.LAB_STORE.puts.length, puts);
});

test("a stored record read once after one failed get is still read (the strict read retries once)", async () => {
  const { env, eventsFor, after } = setup(30);
  await runPaperJudge(env, { eventsFor, nowMs: () => after });
  const real = env.LAB_STORE.get;
  let failed = false;
  env.LAB_STORE.get = async (k) => { if (k === PJUDGE_KEY("level_reclaim") && !failed) { failed = true; throw new Error("kv blip"); } return real.call(env.LAB_STORE, k); };
  const r = await runPaperJudge(env, { eventsFor, nowMs: () => after + H });
  assert.deepEqual(r.level_reclaim, { verdict: "PASS", recorded: true });
});

test("an unreadable funding-wait record never restarts the 6h clock: the read is skipped for the hour", async () => {
  const { FUNDWAIT_KEY } = await import("./paperJudge.mjs");
  const { env, eventsFor, after } = setup(30);
  failOn(env.NEXUS_AGENT, (k) => k === "oi:hist:PERP_ETH_USDC"); // funding unread: the wait starts
  assert.equal((await runPaperJudge(env, { eventsFor, nowMs: () => after })).level_reclaim.verdict, "PENDING");
  const stored = env.LAB_STORE.m.get(FUNDWAIT_KEY("level_reclaim"));
  assert.equal(JSON.parse(stored).since, new Date(after).toISOString());
  const puts = env.LAB_STORE.puts.length;

  // Six hours on, the wait record itself won't read: before, that read as "no wait" and wrote a fresh `since`.
  const restore = failOn(env.LAB_STORE, (k) => k === FUNDWAIT_KEY("level_reclaim"));
  const r = await runPaperJudge(env, { eventsFor, nowMs: () => after + 6 * H });
  assert.equal(r.level_reclaim.verdict, null);
  assert.match(r.level_reclaim.error, /series_unread: pfundwait:level_reclaim/);
  assert.equal(env.LAB_STORE.puts.length, puts, "nothing written");
  assert.equal(env.LAB_STORE.m.get(FUNDWAIT_KEY("level_reclaim")), stored, "the wait keeps its start");
  restore();
  // it reads again: HELD at 6h from the ORIGINAL start
  assert.equal((await runPaperJudge(env, { eventsFor, nowMs: () => after + 6 * H })).level_reclaim.verdict, "HELD");
  assert.equal(JSON.parse(env.LAB_STORE.m.get(FUNDWAIT_KEY("level_reclaim"))).since, new Date(after).toISOString());
});

test("a corrupt funding series is unread funding (the signed wait), never zero funding", async () => {
  const { env, eventsFor, after } = setup(30);
  env.NEXUS_AGENT.m.set("oi:hist:PERP_ETH_USDC", "{not json");
  const r = await runPaperJudge(env, { eventsFor, nowMs: () => after });
  assert.equal(r.level_reclaim.verdict, "PENDING");
  assert.ok(r.level_reclaim.fundingWait, "the funding wait starts");
  assert.equal(env.LAB_STORE.m.has(PJUDGE_KEY("level_reclaim")), false);
});

test("a PASS whose candle tape can't be read is held for the next hour, never stored with an UNREAD random check", async () => {
  const { env, eventsFor, after } = setup(30);
  const restore = failOn(env.NEXUS_AGENT, (k) => k === "candle:hist:PERP_ETH_USDC");
  const r = await runPaperJudge(env, { eventsFor, nowMs: () => after });
  assert.equal(r.level_reclaim.verdict, null);
  assert.match(r.level_reclaim.error, /series_unread: candle:hist:PERP_ETH_USDC/);
  assert.equal(env.LAB_STORE.m.has(PJUDGE_KEY("level_reclaim")), false, "nothing recorded");
  restore();
  assert.deepEqual((await runPaperJudge(env, { eventsFor, nowMs: () => after + H })).level_reclaim, { verdict: "PASS", recorded: true, now: true });
});

test("a wide-stop run (session_momentum) is judged from its own table at 30, never a thrown null window", async () => {
  const { WIDE_JUDGMENTS } = await import("../../app/lib/paperJudge.mjs");
  const { PJUDGE_WIDE_KEY } = await import("./paperJudge.mjs");
  assert.ok(WIDE_JUDGMENTS.session_momentum, "a wide run exists");
  assert.notEqual(PAPER_JUDGMENTS.session_momentum.wallet, WIDE_JUDGMENTS.session_momentum.wallet, "apart from its house run");
  const SW = WIDE_JUDGMENTS.session_momentum.wallet.toLowerCase();
  const { state, eventsFor } = setup(30);
  const env = {
    NEXUS_AGENT: kv({ [`agent:state:${SW}`]: state, [`agent:config:${SW}`]: { mode: "PAPER", signalMode: "REGISTERED_READ", read: "session_momentum", symbols: ["PERP_ETH_USDC"], maxTradesPerDay: 24 },
      "oi:hist:PERP_ETH_USDC": Array.from({ length: 900 }, (_, k) => ({ t: T0 - 20 * H + k * H, funding: 0 })) }),
    LAB_STORE: kv({ [PTAPE_KEY(SW)]: JSON.parse(setup(30).env.LAB_STORE.m.get(PTAPE_KEY(W))) }),
  };
  const after = judgeWindow("session_momentum", state, { judgments: WIDE_JUDGMENTS }).readableAt + 1;
  const r = await runPaperJudge(env, { eventsFor, nowMs: () => after, wide: true });
  assert.equal(r.session_momentum.error, undefined);
  assert.deepEqual(r.session_momentum, { verdict: "PASS", recorded: true, now: true });
  assert.equal(JSON.parse(env.LAB_STORE.m.get(PJUDGE_WIDE_KEY("session_momentum"))).trades.length, 30);
});

test("a held PASS is noted for the owner digest: written once, stamped heldAt after two runs", async () => {
  const { BADGEWAIT_KEY } = await import("./paperJudge.mjs");
  const { env, eventsFor, after } = setup(30);
  const restore = failOn(env.NEXUS_AGENT, (k) => k === "candle:hist:PERP_ETH_USDC");
  const r = await runPaperJudge(env, { eventsFor, nowMs: () => after });
  assert.equal(r.level_reclaim.badgeHold, true);
  const h1 = JSON.parse(env.LAB_STORE.m.get(BADGEWAIT_KEY("level_reclaim")));
  assert.deepEqual([h1.since, h1.heldAt], [new Date(after).toISOString(), undefined]);
  assert.match(h1.error, /candle:hist:PERP_ETH_USDC/);
  // still held 30 min later (a re-run): nothing rewritten
  const puts = env.LAB_STORE.puts.length;
  await runPaperJudge(env, { eventsFor, nowMs: () => after + 30 * 60000 });
  assert.equal(env.LAB_STORE.puts.length, puts);
  // the next hourly run: stamped heldAt, once
  await runPaperJudge(env, { eventsFor, nowMs: () => after + H });
  const h2 = JSON.parse(env.LAB_STORE.m.get(BADGEWAIT_KEY("level_reclaim")));
  assert.deepEqual([h2.since, h2.heldAt], [h1.since, new Date(after + H).toISOString()]);
  await runPaperJudge(env, { eventsFor, nowMs: () => after + 2 * H });
  assert.equal(JSON.parse(env.LAB_STORE.m.get(BADGEWAIT_KEY("level_reclaim"))).heldAt, h2.heldAt, "stamped once");
  // reads again: recorded; the hold record stays as history, the digest drops it (verdict recorded)
  restore();
  assert.equal((await runPaperJudge(env, { eventsFor, nowMs: () => after + 3 * H })).level_reclaim.recorded, true);
  // a hold record that can't be read is never overwritten (its `since` survives)
  const { env: e2, eventsFor: ev2, after: a2 } = setup(30);
  e2.LAB_STORE.m.set(BADGEWAIT_KEY("level_reclaim"), JSON.stringify({ since: "2026-01-01T00:00:00.000Z" }));
  failOn(e2.NEXUS_AGENT, (k) => k === "candle:hist:PERP_ETH_USDC");
  failOn(e2.LAB_STORE, (k) => k === BADGEWAIT_KEY("level_reclaim"));
  const r2 = await runPaperJudge(e2, { eventsFor: ev2, nowMs: () => a2 });
  assert.equal(r2.level_reclaim.badgeHold, true, "the hold itself still reported in the run's output");
  assert.equal(JSON.parse(e2.LAB_STORE.m.get(BADGEWAIT_KEY("level_reclaim"))).since, "2026-01-01T00:00:00.000Z");
});
