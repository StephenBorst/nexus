// ── POST /trade, /close-position, /cancel, /order-status, /set-sl-tp, /trail-stop (borst 2026-12-26, 3A–3C) ──────────
// The Bankr skill's order routes: prove the wallet, check the request, hand it to tradeRun.mjs (market) or limitRun.mjs
// (limit orders, reading and cancelling one) or exitRun.mjs (stops on an open position, part of a close). Existing calls
// work as before; what they get back says more:
//   • no stopLoss = the trade goes in, with "No stop set" in `warning` and `message`;
//   • stopLoss / takeProfit = sent inside the entry, then read back. A stop Orderly never shows = the trade is closed again;
//   • `clientOrderId` (optional, any text) names a trade, so repeating it can only ever look it up;
//   • orderType "LIMIT" + `price` = a waiting order; its stop and target wait inside it and switch on when it fills;
//   • /set-sl-tp moves a stop that is already there, and `stopLoss: "breakeven"` pays back the fees;
//   • /trail-stop takes `percent` or `distance`; /close-position takes `percent` or `quantity` for part of a position.
import { json } from "./shared.mjs";
import { normalizeSymbol } from "./logic.mjs";
import { v2Signer, wantsV2 } from "./tradingSigner.mjs";
import { holdLease } from "./lock.mjs";
import { runTrade, runClose } from "./tradeRun.mjs";
import { runLimit, runStatus, runCancel } from "./limitRun.mjs";
import { runExits, runTrail, runPartClose } from "./exitRun.mjs";
import { TRAIL_MIN_PCT, TRAIL_MAX_PCT } from "../../app/lib/simpleStopRun.mjs";
import { priceBand } from "../../app/lib/simpleTicket.mjs";
import { coinLabel } from "../../app/lib/ticker.mjs";
import { decimalsOf, tickPrice } from "../../app/lib/tickPrice.mjs";

const ORDERLY = "https://api-evm.orderly.org";
const TIMEOUT_MS = 10_000;
const PKCS8_HDR = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

/**
 * The key this request signs with: the caller's own, or a refusal. A session uses the wallet's stored key, a walletSig the
 * key it derives. There is no shared account to fall back on.
 */
async function signerOf(body, env) {
  if (wantsV2(body)) return v2Signer(env, body);
  const { walletSig, walletAddress } = body;
  if (!walletSig || !walletAddress) {
    return { ok: false, status: 401, body: { error: "walletSig_required", walletAddress: walletAddress || null,
      message: "Every trade needs proof of the wallet: walletAddress plus walletSig = sign_message('nexus-trading-key-v1'), or walletAddress plus a trading session (`session`). Nothing was placed." } };
  }
  const wallet = String(walletAddress).toLowerCase().trim();
  const raw = await env.LAB_STORE.get("user:" + wallet);
  if (!raw) {
    return { ok: false, status: 401, body: { error: "wallet_not_registered", walletAddress: wallet,
      message: "Wallet not linked to a Nexus trading account. Register first at /register-orderly-key or via the skill registration flow." } };
  }
  const hex = String(walletSig).replace(/^0x/, "").match(/.{2}/g);
  if (!hex) return { ok: false, status: 401, body: { error: "bad_signature", message: "walletSig isn’t a signature. Nothing was placed." } };
  const rec = JSON.parse(raw);
  const seed = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(hex.map((b) => parseInt(b, 16)))));
  const pk8 = new Uint8Array(48); pk8.set(PKCS8_HDR, 0); pk8.set(seed, 16);
  const signingKey = await crypto.subtle.importKey("pkcs8", pk8, { name: "Ed25519" }, false, ["sign"]);
  return { ok: true, wallet, accountId: rec.accountId, orderlyKey: rec.orderlyKey, signingKey };
}

/** Signed calls to Orderly. An answer it gave (a refusal too) is returned; a timeout, a 5xx or a page that isn't JSON throws. */
export function orderlyCall({ accountId, orderlyKey, signingKey }) {
  return async (method, path, body) => {
    const bodyStr = body ? JSON.stringify(body) : "";
    const ts = Date.now();
    const sig = new Uint8Array(await crypto.subtle.sign("Ed25519", signingKey, new TextEncoder().encode(ts + method + path + bodyStr)));
    const res = await fetch(ORDERLY + path, {
      method, body: bodyStr || undefined, signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "Content-Type": method === "GET" || method === "DELETE" ? "application/x-www-form-urlencoded" : "application/json",
        "orderly-timestamp": String(ts), "orderly-account-id": accountId, "orderly-key": orderlyKey,
        "orderly-signature": btoa(String.fromCharCode(...sig)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
      },
    });
    const reply = await res.json().catch(() => null);
    if (res.status >= 500 || !reply || typeof reply !== "object") throw new Error(`no clear answer from Orderly (${res.status})`);
    return reply;
  };
}

