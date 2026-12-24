// What the Trade tab opens first, one value for the page (app/lib/tradeDesk.mjs), remembered on this device.
import { useSyncExternalStore } from "react";
import { readTradeDesk, saveTradeDesk } from "@/lib/tradeDesk.mjs";

export type TradeDesk = "perps" | "spot";
let first: TradeDesk | null = null;
const listeners = new Set<() => void>();
export const firstDesk = (): TradeDesk => (first ??= readTradeDesk());

export function setFirstDesk(next: TradeDesk) {
  saveTradeDesk(next);
  first = next;
  for (const l of listeners) l();
}

export function useFirstDesk(): TradeDesk {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, firstDesk, firstDesk);
}
