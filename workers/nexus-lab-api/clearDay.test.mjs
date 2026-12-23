// The clear-day fire drill (borst 2026-11-29: "rehearse the day a read clears; a bug that day is unrecoverable trust
// damage"). One board with TWO reads at Paper, only one of them cleared, run through every surface's real code: the
// /proof headline + status + read table, the Lab bar, the pulse (landing + share post + card + /proof's boot snapshot),
// the paid feed gate and route, the house caller (dry run) and its status, the bell / Wire rows, the hourly Telegram
// push and the owner's alert. Then the worlds where NOTHING may flip: a FAIL, a PASS that didn't beat random, a locked
// PASS, a failing label, a stale board. Any surface that flips early, late, or names the wrong read fails here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { proofHeadline } from "../../app/lib/proofCopy.mjs";
import { boardGroups, isCleared } from "../../app/lib/signalCard.mjs";
import { stageWordOf } from "../../app/lib/readPipeline.mjs";
import { statusCounts } from "../../app/lib/proofLayout.mjs";
import { statusLine } from "../../app/lib/wireStatus.mjs";
import { pipelineStatus } from "../../app/lib/wireStatus.mjs";
import { clearedSignals } from "../../app/lib/signalProgress.mjs";
import { recordShareText, recordCard } from "../../app/lib/recordShare.mjs";
import { proofSnapshotHtml } from "../../app/lib/proofSnapshot.mjs";
import { readRows } from "../../app/lib/signals.mjs";
import { alertsFor } from "../../app/lib/opsDigest.mjs";
import { buildPulse } from "./routes-pulse.mjs";
import { handleReadSignals } from "./routes-readsignals.mjs";
import { generateReadHouseCalls, handleReadHouse } from "./readHouseCaller.mjs";
import { pushPick, pushText } from "./signal-delivery.mjs";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const CLEAR = "btc_lead_lag";            // a sold read with a house caller
const OTHER = "oi_div_reversal_4h";      // also at Paper, never cleared in these worlds
const W1 = "0x1f74e1ec61427c9ba3f95d7f406a195b7fbdeeeb";
const W2 = "0xd446ace5934a0a337a9ee5f0d8ad37fdf8a1e2cd";
const HOUSE = "0x65ec00000000000000000000000000000000c0c8";
const NAME = "BTC impulse, lagging alt follows";
const OTHER_NAME = "Extreme 4h move on falling OI, faded";

const row = (axis, wallet, events) => ({ axis, side: "BOTH", stage: "PAPER", paperWallet: wallet, failing: null, registeredAt: "2026-11-08T00:00:00Z",
  numbers: { events, meanR: 0.38, stable: true, beatsRandomPct: 99, holdoutEvents: 40, holdoutMeanR: 0.2, holdoutBeatsRandomPct: 80, exitTrades: 77, exitNetBps: 186.7 } });
const board = (asOf = new Date(NOW - 20 * 60000).toISOString()) => ({
  asOf,
  // OTHER first: a reader that takes the list's first entry names the wrong read
  axes: [{ name: OTHER, label: OTHER_NAME, r: { samples: 140, hitRate: 46, meanR: 0.2 }, oos: { r: { samples: 90, hitRate: 45, meanR: 0.2 } } },
    { name: CLEAR, label: NAME, r: { samples: 300, hitRate: 50, meanR: 0.3 }, oos: { r: { samples: 158, hitRate: 47, meanR: 0.38 } } }],
  pipeline: { reads: [row(OTHER, W2, 90), row(CLEAR, W1, 158)] },
});
const BEAT = { verdict: "BEAT", pctBeaten: 93.3, usable: 300, runs: 300 };
const judgedAt = new Date(NOW - 2 * 3600e3).toISOString();

const kv = (init = {}) => { const m = new Map(Object.entries(init)); return {
  m, get: async (k) => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); },
  list: async ({ prefix = "" } = {}) => ({ keys: [...m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }),
}; };

