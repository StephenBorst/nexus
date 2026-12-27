// Shared presentational primitives for The Lab.
// Extracted from index.tsx (god-file split) — prop-driven presentational pieces.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { thinSeries, bucketBars, extent, axisLabelsClear } from "@/lib/chartThin.mjs";
import { L as C, SERIF } from "@/config/theme";

// ─── Count-up number ─────────────────────────────────────
// Animates from 0 → value once on mount (and on value change) with an ease-out
// curve. Premium micro-interaction for headline stats (P&L, win rate). Respects
// prefers-reduced-motion (snaps to the final value). `format` renders each frame.
export function CountUp({ value, format, durationMs = 620 }: {
  value: number; format: (v: number) => string; durationMs?: number;
}) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  useEffect(() => {
    const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = fromRef.current;
    // Snap (no animation) when there's nothing to animate: reduced-motion, a non-
    // finite value, or no actual change. ⚠️ The `from === value` guard matters — the
    // old code fired a pointless 0→0 rAF on a stat that mounts at 0 (e.g. the header
    // CLOSED count before position_history loads), and that no-op animation's
    // lifecycle stopped the real 0→N transition from ever rendering (value=45 arrived
    // but `display` stayed frozen at 0 — caught live on prod).
    // Snap (no animation) when animating is pointless or impossible: reduced-motion,
    // a non-finite value, no actual change, OR a hidden tab (rAF is paused in
    // background tabs, so without this a stat that loads while hidden would freeze
    // at its mount value — correctness must never depend on rAF firing).
    const hidden = typeof document !== "undefined" && document.hidden;
    if (reduce || hidden || !isFinite(value) || from === value) { fromRef.current = value; setDisplay(value); return; }
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
      if (t < 1) {
        setDisplay(from + (value - from) * eased);
        rafRef.current = requestAnimationFrame(tick);
      } else {
        fromRef.current = value;
        setDisplay(value); // guarantee the final frame lands exactly on value
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [value, durationMs]);
  return <>{format(display)}</>;
}

// ─── Section header ──────────────────────────────────────
// Mono eyebrow → sans headline, the same shape as the page titles (Lab, Proof), so every
// section on every surface reads as one system. The note sits right on desktop and wraps
// under the title when there's no room.
export function SectionHeader({ eyebrow, title, note, editorial }: { eyebrow?: string; title: string; note?: React.ReactNode; editorial?: boolean }) {
  return (
    <div style={{ marginBottom: 16, width: "100%", overflowX: "clip", overflowWrap: "anywhere" }}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: "6px 16px", flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          {eyebrow && <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: C.text.fog, marginBottom: 6 }}>{eyebrow}</div>}
          <h2 style={{
            margin: 0,
            fontFamily: editorial ? SERIF : "var(--nx-font-ui)",
            fontSize: editorial ? "clamp(26px, 3.2vw, 36px)" : "clamp(20px, 2.6vw, 26px)",
            fontWeight: editorial ? 400 : 600,
            color: C.text.bright,
            letterSpacing: "-0.02em",
            lineHeight: 1.15,
          }}>{title}</h2>
        </div>
        {note && <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: C.text.fog, paddingBottom: 3 }}>{note}</div>}
      </div>
    </div>
  );
}

