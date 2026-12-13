// THE FLOW MAP (borst 2026-12-11): every market on the Lab's table by its 4h price change (across) vs its 4h open-interest
// change (up), from GET /intel/flow (rules app/lib/flowMap.mjs). Its own Lab tab (Runs · Flow · Shelf · Tools). A dumb
// renderer: the server places each point on [-1, 1] and finishes every string; this file maps those units to pixels and
// nothing else (no sorting, no rounding, no toFixed; test-pinned by flowMap.test.mjs). A DESCRIPTION, never a signal: the
// note is printed every time, in the one line over the plot.
// Polish pass (borst 2026-12-11, 360 px): the quadrant names sit OUTSIDE the plot box, so no dot can land on them; a
// coin's trail shows only once it is tapped (one tap selects: its trail + one line with "Open X →"; the 2×2 pills open
// the drawer straight away); the legend and the not-drawn list fold, and every reason is still there when opened. The
// regime backdrop shades the plot (vol) and dashes its edge (a macro window). Colour: white at an opacity for every
// structural mark (true neutral), amber for its one job (funding past its stated line).
import { useEffect, useRef, useState } from "react";
import { C, MONO, UI, SIGNAL } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { FLOW_URL, FLOW_COPY, flowOk } from "@/lib/feedSources.mjs";
import { openMarket, openBracket } from "@/lib/marketDrawerEvent.mjs";
import { flowBracketOffer } from "@/lib/bracketHandoff.mjs";
import { flowStorySummary, nudgeFlowLabels } from "@/lib/flowMapStory.mjs";
import { pressKey } from "@/utils/a11y";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { wireCard, wireLabel, WIRE_TYPE } from "./TheWire";

type U = { x: number; y: number };
type Ring = { state: "past" | "in"; sign: number; text: string };
type Point = { coin: string; quadrant: string | null; where: string; pos: U; trail: U[]; offScale: boolean; line: string; label: string; detail?: string; funding: Ring | null; paper: number | null; paperLine: string | null };
type Quad = { id: string; label: string; line: string; corner: "tl" | "tr" | "bl" | "br" };
type Group = { id: string; label: string; line: string; coins: string[] };
type Flow = {
  v: number; builtAt: number; note: string; sub: string; head?: string; scale?: string;
  axes: { x: string; y: string; xCap: string; yCap: string };
  quadrants: Quad[]; points: Point[]; groups: Group[];
  grid?: Group[]; flat?: Group | null; missing?: { count: number; label: string | null };
  unreadCoins: Array<{ coin: string; what: string; why: string }>;
  notRecorded: { coins: string[]; line: string | null };
  regime: { line: string; trend: string | null; vol: string | null; macro: string | null; stale: boolean; note: string };
  legend: string[]; unread: string[]; plotted: number; total: number;
};

const REFRESH_MS = 60_000;
// True neutral: white at an opacity, never a tinted grey.
const W = (a: number) => `rgba(255, 255, 255, ${a})`;
// The regime backdrop: BTC's vol state shades the plot (darker = quieter). Unread = no shade.
const VOL_SHADE: Record<string, number> = { LOW: 0.012, NORMAL: 0.028, EXTREME: 0.06 };
const foldBtn: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, minHeight: 40, padding: 0, background: "none", border: "none", cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog };
const pill: React.CSSProperties = { minHeight: 32, padding: "4px 10px", borderRadius: 999, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: 600, background: "transparent", color: C.text.bright, border: `1px solid ${C.borderStrong}` };
const small: React.CSSProperties = { fontFamily: MONO, fontSize: WIRE_TYPE.label + 1, color: C.text.muted, lineHeight: 1.5 };

// Canonical palette mapping for quadrants
const QUAD_COLORS: Record<string, string> = {
  NEW_LONGS: C.pos,
  SHORT_COVERING: C.text.bright,
  NEW_SHORTS: C.neg,
  LONG_LIQ: SIGNAL.watch,
};

