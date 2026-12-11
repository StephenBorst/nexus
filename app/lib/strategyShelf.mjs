// ── The strategy shelf: every strategy on the way to the agent, and how far it has to go ──────
// borst, 2026-10-26: "strategy shelf in the Agent tab. Load enabled only at PAPER, everything else
// greyed with the reason."
//
// borst, 2026-11-22: "open the shelf. Every strategy loads in paper mode, no matter its stage. Grades
// stay shown." Same call as open paper (Nov 17) and the strip-back (Nov 20): everything runs on paper,
// only the CLEARED badge is gated.
//
// borst, 2026-12-02: "Clone to Paper is the main action on every strategy." Copy only: the button reads
// "Clone to Paper"; what it loads, and that it always loads on paper, is unchanged.
//
// Stages come from GET /intel/axis-backtest as served (`pipeline.reads[].stage`, rules in
// readPipeline.mjs) and the Basis × CVD graded-exit line is judged by the same bar the pipeline
// watcher uses (pipelineWatch.mjs `gradedExitStatus`, from graded-exit-prereg.md). Nothing here
// grades. Every row carries the PAPER config that trades its exact rule (`config`): a registered read
// = `readPaperConfig` (the house run's config, signalMode REGISTERED_READ, which the brain refuses
// anywhere but paper); the Basis × CVD rows = the basis fade with CVD confirm on the graded exit. A
// user's paper run moves no stage (only a read's registered paper wallet does). The dates are rough:
// today's event pace carried forward, labelled as such, for a count only (never for a stage).

import { gradedExitStatus, GRADED_EXIT_AXIS } from "./pipelineWatch.mjs";
import { GRADED_EXIT_OOS_CUTOFF_MS } from "./gradedExit.mjs";
import { retiredGradedExit, retiredLine } from "./proofCopy.mjs";
import { REGIME_WINDOW, REGIME_RESULT, judgeRegimeWindow, regimeFromMs } from "./regimeWindow.mjs";
import { readPaperConfig } from "./housePaper.mjs";
import { LEVEL_RECLAIM_PAPER_CONFIG } from "./levelReclaim.mjs";
import { REGISTERED_READS, stageWordOf, hasFailingLabel, PAPER_MIN_TRADES } from "./readPipeline.mjs";
import { BREAK_EVEN_PCT } from "./readTable.mjs";
import { AXIS_BLURB, boardReadOrder, boardGroupOf } from "./signalCard.mjs";
import { PROMOTION_LOCKS } from "./promotionLocks.mjs";

const REGISTERED = new Set(REGISTERED_READS.map((r) => r.axis));
/**
 * The Basis × CVD graded exit, on paper: the basis fade with CVD confirm (the scoreboard's basis_x_cvd, the
 * shared rule basisStack.mjs) on the graded exit, with the house runs' coins and caps. Both Basis × CVD rows load it.
 */
export const BASIS_CVD_GRADED_PAPER = Object.freeze({
  ...LEVEL_RECLAIM_PAPER_CONFIG, signalMode: "BASIS_FADE", basisConfirm: "CVD", symbols: Object.freeze([...LEVEL_RECLAIM_PAPER_CONFIG.symbols]),
});
/** What every Load forces, whatever the row: paper, and the read as registered (never inverted). */
export const SHELF_FORCED = Object.freeze({ mode: "PAPER", invertSignal: false });
/** The config a row loads, or null. Always PAPER. */
export function shelfConfig(row) {
  if (!row) return null;
  if (row.kind === "read") return REGISTERED.has(row.id) ? { ...readPaperConfig(row.id), ...SHELF_FORCED } : null;
  if (row.kind === "exit" || row.kind === "test") return { ...BASIS_CVD_GRADED_PAPER, symbols: [...BASIS_CVD_GRADED_PAPER.symbols], ...SHELF_FORCED };
  return null;
}
const LOAD_REASON = "Clones into your agent on paper: simulated fills, no orders, no key. Review, then Save.";

const LADDER = ["REGISTERED", "LEAD", "EDGE", "TRADEABLE", "PAPER"];
const DAY = 86400000;

