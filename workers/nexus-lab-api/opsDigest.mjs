// ── The owner's Telegram digest + instant alerts: gather, compare, send (rules: app/lib/opsDigest.mjs) ─────────
// Hourly at :49 on lab-api's minute cron. READS: the stored scoreboard (running / live), the last
// reading of every market our strategies trade (unreadMarkets.mjs), each paper wallet's state + config +
// brain signal (NEXUS_AGENT), its tape checks (LAB_STORE), the graded events for parity
// (parityEvents.mjs, as GET /agent/:a/parity), signed claims, and once a day the revenue
// receivers' balances (revenue.mjs readRevenue, the RPCs /ops/revenue uses). WRITES only its own three keys:
// DIGEST_STATE_KEY (what this run saw), DIGEST_DAY_KEY (the day's digest went out) and its heartbeat. Sends to the owner's chat
// (OPS_TELEGRAM_CHAT_ID) with TELEGRAM_TOKEN. Trades, signs and moves nothing.
//
// A send that fails leaves the state as it was, so the same alert goes out on the next run, never lost or doubled.
// A run that got everything out stamps its own heartbeat (`digest`, jobBeats.mjs) LAST. This job can't report its own death, so
// the ops monitor watches that stamp (nexus-ledger-anchor monitor.mjs).
import { readsWithClaims } from "../../app/lib/paperClaim.mjs";
import { pipelineStatus } from "../../app/lib/wireStatus.mjs";
import { statusWordOf } from "../../app/lib/readBlock.mjs";
import { paperRun } from "../../app/lib/paperRun.mjs";
import { paperParity, axisForConfig, parityWindowStart } from "../../app/lib/paperParity.mjs";
import { recordedPause } from "../../app/lib/agentGuardrails.mjs";
import { quietLine } from "../../app/lib/quietLine.mjs";
import {
  DIGEST_STATE_KEY, DIGEST_DAY_KEY, HELLO_TEXT, digestState, alertsFor, alertText, digestText, digestDue, receiversFrom,
} from "../../app/lib/opsDigest.mjs";
import { readPaperClaims } from "./routes-paperclaim.mjs";
import { funnelDigestLine } from "./funnelStore.mjs";
import { crashDigestLine } from "./routes-crash.mjs";
import { readTape } from "./paperTape.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { readRevenue } from "./revenue.mjs";
import { watchdogLine, REGWATCH_KEY } from "./regWatch.mjs";
import { historyItems, slowBuildItems, BUILD_MS_KEY } from "./historyLedger.mjs";
import { readBeats, jobsLine, alertJobs, stampJob } from "./jobBeats.mjs";
import { liqGaps } from "./okxLiq.mjs";
import { getStrict } from "./strictRead.mjs";
import { SWEEP_LAST_KEY, sweepItems } from "./xraySweepHealth.mjs";
import { SETTLE_LAST_KEY, settleItems } from "./settlement.mjs";
import { readPulse } from "./routes-pulse.mjs";
import { engineBeats } from "../../app/lib/engineBeat.mjs";
import { RULE_CHECKS, ruleCheckLine } from "../../app/lib/ruleCheck.mjs";
import { buildRuleCheck } from "./routes-rulecheck.mjs";
import { findUnreadMarkets } from "./unreadMarkets.mjs";

const DAY_MS = 86_400_000;
const readJson = async (kv, key) => { try { const r = await kv.get(key); return r ? JSON.parse(r) : null; } catch { return null; } };