/** One world: the board, the recorded verdict for CLEAR (null = none), the locks. Every surface, through its real code. */
async function surfaces({ sc = board(), rec = null, locks = {} } = {}) {
  const judgments = rec ? { [CLEAR]: { recorded: true, verdict: rec.verdict, randomCheck: rec.randomCheck || null, judgedAt: rec.judgedAt } } : {};
  const env = {
    LAB_STORE: kv({ sc: JSON.stringify(sc), ...(rec ? { [`pjudge:${CLEAR}`]: JSON.stringify({ axis: CLEAR, wallet: W1, target: 30, ...rec }) } : {}) }),
    NEXUS_AGENT: kv({ [`agent:state:${W1}`]: JSON.stringify({ paper_agg: { trades: 30 } }), [`agent:state:${W2}`]: JSON.stringify({ paper_agg: { trades: 30 } }) }),
    HOUSE_READ_CALLER_ADDRESS: HOUSE,
  };
  const out = {};
  out.headline = proofHeadline(sc, NOW, { judgments, locks });
  out.status = statusLine(statusCounts(boardGroups(sc.axes, sc.pipeline.reads, [], { judgments, locks })));
  out.tableWord = Object.fromEntries(sc.pipeline.reads.map((r) => [r.axis, stageWordOf(r, isCleared(r, judgments[r.axis], locks))]));
  out.labBar = pipelineStatus(sc, { judgments, locks, archived: [] })?.line;
  out.pulse = await buildPulse(env, { now: NOW, scorecardKey: "sc", locks });
  out.post = recordShareText(out.pulse, NOW);
  out.card = recordCard(out.pulse, NOW);
  out.snapshot = proofSnapshotHtml(out.pulse);
  const feed = await handleReadSignals(["signals", "read", CLEAR], new Request(`https://x/signals/read/${CLEAR}`), env,
    { scorecardKey: "sc", now: () => NOW, locks, read: async () => [{ symbol: "ETH", side: "LONG", event_at: new Date(NOW - 600e3).toISOString() }] });
  out.feed = { status: feed.status, body: await feed.json() };
  out.house = await generateReadHouseCalls(env, CLEAR, { dryRun: true, scorecardKey: "sc", now: () => NOW, locks,
    read: async () => [{ symbol: "ETH", side: "LONG", event_at: new Date(NOW - 600e3).toISOString() }],
    readMark: async () => ({ px: 1700, at: new Date(NOW).toISOString() }), readAtr: async () => 0.012 });
  out.houseStatus = await (await handleReadHouse(["signals", "read-house"], new Request("https://x/signals/read-house"), env, { scorecardKey: "sc", locks })).json();
  const runs = { [CLEAR]: { ok: true, count: 30, target: 30, open: { coin: "SOL", side: "LONG", openedAt: new Date(NOW - 5 * 3600e3).toISOString() }, trades: [] } };
  out.bell = readRows(sc, runs, NOW, { judgments, locks });
  out.push = pushPick(out.bell);
  const prev = { at: "x", stages: {}, parity: {}, verdicts: { [CLEAR]: null }, pending: [], quietEngines: null };
  const reg = sc.pipeline.reads.find((r) => r.axis === CLEAR);
  out.alert = rec ? alertsFor(prev, { stages: null, pending: [], paper: [{ axis: CLEAR, verdict: rec.verdict, randomCheck: rec.randomCheck || null, parity: "CLEAN", stage: reg.stage, lock: locks[CLEAR] || null, failing: reg.failing || null, plan: null }] })[0]?.text : null;
  return out;
}

