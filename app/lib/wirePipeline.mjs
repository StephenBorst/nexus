// ── Paper on one coin, and the Wire's quiet state (borst 2026-11-29, "make the Lab Wire the home") ───────────────────
// Pure, tested (wirePipeline.test.mjs). Built from every registered read's paper run, as the Wire already reads them.
// Counts and one trade's R; the one sum is a coin's paper history (borst 2026-12-24). Open paper runs have ONE home, the
// Lab's Hero Table.
// Display only. The Lab's status line lives in ./wireStatus.mjs (worker only).

import { splitLabel } from "./signalCard.mjs";
import { shortName } from "./strategyNames.mjs";

const sideWord = (s) => String(s || "").toLowerCase();
const EXIT_WORD = Object.freeze({ TP: "target", SL: "stop", TIMEOUT: "time stop", TIME: "time stop", TRAIL: "trail", BE: "breakeven" });
const signedR = (r) => (typeof r === "number" && Number.isFinite(r) ? `${r < 0 ? "−" : "+"}${Math.abs(r).toFixed(2)}R` : null);

/** Said once under a coin's paper card: what a paper run is. */
export const PEEKS_LINE = "Each strategy trades its own paper wallet.";

// ── Paper on one coin (borst 2026-11-29, "move it up"): the token page's strip + card, and the drawer. ─────────────────
// Served as `coins` on the Wire (built from every registered read's paper run): per coin, every read that holds a paper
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
        count: Number.isFinite(Number(run.count)) ? Number(run.count) : null,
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
const strategies = (n) => `${n} ${n === 1 ? "strategy" : "strategies"}`;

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
  if (v.open) parts.push(`${strategies(v.open)} trading ${v.coin} now`);
  if (v.closed) parts.push(v.open ? `${v.closed} more closed one here in the last 24h` : `${strategies(v.closed)} closed a trade on ${v.coin} in the last 24h`);
  return `PAPER · ${parts.join(" · ")}`;
}

/** The phone's one-line Trade bar: "PAPER · 2 open", else "PAPER · 2 closed 24h". One count: with both, the "Post as a
 *  call" button beside it left the record no room at 360 px. The full line is the button's name; a tap opens the panel. */
export function coinStripShort(v) {
  if (!v || v.state !== "here") return null;
  return `PAPER · ${v.open ? `${v.open} open` : `${v.closed} closed 24h`}`;
}

/** The card's headline. The quiet line is "No active strategy on ARB." and nothing more (borst 2026-11-29). */
export function coinHeadline(v) {
  if (!v || v.state === "unread") return "Paper runs unread right now.";
  if (v.state !== "here") return `No active strategy on ${v.coin}.`;
  const parts = [];
  if (v.open) parts.push(`${strategies(v.open)} ${v.open === 1 ? "holds" : "hold"} a paper trade on ${v.coin} right now.`);
  if (v.closed) parts.push(`${strategies(v.closed)} closed one here in the last 24h.`);
  return parts.join(" ");
}

/** The colour of a result: "up" / "down" (money green / red), null for a flat or unread one (ink). */
export const toneOf = (r) => (typeof r !== "number" || !Number.isFinite(r) || r === 0 ? null : r > 0 ? "up" : "down");

/** One entry, cut around its R so the card can colour that alone. */
export function coinEntryParts(e, now = Date.now()) {
  const parts = [];
  if (e.count != null) parts.push(`${e.count} ${e.count === 1 ? "trade" : "trades"}`);
  if (e.open) parts.push(`open ${sideWord(e.open.side)}`);
  if (!e.lastHere) return { before: parts.join(" · "), r: null, tone: null, after: "" };
  const r = signedR(e.lastHere.r);
  parts.push(`${e.open ? "last here: " : "closed "}${sideWord(e.lastHere.side)}, ${e.lastHere.exit}${r ? " " : ""}`);
  return { before: parts.join(" · "), r, tone: toneOf(e.lastHere.r), after: `, ${ago(e.lastHere.closedAt, now)}` };
}

/** One entry: "17 trades · open long · last here: short, target +1.69R, 3d ago". This coin's trades only. */
export function coinEntryLine(e, now = Date.now()) {
  const p = coinEntryParts(e, now);
  return `${p.before}${p.r ?? ""}${p.after}`;
}

// ── Paper history on one coin (borst 2026-11-30; one fold, by strategy, since 2026-12-24) ────────────────────────────
// Served as `coinHistory` on the Wire, from the same paper-run reads: per coin, every CLOSED paper trade any strategy made
// on it. `strategies` = one row each over ALL its closed trades here (wins, losses, net R), best net R first, with its
// newest COIN_STRATEGY_TRADES; `trades` = the newest COIN_HISTORY_MAX across all of them. Net R is the plain sum of each
// trade's own R, before fees and funding, and says so (HISTORY_LINE). A trade with no readable R is closed, never a 0.
export const COIN_HISTORY_MAX = 12;
export const COIN_STRATEGY_TRADES = 5;
export const HISTORY_LINE = "R = price move ÷ the trade’s stop, before fees and funding.";

const r2 = (x) => Math.round(x * 100) / 100;
/** Wins, losses and the net R of a list of closed trades. Net is null when none carries an R. */
function tallyR(list) {
  const rated = list.filter((t) => t.r != null);
  return { wins: rated.filter((t) => t.r > 0).length, losses: rated.filter((t) => t.r < 0).length, netR: rated.length ? r2(rated.reduce((s, t) => s + t.r, 0)) : null };
}

