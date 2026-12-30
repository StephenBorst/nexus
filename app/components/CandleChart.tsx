// Simple Trade's candles (borst 2026-12-23): a few SVG paths, no iframe, no chart library. Every coordinate and string comes
// from app/lib/candleChart.mjs + chartView.mjs; this file only draws them. The box's height is CSS (.nx-candles), so nothing moves
// when the bars land. What a candle says is one line over the plot, never a box on it: the live candle, or the one being read.
// Fingers and mouse: app/hooks/useChartGestures.ts. Older candles: app/hooks/useCandles.ts.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { C, MONO, SIGNAL, UI } from "@/config/theme";
import { useCandles } from "@/hooks/useCandles";
import { useChartGestures } from "@/hooks/useChartGestures";
import { useNow } from "@/hooks/useLabFeed";
import { STRIP_H, barAt, chartLayout, chartName, chartNote, readout, timeframeOf } from "@/lib/candleChart.mjs";
import { LIVE_VIEW, axisDragFactor, isBack, panBy, pinchMetrics, pinchView, resetY, scaleYBy, strip, timeLeft, wantsOlder, zoomBy, type View } from "@/lib/chartView.mjs";
import type { Line } from "@/lib/chartLines.mjs";

// your levels: ink, liquidation amber; a level still being typed is dashed finer (app/lib/chartLines.mjs)
const LINE = {
  entry: { ink: C.text.bright, dash: undefined }, order: { ink: C.text.bright, dash: "7 4" },
  liq: { ink: SIGNAL.watch, dash: "7 4" }, draft: { ink: C.text.muted, dash: "3 3" },
} as const;

/** Its own component, so a second passing redraws one word and not the candles. */
function CandleClock({ tfId, x, y }: { tfId: string; x: number; y: number }) {
  const now = useNow(1_000);
  return <text x={x} y={y} dy="0.35em" textAnchor="end" fontSize={9} fill={C.text.muted}>{timeLeft(timeframeOf(tfId), now)}</text>;
}

