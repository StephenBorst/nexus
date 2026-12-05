// ── The Lab's pipeline bar + the Wire's paper peeks (borst 2026-11-29, "make the Lab Wire the home") ────────────────
// Pure, tested (wirePipeline.test.mjs). Built from what the Wire already reads (the scoreboard and every registered
// read's paper run) plus each clearable read's recorded paper verdict, through the SAME rules /proof uses:
//   - the status line = statusCounts(boardGroups(axes, reads, archived, { judgments, locks })) → readTable statusLine,
//     so the Lab's "0 cleared · 2 leads · 15 still testing" can never differ from /proof's;
//   - a verdict counts only as usePaperJudgments reads it (`slimJudgment`, ONE copy, the hook imports it);
//   - a peek = a read whose paper run holds an open trade right now: its count of 30, the open trade, and the last
//     closed trade with its own R (one trade's R, never a sum or an average: the paper-run rule).
// Display only: nothing here grades, and no stage moves.

import { PAPER_RUN_LABEL, paperExitsText, ofTarget } from "./paperRun.mjs";
import { boardGroups, splitLabel, archivedAxes } from "./signalCard.mjs";
import { statusCounts } from "./proofLayout.mjs";
import { statusLine } from "./readTable.mjs";
import { HOUSE_PAPER_IDS } from "./housePaper.mjs";

/** A /signals/paper-judge/:axis reply as the CLEARED badge reads it (usePaperJudgments' shape). One copy. */
export function slimJudgment(j) {
  if (!j || typeof j !== "object") return null;
  const rc = j.randomCheck || null;
  // Takes a raw judgment (randomCheck nested) or an already-slim one (/signals/paper-verdicts: random at the top).
  return { recorded: j.recorded === true, verdict: j.verdict, random: rc?.verdict ?? j.random, randomPct: rc?.pctBeaten ?? j.randomPct ?? null,
    randomUsable: rc?.usable ?? j.randomUsable ?? null, target: j.target, judgedAt: j.judgedAt ?? null, meanNetBps: j.meanNetBps ?? null };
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
      exits: run.exits && typeof run.exits === "object" ? { target: run.exits.target ?? 0, stop: run.exits.stop ?? 0, time: run.exits.time ?? 0, other: run.exits.other ?? 0 } : null,
      open: { coin: o.coin, side: o.side, openedAt: o.openedAt || null },
      last: last ? { coin: last.coin, side: last.side, exit: EXIT_WORD[last.reason] || String(last.reason || last.outcome || "").toLowerCase(), r: typeof last.r === "number" ? last.r : null, closedAt: last.closedAt } : null,
    });
  }
  return out.sort((a, b) => (Date.parse(b.open.openedAt) || 0) - (Date.parse(a.open.openedAt) || 0));
}

/**
 * "Paper run (separate, judged at 30): 17 of 30 · 6 target · 11 stop · open BTC long · last BTC short, stop −1.10R".
 * The run names itself, as on /proof (borst 2026-12-04); how its trades ended in counts; one trade's R, never a sum.
 */
export function peekLine(p) {
  const parts = [];
  if (p.count != null) {
    const ex = paperExitsText(p.exits);
    parts.push(`${PAPER_RUN_LABEL}: ${ofTarget(p.count, p.target)}${ex ? ` · ${ex}` : ""}`);
  }
  parts.push(`open ${p.open.coin} ${sideWord(p.open.side)}`);
  if (p.last) parts.push(`last ${p.last.coin} ${sideWord(p.last.side)}, ${p.last.exit}${signedR(p.last.r) ? ` ${signedR(p.last.r)}` : ""}`);
  return parts.join(" · ");
}

/** Said once under the peeks: what a paper run is, and that it isn't a grade yet. */
export const PEEKS_LINE = "Each read trades its own paper wallet. Judged once, at 30 closed trades; until then a count, not a grade.";
/** Said once on the Lab bar. */
export const BAR_LINE = "Where the registered reads stand. Only CLEARED is a claim.";

// ── Paper on one coin (borst 2026-11-29, "move it up"): the token page's strip + card, and the drawer. ─────────────────
// Served as `coins` on the Wire (built from the same paper-run reads as `runs`): per coin, every read that holds a paper
// trade on it now OR closed one on it in the last 24h, with ITS LAST TRADE ON THIS COIN (never the read's last trade
// elsewhere). One trade's R, never a sum. Display only.
export const RECENT_CLOSE_MS = 24 * 3600_000;
const bareCoin = (c) => String(c || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "").replace(/^\$/, "");
const exitWord = (t) => EXIT_WORD[t?.reason] || String(t?.reason || t?.outcome || "").toLowerCase();

/**
 * @param {any} sc the scorecard (names)
 * @param {Record<string, any>} paperRuns GET /signals/paper-run/:axis replies by axis
 * @param {number} now the build time
 * @returns {Record<string, any[]>} COIN → entries, open ones first (newest open first), then recent closes (newest first)
 */
