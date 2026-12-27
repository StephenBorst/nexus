// ── The exchange-side backstop stop (docs/research/live-plan-level-reclaim.md §5, item 2) ──────────
// exec's own stop lives in this worker: checked once a minute, closed at market. If the worker stalls
// (an outage, a stuck cron, an expired key), an open live position has no stop at all. So each LIVE
// entry also rests a reduce-only stop on Orderly, WIDER than the agent's own (1.5× the stop
// distance from the entry). In normal operation it is never hit: exec's stop closes first. It only
// catches a stalled worker. Every exit exec makes cancels it.
//
// The order is Orderly's own "position TP/SL" with a stop-loss child only, built field for field the
// way @orderly.network/hooks 3.4.0 builds it (TPSLPositionOrderCreator, FULL position): algo_type
// POSITIONAL_TP_SL, child STOP_LOSS / CLOSE_POSITION / MARK_PRICE trigger, reduce_only. A positional
// stop closes whatever is left of the position, so partial take-profits need no resize.
//
// Required since 2026-12-24 (borst): a live position keeps running only once this stop is CONFIRMED on Orderly (attachStop:
// placed, then read back). If it can't be confirmed in a few quick tries, exec closes the position at market.
//
// DCA positions get one too since then: beyond the whole ladder, 1.5× the distance to exec's own final stop (dcaStopPct),
// so it never fires while the ladder is still averaging.
//
// Not covered, on purpose (stated so nobody assumes otherwise):
//   - The trail and breakeven don't move it: it stays at its entry level. It is a stalled-worker net,
//     not a second copy of the exit logic.
//   - A position TP/SL the owner set themselves takes the slot (Orderly keeps one per market + side).
//     exec records it as `foreign`, never places a second one and never cancels it (restingBackstop).
// A position the backstop closed is booked like any other (2026-12-26): its fill is read from Orderly (outsideClose.mjs) and it
// counts in the daily loss limit, the losing streak and the ledger, reason SL.
// Pure; tests: backstop.test.mjs.

export const BACKSTOP_MULT = 1.5;
export const BACKSTOP_MAX_TRIES = 5;       // quick attempts to get the stop confirmed before the position is closed
export const STOP_WAITS_MS = [250, 500, 1000, 1500]; // between them (reads are quick; a placement also keeps STOP_POST_GAP_MS)
export const STOP_POST_GAP_MS = 1100;      // Orderly takes ONE POST /v1/algo/order a second
export const STOP_CHECK_MS = 3 * 60_000;   // an open position's stop is looked for again this often
export const STOP_UNREAD_ALERT_MS = 15 * 60_000; // a list that can't be read for this long is said once
export const STOP_DEADLINE_MS = 20_000;    // and never longer than this in all, however slowly Orderly answers
export const BACKSTOP_CLEANUP_TRIES = 10;  // cancel attempts on a stale one before it is dropped (owner told)

/** Statuses the SDK treats as a positional TP/SL still working (hooks: root_algo_status NEW / REPLACED / PARTIAL_FILLED). */
const LIVE_STATUSES = new Set(["NEW", "REPLACED", "PARTIAL_FILLED"]);

const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

/**
 * How far below (above) its base entry a DCA ladder's own final stop sits, in %: every safety order filled at its
 * trigger, then slPercent past the blended average, and never nearer than the last safety order. null = no final stop.
 */
export function dcaStopPct({ dca, slPercent, direction }) {
  const sl = num(slPercent), n = Math.max(0, Math.floor(num(dca?.maxSafetyOrders) || 0));
  if (!(sl > 0) || (direction !== "LONG" && direction !== "SHORT")) return null;
  const s = direction === "LONG" ? -1 : 1;
  const step = num(dca?.safetyOrderStepPct) || 0, scale = num(dca?.safetyOrderStepScale) || 1, vs = num(dca?.safetyOrderVolumeScale) || 1;
  let dev = 0, margin = 1, qty = 1; // the base order at a price of 1
  if (step > 0) for (let k = 1; k <= n; k++) {
    dev += step * scale ** (k - 1);
    const px = 1 + (s * dev) / 100;
    if (!(px > 0)) return null;
    margin += vs ** k; qty += vs ** k / px;
  }
  const stop = (margin / qty) * (1 + (s * sl) / 100);
  return Math.max(Math.abs(stop - 1) * 100, dev);
}

