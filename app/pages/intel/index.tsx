import { useState, useEffect, useCallback } from "react";
import { simpleHref } from "@/lib/quickTicket.mjs";
import { pollWhileVisible } from "@/lib/visiblePoll.mjs";
import { readLiveRows } from "@/hooks/useLivePrices";
import { useNavigate } from "react-router-dom";
import { usePrivateQuery } from "@orderly.network/hooks";
import { deployToAgent } from "@/utils/agentPrefill";
import { Sparkline } from "@/pages/lab/components";
import { C, LAB_SIGNAL as SIGNAL, UI, sideColor } from "@/config/theme";
import { bareTicker } from "@/utils/utils";
import { pressKey } from "@/utils/a11y";
import type { OrderlyPositionRow } from "@/utils/orderlyTypes";
import { marketFlag, flaggedMarkets, flagLabel, positionUpnl, fundingSide, LS_HEAVY_LONG, LS_HEAVY_SHORT, stretchedCount, fundingPast,
  FUNDING_LONGS_PCT, FUNDING_SHORTS_PCT, OI_CONC_X, OI_ELEV_X, PCT_LOW, PCT_HIGH } from "@/lib/intelTape.mjs";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import Fold from "@/pages/proof/Fold";
import { boardById } from "@/lib/intelLenses.mjs";
import { IntelStrip, LineCard, MajorCard, RatioCell, FlagBadge, fmtOI } from "./IntelVisuals";
import { SideWords } from "@/components/SideWords";

// ─── Constants ────────────────────────────────────────────────
// Palette is DERIVED from the shared design tokens, never re-typed as hex — that's
// how "#f7525f instead of #f7525f" drift got in here before. Change a colour in
// app/config/theme.ts and this follows automatically.
const REFRESH_INTERVAL = 60; // seconds
// `: string` matters — C is `as const`, so its members are NON-widening literal
// types; without the annotation `let x = YELLOW` locks to "#fbbf24" and any
// reassignment fails to compile.
const TEAL:   string = C.accent; // neutral accent (headers, slight-bullish, bars)
const GREEN:  string = C.pos;    // your own unrealised P&L only (an outcome); the market inputs here stay ink, except price moves (the 24h market cap change and the movers), which take C.pos / C.neg directly
const RED:    string = C.neg;    // loss / down
// Regime scale reads by TONE, not hue: the label already says bullish/bearish, so only
// the extremes take colour (GREEN/RED) and the middle stays neutral. No blue — that is
// reserved for teaching copy (Coachmark/Telegram) and nothing else.
const DIM:    string = C.text.fog;
const MUTED:  string = C.text.fog;
const BRIGHT: string = C.text.bright;

// ─── Types ────────────────────────────────────────────────────
interface FearGreedData  { value: number; label: string }
interface GlobalData     { btcDom: number; ethDom: number; mcapChange24h: number; totalMcap: number }
interface Mover          { symbol: string; change24h: number; spark: number[] }

// One Orderly market's public numbers. What stands out is derived from these by
// app/lib/intelTape.mjs (a stated threshold), never stored as a "signal" or a "confidence".
interface HLAsset {
  name: string;      // symbol shorthand e.g. "BTC"
  symbol: string;    // full e.g. "PERP_BTC_USDC"
  funding: number;   // 8-hour % already
  oi: number;        // USD
  volume: number;    // 24 h USD
  markPx: number;
  change24h?: number | null; // 24 h % from the same rows (24h_close vs 24h_open); null when unread
}


// ─── API helpers ──────────────────────────────────────────────
async function fetchFearGreed(): Promise<FearGreedData> {
  const r = await fetch("https://api.alternative.me/fng/?limit=1");
  const d = await r.json();
  return { value: parseInt(d.data[0].value), label: d.data[0].value_classification };
}

async function fetchGlobal(): Promise<GlobalData> {
  const r = await fetch("https://api.coingecko.com/api/v3/global");
  const d = await r.json();
  return {
    btcDom:       d.data.market_cap_percentage.btc,
    ethDom:       d.data.market_cap_percentage.eth,
    mcapChange24h: d.data.market_cap_change_percentage_24h_usd,
    totalMcap:    d.data.total_market_cap.usd,
  };
}

