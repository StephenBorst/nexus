// ── The Bracket Ticket's rules (borst 2026-12-11, proposal #4; PR 1 of 4: rules only, no UI, no orders) ─────────────────
// One tap from a Hero Table row or the coin drawer to a live trade on the HOUSE CONTRACT: a 1.2× 4h ATR-14 stop, a 1.5R
// target, a 168h time stop (R_CONTRACT, the ruler every read and call is graded on), sized from the dollars the trader
// is willing to lose, previewed against their open book, then placed on Orderly as a market entry + ONE reduce-only
// position TP/SL, and posted as a graded call. Everything the ticket decides is decided here, pure and tested
// (bracketTicket.test.mjs):
//   • levels: the ONE shared ruler (gradedExitLevelsFromHourly → h4Atr14Frac), snapped to the market's price step AWAY
//     from the entry (the stop never tighter than the contract, the target never short of 1.5R);
//   • size: risk ÷ stop distance, snapped DOWN to the step (never more risk than typed); a market minimum or the margin
//     that doesn't fit = a refusal that says the smallest risk that works, never a quiet bump;
//   • the book after: the risk desk's own math (riskDesk.mjs) run with and without the new position;
//   • readiness: every source named; one unread = submit off, the source said in words, never a guess;
//   • words: a read is NAMED only when it is CLEARED; otherwise the ticket is the house contract and the read's stage is
//     a plain fact beside it, unnamed (borst: "only name a read on the ticket if that read is CLEARED");
//   • the Orderly bodies, built as the SDK builds them (backstop.mjs's shape, + a take-profit child), and the call.
// Orderly has no time-stop order: the 168h close is the grader's (the call declares `timeStopH: 168`) and a reminder.

import { R_CONTRACT } from "./rContract.mjs";
import { gradedExitLevelsFromHourly } from "./gradedExit.mjs";
import { riskDesk, usd } from "./riskDesk.mjs";
import { callInvalidReason } from "./callMath.mjs";

/** Margin the ticket may use: 95% of free collateral (fees and the move while it fills). Moved here from the retired Quick
 *  Trade's rules (borst 2026-12-11, PR C: the Bracket Ticket is the Lab's one order path). */
export const MAX_BUFFER = 0.95;

export const TICKET_SOURCE = "bracket-ticket";
export const TICKET_TAG = "nexus_bracket";
export const TICKET_RISK_MIN_USD = 1;
export const TIME_STOP_H = R_CONTRACT.maxHoldH;
export const CONTRACT_LINE = `House contract: stop 1.2× the 4h ATR, target 1.5R, time stop ${TIME_STOP_H}h.`;
/** Every source the ticket reads, in the words the screen uses when one is unread. */
export const TICKET_SOURCES = Object.freeze({
  atr: "the 4h ATR (Orderly’s hourly bars)",
  mark: "the mark price (Orderly)",
  rules: "this market’s order rules (Orderly’s step size and minimums)",
  balance: "your free collateral (Orderly)",
  positions: "your open positions (Orderly)",
});

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const decimalsOf = (step) => {
  const s = String(step);
  if (/e-/i.test(s)) return Number(s.split(/e-/i)[1]) || 0;
  const i = s.indexOf(".");
  return i < 0 ? 0 : s.length - i - 1;
};
/** A price snapped to the step, `away` from the entry (up for a level above it, down for one below). */
export function snapAway(price, step, above) {
  const p = num(price), st = num(step);
  if (p == null || !(p > 0)) return null;
  if (st == null || !(st > 0)) return p;
  const units = p / st;
  const k = above ? Math.ceil(units - 1e-9) : Math.floor(units + 1e-9);
  return Number((k * st).toFixed(decimalsOf(st)));
}

/**
 * The contract's levels at the mark. `hourly` = Orderly 1h bars [{t, h, l, c}] (the last 81 are used, as the grader).
 * @returns {{ ok: true, entry: number, stop: number, target: number, slPercent: number, tpPercent: number }
 *          | { ok: false, unread: "atr"|"mark" }}
 */
export function ticketLevels({ hourly, mark, side, quoteTick = null }) {
  const m = num(mark);
  if (m == null || !(m > 0)) return { ok: false, unread: "mark" };
  const lv = gradedExitLevelsFromHourly(hourly);
  if (!lv) return { ok: false, unread: "atr" };
  const long = side === "LONG";
  const stopRaw = long ? m * (1 - lv.slPercent / 100) : m * (1 + lv.slPercent / 100);
  const stop = snapAway(stopRaw, quoteTick, !long);
  // the target from the SNAPPED stop, so it is exactly ≥ 1.5R of the risk the trade actually carries
  const risk = Math.abs(m - stop);
  const target = snapAway(long ? m + risk * R_CONTRACT.rMultiple : m - risk * R_CONTRACT.rMultiple, quoteTick, long);
  if (stop == null || target == null || !(stop > 0) || !(target > 0)) return { ok: false, unread: "atr" };
  return { ok: true, entry: m, stop, target, slPercent: lv.slPercent, tpPercent: lv.tpPercent };
}

