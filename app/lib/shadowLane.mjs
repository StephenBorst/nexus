// The "In shadow" lane on /proof and the autopsy page under each read (borst 2026-12-10, A4; rules signed in
// docs/research/autopsy-rules.md §4–§5). Pure: it shapes what the worker serves (the scoreboard's `shadow` block,
// GET /autopsy/:read) into finished strings, so the pages only lay them out.
//
// The words rule: every string here is plain English. No ids, no snake_case, no "undefined" / "NaN" / "null", no
// verdict words. A store that can't be read SAYS so; an empty list says why it is empty. Never a silent empty box.
import { SHADOW_LINE, AUTOPSY_NOTE, AUTOPSY_RULES } from "./autopsy.mjs";

import { vsRandom } from "./separateBets.mjs";

export { SHADOW_LINE };

export const LANE_TITLE = "In shadow";
export const LANE_INTRO = "Patterns found by looking back at a strategy’s early paper trades. Each one is counted forward from the day after it was found, beside the trades it leaves out, until 60 kept events or 120 days.";
export const LANE_EMPTY = "Nothing in shadow right now.";
export const LANE_UNREAD = "The shadow list couldn’t be read right now. Nothing is shown rather than a guess.";
export const LANE_LOADING = "Reading the shadow list…";
export const RULES_URL = "https://github.com/StephenBorst/nexus/blob/main/docs/research/autopsy-rules.md";

