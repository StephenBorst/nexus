// ── The Hero Table + the Inspector payload (borst 2026-12-06, "Lab Redundancy & Synthesis Pass") ──────────────────────
// lab-api writes every cell; the page draws them. Pure, tested (heroTable.test.mjs); served as `hero` + `inspect` on
// GET /intel/table (workers/nexus-lab-api/routes-table.mjs, v2). Nothing here grades, moves a stage or changes a number:
// it puts the table's existing inputs, the served stage words and each read's own paper run into plain sentences.
//
// One row = one READ on one COIN while that read holds a paper trade there (or closed one there in the last 24h), then
// one row per quiet coin. Stage belongs to the read (STAGE_NAME / stageWordOf, the board's one word set; CLEARED only
// through isCleared), never a letter grade; a quiet coin has no stage ("—").
// The Paper cell keeps the paper-run rule (paperRun.mjs): an OPEN trade has no R until it closes, so it says "Open" and,
// beside it, the last CLOSED trade's own R on that coin; never a sum or an average (each run is judged once, at 30).
// The Read cell states facts in the Intel tape's own words (funding "stretched long", open bets vs traded past its
// line), never "crowded", a direction to take, or a verdict (HERO_BANNED, test-pinned).
// Order (actionability, decided here, never in the browser): open paper trades first (furthest stage first in the
// board's own order, then newest open), then closes in the last 24h (newest first), then quiet coins by open interest.
import { STAGE_NAME, stageWordOf } from "./readPipeline.mjs";
import { AXIS_BLURB, boardGroupOf, boardReadOrder, isCleared, splitLabel } from "./signalCard.mjs";
import { coinRuns, coinEntryLine, RECENT_CLOSE_MS } from "./wirePipeline.mjs";
import { fundingCell, oiVolCell, gapCell, smartCell, forecastCell, newsCell, usdShort, fundingWord } from "./marketTable.mjs";
import { R_CONTRACT } from "./rContract.mjs";
import { excursionLine } from "./excursion.mjs";

export const HERO_COLUMNS = Object.freeze(["Asset / Engine", "Read", "Stage", "Paper", "Action"]);
export const HERO_FIRST = 15;          // rows drawn before "Show all N"
// By coin (borst 2026-12-13, "group by coin by default"): ONE row per market, its reads open underneath on a tap.
export const HERO_GROUP_COLUMNS = Object.freeze(["Asset", "Open reads", "Highest stage", "Paper", "Action"]);
export const HERO_FIRST_GROUPS = 12;   // coins drawn before "Show all N"
export const INSPECT_FILLS_MAX = 12;   // the drawer's Recent fills
export const HERO_NOTE = "Each row is facts in plain words. Stage is the read's public stage. An open paper trade has no R until it closes.";
/** Words a Read or Paper cell may never carry (an ungraded cue, advice, or a claim). */
export const HERO_BANNED = Object.freeze([/crowded/i, /\bedge\b/i, /proven/i, /\bbuy\b/i, /\bsell\b/i, /\bshould\b/i, /guarantee/i, /\+EV\b/i, /arbitrage/i, /\bfree\b/i]);
export const CONTRACT_LINE = `Graded exit: stop ${R_CONTRACT.atrMult}× the 4h ATR, target ${R_CONTRACT.rMultiple}R, time stop ${R_CONTRACT.maxHoldH}h. Frozen by fingerprint: a changed rule is a new read.`;

const bare = (c) => String(c || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "").replace(/^\$/, "");
const side = (s) => String(s || "").toLowerCase();
export const signedR = (r) => (typeof r === "number" && Number.isFinite(r) ? `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}R` : null);
export const EXIT_WORD = Object.freeze({ TP: "target", SL: "stop", TIMEOUT: "time stop", TIME: "time stop", TRAIL: "trail", BE: "breakeven" });
const exitWord = (t) => EXIT_WORD[t?.reason] || String(t?.reason || t?.outcome || "").toLowerCase();
// How a closed paper trade ended, in plain words; null when no exit reason exists (never a guess).
const EXIT_PLAIN = Object.freeze({ target: "target hit", stop: "stop hit", "time stop": "time stop", trail: "trailed out", breakeven: "breakeven" });
export const exitPlain = (w) => (w ? EXIT_PLAIN[w] || String(w) : null);
const ms = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? t : null; };

