// ── The /proof read table: the first thing a trader sees (borst 2026-11-29) ──────────────────────────────────────────
// One row per registered read, in the columns traders already read: win rate · net record · status. Display only,
// pure, tested (readTable.test.mjs). Every number is served as is; nothing here grades.
//
// ONE set of numbers (borst: "do not separate old data and new data in the UI"): every column is the read's record
// SINCE ITS REGISTRATION (the scoreboard's `oos` row, main coins) — the only set a stage is computed on, so the table
// and the status can never tell two stories. The history a read was picked on is never in a column; it stays inside
// the row's detail, labelled as not counted.
//   win rate   = share of trades that hit the 1.5R target before the 1.2× H4 ATR stop (the frozen contract, 168h clock)
//   net record = avg R times trades: the read's total R since registration. Both factors are on the row (`avgR`,
//                `trades`); they are no longer columns of their own (borst 2026-12-03). Nothing new is computed.
//   (row fields behind it) trades = the read's events since registration; avg R = mean R per trade (a win pays 1.5R,
//   a loss costs 1R, a time stop pays what it made)
// Status = the ONE stage word every surface prints (readPipeline stageWordOf: CLEARED, the stage name, "· failing" only
// on the served 100-event label), plus two secondary facts: a promotion lock, and the share of random entries beaten.
// The Status column is the stage column: it already shows the stage, so there is no second one.
// Order = /proof's own (signalCard boardReadOrder): Cleared → Leads → Still testing, best first, failing last. A header
// tap re-sorts; the default never ranks by win rate (that would crown the luckiest small sample).
//
// borst 2026-12-02: hit rate and win rate must never be confusable. This table only ever shows a WIN RATE, and says
// "win rate" in full wherever it prints one (the column, its tip, each side, the picked-on line). Copy only.

import { trendCheckLine, trendVerdictOf } from "./trendCheck.mjs";
import { boardReadOrder, boardGroupOf, splitLabel } from "./signalCard.mjs";
import { stageWordOf, hasFailingLabel, STAGE_NAME, REGISTERED_READS } from "./readPipeline.mjs";
import { RANDOM_CUTOFFS } from "./proofLayout.mjs";
import { ownExitLine } from "./readExit.mjs";

/** Below this many trades a win rate or an average is noise: the cell shows "—" (the vs-random ladder's own floor). */
export const TABLE_MIN_TRADES = RANDOM_CUTOFFS.minTrades;
/** The payoff that makes a win rate readable: ~40% is break-even on this contract (1 / (1 + 1.5)), before time stops. */
export const BREAK_EVEN_PCT = 40;

export const TABLE_TITLE = "Every read, one row";
/** Said once, above the table: which data, and how to read a win rate on this contract. */
export const TABLE_NOTE =
  "Every trade since each read was registered, graded on one fixed contract: a win pays 1.5R, a loss costs 1R, so about 40% wins is break-even (a strategy with its own exit says so in its row). Losses and reads still testing stay on the table.";
/** Shown under the table: the table makes no claim beyond its rows. */
export const TABLE_CLAIM_LINE = "A stage is a step, not a result. Only CLEARED is a claim.";

export const COLUMNS = Object.freeze([
  Object.freeze({ key: "read", label: "Read", tip: "The read's rule in one line. Tap a row for what it still needs." }),
  Object.freeze({ key: "winRate", label: "Win rate", tip: "Win rate: share of trades that reached the 1.5R target before the stop, since the read was registered. About 40% is break-even on this contract. Not a hit rate (a hit rate is a forward price move, with no stop or target)." }),
  Object.freeze({ key: "netRecord", label: "Net Record", tip: "Net record: average R per trade times the number of trades, since the read was registered. A win pays 1.5R, a loss costs 1R." }),
  Object.freeze({ key: "status", label: "Status", tip: "Its stage on the pipeline. Only CLEARED is a claim." }),
]);

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * The table's rows, in /proof's order.
 * @param {any} sc the served scorecard (/intel/axis-backtest)
 * @param {{ judgments?: Record<string, object>, locks?: Record<string, object> }} [o] the board's slim paper verdicts + locks
 * @returns {null | Array<{ axis: string, name: string, aside: string|null, stage: string, statusWord: string, group: string,
 *   cleared: boolean, failing: boolean, locked: boolean, trades: number, winRate: number|null, avgR: number|null,
 *   randomR: number|null, beatPct: number|null, enough: boolean, paperWallet: string|null, registeredAt: string|null,
 *   verdict: string|null, trendLine: string|null, trendVerdict: string|null, exitLine: string|null }>}  null = the board is unread
 */