/** The market's price and rules, or null when either can't be read. */
async function readMarket(symbol) {
  const get = async (path) => { try { return (await (await fetch(ORDERLY + path, { signal: AbortSignal.timeout(TIMEOUT_MS) })).json())?.data ?? null; } catch { return null; } };
  const [futures, info] = await Promise.all([get(`/v1/public/futures/${symbol}`), get(`/v1/public/info/${symbol}`)]);
  const mark = num(futures?.mark_price), step = num(info?.base_tick);
  if (!(mark > 0) || !(step > 0)) return null;
  return { mark, step, price_range: info.price_range, price_scope: info.price_scope, tick: num(info.quote_tick) > 0 ? num(info.quote_tick) : null, baseMin: num(info.base_min) || 0, minNotional: num(info.min_notional) || 10,
    maxLeverage: num(info.base_imr) > 0 ? Math.max(1, Math.floor(1 / num(info.base_imr) + 1e-9)) : null };
}

const bad = (error, message, more = {}) => ({ ok: false, error, message: `Nothing was placed this time. ${message}`, ...more });
const asked = (v) => v !== undefined && v !== null && v !== "" && v !== false && Number(v) !== 0;
/** Was the field sent at all? (0 counts: "close 0%" is a mistake to say, never "close everything".) */
const given = (v) => v !== undefined && v !== null && v !== "";
const CLIENT_ID = /^[\w.:-]{1,64}$/, CLIENT_ID_SAY = "clientOrderId is 1 to 64 letters, digits, dots, dashes or underscores.";

/** A limit price on the market's step, never moved against the trader: a buy rounds down, a sell up. */
export function limitPrice(value, side, tick) {
  const v = num(value);
  if (!(v > 0) || !Number.isFinite(v)) return null;
  if (!tick) return v;
  const steps = side === "BUY" ? Math.floor(v / tick + 1e-9) : Math.ceil(v / tick - 1e-9);
  const price = parseFloat((steps * tick).toFixed(decimalsOf(tick)));
  return price > 0 ? price : null;
}

/** A stop or target on the right side of the price, at the market's own step. */
export function exitLevel(value, { kind, side, mark, tick }) {
  if (!asked(value)) return { price: null };
  const v = num(value);
  if (!(v > 0)) return { error: `The ${kind} (${String(value).slice(0, 24)}) isn’t a price.` };
  const price = tick ? parseFloat((Math.round(v / tick) * tick).toFixed(decimalsOf(tick))) : v;
  const below = (side === "BUY") === (kind === "stop");
  if (below ? price < mark && price > 0 : price > mark) return { price };
  return { price, wrongSide: `A ${side === "BUY" ? "long" : "short"}’s ${kind} has to be ${below ? "below" : "above"} the price. You asked for ${tickPrice(price, tick)} and the price is ${tickPrice(mark, tick)}.` };
}

/** Dollars → a size on the market's step, big enough for its minimum order. */
export function sizeFor(notional, { mark, step, minNotional, baseMin }, reduce) {
  const dp = decimalsOf(step), snap = (q, round) => parseFloat((round(q / step) * step).toFixed(dp));
  let qty = snap(notional / mark, (x) => Math.floor(x + 1e-9));
  if (!reduce && qty * mark < minNotional) qty = snap(minNotional / mark, (x) => Math.ceil(x - 1e-9)); // flooring can dip just under the minimum
  if (!reduce && qty < baseMin) qty = baseMin;
  return qty;
}

/**
 * @param {string[]} parts @param {Request} request @param {any} env
 * @param {{ ctx?: { waitUntil?: (p: Promise<any>) => void }, wait?: (ms: number) => Promise<any> }} [o]
 */