const fmtDay = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// When `have` reaches `have + more`, at the pace `have` was reached since `sinceMs`. Null when the
// pace can't be read (under a day of data, or nothing yet).
export function etaAtPace(have, more, sinceMs, now) {
  const days = (now - sinceMs) / DAY;
  if (!(have > 0) || !(more > 0) || !(days >= 1)) return null;
  return now + (more / (have / days)) * DAY;
}

// The count a `next` line asks for, and which counter it is: "20 more out-of-sample events",
// "12 more holdout events", "26 more graded-exit trades" (the grader's own words, readPipeline.mjs).
export function countNeeded(next) {
  const s = String(next || "");
  const m = s.match(/(\d+) more (out-of-sample events|holdout events|graded-exit trades)/);
  if (!m) return null;
  const counter = m[2] === "holdout events" ? "holdoutEvents" : m[2] === "graded-exit trades" ? "exitTrades" : "events";
  return { more: Number(m[1]), counter };
}

// A read's row. Its stage word is the ONE word every surface prints (readPipeline stageWordOf: CLEARED by the board's
// rule, else the stage name, " · failing" only on the served 100-event label; borst 2026-11-29). A read past its count
// that hasn't passed its first bar is not called failing: its row says what it still needs (the grader's `next`).
function readRow(reg, labels, now, { judgments, locks }) {
  const n = reg.numbers || {};
  const since = Date.parse(reg.registeredAt);
  const stage = reg.stage;
  const cleared = boardGroupOf(reg, judgments?.[reg.axis], locks) === "cleared";
  const need = reg.next || "";
  let eta = null;
  const c = countNeeded(reg.next);
  if (c) {
    const at = etaAtPace(n[c.counter] || 0, c.more, since, now);
    if (at) eta = `~${fmtDay(at)} at today's pace`;
  }
  const canLoad = REGISTERED.has(reg.axis);
  const reason = canLoad ? LOAD_REASON : "Not a registered read in this build. Reload the page.";
  return {
    id: reg.axis, kind: "read", name: labels[reg.axis] || reg.axis, stage, failing: hasFailingLabel(reg),
    group: boardGroupOf(reg, judgments?.[reg.axis], locks),
    stageWord: stageWordOf(reg, cleared) || stage, need, note: "", eta, canLoad, presetId: null, reason,
    grade: readGrade(n), rule: AXIS_BLURB[reg.axis] || "",
  };
}

/** The scoreboard's count beside a read's Load: its new-data trades (the card's trade-count tile). */
function readGrade(n) {
  const events = Number(n?.events) || 0;
  return { events, line: `${events} new-data trade${events === 1 ? "" : "s"}.` };
}

// ── The card's headline: the paper run's win rate (borst 2026-12-04) ───────────────────────────────────────────────
// "Beats random 95%" led the card and nobody knew what it meant. The card now leads with the plain win rate of the read's
// own paper run: wins ÷ closed, over the SAME closed trades the "N of 30" line counts (GET /signals/paper-counts `count`
// + `wins`, routes-paperrun.mjs; win = closed in profit). Under 5 closed trades a percent is noise: "Too few to grade
// yet". Display only: the random comparison is the CLEARED gate's job (badgeBar.mjs) and lives in the read block's
// "what it still needs", never on the card face. No grade, stage or rule moves here.
export const WIN_RATE_MIN_TRADES = 5;
// The tile beside it (borst 2026-12-04, "rename NEW TRADES to SIGNALS FIRED"): the scoreboard's new-data event count, every
// time the rule fired on the main coins since registration, each graded on the fixed contract. It used to read NEW TRADES
// next to "3 of 10 paper trades" and looked like a second, bigger trade count. Same number, its own name.
export const SIGNALS_FIRED_CAP = "SIGNALS FIRED";
export const SIGNALS_FIRED_WHY = "Times this read’s rule fired since it was registered, on the main coins, each graded on the fixed contract. Not paper trades: its paper agent takes one trade at a time, so it trades fewer.";
export const WIN_RATE_WHY = `Share of this read’s closed paper trades that closed in profit, paper fills before fees. A win pays about 1.5R and a loss costs 1R, so about ${BREAK_EVEN_PCT}% is break-even. Its grade comes at ${PAPER_MIN_TRADES} trades, after fees.`;
/**
 * @param {{count?:number, wins?:number|null, unread?:boolean}|null|undefined} run one row of /signals/paper-counts
 * @returns {{ big: string, cap: string, line: string, pct: number|null, closed: number|null }}
 */