function useWidth() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const set = () => setW(el.clientWidth);
    set();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function FlowMap() {
  const feed = useFeed<Flow>(FLOW_URL, { everyMs: REFRESH_MS, copyKey: FLOW_COPY, valid: flowOk });
  const flow = feed.data ?? null;
  const failed = feed.data === null;
  const [boxRef, width] = useWidth();
  const [sel, setSel] = useState<string | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const [missingOpen, setMissingOpen] = useState(false);
  const p = flow && sel ? flow.points.find((x) => x.coin === sel) ?? null : null;

  const story = flow ? flowStorySummary(flow.points) : null;
  const activeGrid = flow?.grid ? flow.grid.filter((g) => g.coins.length > 0) : [];
  const emptyGrid = flow?.grid ? flow.grid.filter((g) => g.coins.length === 0) : [];

  return (
    <section aria-label="Flow map" style={{ ...wireCard, paddingBottom: 88 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <span style={wireLabel}>Flow map{flow ? ` · ${flow.plotted} of ${flow.total} markets` : ""}</span>
        <FeedAgeLine entry={feed.entry} everyMs={REFRESH_MS} unreadText="Couldn’t read the flow map right now. It retries on its own." />
      </div>

      {story && (
        <div style={{ marginTop: 6, fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.bright, fontWeight: 600 }}>
          {story.text}
        </div>
      )}
      <div style={{ marginTop: 2, fontFamily: UI, fontSize: WIRE_TYPE.label + 1, color: C.text.muted, lineHeight: 1.4 }}>
        4h price vs. OI · {flow?.note ?? "A description, not a signal."}
      </div>

      {!flow && !failed && <div style={{ padding: "10px 0 4px", fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.muted }}>Reading every market…</div>}

      <div ref={boxRef} style={{ marginTop: 8, width: "100%" }}>
        {flow && width > 0 && <Plot flow={flow} width={width} sel={sel} onSelect={(c) => setSel(c === sel ? null : c)} />}
      </div>

      {story && story.moved > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ height: 6, width: "100%", borderRadius: 999, overflow: "hidden", display: "flex", background: C.border }} role="progressbar" aria-label="Quadrant distribution">
            {story.segments.filter((s) => s.count > 0).map((s) => (
              <div key={s.id} style={{ width: `${s.pct}%`, height: "100%", background: QUAD_COLORS[s.id] ?? C.text.bright }} title={`${s.label}: ${s.count} (${s.pct}%)`} />
            ))}
          </div>
        </div>
      )}

      {flow && (
        <>
          {/* Compact inline legend */}
          <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, fontFamily: MONO, fontSize: WIRE_TYPE.label, color: C.text.fog }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: C.text.bright, display: "inline-block" }} /> Market
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 5, height: 5, border: `1px solid ${C.text.bright}`, transform: "rotate(45deg)", display: "inline-block" }} /> Paper read
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", border: `1px solid ${SIGNAL.watch}`, display: "inline-block" }} /> Stretched funding
            </span>
          </div>

          <div aria-live="polite" style={{ marginTop: 6, minHeight: 40, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            {p ? (
              <>
                <span style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5, minWidth: 0, flex: "1 1 200px" }}>{p.detail ?? p.line}</span>
                <span style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <button type="button" onClick={() => openMarket(p.coin)} style={pill}>Open {p.coin} →</button>
                  {(() => {
                    const b = flowBracketOffer(p);
                    return b ? <button type="button" aria-label={b.aria} onClick={() => openBracket(b.coin, b.read)} style={pill}>{b.label}</button> : null;
                  })()}
                </span>
              </>
            ) : (
              <span style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.muted }}>Tap a dot to highlight its trail. Tap a name below to open it.</span>
            )}
          </div>

          {activeGrid.length > 0 && (
            <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 8 }}>
              {activeGrid.map((g) => <QuadCell key={g.id} g={g} />)}
            </div>
          )}

          {emptyGrid.length > 0 && (
            <div style={{ marginTop: 6, fontFamily: MONO, fontSize: WIRE_TYPE.label + 1, color: C.text.faint, lineHeight: 1.4 }}>
              None now: {emptyGrid.map((g) => g.label).join(" · ")}
            </div>
          )}

          {flow.flat && flow.flat.coins.length > 0 && <div style={{ marginTop: 8 }}><QuadCell g={flow.flat} /></div>}

          {flow.unread.length > 0 && (
            <div role="status" style={{ marginTop: 10, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5 }}>Unread: {flow.unread.join(", ")}</div>
          )}

          <div style={{ marginTop: 8, borderTop: `1px solid ${C.border}`, display: "flex", gap: 18, flexWrap: "wrap" }}>
            <button type="button" aria-expanded={legendOpen} onClick={() => setLegendOpen(!legendOpen)} style={foldBtn}>Legend {legendOpen ? "▴" : "▾"}</button>
            {flow.missing?.label && (
              <button type="button" aria-expanded={missingOpen} onClick={() => setMissingOpen(!missingOpen)} style={foldBtn}>{flow.missing.label} {missingOpen ? "▴" : "▾"}</button>
            )}
          </div>
          {legendOpen && (
            <div style={{ display: "grid", gap: 2, paddingBottom: 6 }}>
              {flow.legend.map((l) => <div key={l} style={small}>{l}</div>)}
              {flow.scale && <div style={small}>{flow.scale}</div>}
              <div style={small}>Backdrop: {flow.regime.line}{flow.regime.stale ? " · stale" : ""} · {flow.regime.note}</div>
            </div>
          )}
          {missingOpen && (
            <div style={{ display: "grid", gap: 4, paddingBottom: 6 }}>
              {flow.unreadCoins.map((u) => (
                <div key={`${u.what}-${u.coin}`} style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5 }}>{u.coin} · {u.what}: {u.why}</div>
              ))}
              {flow.notRecorded.line && <div style={{ fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.muted, lineHeight: 1.5 }}>{flow.notRecorded.line}</div>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// One quadrant as a cell of tappable coin pills: a pill opens that coin's drawer.
function QuadCell({ g }: { g: Group }) {
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, padding: "8px 10px", minWidth: 0 }}>
      <div style={{ ...wireLabel, whiteSpace: "normal" }}>{g.label}</div>
      <div style={{ fontFamily: UI, fontSize: WIRE_TYPE.label + 1, color: C.text.muted, lineHeight: 1.4, marginTop: 2 }}>{g.line}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
        {g.coins.length === 0
          ? <span style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.faint }}>none now</span>
          : g.coins.map((c) => <button key={c} type="button" onClick={() => openMarket(c)} aria-label={`Open ${c}`} style={pill}>{c}</button>)}
      </div>
    </div>
  );
}

