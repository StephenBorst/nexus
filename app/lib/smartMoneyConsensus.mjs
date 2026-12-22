// Scored-Wallet Consensus (borst 2026-12-13; tier only + netted 2026-12-21). Pure; computes open positions
// across wallets that hold a tier only. `scored` alone is not enough: xrayTrack scores wallets with net <= 0
// too and gives them no tier.
import { walletStage } from "./smartLayout.mjs";

/**
 * @typedef {Object} SmPosition
 * @property {string} coin
 * @property {string|null} [sym]
 * @property {"LONG"|"SHORT"} side
 * @property {number} [szUsd]
 *
 * @typedef {Object} SmTrader
 * @property {string} address
 * @property {SmPosition[]} [positions]
 *
 * @typedef {Object} TrackChip
 * @property {boolean} [scored]
 * @property {{tier?: string}|null} [tier]
 *
 * @typedef {Object} ScoredConsensusItem
 * @property {string} coin
 * @property {number} long    wallets long
 * @property {number} short   wallets short
 * @property {number} net     long - short (0 = balanced)
 * @property {number} count   long + short
 * @property {number} notional
 */

/** The tiers a wallet can hold (logic.mjs `xrayTrack`), all net-positive only. A whitelist: anything else is left out. */
export const CONSENSUS_TIERS = Object.freeze(["TRACKED", "POSITIVE", "CONSISTENT"]);

/**
 * Net the open positions of tier wallets per coin. A coin is listed when 2 or more of them hold it, on either side.
 * A wallet long AND short the same coin has no direction there and is left out of that coin.
 * Sorted by |net|, then wallets, then notional; capped at 4.
 *
 * @param {SmTrader[]|null|undefined} board
 * @param {Record<string, TrackChip>|null|undefined} trackMap
 * @returns {ScoredConsensusItem[]}
 */
export function scoredWalletConsensus(board, trackMap = {}) {
  if (!Array.isArray(board) || board.length === 0) return [];
  const tracks = trackMap && typeof trackMap === "object" ? trackMap : {};

  // coin -> wallet -> { sides: Set, notional }
  const coins = new Map();

  for (const trader of board) {
    if (!trader || typeof trader.address !== "string") continue;
    const addr = trader.address.toLowerCase();
    if (!CONSENSUS_TIERS.includes(walletStage(tracks[addr]))) continue;
    if (!Array.isArray(trader.positions)) continue;

    for (const pos of trader.positions) {
      if (!pos || !pos.coin) continue;
      const coin = String(pos.coin).toUpperCase();
      let wallets = coins.get(coin);
      if (!wallets) coins.set(coin, (wallets = new Map()));
      let w = wallets.get(addr);
      if (!w) wallets.set(addr, (w = { sides: new Set(), notional: 0 }));
      w.sides.add(pos.side === "SHORT" ? "SHORT" : "LONG");
      w.notional += typeof pos.szUsd === "number" && Number.isFinite(pos.szUsd) ? pos.szUsd : 0;
    }
  }

  const out = [];
  for (const [coin, wallets] of coins) {
    let long = 0, short = 0, notional = 0;
    for (const w of wallets.values()) {
      if (w.sides.size !== 1) continue;
      if (w.sides.has("LONG")) long++;
      else short++;
      notional += w.notional;
    }
    if (long + short >= 2) out.push({ coin, long, short, net: long - short, count: long + short, notional });
  }

  out.sort((a, b) => Math.abs(b.net) - Math.abs(a.net) || b.count - a.count || b.notional - a.notional || a.coin.localeCompare(b.coin));

  return out.slice(0, 4);
}

/** "2 long" when one side only; "2L / 1S · net +1L" when both sides hold it, so 2L / 2S never reads as nobody. */
export function consensusText({ long, short, net }) {
  if (!short) return `${long} long`;
  if (!long) return `${short} short`;
  return `${long}L / ${short}S · net ${net === 0 ? "0" : `+${Math.abs(net)}${net > 0 ? "L" : "S"}`}`;
}

export const NO_CONSENSUS_LINE = "No coin held by 2 or more tier wallets.";
