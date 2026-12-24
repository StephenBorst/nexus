// ── Which markets our running strategies trade have gone unread (rules app/lib/unreadMarkets.mjs, borst 2026-12-24) ──────
// Runs inside the owner's hourly Telegram job (opsDigest.mjs, :49). READS the two series the brain records per market every
// hour (oi:hist, candle:hist); asks Orderly whether a market is delisted only once it is past the limit, with the same
// two-witness check exec closes a paper position on (delisted.mjs). Writes nothing, stops nothing.
// Covered: every registered strategy switched `running` (its house, own-wallet and wide-stop runs trade the same markets) and
// the two yardsticks. Not covered: people's own agents, and the carry basket, which picks from whatever Orderly lists.
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { YARDSTICK_IDS, readPaperConfig, yardstickConfig } from "../../app/lib/housePaper.mjs";
import { lastReadAt, unreadMarkets, watchedMarkets } from "../../app/lib/unreadMarkets.mjs";
import { READ_GROUP_MIN, READ_SERIES } from "./registeredReadLive.mjs";
import { readSeriesStrict } from "./strictRead.mjs";
import { orderlyGet } from "./orderlyGet.mjs";
import { delistedNow } from "../nexus-agent-exec/delisted.mjs";

const perp = (c) => `PERP_${c}_USDC`;
const coinOf = (m) => m.replace(/^PERP_/, "").replace(/_USDC$/, "");

/** Every strategy that should be trading right now, with the markets it needs. */
export const runningStrategies = (reads = REGISTERED_READS) => [
  ...reads.filter((r) => r.status === "running").map(({ axis }) => {
    const g = READ_GROUP_MIN[axis];
    return { name: axis, markets: readPaperConfig(axis).symbols, group: g ? { markets: g.coins.map(perp), min: g.min } : null };
  }),
  ...Object.keys(YARDSTICK_IDS).map((name) => ({ name, markets: yardstickConfig(name).symbols, group: null })),
];

/** Orderly's own answer: true only when both of its endpoints say the market is gone. Anything else = false, never a guess. */
const askOrderly = (market) => delistedNow(market, (path) => orderlyGet(`https://api-evm.orderly.org${path}`, { httpErrors: "throw" }));

export async function findUnreadMarkets(env, { now = Date.now(), strategies = runningStrategies(), delisted = askOrderly } = {}) {
  const kv = env.NEXUS_AGENT || env.LAB_STORE;
  const watched = watchedMarkets(strategies), lastRead = {};
  for (const m of watched) {
    try {
      const c = coinOf(m);
      lastRead[m] = lastReadAt(await readSeriesStrict(kv, READ_SERIES.oiHist(c)), await readSeriesStrict(kv, READ_SERIES.candleHist(c)));
    } catch { lastRead[m] = undefined; } // the record couldn't be read: nothing is claimed about this market
  }
  const { rows, failed } = unreadMarkets(strategies, lastRead, now);
  for (const r of rows) r.delisted = await delisted(r.market);
  return { rows, failed, watched };
}
