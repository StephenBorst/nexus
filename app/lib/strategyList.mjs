// GET /signals/strategies: every running strategy in plain words, its setup and its live paper record, for the Bankr skill
// and any other reader (route workers/nexus-lab-api/routes-strategies.mjs).
//
// Nothing is worked out twice. WHICH strategies = the registry (readPipeline.mjs): the ones "Run on paper" would load
// (strategyShelf.mjs), so a stopped, retired or preset one can't be listed. The RECORD = the very rows /proof's table draws,
// from GET /signals/story through /proof's own `readRows` (readTable.mjs): this file only names the fields and rounds them.
// `id` is the key other routes take; it is never a name to show.
//
// An unread record is null and says so, never 0. Listed in the registry's order, never ranked. Pure, tested (strategyList.test.mjs).
import { REGISTERED_READS } from "./readPipeline.mjs";
import { shelfConfig } from "./strategyShelf.mjs";
import { contractOfRead } from "./readExit.mjs";
import { familyOf, FAMILIES } from "./engineFamilies.mjs";
import { shortName } from "./strategyNames.mjs";
import { readRows } from "./readTable.mjs";
import { MIN_SEPARATE_BETS } from "./separateBets.mjs";
import { AXIS_BLURB } from "./signalCard.mjs";
import { paperHref } from "./callLink.mjs";
import { coinLabel } from "./ticker.mjs";
import { RISK_USD } from "./storyWords.mjs";

const APP = "https://trade.nexustradinglabs.com";

/** What each strategy does, for the ones signalCard.mjs has no line for. A new registration adds one there or here. */
export const RULE_LINES = Object.freeze({
  btc_lead_lag: "When BTC makes an unusually big 1h move and another coin lags behind it, follows BTC on that coin.",
  btc_lead_lag_short: "When BTC drops unusually hard in an hour and another coin lags behind it, shorts that coin.",
  funding_basis_split: "Funding is unusually high while the perp isn’t rich against spot. Shorts it. Buys the reverse.",
  smart_consensus_2x: "Goes with the tracked wallets when at least twice as many hold one side of a coin as the other.",
  shelf_breakdown_short: "Shorts an hourly close under a 24h low that had held for 12 hours, on heavy volume, while the 4h trend is down. Weekdays, 07–21 UTC.",
  bb_rsi_momentum: "Follows an hourly close outside the 20-hour Bollinger band when RSI and the 4h trend agree and price hasn’t just burst.",
  session_fade_short: "A bigger-than-usual rally at the NY open (13–15 UTC). Shorts it.",
  oi_div_reversal_4h_long: "A sharp 4h drop while open interest falls. Buys it.",
  oi_trend_confirm: "Follows a big 24h move when open interest rose with it and funding isn’t crowded.",
  or_squeeze_break: "The first four hours of the UTC day are unusually tight. Follows the first hourly close outside that range.",
  spot_lead_basis: "Spot moves while the perp barely does. Goes the way spot went.",
  spot_buys_crowded_perp: "Buys when spot buying is heavy while perp funding is low. Shorts the reverse.",
  session_momentum_down_extreme: "A bigger-than-usual NY open move (13–15 UTC), only while BTC’s 4h trend is down and its volatility is extreme. Goes with it.",
  session_fade_up_normal: "A bigger-than-usual NY open move (13–15 UTC), only while BTC’s 4h trend is up and its volatility is normal. Bets against it.",
  disbelief_squeeze_long: "Buys an hourly close above the prior 24h high while funding is no higher than its 30-day middle.",
  liquidation_flush_absorb: "Bets on the snap back after a burst of liquidations, once funding has calmed and spot is trading the other way.",
  sfp_oi_trap: "Price breaks the 24h high or low as open interest jumps, then closes back inside within two hours. Fades the break.",
  oi_coil_break_v2: "Open interest builds while price goes nowhere. Follows the break out of the range, counting breaks in the order they happen.",
  oi_coil_break_okx: "OKX open interest builds while price goes nowhere. Follows the break out of the range.",
  relative_reversal: "A coin moves unusually far from what the group did over 24h. Bets it comes back.",
  basis_relative_fade: "A coin’s perp is unusually cheap or rich against spot, compared with the group. Buys the cheap one, shorts the rich one.",
  range_z_fade: "Price has gone nowhere for 72 hours, then stretches far from its average. Bets it comes back.",
  xs_regime_momo: "With BTC’s 4h trend up, buys the strongest coins on a dip. With it down, shorts the weakest on a bounce.",
  oi_flush_snap: "A sharp 4h move forces positions closed, then price starts to turn back. Goes with the turn.",
});
export const ruleLine = (axis) => (Object.hasOwn(AXIS_BLURB, axis) ? AXIS_BLURB[axis] : Object.hasOwn(RULE_LINES, axis) ? RULE_LINES[axis] : null);

const STYLE = new Map(FAMILIES.map((f) => [f.key, f.name]));
const SIDES = Object.freeze({ LONG: "Long only", SHORT: "Short only", BOTH: "Long and short" });
const round = (v, d) => (typeof v === "number" && Number.isFinite(v) ? Number(v.toFixed(d)) + 0 : null);

export const LIST_NOTE = "Paper trading only: simulated trades at live prices, no real orders and no real money. "
  + "Winners and losers are both listed, in no order of quality. A past record doesn’t say what happens next.";
