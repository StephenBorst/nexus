// ── The /proof read table: every registered strategy, one row of raw numbers (open testing, borst 2026-12-23) ─────────
// Pure, tested (readTable.test.mjs). A row is the paper bot's WHOLE record, finished by GET /signals/story (openBoard.mjs
// boardRow): trades, win rate beside the rate it needed, net and drawdown in dollars ($100 risked a trade, after fees and
// funding), since when. Beside it, one plain number from the scoreboard: the share of random tries its signals beat, with
// signals that fired together kept together, and how many separate bets that rests on (separateBets.mjs).
// Win rate, expectancy and the realized reward to risk lead a row (`heroStats`), worked out here from the served record.
// `Running` / `Stopped` and `Live` are the registry's two hand-set switches (readPipeline.mjs). Nothing here grades.

import { RISK_USD } from "./storyWords.mjs";
import { sortBoard } from "./openBoardView.mjs";
import { ownExitLine } from "./readExit.mjs";
import { ownCoinsLine } from "./readCoins.mjs";
import { trendCheckLine } from "./trendCheck.mjs";
import { vsRandom, MIN_SEPARATE_BETS } from "./separateBets.mjs";

export const TABLE_TITLE = "Every strategy, one row";
export const TABLE_NOTE = "Paper trades since each one started, $100 risked per trade, after fees and funding. Losers stay up.";

export const COLUMNS = Object.freeze([
  Object.freeze({ key: "winPct", label: "Win rate", tip: "Share of trades that made money after costs. Under it: the rate it needed to break even." }),
  Object.freeze({ key: "exp", label: "Expectancy", tip: `What an average trade made, in R (1R = the $${RISK_USD} risked), after fees and funding. Under it: the average win against the average loss.` }),
  Object.freeze({ key: "all", label: "Net", tip: "All its closed trades added up, $100 risked on each, after fees and funding." }),
  Object.freeze({ key: "book", label: "After slippage", tip: "Net again, with what crossing Orderly’s real order book would have cost on both legs. Only trades opened since the books began being kept. Under it: the same trades as booked." }),
  Object.freeze({ key: "dd", label: "Drawdown", tip: "The deepest its running total fell from its own high." }),
  Object.freeze({ key: "closed", label: "Trades", tip: "Closed paper trades since it started." }),
  Object.freeze({ key: "random", label: "Vs random", tip: `Share of random tries its signals beat. Each try moves all of them to another time together: same coins, same sides. 50% is a coin toss. Under it: separate bets. A day counts as one, however many coins it signalled. Under ${MIN_SEPARATE_BETS} is too few to say.` }),
  Object.freeze({ key: "days", label: "Running" , tip: "How long its paper record has been running." }),
]);

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

const signedR = (v) => { const t = Math.abs(v).toFixed(2); return `${Number(t) === 0 ? "" : v > 0 ? "+" : "−"}${t}R`; };
const RATE = /^(\d+)% won · needed (\d+)%$/;

/**
 * What leads a row: the win rate over the rate it needed, and what an average trade made over the realized reward to risk.
 * Expectancy = net ÷ trades ÷ the $100 risked. Reward to risk = average win ÷ average loss, which the needed rate already
 * holds: needed = loss ÷ (win + loss), so win ÷ loss = (100 − needed) ÷ needed. With no win or no loss there is no average to
 * use, so none is printed. Too few trades = a dash and the row's own words. A lab-api from before `winPct` / `need` were
 * served still reads, from the rounded rates in its line.
 * @param {any} r a served board row
 */
export function heroStats(r) {
  const none = { win: "—", needed: r?.unread ? "unread right now" : r?.rate || "", exp: "—", expTone: "flat", rr: null, winPct: null, expR: null };
  const m = r?.unread ? null : RATE.exec(r?.rate || "");
  if (!m) return none;
  const winPct = num(r.sort?.winPct) ?? Number(m[1]), need = num(r.sort?.need) ?? Number(m[2]);
  const net = num(r.sort?.all), n = num(r.closed), expR = net != null && n > 0 ? net / n / RISK_USD : null;
  const text = expR == null ? "—" : signedR(expR);
  return {
    win: `${m[1]}%`, needed: `needed ${m[2]}%`, winPct, expR, exp: text,
    expTone: text.startsWith("+") ? "pos" : text.startsWith("−") ? "neg" : "flat",
    rr: winPct > 0 && winPct < 100 && need > 0 ? `${((100 - need) / need).toFixed(1)}:1 R:R` : null,
  };
}

