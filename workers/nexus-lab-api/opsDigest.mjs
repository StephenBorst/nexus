// ── The owner's Telegram digest + instant alerts: gather, compare, send (rules: app/lib/opsDigest.mjs) ─────────
// Hourly at :49 on lab-api's minute cron. READS: the stored scoreboard (stages), each paper wallet's state + config +
// brain signal (NEXUS_AGENT), its tape checks and recorded judgment (LAB_STORE), the graded events for parity
// (parityEvents.mjs, as GET /agent/:a/parity), signed claims + judgment signatures, and once a day the revenue
// receivers' balances (revenue.mjs readRevenue, the RPCs /ops/revenue uses). WRITES only its own two keys:
// DIGEST_STATE_KEY (what this run saw) and DIGEST_DAY_KEY (the day's digest went out). Sends to the owner's chat
// (OPS_TELEGRAM_CHAT_ID) with TELEGRAM_TOKEN. Trades, signs and moves nothing.
//
// A send that fails leaves the state as it was, so the same alert goes out on the next run, never lost or doubled.
import { readsWithClaims, PAPER_SETUPS } from "../../app/lib/paperClaim.mjs";
import { judgmentsFor } from "../../app/lib/paperJudge.mjs";
import { paperRun } from "../../app/lib/paperRun.mjs";
import { paperParity, axisForConfig, parityWindowStart } from "../../app/lib/paperParity.mjs";
import { recordedPause } from "../../app/lib/agentGuardrails.mjs";
import { quietLine } from "../../app/lib/quietLine.mjs";
import {
  DIGEST_STATE_KEY, DIGEST_DAY_KEY, HELLO_TEXT, pendingItems, fundingHoldItems, badgeHoldItems, digestState, alertsFor, alertText, digestText, digestDue, receiversFrom,
} from "../../app/lib/opsDigest.mjs";
import { readPaperClaims } from "./routes-paperclaim.mjs";
import { readJudgmentSigs } from "./routes-judgesign.mjs";
import { funnelDigestLine } from "./funnelStore.mjs";
import { readPlanSigs } from "./routes-plansign.mjs";
import { LIVE_PLAN_TEXT } from "../../app/lib/livePlanText.mjs";
import { parseLiveLift } from "../../app/lib/liveLift.mjs";
import { readTape } from "./paperTape.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { readJsonStrict } from "./strictRead.mjs";
import { readRecordedJudgment, FUNDWAIT_KEY, BADGEWAIT_KEY } from "./paperJudge.mjs";
import { listAllKeys } from "./kvList.mjs";
import { HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { readRevenue } from "./revenue.mjs";
import { PROMOTION_LOCKS } from "../../app/lib/promotionLocks.mjs";
import { lockProgress } from "../../app/lib/promotionLock.mjs";
import { watchdogLine, REGWATCH_KEY } from "./regWatch.mjs";
import { historyItems, slowBuildItems, BUILD_MS_KEY } from "./historyLedger.mjs";
import { readBeats, jobsLine, alertJobs } from "./jobBeats.mjs";
import { SWEEP_LAST_KEY, sweepItems } from "./xraySweepHealth.mjs";
import { readPulse } from "./routes-pulse.mjs";
import { engineBeats } from "../../app/lib/engineBeat.mjs";
import { RULE_CHECKS, ruleCheckLine } from "../../app/lib/ruleCheck.mjs";
import { buildRuleCheck } from "./routes-rulecheck.mjs";

const DAY_MS = 86_400_000;
const readJson = async (kv, key) => { try { const r = await kv.get(key); return r ? JSON.parse(r) : null; } catch { return null; } };

/** Everything the digest and the alerts read, from KV. `stages: null` = the board was unreadable. */
export async function gatherFacts(env, { scorecardKey, nowMs = Date.now(), eventsFor = parityEvents, withReceivers = false, revenue = readRevenue, locks = PROMOTION_LOCKS } = {}) {
  const agentKv = env.NEXUS_AGENT || env.LAB_STORE;
  let board = null;
  for (const key of [scorecardKey, `${scorecardKey}:lastgood`]) { board = await readJson(env.LAB_STORE, key); if (board?.pipeline?.reads) break; board = null; }
  const stages = board ? Object.fromEntries(board.pipeline.reads.filter((r) => r?.axis && r.stage).map((r) => [r.axis, r.stage])) : null;
  const eventsOf = (axis) => { const n = board?.pipeline?.reads?.find((x) => x?.axis === axis)?.numbers?.events; return Number.isFinite(n) ? n : null; };
  const claims = await readPaperClaims(env);
  const sigs = await readJudgmentSigs(env);
  const planSigs = await readPlanSigs(env);
  const lifts = parseLiveLift(env.GRADED_EXIT_LIVE_LIFT); // empty = disarmed (the house default)
  // After a PASS: the read's live plan (signed or not) and the wallet armed for its mode, if any. Display only.
  const afterVerdict = (axis) => {
    const plan = LIVE_PLAN_TEXT[axis] ? { doc: LIVE_PLAN_TEXT[axis].doc, signed: !!planSigs[axis]?.[LIVE_PLAN_TEXT[axis].sha256] } : null;
    const mode = PAPER_SETUPS[axis]?.config?.signalMode;
    let liftWallet = null;
    for (const [w, modes] of lifts) if (mode && modes.has(mode)) liftWallet = w;
    return { plan, liftWallet };
  };
  const reads = readsWithClaims(claims).map((r) => ({
    axis: r.axis, stage: stages?.[r.axis] ?? null, wallet: r.paperWallet || null, hasSetup: !!PAPER_SETUPS[r.axis],
    // A rules page is owed only for a wallet the pipeline registered (a claim) that the code doesn't judge yet.
    signed: r.paperWallet && claims[r.axis] && !judgmentsFor(claims)[r.axis] ? !!sigs[r.axis] : null,
  }));

  const paper = [];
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
        if (parity === "DRIFT" || parity === "UNVERIFIABLE") parityNote = `${c.unmatchedTrades ?? 0} paper entr${c.unmatchedTrades === 1 ? "y" : "ies"} with no graded event, ${c.missedUnexplained ?? 0} graded event${c.missedUnexplained === 1 ? "" : "s"} missed unexplained`;
      }
    } catch { parity = null; }
    const recorded = await readRecordedJudgment(env, r.axis).catch(() => null);
    paper.push({
      axis: r.axis, wallet: w, count: run?.count ?? 0, target: run?.target ?? 30,
      closed24h: (run?.trades || []).filter((t) => nowMs - Date.parse(t.closedAt) <= DAY_MS),
      open: run?.open || null, quiet: state.current_position ? null : quietLine(signal, nowMs),
      parity, parityNote, verdict: recorded?.verdict || null, randomCheck: recorded?.randomCheck || null,
      // The served stage + the recorded promotion lock (pipeline-if-then.md § "Backwards moves"): a PASS on a demoted
      // or locked read can't be signed, and the digest says so.
      stage: r.stage, lock: locks?.[r.axis] || null,
      // The 100-event label: a failing read never wears CLEARED (signalCard.mjs isCleared), so the alert never says it.
      failing: board?.pipeline?.reads?.find((x) => x?.axis === r.axis)?.failing || null,
      lockLine: locks?.[r.axis] ? lockProgress(locks[r.axis], eventsOf(r.axis)) : null,
      ...(recorded?.verdict ? afterVerdict(r.axis) : {}),
    });
  }

  // The house runs' recorded verdicts (FAIL-day drill 2026-12-05): they have no own wallet, so the loop above never
  // read them, and a house run's FAIL (funding_basis_split's, say) reached no alert. Only the verdict: no parity or
  // tape here (the house runs' parity is the paper run page's), so the digest stays as light as it was.
  const ownAxes = new Set(paper.map((p) => p.axis));
  for (const axis of Object.keys(HOUSE_PAPER_IDS)) {
    if (ownAxes.has(axis) || reads.some((r) => r.axis === axis && r.wallet)) continue;
    const recorded = await readRecordedJudgment(env, axis).catch(() => null);
    if (!recorded?.verdict) continue;
    paper.push({
      axis, house: true, verdict: recorded.verdict, randomCheck: recorded.randomCheck || null, meanNetBps: recorded.meanNetBps ?? null,
      target: recorded.target ?? 30, stage: stages?.[axis] ?? null, lock: locks?.[axis] || null,
      failing: board?.pipeline?.reads?.find((x) => x?.axis === axis)?.failing || null,
    });
  }

  let receivers = null;
  if (withReceivers) { try { receivers = receiversFrom(await revenue({})); } catch { receivers = null; } }
  // The on-chain → Lab watchdog's health (regWatch.mjs), so a blind spell shows in the digest too.
  const watchdog = watchdogLine(await readJson(env.LAB_STORE, REGWATCH_KEY), nowMs);
  // lab-api's own scheduled jobs (jobBeats.mjs): any that stopped finishing.
  let jobs = null, watchedJobs = null;
  try { const beats = await readBeats(env); jobs = jobsLine(beats, nowMs); watchedJobs = alertJobs(beats, nowMs); } catch { jobs = "Job stamps unread right now."; }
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
  // Judgments held on unread funding (borst's ruling 2026-12-06): listed and alerted whatever the board reads.
  let holds = [];
  try {
    const prefix = FUNDWAIT_KEY("");
    for (const { name } of await listAllKeys(env.LAB_STORE, prefix)) {
      const axis = name.slice(prefix.length);
      const w = await readJson(env.LAB_STORE, name);
      if (!w?.heldAt) continue;
      const rec = await readRecordedJudgment(env, axis).catch(() => null);
      holds.push(...fundingHoldItems([{ ...w, axis }], rec?.verdict ? { [axis]: true } : {}));
    }
  } catch { holds = [{ key: "funding:unread", text: "The judge's funding holds couldn't be listed this run." }]; }
  // A PASS held on an unreadable candle tape (its random-entry check): listed and alerted the same way.
  try {
    const prefix = BADGEWAIT_KEY("");
    for (const { name } of await listAllKeys(env.LAB_STORE, prefix)) {
      const axis = name.slice(prefix.length);
      // Strict: a hold record that can't be read throws to the line below ("couldn't be listed"), never skipped as "none".
      const h = await readJsonStrict(env.LAB_STORE, name, { empty: null, isShape: (v) => typeof v === "object" && !Array.isArray(v) });
      if (!h?.heldAt) continue;
      const rec = await readRecordedJudgment(env, axis).catch(() => null);
      holds.push(...badgeHoldItems([{ ...h, axis }], rec?.verdict ? { [axis]: true } : {}));
    }
  } catch { holds.push({ key: "badgehold:unread", text: "The judge's held PASSes couldn't be listed this run." }); }
  // Settled events that changed between two scoreboard builds, and a rebuild nearing Cloudflare's CPU limit.
  holds.push(...historyItems(board?.history, nowMs), ...slowBuildItems(await readJson(env.LAB_STORE, BUILD_MS_KEY)));
  // Wallets the sweep keeps failing to read while the rest read fine (a sweep broken as a whole is its late heartbeat).
  holds.push(...sweepItems(await readJson(env.LAB_STORE, SWEEP_LAST_KEY)));
  const funnel = await funnelDigestLine(env, nowMs); // yesterday's funnel (funnelStore.mjs); null = nothing counted
  return { asOf: nowMs, ...(funnel ? { funnel } : {}), boardAsOf: board?.asOf || null, stages, reads, paper, pending: [...(stages ? pendingItems(reads) : []), ...holds], receivers, watchdog, jobs, watchedJobs, engines, ruleChecks };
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