export async function handleTrade(parts, request, env, o = {}) {
  if (parts[0] === "trade" && request.method === "POST") {
    return run("trade", request, env, o);
  }
  if (parts[0] === "close-position" && request.method === "POST") {
    return run("close", request, env, o);
  }
  if (parts[0] === "cancel" && request.method === "POST") {
    return run("cancel", request, env, o);
  }
  if (parts[0] === "order-status" && request.method === "POST") {
    return run("status", request, env, o);
  }
  if (parts[0] === "set-sl-tp" && request.method === "POST") {
    return run("exits", request, env, o);
  }
  if (parts[0] === "trail-stop" && request.method === "POST") {
    return run("trail", request, env, o);
  }
  return null;
}

async function run(what, request, env, { ctx, wait = sleep }) {
  let body;
  try { body = await request.json(); } catch { body = null; }
  if (!body || typeof body !== "object") return json({ error: "invalid json" }, request, 400);
  const work = (async () => {
    try {
      const go = what === "cancel" || what === "status" ? order(what, body, env, wait) : what === "exits" ? exits(body, env, wait) : what === "trail" ? trail(body, env, wait)
        : what === "close" || yes(body.closePosition) ? close(body, env, wait) : trade(body, env, wait);
      const { status, body: out } = await go;
      return json(out, request, status);
    } catch (e) {
      console.error("[trade] failed:", e?.message);
      if (what === "status") return json({ ok: false, error: "orderly_unread", message: "Something broke while reading the order. Nothing was changed." }, request, 500);
      return json({ ok: false, error: "check_positions", message: "Something broke while this was running, so it can’t be said whether it went through. Check your positions on the Trade page before you do anything else." }, request, 500);
    }
  })();
  // The caller hanging up must not stop the look for the stop halfway.
  try { ctx?.waitUntil?.(work); } catch { /* it runs with the request */ }
  return work;
}

const ioOf = (signer, env, wait) => ({ call: orderlyCall(signer), lease: (key, ttl) => holdLease(env, key, ttl), sleep: wait, now: () => Date.now() });
const yes = (v) => v === true || String(v).toLowerCase() === "true"; // "false" as text must never close anything
const sideOf = (v) => (["BUY", "SELL"].includes(String(v).toUpperCase().trim()) ? String(v).toUpperCase().trim() : null);

/** /cancel and /order-status: one order by its id. */
async function order(what, body, env, wait) {
  const id = String(body.orderId ?? "").trim();
  const no = (error, message) => ({ status: 400, body: { ok: false, error, message } });
  if (!id) return no("orderId required", "Send the orderId the trade gave back. Nothing was changed.");
  if (!/^[0-9]{1,18}$/.test(id)) return no("bad_order_id", "An orderId is a number. Nothing was changed.");
  const symbol = body.symbol ? normalizeSymbol(body.symbol) : null;
  if (body.symbol && !symbol) return no("bad_symbol", "That isn’t a market name. Nothing was changed.");
  const kind = body.orderKind ? String(body.orderKind).toLowerCase() : null;
  if (kind && !["limit", "bracket"].includes(kind)) return no("bad_order_kind", "orderKind is \"limit\" or \"bracket\". Nothing was changed.");
  const signer = await signerOf(body, env);
  if (!signer.ok) return { status: signer.status, body: signer.body };
  return (what === "cancel" ? runCancel : runStatus)({ id, kind, symbol }, ioOf(signer, env, wait));
}

async function close(body, env, wait) {
  if (!body.symbol) return { status: 400, body: { ok: false, error: "symbol required" } };
  const symbol = normalizeSymbol(body.symbol);
  if (!symbol) return { status: 400, body: bad("bad_symbol", "That isn’t a market name.") };
  // Part of a position. Anything that reads like a part and isn't one of the two names is refused: it must never close it all.
  const no = (error, message) => ({ status: 400, body: { ok: false, error, message: `Nothing was closed. ${message}` } });
  const other = ["percentage", "pct", "fraction", "portion", "size", "qty", "amount"].find((k) => given(body[k]));
  if (other) return no("unknown_part", `\`${other}\` isn’t a field here. For part of a position send \`percent\` (1 to 100) or \`quantity\` (coins); leave both out to close all of it.`);
  const hasPct = given(body.percent), hasQty = given(body.quantity);
  if (hasPct && hasQty) return no("pick_one_part", "Send `percent` or `quantity`, not both.");
  const percent = hasPct ? num(body.percent) : null, quantity = hasQty ? num(body.quantity) : null;
  if (hasPct && !(percent > 0 && percent <= 100)) return no("bad_percent", "`percent` is a number above 0, up to 100.");
  if (hasQty && !(quantity > 0 && Number.isFinite(quantity))) return no("bad_quantity", "`quantity` is an amount of the coin, above 0.");
  if (body.clientOrderId !== undefined && !CLIENT_ID.test(String(body.clientOrderId))) return no("bad_client_order_id", CLIENT_ID_SAY);
  const signer = await signerOf(body, env);
  if (!signer.ok) return { status: signer.status, body: signer.body };
  const market = await readMarket(symbol); // a full close only prints prices with it: it never waits on it
  const plan = { wallet: signer.wallet, symbol, coin: coinLabel(symbol), side: sideOf(body.side), tick: market?.tick ?? null };
  if (!hasPct && !hasQty) return runClose(plan, ioOf(signer, env, wait));
  return runPartClose({ ...plan, percent, quantity, step: market?.step ?? null, clientOrderId: body.clientOrderId === undefined ? null : String(body.clientOrderId) }, ioOf(signer, env, wait));
}

