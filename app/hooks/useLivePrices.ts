/**
 * useLivePrices
 *
 * Polls Orderly's public futures endpoint every 5 seconds and returns
 * a map of symbol → markPrice for the requested symbols.
 *
 * The poll runs only while a screen is reading it AND the tab shows (2027-01-02): each reply is ~59 KB, and the loop used
 * to run for the life of the page, on every route and in a hidden tab (~40 MB an hour).
 *
 * Usage:
 *   const prices = useLivePrices(["PERP_BTC_USDC", "PERP_ETH_USDC", "SOL"]);
 *   prices["PERP_BTC_USDC"] // → 67500.5 | null
 *   prices["SOL"]           // → 66.82 | null (normalizes bare tickers to PERP_‹SYMBOL›_USDC)
 */

import { useState, useEffect, useRef } from "react";
import { pollWhileVisible } from "../lib/visiblePoll.mjs";

const ORDERLY_FUTURES_URL = "https://api-evm.orderly.org/v1/public/futures";
// The same reply through our own Cloudflare proxy (the tape's old source): tried only when Orderly's own answer fails.
const PROXY_FUTURES_URL = "https://orderly-proxy.stephenpatrick24.workers.dev";
const POLL_INTERVAL = 5000; // 5 seconds
const READ_TIMEOUT_MS = 8000; // a hung read is dropped: every later tick shares the read in flight, so it would stop the prices

export type PriceMap = Record<string, number | null>;

// One price for every Lab surface (borst 2026-12-04): the tape, the market table and the coin panel all read this
// module's rows, so a coin never shows two prices at once. Mark price, as the Thesis Engine already used.
export type FuturesRow = {
  symbol: string;
  mark_price: number;
  index_price?: number | string;
  "24h_open"?: number | string;
  "24h_close"?: number | string;
  "24h_amount"?: number | string;
  "24h_volume"?: number | string;
  last_funding_rate?: number | string | null;
  est_funding_rate?: number | string | null;
  next_funding_time?: number | null;
  open_interest?: number | string | null;
};

type FuturesResponse = {
  data: {
    rows: FuturesRow[];
  };
};

/**
 * Resolve price from Orderly map for a requested symbol.
 * Checks exact match, uppercase match, and PERP_‹SYMBOL›_USDC fallback.
 */
export function lookupPrice(rawSymbol: string, map: PriceMap): number | null {
  if (!rawSymbol) return null;
  if (map[rawSymbol] !== undefined && map[rawSymbol] !== null) {
    return map[rawSymbol];
  }
  const upper = rawSymbol.trim().toUpperCase();
  if (map[upper] !== undefined && map[upper] !== null) {
    return map[upper];
  }
  const perpSymbol = `PERP_${upper}_USDC`;
  if (map[perpSymbol] !== undefined && map[perpSymbol] !== null) {
    return map[perpSymbol];
  }
  return null;
}

// Module-level cache so multiple components share one fetch
let cachedPrices: PriceMap = {};
let cachedRows: Record<string, FuturesRow> = {};
const rowListeners = new Set<(rows: Record<string, FuturesRow>) => void>();
let lastFetch = 0;
let fetchPromise: Promise<PriceMap> | null = null;
const listeners = new Set<(prices: PriceMap) => void>();

/** The shared read. `maxAgeMs` = how old a copy may be before it is read again (0 = read now, the poll's own ticks). */
async function fetchAllPrices(maxAgeMs = POLL_INTERVAL): Promise<PriceMap> {
  const now = Date.now();
  // Return cache if fresh
  if (now - lastFetch < maxAgeMs && Object.keys(cachedPrices).length > 0) {
    return cachedPrices;
  }
  // Deduplicate concurrent fetches
  if (fetchPromise) return fetchPromise;

  const read = (url: string) => fetch(url, { signal: AbortSignal.timeout?.(READ_TIMEOUT_MS) }).then((r) => r.json()).then((data: FuturesResponse) => {
    const rows = data?.data?.rows ?? [];
    if (!rows.length) throw new Error("no rows");
    return rows;
  });
  fetchPromise = read(ORDERLY_FUTURES_URL)
    .catch(() => read(PROXY_FUTURES_URL))
    .then((rows) => {
      const map: PriceMap = {};
      const byRow: Record<string, FuturesRow> = {};
      rows.forEach((row) => {
        map[row.symbol] = row.mark_price ?? null;
        byRow[row.symbol] = row;
      });
      cachedPrices = map;
      cachedRows = byRow;
      lastFetch = Date.now();
      // Notify all listeners
      listeners.forEach((fn) => fn(map));
      rowListeners.forEach((fn) => fn(byRow));
      return map;
    })
    .catch(() => cachedPrices)
    .finally(() => {
      fetchPromise = null;
    });

  return fetchPromise;
}

