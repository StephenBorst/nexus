// One coin of the Crowd board, opened (borst 2026-12-25): a sheet on a phone, a popup on a desktop, so the list under it stays
// put. Summary = the fee's schedule and the price range the coin's own last 30 days would make ordinary (an expected range,
// never a target). Board = the full funding read (FundingRead.tsx): price and funding on one axis, past stretches, the draft.
// Every string comes from app/lib/crowdBoard.mjs. Swipe the top down, ×, Esc or a tap outside closes it.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { L as C, MONO, UI, SIGNAL } from "@/config/theme";
import { CoinLogo } from "@/components/CoinLogo";
import { ProjectionBand } from "@/components/ProjectionBand";
import { useOverlayLock } from "@/hooks/useOverlayLock";
import { useEscapeKey } from "@/utils/a11y";
import { RANGE_NOTE, TAG_TEXT, feeSchedule, swipeCloses, tagLine } from "@/lib/crowdBoard.mjs";
import type { CrowdRow } from "./CrowdBoard";

// The charts, the reversion record and the draft behind one coin: loaded on the first tap that asks for them.
const FundingRead = lazy(() => import("./FundingRead").then((m) => ({ default: m.FundingRead })));

const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;
const head: React.CSSProperties = { fontFamily: UI, fontSize: 12, fontWeight: 600, color: FOG, margin: "0 0 8px" };

