// Temporary Solana mobile gate (borst 2026-12-18): on main, Phantom on mobile only toasts
// "Please switch to a wallet with Solana address" and Mobile Wallet Adapter hangs after a
// wallet is picked. Two fixes (#751, #755) were reverted. Until the connect path is fixed,
// mobile does not offer those two adapters, and the UI labels why instead of dead-ending.
// Desktop is untouched. Remove this gate when a live mobile check connects cleanly.

export const SOLANA_MOBILE_NOTICE = "Solana connect is temporarily unavailable on mobile";

// Phone-sized viewport with a touch pointer. A narrow desktop window (fine pointer)
// keeps the full adapter list.
export function isSolanaMobileGated(win) {
  if (!win || typeof win.matchMedia !== "function") return false;
  return win.matchMedia("(max-width: 768px) and (pointer: coarse)").matches;
}

// Adapter names withheld on mobile. Solflare and Ledger stay offered.
export const SOLANA_MOBILE_GATED_ADAPTERS = ["Phantom", "Mobile Wallet Adapter"];

// The Solana wallet library ADDS its own stock Mobile Wallet Adapter on Android web whenever our list has
// none (@solana/wallet-adapter-react WalletProvider), so leaving it out of getSolanaWallets didn't hide it
// (cold-phone audit 2026-12-19). Orderly's connect modal reads this list through our yarn patch of
// @orderly.network/wallet-connector-privy (.yarn/patches), which drops these names from the Solana grid.
export const HIDDEN_SOLANA_WALLETS_GLOBAL = "__NX_HIDDEN_SOLANA_WALLETS";
export function hiddenSolanaWallets(win) {
  return isSolanaMobileGated(win) ? [...SOLANA_MOBILE_GATED_ADAPTERS] : [];
}
