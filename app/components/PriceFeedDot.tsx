import { useSyncExternalStore } from "react";
import { getPausedView, subscribePausedView, retryFeed } from "@/lib/priceFeedWatch.mjs";
import { PRICE_DOT_LABEL } from "@/lib/pricePill.mjs";
import { SIGNAL } from "@/config/theme";

/**
 * The quiet half of the paused-prices signal (borst 2026-12-20): after the pill's 10 s, while Orderly's PRICE socket is
 * still silent, one amber dot sits in the header beside the bell until a price message arrives. A tap reconnects now.
 * Nothing renders while prices flow. It is the price feed, never the wallet (app/lib/pricePill.mjs).
 */
export default function PriceFeedDot() {
  const view = useSyncExternalStore(subscribePausedView, getPausedView, () => null);
  if (view !== "dot") return null;
  return (
    <button
      type="button"
      className="nx-tap"
      aria-label={PRICE_DOT_LABEL}
      title={PRICE_DOT_LABEL}
      onClick={() => retryFeed()}
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 28, height: 28, padding: 0, background: "transparent", border: "none", cursor: "pointer", flexShrink: 0 }}
    >
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: SIGNAL.watch, animation: "nx-pulse 1.5s ease-in-out infinite" }} />
    </button>
  );
}