function Plot({ flow, width, sel, onSelect }: { flow: Flow; width: number; sel: string | null; onSelect: (coin: string) => void }) {
  const H = Math.round(Math.min(440, Math.max(260, width * 0.74)));
  // The quadrant names live in the bands above and below the box, never inside it.
  const pad = { l: 2, r: 2, t: 20, b: 20 };
  const pw = width - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  const cx = pad.l + pw / 2;
  const cy = pad.t + ph / 2;
  const X = (u: number) => cx + u * (pw / 2 - 12);
  const Y = (u: number) => cy - u * (ph / 2 - 12);
  const shade = flow.regime.vol ? VOL_SHADE[flow.regime.vol] ?? 0 : 0;
  const font = { fontFamily: MONO, fontSize: 9.5 } as const;
  const microFont = { fontFamily: MONO, fontSize: 8, letterSpacing: "0.06em" } as const;
  const corner = (q: Quad) => {
    const right = q.corner.endsWith("r");
    const top = q.corner.startsWith("t");
    return { x: right ? pad.l + pw - 2 : pad.l + 2, y: top ? pad.t - 7 : H - 5, anchor: right ? "end" : "start" } as const;
  };
  const labels = nudgeFlowLabels(flow.points.map((pt) => ({ coin: pt.coin, x: X(pt.pos.x), y: Y(pt.pos.y) })), { x0: pad.l, x1: pad.l + pw, y0: pad.t, y1: pad.t + ph });

  const halfW = pw / 2;
  const halfH = ph / 2;

  return (
    <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="group" aria-label={`${flow.axes.x} across, ${flow.axes.y} up. ${flow.note}`} style={{ display: "block" }}>
      {/* the regime backdrop: vol shades the plot; a macro window dashes its edge */}
      <rect x={pad.l} y={pad.t} width={pw} height={ph} rx={6} fill={W(shade)} stroke={W(flow.regime.macro === "ACTIVE" ? 0.35 : 0.08)} strokeDasharray={flow.regime.macro === "ACTIVE" ? "4 4" : undefined} />

      {/* Subtle quadrant washes (0.04 - 0.05 opacity) using canonical theme tokens */}
      {/* Top-Right: New Longs (price up, OI up) -> C.pos */}
      <rect x={cx} y={pad.t} width={halfW} height={halfH} fill={C.pos} fillOpacity={0.04} />
      {/* Top-Left: New Shorts (price down, OI up) -> C.neg */}
      <rect x={pad.l} y={pad.t} width={halfW} height={halfH} fill={C.neg} fillOpacity={0.04} />
      {/* Bottom-Right: Short Covering (price up, OI down) -> C.text.bright */}
      <rect x={cx} y={cy} width={halfW} height={halfH} fill={C.text.bright} fillOpacity={0.03} />
      {/* Bottom-Left: Long Liquidation (price down, OI down) -> SIGNAL.watch */}
      <rect x={pad.l} y={cy} width={halfW} height={halfH} fill={SIGNAL.watch} fillOpacity={0.04} />

      {/* Center crosshair */}
      <line x1={pad.l} x2={pad.l + pw} y1={cy} y2={cy} stroke={W(0.16)} />
      <line x1={cx} x2={cx} y1={pad.t} y2={pad.t + ph} stroke={W(0.16)} />

      {/* Crosshair edge micro-labels */}
      <text x={cx} y={pad.t + 10} textAnchor="middle" fill={W(0.4)} style={microFont}>OI ↑</text>
      <text x={cx} y={pad.t + ph - 4} textAnchor="middle" fill={W(0.4)} style={microFont}>OI ↓</text>
      <text x={pad.l + 6} y={cy - 4} textAnchor="start" fill={W(0.4)} style={microFont}>← Price</text>
      <text x={pad.l + pw - 6} y={cy - 4} textAnchor="end" fill={W(0.4)} style={microFont}>Price →</text>

      {flow.quadrants.map((q) => { const c = corner(q); return <text key={q.id} x={c.x} y={c.y} textAnchor={c.anchor} fill={W(0.55)} style={{ ...font, letterSpacing: "0.08em", textTransform: "uppercase" }}>{q.label}</text>; })}

      {flow.points.map((p) => {
        const px = X(p.pos.x);
        const py = Y(p.pos.y);
        const on = p.coin === sel;
        const lab = labels.get(p.coin);
        const path = [...p.trail, p.pos];
        const dotColor = (p.quadrant && QUAD_COLORS[p.quadrant]) ? QUAD_COLORS[p.quadrant] : W(0.95);
        return (
          <g key={p.coin} opacity={sel && !on ? 0.35 : 1}>
            {/* Always-on faint trail path, brightened on selection */}
            {path.length > 1 && (
              <polyline
                points={path.map((t) => `${X(t.x)},${Y(t.y)}`).join(" ")}
                fill="none"
                stroke={on ? W(0.65) : W(0.18)}
                strokeWidth={on ? 1.4 : 0.9}
                strokeDasharray={on ? undefined : "2 2"}
              />
            )}
            {/* Trail history dots */}
            {p.trail.map((t, i) => (
              <circle
                key={i}
                cx={X(t.x)}
                cy={Y(t.y)}
                r={on ? 2 : 1.4}
                fill={W(on ? 0.25 + (0.4 * (i + 1)) / (p.trail.length + 1) : 0.15)}
              />
            ))}
            {p.funding && <circle cx={px} cy={py} r={5.6} fill="none" stroke={p.funding.state === "past" ? SIGNAL.watch : W(0.32)} strokeWidth={1.1} strokeDasharray={p.funding.sign < 0 ? "2 2" : undefined} />}
            {p.paper ? <rect x={px - 5} y={py - 5} width={10} height={10} transform={`rotate(45 ${px} ${py})`} fill="none" stroke={W(0.85)} strokeWidth={1} /> : null}
            <circle cx={px} cy={py} r={on ? 3.6 : 2.8} fill={p.offScale ? "none" : dotColor} stroke={dotColor} strokeWidth={p.offScale ? 1.1 : 0} />
            {lab && <text x={lab.x} y={lab.y} textAnchor={lab.anchor} fill={W(on ? 1 : 0.75)} style={font}>{p.coin}</text>}
            <circle cx={px} cy={py} r={14} fill="transparent" role="button" tabIndex={0} aria-pressed={on}
              aria-label={`${p.label}. ${p.detail ?? p.line}. ${on ? "Selected: its trail is drawn." : "Shows its trail."}`}
              style={{ cursor: "pointer", outline: "none" }}
              onClick={() => onSelect(p.coin)} onKeyDown={pressKey(() => onSelect(p.coin)) as unknown as React.KeyboardEventHandler<SVGCircleElement>}>
              <title>{p.label}</title>
            </circle>
          </g>
        );
      })}
    </svg>
  );
}
