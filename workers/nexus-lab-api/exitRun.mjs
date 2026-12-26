// ── Stops on a position that is already open, from chat (borst 2026-12-26, step 3C) ──────────────────────────────────
// What POST /set-sl-tp (set, move, breakeven), /trail-stop and a part-close on /close-position do once the wallet is proven.
// Before this: /set-sl-tp said "ok" without looking, couldn't move a stop that was already there, and a close took the whole
// position or nothing.
//
// The rules:
//   1. A stop is never taken off to move it. It is edited in place, or a missing one is added beside what rests. Nothing in
//      runExits cancels anything, so whatever protected the position before still does if a step fails.
//   2. A stop or target on the wrong side of the price is refused, and so is a breakeven the price isn't past yet.
//   3. Breakeven pays back both taker fees, at this market's own rate (crypto or RWA, marketFees.mjs), as Simple does.
//   4. A part-close is sized from the position, reduce only; afterwards what is left has its stops matched to the new size.
//   5. "Set" is only said about something Orderly's list shows. Otherwise the answer says what is resting now.
// Orderly bodies are the Trade page's: simpleStop.mjs for stops and the trailing stop, the SDK's edit format for the rest
// (pinned by test). Pure orchestration: the network, the lock and the clock come in through `io`. Tests: routes-trade.test.mjs.
import { attempt, words, num, up, same, LIVE, OVER, REPEAT_MS, answer, refuse, positionRows, rowsOf,
  closeDown, sizeText, checkPositions, runClose, asCreated } from "./tradeRun.mjs";
import { LOCK_KEYS } from "./lock.mjs";
import { clientOrderId } from "../nexus-agent-exec/liveOrder.mjs";
import { STOP_POST_GAP_MS } from "../nexus-agent-exec/backstop.mjs";
import { breakevenPrice, trailText, trailWords } from "../../app/lib/simpleStop.mjs";
import { runStop, stopLine } from "../../app/lib/simpleStopRun.mjs";
import { modeOf, trailOn, trailOf } from "../../app/lib/trailStop.mjs";
import { marketFees } from "../../app/lib/marketFees.mjs";
import { decimalsOf, tickPrice } from "../../app/lib/tickPrice.mjs";

export const LOOK_MS = [300, 500, 800, 1200, 1600]; // waits before each look for what was just changed
export const BUSY_MS = 60_000; // one change to a position's exits at a time
const q = encodeURIComponent;
const DEAD_ROOT = new Set(["CANCELLED", "CANCELED", "REJECTED"]);
const nameOf = (type) => (type === "STOP_LOSS" ? "stop" : "target");
const sideWord = (dir) => (dir > 0 ? "long" : "short");

// ── Reading what rests ──
/**
 * This market's TP / SL and trailing orders. Two lists, merged: the working one (complete, or unread) and the recent one,
 * which also shows a stop still sitting inside an order that has filled. null = unread, never "none".
 */
export async function readExits(io, symbol) {
  const get = async (more) => (await attempt(() => io.call("GET", `/v1/algo/orders?symbol=${q(symbol)}${more}&page=1&size=100`))).reply;
  const working = await get("&status=INCOMPLETE"), recent = await get("");
  const a = rowsOf(working), b = rowsOf(recent);
  if (!a || !b || num(working.data.meta?.total) > a.length) return null;
  return [...a, ...b];
}

const statusOf = (o) => up(o?.algo_status ?? o?.root_algo_status ?? o?.root_algo_order_status);
const fired = (o) => o?.is_triggered === true || num(o?.trigger_time) > 0 || num(o?.total_executed_quantity) > 0;

/**
 * Every TP / SL order still working on this position, with its legs. `waiting` = it sits inside an entry that hasn't filled:
 * it protects nothing yet and is never touched. `resting` = its entry is still waiting for some or all of it: moved, never
 * resized, because the rest may yet fill. `rootId` = the order an edit has to name (Orderly's SDK: the root).
 */
