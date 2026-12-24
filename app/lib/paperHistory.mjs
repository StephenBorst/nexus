// ── Paper history on one coin, after costs (borst 2026-12-24) ────────────────────────────────────────────────────────
// GET /intel/paper-history/:coin (workers/nexus-lab-api/routes-paperhistory.mjs): the coin drawer's PAPER HISTORY.
// Every trade is priced by `tradeUsd` (marketStory.mjs), the function behind /proof's table, on the same records:
//   R after costs = (price move − taker fee both sides − funding paid) ÷ the trade's own stop = its dollars ÷ $100 risked
// so a strategy's net R over all coins IS its "All time" on /proof ÷ 100 (pinned, routes-paperhistory.test.mjs), and a win
// here is a win there. A trade whose stop or funding can't be read is left out and counted, never free and never a 0.
// Every string is finished here; the drawer formats nothing. Pure; worker only (it pulls in the whole story module).
import { tradeUsd, RISK_USD } from "./marketStory.mjs";
import { EXIT_WORD, signedR } from "./heroTable.mjs";
import { holdWord, volWord } from "./paperCloseWrap.mjs";
import { shortName } from "./strategyNames.mjs";

export const HISTORY_MAX_TRADES = 12;    // the Trades list: newest across every strategy
export const STRATEGY_MAX_TRADES = 5;    // under one strategy; the rest are on its paper page
export const HISTORY_NOTE = "R = result ÷ the trade’s stop, after taker fees and funding, as on Proof.";

const coinOf = (symbol) => String(symbol || "").replace(/^PERP_/, "").replace(/_USDC$/, "").toUpperCase();
const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };
const r2 = (x) => Math.round(x * 100) / 100 || 0;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const strategiesWord = (n) => plural(n, "strategy", "strategies");
const rText = (r) => (r2(r) === 0 ? "0.00R" : signedR(r2(r)));
const tone = (r) => (r2(r) > 0 ? "up" : r2(r) < 0 ? "down" : null);
// A win is a trade that made money after costs, as /proof counts it (marketStory.mjs tally): everything else is a loss.
const tally = (ts) => { const wins = ts.filter((t) => t.r > 0).length; return { wins, losses: ts.length - wins, net: ts.reduce((s, t) => s + t.r, 0) }; };

/** "short · target · 4h · Dec 23", + the vol at the close when it wasn't normal. */
function lineOf(row, closed, volAt) {
  const day = new Date(closed).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const vol = (typeof volAt === "function" && volWord(volAt(closed))) || "unread";
  const exit = Object.hasOwn(EXIT_WORD, row.reason) ? EXIT_WORD[row.reason] : String(row.reason || "").toLowerCase();
  return [row.direction.toLowerCase(), exit, holdWord(new Date(ms(row.opened_at)).toISOString(), new Date(closed).toISOString()), day,
    vol === "NORMAL" ? null : `vol\u00a0${vol}`].filter(Boolean).join(" · ");
}

/**
 * Every coin's history in one build, so any number of coins costs one pass over the records.
 * @param {{ bots: Array<{ axis: string, rows?: object[], unread?: boolean }>, fundingBySymbol: Record<string, Map<number, number>|null>,
 *   feeBps: number, volAt?: ((t: number) => string|null)|null, now: number }} o `bots` = routes-story.mjs readBots
 * @returns {{ builtAt: number, unread: string[], coins: Record<string, object> }}
 */
export function paperHistory({ bots, fundingBySymbol, feeBps, volAt = null, now }) {
  const by = new Map(); // coin → { trades, leftOut }
  for (const b of bots) {
    if (b.unread) continue;
    for (const row of b.rows || []) {
      const closed = ms(row?.closed_at), coin = coinOf(row?.symbol);
      if (closed == null || closed > now || !coin) continue;
      if (!by.has(coin)) by.set(coin, { trades: [], leftOut: 0 });
      const usd = tradeUsd(row, { feeBps, fmap: fundingBySymbol[row.symbol] ?? null });
      if (usd == null) by.get(coin).leftOut++;
      else by.get(coin).trades.push({ axis: b.axis, closed, r: usd / RISK_USD, row });
    }
  }
  const shown = (t) => ({ line: lineOf(t.row, t.closed, volAt), r: rText(t.r), tone: tone(t.r) });
  const coins = {};
  for (const [coin, { trades, leftOut }] of by) {
    trades.sort((a, b) => b.closed - a.closed);
    const groups = new Map();
    for (const t of trades) { if (!groups.has(t.axis)) groups.set(t.axis, []); groups.get(t.axis).push(t); }
    const all = tally(trades);
    const strategies = [...groups].map(([axis, ts]) => ({ axis, ts, ...tally(ts) }))
      .sort((a, b) => b.net - a.net || b.ts.length - a.ts.length || a.axis.localeCompare(b.axis));
    coins[coin] = {
      head: trades.length ? `${trades.length} closed · ${strategiesWord(groups.size)}` : null,
      summary: trades.length ? { closed: `${trades.length} closed`, record: `${all.wins} won · ${all.losses} lost`, net: rText(all.net), tone: tone(all.net) } : null,
      strategies: strategies.map((s) => ({
        axis: s.axis, name: shortName(s.axis), record: `${s.wins}-${s.losses}`, said: `${s.wins} won, ${s.losses} lost`, net: rText(s.net), tone: tone(s.net),
        // the newest one's close time: PAPER RUNS prints this R on the same trade, never a second number for it
        lastAt: new Date(s.ts[0].closed).toISOString(),
        trades: s.ts.slice(0, STRATEGY_MAX_TRADES).map(shown),
        link: s.ts.length > STRATEGY_MAX_TRADES ? `Newest ${STRATEGY_MAX_TRADES} of ${s.ts.length}. See them all` : "Its paper page",
      })),
      trades: trades.slice(0, HISTORY_MAX_TRADES).map((t) => ({ axis: t.axis, name: shortName(t.axis), ...shown(t) })),
      tradesNote: trades.length > HISTORY_MAX_TRADES ? `Newest ${HISTORY_MAX_TRADES} of ${trades.length}.` : null,
      leftOut: leftOut ? `${plural(leftOut, "trade")} left out: a cost couldn’t be read.` : null,
    };
  }
  return { builtAt: now, unread: bots.filter((b) => b.unread).map((b) => b.axis), coins };
}

/** One coin's reply from the build. A coin nobody closed a trade on is `none`, unless a record behind it is unread. */
export function coinHistoryReply(built, coin) {
  const c = coinOf(coin), n = built.unread.length;
  const h = built.coins[c] || { head: null, summary: null, strategies: [], trades: [], tradesNote: null, leftOut: null };
  return {
    ok: true, builtAt: built.builtAt, coin: c, ...h, head: h.head ?? (n || h.leftOut ? "none read" : "none closed yet"), note: HISTORY_NOTE,
    unread: n ? `${strategiesWord(n)} couldn’t be read just now, so these counts are short.` : null,
  };
}