/** "40m" / "3h" / "2d": how long ago, short. */
export function shortAgo(iso, now) {
  const t = ms(iso);
  if (t == null) return null;
  const m = Math.max(0, Math.round((now - t) / 60_000));
  return m < 60 ? `${m}m` : m < 48 * 60 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
}

/** The coin's inputs past a stated line, in the Intel tape's words. [] = nothing past a line. */
export function coinFlags(row) {
  if (!row) return [];
  const out = [];
  const fw = fundingWord(row);
  // Non-breaking spaces around the "·" (borst 2026-12-07): on a phone card this flag wraps and the "·"
  // lands alone at the start of the second line. Glued, it wraps as one unit (short enough to fit).
  if (fw) out.push(`Funding ${fw}\u00A0·\u00A0${fundingCell(row)}/8h`);
  if (row.oiVolPast) out.push(`Open bets ${oiVolCell(row)} traded`);
  return out;
}

/** The read's stage word as the board says it, else "unread" (board unread) or null (not on the board). */
function stageFor(axis, regBy, { judgments, locks, boardRead }) {
  if (!boardRead) return "unread";
  const reg = regBy.get(axis);
  if (!reg) return null;
  return stageWordOf(reg, isCleared(reg, judgments?.[axis], locks)) || STAGE_NAME[reg.stage] || null;
}

// A read's board group (signalCard boardGroupOf): "cleared" / "lead" / "testing", null with no board or no registration.
function groupFor(axis, regBy, { judgments, locks, boardRead }) {
  if (!boardRead) return null;
  return boardGroupOf(regBy.get(axis), judgments?.[axis], locks);
}

// The Runs pills (borst 2026-12-11, "abstract the 43-market scroll"): which rows each view holds, as row INDEXES into
// hero.rows in the served order, so the page picks a view without sorting or filtering anything.
//   Active = a read holds a paper trade on the coin, or closed one there in the last 24h.
//   Leads  = those rows whose read is at Lead or past it on the board (Cleared counts), the board's own group.
//   All N  = every row.
export const HERO_VIEW_EMPTY = Object.freeze({
  active: "No paper trade open, or closed in the last 24h, on any market right now.",
  leads: "No read at Lead or past it holds or just closed a paper trade right now.",
  leadsUnread: "Stages unread right now, so no read can be called a Lead.",
  all: "No markets read right now.",
  runsUnread: "Paper runs unread right now, so no market can be called active.",
});
const SIDE_ORDER = ["long", "short"];
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);

/**
 * One coin's reads folded into ONE row (borst 2026-12-13): the factual split of open sides ("3 long · 1 short", never a
 * consensus), the furthest stage any of its reads has reached (the board's own order), and the latest close's OWN R (never
 * a sum). `members` = [{ i, r }]: the tagged rows of this coin in served order and their indexes into hero.rows.
 */
export function groupOf(coin, members, flags = []) {
  const rows = members.map((m) => m.r);
  const open = rows.filter((r) => r._open);
  const closedOnly = rows.filter((r) => r.axis && !r._open);
  const first = rows[0];
  const n = rows.length;
  const quiet = !first.axis;
  const best = rows.reduce((b, r) => (r._o < b._o ? r : b), first);
  const latest = rows.reduce((b, r) => (r._lastAt != null && (b == null || r._lastAt > b._lastAt) ? r : b), null);
  let reads;
  if (quiet) reads = first.read;
  else if (n === 1) reads = first._open ? `1 ${first._side} · open${first._age ? ` ${first._age}` : ""}` : first._core;
  else {
    const counts = new Map();
    for (const r of open) counts.set(r._side, (counts.get(r._side) || 0) + 1);
    const names = [...SIDE_ORDER.filter((s) => counts.has(s)), ...[...counts.keys()].filter((s) => !SIDE_ORDER.includes(s))];
    const parts = names.map((s) => `${counts.get(s)} ${s}`);
    if (closedOnly.length) parts.push(open.length ? `${closedOnly.length} closed in 24h` : `None open · ${closedOnly.length} closed in 24h`);
    reads = parts.join(" · ");
  }
  const lastTxt = latest ? `last close here ${latest._lastR ?? "(R unread)"}` : null;
  const paper = quiet ? first.paper
    : open.length ? (lastTxt ? `Open · no R yet · ${lastTxt}` : "Open · no R yet")
      : cap(lastTxt) || first.paper;
  const stage = quiet ? "—" : open.length ? `${best.stage} · ${open.length} open` : best.stage;
  const sub = quiet ? null : n === 1 ? first.engine : `${n} reads`;
  return {
    key: `g:${coin}`, coin, asset: coin, sub, reads, detail: quiet || !flags.length ? null : flags.join(" · "),
    stage, paper, tone: first.tone, n, axis: n === 1 ? first.axis : null,
    cardLine: [stage !== "—" ? stage : null, paper].filter(Boolean).join(" · ") || null,
    idx: members.map((m) => m.i),
  };
}

