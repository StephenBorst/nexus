// The owner's Telegram digest + instant alerts (app/lib/opsDigest.mjs rules, opsDigest.mjs runner).
// Run: node --test opsDigest.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  alertsFor, alertText, digestText, digestDue, receiversFrom, digestState, HELLO_TEXT,
  DIGEST_STATE_KEY, DIGEST_DAY_KEY, DIGEST_HOUR_UTC, DIGEST_RUN_MINUTE,
} from "../../app/lib/opsDigest.mjs";
import { runOpsDigest, gatherFacts } from "./opsDigest.mjs";
import { BEAT_PREFIX } from "./jobBeats.mjs";

const NOW = Date.parse("2026-11-14T16:49:00Z");
const LR = "0x95e26e980e300c34360933b849457f42c6bd7622";

const facts = (over = {}) => ({
  asOf: NOW, boardAsOf: "2026-11-14T15:53:00Z",
  statuses: { level_reclaim: "Running", oi_div_reversal_4h: "Running", rsi_reset_deep: "Running", session_momentum: "Stopped" },
  counts: { running: 3, stopped: 1, live: 0 },
  paper: [
    { axis: "level_reclaim", count: 7, parity: "CLEAN", open: null,
      closed24h: [{ n: 7, coin: "XRP", side: "LONG", reason: "TP", r: 1.52, rBasis: "fill", tape: { entry: "ON_TAPE", exit: "NEAR" } }],
      quiet: { text: "no signal · 11 of 11 markets: no reclaim this hour", stale: false } },
    { axis: "oi_div_reversal_4h", count: 0, parity: "NO_DATA", closed24h: [], quiet: null,
      open: { coin: "ETH", side: "SHORT", openedAt: "2026-11-14T09:00:00.000Z" } },
  ],
  pending: [], receivers: null, ...over,
});

test("first run alerts nothing (no burst of 'news'); a strategy stopped or switched live and a drift alert once", () => {
  assert.deepEqual(alertsFor(null, facts()), []);
  const prev = digestState(facts());
  assert.deepEqual(alertsFor(prev, facts()), [], "nothing changed, nothing sent");
  const moved = facts({ statuses: { ...facts().statuses, rsi_reset_deep: "Stopped", level_reclaim: "Running · Live" } });
  assert.deepEqual(alertsFor(prev, moved).map((a) => a.text), ["level_reclaim: Running → Running · Live.", "rsi_reset_deep: Running → Stopped."]);
  assert.deepEqual(alertsFor(digestState(moved), moved), []);
  const old = { at: 1, stages: { level_reclaim: "PAPER" }, parity: {}, pending: [] };
  assert.deepEqual(alertsFor(old, facts()), [], "the state the old digest left behind is no burst either");
  const drift = facts();
  drift.paper[0] = { ...drift.paper[0], parity: "DRIFT", parityNote: "1 paper entry with no graded event, 0 graded events missed unexplained" };
  const d = alertsFor(prev, drift);
  assert.equal(d.length, 1);
  assert.match(d[0].text, /level_reclaim paper parity reads DRIFT: 1 paper entry with no graded event.*Explain it before trusting/);
  assert.deepEqual(alertsFor(digestState(drift), drift), [], "a drift alerts once, not every hour");
  assert.match(alertsFor(digestState(drift), facts())[0].text, /CLEAN again/);
});

test("a first-run drift still alerts: it blocks right now", () => {
  const drift = facts();
  drift.paper[1] = { ...drift.paper[1], parity: "UNVERIFIABLE" };
  assert.equal(alertsFor(null, drift).length, 1);
});

test("a new pending item alerts once; an unread board alerts nothing about strategies", () => {
  const prev = digestState(facts());
  const now = facts({ pending: [{ key: "history:x", text: "x's settled events changed." }] });
  assert.deepEqual(alertsFor(prev, now).map((a) => a.key), ["pending:history:x"]);
  assert.deepEqual(alertsFor(digestState(now), now), []);
  assert.deepEqual(alertsFor(prev, facts({ statuses: null, counts: null, pending: [] })), []);
});

