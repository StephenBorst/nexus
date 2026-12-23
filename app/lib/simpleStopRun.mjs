// ── The stop box and what its button does (borst 2026-12-23). Rules in simpleStop.mjs; this half loads with the box ──────
// Pure, tested (simpleStop.test.mjs).

import { answered, errWords } from "./orderReply.mjs";
import { exitsOf, modeOf, pnlAt, readPosition, stopRequest } from "./simpleStop.mjs";
import { snap } from "./simpleTicket.mjs";
import { coinLabel } from "./ticker.mjs";
import { inputPrice, tickPrice } from "./tickPrice.mjs";

/** @typedef {import("./simpleStop.mjs").StopPlan} StopPlan */

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** The TP / SL orders working on this position, from GET /v1/algo/orders. null = unread (a page that isn't the whole list is unread). */
export function restingExits(reply, { symbol, mode }) {
  const rows = reply?.success === true && Array.isArray(reply.data?.rows) ? reply.data.rows : null;
  if (!rows || num(reply.data.meta?.total) > rows.length) return null;
  return exitsOf(rows, { symbol, mode });
}
/**
 * What the box is waiting for, or what is wrong with the price typed, or the plan.
 * @param {any} row @param {{ tick?: number|null, takerBps?: number|null, text?: string, waiting?: string|null }} [o]
 */
export function stopBox(row, { tick = null, takerBps = null, text = "", waiting = null } = {}) {
  const r = readPosition(row, { tick, takerBps });
  if (!r) return { label: "Reading your position…", ready: false, plan: null, why: null, preview: null, breakeven: null, draft: null };
  const { risk, breakeven } = r, coin = coinLabel(row.symbol), long = risk.side === "LONG";
  const typed = num(text) > 0 && num(tick) > 0 ? snap(text, tick, Math.round) || null : null;
  const now = risk.stop.kind === "full" ? risk.stop.price : null, at = tickPrice(typed, tick);
  const stop = (() => {
    if (waiting) return { label: waiting, why: null };
    if (!(num(tick) > 0)) return { label: `Reading ${coin}’s order rules…`, why: null };
    if (typed == null) return { label: "Enter a stop price", why: null };
    if (!r.ahead(typed)) return { label: `Stop is ${long ? "above" : "below"} the price`, why: `A ${long ? "long" : "short"}’s stop sits ${long ? "below" : "above"} the price, ${tickPrice(risk.mark, tick)} now.` };
    if (risk.liq != null && (typed - risk.liq) * (long ? 1 : -1) <= 0) return { label: "Stop is past liquidation", why: `Liquidation comes first, at about ${tickPrice(risk.liq, tick)}.` };
    if (typed === now) return { label: `Already at ${at}`, why: null };
    return null;
  })();
  return {
    label: stop ? stop.label : `${now == null ? "Set stop at" : "Move stop to"} ${at}`, ready: !stop, why: stop?.why ?? null, draft: typed,
    preview: typed != null && r.ahead(typed) ? pnlAt({ side: risk.side, entry: r.entry, size: risk.size, price: typed, takerBps }) : null,
    breakeven: breakeven == null ? null : r.ahead(breakeven)
      ? { text: inputPrice(breakeven, tick), note: null }
      : { text: null, note: `Breakeven after fees is ${tickPrice(breakeven, tick)}. ${coin} isn’t past it yet.` },
    plan: stop ? null : /** @type {StopPlan} */ ({ symbol: row.symbol, side: risk.side, mode: modeOf(row), size: risk.size, price: typed }),
  };
}
export const STOP_HOW = "Closes the whole position at market when the mark price gets there.";
export const confirmStop = (p, tick) => `Confirm stop at ${tickPrice(p.price, tick)}`;
/** Does the second tap still mean what the button said? */
export const sameStop = (a, b) => !!a && !!b && ["symbol", "side", "mode", "price"].every((k) => a[k] === b[k]);

// ── The run ──
export const READ_TRIES = 5;
export const READ_WAIT_MS = 600;
const attempt = async (fn) => { try { return { reply: await fn(), error: null }; } catch (error) { return { reply: null, error }; } };

/** @param {StopPlan} plan @param {{ read(): Promise<any>, place(b: object): Promise<any>, edit(b: object): Promise<any>, wait(ms: number): Promise<void> }} io */
export async function runStop(plan, io) {
  const exits = async () => restingExits((await attempt(io.read)).reply, plan);
  const before = await exits();
  if (!before) return { plan, kind: "unread" };
  const todo = stopRequest(before, plan), base = { plan, how: todo.how, was: todo.was ?? null, others: todo.others };
  if (todo.how === "same" || todo.how === "pro") return { ...base, kind: todo.how };
  const sent = await attempt(() => (todo.how === "move" ? io.edit(todo.body) : io.place(todo.body)));
  const lost = !!sent.error && !answered(sent.error);
  if (!lost && (sent.error || sent.reply?.success !== true)) return { ...base, kind: "refused", why: errWords(sent.error || sent.reply) };
  for (let i = 0; i < READ_TRIES; i++) {
    await io.wait(READ_WAIT_MS);
    const now = await exits();
    if (now && stopRequest(now, plan).how === "same") return { ...base, kind: "set" };
  }
  return lost ? { ...base, kind: "unknown", why: errWords(sent.error) } : { ...base, kind: "accepted" };
}

/**
 * What happened, in words. "ok" = the stop is where you asked; "alarm" = it is not, or nobody can say.
 * @param {any} r @param {number|null} [tick] @returns {{ tone: "ok"|"alarm", text: string }}
 */
export function stopLine(r, tick = null) {
  const coin = coinLabel(r.plan.symbol), at = tickPrice(r.plan.price, tick), end = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);
  const rest = r.others > 0 ? " Your other TP / SL orders are still resting." : "";
  switch (r.kind) {
    case "set": return { tone: "ok", text: `Stop ${r.how === "move" && r.was != null ? "moved to" : "set at"} ${at}.${rest}` };
    case "same": return { tone: "ok", text: `Your stop is already at ${at}.` };
    case "accepted": return { tone: "ok", text: `Orderly took the stop at ${at}. It shows here once it’s resting.` };
    case "unread": return { tone: "alarm", text: `Nothing was sent: what’s already resting on ${coin} couldn’t be read. Try again.` };
    case "pro": return { tone: "alarm", text: `Nothing was sent. The TP / SL order on this ${coin} position can only be changed in Pro.` };
    case "refused": return { tone: "alarm", text: r.was != null ? `Your stop didn’t move. It’s still at ${tickPrice(r.was, tick)}. Orderly said: ${end(r.why)}` : `No stop was set. Orderly refused it: ${end(r.why)}` };
    default: return { tone: "alarm", text: `No answer from Orderly (${r.why}). The stop may or may not be at ${at}: check Open orders before you try again.` };
  }
}
