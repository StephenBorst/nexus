// The owner's Telegram digest + instant alerts (app/lib/opsDigest.mjs rules, opsDigest.mjs runner).
// Run: node --test opsDigest.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  pendingItems, alertsFor, alertText, digestText, digestDue, receiversFrom, digestState, verdictSteps,
  DIGEST_STATE_KEY, DIGEST_DAY_KEY, DIGEST_HOUR_UTC, DIGEST_RUN_MINUTE,
} from "../../app/lib/opsDigest.mjs";
import { runOpsDigest, gatherFacts } from "./opsDigest.mjs";
import { PJUDGE_KEY } from "./paperJudge.mjs";
import { LIVE_PLAN_SIGS_KEY } from "../../app/lib/livePlanSign.mjs";
import { LIVE_PLAN_TEXT } from "../../app/lib/livePlanText.mjs";

// badge bar v2 (signed 2026-11-20): a PASS that beat ≥ 90% of its 300 random replays. Only this one lists live steps.
const BEAT = { verdict: "BEAT", pctBeaten: 93, usable: 300 };

const NOW = Date.parse("2026-11-14T16:49:00Z");
const LR = "0x95e26e980e300c34360933b849457f42c6bd7622";

test("pending: register (a setup exists), wire (none yet), sign (a claimed page unsigned)", () => {
  const p = pendingItems([
    { axis: "level_reclaim", stage: "PAPER", wallet: LR, hasSetup: true, signed: null },
    { axis: "session_fade", stage: "TRADEABLE", wallet: null, hasSetup: true, signed: null },
    { axis: "spot_absorb", stage: "TRADEABLE", wallet: null, hasSetup: false, signed: null },
    { axis: "btc_lead_lag", stage: "PAPER", wallet: "0x" + "7".repeat(40), hasSetup: true, signed: false },
  ]);
  assert.deepEqual(p.map((x) => x.key), ["register:session_fade", "wire:spot_absorb", "sign:btc_lead_lag"]);
  assert.match(p[1].text, /Ask Claude to build it/);
});

const facts = (over = {}) => ({
  asOf: NOW, boardAsOf: "2026-11-14T15:53:00Z",
  stages: { level_reclaim: "PAPER", oi_div_reversal_4h: "PAPER", rsi_reset_deep: "REGISTERED", session_momentum: "RETIRED" },
  paper: [
    { axis: "level_reclaim", count: 7, target: 30, parity: "CLEAN", verdict: null, open: null,
      closed24h: [{ n: 7, coin: "XRP", side: "LONG", reason: "TP", r: 1.52, rBasis: "fill", tape: { entry: "ON_TAPE", exit: "NEAR" } }],
      quiet: { text: "no signal · 11 of 11 markets: no reclaim this hour", stale: false } },
    { axis: "oi_div_reversal_4h", count: 0, target: 30, parity: "NO_DATA", verdict: null, closed24h: [], quiet: null,
      open: { coin: "ETH", side: "SHORT", openedAt: "2026-11-14T09:00:00.000Z" } },
  ],
  pending: [], receivers: null, ...over,
});