const DAY_FMT = { month: "short", day: "numeric", timeZone: "UTC" };
const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };
/** "Dec 13", or null for anything that isn't a date. */
export function dayText(v) { const t = ms(v); return t == null ? null : new Date(t).toLocaleDateString("en-US", DAY_FMT); }
const num = (x) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const fmtR = (r) => (r == null ? null : `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(2)}R`);
const fmtBps = (b) => (b == null ? null : `${b > 0 ? "+" : b < 0 ? "−" : ""}${Math.abs(Math.round(b))} bps`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A string the server sent, kept only if it is real text (never "undefined" / "null" / an id). */
const text = (s) => (typeof s === "string" && s.trim() && !/\b(undefined|null|NaN)\b/.test(s) && !/[a-z0-9]_[a-z0-9]/i.test(s) ? s.trim() : null);

/** The reads with a recorded autopsy (early trades, written once). Closed list: no new one is written (2026-12-23). */
export const AUTOPSY_READS = Object.freeze(["funding_basis_split", "level_reclaim", "oi_div_reversal_4h", "confluence_follow", "bb_rsi_momentum"]);

/** The autopsy page's path for a read (its id stays in the URL; the page prints the public name). */
export const autopsyHref = (axis) => `/proof/paper/${encodeURIComponent(String(axis || ""))}/autopsy`;

const STATUS_WORD = { waiting: "Starts soon", counting: "Counting", closing: "Closing", closed: "Final" };

/** One group's numbers as finished cells: events, average R, separate bets, and how it did against random (/proof's own words). */
export function groupCells(g) {
  const events = num(g?.events), settled = num(g?.settled), pending = num(g?.pending) ?? 0;
  if (events == null) return { events: "unread", avgR: "—", bets: "—", beat: "—", note: null };
  const avg = settled ? fmtR(num(g.avgR)) : null;
  const vs = vsRandom(settled ? g : null);
  return {
    events: String(events),
    avgR: avg ?? "—",
    bets: settled && num(g.bets?.days) != null ? String(g.bets.days) : "—",
    beat: vs.value,
    note: pending ? `${plural(pending, "event")} still open` : null,
  };
}

/** A group's heading word, e.g. "Side · longs" → "Longs" (the check's title rides on the row). */
function groupWord(label, fallback) {
  const t = text(label);
  if (!t) return fallback;
  const part = t.includes(" · ") ? t.split(" · ").slice(1).join(" · ") : t;
  return part.charAt(0).toUpperCase() + part.slice(1);
}

/**
 * One candidate as a lane row. Pure; every field a finished string or null.
 * @param {object} c one entry of the scoreboard's shadow.candidates
 */
export function laneRow(c) {
  const name = text(c?.name) || "A shadow pattern";
  const parent = text(c?.parentName);
  const base = {
    key: String(c?.id ?? name),
    name,
    from: parent ? `Found in the autopsy of ${parent}` : "Found in a read’s autopsy",
    autopsyHref: c?.parent ? autopsyHref(c.parent) : null,
  };
  if (c?.error === "final_unread") return { ...base, state: "unread", status: "Unread", message: "Its final count couldn’t be read right now. It is never recounted over a record that may exist." };
  if (c?.error === "parent_not_on_scoreboard") return { ...base, state: "unread", status: "Unread", message: "Its read isn’t on the board right now, so nothing is counted this build." };
  if (c?.error) return { ...base, state: "unread", status: "Unread", message: "This entry couldn’t be read." };
  const start = dayText(c?.startsAt);
  const check = text(c?.keptLabel)?.split(" · ")[0] || null;
  return {
    ...base,
    state: c?.status === "waiting" ? "waiting" : "ok",
    status: STATUS_WORD[c?.status] || "Counting",
    started: start ? (c?.status === "waiting" ? `Counts from ${start}` : `Counted from ${start}`) : null,
    statusLine: text(c?.statusLine),
    check,
    kept: { title: groupWord(c?.keptLabel, "Kept"), sub: "what the pattern keeps", ...groupCells(c?.kept) },
    removed: { title: groupWord(c?.removedLabel, "Left out"), sub: "what it leaves out", ...groupCells(c?.removed) },
    unreadLine: text(c?.unreadLine),
    contract: text(c?.contract),
    line: SHADOW_LINE,
  };
}

/**
 * The lane from the scoreboard /proof already loads.
 * @param {object|null} sc the /intel/axis-backtest reply (null = still loading; `failed` = the request failed)
 */
export function shadowLane(sc) {
  const head = { title: LANE_TITLE, intro: LANE_INTRO, line: SHADOW_LINE, rulesUrl: RULES_URL };
  if (sc == null) return { ...head, state: "loading", message: LANE_LOADING, rows: [] };
  const block = sc?.shadow;
  if (sc?.failed || !block || block.error || !Array.isArray(block.candidates)) return { ...head, state: "unread", message: LANE_UNREAD, rows: [] };
  if (!block.candidates.length) return { ...head, state: "empty", message: LANE_EMPTY, rows: [] };
  const rows = block.candidates.map(laneRow);
  return { ...head, state: "ok", message: null, rows, count: rows.length,
    contextLine: block.btcContext === "unread" ? "BTC’s context couldn’t be read this build, so new events can’t be sorted into a group yet." : null };
}

// ── The autopsy page ─────────────────────────────────────────────────────────────────────────────

const VERDICT_WORD = { PASS: "passed", FAIL: "failed" };

/**
 * GET /autopsy/:read as page sections. Pure.
 * @param {{ status: number|null, body: object|null }|null} reply null = still loading; status null = the request failed
 */
export function autopsyView(reply) {
  const rules = { rulesUrl: RULES_URL, note: AUTOPSY_NOTE };
  if (reply == null) return { ...rules, state: "loading", message: "Reading the autopsy…" };
  const { status, body } = reply;
  if (status === 404 && body?.error === "no_autopsy") return { ...rules, state: "missing", message: "No autopsy was written for this one. New ones stopped on Dec 23, 2026; the recorded ones stay up." };
  if (status === 400) return { ...rules, state: "missing", message: "That isn’t a read’s name." };
  const a = body?.autopsy;
  if (status !== 200 || !a || typeof a !== "object") return { ...rules, state: "unread", message: "The autopsy couldn’t be read right now. Nothing is shown rather than a guess." };

  const name = text(a.name) || "This read";
  const trades = num(a.trades);
  const recorded = dayText(a.recordedAt);
  const verdict = VERDICT_WORD[a.verdict] || null;
  const checks = (Array.isArray(a.splits) ? a.splits : []).map((s, i) => {
    const groups = (Array.isArray(s?.groups) ? s.groups : []).map((g, j) => ({
      key: `${i}-${j}`,
      label: groupWord(g?.label, j === 0 ? "First group" : "Second group"),
      trades: num(g?.trades) != null ? plural(g.trades, "trade") : "unread",
      avg: fmtBps(num(g?.avgNetBps)) ?? "—",
    }));
    const unread = num(s?.unread);
    const share = num(s?.shuffleSharePct);
    return {
      key: String(i),
      title: text(s?.title) || `Check ${i + 1}`,
      groups,
      unreadLine: unread ? `${plural(unread, "trade")} unread for this check.` : null,
      shuffleLine: share != null ? `A gap this wide showed up in ${share}% of ${AUTOPSY_RULES.shuffles.toLocaleString("en-US")} random reshuffles of the same results.` : "Too few trades on one side to reshuffle.",
      moved: !!s?.qualifies,
    };
  });
  const candidates = (Array.isArray(a.candidates) ? a.candidates : []).map((c, i) => ({
    key: String(c?.id ?? i),
    name: text(c?.name) || "A shadow pattern",
    started: dayText(c?.startsAt) ? `Counted from ${dayText(c.startsAt)}` : null,
  }));
  return {
    ...rules,
    state: "ok",
    name,
    title: text(a.title) || `${name}: its autopsy`,
    kicker: [verdict && trades != null ? `${plural(trades, "paper trade")} · ${verdict}` : null, recorded ? `recorded ${recorded}` : null].filter(Boolean).join(" · ") || null,
    exits: text(a.exits?.text),
    money: text(a.money?.text),
    path: text(a.path?.text),
    checks,
    looksLine: text(a.looksLine),
    candidates,
    candidatesLine: text(a.candidatesLine) || (candidates.length ? null : "No check met the bar for a shadow test."),
    line: SHADOW_LINE,
    sha: typeof a.sha256 === "string" && /^[0-9a-f]{64}$/.test(a.sha256) ? `${a.sha256.slice(0, 8)}…${a.sha256.slice(-6)}` : null,
  };
}

/** Every string a lane or a page shows (the words test reads this). */
export function laneStrings(lane) {
  const out = [lane.title, lane.intro, lane.line, lane.message, lane.contextLine];
  for (const r of lane.rows || []) {
    out.push(r.name, r.from, r.status, r.message, r.started, r.statusLine, r.check, r.unreadLine, r.contract, r.line);
    for (const g of [r.kept, r.removed]) if (g) out.push(g.title, g.sub, g.events, g.avgR, g.bets, g.beat, g.note);
  }
  return out.filter((s) => s != null);
}
export function autopsyStrings(v) {
  const out = [v.message, v.note, v.name, v.title, v.kicker, v.exits, v.money, v.path, v.looksLine, v.candidatesLine, v.line];
  for (const c of v.checks || []) { out.push(c.title, c.unreadLine, c.shuffleLine); for (const g of c.groups) out.push(g.label, g.trades, g.avg); }
  for (const c of v.candidates || []) out.push(c.name, c.started);
  return out.filter((s) => s != null);
}