// ─── Coachmark ───────────────────────────────────────────
// One-time, dismissible teaching callout — makes a flow legible without a heavy
// tour lib. Gated by a localStorage key so it shows once per browser. Terminal
// register: a #6cb6ff left rule (the teaching blue, its own job; green is reserved for profit), sans copy,
// "Got it" to dismiss. Renders nothing once dismissed or when `when` is false.
export function Coachmark({ storageKey, badge, title, children, when = true }: {
  storageKey: string; badge?: string; title: string; children: React.ReactNode; when?: boolean;
}) {
  const [show, setShow] = useState(() => {
    try { return localStorage.getItem(storageKey) !== "1"; } catch { return true; }
  });
  if (!show || !when) return null;
  const dismiss = () => {
    try { localStorage.setItem(storageKey, "1"); } catch { /* private mode */ }
    setShow(false);
  };
  return (
    <div className="nx-fade-in" style={{
      display: "flex", gap: 14, alignItems: "flex-start",
      background: C.surfaceAlt, border: `1px solid ${C.border}`, borderLeft: "2px solid #6cb6ff",
      borderRadius: 8, padding: "12px 14px", marginBottom: 12,
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 4, flexWrap: "wrap" }}>
          {badge && <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, letterSpacing: "0.16em", color: "#6cb6ff" }}>{badge}</span>}
          <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 14, color: C.text.bright, fontWeight: 600 }}>{title}</span>
        </div>
        <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 13, color: C.text.fog, lineHeight: 1.55 }}>{children}</div>
      </div>
      <button type="button" onClick={dismiss} style={{
        flexShrink: 0, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 500,
        color: C.text.fog, background: "none", border: `1px solid ${C.border}`, borderRadius: 15,
        height: 28, padding: "0 12px", cursor: "pointer", whiteSpace: "nowrap",
      }}>Got it</button>
    </div>
  );
}

// ─── Sparkline ───────────────────────────────────────────
// Tiny dependency-free trend line for inline use in dense rows (movers, market
// cards). Auto-colors by first→last direction unless `color` is given. Renders
// nothing below 2 points so callers can drop it in unconditionally.
export function Sparkline({ points, width = 64, height = 20, color, strokeWidth = 1.5 }: {
  points: number[]; width?: number; height?: number; color?: string; strokeWidth?: number;
}) {
  if (!points || points.length < 2) return null;
  const min = Math.min(...points), max = Math.max(...points);
  const range = max - min || 1;
  const up = points[points.length - 1] >= points[0];
  const stroke = color ?? (up ? "#3ecf8e" : "#f7525f");
  const n = points.length;
  const x = (i: number) => (i / (n - 1)) * (width - strokeWidth) + strokeWidth / 2;
  const y = (v: number) => height - strokeWidth / 2 - ((v - min) / range) * (height - strokeWidth);
  const d = points.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" L");
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ display: "block", flexShrink: 0 }} aria-hidden>
      <path d={`M${d}`} fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" strokeOpacity="0.9" />
    </svg>
  );
}

// ─── History skeleton ────────────────────────────────────
// Shimmer placeholder rows for the trade-history table while state resolves.
export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div style={{ marginTop: 8 }}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} style={{ display: "flex", gap: 8, padding: "10px 0", borderBottom: "1px solid #232327" }}>
          {[0.9, 0.4, 0.7, 0.7, 0.6, 0.4, 1].map((f, j) => (
            <div key={j} className="nx-skeleton" style={{ height: 12, flex: f, opacity: 1 - i * 0.16 }} />
          ))}
        </div>
      ))}
    </div>
  );
}