export function shelfWinRate(run) {
  if (!run) return { big: "—", cap: "WIN RATE", line: "No paper run yet.", pct: null, closed: null };
  if (run.unread) return { big: "—", cap: "WIN RATE", line: "Paper record unread right now.", pct: null, closed: null };
  const closed = Number(run.count);
  if (!Number.isFinite(closed) || closed < 0) return { big: "—", cap: "WIN RATE", line: "Paper record unread right now.", pct: null, closed: null };
  const of = `${closed} of ${PAPER_MIN_TRADES} paper trades closed`;
  if (closed < WIN_RATE_MIN_TRADES) return { big: "Too few", cap: "WIN RATE", line: `Too few to grade yet · ${of}.`, pct: null, closed };
  const wins = Number(run.wins);
  if (run.wins == null || !Number.isFinite(wins) || wins < 0 || wins > closed) return { big: "—", cap: "WIN RATE", line: `Wins unread right now · ${of}.`, pct: null, closed };
  const pct = Math.round((wins / closed) * 100);
  return { big: `${pct}%`, cap: "WIN RATE", line: `${pct}% win rate · ${wins} of ${closed} closed paper trades in profit. About ${BREAK_EVEN_PCT}% breaks even.`, pct, closed };
}

function exitRow(axis, now) {
  // Retired under its own bar: final, whatever the read grades today.
  const retired = retiredGradedExit(GRADED_EXIT_AXIS);
  if (retired) {
    return {
      id: `${GRADED_EXIT_AXIS}:graded-exit`, kind: "exit", name: "Basis × CVD, graded exit", rule: AXIS_BLURB.basis_x_cvd || "",
      stage: "RETIRED", stageWord: "Retired", need: "", note: retiredLine(retired), eta: null,
      canLoad: true, presetId: null, reason: `Retired: its record stays as it is. ${LOAD_REASON}`,
    };
  }
  const ge = gradedExitStatus(axis);
  if (!ge) return null;
  const word = { NOT_YET: "Testing the exit", CLEARS: "Cleared", FAILS: "Failed its bar" }[ge.status];
  let eta = null;
  if (ge.status === "NOT_YET" && ge.numbers.trades < 30) {
    const at = etaAtPace(ge.numbers.trades, 30 - ge.numbers.trades, GRADED_EXIT_OOS_CUTOFF_MS, now);
    if (at) eta = `~${fmtDay(at)} at today's pace`;
  }
  return {
    id: `${GRADED_EXIT_AXIS}:graded-exit`, kind: "exit", name: "Basis × CVD, graded exit", rule: AXIS_BLURB.basis_x_cvd || "",
    stage: ge.status === "CLEARS" ? "TRADEABLE" : ge.status === "FAILS" ? "RETIRED" : "REGISTERED",
    stageWord: word,
    // "Needs …" only while it is counting; a verdict is a plain note.
    need: ge.status === "NOT_YET" ? ge.reason : "",
    note: ge.status === "FAILS" ? `Fails its bar: ${ge.reason}.` : ge.status === "CLEARS" ? `Clears its bar: ${ge.reason}.` : "",
    eta, canLoad: true, presetId: null,
    reason: ge.status === "FAILS" ? `Failed the bar it was registered with. ${LOAD_REASON}` : LOAD_REASON,
  };
}