/** Everything the digest and the alerts read, from KV. `statuses: null` = the board was unreadable, `paper: null` = the paper claims were. */
export async function gatherFacts(env, { scorecardKey, nowMs = Date.now(), eventsFor = parityEvents, withReceivers = false, revenue = readRevenue, unreadFor = findUnreadMarkets } = {}) {
  const agentKv = env.NEXUS_AGENT || env.LAB_STORE;
  let board = null;
  for (const key of [scorecardKey, `${scorecardKey}:lastgood`]) { board = await readJson(env.LAB_STORE, key); if (board?.pipeline?.reads) break; board = null; }
  const statuses = board ? Object.fromEntries(board.pipeline.reads.filter((r) => r?.axis).map((r) => [r.axis, statusWordOf(r)])) : null;
  // Unread claims cost this run its parity checks and nothing else: the job alerts below must still go out.
  let claims = null;
  try { claims = await readPaperClaims(env); } catch (e) { console.error("[digest] paper claims unread:", String(e?.message || e)); }
  const reads = claims ? readsWithClaims(claims).map((r) => ({ axis: r.axis, wallet: r.paperWallet || null })) : [];

  const paper = claims ? [] : null;
  for (const r of reads.filter((x) => x.wallet)) {
    const w = r.wallet.toLowerCase();
    const [state, config, signal] = await Promise.all([
      readJson(agentKv, `agent:state:${w}`), readJson(agentKv, `agent:config:${w}`), readJson(agentKv, `agent:signal:${w}`),
    ]);
    if (!state) { paper.push({ axis: r.axis, unread: true }); continue; }
    let tape = null;
    try { tape = await readTape(env.LAB_STORE, w); } catch { tape = null; }
    const run = paperRun(r.axis, state, tape, { wallet: r.wallet });
    let parity = null, parityNote = null;
    try {
      const axis = axisForConfig(config);
      if (axis) {
        const [since] = parityWindowStart(state, nowMs);
        const events = await eventsFor(agentKv, config, axis);
        const openPosition = state.current_position?.paper ? state.current_position : null;
        const rep = paperParity({ trades: state.paper_trades || [], events, config, since, until: nowMs, openPosition, lastReset: state.last_reset ?? null, guard: recordedPause(state) });
        parity = rep.verdict || null;
        const c = rep.counts || {};
        if (parity === "DRIFT" || parity === "UNVERIFIABLE") parityNote = `${c.unmatchedTrades ?? 0} paper entr${c.unmatchedTrades === 1 ? "y" : "ies"} with no recorded event, ${c.missedUnexplained ?? 0} recorded event${c.missedUnexplained === 1 ? "" : "s"} missed unexplained`;
      }
    } catch { parity = null; }
    paper.push({
      axis: r.axis, wallet: w, count: run?.count ?? 0,
      closed24h: (run?.trades || []).filter((t) => nowMs - Date.parse(t.closedAt) <= DAY_MS),
      open: run?.open || null, quiet: state.current_position ? null : quietLine(signal, nowMs),
      parity, parityNote,
    });
  }

  let receivers = null;
  if (withReceivers) { try { receivers = receiversFrom(await revenue({})); } catch { receivers = null; } }
  // The on-chain → Lab watchdog's health (regWatch.mjs), so a blind spell shows in the digest too.
  const watchdog = watchdogLine(await readJson(env.LAB_STORE, REGWATCH_KEY), nowMs);
  // lab-api's own scheduled jobs (jobBeats.mjs): any that stopped finishing.
  let jobs = null, watchedJobs = null;
  try { const beats = await readBeats(env); jobs = jobsLine(beats, nowMs); watchedJobs = alertJobs(beats, nowMs); } catch { jobs = "Job stamps unread right now."; }
  // Hours the OKX liquidation recorder is missing. Recording only: this counts its hours, it never reads a value.
  let liq = null;
  try { liq = await liqGaps(env, nowMs); } catch (e) { console.error("[digest] liquidation hours unread:", String(e?.message || e)); }
  // Markets our running strategies trade that have had no reading for 12h, delisted ones named. null = the check itself failed.
  let unread = null;
  try { unread = await unreadFor(env, { now: nowMs }); } catch (e) { console.error("[digest] market check failed:", String(e?.message || e)); }
  // Engine callers' heartbeat (engineBeat.mjs): every engine's last call, from the pulse (its own 5-min cache).
  let engines = null, ruleChecks = [];
  try { engines = engineBeats((await readPulse(env, { scorecardKey }))?.engineRecords, nowMs); } catch { engines = null; }
  // Once a day: each rule-checked engine's posted vs skipped vs off-rule line (ruleCheck.mjs).
  if (withReceivers) {
    for (const w of Object.keys(RULE_CHECKS)) {
      try {
        const rc = await buildRuleCheck(env, w, { now: nowMs });
        const line = rc?.ok ? ruleCheckLine(rc, nowMs) : null;
        const caller = (engines || []).find((b) => b.wallet === w)?.caller || `${w.slice(0, 6)}…${w.slice(-4)}`;
        ruleChecks.push({ caller, line: line || "rule check unread right now." });
      } catch { ruleChecks.push({ caller: `${w.slice(0, 6)}…${w.slice(-4)}`, line: "rule check unread right now." }); }
    }
  }
  // What waits on the owner:
  const pending = [];
  // Settled events that changed between two scoreboard builds, and a rebuild nearing Cloudflare's CPU limit.
  pending.push(...historyItems(board?.history, nowMs), ...slowBuildItems(await readJson(env.LAB_STORE, BUILD_MS_KEY)));
  // Wallets the sweep keeps failing to read while the rest read fine (a sweep broken as a whole is its late heartbeat).
  pending.push(...sweepItems(await readJson(env.LAB_STORE, SWEEP_LAST_KEY)));
  // Open calls the settling job keeps failing to check while the rest settle (the job itself stopping is its late heartbeat).
  pending.push(...settleItems(await readJson(env.LAB_STORE, SETTLE_LAST_KEY)));
  const funnel = await funnelDigestLine(env, nowMs); // yesterday's funnel (funnelStore.mjs); null = nothing counted
  const crashes = await crashDigestLine(env, nowMs); // yesterday's crash screens; null = none
  return { asOf: nowMs, ...(funnel ? { funnel } : {}), ...(crashes ? { crashes } : {}), boardAsOf: board?.asOf || null, statuses, counts: board ? pipelineStatus(board)?.counts || null : null, paper, pending, receivers, watchdog, jobs, watchedJobs, liq, unread, engines, ruleChecks };
}

