import { lazy, ReactNode, Suspense, useMemo } from 'react';
import { WalletConnectorPrivyProvider, Network, useWalletConnectorPrivy } from '@orderly.network/wallet-connector-privy';
import { PrivySolanaContext, type PrivySolana } from '@/hooks/privySolana';
import type { NetworkId } from "@orderly.network/types";
import { QueryClient } from "@tanstack/query-core";
import { getEvmConnectors, getSolanaConfig, mwaTrace } from '../../utils/walletConfig';
import { getRuntimeConfig, getRuntimeConfigBoolean } from '@/utils/runtime-config';
import { HIDDEN_SOLANA_WALLETS_GLOBAL, SOLANA_TILE_GLOBAL, hiddenSolanaWallets, isPreviewHost, solanaTile } from '@/lib/solanaMobile.mjs';
import { SOLANA_ERROR_GLOBAL, solanaConnectError } from '@/lib/solanaConnectError.mjs';

// Read by the patched Solana wallet list in Orderly's connect modal (see solanaMobile.mjs). Set at module load, before the
// provider first renders.
if (typeof window !== 'undefined') {
  Object.assign(globalThis, {
    [HIDDEN_SOLANA_WALLETS_GLOBAL]: hiddenSolanaWallets(window.location.hostname),
    [SOLANA_TILE_GLOBAL]: (name: string) => solanaTile(name, window),
    [SOLANA_ERROR_GLOBAL]: solanaConnectError,
  });
}
const MwaPanel = typeof window !== 'undefined' && isPreviewHost(window.location.hostname) ? lazy(() => import('./MwaPanel')) : null;

// Privy warns on every load that Solana login is on but no Solana connectors were passed to
// `config.externalWallets.solana.connectors`. It's noise for us: Orderly's connector handles
// Solana wallets itself (Phantom login tested by borst 2026-10-01: works, no errors). Drop
// ONLY that one message; every other warning still prints.
const PRIVY_SOLANA_CONNECTORS_WARNING = "App configuration has Solana wallet login enabled, but no Solana wallet connectors";
if (typeof console !== "undefined" && !(console.warn as { nxFiltered?: boolean }).nxFiltered) {
  const warn = console.warn.bind(console);
  const filtered = (...args: unknown[]) => {
    if (typeof args[0] === "string" && args[0].startsWith(PRIVY_SOLANA_CONNECTORS_WARNING)) return;
    warn(...args);
  };
  (filtered as { nxFiltered?: boolean }).nxFiltered = true;
  console.warn = filtered;
}

// Hands Spot the Solana fields of Privy's connector context through our own context (app/hooks/privySolana.ts),
// so /token doesn't import this package. Same hook, same fields as the page read before.
function PrivySolanaBridge({ children }: { children: ReactNode }) {
  const ctx = useWalletConnectorPrivy() as unknown as PrivySolana | undefined;
  const walletSOL = ctx?.walletSOL;
  const allWalletsSOL = ctx?.allWalletsSOL;
  const value = useMemo<PrivySolana>(() => ({ walletSOL, allWalletsSOL }), [walletSOL, allWalletsSOL]);
  return <PrivySolanaContext.Provider value={value}>{children}</PrivySolanaContext.Provider>;
}

type LoginMethod ="email" | "passkey" | "twitter" | "google";

const getLoginMethods = (): LoginMethod[] => {
  const loginMethodsEnv = getRuntimeConfig('VITE_PRIVY_LOGIN_METHODS');
  if (!loginMethodsEnv) {
    return ['email'];
  }
  
  const validMethods: LoginMethod[] = ["email", "passkey", "twitter", "google"];
  
  return loginMethodsEnv.split(',')
    .map((method: string) => method.trim())
    .filter((method: string): method is LoginMethod => 
      validMethods.includes(method as LoginMethod)
    );
};

const PrivyConnector = ({ children, networkId }: {
  children: ReactNode;
  networkId: NetworkId;
}) => {
  const appId = getRuntimeConfig('VITE_PRIVY_APP_ID');
  if (!appId) {
    throw new Error(`VITE_PRIVY_APP_ID not set`)
  }
  const termsOfUseUrl = getRuntimeConfig('VITE_PRIVY_TERMS_OF_USE');
  const enableAbstractWallet = getRuntimeConfigBoolean('VITE_ENABLE_ABSTRACT_WALLET');
  const disableEVMWallets = getRuntimeConfigBoolean('VITE_DISABLE_EVM_WALLETS');
  const disableSolanaWallets = getRuntimeConfigBoolean('VITE_DISABLE_SOLANA_WALLETS');
  const loginMethods = getLoginMethods();

  return (
    <WalletConnectorPrivyProvider
      network={networkId === 'mainnet' ? Network.mainnet : Network.testnet}
      termsOfUse={termsOfUseUrl}
      wagmiConfig={disableEVMWallets ? undefined : {
        connectors: getEvmConnectors()
      }}
      solanaConfig={disableSolanaWallets ? undefined : getSolanaConfig(networkId)}
      privyConfig={{
        config: {
          appearance: {
            showWalletLoginFirst: false,
          },
          loginMethods: loginMethods,
        },
        appid: appId,
      }}
      abstractConfig={enableAbstractWallet ? {
        queryClient: new QueryClient(),
      } : undefined}
    >
      <PrivySolanaBridge>{children}</PrivySolanaBridge>
      {MwaPanel && <Suspense fallback={null}><MwaPanel trace={mwaTrace} /></Suspense>}
    </WalletConnectorPrivyProvider>
  );
};

export default PrivyConnector; 