// ── Simple Trade's ticket (borst 2026-12-23, PR 2 of the /perp redesign) ───────────────────────────────────────────────
// Everything the ticket decides and prints, pure and tested (simpleTicket.test.mjs); the component formats nothing and
// useSimpleOrders.ts only connects these rules to Orderly. In order:
//   • size: the box is POSITION VALUE in dollars; snapped DOWN to the market's step, held to what Orderly's own maximum
//     formula (@orderly.network/perp `account.maxQty`, the one Pro uses) gives at the leverage picked here;
//   • one gate: every number the button depends on is read AND fresh, or the button says what it is waiting for;
//   • the Orderly bodies, shaped as Orderly's SDK shapes them (test-pinned to its source): a plain order on /v1/order; with
//     a take profit or stop, ONE bracket on /v1/algo/order, so the exits are part of the entry and can't be left off it;
//   • the run: leverage (only when it differs) → the order → what happened, in words. A lost reply is looked up by our own
//     order id and is never called "nothing placed".
// Cross margin only: a market set to isolated is sent to Pro, where Orderly's isolated form is.

import { account as orderly } from "@orderly.network/perp";
import { bracketLiqEst, imrFactorOf } from "./bracketLiqEst.mjs";
import { answered, entryFrom, errWords, orderIdFrom } from "./orderReply.mjs";
import { fundingLine, FUNDING_UNREAD } from "./fundingLine.mjs";
import { marketFees } from "./marketFees.mjs";
import { ASSUMED_TAKER_BPS } from "./paperCosts.mjs";
import { usd } from "./riskDesk.mjs";
import { coinLabel } from "./ticker.mjs";
import { decimalsOf, inputPrice, tickPrice } from "./tickPrice.mjs";

/** @typedef {"LONG"|"SHORT"} Side */
/** @typedef {{ symbol: string, side: Side, type: "MARKET"|"LIMIT", qty: number, price: number|null, tp: number|null, sl: number|null, leverage: number, setLeverage: boolean, slippagePct: number, usd: string, opposite: boolean }} Plan */
/** @typedef {{ bid: number, ask: number, at: number }} BestPrices */

const num = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export const LEVERAGES = Object.freeze([1, 2, 5, 10]);
export const SIZE_PCTS = Object.freeze([25, 50, 75, 100]);
/** The one-tap exits: how far the PRICE moves from the entry, not what the margin makes. */
export const TP_PCTS = Object.freeze([2, 5, 10]);
export const SL_PCTS = Object.freeze([1, 2, 5]);
export const ORDER_TAG = "nexus_simple";

// ── Before a wallet connects: the same maths on an account that holds just this trade's margin. Nothing here can be sent. ──
export const PREVIEW_LEVERAGE = 2;
const PREVIEW_ACCOUNT = Object.freeze({ futures_taker_fee_rate: ASSUMED_TAKER_BPS, futures_maker_fee_rate: ASSUMED_TAKER_BPS });
const PREVIEW_LINE = `Preview: ${ASSUMED_TAKER_BPS / 100}% fee, only this margin in the account.`;

// ── The two settings Simple shares with Pro (Orderly's own keys, so changing one there changes it here) ──
export const CONFIRM_KEY = "orderly_order_confirm";
export const SLIPPAGE_KEY = "orderly-slippage";
export const DEFAULT_SLIPPAGE_PCT = 1;
const stored = (raw) => { try { return JSON.parse(raw); } catch { return raw; } };
/** On unless it was switched off in Pro. */
export const needsConfirm = (raw) => stored(raw) !== false;
/** The market-order slippage cap in %, 1 unless Pro has another. Never "no cap": a blank or broken value reads 1. */
export function slippagePct(raw) {
  const n = num(stored(raw));
  return n != null && n > 0 && n <= 100 ? n : DEFAULT_SLIPPAGE_PCT;
}

/**
 * What was typed, as a plain number text. A comma is a decimal point (many phone keyboards only have one) unless the
 * whole text is a pasted "1,000" / "12,500.50".
 */
export function cleanNumber(text, maxDp = 8) {
  let s = String(text ?? "").replace(/[\s$]/g, "");
  s = /^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(s) ? s.replace(/,/g, "") : s.replace(/,/g, ".");
  s = s.replace(/[^\d.]/g, "");
  const i = s.indexOf(".");
  if (i < 0) return s.slice(0, 12);
  const dp = Math.max(0, maxDp);
  return dp === 0 ? s.slice(0, i).slice(0, 12) : `${s.slice(0, i).slice(0, 12)}.${s.slice(i + 1).replace(/\./g, "").slice(0, dp)}`;
}

