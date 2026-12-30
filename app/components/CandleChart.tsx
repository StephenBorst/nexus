// Simple Trade's candles (borst 2026-12-30): TradingView Lightweight Charts draws them and owns every finger, wheel and axis drag
// (candleEngine.ts, its own chunk). This file is the shell: the O / H / L / C line, your levels' labels, the countdown, Auto and
// back-to-live. Every number and word comes from app/lib/candleChart.mjs + chartView.mjs. The box's height is CSS (.nx-candles), so
// nothing moves when the library or the bars land. Older candles: app/hooks/useCandles.ts.
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ChartView, Engine } from "@/components/candleEngine";
import { C, MONO, SIGNAL, UI } from "@/config/theme";
import { useCandles } from "@/hooks/useCandles";
import { useNow } from "@/hooks/useLabFeed";
import { STRIP_H, chartName, chartNote, readout, timeframeOf } from "@/lib/candleChart.mjs";
import { strip, timeLeft, yMode } from "@/lib/chartView.mjs";
import type { Line } from "@/lib/chartLines.mjs";

const INK = { entry: C.text.bright, order: C.text.bright, liq: SIGNAL.watch, draft: C.text.muted } as const;

/** Its own component, so a second passing redraws one word. */
function CandleClock({ tfId }: { tfId: string }) {
  return <>{timeLeft(timeframeOf(tfId), useNow(1_000))}</>;
}

export function CandleChart({ symbol, market, tfId, mark, tick, lines, full = false, instead }: {
  symbol: string; market: string; tfId: string; mark: number | null; tick: number | null; lines: Line[]; full?: boolean; instead?: ReactNode;
}) {
  const box = useRef<HTMLDivElement | null>(null), host = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<ChartView | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const { tf, bars, data, more, loading } = useCandles(symbol, tfId);
  const key = `${symbol} ${tf.id}`;
  const older = useRef(more);
  useEffect(() => { older.current = more; }, [more]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let made: Engine | null = null, gone = false;
    import("@/components/candleEngine").then(({ createEngine }) => {
      if (gone || !host.current) return;
      made = createEngine(host.current, { view: setView, read: setPicked, older: () => older.current() });
      setEngine(made);
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; made?.destroy(); setEngine(null); };
  }, []);

  useEffect(() => { engine?.data({ key, bars: bars ?? null, tfId: tf.id, tick }); }, [engine, key, bars, tf, tick]);
  useEffect(() => { engine?.mark(mark); }, [engine, mark]);
  useEffect(() => { engine?.lines(lines); }, [engine, lines]);
  useEffect(() => { engine?.full(full); }, [engine, full]);

  const bar = picked == null ? null : bars?.find((b) => b.t === picked) ?? null;
  const note = instead || (failed ? "Couldn’t load the chart. Reload the page to try again." : !engine ? "Reading candles…" : chartNote(bars, data));
  const coin = market.replace(/-PERP$/, "");
  const r = readout(bar ?? bars?.at(-1), tick, tf, undefined, coin), s = instead ? null : strip(r, width);
  const v = note || !view?.shown ? null : view;

  return (
    <div ref={box} className="nx-candles" data-y={yMode(v?.auto ?? true).name} data-shown={v?.shown} data-reading={bar ? "" : undefined}>
      <div className="nx-ohlc" style={{ height: STRIP_H, fontFamily: MONO, fontSize: s?.size, color: C.text.bright }}>
        {s?.when && <span style={{ color: C.text.fog }}>{s.when}</span>}
        {s?.cells.map(([k, value]: [string, string]) => <span key={k}><span style={{ color: C.text.fog }}>{k}</span>{value}</span>)}
        {s && <span style={{ color: s.up == null ? C.text.fog : s.up ? C.pos : C.neg }}>{s.change}</span>}
      </div>
      <div role="group" aria-label={chartName(market, tf, mark, tick)} style={{ position: "absolute", inset: `${STRIP_H}px 0 0` }}>
        <div ref={host} className="nx-lwc" style={{ visibility: note ? "hidden" : undefined }} />
        {v?.tags.map((t, i) => (
          <span key={i} className="nx-chart-tag" style={{ top: t.at, width: t.w, fontFamily: MONO, color: INK[t.kind], background: C.canvas, borderColor: C.border }}>{t.label}</span>
        ))}
        {v?.clockY != null && <span className="nx-chart-clock" style={{ top: v.clockY, width: v.axisW, fontFamily: MONO, color: C.text.fog, background: C.canvas }}><CandleClock tfId={tf.id} /></span>}
        {v && loading && v.back && <span className="nx-chart-older" style={{ fontFamily: MONO, color: C.text.fog }}>Reading older candles…</span>}
        {note && <div role="status" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontFamily: UI, fontSize: 13, color: C.text.fog }}>{note}</div>}
        {v && (v.back || !v.auto) && (
          <div className="nx-chart-tools" style={{ right: v.axisW + 2, bottom: v.timeH }}>
            {v.back && (
              <button type="button" className="nx-chart-live" aria-label="Back to the live candle" onClick={() => engine?.reset()} style={{ color: C.text.bright }}>
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 7h9M7.5 3.5L11 7l-3.5 3.5" /></svg>
              </button>
            )}
            {!v.auto && <button type="button" className="nx-chart-auto" aria-label="Fit the price axis to the candles" onClick={() => engine?.auto()} style={{ fontFamily: UI, color: C.text.bright }}><span>Auto</span></button>}
          </div>
        )}
      </div>
    </div>
  );
}
