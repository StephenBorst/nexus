// ── What Simple Trade prints (borst 2026-12-23): the header, the market list and the position cards ─────────────────
// Finished strings only; the screens format nothing. Green / red = a price move or your P&L, nothing else: a side is ink.
// Pure, tested (simpleTrade.test.mjs).

import { coinLabel } from "./ticker.mjs";
import { fundingLine, fundingStat } from "./fundingLine.mjs";
import { tickPrice } from "./tickPrice.mjs";
import { profitCard, stopCard, trailCard } from "./simpleStop.mjs";
import { positionRisk, positionFlags, usd } from "./riskDesk.mjs";

const num = (v) => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const tone = (v) => (v == null || v === 0 ? "flat" : v > 0 ? "up" : "down");
const signed = (v, body) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${body}`;

export const marketName = (symbol) => `${coinLabel(symbol)}-PERP`;

/** The price socket has to have spoken this recently for its mark to be used; else the 5 s public read is. */
export const SOCKET_FRESH_MS = 15_000;
export function headerMark({ socket, socketAt, row, now }) {
  const s = num(socket), r = num(row?.mark_price);
  if (s > 0 && now - (num(socketAt) ?? 0) <= SOCKET_FRESH_MS) return s;
  return r > 0 ? r : s > 0 ? s : null;
}

/** When the price on screen was last read, by the same choice headerMark makes; null = never. */
export function markReadAt({ socket, socketAt, row, rowAt, now }) {
  if (num(socket) > 0 && now - (num(socketAt) ?? 0) <= SOCKET_FRESH_MS) return num(socketAt);
  return num(row?.mark_price) > 0 ? num(rowAt) : null;
}

/** Orderly's own 24h open → last trade, the number the rest of the app prints. */
export function change24h(row) {
  const o = num(row?.["24h_open"]), c = num(row?.["24h_close"]);
  if (!(o > 0) || !(c > 0)) return { text: "—", tone: "flat" };
  const p = Math.round((c / o - 1) * 10_000) / 100;
  return { text: signed(p, `${Math.abs(p).toFixed(2)}%`), tone: tone(p) };
}

/** "$4.51M" / "$812K" / "$950". */
export function money(v) {
  if (!(num(v) >= 0) || num(v) == null) return "—";
  for (const [n, s] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (num(v) >= n) return `$${Number((num(v) / n).toPrecision(3))}${s}`;
  return `$${Math.round(num(v))}`;
}
/** The line under the chart: what traded in 24h, what is open (at the mark), funding per market interval + the next payment. */
export function marketStats(row, info, now) {
  const oi = num(row?.open_interest), mark = num(row?.mark_price), f = fundingStat(row, info, now);
  return [
    { label: "24h vol", value: money(row?.["24h_amount"]), says: "Traded in the last 24 hours" },
    { label: "OI", value: money(oi != null && mark > 0 ? oi * mark : null), says: "Open interest: every open position, at the mark price" },
    { label: f.periodH ? `Funding/${f.periodH}h` : "Funding", value: f.rate, says: f.says, ...(f.left && { then: f.left === "now" ? "due now" : `in ${f.left}` }) },
  ];
}

/** Every listed market, busiest first. `query` matches the ticker; a market whose price isn't read is left out. */
export function marketRows(rows, { query = "", ticks = {} } = {}) {
  const q = String(query).trim().toUpperCase().replace(/-?PERP$/, "");
  return Object.values(rows || {})
    .filter((r) => num(r?.mark_price) > 0 && /^PERP_/i.test(r.symbol) && (!q || coinLabel(r.symbol).includes(q)))
    .sort((a, b) => {
      const exact = q ? (coinLabel(b.symbol) === q) - (coinLabel(a.symbol) === q) : 0;
      return exact || (num(b["24h_amount"]) ?? 0) - (num(a["24h_amount"]) ?? 0);
    })
    .map((r) => ({ symbol: r.symbol, coin: coinLabel(r.symbol), price: tickPrice(r.mark_price, ticks[r.symbol] ?? stepOf(r.mark_price)), change: change24h(r) }));
}
/** No step read for a market: the decimals Orderly sent the price with. */
const stepOf = (p) => { const d = String(p).split(".")[1]?.length ?? 0; return d > 0 && d <= 10 ? Number(`1e-${d}`) : null; };

export const positionKey = (row) => `${row.symbol}:${row.margin_mode ?? "CROSS"}`;
/** One open position. P&L is worked out at the mark, before funding and fees, as Orderly's own positions table does. */
export function positionCard(row, { tick = null, funding = null, takerBps = null, orders = null } = {}) {
  const p = positionRisk(row, { orders });
  if (!p) return null;
  const entry = num(row.average_open_price), lev = num(row.leverage), roi = num(row.unrealized_pnl_ROI);
  const pnl = entry > 0 ? num(row.position_qty) * (p.mark - entry) : null;
  const shown = pnl == null ? null : Math.round(pnl * 100) / 100;
  const pct = roi == null || shown == null || shown === 0 ? null : Math.abs(roi * 100);
  return {
    key: positionKey(row), symbol: row.symbol, coin: coinLabel(row.symbol),
    side: p.side === "LONG" ? "Long" : "Short",
    terms: [lev > 0 ? `${lev}×` : null, row.margin_mode === "ISOLATED" ? "isolated" : null].filter(Boolean).join(" · "),
    pnl: shown == null ? "—" : shown > 0 ? `+${usd(shown)}` : usd(shown), pnlTone: tone(shown),
    pnlPct: pct == null ? null : signed(shown, `${pct.toFixed(1)}%`),
    facts: [
      { label: "Size", value: usd(p.notional), note: `${p.size.toLocaleString("en-US", { maximumFractionDigits: 8 })} ${coinLabel(row.symbol)}` },
      { label: "Entry", value: tickPrice(entry, tick), note: null },
      { label: "Liquidation", value: tickPrice(p.liq, tick), note: p.liqDistPct == null ? null : `${p.liqDistPct.toFixed(1)}% away` },
    ],
    funding: fundingLine({ side: p.side, notional: p.notional, funding }),
    // the most serious one only; the drawer and the Lab's risk panel carry the rest
    flag: positionFlags(p)[0] ?? null,
    stop: stopCard(row, { tick, takerBps }), profit: profitCard(row, { tick, takerBps }), trail: trailCard(row, { tick, takerBps, orders }),
  };
}

/**
 * The market on screen first, then the biggest.
 * @param {object[] | null | undefined} rows
 * @param {{ symbol?: string, ticks?: Record<string, number>, funding?: Record<string, { rate: number, periodH: number } | null>, takerBps?: Record<string, number | null>, orders?: any[] | null }} [o]
 * @returns {NonNullable<ReturnType<typeof positionCard>>[]}
 */
export function positionCards(rows, { symbol, ticks = {}, funding = {}, takerBps = {}, orders = null } = {}) {
  return (Array.isArray(rows) ? rows : [])
    .map((/** @type {any} */ r) => ({ card: positionCard(r, { tick: ticks[r?.symbol], funding: funding[r?.symbol], takerBps: takerBps[r?.symbol], orders }), size: Math.abs((num(r?.position_qty) ?? 0) * (num(r?.mark_price) ?? 0)) }))
    .filter((x) => x.card)
    .sort((a, b) => (b.card.symbol === symbol) - (a.card.symbol === symbol) || b.size - a.size)
    .map((x) => /** @type {NonNullable<ReturnType<typeof positionCard>>} */ (x.card));
}

const TRADING_ENABLED = 5; // Orderly's AccountStatusEnum.EnableTrading (test-pinned to bracketView's)
export const LINKED_DEVICE = -1;
/** Orderly's account status: 5 and up = trading is on; −1 = a phone linked by QR, whose key trades with no wallet connected. */
export const tradingOn = (status) => num(status) >= TRADING_ENABLED || num(status) === LINKED_DEVICE;
/** Why there are no cards, in words; null = show the cards. With no wallet the whole block is off the page (SimplePositions). An unread book is never "no positions". */
export function positionsNote({ status, loading, rows, count }) {
  if (!tradingOn(status)) return "Your positions show here once trading is enabled on this account.";
  if (loading) return "Reading your positions…";
  if (!Array.isArray(rows)) return "Couldn’t read your positions. Pro and Portfolio have them.";
  return count ? null : "No open positions.";
}
/** The account's live connection dropped: the cards stay, and say so. */
export const STALE_POSITIONS = "The live account connection is down, so these may be out of date.";