/** Snap a size DOWN to the step (Orderly refuses a size off the step: -1104). */
export function snapQtyDown(qty, step) {
  const q = num(qty), st = num(step);
  if (q == null || st == null || !(st > 0) || !(q > 0)) return 0;
  const steps = Math.floor(q / st + 1e-9);
  return parseFloat((steps * st).toFixed(decimalsOf(st)));
}

/**
 * Size from dollar risk. `rules` = Orderly's /v1/public/info/{symbol} data (base_tick, base_min, min_notional).
 * @returns {{ ok: true, qty, notional, margin, riskUsd }|{ ok: false, reason: string, minRiskUsd?: number }}
 */
export function ticketSize({ riskUsd, entry, stop, rules, leverage, freeCollateral }) {
  const r = num(riskUsd);
  if (r == null || !(r >= TICKET_RISK_MIN_USD)) return { ok: false, reason: `Enter the dollars you’re willing to lose: at least ${usd(TICKET_RISK_MIN_USD)}.` };
  const e = num(entry), s = num(stop), lev = num(leverage), free = num(freeCollateral);
  const step = num(rules?.base_tick), baseMin = num(rules?.base_min) ?? 0, minNotional = num(rules?.min_notional) ?? 0;
  if (!(e > 0) || !(s > 0) || e === s) return { ok: false, reason: "No stop to size from." };
  if (!(step > 0)) return { ok: false, reason: "This market’s step size couldn’t be read." };
  if (!(lev >= 1)) return { ok: false, reason: "Pick a leverage of 1× or more." };
  if (free == null) return { ok: false, reason: "Your free collateral couldn’t be read." };
  const perUnit = Math.abs(e - s);
  const qty = snapQtyDown(r / perUnit, step);
  // the smallest risk that clears both of Orderly's minimums at this stop
  const minQty = Math.max(baseMin, step, minNotional > 0 ? minNotional / e : 0);
  const minRiskUsd = Math.ceil(snapQtyUp(minQty, step) * perUnit * 100) / 100;
  if (!(qty > 0) || qty < baseMin || qty * e < minNotional) {
    return { ok: false, reason: `At this stop, ${usd(r)} buys less than this market’s minimum order. The smallest risk that works is ${usd(minRiskUsd)}.`, minRiskUsd };
  }
  const notional = Math.round(qty * e * 100) / 100;
  const margin = Math.round((notional / lev) * 100) / 100;
  const room = Math.round(free * MAX_BUFFER * 100) / 100;
  if (margin > room) {
    return { ok: false, reason: `This needs ${usd(margin)} of margin at ${lev}×; you have ${usd(room)} usable (${Math.round(MAX_BUFFER * 100)}% of ${usd(free)} free). Lower the risk or raise the leverage.` };
  }
  return { ok: true, qty, notional, margin, riskUsd: Math.round(qty * perUnit * 100) / 100 };
}
// ── Balance-aware risk (borst 2026-12-20, PR 4): no dollar cap on the ticket; two non-blocking warnings instead ───────────
// The old $1,000 cap was the agent's paper-sizing cap (riskSizing.mjs), borrowed by the ticket. It stays there, untouched.
// What limits a ticket trade now: the 95% margin check in ticketSize, the unread-source gate in ticketReadiness, the
// confirm step's liquidation block, and Orderly's own refusal at order time. These two tiers only say it out loud.

/** Tier 1: the typed risk is MORE than this share of free collateral (or more than RISK_WARN_USD): an amber line. */
export const RISK_WARN_PCT = 10;
/** Tier 1: the typed risk is MORE than this many dollars a trade: an amber line. */
export const RISK_WARN_USD = 1000;
/** Tier 2: the typed risk is this share of free collateral OR MORE: the confirm step wants one extra tick. */
export const RISK_ACK_PCT = 25;

/**
 * The two risk warnings. Never a blocker: nothing here feeds `ready`, `button` or `plan`.
 * @param {{ riskUsd?: unknown, freeCollateral?: unknown }} [o] `riskUsd` = what the trader typed; `freeCollateral` = Orderly's free collateral, null when unread (then only the dollar line can fire).
 * @returns {{ tier: 0|1|2, pct: number|null, text: string|null, ackLabel: string|null }} tier 0 = nothing to say; 1 = amber line; 2 = amber line plus the extra confirm tick.
 */