export function readTableRows(sc, { judgments = {}, locks = {} } = {}) {
  const reads = sc?.pipeline?.reads;
  if (!Array.isArray(reads)) return null;
  const axes = new Map((Array.isArray(sc.axes) ? sc.axes : []).map((a) => [a?.name, a]));
  return boardReadOrder(reads, { judgments, locks }).map((reg) => {
    const a = axes.get(reg.axis) || null;
    const r = a?.oos?.r || null;
    const trades = Number(reg.numbers?.events) || 0;
    const enough = trades >= TABLE_MIN_TRADES;
    const group = boardGroupOf(reg, judgments?.[reg.axis], locks);
    const { main, aside } = splitLabel(a?.label || reg.axis);
    return {
      axis: reg.axis, name: main || reg.axis, aside: aside || null,
      stage: reg.stage, statusWord: stageWordOf(reg, group === "cleared"), group, cleared: group === "cleared",
      failing: hasFailingLabel(reg), locked: Object.prototype.hasOwnProperty.call(locks || {}, reg.axis),
      trades, enough,
      winRate: enough ? num(r?.hitRate) : null,
      avgR: enough ? num(reg.numbers?.meanR ?? r?.meanR) : null,
      randomR: enough ? num(a?.oos?.random?.pooled?.randomMedianR) : null,
      beatPct: enough ? num(reg.numbers?.beatsRandomPct) : null,
      paperWallet: reg.paperWallet || null, registeredAt: reg.registeredAt || null,
      // The recorded 30-trade verdict (any stage, FAIL-day drill 2026-12-05): said on the row, never a column or a sort.
      verdict: judgments?.[reg.axis]?.recorded ? judgments[reg.axis].verdict : null,
      // The signed trend study's answer for this read (trendCheck.mjs): a line in the row's detail, never a sort or a
      // column. `trendVerdict` alone can arm the row's dimming (regimeFit); it doesn't today unless AGAINST_WORSE.
      trendLine: trendCheckLine(sc.trendGate, reg.axis), trendVerdict: trendVerdictOf(sc.trendGate, reg.axis),
      // Its own exit, when it isn't the house contract (readExit.mjs): the payoff its win rate has to be read against.
      exitLine: ownExitLine(reg.axis),
    };
  });
}

/** "0 cleared · 2 leads · 15 still testing": the one status line /proof and the Lab both print. */
export function statusLine(counts) {
  if (!counts) return "Where the reads stand is unread right now.";
  const leads = counts.lead === 1 ? "lead" : "leads";
  // A recorded FAIL is counted apart (and out of its group) only when there is one: the numbers then sum to the board.
  const failed = counts.failed > 0 ? ` · ${counts.failed} judged FAIL` : "";
  return `${counts.cleared} cleared · ${counts.lead} ${leads} · ${counts.testing} still testing${failed}`;
}

/** The secondary line under a row's status: a lock, then the share of random entries beaten. Never the headline. */
export function statusNote(row) {
  const parts = [];
  // A recorded verdict leads: the run is judged, whatever the stage says (a CLEARED read already says so in its word).
  if (row.verdict === "RESET") parts.push("paper run reset before its verdict");
  else if (row.verdict && !row.cleared) parts.push(`paper run judged ${row.verdict}`);
  if (row.locked) parts.push("locked after falling back");
  if (row.beatPct != null) parts.push(`beat ${Math.round(row.beatPct)}% of random`);
  else if (!row.enough) parts.push(`${row.trades} of ${TABLE_MIN_TRADES} trades to compare`);
  return parts.join(" · ");
}

/** "62%" | "—". */
export const winCell = (row) => (row.winRate == null ? "—" : `${Math.round(row.winRate)}%`);
/** "+0.44R" | "−0.33R" | "—". Not a table column any more; still the row's average. */
export const avgRCell = (row) => (row.avgR == null ? "—" : `${row.avgR < 0 ? "−" : "+"}${Math.abs(row.avgR).toFixed(2)}R`);
/** The tooltip an average carries: the random entry it has to be read against. */
export const avgRTip = (row) => (row.avgR == null ? `Fewer than ${TABLE_MIN_TRADES} trades: too few to average.`
  : row.randomR == null ? "Average R per trade since registration."
  : `Average R per trade since registration. A random entry on the same coins and hours: ${row.randomR < 0 ? "−" : "+"}${Math.abs(row.randomR).toFixed(2)}R.`);