/** The card's last line: how many trades, for how long. An unread part is a dash. */
export const footerLine = (closed, days) =>
  `${closed == null ? "— trades" : `${closed} ${closed === 1 ? "trade" : "trades"}`} · running ${days ?? "—"}`;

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
    const vs = vsRandom(nums.get(r.axis));
    const hero = heroStats(r);
    const stopped = r.status === "stopped", live = !stopped && r.live === true;
    return {
      ...r, hero, stopped, live, statusWord: stopped ? "Stopped" : "Running",
      random: vs.value, randomUnder: vs.under, randomLine: vs.short,
      footer: footerLine(r.closed, r.days),
      sort: { ...(r.sort || {}), random: vs.pct, winPct: hero.winPct, exp: hero.expR },
      notes: [
        ownCoinsLine(r.axis),
        ownExitLine(r.axis),
        vs.line,
        sc?.trendGate ? trendCheckLine(sc.trendGate, r.axis) : null,
      ].filter(Boolean),
    };
  });
}

/** Sort by a column, or by name. Stopped runs sort last; rows with no number go last within their group. */
export function sortRows(rows, key = "all", dir = "desc") {
  const s = dir === "asc" ? 1 : -1;
  const base = key !== "name"
    ? sortBoard(rows, key, dir)
    : [...rows].sort((a, b) => s * String(a.name).localeCompare(String(b.name)));
  return base.sort((a, b) => Number(!!a.stopped) - Number(!!b.stopped));
}

/** Closed trades a strategy needs before it is ranked at all: PAPER_MIN_TRADES (readPipeline.mjs, kept out of this page's first load; test-pinned). */
export const RANK_MIN_TRADES = 30;
/** The order the table opens on; every other key is a column. */
export const RANK_KEY = "rank";
export const RANK_LABEL = "Ranking";
/** Against random: better than a coin toss, not known, or worse than one. */
const vsToss = (r) => { const p = num(r.sort?.random); return p == null ? 1 : p < 50 ? 2 : 0; };

/**
 * The table in groups (borst 2027-01-01), so a three-trade winner never tops the page. 30+ closed trades = ranked; fewer = "Too early
 * to rank", whatever its numbers; a record that didn't load is in neither. The ranking: most net first, but a record that beat random
 * tries less than half the time goes under the rest, however much it made. Too early = most trades first. A column sort orders
 * inside each group and never mixes them. No score is made up: every number used is on the row.
 * @param {any[]} rows from readRows / filterRows
 * @returns {{ id: string, title: string, line: string, empty: string | null, rows: any[] }[]}
 */
export function rankGroups(rows, key = RANK_KEY, dir = "desc") {
  const ranking = key === RANK_KEY, known = (r) => !r.unread && num(r.closed) != null;
  const ready = rows.filter((r) => known(r) && r.closed >= RANK_MIN_TRADES), early = rows.filter((r) => known(r) && r.closed < RANK_MIN_TRADES), lost = rows.filter((r) => !known(r));
  const order = (list, own) => sortRows(list, ranking ? own : key, ranking ? "desc" : dir);
  const top = order(ready, "all");
  if (ranking) top.sort((a, b) => Number(!!a.stopped) - Number(!!b.stopped) || vsToss(a) - vsToss(b));
  return [
    { id: "ranked", title: "Ranked", line: `${RANK_MIN_TRADES} or more closed trades.${ranking ? " Most net first; any that beat random less than half the time come last." : ""}`,
      empty: top.length ? null : `None here has ${RANK_MIN_TRADES} closed trades yet.`, rows: top },
    { id: "early", title: "Too early to rank", line: `Under ${RANK_MIN_TRADES} closed trades. A short lucky run can still carry these numbers.`, empty: null, rows: order(early, "closed") },
    { id: "unread", title: "Couldn’t read", line: "These records didn’t load just now, so they aren’t placed.", empty: null, rows: order(lost, "all") },
  ].filter((g) => g.rows.length || g.empty);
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
