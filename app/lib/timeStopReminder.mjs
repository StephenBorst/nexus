// ── The Bracket Ticket's 168h time-stop reminder (borst 2026-12-11, proposal #4; PR 4 of 4) ──────────────────────────
// Orderly has no time-based close: the bracket's call is graded at hour 168's close, and the position stays open until
// the trader closes it. This file decides, pure and tested (timeStopReminder.test.mjs), when to say so:
//   • the call = one of the wallet's own public calls from GET /theses/status/:wallet that STARTED on the ticket
//     (`startedFrom: "bracket-ticket"`, a declared time stop), still open (OPEN / RUNNER / UNCHECKED) or graded AT its
//     time stop (`exitReason: "TIME"`); a call graded at its stop or target, an invalid one or an unfilled one never is;
//   • the position = the account's OPEN Orderly position in that market, on the call's side, opened at the call's entry
//     (average open price within MATCH_PCT of it), read from the SDK while Orderly's live connection is up;
//   • a reminder fires only when BOTH are read and they match. A position that's gone (closed), on the other side, or
//     opened at another price is not this call's: nothing is said about it (never a guess). A source that can't be read
//     is said in words and fires no reminder;
//   • approaching = from APPROACH_H before the time stop; due = past it. The clock is the grader's: bar 0 = the posting
//     hour (the fill hour for an entry that rested), the time stop = the close of hour `timeStopH` after it.
// Display only: this module moves nothing. The close it offers is the trader's own tap (a reduce-only market order).

import { TICKET_SOURCE } from "./bracketTicket.mjs";
import { coinLabel } from "./ticker.mjs";

export const APPROACH_H = 24;
/** The position must be opened within this % of the call's entry (its fill) to be the call's position. */
export const MATCH_PCT = 0.5;
export const HIDE_KEY = "nx_timestop_hidden_v1";
export const HIDE_MS = 12 * 3_600_000;
const H = 3_600_000;
const OPEN_STATES = new Set(["OPEN", "RUNNER", "UNCHECKED"]);

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const bare = (s) => String(s || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");

/** When the call's time stop is reached (ms): the close of hour `timeStopH` after its bar 0. null = no time stop / no clock. */
export function timeStopDueAt(row) {
  const h = num(row?.timeStopH), posted = num(row?.postedAt), filled = num(row?.filledAt);
  if (!(h > 0) || !(posted > 0)) return null;
  const start = filled > posted ? filled : posted; // a resting entry counts from its fill hour
  return Math.floor(start / H) * H + (h + 1) * H;
}
/** When the clock started (ms), as timeStopDueAt counts it. */
const startOf = (row) => (num(row?.filledAt) > num(row?.postedAt) ? num(row.filledAt) : num(row?.postedAt));

/** The ticket's calls that can still need a time-stop reminder, from a /theses/status reply. */
export function bracketCalls(status) {
  const rows = [...(Array.isArray(status?.calls) ? status.calls : []), ...(Array.isArray(status?.recent) ? status.recent : [])];
  const seen = new Set();
  return rows.filter((r) => {
    if (!r || r.startedFrom !== TICKET_SOURCE || !(num(r.timeStopH) > 0) || seen.has(r.id)) return false;
    seen.add(r.id);
    if (r.graded) return r.exitReason === "TIME"; // graded at its stop / target: the bracket closed it, not the clock
    return OPEN_STATES.has(String(r.state || ""));
  });
}

/**
 * The account's open position that IS this call's: same market, same side, opened at the call's entry. null = none.
 * `positions` = the SDK's position rows ({ symbol, position_qty, average_open_price }).
 */
export function matchPosition(row, positions) {
  const coin = bare(row?.symbol);
  const long = String(row?.direction).toUpperCase() === "LONG";
  const entry = num(row?.entryPrice);
  if (!coin || !(entry > 0)) return null;
  for (const p of Array.isArray(positions) ? positions : []) {
    if (!p || bare(p.symbol) !== coin || !/^PERP_[A-Z0-9]+_USDC$/.test(String(p.symbol))) continue;
    const q = num(p.position_qty);
    if (!q || (long ? q < 0 : q > 0)) continue;
    const avg = num(p.average_open_price);
    if (!(avg > 0) || (Math.abs(avg - entry) / entry) * 100 > MATCH_PCT) continue;
    return { symbol: p.symbol, qty: Math.abs(q), avg };
  }
  return null;
}

const hoursText = (ms) => {
  const h = Math.max(0, Math.floor(ms / H)); // whole hours, rounded down: never more time than there was
  if (h < 1) return "under an hour";
  if (h < 48) return `${h}h`;
  return `${h}h (${Math.floor(h / 24)}d ${h % 24}h)`;
};
const utcText = (ms) => new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });

/** Is this call's reminder hidden on this device right now? `hidden` = { [callId]: untilMs }. */
export const isHidden = (hidden, id, now) => num(hidden?.[id]) != null && num(hidden[id]) > now;

/**
 * The reminders, and the plain lines for a source that couldn't be read.
 * @param {{ status: any, positions: any[] | null | undefined, now: number, hidden?: Record<string, number> }} o
 *   status: undefined = still reading, null = unread, else the /theses/status reply.
 *   positions: undefined = still reading, null = unread (no live connection, or the account can't trade), else rows.
 * @returns {{ reminders: Array<{ id: string, coin: string, side: string, symbol: string, phase: "approaching"|"due",
 *   title: string, lines: string[], qty: number, closeLabel: string, confirmLabel: string, tradeHref: string }>,
 *   notes: string[] }}
 */
export function timeStopReminders({ status, positions, now, hidden = {} }) {
  const out = { reminders: [], notes: [] };
  const openPositions = Array.isArray(positions) ? positions.filter((p) => num(p?.position_qty)) : [];
  if (status === null) {
    // we can't know which positions came from the ticket: said only when there is a position it could be about
    if (openPositions.length) out.notes.push("Time-stop check: your calls couldn’t be read, so this can’t tell if a bracket position is near its 168h time stop.");
    return out;
  }
  if (status === undefined) return out;
  const near = bracketCalls(status).map((r) => ({ r, due: timeStopDueAt(r) }))
    .filter(({ r, due }) => due != null && now >= due - APPROACH_H * H && !isHidden(hidden, r.id, now));
  if (!near.length || positions === undefined) return out;
  for (const { r, due } of near) {
    const coin = coinLabel(r.symbol);
    const side = String(r.direction).toUpperCase() === "LONG" ? "long" : "short";
    const when = now >= due ? `passed its ${r.timeStopH}h time stop ${hoursText(now - due)} ago` : `reaches its ${r.timeStopH}h time stop in ${hoursText(due - now)}`;
    if (positions === null) {
      out.notes.push(`Your ${coin} ${side} call from the bracket ticket ${when}. Your Orderly positions couldn’t be read, so this can’t tell if the position is still open.`);
      continue;
    }
    const pos = matchPosition(r, positions);
    if (!pos) continue; // closed, flipped or a different position: never this call's
    const elapsed = hoursText(now - startOf(r));
    const due_ = now >= due;
    const graded = r.graded && r.exitReason === "TIME";
    out.reminders.push({
      id: r.id, coin, side, symbol: pos.symbol, phase: due_ ? "due" : "approaching",
      title: due_ ? `${coin} ${side}: past its ${r.timeStopH}h time stop` : `${coin} ${side}: ${r.timeStopH}h time stop in ${hoursText(due - now)}`,
      lines: [
        `Opened ${elapsed} ago from the bracket ticket. ${pos.qty} ${coin} is still open on Orderly.`,
        due_
          ? `${graded ? "Its call was settled at the time stop" : "Its call is settled at the time stop on the next hourly pass"} (${utcText(due)} UTC). Orderly has no time stop, so the position stays open until you close it.`
          : `At ${utcText(due)} UTC the call is settled. Orderly has no time stop, so the position stays open until you close it.`,
      ],
      qty: pos.qty,
      closeLabel: `Close ${pos.qty} ${coin} (market, reduce-only)`,
      confirmLabel: `Tap again to close ${pos.qty} ${coin} at market`,
      tradeHref: `/perp/${pos.symbol}`,
    });
  }
  return out;
}

/** Hide one call's reminder on this device for HIDE_MS (a later look brings it back). */
export const hideUntil = (hidden, id, now) => ({ ...(hidden || {}), [id]: now + HIDE_MS });