export function exitGroups(rows, symbol, mode) {
  const out = new Map();
  const walk = (o, parent) => {
    if (!o || (o.symbol ?? parent?.symbol) !== symbol) return;
    if (o.algo_type === "POSITIONAL_TP_SL" || o.algo_type === "TP_SL") {
      const id = num(o.algo_order_id);
      if (!LIVE.has(statusOf(o)) || modeOf(parent ?? o) !== mode || !Number.isSafeInteger(id) || out.get(id)?.nested) return;
      const legs = (o.child_orders ?? []).filter((l) => ["STOP_LOSS", "TAKE_PROFIT"].includes(l?.algo_type) && !OVER.has(up(l.algo_status)))
        .map((l) => ({ type: l.algo_type, id: num(l.algo_order_id), price: num(l.trigger_price), on: String(l.is_activated) !== "false" && num(l.trigger_price) > 0,
          locked: up(l.type) === "LIMIT" || fired(l) || fired(o) }));
      out.set(id, { id, rootId: num(parent?.algo_order_id ?? o.root_algo_order_id ?? id), whole: o.algo_type === "POSITIONAL_TP_SL",
        qty: num(o.quantity ?? parent?.quantity), legs, nested: !!parent, waiting: !!parent && LIVE.has(statusOf(parent)) });
      return;
    }
    if (o.algo_type === "BRACKET" && (!DEAD_ROOT.has(up(o.algo_status)) || num(o.total_executed_quantity ?? o.executed_quantity) > 0)) {
      (o.child_orders ?? []).forEach((c) => walk({ symbol: o.symbol, ...c }, o));
    }
  };
  (rows ?? []).forEach((o) => walk(o, null));
  const waiting = new Set((rows ?? []).filter((o) => o?.algo_type === "BRACKET" && LIVE.has(statusOf(o))).map((o) => num(o.algo_order_id)));
  return [...out.values()].filter((g) => !g.waiting).map((g) => ({ ...g, resting: waiting.has(g.rootId) }));
}

/** The legs of one kind that are on. */
export const legsOn = (groups, type) => groups.flatMap((g) => g.legs.filter((l) => l.type === type && l.on).map((l) => ({ ...l, group: g })));
const covers = (g, size) => g.whole || g.qty >= size * 0.999;
/** The price the market reaches first among these legs: the one that counts. */
const nearest = (legs, type, dir) => (legs.length ? (type === "STOP_LOSS" ? (dir > 0 ? Math.max : Math.min) : dir > 0 ? Math.min : Math.max)(...legs.map((l) => l.price)) : null);

/** An edit in the Orderly SDK's own shape: a group inside another order is named through its root. */
export function editBody(group, children) {
  return group.rootId && group.rootId !== group.id ? { order_id: group.rootId, child_orders: [{ order_id: group.id, child_orders: children }] } : { order_id: group.id, child_orders: children };
}

/** A new exit order, as simpleStop.mjs sends it: the position's own (closes whatever is left) or one sized to the position. */
export function placeBody(p, types, sized) {
  const side = p.dir > 0 ? "SELL" : "BUY";
  const child = (type) => ({ algo_type: type, reduce_only: true, side, trigger_price: p.want[type], symbol: p.symbol, is_activated: true,
    ...(sized ? { type: "MARKET" } : { type: "CLOSE_POSITION", trigger_price_type: "MARK_PRICE" }) });
  const base = { trigger_price_type: "MARK_PRICE", symbol: p.symbol, margin_mode: p.mode };
  return sized ? { algo_type: "TP_SL", ...base, reduce_only: true, quantity: p.size, child_orders: types.map(child) }
    : { algo_type: "POSITIONAL_TP_SL", ...base, child_orders: types.map(child) };
}

/**
 * What it takes to have every stop (or target) on this position at `want`, and one of them covering all of it.
 * `how` = "pro" when one of them is a limit order or has fired: then nothing at all is changed.
 */