/** Orderly's list of stock, index, metal and energy markets, keyed by name. null = unread (marketFees then takes the higher rate). */
async function readRwa() {
  try {
    const d = (await (await fetch(`${ORDERLY}/v1/public/rwa/info`, { signal: AbortSignal.timeout(TIMEOUT_MS) })).json())?.data;
    const rows = Array.isArray(d) ? d : d?.rows;
    return Array.isArray(rows) && rows.length ? Object.fromEntries(rows.map((x) => [x.symbol, x])) : null;
  } catch { return null; }
}

/** The price of a stop or target on the market's step. */
const onStep = (v, tick) => (tick ? parseFloat((Math.round(v / tick) * tick).toFixed(decimalsOf(tick))) : v);

/** /set-sl-tp: a stop and / or target on the position that is open. */
async function exits(body, env, wait) {
  const { symbol: raw, stopLoss: sl, takeProfit: tp } = body;
  const no = (status, error, message, more = {}) => ({ status, body: { ok: false, error, message: `Nothing was changed. ${message}`, ...more } });
  if (!raw || (!asked(sl) && !asked(tp))) return { status: 400, body: { error: "symbol and at least one of stopLoss or takeProfit required" } };
  const symbol = normalizeSymbol(raw);
  if (!symbol) return no(400, "bad_symbol", "That isn’t a market name.");
  const breakeven = String(sl).trim().toLowerCase() === "breakeven";
  if (asked(sl) && !breakeven && !(num(sl) > 0 && Number.isFinite(num(sl)))) return no(400, "bad_stop", `stopLoss is a price or "breakeven", not ${String(sl).slice(0, 24)}.`);
  if (asked(tp) && !(num(tp) > 0 && Number.isFinite(num(tp)))) return no(400, "bad_target", `takeProfit is a price, not ${String(tp).slice(0, 24)}.`);
  const signer = await signerOf(body, env);
  if (!signer.ok) return { status: signer.status, body: signer.body };
  const market = await readMarket(symbol), coin = coinLabel(symbol);
  if (!market) return no(502, "failed to fetch mark price", `Orderly didn’t give a price and rules for ${coin}.`, { symbol });
  const { tick, mark } = market;
  const stop = !asked(sl) ? null : breakeven ? "breakeven" : onStep(num(sl), tick), target = asked(tp) ? onStep(num(tp), tick) : null;
  if (stop === 0 || target === 0) return no(400, stop === 0 ? "bad_stop" : "bad_target", `That is under ${coin}’s smallest price step.`);
  const call = orderlyCall(signer);
  const fees = async () => {
    const r = await call("GET", "/v1/client/info").catch(() => null);
    return r?.success === true && r.data ? { info: r.data, rwa: await readRwa() } : null;
  };
  return runExits({ wallet: signer.wallet, symbol, coin, stop, target, tick, mark, fees }, { ...ioOf(signer, env, wait), call });
}

