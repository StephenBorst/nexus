// Simple Trade's candles (borst 2026-12-23): a few SVG paths, no iframe, no chart library. Every coordinate and string comes
// from app/lib/candleChart.mjs; this file only draws them. The box's height is CSS (.nx-candles), so nothing moves when the
// bars land. A finger moving up or down scrolls the page (touch-action: pan-y); sideways, or a tap, reads a candle.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { C, MONO, SIGNAL, UI } from "@/config/theme";
import { useFeed, useNow } from "@/hooks/useLabFeed";
import { CANDLES_EVERY_MS, barAt, barsFrom, candleUrl, candlesOk, chartLayout, chartName, chartNote, readout, timeframeOf } from "@/lib/candleChart.mjs";
import type { Line } from "@/lib/chartLines.mjs";

// your levels: ink, liquidation amber; a level still being typed is dimmer and dotted (app/lib/chartLines.mjs)
const LINE = {
  entry: { ink: C.text.bright, dash: undefined }, order: { ink: C.text.bright, dash: "7 4" },
  liq: { ink: SIGNAL.watch, dash: "7 4" }, draft: { ink: C.text.fog, dash: "1 4" },
} as const;

const PICK_MS = 4_000; // a candle read by touch lets go by itself

export function CandleChart({ symbol, market, tfId, mark, tick, lines, instead }: {
  symbol: string; market: string; tfId: string; mark: number | null; tick: number | null; lines: Line[]; instead?: ReactNode;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [pick, setPick] = useState<number | null>(null);
  const tf = timeframeOf(tfId);
  const now = useNow(60_000); // only the address needs it, and that changes once a day
  const { data } = useFeed<unknown>(candleUrl(symbol, tf, now), { everyMs: CANDLES_EVERY_MS, valid: candlesOk });
  const read = useMemo(() => (data == null ? null : barsFrom(data, tf)), [data, tf]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, height: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setPick(null); }, [symbol, tfId]);
  useEffect(() => {
    if (pick == null) return;
    const id = window.setTimeout(() => setPick(null), PICK_MS);
    return () => window.clearTimeout(id);
  }, [pick]);

  const v = useMemo(() => chartLayout({ bars: read, ...size, mark, tick, tf, lines }), [read, tf, size, mark, tick, lines]);
  const note = instead || chartNote(read, data);
  const bar = v && pick != null ? v.bars.find((b) => b.t === pick) ?? null : null;
  const r = readout(bar, tick, tf, undefined, market.replace(/-PERP$/, ""));
  const at = (e: React.PointerEvent) => {
    const i = v && box.current ? barAt(v, e.clientX - box.current.getBoundingClientRect().left) : null;
    if (v && i != null) setPick(v.bars[i].t);
  };

  return (
    <div ref={box} className="nx-candles" role="img" aria-label={chartName(market, tf, mark, tick)}
      onPointerDown={at} onPointerMove={at} onPointerLeave={(e) => { if (e.pointerType === "mouse") setPick(null); }}>
      {v && (
        <svg width={v.width} height={v.height} aria-hidden="true" style={{ position: "absolute", inset: 0, display: "block" }}>
          {v.prices.map((p) => <line key={p.y} x1={0} x2={v.plotW} y1={p.y} y2={p.y} stroke={C.border} strokeWidth={1} opacity={0.6} shapeRendering="crispEdges" />)}
          <path d={v.volume} fill={C.text.fog} opacity={0.2} />
          <path d={v.up} fill={C.pos} stroke={C.pos} strokeWidth={1} />
          <path d={v.down} fill={C.neg} stroke={C.neg} strokeWidth={1} />
          {v.lines.map((l, i) => l.y != null && <line key={i} x1={0} x2={v.plotW} y1={l.y} y2={l.y} stroke={LINE[l.kind].ink} strokeWidth={1} strokeDasharray={LINE[l.kind].dash} opacity={0.75} />)}
          {bar && <line x1={bar.x} x2={bar.x} y1={0} y2={v.plotH} stroke={C.text.muted} strokeWidth={1} strokeDasharray="2 3" />}
          {bar && <line x1={0} x2={v.plotW} y1={bar.y} y2={bar.y} stroke={C.text.muted} strokeWidth={1} strokeDasharray="2 3" />}
          {v.mark && <line x1={0} x2={v.plotW} y1={v.mark.y} y2={v.mark.y} stroke={C.text.fog} strokeWidth={1} strokeDasharray="3 4" />}
          <g fontFamily={MONO} fontSize={10} fill={C.text.fog}>
            {v.prices.map((p) => p.label && <text key={p.y} x={v.width - 4} y={p.y} dy="0.35em" textAnchor="end">{p.label}</text>)}
            {v.times.map((t) => <text key={t.x} x={t.x} y={v.height - 4} textAnchor="middle">{t.label}</text>)}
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
            </g>
          )}
        </svg>
      )}
      {note && <div role="status" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", fontFamily: UI, fontSize: 13, color: C.text.fog }}>{note}</div>}
      {r && (
        <div style={{ position: "absolute", top: 0, ...(v && bar && bar.x < v.plotW / 2 ? { right: v.width - v.plotW } : { left: 0 }), padding: "3px 8px", background: C.canvas, border: `1px solid ${C.border}`, borderRadius: 6, fontFamily: MONO, fontSize: 10, lineHeight: 1.5, color: C.text.bright, whiteSpace: "pre", pointerEvents: "none" }}>
          {r.when}{"  "}<span style={{ color: r.up == null ? C.text.fog : r.up ? C.pos : C.neg }}>{r.change}</span>{"\n"}<span style={{ color: C.text.fog }}>{r.prices}{"\n"}{r.traded}</span>
        </div>
      )}
    </div>
  );
}