/** @returns {Record<string, { total: number, reads: number, wins: number, losses: number, netR: number|null, strategies: any[], trades: any[] }>} */
export function coinHistory(sc, paperRuns) {
  const labels = new Map((Array.isArray(sc?.axes) ? sc.axes : []).map((a) => [a?.name, a?.label]));
  const all = {};
  for (const [axis, run] of Object.entries(paperRuns || {})) {
    if (!run || run.ok === false || run.unread) continue;
    const name = splitLabel(labels.get(axis) || axis).main || axis;
    for (const t of Array.isArray(run.trades) ? run.trades : []) {
      if (!t || !t.closedAt || !t.coin || !Number.isFinite(Date.parse(t.closedAt))) continue;
      (all[bareCoin(t.coin)] ||= []).push({ axis, name, side: t.side, exit: exitWord(t), r: typeof t.r === "number" && Number.isFinite(t.r) ? t.r : null, closedAt: t.closedAt });
    }
  }
  const out = {};
  for (const [c, list] of Object.entries(all)) {
    list.sort((a, b) => Date.parse(b.closedAt) - Date.parse(a.closedAt));
    const by = new Map();
    for (const t of list) by.set(t.axis, [...(by.get(t.axis) || []), t]);
    const strategies = [...by].map(([axis, ts]) => ({
      axis, total: ts.length, ...tallyR(ts),
      trades: ts.slice(0, COIN_STRATEGY_TRADES).map(({ side, exit, r, closedAt }) => ({ side, exit, r, closedAt })),
    })).sort((a, b) => (b.netR ?? -Infinity) - (a.netR ?? -Infinity) || b.total - a.total || a.axis.localeCompare(b.axis));
    out[c] = { total: list.length, reads: by.size, ...tallyR(list), strategies, trades: list.slice(0, COIN_HISTORY_MAX) };
  }
  return out;
}

/** How many of the registered strategies the history is short of: not read at all, or only their newest window was. */
export const historyShort = (axes, paperRuns) =>
  axes.filter((a) => { const run = paperRuns?.[a]; return !run || run.ok === false || run.unread || run.windowed; }).length;

/** One closed trade in words: "short · target · 4h · Dec 23", + the vol at the close when it wasn't normal. */
export function historyTradeLine(t) {
  const day = new Date(t.closedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return [sideWord(t.side), t.exit, t.hold, day, t.vol ? `vol\u00a0${t.vol}` : null].filter(Boolean).join(" · ");
}

/** The served form: each trade under a strategy is its finished line and its R (the Wire is read every minute, so it
 *  carries nothing a row doesn't draw). Runs last, once the closes carry their hold and vol. null in = null out. */
export function finishCoinHistory(history) {
  if (!history) return history ?? null;
  return Object.fromEntries(Object.entries(history).map(([c, h]) => [c, { ...h, strategies: h.strategies.map((s) => ({ ...s, trades: s.trades.map((t) => ({ line: historyTradeLine(t), r: t.r })) })) }]));
}

const signedNet = (r) => (r === 0 ? "0.00R" : signedR(r));
const record = (s) => `${s.wins}-${s.losses}`;

const tradeRow = (t, line) => ({ line, r: signedNet(t.r) ?? "no R", tone: toneOf(t.r) });

/**
 * Everything the coin panel's PAPER HISTORY says, finished.
 * `strategies` is null on an older reply that carries none: the trades alone are drawn, and no net is made up from 12 rows.
 * @returns {{ state: "unread"|"none"|"here", head: string, summary: any, strategies: any[]|null, trades: any[], tradesNote: string|null, short: string|null }}
 */
export function coinHistoryView(wire, coin) {
  const base = { summary: null, strategies: null, trades: [], tradesNote: null, short: null };
  if (!wire || typeof wire.coinHistory !== "object" || !wire.coinHistory) return { ...base, state: "unread", head: "unread right now" };
  const n = Number(wire.coinHistoryShort) || 0;
  const short = n > 0 ? `${strategies(n)} couldn’t be fully read just now, so these counts are short.` : null;
  const h = wire.coinHistory[bareCoin(coin)];
  if (!h || !h.total) return { ...base, short, state: "none", head: n > 0 ? "none read" : "none closed yet" };
  const rows = Array.isArray(h.trades) ? h.trades : [];
  const whole = Array.isArray(h.strategies);
  return {
    state: "here", short,
    head: `${h.total} closed · ${strategies(h.reads)}`,
    summary: whole ? { closed: `${h.total} closed`, record: `${h.wins} won · ${h.losses} lost`, net: signedNet(h.netR), tone: toneOf(h.netR) } : null,
    strategies: whole ? h.strategies.map((s) => ({
      axis: s.axis, name: shortName(s.axis), record: record(s), said: `${s.wins} won, ${s.losses} lost`,
      net: signedNet(s.netR) ?? "no R", tone: toneOf(s.netR),
      trades: s.trades.map((t) => tradeRow(t, t.line)),
      link: s.total > s.trades.length ? `Newest ${s.trades.length} of ${s.total}. See them all` : "Its paper page",
    })) : null,
    trades: rows.map((t) => ({ ...tradeRow(t, historyTradeLine(t)), axis: t.axis, name: shortName(t.axis, t.name), fullName: t.name })),
    tradesNote: h.total > rows.length ? `Newest ${rows.length} of ${h.total}.` : null,
  };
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