/** The stop distance the backstop is measured from: the position's own stop, or a DCA ladder's final one. */
export const stopPctOf = (pos) => (pos?.dca ? dcaStopPct(pos) : num(pos?.slPercent));
/** The entry it is measured from: a DCA ladder's levels all hang off its base entry. */
export const stopEntryOf = (pos) => num(pos?.dca ? pos.base_entry_price ?? pos.entry_price : pos?.entry_price);

/** Does this position get a backstop? Live, with a usable entry and stop. */
export function backstopWanted(pos) {
  if (!pos || pos.paper) return false;
  const entry = stopEntryOf(pos), sl = num(stopPctOf(pos));
  return Number.isFinite(entry) && entry > 0 && Number.isFinite(sl) && sl > 0 && (pos.direction === "LONG" || pos.direction === "SHORT");
}

/**
 * The backstop's trigger price: BACKSTOP_MULT × the stop distance beyond the entry, snapped to the
 * quote tick AWAY from the entry (so rounding never makes it tighter than asked).
 * @returns {number|null}
 */
export function backstopTrigger({ direction, entryPrice, slPercent, quoteTick, mult = BACKSTOP_MULT }) {
  const entry = num(entryPrice), sl = num(slPercent), m = num(mult);
  if (!(entry > 0) || !(sl > 0) || !(m > 0) || (direction !== "LONG" && direction !== "SHORT")) return null;
  const dist = (sl * m) / 100;
  if (direction === "LONG" && dist >= 1) return null; // a long stop at or below zero isn't a stop
  const raw = direction === "LONG" ? entry * (1 - dist) : entry * (1 + dist);
  const tick = num(quoteTick) > 0 ? num(quoteTick) : null;
  if (!tick) return raw;
  const decimals = Math.max(0, Math.round(-Math.log10(tick)));
  const steps = direction === "LONG" ? Math.floor(raw / tick + 1e-9) : Math.ceil(raw / tick - 1e-9);
  const px = parseFloat((steps * tick).toFixed(decimals));
  return px > 0 ? px : null;
}

/** The POST /v1/algo/order body: a position stop-loss, as Orderly's SDK sends it. */
export function backstopOrder({ symbol, direction, triggerPrice }) {
  const side = direction === "LONG" ? "SELL" : "BUY";
  return {
    algo_type: "POSITIONAL_TP_SL",
    trigger_price_type: "MARK_PRICE",
    symbol,
    margin_mode: "CROSS",
    child_orders: [{
      algo_type: "STOP_LOSS",
      reduce_only: true,
      side,
      type: "CLOSE_POSITION",
      trigger_price: triggerPrice,
      trigger_price_type: "MARK_PRICE",
      symbol,
      is_activated: true,
    }],
  };
}