/** The leverage pills: 1 / 2 / 5 / 10 up to the market's maximum. Any other one is typed, and the box shows it. */
export const leverageChoices = (max) => LEVERAGES.filter((l) => num(max) == null || l <= num(max));
/**
 * The leverage box. `text` = what was typed or tapped, null = untouched: the account's own, or 1× (as Pro) on a coin Orderly has
 * none for once its list is `read`; `current` stays null there, so the order sets it. Orderly takes whole numbers from 1 to
 * the market's max: over it is set to the max and says so, a fraction rounds DOWN and says so (the dot stays in the box: dropping
 * it would turn 7.5 into 75), blank or under 1 is no leverage at all, never the account's behind an empty box.
 */
export function leverageBox({ text, current, max, coin, read = false }) {
  const m = num(max), lim = m == null ? { range: null, maxText: null } : { range: `1 to ${m}×`, maxText: `max ${m}×` };
  if (text == null) { const own = num(current) ?? (read ? 1 : null); return { leverage: own, shown: own == null ? "" : String(own), ...lim, note: null }; }
  const typed = num(text);
  if (!(typed >= 1)) return { leverage: null, shown: String(text), ...lim, note: null };
  if (m != null && typed > m) return { leverage: m, shown: String(m), ...lim, note: `${coin} goes up to ${m}×, so it’s set to ${m}×.` };
  const whole = Math.floor(typed);
  return { leverage: whole, shown: String(text), ...lim, note: whole === typed ? null : `Leverage is a whole number, so this uses ${whole}×.` };
}

const steps = (v, step, round) => parseFloat((round(v / step + (round === Math.floor ? 1e-9 : round === Math.ceil ? -1e-9 : 0)) * step).toFixed(decimalsOf(step)));
/** A price or size at the market's own step; 0 = unusable. */
export const snap = (v, step, round) => (num(v) > 0 && num(step) > 0 ? steps(num(v), num(step), round) : 0);

/** Orderly's margin rate for a position this big: the leverage picked, the market's floor, or its size-based rate. */
const marginRate = (notional, leverage, info, factor) => Math.max(1 / leverage, num(info?.base_imr) ?? 0, (factor ?? 0) * Math.abs(notional) ** 0.8);

/**
 * The most Orderly will let this side open now, in coins, at `leverage`. null = an input isn't read.
 * `positions` = every row Orderly keeps (a market with only resting orders has one too, at size 0: its margin is taken).
 */
export function maxOrderQty({ side, symbol, mark, leverage, collateral, positions, accountInfo, infos, rwaMarkets }) {
  const info = infos?.[symbol], m = num(mark), lev = num(leverage), col = num(collateral);
  const fee = marketFees(accountInfo, symbol, rwaMarkets).taker;
  if (!info || !(m > 0) || !(lev >= 1) || col == null || !Array.isArray(positions) || fee == null) return null;
  const cross = positions.filter((p) => p && p.margin_mode !== "ISOLATED");
  const here = cross.find((p) => p.symbol === symbol), others = cross.filter((p) => p.symbol !== symbol);
  const get = Object.fromEntries(others.map((p) => [p.symbol, (key, d) => infos[p.symbol]?.[key] ?? d]));
  const otherIMs = orderly.otherIMs({
    positions: others, symbolInfo: get, IMR_Factors: accountInfo.imr_factor ?? {},
    markPrices: Object.fromEntries(others.map((p) => [p.symbol, num(p.mark_price) ?? 0])),
  });
  const q = orderly.maxQty(side === "LONG" ? "BUY" : "SELL", {
    symbol, markPrice: m, baseMaxQty: num(info.base_max) ?? Infinity, totalCollateral: col, maxLeverage: lev, takerFeeRate: fee,
    baseIMR: num(info.base_imr) ?? 0, otherIMs, positionQty: num(here?.position_qty) ?? 0,
    buyOrdersQty: num(here?.pending_long_qty) ?? 0, sellOrdersQty: num(here?.pending_short_qty) ?? 0,
    IMR_Factor: imrFactorOf(accountInfo, info, symbol) ?? 0,
  });
  return Number.isFinite(q) && q > 0 ? snap(q, info.base_tick, Math.floor) : 0;
}

/** The dollars on a button: whole from $100, cents under it. */
export const sizeUsd = (v) => (num(v) >= 100 ? `$${Math.round(num(v)).toLocaleString("en-US")}` : usd(v));
const feeUsd = (v) => (v > 0 && v < 0.01 ? "<$0.01" : usd(v));
const signedUsd = (v) => (Math.round(v * 100) === 0 ? "$0.00" : `${v > 0 ? "+" : ""}${usd(v)}`);
const sideWord = (qty) => (qty > 0 ? "long" : "short");

