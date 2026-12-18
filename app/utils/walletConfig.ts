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
import { toast } from "@orderly.network/ui";
import { walletErrorAction, MWA_APP_IDENTITY } from "@/lib/solanaWalletErrors.mjs";
import walletConnectOnboard from "@web3-onboard/walletconnect";
import binanceWallet from "@binance/w3w-blocknative-connector";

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

export const getSolanaWallets = (networkId: NetworkId) => {
  const isBrowser = typeof window !== "undefined";

  if (!isBrowser) {
    return [];
  }

  return [
    new PhantomWalletAdapter(),
    new SolflareWalletAdapter(),
    new LedgerWalletAdapter(),
    new SolanaMobileWalletAdapter({
      addressSelector: createDefaultAddressSelector(),
      // name + icon are what the wallet shows on its approve screen (MWA spec: icon is relative to uri).
      appIdentity: {
        ...MWA_APP_IDENTITY,
        uri: `${location.protocol}//${location.host}`,
      },
      authorizationResultCache: createDefaultAuthorizationResultCache(),
      chain:
        networkId === "mainnet"
          ? WalletAdapterNetwork.Mainnet
          : WalletAdapterNetwork.Devnet,
      onWalletNotFound: (adapter: SolanaMobileWalletAdapter) => {
        console.log("-- mobile wallet adapter", adapter);
        return Promise.reject(new WalletNotReadyError("wallet not ready"));
      },
    }),
  ];
};

export const getSolanaConfig = (networkId: NetworkId) => {
  return {
    wallets: getSolanaWallets(networkId),
    // Supplying onError switches off wallet-adapter-react's own fallback, so every case is handled here
    // (rules + reasons in app/lib/solanaWalletErrors.mjs).
    onError: (error: WalletError, adapter?: Adapter) => {
      console.log("-- error", error, adapter);
      const action = walletErrorAction(error, adapter, {
        userAgent: navigator.userAgent,
        href: window.location.href,
        origin: window.location.origin,
      });
      if (action.kind === "navigate") window.location.href = action.url;
      else if (action.kind === "open") window.open(action.url, "_blank");
      else if (action.kind === "message") toast.error(action.text, { id: "solana-wallet-error", duration: 8000 });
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