/** One run: alerts for what changed, and the day's digest when due. */
export async function runOpsDigest(env, { scorecardKey, nowMs = () => Date.now(), fetchImpl = globalThis.fetch, eventsFor, revenue } = {}) {
  const now = nowMs();
  const day = new Date(now).toISOString().slice(0, 10);
  const sentToday = !!(await env.LAB_STORE.get(DIGEST_DAY_KEY(day)).catch(() => null));
  const due = digestDue(now, sentToday);
  const facts = await gatherFacts(env, { scorecardKey, nowMs: now, withReceivers: due, ...(eventsFor ? { eventsFor } : {}), ...(revenue ? { revenue } : {}) });
  const prev = await readJson(env.LAB_STORE, DIGEST_STATE_KEY);
  const alerts = alertsFor(prev, facts);
  const out = { alerts: alerts.length, digest: false, sent: true };
  // The very first run says hello, so a bot that can't reach the chat shows up today; until it lands, no state is
  // stored and the next run tries again.
  if (!prev) out.sent = await sendOwner(env, HELLO_TEXT, { fetchImpl });
  if (alerts.length && out.sent) out.sent = await sendOwner(env, alertText(alerts), { fetchImpl });
  // Remember what this run saw only once its alerts are out (or there were none) and the board was read.
  if (out.sent && facts.stages) await env.LAB_STORE.put(DIGEST_STATE_KEY, JSON.stringify(digestState(facts)));
  if (due) {
    out.digest = await sendOwner(env, digestText(facts), { fetchImpl });
    if (out.digest) await env.LAB_STORE.put(DIGEST_DAY_KEY(day), String(now), { expirationTtl: 3 * 86400 });
  }
  return out;
}

