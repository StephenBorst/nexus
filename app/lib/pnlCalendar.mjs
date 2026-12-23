// ── The monthly P&L calendar on /portfolio (borst 2026-12-18) ─────────────────────────────────────────────────────
// A month of the account's CLOSED Orderly positions (/v1/position_history, realized P&L as Orderly reports it), laid
// out Sun → Sat with an eighth WEEK column. One rule set with the Lab's Trading Log (app/lib/tradeLog.mjs): a trade or a
// day is a win when its P&L > 0, a loss when < 0, flat at exactly 0 (neither green nor red); days are LOCAL days, keyed
// "YYYY-M-D" like the Lab's getDayKey, so both calendars put a trade on the same day.
//
// Everything the component shows comes finished from here (strings, tones, which cells exist), so the component
// formats nothing and the tests cover what the page says. Facts about your own trades: no grade, no R (an account trade
// has no declared stop), no advice.
//
// Weeks are the rows of the month grid (4 to 6). A week's rollup sums only that week's days inside the month on screen:
// a row that starts in the month before counts none of that month's days (said in WEEK_NOTE).

import { outcome, coverageLine, HISTORY_LIMIT } from "./tradeLog.mjs";

export const DAY_HEADS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
export const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const WEEK_NOTE = "A week counts only its days in this month.";
export const SOURCE_LINE = "Realized P&L on closed positions, as Orderly reports it. Days in your local time.";
export const SHARE_NOTE = "Self-reported from my Orderly account. Not my public call record.";
export const HIDE_MONEY_LABEL = "Hide $";
export const HIDE_MONEY_HINT = "The card shows win rate and green / red days, no dollar amounts.";

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Orderly's position_history rows → closed trades { pnl, ts }. Anything not closed, or with no close time, is left out. */
export function closedTrades(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const r of rows) {
    if (!r || r.position_status !== "closed") continue;
    const ts = Number(r.close_timestamp);
    if (!Number.isFinite(ts) || ts <= 0) continue;
    out.push({ pnl: num(r.realized_pnl), ts });
  }
  return out;
}

/**
 * Orderly's position_history rows → the Lab's ProcessedTrade rows (one copy for /portfolio and the Lab). Closed rows
 * with a close time only, the same filter as closedTrades, so the calendar, the day view and the Lab's tabs count the
 * same trades. Orderly SIGNS price fields by direction (negative on shorts): prices are abs().
 */
export function processTrades(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const o of rows) {
    if (!o || o.position_status !== "closed") continue;
    const ts = Number(o.close_timestamp);
    if (!Number.isFinite(ts) || ts <= 0) continue;
    out.push({
      symbol: String(o.symbol ?? ""),
      direction: String(o.side ?? "").toUpperCase() === "LONG" ? "LONG" : "SHORT",
      side: String(o.side ?? ""),
      pnl: num(o.realized_pnl),
      qty: Math.abs(num(o.closed_position_qty)),
      price: Math.abs(num(o.avg_close_price)),
      entryPrice: Math.abs(num(o.avg_open_price)),
      timestamp: ts,
      openTimestamp: num(o.open_timestamp),
      leverage: num(o.leverage),
    });
  }
  return out;
}

/** Processed trades → the Lab's DayGroup map { "YYYY-M-D": { pnl, trades, wins, tradeList } } (the day view's input). */
export function dayGroupsOf(processed) {
  const g = {};
  for (const t of processed || []) {
    const k = dayKey(t.timestamp);
    const row = g[k] || (g[k] = { pnl: 0, trades: 0, wins: 0, tradeList: [] });
    row.pnl += num(t.pnl); row.trades++;
    if (outcome(t.pnl) === "WIN") row.wins++;
    row.tradeList.push(t);
  }
  return g;
}

/** The Lab's day key: local "YYYY-M-D". */
export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Trades → { "YYYY-M-D": { pnl, trades, wins, losses } }. */
export function groupByDay(trades) {
  const g = {};
  for (const t of trades || []) {
    const k = dayKey(t.ts);
    const row = g[k] || (g[k] = { pnl: 0, trades: 0, wins: 0, losses: 0 });
    row.pnl += num(t.pnl); row.trades++;
    const o = outcome(t.pnl);
    if (o === "WIN") row.wins++; else if (o === "LOSS") row.losses++;
  }
  return g;
}

