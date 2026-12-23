// The best bid and ask for one market, listened to only while `on` (Simple's Limit box, for its Mid button). Orderly's own public
// feed, asked for by this market's name. Read at the tap: nothing re-renders on a tick. Never the SDK's order book hook, which
// writes into the page's order form.
import { useCallback, useEffect, useRef } from "react";
import { useWS } from "@orderly.network/hooks";
import type { BestPrices } from "@/lib/simpleTicket.mjs";

export function useBestPrices(symbol: string, on: boolean): () => BestPrices | null {
  const ws = useWS();
  const best = useRef<BestPrices | null>(null);
  useEffect(() => {
    if (!on) return;
    const stop = ws.subscribe(`${symbol}@bbo`, {
      onMessage: (m: { symbol?: string; bid?: number; ask?: number }) => { if (m?.symbol === symbol) best.current = { bid: Number(m.bid), ask: Number(m.ask), at: Date.now() }; },
    });
    return () => { best.current = null; stop?.(); };
  }, [ws, symbol, on]);
  return useCallback(() => best.current, []);
}
