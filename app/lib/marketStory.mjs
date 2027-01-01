// ── What the paper bots say about the market: the story line, the family radar, the agreement line (step 2, 2026-12-22) ─
// GET /signals/story (workers/nexus-lab-api/routes-story.mjs) hands every registered read's closed paper trades and open
// position to `marketStory` and serves the result. Every string is finished here from a fixed template: no model writes a
// word of it, and the screens format nothing.
//
// The money number: each closed trade is re-sized to $100 at risk (entry to its own stop), so
//   $ = 100 × (price move − taker fee both sides − funding paid) ÷ stop distance
// summed over the trades that CLOSED in the window. A cost or a stop that can't be read leaves the trade out and it is
// counted in `leftOut`: never a free trade, never a 0. Bots on one idea often take the same trade; each bot's own trade
// counts, so a total is "what all the bots made", not "how many ideas were right".
//
// Win rate is after costs and never stands alone: beside it is the break-even rate of the SAME trades (their average loss
// ÷ (average win + average loss)), so "won more than it needed" and "made money" can never disagree.
//
// The open board (openBoard.mjs) is built here too, from the same priced trades, so its rows add up to these totals.
//
// Pure: no fetch, no KV. Tested: marketStory.test.mjs.

import { RISK_USD, STORY_NOTE, STORY_TOTAL } from "./storyWords.mjs";
import { FAMILIES, NEVER_AGREES } from "./engineFamilies.mjs";
import { independentFamilies } from "./familyCount.mjs";
import { rowFundingBps } from "./tradeLegs.mjs";
import { R_CONTRACT, leastWinR } from "./rContract.mjs";
import { contractOfRead } from "./readExit.mjs";
import { boardRow, YARDSTICK_ROWS } from "./openBoard.mjs";
import { luckLine } from "./luckLine.mjs";
import { bookColumn, bookKey, costUsd } from "./bookCost.mjs";

const DAY = 86_400_000;
export { RISK_USD, STORY_NOTE };
/** Under this many closed trades a side or a win rate says "too few" instead of a verdict. */
export const STORY_MIN_TRADES = 5;
export const WINDOWS = Object.freeze([
  Object.freeze({ key: "d7", days: 7, label: "This week" }),
  Object.freeze({ key: "d30", days: 30, label: "30 days" }),
]);
export const CONSENSUS_MAX = 3;

export const CONSENSUS_NONE = "No two families hold the same side of a coin right now.";