export function planExits(groups, p) {
  const edits = new Map(), missing = [];
  for (const type of Object.keys(p.want)) {
    const legs = legsOn(groups, type), price = p.want[type];
    if (legs.some((l) => l.locked)) return { how: "pro", type };
    const add = (group, child) => edits.set(group.id, { group, children: [...(edits.get(group.id)?.children ?? []), child] });
    for (const l of legs) if (!same(l.price, price)) add(l.group, { order_id: l.id, trigger_price: price });
    if (legs.some((l) => covers(l.group, p.size))) continue;
    // A leg of the position's own order that was switched off can be switched back on; a leg that isn't there can't be added.
    const off = groups.filter((g) => g.whole).flatMap((g) => g.legs.map((l) => ({ ...l, group: g }))).find((l) => l.type === type && !l.on);
    if (off) add(off.group, { order_id: off.id, trigger_price: price, is_activated: true });
    else missing.push(type);
  }
  // Orderly keeps one position TP / SL a market. Free = it takes what is missing (the stop first); taken = a sized order beside it.
  const free = !groups.some((g) => g.whole), places = [];
  if (missing.includes("STOP_LOSS") && missing.includes("TAKE_PROFIT")) places.push(placeBody(p, ["TAKE_PROFIT", "STOP_LOSS"], !free));
  else if (missing.length) places.push(placeBody(p, missing, !free || (missing[0] === "TAKE_PROFIT" && !legsOn(groups, "STOP_LOSS").length)));
  return { how: edits.size || places.length ? "change" : "same", places, edits: [...edits.values()].map((e) => editBody(e.group, e.children)) };
}

/** Is it all the way asked for now? */
const done = (groups, p) => Object.keys(p.want).every((type) => {
  const legs = legsOn(groups, type);
  return legs.some((l) => covers(l.group, p.size)) && legs.every((l) => same(l.price, p.want[type]));
});

/** Send the changes, then look. Cancels nothing. @returns {Promise<{ ok: boolean, groups: any[]|null, why: string|null, refused: boolean, sent: number, raw: any }>} */
async function applyExits(io, p, plan) {
  let why = null, refused = false, sent = 0, raw = null, lost = false;
  const ops = [...plan.places.map((body) => ({ method: "POST", body })), ...plan.edits.map((body) => ({ method: "PUT", body }))];
  for (let i = 0; i < ops.length; i++) {
    if (i && ops[i].method === "POST") await io.sleep(STOP_POST_GAP_MS);
    const r = await attempt(async () => { const reply = await io.call(ops[i].method, "/v1/algo/order", ops[i].body); return ops[i].method === "POST" ? asCreated(reply) : reply; });
    raw = r.reply ?? raw;
    if (r.reply?.success === true) { sent++; continue; }
    why = words(r);
    refused = !!r.reply;
    lost = !r.reply;
    break; // a step that failed: send no more, look at what is there
  }
  let groups = null;
  for (const ms of LOOK_MS) {
    await io.sleep(ms);
    const rows = await readExits(io, p.symbol);
    if (!rows) continue;
    groups = exitGroups(rows, p.symbol, p.mode);
    if (done(groups, p) || (refused && !sent)) break;
  }
  return { ok: !!groups && done(groups, p), groups, why, refused: refused && !lost && !sent, sent, raw };
}

/** "stop at $950" / "stops at $950 and $900" / "no stop" */
function resting(groups, type, tick) {
  const prices = [...new Set(legsOn(groups, type).map((l) => l.price))];
  if (!prices.length) return `no ${nameOf(type)}`;
  return `${prices.length > 1 ? `${nameOf(type)}s` : `${nameOf(type)}`} at ${prices.map((x) => tickPrice(x, tick)).join(" and ")}`;
}

// ── The position ──
/** The one open position on this market, or the answer that says why there isn't one to work on. */
async function onePosition(io, p) {
  const rows = await positionRows(io, p.symbol);
  if (!rows) return { done: refuse(502, "positions_unread", "Nothing was sent. Orderly didn’t show your open positions. Try again in a moment.") };
  if (!rows.length) return { done: refuse(400, "no_open_position", `There’s no ${p.coin} position open.`, { symbol: p.symbol, hint: "No open position found for this symbol — open a position first" }) };
  if (rows.length > 1) return { done: refuse(409, "two_positions", `Nothing was sent. You hold both a cross and an isolated ${p.coin} position: change it on the Trade page.`, { symbol: p.symbol }) };
  const row = rows[0], held = num(row.position_qty), dir = held > 0 ? 1 : -1;
  return { row, dir, size: Math.abs(held), mode: modeOf(row), liq: num(row.est_liq_price) > 0 ? num(row.est_liq_price) : null, entry: num(row.average_open_price) };
}