export default function CrowdSheet({ r, rank, live, history, now, isMobile, onClose, onTrade, onCall, onSide, onOpen }: {
  r: CrowdRow; rank: string; live: unknown; history: unknown; now: number; isMobile: boolean;
  onClose: () => void; onTrade: () => void; onCall: () => void; onSide: (side: "LONG" | "SHORT") => void; onOpen: () => void;
}) {
  const [view, setView] = useState<"summary" | "board">("summary");
  const [asking, setAsking] = useState(false);
  const [pull, setPull] = useState(0);
  const from = useRef<{ y: number; at: number } | null>(null);
  const sheet = useRef<HTMLDivElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  useEscapeKey(onClose);
  useOverlayLock(true);
  // focus goes into the sheet and back to the row that opened it
  useEffect(() => { const back = document.activeElement as HTMLElement | null; sheet.current?.focus({ preventScroll: true }); return () => back?.focus?.({ preventScroll: true }); }, []);
  const show = (v: "summary" | "board") => { setView(v); if (body.current) body.current.scrollTop = 0; };

  const lines = feeSchedule(r, { live, history, now } as never) as { label: string; value: string }[];
  const why = tagLine(r) as string | null;
  const pill: React.CSSProperties = { flex: "1 1 0", minWidth: 0, minHeight: 44, padding: "0 10px", fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: BRIGHT, whiteSpace: "nowrap" };
  const drag = isMobile ? {
    onPointerDown: (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest("button")) return; from.current = { y: e.clientY, at: e.timeStamp }; e.currentTarget.setPointerCapture(e.pointerId); },
    onPointerMove: (e: React.PointerEvent) => { if (from.current) setPull(Math.max(0, e.clientY - from.current.y)); },
    onPointerUp: (e: React.PointerEvent) => { const f = from.current; from.current = null; if (f && swipeCloses(e.clientY - f.y, e.timeStamp - f.at)) onClose(); else setPull(0); },
    onPointerCancel: () => { from.current = null; setPull(0); },
  } : {};
  const frame: React.CSSProperties = isMobile
    ? { left: 0, right: 0, bottom: 0, height: "86dvh", borderRadius: "18px 18px 0 0", paddingBottom: "var(--nx-safe-bottom, 0px)", transform: pull ? `translateY(${pull}px)` : undefined, transition: from.current ? "none" : "transform 160ms ease-out" }
    : { left: "50%", top: "7vh", width: "min(640px, calc(100vw - 48px))", height: "86vh", borderRadius: 18, transform: "translateX(-50%)" };

  // <body>: a fixed box inside a transformed parent (the Lab tab's fade-in) is pinned to that parent
  return createPortal(
    <>
      <div role="presentation" onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 99998, background: "rgba(0,0,0,0.6)" }} />
      <div ref={sheet} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`${r.label}: fee and top wallets`} className="nx-obsidian"
        style={{ position: "fixed", zIndex: 99998, display: "flex", flexDirection: "column", overflow: "hidden", boxSizing: "border-box", outline: "none", ...frame }}>
        <div {...drag} style={{ flexShrink: 0, padding: isMobile ? "8px 16px 12px" : "16px 20px 14px", touchAction: isMobile ? "none" : undefined }}>
          {isMobile && <span aria-hidden="true" style={{ display: "block", width: 36, height: 4, borderRadius: 2, background: C.borderStrong, margin: "0 auto 10px" }} />}
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            <CoinLogo coin={r.label} size={24} />
            <span style={{ fontFamily: UI, fontSize: 20, fontWeight: 700, color: BRIGHT, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
            {r.tag && <span className="nx-badge-pill" style={{ color: r.tag === "DIVERGENT" ? BRIGHT : MUTED }}>{TAG_TEXT[r.tag]}</span>}
            <button type="button" onClick={onClose} aria-label="Close" className="nx-hit" style={{ marginLeft: "auto", flexShrink: 0, width: 36, height: 36, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", color: FOG, cursor: "pointer" }}><X size={18} strokeWidth={2} aria-hidden="true" /></button>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 14px", marginTop: 8, fontFamily: MONO, fontSize: 12, color: MUTED, fontVariantNumeric: "tabular-nums" }}>
            <span style={{ whiteSpace: "nowrap" }}><b style={{ fontSize: 16, fontWeight: 600, color: r.past ? SIGNAL.watch : BRIGHT }}>{r.feeText}</b> per 8h</span>
            <span style={{ whiteSpace: "nowrap" }}>{r.paysText}{rank !== "—" ? ` · ${rank}` : ""}</span>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <button type="button" className="nx-pill-silver" onClick={onTrade} style={pill}>Trade {r.label}</button>
            {/* A high fee has another side to suggest (outlined in the Thesis Engine, never picked); any other coin asks you here. */}
            <button type="button" className="nx-pill-dark" aria-expanded={r.high ? undefined : asking} onClick={() => (r.high ? onCall() : setAsking((v) => !v))} style={pill}>Call</button>
          </div>
          {asking && (
            <div className="nx-fade-in" style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <button type="button" className="nx-pill-dark" onClick={() => onSide("LONG")} style={pill}>↑ Long</button>
              <button type="button" className="nx-pill-dark" onClick={() => onSide("SHORT")} style={pill}>↓ Short</button>
            </div>
          )}
          {r.fullRead && (
            <div role="group" aria-label="What to show" className="nx-seg" style={{ display: "flex", marginTop: 12 }}>
              {(["summary", "board"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} className="nx-seg-item nx-hit" onClick={() => show(v)} style={{ flex: 1, minHeight: 32 }}>{v === "summary" ? "Summary" : "Board"}</button>)}
            </div>
          )}
        </div>
        <div ref={body} style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", borderTop: `1px solid ${C.border}`, padding: isMobile ? "14px 16px 24px" : "18px 20px 24px" }}>
          {view === "board" && r.fullRead ? (
            <Suspense fallback={<div role="status" style={{ fontFamily: UI, fontSize: 13, color: MUTED }}>Loading the board…</div>}><FundingRead coin={r.key} onBack={() => show("summary")} embedded /></Suspense>
          ) : (
            <>
              {why && <p style={{ fontFamily: UI, fontSize: 13.5, color: FOG, lineHeight: 1.45, margin: "0 0 14px" }}>{why}</p>}
              <h3 style={head}>Expected range</h3>
              <ProjectionBand symbol={r.symbol} showLean={false} height={200} />
              <p style={{ fontFamily: UI, fontSize: 12, color: MUTED, lineHeight: 1.45, margin: "8px 0 18px" }}>{RANGE_NOTE}</p>
              <h3 style={{ ...head, marginBottom: 2 }}>The fee</h3>
              <dl style={{ margin: 0 }}>
                {lines.map((l) => (
                  <div key={l.label} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0", borderBottom: `1px solid ${C.border}` }}>
                    <dt style={{ fontFamily: UI, fontSize: 12.5, color: MUTED, flexShrink: 0 }}>{l.label}</dt>
                    <dd style={{ margin: 0, fontFamily: MONO, fontSize: 12, color: FOG, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{l.value}</dd>
                  </div>
                ))}
              </dl>
              <button type="button" className="nx-text-action" onClick={onOpen} style={{ marginTop: 10, minHeight: 40, padding: 0, fontFamily: UI, fontSize: 13, color: FOG, background: "none", border: "none", cursor: "pointer" }}>Everything on {r.label} →</button>
            </>
          )}
        </div>
      </div>
    </>, document.body);
}
