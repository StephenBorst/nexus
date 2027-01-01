// THE FLOW MAP (borst 2026-12-11): every market on the Lab's table by its 4h price change (across) vs its 4h open-interest
// change (up), from GET /intel/flow (rules app/lib/flowMap.mjs). Its own Lab tab (Runs · Flow · Shelf · Tools). A dumb
// renderer: the server places each point on [-1, 1] and finishes every string; this file maps those units to pixels and
// nothing else (no sorting, no rounding, no toFixed; test-pinned by flowMap.test.mjs). A DESCRIPTION, never a signal.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { L as C, MONO, UI, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { useLiveRows } from "@/hooks/useLivePrices";
import { FLOW_URL, FLOW_COPY, flowOk } from "@/lib/feedSources.mjs";
import { openMarket, openBracket } from "@/lib/marketDrawerEvent.mjs";
import { flowBracketOffer } from "@/lib/bracketHandoff.mjs";
import { flowTradeHref } from "@/lib/tradeHandoff.mjs";
import { FLOW_WINDOW_IDS, flowWindowLabel, flowWindowUrl, flowWindowView, flowWindowNote } from "@/lib/flowWindow.mjs";
import type { FlowWindowId } from "@/lib/flowWindow.mjs";
import { flowPaperLinks } from "@/lib/flowPaperLinks.mjs";
import { REPLAY_QUERY, REPLAY_STEP_MS, REPLAY_HINT, REPLAY_REDUCED_NOTE, REPLAY_NOTES, replayUrl, replayStatus, replayFrameAt, replayFramePoints, replayIndex, replayNextAt, replayLabel, replayMissingNote, replayReducedMotion } from "@/lib/flowReplay.mjs";
import { TRAPS_LABEL, TRAPS_DIM, trapSet, trapRead, trapsNote, toggleTraps } from "@/lib/flowTraps.mjs";
import { flowStorySummary, nudgeFlowLabels } from "@/lib/flowMapStory.mjs";
import { fitAxis, fitPos, fitRange, symSqrt } from "@/lib/flowFit.mjs";
import { clipTrail } from "@/lib/flowTrail.mjs";
import { FLOW_FILTERS, flowFilterSet, flowFilterNote, flowDim, flowShareHref } from "@/lib/flowFilters.mjs";
import { readWatch } from "@/lib/watchStore";
import { WATCH_EVENT } from "@/lib/watchlist.mjs";
import { pressKey } from "@/utils/a11y";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { wireCard, wireLabel, WIRE_TYPE } from "./TheWire";
import { useIsMobile } from "./useIsMobile";
import { useRailFade } from "@/hooks/useRailFade";
import { SideWords } from "@/components/SideWords";

type U = { x: number; y: number };
type Ring = { state: "past" | "in"; sign: number; text: string };
type Point = { coin: string; quadrant: string | null; where: string; pos: U; trail: U[]; offScale: boolean; line: string; label: string; detail?: string; funding: Ring | null; paper: number | null; paperLine: string | null; okx?: string; at?: number; paperReads?: Array<{ axis?: unknown; side?: unknown }> | null };
type Quad = { id: string; label: string; line: string; axes?: string; corner: "tl" | "tr" | "bl" | "br" };

// Ambient trails (borst 2026-12-19): every coin at rest wears a faint, STATIC 3-segment trail (the same 4h change 1, 2 and 3
// hours earlier, joined to now). Plain SVG lines: no animation, no transition, no loop, so prefers-reduced-motion has nothing
// to turn off, and the cost is at most AMBIENT_TRAIL_POINTS <line>s per coin. The active (hovered or pinned) coin keeps its
// stronger trail (stroke 1.4, opacity 0.43-0.90) and never also draws these, so focus stays the loudest thing on the plot.
const AMBIENT_TRAIL_POINTS = 3;
const AMBIENT_TRAIL_W = 0.9;
const AMBIENT_TRAIL_MIN_OPACITY = 0.05;
const AMBIENT_TRAIL_MAX_OPACITY = 0.18;
// A resting coin draws a short velocity vector, never a line across the plot: each segment is clipped to this many pixels
// (flowTrail.mjs keeps its direction and anchors it at the coin). The active coin still draws its real, full trail.
const AMBIENT_TRAIL_MAX_PX = 22;
const AMBIENT_TRAIL_MAX_PX_PHONE = 16;
type Member = { coin: string; price: string; oi: string };
type Group = { id: string; label: string; line: string; axes?: string | null; coins: string[]; members?: Member[] };
type Flow = {
  v: number; builtAt: number; note: string; sub: string; head?: string; scale?: string;
  axes: { x: string; y: string; xCap: string; yCap: string };
  quadrants: Quad[]; points: Point[]; groups: Group[];
  grid?: Group[]; flat?: Group | null; missing?: { count: number; label: string | null };
  unreadCoins: Array<{ coin: string; what: string; why: string }>;
  notRecorded: { coins: string[]; line: string | null };
  regime: { line: string; trend: string | null; vol: string | null; macro: string | null; stale: boolean; note: string };
  legend: string[]; unread: string[]; plotted: number; total: number; window?: string; replay?: boolean;
};