/** Net record in R = avg R times trades, both already on the row. null when the average is (too few trades). */
export const netRecordOf = (row) => (row.avgR == null || !Number.isFinite(row.trades) ? null : row.avgR * row.trades);
/** "+66.88R" | "−9.80R" | "—". */
export const netRecordCell = (row) => {
  const v = netRecordOf(row);
  return v == null ? "—" : `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(2)}R`;
};
/**
 * The record's sample, said on the row beside its numbers (borst 2026-12-04): "198 signals since Nov 8". The win rate and
 * net record are this sample; the paper run (its own line) is a different one.
 */
export function recordSample(row) {
  const n = Number(row?.trades) || 0;
  const t = Date.parse(row?.registeredAt);
  const day = Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : null;
  return `${n} signal${n === 1 ? "" : "s"} ${day ? `since ${day}` : "since registration"}`;
}
/** The tooltip the net record carries. */
export const netRecordTip = (row) => (netRecordOf(row) == null ? `Fewer than ${TABLE_MIN_TRADES} trades: too few to total.`
  : "Net record since registration: average R per trade times the number of trades.");

/**
 * A header tap: sort by that column, descending first (status = /proof's own order, which is the default). Rows with no
 * number sort last either way. Never mutates.
 */
export function sortRows(rows, key = "status", dir = "desc") {
  const list = Array.isArray(rows) ? rows.map((r, i) => ({ r, i })) : [];
  if (key === "status" || !["winRate", "netRecord", "read"].includes(key)) {
    const out = list.map((x) => x.r);
    return dir === "asc" ? out.reverse() : out;
  }
  const s = dir === "asc" ? 1 : -1;
  const val = (r) => (key === "netRecord" ? netRecordOf(r) : r[key]);
  list.sort((x, y) => {
    if (key === "read") return s * String(x.r.name).localeCompare(String(y.r.name)) || x.i - y.i;
    const a = val(x.r), b = val(y.r);
    if (a == null && b == null) return x.i - y.i;
    if (a == null) return 1;
    if (b == null) return -1;
    return s * (a - b) || x.i - y.i;
  });
  return list.map((x) => x.r);
}

/**
 * Direction filter (borst 2026-12-11): which side a read trades, from its registration (`REGISTERED_READS` side). One
 * copy: the Strategy Shelf's filter reads these too. "Both" is its own pill, so a two-sided read never hides under Long
 * or Short; with the filter on All nothing is dropped.
 */
export const DIRECTION_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }), Object.freeze({ id: "LONG", label: "Long" }),
  Object.freeze({ id: "SHORT", label: "Short" }), Object.freeze({ id: "BOTH", label: "Both" }),
]);
const SIDE_BY_READ = Object.freeze(Object.fromEntries(REGISTERED_READS.map((r) => [r.axis, r.side])));
/** "LONG" | "SHORT" | "BOTH" for a registered read, null for anything else. */
export const readDirection = (axis) => SIDE_BY_READ[axis] || null;
/** Keeps only the reads on that side, in the order given (a filter never re-sorts). "all" / unknown = every row. */
export function filterByDirection(rows, direction = "all") {
  const list = Array.isArray(rows) ? rows : [];
  if (!DIRECTION_FILTERS.some((d) => d.id === direction) || direction === "all") return list;
  return list.filter((r) => readDirection(r?.axis) === direction);
}

/**
 * Status filter (borst 2026-12-20, PR 6): which stage a read is at, beside the Direction filter. The buckets are the status
 * line's own (statusCounts in proofLayout.mjs): a read with a recorded FAIL verdict counts as Failed and nowhere else, so
 * the pill numbers add up to the line above the table. It only drops rows; it never re-sorts.
 */
export const STATUS_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }), Object.freeze({ id: "cleared", label: "Cleared" }),
  Object.freeze({ id: "lead", label: "Leads" }), Object.freeze({ id: "testing", label: "Testing" }),
  Object.freeze({ id: "failed", label: "Failed" }),
]);