async function fetchMovers(): Promise<{ gainers: Mover[]; losers: Mover[] }> {
  const [gRes, lRes] = await Promise.all([
    fetch("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=price_change_percentage_24h_desc&per_page=8&page=1&sparkline=true"),
    fetch("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=price_change_percentage_24h_asc&per_page=8&page=1&sparkline=true"),
  ]);
  const [gData, lData] = await Promise.all([gRes.json(), lRes.json()]);
  // Stablecoins peg to $1 — they're noise in a movers list ("USDC -0.0%"), so drop them.
  const STABLES = new Set(["USDT", "USDC", "DAI", "USDE", "FDUSD", "TUSD", "BUSD", "USDS", "PYUSD", "USDD", "GUSD", "FRAX", "LUSD"]);
  // CoinGecko's 7d sparkline is hourly (~168 pts); downsample to ~24 for a crisp
  // small line. Fails soft to [] if the field is absent.
  // CoinGecko /coins/markets row — only the fields read here.
  type CgCoin = { symbol?: string; price_change_percentage_24h?: number | null; sparkline_in_7d?: { price?: number[] } };
  const toSpark = (c: CgCoin): number[] => {
    const arr: number[] = Array.isArray(c?.sparkline_in_7d?.price) ? c.sparkline_in_7d.price : [];
    if (arr.length <= 24) return arr;
    const step = Math.ceil(arr.length / 24);
    return arr.filter((_, i) => i % step === 0);
  };
  const toMover = (c: CgCoin): Mover => ({ symbol: String(c.symbol ?? "").toUpperCase(), change24h: c.price_change_percentage_24h ?? 0, spark: toSpark(c) });
  const notStable = (c: CgCoin) => !STABLES.has(String(c.symbol || "").toUpperCase());
  return {
    gainers: (gData as CgCoin[]).filter((c) => (c.price_change_percentage_24h ?? 0) > 0 && notStable(c)).slice(0, 6).map(toMover),
    losers:  (lData as CgCoin[]).filter((c) => (c.price_change_percentage_24h ?? 0) < 0 && notStable(c)).slice(0, 6).map(toMover),
  };
}

async function fetchOrderlyFutures(): Promise<HLAsset[]> {
  // Orderly Network public futures (our own venue), from the one shared read: no second copy while the Lab's tape polls it.
  const rows = Object.values(await readLiveRows());
  // 24h_amount is USD notional; 24h_volume is BASE units (OI in USD ÷ base volume made every
  // market look concentrated once).
  return (rows as unknown as Record<string, string | undefined>[])
    .map((row) => {
      const sym     = row.symbol as string;
      const markPx  = parseFloat(row.mark_price  || row.index_price || "0");
      const volBase = parseFloat(row["24h_volume"] || "0");
      const open24  = parseFloat(row["24h_open"]  || "0");
      const close24 = parseFloat(row["24h_close"] || "0");
      return {
        name: bareTicker(sym), symbol: sym, markPx,
        change24h: open24 > 0 && close24 > 0 ? ((close24 - open24) / open24) * 100 : null,
        oi: parseFloat(row.open_interest || "0") * markPx,
        volume: parseFloat(row["24h_amount"] || "0") || volBase * markPx,
        funding: parseFloat(row.last_funding_rate || row.estimated_funding_rate || "0") * 100,
      };
    })
    .filter((a) => a.oi > 10_000)
    .sort((a, b) => b.oi - a.oi)
    .slice(0, 30);
}

// ─── Formatters ───────────────────────────────────────────────
const fmtFunding = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(4)}%`;
const fmtChange  = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}%`);
const fmtPct     = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`;

// The top-markets table's columns (desktop): market, 24h %, funding, OI, 24h volume, the OI ÷ volume mark (the wide one), the line badge, Trade.
// Every fixed column is a number and right-aligned; the mark and the badge share what is left, so the row spans the whole card.
const TABLE_COLS = "64px 64px 88px 72px 72px minmax(120px, 1.5fr) minmax(96px, 1fr) 92px";
const TABLE_HEADS: [string, boolean][] = [["MARKET", false], ["24H %", true], ["FUNDING 8H", true], ["OI", true], ["24H VOL", true], ["OI ÷ 24H VOL", false], ["PAST A LINE", false], ["", true]];

function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return (
    <div className="nx-obsidian nx-spotlight" style={{
      padding: "14px 16px",
      ...style,
    }}>
      {children}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ color: DIM, fontSize: "10px", letterSpacing: "0.12em", marginBottom: "12px", opacity: 0.9 }}>
      {children}
    </div>
  );
}

// ─── Responsive hook ──────────────────────────────────────────
function useIsMobile(bp = 768) {
  const [mob, setMob] = useState(() => typeof window !== "undefined" ? window.innerWidth < bp : false);
  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${bp - 1}px)`);
    setMob(mq.matches);
    const h = (e: MediaQueryListEvent) => setMob(e.matches);
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, [bp]);
  return mob;
}

