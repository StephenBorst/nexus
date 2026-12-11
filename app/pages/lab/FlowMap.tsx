// THE FLOW MAP (borst 2026-12-11): every market on the Lab's table by its 4h price change (across) vs its 4h open-interest
// change (up), from GET /intel/flow (rules app/lib/flowMap.mjs). A dumb renderer: the server places each point on
// [-1, 1] and finishes every string; this file maps those units to pixels and nothing else (no sorting, no rounding, no
// toFixed; test-pinned by flowMap.test.mjs). A DESCRIPTION, never a signal: the note is printed every time.
// Layers: the regime as a backdrop (vol shades the plot, macro ACTIVE dashes its edge), each coin's fading trail, a
// funding ring (amber only past the stated line, dashed when shorts pay), a diamond where a read holds an open paper
// trade. A tap on a dot or a coin name opens its drawer (openMarket). Coins that can't be drawn are LISTED with why,
// never plotted at zero. Colour: white at an opacity for every structural mark (true neutral), amber for its one job.
import { useEffect, useRef, useState } from "react";
import { C, MONO, UI, SIGNAL } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { FLOW_URL, FLOW_COPY, flowOk } from "@/lib/feedSources.mjs";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { pressKey } from "@/utils/a11y";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { wireCard, wireLabel, wireAction, WIRE_TYPE } from "./TheWire";

