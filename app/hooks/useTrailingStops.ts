// Orderly's working trailing stops (rules: app/lib/trailStop.mjs). The SDK's position rows carry TP / SL only, so these come from its
// order stream, asked for exactly as usePositionStream asks: the two share one request. null = not read yet.
import { useOrderStream } from "@orderly.network/hooks";
import { AlgoOrderRootType, OrderStatus } from "@orderly.network/types";

export function useTrailingStops(): object[] | null {
  const [rows] = useOrderStream({ status: OrderStatus.INCOMPLETE, includes: [AlgoOrderRootType.TRAILING_STOP], size: 500 });
  return rows as object[] | null;
}
