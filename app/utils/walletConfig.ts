import { CreateConnectorFn } from "wagmi";
import { injected, walletConnect } from "wagmi/connectors";
import {
  Adapter,
  WalletError,
  WalletAdapterNetwork,
  WalletNotReadyError,
} from "@solana/wallet-adapter-base";
import {
  LedgerWalletAdapter,
  PhantomWalletAdapter,
  SolflareWalletAdapter,
} from "@solana/wallet-adapter-wallets";
import {
  createDefaultAddressSelector,
  createDefaultAuthorizationResultCache,
  SolanaMobileWalletAdapter,
} from "@solana-mobile/wallet-adapter-mobile";
import type { NetworkId } from "@orderly.network/types";
import injectedOnboard from "@web3-onboard/injected-wallets";
import { getRuntimeConfig } from "./runtime-config";
import walletConnectOnboard from "@web3-onboard/walletconnect";
import binanceWallet from "@binance/w3w-blocknative-connector";
import { isPreviewHost, watchMwaBoxes } from "@/lib/solanaMobile.mjs";
import { createMwaTrace, traceMwaAdapter } from "@/lib/mwaTrace.mjs";

export const getEvmConnectors = (): CreateConnectorFn[] => {
  const walletConnectProjectId = getRuntimeConfig(
    "VITE_WALLETCONNECT_PROJECT_ID"
  );
  const isBrowser = typeof window !== "undefined";

  const connectors: CreateConnectorFn[] = [injected()];

  if (walletConnectProjectId && isBrowser) {
    connectors.push(
      walletConnect({
        projectId: walletConnectProjectId,
        showQrModal: true,
        metadata: {
          name: getRuntimeConfig("VITE_APP_NAME") || "Orderly App",
          description:
            getRuntimeConfig("VITE_APP_DESCRIPTION") || "Orderly Application",
          url: window.location.origin,
          icons: [`${window.location.origin}/favicon.webp`],
        },
      })
    );
  }

  return connectors;
};

/** PR previews only: which step a Mobile Wallet Adapter connection is on (MwaPanel.tsx draws it). */
export const mwaTrace = createMwaTrace(window);

// Mobile Wallet Adapter: previews only, until it has worked on a real phone (app/lib/solanaMobile.mjs).
let watchingBoxes = false;
const getMwa = (networkId: NetworkId) => {
  if (!watchingBoxes) { watchingBoxes = true; watchMwaBoxes(window); }
  return traceMwaAdapter(new SolanaMobileWalletAdapter({
    addressSelector: createDefaultAddressSelector(),
    // what the wallet's approve screen says is asking; `icon` is read against `uri`
    appIdentity: { name: "Nexus Trading Labs", uri: location.origin, icon: "icon-192.png" },
    authorizationResultCache: createDefaultAuthorizationResultCache(),
    chain: networkId === "mainnet" ? WalletAdapterNetwork.Mainnet : WalletAdapterNetwork.Devnet,
    onWalletNotFound: () => Promise.reject(new WalletNotReadyError("No wallet app on this phone answered.")),
    // Orderly's Solana code loads on demand (solanaAdapterLazy.mjs): fetched while the wallet is open, so the tap that asks for the
    // first signature never waits on a download. Android ignores a wallet launch that comes too long after its tap.
  }), mwaTrace, () => { void import("@orderly.network/default-solana-adapter").catch(() => undefined); }) as SolanaMobileWalletAdapter;
};

export const getSolanaWallets = (networkId: NetworkId) => {
  if (typeof window === "undefined") return [];
  return [
    new PhantomWalletAdapter(),
    new SolflareWalletAdapter(),
    new LedgerWalletAdapter(),
    ...(isPreviewHost(window.location.hostname) ? [getMwa(networkId)] : []),
  ];
};

export const getSolanaConfig = (networkId: NetworkId) => {
  return {
    wallets: getSolanaWallets(networkId),
    onError: (error: WalletError, adapter?: Adapter) => {
      console.log("-- error", error, adapter);
    },
  };
};

export const getOnboardEvmWallets = () => {
  const walletConnectProjectId = getRuntimeConfig(
    "VITE_WALLETCONNECT_PROJECT_ID"
  );
  const isBrowser = typeof window !== "undefined";

  if (!walletConnectProjectId || !isBrowser) {
    return [];
  }

  return [
    injectedOnboard(),
    binanceWallet({ options: { lng: "en" } }),
    walletConnectOnboard({
      projectId: walletConnectProjectId,
      qrModalOptions: {
        themeMode: "dark",
      },
      dappUrl: window.location.origin,
    }),
  ];
};

export const getEvmInitialConfig = () => {
  const wallets = getOnboardEvmWallets();

  return wallets.length > 0
    ? {
        options: {
          wallets,
          appMetadata: {
            name: getRuntimeConfig("VITE_ORDERLY_BROKER_NAME") || "Nexus Trading Labs",
            description: getRuntimeConfig("VITE_ORDERLY_BROKER_NAME") || "Nexus Trading Labs",
          },
        },
      }
    : undefined;
};