/** Every shelf row from a served scorecard, closest to Paper first, retired last. [] when unreadable. */
// The Basis × CVD regime window (docs/research/graded-exit-regime-prereg.md, signed 2026-10-26): judged
// by the same rule the watcher uses (judgeRegimeWindow). A recorded result (REGIME_RESULT) is final and
// wins over the live numbers. It loads the same paper config as the graded-exit row (2026-11-22).
const REGIME_WORD = { COUNTING: "Still testing", CLEARS: "Cleared", FAILS: "Failed its bar", NOT_CLEARED: "Not cleared", INCONCLUSIVE: "Inconclusive" };
function regimeRow(sc, now) {
  const base = { id: `${REGIME_WINDOW.axis}:regime-window`, kind: "test", name: "Basis × CVD, graded exit · regime window", rule: AXIS_BLURB.basis_x_cvd || "", canLoad: true, presetId: null, eta: null, reason: `The same strategy as the graded exit, judged inside a regime window. ${LOAD_REASON}` };
  const days = (c) => (c ? `BTC regime so far: UP ${c.UP || 0} · DOWN ${c.DOWN || 0} · FLAT ${c.FLAT || 0} days (needs 14+ in two, one DOWN).` : "");
  const counts = sc?.regimeWindow?.regime?.counts || null;
  if (REGIME_RESULT) {
    return { ...base, stage: REGIME_RESULT === "CLEARS" ? "TRADEABLE" : "RETIRED", stageWord: REGIME_WORD[REGIME_RESULT], need: "",
      note: `Judged: ${REGIME_WORD[REGIME_RESULT]}. Final.` };
  }
  const main = (sc?.axes || []).find((a) => a?.name === REGIME_WINDOW.axis)?.regimeWindow;
  const hold = (sc?.holdout?.axes || []).find((a) => a?.name === REGIME_WINDOW.axis)?.regimeWindow;
  const j = judgeRegimeWindow({ main, holdout: hold, regime: sc?.regimeWindow?.regime }, now);
  const start = new Date(regimeFromMs()).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  if (!j) return { ...base, stage: "REGISTERED", stageWord: "Still testing", need: "", note: "Its numbers couldn't be read right now." };
  if (j.status !== "COUNTING") {
    // The live numbers reach a judgment; it becomes final when the watcher records it.
    return { ...base, stage: j.status === "CLEARS" ? "TRADEABLE" : "RETIRED", stageWord: REGIME_WORD[j.status], need: "",
      note: `Reads ${REGIME_WORD[j.status].toLowerCase()} on today's numbers: ${j.reason}. Final once recorded.` };
  }
  const trades = j.numbers.trades;
  const elapsed = (now - regimeFromMs()) / 86_400_000;
  let eta = null;
  if (trades > 0 && elapsed >= 1 && trades < REGIME_WINDOW.minTrades) {
    const at = now + ((REGIME_WINDOW.minTrades - trades) / (trades / elapsed)) * 86_400_000;
    eta = `30 trades ~${new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })} at today's pace`;
  }
  return { ...base, stage: "REGISTERED", stageWord: "Still testing",
    need: now < regimeFromMs() ? "" : `${Math.max(0, REGIME_WINDOW.minTrades - trades)} more counted trades and the regime condition, or the limit (Apr 27, 2027)`,
    note: now < regimeFromMs() ? `Counts from ${start}.` : days(counts), eta };
}

/**
 * Every shelf row: the registered reads in /proof's own order (signalCard boardReadOrder: Cleared → Leads → Still
 * testing, best first inside each; borst 2026-11-29), then the Basis × CVD tests, a retired one last. [] when unreadable.
 * `judgments` = the recorded paper verdicts as usePaperJudgments reads them (the board's CLEARED); `locks` = the
 * promotion locks (default: the generated file the board and the read block read).
 */
export function shelfRows(sc, now = Date.now(), { judgments = {}, locks = PROMOTION_LOCKS } = {}) {
  const reads = sc?.pipeline?.reads;
  if (!Array.isArray(reads)) return [];
  const labels = Object.fromEntries((Array.isArray(sc.axes) ? sc.axes : []).map((a) => [a?.name, a?.label]));
  const valid = reads.filter((r) => r && r.axis && r.stage);
  const ordered = boardReadOrder(valid, { judgments, locks });
  const rest = valid.filter((r) => !ordered.includes(r)); // archived by hand, or off the ladder: after, as served
  const rows = [...ordered, ...rest].map((r) => readRow(r, labels, now, { judgments, locks }));
  const tests = [];
  const ex = exitRow(Array.isArray(sc.axes) ? sc.axes.find((a) => a?.name === GRADED_EXIT_AXIS) : null, now);
  if (ex) tests.push(ex);
  tests.push(regimeRow(sc, now));
  const rank = (r) => (r.stage === "RETIRED" ? -1 : LADDER.indexOf(r.stage));
  const sortedTests = tests.map((r, i) => ({ r, i })).sort((a, b) => rank(b.r) - rank(a.r) || a.i - b.i).map(({ r }) => r);
  for (const t of sortedTests) rows.push(t); // reads first, in /proof's order; then the tests
  return rows;
}

