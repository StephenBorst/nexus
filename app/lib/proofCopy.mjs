import { isCleared, splitLabel } from "./signalCard.mjs";
import { ARCHIVED_READS, PIPELINE_RULES, PAPER_MIN_TRADES, stageWordOf, hasFailingLabel } from "./readPipeline.mjs";
import { BADGE_BAR } from "./badgeBar.mjs";
// ── /proof copy: the plain lines the page prints about the record ────────────────────────────
// Display only. Every number comes from an endpoint as served (/intel/axis-backtest,
// /theses/proof-of-edge, /theses/leaderboard); nothing here grades. Pure + tested
// (proofCopy.test.mjs), so a line can't claim more than the numbers under it.

const signR = (r) => `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}R`;

// One registered read's line on the board. The stage word is the ONE word every surface prints (readPipeline.mjs
// stageWordOf: the shared stage names, " · failing" only on the served 100-event label; borst 2026-11-29):
//   under the bar   → "9 events · needs 30"
//   at/over the bar but still REGISTERED → "31 events · Still testing", sub "Hasn't passed its first bar. Needs <next>."
//                     (it is NOT called failing: only the served label is, pipeline-if-then.md "Reads no longer retire")
//   advanced        → "34 events · Lead", with `next` as what it needs after that
//   labelled        → "118 events · Still testing · failing" + the label's own line
/** @param {any} reg @param {number} [minEvents] */
export function pipelineLine(reg, minEvents = PIPELINE_RULES.minEvents) {
  const base = ladderLine(reg, minEvents);
  const extra = [failingLine(reg), oldRetirementLine(reg?.axis)].filter(Boolean);
  const out = !extra.length ? base : { ...base, sub: [base.sub, ...extra].filter(Boolean).join(" ") };
  return hasFailingLabel(reg) ? { ...out, state: "failing" } : out;
}

// Is a holdout bar still in the way? Read from the SERVED gates (readPipeline.mjs pipelineStage), the same bars the
// stage and the watcher use: never re-derived here from numbers and a second copy of the thresholds.
const holdoutPending = (reg) => (Array.isArray(reg?.gates) ? reg.gates : []).some((g) => /^holdout_/.test(String(g?.key || "")) && !g.met);

function ladderLine(reg, minEvents) {
  const events = Math.max(0, Number(reg?.numbers?.events) || 0);
  const ev = `${events} ${events === 1 ? "event" : "events"}`;
  const next = typeof reg?.next === "string" && reg.next.trim() ? reg.next.trim() : "";
  const stage = reg?.stage;
  if (stage && stage !== "REGISTERED" && stageWordOf(reg)) {
    const text = `${ev} · ${stageWordOf(reg)}`;
    if (stage === "LEAD") {
      // pipeline-if-then.md, Lead: "A lead. Not an edge yet." with events and mean R; the holdout caveat
      // stays while a holdout bar is among the served gates.
      const n = reg?.numbers || {};
      const parts = ["A lead. Not an edge yet."];
      if (Number.isFinite(n.meanR)) parts.push(`Mean ${signR(n.meanR)}.`);
      if (holdoutPending(reg)) parts.push("Hasn't repeated on coins it was never picked on.");
      if (next) parts.push(`Next: ${next}.`);
      return { text, sub: parts.join(" "), state: "advanced" };
    }
    if (stage === "EDGE") {
      // pipeline-if-then.md, Edge: the line is fixed; the headline does not change.
      const parts = ["Beats random on new data and on coins it was never picked on. Not tested as a trade yet."];
      if (next) parts.push(`Next: ${next}.`);
      return { text, sub: parts.join(" "), state: "advanced" };
    }
    return { text, sub: next ? `Next: ${next}.` : "", state: "advanced" };
  }
  if (events < minEvents && !hasFailingLabel(reg)) return { text: `${ev} · needs ${minEvents}`, sub: "", state: "counting" };
  // Past the count, not through its first bar: say what it still needs, never "failing" (that word is the label's).
  return { text: `${ev} · ${stageWordOf({ ...reg, stage: "REGISTERED" })}`, sub: `Hasn't passed its first bar.${next ? ` Needs ${next}.` : ""}`, state: "counting" };
}

