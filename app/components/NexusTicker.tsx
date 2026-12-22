// ── NEXUS TICKER — the Wall-Street tape across the top of the Lab ─────────────
// A single thin scrolling band of the live market tape: top perps by volume with
// their 24h move, plus $NEXUS pinned as the house instrument. Mirrors the landing
// page's ticker (same orderly-proxy feed, same seamless doubled-track scroll) so
// the Lab and landing read as one system.
//
// Why a ticker (not the stacked $NEXUS card): the market/promo chrome was moved
// BELOW the fold on purpose (it used to eat ~43% of the fold as a 415px stack —
// see lab/index.tsx). A ticker brings market presence back to the TOP without
// re-breaking that — it's ONE ~30px line, ambient and glanceable, not a wall.
//
// Colors: 24h change uses pos/neg (green/red) — the ONE documented chroma exception
// for "today's price move" (same treatment as the sibling Mispriced/GAPS board).
// $NEXUS is bone/accent, pinned first. Pauses on hover; honors reduced-motion.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { bareTicker } from "@/utils/utils";
import { useLiveRows } from "@/hooks/useLivePrices";

const NEXUS_TOKEN = "0x3D958634ab725B627919EF8F2Ed59227309fDba3";
const GT_API = `https://api.geckoterminal.com/api/v2/networks/base/tokens/${NEXUS_TOKEN}`;
const GT_PAGE = `https://www.geckoterminal.com/base/tokens/${NEXUS_TOKEN}`;

interface Row {
  symbol: string;
  mark_price?: string | number;
  "24h_open"?: string | number;
  "24h_close"?: string | number;
  "24h_amount"?: string | number;
}

interface Item {
  key: string;
  sym: string;
  price: string;
  chg: number | null; // 24h % — null for $NEXUS (no per-8h source)
  house?: boolean;
}

function chgPct(open?: string | number, close?: string | number): number | null {
  const o = parseFloat(String(open ?? 0));
  const c = parseFloat(String(close ?? 0));
  if (!o || !c) return null;
  const p = ((c - o) / o) * 100;
  return Math.abs(p) > 60 ? null : p; // guard bad ticks
}