const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };
const coinOf = (symbol) => String(symbol || "").replace(/^PERP_/, "").replace(/_USDC$/, "");
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "+$1,234" / "−$56" / "$0": a real minus, whole dollars. */
export function usdText(v) {
  const n = Math.round(v);
  if (!Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}$${String(Math.abs(n)).replace(/\B(?=(\d{3})+$)/g, ",")}`;
}
const toneOf = (v) => { const n = Math.round(v); return n > 0 ? "pos" : n < 0 ? "neg" : "flat"; };

/** One closed row in dollars per $100 risked, or null when its prices, stop, times or funding can't be read. */
export function tradeUsd(row, { feeBps, fmap }) {
  const entry = Number(row?.entry_price), exit = Number(row?.exit_price), stopPct = Number(row?.sl_percent);
  const opened = ms(row?.opened_at), closed = ms(row?.closed_at);
  const side = row?.direction === "LONG" || row?.direction === "SHORT" ? row.direction : null;
  if (!(entry > 0) || !(exit > 0) || !(stopPct > 0) || opened == null || closed == null || !side) return null;
  // move − taker fee on both legs − funding paid while held (marketStory.test.mjs pins the arithmetic)
  const funding = rowFundingBps(fmap, row, opened, closed, side);
  if (funding == null) return null;
  const moveBps = (exit / entry - 1) * (side === "LONG" ? 1 : -1) * 10_000;
  return RISK_USD * (moveBps - feeBps * (1 + exit / entry) - funding) / (stopPct * 100);
}

/** Trades (each {usd}) → total, count, win rate and the win rate they needed. */
export function tally(trades, contract = R_CONTRACT) {
  const n = trades.length;
  const wins = trades.filter((t) => t.usd > 0), losses = trades.filter((t) => !(t.usd > 0));
  const mean = (xs) => (xs.length ? xs.reduce((s, t) => s + t.usd, 0) / xs.length : null);
  const w = mean(wins), l = losses.length ? -mean(losses) : null;
  // With no win or no loss there is no average to use: the contract's own payoff before costs (1 ÷ (1 + 1.5) = 40% on the
  // house contract; a bot's own row passes its own, readExit.mjs). An exit with no target has no such payoff: 1R for 1R.
  const need = w != null && l != null && w + l > 0 ? l / (w + l) : 1 / (1 + (leastWinR(contract) ?? 1));
  return { n, usd: trades.reduce((s, t) => s + t.usd, 0), winPct: n ? 100 * wins.length / n : null, needPct: 100 * need };
}

/** A window's cell on a family row. */
function cell(trades) {
  const t = tally(trades);
  const enough = t.n >= STORY_MIN_TRADES;
  return {
    usd: t.n ? usdText(t.usd) : "—", tone: t.n ? toneOf(t.usd) : "flat", closed: t.n, closedText: `${t.n} closed`,
    rate: enough ? `${Math.round(t.winPct)}% · BE ${Math.round(t.needPct)}%` : t.n ? "too few" : "none closed",
  };
}

const sideState = (t) => (t.n < STORY_MIN_TRADES ? "few" : toneOf(t.usd));
/** "Longs made money, shorts lost" from the two sides' results; null when either side has too few trades to say. */
export function sidesPhrase(long, short) {
  const l = sideState(long), s = sideState(short);
  if (l === "few" || s === "few") return null;
  if (l === s) return l === "pos" ? "both sides made money" : l === "neg" ? "both sides lost money" : "both sides came out flat";
  const did = { pos: "made money", neg: "lost", flat: "came out flat" };
  const [a, b] = l === "pos" || (l === "flat" && s === "neg") ? [["longs", l], ["shorts", s]] : [["shorts", s], ["longs", l]];
  return `${a[0]} ${did[a[1]]}, ${b[0]} ${did[b[1]]}`;
}

/** The two sentences on top: what this week did, then whether the month says the same. */
export function headlineOf(week, month) {
  const w = sidesPhrase(week.long, week.short), m = sidesPhrase(month.long, month.short);
  const title = w ? `This week ${w}.` : "Too few trades closed this week to say.";
  if (!m) return { title, sub: "Too few closed over 30 days to compare." };
  if (w === m) return { title, sub: "Same over 30 days." };
  const opposite = w && [week, month].every((x) => ["pos", "neg"].includes(sideState(x.long)) && ["pos", "neg"].includes(sideState(x.short)))
    && sideState(week.long) !== sideState(month.long) && sideState(week.short) !== sideState(month.short);
  return { title, sub: opposite ? `A flip: over 30 days ${m}.` : `Over 30 days ${m}.` };
}

export { independentFamilies };

/** Coin + side held by 2+ independent families now, most families first. */
export function consensusOf(open, pairs) {
  const names = new Map(FAMILIES.map((f) => [f.key, f.name]));
  const groups = new Map();
  for (const o of open) { if (NEVER_AGREES.includes(o.axis)) continue; const k = `${o.coin}|${o.side}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); }
  const count = (coin, side) => independentFamilies(groups.get(`${coin}|${side}`) || [], pairs);
  const out = [];
  for (const [k, bots] of groups) {
    const [coin, side] = k.split("|");
    const families = count(coin, side);
    if (families.length < 2) continue;
    const against = count(coin, side === "LONG" ? "SHORT" : "LONG").length;
    out.push({ coin, side, families, bots: bots.map((b) => b.axis), against });
  }
  return out
    .sort((a, b) => b.families.length - a.families.length || a.against - b.against || (a.coin < b.coin ? -1 : a.coin > b.coin ? 1 : a.side < b.side ? -1 : 1))
    .map((c) => ({
      ...c, head: `${c.coin} ${c.side.toLowerCase()}`, count: `${c.families.length} families`,
      detail: `${c.families.map((f) => names.get(f)).join(" + ")}${c.against ? ` · ${plural(c.against, "family", "families")} on the other side` : ""}`,
    }));
}

