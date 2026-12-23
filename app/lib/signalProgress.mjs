// The reads switched live, and their paper trade count. One rule for GET /calls/pulse (the landing's record panel), the
// record card and /proof's boot snapshot. A read is listed only while the registry says `live: true` (readPipeline.mjs
// isLive, set by hand; none today), so this is an empty list by default. `paper.trades` = the wallet's closed trades (a
// COUNT, never a P&L); an unreadable wallet = null ("unread"), never 0.
import { registrationFor, isLive } from "./readPipeline.mjs";
import { HOUSE_PAPER_IDS } from "./housePaper.mjs";
import { splitLabel } from "./signalCard.mjs";

/** A read's public name: its board label's main part ("BTC impulse, lagging alt follows"), else its id. */
export const readName = (axis, label) => (label && splitLabel(label).main) || axis;

/**
 * @param {object|null} scorecard the served /intel/axis-backtest payload
 * @param {Record<string, number|null>} paperTrades lowercased wallet → closed paper trades (null = unread)
 * @param {(axis: string) => boolean} live tests hand in their own switch
 * @returns {{ axis:string, name:string, trades:number|null, netBps:number|null, paper: null | { wallet:string, trades:number|null } }[]}
 */
export function signalProgress(scorecard, paperTrades = {}, live = isLive) {
  const reads = Array.isArray(scorecard?.pipeline?.reads) ? scorecard.pipeline.reads : [];
  const labels = new Map((Array.isArray(scorecard?.axes) ? scorecard.axes : []).map((a) => [a?.name, a?.label]));
  return reads.filter((r) => r && typeof r.axis === "string" && live(r.axis) === true).map((r) => {
    const wallet = registrationFor(r.axis)?.paperWallet || (typeof r.paperWallet === "string" ? r.paperWallet : null) || HOUSE_PAPER_IDS[r.axis] || null;
    const count = wallet ? paperTrades[wallet.toLowerCase()] : undefined;
    const net = r.numbers?.exitNetBps;
    return { axis: r.axis, name: readName(r.axis, labels.get(r.axis)), trades: r.numbers?.exitTrades ?? null,
      netBps: Number.isFinite(net) ? Math.round(net * 10) / 10 : null,
      paper: wallet ? { wallet, trades: Number.isFinite(count) ? count : null } : null };
  });
}

/** "On paper: 41 closed trades." · "On paper: count unread right now." */
export function paperLine(p) {
  if (!p?.paper || p.paper.trades == null) return "On paper: count unread right now.";
  return `On paper: ${p.paper.trades} closed ${p.paper.trades === 1 ? "trade" : "trades"}.`;
}

/**
 * The signals a live headline names, and only those. Every reader of the pulse (share post + card, /proof's boot
 * snapshot, the landing) goes through this. A headline that names nothing = [].
 * @param {{ headline?: { cleared?: boolean, axes?: string[] } | null, signals?: object[] } | null} pulse
 */
export function liveSignals(pulse) {
  const h = pulse?.headline;
  if (!h?.cleared || !Array.isArray(h.axes) || !Array.isArray(pulse?.signals)) return [];
  const on = new Set(h.axes);
  return pulse.signals.filter((x) => x && typeof x.axis === "string" && on.has(x.axis));
}

/** Wallets whose paper count the pulse should read for this scorecard. */
export const paperWalletsFor = (scorecard, live = isLive) => signalProgress(scorecard, {}, live).map((x) => x.paper?.wallet).filter(Boolean);
