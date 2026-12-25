// The last 100 fees each market charged (Orderly's public funding_rate_history), for the percentile in a coin's sheet
// (borst 2026-12-24). Read by the browser itself, for the rows on screen, a few at a time: Orderly allows 10 requests a second
// per address and the page's own price feed needs its share. Kept in memory for half an hour (a market charges every 1 to 8
// hours), so going back to the board asks for nothing. A failed read is null ("unread") and is asked again next time.
import { useEffect, useState } from "react";
import { feeHistory } from "@/lib/crowdBoard.mjs";

export type FeeHistory = NonNullable<ReturnType<typeof feeHistory>>;

const KEEP_MS = 30 * 60_000;
const AT_ONCE = 2;
const GAP_MS = 250;
const TIMEOUT_MS = 8_000;
const kept = new Map<string, { at: number; history: FeeHistory | null }>();

const fresh = (s: string) => { const k = kept.get(s); return k && k.history && Date.now() - k.at < KEEP_MS ? k.history : undefined; };

async function read(symbol: string): Promise<FeeHistory | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`https://api-evm.orderly.org/v1/public/funding_rate_history?symbol=${encodeURIComponent(symbol)}&page=1&size=100`, { signal: stop.signal });
    return r.ok ? feeHistory((await r.json())?.data?.rows) : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

/** symbol → its history; a missing key = still reading, null = didn't load. `symbols` in the order they show. */
export function useFeeHistory(symbols: string[]): Record<string, FeeHistory | null> {
  const [out, setOut] = useState<Record<string, FeeHistory | null>>({});
  const list = symbols.join(",");
  useEffect(() => {
    let live = true;
    const want = list ? list.split(",") : [];
    const have: Record<string, FeeHistory | null> = {};
    for (const s of want) { const h = fresh(s); if (h) have[s] = h; }
    setOut((cur) => ({ ...cur, ...have }));
    const queue = want.filter((s) => !have[s]);
    const worker = async () => {
      while (live && queue.length) {
        const s = queue.shift() as string;
        const h = fresh(s) ?? (await read(s));
        kept.set(s, { at: Date.now(), history: h });
        if (!live) return;
        setOut((cur) => ({ ...cur, [s]: h }));
        await new Promise((r) => setTimeout(r, GAP_MS));
      }
    };
    for (let i = 0; i < AT_ONCE; i++) void worker();
    return () => { live = false; };
  }, [list]);
  return out;
}