/** The coins of a row list, in first-appearance order, each folded by groupOf. */
export function groupRows(tagged, idx, flagsOf = () => []) {
  const order = [];
  const by = new Map();
  for (const i of idx) {
    const r = tagged[i];
    if (!by.has(r.coin)) { by.set(r.coin, []); order.push(r.coin); }
    by.get(r.coin).push({ i, r });
  }
  return order.map((coin) => groupOf(coin, by.get(coin), flagsOf(coin)));
}

export function heroViews(tagged, { busyRows, boardRead, runsRead, flagsOf }) {
  const all = tagged.map((_, i) => i);
  const active = all.slice(0, busyRows);
  const leads = active.flatMap((i) => (tagged[i]._g === "lead" || tagged[i]._g === "cleared" ? [i] : []));
  const view = (id, label, idx, empty) => {
    const groups = groupRows(tagged, idx, flagsOf);
    return { id, label, count: idx.length, groupCount: groups.length, idx, groups, empty };
  };
  return [
    view("active", "Active", active, runsRead ? HERO_VIEW_EMPTY.active : HERO_VIEW_EMPTY.runsUnread),
    view("leads", "Leads", leads, !runsRead ? HERO_VIEW_EMPTY.runsUnread : boardRead ? HERO_VIEW_EMPTY.leads : HERO_VIEW_EMPTY.leadsUnread),
    view("all", `All ${all.length}`, all, HERO_VIEW_EMPTY.all),
  ];
}

/**
 * @param {{ table: { rows: any[], others?: any[], unread?: string[] }, sc?: any, paperRuns?: Record<string, any>|null,
 *   judgments?: Record<string, any>, locks?: Record<string, any>, now?: number }} input
 * @returns {{ hero: { columns: string[], rows: any[], first: number, total: number, note: string }, inspect: Record<string, any> }}
 */
