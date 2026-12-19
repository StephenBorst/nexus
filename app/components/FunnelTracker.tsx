// Mounts inside <OrderlyProvider> (App.tsx) and fires the funnel steps it can SEE: the first entry surface of a session, the
// wallet connecting, the Orderly trading key being enabled, and an Orderly perp order going through. (Landing clicks, spot
// fills and live-agent arming fire from their own places via trackFunnel.) Renders nothing; every send is fire-and-forget
// and de-duplicated per session in funnelClient.ts, so re-renders and reloads do not inflate anything.
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useAccount, useEventEmitter } from "@orderly.network/hooks";
import { trackFunnel } from "@/lib/funnelClient";
import { entryRouteOf, walletStepsFor } from "@/lib/funnel.mjs";

// Orderly's own event for a placed order (TrackerEventName.placeOrderSuccess in @orderly.network/types, emitted by useOrderEntry).
const PLACE_ORDER_SUCCESS = "place_order_success";

export default function FunnelTracker() {
  const { pathname } = useLocation();
  const { state } = useAccount();
  const ee = useEventEmitter();
  const acct = state as { status?: number; address?: string } | undefined;
  const status = acct?.status;
  const address = acct?.address;

  useEffect(() => {
    const route = entryRouteOf(pathname);
    if (route) trackFunnel("app_entry", { route });
  }, [pathname]);

  useEffect(() => {
    for (const step of walletStepsFor(status, address)) trackFunnel(step);
  }, [status, address]);

  useEffect(() => {
    if (!ee || typeof ee.on !== "function") return;
    const onOrder = () => trackFunnel("first_order_submitted", { surface: "perp" });
    ee.on(PLACE_ORDER_SUCCESS, onOrder);
    return () => { ee.off(PLACE_ORDER_SUCCESS, onOrder); };
  }, [ee]);

  return null;
}