/** Run `work` while no other change to this position's exits is under way. */
async function alone(io, p, work) {
  let lease;
  try { lease = await io.lease(LOCK_KEYS.exits(p.wallet, p.symbol), BUSY_MS); }
  catch { return refuse(503, "lock_unavailable", "Nothing was sent. The check that stops two changes running at once isn’t answering. Try again in a moment."); }
  if (!lease) return refuse(409, "busy", `Nothing was sent. Another change to your ${p.coin} position is still running. Ask again in a few seconds.`);
  try { return await work(); } finally { await lease.release(); }
}

// ── /set-sl-tp ──
/**
 * Set or move the stop and / or target on an open position. `stop` = a price or "breakeven".
 * @param {{ wallet: string, symbol: string, coin: string, stop?: number|"breakeven"|null, target?: number|null, tick: number|null, mark: number,
 *   fees: () => Promise<{ info: any, rwa: any }|null> }} plan
 * @param {any} io
 */
export function runExits(plan, io) {
  return alone(io, plan, () => setExits(plan, io));
}

async function setExits(plan, io) {
  const pos = await onePosition(io, plan);
  if (pos.done) return pos.done;
  const { dir, size, mode, liq, entry } = pos, { symbol, coin, tick, mark } = plan, long = dir > 0;
  const at = (x) => tickPrice(x, tick);
  const rows = await readExits(io, symbol);
  if (!rows) return refuse(502, "orders_unread", "Nothing was sent. Orderly didn’t show what is already resting on this position. Try again in a moment.");
  const groups = exitGroups(rows, symbol, mode);

  let stop = plan.stop ?? null;
  const breakeven = stop === "breakeven";
  if (breakeven) {
    const read = await plan.fees(), takerBps = read ? marketFees(read.info, symbol, read.rwa).taker : null;
    const price = breakevenPrice({ side: long ? "LONG" : "SHORT", entry, takerBps, tick });
    if (price === null) return refuse(502, "breakeven_unread", "Nothing was changed. Your fee rate, entry price or the market’s price step couldn’t be read, so breakeven can’t be worked out.");
    if (!((mark - price) * dir > 0)) {
      const under = (mark - entry) * dir < 0;
      return refuse(409, "breakeven_not_reached", `Nothing was changed: breakeven isn’t reachable yet. Breakeven after fees on your ${coin} ${sideWord(dir)} is ${at(price)} (your entry is ${at(entry)}), and the price is ${at(mark)}${under ? ", so the trade is underwater" : ", so it hasn’t covered the fees yet"}. ${legsOn(groups, "STOP_LOSS").length ? `Your ${resting(groups, "STOP_LOSS", tick)} stays where it is.` : "No stop is set on it."}`,
        { breakeven: price, markPrice: mark, entryPrice: entry });
    }
    const now = nearest(legsOn(groups, "STOP_LOSS").filter((l) => covers(l.group, size)), "STOP_LOSS", dir);
    if (now !== null && (now - price) * dir > 0) return refuse(409, "stop_already_better", `Nothing was changed. Your stop at ${at(now)} already locks in more than breakeven (${at(price)}).`, { breakeven: price, stop: { price: now, confirmed: true } });
    stop = price;
  }
  const want = { ...(stop ? { STOP_LOSS: stop } : {}), ...(plan.target ? { TAKE_PROFIT: plan.target } : {}) };
  if (stop) {
    if (!((mark - stop) * dir > 0)) return refuse(400, "bad_stop", `Nothing was changed. A ${sideWord(dir)}’s stop has to be ${long ? "below" : "above"} the price. You asked for ${at(stop)} and the price is ${at(mark)}.`, { markPrice: mark });
    if (liq && (stop - liq) * dir <= 0) return refuse(400, "stop_past_liquidation", `Nothing was changed. A stop at ${at(stop)} would never fire: liquidation comes first, at about ${at(liq)}.`, { liquidationPrice: liq });
  }
  if (plan.target && !((plan.target - mark) * dir > 0)) return refuse(400, "bad_target", `Nothing was changed. A ${sideWord(dir)}’s target has to be ${long ? "above" : "below"} the price. You asked for ${at(plan.target)} and the price is ${at(mark)}.`, { markPrice: mark });

  const p = { symbol, dir, size, mode, want };
  const todo = planExits(groups, p);
  if (todo.how === "pro") return refuse(409, "change_on_trade_page", `Nothing was changed. A ${nameOf(todo.type)} on your ${coin} position is a limit order or has already fired: change it on the Trade page.`);
  const was = Object.fromEntries(Object.keys(want).map((t) => [t, nearest(legsOn(groups, t), t, dir)]));
  const reply = (status, error, message, more) => {
    const facts = { symbol, stopLoss: stop ?? undefined, takeProfit: plan.target ?? undefined, quantity: size, closeSide: long ? "SELL" : "BUY", ...more };
    return status === 200 ? answer(200, { message, ...facts }) : refuse(status, error, message, facts);
  };
  const facts = (confirmed) => ({
    stop: stop ? { price: stop, confirmed, was: was.STOP_LOSS } : null,
    target: plan.target ? { price: plan.target, confirmed, was: was.TAKE_PROFIT } : null,
    ...(breakeven ? { breakeven: stop } : {}),
  });
  const trail = trailOn(rows, { symbol, long, size, mode, mark });
  const also = trail && stop ? ` Your trailing stop (${trailText(trail, tick)}) stays too: whichever is hit first closes it.` : "";
  const said = (verbFor) => Object.keys(want).map((t) => `${nameOf(t) === "stop" ? (breakeven ? "Stop (breakeven after fees)" : "Stop") : "Target"} ${verbFor(t)} ${at(want[t])}`).join(". ");
  if (todo.how === "same") return reply(200, null, `${said(() => "is already at")}.${also}`, { ...facts(true), ok: true });

  const out = await applyExits(io, p, todo);
  if (out.ok) {
    const moved = (t) => (was[t] === null ? "set at" : same(was[t], want[t]) ? "now covers the whole position at" : `moved from ${at(was[t])} to`);
    return reply(200, null, `${said(moved)} on your ${coin} ${sideWord(dir)}, seen resting on Orderly.${also}`, { ...facts(true), raw: out.raw });
  }
  if (!out.groups) return reply(502, "check_orders", `Orderly${out.why ? ` said: ${out.why}. Its` : "’s"} list of stops couldn’t be read afterwards, so where your ${coin} stop sits now isn’t known. Check Open orders on the Trade page.`, { ...facts(false), raw: out.raw });
  const now = Object.keys(want).map((t) => resting(out.groups, t, tick)).join(" and ");
  const bare = !legsOn(out.groups, "STOP_LOSS").length && !(trail && trail.covers);
  const tail = `Resting now: ${now}.${bare ? ` NO STOP on your ${coin} position.` : ""}`;
  if (out.refused) return reply(400, "refused", `Nothing changed. Orderly refused it: ${out.why}. ${tail}`, { ...facts(false), raw: out.raw });
  return reply(502, "check_orders", `It couldn’t be confirmed${out.why ? ` (${out.why})` : ""}. ${tail} Check Open orders on the Trade page before you ask again.`, { ...facts(false), raw: out.raw });
}