export function heroTable({ table, sc = null, paperRuns = null, judgments = {}, locks = {}, now = Date.now() }) {
  const rows = Array.isArray(table?.rows) ? table.rows : [];
  const others = Array.isArray(table?.others) ? table.others : [];
  const byCoin = new Map([...others, ...rows].map((r) => [r.coin, r]));
  const boardRead = Array.isArray(sc?.pipeline?.reads);
  const regBy = new Map((boardRead ? sc.pipeline.reads : []).filter((r) => r && r.axis).map((r) => [r.axis, r]));
  const order = new Map(boardReadOrder(boardRead ? sc.pipeline.reads : [], { judgments, locks }).map((r, i) => [r.axis, i]));
  const labels = new Map((Array.isArray(sc?.axes) ? sc.axes : []).map((a) => [a?.name, a?.label]));
  const nameOf = (axis) => splitLabel(labels.get(axis) || axis).main || axis;
  // Every registered read has a run, so an empty reply means the reads failed, never "nobody is trading".
  const runsRead = !!paperRuns && typeof paperRuns === "object" && Object.keys(paperRuns).length > 0;
  const per = runsRead ? coinRuns(sc || {}, paperRuns, now) : {};

  const active = [], recent = [];
  for (const [coin, entries] of Object.entries(per)) {
    const tRow = byCoin.get(coin) || null;
    const flags = coinFlags(tRow);
    const openHere = entries.filter((e) => e.open).length;
    for (const e of entries) {
      const more = e.open ? openHere - 1 : openHere;
      const lastR = e.lastHere ? signedR(e.lastHere.r) : null;
      const base = {
        key: `${e.axis}:${coin}`, coin, axis: e.axis, asset: coin, engine: e.name || nameOf(e.axis),
        stage: stageFor(e.axis, regBy, { judgments, locks, boardRead }) || "—", action: "Inspect",
        tone: flags.length ? "watch" : "ink",
      };
      if (e.open) {
        const age = shortAgo(e.open.openedAt, now);
        active.push({
          ...base,
          read: [`Paper ${side(e.open.side)} open${age ? ` ${age}` : ""}`, more > 0 ? `${more} more ${more === 1 ? "read" : "reads"} open here` : null, ...flags].filter(Boolean).join(" · "),
          paper: lastR ? `Open · no R yet · last close here ${lastR}` : "Open · no R yet",
          paperShort: lastR ? `no R yet · last close here ${lastR}` : "no R yet",
          _g: groupFor(e.axis, regBy, { judgments, locks, boardRead }),
          _o: order.has(e.axis) ? order.get(e.axis) : 999, _t: ms(e.open.openedAt) ?? 0,
          _open: true, _side: side(e.open.side), _age: age, _core: `Paper ${side(e.open.side)} open${age ? ` ${age}` : ""}`,
          _lastAt: e.lastHere ? ms(e.lastHere.closedAt) : null, _lastR: lastR,
        });
      } else if (e.lastHere) {
        const ago = shortAgo(e.lastHere.closedAt, now);
        const how = exitPlain(e.lastHere.exit);
        const result = [lastR, how].filter(Boolean).join(" · ");
        recent.push({
          ...base,
          read: [`Paper ${side(e.lastHere.side)} closed${ago ? ` ${ago} ago` : ""}`, openHere ? `${openHere} ${openHere === 1 ? "read" : "reads"} open here` : null, ...flags].filter(Boolean).join(" · "),
          paper: result ? `Closed ${result}` : "Closed",
          paperShort: result || null,
          _g: groupFor(e.axis, regBy, { judgments, locks, boardRead }),
          _o: order.has(e.axis) ? order.get(e.axis) : 999, _t: ms(e.lastHere.closedAt) ?? 0,
          _open: false, _side: side(e.lastHere.side), _age: ago,
          _core: `Paper ${side(e.lastHere.side)} closed${ago ? ` ${ago} ago` : ""}${how ? ` · ${how}` : ""}`,
          _lastAt: ms(e.lastHere.closedAt), _lastR: lastR,
        });
      }
    }
  }
  active.sort((a, b) => a._o - b._o || b._t - a._t || a.key.localeCompare(b.key));
  recent.sort((a, b) => b._t - a._t || a.key.localeCompare(b.key));

  const busy = new Set([...active, ...recent].map((r) => r.coin));
  const quiet = rows.filter((r) => !busy.has(r.coin)).map((r) => {
    const flags = coinFlags(r);
    return {
      key: `coin:${r.coin}`, coin: r.coin, axis: null, asset: r.coin, engine: null,
      read: flags.length ? flags.join(" · ") : runsRead ? "Quiet · no active read" : "Quiet · paper runs unread",
      stage: "—", paper: runsRead ? "No paper trade" : "unread", paperShort: runsRead ? null : "paper runs unread",
      action: "Inspect", tone: flags.length ? "watch" : "ink",
      _o: 999, _open: false, _lastAt: null,
    };
  });
  const tagged = [...active, ...recent, ...quiet];
  // cardLine = a phone card's third line: the stage (not the quiet "—") and what the paper cell adds beyond the read line.
  const heroRows = tagged.map(({ _o, _t, _g, _open, _side, _age, _core, _lastAt, _lastR, ...r }) => ({ ...r, cardLine: [r.stage !== "—" ? r.stage : null, r.paperShort].filter(Boolean).join(" · ") || null })); // eslint-disable-line no-unused-vars
  const views = heroViews(tagged, { busyRows: active.length + recent.length, boardRead, runsRead, flagsOf: (coin) => coinFlags(byCoin.get(coin)) });

  // The drawer's payload, per coin on the table (and every coin a read trades): raw numbers as finished label/value
  // pairs, the reads on it, and its recent paper fills (each with its own R, never a sum).
  const inspect = {};
  const coins = new Set([...heroRows.map((r) => r.coin)]);
  for (const coin of coins) inspect[coin] = inspectFor(coin, { tRow: byCoin.get(coin) || null, unread: table?.unread, per, paperRuns, regBy, judgments, locks, boardRead, nameOf, now, runsRead });
  return {
    hero: { columns: [...HERO_COLUMNS], groupColumns: [...HERO_GROUP_COLUMNS], rows: heroRows, first: HERO_FIRST, firstGroups: HERO_FIRST_GROUPS, total: heroRows.length, note: HERO_NOTE,
      views, defaultView: views[0].count > 0 ? "active" : "all" },
    inspect,
  };
}

