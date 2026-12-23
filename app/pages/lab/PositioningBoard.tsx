import { ArrowRight as LxArrowRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SectionHeader } from "./components";
import { useIsMobile } from "./useIsMobile";
import { handOffCall } from "@/lib/callHandoff";
import { useLiveRows } from "@/hooks/useLivePrices";
import { fusePositioning, positioningRead } from "@/lib/positioning.mjs";
import type { ProcessedTrade } from "./types";
import { C, SIGNAL } from "@/config/theme";
import { coinLabel, resolvePerpSymbol } from "@/lib/ticker.mjs";

// ── POSITIONING — the crowd (funding) fused with the smart money (wallets) ────
// Phase 2 of the OBSERVE re-slice. Leads the Smart Money tab: one read per coin that
// joins where the CROWD is over-extended (funding-fade, from /intel/mispriced) with where
// the SHARP wallets are positioned (/smart/board). CONFLUENCE (shown "SAME WAY") = both point the same way;
// SPLIT = the smart money is with the crowd. Two inputs; their agreement is not graded, so the board never calls it
// conviction or better odds (Lab pass 2026-11-28). Sides in ink. Fail-soft + sparse at cold-start.

const AGENT_API = "https://og.nexustradinglabs.com";
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const BONE = "#ededf0", FOG = "#a1a1aa", MUTED = "#71717a", FAINT = "#52525b";
const WATCH = "#e0a458", BORDER = "#232327";

type MispricedMkt = { coin?: string; symbol?: string; direction: "LONG" | "SHORT" | "NONE"; status: string; fundingAnnualPct: number; edge: number };
type SmTrader = { address: string; positions: { coin?: string; sym?: string | null; side: "LONG" | "SHORT"; szUsd: number }[] };
type Fused = {
  coin: string; verdict: "CONFLUENCE" | "SPLIT" | "CROWD" | "SMART"; crowdFade: "LONG" | "SHORT" | null;
  smartSide: "LONG" | "SHORT" | null; fundingAnnualPct: number | null; edge: number; smartTraders: number; smartNetUsd: number;
};

