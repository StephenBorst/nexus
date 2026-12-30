// Simple's candles (app/lib/candleChart.mjs + chartView.mjs): the live window re-read every 15 s, and older pages put in front of it
// when the chart scrolls near their edge.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useFeed, useNow } from "@/hooks/useLabFeed";
import { CANDLES_EVERY_MS, barsFrom, candleUrl, candlesOk, timeframeOf } from "@/lib/candleChart.mjs";
import { joinBars, loadOlder } from "@/lib/chartView.mjs";

export type Bar = { t: number; o: number; h: number; l: number; c: number; v: number | null };
const RETRY_MS = 5_000;
const getJson = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`candles ${r.status}`);
  return r.json() as Promise<unknown>;
};

export function useCandles(symbol: string, tfId: string) {
  const tf = timeframeOf(tfId), key = `${symbol} ${tf.id}`;
  const now = useNow(60_000); // only the address needs it
  const { data } = useFeed<unknown>(candleUrl(symbol, tf, now), { everyMs: CANDLES_EVERY_MS, valid: candlesOk });
  const live = useMemo(() => (data == null ? null : (barsFrom(data, tf) as Bar[] | null)), [data, tf]);
  const [page, setPage] = useState<{ key: string; bars: Bar[]; before: number | null; start: number | null }>({ key, bars: [], before: null, start: null });
  const [loading, setLoading] = useState<string | null>(null);
  const busy = useRef<string | null>(null), current = useRef(key), quietUntil = useRef(0);
  useEffect(() => { current.current = key; }, [key]);

  // everything read for this market and size so far, so a new address (or an older page) never blanks the chart
  const held = useRef<{ key: string; bars: Bar[] }>({ key, bars: [] });
  const bars = useMemo(() => {
    const kept = held.current.key === key ? held.current.bars : [];
    // a page goes in front of the candles it was read for, once: not in front of a tape that has since started over
    const older = page.key === key && kept.length && kept[0].t === page.before ? [...page.bars, ...kept] : kept;
    const next = live ? joinBars(older, live, tf.step) : older.length ? older : null;
    held.current = { key, bars: next ?? [] };
    return next;
  }, [key, live, page, tf]);

  const first = bars?.length ? bars[0].t : null;
  const done = page.key === key && page.start != null && first != null && first <= page.start;
  const more = useCallback(() => {
    if (first == null || done || busy.current === key || Date.now() < quietUntil.current) return;
    busy.current = key;
    setLoading(key);
    loadOlder(symbol, tf, first, getJson).then((r) => {
      if (current.current !== key) return;
      const bars = r.bars as Bar[];
      setPage({ key, bars, before: first, start: r.done ? bars[0]?.t ?? first : null });
    }).catch(() => { quietUntil.current = Date.now() + RETRY_MS; }).finally(() => {
      if (busy.current === key) busy.current = null;
      setLoading((k) => (k === key ? null : k));
    });
  }, [first, done, key, symbol, tf]);

  return { tf, bars, data: bars ? bars : data, more, loading: loading === key };
}