export function coinRuns(sc, paperRuns, now) {
  const labels = new Map((Array.isArray(sc?.axes) ? sc.axes : []).map((a) => [a?.name, a?.label]));
  const by = {};
  for (const [axis, run] of Object.entries(paperRuns || {})) {
    if (!run || run.ok === false || run.unread) continue;
    const closed = (Array.isArray(run.trades) ? run.trades : []).filter((t) => t && t.closedAt && t.coin);
    const coins = new Set(closed.map((t) => bareCoin(t.coin)));
    if (run.open?.coin) coins.add(bareCoin(run.open.coin));
    for (const c of coins) {
      const here = closed.filter((t) => bareCoin(t.coin) === c);
      const last = here.length ? here[here.length - 1] : null;
      const open = run.open && bareCoin(run.open.coin) === c ? run.open : null;
      const closedRecently = !!last && now - Date.parse(last.closedAt) <= RECENT_CLOSE_MS;
      if (!open && !closedRecently) continue;
      (by[c] ||= []).push({
        axis, name: splitLabel(labels.get(axis) || axis).main || axis, house: !!run.house,
        count: Number.isFinite(Number(run.count)) ? Number(run.count) : null, target: Number(run.target) || 30,
      exits: run.exits && typeof run.exits === "object" ? { target: run.exits.target ?? 0, stop: run.exits.stop ?? 0, time: run.exits.time ?? 0, other: run.exits.other ?? 0 } : null,
        open: open ? { side: open.side, openedAt: open.openedAt || null } : null,
        lastHere: last ? { side: last.side, exit: exitWord(last), r: typeof last.r === "number" ? last.r : null, closedAt: last.closedAt } : null,
        closedRecently,
      });
    }
  }
  for (const list of Object.values(by)) {
    list.sort((a, b) => (!!b.open - !!a.open)
      || (a.open ? (Date.parse(b.open.openedAt) || 0) - (Date.parse(a.open.openedAt) || 0)
        : (Date.parse(b.lastHere?.closedAt) || 0) - (Date.parse(a.lastHere?.closedAt) || 0)));
  }
  return by;
}

