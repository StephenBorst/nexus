// The Bracket Ticket's reads (borst 2026-12-11, proposal #4 PR 2): the 4h ATR and the market's order rules from Orderly's
// public API, the mark from the Lab's one live feed, and your account from Orderly's SDK, all in the browser. Each one is
// undefined while it loads, null when it failed, and the ticket names it (bracketView.mjs). Read-only: this hook places
// nothing and signs nothing.
import { useEffect, useState } from "react";
import { useAccount, useCollateral, useHoldingStream, usePositionStream, useFundingRatesStore, useSymbolsInfoStore } from "@orderly.network/hooks";
import { useLiveRows } from "@/hooks/useLivePrices";
import { atrUrl, rulesUrl, hourlyFromTv, rulesFromInfo, markOf, accountReads, TICKET_REFRESH_MS } from "@/lib/bracketView.mjs";

type Bar = { t: number; h: number; l: number; c: number };
export type TicketRules = { base_tick: number; quote_tick: number; base_min: number; min_notional: number; maxLeverage: number | null };
export type TicketReads = {
  hourly: Bar[] | null | undefined;
  rules: TicketRules | null | undefined;
  mark: number | null;
  freeCollateral: number | null;
  equity: number | null;
  rows: object[] | null;
  funding: Record<string, number>;
  periods: Record<string, number>;
  account: { balance: boolean; positions: boolean; note: string | null; loading?: { balance: boolean; positions: boolean } };
  loading: { atr: boolean; rules: boolean; mark: boolean };
};

async function getJson(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

export function useBracketTicket(symbol: string): TicketReads {
  const [hourly, setHourly] = useState<Bar[] | null | undefined>(undefined);
  const [rules, setRules] = useState<TicketRules | null | undefined>(undefined);

  // The ATR: on open, then every 5 minutes while the ticket is open and the tab is visible. A failed refresh keeps the
  // bars it had only if they are from this market (a new market starts unread).
  useEffect(() => {
    let alive = true;
    setHourly(undefined);
    const read = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      getJson(atrUrl(symbol, Date.now() / 1000))
        .then((b) => { if (alive) setHourly(hourlyFromTv(b) as unknown as Bar[] | null); })
        .catch(() => { if (alive) setHourly((h) => (h === undefined ? null : h)); });
    };
    read();
    const id = window.setInterval(read, TICKET_REFRESH_MS);
    return () => { alive = false; window.clearInterval(id); };
  }, [symbol]);

  // The market's order rules: once per market.
  useEffect(() => {
    let alive = true;
    setRules(undefined);
    getJson(rulesUrl(symbol))
      .then((b) => { if (alive) setRules(rulesFromInfo(b) as unknown as TicketRules | null); })
      .catch(() => { if (alive) setRules(null); });
    return () => { alive = false; };
  }, [symbol]);

  const live = useLiveRows();
  const mark = markOf(live, symbol) as unknown as number | null;

  const { state } = useAccount();
  const { freeCollateral, totalCollateral } = useCollateral();
  const holdings = useHoldingStream();
  const [{ rows }, , { isLoading: positionsLoading }] = usePositionStream();
  const rates = useFundingRatesStore();
  const symbols = useSymbolsInfoStore();

  const account = accountReads({
    status: (state as { status?: number })?.status,
    holdingsLoading: holdings.isLoading,
    holdings: holdings.data,
    positionsLoading,
    rows,
  }) as unknown as TicketReads["account"];

  const funding: Record<string, number> = {};
  const periods: Record<string, number> = {};
  for (const r of (rows ?? []) as Array<{ symbol: string }>) {
    const f = Number(rates?.[r.symbol]?.est_funding_rate);
    if (Number.isFinite(f)) funding[r.symbol] = f;
    const p = Number(symbols?.[r.symbol]?.funding_period);
    if (Number.isFinite(p) && p > 0) periods[r.symbol] = p;
  }

  return {
    hourly, rules, mark,
    freeCollateral: account.balance ? Number(freeCollateral) : null,
    equity: account.balance ? Number(totalCollateral) || null : null,
    rows: account.positions ? (rows as object[]) : null,
    funding, periods, account,
    // still being read (said "Reading …", not "couldn't read"): the first ATR / rules reply, the live feed's first rows
    loading: { atr: hourly === undefined, rules: rules === undefined, mark: Object.keys(live || {}).length === 0 },
  };
}