test("the digest: what needs you, each paper run in R with its tape, the board; no paper dollars", () => {
  const t = digestText(facts({ receivers: { usdc: 312.4, nexus: 4_200_000, eth: 0.031, unread: 0 } }));
  assert.match(t, /^<b>Nexus · daily digest<\/b> · 2026-11-14/);
  assert.match(t, /Nothing waiting on you\./);
  assert.match(t, /level_reclaim · 7 trades · parity CLEAN/);
  assert.match(t, /#7 XRP LONG · target · \+1\.52R · tape ✓\/≈/);
  assert.match(t, /waiting: no signal · 11 of 11 markets: no reclaim this hour/);
  assert.match(t, /open: ETH SHORT since 2026-11-14 09:00 UTC/);
  assert.match(t, /3 running · 0 live · 1 stopped/);
  for (const x of [t, HELLO_TEXT]) assert.doesNotMatch(x, /\b(PASS|FAIL|CLEARED|TRADEABLE|REGISTERED|LEAD)\b|of 30|judg/i);
  assert.match(t, /312\.40 USDC · 4\.20M \$NEXUS · 0\.0310 ETH\./);
  assert.match(t, /Worth a sweep to the treasury Safe when you're ready\. Nothing moves on its own\./);
  assert.doesNotMatch(t.replace(/312\.40 USDC/, ""), /\$\d/, "no dollar figures for paper");
  assert.match(digestText(facts({ statuses: null, counts: null })), /unread/);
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

test("timing: once a day from 15:00 UTC, on the :49 run", () => {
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
const board = (statuses) => ({ asOf: "2026-11-14T15:53:00Z", pipeline: { reads: Object.entries(statuses).map(([axis, status]) => ({ axis, status, live: false })) } });
const cfg = { mode: "PAPER", signalMode: "LEVEL_RECLAIM", exitContract: "R_CONTRACT", symbols: ["PERP_XRP_USDC"] };
const env = (statuses = { level_reclaim: "running", oi_div_reversal_4h: "running" }) => ({
  TELEGRAM_TOKEN: "t", OPS_TELEGRAM_CHAT_ID: "42",
  LAB_STORE: kv({ [KEY]: board(statuses) }),
  NEXUS_AGENT: kv({
    [`agent:state:${LR}`]: { started_at: NOW - 5 * 86400_000, paper_trades: [], current_position: null },
    [`agent:config:${LR}`]: cfg,
    [`agent:signal:${LR}`]: { direction: "NONE", reason: "no signal · 11 of 11 markets: quiet", timestamp: NOW - 120_000 },
  }),
});
const tg = (ok = true) => { const sent = []; return { sent, fetchImpl: async (url, init) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ ok })); } }; };
const noEvents = async () => [];
const noRevenue = async () => ({ groups: [] });
const unreadFor = async () => ({ rows: [], failed: [], watched: [] }); // the market check has its own tests (unreadMarkets.test.mjs)

test("the runner reads only, sends to the owner's chat, and remembers what it saw", async () => {
  const e = env();
  const f = await gatherFacts(e, { scorecardKey: KEY, nowMs: NOW, eventsFor: noEvents, unreadFor });
  const lr = f.paper.find((p) => p.axis === "level_reclaim");
  assert.equal(lr.quiet.text, "no signal · 11 of 11 markets: quiet");
  assert.equal(f.paper.find((p) => p.axis === "oi_div_reversal_4h").unread, true, "no state = unread, never zeros");
  const t = tg();
  const r = await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW, fetchImpl: t.fetchImpl, eventsFor: noEvents, unreadFor, revenue: noRevenue });
  assert.equal(r.digest, true);
  assert.equal(t.sent.length, 2, "first run: hello + the digest, no alert burst");
  assert.match(t.sent[0].text, /digest is on/);
  assert.match(t.sent[1].text, /daily digest/);
  assert.equal(t.sent[0].chat_id, "42");
  assert.equal(t.sent[0].parse_mode, "HTML");
  assert.ok(e.LAB_STORE.m.has(DIGEST_STATE_KEY));
  assert.ok(e.LAB_STORE.m.has(DIGEST_DAY_KEY("2026-11-14")));
  const again = tg();
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW + 3600_000, fetchImpl: again.fetchImpl, eventsFor: noEvents, unreadFor, revenue: noRevenue });
  assert.equal(again.sent.length, 0, "an hour later, nothing new: nothing sent");
  for (const k of e.NEXUS_AGENT.m.keys()) assert.ok(k.startsWith("agent:") || k === `${BEAT_PREFIX}digest`, "agent keys are only read; its own heartbeat is the one thing it writes here");
});

test("a failed send keeps the old state, so the alert goes out next run (never lost, never doubled)", async () => {
  const e = env();
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW, fetchImpl: tg().fetchImpl, eventsFor: noEvents, unreadFor, revenue: noRevenue });
  e.LAB_STORE.m.set(KEY, JSON.stringify(board({ level_reclaim: "running", oi_div_reversal_4h: "stopped" })));
  const down = tg(false);
  const r = await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW + 3600_000, fetchImpl: down.fetchImpl, eventsFor: noEvents, unreadFor, revenue: noRevenue });
  assert.equal(r.sent, false);
  const up = tg();
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW + 7200_000, fetchImpl: up.fetchImpl, eventsFor: noEvents, unreadFor, revenue: noRevenue });
  assert.equal(up.sent.length, 1);
  assert.match(up.sent[0].text, /oi_div_reversal_4h: Running → Stopped\./);
  const after = tg();
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW + 3 * 3600_000, fetchImpl: after.fetchImpl, eventsFor: noEvents, unreadFor, revenue: noRevenue });
  assert.equal(after.sent.length, 0);
});

test("a hello that doesn't land is retried next run; nothing is remembered until it does", async () => {
  const e = env();
  const early = Date.parse("2026-11-14T10:49:00Z"); // before the digest hour: hello only
  const down = tg(false);
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => early, fetchImpl: down.fetchImpl, eventsFor: noEvents, unreadFor, revenue: noRevenue });
  assert.equal(e.LAB_STORE.m.has(DIGEST_STATE_KEY), false);
  const up = tg();
  await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => early + 3600_000, fetchImpl: up.fetchImpl, eventsFor: noEvents, unreadFor, revenue: noRevenue });
  assert.equal(up.sent.length, 1);
  assert.match(up.sent[0].text, /digest is on/);
  assert.ok(e.LAB_STORE.m.has(DIGEST_STATE_KEY));
});

test("no token or chat = no send, nothing remembered as sent", async () => {
  const e = { ...env(), TELEGRAM_TOKEN: undefined };
  const r = await runOpsDigest(e, { scorecardKey: KEY, nowMs: () => NOW, fetchImpl: tg().fetchImpl, eventsFor: noEvents, unreadFor, revenue: noRevenue });
  assert.equal(r.digest, false);
  assert.equal(e.LAB_STORE.m.has(DIGEST_DAY_KEY("2026-11-14")), false);
});
