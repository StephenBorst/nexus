import { useCallback } from "react";
import { useWalletConnector } from "@orderly.network/hooks";
import { WooFiSwapWidgetReact } from "woofi-swap-widget-kit/react";
import { getRuntimeConfig } from "../utils/runtime-config";
import { C } from "@/config/theme";

// WooFi quotes only once a wallet is connected; until then its rate line reads 0.0000 (its placeholder, not a price).
export const WOOFI_DISCONNECTED_LINE = "Connect a wallet to get a live WooFi quote. Until then the rate shows 0.0000: that is a placeholder, not a price.";

import "woofi-swap-widget-kit/style.css";
import "../styles/woofi-widget.css";

export default function WooFiWidget() {
  const { wallet, setChain, connectedChain, connect } = useWalletConnector();
  const brokerAddress = getRuntimeConfig("VITE_BROKER_EOA_ADDRESS") || "";

  const handleConnectWallet = useCallback(() => {
    connect();
  }, [connect]);

  const handleChainSwitch = useCallback(
    (targetChain: { chainName: string; chainId?: string; key: string }) => {
      if (targetChain.chainId) {
        setChain({ chainId: Number(targetChain.chainId) });
      }
    },
    [setChain]
  );

  return (
    <>
    {!wallet && (
      <div role="note" style={{ fontSize: 12, lineHeight: 1.45, color: C.text.fog, marginBottom: 10 }}>
        {WOOFI_DISCONNECTED_LINE}
      </div>
    )}
    <WooFiSwapWidgetReact
      evmProvider={wallet?.provider}
      currentChain={connectedChain?.id}
      onConnectWallet={handleConnectWallet}
      onChainSwitch={handleChainSwitch}
      brokerAddress={brokerAddress}
      config={{
        enableLinea: false,
        enableMerlin: false,
        enableHyperevm: false,
        enableZksync: false,
        // The price chart opens by default and fills a phone's dialog, pushing From / To below the fold
        // (cold-phone audit 2026-12-19). It stays one tap away inside the widget.
        initialLineChartVisible: false,
      }}
    />
    </>
  );
}