function fmtPrice(n: number): string {
  if (!isFinite(n) || n <= 0) return "—";
  if (n >= 1000) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (n >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  // small price — ~3 significant figures, no scientific notation
  const decimals = Math.min(18, Math.max(2, 2 - Math.floor(Math.log10(n))));
  return `$${n.toFixed(decimals)}`;
}

function fmtChg(p: number): string {
  return `${p >= 0 ? "+" : ""}${p.toFixed(2)}%`;
}

// `onDismiss` (the Lab, borst 2026-11-29: "a thin, dismissible strip, not the first thing you see"): a ✕ at its right
// end; the Lab remembers the choice on this device and offers it back in its footer. `thin` = 24 px.
export function NexusTicker({ onDismiss, thin = false }: { onDismiss?: () => void; thin?: boolean } = {}) {
  // One price for every Lab surface (borst 2026-12-04): the tape reads the shared live feed (useLivePrices.ts, 5 s), the
  // same one the market table and the coin panel read. Which markets it shows (the 18 most traded) is re-picked once a
  // minute, so the tape's order holds still while its prices move.
  const live = useLiveRows() as Record<string, Row>;
  const [picked, setPicked] = useState<string[] | null>(null);
  const pickedAt = useRef(0);
  const [nexusItem, setNexusItem] = useState<Item | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;

    // $NEXUS price (client-side — GeckoTerminal 403s datacenter IPs; the browser's
    // real IP + CORS dodges both). Optional: the tape still renders without it.
    fetch(GT_API, { headers: { Accept: "application/json" } })
      .then((r) => r.json())
      .then((j) => {
        const p = Number(j?.data?.attributes?.price_usd);
        if (alive && isFinite(p) && p > 0) {
          setNexusItem({ key: "NEXUS", sym: "$NEXUS", price: fmtPrice(p), chg: null, house: true });
        }
      })
      .catch(() => { /* fail soft */ });

    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const rows = Object.values(live);
    if (!rows.length || (picked && Date.now() - pickedAt.current < 60_000)) return;
    pickedAt.current = Date.now();
    setPicked(rows
      .filter((m) => typeof m.symbol === "string" && m.symbol.startsWith("PERP_"))
      .sort((a, b) => (parseFloat(String(b["24h_amount"] ?? 0)) || 0) - (parseFloat(String(a["24h_amount"] ?? 0)) || 0))
      .slice(0, 18)
      .map((m) => m.symbol));
  }, [live, picked]);

  const items = useMemo<Item[] | null>(() => {
    if (!picked) return null;
    const market: Item[] = picked.filter((sym) => live[sym]).map((sym) => {
      const m = live[sym];
      return { key: sym, sym: bareTicker(sym), price: fmtPrice(parseFloat(String(m.mark_price ?? 0))), chg: chgPct(m["24h_open"], m["24h_close"]) };
    });
    // $NEXUS pinned first when available.
    return nexusItem ? [nexusItem, ...market] : market;
  }, [picked, live, nexusItem]);

  // Doubled track → seamless -50% loop. Duration scales with item count so speed
  // stays constant regardless of how many markets are live. ~7s/item = a calm,
  // premium tape (matches the landing's cadence — see nexus-landing ticker 140s/20).
  const n = items?.length ?? 0;
  const durationSec = Math.max(75, n * 7);
  const track = items ? [...items, ...items] : [];

  // Click a market → its trading page; click $NEXUS → GeckoTerminal. Pause-on-hover
  // stops the scroll so the target sits still under the cursor.
  const onCell = (it: Item) => {
    if (it.house) { window.open(GT_PAGE, "_blank", "noopener,noreferrer"); return; }
    navigate(`/perp/${it.key}`);
  };

  const Cell = ({ it, i }: { it: Item; i: number }) => (
    <span
      key={`${it.key}-${i}`}
      className="nx-ticker-cell"
      role="link"
      tabIndex={0}
      title={it.house ? "View $NEXUS on GeckoTerminal ↗" : `Trade ${it.sym}`}
      onClick={() => onCell(it)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onCell(it); } }}
      style={{
        display: "inline-flex", alignItems: "center", gap: 7, padding: "0 16px",
        borderRight: `1px solid ${C.border}`, whiteSpace: "nowrap", fontFamily: MONO, fontSize: 11, cursor: "pointer",
      }}
    >
      {/* Coin logo — Orderly's per-symbol set (same coins as our feed); $NEXUS = the house mark.
          A missing logo hides but keeps its slot: no torn glyph, no sideways jump. */}
      <img
        src={it.house ? "/logo-mark.png" : `https://oss.orderly.network/static/symbol_logo/${it.sym}.png`}
        alt="" aria-hidden="true" loading="lazy" width={18} height={18}
        onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }}
        style={{ width: 18, height: 18, borderRadius: it.house ? 4 : "50%", flexShrink: 0, objectFit: "cover" }}
      />
      <span style={{ color: it.house ? C.accent : C.text.fog, fontWeight: it.house ? 700 : 600, letterSpacing: it.house ? "0.1em" : "0.02em" }}>{it.sym}</span>
      <span style={{ color: C.text.bright }}>{it.price}</span>
      {it.chg != null && (
        <span style={{ color: it.chg >= 0 ? C.pos : C.neg }}>{fmtChg(it.chg)}</span>
      )}
    </span>
  );

  // The strip is there from first paint, prices or not: it used to appear once they landed and push the whole page down.
  return (
    <div
      className="nx-ticker"
      aria-label="Live market tape"
      style={{
        position: "relative", overflow: "hidden", height: thin ? 24 : 30, display: "flex", alignItems: "center",
        background: C.inset, borderBottom: `1px solid ${C.border}`,
      }}
    >
      <style>{`
        @keyframes nx-ticker-scroll { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
        .nx-ticker-track { display: flex; align-items: center; white-space: nowrap; animation: nx-ticker-scroll ${durationSec}s linear infinite; will-change: transform; }
        .nx-ticker:hover .nx-ticker-track { animation-play-state: paused; }
        .nx-ticker-cell { transition: background 120ms ease; outline: none; }
        .nx-ticker-cell:hover, .nx-ticker-cell:focus-visible { background: ${C.surface}; }
        @media (prefers-reduced-motion: reduce) { .nx-ticker-track { animation: none; } }
      `}</style>
      {/* The one edge fade (borst 2026-12-07, one layer since 2026-12-21): the marquee's end items are sliced mid-glyph at the
          viewport edge on phone, so the viewport (and only the viewport) fades 24 px at each end. The old 40-72 px gradient overlays
          stacked a second fade on top of this one and are gone. */}
      <div style={{
        flex: "1 1 auto", minWidth: 0, height: "100%", display: "flex", alignItems: "center", overflow: "hidden",
        maskImage: "linear-gradient(to right, transparent 0, black 24px, black calc(100% - 24px), transparent 100%)",
        WebkitMaskImage: "linear-gradient(to right, transparent 0, black 24px, black calc(100% - 24px), transparent 100%)",
      }}>
        {!n && <span style={{ paddingLeft: 24, fontFamily: UI, fontSize: 11, color: C.text.muted }}>Reading live prices…</span>}
        <div className="nx-ticker-track">
          {track.map((it, i) => <Cell key={`${it.key}-${i}`} it={it} i={i} />)}
        </div>
      </div>
      {onDismiss && (
        // Outside the masked viewport: a flex sibling with its own 40 px wide tap target, so the × is never faded and can never sit
        // over tape text. Its height is the strip's (24 px thin).
        <button type="button" onClick={onDismiss} aria-label="Hide the market tape" title="Hide the market tape"
          style={{ flex: "0 0 40px", width: 40, height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "transparent", border: "none", color: C.text.muted, cursor: "pointer", fontFamily: UI, fontSize: 14, lineHeight: 1, padding: 0 }}>×</button>
      )}
    </div>
  );
}

export default NexusTicker;
