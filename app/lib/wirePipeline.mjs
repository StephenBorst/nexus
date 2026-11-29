// ── The Lab's pipeline bar + the Wire's paper peeks (borst 2026-11-29, "make the Lab Wire the home") ────────────────
// Pure, tested (wirePipeline.test.mjs). Built from what the Wire already reads (the scoreboard and every registered
// read's paper run) plus each clearable read's recorded paper verdict, through the SAME rules /proof uses:
//   - the status line = statusCounts(boardGroups(axes, reads, archived, { judgments, locks })) → readTable statusLine,
//     so the Lab's "0 cleared · 2 leads · 15 still testing" can never differ from /proof's;
//   - a verdict counts only as usePaperJudgments reads it (`slimJudgment`, ONE copy, the hook imports it);
//   - a peek = a read whose paper run holds an open trade right now: its count of 30, the open trade, and the last
//     closed trade with its own R (one trade's R, never a sum or an average: the paper-run rule).
// Display only: nothing here grades, and no stage moves.

import { boardGroups, splitLabel, archivedAxes } from "./signalCard.mjs";
import { statusCounts } from "./proofLayout.mjs";
import { statusLine } from "./readTable.mjs";
import { HOUSE_PAPER_IDS } from "./housePaper.mjs";

/** A /signals/paper-judge/:axis reply as the CLEARED badge reads it (usePaperJudgments' shape). One copy. */
export function slimJudgment(j) {
  if (!j || typeof j !== "object") return null;
  const rc = j.randomCheck || null;
  return { recorded: j.recorded === true, verdict: j.verdict, random: rc?.verdict, randomPct: rc?.pctBeaten ?? null, randomUsable: rc?.usable ?? null, target: j.target };
}

/** The reads whose recorded verdict the badge needs: served Tradeable / Paper with a paper wallet or a house run. */
export function judgmentAxes(reads, { anyStage = false } = {}) {
  return (Array.isArray(reads) ? reads : [])
    .filter((r) => r && r.axis && (anyStage || r.stage === "PAPER" || r.stage === "TRADEABLE") && (r.paperWallet || r.axis in HOUSE_PAPER_IDS))
    .map((r) => r.axis);
}

/** The board's own counts and the one line /proof prints. null = the scoreboard is unread. */
export function pipelineStatus(sc, { judgments = {}, locks = {}, archived = archivedAxes() } = {}) {
  if (!Array.isArray(sc?.pipeline?.reads)) return null;
  const counts = statusCounts(boardGroups(sc.axes, sc.pipeline.reads, archived, { judgments, locks }));
  return { counts, line: statusLine(counts) };
}

const sideWord = (s) => String(s || "").toLowerCase();
const EXIT_WORD = Object.freeze({ TP: "target", SL: "stop", TIMEOUT: "time stop", TIME: "time stop", TRAIL: "trail", BE: "breakeven" });
const signedR = (r) => (typeof r === "number" && Number.isFinite(r) ? `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}R` : null);

/**
 * One peek per read whose paper run holds an open trade, newest open first.
 * @param {any} sc the scorecard (for each read's name)
 * @param {Record<string, any>} paperRuns GET /signals/paper-run/:axis replies by axis (as the Wire reads them)
 */
export function paperPeeks(sc, paperRuns) {
  const labels = new Map((Array.isArray(sc?.axes) ? sc.axes : []).map((a) => [a?.name, a?.label]));
  const out = [];
  for (const [axis, run] of Object.entries(paperRuns || {})) {
    if (!run || run.ok === false || run.unread) continue;
    const o = run.open;
    if (!o || !o.coin || !o.side) continue;
    const closed = (Array.isArray(run.trades) ? run.trades : []).filter((t) => t && t.closedAt);
    const last = closed.length ? closed[closed.length - 1] : null;
    out.push({
      axis, name: splitLabel(labels.get(axis) || axis).main || axis, house: !!run.house,
      count: Number.isFinite(Number(run.count)) ? Number(run.count) : null, target: Number(run.target) || 30,
      open: { coin: o.coin, side: o.side, openedAt: o.openedAt || null },
      last: last ? { coin: last.coin, side: last.side, exit: EXIT_WORD[last.reason] || String(last.reason || last.outcome || "").toLowerCase(), r: typeof last.r === "number" ? last.r : null, closedAt: last.closedAt } : null,
    });
  }
  return out.sort((a, b) => (Date.parse(b.open.openedAt) || 0) - (Date.parse(a.open.openedAt) || 0));
}

/** "17 of 30 · open BTC long · last BTC short, stop −1.10R". One trade's R, never a sum. */
export function peekLine(p) {
  const parts = [];
  if (p.count != null) parts.push(`${p.count} of ${p.target}`);
  parts.push(`open ${p.open.coin} ${sideWord(p.open.side)}`);
  if (p.last) parts.push(`last ${p.last.coin} ${sideWord(p.last.side)}, ${p.last.exit}${signedR(p.last.r) ? ` ${signedR(p.last.r)}` : ""}`);
  return parts.join(" · ");
}

/** Said once under the peeks: what a paper run is, and that it isn't a grade yet. */
export const PEEKS_LINE = "Each read trades its own paper wallet. Judged once, at 30 closed trades; until then a count, not a grade.";
/** Said once on the Lab bar. */
export const BAR_LINE = "Where the registered reads stand. Only CLEARED is a claim.";

// ── The token page's paper card (borst 2026-11-29: "if a read has an active paper run on that coin (or any coin), show a
// small card with the live paper status; otherwise a quiet 'No active read'"). The same peeks, sliced by coin. ─────────
const bareCoin = (c) => String(c || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "").replace(/^\$/, "");

/**
 * @param {any[]|undefined} runs the Wire's `runs` (undefined / not an array = unread)
 * @param {string} coin the coin on screen
 * @returns {{ state: "unread"|"none"|"elsewhere"|"here", coin: string, here: any[], elsewhere: any[] }}
 */
export function coinPeeks(runs, coin) {
  const c = bareCoin(coin);
  if (!Array.isArray(runs)) return { state: "unread", coin: c, here: [], elsewhere: [] };
  const here = runs.filter((p) => p && p.open && bareCoin(p.open.coin) === c);
  const elsewhere = runs.filter((p) => p && p.open && bareCoin(p.open.coin) !== c);
  return { state: here.length ? "here" : elsewhere.length ? "elsewhere" : "none", coin: c, here, elsewhere };
}

/** The card's one plain line for each state. Counts only; never a side tally or a grade. */
export function coinPeekHeadline(v) {
  if (!v || v.state === "unread") return "Paper runs unread right now.";
  if (v.state === "none") return "No active read.";
  if (v.state === "elsewhere") return `No active read on ${v.coin}. ${v.elsewhere.length} ${v.elsewhere.length === 1 ? "read holds" : "reads hold"} a paper trade on other coins.`;
  return `${v.here.length} ${v.here.length === 1 ? "read holds" : "reads hold"} a paper trade on ${v.coin} right now.`;
}