/** Orderly refuses a limit too far from the mark, on its own uneven band (`price_range` against you, `price_scope` away). */
export function priceBand(side, mark, info) {
  const range = num(info?.price_range), scope = num(info?.price_scope), m = num(mark);
  if (range == null || scope == null || !(m > 0)) return null;
  return side === "LONG" ? { min: m * (1 - scope), max: m * (1 + range) } : { min: m * (1 - range), max: m * (1 + scope) };
}

/** Older than this, a best bid and ask is not one to price from. */
export const BEST_STALE_MS = 30_000;
/**
 * The one-tap limit price: halfway between the best bid and ask, snapped so a buy never rounds up into the ask nor a sell down into the bid.
 * No fresh pair = the mark, and the button says "Mark".
 * @param {{ best: BestPrices|null, side: Side, mark: number|null, tick: number|null, now: number }} o
 */
export function midPrice({ best, side, mark, tick, now }) {
  const ok = best && best.bid > 0 && best.ask > best.bid && now - best.at <= BEST_STALE_MS;
  return ok ? { label: "Mid", text: inputPrice(snap((best.bid + best.ask) / 2, tick, side === "LONG" ? Math.floor : Math.ceil), tick) } : { label: "Mark", text: inputPrice(mark, tick) };
}

/** The button while neither side is picked. */
export const PICK_SIDE = "Pick Long or Short";
const same = (a, b) => (a === b ? a : null);
const sameRows = (a, b) => a.map((r, i) => ({ ...r, value: same(r.value, b[i]?.value) ?? "—" }));
/**
 * The ticket for this render. `side` null = neither picked (a link that named none): it shows only what is the same both ways, so
 * nothing on it leans, and it never has an order.
 * @param {Omit<Parameters<typeof ticketFor>[0], "side"> & { side: Side|null }} o
 * @returns {ReturnType<typeof ticketFor>}
 */
export function simpleTicket(o) {
  if (o.side) return ticketFor({ ...o, side: o.side });
  const a = ticketFor({ ...o, side: "LONG", armed: null }), b = ticketFor({ ...o, side: "SHORT", armed: null });
  const early = a.early && b.early && a.label === b.label; // what stands in the way before a side matters
  return {
    ...a, label: early ? a.label : PICK_SIDE, why: early ? a.why : null, how: o.preview && !early ? PICK_SIDE : same(a.how, b.how) ?? "", ready: false, pro: early && a.pro, deposit: early && a.deposit, plan: null,
    draft: { limit: same(a.draft.limit, b.draft.limit), tp: same(a.draft.tp, b.draft.tp), sl: same(a.draft.sl, b.draft.sl) },
    tpShown: o.tpPct == null ? null : "", slShown: o.slPct == null ? null : "", tp: null, sl: null,
    maxUsd: same(a.maxUsd, b.maxUsd), maxText: same(a.maxText, b.maxText), sizeShown: same(a.sizeShown, b.sizeShown), qtyText: same(a.qtyText, b.qtyText),
    compact: sameRows(a.compact, b.compact), facts: sameRows(a.facts, b.facts), note: same(a.note, b.note),
  };
}

/**
 * The whole ticket for one side.
 * `preview` = no wallet that can trade: the numbers of an account holding only this trade's margin, and never an order.
 * `tpPct` / `slPct` = a tapped exit, which follows the price until the order is `armed`, then stays where it was armed.
 * `waiting` = what it is still waiting for (waitingFor), in the button's words; null = every read is in and fresh.
 * @param {{ symbol: string, side: Side, type: "MARKET"|"LIMIT", sizeText?: string, pct?: number|null, priceText?: string, tpText?: string, slText?: string,
 *   leverageText?: string|null, leveragesRead?: boolean, currentLeverage?: number|null, marginMode?: string, mark?: number|null, infos?: Record<string, any>|null, accountInfo?: any, rwaMarkets?: Record<string, unknown>|null,
 *   preview?: boolean, tpPct?: number|null, slPct?: number|null, armed?: Plan|null, free?: number|null, canDeposit?: boolean, unlisted?: boolean, collateral?: number|null, positions?: any[]|null, slippage?: number, funding?: { rate: number, periodH: number }|null, clock?: { rate: string, periodH: number|null, left: string|null }|null, waiting?: string|null }} o
 */