/** Send one message to the owner's chat. Returns true only on Telegram's ok. */
export async function sendOwner(env, text, { fetchImpl = globalThis.fetch } = {}) {
  if (!text || !env.TELEGRAM_TOKEN || !env.OPS_TELEGRAM_CHAT_ID) return false;
  try {
    const r = await fetchImpl(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: env.OPS_TELEGRAM_CHAT_ID, text, parse_mode: "HTML", disable_web_page_preview: true }),
    });
    const j = await r.json().catch(() => ({}));
    if (!j?.ok) console.error(`[digest] telegram refused: ${j?.description || r.status}`);
    return !!j?.ok;
  } catch (e) { console.error("[digest] telegram send failed:", String(e?.message || e)); return false; }
}

/** What the last run saw. Absent or broken = null (a first run). A store that won't answer THROWS: a misread state used to say hello again and repeat old alerts. */
async function readState(kv) {
  const raw = await getStrict(kv, DIGEST_STATE_KEY);
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}

/** One run: alerts for what changed, and the day's digest when due. */
export async function runOpsDigest(env, { scorecardKey, nowMs = () => Date.now(), fetchImpl = globalThis.fetch, eventsFor, revenue, unreadFor } = {}) {
  const now = nowMs();
  const day = new Date(now).toISOString().slice(0, 10);
  const sentToday = !!(await env.LAB_STORE.get(DIGEST_DAY_KEY(day)).catch(() => null));
  const due = digestDue(now, sentToday);
  const facts = await gatherFacts(env, { scorecardKey, nowMs: now, withReceivers: due, ...(eventsFor ? { eventsFor } : {}), ...(revenue ? { revenue } : {}), ...(unreadFor ? { unreadFor } : {}) });
  const prev = await readState(env.LAB_STORE);
  const alerts = alertsFor(prev, facts);
  const out = { alerts: alerts.length, digest: false, sent: true };
  // The very first run says hello, so a bot that can't reach the chat shows up today; until it lands, no state is
  // stored and the next run tries again.
  if (!prev) out.sent = await sendOwner(env, HELLO_TEXT, { fetchImpl });
  if (alerts.length && out.sent) out.sent = await sendOwner(env, alertText(alerts), { fetchImpl });
  // Remember what this run saw only once its alerts are out (or there were none). Anything unread keeps its last known value
  // (digestState): an unread board used to store nothing, so the same job alert went out again every hour it lasted.
  if (out.sent) await env.LAB_STORE.put(DIGEST_STATE_KEY, JSON.stringify(digestState(facts, prev)));
  if (due) {
    out.digest = await sendOwner(env, digestText(facts), { fetchImpl });
    if (out.digest) await env.LAB_STORE.put(DIGEST_DAY_KEY(day), String(now), { expirationTtl: 3 * 86400 });
  }
  // Finished = nothing still owed to the owner. Telegram refusing this worker for hours is a dead alert job too.
  if (out.sent && (!due || out.digest)) await stampJob(env, "digest", now);
  return out;
}