const REFRESH_MS = 60_000;
const NO_POINTS: Point[] = [];
const NO_FRAMES: number[] = [];
// Replay controls (Part B): dark obsidian glass pills (.nx-pill-dark), compact height, theme tokens only.
// Every figure on this page: IBM Plex Mono, equal-width digits, so a number that changes never moves its neighbours.
const num: React.CSSProperties = { fontFamily: MONO, fontVariantNumeric: "tabular-nums" };
const replayBtn: React.CSSProperties = { minHeight: 32, minWidth: 52, padding: "0 11px", borderRadius: 9999, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: 600, color: C.text.bright, flexShrink: 0 };
const replayBar: React.CSSProperties = { marginTop: 8, display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, minHeight: 36 };
const replayRange: React.CSSProperties = { flex: "1 1 120px", minWidth: 0, height: 32, margin: 0, cursor: "pointer", accentColor: C.text.bright };
const replayText: React.CSSProperties = { ...num, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5 };
// True neutral: white at an opacity, never a tinted grey.
const W = (a: number) => `rgba(255, 255, 255, ${a})`;
// The regime backdrop: BTC's vol state shades the plot (darker = quieter). Unread = no shade.
const VOL_SHADE: Record<string, number> = { LOW: 0.012, NORMAL: 0.028, EXTREME: 0.06 };
const foldBtn: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, minHeight: 40, padding: 0, background: "none", border: "none", cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog };
// Long and Short: the same dark pill, the same width, neither one lit. Only the word wears its side's colour (docs/brand.md rule 5).
const sideBtn: React.CSSProperties = { minHeight: 44, padding: "6px 14px", borderRadius: 9999, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.body, fontWeight: 600, color: C.text.bright, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
const pill: React.CSSProperties = { minHeight: 30, padding: "3px 10px", borderRadius: 9999, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: 600, color: C.text.bright };
// The quiet row under Long / Short: the coin panel, the bracket ticket, the strategies holding it on paper.
const paperLink: React.CSSProperties = { display: "inline-flex", alignItems: "center", minHeight: 36, padding: "0 12px", flexShrink: 0, whiteSpace: "nowrap", borderRadius: 9999, textDecoration: "none", cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: 600, color: C.text.bright };

// Distinct quadrant tokens, all from theme.ts. New longs = green, new shorts = red (a side wears its colour);
// the two exits keep their own identity: soft amber = short covering, silver = long liquidation (no indigo).
const SILVER = C.text.fog;
const QUAD_COLOR: Record<string, { dot: string; bg: string }> = {
  NEW_LONGS: { dot: C.pos, bg: C.pos },
  NEW_SHORTS: { dot: C.neg, bg: C.neg },
  SHORT_COVERING: { dot: SIGNAL.watch, bg: SIGNAL.watch },
  LONG_LIQUIDATION: { dot: SILVER, bg: SILVER },
};
const QUAD_FALLBACK = { dot: W(0.95), bg: W(0.3) };

const SEG_COLOR: Record<string, string> = {
  NEW_LONGS: C.pos,
  SHORT_COVERING: SIGNAL.watch,
  NEW_SHORTS: C.neg,
  LONG_LIQUIDATION: SILVER,
};

// The two exits keep one colour for their whole name (borst 2026-12-29): "Long liquidation" is silver and "Short covering" amber,
// never a green LONG or a red SHORT. Every other side word keeps its side's colour (SideWords).
const EXIT_RE = /(short[ -]covering|long liquidation)/i;
function FlowWords({ text, svg = false }: { text: string; svg?: boolean }) {
  return <>{text.split(EXIT_RE).map((part, i) => {
    if (i % 2 === 0) return <SideWords key={i} text={part} svg={svg} />;
    const color = /^short/i.test(part) ? QUAD_COLOR.SHORT_COVERING.dot : QUAD_COLOR.LONG_LIQUIDATION.dot;
    return svg ? <tspan key={i} fill={color}>{part}</tspan> : <span key={i} style={{ color }}>{part}</span>;
  })}</>;
}

const small: React.CSSProperties = { ...num, fontSize: WIRE_TYPE.label + 1, color: C.text.fog, lineHeight: 1.5 };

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
  const desk = !useIsMobile(1024);
  const liveRows = useLiveRows();
  const feed = useFeed<Flow>(FLOW_URL, { everyMs: REFRESH_MS, copyKey: FLOW_COPY, valid: flowOk, chase: true });
  // Timeframes: the page opens on the 4h map from the one read above, exactly as before. The 1h and 24h reads are made only while a
  // chip asks for them (altUrl is null on 4h, so nothing else is watched on load), and a payload whose own `window` is not the one
  // asked for is never drawn under that chip (flowWindowView): the 4h map stays up and the chip says it is not available yet.
  const [want, setWant] = useState<FlowWindowId>("4h");
  const altUrl = want === "4h" ? null : flowWindowUrl(FLOW_URL, want);
  const altFeed = useFeed<Flow>(altUrl, { everyMs: REFRESH_MS, valid: flowOk, chase: true });
  const win = flowWindowView(want, feed.data, altFeed.data);
  const flow = win.flow;
  const shownWin = win.shown;
  const feedShown = shownWin === "4h" ? feed : altFeed;
  const failed = feed.data === null;
  const [boxRef, width] = useWidth();
  const filterRailRef = useRailFade<HTMLDivElement>();
  const isMobile = useIsMobile();
  const [sel, setSel] = useState<string | null>(null);
  const [hov, setHov] = useState<string | null>(null); // mouse / keyboard-focus preview; a tap or click still pins via `sel`
  const [legendOpen, setLegendOpen] = useState(false);
  const [missingOpen, setMissingOpen] = useState(false);
  const [view, setView] = useState<"chart" | "buckets">("chart");
  const [traps, setTraps] = useState(false); // the Traps filter: dims every coin not stuck against stretched funding
  // The filter chips (PR 5b): All / Watchlist / Paper reads / Stretched funding. They only dim; Traps is its own toggle beside them.
  const [filter, setFilter] = useState("all");
  const [watched, setWatched] = useState<string[]>(() => readWatch().coins);
  useEffect(() => {
    const sync = () => setWatched(readWatch().coins);
    sync();
    window.addEventListener(WATCH_EVENT, sync);
    return () => window.removeEventListener(WATCH_EVENT, sync);
  }, []);
  // Replay (Part B, borst 2026-12-20): the hourly positions behind the live map. Nothing is read until the Replay toggle asks (replayOn is false on
  // load, so the URL is null and the feed stays idle). The read is the shown window's own URL plus replay=1 (flowReplay.mjs), has no saved copy
  // (copyKey stays null, so nx_flow_last_v1 is never touched) and is drawn only when it names this window and holds recorded hours (replayStatus);
  // anything else leaves the live map up with a note. Frames, labels and the dots at a frame are the helper's: this file only draws them.
  // Filters and Traps stay keyed to the coins (watchlist, paper read, funding are about now), so they dim the same coins on any frame.
  const [replayOn, setReplayOn] = useState(false);
  const [frameAt, setFrameAt] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [reduced, setReduced] = useState<boolean>(() => replayReducedMotion());
  const repFeed = useFeed<Flow>(replayOn ? replayUrl(FLOW_URL, shownWin) : null, { everyMs: REFRESH_MS, valid: flowOk });
  const rep = useMemo(() => replayStatus({ on: replayOn, data: repFeed.data, windowId: shownWin }), [replayOn, repFeed.data, shownWin]);
  const replayActive = rep.state === "ready" && view === "chart";
  const frames: number[] = replayActive ? rep.series.frames : NO_FRAMES;
  const curAt = replayFrameAt(frames, frameAt);
  const framePoints: Point[] = replayActive && curAt !== null ? replayFramePoints(rep.series, curAt, { quadrants: rep.payload.quadrants, flatLabel: rep.payload.flat ? rep.payload.flat.label : null }) : NO_POINTS;
  const plotFlow: Flow | null = flow && replayActive ? { ...(rep.payload as Flow), points: framePoints } : flow;
  const pointsNow: Point[] = replayActive ? framePoints : flow ? flow.points : NO_POINTS;
  const frameLabel = replayActive && curAt !== null ? replayLabel(curAt, frames[frames.length - 1]) : null;
  const exitReplay = () => { setReplayOn(false); setPlaying(false); setFrameAt(null); };
  const togglePlay = () => {
    if (playing) { setPlaying(false); return; }
    if (reduced || !replayActive) return;
    if (replayNextAt(frames, curAt) === null) setFrameAt(frames[0]);
    setPlaying(true);
  };
  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const m = matchMedia(REPLAY_QUERY);
    const sync = () => setReduced(m.matches);
    sync();
    if (m.addEventListener) m.addEventListener("change", sync);
    return () => { if (m.removeEventListener) m.removeEventListener("change", sync); };
  }, []);
  useEffect(() => {
    if (!playing) return;
    if (!replayActive || reduced) { setPlaying(false); return; }
    const next = replayNextAt(frames, curAt);
    if (next === null) { setPlaying(false); return; }
    const t = setTimeout(() => setFrameAt(next), REPLAY_STEP_MS);
    return () => clearTimeout(t);
  }, [playing, replayActive, reduced, frames, curAt]);
  const trapped = traps && flow ? trapSet(flow.points) : null;
  const matched = flow ? flowFilterSet(flow.points, filter, watched) : null;
  const filterNote = flow && view === "chart" ? flowFilterNote(filter, matched ? matched.size : 0, watched.length) : null;
  const p = flow && sel ? pointsNow.find((x) => x.coin === sel) ?? null : null;
  const hp = flow && hov ? pointsNow.find((x) => x.coin === hov) ?? null : null;
  const shown = hp ?? p; // whose Traps line is read
  const liveStory = flow ? flowStorySummary(flow.points, shownWin) : null;
  const story = replayActive ? flowStorySummary(framePoints, shownWin) : liveStory;

  return (
    <section aria-label="Flow map" className="nx-obsidian" style={{ padding: wireCard.padding, borderRadius: 18 }}>
      <span aria-hidden className="nx-sheen-panel" style={{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" }} />
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <span style={wireLabel}>Flow map{flow ? ` · ${flow.plotted} of ${flow.total} markets` : ""}</span>
        <FeedAgeLine entry={feedShown.entry} everyMs={REFRESH_MS} unreadText="Couldn’t read the flow map right now. It retries on its own." />
      </div>
      {story && (
        <div style={{ marginTop: 6, fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog, lineHeight: 1.45 }}><FlowWords text={story.text} /></div>
      )}
      {flow && (
        <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 6, flexWrap: "nowrap", overflowX: "auto", scrollbarWidth: "none" }}>
          <div role="group" aria-label="How to show the markets" className="nx-seg">
            {([["chart", "Chart"], ["buckets", "Buckets"]] as const).map(([id, label]) => {
              const on = view === id;
              return (
                <button key={id} type="button" aria-pressed={on} className="nx-seg-item" onClick={() => { setView(id); setHov(null); if (id !== "chart") exitReplay(); }}
                  style={{ padding: isMobile ? "0 8px" : "0 11px", fontSize: isMobile ? 11.5 : WIRE_TYPE.small }}>
                  {label}
                </button>
              );
            })}
          </div>
          <div role="group" aria-label="Time window" className="nx-seg">
            {FLOW_WINDOW_IDS.map((id) => {
              const on = shownWin === id;
              const loading = want === id && win.state === "loading";
              const off = want === id && win.state === "unavailable";
              return (
                <button key={id} type="button" aria-pressed={on} aria-busy={loading || undefined} title={off ? `${flowWindowLabel(id)} isn’t available yet` : undefined} className="nx-seg-item" onClick={() => { setWant(id); setHov(null); exitReplay(); }}
                  style={{ padding: isMobile ? "0 7px" : "0 10px", minWidth: isMobile ? 30 : 36, fontSize: isMobile ? 11.5 : WIRE_TYPE.small, cursor: loading ? "progress" : "pointer", opacity: loading || off ? 0.6 : 1 }}>
                  {loading ? `${flowWindowLabel(id)}…` : flowWindowLabel(id)}
                </button>
              );
            })}
          </div>
          {view === "chart" && <button type="button" aria-pressed={replayOn} aria-busy={replayOn && rep.state === "loading" ? true : undefined} className="nx-pill-dark" onClick={() => { if (replayOn) exitReplay(); else setReplayOn(true); }} style={{ ...replayBtn, marginLeft: "auto", fontSize: isMobile ? 11.5 : WIRE_TYPE.small, ...(replayOn ? { borderColor: W(0.34) } : {}) }}>Replay</button>}
        </div>
      )}
      {flow && win.state === "unavailable" && <div role="status" style={{ marginTop: 6, fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog, lineHeight: 1.45 }}>{flowWindowNote(want)}</div>}
      {replayOn && view === "chart" && (
        <div role="group" aria-label="Replay" style={replayBar}>
          {rep.state !== "ready" ? (
            <>
              <span role="status" style={{ ...replayText, flex: "1 1 200px" }}>{rep.note ?? REPLAY_NOTES.loading}</span>
              <button type="button" aria-label="Back to the live map" className="nx-pill-dark" onClick={exitReplay} style={replayBtn}>Live</button>
            </>
          ) : (
            <>
              <button type="button" aria-label={playing ? "Pause replay" : "Play replay"} aria-pressed={playing} disabled={reduced} title={reduced ? REPLAY_REDUCED_NOTE : undefined} className="nx-pill-dark" onClick={togglePlay} style={{ ...replayBtn, opacity: reduced ? 0.45 : 1, cursor: reduced ? "not-allowed" : "pointer" }}>{playing ? "Pause" : "Play"}</button>
              <input type="range" aria-label="Replay hour" min={0} max={frames.length - 1} step={1} value={replayIndex(frames, curAt)} aria-valuetext={frameLabel ? frameLabel.text : undefined}
                onChange={(e) => { setPlaying(false); setFrameAt(frames[Number(e.target.value)]); }} style={replayRange} />
              <span style={{ ...replayText, minWidth: 108, textAlign: "right" }}>{frameLabel ? frameLabel.text : ""}</span>
              <button type="button" aria-label="Back to the live map" className="nx-pill-dark" onClick={exitReplay} style={replayBtn}>Live</button>
            </>
          )}
        </div>
      )}
      {replayActive && <div role="status" style={{ marginTop: 6, fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.45 }}>{replayMissingNote(sel, framePoints) ?? (reduced ? REPLAY_REDUCED_NOTE : REPLAY_HINT)}</div>}
      {flow && view === "chart" && (
        <div ref={filterRailRef} role="group" aria-label="Filter the markets" className="nx-chip-rail" style={{ marginTop: 6 }}>
          {FLOW_FILTERS.map(({ id, label }) => {
            const on = filter === id;
            return (
              <button key={id} type="button" aria-pressed={on} className={on ? "nx-pill-silver" : "nx-pill-dark"} onClick={() => { setFilter(id); setHov(null); }}
                style={{ flexShrink: 0, whiteSpace: "nowrap", minHeight: 30, padding: "0 11px", borderRadius: 9999, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: on ? 600 : 500,
                  color: on ? C.text.bright : C.text.fog }}>
                {label}
              </button>
            );
          })}
          <button type="button" aria-pressed={traps} onClick={() => { const t = toggleTraps(traps, sel, flow.points); setTraps(t.on); setSel(t.sel); setHov(null); }}
            style={{ flexShrink: 0, marginLeft: isMobile ? 0 : "auto", minHeight: 30, padding: "0 11px", borderRadius: 9999, cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: 600, whiteSpace: "nowrap",
              background: traps ? SIGNAL.watch : "transparent", color: traps ? C.canvas : C.text.fog, border: `1px solid ${traps ? SIGNAL.watch : C.borderStrong}` }}>
            {TRAPS_LABEL}
          </button>
          {isMobile && <span aria-hidden="true" className="nx-fade-end" />}
        </div>
      )}
      {filterNote && (
        <div role="status" style={{ marginTop: 6, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 12px", fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog, lineHeight: 1.45 }}>
          <span><FlowWords text={filterNote} /></span>
          <button type="button" className="nx-pill-dark" onClick={() => setFilter("all")} style={pill}>Show all markets</button>
        </div>
      )}
      {!flow && !failed && <div style={{ padding: "10px 0 4px", fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}>Reading every market…</div>}

      <div ref={boxRef} style={{ marginTop: 8, width: "100%" }}>
        {flow && width > 0 && view === "chart" && <Plot flow={plotFlow ?? flow} width={width} phone={isMobile} fit={desk && !replayActive} trapped={trapped} matched={matched} sel={sel} hov={hov} onSelect={(c) => setSel(c === sel ? null : c)} onHover={(c) => setHov(c)} onHoverEnd={(c) => setHov((h) => (h === c ? null : h))} />}
        {flow && view === "buckets" && <Buckets groups={flow.groups} win={shownWin} />}
      </div>

      {p && view === "chart" && <TapSheet p={p} listed={Object.keys(liveRows || {})} filter={filter} traps={traps} onClose={() => { setSel(null); setHov(null); }} />}

      {story && (story.moved ?? 0) > 0 && (
        <div style={{ marginTop: 8 }}>
          <div style={{ height: 6, width: "100%", borderRadius: 999, overflow: "hidden", display: "flex", background: C.border }} role="progressbar" aria-label="Quadrant distribution">
            {story.segments.filter((s) => s.count > 0).map((s) => (
              <div key={s.id} style={{ width: `${s.pct}%`, height: "100%", background: SEG_COLOR[s.id] ?? W(0.25) }} title={`${s.label}: ${s.count} (${s.pct}%)`} />
            ))}
          </div>
          <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: "4px 14px", ...num, fontSize: WIRE_TYPE.label, color: C.text.fog }}>
            {story.segments.map((s) => (
              <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span aria-hidden style={{ width: 8, height: 8, borderRadius: 999, background: SEG_COLOR[s.id] ?? W(0.25), display: "inline-block" }} />
                {s.count} <span style={{ color: SEG_COLOR[s.id] }}><FlowWords text={s.label} /></span>
              </span>
            ))}
          </div>
        </div>
      )}

      {flow && (
        <>
          <div className="nx-flow-key">
          <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, fontFamily: MONO, fontSize: WIRE_TYPE.label, color: C.text.fog }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 6, height: 6, borderRadius: "50%", background: C.text.bright, display: "inline-block" }} /> Market
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 5, height: 5, border: `1px solid ${C.text.bright}`, transform: "rotate(45deg)", display: "inline-block" }} /> Strategy on paper
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 7, height: 7, borderRadius: "50%", border: `1px solid ${SIGNAL.watch}`, display: "inline-block" }} /> Stretched funding
            </span>
          </div>
          {view === "chart" && (hp || desk) && (
            <div style={{ marginTop: 6, minHeight: 40, display: "flex", alignItems: "center", ...num, fontSize: WIRE_TYPE.small, color: C.text.bright, lineHeight: 1.5 }}>
              {hp && hp.coin !== sel && <span><FlowWords text={hp.detail ?? hp.line} /></span>}
            </div>
          )}
          </div>

          {view === "chart" && traps && (
            <div role="status" style={{ marginTop: 6, fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog, lineHeight: 1.45 }}>
              <FlowWords text={(shown ? trapRead(shown, shownWin) : null) ?? trapsNote(flow.points).line} />
            </div>
          )}
          {view === "chart" && !replayActive && flow.grid && (
            <div style={{ marginTop: 8, display: "grid", gridTemplateColumns: desk ? `repeat(${flow.flat?.coins.length ? 5 : 4}, minmax(0, 1fr))` : "minmax(0, 1fr) minmax(0, 1fr)", gap: 8, alignItems: isMobile ? "start" : undefined }}>
              {flow.grid.map((g) => <QuadCell key={g.id} g={g} />)}
              {desk && flow.flat && flow.flat.coins.length > 0 && <QuadCell g={flow.flat} />}
            </div>
          )}
          {!desk && view === "chart" && !replayActive && flow.flat && flow.flat.coins.length > 0 && <div style={{ marginTop: 8 }}><QuadCell g={flow.flat} /></div>}

          {flow.unread.length > 0 && (
            <div role="status" style={{ marginTop: 10, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5 }}>Unread: {flow.unread.join(", ")}</div>
          )}

          <div style={{ marginTop: 8, borderTop: `1px solid ${C.border}`, display: "flex", gap: 18, flexWrap: "wrap" }}>
            <button type="button" aria-expanded={legendOpen} onClick={() => setLegendOpen(!legendOpen)} style={foldBtn}>Legend {legendOpen ? "▴" : "▾"}</button>
            {flow.missing?.label && (
              <button type="button" aria-expanded={missingOpen} onClick={() => setMissingOpen(!missingOpen)} style={foldBtn}>{flow.missing.label} {missingOpen ? "▴" : "▾"}</button>
            )}
            {!replayActive && <a href={flowShareHref(flow.points, shownWin)} target="_blank" rel="noopener noreferrer" aria-label="Share the quadrant split on X" style={{ ...foldBtn, marginLeft: "auto", textDecoration: "none" }}>𝕏 Share</a>}
          </div>
          {legendOpen && (
            <div style={{ display: "grid", gap: 2, paddingBottom: 6 }}>
              {flow.legend.map((l) => <div key={l} style={small}><FlowWords text={l} /></div>)}
              {flow.scale && (!desk || replayActive) && <div style={small}>{flow.scale}</div>}
              {desk && !replayActive && <div style={small}>{`Fitted to the markets shown: price ${fitRange(fitAxis(flow.points.map((q) => q.pos.x)), flow.axes.xCap)} · open interest ${fitRange(fitAxis(flow.points.map((q) => q.pos.y)), flow.axes.yCap)} · a hollow point is past the scale`}</div>}
              <div style={small}>Backdrop: {flow.regime.line}{flow.regime.stale ? " · stale" : ""} · {flow.regime.note}</div>
            </div>
          )}
          {missingOpen && (
            <div style={{ display: "grid", gap: 4, paddingBottom: 6 }}>
              {flow.unreadCoins.map((u) => (
                <div key={`${u.what}-${u.coin}`} style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5 }}>{u.coin} · {u.what}: {u.why}</div>
              ))}
              {flow.notRecorded.line && <div style={{ fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.5 }}>{flow.notRecorded.line}</div>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

// The tapped coin: what it did, then Long and Short side by side. Under the plot, and it sticks above the phone's bottom bar (the
// desktop's footer) while its own place is still off screen, so a tap is always answered in view. Nothing here picks a side: both
// open Simple Trade's ticket, where the order is set and confirmed (tradeHandoff.mjs).
function TapSheet({ p, listed, filter, traps, onClose }: { p: Point; listed: string[]; filter: string; traps: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const b = flowBracketOffer(p);
  const onPaper = flowPaperLinks(p);
  return (
    <div role="group" aria-label={`${p.coin} on the map`} className="nx-flow-sheet">
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
        <div aria-live="polite" style={{ ...num, fontSize: WIRE_TYPE.small, color: C.text.fog, lineHeight: 1.45, minWidth: 0 }}>
          <div>{p.line}</div>
          {p.okx && <div>{p.okx}</div>}
          {p.funding && <div>{p.funding.text}</div>}
          {onPaper.length === 0 && p.paperLine && <div>{p.paperLine}</div>}
        </div>
        <button type="button" aria-label={`Unpin ${p.coin}`} className="nx-hit" onClick={onClose} style={{ width: 28, height: 28, flexShrink: 0, padding: 0, background: "none", border: "none", cursor: "pointer", fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog }}>✕</button>
      </div>
      <div className="nx-flow-sides">
        {(["LONG", "SHORT"] as const).map((side) => (
          <button key={side} type="button" className="nx-pill-dark" style={sideBtn} onClick={() => navigate(flowTradeHref({ coin: p.coin, side, point: p, filter, traps, listedSymbols: listed }))}>
            <span><SideWords text={`${side === "LONG" ? "Long" : "Short"} ${p.coin}`} /></span>
          </button>
        ))}
      </div>
      <div className="nx-noscrollbar" style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, overflowX: "auto" }}>
        <button type="button" className="nx-pill-dark" onClick={() => openMarket(p.coin)} style={paperLink}>Open {p.coin}</button>
        {b && <button type="button" aria-label={b.aria} className="nx-pill-dark" onClick={() => openBracket(b.coin, b.read)} style={paperLink}>{b.label}</button>}
        {onPaper.length > 0 && <span style={{ flexShrink: 0, marginLeft: 4, fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog, whiteSpace: "nowrap" }}>On paper</span>}
        {onPaper.map((l) => <Link key={l.key} to={l.href} aria-label={l.aria} className="nx-pill-dark" style={paperLink}><span><SideWords text={l.label} /></span></Link>)}
      </div>
    </div>
  );
}

