// ── The Bracket Ticket places the trade (borst 2026-12-11, proposal #4; PR 3 of 4: live execution) ──────────────────────
// The whole run, pure and tested (bracketExec.test.mjs). The component wires Orderly + the Lab in through `io`, so the
// order of the steps, every refusal and every word lives here, not in React:
//   0. the Lab signature, BEFORE anything is placed (the call posts after the fill without another wallet prompt;
//      declined = nothing placed);
//   1. this market's leverage, when it differs (refused = nothing placed);
//   2. the MARKET entry (ticketOrders.entry, PR 1's body). Refused = nothing placed. No answer at all (a network error)
//      = "may have reached Orderly": never called "nothing placed", never retried;
//   3. the fill, read back from Orderly's own order list (FILLED + its average price); cancelled / rejected with nothing
//      executed = nothing open; never read = UNCONFIRMED (the stop/target still goes on, the call does not post);
//   4. the ONE reduce-only position stop/target (ticketOrders.bracket, PR 1's body, exec's backstop shape), then read
//      back from Orderly's working algo orders. A fill already past a level = no bracket, said;
//   5. the graded call, only on a CONFIRMED fill: the traded levels, entry = the fill price (ticketCall).
// The one failure that can't be quiet: the entry filled and the stop/target didn't go on. That outcome is UNPROTECTED,
// worded with the market, side, size and fill, what was refused and what to do, plus a one-tap reduce-only close.
// Submit is gated here too (`submitGate`): every source read AND fresh, a side, nothing in flight, and once a run has
// started the ticket never re-arms itself (a second run = close and reopen the ticket, on purpose).

import { ticketOrders, ticketCall, TICKET_SOURCES, TICKET_TAG, TIME_STOP_H } from "./bracketTicket.mjs";
import { coinLabel } from "./ticker.mjs";
import { accountFresh } from "./priceFeedWatch.mjs";

/** How old a read may be before the ticket stops trusting it (submit off, said in words). */
export const STALE_MS = Object.freeze({ atr: 15 * 60_000, mark: 20_000, rules: 2 * 3_600_000 });
/** The newest hourly bar may be this old (the bar of the hour before last is fine; older = Orderly's bars stopped). */
export const BAR_STALE_MS = 3 * 3_600_000;
export const FILL_TRIES = 6;
export const FILL_WAIT_MS = 700;
export const BRACKET_TRIES = 2;
/** The confirm step lapses after this: its levels were for the mark it showed. */
export const CONFIRM_TTL_MS = 30_000;
const LIVE_ALGO = new Set(["NEW", "REPLACED", "PARTIAL_FILLED"]);

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** The plain words for a stale source (said beside the unread line, never mixed into it). */
export const STALE_WORDS = Object.freeze({
  atr: "the 4h ATR (Orderly’s hourly bars stopped updating)",
  mark: "the mark price (no fresh price from Orderly in the last 20 seconds)",
  rules: "this market’s order rules (read more than 2 hours ago)",
  balance: "your free collateral (Orderly’s account connection is down or silent for 15 seconds)",
  positions: "your open positions (Orderly’s account connection is down or silent for 15 seconds)",
});

/**
 * Which sources are stale right now. `readAt` = when each was last read (ms); `lastBarT` = the newest hourly bar's open
 * (SECONDS, as Orderly sends it); `ws` = the SDK's connection status ("connected" | "unstable" | "disconnected");
 * `privateAt` = the last message on Orderly's ACCOUNT socket (ms, priceFeedWatch.mjs feedTicks). "connected" alone isn't
 * proof: a phone that slept can hold a dead socket the SDK reports as up, so balance + positions also need a message
 * within ACCOUNT_FRESH_MS (borst 2026-12-20). Never heard from = stale (fail closed: this gates real money).
 * A source never read isn't "stale" (it's unread, said by the unread line).
 * @param {{ readAt?: { atr?: number, mark?: number, rules?: number }, lastBarT?: number | null, ws?: string, privateAt?: number, now?: number }} opts
 * @returns {string[]} keys of TICKET_SOURCES
 */
export function staleSources(opts) {
  const { readAt = {}, lastBarT = null, ws = "connected", privateAt = 0, now = Date.now() } = opts || {};
  const out = [];
  const old = (k) => num(readAt[k]) != null && now - num(readAt[k]) > STALE_MS[k];
  if (old("atr") || (num(lastBarT) != null && now - num(lastBarT) * 1000 > BAR_STALE_MS)) out.push("atr");
  if (old("mark")) out.push("mark");
  if (old("rules")) out.push("rules");
  if (ws !== "connected" || !accountFresh(now, num(privateAt) ?? 0)) out.push("balance", "positions");
  return out;
}