// A "why?" chip on a mover — opens the Nexus copilot and asks it to explain
// the move (explain_move tool → live move + cited headlines). Lives inside the
// mover <a>, so it must swallow the click to avoid also opening the chart link.
function WhyChip({ ticker }: { ticker: string }) {
  // Hover and keyboard focus read the same: brighter ink, a stronger rim, a faint fill. nx-btn carries the transition.
  const lit = (e: React.SyntheticEvent<HTMLButtonElement>, on: boolean) => {
    const s = e.currentTarget.style;
    s.color = on ? BRIGHT : MUTED;
    s.borderColor = on ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.14)";
    s.background = on ? "rgba(255,255,255,0.06)" : "transparent";
  };
  return (
    <button
      type="button"
      className="nx-btn"
      title={`Ask Nexus why ${ticker} is moving`}
      onClick={(e) => {
        e.preventDefault(); e.stopPropagation();
        window.dispatchEvent(new CustomEvent("nexus:assistant-ask", {
          detail: { prompt: `Why is ${ticker} moving right now? Use explain_move and cite the headlines.` },
        }));
      }}
      style={{
        flexShrink: 0, background: "transparent", border: "1px solid rgba(255,255,255,0.14)",
        color: MUTED, fontSize: "9px", letterSpacing: "0.05em", padding: "1px 5px",
        borderRadius: 4, cursor: "pointer", fontFamily: "inherit", lineHeight: 1.4,
      }}
      onMouseEnter={(e) => lit(e, true)}
      onMouseLeave={(e) => lit(e, false)}
      onFocus={(e) => lit(e, true)}
      onBlur={(e) => lit(e, false)}
    >
      why?
    </button>
  );
}

