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
export const SHARE_NOTE = "Self-reported from my Orderly account. Not graded.";
export const HIDE_MONEY_LABEL = "Hide $";
export const HIDE_MONEY_HINT = "The card shows whether the month was up or down, win rate and green / red days. No dollar amounts.";

/**
 * The month's direction for the private card: the SIGN of realized P&L, never its size. Read at the cent, the way the
 * card would print the dollars, so a float crumb (+0.0000001) is "flat", never "up". A month with more green days can
 * still be down (one big red day); this line is what keeps the day count from saying otherwise.
 */
export function monthDirection(pnl) {
  const cents = Math.round(num(pnl) * 100);
  return cents > 0 ? "up" : cents < 0 ? "down" : "flat";
}
export const DIRECTION_TONE = { up: "pos", down: "neg", flat: "none" };

/**
 * The private card's day squares are brighter than the screen's: a 26 px square on a phone feed needs more than the
 * screen's near-black tint. Opacity of the money colour (C.pos / C.neg) over the card's black; the stroke is the colour
 * itself. Red sits higher than green (it is darker), so both clear 3:1 on black. Card only: the calendar on /portfolio and the Lab keeps its own tints.
 */
export const CARD_SQUARE_ALPHA = { pos: 0.55, neg: 0.7, flat: 0.3 };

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
  let pnl = 0, count = 0, wins = 0, green = 0, red = 0, flat = 0, active = 0;
  const weeks = monthRows(year, month).map((row, i) => {
    let wPnl = 0, wTrades = 0;
    const cells = row.map((d) => {
      if (d == null) return { day: null, tone: "out" };
      const g = days[`${year}-${month + 1}-${d}`];
      const isToday = isThisMonth && today.getDate() === d;
      if (!g) return { day: d, key: null, aria: `${MONTH_NAMES[month]} ${d}: no trades.`, tone: "none", isToday, pnl: null, pnlShort: null, pnlBare: null, trades: null, tradesLabel: null };
      wPnl += g.pnl; wTrades += g.trades;
      pnl += g.pnl; count += g.trades; wins += g.wins; active++;
      const tone = toneOf(g.pnl, g.trades);
      if (tone === "pos") green++; else if (tone === "neg") red++; else flat++;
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
  const winPct = count ? Math.round((wins / count) * 100) : null;
  const monthTone = toneOf(pnl, count);
  return {
    year, month, title: `${MONTH_NAMES[month]} ${year}`, isThisMonth,
    weeks, hasFlat: flat > 0, empty: count === 0,
    totals: { pnl, trades: count, wins, days: active, green, red, flat, winPct, tone: monthTone },
    kpis: [
      { id: "pnl", label: "Month P&L", value: count ? money(pnl) : "—", tone: count ? monthTone : "none" },
      { id: "win", label: "Win %", value: winPct == null ? "—" : `${winPct}%`, tone: "none", title: "Winning trades ÷ closed trades this month" },
      { id: "days", label: "Days", value: String(active), tone: "none", title: "Days with a closed trade" },
      { id: "green", label: "Green", value: String(green), tone: "none", title: "Days that closed above $0" },
      { id: "red", label: "Red", value: String(red), tone: "none", title: "Days that closed below $0" },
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
 * `hideMoney`: no dollar figure anywhere on the card. The headline becomes the month's direction ("Month: down"), so
 * 5 green days can't read as a winning month when one red day lost more; the counts, the day tints and the footer stay.
 * Day tints say up / down per day, never how much.
 */
export function shareCard(cal, { hideMoney = false } = {}) {
  if (!cal || cal.empty) return null;
  const t = cal.totals;
  const dir = monthDirection(t.pnl);
  const file = `nexus-${cal.year}-${String(cal.month + 1).padStart(2, "0")}-trading-log${hideMoney ? "-private" : ""}.png`;
  return {
    brand: "NEXUS TRADING LABS",
    title: `${cal.title} · trading log`,
    hideMoney,
    direction: hideMoney ? dir : null,
    headline: hideMoney ? `Month: ${dir}` : money(t.pnl),
    headlineLabel: hideMoney ? `REALIZED P&L, DIRECTION ONLY · ${tradesWord(t.trades).toUpperCase()} · DOLLARS HIDDEN` : `MONTH P&L · REALIZED · ${tradesWord(t.trades).toUpperCase()}`,
    tone: hideMoney ? DIRECTION_TONE[dir] : t.tone,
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