function ticketFor(o) {
  const { symbol, side, type, preview = false } = o;
  const long = side === "LONG", dir = long ? 1 : -1, coin = coinLabel(symbol), limit = type === "LIMIT";
  const info = o.infos?.[symbol] ?? null, tick = num(info?.quote_tick), step = num(info?.base_tick), mark = num(o.mark);
  const max = num(info?.base_imr) > 0 ? Math.floor(1 / num(info.base_imr) + 1e-9) : null;
  const accountInfo = preview ? PREVIEW_ACCOUNT : o.accountInfo;
  const current = preview ? Math.min(PREVIEW_LEVERAGE, max ?? PREVIEW_LEVERAGE) : num(o.currentLeverage), box = leverageBox({ text: o.leverageText ?? null, current, max, coin, read: o.leveragesRead }), leverage = box.leverage;
  const slippage = num(o.slippage) ?? DEFAULT_SLIPPAGE_PCT;

  // a buy limit is snapped down and a sell up: never worse than typed
  const limitPx = limit ? snap(o.priceText, tick, long ? Math.floor : Math.ceil) || null : null;
  const px = limit ? limitPx : mark;
  const crosses = limit && limitPx != null && mark > 0 && (long ? limitPx >= mark : limitPx <= mark);
  const fillPx = limit && !crosses ? limitPx : mark;

  const rows = preview ? [] : Array.isArray(o.positions) ? o.positions : null;
  const held = rows ? rows.filter((p) => p?.symbol === symbol && p.margin_mode !== "ISOLATED").reduce((a, p) => a + (num(p.position_qty) ?? 0), 0) : 0;
  const maxQ = rows && !preview ? maxOrderQty({ side, symbol, mark, leverage, collateral: o.collateral, positions: rows, accountInfo, infos: o.infos, rwaMarkets: o.rwaMarkets }) : null;
  const pct = num(o.pct);
  const typed = num(o.sizeText);
  const qty = pct != null ? (maxQ ? snap((maxQ * pct) / 100, step, Math.floor) : 0) : px > 0 && typed > 0 ? snap(typed / px, step, Math.floor) : 0;
  const notional = px > 0 ? qty * px : 0;

  const against = held !== 0 && Math.sign(held) !== dir;
  const closing = against ? Math.min(Math.abs(held), qty) : 0;
  const factor = imrFactorOf(accountInfo, info, symbol);
  const opening = (qty - closing) * (px ?? 0);
  const margin = leverage >= 1 && opening > 0 ? opening * marginRate(opening, leverage, info, factor) : 0;

  const { taker, maker } = marketFees(accountInfo, symbol, o.rwaMarkets);
  const feeBps = limit && !crosses ? maker : taker;
  const exitAt = (away, text, held) => (num(away) == null ? snap(text, tick, Math.round) : num(held) ?? snap(fillPx * (1 + (dir * away) / 100), tick, Math.round)) || null;
  const tp = exitAt(o.tpPct, o.tpText, o.armed?.tp), sl = exitAt(o.slPct == null ? null : -o.slPct, o.slText, o.armed?.sl);
  // what it leaves once the fee in and the taker fee out are paid
  const leg = (p) => (p == null || !(fillPx > 0) || !(qty > 0) || feeBps == null || taker == null ? null : qty * ((p - fillPx) * dir - (fillPx * feeBps + p * taker) / 10_000));
  const legView = (p) => { const v = leg(p); return v == null ? null : { text: signedUsd(v), tone: Math.round(v * 100) === 0 ? "flat" : v > 0 ? "up" : "down" }; };

  const collateralAt = preview ? margin : num(o.collateral) == null || !(fillPx > 0) || !(mark > 0) ? num(o.collateral) : num(o.collateral) + held * (fillPx - mark);
  const liq = bracketLiqEst({
    symbol, plan: { symbol, side, qty }, mark: fillPx, rules: info, accountInfo, totalCollateral: collateralAt, rows, takerFeeBps: taker,
  });
  const fee = feeBps != null && notional > 0 ? (notional * feeBps) / 10_000 : null;

  const minUsd = info && px > 0 ? Math.max(num(info.min_notional) ?? 0, (num(info.base_min) ?? 0) * px) : 0;
  const band = limit ? priceBand(side, mark, info) : null;
  const pxText = (p) => tickPrice(p, tick);

  let early = true; // what is in the way has nothing to do with the order's own numbers
  // the first thing in the way: `label` on the button, `why` under it when the button can't hold it
  const stop = (() => {
    if (o.unlisted) return { label: `${coin} isn’t listed here`, why: null };
    if (o.marginMode === "ISOLATED") return { pro: true, label: `Trade ${coin} in Pro`, why: `${coin} is on isolated margin. Simple trades cross margin only.` };
    if (o.waiting) return { label: o.waiting, why: null };
    if (!info || !(step > 0) || !(tick > 0)) return { label: `Reading ${coin}’s order rules…`, why: null };
    if (!(mark > 0)) return { label: "Waiting for a live price…", why: null };
    if (!preview && (!rows || num(o.collateral) == null || !accountInfo)) return { label: "Reading your account…", why: null };
    if (!(leverage >= 1)) return { label: "Enter your leverage", why: null };
    if (!preview && maxQ == null) return { label: "Reading your account…", why: null };
    if (maxQ === 0) return rows.some((p) => num(p?.position_qty) || num(p?.pending_long_qty) || num(p?.pending_short_qty))
      ? { label: `No collateral free at ${leverage}×`, why: "Your open positions and orders are using it." }
      : o.canDeposit ? { deposit: true, label: "Deposit USDC to trade", why: "Your trading account has nothing to trade with yet." }
        : { label: "No USDC to trade with", why: "Deposit from the wallet this phone is linked to." };
    early = false;
    if (limit && limitPx == null) return { label: "Enter a price", why: null };
    if (band && limitPx > band.max) return { label: "Price is too high", why: `Orderly takes a ${long ? "buy" : "sell"} up to ${pxText(snap(band.max, tick, Math.floor))} right now.` };
    if (band && limitPx < band.min) return { label: "Price is too low", why: `Orderly takes a ${long ? "buy" : "sell"} from ${pxText(snap(band.min, tick, Math.ceil))} right now.` };
    if (pct == null && !(typed > 0)) return { label: "Enter a size", why: null };
    if (notional < minUsd || !(qty > 0)) return { label: `Minimum is ${usd(minUsd)}`, why: null };
    if (maxQ != null && qty > maxQ) return { label: `Max is ${sizeUsd(maxQ * px)} at ${leverage}×`, why: null };
    if ((tp || sl) && against) return { label: "Remove TP / SL to close", why: `This order closes your ${coin} ${sideWord(held)}, so it can’t carry its own exits.` };
    if (tp && (tp - fillPx) * dir <= 0) return { label: "Take profit is on the wrong side", why: `A ${long ? "long" : "short"} takes profit ${long ? "above" : "below"} ${pxText(fillPx)}.` };
    if (sl && (sl - fillPx) * dir >= 0) return { label: "Stop loss is on the wrong side", why: `A ${long ? "long" : "short"} stops out ${long ? "below" : "above"} ${pxText(fillPx)}.` };
    if (sl && liq.state === "unread") return { label: "Reading your liquidation price…", why: null };
    if (sl && liq.state === "price" && (sl - liq.price) * dir <= 0) return { label: "Stop loss is past liquidation", why: `Liquidation comes first, at about ${pxText(liq.price)}. Move the stop closer, or lower the size.` };
    return preview ? { idle: true, label: "Connect a wallet to trade", why: null } : null;
  })();

  const verb = long ? "Long" : "Short";
  const tooBig = maxQ != null && qty > maxQ; // it can't be opened, so it has no liquidation price
  const sizeText = sizeUsd(notional);
  // this order's own: what it closes stops costing, and an open position's own line is on its card
  const cost = tooBig || !(opening > 0) ? FUNDING_UNREAD : fundingLine({ side, notional: opening, funding: o.funding });
  const blank = !(qty > 0), sized = !blank && leverage >= 1;
  const rate = (bps) => (bps == null ? null : `${+(bps / 100).toFixed(4)}%`);
  const clock = o.clock ?? null;
  // the account under the button: always three rows, so nothing moves when a balance lands
  const free = num(o.free), total = num(o.collateral);
  const gross = rows ? rows.reduce((a, p) => a + Math.abs((num(p?.position_qty) ?? 0) * (num(p?.mark_price) ?? 0)), 0) : null;
  const summary = preview
    ? [
      { label: "Collateral", value: "USDC" },
      { label: "Max leverage", value: max == null ? "—" : `${max}×` },
      { label: "Taker / Maker fees", value: `about ${rate(taker)} / ${rate(maker)}` },
    ]
    : [
      { label: "Available margin", value: free == null ? "—" : sizeUsd(Math.max(0, free)) },
      { label: "Margin used", value: free == null || total == null ? "—" : sizeUsd(Math.max(0, total - free)) },
      { label: "Account leverage", value: free == null || !(total > 0) || gross == null ? "—" : `${(gross / total).toFixed(2)}×` },
    ];
  return {
    coin, tick, max, leverage, qty, choices: leverageChoices(max), leverageBox: box,
    label: stop ? stop.label : preview ? `${verb} ${coin}` : `${verb} ${coin} · ${sizeText} · ${leverage}×`,
    maxUsd: maxQ != null && px > 0 ? maxQ * px : null,
    early, ready: !stop, pro: !!stop?.pro, deposit: !!stop?.deposit, draft: { limit: limitPx, tp, sl }, why: stop?.why ?? null,
    // the button is the wallet's own before one connects, so what is wrong with the preview is said under it
    tpShown: o.tpPct == null ? null : inputPrice(tp, tick), slShown: o.slPct == null ? null : inputPrice(sl, tick),
    maxText: maxQ && px > 0 ? `Max ${sizeUsd(maxQ * px)}` : null,
    // the box follows a % chip as the price moves; what was typed is never rewritten
    sizeShown: pct != null ? (notional > 0 ? notional.toFixed(2) : "") : null,
    qtyText: qty > 0 ? `${qty.toLocaleString("en-US", { maximumFractionDigits: 8 })} ${coin}` : null,
    // under 1024px: what the order takes, each once. Before a size a connected account sees its own balance and dashes, a preview nothing
    compact: preview && blank ? [] : [
      ...(preview ? [] : [{ label: "Avail", value: num(o.free) == null ? "—" : sizeUsd(Math.max(0, num(o.free))) }]),
      { label: tooBig ? "Needs" : "Margin", value: !sized ? "—" : usd(margin) },
      { label: "Est. liq", value: blank || tooBig ? "—" : liq.state === "price" ? pxText(liq.price) : liq.state === "none" ? "none" : "—" },
      { label: "Fee", value: blank || fee == null ? "—" : `${preview && fee >= 0.01 ? "about " : ""}${feeUsd(fee)}` },
    ],
    // from 1024px, the order preview: the same five rows with or without a wallet or a size
    facts: [
      { label: "Est. entry", value: fillPx > 0 ? pxText(fillPx) : "—" },
      { label: tooBig ? "Needs" : "Margin required", value: !(leverage >= 1) || (blank && typed > 0 && !info) ? "—" : usd(margin) },
      { label: "Est. liq. price", value: blank || tooBig ? "—" : liq.state === "price" ? pxText(liq.price) : liq.state === "none" ? "none" : "—" },
      blank || fee == null
        ? { label: "Est. fee", value: rate(feeBps) ?? "—" }
        : { label: "Est. fee", value: `${preview && fee >= 0.01 ? "about " : ""}${feeUsd(fee)}`, then: rate(feeBps) },
      { label: clock?.periodH ? `${clock.periodH}h funding` : "Funding", value: !clock?.periodH ? "—" : clock.left ? `${clock.rate} · ${clock.left}` : clock.rate, wide: true },
    ],
    summary,
    // the line under them: a day of funding, or that the order closes what is open (then no new funding is worth a line)
    note: blank ? null : closing === 0 ? cost : opening <= 0 ? `Closes ${sizeUsd(closing * px)} of your ${coin} ${sideWord(held)}`
      : `Closes your ${coin} ${sideWord(held)}, then opens a ${long ? "long" : "short"}`,
    leverageNote: held !== 0 && current >= 1 && leverage >= 1 && leverage !== current ? `Placing this also moves your open ${coin} ${sideWord(held)} from ${current}× to ${leverage}×.` : null,
    tp: legView(tp), sl: legView(sl),
    how: preview ? typed > 0 && !stop.idle ? stop.why || stop.label : PREVIEW_LINE : stop?.why || (o.waiting ? null : !limit ? `Fills now at the market price, up to ${slippage}% slippage.`
      : limitPx == null ? "Rests on Orderly until the market trades at your price."
        : Math.abs(limitPx / mark - 1) <= AT_MARKET ? "Right at the market: it can fill now or rest."
        : crosses ? `Fills now: your price is ${long ? "above" : "below"} the market.` : `Rests on Orderly until ${coin} trades at ${pxText(limitPx)}.`),
    plan: stop ? null : /** @type {Plan} */ ({ symbol, side, type, qty, price: limitPx, tp, sl, leverage, setLeverage: leverage !== current, slippagePct: slippage, usd: sizeText, opposite: against }),
  };
}

