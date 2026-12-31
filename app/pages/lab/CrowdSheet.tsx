// One coin of Every market, opened (borst 2026-12-25): a sheet on a phone, a popup on a desktop, so the list under it stays
// put. Trade, Bracket, Call and ☆ on top. Summary = open interest by venue, news, the fee's schedule and the price range the coin's own last 30 days would make ordinary (an expected range,
// never a target). Board = the full funding read (FundingRead.tsx): price and funding on one axis, past stretches, the draft.
// It reads what only it needs once it is open: the coin's last 100 charges, Orderly's next one, the fee board's own row.
// Every string comes from app/lib/crowdBoard.mjs. Swipe the top down, ×, Esc or a tap outside closes it.
// Swipe the top sideways, ‹ › or ← → for the next coin of the list it came from (coinSwipe.mjs): the sheet, its Summary | Board
// and its buttons stay where they are, the coin changes under them.
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Star, X } from "lucide-react";
import { L as C, MONO, UI, LAB_SIGNAL as SIGNAL, sideColor } from "@/config/theme";
import { SideWords } from "@/components/SideWords";
import { CoinLogo } from "@/components/CoinLogo";
import { OiVenues } from "@/components/OiVenues";
import { ProjectionBand } from "@/components/ProjectionBand";
import { useOverlayLock } from "@/hooks/useOverlayLock";
import { useEscapeKey } from "@/utils/a11y";
import { useFeed, useNow } from "@/hooks/useLabFeed";
import { useLiveRows } from "@/hooks/useLivePrices";
import { useFeeHistory } from "@/hooks/useFeeHistory";
import { FEES_URL, FEES_COPY, feesOk } from "@/lib/feedSources.mjs";
import { perpSymbolOf } from "@/lib/ticker.mjs";
import { readWatch, toggleWatchCoin } from "@/lib/watchStore";
import { WATCH_MAX } from "@/lib/watchlist.mjs";
import { NewsWire } from "./NewsWire";
import { NO_READ, RANGE_NOTE, TAG_TEXT, feeSchedule, rankText, swipeCloses, tagLine } from "@/lib/crowdBoard.mjs";
import { swipeAxis, swipeFollows, swipeTurns } from "@/lib/coinSwipe.mjs";

/** The coins either side in the list the sheet was opened from; null = the end of it. */
export type CoinTurn = Record<"prev" | "next", { label: string; go: () => void } | null>;
type Side = "LONG" | "SHORT";
/** crowdBoard.mjs feeRow: a table row's fee and wallets, worded. */
export type CrowdRow = {
  key: string; symbol: string; label: string; fee: number | null; yr: number | null; periodH: number | null; pays: Side | null; high: boolean; tag: "DIVERGENT" | "SAME" | null;
  wallets: { long: number; short: number; side: string } | null; side: Side | null; oiUsd: number | null; volUsd: number | null; past: boolean;
  feeText: string; paysText: string; walletsText: string; every: string | null;
};

// The charts, the reversion record and the draft behind one coin: loaded on the first tap that asks for them.
const FundingRead = lazy(() => import("./FundingRead").then((m) => ({ default: m.FundingRead })));

const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG;
const head: React.CSSProperties = { fontFamily: UI, fontSize: 12, fontWeight: 600, color: FOG, margin: "0 0 8px" };