/**
 * THE summary of a set of trading days (borst 2026-12-18, one source for the Lab's list view, the Lab's calendar and
 * /portfolio): total P&L, closed trades, winning trades, days traded, green / red / flat days and the win rate
 * (winning trades ÷ closed trades). `days` = day groups { pnl, trades, wins } (groupByDay, dayGroupsOf), in the order
 * to sum them. A day is green / red / flat by toneOf (a $0 day is flat, never green or red). A day group with no trade
 * counts nowhere. The days come from closedTrades / processTrades, so a closed row with no close time is never in them.
 */
export function daySummary(days) {
  let pnl = 0, trades = 0, wins = 0, active = 0, green = 0, red = 0, flat = 0;
  for (const g of days || []) {
    const n = num(g?.trades);
    if (!(n > 0)) continue;
    pnl += num(g.pnl); trades += n; wins += num(g.wins); active++;
    const tone = toneOf(g.pnl, n);
    if (tone === "pos") green++; else if (tone === "neg") red++; else flat++;
  }
  const winPct = trades ? Math.round((wins / trades) * 100) : null;
  return { pnl, trades, wins, days: active, green, red, flat, winPct, tone: toneOf(pnl, trades) };
}

/**
 * The Lab list view's summary bar, finished: every day the log holds (all time, newest first as the list draws them).
 * The same numbers, words and tones as the calendar's KPIs (monthCalendar), only over a longer span.
 * @param {Record<string, {pnl:number, trades:number, wins:number}>} dayGroups keyed "YYYY-M-D" (dayGroupsOf)
 */
export function listSummary(dayGroups) {
  const keys = Object.keys(dayGroups || {}).sort((a, b) => keyTime(a) - keyTime(b));
  const t = daySummary(keys.map((k) => dayGroups[k]));
  return {
    totals: t,
    kpis: [
      { id: "pnl", label: "Total P&L", value: t.trades ? money(t.pnl) : "—", tone: t.trades ? t.tone : "none" },
      { id: "win", label: "Win %", value: t.winPct == null ? "—" : `${t.winPct}%`, tone: "none", title: "Winning trades ÷ closed trades" },
      { id: "days", label: "Days", value: String(t.days), tone: "none", title: "Days with a closed trade" },
      { id: "green", label: "Green", value: String(t.green), tone: "none", title: "Days that closed above $0" },
      { id: "red", label: "Red", value: String(t.red), tone: "none", title: "Days that closed below $0" },
      ...(t.flat ? [{ id: "flat", label: "Flat", value: String(t.flat), tone: "none", title: "Days that closed at exactly $0" }] : []),
      { id: "trades", label: "Trades", value: String(t.trades), tone: "none", title: "Closed trades" },
    ],
  };
}

/** One day's P&L as the list draws it: the calendar's money() + toneOf, so a $0 day reads "$0.00", flat, never green. */
export function dayAmount(g) {
  return { text: money(g?.pnl), tone: toneOf(g?.pnl, num(g?.trades)) };
}