// ── /trail-stop ──
/**
 * Set or change the trailing stop: Orderly's own TRAILING_STOP, by simpleStopRun.mjs's steps.
 * @param {{ wallet: string, symbol: string, coin: string, by: "pct"|"usd", n: number, tick: number|null, mark: number }} plan @param {any} io
 */
export function runTrail(plan, io) {
  return alone(io, plan, async () => {
    const pos = await onePosition(io, plan);
    if (pos.done) return pos.done;
    const { dir, size, mode, liq } = pos, { symbol, coin, tick, mark, by, n } = plan, long = dir > 0;
    const p = { symbol, side: long ? "LONG" : "SHORT", mode, size, by, n, tick, mark, exit: "TRAIL" };
    const listed = `/v1/algo/orders?symbol=${q(symbol)}&status=INCOMPLETE&page=1&size=100`;
    let raw = null;
    const send = async (method, body) => { const r = await io.call(method, "/v1/algo/order", body); raw = r; return r; };
    const r = await runStop(p, { read: () => io.call("GET", listed), place: (b) => send("POST", b), edit: (b) => send("PUT", b), wait: io.sleep });
    const trail = { by, n }, text = trailText(trail, tick), facts = { symbol, quantity: size, closeSide: long ? "SELL" : "BUY", trail: { by: by === "pct" ? "percent" : "dollars", distance: n }, ...(raw ? { raw } : {}) };
    if (r.kind === "set" || r.kind === "same") {
      const rows = rowsOf((await attempt(() => io.call("GET", listed))).reply), t = rows && trailOn(rows, { symbol, long, size, mode, mark });
      const level = t?.level ?? null;
      const head = r.kind === "same" ? `Your trailing stop is already ${trailWords({ ...trail, long }, tick)}` : `Trailing stop ${r.how === "move" ? `changed from ${r.was} to` : "set"} ${trailWords({ ...trail, long }, tick)}, seen resting on Orderly`;
      const parts = [`${head}.`, level ? `Right now it would close your ${coin} at about ${tickPrice(level, tick)} and it only follows the price ${long ? "up" : "down"}.` : null, "It closes the whole position at market."];
      if (level && liq && (level - liq) * dir <= 0) parts.push(`Liquidation comes first for now, at about ${tickPrice(liq, tick)}.`);
      if (r.sized) parts.push(`It covers ${sizeText(size, coin)}: set it again if you add to the position.`);
      return answer(200, { message: parts.filter(Boolean).join(" "), ...facts, level });
    }
    const said = stopLine(r, tick).text;
    if (r.kind === "unread") return refuse(502, "orders_unread", said, facts);
    if (r.kind === "tight") return refuse(400, "trail_too_tight", said, facts);
    if (r.kind === "unit") return refuse(409, "trail_other_unit", `Nothing was changed. The trailing stop on ${coin} is ${r.was} behind: ask in ${by === "pct" ? "dollars" : "percent"}, or remove it on the Trade page first.`, facts);
    if (r.kind === "refused") return refuse(400, "refused", said, facts);
    return refuse(502, "check_orders", r.kind === "accepted" ? `Orderly took the ${text} trailing stop but its list doesn’t show it yet, so don’t count on it. Check Open orders on the Trade page.` : said, facts);
  });
}