// The earliest registration date across the registered reads ("Oct 17"), or "" when none.
export function countingSince(reads) {
  const ms = (Array.isArray(reads) ? reads : []).map((r) => Date.parse(r?.registeredAt)).filter(Number.isFinite);
  if (!ms.length) return "";
  return new Date(Math.min(...ms)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}


// The full record that leads the graded-call cards (the cards are the BEST calls by R, so the
// typical call has to be stated first). "Most calls lose" only while it's true.
export function callsRecordLine(summary) {
  const n = Number(summary?.resolved) || 0;
  if (!n) return null;
  const hit = Math.round(Number(summary.hitRate) || 0);
  const avg = Number(summary.avgR) || 0;
  return {
    record: `All ${n.toLocaleString("en-US")} resolved public calls: ${hit}% hit · ${signR(avg)} average.`,
    avgR: avg,
    caveat: `${hit < 50 ? "Most calls lose. " : ""}Below are the best, not the typical.`,
  };
}

// The verified-callers line. The board's own entry rule: 5+ graded calls and a positive record.
// Callers aren't tested against random entries, so the line says that too.
export function callersLine(count, minCalls = 5) {
  const n = Math.max(0, Number(count) || 0);
  const rule = `${minCalls}+ graded calls and a positive record`;
  if (!n) return `No caller qualifies for the board yet: ${rule}.`;
  return `${n} ${n === 1 ? "caller qualifies" : "callers qualify"} for the board: ${rule}. Not tested against chance.`;
}

// What each board's order is, said once under its title. The servers order by a 0–100 blend (callerScore: average R
// shrunk toward 0 for small records, plus profit factor; agentScore: win rate + profit factor, shrunk for few trades;
// desks: members' hit rate + average R, shrunk under 30 calls). The blend is an ordering, not a grade, so the page prints the record's own
// numbers and this line instead of the blend.
export const ORDER_LINES = Object.freeze({
  callers: "Ordered by average R, pulled toward zero for short records, then profit factor.",
  agents: "Live trades as booked at the fill, not a graded record. Ordered by win rate and profit factor, pulled toward zero for few trades.",
  desks: "Ordered by the members’ graded calls combined: hit rate and average R, pulled toward zero under 30 calls.",
});

// Graded-exit variants retired under their own pre-registered bar (graded-exit-prereg.md "Fails"),
// with the day and the reason as recorded in docs/research/pipeline-stages.json (proofCopy.test.mjs
// pins the two together). Retired is final: the scoreboard keeps grading the line, and /proof + the
// strategy shelf say Retired even if the read's verdict later comes back. Display only.
export const RETIRED_GRADED_EXITS = Object.freeze({
  basis_x_cvd: Object.freeze({ on: "2026-10-26", why: "the read fell to PROMISING, below PREDICTIVE" }),
});
export const retiredGradedExit = (axis) => RETIRED_GRADED_EXITS[axis] || null;
export const retiredLine = (r) =>
  r ? `Retired ${new Date(`${r.on}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}: ${r.why}. The paper wallet stays as a record.` : "";

// Reads no longer retire (borst 2026-11-20, pipeline-if-then.md "Reads no longer retire"). The one line /proof prints,
// and the one that says a badge is re-checked. Display only.
export const NO_RETIRE_LINE = "Nov 20: reads no longer retire. Every read keeps running; only CLEARED is a claim.";
export const BADGE_RECHECK_LINE = "Cleared reads are re-checked daily; a read that falls back loses the badge.";

// The three reads the old rule (pipeline-if-then.md "Retired": 100+ new events with mean R ≤ 0 or worse than random,
// final) retired before it ended, with the day and the numbers that day, as recorded in pipeline-stages.json at the
// time. Kept so the record says it once on each row: they were retired, then the rule ended. They run like any read now.
export const RETIRED_UNDER_OLD_RULE = Object.freeze({
  session_momentum: Object.freeze({ on: "2026-11-13", events: 112, meanR: -0.33 }),
  level_reclaim: Object.freeze({ on: "2026-11-20", events: 118, meanR: 0 }),
  confluence_follow: Object.freeze({ on: "2026-11-20", events: 109, meanR: -0.11 }),
});
export const oldRetirementLine = (axis) => {
  const r = RETIRED_UNDER_OLD_RULE[axis];
  if (!r) return "";
  const d = new Date(`${r.on}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `Retired ${d} under the old rule (${r.events} new events, mean ${signR(Number(r.meanR)).replace("+0.00", "0.00")}); that rule ended Nov 20.`;
};