/**
 * The one bucket a row sits in: a recorded FAIL verdict wins, then its board group.
 * @param {{ group?: string|null, verdict?: string|null }|null|undefined} row a readTableRows row
 * @returns {"cleared"|"lead"|"testing"|"failed"|null} null = a row outside the four buckets
 */
export function statusOf(row) {
  if (!row) return null;
  if (row.verdict === "FAIL") return "failed";
  return row.group === "cleared" || row.group === "lead" || row.group === "testing" ? row.group : null;
}

/**
 * Keeps only the reads in that bucket, in the order given. "all" or an unknown id drops nothing.
 * @template {{ group?: string|null, verdict?: string|null }} T
 * @param {T[]} rows readTableRows rows (any order)
 * @param {string} [status] a STATUS_FILTERS id
 * @returns {T[]}
 */
export function filterByStatus(rows, status = "all") {
  const list = Array.isArray(rows) ? rows : [];
  if (status === "all" || !STATUS_FILTERS.some((s) => s.id === status)) return list;
  return list.filter((r) => statusOf(r) === status);
}

/**
 * How many rows sit in each bucket (the number on each Status pill).
 * @param {Array<{ group?: string|null, verdict?: string|null }>} rows readTableRows rows
 * @returns {{ all: number, cleared: number, lead: number, testing: number, failed: number }}
 */
export function countByStatus(rows) {
  const out = { all: 0, cleared: 0, lead: 0, testing: 0, failed: 0 };
  for (const r of Array.isArray(rows) ? rows : []) {
    out.all += 1;
    const k = statusOf(r);
    if (k) out[k] += 1;
  }
  return out;
}

/**
 * The line a filter combination that matches nothing prints (the table never goes silently blank).
 * @param {string} [status] a STATUS_FILTERS id
 * @param {string} [direction] a DIRECTION_FILTERS id
 * @returns {string}
 */
export function filterEmptyLine(status = "all", direction = "all") {
  const byStatus = {
    cleared: "No read is at the Cleared stage right now.", lead: "No read is at a Lead stage right now.",
    testing: "No read is still testing right now.", failed: "No read has a recorded FAIL verdict.",
  };
  const hasStatus = Object.prototype.hasOwnProperty.call(byStatus, status);
  const hasDir = DIRECTION_FILTERS.some((d) => d.id === direction) && direction !== "all";
  if (hasStatus && hasDir) return "No read matches that stage on that side.";
  if (hasStatus) return byStatus[status];
  if (hasDir) return "No read trades that side.";
  return "No reads to show.";
}

/** The read's sides, each on its own (since registration), for the row's detail. */
export function sideLines(axisRow) {
  const o = axisRow?.oos;
  return ["LONG", "SHORT"].map((side) => {
    const s = o?.sides?.[side];
    const rb = o?.random?.bySide?.[side];
    const n = Number(s?.events ?? s?.r?.samples) || 0;
    if (!n) return null;
    const hit = num(s?.r?.hitRate), mean = num(s?.r?.meanR), pct = num(rb?.pctBeaten);
    const enough = n >= TABLE_MIN_TRADES;
    return {
      side, trades: n,
      text: `${side === "LONG" ? "Longs" : "Shorts"}: ${n} trade${n === 1 ? "" : "s"}${enough && hit != null ? `, ${Math.round(hit)}% win rate` : ""}${enough && mean != null ? `, ${mean < 0 ? "−" : "+"}${Math.abs(mean).toFixed(2)}R` : ""}${enough && pct != null ? ` · beat ${Math.round(pct)}% of random ${side === "LONG" ? "longs" : "shorts"}` : enough ? "" : " · too few to compare"}`,
    };
  }).filter(Boolean);
}

/** The history a read was picked on, inside its detail only, never in a column. */
export function pickedOnLine(axisRow) {
  const r = axisRow?.r;
  if (!r || !r.samples) return null;
  const hit = num(r.hitRate), mean = num(r.meanR);
  return `On the history it was picked on (before registration, not counted): ${r.samples} trades${hit != null ? `, ${Math.round(hit)}% win rate` : ""}${mean != null ? `, ${mean < 0 ? "−" : "+"}${Math.abs(mean).toFixed(2)}R` : ""}.`;
}

export { STAGE_NAME };
