// ── The /proof read table: every registered strategy, one row of raw numbers (open testing, borst 2026-12-23) ─────────
// Pure, tested (readTable.test.mjs). A row is the paper bot's WHOLE record, finished by GET /signals/story (openBoard.mjs
// boardRow): trades, win rate beside the rate it needed, net and drawdown in dollars ($100 risked a trade, after fees and
// funding), since when. Beside it, one plain number from the scoreboard: the share of random entries its signals beat.
// `Running` / `Stopped` and `Live` are the registry's two hand-set switches (readPipeline.mjs). Nothing here grades.

import { sortBoard } from "./openBoardView.mjs";
import { ownExitLine } from "./readExit.mjs";
import { ownCoinsLine } from "./readCoins.mjs";
import { trendCheckLine } from "./trendCheck.mjs";

export const TABLE_TITLE = "Every strategy, one row";
export const TABLE_NOTE = "Paper trades since each one started, $100 risked per trade, after fees and funding. Losers stay up.";

export const COLUMNS = Object.freeze([
  Object.freeze({ key: "closed", label: "Trades", tip: "Closed paper trades since it started." }),
  Object.freeze({ key: "win", label: "Win rate", tip: "Share of trades that made money after costs, beside the rate it needed to break even. Sorted by the gap between the two." }),
  Object.freeze({ key: "all", label: "Net", tip: "All its closed trades added up, $100 risked on each, after fees and funding." }),
  Object.freeze({ key: "dd", label: "Drawdown", tip: "The deepest its running total fell from its own high." }),
  Object.freeze({ key: "random", label: "Vs random", tip: "Share of 300 random entries its signals beat: same coins, same side, random hours. 50% is a coin toss." }),
  Object.freeze({ key: "days", label: "Running" , tip: "How long its paper record has been running." }),
]);

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * The table's rows: the story's board rows with the scoreboard's one number beside them.
 * @param {{ board?: { rows: object[] } } | null | undefined} story GET /signals/story
 * @param {any} sc the served scorecard, or null while it reads / when it failed (its cells then read "—")
 * @returns {object[] | null} null = the story carries no board yet
 */
export function readRows(story, sc) {
  if (!Array.isArray(story?.board?.rows)) return null;
  const nums = new Map((sc?.pipeline?.reads || []).map((r) => [r.axis, r.numbers || {}]));
  return story.board.rows.map((r) => {
    const beat = num(nums.get(r.axis)?.beatsRandomPct);
    const stopped = r.status === "stopped", live = !stopped && r.live === true;
    return {
      ...r, stopped, live, statusWord: stopped ? "Stopped" : "Running",
      random: beat == null ? "—" : `${Math.round(beat)}%`,
      sort: { ...(r.sort || {}), random: beat },
      notes: [
        ownCoinsLine(r.axis),
        ownExitLine(r.axis),
        beat == null ? null : `Its signals beat ${Math.round(beat)}% of random entries on the same coins and side.`,
        sc?.trendGate ? trendCheckLine(sc.trendGate, r.axis) : null,
      ].filter(Boolean),
    };
  });
}

/** Sort by a column, or by name. Rows with no number go last either way. */
export function sortRows(rows, key = "all", dir = "desc") {
  if (key !== "name") return sortBoard(rows, key, dir);
  const s = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => s * String(a.name).localeCompare(String(b.name)));
}

export const DIRECTION_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }), Object.freeze({ id: "LONG", label: "Long" }),
  Object.freeze({ id: "SHORT", label: "Short" }), Object.freeze({ id: "BOTH", label: "Both" }),
]);
export const STATUS_FILTERS = Object.freeze([
  Object.freeze({ id: "all", label: "All" }), Object.freeze({ id: "running", label: "Running" }),
  Object.freeze({ id: "stopped", label: "Stopped" }), Object.freeze({ id: "live", label: "Live" }),
]);
const inStatus = (r, id) => id === "running" ? !r.stopped : id === "stopped" ? r.stopped : id === "live" ? r.live : true;

/** Both filters only drop rows; the order stays. An unknown id drops nothing. */
export const filterRows = (rows, { status = "all", direction = "all" } = {}) =>
  rows.filter((r) => inStatus(r, status) && (!["LONG", "SHORT", "BOTH"].includes(direction) || r.direction === direction));

/** How many rows each Status pill would show. */
export const countByStatus = (rows) => Object.fromEntries(STATUS_FILTERS.map((f) => [f.id, rows.filter((r) => inStatus(r, f.id)).length]));

/** What an empty table says. */
export function emptyLine(status = "all", direction = "all") {
  if (direction !== "all" && status !== "all") return "No strategy matches both filters.";
  return status === "live" ? "None is live. Every strategy trades on paper." : status === "stopped" ? "None is stopped." : "No strategy matches.";
}