export function staleLine(keys) {
  if (!keys?.length) return null;
  return `Can’t submit: ${keys.map((k) => STALE_WORDS[k]).join(", ")}. Waiting for a fresh read.`;
}

/**
 * The place button. `ready` = ticketReadiness said yes (every source read, nothing blocks). The ticket never re-arms
 * after a run has started: `started` stays true until it is closed.
 * @param {{ ready: boolean, side: string | null, stale?: string[], inFlight?: boolean, started?: boolean, confirming?: boolean }} opts
 * @returns {{ enabled: boolean, label: string }}
 */
export function submitGate(opts) {
  const { ready, side, stale = [], inFlight = false, started = false, confirming = false } = opts;
  if (inFlight) return { enabled: false, label: "Placing… don’t close this panel" };
  if (started) return { enabled: false, label: "Placed · close the ticket to start another" };
  if (!side) return { enabled: false, label: "Pick a side first" };
  if (!ready || stale.length) return { enabled: false, label: "Place bracket · waiting on the reads above" };
  if (confirming) return { enabled: false, label: "Confirm below" };
  return { enabled: true, label: "Place bracket" };
}

/**
 * One run per ticket, taken synchronously (a ref, not React state: two taps in the same frame both see the old state).
 * `take()` = true once; a second take while the first runs, or after it, = false. The ticket never re-arms itself.
 */
export function submitLock() {
  let busy = false, used = false;
  return {
    take() { if (busy || used) return false; busy = true; used = true; return true; },
    release() { busy = false; },
    get busy() { return busy; },
    get used() { return used; },
  };
}

/**
 * The run as it will happen, for the confirm step. `plan` = { coin, symbol, side, qty, stop, target, leverage,
 * currentLeverage, entryText, stopText, targetText, liqText }; `est` = the liquidation estimate for this exact order
 * (bracketLiqEst.mjs): a price, "none" (nothing to be liquidated at) or "unread". Unread BLOCKS: a stop that can't be
 * checked against liquidation is not placed (2026-12-23; it used to read "no estimate" and go through).
 * @returns {{ lines: string[], liq: string, blocked: string|null }}
 */
export function confirmLines(plan, est) {
  const coin = coinLabel(plan.coin || plan.symbol);
  const buy = plan.side === "LONG";
  const lines = [];
  if (num(plan.currentLeverage) !== num(plan.leverage)) lines.push(`Set ${coin} leverage to ${plan.leverage}× first (now ${num(plan.currentLeverage) ?? "unread"}${num(plan.currentLeverage) ? "×" : ""}).`);
  lines.push(`Market ${buy ? "buy" : "sell"} ${plan.qty} ${coin} at about ${plan.entryText} (the mark; the fill may differ).`);
  lines.push(`Then one stop at ${plan.stopText} and one target at ${plan.targetText} on Orderly, each closing the whole position.`);
  lines.push(`Then a permanent public call: ${coin} ${plan.side}, entry = your fill, the same stop and target, ${TIME_STOP_H}h time stop. A posted call can’t be deleted.`);
  lines.push("Your wallet may ask for your Lab signature first (once a day) so the call can post. Nothing is placed until it’s signed.");
  const liq = est?.state === "price" ? num(est.price) : null;
  const stop = num(plan.stop);
  let liqLine, blocked = null;
  if (est?.state === "none") liqLine = "No liquidation price on this order: your collateral covers it as your account stands now.";
  else if (liq == null || !(liq > 0)) {
    liqLine = `No liquidation estimate yet: couldn’t read ${est?.missing?.length ? est.missing.join(", ") : "what it needs"}.`;
    blocked = "The stop can’t be checked against liquidation until that reads, so nothing can be placed yet.";
  } else {
    liqLine = `Orderly’s liquidation estimate for this order: ${plan.liqText ?? liq}.`;
    if (stop != null && (buy ? stop <= liq : stop >= liq)) {
      blocked = "Your stop is past Orderly’s liquidation estimate: liquidation would come first. Lower the risk or add collateral.";
    }
  }
  return { lines, liq: liqLine, blocked };
}

/** The reduce-only market order that closes the position this ticket opened (the one-tap close). */
export function closeOrder({ symbol, side, qty }) {
  return { symbol, order_type: "MARKET", side: side === "LONG" ? "SELL" : "BUY", order_quantity: qty, reduce_only: true, order_tag: TICKET_TAG };
}

