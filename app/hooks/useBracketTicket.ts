// The Bracket Ticket's reads (borst 2026-12-11, proposal #4 PR 2): the 4h ATR and the market's order rules from Orderly's
// public API, the mark from the Lab's one live feed, and your account from Orderly's SDK, all in the browser. Each one is
// undefined while it loads, null when it failed, and the ticket names it (bracketView.mjs). PR 3 adds WHEN each was read
// (`readAt`, the newest bar's time and Orderly's live-connection status) so a stale source turns the place button off
// (bracketExec.mjs staleSources). Read-only: this hook places nothing and signs nothing (useBracketExec.ts does).
import { useEffect, useState } from "react";
import { useAccount, useAccountInfo, useCollateral, useHoldingStream, usePositionStream, useFundingRatesStore, useRwaSymbolsInfoStore, useSymbolsInfoStore, useWsStatus } from "@orderly.network/hooks";
import { useLiveRows } from "@/hooks/useLivePrices";
import { atrUrl, rulesUrl, hourlyFromTv, rulesFromInfo, markOf, accountReads, TICKET_REFRESH_MS, TRADING_ENABLED } from "@/lib/bracketView.mjs";
import { accountTakerBps } from "@/lib/bracketNetRR.mjs";
import { bracketLiqEst } from "@/lib/bracketLiqEst.mjs";
import { staleSources } from "@/lib/bracketExec.mjs";
import { feedTicks } from "@/lib/priceFeedWatch.mjs";
import { useTrailingStops } from "@/hooks/useTrailingStops";

const RULES_REFRESH_MS = 60 * 60_000;
const CLOCK_MS = 5_000; // re-check staleness even when nothing new arrives (a feed that stopped sends nothing)

type Bar = { t: number; h: number; l: number; c: number };
export type TicketRules = { base_tick: number; quote_tick: number; base_min: number; min_notional: number; maxLeverage: number | null; base_imr: number | null; base_mmr: number | null; imr_factor: number | null };
export type LiqEst = { state: "price" | "none" | "unread"; price: number | null; missing: string[] };
export type TicketReads = {
  hourly: Bar[] | null | undefined;
  rules: TicketRules | null | undefined;
  mark: number | null;
  freeCollateral: number | null;
  equity: number | null;
  rows: object[] | null;
  /** Trailing stops resting at Orderly, for what the book has at its stops. */
  orders: object[] | null;
  funding: Record<string, number>;
  periods: Record<string, number>;
  account: { balance: boolean; positions: boolean; note: string | null; loading?: { balance: boolean; positions: boolean } };
  loading: { atr: boolean; rules: boolean; mark: boolean };
  stale: string[];
  /** The account's taker rate on this market in bps, null until it reads: the after-fees line and the liquidation estimate. */
  takerFeeBps: number | null;
  /** The liquidation estimate for a plan on THIS market, from this hook's own reads (no order book, no page state). */
  liqFor: (plan: { symbol: string; side: "LONG" | "SHORT" | null; qty: number }) => LiqEst;
};

async function getJson(url: string): Promise<unknown> {
  const r = await fetch(url, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

export function useBracketTicket(symbol: string): TicketReads {
  const [hourly, setHourly] = useState<Bar[] | null | undefined>(undefined);
  const [rules, setRules] = useState<TicketRules | null | undefined>(undefined);
  const [readAt, setReadAt] = useState<{ atr?: number; mark?: number; rules?: number }>({});
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), CLOCK_MS); return () => window.clearInterval(id); }, []);

  // The ATR: on open, then every 5 minutes while the ticket is open and the tab is visible. A failed refresh keeps the
  // bars it had only if they are from this market (a new market starts unread).
  useEffect(() => {
    let alive = true;
    setHourly(undefined);
    setReadAt({});
    const read = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      getJson(atrUrl(symbol, Date.now() / 1000))
        .then((b) => {
          if (!alive) return;
          const bars = hourlyFromTv(b) as unknown as Bar[] | null;
          // a bad reply keeps the bars it had (their read time ages, so they turn stale), never wipes them
          setHourly((h) => (bars === null && h ? h : bars));
          if (bars !== null) setReadAt((r) => ({ ...r, atr: Date.now() }));
        })
        .catch(() => { if (alive) setHourly((h) => (h === undefined ? null : h)); });
    };
    read();
    const id = window.setInterval(read, TICKET_REFRESH_MS);
    return () => { alive = false; window.clearInterval(id); };
  }, [symbol]);

  // The market's order rules: on open, then hourly (a failed refresh keeps the last good copy, which ages to stale).
  useEffect(() => {
    let alive = true;
    setRules(undefined);
    const read = () => getJson(rulesUrl(symbol))
      .then((b) => {
        if (!alive) return;
        const got = rulesFromInfo(b) as unknown as TicketRules | null;
        setRules((old) => (got === null && old ? old : got));
        if (got) setReadAt((r) => ({ ...r, rules: Date.now() }));
      })
      .catch(() => { if (alive) setRules((old) => (old === undefined ? null : old)); });
    read();
    const id = window.setInterval(read, RULES_REFRESH_MS);
    return () => { alive = false; window.clearInterval(id); };
  }, [symbol]);

  const live = useLiveRows();
  const mark = markOf(live, symbol) as unknown as number | null;
  // the live feed hands over a NEW rows object on every good read (5 s); a failed read hands over nothing
  useEffect(() => { if (mark) setReadAt((r) => ({ ...r, mark: Date.now() })); }, [live, mark]);
  const ws = String(useWsStatus());

  const { state } = useAccount();
  const { freeCollateral, totalCollateral } = useCollateral();
  const holdings = useHoldingStream();
  const [{ rows }, , { isLoading: positionsLoading }] = usePositionStream();
  const orders = useTrailingStops();
  const rates = useFundingRatesStore();
  const symbols = useSymbolsInfoStore();
  const accountInfo = useAccountInfo();
  const rwaMarkets = useRwaSymbolsInfoStore();
  const takerFeeBps = accountTakerBps({
    connected: (state as { status?: number })?.status === TRADING_ENABLED,
    loading: accountInfo.isLoading,
    info: accountInfo.data, symbol, rwaMarkets,
  }) as number | null;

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

  const equity = account.balance ? Number(totalCollateral) || null : null;
  const openRows = account.positions ? (rows as object[]) : null;
  const liqFor: TicketReads["liqFor"] = (plan) => bracketLiqEst({
    symbol, plan, mark, rules, accountInfo: accountInfo.data as object | undefined, totalCollateral: equity, rows: openRows, takerFeeBps,
  }) as LiqEst;

  return {
    hourly, rules, mark, takerFeeBps, liqFor,
    freeCollateral: account.balance ? Number(freeCollateral) : null,
    equity,
    rows: openRows,
    orders,
    funding, periods, account,
    // still being read (said "Reading …", not "couldn't read"): the first ATR / rules reply, the live feed's first rows
    loading: { atr: hourly === undefined, rules: rules === undefined, mark: Object.keys(live || {}).length === 0 },
    stale: staleSources({ readAt, lastBarT: hourly && hourly.length ? hourly[hourly.length - 1].t : null, ws, privateAt: feedTicks.privateAt(), now }) as string[],
  };
}
