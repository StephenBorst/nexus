// ── Paper on one coin, and the Wire's quiet state (borst 2026-11-29, "make the Lab Wire the home") ───────────────────
// Pure, tested (wirePipeline.test.mjs). Built from every registered read's paper run, as the Wire already reads them.
// Counts and one trade's R; never a sum or an average (a coin's history, summed after costs, is paperHistory.mjs). Open
// paper runs have ONE home, the Lab's Hero Table.
// Display only. The Lab's status line lives in ./wireStatus.mjs (worker only).

import { splitLabel } from "./signalCard.mjs";

const sideWord = (s) => String(s || "").toLowerCase();
const EXIT_WORD = Object.freeze({ TP: "target", SL: "stop", TIMEOUT: "time stop", TIME: "time stop", TRAIL: "trail", BE: "breakeven", TURN: "trend turn" });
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

/** One entry, cut around its R so the card can colour that alone. The R here is the price move only; the coin drawer passes
 *  the same trade's R after costs instead (`afterCostsR`), or null while it has none: then no R is printed.
 *  @param {any} e @param {number} [now] @param {{ r: string|null, tone: string|null }|null} [shown] */
export function coinEntryParts(e, now = Date.now(), shown = { r: signedR(e.lastHere?.r), tone: toneOf(e.lastHere?.r) }) {
  const parts = [];
  if (e.count != null) parts.push(`${e.count} ${e.count === 1 ? "trade" : "trades"}`);
  if (e.open) parts.push(`open ${sideWord(e.open.side)}`);
  if (!e.lastHere) return { before: parts.join(" · "), r: null, tone: null, after: "" };
  const r = shown?.r ?? null;
  parts.push(`${e.open ? "last here: " : "closed "}${sideWord(e.lastHere.side)}, ${e.lastHere.exit}${r ? " " : ""}`);
  return { before: parts.join(" · "), r, tone: shown?.tone ?? null, after: `, ${ago(e.lastHere.closedAt, now)}` };
}

/** A card entry's last trade on the coin, after costs: the newest row its strategy has in the drawer's history, only when
 *  it is that very trade. */
export function afterCostsR(e, history) {
  const s = (Array.isArray(history?.strategies) ? history.strategies : []).find((x) => x.axis === e.axis);
  return s && e.lastHere && s.lastAt === e.lastHere.closedAt ? { r: s.trades[0].r, tone: s.trades[0].tone } : null;
}

/** One entry: "17 trades · open long · last here: short, target +1.69R, 3d ago". This coin's trades only. */
export function coinEntryLine(e, now = Date.now()) {
  const p = coinEntryParts(e, now);
  return `${p.before}${p.r ?? ""}${p.after}`;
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