/** A failure's message in plain words (Orderly's own message when it gave one). */
export function errWords(e) {
  if (!e) return "no answer";
  if (typeof e === "string") return e;
  const m = e.message || e.msg;
  return m ? String(m) : "no answer";
}
/** Did Orderly ANSWER and refuse (an HTTP error with a status / code), or did no answer come back at all? */
const answered = (e) => !!e && (num(e.status) != null || num(e.code) != null);

/** The order id from a POST /v1/order reply, or null. */
export function orderIdFrom(reply) {
  if (!reply || reply.success !== true) return null;
  const id = num(reply.data?.order_id);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Our entry, read back from a GET /v1/orders reply.
 * @returns {null | { state: "filled"|"partial"|"working"|"dead", price: number|null, qty: number }} null = unreadable
 */
export function entryFrom(reply, orderId) {
  if (!reply || reply.success !== true || !Array.isArray(reply.data?.rows)) return null;
  const row = reply.data.rows.find((r) => r && num(r.order_id) === num(orderId));
  if (!row) return { state: "working", price: null, qty: 0 };
  const st = String(row.status || "").toUpperCase();
  const qty = num(row.executed_quantity ?? row.executed ?? row.total_executed_quantity) ?? 0;
  const px = num(row.average_executed_price);
  const price = px > 0 ? px : null;
  if (st === "FILLED" && price) return { state: "filled", price, qty: qty > 0 ? qty : num(row.quantity ?? row.order_quantity) ?? 0 };
  if (st === "PARTIAL_FILLED") return { state: "partial", price, qty };
  if (["CANCELLED", "REJECTED", "COMPLETED"].includes(st)) return qty > 0 && price ? { state: "filled", price, qty } : { state: "dead", price: null, qty: 0 };
  return { state: "working", price, qty };
}

/**
 * Is our stop/target resting? From a GET /v1/algo/orders reply: a working POSITIONAL_TP_SL on this market whose STOP_LOSS
 * child sits at exactly our stop (the SDK's own match, as exec's restingBackstop).
 * @returns {null | boolean} null = unreadable (never guessed)
 */
export function bracketResting(reply, { symbol, stop }) {
  if (!reply || reply.success !== true || !Array.isArray(reply.data?.rows)) return null;
  return reply.data.rows.some((o) => {
    if (!o || o.symbol !== symbol || o.algo_type !== "POSITIONAL_TP_SL") return false;
    const st = String(o.root_algo_status ?? o.algo_status ?? "").toUpperCase();
    if (!LIVE_ALGO.has(st)) return false;
    const sl = Array.isArray(o.child_orders) ? o.child_orders.find((c) => c && c.algo_type === "STOP_LOSS") : null;
    return num(sl?.trigger_price) === num(stop);
  });
}

/** Is the fill strictly between the stop and the target (else the bracket would fire at once or never protect)? */
export function fillInside({ side, price, stop, target }) {
  const p = num(price);
  return side === "LONG" ? p > num(stop) && p < num(target) : p < num(stop) && p > num(target);
}

async function attempt(fn) {
  try { return { reply: await fn() }; } catch (e) { return { error: e }; }
}

/**
 * The whole run. `io` = {
 *   labAuth(): Promise<{ ok: boolean, error?: string }>,
 *   setLeverage(lev): Promise<reply>, placeOrder(body): Promise<reply>, readOrders(): Promise<reply>,
 *   placeAlgo(body): Promise<reply>, readAlgo(): Promise<reply>, postCall(call): Promise<{ ok: boolean, error?: string }>,
 *   wait(ms): Promise<void>, now(): number, onStep?(key, words)
 * }. Replies are Orderly's raw envelopes ({ success, data, message }); a throw = no reply or an HTTP refusal.
 * @returns {Promise<object>} the outcome (outcomeView words it)
 */
export async function runBracket(plan, io) {
  const step = (key, words) => { try { io.onStep?.(key, words); } catch { /* display only */ } };
  const { symbol, side, qty, stop, target } = plan;
  const orders = ticketOrders({ symbol, side, qty, stop, target });
  const base = { symbol, coin: coinLabel(plan.coin || symbol), side, qty, stop, target };

  // 0 · the Lab signature first, so nothing is placed that can't become a call
  step("sign", "Asking your wallet for the Lab signature…");
  const auth = await io.labAuth().catch((e) => ({ ok: false, error: errWords(e) }));
  if (!auth?.ok) return { ...base, kind: "not_placed", stage: "signature", why: auth?.error || "The Lab signature wasn’t given." };

  // 1 · this market's leverage
  if (num(plan.currentLeverage) !== num(plan.leverage)) {
    step("leverage", `Setting ${base.coin} leverage to ${plan.leverage}×…`);
    const r = await attempt(() => io.setLeverage(plan.leverage));
    if (r.error || r.reply?.success === false) {
      return { ...base, kind: "not_placed", stage: "leverage", why: errWords(r.error || r.reply) };
    }
  }

  // 2 · the entry
  step("entry", `Placing the market ${side === "LONG" ? "buy" : "sell"}…`);
  const e = await attempt(() => io.placeOrder(orders.entry));
  if (e.error && !answered(e.error)) return { ...base, kind: "entry_unknown", why: errWords(e.error) };
  if (e.error || e.reply?.success !== true) return { ...base, kind: "not_placed", stage: "entry", why: errWords(e.error || e.reply) };
  const orderId = orderIdFrom(e.reply);

  // 3 · the fill, from Orderly's own order list
  step("fill", "Reading your fill from Orderly…");
  let fill = null, readable = false;
  for (let i = 0; i < FILL_TRIES && orderId; i++) {
    if (i) await io.wait(FILL_WAIT_MS);
    const r = await attempt(() => io.readOrders());
    const got = r.error ? null : entryFrom(r.reply, orderId);
    if (got) readable = true;
    if (got?.state === "filled") { fill = got; break; }
    if (got?.state === "dead") return { ...base, kind: "not_filled", orderId };
    if (got?.state === "partial" && i === FILL_TRIES - 1 && got.qty > 0 && got.price) fill = got;
  }
  const confirmed = !!fill;
  const outcome = { ...base, orderId, fill, confirmed, readable };

  // 4 · the stop/target, unless the fill is already past one of them
  if (confirmed && !fillInside({ side, price: fill.price, stop, target })) {
    return { ...outcome, kind: "unprotected", bracket: { placed: false, why: "the fill landed past your stop or target, so a stop/target there would fire at once" }, call: { posted: false, why: "the fill is outside its own levels" } };
  }
  step("bracket", "Placing your stop and target…");
  let placed = false, why = null;
  for (let i = 0; i < BRACKET_TRIES && !placed; i++) {
    if (i) await io.wait(FILL_WAIT_MS);
    const b = await attempt(() => io.placeAlgo(orders.bracket));
    if (!b.error && b.reply?.success === true) placed = true;
    else why = errWords(b.error || b.reply);
  }
  step("verify", "Checking the stop and target rest on Orderly…");
  const check = await attempt(() => io.readAlgo());
  const resting = check.error ? null : bracketResting(check.reply, { symbol, stop });
  // a refused place whose order is in fact resting (a lost reply) counts as placed
  const bracket = resting === true ? { placed: true, verified: true }
    : placed ? { placed: true, verified: false }
      : { placed: false, why: why || "no answer" };

  // 5 · the call, on a confirmed fill only
  let call = { posted: false, why: "the fill couldn’t be confirmed, so no call was posted" };
  if (confirmed) {
    step("call", "Posting your graded call…");
    const c = ticketCall({ symbol, side, entry: fill.price, stop, target, qty: fill.qty, leverage: plan.leverage, now: io.now() });
    if (!c.ok) call = { posted: false, why: c.reason };
    else {
      const p = await io.postCall(c.call).catch((err) => ({ ok: false, error: errWords(err) }));
      call = p?.ok ? { posted: true, id: c.call.id } : { posted: false, why: p?.error || "the save didn’t go through" };
    }
  }

  if (!bracket.placed) return { ...outcome, kind: confirmed ? "unprotected" : "unconfirmed_unprotected", bracket, call };
  if (!confirmed) return { ...outcome, kind: "unconfirmed", bracket, call };
  return { ...outcome, kind: bracket.verified ? "done" : "unverified", bracket, call };
}

/**
 * The outcome in plain words. `fmt(price)` prints a price at the market's step.
 * @returns {{ tone: "ok"|"alarm"|"info", title: string, lines: string[], close: { qty: number, label: string } | null }}
 */
export function outcomeView(o, fmt = (p) => `$${p}`) {
  const sideWord = o.side === "LONG" ? "long" : "short";
  const callLine = (c) => (c?.posted ? "Your graded call is posted (Lab and /proof grade it from public prices)." : `No call was posted: ${c?.why || "not reached"}.`);
  switch (o.kind) {
    case "not_placed": {
      const at = { signature: "The Lab signature wasn’t given", leverage: `Orderly refused the leverage change on ${o.coin}`, entry: `Orderly refused the entry on ${o.coin}` }[o.stage] || "Stopped";
      return { tone: "info", title: "Nothing was placed.", lines: [`${at}: ${o.why}.`, "No order is open from this ticket."], close: null };
    }
    case "entry_unknown":
      return {
        tone: "alarm", title: `CHECK YOUR ${o.coin} POSITION NOW.`,
        lines: [`The entry got no answer from Orderly (${o.why}). It may still have reached Orderly and filled, with no stop or target.`, "Open Positions on the Trade page before trying again. Don’t press place twice."],
        close: null,
      };
    case "not_filled":
      return { tone: "info", title: "The entry didn’t fill. Nothing is open.", lines: ["Orderly cancelled or rejected the market order with nothing executed. No stop/target was placed and no call was posted."], close: null };
    case "unprotected": {
      const pos = `${sideWord} ${o.fill.qty} ${o.coin} (filled at ${fmt(o.fill.price)})`;
      return {
        tone: "alarm", title: `UNPROTECTED POSITION: ${o.coin} ${o.side} HAS NO STOP.`,
        lines: [
          `Your ${pos} is OPEN on Orderly with NO stop and NO target.`,
          `What failed: the stop/target order (stop ${fmt(o.stop)}, target ${fmt(o.target)}) ${o.bracket?.why ? `was not placed: ${o.bracket.why}` : "was not placed"}.`,
          "Act now: close it below, or set a stop on the Trade page.",
          callLine(o.call),
        ],
        close: { qty: o.fill.qty, label: `Close ${o.fill.qty} ${o.coin} now (market, reduce-only)` },
      };
    }
    case "unconfirmed_unprotected":
      return {
        tone: "alarm", title: `CHECK YOUR ${o.coin} POSITION NOW: IT MAY HAVE NO STOP.`,
        lines: [
          `Orderly took the ${sideWord} entry for ${o.qty} ${o.coin}, but the fill couldn’t be read back, and the stop/target order (stop ${fmt(o.stop)}, target ${fmt(o.target)}) was not placed: ${o.bracket?.why || "no answer"}.`,
          "If the position is open it has NO stop. Close it below, or set a stop on the Trade page.",
          callLine(o.call),
        ],
        close: { qty: o.qty, label: `Close ${o.qty} ${o.coin} now (market, reduce-only)` },
      };
    case "unconfirmed":
      return {
        tone: "info", title: "Stop and target placed. The fill couldn’t be read back.",
        lines: [`Orderly took the entry and the stop/target (stop ${fmt(o.stop)}, target ${fmt(o.target)}) went on${o.bracket?.verified ? " and rests on Orderly" : ""}. Check Positions for the fill.`, callLine(o.call)],
        close: null,
      };
    case "unverified":
      return {
        tone: "info", title: `Filled: ${sideWord} ${o.fill.qty} ${o.coin} at ${fmt(o.fill.price)}.`,
        lines: [`Orderly accepted the stop at ${fmt(o.stop)} and target at ${fmt(o.target)}, but the ticket couldn’t see them resting yet. Check Orders on the Trade page.`, callLine(o.call)],
        close: null,
      };
    case "done":
      return {
        tone: "ok", title: `Placed: ${sideWord} ${o.fill.qty} ${o.coin} at ${fmt(o.fill.price)}.`,
        lines: [`Stop ${fmt(o.stop)} and target ${fmt(o.target)} rest on Orderly and close the whole position.`, callLine(o.call), `Orderly has no time stop: at ${TIME_STOP_H}h the call is graded and the position stays open until you close it.`],
        close: null,
      };
    default:
      return { tone: "info", title: "Stopped.", lines: [], close: null };
  }
}

/** The run threw somewhere unexpected (a bug, not an Orderly answer): an entry may be open, so it's an alarm. */
export function brokenRunView(coin, why) {
  return {
    tone: "alarm", title: `CHECK YOUR ${coinLabel(coin)} POSITION NOW.`,
    lines: [`The ticket stopped partway (${errWords(why)}). An entry may already be open on Orderly without its stop or target.`, "Open Positions and Orders on the Trade page before trying again."],
    close: null,
  };
}

/** The close button's result in words. */
export function closeResult(reply, error, { coin, qty }) {
  if (!error && reply?.success === true) return `Close sent: Orderly accepted a reduce-only market order for ${qty} ${coin}. Check Positions to see it flat.`;
  return `The close didn’t go through (${errWords(error || reply)}). Close ${coin} on the Trade page now.`;
}

export { TICKET_SOURCES };
