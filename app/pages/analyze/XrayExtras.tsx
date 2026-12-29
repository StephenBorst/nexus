// The X-Ray's empty page and its compare table (borst 2026-11-21).
//  • XrayHome: what's on the page before a wallet is pasted. Your recent X-rays and starred wallets (this device),
//    the wallets Smart Money watches ordered by stage then days watched (smartLayout.mjs, the board's own order),
//    and what an X-Ray reads. Every row is one tap to run it.
//  • XrayCompare: two wallets on the same grade, windows and copy gate (xrayCompare.mjs). The page hands in wallet A's
//    already-read side; B is read here. No winner, no combined score.
import { ArrowRight as LxArrowRight, X as LxX } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { C, MONO, UI } from "@/config/theme";
import { readRecent, RECENT_KEY, walletLabel } from "@/lib/xrayInput.mjs";
import {
  sortWallets, walletStage, signedNet, STAGE_WORD, STRIP_LINE,
  scoreMark, moneyRows, buildingLine, SCORE_LINE,
} from "@/lib/smartLayout.mjs";
import { compareRows, compareLine } from "@/lib/xrayCompare.mjs";
import { xraySummary } from "@/lib/xrayGrade.mjs";
import { fetchHLTape, fetchHLPositions } from "@/utils/hyperliquid";
import { pressKey } from "@/utils/a11y";
import { useIsMobile } from "@/pages/lab/useIsMobile";

const AGENT_API = "https://og.nexustradinglabs.com";
const WATCH_KEY = "nexus_sm_watchlist";
const { bright: BRIGHT, fog: FOG, muted: MUTED, faint: FAINT } = C.text;
const POS = C.pos, NEG = C.neg;

