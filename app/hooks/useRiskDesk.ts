// The risk desk's one read of the account (app/lib/riskDesk.mjs): the SDK's position stream, collateral, the
// estimated funding rates and each market's funding period. All in the browser; nothing about the book leaves it.
import { useMemo } from "react";
import { usePositionStream, useCollateral, useFundingRatesStore, useSymbolsInfoStore } from "@orderly.network/hooks";
import { useTrailingStops } from "@/hooks/useTrailingStops";
import type { FuturesRow } from "@/hooks/useLivePrices";
import { liveFunding } from "@/lib/fundingLine.mjs";
import { riskDesk } from "@/lib/riskDesk.mjs";

export type RiskStop = { kind: "full" | "partial" | "several" | "none"; trailing?: true; price?: number; pastLiq?: boolean; lockedIn?: boolean; distPct?: number; loss?: number };
export type RiskPosition = {
  coin: string; symbol: string; side: "LONG" | "SHORT"; size: number; mark: number; notional: number;
  liq: number | null; liqDistPct: number | null; lossToLiq: number | null; stop: RiskStop; fundingPerDay: number | null;
  shareOfEquity: number | null; stopShareOfEquity: number | null;
};
export type RiskDesk = {
  positions: RiskPosition[]; equity: number | null; gross: number; net: number; leverage: number | null;
  atStops: number; atStopsPct: number | null; unstopped: string[]; fundingPerDay: number | null;
  flags: Array<{ level: "warn" | "watch"; text: string }>;
};

/** `live` = the 5 s public rows, where a screen prints funding (one number with Simple). Without them the SDK's rate, read once a page load. */
export function useRiskDesk(live?: Record<string, FuturesRow>): { desk: RiskDesk; loading: boolean } {
  const [{ rows }, , { isLoading }] = usePositionStream();
  const { totalCollateral } = useCollateral();
  const rates = useFundingRatesStore();
  const symbols = useSymbolsInfoStore();
  const orders = useTrailingStops();
  const desk = useMemo(() => {
    const funding: Record<string, number> = {};
    const periods: Record<string, number> = {};
    for (const r of (rows ?? []) as Array<{ symbol: string }>) {
      const f = liveFunding(live?.[r.symbol] ?? rates?.[r.symbol], symbols?.[r.symbol], Date.now());
      if (f) { funding[r.symbol] = f.rate; periods[r.symbol] = f.periodH; }
    }
    return riskDesk(rows as object[], { equity: Number(totalCollateral) || null, funding, periods, orders }) as unknown as RiskDesk;
  }, [rows, totalCollateral, live, rates, symbols, orders]);
  return { desk, loading: isLoading };
}