/** A limit this close to the mark can go either way: the mark isn't the best bid or ask. */
const AT_MARKET = 0.0005;
/** Older than this and a price is not one to trade on (the public read is every 5 s). */
export const PRICE_STALE_MS = 20_000;
/**
 * What the ticket is still waiting for, as the button's words; null = go. A source that stopped is not a source.
 * @param {{ priceAt?: number|null, connected?: boolean, accountLive?: boolean, heard?: boolean, holdingsRead?: boolean, positionsRead?: boolean, marginRead?: boolean, now: number }} o
 */
export function waitingFor({ priceAt, connected, accountLive, heard = true, holdingsRead, positionsRead, marginRead, now }) {
  if (!(num(priceAt) > 0) || now - num(priceAt) > PRICE_STALE_MS) return "Waiting for a live price…";
  if (!holdingsRead || !positionsRead || !marginRead) return "Reading your account…";
  return connected && accountLive ? null : heard ? "Reconnecting to your account…" : "Connecting to your account…";
}

/** Orderly's collateral reads 0 until its own maths has run: a 0 beside a USDC balance is "not read yet", never "you have none". */
export const collateralRead = (total, usdc) => num(total) != null && !(num(total) === 0 && num(usdc) > 0);

// ── The second tap ──
/** The button's words while it waits for the second tap: exactly the order that will be sent. */
export const confirmLabel = (p) => `Confirm ${p.side === "LONG" ? "Long" : "Short"} ${coinLabel(p.symbol)} · ${p.usd}`;
/** The confirm step lapses: its size was for the price it showed. */
export const CONFIRM_TTL_MS = 8_000;
/** A double tap is one tap: the second has to come after this. */
export const DOUBLE_TAP_MS = 350;
/** @returns {"arm"|"send"|"ignore"} */
export function tapResult({ confirm, armedAt, now }) {
  if (!confirm) return "send";
  if (armedAt == null || now - armedAt > CONFIRM_TTL_MS) return "arm";
  return now - armedAt < DOUBLE_TAP_MS ? "ignore" : "send";
}
/** Does the armed order still say what the button says? Anything but the size drifting with the price cancels it. */
export function sameOrder(a, b) {
  return !!a && !!b && ["symbol", "side", "type", "price", "tp", "sl", "leverage", "opposite"].every((k) => a[k] === b[k]) && Math.abs(a.qty - b.qty) <= a.qty * 0.01;
}