const eyebrow = { fontFamily: MONO, fontSize: 10, letterSpacing: "0.2em", color: FOG, textTransform: "uppercase" as const };
const sheen: CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const ago = (t: number) => {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
const usdFull = (v: number) => {
  const a = Math.abs(v);
  if (Math.round(a) === 0) return "$0";
  const s = a >= 1e6 ? `${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(a / 1e3).toFixed(1)}K` : `${Math.round(a)}`;
  return `${v < 0 ? "−" : "+"}$${s}`;
};
const usdAbs = (v: number) => {
  const a = Math.abs(v);
  if (Math.round(a) === 0) return "$0";
  return a >= 1e6 ? `$${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `$${(a / 1e3).toFixed(1)}K` : `$${Math.round(a)}`;
};

type Board = { source: "orderly" | "hl"; address: string; pnl: number }[];
type Track = Record<string, unknown>;
type HistoryTrack = Track & { curve?: number[]; winWindowRate?: number | null; building?: boolean };

function Row({ onClick, left, right, sub, selected }: { onClick: () => void; left: string; right?: string; sub?: string; selected?: boolean }) {
  return (
    <div role="button" tabIndex={0} aria-pressed={selected} onClick={onClick} onKeyDown={pressKey(onClick)}
      style={{
        display: "flex", alignItems: "baseline", gap: 10, padding: "10px 12px",
        borderBottom: `1px solid ${C.border}`,
        borderLeft: selected ? `2px solid ${C.accent}` : "2px solid transparent",
        background: selected ? "rgba(255,255,255,0.04)" : "transparent",
        cursor: "pointer", minHeight: 44, boxSizing: "border-box",
      }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontFamily: MONO, fontSize: 12, color: BRIGHT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{left}</div>
        {sub && <div style={{ fontFamily: UI, fontSize: 12, color: FOG, marginTop: 3, lineHeight: 1.45 }}>{sub}</div>}
      </div>
      {right && <span style={{ fontFamily: UI, fontSize: 12, color: FOG, flexShrink: 0, whiteSpace: "nowrap" }}>{right}</span>}
      <span aria-hidden style={{ color: selected ? BRIGHT : MUTED, flexShrink: 0 }}><LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></span>
    </div>
  );
}

function Box({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="nx-obsidian nx-xray-box" style={{ overflow: "hidden", minWidth: 0 }}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
      <div style={{ padding: "12px 12px 10px", borderBottom: `1px solid ${C.border}` }}>
        <div style={eyebrow}>{title}</div>
        {note && <div style={{ fontFamily: UI, fontSize: 12, color: FOG, marginTop: 5, lineHeight: 1.45 }}>{note}</div>}
      </div>
      {children}
    </section>
  );
}

const READS = [
  { t: "The record, by window", d: "24H · 7D · 30D · ALL from the Hyperliquid tape. A window counts only once it has enough closed positions (5 / 10 / 20 / 20). One closed in many pieces counts once." },
  { t: "The watched record", d: "Realized P&L snapshotted daily from the day we start watching. Lifetime totals flatter; this can’t be back-filled." },
  { t: "Open positions", d: "Both venues. Leverage and liquidation as Hyperliquid reports them; Orderly’s indexer has neither, so they stay blank." },
  { t: "The copy gate", d: "Copy opens only when the 30D record or a 20-day watched record is net positive, and nothing on record says otherwise." },
];

function HowGradesAccordion() {
  const [open, setOpen] = useState(false);
  return (
    <div className="nx-obsidian" style={{ overflow: "hidden" }}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        style={{
          width: "100%", minHeight: 44, display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "10px 12px", background: "none", border: "none", cursor: "pointer", color: BRIGHT,
          fontFamily: UI, fontSize: 13, fontWeight: 600, textAlign: "left" }}
      >
        <span>How X-Ray works <span style={{ color: FOG, fontSize: 11 }}>{open ? "▴" : "▾"}</span></span>
        <span style={{ fontFamily: MONO, fontSize: 10, color: FOG, letterSpacing: "0.1em" }}>4 CRITERIA</span>
      </button>
      {open && (
        <div style={{ padding: "4px 12px 10px", borderTop: `1px solid ${C.border}` }}>
          {READS.map((r) => (
            <div key={r.t} style={{ padding: "8px 0", borderBottom: `1px solid ${C.border}` }}>
              <div style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, color: BRIGHT }}>{r.t}</div>
              <div style={{ fontFamily: UI, fontSize: 12, color: FOG, marginTop: 3, lineHeight: 1.5 }}>{r.d}</div>
            </div>
          ))}
          <div style={{ fontFamily: UI, fontSize: 11.5, color: FOG, paddingTop: 8, lineHeight: 1.5 }}>
            Paste a 0x address or an ENS name. Public data only: nothing to connect, nothing signed.
          </div>
        </div>
      )}
    </div>
  );
}

function HowGradesStrip() {
  return (
    <section className="nx-obsidian" aria-label="How X-Ray works" style={{ overflow: "hidden" }}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "11px 16px", borderBottom: `1px solid ${C.border}` }}>
        <span style={eyebrow}>How X-Ray works</span>
        <span style={{ fontFamily: UI, fontSize: 12, color: FOG }}>4 criteria · Public data only — nothing to connect, nothing signed.</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
        {READS.map((r, idx) => (
          <div key={r.t} style={{ padding: "12px 16px", borderLeft: idx > 0 ? `1px solid ${C.border}` : "none", minWidth: 0 }}>
            <div style={{ fontFamily: MONO, fontSize: 10, color: MUTED, letterSpacing: "0.14em", marginBottom: 4 }}>0{idx + 1}</div>
            <div style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, color: BRIGHT, marginBottom: 4 }}>{r.t}</div>
            <div style={{ fontFamily: UI, fontSize: 12, color: FOG, lineHeight: 1.5 }}>{r.d}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function PreviewSparkline({ data, net }: { data: number[] | null; net: number | null }) {
  const w = 480, h = 68, pad = 5;
  if (!data || data.length < 2) {
    return (
      <div style={{ height: h, display: "flex", alignItems: "center", justifyContent: "center", border: `1px solid ${C.border}`, borderRadius: 12, background: C.inset, fontFamily: MONO, fontSize: 11, color: MUTED }}>
        {data === null ? "loading equity curve…" : "curve starts after 2 daily snapshots"}
      </div>
    );
  }
  const min = Math.min(0, ...data), max = Math.max(0, ...data);
  const range = max - min || 1;
  const x = (i: number) => pad + (i / (data.length - 1)) * (w - 2 * pad);
  const y = (v: number) => pad + (1 - (v - min) / range) * (h - 2 * pad);
  const path = data.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const zeroY = y(0);
  const isFlat = net == null || Math.round(net) === 0;
  const stroke = isFlat ? FOG : net > 0 ? POS : NEG;
  return (
    <div style={{ height: h, border: `1px solid ${C.border}`, borderRadius: 12, background: C.inset, overflow: "hidden" }}>
      <svg width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ display: "block", height: h }}>
        <line x1={pad} x2={w - pad} y1={zeroY} y2={zeroY} stroke={C.borderStrong} strokeWidth="1" strokeDasharray="3 4" />
        <path d={path} fill="none" stroke={stroke} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
    </div>
  );
}

function XrayPreviewCard({ address, source, tk, hist, histLoading, onOpen, emptyText }: {
  address: string | null;
  source?: "hl" | "orderly";
  tk: Track | null;
  hist: HistoryTrack | null;
  histLoading: boolean;
  onOpen: (address: string) => void;
  emptyText?: string;
}) {
  if (!address) {
    return (
      <section className="nx-obsidian nx-xray-preview" aria-label="X-Ray preview" style={{ padding: 20, minHeight: 332, display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <span aria-hidden className="nx-sheen-panel" style={sheen} />
        <div style={{ ...eyebrow, marginBottom: 8 }}>X-Ray preview</div>
        <div style={{ fontFamily: UI, fontSize: 13.5, color: FOG, lineHeight: 1.6, maxWidth: 420 }}>
          {emptyText || "Reading the top watched wallet…"}
        </div>
      </section>
    );
  }

  const merged = (hist && !hist.building ? { ...tk, ...hist } : tk) as Track | null;
  const stage = walletStage(merged) as keyof typeof STAGE_WORD;
  const net = typeof merged?.netRealized === "number" ? merged.netRealized : null;
  const isFlat = net == null || Math.round(net) === 0;
  const netColor = isFlat ? BRIGHT : net > 0 ? POS : NEG;
  const gDays = typeof merged?.gradedWindows === "number" ? merged.gradedWindows : 0;
  const wDays = typeof merged?.winWindows === "number" ? merged.winWindows : 0;
  const lDays = typeof merged?.lossWindows === "number" ? merged.lossWindows : Math.max(0, gDays - wDays);
  const fDays = Math.max(0, gDays - wDays - lDays);
  const winRate = gDays > 0 ? Math.round((wDays / gDays) * 100) : null;
  const maxDd = typeof merged?.maxDrawdown === "number" ? merged.maxDrawdown : null;
  const daysTracked = typeof merged?.daysTracked === "number" ? merged.daysTracked : null;
  const mark = scoreMark(merged);
  const mRows = moneyRows(merged) as { key: string; label: string; value: string; money: number | null; note: string | null }[];
  const curve = histLoading ? null : (Array.isArray(hist?.curve) ? hist.curve : []);
  const venueLabel = source === "hl" ? "Hyperliquid" : source === "orderly" ? "Orderly" : merged?.venue === "hl" ? "Hyperliquid" : merged?.venue === "orderly" ? "Orderly" : "Public tape";

  // Proportional day tape (up to 16 crisp segments reflecting actual green / red / flat share)
  const totalSlots = Math.max(gDays, 4);
  const slots = gDays > 0
    ? Array.from({ length: Math.min(gDays, 24) }, (_, i) => {
        const wCut = Math.round((wDays / gDays) * Math.min(gDays, 24));
        const lCut = wCut + Math.round((lDays / gDays) * Math.min(gDays, 24));
        return i < wCut ? POS : i < lCut ? NEG : MUTED;
      })
    : Array.from({ length: totalSlots }, () => null);

  return (
    <section className="nx-obsidian nx-fade-in nx-xray-preview nx-xray-full" key={address} aria-label="X-Ray preview" style={{ padding: 20, minHeight: 332, display: "flex", flexDirection: "column", gap: 16 }}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />

      {/* Header: eyebrow, stage badge (monochrome), address */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ ...eyebrow, marginBottom: 6 }}>X-Ray preview · {venueLabel}</div>
          <div style={{ fontFamily: MONO, fontSize: 16, fontWeight: 700, color: BRIGHT, letterSpacing: "-0.01em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {short(address)}
          </div>
          <div style={{ fontFamily: UI, fontSize: 12, color: FOG, marginTop: 3 }}>
            {daysTracked != null ? `${daysTracked}d watched` : buildingLine(merged)}
            {gDays > 0 ? ` · ${gDays} watched ${gDays === 1 ? "day" : "days"}` : ""}
          </div>
        </div>
        <span style={{
          flexShrink: 0, fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", textTransform: "uppercase",
          color: BRIGHT, border: `1px solid ${C.borderStrong}`, borderRadius: 9999, padding: "4px 10px",
          background: C.inset, whiteSpace: "nowrap",
        }}>
          {STAGE_WORD[stage]}
        </span>
      </div>

      {/* Headline realized PnL + split */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "6px 16px" }}>
        <div>
          <div style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.14em", color: FOG, textTransform: "uppercase" }}>Realized P&amp;L · since first read</div>
          <div style={{ fontFamily: MONO, fontSize: 30, fontWeight: 700, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums", color: netColor, lineHeight: 1.15, marginTop: 2 }}>
            {net != null ? usdFull(net) : "—"}
          </div>
        </div>
        {mRows.length > 1 && (
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
            {mRows.filter((r) => r.key !== "total").map((r) => (
              <div key={r.key}>
                <div style={{ fontFamily: MONO, fontSize: 9, letterSpacing: "0.1em", color: MUTED, textTransform: "uppercase" }}>{r.label}</div>
                <div style={{ fontFamily: MONO, fontSize: 13, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: r.money == null ? FOG : r.money > 0 ? POS : r.money < 0 ? NEG : BRIGHT, marginTop: 1 }}>
                  {r.value}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Equity curve sparkline */}
      <PreviewSparkline data={curve} net={net} />

      {/* Win / green-day tape */}
      <div>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
          <span style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.14em", color: FOG, textTransform: "uppercase" }}>Win / green-day tape</span>
          <span style={{ fontFamily: MONO, fontSize: 11, color: FOG, fontVariantNumeric: "tabular-nums" }}>
            {gDays > 0 ? `${wDays} green · ${lDays} red${fDays > 0 ? ` · ${fDays} flat` : ""}` : buildingLine(merged)}
          </span>
        </div>
        <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
          {slots.map((col, idx) => (
            <div key={idx} style={{ flex: 1, height: 8, borderRadius: 2, background: col || "transparent", border: col ? "none" : `1px solid ${C.border}` }} />
          ))}
        </div>
      </div>

      {/* Key grade summary */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
        <div>
          <div style={{ fontFamily: MONO, fontSize: 9, letterSpacing: "0.12em", color: FOG, textTransform: "uppercase" }}>Consistency</div>
          <div style={{ fontFamily: MONO, fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: mark ? BRIGHT : FOG, marginTop: 2 }}>
            {mark ? `${mark.score}` : "—"}
            {mark && <span style={{ fontSize: 11, fontWeight: 400, color: MUTED }}>/100</span>}
          </div>
          {mark && (
            <div aria-hidden style={{ position: "relative", height: 4, borderRadius: 2, background: C.border, marginTop: 6 }}>
              {mark.ticks.map((tkVal) => (
                <div key={tkVal} style={{ position: "absolute", left: `${tkVal}%`, top: -1, width: 1, height: 6, background: C.borderStrong }} />
              ))}
              <div style={{ position: "absolute", left: `calc(${mark.pos}% - 3px)`, top: -1, width: 6, height: 6, borderRadius: "50%", background: BRIGHT }} />
            </div>
          )}
        </div>
        <div>
          <div style={{ fontFamily: MONO, fontSize: 9, letterSpacing: "0.12em", color: FOG, textTransform: "uppercase" }}>Green days</div>
          <div style={{ fontFamily: MONO, fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: winRate != null ? BRIGHT : FOG, marginTop: 2 }}>
            {winRate != null ? `${winRate}%` : "—"}
          </div>
          <div style={{ fontFamily: UI, fontSize: 11, color: MUTED, marginTop: 3 }}>
            {gDays > 0 ? `${wDays} of ${gDays} watched` : "unscored"}
          </div>
        </div>
        <div>
          <div style={{ fontFamily: MONO, fontSize: 9, letterSpacing: "0.12em", color: FOG, textTransform: "uppercase" }}>Max drawdown</div>
          <div style={{ fontFamily: MONO, fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: maxDd == null ? FOG : Math.round(maxDd) > 0 ? NEG : BRIGHT, marginTop: 2 }}>
            {maxDd == null ? "—" : Math.round(maxDd) > 0 ? `−${usdAbs(maxDd)}` : "$0"}
          </div>
          <div style={{ fontFamily: UI, fontSize: 11, color: MUTED, marginTop: 3 }}>realized peak dip</div>
        </div>
      </div>

      {/* Honesty line + primary CTA */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, paddingTop: 4, marginTop: "auto" }}>
        <div style={{ fontFamily: UI, fontSize: 11.5, color: FOG, lineHeight: 1.45, minWidth: 0 }}>
          {SCORE_LINE}
        </div>
        <button
          type="button"
          className="nx-pill-silver"
          onClick={() => onOpen(address)}
          style={{
            flexShrink: 0, minHeight: 40, padding: "9px 18px", borderRadius: 9999,
            fontFamily: UI, fontSize: 13, fontWeight: 600, color: BRIGHT, cursor: "pointer", whiteSpace: "nowrap",
          }}
        >
          Open full X-Ray
        </button>
      </div>
    </section>
  );
}

export function XrayHome({ onPick }: { onPick: (address: string, name?: string) => void }) {
  const isMobile = useIsMobile();
  const desk = !useIsMobile(1024);
  const previewRef = useRef<HTMLDivElement>(null);
  const [recent] = useState(() => { try { return readRecent(localStorage.getItem(RECENT_KEY)); } catch { return []; } });
  const [starred] = useState<string[]>(() => {
    try { const v = JSON.parse(localStorage.getItem(WATCH_KEY) || "[]"); return Array.isArray(v) ? v.filter((a) => /^0x[0-9a-fA-F]{40}$/.test(a)).slice(0, 8) : []; } catch { return []; }
  });
  const [board, setBoard] = useState<Board | null>(null);
  const [tracked, setTracked] = useState<Record<string, Track>>({});
  const [boardFailed, setBoardFailed] = useState(false);
  const [selectedAddr, setSelectedAddr] = useState<string | null>(null);
  const [histState, setHistState] = useState<{ addr: string | null; track: HistoryTrack | null; loading: boolean }>({ addr: null, track: null, loading: false });
  const histCache = useRef<Record<string, HistoryTrack | "none">>({});

  useEffect(() => {
    let off = false;
    fetch(`${AGENT_API}/smart/board`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        if (off) return;
        const t: Board = Array.isArray(d?.traders) ? d.traders.filter((x: { address?: string }) => /^0x[0-9a-fA-F]{40}$/.test(String(x?.address))) : [];
        setBoard(t);
        const addrs = [...new Set(t.map((x) => x.address.toLowerCase()))].slice(0, 60);
        if (addrs.length) fetch(`${AGENT_API}/smart/xray/tracked?addresses=${addrs.join(",")}`).then((r) => r.json())
          .then((x) => { if (!off && x?.tracked) setTracked(x.tracked); }).catch(() => {});
      })
      .catch(() => { if (!off) setBoardFailed(true); });
    return () => { off = true; };
  }, []);

  const watched = useMemo(() => (board ? (sortWallets(board, tracked) as Board).slice(0, 8) : []), [board, tracked]);

  // Desktop auto-loads the top watched wallet into the preview card so there is never a dead void.
  const activeAddr = useMemo(() => {
    if (isMobile) return null;
    if (selectedAddr) {
      const low = selectedAddr.toLowerCase();
      if (watched.some((w) => w.address.toLowerCase() === low) || starred.some((s) => s.toLowerCase() === low)) return selectedAddr;
    }
    return watched[0]?.address ?? starred[0] ?? null;
  }, [isMobile, selectedAddr, watched, starred]);

  const activeEntry = useMemo(() => {
    if (!activeAddr) return null;
    return watched.find((w) => w.address.toLowerCase() === activeAddr.toLowerCase()) ?? null;
  }, [activeAddr, watched]);

  useEffect(() => {
    if (!activeAddr || isMobile) return;
    const key = activeAddr.toLowerCase();
    const cached = histCache.current[key];
    if (cached) {
      setHistState({ addr: key, track: cached === "none" ? null : cached, loading: false });
      return;
    }
    let off = false;
    setHistState({ addr: key, track: null, loading: true });
    fetch(`${AGENT_API}/smart/xray/history?address=${encodeURIComponent(activeAddr)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        const tr: HistoryTrack | null = d?.track ? (d.track as HistoryTrack) : null;
        histCache.current[key] = tr ?? "none";
        if (!off) setHistState({ addr: key, track: tr, loading: false });
      })
      .catch(() => {
        histCache.current[key] = "none";
        if (!off) setHistState({ addr: key, track: null, loading: false });
      });
    return () => { off = true; };
  }, [activeAddr, isMobile]);

  const handleRowPick = (addr: string) => {
    if (isMobile) onPick(addr);
    else {
      setSelectedAddr(addr);
      // Desktop: the preview sits at the bottom, so a pick brings it into view.
      if (desk) requestAnimationFrame(() => previewRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    }
  };

  const preview = (
    <XrayPreviewCard
        address={activeAddr}
        source={activeEntry?.source}
        tk={activeAddr ? (tracked[activeAddr.toLowerCase()] ?? null) : null}
        hist={activeAddr && histState.addr === activeAddr.toLowerCase() ? histState.track : null}
        histLoading={!!activeAddr && (histState.addr !== activeAddr.toLowerCase() || histState.loading)}
        onOpen={(a) => onPick(a)}
        emptyText={boardFailed ? "The Smart Money board is unread right now. Paste any 0x address or ENS name above to run a full X-Ray." : undefined}
      />
  );

  return (
    <div className="nx-fade-in" style={{ display: "flex", flexDirection: "column", gap: 14, marginTop: 6 }}>
      {recent.length > 0 && (
        <div className="nx-obsidian" style={{ padding: "8px 12px" }}>
          <span aria-hidden className="nx-sheen-panel" style={sheen} />
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
            <span style={eyebrow}>YOUR RECENT X-RAYS</span>
            <span style={{ fontFamily: UI, fontSize: 10, color: FOG }}>On this device</span>
          </div>
          <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2, whiteSpace: "nowrap" }}>
            {recent.map((r) => (
              <button
                key={r.address}
                type="button"
                onClick={() => onPick(r.address, r.name)}
                className="nx-btn"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "5px 10px",
                  minHeight: isMobile ? 44 : undefined,
                  borderRadius: 9999,
                  border: `1px solid ${C.border}`,
                  background: C.surfaceAlt,
                  color: BRIGHT,
                  fontSize: 11.5,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                <span>{walletLabel(r)}</span>
                {r.at && <span style={{ color: FOG, fontSize: 10 }}>{ago(r.at)}</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Workspace: Wallets we watch on the left, live Obsidian Mercury X-Ray preview on the right (desktop). */}
      <div className="nx-xray-home" style={{ display: "grid", gridTemplateColumns: isMobile || desk ? "minmax(0, 1fr)" : "minmax(0, 0.92fr) minmax(0, 1.08fr)", gap: 14, alignItems: "start" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          <Box title="Wallets we watch" note={`${STRIP_LINE} Ordered by stage, then days watched.`}>
            {board === null && !boardFailed && <div style={{ padding: 12, fontFamily: MONO, fontSize: 11, color: FOG }}>reading the Smart Money board…</div>}
            {boardFailed && <div style={{ padding: 12, fontFamily: UI, fontSize: 12.5, color: FOG }}>The Smart Money board is unread right now. Paste a wallet above.</div>}
            {watched.map((t) => {
              const tk = tracked[t.address.toLowerCase()];
              const stage = walletStage(tk) as keyof typeof STAGE_WORD;
              const net = typeof tk?.netRealized === "number" ? tk.netRealized : null;
              const gDays = typeof tk?.gradedWindows === "number" ? tk.gradedWindows : 0;
              const wDays = typeof tk?.winWindows === "number" ? tk.winWindows : 0;
              // Without the served count, a non-green day stays red as before.
              const lDays = typeof tk?.lossWindows === "number" ? tk.lossWindows : gDays - wDays;
              const pips = Array.from({ length: 5 }, (_, i) => {
                if (i < wDays) return POS;
                if (i < wDays + lDays) return NEG;
                if (i < gDays) return MUTED; // a flat day is not a losing one
                return null; // uncompleted day: border
              });
              const netStr = signedNet(net);
              const isSelected = !isMobile && !!activeAddr && activeAddr.toLowerCase() === t.address.toLowerCase();

              return (
                <div key={t.address} role="button" tabIndex={0} className="nx-xray-wallet"
                  aria-label={isMobile ? `Open ${short(t.address)}` : `Preview ${short(t.address)}`}
                  aria-pressed={!isMobile ? isSelected : undefined}
                  onClick={() => handleRowPick(t.address)}
                  onKeyDown={pressKey(() => handleRowPick(t.address))}
                  style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10,
                    padding: "10px 12px", borderBottom: `1px solid ${C.border}`,
                    borderLeft: isSelected ? `2px solid ${C.accent}` : "2px solid transparent",
                    background: isSelected ? "rgba(255,255,255,0.04)" : "transparent",
                    cursor: "pointer", minHeight: 48, boxSizing: "border-box",
                    transition: "background-color 140ms ease, border-color 140ms ease",
                  }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontFamily: MONO, fontSize: 12, color: BRIGHT, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {short(t.address)} <span style={{ color: FOG, fontSize: 11 }}>· {t.source === "hl" ? "Hyperliquid" : "Orderly"}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
                      <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
                        {pips.map((col, idx) => (
                          <div key={idx} style={{ width: 10, height: 4, borderRadius: 1, background: col || "transparent", border: col ? "none" : `1px solid ${C.border}` }} />
                        ))}
                      </div>
                      <span style={{ fontFamily: UI, fontSize: 11, color: FOG }}>
                        {gDays > 0 ? `${wDays}/${gDays}d green` : "building"} · {STAGE_WORD[stage]}
                      </span>
                    </div>
                  </div>
                  {netStr && (
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div style={{ fontFamily: MONO, fontSize: 13, fontWeight: 700, fontVariantNumeric: "tabular-nums", color: netStr === "0" ? BRIGHT : net != null && net > 0 ? POS : NEG }}>{netStr}</div>
                      <div style={{ fontFamily: UI, fontSize: 10, color: MUTED }}>realized</div>
                    </div>
                  )}
                  <span aria-hidden style={{ color: isSelected ? BRIGHT : MUTED, flexShrink: 0 }}>
                    <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 2 }} />
                  </span>
                </div>
              );
            })}
          </Box>
          {starred.length > 0 && (
            <Box title="Wallets you starred" note="Your Smart Money watchlist on this device.">
              {starred.map((a) => (
                <Row key={a} onClick={() => handleRowPick(a)} left={short(a)} selected={!isMobile && !!activeAddr && activeAddr.toLowerCase() === a.toLowerCase()} />
              ))}
            </Box>
          )}
        </div>

        {!isMobile && !desk && preview}
      </div>

      {/* Below the workspace: compact 4-column strip on desktop, tight accordion on mobile. */}
      {isMobile ? <HowGradesAccordion /> : <HowGradesStrip />}
      {desk && <div ref={previewRef}>{preview}</div>}
    </div>
  );
}

// ── Compare ──────────────────────────────────────────────────────────────────
export type CompareSide = {
  unread?: boolean;
  grades: Record<string, unknown> | null;
  track: unknown;
  gate: { pass: boolean; reasons: string[] } | null;
  hlLifetime: number | null;
  orderlyRealized: number | null;
  openPositions: number | null;
};

/** Read wallet B the way the page reads A: HL tape + Orderly indexer + the watched record, each fail-soft. */
async function readSide(addr: string): Promise<CompareSide> {
  const now = Date.now();
  const [hl, ord, hist, pos] = await Promise.allSettled([
    fetchHLTape(addr),
    fetch(`${AGENT_API}/smart/xray?address=${encodeURIComponent(addr)}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))),
    fetch(`${AGENT_API}/smart/xray/history?address=${encodeURIComponent(addr)}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))),
    fetchHLPositions(addr),
  ]);
  if (hl.status === "rejected" && ord.status === "rejected") return { unread: true, grades: null, track: null, gate: null, hlLifetime: null, orderlyRealized: null, openPositions: null };
  const track = hist.status === "fulfilled" && hist.value?.track ? hist.value.track : null;
  // The page's own read of wallet A, on wallet B.
  const sum = xraySummary({
    fills: hl.status === "fulfilled" ? hl.value.fills : [], completeFrom: hl.status === "fulfilled" && hl.value.truncated ? hl.value.oldestTs : null, track, now });
  const ox = ord.status === "fulfilled" ? ord.value : null;
  const orOpen = ox?.venues ? ox.venues.reduce((n: number, v: { openPositions?: number }) => n + (Number(v.openPositions) || 0), 0) : 0;
  return {
    grades: sum.grades as CompareSide["grades"],
    track,
    gate: sum.gate,
    hlLifetime: sum.lifetime,
    orderlyRealized: ox && ox.venues?.length ? Number(ox.totalRealized) || 0 : null,
    openPositions: pos.status === "fulfilled" ? pos.value.positions.length + orOpen : null };
}