/** A "YYYY-M-D" day key → its local midnight (sorting only). */
export function keyTime(k) {
  const [y, m, d] = String(k).split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** "pos" / "neg" / "flat" for a day or week that traded; "none" when it didn't. */
export function toneOf(pnl, trades) {
  if (!(trades > 0)) return "none";
  const o = outcome(pnl);
  return o === "WIN" ? "pos" : o === "LOSS" ? "neg" : "flat";
}

const usd = (v, digits) => Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Signed dollars, always with its sign: "+$1,234.56", "−$12.30", "$0.00". */
export function money(v) {
  const n = num(v);
  if (n === 0) return "$0.00";
  return `${n > 0 ? "+" : "−"}$${usd(n, 2)}`;
}

/**
 * A cell's dollars, short: "+$12.30", "+$1.2K", "−$3.4M". `bare` = a phone's narrow cell (≈ 5 characters): no "$",
 * whole dollars from 10, one decimal under 10 (and on K / M under 10): "+9.5", "+88", "−250", "+1.3K", "−12K".
 */
export function moneyShort(v, { bare = false } = {}) {
  const n = num(v), a = Math.abs(n);
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  if (bare) {
    // round FIRST, then pick the form, so 9.99 → "10" and 999,999 → "1.0M" (never "10.0" or "1000K")
    const fit = (x) => (Math.round(x * 10) / 10 < 10 ? (Math.round(x * 10) / 10).toFixed(1) : String(Math.round(x)));
    if (a >= 999_500) return `${sign}${fit(a / 1e6)}M`;
    if (a >= 999.5) return `${sign}${fit(a / 1e3)}K`;
    return a === 0 ? "0" : `${sign}${fit(a)}`;
  }
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  return `${sign}$${a.toFixed(2)}`;
}

/** "1 trade" / "11 trades". */
export const tradesWord = (n) => `${n} trade${n === 1 ? "" : "s"}`;

/** The month grid's rows: each a list of 7 day numbers (null outside the month). Local calendar. */
export function monthRows(year, month) {
  const first = new Date(year, month, 1).getDay();
  const total = new Date(year, month + 1, 0).getDate();
  const rows = [];
  let day = 1 - first;
  while (day <= total) {
    const row = [];
    for (let i = 0; i < 7; i++, day++) row.push(day >= 1 && day <= total ? day : null);
    rows.push(row);
  }
  return rows;
}

/**
 * The month on screen, finished for the page.
 * @param {{pnl:number, ts:number}[]} trades closed trades (closedTrades)
 * @param {number} year @param {number} month 0-11 @param {{ now?: number }} [opts]
 */
export function monthCalendar(trades, year, month, { now = Date.now() } = {}) {
  const days = groupByDay(trades);
  const today = new Date(now);
  const isThisMonth = today.getFullYear() === year && today.getMonth() === month;
  const monthDays = [];
  const weeks = monthRows(year, month).map((row, i) => {
    let wPnl = 0, wTrades = 0;
    const cells = row.map((d) => {
      if (d == null) return { day: null, tone: "out" };
      const g = days[`${year}-${month + 1}-${d}`];
      const isToday = isThisMonth && today.getDate() === d;
      if (!g) return { day: d, key: null, aria: `${MONTH_NAMES[month]} ${d}: no trades.`, tone: "none", isToday, pnl: null, pnlShort: null, pnlBare: null, trades: null, tradesLabel: null };
      wPnl += g.pnl; wTrades += g.trades;
      monthDays.push(g);
      const tone = toneOf(g.pnl, g.trades);
      return { day: d, key: `${year}-${month + 1}-${d}`, aria: `${MONTH_NAMES[month]} ${d}: ${money(g.pnl)}, ${tradesWord(g.trades)}. Open the day.`, tone, isToday, pnl: money(g.pnl), pnlShort: moneyShort(g.pnl), pnlBare: moneyShort(g.pnl, { bare: true }),
        trades: g.trades, tradesLabel: tradesWord(g.trades), tradesShort: `${g.trades}t` };
    });
    const tone = toneOf(wPnl, wTrades);
    return {
      label: `WEEK ${i + 1}`, short: `W${i + 1}`, cells, tone,
      pnl: wTrades ? money(wPnl) : null, pnlShort: wTrades ? moneyShort(wPnl) : null, pnlBare: wTrades ? moneyShort(wPnl, { bare: true }) : null,
      trades: wTrades, tradesLabel: wTrades ? tradesWord(wTrades) : "No trades", tradesShort: `${wTrades}t`,
    };
  });
  // the month's totals by THE shared rule (daySummary), the same one the Lab's list view reads (listSummary)
  const totals = daySummary(monthDays);
  const { pnl, trades: count, winPct, tone: monthTone } = totals;
  return {
    year, month, title: `${MONTH_NAMES[month]} ${year}`, isThisMonth,
    weeks, hasFlat: totals.flat > 0, empty: count === 0,
    totals,
    kpis: [
      { id: "pnl", label: "Month P&L", value: count ? money(pnl) : "—", tone: count ? monthTone : "none" },
      { id: "win", label: "Win %", value: winPct == null ? "—" : `${winPct}%`, tone: "none", title: "Winning trades ÷ closed trades this month" },
      { id: "days", label: "Days", value: String(totals.days), tone: "none", title: "Days with a closed trade" },
      { id: "green", label: "Green", value: String(totals.green), tone: "none", title: "Days that closed above $0" },
      { id: "red", label: "Red", value: String(totals.red), tone: "none", title: "Days that closed below $0" },
    ],
  };
}

/**
 * What a tap on a cell opens: { key, day } for a day that traded (the Lab's day view reads its DayGroup by this key),
 * null for an empty day, a padding square or a week cell. One rule for the mouse, the keyboard and a phone tap.
 */
export function dayTarget(cell) {
  if (!cell || cell.day == null || !cell.key || cell.tone === "none" || cell.tone === "out") return null;
  return { key: cell.key, day: cell.day };
}

/** The month before / after, and whether "next" goes past the current month (nothing there yet). */
export function shiftMonth(year, month, by) {
  const d = new Date(year, month + by, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}
export function isFutureMonth(year, month, now = Date.now()) {
  const t = new Date(now);
  return year > t.getFullYear() || (year === t.getFullYear() && month > t.getMonth());
}

/**
 * What the card says when there is nothing to draw. status: "connect" (no wallet / trading not enabled), "loading",
 * "error" (Orderly refused or failed), "ready". A read that failed is never shown as an empty month.
 */
export function calendarState({ status, error, rows }) {
  if (status === "connect") return { kind: "connect", line: "Connect your wallet and enable trading to see your month." };
  if (error) return { kind: "error", line: "Couldn’t read your closed positions from Orderly. Nothing here is a $0 month." };
  if (status === "loading" || rows === undefined) return { kind: "loading", line: "Reading your closed positions…" };
  return { kind: "ready", line: null };
}

/** Said when the month shows no trade: an empty month is a fact, not a failure. */
export function emptyMonthLine(cal) {
  return cal.empty ? `No closed trades in ${cal.title}.` : null;
}

/** Said once the read hits Orderly's 500-row cap (older months may be missing). */
export const capLine = (rowCount) => coverageLine(rowCount, HISTORY_LIMIT);

/**
 * The share card's text, top to bottom. Self-reported: the card says where the numbers come from and that nothing
 * graded them. No R, no advice. null when the month has no trade (nothing to share).
 * `hideMoney`: no dollar figure anywhere on the card (headline = green / red days); the counts, the day tints and the
 * footer stay. Day tints say up / down per day, never how much.
 */
export function shareCard(cal, { hideMoney = false } = {}) {
  if (!cal || cal.empty) return null;
  const t = cal.totals;
  const file = `nexus-${cal.year}-${String(cal.month + 1).padStart(2, "0")}-trading-log${hideMoney ? "-private" : ""}.png`;
  return {
    brand: "NEXUS TRADING LABS",
    title: `${cal.title} · trading log`,
    hideMoney,
    headline: hideMoney ? `${t.green} green · ${t.red} red ${t.red + t.green === 1 ? "day" : "days"}` : money(t.pnl),
    headlineLabel: hideMoney ? `${tradesWord(t.trades).toUpperCase()} · DOLLARS HIDDEN` : `MONTH P&L · REALIZED · ${tradesWord(t.trades).toUpperCase()}`,
    tone: hideMoney ? "none" : t.tone,
    stats: [
      ["Win %", t.winPct == null ? "—" : `${t.winPct}%`],
      ["Days", String(t.days)],
      ["Green", String(t.green)],
      ["Red", String(t.red)],
    ],
    note: SHARE_NOTE,
    fileName: file,
    // one square per day of the month, in order, for the card's strip
    strip: cal.weeks.flatMap((w) => w.cells.filter((c) => c.day != null).map((c) => c.tone)),
  };
}
