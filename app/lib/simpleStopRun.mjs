// ── The stop / take profit box and what its buttons do (borst 2026-12-23). Rules in simpleStop.mjs; this half loads with the box ──
// Pure, tested (simpleStop.test.mjs, simpleProfit.test.mjs, trailStop.test.mjs).

import { answered, errWords } from "./orderReply.mjs";
import { restingExit } from "./riskDesk.mjs";
import { exitsOf, pnlAt, readPosition, removeRequest, stopRequest, trailText } from "./simpleStop.mjs";
import { snap, TP_PCTS } from "./simpleTicket.mjs";
import { coinLabel } from "./ticker.mjs";
import { inputPrice, tickPrice } from "./tickPrice.mjs";
import { modeOf, trailLevel, trailOn } from "./trailStop.mjs";

/** @typedef {import("./simpleStop.mjs").StopPlan} StopPlan */
/** @typedef {import("./simpleStop.mjs").TrailPlan} TrailPlan */

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** The whole of GET /v1/algo/orders, or null = unread (a page that isn't the whole list is unread). */
function allRows(reply) {
  const rows = reply?.success === true && Array.isArray(reply.data?.rows) ? reply.data.rows : null;
  return !rows || num(reply.data.meta?.total) > rows.length ? null : rows;
}
/** The TP / SL orders working on this position. null = unread. */
export function restingExits(reply, { symbol, mode }) {
  const rows = allRows(reply);
  return rows && exitsOf(rows, { symbol, mode });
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
/**
 * The same box for a take profit. The chips are a move of the PRICE from your entry, as the ticket's are; one the price has
 * already passed can't be tapped. `resting` = there is one to take off.
 * @param {any} row @param {{ tick?: number|null, takerBps?: number|null, text?: string, waiting?: string|null }} [o]
 */
export function profitBox(row, { tick = null, takerBps = null, text = "", waiting = null } = {}) {
  const r = readPosition(row, { tick, takerBps });
  if (!r) return { label: "Reading your position…", ready: false, plan: null, why: null, preview: null, chips: [], resting: null, draft: null };
  const { risk } = r, coin = coinLabel(row.symbol), long = risk.side === "LONG", dir = long ? 1 : -1;
  const typed = num(text) > 0 && num(tick) > 0 ? snap(text, tick, Math.round) || null : null;
  const past = (p) => (p - risk.mark) * dir > 0, now = restingExit(row, risk.size, "tp").price, at = tickPrice(typed, tick);
  const stop = (() => {
    if (waiting) return { label: waiting, why: null };
    if (!(num(tick) > 0)) return { label: `Reading ${coin}’s order rules…`, why: null };
    if (typed == null) return { label: "Enter a take profit price", why: null };
    if (!past(typed)) return { label: `Take profit is ${long ? "below" : "above"} the price`, why: `A ${long ? "long" : "short"}’s take profit sits ${long ? "above" : "below"} the price, ${tickPrice(risk.mark, tick)} now.` };
    if (typed === now) return { label: `Already at ${at}`, why: null };
    return null;
  })();
  const plan = (price) => /** @type {StopPlan} */ ({ symbol: row.symbol, side: risk.side, mode: modeOf(row), size: risk.size, price, exit: "TP" });
  return {
    label: stop ? stop.label : `${now == null ? "Set" : "Move"} take profit ${now == null ? "at" : "to"} ${at}`, ready: !stop, why: stop?.why ?? null, draft: typed,
    preview: typed != null && past(typed) ? pnlAt({ side: risk.side, entry: r.entry, size: risk.size, price: typed, takerBps }) : null,
    chips: r.entry > 0 && num(tick) > 0 ? TP_PCTS.map((pct) => {
      const price = snap(r.entry * (1 + (dir * pct) / 100), tick, Math.round);
      return { pct, text: inputPrice(price, tick), on: price === typed, off: !(price > 0) || !past(price), say: `Take profit ${pct}% ${long ? "above" : "below"} your entry price` };
    }) : [],
    resting: now != null && !waiting ? plan(now) : null,
    plan: stop ? null : plan(typed),
  };
}

// ── The trailing stop: Orderly's own TRAILING_STOP order, so it keeps working with this page closed ──
/** Orderly's own limits on a percent (its SDK refuses the rest); dollars have none under the price itself. */
export const TRAIL_MIN_PCT = 0.1;
export const TRAIL_MAX_PCT = 5;
export const TRAIL_PCTS = Object.freeze([1, 2, 3, 5]); // the ones Pro offers
const trailHere = (rows, p) => trailOn(rows, { symbol: p.symbol, long: p.side === "LONG", size: p.size, mode: p.mode, mark: p.mark });
/** Would a trail this far behind the high (or low) already be hit? */
const hitNow = (long, best, trail, mark) => (mark - trailLevel(long, best, trail)) * (long ? 1 : -1) <= 0;
/** The distance as Orderly takes it, in the text its SDK sends: a rate where 0.02 = 2%, or dollars. */
const callback = ({ by, n, tick }) => (by === "pct" ? { callback_rate: String(parseFloat((n / 100).toFixed(6))) } : { callback_value: inputPrice(n, tick) });

/**
 * What setting this trailing stop means, given what is resting. One that rests is edited in place, so the high it hangs from is kept
 * and the position is never without it. Percent stays percent: Orderly's own screens never turn one into the other by an edit.
 * @param {any[]} rows @param {TrailPlan} p
 * @returns {{ how: "place"|"move"|"same"|"tight"|"unit", body?: any, was?: string|null, others: number, sized?: boolean }}
 */
export function trailRequest(rows, p) {
  const t = trailHere(rows, p), long = p.side === "LONG";
  if (!t) return { how: "place", was: null, others: 0, sized: true, body: { symbol: p.symbol, algo_type: "TRAILING_STOP", type: "MARKET", trigger_price_type: "MARK_PRICE", quantity: p.size, side: long ? "SELL" : "BUY", reduce_only: true, margin_mode: p.mode, ...callback(p) } };
  const base = { was: trailText(t, p.tick), others: t.others };
  if (t.by !== p.by) return { how: "unit", ...base };
  if (t.n === p.n && t.covers) return { how: "same", ...base };
  if (t.best != null && hitNow(long, t.best, p, p.mark)) return { how: "tight", ...base };
  return { how: "move", ...base, sized: !t.covers, body: { order_id: t.id, ...callback(p), ...(t.covers ? {} : { quantity: p.size }), margin_mode: p.mode } };
}

/**
 * The trailing stop box: a distance in percent or dollars, and where that puts the stop right now.
 * @param {any} row @param {{ tick?: number|null, takerBps?: number|null, text?: string, by?: "pct"|"usd", waiting?: string|null, orders?: any[]|null }} [o]
 */
export function trailBox(row, { tick = null, takerBps = null, text = "", by = "pct", waiting = null, orders = null } = {}) {
  const r = readPosition(row, { tick, takerBps });
  const none = { ready: false, plan: null, why: null, preview: null, chips: [], resting: null, draft: null, note: null, by, locked: null };
  if (!r) return { ...none, label: "Reading your position…" };
  const { risk } = r, coin = coinLabel(row.symbol), long = risk.side === "LONG", hang = long ? "under" : "over", top = long ? "high" : "low";
  const at = { symbol: row.symbol, side: risk.side, mode: modeOf(row), size: risk.size, mark: risk.mark };
  const t = orders ? trailHere(orders, /** @type {any} */ (at)) : null, unit = t?.by ?? by;
  const best = t ? t.best : risk.mark; // null = made in Pro and still waiting for its start price
  const typed = !(num(text) > 0) || !(num(tick) > 0) ? null : unit === "usd" ? snap(text, tick, Math.round) || null : num(text);
  const trail = typed == null ? null : { by: unit, n: typed }, said = trail && trailText(trail, tick);
  const inRange = trail != null && (unit === "pct" ? typed >= TRAIL_MIN_PCT && typed <= TRAIL_MAX_PCT : typed < risk.mark);
  const tight = inRange && best != null && hitNow(long, best, trail, risk.mark), level = inRange && !tight && best != null ? trailLevel(long, best, trail) : null;
  const stop = (() => {
    if (waiting) return { label: waiting, why: null };
    if (!(num(tick) > 0)) return { label: `Reading ${coin}’s order rules…`, why: null };
    if (!orders) return { label: "Reading your open orders…", why: null };
    if (trail == null) return { label: "Enter how far behind", why: null };
    if (!inRange) return unit === "pct" ? { label: `A trail is ${TRAIL_MIN_PCT}% to ${TRAIL_MAX_PCT}%`, why: `Those are Orderly’s limits.${typed > TRAIL_MAX_PCT ? ` For a wider one, ${t ? "remove this one, then " : ""}switch to $.` : ""}` } : { label: "That’s the whole price", why: `${coin} is at ${tickPrice(risk.mark, tick)}.` };
    if (tight) return { label: "Too tight right now", why: `${coin} is already that far ${hang} its ${tickPrice(best, tick)} ${top}, so this would close you at once.` };
    if (t?.n === typed && t.covers) return { label: `Already trailing by ${said}`, why: null };
    return null;
  })();
  const pnl = level == null ? null : pnlAt({ side: risk.side, entry: r.entry, size: risk.size, price: level, takerBps });
  const plan = (/** @type {import("./trailStop.mjs").Trail} */ x) => /** @type {TrailPlan} */ ({ ...at, by: x.by, n: x.n, tick, exit: "TRAIL" });
  const notes = [
    t && !t.started ? `It starts once the price reaches ${tickPrice(t.from, tick)}, as set in Pro.` : null,
    level != null && risk.liq != null && (level - risk.liq) * (long ? 1 : -1) <= 0 ? `Liquidation comes first for now, at about ${tickPrice(risk.liq, tick)}.` : null,
    risk.stop.kind === "full" ? `Your stop at ${tickPrice(risk.stop.price, tick)} stays too: whichever is hit first closes the position.` : null,
  ];
  return {
    label: stop ? stop.label : !t ? `Set ${said} trailing stop` : t.n === typed ? "Trail the whole position" : `Move trailing stop to ${said}`,
    ready: !stop, why: stop?.why ?? null, draft: level, by: unit,
    locked: t ? `Set in ${unit === "pct" ? "percent" : "dollars"}. To change that, remove it first.` : null,
    preview: pnl && { ...pnl, lead: `${t ? "Moves to" : "Starts at"} ${tickPrice(level, tick)} and follows ${coin} ${long ? "up, never down" : "down, never up"}. Closing there leaves about ` },
    note: notes.filter(Boolean).join(" ") || null,
    chips: num(tick) > 0 ? TRAIL_PCTS.map((pct) => {
      const n = unit === "pct" ? pct : snap((risk.mark * pct) / 100, tick, Math.round);
      return { pct, text: unit === "pct" ? String(pct) : inputPrice(n, tick), on: n === typed, off: !(n > 0) || (best != null && hitNow(long, best, { by: unit, n }, risk.mark)), say: unit === "pct" ? `Trail ${pct}% behind` : `Trail ${pct}% of the price behind, in dollars` };
    }) : [],
    resting: t && !waiting ? plan(t) : null,
    plan: stop || !trail ? null : plan(trail),
  };
}

const nameOf = (p) => (p.exit === "TP" ? "take profit" : p.exit === "TRAIL" ? "trailing stop" : "stop");
export const STOP_HOW = "Closes the whole position at market when the mark price gets there.";
export const trailHow = (long) => `Rests at Orderly behind the ${long ? "highest" : "lowest"} mark price from now on. Closes the whole position at market when the price comes back that far.`;
/** Where the exit sits, or how far behind it trails. @param {StopPlan|TrailPlan} p */
const whereOf = (p, tick) => (p.exit === "TRAIL" ? trailText(p, tick) : tickPrice(p.price, tick));
export const confirmStop = (p, tick) => `Confirm ${p.exit === "TRAIL" ? `${whereOf(p, tick)} trailing stop` : `${nameOf(p)} at ${whereOf(p, tick)}`}`;
/** Does the second tap still mean what the button said? */
export const sameStop = (a, b) => !!a && !!b && ["symbol", "side", "mode", "price", "exit", "by", "n"].every((k) => a[k] === b[k]);

// ── The run ──
export const READ_TRIES = 5;
export const READ_WAIT_MS = 600;
/** What each exit reads, and what it asks for. @type {(p: StopPlan|TrailPlan) => { read(reply: any): any[]|null, set(rows: any[]): any, off(rows: any[]): any }} */
const kindOf = (p) => (p.exit === "TRAIL"
  ? { read: allRows, set: (rows) => trailRequest(rows, p), off: (rows) => { const t = trailHere(rows, p); return t ? { how: "cancel", id: t.id } : { how: "gone" }; } }
  : { read: (reply) => restingExits(reply, p), set: (rows) => stopRequest(rows, p), off: (rows) => removeRequest(rows, p) });
const attempt = async (fn) => { try { return { reply: await fn(), error: null }; } catch (error) { return { reply: null, error }; } };

/** @param {StopPlan|TrailPlan} plan @param {{ read(): Promise<any>, place(b: object): Promise<any>, edit(b: object): Promise<any>, wait(ms: number): Promise<void> }} io */
export async function runStop(plan, io) {
  const kind = kindOf(plan), exits = async () => kind.read((await attempt(io.read)).reply);
  const before = await exits();
  if (!before) return { plan, kind: "unread" };
  const todo = kind.set(before), base = { plan, how: todo.how, was: todo.was ?? null, others: todo.others, sized: todo.sized === true };
  if (["same", "pro", "tight", "unit"].includes(todo.how)) return { ...base, kind: todo.how };
  const sent = await attempt(() => (todo.how === "move" ? io.edit(todo.body) : io.place(todo.body)));
  const lost = !!sent.error && !answered(sent.error);
  if (!lost && (sent.error || sent.reply?.success !== true)) return { ...base, kind: "refused", why: errWords(sent.error || sent.reply) };
  for (let i = 0; i < READ_TRIES; i++) {
    await io.wait(READ_WAIT_MS);
    const now = await exits();
    if (now && kind.set(now).how === "same") return { ...base, kind: "set" };
  }
  return lost ? { ...base, kind: "unknown", why: errWords(sent.error) } : { ...base, kind: "accepted" };
}

/**
 * Takes the exit off, and nothing else. @param {StopPlan|TrailPlan} plan
 * @param {{ read(): Promise<any>, edit(b: object): Promise<any>, cancel(id: number, symbol: string): Promise<any>, wait(ms: number): Promise<void> }} io
 */
export async function runRemove(plan, io) {
  const kind = kindOf(plan), exits = async () => kind.read((await attempt(io.read)).reply);
  const before = await exits();
  if (!before) return { plan, kind: "unread" };
  const todo = kind.off(before), base = { plan, how: todo.how };
  if (todo.how === "gone" || todo.how === "pro") return { ...base, kind: todo.how === "pro" ? "pro" : "removed" };
  const sent = await attempt(() => (todo.how === "off" ? io.edit(todo.body) : io.cancel(/** @type {number} */ (todo.id), plan.symbol)));
  const lost = !!sent.error && !answered(sent.error);
  if (!lost && (sent.error || sent.reply?.success !== true)) return { ...base, kind: "kept", why: errWords(sent.error || sent.reply) };
  for (let i = 0; i < READ_TRIES; i++) {
    await io.wait(READ_WAIT_MS);
    const now = await exits();
    const left = now && kind.off(now);
    if (left?.how === "gone") return { ...base, kind: "removed" };
    if (left && plan.exit === "TRAIL" && left.id !== todo.id) return { ...base, kind: "removed", more: true };
  }
  return lost ? { ...base, kind: "removeUnknown", why: errWords(sent.error) } : { ...base, kind: "removing" };
}

/**
 * What happened, in words. "ok" = the stop is where you asked; "alarm" = it is not, or nobody can say.
 * @param {any} r @param {number|null} [tick] @returns {{ tone: "ok"|"alarm", text: string }}
 */
export function stopLine(r, tick = null) {
  const coin = coinLabel(r.plan.symbol), at = whereOf(r.plan, tick), was = typeof r.was === "number" ? tickPrice(r.was, tick) : r.was, end = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);
  const name = nameOf(r.plan), Name = name[0].toUpperCase() + name.slice(1), rest = r.others > 0 ? ` Your other ${r.plan.exit === "TRAIL" ? "trailing stops" : "TP / SL orders"} are still resting.` : "";
  // an order with a size of its own doesn't grow with the position
  const covers = r.sized ? ` It covers ${r.plan.size.toLocaleString("en-US", { maximumFractionDigits: 8 })} ${coin}: set it again if you add to the position.` : "";
  switch (r.kind) {
    case "set": return { tone: "ok", text: `${Name} ${r.how === "move" && r.was != null ? "moved to" : "set at"} ${at}.${covers}${rest}` };
    case "same": return { tone: "ok", text: `Your ${name} is already at ${at}.` };
    case "accepted": return { tone: "ok", text: `Orderly took the ${name} at ${at}. It shows here once it’s resting.` };
    case "unread": return { tone: "alarm", text: `Nothing was sent: what’s already resting on ${coin} couldn’t be read. Try again.` };
    case "pro": return { tone: "alarm", text: `Nothing was sent. The TP / SL order on this ${coin} position can only be changed in Pro.` };
    case "tight": return { tone: "alarm", text: `Nothing was sent: ${coin} has already come back ${at}, so it would have closed you at once.` };
    case "unit": return { tone: "alarm", text: `Nothing was sent. The trailing stop resting on ${coin} is ${was} behind: remove it before you set one in ${r.plan.by === "pct" ? "percent" : "dollars"}.` };
    case "refused": return { tone: "alarm", text: r.was != null ? `Your ${name} didn’t move. It’s still at ${was}. Orderly said: ${end(r.why)}` : `No ${name} was set. Orderly refused it: ${end(r.why)}` };
    case "removed": return { tone: "ok", text: `${Name} removed.${r.more ? " Another one is still resting." : ""}` };
    case "removing": return { tone: "ok", text: `Orderly took it. The ${name} leaves here once it’s off.` };
    case "kept": return { tone: "alarm", text: `Your ${name} is still there. Orderly said: ${end(r.why)}` };
    case "removeUnknown": return { tone: "alarm", text: `No answer from Orderly (${r.why}). The ${name} may or may not still be there: check Open orders before you try again.` };
    default: return { tone: "alarm", text: `No answer from Orderly (${r.why}). The ${name} may or may not be at ${at}: check Open orders before you try again.` };
  }
}