// ── Orderly's bodies ──
/** The new order. `id` = our own client_order_id, so a lost reply can be looked up. */
export function orderRequest(p, id) {
  const buy = p.side === "LONG", close = buy ? "SELL" : "BUY";
  const body = {
    symbol: p.symbol, order_type: p.type, side: buy ? "BUY" : "SELL", reduce_only: false, order_quantity: p.qty, margin_mode: "CROSS",
    ...(p.type === "LIMIT" ? { order_price: p.price } : { slippage: p.slippagePct / 100 }),
    order_tag: ORDER_TAG, client_order_id: id,
  };
  if (!p.tp && !p.sl) return { path: /** @type {const} */ ("order"), body };
  const child = (algo_type, trigger_price) => ({ algo_type, side: close, type: "MARKET", trigger_price, symbol: p.symbol, reduce_only: true });
  return {
    path: /** @type {const} */ ("algo"),
    body: {
      ...body, algo_type: "BRACKET", quantity: p.qty, type: p.type, ...(p.type === "LIMIT" ? { price: p.price } : {}),
      child_orders: [{ symbol: p.symbol, algo_type: "TP_SL", child_orders: [p.tp && child("TAKE_PROFIT", p.tp), p.sl && child("STOP_LOSS", p.sl)].filter(Boolean) }],
    },
  };
}
/** Closes a whole open position at market. Reduce only, so a stale size can never open the other side. No slippage cap: an exit goes through. */
export function closeRequest(row, info) {
  const q = num(row?.position_qty);
  if (!q) return null;
  const abs = Math.abs(q), step = num(info?.base_tick);
  return {
    symbol: row.symbol, order_type: "MARKET", side: q > 0 ? "SELL" : "BUY", order_quantity: step > 0 ? snap(abs, step, Math.floor) || abs : abs,
    reduce_only: true, margin_mode: row.margin_mode === "ISOLATED" ? "ISOLATED" : "CROSS", order_tag: ORDER_TAG,
  };
}