type U = { x: number; y: number };
type Ring = { state: "past" | "in"; sign: number; text: string };
type Point = { coin: string; quadrant: string | null; where: string; pos: U; trail: U[]; offScale: boolean; line: string; label: string; funding: Ring | null; paper: number | null; paperLine: string | null };
type Quad = { id: string; label: string; line: string; corner: "tl" | "tr" | "bl" | "br" };
type Group = { id: string; label: string; line: string; coins: string[] };
type Flow = {
  v: number; builtAt: number; note: string; sub: string;
  axes: { x: string; y: string; xCap: string; yCap: string };
  quadrants: Quad[]; points: Point[]; groups: Group[];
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
  const [focus, setFocus] = useState<Point | null>(null);

  return (
    <section aria-label="Flow map" style={{ ...wireCard, marginTop: 14 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <span style={wireLabel}>Flow map{flow ? ` · ${flow.plotted} of ${flow.total} markets` : ""}</span>
        <FeedAgeLine entry={feed.entry} everyMs={REFRESH_MS} unreadText="Couldn’t read the flow map right now. It retries on its own." />
      </div>
      <div style={{ marginTop: 6, fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.bright, fontWeight: 600 }}>{flow?.note ?? "A description, not a signal."}</div>
      {flow && <div style={{ marginTop: 2, fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5 }}>{flow.sub}</div>}
      {flow && <div style={{ marginTop: 6, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.muted, lineHeight: 1.5 }}>Backdrop: {flow.regime.line}{flow.regime.stale ? " · stale" : ""} · {flow.regime.note}</div>}
      {!flow && !failed && <div style={{ padding: "10px 0 4px", fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.muted }}>Reading every market…</div>}

      <div ref={boxRef} style={{ marginTop: 10, width: "100%" }}>
        {flow && width > 0 && <Plot flow={flow} width={width} onFocus={setFocus} />}
      </div>

      {flow && (
        <>
          <div aria-live="polite" style={{ minHeight: 18, marginTop: 6, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5 }}>
            {focus ? [focus.line, focus.funding?.text, focus.paperLine].filter(Boolean).join(" · ") : "Tap a dot or a name to open its panel."}
          </div>
          <div style={{ marginTop: 8, display: "grid", gap: 2 }}>
            {flow.legend.map((l) => <div key={l} style={{ fontFamily: MONO, fontSize: WIRE_TYPE.label + 1, color: C.text.muted, lineHeight: 1.5 }}>{l}</div>)}
          </div>
          <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
            {flow.groups.map((g) => (
              <div key={g.id}>
                <div style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                  <span style={wireLabel}>{g.label}</span>
                  <span style={{ fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.muted }}>{g.line}</span>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", columnGap: 14 }}>
                  {g.coins.length === 0
                    ? <span style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.faint, lineHeight: "32px" }}>none now</span>
                    : g.coins.map((c) => (
                      <button key={c} type="button" onClick={() => openMarket(c)} aria-label={`Open ${c}`}
                        style={{ ...wireAction, margin: "-6px 0", minHeight: 40, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.body, fontWeight: 600, color: C.text.bright }}>{c}</button>
                    ))}
                </div>
              </div>
            ))}
          </div>
          {(flow.unreadCoins.length > 0 || flow.notRecorded.line || flow.unread.length > 0) && (
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.border}`, display: "grid", gap: 4 }}>
              <span style={wireLabel}>Not drawn or partly read</span>
              {flow.unreadCoins.map((u) => (
                <div key={`${u.what}-${u.coin}`} style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5 }}>{u.coin} · {u.what}: {u.why}</div>
              ))}
              {flow.notRecorded.line && <div style={{ fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.muted, lineHeight: 1.5 }}>{flow.notRecorded.line}</div>}
              {flow.unread.length > 0 && <div style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5 }}>Unread: {flow.unread.join(", ")}</div>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Plot({ flow, width, onFocus }: { flow: Flow; width: number; onFocus: (p: Point | null) => void }) {
  const H = Math.round(Math.min(460, Math.max(280, width * 0.78)));
  const pad = { l: 12, r: 12, t: 22, b: 22 };
  const pw = width - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  const cx = pad.l + pw / 2;
  const cy = pad.t + ph / 2;
  const X = (u: number) => cx + u * (pw / 2 - 10);
  const Y = (u: number) => cy - u * (ph / 2 - 10);
  const shade = flow.regime.vol ? VOL_SHADE[flow.regime.vol] ?? 0 : 0;
  const corner = (q: Quad) => {
    const right = q.corner.endsWith("r");
    const top = q.corner.startsWith("t");
    return { x: right ? pad.l + pw - 6 : pad.l + 6, y: top ? pad.t + 14 : pad.t + ph - 8, anchor: right ? "end" : "start" } as const;
  };
  const font = { fontFamily: MONO, fontSize: 10 } as const;
  // the quadrant names and the price ticks are printed too: a coin's name keeps clear of them
  const fixed: Rect[] = [
    ...flow.quadrants.map((q) => { const c = corner(q); const w = q.label.length * (CH_W + 0.8); return [c.anchor === "end" ? c.x - w : c.x, c.y - LH + 2, c.anchor === "end" ? c.x : c.x + w, c.y + 2] as Rect; }),
    [pad.l + 6, cy - 5 - LH + 2, pad.l + 6 + 12 * CH_W, cy - 3], [pad.l + pw - 6 - 12 * CH_W, cy - 5 - LH + 2, pad.l + pw - 6, cy - 3],
  ];
  const labels = placeLabels(flow.points.map((p) => ({ coin: p.coin, x: X(p.pos.x), y: Y(p.pos.y) })), { x0: pad.l, x1: pad.l + pw, y0: pad.t, y1: pad.t + ph }, fixed);

  return (
    <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="group" aria-label={`${flow.axes.x} across, ${flow.axes.y} up. ${flow.note}`} style={{ display: "block", overflow: "visible" }}>
      {/* the regime backdrop: vol shades the plot; a macro window dashes its edge */}
      <rect x={pad.l} y={pad.t} width={pw} height={ph} rx={6} fill={W(shade)} stroke={W(flow.regime.macro === "ACTIVE" ? 0.35 : 0.08)} strokeDasharray={flow.regime.macro === "ACTIVE" ? "4 4" : undefined} />
      <line x1={pad.l} x2={pad.l + pw} y1={cy} y2={cy} stroke={W(0.18)} />
      <line x1={cx} x2={cx} y1={pad.t} y2={pad.t + ph} stroke={W(0.18)} />
      {/* scale: each axis is ± its cap; a point past it sits on the edge, hollow */}
      {/* price ticks at the ends of its own axis; open-interest ticks above and below the plot: every tick names its axis */}
      <text x={pad.l + 6} y={cy - 5} fill={W(0.4)} style={font}>−{flow.axes.xCap} price</text>
      <text x={pad.l + pw - 6} y={cy - 5} fill={W(0.4)} textAnchor="end" style={font}>+{flow.axes.xCap} price</text>
      <text x={cx} y={pad.t - 8} fill={W(0.4)} textAnchor="middle" style={font}>+{flow.axes.yCap} open interest</text>
      <text x={cx} y={H - 6} fill={W(0.4)} textAnchor="middle" style={font}>−{flow.axes.yCap} open interest</text>
      {flow.quadrants.map((q) => { const c = corner(q); return <text key={q.id} x={c.x} y={c.y} textAnchor={c.anchor} fill={W(0.5)} style={{ ...font, letterSpacing: "0.08em", textTransform: "uppercase" }}>{q.label}</text>; })}

      {flow.points.map((p) => {
        const px = X(p.pos.x);
        const py = Y(p.pos.y);
        const path = [...p.trail, p.pos];
        const lab = labels.get(p.coin);
        return (
          <g key={p.coin}>
            {path.length > 1 && <polyline points={path.map((t) => `${X(t.x)},${Y(t.y)}`).join(" ")} fill="none" stroke={W(0.22)} strokeWidth={1} />}
            {p.trail.map((t, i) => <circle key={i} cx={X(t.x)} cy={Y(t.y)} r={1.6} fill={W(0.12 + (0.2 * (i + 1)) / (p.trail.length + 1))} />)}
            {p.funding && <circle cx={px} cy={py} r={7} fill="none" stroke={p.funding.state === "past" ? SIGNAL.watch : W(0.35)} strokeWidth={1.2} strokeDasharray={p.funding.sign < 0 ? "2 2" : undefined} />}
            {p.paper ? <rect x={px - 7} y={py - 7} width={14} height={14} transform={`rotate(45 ${px} ${py})`} fill="none" stroke={W(0.85)} strokeWidth={1} /> : null}
            <circle cx={px} cy={py} r={3.4} fill={p.offScale ? "none" : W(0.92)} stroke={W(0.92)} strokeWidth={p.offScale ? 1.2 : 0} />
            {lab && <text x={lab.x} y={lab.y} textAnchor={lab.anchor} fill={W(0.78)} style={font}>{p.coin}</text>}
            <circle cx={px} cy={py} r={16} fill="transparent" role="button" tabIndex={0} aria-label={`${p.label}. ${p.line}.${p.funding ? ` ${p.funding.text}.` : ""}${p.paperLine ? ` ${p.paperLine}.` : ""} Opens its panel.`}
              style={{ cursor: "pointer", outline: "none" }}
              onClick={() => openMarket(p.coin)} onKeyDown={pressKey(() => openMarket(p.coin)) as unknown as React.KeyboardEventHandler<SVGCircleElement>}
              onMouseEnter={() => onFocus(p)} onMouseLeave={() => onFocus(null)} onFocus={() => onFocus(p)} onBlur={() => onFocus(null)}>
              <title>{p.label}</title>
            </circle>
          </g>
        );
      })}
    </svg>
  );
}

// Label placement (pixel layout only): each name tries four spots around its dot, in the server's order, and takes the
// first that overlaps no name already placed, no other dot and stays inside the plot. No free spot = no name on the
// plot (the dot stays tappable and the name is in the quadrant list under it), so names never print over each other.
type Spot = { x: number; y: number; anchor: "start" | "end" };
type Rect = [number, number, number, number];
const CH_W = 6.1; // mono 10px advance
const LH = 11;
function placeLabels(pts: Array<{ coin: string; x: number; y: number }>, box: { x0: number; x1: number; y0: number; y1: number }, fixed: Rect[] = []) {
  const out = new Map<string, Spot>();
  const taken: Rect[] = [...fixed, ...pts.map((p): Rect => [p.x - 5, p.y - 5, p.x + 5, p.y + 5])];
  const hit = (r: Rect) => taken.some((t) => r[0] < t[2] && r[2] > t[0] && r[1] < t[3] && r[3] > t[1]);
  for (const p of pts) {
    const w = p.coin.length * CH_W;
    const tries: Spot[] = [
      { x: p.x + 10, y: p.y - 7, anchor: "start" }, { x: p.x - 10, y: p.y - 7, anchor: "end" },
      { x: p.x + 10, y: p.y + 15, anchor: "start" }, { x: p.x - 10, y: p.y + 15, anchor: "end" },
    ];
    for (const s of tries) {
      const x0 = s.anchor === "start" ? s.x : s.x - w;
      const r: Rect = [x0 - 1, s.y - LH + 2, x0 + w + 1, s.y + 2];
      if (r[0] < box.x0 + 2 || r[2] > box.x1 - 2 || r[1] < box.y0 + 2 || r[3] > box.y1 - 2 || hit(r)) continue;
      taken.push(r);
      out.set(p.coin, s);
      break;
    }
  }
  return out;
}