test("first run alerts nothing (no burst of 'news'); a stage move, a drift and a verdict alert once", () => {
  assert.deepEqual(alertsFor(null, facts()), []);
  const prev = digestState(facts());
  assert.deepEqual(alertsFor(prev, facts()), [], "nothing changed, nothing sent");
  const moved = facts({ stages: { ...facts().stages, rsi_reset_deep: "LEAD" } });
  assert.deepEqual(alertsFor(prev, moved).map((a) => a.text), ["rsi_reset_deep: REGISTERED → LEAD."]);
  const drift = facts();
  drift.paper[0] = { ...drift.paper[0], parity: "DRIFT", parityNote: "1 paper entry with no graded event, 0 graded events missed unexplained" };
  const d = alertsFor(prev, drift);
  assert.equal(d.length, 1);
  assert.match(d[0].text, /level_reclaim paper parity reads DRIFT: 1 paper entry with no graded event.*waits until it's explained/);
  assert.deepEqual(alertsFor(digestState(drift), drift), [], "a drift alerts once, not every hour");
  assert.match(alertsFor(digestState(drift), facts())[0].text, /CLEAN again/);
  const judged = facts();
  judged.paper[0] = { ...judged.paper[0], verdict: "PASS", randomCheck: BEAT };
  assert.match(alertsFor(prev, judged)[0].text, /judgment is recorded: PASS\. It licenses nothing by itself\./);
});

test("a first-run drift still alerts: it blocks right now", () => {
  const drift = facts();
  drift.paper[1] = { ...drift.paper[1], parity: "UNVERIFIABLE" };
  assert.equal(alertsFor(null, drift).length, 1);
});

test("a new pending item alerts once; an unread board alerts nothing about stages", () => {
  const prev = digestState(facts());
  const now = facts({ pending: [{ key: "sign:x", text: "Sign x's 30-trade rules on /ops/revenue." }] });
  assert.deepEqual(alertsFor(prev, now).map((a) => a.key), ["pending:sign:x"]);
  assert.deepEqual(alertsFor(digestState(now), now), []);
  assert.deepEqual(alertsFor(prev, facts({ stages: null, pending: [] })), []);
});

test("the digest: what needs you, each paper run in R with its tape, the board; no paper dollars", () => {
  const t = digestText(facts({ receivers: { usdc: 312.4, nexus: 4_200_000, eth: 0.031, unread: 0 } }));
  assert.match(t, /^<b>Nexus · daily digest<\/b> · 2026-11-14/);
  assert.match(t, /Nothing waiting on you\./);
  assert.match(t, /level_reclaim · 7 of 30 · parity CLEAN/);
  assert.match(t, /#7 XRP LONG · target · \+1\.52R · tape ✓\/≈/);
  assert.match(t, /waiting: no signal · 11 of 11 markets: no reclaim this hour/);
  assert.match(t, /open: ETH SHORT since 2026-11-14 09:00 UTC/);
  assert.match(t, /PAPER: level_reclaim, oi_div_reversal_4h · REGISTERED 1 · RETIRED 1/);
  assert.match(t, /312\.40 USDC · 4\.20M \$NEXUS · 0\.0310 ETH\./);
  assert.match(t, /Worth a sweep to the treasury Safe when you're ready\. Nothing moves on its own\./);
  assert.doesNotMatch(t.replace(/312\.40 USDC/, ""), /\$\d/, "no dollar figures for paper");
  assert.match(digestText(facts({ stages: null })), /Scoreboard unread right now: no stage claims\./);
});

test("after a PASS: the steps in order, what's done marked, the first open one is next", () => {
  const plan = { doc: "docs/research/live-plan-level-reclaim.md", signed: false };
  const fresh = verdictSteps({ axis: "level_reclaim", verdict: "PASS", randomCheck: BEAT }, { plan });
  assert.match(fresh.head, /level_reclaim PASSED its 30-trade judgment \(https:\/\/trade\.nexustradinglabs\.com\/proof\/paper\/level_reclaim\)/);
  assert.deepEqual(fresh.steps.map((s) => s.state), ["next", "later", "later", "later", "later"]);
  assert.match(fresh.steps[0].text, /sign it on https:\/\/trade\.nexustradinglabs\.com\/ops\/revenue\. Signing arms nothing\..*live-plan-level-reclaim\.md/);
  assert.match(fresh.steps[2].text, /GRADED_EXIT_LIVE_LIFT, in person/);
  assert.match(fresh.steps[3].text, /\$10 mechanics test.*preflight\?wallet=<the new wallet>/);
  const signed = verdictSteps({ axis: "level_reclaim", verdict: "PASS", randomCheck: BEAT }, { plan: { ...plan, signed: true } });
  assert.deepEqual(signed.steps.map((s) => s.state), ["done", "next", "later", "later", "later"]);
  const W = "0x" + "c".repeat(40);
  const armed = verdictSteps({ axis: "level_reclaim", verdict: "PASS", randomCheck: BEAT }, { plan: { ...plan, signed: true }, liftWallet: W });
  assert.deepEqual(armed.steps.map((s) => s.state), ["done", "done", "done", "next", "later"]);
  assert.match(armed.steps[3].text, new RegExp(`preflight\\?wallet=${W}`));
  const noPlan = verdictSteps({ axis: "oi_div_reversal_4h", verdict: "PASS", randomCheck: BEAT });
  assert.match(noPlan.steps[0].text, /Have Claude draft oi_div_reversal_4h's live plan: none exists yet/);
});

// pipeline-if-then.md § "Backwards moves" (borst 2026-11-15): the digest never lists "sign the plan" as next while the
// read is demoted or promotion-locked; it says why, and every other step waits behind it.
test("after a PASS on a demoted or locked read: one 'wait' step with the reason, nothing else is next", () => {
  const plan = { doc: "docs/research/live-plan-level-reclaim.md", signed: false };
  const lock = { lostStage: "PAPER", demotedAt: "2026-11-15T13:53:54.714Z", eventsAtDemotion: 99, cleanPasses: 0, lastPassAt: null };
  const demoted = verdictSteps({ axis: "level_reclaim", verdict: "PASS", randomCheck: BEAT }, { plan, stage: "REGISTERED" });
  assert.match(demoted.head, /PASSED its 30-trade judgment, but nothing can be signed yet/);
  assert.deepEqual(demoted.steps.map((s) => s.state), ["next", "later", "later", "later", "later", "later"]);
  assert.match(demoted.steps[0].text, /^Wait: the read is served REGISTERED; a live plan needs TRADEABLE or PAPER\. The paper wallet keeps running/);
  const locked = verdictSteps({ axis: "level_reclaim", verdict: "PASS", randomCheck: BEAT }, { plan, stage: "PAPER", lock });
  assert.match(locked.steps[0].text, /promotion locked since 2026-11-15 \(lost PAPER\): 0 of 2 clean daily reads/);
  assert.match(verdictSteps({ axis: "level_reclaim", verdict: "PASS", randomCheck: BEAT }, { plan, stage: null }).steps[0].text, /scoreboard is unread/);
  const clear = verdictSteps({ axis: "level_reclaim", verdict: "PASS", randomCheck: BEAT }, { plan, stage: "PAPER", lock: null });
  assert.equal(clear.steps[0].state, "next");
  assert.match(clear.steps[0].text, /sign it on/);
  const t = digestText({ asOf: Date.parse("2026-12-20T15:49:00Z"), stages: { level_reclaim: "REGISTERED" }, pending: [], paper: [
    { axis: "level_reclaim", count: 30, target: 30, parity: "CLEAN", verdict: "PASS", randomCheck: BEAT, plan, stage: "REGISTERED", lock,
      lockLine: "promotion locked since 2026-11-15 (lost PAPER): 0 of 2 clean daily reads at PAPER, 15 more new events (15 since the demotion)", closed24h: [] },
  ] });
  assert.match(t, /nothing can be signed yet/);
  assert.match(t, /\n {2}promotion locked since 2026-11-15/);
  assert.doesNotMatch(t, /\[next\] Refresh the live plan/);
});

test("after a FAIL or RESET: nothing goes live, one next step; no verdict = no steps", () => {
  const f = verdictSteps({ axis: "level_reclaim", verdict: "FAIL" });
  assert.match(f.head, /FAILED.*Nothing goes live\./);
  assert.match(f.steps[0].text, /gap question/);
  assert.match(verdictSteps({ axis: "x", verdict: "RESET" }).steps[0].text, /new dated rules page/);
  assert.equal(verdictSteps({ axis: "x", verdict: null }), null);
  assert.equal(verdictSteps({ axis: "x", verdict: "HELD" }), null);
});

test("a PASS alert points at the next step; the digest lists every step under Needs you", () => {
  const prev = digestState(facts());
  const judged = facts();
  judged.paper[0] = { ...judged.paper[0], verdict: "PASS", randomCheck: BEAT, plan: { doc: "docs/research/live-plan-level-reclaim.md", signed: false }, liftWallet: null };
  assert.match(alertsFor(prev, judged)[0].text, /PASS\. It licenses nothing by itself\. CLEARED\. Next: Refresh the live plan's numbers with Claude/);
  // Clear-day rehearsal (2026-11-29): the alert's "Next" is the digest's own first step, never "sign the plan" when
  // signing would be refused or there is no plan.
  const noPlan = facts();
  noPlan.paper[0] = { ...noPlan.paper[0], verdict: "PASS", randomCheck: BEAT, plan: null, liftWallet: null };
  assert.match(alertsFor(prev, noPlan)[0].text, /CLEARED\. Next: Have Claude draft level_reclaim's live plan: none exists yet/);
  const notBeat = facts();
  notBeat.paper[0] = { ...notBeat.paper[0], verdict: "PASS", randomCheck: { verdict: "DIDNT_BEAT", pctBeaten: 71.2, usable: 300 } };
  const nb = alertsFor(prev, notBeat)[0].text;
  assert.match(nb, /Not CLEARED: it didn't beat random entries on the same coins and side \(71% of 300, the bar is 90%\)\. Nothing goes live\./);
  assert.doesNotMatch(nb, /sign/);
  const locked = facts();
  locked.paper[0] = { ...locked.paper[0], verdict: "PASS", randomCheck: BEAT, plan: null, lock: { lostStage: "PAPER", demotedAt: "2026-11-15T00:00:00Z", eventsAtDemotion: 90, cleanPasses: 0, lastPassAt: null } };
  assert.match(alertsFor(prev, locked)[0].text, /PASS\. It licenses nothing by itself\. Not CLEARED yet\. Next: Wait: promotion locked/);
  const t = digestText(judged);
  assert.doesNotMatch(t, /Nothing waiting on you/);
  assert.match(t, /· level_reclaim PASSED its 30-trade judgment/);
  assert.match(t, / {2}1\. \[next\] Refresh the live plan/);
  assert.match(t, / {2}2\. \[ \] Fund a NEW dedicated wallet/);
  assert.match(t, / {2}5\. \[ \] After 10 live trades/);
  const failed = facts();
  failed.paper[0] = { ...failed.paper[0], verdict: "FAIL" };
  assert.match(alertsFor(prev, failed)[0].text, /FAIL\. It licenses nothing by itself\. Nothing goes live\./);
});

test("served text is escaped for Telegram HTML", () => {
  const f = facts();
  f.paper[0].quiet = { text: "<b>x</b> & y", stale: true };
  const t = digestText(f);
  assert.ok(t.includes("&lt;b&gt;x&lt;/b&gt; &amp; y (stale: the brain may be down)"));
  assert.equal(alertText([]), null);
  assert.equal(alertText([{ text: "a <b>" }]), "<b>Nexus · heads up</b>\n· a &lt;b&gt;");
});

test("receivers: tokens summed outside the Safe; unread counted, never 0", () => {
  const rev = { groups: [
    { id: "subs", rows: [{ sym: "USDC", amount: 200 }, { sym: "USDC", amount: 12.5 }, { sym: "$NEXUS", amount: 1e6 }] },
    { id: "x402", rows: [{ sym: "$NEXUS", amount: 3e6 }, { sym: "ETH", amount: 0.01 }, { sym: "USDC", amount: null }] },
    { id: "treasury", rows: [{ sym: "USDC", amount: 99999 }] },
  ] };
  const got = receiversFrom(rev);
  assert.deepEqual({ ...got, unreadRows: undefined }, { usdc: 212.5, nexus: 4e6, eth: 0.01, unread: 1, unreadRows: undefined });
  assert.equal(got.unreadRows.length, 1);
  assert.equal(receiversFrom(null), null);
});

test("the digest names each unread balance (a failed read is never a zero)", () => {
  const rev = { groups: [
    { id: "subs", rows: [{ sym: "USDC", chain: "arb", amount: null }, { sym: "$NEXUS", chain: "base", amount: 5e6 }] },
    { id: "x402", rows: [{ sym: "$NEXUS", chain: "base", amount: null }] },
    { id: "treasury", rows: [{ sym: "USDC", chain: "arb", amount: null }] },
  ] };
  const r = receiversFrom(rev);
  assert.deepEqual(r.unreadRows, ["subs receiver USDC on Arbitrum", "Bankr wallet $NEXUS on Base"], "the Safe isn't a receiver");
  const t = digestText(facts({ receivers: r }));
  assert.match(t, /5\.00M \$NEXUS\.\nUnread: subs receiver USDC on Arbitrum, Bankr wallet \$NEXUS on Base\./);
  const none = digestText(facts({ receivers: { usdc: 0, nexus: 0, eth: 0, unread: 2, unreadRows: ["a", "b"] } }));
  assert.match(none, /<b>Receivers, not swept<\/b>\nUnread: a, b\./);
  assert.match(digestText(facts({ receivers: { usdc: 0, nexus: 0, eth: 0, unread: 0, unreadRows: [] } })), /Nothing waiting\./);
});

test("timing: once a day from 15:00 UTC, on the :49 run (after the :47 judge)", () => {
  assert.equal(DIGEST_HOUR_UTC, 15);
  assert.equal(DIGEST_RUN_MINUTE, 49);
  assert.equal(digestDue(Date.parse("2026-11-14T14:49:00Z"), false), false);
  assert.equal(digestDue(Date.parse("2026-11-14T15:49:00Z"), false), true);
  assert.equal(digestDue(Date.parse("2026-11-14T15:49:00Z"), true), false);
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /if \(minute === DIGEST_RUN_MINUTE\) \{/);
});

// ── The runner on KV fixtures: what it reads, sends and stores ───────────────────────────────────
function kv(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]));
  return { m, async get(k) { return m.has(k) ? m.get(k) : null; }, async put(k, v) { m.set(k, v); }, async list() { return { keys: [] }; } };
}
const KEY = "axisbt:test";
const board = (stages) => ({ asOf: "2026-11-14T15:53:00Z", pipeline: { reads: Object.entries(stages).map(([axis, stage]) => ({ axis, stage })) } });
const cfg = { mode: "PAPER", signalMode: "LEVEL_RECLAIM", exitContract: "R_CONTRACT", symbols: ["PERP_XRP_USDC"] };
const env = (stages = { level_reclaim: "PAPER", oi_div_reversal_4h: "PAPER" }) => ({
  TELEGRAM_TOKEN: "t", OPS_TELEGRAM_CHAT_ID: "42",
  LAB_STORE: kv({ [KEY]: board(stages) }),
  NEXUS_AGENT: kv({
    [`agent:state:${LR}`]: { started_at: NOW - 5 * 86400_000, paper_trades: [], current_position: null },
    [`agent:config:${LR}`]: cfg,
    [`agent:signal:${LR}`]: { direction: "NONE", reason: "no signal · 11 of 11 markets: quiet", timestamp: NOW - 120_000 },
  }),
});
const tg = (ok = true) => { const sent = []; return { sent, fetchImpl: async (url, init) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ok })); } }; };
const noEvents = async () => [];
const noRevenue = async () => ({ groups: [] });

