// Why a Solana wallet didn't connect, in words (borst 2026-12-25). Orderly's connector said "Please switch to a wallet with Solana
// address." for every failure that came without a message, so a wallet the page couldn't see read as a wrong account.
// Read through our yarn patch of @orderly.network/wallet-connector-privy. null = keep Orderly's own words.
export const SOLANA_ERROR_GLOBAL = "__NX_SOLANA_ERROR";

export function solanaConnectError(error, walletName) {
  const who = walletName || "Your wallet";
  if (error?.name === "WalletAccountError") return `${who} shared no Solana address. Switch to an account that has one, then connect again.`;
  if (error?.message) return null; // the wallet, or our own code, gave a reason: that is what shows
  if (error?.name === "WalletNotReadyError") return `Can’t see ${who} for Solana on this page. Allow it on this site, turn off other wallet extensions, then reload.`;
  return `${who} didn’t connect and gave no reason. Unlock it, then try again.`;
}