// One poll for the page: started by the first reader, stopped by the last one to leave, paused in a hidden tab.
let stopPoll: (() => void) | null = null;
function subscribe<T>(readers: Set<T>, fn: T): () => void {
  readers.add(fn);
  stopPoll ??= pollWhileVisible(() => { void fetchAllPrices(0); }, POLL_INTERVAL);
  return () => {
    readers.delete(fn);
    if (listeners.size || rowListeners.size) return;
    stopPoll?.();
    stopPoll = null;
  };
}
export const subscribePrices = (fn: (prices: PriceMap) => void) => subscribe(listeners, fn);
export const subscribeRows = (fn: (rows: Record<string, FuturesRow>) => void) => subscribe(rowListeners, fn);

/**
 * The same rows, read ONCE, for a page that needs them on load or on its own slow timer. useLiveRows there would start the
 * 5 s poll (~59 KB a tick) for a number that is read once a minute or once a visit. Costs nothing while another screen polls.
 * Rejects when nothing that fresh could be read, so a caller keeps what it has instead of drawing an empty board.
 */
export async function readLiveRows(maxAgeMs = POLL_INTERVAL): Promise<Record<string, FuturesRow>> {
  const askedAt = Date.now();
  await fetchAllPrices(maxAgeMs);
  if (!lastFetch || lastFetch < askedAt - maxAgeMs) throw new Error("Orderly prices unread");
  return cachedRows;
}

export function useLivePrices(symbols: string[]): PriceMap {
  const [prices, setPrices] = useState<PriceMap>(() => {
    // Seed from cache immediately
    const seed: PriceMap = {};
    symbols.forEach((s) => {
      seed[s] = lookupPrice(s, cachedPrices);
    });
    return seed;
  });

  const symbolsRef = useRef(symbols);
  symbolsRef.current = symbols;

  // A screen with no symbols (no open calls on it) reads nothing, so it doesn't keep the poll alive.
  const any = symbols.length > 0;
  useEffect(() => {
    if (!any) return;
    const handleUpdate = (allPrices: PriceMap) => {
      const next: PriceMap = {};
      symbolsRef.current.forEach((s) => {
        next[s] = lookupPrice(s, allPrices);
      });
      setPrices(next);
    };

    const leave = subscribePrices(handleUpdate);

    // Trigger fetch immediately if cache is stale
    fetchAllPrices().then(handleUpdate);

    return leave;
  }, [any]);

  return prices;
}

/** Every market's latest row (mark price, 24h open/close/amount), shared with useLivePrices: one request every 5 s while any screen reads it. */
export function useLiveRows(): Record<string, FuturesRow> {
  const [rows, setRows] = useState<Record<string, FuturesRow>>(() => cachedRows);
  useEffect(() => {
    const leave = subscribeRows(setRows);
    fetchAllPrices().then(() => setRows(cachedRows));
    return leave;
  }, []);
  return rows;
}

export { liveMark, liveChange24h } from "../lib/livePrice.mjs";

// Utility: calculate unrealized P&L given mark price
export function calcUnrealizedPnl(
  direction: "LONG" | "SHORT",
  entryPrice: number,
  markPrice: number,
  positionSize: number
): { pnl: number; pct: number } {
  if (!entryPrice || !markPrice) return { pnl: 0, pct: 0 };
  const priceDelta = direction === "LONG"
    ? markPrice - entryPrice
    : entryPrice - markPrice;
  // No size (public calls carry none): no dollars, but the % move is still real. It used to return
  // 0% too, so a card read "+$0.00 (+0.00%)" while the mark moved.
  const pnl = positionSize ? priceDelta * (positionSize / entryPrice) : 0;
  const pct = (priceDelta / entryPrice) * 100;
  return { pnl, pct };
}

// Utility: distance from mark price to a level, as %
export function distancePct(markPrice: number, level: number): number {
  if (!markPrice || !level) return 0;
  return Math.abs((level - markPrice) / markPrice) * 100;
}