test("the runner reads only, sends to the owner's chat, and remembers what it saw", async () => {
  const e = env();
  const f = await gatherFacts(e, { scorecardKey: KEY, nowMs: NOW, eventsFor: noEvents });
  const lr = f.paper.find((p) => p.axis === "level_reclaim");
  assert.equal(lr.quiet.text, "no signal · 11 of 11 markets: quiet");
  assert.equal(f.paper.find((p) => p.axis === "oi_div_reversal_4h").unread, true, "no state = unread, never zeros");
  const t = tg();
  const r = await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW, fetchImpl: t.fetchImpl, eventsFor: noEvents, revenue: noRevenue });
  assert.equal(r.digest, true);
  assert.equal(t.sent.length, 2, "first run: hello + the digest, no alert burst");
  assert.match(t.sent[0].text, /digest is on/);
  assert.match(t.sent[1].text, /daily digest/);
  assert.equal(t.sent[0].chat_id, "42");
  assert.equal(t.sent[0].parse_mode, "HTML");
  assert.ok(e.LAB_STORE.m.has(DIGEST_STATE_KEY));
  assert.ok(e.LAB_STORE.m.has(DIGEST_DAY_KEY("2026-11-14")));
  const again = tg();
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW + 3600_000, fetchImpl: again.fetchImpl, eventsFor: noEvents, revenue: noRevenue });
  assert.equal(again.sent.length, 0, "an hour later, nothing new: nothing sent");
  for (const k of e.NEXUS_AGENT.m.keys()) assert.ok(k.startsWith("agent:"), "agent keys are only read");
});