/** The algo order id from a POST /v1/algo/order reply, or null (refused / unreadable). */
export function algoOrderIdFrom(reply) {
  if (!reply || reply.success !== true) return null;
  const d = reply.data || {};
  const id = d.order_id ?? d.algo_order_id ?? d.rows?.[0]?.order_id ?? d.rows?.[0]?.algo_order_id;
  const n = num(id);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/** The read that lists a market's working position TP/SL orders (status INCOMPLETE = NEW + PARTIAL_FILLED). */
export const restingListPath = (symbol) => `/v1/algo/orders?symbol=${encodeURIComponent(symbol)}&algo_type=POSITIONAL_TP_SL&status=INCOMPLETE`;

/**
 * The position TP/SL already working on this market, from a GET /v1/algo/orders reply. Orderly keeps
 * ONE untriggered POSITIONAL_TP_SL per market per side, so while one rests every placement is refused:
 * a placement that landed although its reply was lost (a timeout), or a stop the owner set on the
 * Trade page. Matched the way the SDK finds a position's TP/SL (hooks findPositionTPSLFromOrders:
 * symbol, POSITIONAL_TP_SL, CROSS, root status NEW / REPLACED / PARTIAL_FILLED; the trigger from its
 * STOP_LOSS child). `ours` = that trigger is exactly the one exec computed for this position.
 * `trigger` null = a working position TP/SL with no stop leg (a take-profit only).
 * @returns {null | {found:false} | {found:true, id:number, trigger:number|null, ours:boolean}}
 *   null = unreadable (never guessed)
 */
export function restingBackstop(reply, { symbol, trigger }) {
  if (!reply || reply.success !== true || !reply.data || !Array.isArray(reply.data.rows)) return null;
  const want = num(trigger);
  for (const o of reply.data.rows) {
    if (!o || o.symbol !== symbol || o.algo_type !== "POSITIONAL_TP_SL") continue;
    if ((o.margin_mode ?? "CROSS") !== "CROSS") continue;
    const st = String(o.root_algo_status ?? o.root_algo_order_status ?? o.algo_status ?? "").toUpperCase();
    if (!LIVE_STATUSES.has(st)) continue;
    const id = num(o.algo_order_id ?? o.order_id);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const sl = Array.isArray(o.child_orders) ? o.child_orders.find((c) => c && c.algo_type === "STOP_LOSS") : null;
    const px = sl?.is_activated === false ? NaN : num(sl?.trigger_price); // a leg switched off keeps its price and closes nothing
    const stop = px > 0 ? px : null;
    return { found: true, id, trigger: stop, ours: stop !== null && Number.isFinite(want) && stop === want };
  }
  return { found: false };
}

/** Is a stop price on the losing side of this position? (A stop someone else set only protects if it is.) */
export function stopProtects(pos, trigger) {
  const px = num(trigger), entry = stopEntryOf(pos);
  return px > 0 && entry > 0 && (pos.direction === "LONG" ? px < entry : px > entry);
}

/**
 * Get the stop on, and SEE it there: place, read Orderly's list back, a few quick tries. Placing twice is safe: Orderly
 * keeps one per market, so a second is refused while the first rests.
 * @param {object} p
 * @param {object} p.pos       { symbol, direction, … }
 * @param {number|null} p.trigger
 * @param {object} p.io        { place(): reply, list(): reply, sleep(ms), now() }
 * @returns {Promise<{ ok: boolean, id: number|null, trigger: number|null, foreign?: boolean, recovered?: boolean, tries: number, why?: string }>}
 *   ok:false may still carry an id: Orderly took it but it was never seen resting. The caller cancels it after closing.
 */
export async function attachStop({ pos, trigger, io, maxTries = BACKSTOP_MAX_TRIES, deadlineMs = STOP_DEADLINE_MS }) {
  if (!(num(trigger) > 0)) return { ok: false, id: null, trigger: null, tries: 0, why: "no usable stop price" };
  const start = io.now();
  let id = null, why = "no answer", tries = 0, absent = 0, lastPost = -Infinity;
  const read = async (fn) => { try { return await fn(); } catch (e) { why = String(e?.message || "no answer"); return null; } };
  while (tries < maxTries && (tries === 0 || io.now() - start < deadlineMs)) {
    if (tries && await io.killed?.()) return { ok: false, killed: true, id, trigger: num(trigger), tries, why }; // the position is closing instead
    if (tries) await io.sleep(STOP_WAITS_MS[Math.min(tries, STOP_WAITS_MS.length) - 1]);
    tries++;
    if (!id || absent >= 2) { // not placed yet, or taken and then missing from two good reads
      const wait = STOP_POST_GAP_MS - (io.now() - lastPost);
      if (wait > 0) await io.sleep(wait);
      lastPost = io.now();
      const res = await read(io.place);
      const placed = algoOrderIdFrom(res);
      if (placed) { id = placed; absent = 0; }
      else if (res) why = String(res.message || res.code || "refused");
    }
    const seen = restingBackstop(await read(io.list), { symbol: pos.symbol, trigger });
    if (seen?.found && (seen.ours || seen.id === id)) return { ok: true, id: seen.id, trigger: num(trigger), ...(id === seen.id ? {} : { recovered: true }), tries };
    if (seen?.found) { // someone else's position stop holds Orderly's one slot: retrying can't change that
      if (stopProtects(pos, seen.trigger)) return { ok: true, id: seen.id, trigger: seen.trigger, foreign: true, tries };
      return { ok: false, id, trigger: num(trigger), tries, why: "another position TP/SL with no usable stop holds Orderly’s one slot" };
    }
    if (seen) { absent++; if (id) why = "Orderly took it but doesn’t show it resting"; }
  }
  return { ok: false, id, trigger: num(trigger), tries, why };
}

/** Is it time to look for this position's stop again? Every STOP_CHECK_MS; every tick while the last look didn't settle it. */
export function stopCheckDue(bs, now) {
  if (!bs?.id || bs.unconfirmed) return false; // nothing confirmed yet: protectOrClose has it
  return !!(bs.unreadSince || bs.firedAt) || now - (Number(bs.checkedAt ?? bs.placedAt ?? bs.seenAt) || 0) >= STOP_CHECK_MS;
}

/**
 * Is the recorded stop still resting? From Orderly's own list (restingListPath). An owner who moved it, even into profit,
 * still has a stop: any working stop leg counts, and its new price is what gets recorded.
 * @returns {{ state: "unread" } | { state: "resting", id: number, trigger: number, foreign: boolean } | { state: "gone", off?: number }}
 *   gone = Orderly answered and no stop is working. `off` = our own order is still there with its stop leg switched off.
 */
export function stopStillThere(reply, pos) {
  const bs = pos.backstop, seen = restingBackstop(reply, { symbol: pos.symbol, trigger: bs.trigger });
  if (!seen) return { state: "unread" };
  if (seen.found && seen.trigger !== null) return { state: "resting", id: seen.id, trigger: seen.trigger, foreign: seen.id === bs.id ? !!bs.foreign : !seen.ours };
  return { state: "gone", ...(seen.found && seen.id === bs.id && !bs.foreign ? { off: seen.id } : {}) };
}

/** The DELETE path that cancels one algo order (query params, as the SDK sends them). */
export const cancelPath = ({ id, symbol }) => `/v1/algo/order?order_id=${encodeURIComponent(id)}&symbol=${encodeURIComponent(symbol)}`;

const statusOf = (reply) => {
  if (!reply || reply.success !== true || !reply.data) return null;
  const s = reply.data.root_algo_status ?? reply.data.algo_status ?? reply.data.status;
  return typeof s === "string" && s ? s.toUpperCase() : null;
};

/** A GET /v1/algo/order/{id} reply says the order no longer works (cancelled, filled, rejected…). Unreadable = false. */
export function algoTerminal(reply) {
  const s = statusOf(reply);
  return s !== null && !LIVE_STATUSES.has(s);
}

/**
 * Did the backstop fire? The SDK's own test (@orderly.network/utils isTPSLTriggered, 3.4.0): triggered
 * flags, a trigger time or trigger status, a (partly) filled status, any executed quantity, on the root
 * or any child. Unreadable = false (never guessed).
 */
export function backstopHit(reply) {
  if (!reply || reply.success !== true || !reply.data) return false;
  const fired = (o) => {
    if (!o || typeof o !== "object") return false;
    if (o.is_triggered === true || o.triggered === true) return true;
    if (Number(o.trigger_time ?? 0) > 0) return true;
    if (["TRIGGERING", "SUCCESS", "FAILED"].includes(String(o.trigger_status ?? ""))) return true;
    if (["PARTIAL_FILLED", "FILLED"].includes(String(o.algo_status ?? o.status ?? ""))) return true;
    if (Number(o.total_executed_quantity ?? o.executed ?? 0) > 0) return true;
    return Array.isArray(o.child_orders) && o.child_orders.some(fired);
  };
  return fired(reply.data) || statusOf(reply) === "FILLED";
}

/**
 * One pass over the stale backstops left by closes whose cancel didn't go through.
 * @param {Array<{id, symbol, tries?}>} list
 * @param {object} io { cancel(item) → reply, status(item) → reply }
 * @returns {Promise<{ left: Array, done: Array, dropped: Array }>}
 */
export async function sweepStaleBackstops(list, io) {
  const left = [], done = [], dropped = [];
  for (const item of Array.isArray(list) ? list : []) {
    if (!item || !item.id || !item.symbol) continue;
    let ok = false;
    try { ok = (await io.cancel(item))?.success === true; } catch { ok = false; }
    if (!ok) { try { ok = algoTerminal(await io.status(item)); } catch { ok = false; } }
    if (ok) { done.push(item); continue; }
    const tries = (Number(item.tries) || 0) + 1;
    if (tries >= BACKSTOP_CLEANUP_TRIES) dropped.push({ ...item, tries });
    else left.push({ ...item, tries });
  }
  return { left, done, dropped };
}
