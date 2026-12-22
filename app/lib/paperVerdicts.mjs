// ── A recorded 30-trade paper verdict, in words, for every surface (borst 2026-12-05, the FAIL-day drill) ──────────
// The clear-day drill (clearDay.test.mjs) rehearsed the day a read CLEARS. Nobody had rehearsed the more likely day:
// level_reclaim's paper run sat at 26 of 30 with 6 wins, so its first verdict is very likely a FAIL. The drill found a
// recorded FAIL showed on the paper run page and the graveyard only: the Wire, the bell and the watcher read verdicts
// for Tradeable / Paper reads alone (level_reclaim is served Registered under a promotion lock), the timeline had no
// verdict row, and the owner digest skipped the house runs (funding_basis_split, 26 of 30, is one).
//
// ONE copy of the words, read by: the Wire + bell row (signals.mjs readRows), the stage line, the timeline row
// (pipelineTimeline.mjs eventLine "judged"), Ask Nexus (copilotLive.mjs) and the failDay drill. A verdict is a fact
// about one run of 30 paper trades, said once, calmly: no "proven", no "edge", no blame, no spin. A FAIL licenses
// nothing and ends nothing: the read keeps its stage, its record since registration and its paper run (it keeps
// trading as data). Pure, tested (paperVerdicts.test.mjs, workers/nexus-lab-api/failDay.test.mjs).
import { PAPER_MIN_TRADES } from "./readPipeline.mjs";
import { BADGE_BAR } from "./badgeBar.mjs";

/** The verdicts the hourly judge records once (paperJudge.mjs FINAL_VERDICTS). HELD / PENDING are never recorded. */
export const RECORDED_VERDICTS = Object.freeze(["PASS", "FAIL", "RESET"]);
/** A recorded verdict is news on the Wire and the bell for a week, like a clear (signals.mjs CLEARED_NEWS_MS). */
export const VERDICT_NEWS_MS = 7 * 24 * 3600 * 1000;

const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const bps = (x) => (num(x) == null ? null : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)} bps`);

/** The slim verdict every surface reads (usePaperJudgments' shape + the judged numbers). null = not a recorded verdict. */
export function slimVerdict(j) {
  if (!j || typeof j !== "object" || !RECORDED_VERDICTS.includes(j.verdict)) return null;
  const rc = j.randomCheck || null;
  return {
    recorded: true, verdict: j.verdict, target: num(j.target) ?? PAPER_MIN_TRADES, judgedAt: j.judgedAt ?? null,
    meanNetBps: num(j.meanNetBps), random: rc?.verdict ?? null, randomPct: num(rc?.pctBeaten), randomUsable: num(rc?.usable),
  };
}

/** "failed its first 30" | "passed its first 30" | "reset before its first 30 trades" | null. For count lines. */
export function verdictTag(v) {
  if (!v?.recorded) return null;
  if (v.verdict === "RESET") return "reset before its first 30 trades";
  return `${v.verdict === "PASS" ? "passed" : "failed"} its first ${v.target ?? PAPER_MIN_TRADES}`;
}

/**
 * The verdict in one or two plain sentences. `cleared` = the board's own isCleared (only a CLEARED read says so).
 * null when there is no recorded verdict.
 */
export function verdictWords(v, { cleared = false } = {}) {
  if (!v?.recorded) return null;
  const n = v.target ?? PAPER_MIN_TRADES;
  const avg = bps(v.meanNetBps);
  const after = avg ? `${avg} a trade after fees and funding` : "its average after fees and funding";
  if (v.verdict === "FAIL") return `Its ${n} paper trades are recorded as a fail: ${after}. Nothing goes live. The run keeps trading as data.`;
  if (v.verdict === "RESET") return "Its paper record was reset after the rules were signed, so this run can't be judged. A new run needs a new dated page.";
  // PASS
  if (cleared) return `Its ${n} paper trades are recorded as a pass: ${after}, and they beat ${num(v.randomPct) != null ? `${Math.round(v.randomPct)}%` : "the bar's share"} of ${BADGE_BAR.runs} random entries on the same coins and side. CLEARED. Nothing is armed.`;
  const why = v.random === "DIDNT_BEAT"
    ? `they didn't beat random entries on the same coins and side (${num(v.randomPct) != null ? `${Math.round(v.randomPct)}%` : "?"} of ${BADGE_BAR.runs}; the bar is ${BADGE_BAR.beatPct}%)`
    : v.random === "BEAT" ? "the read isn't clearable right now (its stage, a lock or the failing label)"
      : `their random-entry check is unread (${num(v.randomUsable) ?? 0} of ${BADGE_BAR.runs} replays usable)`;
  return `Its ${n} paper trades are recorded as a pass: ${after}, but ${why}. Not CLEARED. Nothing goes live.`;
}

/** The Wire / bell title: "A paper run finished its first 30 trades: <name> · fail". Starts with "A", so the Wire tags no coin from it. */
export function verdictTitle(name, v) {
  if (!v?.recorded) return null;
  return v.verdict === "RESET" ? `A paper run was reset before its first 30 trades: ${name}` : `A paper run finished its first 30 trades: ${name} · ${v.verdict.toLowerCase()}`;
}