test("the runner hands a PASS its plan (signed or not) and the armed wallet for its mode, read from the lift var", async () => {
  const e = env();
  e.LAB_STORE.m.set(PJUDGE_KEY("level_reclaim"), JSON.stringify({ verdict: "PASS", randomCheck: BEAT }));
  let lr = (await gatherFacts(e, { scorecardKey: KEY, nowMs: NOW, eventsFor: noEvents })).paper.find((p) => p.axis === "level_reclaim");
  assert.deepEqual(lr.plan, { doc: LIVE_PLAN_TEXT.level_reclaim.doc, signed: false });
  assert.equal(lr.liftWallet, null, "the lift is empty: nothing armed");
  e.LAB_STORE.m.set(LIVE_PLAN_SIGS_KEY, JSON.stringify({ level_reclaim: { [LIVE_PLAN_TEXT.level_reclaim.sha256]: { by: LR } } }));
  const W = "0x" + "c".repeat(40);
  e.GRADED_EXIT_LIVE_LIFT = `${W}@LEVEL_RECLAIM`;
  lr = (await gatherFacts(e, { scorecardKey: KEY, nowMs: NOW, eventsFor: noEvents })).paper.find((p) => p.axis === "level_reclaim");
  assert.equal(lr.plan.signed, true);
  assert.equal(lr.liftWallet, W);
  const other = (await gatherFacts(e, { scorecardKey: KEY, nowMs: NOW, eventsFor: noEvents })).paper.find((p) => p.axis === "oi_div_reversal_4h");
  assert.equal(other.plan, undefined, "no verdict = no after-verdict facts");
});