// ─── PnL Chart ───────────────────────────────────────────
// Cumulative-P&L equity curve. Measures its container so the line draws to the
// FULL width (a fixed-viewBox svg stretched to 100% just letterboxes a ~500px
// line in dead space). Gradient area fill + soft glow + zero baseline for depth.
export function PnlChart({ points: rawPoints }: { points: number[] }) {
  // A long record thins to <= 800 points, keeping each stretch's low and high (chartThin.mjs): 17k points froze a page.
  const points = useMemo(() => thinSeries(rawPoints) as number[], [rawPoints]);
  const [w, setW] = useState(0);
  const roRef = useRef<ResizeObserver | null>(null);
  // Callback ref: fires the moment the chart div attaches (which only happens once
  // data is present), so we measure the real container width deterministically. A
  // plain effect + observer bailed here — it ran during the no-data render while the
  // ref was still null and never re-attached, leaving the chart stuck at a default.
  const measureRef = useCallback((node: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    if (!node) return;
    const read = () => { const cw = node.getBoundingClientRect().width; if (cw > 0) setW(cw); };
    read();
    if (typeof ResizeObserver !== "undefined") {
      roRef.current = new ResizeObserver(read);
      roRef.current.observe(node);
    }
  }, []);

  if (points.length < 2) {
    return (
      <div style={{ height: 190, display: "flex", alignItems: "center", justifyContent: "center", color: "#71717a", fontFamily: "var(--nx-font-mono)", fontSize: 11 }}>
        no data yet
      </div>
    );
  }

  const cw = w || 720; // fallback width for the first paint, before the ref measures
  // Right gutter reserves room for the value-axis labels so the curve never draws
  // under them; left padding keeps the first point off the edge.
  const h = 190, padY = 22, padX = 8, gutter = 52;
  const ext = extent(points);
  const min = Math.min(0, ext.lo);
  const max = Math.max(0, ext.hi) || 1;
  const range = max - min || 1;
  const iw = Math.max(1, cw - padX - gutter);
  const x = (i: number) => padX + (i / (points.length - 1)) * iw;
  const y = (v: number) => padY + (1 - (v - min) / range) * (h - padY * 2);
  const up = points[points.length - 1] >= 0;
  // Semantic P&L color: net-up curve draws GREEN (profit), net-down RED — was
  // bone-white/drifted-red. Green is the one sanctioned chroma; this is its role.
  const stroke = up ? C.pos : C.neg;
  const line = points.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
  const linePath = "M" + line.join(" L");
  // Exact polyline length → the dash offset the curve "draws" itself in from.
  let drawLen = 0;
  for (let i = 1; i < points.length; i++) drawLen += Math.hypot(x(i) - x(i - 1), y(i) - y(i - 1));
  drawLen = Math.ceil(drawLen) + 4;
  // Close the fill to the ZERO baseline (not the chart bottom) so a losing curve
  // reads as a band below breakeven, not a giant block filling the whole panel.
  const areaPath = `${linePath} L${x(points.length - 1).toFixed(1)},${y(0).toFixed(1)} L${x(0).toFixed(1)},${y(0).toFixed(1)} Z`;
  const zeroY = y(0);
  const showZero = min < 0 && max > 0;
  const last = points[points.length - 1];
  const lastX = x(points.length - 1), lastY = y(last);
  const grid = [0.25, 0.5, 0.75].map((f) => padY + f * (h - padY * 2));
  const gid = "nx-pnl-fill";
  // Compact signed-currency formatter for the axis + final-value labels.
  const fmt = (v: number) => {
    const a = Math.abs(v);
    const s = a >= 1000 ? `${(a / 1000).toFixed(1)}k` : a >= 100 ? a.toFixed(0) : a.toFixed(2);
    return `${v >= 0 ? "+" : "-"}$${s}`;
  };
  const axisX = cw - gutter + 8;
  // Axis labels share the final label's x: hide any that would overprint it
  // (curve ending near its peak put +$6.3k over the dimmer max label), and
  // $0 yields to max/min when a small low puts it on top of the min label.
  const [showMax, showZeroLabel, showMin] = axisLabelsClear([y(max), zeroY, y(min)], lastY);

  return (
    <div ref={measureRef} style={{ width: "100%", overflow: "hidden" }}>
      <svg width={cw} height={h} viewBox={`0 0 ${cw} ${h}`} style={{ display: "block", maxWidth: "100%", overflow: "hidden" }}>
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
            <stop offset="55%" stopColor={stroke} stopOpacity="0.06" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        {grid.map((gy, i) => (
          <line key={i} x1={0} y1={gy} x2={cw - gutter} y2={gy} stroke="#181b20" strokeWidth="1" />
        ))}
        {/* Value axis: max (top), 0 baseline, min (bottom) — the numbers the curve was missing. */}
        {showMax && (
          <text x={axisX} y={y(max) + 3} fill="#52525b" fontSize="9" fontFamily="var(--nx-font-mono)" textAnchor="start">{fmt(max)}</text>
        )}
        {showZero && showZeroLabel && (
          <text x={axisX} y={zeroY + 3} fill="#52525b" fontSize="9" fontFamily="var(--nx-font-mono)" textAnchor="start">$0</text>
        )}
        {showMin && (
          <text x={axisX} y={y(min) + 3} fill="#52525b" fontSize="9" fontFamily="var(--nx-font-mono)" textAnchor="start">{fmt(min)}</text>
        )}
        {showZero && (
          <line x1={0} y1={zeroY} x2={cw - gutter} y2={zeroY} stroke="#33333a" strokeWidth="1" strokeDasharray="2 4" />
        )}
        <path className="nx-area-in" d={areaPath} fill={`url(#${gid})`} />
        {/* glow = a wider, faint underlay stroke (pure paint, NOT an svg filter —
            older wallet-webview WebKit doesn't clip filter output to the box). */}
        <path d={linePath} fill="none" stroke={stroke} strokeOpacity="0.18" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />
        <path
          className="nx-draw" d={linePath} fill="none" stroke={stroke} strokeOpacity="0.95"
          strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round"
          style={{ strokeDasharray: drawLen, ["--nx-len"]: `${drawLen}` } as React.CSSProperties}
        />
        <circle cx={lastX} cy={lastY} r="6" fill={stroke} fillOpacity="0.18" />
        <circle cx={lastX} cy={lastY} r="3.2" fill={stroke} />
        <circle cx={lastX} cy={lastY} r="3.2" fill="none" stroke="#08090b" strokeWidth="1" />
        {/* Final cumulative value, pinned to the end point (the headline number). */}
        <text x={axisX} y={lastY + 3} fill={stroke} fontSize="11" fontWeight="700" fontFamily="var(--nx-font-mono)" textAnchor="start">{fmt(last)}</text>
      </svg>
    </div>
  );
}

