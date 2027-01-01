// Wallets in 15+ markets at once aren't counted when a screen says where the top wallets lean (borst 2027-01-01).
//
// On 2027-01-01 nine of the 40 tracked wallets held 22 to 135 markets at once; no other held more than 4. A wallet quoting
// most of the exchange (a market maker, a liquidator, a basket) sits on a side of everything, so every coin looked like
// agreement. They stay on the board and in the feed, tagged; they just don't vote.
//
// SCREENS ONLY. sm:consensus and sm:hist:{COIN} still count every wallet: strategies and the agents' own filter run on them,
// and a changed input is a new strategy (test-pinned, workers/nexus-lab-api/smartMakers.test.mjs).
export const MAKER_MIN_MARKETS = 15;
/** Travels with the filtered list, so a list made by another rule is a new baseline for an alert, never "they flipped". */
export const MAKER_RULE = `under-${MAKER_MIN_MARKETS}`;
export const MAKER_LINE = `Wallets in ${MAKER_MIN_MARKETS}+ markets at once aren’t counted.`;
export const MAKERS_UNREAD_LINE = "Can’t tell the market makers apart right now, so no agreement is shown.";

/** 0x addresses compare in lower case; a Solana one is case-sensitive. */
export const walletKey = (a) => (/^0x/i.test(String(a ?? "")) ? String(a).toLowerCase() : String(a ?? ""));

/** Every open position on Orderly → { address: markets } for the wallets in MAKER_MIN_MARKETS or more. */
export function wideWallets(positions) {
  const by = new Map();
  for (const p of positions || []) {
    if (!p?.symbol || !(Number(p.notional) > 0)) continue;
    const who = walletKey(p.address || p.account_id);
    if (!who) continue;
    if (!by.has(who)) by.set(who, new Set());
    by.get(who).add(p.symbol);
  }
  return Object.fromEntries([...by].filter(([, m]) => m.size >= MAKER_MIN_MARKETS).map(([a, m]) => [a, m.size]));
}

/** Tags each tracked wallet `maker: markets held`. `wide` = wideWallets' list; a Hyperliquid wallet brings its own count. */
export const tagMakers = (traders, wide) => traders.map((t) => {
  const n = Math.max(wide?.[walletKey(t.address)] || 0, t.source === "hl" ? t.markets ?? t.positions.length : 0);
  return n >= MAKER_MIN_MARKETS ? { ...t, maker: n } : t;
});

/** The wallets a screen may count, from /smart/board's reply. null = nobody checked who is a market maker: say so, count nobody. */
export const countedWallets = (board) => (Array.isArray(board?.traders) && board.makerRule === MAKER_RULE ? board.traders.filter((t) => !t.maker) : null);