/** A bot's closed rows, priced: { trades, leftOut } over its whole record up to `now`. */
function priced(axis, rows, { fundingBySymbol, feeBps, now, books }) {
  const trades = [], leftOut = [];
  for (const row of rows || []) {
    const closed = ms(row?.closed_at);
    if (closed == null || closed > now) continue;
    const usd = tradeUsd(row, { feeBps, fmap: fundingBySymbol[row.symbol] ?? null });
    if (usd == null) { leftOut.push(closed); continue; }
    // Beside the money, never in it: what this trade would have lost to slippage (bookCost.mjs).
    const c = books?.byKey.get(bookKey(axis, row));
    trades.push({ side: row.direction, closed, usd, opened: ms(row.opened_at), cost: c ? (c.none ? null : costUsd(row, c.in, c.out)) : undefined, thin: !!c?.thin });
  }
  return { trades, leftOut };
}

/**
 * @param {{ bots: Array<{ axis: string, name?: string, direction?: string, since?: number|null, rows?: object[], open?: { coin: string, side: string }|null, unread?: boolean }>,
 *   fundingBySymbol: Record<string, Map<number, number>|null>, feeBps: number, pairs: Array<[string, string]>,
 *   btc4h?: "UP"|"DOWN"|null, now: number,
 *   books?: { since: number|null, byKey: Map<string, any> }|null,
 *   yardsticks?: Array<{ axis: string, rows?: object[], open?: { coin: string, side: string }|null, unread?: boolean, since?: number|null }> }} o
 *   `rows` = a bot's closed paper rows as exec wrote them; `unread` = its record couldn't be read.
 */