export function CandleChart({ symbol, market, tfId, mark, tick, lines, full = false, instead }: {
  symbol: string; market: string; tfId: string; mark: number | null; tick: number | null; lines: Line[]; full?: boolean; instead?: ReactNode;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const axisBox = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const { tf, bars, data, more, loading } = useCandles(symbol, tfId);
  // both belong to one market and candle size: another one starts live, with nothing picked
  const key = `${symbol} ${tf.id}`;
  const [held, setHeld] = useState<{ key: string; view: View }>({ key, view: LIVE_VIEW });
  const [picked, setPicked] = useState<{ key: string; t: number } | null>(null);
  const view = held.key === key ? held.view : LIVE_VIEW, pick = picked?.key === key ? picked.t : null;

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, height: e.contentRect.height - STRIP_H }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const v = useMemo(() => chartLayout({ bars, ...size, mark, tick, tf, lines, view, clock: true }), [bars, tf, size, mark, tick, lines, view]);
  const older = wantsOlder(v);
  useEffect(() => { if (older) more(); }, [older, more, view]);

  const snap = useRef<{ view: View; layout: NonNullable<typeof v>; yUnlocked: boolean; yPanActive: boolean } | null>(null);
  const move = useCallback((next: (view: View) => View) => setHeld((h) => ({ key, view: next(h.key === key ? h.view : LIVE_VIEW) })), [key]);
  const left = () => box.current?.getBoundingClientRect().left ?? 0;
  const top = () => (box.current?.getBoundingClientRect().top ?? 0) + STRIP_H;
  useChartGestures(box, {
    pan: (dx) => move((w) => panBy(w, dx, v, bars)),
    zoom: (factor, x) => move((w) => zoomBy(w, factor, x - left(), v, bars)),
    pinchStart: () => { snap.current = v ? { view, layout: v, yUnlocked: false, yPanActive: false } : null; },
    pinch: (start, cur) => {
      const s = snap.current;
      if (!s) return;
      const m = pinchMetrics(start, cur, { yUnlocked: s.yUnlocked, yPanActive: s.yPanActive, hasManualY: s.view.yScale != null });
      s.yUnlocked = m.yUnlocked;
      s.yPanActive = m.yPanActive;
      move(() => pinchView(s.view, { ...m, midX: m.midX - left(), anchorY: m.anchorY - top() }, s.layout, bars));
    },
    axisStart: () => { snap.current = v ? { view, layout: v, yUnlocked: true, yPanActive: false } : null; },
    axisDrag: (dy) => {
      const s = snap.current;
      if (!s) return;
      move(() => scaleYBy(s.view, axisDragFactor(dy), null, s.layout));
    },
    read: (x) => { const i = x == null ? null : barAt(v, x - left()); setPicked(v && i != null ? { key, t: v.bars[i].t } : null); },
    resetY: () => { snap.current = null; move((w) => resetY(w)); },
    reset: () => { snap.current = null; move(() => LIVE_VIEW); },
  }, full, axisBox);

  const note = instead || chartNote(bars, data);
  const bar = v && pick != null ? v.bars.find((b) => b.t === pick) ?? null : null;
  const coin = market.replace(/-PERP$/, "");
  const r = readout(bar ?? bars?.at(-1), tick, tf, undefined, coin), s = instead ? null : strip(r, size.width);

  return (
    <div ref={box} className="nx-candles">
      <div className="nx-ohlc" style={{ height: STRIP_H, fontFamily: MONO, fontSize: s?.size, color: C.text.bright }}>
        {s?.when && <span style={{ color: C.text.fog }}>{s.when}</span>}
        {s?.cells.map(([k, value]: [string, string]) => <span key={k}><span style={{ color: C.text.fog }}>{k}</span>{value}</span>)}
        {s && <span style={{ color: s.up == null ? C.text.fog : s.up ? C.pos : C.neg }}>{s.change}</span>}
      </div>
      <div role="img" aria-label={chartName(market, tf, mark, tick)} style={{ position: "absolute", inset: `${STRIP_H}px 0 0` }}>
        {v && (
          <svg width={v.width} height={v.height} aria-hidden="true" style={{ position: "absolute", inset: 0, display: "block" }}>
            {/* its own svg, so a candle half scrolled out or stretched vertically is cut at the plot's edge */}
            <svg width={v.plotW} height={v.plotH} overflow="hidden" style={{ display: "block", overflow: "hidden" }}>
              {v.prices.map((p) => <line key={p.y} x1={0} x2={v.plotW} y1={p.y} y2={p.y} stroke={C.border} strokeWidth={1} opacity={0.6} shapeRendering="crispEdges" />)}
              <path d={v.volUp} fill={C.pos} opacity={0.3} />
              <path d={v.volDown} fill={C.neg} opacity={0.3} />
              <path d={v.up} fill={C.pos} stroke={C.pos} strokeWidth={1} />
              <path d={v.down} fill={C.neg} stroke={C.neg} strokeWidth={1} />
              {v.lines.map((l, i) => l.y != null && <line key={i} x1={0} x2={v.plotW} y1={l.y} y2={l.y} stroke={LINE[l.kind].ink} strokeWidth={1} strokeDasharray={LINE[l.kind].dash} opacity={0.8} />)}
              {bar && <line x1={bar.x} x2={bar.x} y1={0} y2={v.plotH} stroke={C.text.muted} strokeWidth={1} strokeDasharray="2 3" />}
              {bar && <line x1={0} x2={v.plotW} y1={bar.y} y2={bar.y} stroke={C.text.muted} strokeWidth={1} strokeDasharray="2 3" />}
              {v.mark && !v.mark.off && <line x1={0} x2={v.plotW} y1={v.mark.y} y2={v.mark.y} stroke={C.text.fog} strokeWidth={1} strokeDasharray="3 4" />}
            </svg>
            <g fontFamily={MONO} fontSize={10} fill={C.text.fog}>
              {v.prices.map((p) => p.label && <text key={p.y} x={v.width - 4} y={p.y} dy="0.35em" textAnchor="end">{p.label}</text>)}
              {v.times.map((t) => <text key={t.x} x={t.x} y={v.height - 4} textAnchor="middle">{t.label}</text>)}
              {loading && v.first === 0 && <text x={4} y={12}>Reading older candles…</text>}
            </g>
            <g fontFamily={MONO} fontSize={10}>
              {v.lines.map((l, i) => (
                <g key={i} transform={`translate(0 ${l.at})`}>
                  <rect y={-7} width={l.w} height={14} rx={3} fill={C.canvas} stroke={C.border} />
                  <text x={5} dy="0.35em" fill={LINE[l.kind].ink}>{l.label}</text>
                </g>
              ))}
            </g>
            {v.mark && (
              <g fontFamily={MONO} fontSize={10}>
                <rect x={v.plotW} y={v.mark.y} width={v.width} height={16} transform="translate(0 -8)" rx={3} fill={C.accent} />
                <text x={v.width - 4} y={v.mark.y} dy="0.35em" textAnchor="end" fill={C.canvas} fontWeight={600}>{v.mark.label}</text>
                {v.mark.clockY != null && <CandleClock tfId={tf.id} x={v.width - 4} y={v.mark.clockY} />}
              </g>
            )}
            {bar && r && (
              <g fontFamily={MONO} fontSize={10} transform={`translate(${v.tagX(bar.x, r.when)} ${v.plotH})`}>
                <rect y={2} width={v.tagW(r.when)} height={15} rx={3} fill={C.canvas} stroke={C.border} />
                <text x={5} y={9.5} dy="0.35em" fill={C.text.bright}>{r.when}</text>
              </g>
            )}
          </svg>
        )}
        {note && <div role="status" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontFamily: UI, fontSize: 13, color: C.text.fog }}>{note}</div>}
      </div>
      {/* Always mounted so native listeners attach once; sized strictly to the right-hand price axis strip. */}
      <div
        ref={axisBox}
        className="nx-chart-axis"
        aria-label="Price axis (drag to scale, double-tap to auto-fit)"
        style={{ position: "absolute", top: STRIP_H, right: 0, width: v ? v.width - v.plotW : 0, height: v ? v.plotH : 0, pointerEvents: v ? "auto" : "none" }}
      />
      {v && isBack(view, bars) && (
        <button type="button" className="nx-chart-live" aria-label="Back to the live candle" onClick={() => { snap.current = null; move(() => LIVE_VIEW); }} style={{ right: v.width - v.plotW + 4, color: C.text.bright }}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 7h9M7.5 3.5L11 7l-3.5 3.5" /></svg>
        </button>
      )}
    </div>
  );
}
