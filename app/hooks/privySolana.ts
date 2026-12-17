// The Solana fields Spot reads from Orderly's Privy connector context (walletSOL / allWalletsSOL), passed
// through a context of our own so /token never imports @orderly.network/wallet-connector-privy itself.
// That import pulled the whole wallet stack (Privy, wagmi, WalletConnect, ~0.9 MB gzip) into the /token
// chunk, defeating the deferred wallet (Phase 2, borst 2026-12-16). privyConnector.tsx fills it from
// useWalletConnectorPrivy() inside the Privy provider; before the wallet loads it reads {} (the same
// "nothing here" the page already handles). Read-only: nothing here signs.
import { createContext, useContext } from "react";

export type PrivySolanaWallet = { provider?: Record<string, unknown>; accounts?: { address?: string }[]; label?: string };
export type PrivySolana = { walletSOL?: PrivySolanaWallet | null; allWalletsSOL?: { wallet?: PrivySolanaWallet }[] };

export const PrivySolanaContext = createContext<PrivySolana>({});
export const usePrivySolana = (): PrivySolana => useContext(PrivySolanaContext);