test("the runner hands each paper run its served stage and recorded promotion lock, and the lock's progress line", async () => {
  const e = env();
  const lock = { lostStage: "PAPER", demotedAt: "2026-11-15T13:53:54.714Z", eventsAtDemotion: 99, cleanPasses: 0, lastPassAt: null };
  const f = await gatherFacts(e, { scorecardKey: KEY, nowMs: NOW, eventsFor: noEvents, locks: { level_reclaim: lock } });
  const lr = f.paper.find((p) => p.axis === "level_reclaim");
  assert.equal(lr.stage, f.stages?.level_reclaim ?? null);
  assert.deepEqual(lr.lock, lock);
  assert.match(lr.lockLine, /^promotion locked since 2026-11-15 \(lost PAPER\): 0 of 2 clean daily reads at PAPER/);
  const other = f.paper.find((p) => p.axis === "oi_div_reversal_4h");
  if (other && !other.unread) { assert.equal(other.lock, null); assert.equal(other.lockLine, null); }
});

test("a failed send keeps the old state, so the alert goes out next run (never lost, never doubled)", async () => {
  const e = env();
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW, fetchImpl: tg().fetchImpl, eventsFor: noEvents, revenue: noRevenue });
  e.LAB_STORE.m.set(KEY, JSON.stringify(board({ level_reclaim: "PAPER", oi_div_reversal_4h: "RETIRED" })));
  const down = tg(false);
  const r = await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW + 3600_000, fetchImpl: down.fetchImpl, eventsFor: noEvents, revenue: noRevenue });
  assert.equal(r.sent, false);
  const up = tg();
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW + 7200_000, fetchImpl: up.fetchImpl, eventsFor: noEvents, revenue: noRevenue });
  assert.equal(up.sent.length, 1);
  assert.match(up.sent[0].text, /oi_div_reversal_4h: PAPER → RETIRED\./);
  const after = tg();
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW + 3 * 3600_000, fetchImpl: after.fetchImpl, eventsFor: noEvents, revenue: noRevenue });
  assert.equal(after.sent.length, 0);
});

