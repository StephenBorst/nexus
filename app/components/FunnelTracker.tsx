import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAccount, useEventEmitter } from "@orderly.network/hooks";
import { AccountStatusEnum, TrackerEventName } from "@orderly.network/types";
import { trackFunnel } from "@/lib/funnelClient.mjs";
import { entryRouteOf } from "@/lib/funnel.mjs";

// Funnel beacons (app/lib/funnel.mjs): first view of /proof /lab /perp /token, wallet connected, Orderly trading key
// enabled, and the first perp order. Renders nothing; every beacon is fire-and-forget and can't touch a trade. The
// perp order is read off the SDK's own place_order_success event, and only the fact that it happened is used, never the
// order. The SDK fires that event from ITS order form alone: a ticket of ours that posts /v1/order through useMutation
// (Simple, the Bracket Ticket) reports its own accepted order (funnelWiring.test.mjs lists them). Spot is reported from app/lib/spotReport.ts, live-agent
// orders from the exec worker.
export default function FunnelTracker() {
  const { pathname } = useLocation();
  const { state } = useAccount();
  const ee = useEventEmitter();
  const acct = state as { address?: string; status?: number };
  // A phone linked by QR code trades with no wallet of its own (status -1): connected and enabled, as tradingOn says.
  const linked = acct.status === AccountStatusEnum.EnableTradingWithoutConnected;
  const connected = !!acct.address || linked;
  const keyEnabled = acct.status === AccountStatusEnum.EnableTrading || linked;

  useEffect(() => {
    const route = entryRouteOf(pathname);
    if (route) trackFunnel("app_entry", route);
  }, [pathname]);
  useEffect(() => { if (connected) trackFunnel("wallet_connected"); }, [connected]);
  useEffect(() => { if (keyEnabled) trackFunnel("orderly_key_enabled"); }, [keyEnabled]);
  useEffect(() => {
    const onOrder = () => { trackFunnel("first_order_submitted", "perp"); };
    ee.on(TrackerEventName.placeOrderSuccess, onOrder);
    return () => { ee.off(TrackerEventName.placeOrderSuccess, onOrder); };
  }, [ee]);
  return null;
}
