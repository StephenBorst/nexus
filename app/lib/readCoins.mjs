// ── Which coins a registered strategy trades (2026-12-23) ─────────────────────────────────────────────────────────────
// Every strategy trades the 11 main-card coins unless it is named here. The coin list is part of the rule: its generator
// fires on nothing else (explorerReads.mjs), so the scoreboard, the brain, parity and a visitor's own paper run all agree,
// and its paper config watches only these. Fixed on the strategy's own page before its first trade: another list is another
// strategy under another name. Pure; tested: workers/nexus-lab-api/quietReclaim.test.mjs.
export const READ_COINS = Object.freeze({
  quiet_reclaim: Object.freeze(["BTC", "ETH", "SOL"]),
  // One coin each, so each coin has its own record and a trade on one never blocks another (quiet-runner.md, 2027-01-01).
  quiet_runner_btc: Object.freeze(["BTC"]), quiet_runner_eth: Object.freeze(["ETH"]), quiet_runner_sol: Object.freeze(["SOL"]),
  // The same for the slow trend (slow-trend.md, 2027-01-01).
  slow_trend_btc: Object.freeze(["BTC"]), slow_trend_eth: Object.freeze(["ETH"]), slow_trend_sol: Object.freeze(["SOL"]),
});

/** The strategy's own coin list, or null for the usual 11. */
export const coinsOfRead = (read) => (typeof read === "string" && Object.hasOwn(READ_COINS, read) ? READ_COINS[read] : null);
/** "BTC, ETH and SOL", "BTC", or "the 11 main-card coins" */
export const coinWords = (read) => { const c = coinsOfRead(read); return c ? (c.length > 1 ? `${c.slice(0, -1).join(", ")} and ${c.at(-1)}` : c[0]) : "the 11 main-card coins"; };
/** One plain line for a strategy with its own list, else null. */
export const ownCoinsLine = (read) => (coinsOfRead(read) ? `Trades ${coinWords(read)} only.` : null);