const bare = (s: string) => String(s || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
// A side is not money: ink (green/red is P&L and price only).
const dirColor = (d: string | null) => (d ? BONE : MUTED);
const verdictStyle: Record<string, { label: string; color: string; bg: string }> = {
  CONFLUENCE: { label: "SAME WAY", color: BONE, bg: "#1a1a1e" },
  SPLIT: { label: "SPLIT", color: WATCH, bg: SIGNAL.watchBg },
  CROWD: { label: "FUNDING ONLY", color: FOG, bg: "#141416" },
  SMART: { label: "WALLETS ONLY", color: FOG, bg: "#141416" },
};

export function PositioningBoard({ trades, onClose }: { trades?: ProcessedTrade[]; onClose?: () => void } = {}) {
  const [mispriced, setMispriced] = useState<MispricedMkt[] | null>(null);
  const [board, setBoard] = useState<SmTrader[] | null>(null);
  const [mineOnly, setMineOnly] = useState(false);
  const navigate = useNavigate();
  const liveRows = useLiveRows();
  const isMobile = useIsMobile();

  // Your realized record per coin (for the "your edge" filter + per-row tag). Net overall
  // and per side, so we can tell whether the row's actionable direction is a side you win on.
  const recordByCoin = useMemo(() => {
    const m = new Map<string, { net: number; n: number; wins: number; longNet: number; shortNet: number }>();
    for (const t of trades || []) {
      const c = bare(t.symbol);
      const e = m.get(c) || { net: 0, n: 0, wins: 0, longNet: 0, shortNet: 0 };
      e.net += t.pnl; e.n += 1; if (t.pnl > 0) e.wins += 1;
      const side = (t.direction || t.side);
      if (side === "LONG") e.longNet += t.pnl; else if (side === "SHORT") e.shortNet += t.pnl;
      m.set(c, e);
    }
    return m;
  }, [trades]);

  useEffect(() => {
    let off = false;
    const load = () => {
      fetch(`${AGENT_API}/intel/mispriced`).then((r) => r.json()).then((d) => { if (!off) setMispriced(Array.isArray(d?.markets) ? d.markets : []); }).catch(() => { if (!off) setMispriced([]); });
      fetch(`${AGENT_API}/smart/board`).then((r) => r.json()).then((d) => { if (!off) setBoard(Array.isArray(d?.traders) ? d.traders : []); }).catch(() => { if (!off) setBoard([]); });
    };
    load();
    const iv = setInterval(load, 60_000);
    return () => { off = true; clearInterval(iv); };
  }, []);

  const rows = useMemo<Fused[]>(
    () => (mispriced && board ? (fusePositioning(mispriced, board) as Fused[]) : []),
    [mispriced, board],
  );
  const loading = mispriced === null || board === null;
  // "Your edge" — you've traded this coin (≥2) and you're net-positive on it, or on the
  // very side the read favors. Turns the board from "the market" into "the market, for you".
  const actionableSide = (r: Fused): "LONG" | "SHORT" | null => (r.verdict === "SMART" ? r.smartSide : r.crowdFade);
  const isMine = useMemo(() => (r: Fused) => {
    const rec = recordByCoin.get(r.coin);
    if (!rec || rec.n < 2) return false;
    const side = actionableSide(r);
    const sideNet = side === "LONG" ? rec.longNet : side === "SHORT" ? rec.shortNet : 0;
    return rec.net > 0 || sideNet > 0;
  }, [recordByCoin]);
  const mineCount = useMemo(() => rows.filter(isMine).length, [rows, isMine]);

  // Lead with the reads that have both inputs; keep a few singles for context. In
  // MY MARKETS mode, show every row where your own record is positive.
  const shown = useMemo(() => {
    if (mineOnly) return rows.filter(isMine);
    const both = rows.filter((r) => r.verdict === "CONFLUENCE" || r.verdict === "SPLIT");
    const singles = rows.filter((r) => r.verdict === "CROWD" || r.verdict === "SMART");
    return [...both, ...singles.slice(0, Math.max(0, 8 - both.length))].slice(0, 8);
  }, [rows, mineOnly, isMine]);

  // Crowd vs smart money → the Thesis Engine as a link (callLink.mjs, borst 2026-12-05): the fade's side as a SUGGESTION
  // (outlined there, the trader commits it), the two inputs as facts for "Started from". It used to write our sentence
  // into the trader's note. Agreement between the inputs is still not graded, and the line says only the numbers.
  const draftFade = (r: Fused) => {
    if (!r.crowdFade) return;
    handOffCall(resolvePerpSymbol(r.coin, Object.keys(liveRows || {})), r.crowdFade, navigate, "crowd-smart", {
      chosen: false,
      facts: { f: r.fundingAnnualPct != null ? Math.round(r.fundingAnnualPct * 10) / 10 : null, fade: r.crowdFade, s: r.smartSide ? r.smartTraders : null, ss: r.smartSide },
    });
  };

  const confluence = shown.filter((r) => r.verdict === "CONFLUENCE").length;

  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0, flex: 1 }}>
          <SectionHeader
            eyebrow="POSITIONING"
            title="Crowd vs. smart money"
            note={confluence > 0 ? `${confluence} SAME WAY` : "FUNDING VS WALLETS"}
          />
        </div>
        {onClose && (
          <button type="button" onClick={onClose} className="nx-text-action"
            style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, background: "none", border: "none", padding: 0, marginTop: 2, cursor: "pointer", flexShrink: 0 }}>Close</button>
        )}
      </div>
      <div style={{ fontFamily: UI, fontSize: isMobile ? 12.5 : 13.5, color: FOG, lineHeight: 1.5, maxWidth: 640, marginBottom: isMobile ? 10 : 14 }}>
        {isMobile
          ? "Where the crowd is stretched vs. where sharp wallets sit."
          : <>Two boards, one read. The funding board says where the <b style={{ color: BONE }}>crowd</b> is over-extended and which way to fade it; the sharp wallets say where the <b style={{ color: BONE }}>smart money</b> sits. This shows when they point the <b style={{ color: BONE }}>same way</b>, and when the smart money is with the crowd (<span style={{ color: WATCH }}>split</span>). The two reads are not measured together. The deep boards are below.</>}
      </div>

      {recordByCoin.size > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
          <div role="group" aria-label="Filter positioning reads" className="nx-seg">
            {([["all", "All"], ["mine", `My markets${mineCount ? ` · ${mineCount}` : ""}`]] as const).map(([id, label]) => {
              const on = (id === "mine") === mineOnly;
              return (
                <button key={id} type="button" aria-pressed={on} className="nx-seg-item" onClick={() => setMineOnly(id === "mine")}>{label}</button>
              );
            })}
          </div>
          {mineOnly && <span style={{ fontFamily: UI, fontSize: 11, color: MUTED }}>markets where your own record is positive, whichever way the read leans</span>}
        </div>
      )}

      {loading ? (
        <div style={{ fontFamily: MONO, fontSize: 11, color: MUTED }}>Fusing the two boards…</div>
      ) : shown.length === 0 ? (
        <div className="nx-obsidian-card" style={{ fontFamily: MONO, fontSize: 11, color: MUTED, lineHeight: 1.6, padding: "14px 16px" }}>
          {mineOnly
            ? "No positioning reads on your markets right now. Switch to ALL or open the deep boards below."
            : "No clear positioning reads right now. No market is both crowd-stretched and clustered by sharp wallets. Sparse by design; raw reads are in the deep boards below."}
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {shown.map((r) => {
            const v = verdictStyle[r.verdict];
            const actionable = r.verdict === "CONFLUENCE" || r.verdict === "CROWD";
            return (
              <div key={r.coin} className="nx-obsidian-card" style={{ padding: isMobile ? "12px 13px" : "13px 16px", ...(r.verdict === "CONFLUENCE" ? { borderColor: "rgba(255,255,255,0.20)" } : {}) }}>
                <div style={{ display: "flex", alignItems: isMobile ? "flex-start" : "center", justifyContent: "space-between", gap: 8, flexDirection: isMobile ? "column" : "row" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: isMobile ? 6 : 10, flexWrap: "wrap", minWidth: 0 }}>
                    <span className="nx-badge-pill" style={{ color: v.color, background: v.bg, borderColor: `${v.color}44` }}>{v.label}</span>
                    <span style={{ fontFamily: MONO, fontSize: 13.5, fontWeight: 700, color: "#fff" }}>{coinLabel(r.coin)}</span>
                    {r.crowdFade && (
                      <span style={{ fontFamily: MONO, fontSize: 10, color: FOG }}>fade <b style={{ color: dirColor(r.crowdFade) }}>{r.crowdFade}</b>{r.fundingAnnualPct != null ? ` · ${r.fundingAnnualPct}%/yr` : ""}</span>
                    )}
                    {r.smartSide && (
                      <span style={{ fontFamily: MONO, fontSize: 10, color: FOG }}>smart <b style={{ color: dirColor(r.smartSide) }}>{r.smartSide}</b>{isMobile ? "" : ` · ${r.smartTraders} sharp`}</span>
                    )}
                    {recordByCoin.has(r.coin) && (() => {
                      const rec = recordByCoin.get(r.coin)!; const mine = isMine(r);
                      return <span className="nx-badge-pill" style={{ color: mine ? BONE : FAINT, borderColor: mine ? "rgba(255,255,255,0.24)" : BORDER }}>{rec.net >= 0 ? "+" : "-"}${Math.abs(Math.round(rec.net))}</span>;
                    })()}
                  </div>
                  {actionable && (
                    <button type="button" onClick={() => draftFade(r)} className="nx-pill-silver"
                      style={{
                        width: isMobile ? "100%" : "auto",
                        marginTop: isMobile ? 4 : 0,
                        minHeight: isMobile ? 44 : 36,
                        padding: "0 14px",
                        color: BONE,
                        fontFamily: UI,
                        fontSize: 12.5,
                        fontWeight: 600,
                      }}>Draft a call <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button>
                  )}
                </div>
                <div style={{ fontFamily: UI, fontSize: 12, color: r.verdict === "SPLIT" ? WATCH : FOG, lineHeight: 1.45, marginTop: isMobile ? 6 : 7 }}>{positioningRead(r)}</div>
              </div>
            );
          })}
        </div>
      )}

      <div style={{ marginTop: 12, color: MUTED, fontSize: 9.5, fontFamily: MONO, lineHeight: 1.6 }}>
        Crowd lean = annualized funding (the fade is the other side). Smart lean = the dominant side among tracked sharp wallets (≥2). Positioning inputs, not advice: agreement between them is not measured.
      </div>
      <div style={{ height: 1, background: BORDER, marginTop: 20 }} />
    </div>
  );
}

export default PositioningBoard;