/** The button's label: "Clone to Paper" (2026-12-02), the main action on every row. Every row clones on paper (2026-11-22, the shelf opened); the stage sits beside it as a chip. */
export function shelfButtonLabel(row) {
  return row && row.canLoad ? "Clone to Paper" : "Can’t clone";
}


// ── Sort + filters (borst 2026-12-11, "Strategy Shelf filtering & win-rate sorting") ──────────────────────────────────
// The default order stays /proof's (the congruency test pins it): ranking by a paper win rate on 3–20 trades would put
// the luckiest first, and about 40% already breaks even at 1.5R. Win rate is one tap away, with every card's closed-trade
// count beside it and every run under WIN_RATE_MIN_TRADES closed (or unread) at the bottom, in /proof's order.
// Filters: Direction = the side each read is REGISTERED to trade (readPipeline.mjs `side`, one source), and Stage = the
// board's own group (boardGroupOf). No Style / Market filter: every shelf strategy loads the same graded exit (168h) on
// the same 11 coins, so both would show one list (borst agreed 2026-12-11; add them when strategies diverge).
export const SHELF_SORTS = Object.freeze([
  Object.freeze({ id: "board", label: "Proof order" }),
  Object.freeze({ id: "win", label: "Win rate" }),
]);
export const DIRECTION_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }), Object.freeze({ id: "LONG", label: "Long" }),
  Object.freeze({ id: "SHORT", label: "Short" }), Object.freeze({ id: "BOTH", label: "Both" }),
]);
export const STAGE_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }), Object.freeze({ id: "leads", label: "Leads" }), Object.freeze({ id: "testing", label: "Still testing" }),
]);
export const SORT_WIN_NOTE = `Highest paper win rate first, closed trades shown on each card. Under ${WIN_RATE_MIN_TRADES} closed trades or unread sits at the bottom. About ${BREAK_EVEN_PCT}% breaks even; the grade comes at ${PAPER_MIN_TRADES} trades, after fees.`;
export const SHELF_EMPTY = "No strategy matches these filters.";

const SIDE_BY_READ = Object.freeze(Object.fromEntries(REGISTERED_READS.map((r) => [r.axis, r.side])));
/** LONG / SHORT / BOTH: a read's registered side; the Basis × CVD rows are long-only (rsi-reset-deep-prereg.md, signed). */
export function shelfDirection(row) {
  if (!row) return null;
  if (row.kind === "read") return SIDE_BY_READ[row.id] || null;
  return row.kind === "exit" || row.kind === "test" ? "LONG" : null;
}
/** "cleared" / "lead" / "testing" (the board's group); a test row by its own stage; a retired one has none. */
export function shelfGroup(row) {
  if (!row) return null;
  if (row.kind === "read") return row.group ?? null;
  if (row.stage === "RETIRED") return null;
  return LADDER.indexOf(row.stage) >= 1 ? "lead" : "testing";
}

/**
 * The rows the Shelf shows, in order. `runs` = /signals/paper-counts' runs (null = unread: every win rate unread).
 * @returns {{ rows: any[], shown: number, total: number, line: string, empty: string|null, note: string|null }}
 */
export function shelfView(rows, runs, { sort = "board", direction = "all", stage = "all" } = {}) {
  const all = Array.isArray(rows) ? rows : [];
  const kept = all.filter((r) => {
    if (direction !== "all" && shelfDirection(r) !== direction) return false;
    if (stage === "leads") return ["lead", "cleared"].includes(shelfGroup(r));
    if (stage === "testing") return shelfGroup(r) === "testing";
    return true;
  });
  let out = kept;
  if (sort === "win") {
    const rated = kept.map((r, i) => ({ r, i, w: shelfWinRate(runs === null ? { unread: true } : runs?.[r.id]) }));
    const graded = rated.filter((x) => x.w.pct != null).sort((a, b) => b.w.pct - a.w.pct || b.w.closed - a.w.closed || a.i - b.i);
    const rest = rated.filter((x) => x.w.pct == null);
    out = [...graded, ...rest].map((x) => x.r);
  }
  const filtered = direction !== "all" || stage !== "all";
  return {
    rows: out, shown: out.length, total: all.length,
    line: filtered ? `${out.length} of ${all.length} strategies` : `${all.length} strategies`,
    empty: out.length ? null : SHELF_EMPTY,
    note: sort === "win" ? SORT_WIN_NOTE : null,
  };
}