export function riskWarning({ riskUsd, freeCollateral } = {}) {
  const none = { tier: /** @type {0} */ (0), pct: null, text: null, ackLabel: null };
  const r = num(riskUsd), free = num(freeCollateral);
  if (r == null || !(r > 0)) return none;
  const share = free != null && free > 0 ? r / free : null;
  const pct = share == null ? null : Math.round(share * 1000) / 10;
  const overShare = share != null && share > RISK_WARN_PCT / 100;
  const overUsd = r > RISK_WARN_USD;
  if (!overShare && !overUsd) return { ...none, pct };
  const parts = [];
  if (overShare) parts.push(`${usd(r)} is ${pct}% of your ${usd(free)} free collateral`);
  if (overUsd) parts.push(`${usd(r)} is more than ${usd(RISK_WARN_USD)} on one trade`);
  const text = `Heavy risk: ${parts.join(" and ")}. A stop-out loses that much before fees.`;
  if (share != null && share >= RISK_ACK_PCT / 100) {
    return { tier: /** @type {2} */ (2), pct, text, ackLabel: `I’m risking ${usd(r)} (${pct}% of my free collateral) on this trade.` };
  }
  return { tier: /** @type {1} */ (1), pct, text, ackLabel: null };
}

/**
 * The typed leverage, whole numbers only, held to 1..max for this market. A decimal or text has no value (the ticket
 * can't size from it) and says so; a number past the max is pulled back to it and says so.
 * @param {unknown} input what the trader typed (a preset tap writes its number here too).
 * @param {unknown} maxLeverage the market's maximum, floor(1 / base_imr) (rulesFromInfo); null when its rules are unread.
 * @param {string} [coin] the coin, for the helper line ("Max 20× on SOL.").
 * @returns {{ value: number|null, max: number|null, helper: string|null, note: string|null }} `value` null = no usable leverage; `note` = why the typed number changed or isn't used, null when it's used as typed.
 */
export function clampLeverage(input, maxLeverage, coin) {
  const m = num(maxLeverage);
  const max = m != null && m >= 1 ? Math.floor(m) : null;
  const helper = max == null ? null : `Max ${max}×${coin ? ` on ${coin}` : ""}.`;
  const s = String(input ?? "").trim();
  if (s === "") return { value: null, max, helper, note: "Enter a whole-number leverage." };
  if (!/^\d+$/.test(s)) return { value: null, max, helper, note: "Whole numbers only: 1, 2, 3 …" };
  const n = Number(s);
  if (n < 1) return { value: 1, max, helper, note: "Leverage starts at 1×." };
  if (max != null && n > max) return { value: max, max, helper, note: `Held to ${max}×, this market’s maximum.` };
  return { value: n, max, helper, note: null };
}

function snapQtyUp(qty, step) {
  const steps = Math.ceil(qty / step - 1e-9);
  return parseFloat((steps * step).toFixed(decimalsOf(step)));
}

/**
 * What the account looks like with this trade on, by the risk desk's own math. `book` = { rows (SDK position rows),
 * equity, funding, periods }. The new position carries its stop (so it counts "at your stops") and no liquidation
 * estimate (Orderly gives one only for the exact order: the confirm step shows it).
 */
export function bookImpact(book, { symbol, side, qty, entry, stop }) {
  const rows = Array.isArray(book?.rows) ? book.rows : [];
  const ctx = { equity: book?.equity ?? null, funding: book?.funding || {}, periods: book?.periods || {} };
  const before = riskDesk(rows, ctx);
  const hyp = { symbol, position_qty: side === "LONG" ? qty : -qty, mark_price: entry, est_liq_price: null, full_tp_sl: { sl_trigger_price: stop } };
  const after = riskDesk([...rows, hyp], ctx);
  const pct = (v) => (v == null ? "—" : `${v}%`);
  const lev = (v) => (v == null ? "—" : `${v}×`);
  const netWord = (n) => (n === 0 ? "flat" : `${n > 0 ? "long" : "short"} ${usd(Math.abs(n))}`);
  const lines = [
    `At your stops: ${usd(before.atStops)} (${pct(before.atStopsPct)} of account) → ${usd(after.atStops)} (${pct(after.atStopsPct)})`,
    `Exposure: ${lev(before.leverage)} → ${lev(after.leverage)} of account`,
    `Net: ${netWord(before.net)} → ${netWord(after.net)}`,
  ];
  if (after.unstopped.length) lines.push(`Still without a full stop: ${after.unstopped.join(", ")}`);
  const known = new Set(before.flags.map((f) => f.text));
  const newFlags = after.flags.filter((f) => !known.has(f.text));
  return { before, after, lines, newFlags };
}