// ── Part of a close ──
/**
 * Take `percent` of the position, or `quantity` coins, off at market, reduce only, then match the exits to what is left.
 * @param {{ wallet: string, symbol: string, coin: string, percent?: number|null, quantity?: number|null, side?: "BUY"|"SELL"|null,
 *   clientOrderId?: string|null, step: number|null, tick: number|null }} plan @param {any} io
 */
export function runPartClose(plan, io) {
  return alone(io, plan, () => partClose(plan, io));
}

async function partClose(plan, io) {
  const pos = await onePosition(io, plan);
  if (pos.done) return pos.done;
  const { row, dir, size, mode } = pos, { symbol, coin, tick, step } = plan, closeSide = dir > 0 ? "SELL" : "BUY", held = `${sizeText(size, coin)} ${sideWord(dir)}`;
  if (plan.side && plan.side !== closeSide) return refuse(400, "wrong_side", `Nothing was sent. You hold a ${coin} ${sideWord(dir)}, and closing it is a ${closeSide}, not a ${plan.side}.`);
  if (!(step > 0)) return refuse(502, "rules_unread", "Nothing was sent. Orderly didn’t give the market’s size step, so the part can’t be sized. Try again in a moment.");
  if (plan.quantity > size * (1 + 1e-9)) return refuse(400, "more_than_held", `Nothing was sent. You hold ${held}, and you asked to close ${sizeText(plan.quantity, coin)}.`, { quantity: size });
  const dp = decimalsOf(step), asked = plan.percent ? (size * plan.percent) / 100 : plan.quantity;
  const qty = parseFloat((Math.floor(asked / step + 1e-9) * step).toFixed(dp));
  if (plan.percent === 100 || qty >= size * (1 - 1e-9)) return runClose({ wallet: plan.wallet, symbol, coin, side: plan.side, tick }, io);
  if (!(qty > 0)) return refuse(400, "too_small", `Nothing was sent. That part of your ${held} is smaller than the smallest size, ${sizeText(step, coin)}.`);

  // One part-close, once: asked again inside ten minutes it is looked up, not sent again.
  const key = await clientOrderId("part", plan.wallet, symbol, mode, plan.percent ? `pct|${plan.percent}` : `qty|${qty}`, plan.clientOrderId ?? "auto");
  let lease;
  try { lease = await io.lease(LOCK_KEYS.trade(key), REPEAT_MS); }
  catch { return refuse(503, "lock_unavailable", "Nothing was sent. The check that stops a close going out twice isn’t answering. Try again in a moment."); }
  if (!lease) return refuse(409, "already_asked", `Nothing was sent. This same part-close was asked for in the last ${REPEAT_MS / 60_000} minutes. Your position now is ${held}. To take off more, send it again with a new \`clientOrderId\` (any text you haven’t used).`, { symbol, quantity: size });
  const giveBack = async (r) => { await lease.release(); return r; };

  const before = await readExits(io, symbol);
  if (!before) return giveBack(refuse(502, "orders_unread", "Nothing was sent. Orderly didn’t show your stops, so they couldn’t be matched to the smaller position afterwards. Try again, or close the whole position."));
  const had = exitGroups(before, symbol, mode), hadTrail = trailOn(before, { symbol, long: dir > 0, size, mode });
  const price = (type) => nearest(legsOn(had, type).filter((l) => covers(l.group, size)), type, dir) ?? nearest(legsOn(had, type), type, dir);
  const old = { STOP_LOSS: price("STOP_LOSS"), TAKE_PROFIT: price("TAKE_PROFIT") };

  const out = await closeDown(io, { symbol, dir, qty, mode, base: dir * parseFloat((size - qty).toFixed(8)), seed: `${key}|${io.now()}` });
  const facts = { symbol, closeSide, quantity: qty, closedQty: out.qty, avgPrice: out.price, markPrice: row.mark_price, entryPrice: row.average_open_price };
  if (!out.closed) {
    const rows = await positionRows(io, symbol);
    const now = rows ? Math.abs(rows.filter((r) => modeOf(r) === mode).reduce((s, r) => s + num(r.position_qty), 0)) : null;
    // "Nothing was closed" only when Orderly said no to every try: one that went unanswered can still arrive.
    if (now === size && out.qty === 0 && out.why && !out.unsure) return giveBack(refuse(400, "close_rejected", `Nothing was closed: ${out.why}. Your ${held} and its stops are as they were.`, { ...facts, remainingQty: size }));
    return checkPositions(`Closing ${sizeText(qty, coin)} couldn’t be confirmed${out.why ? `: ${out.why}` : ""}.${now !== null ? ` Your position shows ${sizeText(now, coin)}.` : ""} Your stops were not changed. It won’t be sent twice.`, { ...facts, remainingQty: now });
  }

  const rows = await positionRows(io, symbol);
  if (!rows) return checkPositions(`Closed ${sizeText(out.qty, coin)}, but your position couldn’t be read afterwards, so your stops were not resized.`, facts);
  const left = Math.abs(rows.filter((r) => modeOf(r) === mode).reduce((s, r) => s + num(r.position_qty), 0));
  const sold = `Closed ${sizeText(out.qty, coin)}${out.price ? ` at ${tickPrice(out.price, tick)}` : ""}. ${sizeText(left, coin)} is still open.`;
  if (!(left > 0)) return answer(200, { message: `${sold} Nothing is left to protect.`, ...facts, remainingQty: 0 });
  const kept = await matchExits(io, { symbol, coin, dir, size: left, mode, tick, mark: num(row.mark_price), old, hadTrail });
  const parts = [sold, ...kept.lines, ...kept.warnings];
  return answer(200, { message: parts.join(" "), ...(kept.warnings.length ? { warning: kept.warnings.join(" ") } : {}), ...facts, remainingQty: left, stop: kept.stop, target: kept.target, resized: kept.resized });
}