/** What each number in `record` is. */
export const RECORD_FIELDS = Object.freeze({
  closedTrades: "Closed paper trades since it started.",
  winRatePct: "Share of them that made money after costs. null under 5 trades.",
  breakEvenWinRatePct: "The win rate it needed to break even, from its own average win and loss. Always read it beside winRatePct.",
  averageR: `What an average trade made, as a multiple of the $${RISK_USD} risked. null under 5 trades.`,
  netUsd: `All its closed trades added up, $${RISK_USD} risked on each, after fees and funding. Not a percentage return.`,
  net7dUsd: "The same, for trades closed in the last 7 days. null = none closed.",
  net30dUsd: "The same, for trades closed in the last 30 days. null = none closed.",
  maxDrawdownUsd: "The deepest its running total fell from its own high.",
  vsRandomPct: `Share of random tries its signals beat; each try moves all of them to another time together. 50 is a coin toss. null under ${MIN_SEPARATE_BETS} separate bets. It counts every signal, not only the trades above, so it can read high while the record loses.`,
  separateBets: "How many separate bets that rests on: a day counts as one, however many coins it signalled. Always read it beside vsRandomPct. null = not read.",
  vsRandom: `The same in words, as /proof prints it. Under ${MIN_SEPARATE_BETS} separate bets it says too few, and no percentage is given.`,
});

function setup(axis, config, listed) {
  const c = contractOfRead(axis), all = config.symbols, on = listed ? all.filter((s) => Object.hasOwn(listed, s)) : all;
  return {
    summary: ruleLine(axis),
    direction: SIDES[REGISTERED_READS.find((r) => r.axis === axis)?.side] ?? SIDES.BOTH,
    coinsWatched: on.map(coinLabel),
    coinsNotListedNow: listed ? all.filter((s) => !on.includes(s)).map(coinLabel) : null, // null = Orderly's list wasn't read
    exit: `Stop at ${c.atrMult}× the coin’s 4h ATR, ${c.turn ? "no target, closed when the daily trend turns" : c.halfAtR > 0
      ? `half off at ${c.halfAtR}× the stop distance with the stop then at break-even, the rest at ${c.rMultiple}×` : `target at ${c.rMultiple}× the stop distance`}${c.turn ? ", or" : ", closed"} after ${c.maxHoldH} hours at the latest.`,
    stopAtrMultiple: c.atrMult, targetR: c.rMultiple, maxHoldHours: c.maxHoldH,
  };
}

function record(row, bets) {
  if (!row || row.unread) return null;
  const s = row.sort || {};
  return {
    since: row.since ? row.since.replace(/^Since /, "") : null, daysRunning: s.days ?? null, closedTrades: row.closed,
    winRatePct: round(row.hero.winPct, 1), breakEvenWinRatePct: round(s.need, 1), averageR: round(row.hero.expR, 2),
    netUsd: round(s.all, 0), net7dUsd: round(s.d7, 0), net30dUsd: round(s.d30, 0), maxDrawdownUsd: round(s.dd, 0),
    vsRandomPct: round(s.random, 0), separateBets: bets?.days ?? null, vsRandom: row.randomLine,
    openTrade: row.open, leftOut: row.leftOut,
    summary: row.closed
      ? `${row.closed} closed paper ${row.closed === 1 ? "trade" : "trades"}: ${row.rate}. Net ${row.all.usd}, $${RISK_USD} risked per trade, after fees and funding.`
      : "No closed paper trades yet.",
  };
}

/**
 * @param {any} story GET /signals/story
 * @param {any} scoreboard { pipeline: { reads } } from GET /intel/axis-backtest, or null when it wasn't read
 * @param {{ listed?: Record<string, number>|null, reads?: ReadonlyArray<any> }} [o] `listed` = the markets Orderly lists now
 *   (keys), null = unread; `reads` = tests only
 * @returns {object|null} null = the story carries no table: nothing to serve
 */
export function strategyList(story, scoreboard, { listed = null, reads = REGISTERED_READS } = {}) {
  const table = readRows(story, scoreboard);
  if (!table) return null;
  const rows = new Map(table.map((r) => [r.axis, r]));
  const bets = new Map((scoreboard?.pipeline?.reads || []).map((r) => [r.axis, r.numbers?.bets ?? null]));
  const strategies = reads.flatMap((r) => {
    const config = r.status === "running" ? shelfConfig({ kind: "read", id: r.axis }) : null;
    if (!config) return [];
    const row = rows.get(r.axis), rec = record(row, bets.get(r.axis)), paperOnly = r.live !== true;
    return [{
      id: r.axis, name: shortName(r.axis, row?.name), fullName: row?.name ?? null, style: STYLE.get(familyOf(r.axis)) ?? null,
      status: "Running", paperOnly, label: paperOnly ? "Paper only" : "Paper record",
      setup: setup(r.axis, config, listed), record: rec, recordUnread: rec === null,
      page: `${APP}/proof/paper/${r.axis}`, runOnPaper: `${APP}${paperHref(r.axis)}`,
    }];
  });
  return {
    v: 1, builtAt: story.builtAt ?? null, note: LIST_NOTE,
    counts: { running: strategies.length, stopped: reads.filter((r) => r.status === "stopped").length, unread: strategies.filter((s) => s.recordUnread).length },
    unread: [...([...bets.values()].some(Boolean) ? [] : ["vsRandom"]), ...(listed ? [] : ["coinsNotListedNow"])],
    luckCheck: story.luck?.line ?? null,
    recordFields: RECORD_FIELDS,
    strategies,
  };
}