/** /trail-stop: Orderly's own trailing stop on the position that is open. */
async function trail(body, env, wait) {
  const no = (status, error, message, more = {}) => ({ status, body: { ok: false, error, message: `Nothing was changed. ${message}`, ...more } });
  const symbol = body.symbol ? normalizeSymbol(body.symbol) : null;
  if (!symbol) return no(400, body.symbol ? "bad_symbol" : "symbol required", body.symbol ? "That isn’t a market name." : "Say which market.");
  const hasPct = given(body.percent), hasDist = given(body.distance);
  if (hasPct === hasDist) return no(400, "pick_one_distance", "Say how far behind: `percent` (0.1 to 5) or `distance` (dollars), one of the two.");
  const by = hasPct ? "pct" : "usd", typed = num(hasPct ? body.percent : body.distance);
  if (!(typed > 0) || !Number.isFinite(typed)) return no(400, "bad_distance", "How far behind is a number above 0.");
  if (by === "pct" && !(typed >= TRAIL_MIN_PCT && typed <= TRAIL_MAX_PCT)) return no(400, "bad_distance", `A trail in percent is ${TRAIL_MIN_PCT} to ${TRAIL_MAX_PCT}: Orderly’s limits. For a wider one use \`distance\` in dollars.`);
  const signer = await signerOf(body, env);
  if (!signer.ok) return { status: signer.status, body: signer.body };
  const market = await readMarket(symbol), coin = coinLabel(symbol);
  if (!market || !market.tick) return no(502, "failed to fetch mark price", `Orderly didn’t give a price and rules for ${coin}.`, { symbol });
  const n = by === "pct" ? Math.round(typed * 1e4) / 1e4 : onStep(typed, market.tick);
  if (!(n > 0) || (by === "usd" && n >= market.mark)) return no(400, "bad_distance", `${coin} is at ${tickPrice(market.mark, market.tick)}: the distance has to be smaller than that, and at least ${market.tick}.`);
  return runTrail({ wallet: signer.wallet, symbol, coin, by, n, tick: market.tick, mark: market.mark }, ioOf(signer, env, wait));
}