export function XrayCompare({ a, aLabel, b, bLabel, onClose, onOpen }: {
  a: CompareSide; aLabel: string; b: string; bLabel: string; onClose: () => void; onOpen: (address: string) => void;
}) {
  const isMobile = useIsMobile();
  const [side, setSide] = useState<CompareSide | null>(null);
  useEffect(() => {
    let off = false;
    setSide(null);
    readSide(b).then((s) => { if (!off) setSide(s); }).catch(() => { if (!off) setSide({ unread: true, grades: null, track: null, gate: null, hlLifetime: null, orderlyRealized: null, openPositions: null }); });
    return () => { off = true; };
  }, [b]);
  const rows = compareRows(a, side ?? { unread: true }) as { key: string; label: string; note?: string; a: { text: string; tone: string | null }; b: { text: string; tone: string | null } }[];
  const color = (t: string | null) => (t === "pos" ? POS : t === "neg" ? NEG : t === "muted" ? MUTED : BRIGHT);
  const cell = (c: { text: string; tone: string | null }, loading: boolean) => (
    <span style={{ fontFamily: MONO, fontSize: 12, color: loading ? FAINT : color(c.tone), lineHeight: 1.45, overflowWrap: "anywhere" }}>{loading ? "reading…" : c.text}</span>
  );
  return (
    <div className="nx-obsidian nx-fade-in" style={{ padding: isMobile ? "14px 14px 12px" : "16px 18px 14px", marginBottom: 22 }}>
      <span aria-hidden className="nx-sheen-panel" style={sheen} />
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={eyebrow}>Side by side · same measures, same windows</div>
        <button type="button" onClick={onClose} style={{ background: "none", border: "none", color: MUTED, fontFamily: UI, fontSize: 12.5, cursor: "pointer", padding: "6px 0", minHeight: 32 }}>Close compare <LxX size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "160px minmax(0,1fr) minmax(0,1fr)", gap: "0 14px" }}>
        {!isMobile && <span />}
        <span style={{ fontFamily: MONO, fontSize: 11, color: BRIGHT, paddingBottom: 8, overflowWrap: "anywhere" }}>{aLabel}</span>
        <button type="button" onClick={() => onOpen(b)} title="Open this wallet’s full X-Ray"
          style={{ textAlign: "left", background: "none", border: "none", padding: "0 0 8px", cursor: "pointer", fontFamily: UI, fontSize: 12, color: BRIGHT, overflowWrap: "anywhere" }}>{bLabel} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button>
        {rows.map((r) => (
          <div key={r.key} style={{ display: "contents" }}>
            {isMobile
              ? <div style={{ gridColumn: "1 / -1", fontFamily: UI, fontSize: 11.5, color: MUTED, paddingTop: 10, borderTop: `1px solid ${C.border}` }}>{r.label}{r.note ? ` · ${r.note}` : ""}</div>
              : <span style={{ fontFamily: UI, fontSize: 12.5, color: FOG, padding: "9px 0", borderTop: `1px solid ${C.border}` }}>{r.label}{r.note && <span style={{ color: MUTED }}> · {r.note}</span>}</span>}
            <span style={{ padding: isMobile ? "4px 0 6px" : "9px 0", borderTop: isMobile ? "none" : `1px solid ${C.border}` }}>{cell(r.a, false)}</span>
            <span style={{ padding: isMobile ? "4px 0 6px" : "9px 0", borderTop: isMobile ? "none" : `1px solid ${C.border}` }}>{cell(r.b, side === null)}</span>
          </div>
        ))}
      </div>
      <div style={{ fontFamily: UI, fontSize: 13, color: FOG, marginTop: 12 }}>{side === null ? "Reading the second wallet…" : compareLine(a, side, aLabel, bLabel)}</div>
    </div>
  );
}