export function marketStory({ bots, fundingBySymbol, feeBps, pairs, btc4h = null, now, yardsticks = [], books }) {
  const byAxis = new Map(bots.map((b) => [b.axis, b]));
  const since = now - Math.max(...WINDOWS.map((w) => w.days)) * DAY;
  const trades = [], open = [];
  let leftOut = 0;
  const arith = { now, tally, usdText, toneOf, minTrades: STORY_MIN_TRADES, books }, costs = { fundingBySymbol, feeBps, now, books };
  const holds = (b) => (b?.open ? { coin: coinOf(b.open.coin), side: b.open.side } : null);
  const board = [], played = [], everyTrade = [];
  for (const f of FAMILIES) for (const axis of f.reads) {
    const b = byAxis.get(axis);
    const p = b && !b.unread ? priced(axis, b.rows, costs) : { trades: [], leftOut: [] };
    board.push(boardRow({ axis, name: b?.name || axis, family: f.key, style: f.name, direction: b?.direction || "BOTH", ...p, leftOut: p.leftOut.length, open: holds(b), unread: !b || !!b.unread, since: b?.since ?? null, status: b?.status, live: b?.live }, { ...arith, tally: (ts) => tally(ts, contractOfRead(axis)) }));
    if (!b || b.unread) continue;
    everyTrade.push(...p.trades);
    played.push({ usds: p.trades.map((t) => t.usd), rMultiple: leastWinR(contractOfRead(axis)) ?? 1 });
    leftOut += p.leftOut.filter((t) => t > since).length;
    trades.push(...p.trades.filter((t) => t.closed > since).map((t) => ({ family: f.key, ...t })));
    if (b.open) open.push({ axis, family: f.key, ...holds(b) });
  }
  // The yardstick bots: priced the same way, in no total, no family and no agreement.
  const yard = YARDSTICK_ROWS.map((y) => {
    const b = yardsticks.find((x) => x.axis === y.axis);
    const p = b && !b.unread ? priced(y.axis, b.rows, costs) : { trades: [], leftOut: [] };
    return boardRow({ ...y, family: null, style: null, direction: "BOTH", ...p, leftOut: p.leftOut.length, open: holds(b), unread: !b || !!b.unread, since: b?.since ?? null }, arith);
  });
  const inWindow = (w) => trades.filter((t) => t.closed > now - w.days * DAY);
  const windows = WINDOWS.map((w) => {
    const ts = inWindow(w);
    const long = tally(ts.filter((t) => t.side === "LONG")), short = tally(ts.filter((t) => t.side === "SHORT"));
    const side = (name, t) => ({ name, usd: t.n ? usdText(t.usd) : "none closed", tone: t.n ? toneOf(t.usd) : "flat", closed: t.n });
    return { key: w.key, label: w.label, raw: { long, short }, sides: [side("Longs", long), side("Shorts", short)] };
  });
  const [week, month] = windows;
  const regime = btc4h === "UP" || btc4h === "DOWN" ? `BTC 4h ${btc4h}` : "BTC 4h unread";
  const families = FAMILIES.map((f) => {
    const mine = (w) => inWindow(w).filter((t) => t.family === f.key);
    const d7 = mine(WINDOWS[0]);
    const nOpen = open.filter((o) => o.family === f.key).length;
    const nUnread = f.reads.filter((a) => !byAxis.get(a) || byAxis.get(a).unread).length;
    return {
      key: f.key, name: f.name, what: f.what, sort: d7.length ? tally(d7).usd : -Infinity,
      bots: `${plural(f.reads.length, "strategy", "strategies")} · ${nOpen} open${nUnread ? ` · ${nUnread} unread` : ""}`,
      d7: cell(d7), d30: cell(mine(WINDOWS[1])),
    };
  }).sort((a, b) => b.sort - a.sort).map(({ sort: _sort, ...f }) => f);
  const all = consensusOf(open, pairs);
  const total = FAMILIES.reduce((s, f) => s + f.reads.length, 0);
  const unreadBots = FAMILIES.flatMap((f) => f.reads).filter((a) => !byAxis.get(a) || byAxis.get(a).unread);
  const head = headlineOf(week.raw, month.raw);
  const gaps = [
    ...(unreadBots.length ? [`${unreadBots.length} of ${total} strategies unread, not counted`] : []),
    ...(leftOut ? [`${plural(leftOut, "trade")} left out: a cost couldn’t be read`] : []),
  ];
  const say = (w) => `${w.label}: ${w.sides.map((s) => `${s.name.toLowerCase()} ${s.usd}`).join(", ")}`;
  return {
    v: 1, builtAt: now, ...head, regime, note: STORY_NOTE, gaps: gaps.length ? `${gaps.join(" · ")}.` : null,
    line: `${windows.map(say).join(" · ")} (${STORY_TOTAL}, on paper) · ${regime}`,
    windows: windows.map(({ raw: _raw, ...w }) => w),
    // How many paper bots there are, how many hold a trade now, how many couldn’t be read (the landing prints the count).
    bots: { total, open: open.length, unread: unreadBots.length },
    families,
    consensus: { items: all.slice(0, CONSENSUS_MAX), more: all.length > CONSENSUS_MAX ? `+ ${all.length - CONSENSUS_MAX} more` : null, none: all.length ? null : CONSENSUS_NONE },
    unread: unreadBots,
    board: { rows: board, yardsticks: yard },
    // Every strategy's trades again after slippage (bookCost.mjs). A second number: nothing above is built from it.
    book: bookColumn(everyTrade, books, { ...arith, label: "Every strategy together, after slippage" }),
    // How good the best strategy would look by chance alone, from the same trades as the board (luckLine.mjs).
    luck: luckLine(played, { riskUsd: RISK_USD, minTrades: STORY_MIN_TRADES, unread: unreadBots.length, usdText }),
  };
}