async function trade(body, env, wait) {
  if (!body.symbol || !body.side || !body.notional) return { status: 400, body: { ok: false, error: "symbol, side, and notional (USDC) required" } };
  const symbol = normalizeSymbol(body.symbol), side = sideOf(body.side), notional = num(body.notional), reduce = yes(body.reduceOnly);
  if (!symbol) return { status: 400, body: bad("bad_symbol", "That isn’t a market name.") };
  if (!side) return { status: 400, body: bad("bad_side", "side is BUY (long) or SELL (short).") };
  if (!(notional > 0) || !Number.isFinite(notional)) return { status: 400, body: bad("bad_size", "notional is the trade’s size in dollars, above 0.") };
  const type = String(body.orderType || "MARKET").toUpperCase().trim(), limit = type === "LIMIT", priced = asked(body.price) || asked(body.limitPrice);
  if (!limit && type !== "MARKET") return { status: 400, body: bad("bad_order_type", "orderType is MARKET or LIMIT.") };
  if (limit && !priced) return { status: 400, body: bad("price_required", "A limit order needs `price`.") };
  if (!limit && priced) return { status: 400, body: bad("price_without_limit", "A price only goes with orderType LIMIT. Without it this would have filled at the market price.") };
  if (body.clientOrderId !== undefined && !CLIENT_ID.test(String(body.clientOrderId))) return { status: 400, body: bad("bad_client_order_id", CLIENT_ID_SAY) };
  const signer = await signerOf(body, env);
  if (!signer.ok) return { status: signer.status, body: signer.body };
  console.log("[trade]", JSON.stringify({ symbol, side, type, notional, leverage: body.leverage, stop: asked(body.stopLoss), target: asked(body.takeProfit), reduce }));

  const market = await readMarket(symbol), coin = coinLabel(symbol);
  if (!market) return { status: 502, body: bad("failed to fetch mark price", `Orderly didn’t give a price and rules for ${coin}. It may not be listed there.`, { symbol }) };
  const { mark, tick, minNotional } = market;
  if (reduce && (asked(body.stopLoss) || asked(body.takeProfit))) return { status: 400, body: bad("bad_stop", "This trade only takes size off, so a stop or target can’t go with it.") };
  const asking = limit ? body.price ?? body.limitPrice : null, price = limit ? limitPrice(asking, side, tick) : null;
  if (limit && !price) return { status: 400, body: bad("bad_price", `The limit price (${String(asking).slice(0, 24)}) isn’t a price.`) };
  // Where the trade would start: a limit's own price, unless it is already past the market and fills at once.
  const entry = !limit ? mark : side === "BUY" ? Math.min(price, mark) : Math.max(price, mark);
  const stop = exitLevel(body.stopLoss, { kind: "stop", side, mark: entry, tick }), target = exitLevel(body.takeProfit, { kind: "target", side, mark: entry, tick });
  if (stop.error) return { status: 400, body: bad("bad_stop", stop.error) };
  if (target.error) return { status: 400, body: bad("bad_target", target.error) };
  // The wrong side of the limit price itself can't come right later, so it is refused at once.
  for (const [kind, level] of [["stop", stop], ["target", target]]) {
    if (!limit || !level.price) continue;
    const below = (side === "BUY") === (kind === "stop");
    if (!(below ? level.price < price : level.price > price)) {
      return { status: 400, body: bad(kind === "stop" ? "bad_stop" : "bad_target", `A ${side === "BUY" ? "long" : "short"}’s ${kind} has to be ${below ? "below" : "above"} your limit price. You asked for ${tickPrice(level.price, tick)} and the limit is ${tickPrice(price, tick)}.`) };
    }
  }

  const sizing = limit ? { ...market, mark: price } : market, qty = sizeFor(notional, sizing, reduce);
  if (!(qty > 0) || (!reduce && notional < minNotional)) {
    return { status: 400, body: bad("below_min_notional", reduce ? `$${notional} is less than the smallest ${coin} size.` : `The smallest ${coin} order is $${minNotional}. You asked for $${notional}.`, { notional, minNotional }) };
  }
  const wanted = Math.max(1, Math.floor(num(body.leverage ?? 1)) || 1);
  const leverage = Math.min(wanted, market.maxLeverage ?? wanted);
  const call = orderlyCall(signer);
  // Asked once it is known this isn't a retry of a trade that already went through.
  const check = async () => {
    const band = limit ? priceBand(side === "BUY" ? "LONG" : "SHORT", mark, market) : null;
    if (band && (price < band.min || price > band.max)) return { status: 400, body: bad("price_out_of_band", `Orderly takes a ${coin} limit between ${tickPrice(band.min, tick)} and ${tickPrice(band.max, tick)} right now. You asked for ${tickPrice(price, tick)}.`, { markPrice: mark }) };
    if (stop.wrongSide) return { status: 400, body: bad("bad_stop", stop.wrongSide, { markPrice: mark }) };
    if (target.wrongSide) return { status: 400, body: bad("bad_target", target.wrongSide, { markPrice: mark }) };
    if (reduce) return null;
    const holding = await call("GET", "/v1/client/holding").catch(() => null);
    if (!holding) return { status: 502, body: bad("orderly_unread", "Orderly didn’t answer. Try again in a moment.") };
    if (holding.success !== true) return { status: 401, body: bad("auth failed", `Orderly didn’t accept this wallet’s trading key: ${holding.message || holding.code || "no reason given"}.`, { detail: holding }) };
    const usdc = holding.data?.holding?.find((h) => h.token === "USDC"), free = num(usdc?.holding), needed = (qty * sizing.mark) / leverage;
    if (free > 0 && needed > free * 0.95) return { status: 400, body: bad("insufficient_margin", `This needs about $${needed.toFixed(2)} of margin at ${leverage}x and the account holds $${free.toFixed(2)}. Make it smaller or deposit more.`, { freeCollateral: free, requiredMargin: needed }) };
    return null;
  };

  const out = await (limit ? runLimit : runTrade)({ wallet: signer.wallet, symbol, coin, side, notional, qty, leverage, stop: stop.price, target: target.price, reduce, tick, check, price,
    clientOrderId: body.clientOrderId === undefined ? null : String(body.clientOrderId) }, { ...ioOf(signer, env, wait), call });
  const moved = limit && out.body.ok && price !== num(asking) ? `${coin} prices move in steps of ${tick}, so your limit was set at ${tickPrice(price, tick)}.` : null;
  const atOnce = limit && out.body.ok && entry !== price ? "Your limit was past the market price, so it could fill at once." : null;
  const capped = !reduce && leverage < wanted && out.body.ok ? `${coin}’s highest leverage is ${leverage}x, so ${leverage}x was used, not ${wanted}x.` : null;
  return { status: out.status, body: {
    ...out.body, ...(capped || moved || atOnce ? { message: [out.body.message, moved, atOnce, capped].filter(Boolean).join(" ") } : {}),
    // What earlier replies carried, unchanged.
    symbol, side, markPrice: mark, qtyStep: market.step, minNotional, validNotional: notional, actualNotional: Number((qty * sizing.mark).toFixed(2)), quantity: qty, notional,
    ...(reduce ? {} : { leverage }), ...(out.body.orderId ? { order: { success: true, data: { order_id: out.body.orderId } } } : {}), mode: "multi-user",
  } };
}