// ── The run ──
export const FILL_TRIES = 5;
export const FILL_WAIT_MS = 600;
const attempt = async (fn) => { try { return { reply: await fn(), error: null }; } catch (error) { return { reply: null, error }; } };
const rowsOf = (reply) => (reply?.success === true && Array.isArray(reply.data?.rows) ? reply.data.rows : null);

/** Our bracket's entry in GET /v1/algo/orders, read as entryFrom reads a plain one. */
function bracketEntry(reply, id) {
  const row = rowsOf(reply)?.find((r) => r?.client_order_id === id);
  if (!row) return null;
  const st = String(row.algo_status || row.root_algo_status || "").toUpperCase();
  const qty = num(row.total_executed_quantity) ?? 0, price = num(row.average_executed_price);
  if (qty > 0 && price > 0 && st !== "PARTIAL_FILLED") return { state: "filled", price, qty };
  return { state: ["CANCELLED", "REJECTED"].includes(st) && !(qty > 0) ? "dead" : "working", price: null, qty };
}

/**
 * @param {Plan} plan
 * @param {{ id: string, setLeverage(l: number): Promise<any>, placeOrder(b: object): Promise<any>, placeAlgo(b: object): Promise<any>,
 *   readOrders(): Promise<any>, readAlgo(): Promise<any>, wait(ms: number): Promise<void> }} io raw Orderly replies; a throw = refused or no answer
 */
