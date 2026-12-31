// The Macro board (borst 2026-12-31): one place for what is scheduled, what the crowd expects and the markets each event
// touches. It replaced three boards (Calendar, What could move prices, Prediction bets) that said some of the same things:
// the Fed's next meeting was a row on one and a card on another. Pure, tested; MacroBoard.tsx draws it.
//
// No side anywhere. The catalysts board maps "risk-off" to SHORT by a fixed rule nobody has measured, so its direction is
// dropped here: an event names the markets it touches, and Trade opens the ticket with no side picked.

const HOUR = 3_600_000;
/** The calendar lists world-event markets up to 45 days out (eventsCalendar MARKET_AHEAD_MS); the rest are "Later". */
export const LATER_MS = 45 * 24 * HOUR;
/** A price bet ending this soon is folded: it settles on today's move, not on a view. */
export const BET_ENDING_MS = 24 * HOUR;
/** At or under this (or as close to 100) the crowd has all but settled the bet. */
export const BET_SETTLED_PCT = 0.3;

const time = (iso) => { const t = Date.parse(String(iso ?? "")); return Number.isFinite(t) ? t : null; };
const num = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
const marketOf = (coin) => `PERP_${coin}_USDC`;

/**
 * Both boards as one list. An event on both (same title, same close) is one row carrying what each knows.
 * @param {{ events?: any[] } | null | undefined} calendar GET /intel/calendar (null = unread, undefined = still reading)
 * @param {{ catalysts?: any[] } | null | undefined} catalysts GET /intel/catalysts-board
 * @returns {{ soon: any[], later: any[] }} each in time order
 */
export function macroRows(calendar, catalysts, now = Date.now()) {
  const rows = (Array.isArray(calendar?.events) ? calendar.events : []).map((e) =>
    (e.kind === "MARKET" ? { ...e, volumeUsd: null, markets: (e.coins ?? []).map((coin) => ({ coin, symbol: marketOf(coin) })) } : e));
  const byKey = new Map(rows.filter((r) => r.kind === "MARKET").map((r) => [`${r.title}|${r.at}`, r]));
  for (const c of Array.isArray(catalysts?.catalysts) ? catalysts.catalysts : []) {
    const at = time(c?.endDate), title = String(c?.question ?? "").trim();
    if (at == null || at <= now || !title) continue;
    const row = {
      kind: "MARKET", at, title, yesPct: num(c.yesProbPct), volumeUsd: num(c.volumeUsd),
      markets: [...new Map((c.impacts ?? []).filter((i) => i?.coin).map((i) => [i.coin, { coin: i.coin, symbol: i.market || marketOf(i.coin) }])).values()],
    };
    const twin = byKey.get(`${title}|${at}`);
    if (twin) Object.assign(twin, row, { markets: row.markets.length ? row.markets : twin.markets });
    else { rows.push(row); byKey.set(`${title}|${at}`, row); }
  }
  rows.sort((a, b) => a.at - b.at);
  const isLater = (r) => r.kind === "MARKET" && r.at > now + LATER_MS;
  return { soon: rows.filter((r) => !isLater(r)), later: rows.filter(isLater) };
}

/** What wasn't read, each source once: the calendar names its own; a whole board that failed is named for what it carries. */
export function macroUnread(calendar, catalysts) {
  return [...new Set([...(calendar === null ? ["macro"] : calendar?.unread ?? []), ...(catalysts === null ? ["markets"] : [])])];
}

/**
 * The price bets, sorted into what is worth reading: `live` (the board's own order), `ending` within a day (folded) and the
 * count of those the crowd has all but settled (left out, and said).
 */
export function priceBets(markets, now = Date.now()) {
  const live = [], ending = [];
  let settled = 0;
  for (const m of markets ?? []) {
    if (m?.markPrice == null || !m.symbol) continue; // no market of ours to trade it on
    const p = num(m.forecastProbPct), at = time(m.endDate);
    if (at != null && at <= now) continue;
    if (p == null || p <= BET_SETTLED_PCT || p >= 100 - BET_SETTLED_PCT) { settled++; continue; }
    (at != null && at - now <= BET_ENDING_MS ? ending : live).push(m);
  }
  return { live, ending, settled };
}

const bets = (n) => `${n} price bet${n === 1 ? "" : "s"}`;
export const endingWords = (n) => `${bets(n)} end${n === 1 ? "s" : ""} within 24 hours`;
export const settledWords = (n) => (n > 0 ? `${bets(n)} left out: the crowd has all but settled ${n === 1 ? "it" : "them"} (${BET_SETTLED_PCT}% or less, or ${100 - BET_SETTLED_PCT}% or more).` : "");
export const TOUCH_NOTE = "Which markets an event touches is our own fixed rule. Which way it would move them isn’t measured, so nothing here picks a side.";
