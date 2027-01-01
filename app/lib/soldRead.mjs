// ── A registered read sold through the paid x402 feed: refused until the owner switches it live ─────────────────────────
// The feed (bankr-x402/nexus-signals.ts, via GET /signals/read/:axis) serves a read's live signals only while the registry
// says `live: true` for it (readPipeline.mjs `isLive`: set by hand in a reviewed PR, false for every read today). No number
// opens it. Anything else, or an unreadable scoreboard (the record travels with every response), = refused.
// Pure: the worker hands in the stored scoreboard.
import { isLive } from "./readPipeline.mjs";
import { LEVEL_RECLAIM_MAIN_SYMBOLS } from "./levelReclaim.mjs";

/**
 * The reads the paid feed may carry once switched live. EMPTY since 2027-01-01 (borst): btc_lead_lag was losing on paper after
 * costs, so it came off the list. Adding one is its own PR, here and in bankr-x402/nexus-signals.ts.
 */
export const SOLD_READS = Object.freeze([]);
/** The coins it sells: the main card only (the holdout is graded on its own line, never sold). */
export const SOLD_COINS = Object.freeze(LEVEL_RECLAIM_MAIN_SYMBOLS.map((s) => s.replace(/^PERP_/, "").replace(/_USDC$/, "")));

/**
 * May the paid feed carry this read right now? `live` = the registry's switch, `sold` = the list above (tests hand in their own).
 * @returns {{ ok: true, reg } | { ok: false, status, error, line }}
 */
export function soldReadGate({ axis, scoreboard, live = isLive, sold = SOLD_READS }) {
  if (!sold.includes(axis)) return { ok: false, status: 404, error: "not_sold", line: "This read isn't sold." };
  if (live(axis) !== true) return { ok: false, status: 403, error: "not_live", line: `${axis} is not switched live, so its signals aren't sold or posted.` };
  const reg = Array.isArray(scoreboard?.pipeline?.reads) ? scoreboard.pipeline.reads.find((r) => r?.axis === axis) : null;
  if (!reg) return { ok: false, status: 503, error: "board_unread", line: "The scoreboard couldn't be read, so nothing is sold." };
  return { ok: true, reg };
}

/**
 * The read's record on new data, sent with every sold response, from the scoreboard's own row. `cleared: true` is the field
 * the deployed Bankr handler (bankr-x402/nexus-signals.ts) checks before it serves a read; it means "switched live" now.
 */
export function soldGrade(axis, reg, asOf) {
  const n = reg?.numbers || {};
  return {
    axis, live: true, cleared: true,
    events: n.events ?? null, meanR: n.meanR ?? null, beatsRandomPct: n.beatsRandomPct ?? null,
    holdoutEvents: n.holdoutEvents ?? null, holdoutMeanR: n.holdoutMeanR ?? null, holdoutBeatsRandomPct: n.holdoutBeatsRandomPct ?? null,
    asOf: asOf ?? null,
    proof: `https://trade.nexustradinglabs.com/proof/paper/${axis}`,
  };
}

/** One row per sold coin from the brain's live read (registeredReadLive's answer), in SOLD_COINS order. */
export function soldRows(byCoin, unread = []) {
  const gone = new Set(unread);
  return SOLD_COINS.map((coin) => {
    if (gone.has(coin)) return { symbol: coin, side: null, event_at: null, reason: "history read failed" };
    const v = byCoin?.[coin];
    if (!v) return { symbol: coin, side: null, event_at: null, reason: "not computed" };
    return { symbol: coin, side: v.side === "LONG" || v.side === "SHORT" ? v.side : null,
      event_at: Number.isFinite(v.t) ? new Date(v.t).toISOString() : null, reason: v.reason ?? null };
  });
}