export async function runOrder(plan, io) {
  const base = { plan, coin: coinLabel(plan.symbol), leverageSet: false };
  if (plan.setLeverage) {
    const r = await attempt(() => io.setLeverage(plan.leverage));
    if (r.error || r.reply?.success !== true) return { ...base, kind: "refused", stage: "leverage", why: errWords(r.error || r.reply) };
    base.leverageSet = true;
  }
  const { path, body } = orderRequest(plan, io.id);
  const read = () => attempt(path === "algo" ? io.readAlgo : io.readOrders);
  const sent = await attempt(() => (path === "algo" ? io.placeAlgo(body) : io.placeOrder(body)));
  const lost = !!sent.error && !answered(sent.error);
  if (!lost && (sent.error || sent.reply?.success !== true)) return { ...base, kind: "refused", stage: "order", why: errWords(sent.error || sent.reply) };
  if (!lost && plan.type === "LIMIT") return { ...base, kind: "placed", fill: null };

  let orderId = orderIdFrom(sent.reply), found = !lost;
  for (let i = 0; i < FILL_TRIES; i++) {
    await io.wait(FILL_WAIT_MS);
    const { reply } = await read();
    const mine = rowsOf(reply)?.find((r) => r?.client_order_id === io.id);
    if (mine) { found = true; orderId ??= num(mine.order_id); }
    if (found && plan.type === "LIMIT") return { ...base, kind: "placed", fill: null };
    const got = path === "algo" ? bracketEntry(reply, io.id) : orderId ? entryFrom(reply, orderId) : null;
    if (got?.state === "filled") return { ...base, kind: "filled", fill: got };
    if (got?.state === "dead") return { ...base, kind: "dead" };
  }
  return found ? { ...base, kind: "placed", fill: null } : { ...base, kind: "unknown", why: errWords(sent.error) };
}

/**
 * What happened, in words. `tone`: "ok" quiet · "info" a refusal, nothing open · "alarm" look now.
 * @param {any} r @param {number|null} [tick] @returns {{ tone: string, text: string }}
 */
export function outcomeLine(r, tick = null) {
  const { plan: p, coin } = r, verb = p.side === "LONG" ? "long" : "short";
  const lev = r.leverageSet ? ` ${coin} leverage is now ${p.leverage}×.` : "";
  const exits = p.tp && p.sl ? "TP and SL are" : p.tp ? "TP is" : p.sl ? "SL is" : null;
  switch (r.kind) {
    case "refused": return { tone: "info", text: r.stage === "leverage" ? `Nothing was placed. Orderly refused the leverage change: ${r.why}` : `Nothing was placed. Orderly refused the order: ${r.why}${/[.!?]$/.test(r.why) ? "" : "."}${lev}` };
    case "dead": return { tone: "info", text: `Nothing filled. Orderly cancelled the order: the price may have moved past your ${p.slippagePct}% slippage cap.${lev}` };
    case "filled": {
      const part = r.fill.qty < p.qty * 0.999;
      const qty = `${r.fill.qty.toLocaleString("en-US", { maximumFractionDigits: 8 })} ${coin}`;
      const how = p.opposite ? `${p.side === "LONG" ? "Bought" : "Sold"} ${qty}` : `Opened ${verb} ${qty}`;
      return { tone: "ok", text: `${how} at ${tickPrice(r.fill.price, tick)}.${part ? " The rest didn’t fill." : ""}${exits ? ` ${exits} on it.` : ""}` };
    }
    case "placed": return p.type === "LIMIT"
      ? { tone: "ok", text: `Limit ${p.side === "LONG" ? "buy" : "sell"} placed: ${p.usd} of ${coin} at ${tickPrice(p.price, tick)}.` }
      : { tone: "ok", text: `Order accepted. Your ${coin} position shows below once Orderly reports the fill.` };
    default: return { tone: "alarm", text: `No answer from Orderly (${r.why}). The ${coin} order may still have gone through: check Positions and Open orders before you place it again.` };
  }
}

/** The answer to a one-tap Close or Cancel; null = Orderly took it. */
export function actionError({ reply, error }, what, coin) {
  if (!error && reply?.success === true) return null;
  if (error && !answered(error)) return `No answer from Orderly. The ${coin} ${what} may have gone through: check before you tap again.`;
  return `${what === "close" ? "Close" : "Cancel"} didn’t go through: ${errWords(error || reply)}`;
}