const ago = (iso, now) => {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return m < 60 ? `${m}m ago` : m < 48 * 60 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
const reads = (n) => `${n} ${n === 1 ? "read" : "reads"}`;

/**
 * Everything the strip and the card say about one coin, from one Wire reply.
 * @returns {{ state: "unread"|"none"|"here", coin: string, entries: any[], open: number, closed: number }}
 */
export function coinView(wire, coin) {
  const c = bareCoin(coin);
  if (!wire || typeof wire.coins !== "object" || wire.coins === null) return { state: "unread", coin: c, entries: [], open: 0, closed: 0 };
  const entries = Array.isArray(wire.coins[c]) ? wire.coins[c] : [];
  const open = entries.filter((e) => e.open).length;
  const closed = entries.filter((e) => !e.open && e.closedRecently).length;
  return { state: entries.length ? "here" : "none", coin: c, entries, open, closed };
}

/** The one-line strip under the price header. null = nothing on this coin (no strip). */
export function coinStripLine(v) {
  if (!v || v.state !== "here") return null;
  const parts = [];
  if (v.open) parts.push(`${reads(v.open)} trading ${v.coin} now`);
  if (v.closed) parts.push(v.open ? `${v.closed} more closed one here in the last 24h` : `${reads(v.closed)} closed a trade on ${v.coin} in the last 24h`);
  return `PAPER · ${parts.join(" · ")}`;
}

/** The card's headline. The quiet line is "No active read on ARB." and nothing more (borst 2026-11-29). */
export function coinHeadline(v) {
  if (!v || v.state === "unread") return "Paper runs unread right now.";
  if (v.state !== "here") return `No active read on ${v.coin}.`;
  const parts = [];
  if (v.open) parts.push(`${reads(v.open)} ${v.open === 1 ? "holds" : "hold"} a paper trade on ${v.coin} right now.`);
  if (v.closed) parts.push(`${reads(v.closed)} closed one here in the last 24h.`);
  return parts.join(" ");
}

/** One entry: "17 of 30 · open long · last here: short, target +1.69R, 3d ago". This coin's trades only. */
export function coinEntryLine(e, now = Date.now()) {
  const parts = [];
  if (e.count != null) parts.push(`${e.count} of ${e.target}`);
  if (e.open) parts.push(`open ${sideWord(e.open.side)}`);
  if (e.lastHere) {
    const r = signedR(e.lastHere.r);
    parts.push(`${e.open ? "last here: " : "closed "}${sideWord(e.lastHere.side)}, ${e.lastHere.exit}${r ? ` ${r}` : ""}, ${ago(e.lastHere.closedAt, now)}`);
  }
  return parts.join(" · ");
}

// ── Paper history on one coin (borst 2026-11-30, the coin panel's expander) ─────────────────────────────────────────
// Served as `coinHistory` on the Wire (v4), from the same paper-run reads: per coin, every CLOSED paper trade any read
// made on it (each run's retained rows), newest first, capped at COIN_HISTORY_MAX, with the total and how many reads.
// Each row is one trade with ITS OWN R: never a sum, an average or a win rate (a run is judged once, at 30 trades).
export const COIN_HISTORY_MAX = 12;
export const HISTORY_LINE = "One row per closed paper trade, each with its own R. Never summed: each read is judged once, at 30 trades.";

/** @returns {Record<string, { total: number, reads: number, trades: any[] }>} */
export function coinHistory(sc, paperRuns) {
  const labels = new Map((Array.isArray(sc?.axes) ? sc.axes : []).map((a) => [a?.name, a?.label]));
  const all = {};
  for (const [axis, run] of Object.entries(paperRuns || {})) {
    if (!run || run.ok === false || run.unread) continue;
    const name = splitLabel(labels.get(axis) || axis).main || axis;
    for (const t of Array.isArray(run.trades) ? run.trades : []) {
      if (!t || !t.closedAt || !t.coin || !Number.isFinite(Date.parse(t.closedAt))) continue;
      (all[bareCoin(t.coin)] ||= []).push({ axis, name, side: t.side, exit: exitWord(t), r: typeof t.r === "number" ? t.r : null, closedAt: t.closedAt });
    }
  }
  const out = {};
  for (const [c, list] of Object.entries(all)) {
    list.sort((a, b) => Date.parse(b.closedAt) - Date.parse(a.closedAt));
    out[c] = { total: list.length, reads: new Set(list.map((x) => x.axis)).size, trades: list.slice(0, COIN_HISTORY_MAX) };
  }
  return out;
}

/** The expander's head: "Paper history on ARB · 14 closed trades across 5 reads". null = nothing (no expander). */
export function coinHistoryTitle(wire, coin) {
  const c = bareCoin(coin);
  const h = wire && typeof wire.coinHistory === "object" && wire.coinHistory ? wire.coinHistory[c] : null;
  if (!h || !h.total) return null;
  return `Paper history on ${c} · ${h.total} closed ${h.total === 1 ? "trade" : "trades"} across ${h.reads} ${h.reads === 1 ? "read" : "reads"}`;
}

/** One history row: "short · stop −1.10R · Nov 28". */
export function historyRowLine(t) {
  const r = signedR(t.r);
  const day = new Date(t.closedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return [sideWord(t.side), `${t.exit}${r ? ` ${r}` : ""}`, day].filter(Boolean).join(" · ");
}

/** The Lab's "Paper open:" chips: coins with an open paper trade, most reads first. Counts only. */
export function openCoinChips(runs) {
  const m = new Map();
  for (const p of Array.isArray(runs) ? runs : []) {
    if (!p?.open?.coin) continue;
    const c = bareCoin(p.open.coin);
    const t = Date.parse(p.open.openedAt) || 0;
    const cur = m.get(c) || { coin: c, n: 0, newest: 0 };
    cur.n += 1; cur.newest = Math.max(cur.newest, t);
    m.set(c, cur);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || b.newest - a.newest).map(({ coin, n }) => ({ coin, n }));
}

// ── The Wire's quiet state (borst 2026-11-29: "always show the last 3 paper events under 'Nothing new since your last
// look' so it never looks empty"). Served as `paperRecent` on the Wire: the newest paper opens and closes across every
// registered read's run, whatever their age. One trade's R each, never a sum. ─────────────────────────────────────────
export const PAPER_RECENT_N = 3;

export function lastPaperEvents(sc, paperRuns, n = PAPER_RECENT_N) {
  const labels = new Map((Array.isArray(sc?.axes) ? sc.axes : []).map((a) => [a?.name, a?.label]));
  const out = [];
  for (const [axis, run] of Object.entries(paperRuns || {})) {
    if (!run || run.ok === false || run.unread) continue;
    const name = splitLabel(labels.get(axis) || axis).main || axis;
    if (run.open?.coin && run.open.openedAt) out.push({ axis, name, kind: "open", coin: bareCoin(run.open.coin), side: run.open.side, t: run.open.openedAt });
    for (const tr of Array.isArray(run.trades) ? run.trades : []) {
      if (tr?.closedAt && tr.coin) out.push({ axis, name, kind: "close", coin: bareCoin(tr.coin), side: tr.side, exit: exitWord(tr), r: typeof tr.r === "number" ? tr.r : null, t: tr.closedAt });
    }
  }
  return out.sort((a, b) => (Date.parse(b.t) || 0) - (Date.parse(a.t) || 0)).slice(0, n);
}

/** "opened ARB long" / "closed AVAX short, target +1.69R". */
export function paperEventLine(e) {
  if (e.kind === "open") return `opened ${e.coin} ${sideWord(e.side)}`;
  const r = signedR(e.r);
  return `closed ${e.coin} ${sideWord(e.side)}, ${e.exit}${r ? ` ${r}` : ""}`;
}
