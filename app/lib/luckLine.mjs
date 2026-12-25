// ── The luck line on /proof: how well would the best strategy look by chance alone? (borst 2026-12-25) ────────────────
// Run enough strategies and one of them looks good, even if none is. This works out how good, from the strategies' own
// records, so it moves as they trade: nothing in it is typed in by hand.
//
// The question: suppose every strategy only broke even over time. Each keeps its own number of closed trades, its own average
// win and its own average loss, and wins at exactly the rate that nets to zero (the "needed" rate its row prints). What
// would the best total be? Its middle value (as likely above as below) is `typicalUsd`; `chance` is how often luck would do at least as
// well as our real best.
//
// It is worked out, not simulated: a total is wins × average win − losses × average loss, wins are binomial, and the best of N
// is at or below x only when all N are. Same input, same answer, every time.
//
// Two simplifications, both stated in docs/research/luck-line.md: every win of a strategy is its average win (real wins vary,
// so luck reaches a little further than this says), and strategies are treated as separate (some take the same trades, so
// luck really gets fewer tries than this says).
//
// Under `minTrades` closed, or with no win or no loss yet, a strategy has no averages worth using: it takes its exit's own payoff.
// Pure; tested: luckLine.test.mjs. Runs inside GET /signals/story (marketStory.mjs), never in the browser.

/** Dollars the typical best is rounded to: it is an estimate and reads like one. */
export const LUCK_ROUND_USD = 50;
/** One strategy has no "best of" to talk about. */
export const LUCK_MIN_STRATEGIES = 2;

const mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** A strategy's break-even game: how many trades, what a win pays, what a loss costs. `riskUsd` and `rMultiple` = its exit's own payoff. */
export function breakEvenGame(usds, { rMultiple, riskUsd, minTrades }) {
  const wins = usds.filter((u) => u > 0), losses = usds.filter((u) => u < 0);
  const own = usds.length >= minTrades && wins.length > 0 && losses.length > 0;
  return { n: usds.length, win: own ? mean(wins) : riskUsd * rMultiple, loss: own ? -mean(losses) : riskUsd };
}

/** P(total ≤ x) for one break-even game, as a function of x. */
function totalAtMost({ n, win, loss }) {
  const p = loss / (win + loss), lp = Math.log(p), lq = Math.log1p(-p);
  const cdf = new Float64Array(n + 1);
  let logPmf = n * lq, sum = 0;                                   // logs: a long record underflows otherwise
  for (let k = 0; k <= n; k++) {
    if (k) logPmf += Math.log((n - k + 1) / k) + lp - lq;
    sum += Math.exp(logPmf);
    cdf[k] = Math.min(1, sum);
  }
  return (x) => {
    const k = Math.floor((x + n * loss) / (win + loss) + 1e-9);
    return k < 0 ? 0 : k >= n ? 1 : cdf[k];
  };
}

/**
 * @param {Array<{ n: number, win: number, loss: number }>} games one per strategy with a closed trade
 * @param {number} bestUsd the real best total
 * @returns {{ typicalUsd: number, chance: number }} the middle value of the best total by luck, and how often luck does at least as well as `bestUsd`
 */
export function bestByLuck(games, bestUsd) {
  const each = games.map(totalAtMost);
  const allAtMost = (x) => each.reduce((p, f) => p * f(x), 1);
  let lo = -Math.max(...games.map((g) => g.n * g.loss)) - 1, hi = Math.max(...games.map((g) => g.n * g.win));
  while (hi - lo > 0.5) { const mid = (lo + hi) / 2; if (allAtMost(mid) >= 0.5) hi = mid; else lo = mid; }
  return { typicalUsd: hi, chance: 1 - allAtMost(bestUsd - 0.5) };
}

/** "58% of the time", never a flat 0% or 100%: luck can always do it, and can always miss. */
export function oftenText(chance) {
  const pct = Math.round(chance * 100);
  return `${pct < 1 ? "under 1%" : pct > 99 ? "over 99%" : `${pct}%`} of the time`;
}

/**
 * @param {Array<{ usds: number[], rMultiple: number }>} strategies every registered strategy that could be read, with its closed trades in dollars
 * @param {{ riskUsd: number, minTrades: number, unread?: number, usdText: (v: number) => string }} o
 * @returns {{ line: string, strategies: number, typicalUsd: number, bestUsd: number, chance: number } | null} null = nothing to compare yet
 */
export function luckLine(strategies, { riskUsd, minTrades, unread = 0, usdText }) {
  const traded = strategies.filter((s) => s.usds.length > 0);
  if (traded.length < LUCK_MIN_STRATEGIES) return null;
  const bestUsd = Math.max(...traded.map((s) => s.usds.reduce((a, b) => a + b, 0)));
  const { typicalUsd, chance } = bestByLuck(traded.map((s) => breakEvenGame(s.usds, { rMultiple: s.rMultiple, riskUsd, minTrades })), bestUsd);
  const typical = Math.round(typicalUsd / LUCK_ROUND_USD) * LUCK_ROUND_USD;
  return {
    line: `Luck check: ${traded.length} break-even strategies would still have a best one near ${usdText(typical)}. `
      + `Ours shows ${usdText(bestUsd)}. Luck does that well ${oftenText(chance)}.${unread ? ` ${unread} unread, left out.` : ""}`,
    strategies: traded.length, typicalUsd: typical, bestUsd: Math.round(bestUsd), chance: Math.round(chance * 1000) / 1000,
  };
}