test("a hello that doesn't land is retried next run; nothing is remembered until it does", async () => {
  const e = env();
  const early = Date.parse("2026-11-14T10:49:00Z"); // before the digest hour: hello only
  const down = tg(false);
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => early, fetchImpl: down.fetchImpl, eventsFor: noEvents, revenue: noRevenue });
  assert.equal(e.LAB_STORE.m.has(DIGEST_STATE_KEY), false);
  const up = tg();
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => early + 3600_000, fetchImpl: up.fetchImpl, eventsFor: noEvents, revenue: noRevenue });
  assert.equal(up.sent.length, 1);
  assert.match(up.sent[0].text, /digest is on/);
  assert.ok(e.LAB_STORE.m.has(DIGEST_STATE_KEY));
});

test("no token or chat = no send, nothing remembered as sent", async () => {
  const e = { ...env(), TELEGRAM_TOKEN: undefined };
  const r = await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW, fetchImpl: tg().fetchImpl, eventsFor: noEvents, revenue: noRevenue });
  assert.equal(r.digest, false);
  assert.equal(e.LAB_STORE.m.has(DIGEST_DAY_KEY("2026-11-14")), false);
});

test("badge bar v2: a PASS that didn't beat random (or whose check is unread / missing) lists no live steps", () => {
  const didnt = verdictSteps({ axis: "level_reclaim", verdict: "PASS", randomCheck: { verdict: "DIDNT_BEAT", pctBeaten: 71.4, usable: 300 } }, { stage: "PAPER" });
  assert.match(didnt.head, /didn't beat random entries on the same coins and side \(71% of 300, the bar is 90%\): not CLEARED\. Nothing goes live\./);
  assert.equal(didnt.steps.length, 1);
  assert.doesNotMatch(didnt.steps[0].text, /sign it|Fund a NEW|GRADED_EXIT_LIVE_LIFT/);
  assert.match(verdictSteps({ axis: "level_reclaim", verdict: "PASS", randomCheck: { verdict: "UNREAD", usable: 210 } }).head, /unread \(210 of 300 replays usable\): the badge waits/);
  assert.match(verdictSteps({ axis: "level_reclaim", verdict: "PASS" }).head, /no random-entry check was recorded/);
});
test("a judgment held on unread funding needs borst: listed once, until its verdict is recorded", async () => {
  const { fundingHoldItems } = await import("../../app/lib/opsDigest.mjs");
  const held = { axis: "level_reclaim", since: "2026-12-07T00:00:00Z", heldAt: "2026-12-07T06:00:00Z", trades: [3, 7] };
  const items = fundingHoldItems([held, { axis: "oi_div_reversal_4h", since: "2026-12-07T00:00:00Z", trades: [1] }]);
  assert.deepEqual(items.map((i) => i.key), ["funding:level_reclaim"], "a wait under 6h isn't borst's yet");
  assert.match(items[0].text, /HELD: funding for 2 of its trades is still unread after 6 hours\. It is never judged on missing funding \(your ruling, 2026-12-06\)/);
  assert.deepEqual(fundingHoldItems([held], { level_reclaim: true }), [], "recorded since = nothing to do");
});

test("gatherFacts lists a funding hold under pending (and only a held one with no recorded verdict)", async () => {
  const e = env();
  e.LAB_STORE.m.set("pfundwait:level_reclaim", JSON.stringify({ since: "2026-11-14T08:00:00Z", heldAt: "2026-11-14T14:00:00Z", trades: [4] }));
  e.LAB_STORE.m.set("pfundwait:oi_div_reversal_4h", JSON.stringify({ since: "2026-11-14T13:00:00Z", trades: [1] }));
  e.LAB_STORE.list = async ({ prefix }) => ({ keys: [...e.LAB_STORE.m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true });
  const f = await gatherFacts(e, { scorecardKey: KEY, nowMs: NOW, eventsFor: noEvents });
  assert.deepEqual(f.pending.filter((x) => x.key.startsWith("funding:")).map((x) => x.key), ["funding:level_reclaim"]);
});

// 2026-12-17: a PASS held because its random-entry check can't read the candle tape (paperJudge.mjs BADGEWAIT_KEY).
test("a PASS held on an unreadable candle tape needs borst once it has lasted two runs, until its verdict is recorded", async () => {
  const { badgeHoldItems } = await import("../../app/lib/opsDigest.mjs");
  const held = { axis: "btc_lead_lag", since: "2026-12-20T09:47:00.000Z", heldAt: "2026-12-20T10:47:00.000Z", error: "series_unread: candle:hist:PERP_XRP_USDC (kv 503)" };
  const items = badgeHoldItems([held, { axis: "confluence_follow", since: "2026-12-20T10:47:00.000Z", error: "x" }]);
  assert.deepEqual(items.map((i) => i.key), ["badgehold:btc_lead_lag"], "a single held run isn't borst's yet");
  assert.match(items[0].text, /^btc_lead_lag passed its 30 trades, but the PASS is HELD: its random-entry check can't read the recorded candle:hist:PERP_XRP_USDC series \(since 2026-12-20 09:47 UTC\)\. Nothing is recorded until it reads/);
  assert.deepEqual(badgeHoldItems([held], { btc_lead_lag: true }), [], "recorded since = nothing to do");
  assert.match(badgeHoldItems([{ ...held, error: "" }])[0].text, /can't read the hourly candle tape/);
});

test("gatherFacts lists a held PASS under pending; an unreadable hold record says so, never silence", async () => {
  const e = env();
  e.LAB_STORE.m.set("pbadgewait:btc_lead_lag", JSON.stringify({ since: "2026-11-14T08:47:00Z", heldAt: "2026-11-14T09:47:00Z", error: "series_unread: candle:hist:PERP_ETH_USDC (kv)" }));
  e.LAB_STORE.m.set("pbadgewait:spot_absorb", JSON.stringify({ since: "2026-11-14T09:47:00Z" }));
  e.LAB_STORE.list = async ({ prefix }) => ({ keys: [...e.LAB_STORE.m.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true });
  const f = await gatherFacts(e, { scorecardKey: KEY, nowMs: NOW, eventsFor: noEvents });
  assert.deepEqual(f.pending.filter((x) => x.key.startsWith("badgehold:")).map((x) => x.key), ["badgehold:btc_lead_lag"]);
  // the alert: a new pending item alerts once (the digest's pending rule)
  const { alertsFor, digestState } = await import("../../app/lib/opsDigest.mjs");
  const first = alertsFor(null, f).filter((a) => a.key === "pending:badgehold:btc_lead_lag");
  assert.equal(first.length, 0, "the first digest run is a baseline, never a burst");
  const before = digestState({ ...f, pending: f.pending.filter((x) => !x.key.startsWith("badgehold:")) });
  assert.equal(alertsFor(before, f).filter((a) => a.key === "pending:badgehold:btc_lead_lag").length, 1, "alerted once it appears");
  assert.equal(alertsFor(digestState(f), f).filter((a) => a.key === "pending:badgehold:btc_lead_lag").length, 0, "and not again");

  e.LAB_STORE.m.set("pbadgewait:btc_lead_lag", "{not json");
  const g = await gatherFacts(e, { scorecardKey: KEY, nowMs: NOW, eventsFor: noEvents });
  assert.deepEqual(g.pending.filter((x) => x.key.startsWith("badgehold:")).map((x) => x.key), ["badgehold:unread"]);
});
