// Scored-Wallet Consensus (borst 2026-12-13). Pure; computes consensus open positions
// across scored/graded wallets only (excluding unranked/building wallets).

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
 *
 * @typedef {Object} ScoredConsensusItem
 * @property {string} coin
 * @property {"LONG"|"SHORT"} side
 * @property {number} count
 * @property {number} notional
 */

/**
 * Filter board strictly to scored wallets and aggregate open positions by (coin, side).
 * Returns items where count >= 2, sorted by wallet count desc (tie-break notional desc), capped at 4.
 *
 * @param {SmTrader[]|null|undefined} board
 * @param {Record<string, TrackChip>|null|undefined} trackMap
 * @returns {ScoredConsensusItem[]}
 */
export function scoredWalletConsensus(board, trackMap = {}) {
  if (!Array.isArray(board) || board.length === 0) return [];
  const tracks = trackMap && typeof trackMap === "object" ? trackMap : {};

  // Group: coin|side -> { coin, side, wallets: Set<string>, notional: number }
  const groups = new Map();

  for (const trader of board) {
    if (!trader || typeof trader.address !== "string") continue;
    const addr = trader.address.toLowerCase();
    const tk = tracks[addr];
    // Filter strictly to scored wallets only (exclude unscored/unranked)
    if (!tk || !tk.scored) continue;

    if (!Array.isArray(trader.positions)) continue;

    // A wallet can have multiple positions; track wallet once per (coin, side)
    const seenWalletCoinSide = new Set();

    for (const pos of trader.positions) {
      if (!pos || !pos.coin) continue;
      const coin = String(pos.coin).toUpperCase();
      const side = pos.side === "SHORT" ? "SHORT" : "LONG";
      const key = `${coin}|${side}`;

      let entry = groups.get(key);
      if (!entry) {
        entry = { coin, side, wallets: new Set(), notional: 0 };
        groups.set(key, entry);
      }

      if (!seenWalletCoinSide.has(key)) {
        seenWalletCoinSide.add(key);
        entry.wallets.add(addr);
      }
      const sz = typeof pos.szUsd === "number" && Number.isFinite(pos.szUsd) ? pos.szUsd : 0;
      entry.notional += sz;
    }
  }

  const out = [];
  for (const entry of groups.values()) {
    const count = entry.wallets.size;
    if (count >= 2) {
      out.push({
        coin: entry.coin,
        side: entry.side,
        count,
        notional: entry.notional,
      });
    }
  }

  // Sort descending by count, then by notional desc
  out.sort((a, b) => b.count - a.count || b.notional - a.notional || a.coin.localeCompare(b.coin));

  return out.slice(0, 4);
}