/** After a part-close: no exit bigger than what is left, and none that was there gone missing. Never cancels one. */
async function matchExits(io, p) {
  const { symbol, dir, size, mode, tick, old, coin } = p, long = dir > 0;
  const lines = [], warnings = [];
  const read = async () => { const rows = await readExits(io, symbol); return rows && { rows, groups: exitGroups(rows, symbol, mode) }; };
  const unread = () => ({ lines, warnings: [...warnings, "Your stops couldn’t be read afterwards. Check them on the Trade page."], stop: null, target: null, resized: false });
  let now = await read();
  if (!now) return unread();

  // Sized TP / SL orders and the trailing stop keep their old size: edit them down (the SDK's shape: the size sits on each leg).
  const big = (n) => n > size * (1 + 1e-9);
  const trails = now.rows.filter((o) => o?.algo_type === "TRAILING_STOP" && o.symbol === symbol && LIVE.has(statusOf(o)) && modeOf(o) === mode && o.reduce_only !== false && big(num(o.quantity)) && !fired(o));
  const edits = [
    ...now.groups.filter((g) => !g.whole && !g.resting && big(g.qty)).map((g) => editBody(g, g.legs.filter((l) => l.on).map((l) => ({ order_id: l.id, quantity: size })))),
    ...[...new Map(trails.map((o) => [num(o.algo_order_id), o])).values()].map((o) => ({ order_id: num(o.algo_order_id), quantity: size, margin_mode: mode,
      ...(trailOf(o)?.by === "usd" ? { callback_value: String(o.callback_value) } : { callback_rate: String(o.callback_rate) }) })),
  ];
  for (const body of edits) await attempt(() => io.call("PUT", "/v1/algo/order", body));
  if (edits.length) for (const ms of LOOK_MS) {
    await io.sleep(ms);
    const next = await read();
    if (!next) continue;
    now = next;
    if (!now.groups.some((g) => !g.whole && !g.resting && big(g.qty) && g.legs.some((l) => l.on))) break;
  }
  const oversize = now.groups.some((g) => !g.whole && !g.resting && big(g.qty) && g.legs.some((l) => l.on))
    || now.rows.some((o) => o?.algo_type === "TRAILING_STOP" && o.symbol === symbol && LIVE.has(statusOf(o)) && modeOf(o) === mode && o.reduce_only !== false && big(num(o.quantity)));

  // One that was there and is gone now is put back, at the same price.
  const trail = trailOn(now.rows, { symbol, long, size, mode, mark: p.mark > 0 ? p.mark : null });
  const lost = {};
  if (old.STOP_LOSS && !legsOn(now.groups, "STOP_LOSS").some((l) => covers(l.group, size)) && !trail?.covers) lost.STOP_LOSS = old.STOP_LOSS;
  if (old.TAKE_PROFIT && !legsOn(now.groups, "TAKE_PROFIT").length) lost.TAKE_PROFIT = old.TAKE_PROFIT;
  if (Object.keys(lost).length) {
    const fix = { symbol, dir, size, mode, want: lost }, todo = planExits(now.groups, fix);
    if (todo.how === "change") {
      const out = await applyExits(io, fix, { places: todo.places, edits: [] }); // only add what is missing: nothing that rests is moved
      if (out.groups) now = { ...now, groups: out.groups };
    }
  }

  const facts = (type) => {
    const legs = legsOn(now.groups, type), full = legs.filter((l) => covers(l.group, size));
    return legs.length ? { price: nearest(full.length ? full : legs, type, dir), confirmed: full.length > 0 } : null;
  };
  const stop = facts("STOP_LOSS"), target = facts("TAKE_PROFIT");
  if (stop?.confirmed) lines.push(`Stop on the rest at ${tickPrice(stop.price, tick)}, seen resting on Orderly.`);
  else if (stop) warnings.push(`Your stop at ${tickPrice(stop.price, tick)} covers only part of what’s left.`);
  else if (trail?.covers) lines.push(`Your trailing stop (${trailText(trail, tick)}) covers the rest.`);
  else if (old.STOP_LOSS || p.hadTrail) warnings.push(`NO STOP SEEN on the ${sizeText(size, coin)} that is left. Set one with /set-sl-tp.`);
  else warnings.push("No stop set on what’s left.");
  if (target) lines.push(`Target at ${tickPrice(target.price, tick)}.`);
  else if (old.TAKE_PROFIT) warnings.push(`The target at ${tickPrice(old.TAKE_PROFIT, tick)} can’t be seen any more.`);
  if (stop && trail?.covers) lines.push(`Your trailing stop (${trailText(trail, tick)}) stays too.`);
  if (oversize) warnings.push("An exit order is still sized for the old position. It only takes size off, but check it on the Trade page.");
  return { lines, warnings, stop, target, resized: edits.length > 0 && !oversize };
}