// A read borst archived by hand (readPipeline ARCHIVED_READS): the day, the reason and its numbers that day.
export const archivedLine = (axis) => {
  const r = ARCHIVED_READS[axis];
  if (!r) return "";
  const d = new Date(`${r.on}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const n = r.numbers || {};
  const nums = Number.isFinite(n.events) ? ` (${n.events} new events${Number.isFinite(n.meanR) ? `, mean ${signR(n.meanR)}` : ""})` : "";
  return `Archived by hand ${d}${nums}: ${r.why}. No longer computed; the record stays.`;
};

// The 100-event check as a row's label: what it found today, and that the read keeps running.
export const failingLine = (reg) => {
  const f = Array.isArray(reg?.failing) ? reg.failing.filter((x) => typeof x === "string" && x) : [];
  return f.length ? `Failing the 100-event check (${f.join("; ")}). Keeps running; re-checked daily.` : "";
};

// ── The /proof headline: a claim, computed from the grade (borst, 2026-11-05; CLEARED only since 2026-11-17) ──────
// pipeline-if-then.md: until a read clears, the headline stays "Nothing has proven itself yet. Here's the public
// record."; a cleared read is named with its trades and the date. Since 2026-11-17 (§ "Board layout and the CLEARED
// badge": only a CLEARED read may be marketed or promoted) "cleared" means the FULL ladder, the same test as the
// board's badge (signalCard.mjs isCleared): served Tradeable or Paper, no promotion lock, AND a recorded 30-trade
// paper PASS. A Tradeable read still on paper is no claim. It reads the SERVED stage, so a read that falls back
// loses the claim with it. Anything unread, failed or stale makes no claim. Never says "proven" of a cleared read.
export const HEADLINE_DEFAULT = Object.freeze({ cleared: false, title: "Nothing has proven itself yet.", sub: "Here’s the public record." });
// The bar in one sentence, and a cleared read's next gate: one copy for /proof's header (FeaturedLead) and the
// HTML snapshot its Function writes before the app boots (proofSnapshot.mjs).
// The numbers in these lines are the pipeline's and the badge bar's own (readPipeline PIPELINE_RULES, badgeBar BADGE_BAR):
// one source, so the page can't state a bar the watcher and the judge don't use.
export const PROOF_BAR_LINE = `To pass, a signal has to beat random entries, make money after fees, and keep doing it on new data, over ${PIPELINE_RULES.minEvents}+ trades.`;
export const paperGateLine = (/** @type {number} */ target = PAPER_MIN_TRADES) => `A live plan is written only after ${target} paper trades, net positive after fees, that also beat ${BADGE_BAR.beatPct}% of random entries. Nothing is armed.`;
/** What CLEARED takes, in one line (signalCard.mjs isCleared + badgeBar.mjs beatsRandom). */
export const CLEARED_LINE = `Passed every stage on new data, then ${PAPER_MIN_TRADES} paper trades net positive after fees with parity clean, and those trades beat ${BADGE_BAR.beatPct}% of ${BADGE_BAR.runs} random entries on the same coins and side.`;
export const HEADLINE_MAX_AGE_MS = 6 * 3600000; // the scoreboard is cached 1h; older than this = no claim
const CLEARED_STAGES = new Set(["TRADEABLE", "PAPER"]);
const asOfDay = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * @param {object|null} scorecard the served /intel/axis-backtest payload
 * @param {number} now
 * @param {{ judgments?: Record<string, {recorded?: boolean, verdict?: string}>, locks?: Record<string, object> }} opts
 *   the recorded paper verdicts (GET /signals/paper-judge/:axis, or LAB_STORE pjudge:{axis}) and the promotion locks
 *   (promotionLocks.mjs). None given = nothing can clear.
 */
export function proofHeadline(scorecard, now = Date.now(), { judgments = {}, locks = {} } = {}) {
  if (!scorecard || scorecard.failed || !Array.isArray(scorecard?.pipeline?.reads)) return HEADLINE_DEFAULT;
  const asOf = Date.parse(scorecard.asOf);
  if (!Number.isFinite(asOf) || now - asOf > HEADLINE_MAX_AGE_MS || asOf - now > 10 * 60000) return HEADLINE_DEFAULT;
  const cleared = scorecard.pipeline.reads.filter((r) =>
    r && typeof r.axis === "string" && CLEARED_STAGES.has(r.stage) && Number(r.numbers?.exitTrades) > 0 && Number(r.numbers?.exitNetBps) > 0
    && isCleared(r, judgments?.[r.axis], locks));
  if (!cleared.length) return HEADLINE_DEFAULT;
  // Named by its measure (numberLabels rule): the table's Trades column counts EVENTS (158 for btc_lead_lag on the
  // rehearsal board), this counts graded-exit trades (77), so "77 trades" beside "158" read as a contradiction.
  const trades = (r) => `${r.numbers.exitTrades} graded-exit ${r.numbers.exitTrades === 1 ? "trade" : "trades"}`;
  const day = asOfDay(asOf);
  // The read's public name, not its id (clear-day rehearsal, 2026-11-29: "btc_lead_lag cleared the bar." was the words).
  const labels = new Map((Array.isArray(scorecard.axes) ? scorecard.axes : []).map((a) => [a?.name, a?.label]));
  const name = (r) => (labels.get(r.axis) && splitLabel(labels.get(r.axis)).main) || r.axis;
  if (cleared.length === 1) {
    const r = cleared[0];
    return { cleared: true, axes: [r.axis], title: `A read cleared the bar: ${name(r)}.`, sub: `${trades(r)} on new data, net positive after fees, then 30 paper trades passed after fees and beat ${BADGE_BAR.beatPct}% of random entries. As of ${day}.` };
  }
  return {
    cleared: true, axes: cleared.map((r) => r.axis),
    title: `${cleared.length} reads cleared the bar.`,
    sub: `${cleared.map((r) => `${name(r)} (${trades(r)})`).join(", ")}, each net positive after fees on new data, then 30 paper trades passed after fees and beat ${BADGE_BAR.beatPct}% of random entries. As of ${day}.`,
  };
}

// ── The words, in plain English (borst, 2026-11-05: "more normie reading friendly") ──────────────
// /proof's labels and units, one short line each, shown right above the signal board where they first
// appear (the board's tier tooltips can't be hovered on a phone). Never says "proven" or "edge" of a
// tier: PREDICTIVE grades a read, not a strategy. proofCopy.test.mjs pins every board tier word here.
export const PLAIN_WORDS = Object.freeze([
  Object.freeze({ term: "R", text: "a result measured in the risk taken. +1R won what was risked, −1R lost it." }),
  Object.freeze({ term: "bps", text: "hundredths of a percent. 100 bps = 1%." }),
  Object.freeze({ term: "PREDICTIVE", text: "held up in both halves of the record. A signal worth testing, not yet a way to make money." }),
  Object.freeze({ term: "PROMISING", text: "positive so far, not yet steady." }),
  Object.freeze({ term: "NOISE", text: "flat or losing. It stays on the board: we publish the misses." }),
  Object.freeze({ term: "ACCRUING", text: "not enough data yet to say." }),
  // The words on the lead cards and the board (visual pass, 2026-11-21).
  Object.freeze({ term: "new data", text: "events after a read was registered. Only these count toward passing." }),
  Object.freeze({ term: "random entry", text: "the same trade at a random hour, same coins and side, 300 times. A read has to beat it, not just zero." }),
  Object.freeze({ term: "holdout", text: "8 coins a read was never picked on. It has to repeat there too." }),
  Object.freeze({ term: "bar", text: "the number a read must reach for its next stage. The dot is where it is now, the tick is the bar. It can move either way." }),
  Object.freeze({ term: "LEAD", text: "positive on new data, with bars still to pass. Not cleared." }),
]);

// ── Our engine callers, one plain line each (borst, 2026-11-06) ────────────────────────────────────
// What each engine wallet trades, from its own posted notes, under its record in /proof's engine fold. Keyed by
// lowercased wallet; every key is an ENGINE_CALLER_ADDRESSES wallet (pinned by proofCopy.test.mjs). Describes the
// rule only: never a promise about results (the record next to it is the result, losses included).
// 2026-12-03: Ember is v3.1.0 (short-only shelf flush), Ember M is B-INV v1.2.0 (short-only trap hunter); the v2.3.0
// breaks and the half-off ladder are scrapped. The third wallet's note is unchanged.
export const ENGINE_NOTES = Object.freeze({
  "0x3b2cd0961aec641fb9c821661d173eedf1bcfbe4": "Shorts only. A 1h close below the prior 24h shelf, with volume, enters just under the shelf, or straight in on a hard flush. One target at 1.5R.",
  "0x493dc0ce72b8b761844cb25bc17b6aff9a28c086": "Shorts only. Fades a failed long breakout: a 1h pierce above the prior 24h resistance that closes back below it. One target at 0.75R.",
  "0xbce4b16be2088696d11d271ad29149f2dd97f432": "Two scanners: shorts under a broken 24h shelf in a 4h downtrend, and band + RSI momentum with the 4h trend. Half off at 1.5R, the rest trails 1R behind.",
});
export const engineNote = (wallet) => ENGINE_NOTES[String(wallet || "").toLowerCase()] || null;