// ─── Main component ───────────────────────────────────────────
export default function IntelPage({ embedded = false, onClose }: { embedded?: boolean; onClose?: () => void }) {
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  const [fearGreed,  setFearGreed]  = useState<FearGreedData | null>(null);
  const [globalData, setGlobalData] = useState<GlobalData    | null>(null);
  const [movers,     setMovers]     = useState<{ gainers: Mover[]; losers: Mover[] } | null>(null);
  const [hlAssets,   setHlAssets]   = useState<HLAsset[]     | null>(null);
  const [lsRatios,   setLsRatios]   = useState<Record<string, number | null>>({});
  const [loading,    setLoading]    = useState(true);
  const [countdown,  setCountdown]  = useState(REFRESH_INTERVAL);
  const [timestamp,  setTimestamp]  = useState("");
  const [contexts,   setContexts]   = useState<Record<string, { funding?: { pct?: number | null } }>>({});
  const [notes,     setNotes]     = useState(false); // the "How the lines work" footer toggle

  // Funding/OI percentile-vs-history (Brighter-Data-style context) for the majors.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const out: Record<string, { funding?: { pct?: number | null } }> = {};
      await Promise.all(["BTC", "ETH", "SOL"].map(async (sym) => {
        try {
          const r = await fetch(`https://og.nexustradinglabs.com/signals/context/PERP_${sym}_USDC`);
          if (r.ok) out[sym] = await r.json();
        } catch { /* fail-soft */ }
      }));
      if (!cancelled) setContexts(out);
    })();
    return () => { cancelled = true; };
  }, []);

  // ── Live positions from Orderly (wallet must be connected) ──
  const { data: posData } = usePrivateQuery("/v1/positions", { revalidateOnFocus: false }) as { data: { rows?: OrderlyPositionRow[] } | null };
  const openPositions: OrderlyPositionRow[] = posData?.rows ?? [];

  const longNotional  = openPositions.filter(p => p.position_qty > 0).reduce((s: number, p) => s + Math.abs(p.position_value ?? p.position_qty * (p.mark_price ?? 0)), 0);
  const shortNotional = openPositions.filter(p => p.position_qty < 0).reduce((s: number, p) => s + Math.abs(p.position_value ?? p.position_qty * (p.mark_price ?? 0)), 0);
  const totalNotional = longNotional + shortNotional;
  const portfolioLongPct: number | null = totalNotional > 0 ? Math.round((longNotional / totalNotional) * 100) : null;

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [fg, gd, mv, hl] = await Promise.allSettled([
        fetchFearGreed(),
        fetchGlobal(),
        fetchMovers(),
        fetchOrderlyFutures(),
      ]);
      if (fg.status === "fulfilled") setFearGreed(fg.value);
      if (gd.status === "fulfilled") setGlobalData(gd.value);
      if (mv.status === "fulfilled") setMovers(mv.value);
      if (hl.status === "fulfilled") setHlAssets(hl.value);

      // Real long/short ACCOUNT ratio via our OKX proxy (Binance 451s from most
      // regions incl. the US; OKX is open + not geo-fenced). Funding/OI already come
      // from Orderly (getDerivData), so we no longer need Binance for those either.
      try {
        const r = await fetch("https://og.nexustradinglabs.com/proxy/ls?symbols=BTC,ETH,SOL");
        if (r.ok) {
          const d = await r.json();
          setLsRatios(d?.ls ?? {});
        }
      } catch { /* fail-soft — L/S renders "—" */ }

      setTimestamp(new Date().toLocaleTimeString());
      setCountdown(REFRESH_INTERVAL);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  useEffect(() => {
    return pollWhileVisible(fetchAll, REFRESH_INTERVAL * 1000);
  }, [fetchAll]);

  useEffect(() => {
    const t = setInterval(() => setCountdown(p => (p > 0 ? p - 1 : REFRESH_INTERVAL)), 1000);
    return () => clearInterval(t);
  }, []);

  // Markets past a stated line (intelTape.mjs), furthest past first. No confidence score.
  const signals = flaggedMarkets(hlAssets ?? [], 8) as HLAsset[];

  const topPositions = (hlAssets ?? []).slice(0, 12);

  const top10 = (hlAssets ?? []).slice(0, 10);
  const avgFunding10 = top10.length
    ? top10.reduce((s, a) => s + a.funding, 0) / top10.length
    : null;

  const alsoActive = (hlAssets ?? [])
    .filter(a => !["BTC","ETH","SOL"].includes(a.name) && Math.abs(a.funding) > 0.015)
    .sort((a, b) => Math.abs(b.funding) - Math.abs(a.funding))
    .slice(0, 5);

  // ── Styles ──────────────────────────────────────────────────
  const page: React.CSSProperties = {
    background: embedded ? "transparent" : "#0f0f11",
    minHeight: embedded ? undefined : "100svh",
    padding: embedded ? (isMobile ? "8px 0 96px" : "4px 0") : (isMobile ? "12px 12px 24px" : "16px 20px"),
    fontFamily: "var(--nx-font-mono)",
    color: BRIGHT,
    fontSize: "13px",
    boxSizing: "border-box",
  };

  // ── JSX ─────────────────────────────────────────────────────
  // Visual-first (borst 2026-11-21, same rules as /proof; rules in app/lib/intelTape.mjs, pieces in IntelVisuals.tsx):
  // the strip (Fear/Greed · longs vs shorts paying · past a line) → markets past a stated line as cards → the majors (funding
  // WITH its percentile, the account ratio, a badge when stretched) → your positions → the top markets table → "More"
  // (how to read, market-wide inputs, also active, movers, sources). Same numbers and sources; nothing added up.
  const majorsList = (["BTC", "ETH", "SOL"] as const).map((sym) => ({ sym, a: hlAssets?.find((h) => h.name === sym), ctx: contexts[sym], ls: lsRatios[sym] ?? null }));
  const pastCount = stretchedCount(hlAssets ?? []);
  const lens = boardById("tape") as { label: string; sub: string } | null;
  // The 24h market cap change is a price move: green / crimson on the number, ink when flat or unread (BTC dominance and funding stay ink).
  const mcapTone = globalData ? (globalData.mcapChange24h > 0 ? C.pos : globalData.mcapChange24h < 0 ? C.neg : BRIGHT) : DIM;
  const tradeBtn = (asset: HLAsset) => (
    <button type="button" className="nx-pill-dark" aria-label={`Trade ${asset.name}`} onClick={(e) => { e.stopPropagation(); navigate(simpleHref(asset.symbol)); }} onKeyDown={(e) => e.stopPropagation()}
      style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600, color: C.accent, minHeight: isMobile ? 36 : 30, padding: "0 12px" }}>Trade →</button>
  );
  const moverRow = (m: Mover, up: boolean) => (
    <a key={m.symbol} href={`https://www.tradingview.com/chart/?symbol=${m.symbol}USDT`} target="_blank" rel="noopener noreferrer"
      style={{ display: "flex", justifyContent: "space-between", alignItems: "center", minHeight: 32, padding: "4px", textDecoration: "none", cursor: "pointer" }}
      onMouseEnter={e => (e.currentTarget.style.background = "rgba(255,255,255,0.03)")}
      onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>
      <span style={{ color: MUTED, fontSize: "12px", flexShrink: 0 }}>{m.symbol}</span>
      <span style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        <WhyChip ticker={m.symbol} />
        <Sparkline points={m.spark} color={up ? C.pos : C.neg} />
        <span style={{ color: BRIGHT, fontSize: "12px", fontWeight: 600, width: 52, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{up ? "+" : ""}{m.change24h.toFixed(1)}%</span>
      </span>
    </a>
  );
  const sectionHead = (title: string, n?: string) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: "8px", margin: "4px 0 8px", minWidth: 0 }}>
      <span style={{ color: BRIGHT, fontFamily: "var(--nx-font-ui)", fontSize: "16px", fontWeight: 600, letterSpacing: "-0.01em" }}>{title}</span>
      {n && <span style={{ color: DIM, fontFamily: "var(--nx-font-mono)", fontSize: "11px" }}>{n}</span>}
      <span style={{ flex: 1, height: 1, background: C.border }} />
    </div>
  );

  return (
    <div className="nx-stagger" style={page}>

      {/* ── Header ─────────────────────────────────────────── */}
      {/* Standalone: an editorial header (eyebrow → headline), matching the rest of the Lab.
          Embedded in the Lab, MarketIntelView already provides the header — so we show only
          a thin live-status line here (no duplicate title). */}
      <div style={{ marginBottom: "16px", width: "100%", overflowX: "clip", overflowWrap: "anywhere" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: "8px 16px" }}>
          {embedded ? (
            <div style={{ minWidth: 0, flex: "1 1 300px" }}>
              <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: "17px", fontWeight: 600, color: C.text.bright, letterSpacing: "-0.01em" }}>{lens?.label ?? "Market snapshot"}</div>
              <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: "13px", color: C.text.muted, marginTop: "4px" }}><SideWords text={lens?.sub} /></div>
            </div>
          ) : (
            <div style={{ minWidth: 0, flex: "1 1 300px" }}>
              <a href="/lab" style={{ display: "inline-flex", padding: "6px 0", marginBottom: 8, minHeight: 32, alignItems: "center", fontFamily: "var(--nx-font-ui)", fontSize: 13, color: C.text.fog, textDecoration: "none" }}>← Lab</a>
              <div style={{ fontSize: "10px", color: C.text.muted, fontFamily: "var(--nx-font-mono)", letterSpacing: "0.18em", textTransform: "uppercase", marginBottom: "6px" }}>
                Market Intel · Live Signals
              </div>
              <h1 style={{ margin: 0, fontFamily: UI, fontSize: "clamp(26px, 3.2vw, 36px)", fontWeight: 600, color: C.text.bright, lineHeight: 1.15, letterSpacing: "-0.02em" }}>
                Market Terminal
              </h1>
              <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: "13px", color: C.text.muted, lineHeight: 1.5, marginTop: "6px" }}>
                Crowd positioning, open interest, and funding across Orderly markets.
              </div>
            </div>
          )}
          <div style={{ color: DIM, fontSize: "10px", fontFamily: "var(--nx-font-mono)", display: "flex", alignItems: "center", gap: "8px", letterSpacing: "0.05em", flexShrink: 0, paddingTop: embedded ? 0 : 4 }}>
            {timestamp && <span>updated {timestamp}</span>}
            {loading ? <span style={{ color: TEAL }}>⟳ live</span> : <span>{countdown}s</span>}
            {embedded && onClose && (
              <button type="button" onClick={onClose} className="nx-text-action"
                style={{ fontFamily: "var(--nx-font-ui)", fontSize: 13, letterSpacing: 0, color: C.text.fog, background: "none", border: "none", padding: 0, marginLeft: 6, cursor: "pointer" }}>Close</button>
            )}
          </div>
        </div>
      </div>

      {/* ── 1 · The strip: three visuals, one line (sticky on desktop) ── */}
      <IntelStrip fg={fearGreed} assets={hlAssets} isMobile={isMobile} />

      {/* ── 2 · Markets past a stated line, furthest past first ── */}
      <section style={{ marginBottom: "16px" }}>
        {sectionHead("Past a stated line", hlAssets ? (pastCount.total > signals.length ? `${signals.length} of ${pastCount.total}, furthest past first` : `${pastCount.total}`) : undefined)}
        {signals.length > 0 ? (
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(auto-fit, minmax(max(240px, calc((100% - 24px) / 3)), 1fr))", gap: "12px" }}>
            {signals.map((a) => (
              <LineCard key={a.name} a={a}
                onOpen={() => openMarket(a.name)}
                onTrade={() => navigate(simpleHref(a.symbol))}
                onAgent={() => deployToAgent({ symbols: [a.symbol] }, `${a.name} (${flagLabel(marketFlag(a).kind).toLowerCase()})`, undefined, navigate)} />
            ))}
          </div>
        ) : (
          <div style={{ color: DIM, fontFamily: "var(--nx-font-ui)", fontSize: "13px", padding: "10px 2px" }}>
            {hlAssets ? "No market is past a line right now." : loading ? "Reading Orderly’s markets…" : "Orderly’s market list didn’t load."}
          </div>
        )}
      </section>

      {/* ── 3 · The majors: funding never alone (its percentile beside it), the account ratio, a badge when stretched ── */}
      <section style={{ marginBottom: "16px" }}>
        {sectionHead("The majors")}
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(3, minmax(0, 1fr))", gap: "12px" }}>
          {majorsList.map(({ sym, a, ctx, ls }) => (
            <MajorCard key={sym} sym={sym} a={a} ctx={ctx} ls={ls}
              onOpen={() => openMarket(sym)}
              onAgent={() => deployToAgent({ symbols: [`PERP_${sym}_USDC`] }, `the ${sym} funding read`, undefined, navigate)} />
          ))}
        </div>
      </section>

      {/* ── Your positions: unrealised P&L computed from the row (Orderly's unsettled_pnl is
          realised-but-unsettled, not this) and the funding each one pays or receives. ── */}
      {portfolioLongPct !== null && (() => {
        const netLong  = portfolioLongPct;
        const netShort = 100 - netLong;
        return (
          <Card style={{ marginBottom: "10px" }}>
            <SectionTitle style={{ marginBottom: "10px" }}>YOUR POSITIONS</SectionTitle>
            <div style={{ marginBottom: "12px" }}>
              <div style={{ color: DIM, fontSize: "10px", marginBottom: "4px", letterSpacing: "0.06em" }}>NET EXPOSURE (NOTIONAL)</div>
              <div style={{ display: "flex", height: "8px", borderRadius: "2px", overflow: "hidden", gap: "1px", marginBottom: "4px" }}>
                <div style={{ flex: netLong, background: sideColor("LONG"), opacity: 0.8 }} />
                <div style={{ flex: netShort, background: sideColor("SHORT"), opacity: 0.8 }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "11px" }}>
                <span style={{ color: MUTED }}><SideWords text={"LONG "} />{netLong}%</span>
                <span style={{ color: MUTED }}><SideWords text={"SHORT "} />{netShort}%</span>
              </div>
            </div>
            <div style={{ fontSize: "12px", color: MUTED, lineHeight: 1.6 }}>
              {openPositions.filter((p) => p.position_qty !== 0).slice(0, 6).map((p) => {
                const sym  = bareTicker(p.symbol);
                const dir  = p.position_qty > 0 ? "LONG" : "SHORT";
                const upnl = positionUpnl(p);
                const mkt  = hlAssets?.find((h) => h.symbol === p.symbol);
                const side = mkt ? fundingSide(p.position_qty, mkt.funding) : null;
                return (
                  <div key={p.symbol} style={{ padding: "4px 0", borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                    <div style={{ display: "flex", gap: "8px", alignItems: "baseline" }}>
                      <span style={{ color: BRIGHT }}>{sym}</span>
                      <span style={{ color: DIM, fontSize: "10px" }}><SideWords text={dir} /></span>
                      <span style={{ marginLeft: "auto", color: upnl == null ? DIM : upnl >= 0 ? GREEN : RED }}>
                        {upnl == null ? "—" : `${upnl >= 0 ? "+" : "−"}${Math.abs(upnl).toFixed(2)} USDC`}
                      </span>
                    </div>
                    {mkt && side && (
                      <div style={{ color: DIM, fontSize: "11px" }}>
                        {side === "pays" ? "pays" : "receives"} {fmtFunding(Math.abs(mkt.funding))}/8h funding<SideWords text={marketFlag(mkt).kind !== "NONE" ? ` · ${flagLabel(marketFlag(mkt).kind).toLowerCase()}` : ""} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div style={{ color: DIM, fontSize: "10px", marginTop: "8px" }}>
              {"// "}UNREALISED = SIZE × (MARK − AVG OPEN). FUNDING FROM ORDERLY’S LAST RATE.
            </div>
          </Card>
        );
      })()}


      {/* ── 4 · Top markets by open interest: 24h change, funding coloured by state, OI and 24h volume, OI ÷ volume as a wide mark, the line as a badge, Trade flush right ── */}
      <Card style={{ marginBottom: "10px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "10px", flexWrap: "wrap", gap: "4px" }}>
          <SectionTitle style={{ marginBottom: 0 }}>TOP MARKETS BY OPEN INTEREST</SectionTitle>
          <span style={{ color: DIM, fontSize: "10px" }}>ORDERLY NETWORK · {timestamp || "—"}</span>
        </div>
        {!isMobile && (
          <div style={{ display: "grid", gridTemplateColumns: TABLE_COLS, gap: "8px", marginBottom: "4px" }}>
            {TABLE_HEADS.map(([h, right], i) => (
              <div key={i} aria-hidden={h ? undefined : true} style={{ color: C.text.fog, fontSize: "10px", letterSpacing: "0.08em", paddingBottom: "4px", borderBottom: "1px solid rgba(255,255,255,0.08)", textAlign: right ? "right" : "left" }}>
                {h}
              </div>
            ))}
          </div>
        )}
        {topPositions.map(asset => {
          const fl = marketFlag(asset);
          const fPast = fundingPast(asset);
          const oiPast = fl.kind === "HIGH_CONCENTRATION" || fl.kind === "ELEVATED_OI";
          const open = () => openMarket(asset.name);
          return isMobile ? (
            <div key={asset.name} role="button" tabIndex={0} onClick={open} onKeyDown={pressKey(open)} style={{ padding: "8px 0", borderBottom: "1px solid rgba(255,255,255,0.04)", fontSize: "12px", cursor: "pointer" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                <span style={{ color: BRIGHT, fontWeight: 700, flexShrink: 0 }}>{asset.name}</span>
                <span style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                  <FlagBadge kind={fl.kind} />
                  {tradeBtn(asset)}
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "auto auto minmax(0, 1fr)", alignItems: "center", gap: "4px 12px", color: DIM, fontSize: "11px" }}>
                <span>FUND <span style={{ color: fPast ? SIGNAL.watch : MUTED }}>{fmtFunding(asset.funding)}</span></span>
                <span>OI <span style={{ color: MUTED }}>{fmtOI(asset.oi)}</span></span>
                <RatioCell ratio={fl.ratio} past={oiPast} />
              </div>
            </div>
          ) : (
            <div key={asset.name} role="button" tabIndex={0} onClick={open} onKeyDown={pressKey(open)} style={{ display: "grid", gridTemplateColumns: TABLE_COLS, gap: "8px", padding: "7px 0", borderBottom: "1px solid rgba(255,255,255,0.04)", fontSize: "12px", alignItems: "center", cursor: "pointer", fontVariantNumeric: "tabular-nums" }}>
              <div style={{ color: BRIGHT, fontWeight: 700 }}>{asset.name}</div>
              <div style={{ color: MUTED, textAlign: "right" }}>{fmtChange(asset.change24h)}</div>
              <div style={{ color: fPast ? SIGNAL.watch : MUTED, textAlign: "right" }}>{fmtFunding(asset.funding)}</div>
              <div style={{ color: MUTED, textAlign: "right" }}>{fmtOI(asset.oi)}</div>
              <div style={{ color: MUTED, textAlign: "right" }}>{fmtOI(asset.volume)}</div>
              <RatioCell ratio={fl.ratio} past={oiPast} />
              <div style={{ minWidth: 0 }}><FlagBadge kind={fl.kind} /></div>
              <div style={{ textAlign: "right" }}>{tradeBtn(asset)}</div>
            </div>
          );
        })}
        {topPositions.length === 0 && (
          <div style={{ color: DIM, padding: "20px 0", textAlign: "center", fontSize: "12px" }}>
            {loading ? "Loading Orderly’s markets…" : "Orderly’s market list didn’t load."}
          </div>
        )}
      </Card>

      {/* ── 5 · More: how to read, the market-wide inputs, also active, movers, the lines, the sources ── */}
      <div style={{ borderBottom: `1px solid ${C.border}`, marginBottom: "10px" }}>
        <Fold title="More" note="How to read this, BTC dominance and total market cap, also active, 24h movers, the lines and the sources.">
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ color: DIM, fontSize: "12px", lineHeight: 1.5, fontFamily: "var(--nx-font-ui, sans-serif)" }}>
              <b style={{ color: BRIGHT }}>How to read this:</b> public numbers, each with its source. Up top, the whole
              market’s inputs side by side. Then markets past a stated line: funding stretched, or open interest high
              against volume. None of it is a strategy record, and nothing adds them up into a call.
            </div>
            {/* Market-wide inputs: three micro-cards side by side (stack on a phone). Only the 24h market cap change takes colour: it is a price move. */}
            <div>
              <SectionTitle>MARKET-WIDE INPUTS</SectionTitle>
              <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "repeat(3, minmax(0, 1fr))", gap: "10px" }}>
                <div className="nx-obsidian" style={{ minWidth: 0, padding: "12px 14px" }}>
                  <div style={{ color: DIM, fontSize: "10px", marginBottom: "3px" }}>BTC DOMINANCE</div>
                  <div style={{ color: BRIGHT, fontWeight: 600, fontSize: "15px" }}>{globalData ? `${globalData.btcDom.toFixed(1)}%` : "—"}</div>
                  <div style={{ color: DIM, fontSize: "11px", marginTop: "2px" }}>{globalData ? `ETH ${globalData.ethDom.toFixed(1)}% · CoinGecko` : "unread"}</div>
                </div>
                <div className="nx-obsidian" style={{ minWidth: 0, padding: "12px 14px" }}>
                  <div style={{ color: DIM, fontSize: "10px", marginBottom: "3px" }}>TOTAL MCAP 24H</div>
                  <div style={{ color: mcapTone, fontWeight: 600, fontSize: "15px" }}>{globalData ? fmtPct(globalData.mcapChange24h) : "—"}</div>
                  <div style={{ color: DIM, fontSize: "11px", marginTop: "2px" }}>{globalData ? `$${(globalData.totalMcap / 1e12).toFixed(2)}T · CoinGecko` : "unread"}</div>
                </div>
                <div className="nx-obsidian" style={{ minWidth: 0, padding: "12px 14px" }}>
                  <div style={{ color: DIM, fontSize: "10px", marginBottom: "3px" }}>TOP 10 AVG FUNDING</div>
                  <div style={{ color: avgFunding10 !== null ? BRIGHT : DIM, fontWeight: 600, fontSize: "15px" }}>{avgFunding10 !== null ? `${fmtFunding(avgFunding10)}/8h` : "—"}</div>
                  <div style={{ color: DIM, fontSize: "11px", marginTop: "2px" }}>{avgFunding10 !== null ? "top 10 by OI · Orderly" : "unread"}</div>
                </div>
              </div>
            </div>
            {/* Also active: sized to its rows, as one line of chips above the movers (it used to sit in its own column beside a much taller card) */}
            {alsoActive.length > 0 && (
              <Card style={{ padding: "8px 14px" }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px 16px" }}>
                  <span style={{ color: DIM, fontSize: "10px", letterSpacing: "0.12em", opacity: 0.9 }}>ALSO ACTIVE · FUNDING 8H</span>
                  {alsoActive.map(a => (
                    <div key={a.name} role="button" tabIndex={0} onClick={() => openMarket(a.name)} onKeyDown={pressKey(() => openMarket(a.name))} style={{ display: "inline-flex", alignItems: "center", gap: "8px", minHeight: 32, fontSize: "12px", cursor: "pointer" }}>
                      <span style={{ color: MUTED }}>{a.name}</span>
                      <span style={{ color: fundingPast(a) ? SIGNAL.watch : MUTED, fontVariantNumeric: "tabular-nums" }}>{fmtFunding(a.funding)}</span>
                    </div>
                  ))}
                </div>
              </Card>
            )}
            {/* Movers 24h: gainers and losers side by side (stacked on a phone); the sparkline carries the direction */}
            <Card>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px", marginBottom: "10px" }}>
                <SectionTitle style={{ marginBottom: 0 }}>MOVERS 24H</SectionTitle>
                <span style={{ color: DIM, fontSize: "10px" }}>via CoinGecko</span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0, 1fr)" : "repeat(2, minmax(0, 1fr))", gap: isMobile ? "12px" : "24px" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ color: MUTED, fontSize: "10px", letterSpacing: "0.08em", marginBottom: "6px" }}>▲ GAINERS</div>
                  {movers?.gainers.map(g => moverRow(g, true)) ?? <div style={{ color: DIM, fontSize: "12px" }}>{loading ? "Loading…" : "Could not load movers. It retries on its own."}</div>}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ color: MUTED, fontSize: "10px", letterSpacing: "0.08em", marginBottom: "6px" }}>▼ LOSERS</div>
                  {movers?.losers.map(l => moverRow(l, false)) ?? <div style={{ color: DIM, fontSize: "12px" }}>{loading ? "Loading…" : "Could not load movers. It retries on its own."}</div>}
                </div>
              </div>
            </Card>
            {/* Footer: one quiet sources line; the two rule lines open from a toggle */}
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "4px 12px", color: DIM, fontSize: "11px", fontFamily: "var(--nx-font-ui, sans-serif)" }}>
                <span>Data: CoinGecko · OKX · Orderly Network · alternative.me · refreshes every {REFRESH_INTERVAL}s</span>
                <button type="button" aria-expanded={notes} onClick={() => setNotes(v => !v)} className="nx-text-action"
                  style={{ fontFamily: "var(--nx-font-ui, sans-serif)", fontSize: "11px", color: C.text.fog, background: "none", border: "none", padding: 0, cursor: "pointer" }}>{notes ? "Hide how the lines work" : "How the lines work"}</button>
              </div>
              {notes && (
                <div style={{ color: DIM, fontSize: "11px", lineHeight: 1.6, fontFamily: "var(--nx-font-ui, sans-serif)" }}>
                  <div>Lines: funding above +{FUNDING_LONGS_PCT}% or below {FUNDING_SHORTS_PCT}% per 8h · OI above {OI_CONC_X}× ({OI_ELEV_X}×) 24h volume on markets trading over $100K · majors’ funding percentile ticks at {PCT_LOW}th / {PCT_HIGH}th.</div>
                  <div><SideWords text={"More accounts long = ratio above "} />{LS_HEAVY_LONG}<SideWords text={"; more accounts short = below "} />{LS_HEAVY_SHORT}. A count of accounts on OKX, not measured.</div>
                </div>
              )}
            </div>
          </div>
        </Fold>
      </div>

    </div>
  );
}