test("clear day: every surface flips together, names the read that cleared by its name, and nothing else", async () => {
  const s = await surfaces({ rec: { verdict: "PASS", randomCheck: BEAT, judgedAt } });
  // /proof + the Lab
  assert.equal(s.headline.cleared, true);
  assert.deepEqual(s.headline.axes, [CLEAR]);
  assert.equal(s.headline.title, `A read cleared the bar: ${NAME}.`);
  assert.match(s.headline.sub, /beat 90% of random entries/);
  assert.equal(s.status, "1 cleared · 1 lead · 0 still testing");
  assert.equal(s.labBar, s.status, "the Lab bar prints /proof's line");
  assert.deepEqual(s.tableWord, { [CLEAR]: "CLEARED", [OTHER]: "Paper" });
  // the pulse and everything built on it: only the cleared read, by name
  assert.equal(s.pulse.headline.cleared, true);
  assert.deepEqual(clearedSignals(s.pulse).map((x) => x.axis), [CLEAR]);
  assert.match(s.post, new RegExp(`${NAME} cleared the bar \\(77 graded-exit trades\\)\\. On paper: 30 of 30\\. Nothing armed\\.`));
  assert.equal(s.card.signal.title, `${NAME} cleared the bar · 77 graded-exit trades`);
  assert.match(s.snapshot, new RegExp(NAME));
  for (const t of [s.post, s.card.signal.title, s.snapshot]) assert.ok(!t.includes(OTHER) && !t.includes(OTHER_NAME), "the read that didn't clear is never named");
  // the paid feed + the house caller turn on
  assert.equal(s.feed.status, 200);
  assert.equal(s.feed.body.cleared, true);
  assert.equal(s.feed.body.grade.cleared, true);
  assert.deepEqual(s.feed.body.grade.paper, { verdict: "PASS", beatRandomPct: 93.3 });
  assert.equal(s.house.dryRun, true);
  assert.equal(s.house.candidates.length, 1);
  const c = s.house.candidates[0];
  assert.deepEqual([c.symbol, c.direction, c.entryPrice, c.timeStopH], ["ETH", "LONG", 1700, 168]);
  assert.ok(Math.abs((c.entryPrice - c.stopLoss) - 1.2 * 0.012 * 1700) < 0.05, "stop = 1.2× ATR (the frozen contract)");
  assert.equal(s.houseStatus.enabled, true);
  // the announcement: bell / Wire row, the stage line, the hourly push, the owner's alert
  const cleared = s.bell.find((r) => r.id === `read-cleared-${CLEAR}`);
  assert.ok(cleared, "the cleared row exists");
  assert.equal(cleared.title, `A read cleared the bar: ${NAME}`);
  assert.match(cleared.detail, /beat 93% of 300 random entries .* Nothing is armed\./);
  assert.match(cleared.graded, /^CLEARED · /);
  assert.match(s.bell.find((r) => r.id.startsWith(`read-open-${CLEAR}`)).graded, /^CLEARED · /);
  assert.equal(s.push.id, `read-cleared-${CLEAR}`, "the hourly push sends the clear (the newest READ row)");
  assert.match(pushText(s.push), /a read cleared the bar/);
  assert.match(s.alert, /PASS\. It licenses nothing by itself\. CLEARED\. Next: Have Claude draft btc_lead_lag's live plan: none exists yet/);
  for (const t of [s.headline.title, s.headline.sub, s.post, cleared.detail, pushText(s.push)]) assert.doesNotMatch(t, /\bproven\b|\bedge\b|guarantee/i);
});

const NOT_CLEARED = {
  "a FAIL": { rec: { verdict: "FAIL", judgedAt } },
  "a PASS that didn't beat random": { rec: { verdict: "PASS", randomCheck: { verdict: "DIDNT_BEAT", pctBeaten: 71.2, usable: 300 }, judgedAt } },
  "a PASS with its random check unread": { rec: { verdict: "PASS", randomCheck: { verdict: "UNREAD", usable: 120 }, judgedAt } },
  "a locked PASS": { rec: { verdict: "PASS", randomCheck: BEAT, judgedAt }, locks: { [CLEAR]: { lostStage: "PAPER", demotedAt: "2026-12-19T00:00:00Z", eventsAtDemotion: 150, cleanPasses: 0, lastPassAt: null } } },
  "a PASS on a failing read": { rec: { verdict: "PASS", randomCheck: BEAT, judgedAt }, sc: (() => { const b = board(); b.pipeline.reads[1].failing = ["main card: 120 events, mean R -0.1"]; return b; })() },
  "no recorded verdict": { rec: null },
};

for (const [name, world] of Object.entries(NOT_CLEARED)) {
  test(`${name}: nothing flips anywhere`, async () => {
    const s = await surfaces(world);
    assert.equal(s.headline.cleared, false);
    assert.equal(s.headline.title, "No bot has cleared for real money yet.");
    assert.match(s.status, /^0 cleared/);
    assert.notEqual(s.tableWord[CLEAR], "CLEARED");
    assert.equal(s.pulse.headline?.cleared ?? false, false);
    assert.deepEqual(clearedSignals(s.pulse), []);
    assert.doesNotMatch(s.post, /cleared the bar/);
    assert.equal(s.card.signal, null);
    assert.doesNotMatch(s.snapshot, /cleared the bar/);
    assert.equal(s.feed.status, 403);
    assert.equal(s.feed.body.error, "not_cleared");
    assert.equal(s.house.skipped, "not_cleared");
    assert.equal(s.houseStatus.enabled, false);
    assert.ok(!s.bell.some((r) => r.cleared || /CLEARED/.test(r.graded || "")), "no CLEARED on the bell, the Wire or the push");
    if (s.alert) assert.doesNotMatch(s.alert, /(?<!Not )CLEARED\. Next|sign the live plan/);
  });
}

test("a stale board claims nothing on the headline or the pulse, whatever is recorded", async () => {
  const s = await surfaces({ sc: board(new Date(NOW - 8 * 3600e3).toISOString()), rec: { verdict: "PASS", randomCheck: BEAT, judgedAt } });
  assert.equal(s.headline.cleared, false);
  assert.equal(s.pulse.headline?.cleared ?? false, false);
  assert.doesNotMatch(s.post, /cleared the bar/);
});

test("the clear is news for a week, then the read keeps its CLEARED line without the row", async () => {
  const later = await surfaces({ rec: { verdict: "PASS", randomCheck: BEAT, judgedAt: new Date(NOW - 8 * 86400e3).toISOString() } });
  assert.ok(!later.bell.some((r) => r.id === `read-cleared-${CLEAR}`), "after 7 days the announcement row is gone");
  assert.match(later.bell.find((r) => r.id.startsWith(`read-open-${CLEAR}`)).graded, /^CLEARED · /);
});