/** One coin's raw inputs, each a finished { label, value, past } pair; unread says unread, never 0. */
export function rawLines(r, unread = []) {
  if (!r) return [{ label: "Market", value: "not on the table (thin or unlisted)", past: false }];
  const fw = fundingWord(r);
  const u = new Set(Array.isArray(unread) ? unread : []);
  return [
    { label: "Crowd fee (8h)", value: fundingCell(r) + (fw ? ` · ${fw}` : ""), past: !!r.fundingPast },
    { label: "Open bets vs traded", value: oiVolCell(r), past: !!r.oiVolPast },
    { label: "Exchange gap", value: u.has("venues") ? "unread" : gapCell(r), past: false },
    { label: "Top wallets", value: u.has("smart") ? "unread" : smartCell(r) + (r.smart?.side && r.smart.side !== "NONE" ? ` · ${side(r.smart.side)} at 2×` : ""), past: false },
    { label: "Prediction bets against funding", value: u.has("forecasts") ? "unread" : forecastCell(r), past: false },
    { label: "News, last day", value: newsCell(r), past: false },
    { label: "Open bets", value: usdShort(r.oiUsd), past: false },
    { label: "24h traded", value: usdShort(r.volUsd), past: false },
  ];
}

const TAPE_WORD = Object.freeze({ ON_TAPE: "on tape", NEAR: "near tape", OFF: "off tape", NO_TRADES: "no trades that minute", NO_DATA: "no data", AVERAGED: "averaged", PENDING: "tape pending" });

function inspectFor(coin, { tRow, unread, per, paperRuns, regBy, judgments, locks, boardRead, nameOf, now, runsRead }) {
  const runs = (per[coin] || []).map((e) => ({
    axis: e.axis, name: e.name || nameOf(e.axis),
    stage: stageFor(e.axis, regBy, { judgments, locks, boardRead }) || "—",
    line: coinEntryLine(e, now),
    open: !!e.open,
    rule: AXIS_BLURB[e.axis] || null,
  }));
  const fills = [];
  for (const [axis, run] of Object.entries(runsRead ? paperRuns : {})) {
    if (!run || run.ok === false || run.unread) continue;
    const name = nameOf(axis);
    if (run.open?.coin && bare(run.open.coin) === coin && run.open.openedAt) {
      fills.push({ axis, name, kind: "open", at: run.open.openedAt, line: `Opened ${side(run.open.side)} · open, no R until it closes`, path: null, tape: TAPE_WORD[run.open.tape?.entry] || null });
    }
    for (const t of Array.isArray(run.trades) ? run.trades : []) {
      if (!t?.closedAt || bare(t.coin) !== coin) continue;
      const r = signedR(t.r);
      const path = excursionLine(t);
      const tp = t.tape ? [TAPE_WORD[t.tape.entry], TAPE_WORD[t.tape.exit]].filter(Boolean) : [];
      fills.push({ axis, name, kind: "close", at: t.closedAt, line: `Closed ${side(t.side)} · ${exitWord(t)}${r ? ` ${r}` : ""}`, path, tape: tp.length ? `entry ${tp[0]}${tp[1] ? ` · exit ${tp[1]}` : ""}` : null });
    }
  }
  fills.sort((a, b) => (ms(b.at) ?? 0) - (ms(a.at) ?? 0));
  return {
    price: tRow ? tRow.price : null,
    raw: rawLines(tRow, unread),
    runs, runsUnread: !runsRead,
    fills: fills.slice(0, INSPECT_FILLS_MAX), fillsTotal: fills.length,
    contract: CONTRACT_LINE,
    recentWindowH: Math.round(RECENT_CLOSE_MS / 3600_000),
  };
}