// One quadrant as a cell of tappable coin pills: a pill opens that coin's drawer.
function QuadCell({ g }: { g: Group }) {
  // An empty quadrant on a phone is one short line (the label and its empty note), not a full-height card.
  const compact = useIsMobile() && g.coins.length === 0;
  return (
    <div className="nx-obsidian-card" style={{ padding: compact ? "8px 12px" : "10px 12px", minWidth: 0, ...(compact ? { display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 8px" } : {}) }}>
      <div style={{ ...wireLabel, whiteSpace: "normal", ...(SEG_COLOR[g.id] ? { color: SEG_COLOR[g.id] } : {}) }}><FlowWords text={g.label} /></div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: compact ? 0 : 6 }}>
        {g.coins.length === 0
          ? <span style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}>No markets here right now. Coins appear here as price and open interest move.</span>
          : g.coins.map((c) => <button key={c} type="button" className="nx-pill-dark" onClick={() => openMarket(c)} aria-label={`Open ${c}`} style={pill}>{c}</button>)}
      </div>
    </div>
  );
}

function Buckets({ groups, win }: { groups: Group[]; win: string }) {
  const isMobile = useIsMobile();
  return (
    <div style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0, 1fr) minmax(0, 1fr)" : `repeat(${groups.length > 4 ? 5 : 4}, minmax(0, 1fr))`, gap: 8 }}>
      {groups.map((g) => (
        <div key={g.id} className="nx-obsidian-card" style={{ padding: "10px 12px", minWidth: 0 }}>
          <div style={{ ...wireLabel, whiteSpace: "normal", ...(SEG_COLOR[g.id] ? { color: SEG_COLOR[g.id] } : {}) }}><FlowWords text={g.label} /></div>
          <div style={{ marginTop: 6, display: "grid", gap: 2 }}>
            {(g.members ?? []).length === 0 && <span style={{ fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}>No markets here right now. Coins appear here as price and open interest move.</span>}
            {(g.members ?? []).map((m) => (
              <button key={m.coin} type="button" onClick={() => openMarket(m.coin)} aria-label={`Open ${m.coin}: price ${m.price}, open interest ${m.oi}`}
                style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto auto", gap: 8, alignItems: "baseline", minHeight: 32, padding: "2px 0", background: "none", border: "none", borderTop: `1px solid ${C.border}`, cursor: "pointer", textAlign: "left", fontFamily: UI, fontSize: WIRE_TYPE.small, fontWeight: 600, color: C.text.bright }}>
                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{m.coin}</span>
                <span style={{ ...num, fontWeight: 400, color: C.text.fog }} title={`Price, ${win}`}>{m.price}</span>
                <span style={{ ...num, fontWeight: 400, color: C.text.fog }} title={`Open interest, ${win}`}>{m.oi}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      <div style={{ gridColumn: "1 / -1", fontFamily: MONO, fontSize: WIRE_TYPE.label, color: C.text.fog }}>{`Each row: coin · price ${win} · open interest ${win}.`}</div>
    </div>
  );
}

function Plot({ flow, width, phone, fit, trapped, matched, sel, hov, onSelect, onHover, onHoverEnd }: { flow: Flow; width: number; phone: boolean; fit: boolean; trapped: Set<string> | null; matched: Set<string> | null; sel: string | null; hov: string | null; onSelect: (coin: string) => void; onHover: (coin: string) => void; onHoverEnd: (coin: string) => void }) {
  const H = Math.round(Math.min(400, Math.max(260, width * 0.66))) + (phone ? 12 : 0);
  const pad = { l: 2, r: 2, t: 34, b: phone ? 46 : 34 };
  const pw = width - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  // Desktop fits each axis to the points shown (flowFit.mjs); 0 / 0 always stays inside the frame. Replay keeps the full scale so frames compare.
  const dx = fit ? fitAxis(flow.points.map((q) => q.pos.x)) : { lo: -1, hi: 1 };
  const dy = fit ? fitAxis(flow.points.map((q) => q.pos.y)) : { lo: -1, hi: 1 };
  const EDGE = fit ? 28 : 12;
  // the fitted plot keeps extra room above (+OI) and to the right, so an outer dot and its ticker stay inside the frame
  const EDGE_R = fit ? 56 : 12, EDGE_T = fit ? 44 : 12;
  const cx = fit ? fitPos(0, dx, pad.l + EDGE, pad.l + pw - EDGE_R) : pad.l + pw / 2;
  const cy = fit ? fitPos(0, dy, pad.t + ph - EDGE, pad.t + EDGE_T) : pad.t + ph / 2;

  // De-crowd center: symmetric sqrt scale sign(v) * sqrt(|v|)
  const X = (u: number) => fit ? fitPos(u, dx, pad.l + EDGE, pad.l + pw - EDGE_R) : cx + symSqrt(u) * (pw / 2 - 12);
  const Y = (u: number) => fit ? fitPos(u, dy, pad.t + ph - EDGE, pad.t + EDGE_T) : cy - symSqrt(u) * (ph / 2 - 12);

  const shade = flow.regime.vol ? VOL_SHADE[flow.regime.vol] ?? 0 : 0;
  const font = { ...num, fontSize: 9.5 } as const;
  const microFont = { fontFamily: MONO, fontSize: 9, letterSpacing: "0.06em" } as const;
  // Corner names and the price axis names share one inset, so they line up down each side.
  const inset = phone ? 2 : 8, axisInset = phone ? 4 : 8;
  const active = hov ?? sel; // the coin whose trail, label and readout are up: the hovered one, else the pinned one
  const hovP = hov ? flow.points.find((q) => q.coin === hov) ?? null : null;
  const labels = nudgeFlowLabels(flow.points.map((pt) => ({ coin: pt.coin, x: X(pt.pos.x), y: Y(pt.pos.y), r: pt.paper ? 8 : undefined })), { x0: pad.l, x1: pad.l + pw, y0: pad.t, y1: pad.t + ph }, phone ? { strict: true, keep: active } : {});
  const hit = phone ? 11 : 16;
  const leftW = cx - pad.l, rightW = pw - leftW, topH = cy - pad.t, botH = ph - topH;
  const corner = (q: Quad) => {
    const right = q.corner.endsWith("r");
    const top = q.corner.startsWith("t");
    return { x: right ? pad.l + pw - inset : pad.l + inset, y: top ? pad.t - 20 : H - 20, y2: top ? pad.t - 8 : H - 8, anchor: right ? "end" : "start" } as const;
  };

  return (
    <>
    <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="group" aria-label={`${flow.axes.x} across, ${flow.axes.y} up. ${flow.note}`} style={{ display: "block" }}>
      <defs>
        <radialGradient id="grad-tr" cx="100%" cy="0%" r="100%">
          <stop offset="0%" stopColor={C.pos} stopOpacity="0.07" />
          <stop offset="100%" stopColor={C.pos} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="grad-tl" cx="0%" cy="0%" r="100%">
          <stop offset="0%" stopColor={C.neg} stopOpacity="0.07" />
          <stop offset="100%" stopColor={C.neg} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="grad-bl" cx="0%" cy="100%" r="100%">
          <stop offset="0%" stopColor={SILVER} stopOpacity="0.07" />
          <stop offset="100%" stopColor={SILVER} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="grad-br" cx="100%" cy="100%" r="100%">
          <stop offset="0%" stopColor={SIGNAL.watch} stopOpacity="0.07" />
          <stop offset="100%" stopColor={SIGNAL.watch} stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* regime backdrop */}
      <rect x={pad.l} y={pad.t} width={pw} height={ph} rx={6} fill={W(shade)} stroke={W(flow.regime.macro === "ACTIVE" ? 0.35 : 0.08)} strokeDasharray={flow.regime.macro === "ACTIVE" ? "4 4" : undefined} />
      
      {/* Corner radial tints */}
      <rect x={cx} y={pad.t} width={rightW} height={topH} fill="url(#grad-tr)" />
      <rect x={pad.l} y={pad.t} width={leftW} height={topH} fill="url(#grad-tl)" />
      <rect x={pad.l} y={cy} width={leftW} height={botH} fill="url(#grad-bl)" />
      <rect x={cx} y={cy} width={rightW} height={botH} fill="url(#grad-br)" />

      <line x1={pad.l} x2={pad.l + pw} y1={cy} y2={cy} stroke={W(0.16)} />
      <line x1={cx} x2={cx} y1={pad.t} y2={pad.t + ph} stroke={W(0.16)} />

      {/* Mercury HUD: tick marks on both axes and corner reticle brackets. White at low alpha, static, never a hit target. */}
      <g pointerEvents="none" aria-hidden fill="none" strokeWidth={1}>
        <g stroke={W(0.22)}>
          {[-1, -0.5, 0.5, 1].map((u) => (
            <g key={`tk${u}`}>
              {symSqrt(u) >= dx.lo && symSqrt(u) <= dx.hi && <line x1={X(u)} x2={X(u)} y1={cy - 3} y2={cy + 3} />}
              {symSqrt(u) >= dy.lo && symSqrt(u) <= dy.hi && <line x1={cx - 3} x2={cx + 3} y1={Y(u)} y2={Y(u)} />}
            </g>
          ))}
        </g>
        <path stroke={W(0.3)} d={`M${pad.l + 1} ${pad.t + 9} V${pad.t + 1} H${pad.l + 9} M${pad.l + pw - 9} ${pad.t + 1} H${pad.l + pw - 1} V${pad.t + 9} M${pad.l + 1} ${pad.t + ph - 9} V${pad.t + ph - 1} H${pad.l + 9} M${pad.l + pw - 9} ${pad.t + ph - 1} H${pad.l + pw - 1} V${pad.t + ph - 9}`} />
      </g>

      {/* Minimal corner axis cues (phones move −Price/+Price below the plot edge so left-side clusters stay unobstructed) */}
      <text x={cx} y={pad.t + 10} textAnchor="middle" fill={W(0.62)} style={microFont}>+OI</text>
      <text x={cx} y={pad.t + ph - 4} textAnchor="middle" fill={W(0.62)} style={microFont}>−OI</text>
      <text x={pad.l + axisInset} y={phone ? pad.t + ph + 11 : cy - 4} textAnchor="start" fill={W(0.62)} style={microFont}>−Price</text>
      <text x={pad.l + pw - axisInset} y={phone ? pad.t + ph + 11 : cy - 4} textAnchor="end" fill={W(0.62)} style={microFont}>+Price</text>

      {flow.quadrants.map((q) => {
        const c = corner(q);
        const col = (q.id && QUAD_COLOR[q.id]?.bg) || W(0.6);
        return (
          <g key={q.id}>
            <text x={c.x} y={c.y} textAnchor={c.anchor} fill={col} style={{ ...font, letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 600 }}><FlowWords svg text={q.label} /></text>
            {q.axes && <text x={c.x} y={c.y2} textAnchor={c.anchor} fill={W(0.4)} style={{ fontFamily: MONO, fontSize: 9 }}>{q.axes}</text>}
          </g>
        );
      })}

      {hovP && (
        <g pointerEvents="none" aria-hidden>
          <line x1={X(hovP.pos.x)} x2={X(hovP.pos.x)} y1={Y(hovP.pos.y)} y2={cy} stroke={W(0.22)} strokeWidth={1} strokeDasharray="2 3" />
          <line x1={X(hovP.pos.x)} x2={cx} y1={Y(hovP.pos.y)} y2={Y(hovP.pos.y)} stroke={W(0.22)} strokeWidth={1} strokeDasharray="2 3" />
        </g>
      )}

      {flow.points.map((p) => {
        const px = X(p.pos.x);
        const py = Y(p.pos.y);
        const on = p.coin === active;
        const pinned = p.coin === sel;
        const lab = labels.get(p.coin);
        const path = [...p.trail, p.pos];
        const ambient = clipTrail(p.trail.slice(-AMBIENT_TRAIL_POINTS).map((t) => ({ x: X(t.x), y: Y(t.y) })), { x: px, y: py }, phone ? AMBIENT_TRAIL_MAX_PX_PHONE : AMBIENT_TRAIL_MAX_PX);
        const qColors = (p.quadrant && QUAD_COLOR[p.quadrant]) || QUAD_FALLBACK;
        const dotFill = p.offScale ? "none" : qColors.dot;

        // Dot radius scaled slightly by move magnitude
        const moveMag = Math.sqrt(p.pos.x * p.pos.x + p.pos.y * p.pos.y);
        const rSize = on ? 3.8 : Math.max(2.4, Math.min(4.2, 2.4 + moveMag * 1.5));

        return (
          <g key={p.coin} opacity={flowDim(matched, p.coin, on || pinned, trapped !== null)}>
          <g opacity={trapped && !trapped.has(p.coin) && !on ? TRAPS_DIM : 1}>
          <g opacity={hov ? (on ? 1 : 0.25) : sel && !on ? 0.45 : 1}>
            {/* Ambient trail: faint static segments for every coin at rest; the active coin draws its stronger one below */}
            {!on && ambient.map((s, i) => (
              <line key={`amb${i}`} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={qColors.dot} strokeWidth={AMBIENT_TRAIL_W} strokeLinecap="round" pointerEvents="none" aria-hidden opacity={AMBIENT_TRAIL_MIN_OPACITY + (AMBIENT_TRAIL_MAX_OPACITY - AMBIENT_TRAIL_MIN_OPACITY) * s.fade} />
            ))}
            {/* Subtle fading 4h trail dots for all points */}
            {on ? p.trail.map((t, i) => (
              <circle key={i} cx={X(t.x)} cy={Y(t.y)} r={1.6} fill={qColors.dot} opacity={0.15 + (0.25 * (i + 1)) / (p.trail.length + 1)} />
            )) : ambient.map((s, i) => (
              <circle key={i} cx={s.x1} cy={s.y1} r={1.6} fill={qColors.dot} opacity={0.15 + 0.25 * s.fade} />
            ))}
            {on && path.length > 1 && <polyline points={path.map((t) => `${X(t.x)},${Y(t.y)}`).join(" ")} fill="none" stroke={qColors.dot} strokeWidth={1.2} opacity={0.3} />}
            {on && path.length > 1 && path.slice(1).map((t, i) => (
              <line key={`seg${i}`} x1={X(path[i].x)} y1={Y(path[i].y)} x2={X(t.x)} y2={Y(t.y)} stroke={qColors.dot} strokeWidth={1.4} strokeLinecap="round" opacity={0.2 + (0.7 * (i + 1)) / (path.length - 1)} />
            ))}
            {p.funding && <circle cx={px} cy={py} r={5.6} fill="none" stroke={p.funding.state === "past" ? SIGNAL.watch : W(0.32)} strokeWidth={1.1} strokeDasharray={p.funding.sign < 0 ? "2 2" : undefined} />}
            {p.paper ? <circle className="nx-paper-pulse" cx={px} cy={py} r={7} fill="none" stroke={W(0.5)} strokeWidth={1} pointerEvents="none" aria-hidden /> : null}
            {p.paper ? <rect x={px - 5} y={py - 5} width={10} height={10} transform={`rotate(45 ${px} ${py})`} fill="none" stroke={W(0.85)} strokeWidth={1} /> : null}
            {trapped?.has(p.coin) ? <circle cx={px} cy={py} r={10} fill="none" stroke={SIGNAL.watch} strokeWidth={1.6} pointerEvents="none" aria-hidden /> : null}
            {/* Dark separation ring: where two dots overlap (NEAR / SOL) the upper one keeps a clean edge, so both stay distinct and tappable. Coordinates are the true data position. */}
            <circle cx={px} cy={py} r={rSize + 0.8} fill="none" stroke={C.canvas} strokeWidth={1.5} opacity={0.9} pointerEvents="none" aria-hidden />
            <circle cx={px} cy={py} r={rSize} fill={dotFill} stroke={qColors.dot} strokeWidth={p.offScale ? 1.1 : 0} />
            {lab && <text x={lab.x} y={lab.y} textAnchor={lab.anchor} fill={on ? W(1) : qColors.dot} style={font}>{p.coin}</text>}
            <circle cx={px} cy={py} r={hit} fill="transparent" role="button" tabIndex={0} aria-pressed={pinned}
              aria-label={`${p.label}. ${p.detail ?? p.line}. ${pinned ? "Selected: its trail is drawn." : "Shows its trail."}`}
              style={{ cursor: "pointer", outline: "none" }}
              onClick={() => onSelect(p.coin)}
              onPointerEnter={(e) => { if (e.pointerType === "mouse") onHover(p.coin); }}
              onPointerLeave={(e) => { if (e.pointerType === "mouse") onHoverEnd(p.coin); }}
              onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) onHover(p.coin); }}
              onBlur={() => onHoverEnd(p.coin)}
              onKeyDown={pressKey(() => onSelect(p.coin)) as unknown as React.KeyboardEventHandler<SVGCircleElement>}>
              <title>{p.label}</title>
            </circle>
          </g>
          </g>
          </g>
        );
      })}
    </svg>
    </>
  );
}