/**
 * Can the ticket submit? Every source read, nothing that blocks. `reads` = { atr, mark, rules, balance, positions }:
 * true = read, false/undefined = unread. `position` = the account's current position in THIS market (qty), if read.
 * @returns {{ ready: boolean, unread: string[], blockers: string[] }}
 */
export function ticketReadiness({ reads = {}, symbol, position = 0, size = null, levels = null }) {
  const unread = Object.keys(TICKET_SOURCES).filter((k) => reads[k] !== true).map((k) => TICKET_SOURCES[k]);
  const blockers = [];
  if (!/^PERP_[A-Z0-9]+_USDC$/.test(String(symbol || ""))) {
    blockers.push("Calls are graded on plain USDC perps only; this market can’t be posted as a call yet.");
  }
  if (reads.positions === true && num(position) && num(position) !== 0) {
    blockers.push("You already hold a position in this market. Orderly keeps one stop/target per market, so a bracket would cover both. Close it first.");
  }
  if (levels && levels.ok === false && reads.atr === true) blockers.push("The 4h ATR gives a stop wider than 20%: no contract trade here.");
  if (size && size.ok === false) blockers.push(size.reason);
  return { ready: unread.length === 0 && blockers.length === 0 && !!size?.ok && !!levels?.ok, unread, blockers };
}

/** The one line that says what's missing, for the disabled button. */
export function unreadLine(unread) {
  if (!unread?.length) return null;
  return `Can’t submit: couldn’t read ${unread.join(", ")}. Nothing is placed until every source reads.`;
}

/**
 * The ticket's heading. A read is named only when CLEARED; otherwise the trade is the house contract and the read's
 * stage is a fact beside it, unnamed. `read` = { label, stageWord, cleared } of the read that flagged this coin, or null.
 */
export function ticketFrame(read) {
  if (read && read.cleared === true && read.label) {
    return { title: read.label, chip: "CLEARED", line: `${read.label} passed its bar on /proof. The trade uses its graded exit: ${CONTRACT_LINE.replace(/^House contract: /, "")}` };
  }
  const fact = read && read.stageWord ? `A registered read is on this coin. Its stage: ${read.stageWord}. It hasn’t cleared its bar, so the ticket doesn’t name it.` : null;
  return { title: "House contract", chip: null, line: fact ? `${CONTRACT_LINE} ${fact}` : CONTRACT_LINE };
}

/** The two Orderly bodies: a market entry, then ONE position TP/SL (reduce-only, closes the whole position). */
export function ticketOrders({ symbol, side, qty, stop, target }) {
  const close = side === "LONG" ? "SELL" : "BUY";
  const child = (algo_type, trigger_price) => ({
    algo_type, reduce_only: true, side: close, type: "CLOSE_POSITION", trigger_price, trigger_price_type: "MARK_PRICE", symbol, is_activated: true,
  });
  return {
    entry: { symbol, order_type: "MARKET", side: side === "LONG" ? "BUY" : "SELL", order_quantity: qty, order_tag: TICKET_TAG },
    bracket: {
      algo_type: "POSITIONAL_TP_SL", trigger_price_type: "MARK_PRICE", symbol, margin_mode: "CROSS",
      child_orders: [child("TAKE_PROFIT", target), child("STOP_LOSS", stop)],
    },
  };
}

/** The graded call the ticket posts: the levels it traded, the contract's 168h time stop, where it started. */
export function ticketCall({ symbol, side, entry, stop, target, qty, leverage, now = Date.now() }) {
  const coin = String(symbol).replace(/^PERP_/, "").replace(/_USDC$/, "");
  const t = {
    id: `bracket_${now}`, symbol: coin, direction: side, entryPrice: entry, stopLoss: stop, takeProfit1: target, takeProfit2: 0,
    timeStopH: TIME_STOP_H, startedFrom: TICKET_SOURCE, createdAt: now, isPublic: true, status: "ACTIVE", actualPnl: null,
    positionSize: Math.round(qty * entry * 100) / 100, leverage, riskReward: R_CONTRACT.rMultiple, notes: "",
  };
  const bad = callInvalidReason(t);
  return bad ? { ok: false, reason: bad } : { ok: true, call: t };
}

/** The time-stop reminder in words: Orderly won't close it; the grader settles at hour 168's close. */
export function timeStopLine(postedAt) {
  const at = new Date(Math.floor(Number(postedAt) / 3_600_000) * 3_600_000 + (TIME_STOP_H + 1) * 3_600_000);
  const when = at.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" });
  return `Orderly has no time stop. If neither level trades, the call is graded at ${when} UTC (hour ${TIME_STOP_H}’s close); the position stays open until you close it.`;
}