/** `onCall` / `onBracket` null = a venue-only market: no call can be posted on it yet and the ticket doesn't trade it, so neither is offered. */
export default function CrowdSheet({ r, price, change24hPct, more, isMobile, turn: { prev, next }, onClose, onTrade, onBracket, onCall, onSide, onOpen }: {
  r: CrowdRow; price: string; change24hPct: number | null; more: { label: string; value: string }[]; isMobile: boolean; turn: CoinTurn;
  onClose: () => void; onTrade: () => void; onBracket: (() => void) | null; onCall: (() => void) | null; onSide: (side: Side) => void; onOpen: () => void;
}) {
  const now = useNow(30_000);
  const live = useLiveRows()[r.symbol] ?? null;
  const histories = useFeeHistory(useMemo(() => [r.symbol], [r.symbol]));
  const asked = r.symbol in histories ? histories[r.symbol] : undefined, history = asked ?? null;
  const rank = rankText(asked);
  const fees = useFeed<{ markets: { coin: string; symbol?: string }[] }>(FEES_URL, { everyMs: 90_000, copyKey: FEES_COPY, valid: feesOk }).data;
  const full = fees?.markets.find((m) => perpSymbolOf(m) === r.symbol)?.coin ?? null; // the fee board's own key for it
  const [view, setView] = useState<"summary" | "board">("summary");
  const [asking, setAsking] = useState(false);
  const [watching, setWatching] = useState(() => readWatch().coins.includes(r.key));
  const [full10, setFull10] = useState(false);
  const star = () => { const s = toggleWatchCoin(r.key); setWatching(s.on); setFull10(s.full); };
  // the next coin: nothing asked or said about the last one carries over
  const [shownKey, setShownKey] = useState(r.key);
  if (shownKey !== r.key) { setShownKey(r.key); setAsking(false); setFull10(false); setWatching(readWatch().coins.includes(r.key)); }
  const [cameFrom, setCameFrom] = useState(0); // which side the coin on screen came in from; 0 = the sheet just opened
  const move = (way: number) => { const to = way < 0 ? prev : way > 0 ? next : null; if (to) { setCameFrom(way); to.go(); } };
  useEffect(() => {
    const arrows = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
      if (e.key === "ArrowLeft") move(-1); else if (e.key === "ArrowRight") move(1);
    };
    document.addEventListener("keydown", arrows);
    return () => document.removeEventListener("keydown", arrows);
  });
  const [pull, setPull] = useState(0);
  const [slide, setSlide] = useState(0);
  const from = useRef<{ x: number; y: number; at: number; axis: string | null } | null>(null);
  const swiped = useRef(false);
  const sheet = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  useEscapeKey(onClose);
  useOverlayLock(true);
  // focus goes into the sheet and back to the row that opened it
  useEffect(() => { const back = document.activeElement as HTMLElement | null; sheet.current?.focus({ preventScroll: true }); return () => back?.focus?.({ preventScroll: true }); }, []);
  useLayoutEffect(() => { if (body.current) body.current.scrollTop = 0; }, [r.key]);
  const show = (v: "summary" | "board") => { setView(v); if (body.current) body.current.scrollTop = 0; };

  const lines = [...(feeSchedule(r, { live, history, now } as never) as { label: string; value: string }[]), ...more];
  const why = tagLine(r) as string | null;
  const pill: React.CSSProperties = { flex: "1 1 0", minWidth: 0, minHeight: 44, padding: "0 10px", fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: BRIGHT, whiteSpace: "nowrap" };
  const settle = () => { from.current = null; setPull(0); setSlide(0); };
  // A finger on the top, buttons included: once it moves it is a swipe, so lifting it on Trade doesn't press Trade.
  const drag = {
    onPointerDown: (e: React.PointerEvent) => { if (e.isPrimary && (isMobile || e.pointerType !== "mouse")) { swiped.current = false; from.current = { x: e.clientX, y: e.clientY, at: e.timeStamp, axis: null }; } },
    onPointerMove: (e: React.PointerEvent) => {
      const f = from.current;
      if (!f || !e.isPrimary) return;
      const dx = e.clientX - f.x, dy = e.clientY - f.y;
      if (!f.axis) {
        f.axis = swipeAxis(dx, dy, { startX: f.x, width: window.innerWidth });
        if (!f.axis) return;
        swiped.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      if (f.axis === "y" && isMobile) setPull(Math.max(0, dy));
      else if (f.axis === "x") setSlide(swipeFollows(dx, !!(dx < 0 ? next : prev)));
    },
    onPointerUp: (e: React.PointerEvent) => {
      const f = from.current;
      settle();
      if (!f?.axis) return;
      window.setTimeout(() => { swiped.current = false; }, 50); // the click a lift can fire comes before this
      const ms = e.timeStamp - f.at;
      if (f.axis === "y" && isMobile && swipeCloses(e.clientY - f.y, ms)) onClose();
      else if (f.axis === "x") move(swipeTurns(e.clientX - f.x, ms));
    },
    onPointerCancel: settle,
    onClickCapture: (e: React.MouseEvent) => { if (swiped.current) { swiped.current = false; e.preventDefault(); e.stopPropagation(); } },
  };
  // what belongs to the coin moves with the finger and comes in from that side; the sheet around it doesn't
  const coin = { className: cameFrom ? "nx-coin-turn" : undefined, style: { "--nx-turn": `${cameFrom * 28}px`, transform: slide ? `translateX(${slide}px)` : undefined, opacity: slide ? 1 - Math.min(0.5, Math.abs(slide) / 240) : undefined } as React.CSSProperties };
  const cue: React.CSSProperties = { minWidth: 0, maxWidth: "100%", minHeight: 28, display: "inline-flex", alignItems: "center", gap: 4, padding: 0, background: "none", border: "none", fontFamily: UI, fontSize: 12, color: MUTED, cursor: "pointer" };
  const cueName: React.CSSProperties = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };
  const frame: React.CSSProperties = isMobile
    ? { left: 0, right: 0, bottom: 0, height: "86dvh", borderRadius: "18px 18px 0 0", paddingBottom: "var(--nx-safe-bottom, 0px)", transform: pull ? `translateY(${pull}px)` : undefined, transition: from.current ? "none" : "transform 160ms ease-out" }
    : { left: "50%", top: "7vh", width: "min(640px, calc(100vw - 48px))", height: "86vh", borderRadius: 18, transform: "translateX(-50%)" };

  // <body>: a fixed box inside a transformed parent (the Lab tab's fade-in) is pinned to that parent
  return createPortal(
    <>
      <div role="presentation" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 99998, background: "rgba(0,0,0,0.6)" }} />
      <div ref={sheet} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${r.label}: fee and top wallets`} className="nx-obsidian"
        style={{ position: "fixed", zIndex: 99998, display: "flex", flexDirection: "column", overflow: "hidden", boxSizing: "border-box", outline: "none", ...frame }}>
        <div {...drag} style={{ flexShrink: 0, padding: isMobile ? "4px 16px 12px" : "8px 20px 14px", touchAction: "none" }}>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 36px minmax(0, 1fr)", alignItems: "center", gap: 12, minHeight: 28, marginBottom: 4 }}>
            <span style={{ minWidth: 0, display: "flex" }}>{prev && <button type="button" className="nx-hit nx-text-action" onClick={() => move(-1)} aria-label={`Previous coin: ${prev.label}`} style={cue}><ChevronLeft size={13} strokeWidth={2} aria-hidden="true" style={{ flexShrink: 0 }} /><span style={cueName}>{prev.label}</span></button>}</span>
            <span aria-hidden="true" style={{ height: 4, borderRadius: 2, background: isMobile ? C.borderStrong : undefined }} />
            <span style={{ minWidth: 0, display: "flex", justifyContent: "flex-end" }}>{next && <button type="button" className="nx-hit nx-text-action" onClick={() => move(1)} aria-label={`Next coin: ${next.label}`} style={cue}><span style={cueName}>{next.label}</span><ChevronRight size={13} strokeWidth={2} aria-hidden="true" style={{ flexShrink: 0 }} /></button>}</span>
          </div>
          <div key={r.key} {...coin}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <CoinLogo coin={r.label} size={24} />
            <span style={{ fontFamily: UI, fontSize: 20, fontWeight: 700, color: BRIGHT, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
            {r.tag && <span className="nx-badge-pill" style={{ color: r.tag === "DIVERGENT" ? BRIGHT : MUTED }}>{TAG_TEXT[r.tag]}</span>}
            <button type="button" onClick={star} aria-pressed={watching} aria-label={watching ? `Stop watching ${r.label}` : `Watch ${r.label}: keep it at the top`} className="nx-hit" style={{ marginLeft: "auto", flexShrink: 0, width: 36, height: 36, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", color: watching ? BRIGHT : FOG, cursor: "pointer" }}><Star size={18} strokeWidth={2} fill={watching ? "currentColor" : "none"} aria-hidden="true" /></button>
            <button type="button" onClick={onClose} aria-label="Close" className="nx-hit" style={{ flexShrink: 0, width: 36, height: 36, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", color: FOG, cursor: "pointer" }}><X size={18} strokeWidth={2} aria-hidden="true" /></button>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 14px", marginTop: 8, fontFamily: MONO, fontSize: 12, color: MUTED, fontVariantNumeric: "tabular-nums" }}>
            <span style={{ whiteSpace: "nowrap", color: FOG }}>{price}{change24hPct != null && <span style={{ marginLeft: 6, color: change24hPct > 0 ? C.pos : change24hPct < 0 ? C.neg : MUTED }}>{change24hPct > 0 ? "+" : change24hPct < 0 ? "−" : ""}{Math.abs(change24hPct).toFixed(1)}%</span>}</span>
            <span style={{ whiteSpace: "nowrap" }}><b style={{ fontSize: 16, fontWeight: 600, color: r.past ? SIGNAL.watch : BRIGHT }}>{r.feeText}</b> per 8h</span>
            <span style={{ whiteSpace: "nowrap" }}>{r.paysText}{rank !== "—" ? ` · ${rank}` : ""}</span>
          </div>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button type="button" className="nx-pill-silver" onClick={onTrade} style={pill}>Trade</button>
            {onBracket && <button type="button" className="nx-pill-dark" onClick={onBracket} style={pill}>Bracket</button>}
            {/* A high fee has another side to suggest (outlined in the Thesis Engine, never picked); any other coin asks you here. */}
            {onCall && <button type="button" className="nx-pill-dark" aria-expanded={r.high ? undefined : asking} onClick={() => (r.high ? onCall() : setAsking((v) => !v))} style={pill}>Call</button>}
          </div>
          {full10 && <p role="status" style={{ fontFamily: UI, fontSize: 12, color: FOG, margin: "8px 0 0" }}>Your watchlist holds {WATCH_MAX} coins. Unwatch one first.</p>}
          {/* Each one commits the side and opens the Thesis Engine: an action that names a side, so the word wears its colour. */}
          {asking && (
            <div className="nx-fade-in" style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button type="button" className="nx-pill-dark" onClick={() => onSide("LONG")} style={{ ...pill, color: sideColor("LONG") }}>↑ Long</button>
              <button type="button" className="nx-pill-dark" onClick={() => onSide("SHORT")} style={{ ...pill, color: sideColor("SHORT") }}>↓ Short</button>
            </div>
          )}
          <div role="group" aria-label="What to show" className="nx-seg" style={{ display: "flex", marginTop: 12 }}>
              {(["summary", "board"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} className="nx-seg-item nx-hit" onClick={() => show(v)} style={{ flex: 1, minHeight: 32 }}>{v === "summary" ? "Summary" : "Board"}</button>)}
          </div>
        </div>
        <div ref={body} style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", borderTop: `1px solid ${C.border}`, padding: isMobile ? "14px 16px 24px" : "18px 20px 24px" }}>
          <div key={r.key} {...coin}>
          {view === "board" && !full ? (
            <p role="status" style={{ fontFamily: UI, fontSize: 13, color: MUTED, lineHeight: 1.5, margin: 0 }}>{fees === undefined ? "Loading the board…" : fees === null ? "Couldn’t load the board right now. Retrying." : NO_READ}</p>
          ) : view === "board" && full ? (
            <Suspense fallback={<div role="status" style={{ fontFamily: UI, fontSize: 13, color: MUTED }}>Loading the board…</div>}><FundingRead coin={full} onBack={() => show("summary")} embedded /></Suspense>
          ) : (
            <>
              {why && <p style={{ fontFamily: UI, fontSize: 13.5, color: FOG, lineHeight: 1.45, margin: "0 0 14px" }}><SideWords text={why} /></p>}
              <h3 style={head}>Expected range</h3>
              <ProjectionBand symbol={r.symbol} showLean={false} height={200} />
              <p style={{ fontFamily: UI, fontSize: 12, color: MUTED, lineHeight: 1.45, margin: "8px 0 18px" }}>{RANGE_NOTE}</p>
              <h3 style={{ ...head, marginBottom: 2 }}>The fee</h3>
              <dl style={{ margin: 0 }}>
                {lines.map((l) => (
                  <div key={l.label} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", borderBottom: `1px solid ${C.border}` }}>
                    <dt style={{ fontFamily: UI, fontSize: 12.5, color: MUTED, flexShrink: 0 }}>{l.label}</dt>
                    <dd style={{ margin: 0, fontFamily: MONO, fontSize: 12, color: FOG, textAlign: "right", fontVariantNumeric: "tabular-nums" }}><SideWords text={l.value} /></dd>
                  </div>
                ))}
              </dl>
              <OiVenues coin={r.key} />
              <h3 style={{ ...head, margin: "18px 0 4px" }}>News</h3>
              <NewsWire coin={r.key} limit={5} compact />
              <button type="button" className="nx-text-action" onClick={onOpen} style={{ marginTop: 10, minHeight: 44, padding: 0, fontFamily: UI, fontSize: 13, color: FOG, background: "none", border: "none", cursor: "pointer" }}>Paper trades, callers and alerts on {r.label} →</button>
            </>
          )}
          </div>
        </div>
      </div>
    </>, document.body);
}
