// The Trading Agent tab before a wallet connects (borst 2026-11-21): live proof instead of a feature list. Pure,
// tested (agentShowcase.test.mjs).
//
// What it shows, each from a public route, each a COUNT or a state, never an R, a sum or a dollar figure:
//   • every registered read's own paper agent (GET /signals/paper-counts): trades closed, a trade open now. The same
//     agent code a user runs in PAPER. What each one made is the open board's (/proof).
//   • whether live entries are open or paused platform-wide (GET /ops/halt; unread = said so, never "open").
//   • how many live agents publish their positions right now (GET /agents/live).
// An unread source says "unread", never 0.

import { REGISTERED_READS } from "./readPipeline.mjs";
import { shortName } from "./strategyNames.mjs";

/** A strategy's name on a screen: the one map, strategyNames.mjs (borst 2026-12-24). It used to be built here from the id,
 *  so "OR Squeeze Break" on one screen was "Opening range break" on another. */
export const readTitle = (id) => shortName(String(id || ""));

/**
 * @param {{ runs?: Record<string, {count?:number, open?:boolean, unread?:boolean, house?:boolean}> } | null} reply
 * @param {string[]} [registered] every registered read (default: the registry), to name the ones with no paper agent
 * @param {Record<string, string>} [labels] the board's public names by read id (/intel/axis-backtest `axes[].label`)
 * @returns {{ rows: Array<{ id: string, title: string, count: number|null, open: boolean, house: boolean, unread: boolean }>, trades: number, openNow: number, unread: boolean, missing?: string[] }}
 */
export function paperRows(reply, registered = REGISTERED_READS.map((r) => r.axis), labels = {}) {
  if (!reply || typeof reply.runs !== "object" || !reply.runs) return { rows: [], trades: 0, openNow: 0, unread: true };
  const rows = Object.entries(reply.runs).map(([id, r]) => {
    const n = Number(r?.count);
    const unread = !!r?.unread || !Number.isFinite(n);
    return { id, title: labels?.[id] || readTitle(id), count: unread ? null : n, open: !!r?.open, house: !!r?.house, unread };
  });
  // Most trades first, then a trade open now, then by name. Unread rows last, never counted as 0.
  rows.sort((a, b) => (a.unread - b.unread) || ((b.count ?? -1) - (a.count ?? -1)) || (b.open - a.open) || a.title.localeCompare(b.title));
  const read = rows.filter((r) => !r.unread);
  // Registered reads with no paper agent at all (none since 2026-12-22; a new one until its run starts). Named, so "18 reads"
  // here and "19" on /proof don't read as a stale count (borst 2026-12-05).
  // Every engine is named as the board names it, else by its short name.
  const missing = registered.filter((id) => !Object.prototype.hasOwnProperty.call(reply.runs, id)).map((id) => labels?.[id] || readTitle(id));
  return { rows, trades: read.reduce((s, r) => s + r.count, 0), openNow: read.filter((r) => r.open).length, unread: false, missing };
}

/** One line on live entries. null reply = unread. */
export function haltLine(reply) {
  if (!reply || typeof reply.halted !== "boolean") return { text: "Live entries: status unread right now.", paused: null };
  return reply.halted
    ? { text: "Live entries are paused platform-wide by the owner. Exits, stops and kills still run.", paused: true }
    : { text: "Live entries are open. The owner can pause every live entry at once; exits and kills keep running.", paused: false };
}

/** Live agents publishing positions now. */
export function liveLine(reply) {
  const n = Number(reply?.count);
  if (!reply || !Number.isFinite(n)) return "Live agents: unread right now.";
  return n === 0 ? "No live agent is publishing a position right now." : `${n} live agent${n === 1 ? " is" : "s are"} publishing ${n === 1 ? "its" : "their"} positions right now.`;
}

/**
 * The headline under the runs (trades-so-far dropped per /auto polish).
 * @param {{ rows: Array<object>, openNow: number, unread: boolean, missing?: string[] }} p
 */
export function runsSummary({ rows, openNow, unread, missing = [] }) {
  if (unread) return "The paper runs are unread right now.";
  if (!rows.length) return "No paper runs yet.";
  const who = missing.length
    ? `${rows.length} of ${rows.length + missing.length} strategies run their own paper agent (${missing.join(", ")} ${missing.length === 1 ? "has" : "have"} none)`
    : `${rows.length} strategies, each with its own paper agent`;
  return `${who} · ${openNow} open now.`;
}

/** Closed-trade floor before win rate and money rank on the /auto preview. */
export const SHOWCASE_MIN_CLOSED = 5;

const formatR = (v) => {
  if (typeof v === "string" && v.trim()) return v.trim();
  const n = Number(v);
  if (v == null || v === "" || !Number.isFinite(n)) return null;
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(1)}R`;
};

/**
 * Join the showcase rows with the open board's finished rows (GET /signals/story `board.rows`).
 * Fewer than 5 closed trades (or unread board row) renders "—" and sorts last. Sorted by money desc.
 */
export function publicShowcaseRows(rows, boardRows = []) {
  const byAxis = new Map((Array.isArray(boardRows) ? boardRows : []).filter((b) => b?.axis).map((b) => [b.axis, b]));
  const out = (Array.isArray(rows) ? rows : []).map((r) => {
    const b = byAxis.get(r.id);
    const closedRaw = b && !b.unread && b.closed != null ? Number(b.closed) : NaN;
    const closed = Number.isFinite(closedRaw) ? closedRaw : null;
    const enough = !!b && !b.unread && closed != null && closed >= SHOWCASE_MIN_CLOSED;
    const winRaw = b?.sort?.winPct;
    const winText = enough && winRaw != null && Number.isFinite(Number(winRaw)) ? `${Math.round(Number(winRaw))}% win` : "—";
    const netRaw = b?.sort?.all;
    const net = enough && netRaw != null && Number.isFinite(Number(netRaw)) ? Number(netRaw) : null;
    const netText = enough && b?.all?.usd ? String(b.all.usd) : "—";
    const netTone = enough && (b?.all?.tone === "pos" || b?.all?.tone === "neg" || b?.all?.tone === "flat") ? b.all.tone : "flat";
    const rText = enough ? formatR(b?.r ?? b?.netR ?? b?.sort?.r ?? null) : null;
    return { ...r, closed, winText, net, netText, netTone, rText };
  });
  out.sort((a, b) => {
    const aHas = a.net != null, bHas = b.net != null;
    if (aHas !== bHas) return aHas ? -1 : 1;
    if (aHas && bHas && b.net !== a.net) return b.net - a.net;
    return (b.open - a.open) || ((b.count ?? -1) - (a.count ?? -1)) || a.title.localeCompare(b.title);
  });
  return out;
}

/** The board's public name of every read, from a served scoreboard: { axis: label }. {} when unread. */
export function readLabels(sc) {
  return Object.fromEntries((Array.isArray(sc?.axes) ? sc.axes : []).filter((a) => a?.name && a?.label).map((a) => [a.name, String(a.label)]));
}