// ─── Per-trade P&L bars ──────────────────────────────────
// Companion to the cumulative curve: one bar per closed trade (green win / red
// loss), heights scaled to the biggest |P&L| around a centered zero line. Shows
// the DISTRIBUTION the equity line hides (a few big losses vs many small wins).
export function PnlBars({ values: rawValues, labels: rawLabels }: { values: number[]; labels?: string[] }) {
  // <= 400 bars: consecutive trades summed, each bucket labelled with its range (chartThin.mjs). Callers that print a
  // legend bucket first with the same function, so this is a no-op for them.
  const { values, labels } = useMemo(() => bucketBars(rawValues, rawLabels) as { values: number[]; labels?: string[] }, [rawValues, rawLabels]);
  const [w, setW] = useState(0);
  const roRef = useRef<ResizeObserver | null>(null);
  const measureRef = useCallback((node: HTMLDivElement | null) => {
    roRef.current?.disconnect();
    if (!node) return;
    const read = () => { const cw = node.getBoundingClientRect().width; if (cw > 0) setW(cw); };
    read();
    if (typeof ResizeObserver !== "undefined") {
      roRef.current = new ResizeObserver(read);
      roRef.current.observe(node);
    }
  }, []);

  if (values.length < 1) {
    return (
      <div style={{ height: 96, display: "flex", alignItems: "center", justifyContent: "center", color: "#71717a", fontFamily: "var(--nx-font-mono)", fontSize: 11 }}>
        no data yet
      </div>
    );
  }

  const cw = w || 720;
  const h = 96, padY = 10;
  const n = values.length;
  const ve = extent(values);
  const maxAbs = Math.max(1, Math.abs(ve.lo), Math.abs(ve.hi));
  const gap = n > 80 ? 0.5 : n > 40 ? 1 : 2;
  const bw = Math.max(1, (cw - (n - 1) * gap) / n);
  const zeroY = h / 2;
  const scale = (h / 2 - padY) / maxAbs;

  return (
    <div ref={measureRef} style={{ width: "100%", overflow: "hidden" }}>
      <svg width={cw} height={h} viewBox={`0 0 ${cw} ${h}`} style={{ display: "block", maxWidth: "100%", overflow: "hidden" }}>
        <line x1={0} y1={zeroY} x2={cw} y2={zeroY} stroke="#33333a" strokeWidth="1" strokeDasharray="2 4" />
        {values.map((v, i) => {
          const x = i * (bw + gap);
          const bh = Math.max(1, Math.abs(v) * scale);
          const yy = v >= 0 ? zeroY - bh : zeroY;
          // Semantic P&L color: profit = green (the one sanctioned chroma), loss =
          // canonical red. Was bone-white/drifted-red, which contradicted the legend.
          const col = v >= 0 ? C.pos : C.neg;
          const tip = labels?.[i] ?? `${v >= 0 ? "+" : "-"}$${Math.abs(v).toFixed(2)}`;
          const delay = Math.round((i / n) * 320); // left→right grow-in sweep
          return (
            <g key={i}>
              {/* full-column transparent hit area so the tooltip triggers anywhere in
                  the column, not just on a ~3px bar */}
              <rect x={(x - gap / 2).toFixed(1)} y={0} width={(bw + gap).toFixed(1)} height={h} fill="transparent">
                <title>{tip}</title>
              </rect>
              <rect
                x={x.toFixed(1)} y={yy.toFixed(1)} width={bw.toFixed(1)} height={bh.toFixed(1)}
                fill={col} fillOpacity="0.85" className="nx-grow"
                style={{ pointerEvents: "none", ["--nx-origin"]: v >= 0 ? "bottom" : "top", ["--nx-delay"]: `${delay}ms` } as React.CSSProperties}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ─── Empty State ─────────────────────────────────────────
// Empty is a real product STATE here, not an error — most of the Lab is earned by
// doing the work, so a new trader legitimately sees a lot of nothing. The failure
// mode is nine tabs that each go quiet in their own way, which reads as half-built.
// One voice everywhere: say what's missing, then name the ONE next action that
// changes it (`unlock`) — the pattern the Operator Profile uses. Never scold, never
// hedge, never dead-end.
const EMPTY_SHEEN: React.CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };

export function EmptyState({ message, unlock, onAction, actionLabel, framed = false, sans = false }: {
  message: string;
  /** The single next action that fills this surface. Keep it concrete and small. */
  unlock?: string;
  onAction?: () => void;
  actionLabel?: string;
  /** Opt-in Obsidian frame (default false). Callers already inside a framed panel leave it off so the sheen never stacks. */
  framed?: boolean;
  /** Read the message in the UI face instead of mono. */
  sans?: boolean;
}) {
  return (
    <div className={framed ? "nx-obsidian" : undefined} style={{ padding: framed ? "32px 20px" : "40px 0", textAlign: "center", color: C.text.fog, fontFamily: sans ? "var(--nx-font-ui)" : "var(--nx-font-mono)", fontSize: 12 }}>
      {framed && <span aria-hidden className="nx-sheen-panel" style={EMPTY_SHEEN} />}
      {message}
      {unlock && (
        <div style={{ marginTop: 10, color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 12, lineHeight: 1.55, maxWidth: 380, marginLeft: "auto", marginRight: "auto" }}>
          <span style={{ color: C.text.muted, fontFamily: "var(--nx-font-mono)", marginRight: 6 }}><LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></span>{unlock}
        </div>
      )}
      {onAction && actionLabel && (
        <button
          type="button"
          onClick={onAction}
          style={{ marginTop: 12, background: "none", border: `1px solid ${C.borderStrong}`, borderRadius: 3, color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, padding: "7px 14px", cursor: "pointer" }}
          onMouseEnter={(e) => { e.currentTarget.style.color = C.accent; e.currentTarget.style.borderColor = C.text.faint; }}
          onMouseLeave={(e) => { e.currentTarget.style.color = C.text.fog; e.currentTarget.style.borderColor = C.borderStrong; }}
        >{actionLabel}</button>
      )}
    </div>
  );
}
