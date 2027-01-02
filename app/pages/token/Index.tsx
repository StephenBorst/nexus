// ── Nexus token terminal (/token) ────────────────────────────────────────────
// A Definitive-style spot terminal: search any token → identity + live stats header,
// a candlestick chart, the live trade tape, and a trade panel. Built on public data
// (DexScreener + GeckoTerminal, client-side) so it works for any token, and HONEST about
// execution — Nexus has no spot venue, so the CTA routes to where an order can actually
// fill: our own perp page when the token is a listed Orderly market, else a deep-link to
// the token's pool. No fake order tabs, no dead "Buy" button.
import { CoinPaperRuns, CoinPaperStrip } from "@/components/CoinPaperRuns";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { generatePageTitle } from "@/utils/utils";
import { readingShell } from "@/lib/pageShell.mjs";
import { pollWhileVisible } from "@/lib/visiblePoll.mjs";
import { getPageMeta } from "@/utils/seo";
import { renderSEOTags } from "@/utils/seo-tags";
import { useAccount, useWalletConnector } from "@orderly.network/hooks";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { SectionHeader } from "@/pages/lab/components";
import { TradeDeskFirst } from "@/components/TradeDeskSwitch";
import { FADE_FUNDING_FLOOR_PCT_YR } from "@/pages/lab/briefing";
import {
  searchToken, poolCandles, poolTrades, orderlyPerpSet, nexusSignal, swapQuote, chartCallMarks, chartLiqMap,
  fetchTakes, postTake, deleteTake, fetchCallerMerit, fetchMovers, fetchSymbolCallers, fetchPublicFeed,
  tokenLogo, perpMark, openCallCoins,
  fmtUsd, fmtTapeUsd, fmtPrice, fmtAge, shortAddr,
  type TokenPair, type Candle, type Trade, type NexusSignal, type SwapQuote, type CallMark, type LiqMap, type Take, type CallerMerit, type Mover, type SymbolCallers,
} from "./data";
import { SocialBar } from "@/components/SocialBar";
import { fetchHoldings, addRecent, getRecents, optimisticHolding, probeHeldToken, makeHolding, getCostBasis, addCostLot, type Holding, type CostLot } from "./holdings";
import { planBuy, planSell, executeSwap, readWalletTokenBalance, explorerTx, fmtTokenAmount, slippagePct, EVM_USDC, EVM_SIGNABLE_ROUTERS, type SwapPlan, type Eip1193 } from "./swapExec";
import { FlashSpotButton, FLASH_EVM } from "./FlashSpotButton";
import { SwapNotice } from "./SwapNotice";
import { tickerLabel } from "@/lib/tickerLabel.mjs";
import { FlashOrders } from "./FlashOrders";
import { CrossChainCard, hasTransferInFlight } from "./CrossChainCard";
import { Search, ArrowRight } from "lucide-react";
import { readSolBuys, recordSolBuy, addViewed, readViewed, writeViewed, viewedChanged, didYouMean, SPOT_MAJORS, needsSolanaFunds, openCallCount, callCountLine, poolCaution,
  readBrief, fundingPayLine, callerRecordLine, callDraft, chipMarks, chipKey, safeLogoUrl,
  callStrip, openChipLine, labRowLine, readLabOpen, writeLabOpen, EMPTY_STRIP_LINE } from "@/lib/spotDiscovery.mjs";
import { swapOutcome } from "@/lib/solSwapGuards.mjs";
import { reportSpotFill } from "@/lib/spotReport";
import { bestLine, bestGasNote, routeFor } from "@/lib/spotBest.mjs";
import { planSolBuy, planSolSell, executeSolBuy, executeSolSell, getSolWalletContext, fmtSolTokenAmount, solSlippagePct, solscanTx, SOL_INPUT, USDC_INPUT, type SolInput, type SolBuyPlan, type SolProvider } from "./solSwapExec";
import { getRuntimeConfigBoolean } from "@/utils/runtime-config";
// The app is Privy-based; a connected Solana wallet is NOT on useWalletConnector().wallet (that's the
// EVM slot). The Privy connector exposes walletEVM/walletSOL separately — walletSOL carries the Solana
// signer (provider.signTransaction/sendTransaction). Read through our own context (app/hooks/privySolana.ts,
// filled inside the Privy provider) so this page never pulls the wallet package in; {} before it loads.
import { usePrivySolana } from "@/hooks/privySolana";
import { useEscapeKey } from "@/utils/a11y";
import { useLabWallet } from "@/hooks/useLabAuth";
import { C, SIGNAL } from "@/config/theme";
import { Chevron, Pill, Stat, Tabs } from "@/components/ui";

// WooFi majors-swap widget — the in-app fill for the majors WooFi routes (BTC/ETH/SOL/USDC etc.),
// restored as an additive Spot panel (the old standalone /swap now redirects to /token). Lazy so its
// heavy third-party bundle only loads when a user opens the panel; it never touches the Fabric/Jupiter
// per-token routing below. WooFi is self-custodial and quotes its own majors; unlisted long-tail tokens
// still use the per-token Fabric/Jupiter in-app fill or the honest deep-link.
const WooFiWidget = lazy(() => import("@/components/WooFiWidget"));

// Canonical WETH per DexScreener chain slug — the always-available token→token target on a SELL
// (alongside the user's own recents). Address-list data only; the received token is NEVER approved
// (only the sold token is), so this is a display/convenience list, not a trust surface.
const WETH_BY_CHAIN: Record<string, string> = {
  base:     "0x4200000000000000000000000000000000000006",
  ethereum: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
  arbitrum: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
  optimism: "0x4200000000000000000000000000000000000006",
};

// Fire the global copilot (mounted in App) with a token-context question. The same
// nexus:assistant-ask contract the Lab's "Ask Nexus" chips use.
// Phone and tablet only: while an amount box has the keyboard, the swap card keeps its resting height (a keyboard that
// resizes the page would shrink the svh min-height), and closing the keyboard blurs the box so the dock comes back.
function holdSpotCard(e: { currentTarget: HTMLInputElement }) {
  const input = e.currentTarget;
  const card = input.closest<HTMLElement>(".nx-spot-first");
  const vv = window.visualViewport;
  if (!card || !vv || !window.matchMedia("(max-width: 1023.98px)").matches) return;
  const full = vv.height;
  let open = false;
  let blurred = false;
  card.style.minHeight = card.getBoundingClientRect().height + "px";
  const release = () => { card.style.minHeight = ""; vv.removeEventListener("resize", onResize); };
  const onResize = () => {
    if (full - vv.height > 120) { open = true; return; }
    if (!open) return;
    open = false;
    if (blurred) release(); else input.blur();
  };
  // With the keyboard still up, hold until it has gone, so the button being tapped doesn't move from under the finger.
  input.addEventListener("blur", () => { blurred = true; if (!open) release(); }, { once: true });
  vv.addEventListener("resize", onResize);
}

function askNexus(prompt: string) {
  window.dispatchEvent(new CustomEvent("nexus:assistant-ask", { detail: { prompt } }));
}

// Relative age for a TAKE (createdAt is ms).
function takeAge(ts: number): string {
  const m = Math.floor((Date.now() - ts) / 60000);
  const h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d > 0) return `${d}d`;
  if (h > 0) return `${h}h`;
  if (m > 0) return `${m}m`;
  return "now";
}
// Token age from a creation timestamp (ms) — for the About panel.
function tokenAgeLabel(ts: number | null): string {
  if (!ts) return "—";
  const days = Math.floor((Date.now() - ts) / 86400000);
  if (days >= 365) return `${(days / 365).toFixed(1)}y`;
  if (days >= 1) return `${days}d`;
  const h = Math.floor((Date.now() - ts) / 3600000);
  return h > 0 ? `${h}h` : "new";
}

// The funding verdict for a listed market (a rule the scoreboard doesn't grade), read EXACTLY as the Board reads it (the server
// verdict + the ONE shared economic floor) so the terminal can't disagree with the Lab. Funding, who pays, the open call
// count and "a mechanical rule, not graded." sit on the brief line under it (readBrief, spotDiscovery.mjs).
function nexusReadLabel(sig: NexusSignal): { label: string; color: string; why: string } {
  const dir = sig.fadeDir === "LONG" || sig.fadeDir === "SHORT" ? sig.fadeDir : null;
  const annual = sig.fundingAnnualPct ?? 0;
  const bigEnough = Math.abs(annual) >= FADE_FUNDING_FLOOR_PCT_YR;
  const isFade = sig.verdict === "FADE" && !!dir && bigEnough;
  // A verdict word, not money: bone, never green (docs/brand.md).
  if (isFade) return { label: `FADE ${dir}`, color: "#ededf0", why: `The crowd is stretched ${dir === "SHORT" ? "long" : "short"}.` };
  if (sig.verdict === "FADE" || sig.verdict === "WATCH") return { label: "WATCHING", color: "#a1a1aa", why: "Elevated, not stretched vs its own range." };
  return { label: "BALANCED", color: "#a1a1aa", why: "No crowd extreme to fade." };
}

// A token's logo, or its first letter when there's none (or the image fails). Only hosts safeLogoUrl allows.
function TokenLogo({ src, sym, size = 36 }: { src?: string | null; sym: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const safe = src ? safeLogoUrl(src) : null;
  useEffect(() => { setBroken(false); }, [safe]);
  if (safe && !broken) {
    return <img src={safe} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)}
      style={{ width: size, height: size, borderRadius: "50%", flexShrink: 0, background: BG, objectFit: "cover" }} />;
  }
  return (
    <span aria-hidden style={{ width: size, height: size, borderRadius: "50%", background: BG, border: `1px solid ${BORD}`, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: Math.max(8, Math.round(size * 0.42)), color: MUT, lineHeight: 1 }}>
      {(sym || "?").slice(0, 1).toUpperCase()}
    </span>
  );
}

// Default Spot landing pair: canonical wrapped SOL on Solana (from SPOT_MAJORS / CANONICAL_SPOT).
const DEFAULT_SPOT_QUERY = SPOT_MAJORS.find((m) => m.sym === "SOL")?.ca || "So11111111111111111111111111111111111111112";
function canonicalQueryFor(raw: string): string {
  const q = raw.trim();
  const sym = q.replace(/^\$/, "").toUpperCase();
  const hit = SPOT_MAJORS.find((m) => m.sym === sym);
  return hit?.ca || q;
}
const SPOT_SHEEN: React.CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };

// The plain-text "next action" link used across the token page's empty states and the perp badge row.
const NEXT_ACTION: React.CSSProperties = {
  background: "none", border: "none", padding: "4px 0", cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 12.5,
  fontWeight: 600, color: "#ededf0", textAlign: "left",
};

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const BG = "#050608", CARD = "#050608", BORD = "#232327", BORD2 = "#1a1a1e";
const RAISED = "#181b20"; // what floats over the page
const BRIGHT = "#f4f4f5", FOG = "#a1a1aa", MUT = FOG, FAINT = FOG;
const POS = "#3ecf8e", NEG = "#f7525f";
// The phone Buy/Sell bar sits at the bottom edge, above the phone's home-indicator inset. Spot has no
// SDK bottom nav (it shows only on Markets/Trade/Portfolio) and the ◆ orb sits at 84px, clear above it.
const STICKY_BAR_BOTTOM = "calc(12px + var(--nx-nav-offset, var(--nx-safe-bottom, 0px)))";
// The gap under the bar (its 12px offset plus 2px of air). A ticket rising from below meets the bar the
// moment its top passes the bar's BOTTOM edge, so that's where the bar hides. The home-indicator inset
// is added at runtime (safeAreaBottomPx), since the bar sits that much higher on those phones.
const STICKY_BAR_CLEARANCE = 14;
// env(safe-area-inset-bottom) as pixels: CSS knows it, JS doesn't, so read it off a hidden probe.
function safeAreaBottomPx(): number {
  try {
    const d = document.createElement("div");
    d.style.cssText = "position:fixed;bottom:0;left:0;visibility:hidden;pointer-events:none;padding-bottom:var(--nx-nav-offset, var(--nx-safe-bottom, 0px))";
    document.body.appendChild(d);
    const v = parseFloat(getComputedStyle(d).paddingBottom) || 0;
    d.remove();
    return v;
  } catch { return 0; }
}

// Uniswap `chain` param by DexScreener chainId — the honest spot deep-link for EVM tokens
// we don't list as a perp. Solana routes to Jupiter; anything else falls back to the pool page.
const UNISWAP_CHAIN: Record<string, string> = {
  ethereum: "mainnet", base: "base", arbitrum: "arbitrum", optimism: "optimism",
  polygon: "polygon", bsc: "bnb", avalanche: "avalanche", blast: "blast", zora: "zora", celo: "celo",
};
function tradeLink(pair: TokenPair, isPerp: boolean): { href: string; venue: string; internal: boolean } {
  if (isPerp) return { href: `/perp/PERP_${pair.baseSymbol}_USDC`, venue: "Nexus perp", internal: true };
  if (pair.chainId === "solana" && pair.baseAddress) return { href: `https://jup.ag/swap/SOL-${pair.baseAddress}`, venue: "Jupiter", internal: false };
  const uni = UNISWAP_CHAIN[pair.chainId];
  if (uni && pair.baseAddress) return { href: `https://app.uniswap.org/swap?chain=${uni}&outputCurrency=${pair.baseAddress}`, venue: "Uniswap", internal: false };
  return { href: pair.url || "#", venue: pair.dexId || "the pool", internal: false };
}

// ── candlestick chart (dependency-free SVG; the mini-app pattern, scaled up) ───
const TIMEFRAMES: { label: string; tf: string; agg: number }[] = [
  { label: "5m", tf: "minute", agg: 5 },
  { label: "1H", tf: "hour", agg: 1 },
  { label: "4H", tf: "hour", agg: 4 },
  { label: "1D", tf: "day", agg: 1 },
];
const LONG_TF = 2; // from 4H up the chart reaches weeks back, past the newest calls: its call marks need the whole feed
const REREAD_MS = 60_000; // the candles, the funding read and the liquidation levels keep their own slow clock, not the price's
const QUOTE_RETRY_MS = 25_000;
// Congruent with the retired Lab Quick Trade chart: grid + right price axis + time axis +
// volume strip + MA(20/50) + crosshair, dependency-free SVG, measured width (no stretch). Fed by
// the pool's OHLCV so it works for any spot token, listed or not.
const CH_MA = [{ p: 20, c: "#ededf0" }, { p: 50, c: "#a1a1aa" /* C.text.fog */ }] as const;
const chFmtPx = (v: number) => (v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v >= 1 ? v.toFixed(2) : v >= 0.01 ? v.toFixed(4) : v.toPrecision(4));
// Small caller avatar for the graded-call markers (mirrors the Lab chart) — pfp with a monogram
// fallback so a broken image never leaves a blank marker.
function SpotCallAvatar({ pfp, name, ring }: { pfp: string | null; name: string | null; ring: string }) {
  const [err, setErr] = useState(false);
  const initial = (name || "◆").slice(0, 1).toUpperCase();
  return (
    <div style={{ width: 18, height: 18, borderRadius: "50%", overflow: "hidden", border: `1.5px solid ${ring}`, background: "#141416", boxShadow: "0 0 0 2px #050608", display: "flex", alignItems: "center", justifyContent: "center" }}>
      {pfp && !err ? <img src={pfp} alt="" referrerPolicy="no-referrer" onError={() => setErr(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span style={{ fontFamily: MONO, fontSize: 10, color: ring, fontWeight: 700 }}>{initial}</span>}
    </div>
  );
}
function Chart({ candles, loading, height, calls, liq, entries }: { candles: Candle[]; loading: boolean; height: number; calls?: CallMark[]; liq?: LiqMap | null; entries?: { t: number; price: number }[] }) {
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  const roRef = useRef<ResizeObserver | null>(null);
  const measureRef = useCallback((el: HTMLDivElement | null) => {
    if (roRef.current) { roRef.current.disconnect(); roRef.current = null; }
    if (!el) return;
    const measure = () => { const r = el.getBoundingClientRect(); if (r.width > 0) setWidth(r.width); };
    const ro = new ResizeObserver(measure); ro.observe(el); measure(); roRef.current = ro;
  }, []);
  const box: React.CSSProperties = { width: "100%", height, background: BG, border: `1px solid ${BORD}`, borderRadius: 8, position: "relative", overflow: "hidden" };
  if (!candles.length) return <div ref={measureRef} style={{ ...box, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 11, color: FAINT }}>{loading ? "loading chart…" : "no chart data for this pair"}</div>;

  const RPAD = 52, LPAD = 6, TOP = 22, TIMEH = 16, VOLH = 28, GAP = 6;
  const priceBottom = height - TIMEH - VOLH - GAP;
  const volTop = priceBottom + GAP, volBottom = height - TIMEH;
  const plotW = Math.max(60, width - LPAD - RPAD);
  const n = candles.length;
  const min = Math.min(...candles.map((d) => d.l)), max = Math.max(...candles.map((d) => d.h)), range = max - min || 1;
  const maxVol = Math.max(...candles.map((d) => d.v), 1);
  const slot = plotW / n;
  const x = (i: number) => LPAD + i * slot + slot / 2;
  const y = (v: number) => TOP + (1 - (v - min) / range) * (priceBottom - TOP);
  const vy = (v: number) => volBottom - (v / maxVol) * (volBottom - volTop);
  const bodyW = Math.max(1, slot * 0.62);
  const last = candles[n - 1], lastUp = last.c >= last.o;
  const priceLevels = [0, 0.25, 0.5, 0.75, 1].map((f) => min + range * f);
  const span = candles[n - 1].t - candles[0].t;
  const timeLabels = [0, 0.34, 0.67, 1].map((f) => {
    const i = Math.round(f * (n - 1)); const d = new Date(candles[i].t * 1000);
    const lab = span <= 86400 ? `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : `${d.getMonth() + 1}/${d.getDate()}`;
    return { x: x(i), lab };
  });
  // SMA(close) polylines over the visible candles — a rolling sum, O(n).
  const maLines: { p: number; c: string; d: string; last: number | null }[] = [];
  for (const { p, c } of CH_MA) {
    if (n < p) continue;
    let sum = 0, d = "", started = false, lastV: number | null = null;
    for (let i = 0; i < n; i++) { sum += candles[i].c; if (i >= p) sum -= candles[i - p].c; if (i >= p - 1) { const v = sum / p; lastV = v; d += `${started ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`; started = true; } }
    if (d) maLines.push({ p, c, d, last: lastV });
  }
  const hc = hover != null && hover < n ? candles[hover] : null;

  // ── overlays (listed-perp only): graded call markers + estimated liq bands, mapped onto this
  //    chart's price/time axes (candle t is SECONDS; a call's t is ms). Fail-soft — anything out
  //    of the visible range is skipped. The same Nexus social + liq layer the Lab chart carries. ──
  const t0 = candles[0].t, t1 = candles[n - 1].t, tspan = t1 - t0 || 1;
  const xOfTime = (ms: number) => LPAD + ((ms / 1000 - t0) / tspan) * plotW;
  const callMarks = (calls || [])
    .filter((c) => c.t / 1000 >= t0 && c.t / 1000 <= t1)
    .slice(0, 16)
    .map((c) => ({ ...c, cx: xOfTime(c.t), cy: c.entry >= min && c.entry <= max ? y(c.entry) : (c.entry < min ? priceBottom - 8 : TOP + 8) }));
  // YOUR entry markers (from tracked in-app buys) — small ⊕ pins at your buy price/time.
  const entryMarks = (entries || [])
    .filter((e) => e.t / 1000 >= t0 && e.t / 1000 <= t1 && e.price >= min && e.price <= max)
    .slice(0, 24)
    .map((e) => ({ cx: xOfTime(e.t), cy: y(e.price), price: e.price }));
  const liqBands = liq ? [
    ...(liq.below || []).map((c) => ({ price: c.price, mag: c.mag, dir: "long" as const })),
    ...(liq.above || []).map((c) => ({ price: c.price, mag: c.mag, dir: "short" as const })),
  ].filter((c) => Number.isFinite(c.price) && c.price >= min && c.price <= max && (Number(c.mag) || 0) > 0) : [];
  const maxLiqMag = Math.max(...liqBands.map((c) => Number(c.mag) || 0), 1);
  const liqRects = liqBands.map((c) => ({ dir: c.dir, price: c.price, yy: y(c.price), w: Math.max(10, (Number(c.mag) / maxLiqMag) * plotW * 0.42) }));
  const topLong = liqRects.filter((b) => b.dir === "long").sort((a, b) => b.w - a.w)[0];
  const topShort = liqRects.filter((b) => b.dir === "short").sort((a, b) => b.w - a.w)[0];

  return (
    <div ref={measureRef} style={box}>
      {maLines.length > 0 && (
        <div style={{ position: "absolute", top: 5, left: 8, zIndex: 2, display: "flex", gap: 10, fontFamily: MONO, fontSize: 10, letterSpacing: "0.02em", pointerEvents: "none" }}>
          {maLines.map((m) => <span key={m.p} style={{ color: m.c }}>MA{m.p} {m.last != null ? `$${chFmtPx(m.last)}` : "—"}</span>)}
        </div>
      )}
      <svg width={width} height={height} style={{ display: "block", position: "absolute", top: 0, left: 0, cursor: "crosshair" }}
        onMouseMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const i = Math.round((e.clientX - r.left - LPAD - slot / 2) / slot); setHover(Math.max(0, Math.min(n - 1, i))); }}
        onMouseLeave={() => setHover(null)}>
        <defs><clipPath id="spot-price-clip"><rect x={LPAD} y={TOP} width={plotW} height={Math.max(0, priceBottom - TOP)} /></clipPath></defs>
        {priceLevels.map((p, i) => (
          <g key={i}>
            <line x1={LPAD} x2={LPAD + plotW} y1={y(p)} y2={y(p)} stroke="#ffffff0d" strokeWidth={1} />
            <text x={width - RPAD + 6} y={y(p) + 3} fontFamily={MONO} fontSize={9} fill={FAINT} stroke={BG} strokeWidth={2.2} paintOrder="stroke" strokeLinejoin="round">{chFmtPx(p)}</text>
          </g>
        ))}
        {timeLabels.map((t, i) => (
          <g key={i}>
            <line x1={t.x} x2={t.x} y1={TOP} y2={priceBottom} stroke="#ffffff0d" strokeWidth={1} />
            <text x={t.x} y={height - 4} fontFamily={MONO} fontSize={9} fill={FAINT} textAnchor="middle">{t.lab}</text>
          </g>
        ))}
        {candles.map((d, i) => {
          const up = d.c >= d.o, col = up ? POS : NEG, cx = x(i);
          const yTop = Math.min(y(d.o), y(d.c)), bh = Math.max(0.8, Math.abs(y(d.c) - y(d.o)));
          return (
            <g key={i} opacity={hover != null && hover !== i ? 0.85 : 1}>
              <line x1={cx} x2={cx} y1={y(d.h)} y2={y(d.l)} stroke={col} strokeWidth={1} />
              <rect x={cx - bodyW / 2} y={yTop} width={bodyW} height={bh} fill={col} />
              <rect x={cx - bodyW / 2} y={vy(d.v)} width={bodyW} height={Math.max(0.5, volBottom - vy(d.v))} fill={col} opacity={0.3} />
            </g>
          );
        })}
        {maLines.length > 0 && <g clipPath="url(#spot-price-clip)">{maLines.map((m) => <path key={m.p} d={m.d} fill="none" stroke={m.c} strokeWidth={m.p === 20 ? 1.4 : 1.1} strokeLinejoin="round" strokeLinecap="round" opacity={0.95} />)}</g>}
        {liqRects.map((b, i) => {
          const col = b.dir === "long" ? NEG : POS, xRight = LPAD + plotW;
          return (
            <g key={`liq-${i}`}>
              <rect x={xRight - b.w} y={b.yy - 4} width={b.w} height={8} fill={col} opacity={0.13} />
              <line x1={LPAD} x2={xRight} y1={b.yy} y2={b.yy} stroke={col} strokeWidth={0.8} strokeDasharray="2 5" opacity={0.4} />
            </g>
          );
        })}
        {topLong && <text x={LPAD + plotW - topLong.w - 5} y={topLong.yy - 4} fontFamily={MONO} fontSize={8} fill={NEG} textAnchor="end" opacity={0.95} stroke={BG} strokeWidth={2.2} paintOrder="stroke" strokeLinejoin="round">long-liq ▼ {chFmtPx(topLong.price)}</text>}
        {topShort && (!topLong || Math.abs(topShort.yy - topLong.yy) > 15) && <text x={LPAD + plotW - topShort.w - 5} y={topShort.yy + 9} fontFamily={MONO} fontSize={8} fill={POS} textAnchor="end" opacity={0.95} stroke={BG} strokeWidth={2.2} paintOrder="stroke" strokeLinejoin="round">short-liq ▲ {chFmtPx(topShort.price)}</text>}
        <line x1={LPAD} x2={LPAD + plotW} y1={y(last.c)} y2={y(last.c)} stroke={lastUp ? POS : NEG} strokeWidth={0.6} strokeDasharray="1 3" opacity={0.6} />
        <rect x={width - RPAD} y={y(last.c) - 8} width={RPAD} height={16} fill={lastUp ? POS : NEG} />
        <text x={width - RPAD + RPAD / 2} y={y(last.c) + 3.5} fontFamily={MONO} fontSize={9} fill="#050608" fontWeight={700} textAnchor="middle">{chFmtPx(last.c)}</text>
        {entryMarks.map((e, i) => (
          <g key={`entry-${i}`}>
            <line x1={LPAD} x2={LPAD + plotW} y1={e.cy} y2={e.cy} stroke={BRIGHT} strokeWidth={0.5} strokeDasharray="1 4" opacity={0.35} />
            <circle cx={e.cx} cy={e.cy} r={4.5} fill={BRIGHT} stroke={BG} strokeWidth={1.5} />
            <line x1={e.cx - 2} x2={e.cx + 2} y1={e.cy} y2={e.cy} stroke="#050608" strokeWidth={1.1} />
            <line x1={e.cx} x2={e.cx} y1={e.cy - 2} y2={e.cy + 2} stroke="#050608" strokeWidth={1.1} />
          </g>
        ))}
        {hc && hover != null && <line x1={x(hover)} x2={x(hover)} y1={TOP} y2={volBottom} stroke="#ffffff" strokeWidth={0.6} strokeDasharray="2 3" opacity={0.35} />}
      </svg>
      {hc && (
        <div style={{ position: "absolute", top: TOP + 4, left: 8, zIndex: 2, background: "#0f0f11ee", border: `1px solid ${BORD}`, borderRadius: 4, padding: "5px 8px", fontFamily: MONO, fontSize: 9.5, color: MUT, pointerEvents: "none", lineHeight: 1.5 }}>
          <span style={{ color: FAINT }}>{new Date(hc.t * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span><br />
          O <span style={{ color: BRIGHT }}>{chFmtPx(hc.o)}</span> H <span style={{ color: BRIGHT }}>{chFmtPx(hc.h)}</span> L <span style={{ color: BRIGHT }}>{chFmtPx(hc.l)}</span> C <span style={{ color: hc.c >= hc.o ? POS : NEG }}>{chFmtPx(hc.c)}</span>
        </div>
      )}
      {callMarks.map((c, i) => (
        <div key={`${c.wallet}-${i}`} title={`${c.name || `${c.wallet.slice(0, 6)}…`} · ${c.dir} @ $${chFmtPx(c.entry)}`}
          style={{ position: "absolute", left: c.cx, top: c.cy, transform: "translate(-50%,-50%)", zIndex: 2, pointerEvents: "none" }}>
          <SpotCallAvatar pfp={c.pfp} name={c.name} ring={c.dir === "LONG" ? BRIGHT : MUT} />
        </div>
      ))}
      {(callMarks.length > 0 || liqRects.length > 0 || entryMarks.length > 0) && (
        <div style={{ position: "absolute", bottom: TIMEH + 3, right: 8, zIndex: 2, fontFamily: MONO, fontSize: 10, color: FAINT, letterSpacing: "0.04em", display: "flex", gap: 10, background: "#050608d9", padding: "2px 6px", borderRadius: 3, pointerEvents: "none" }}>
          {liqRects.length > 0 && <span>⚡ est. liq · <span style={{ color: NEG }}>long▼</span> <span style={{ color: POS }}>short▲</span></span>}
          {callMarks.length > 0 && <span>{callMarks.length} closed call{callMarks.length === 1 ? "" : "s"}</span>}
          {entryMarks.length > 0 && <span style={{ color: BRIGHT }}>⊕ your entries</span>}
        </div>
      )}
    </div>
  );
}

// ── YOUR WALLET strip — read-only spot holdings, a launcher + (later) MAX source ──
// Connected only; disconnected renders nothing. Each row opens that token on Spot.
function HoldingsStrip({ holdings, loading, onOpen, empty }: { holdings: Holding[]; loading: boolean; onOpen: (h: Holding) => void; empty?: React.ReactNode }) {
  return (
    <div className="nx-spot-hold" style={{ marginBottom: 14 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: MUT }}>Your wallet</span>
      </div>
      {loading && holdings.length === 0 ? (
        <div style={{ fontFamily: MONO, fontSize: 11, color: FAINT, minHeight: 44, display: "flex", alignItems: "center" }}>reading balances…</div>
      ) : holdings.length === 0 ? (
        empty ?? <div style={{ fontFamily: UI, fontSize: 12.5, color: MUT }}>No spot tokens in this wallet.</div>
      ) : (
        <div className="nx-chip-rail" style={{ paddingBottom: 4 }}>
          {holdings.map((h, i) => (
            <button key={`${h.chain}-${h.sym}-${i}`} type="button" onClick={() => onOpen(h)} className="nx-pill-dark"
              style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 7, padding: "0 14px", minHeight: 44, cursor: "pointer", fontFamily: UI }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: BRIGHT }}>{h.sym}</span>
              <span style={{ fontSize: 11.5, color: FOG, fontVariantNumeric: "tabular-nums" }}>{h.amountLabel}</span>
              <span style={{ fontSize: 11.5, color: MUT, fontVariantNumeric: "tabular-nums" }}>· {h.usdLabel}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── MARKET DISCOVERY (Spot landing below the ticket) ─────────────────────────────────────────────
// Replaces the stacked Majors pill wall, Public calls pill cloud, and 3 Movers pill clouds with a
// single compact, tabbed Obsidian Mercury list (one active tab at a time, tabular numerals, green/red
// strictly on 24h % change or graded W/L). Tapping any row loads that token directly into the swap
// ticket above. Fixed minHeight skeleton keeps CLS < 0.05 while Orderly / feed load.
type DiscoveryTab = "gainers" | "losers" | "active" | "calls";
type StripChip = { coin: string; calls: number; awaiting: number; wins: number; losses: number };
type StripMode = "open" | "graded" | "empty" | null;

const DISCOVERY_TABS: { id: DiscoveryTab; label: string }[] = [
  { id: "gainers", label: "Gainers" },
  { id: "losers", label: "Losers" },
  { id: "active", label: "Most active" },
  { id: "calls", label: "Public calls" },
];

function MarketDiscovery({ activeSym, onPick, onPost }: { activeSym: string | null; onPick: (sym: string) => void; onPost: () => void }) {
  const [tab, setTab] = useState<DiscoveryTab>("gainers");
  const [movers, setMovers] = useState<{ gainers: Mover[]; losers: Mover[]; active: Mover[] } | null>(null);
  const [moversDone, setMoversDone] = useState(false);
  const [strip, setStrip] = useState<{ mode: StripMode; chips: StripChip[] } | null>(null);
  const [stripDone, setStripDone] = useState(false);

  useEffect(() => {
    let alive = true;
    const loadMovers = () => fetchMovers()
      .then((d) => { if (alive) { setMovers(d); setMoversDone(true); } })
      .catch(() => { if (alive) setMoversDone(true); });
    loadMovers();
    const stop = pollWhileVisible(loadMovers, 60000);
    return () => { alive = false; stop(); };
  }, []);

  // The whole public feed is 557 KB and only this tab draws it: read when the tab is opened, and while it stays open.
  const callsOpen = tab === "calls";
  useEffect(() => {
    if (!callsOpen) return;
    let alive = true;
    const loadCalls = () => Promise.all([fetchPublicFeed(), orderlyPerpSet()])
      .then(([rows, listed]) => { if (alive) { setStrip(callStrip(rows, listed) as { mode: StripMode; chips: StripChip[] }); setStripDone(true); } })
      .catch(() => { if (alive) setStripDone(true); });
    loadCalls();
    const stop = pollWhileVisible(loadCalls, 60000);
    return () => { alive = false; stop(); };
  }, [callsOpen]);

  const moverRows = tab === "gainers" ? movers?.gainers ?? []
    : tab === "losers" ? movers?.losers ?? []
    : tab === "active" ? movers?.active ?? []
    : [];

  const normActive = (activeSym || "").toUpperCase();

  return (
    <section aria-label="Market discovery" className="nx-obsidian" style={{ overflow: "hidden", borderRadius: 16 }}>
      <span aria-hidden className="nx-sheen-panel" style={SPOT_SHEEN} />
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, padding: "14px 16px 8px" }}>
        <h2 style={{ margin: 0, fontFamily: UI, fontSize: 15, fontWeight: 600, color: BRIGHT }}>Markets</h2>
        <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: MUT }}>
          {tab === "calls" ? (strip?.mode === "open" ? "in flight" : strip?.mode === "graded" ? "7d settled" : "public feed") : "24h · tap to load"}
        </span>
      </div>

      <div role="tablist" aria-label="Market lists" className="nx-spot-tablist">
        {DISCOVERY_TABS.map((t) => {
          const on = tab === t.id;
          return (
            <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => setTab(t.id)}
              className={`nx-spot-tab${on ? " nx-labtab" : ""}`}>
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Fixed minHeight prevents layout shift while movers/feed arrive (CLS < 0.05). */}
      <div style={{ minHeight: 312, display: "flex", flexDirection: "column" }}>
        {tab === "calls" ? (
          !stripDone ? (
            <div aria-busy="true" style={{ padding: "8px 0" }}>
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 52, padding: "0 16px", borderTop: i === 0 ? "none" : "1px solid rgba(255,255,255,0.06)" }}>
                  <span className="nx-spot-skel" style={{ width: 28, height: 28, borderRadius: "50%", flexShrink: 0 }} />
                  <span className="nx-spot-skel" style={{ width: "36%" }} />
                  <span className="nx-spot-skel" style={{ width: "26%", marginLeft: "auto" }} />
                </div>
              ))}
            </div>
          ) : !strip?.mode ? (
            <div style={{ padding: "28px 16px", fontFamily: UI, fontSize: 13, color: MUT }}>
              Public calls unavailable right now.
            </div>
          ) : strip.mode === "empty" || !strip.chips.length ? (
            <div style={{ padding: "28px 16px", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
              <span style={{ fontFamily: UI, fontSize: 13, color: MUT }}>{EMPTY_STRIP_LINE}</span>
              <button type="button" onClick={onPost} className="nx-pill-dark"
                style={{ minHeight: 44, padding: "0 16px", fontFamily: UI, fontSize: 13, fontWeight: 600, color: BRIGHT }}>
                Post a call →
              </button>
            </div>
          ) : (
            <div>
              {strip.chips.map((c) => {
                const isActive = c.coin.toUpperCase() === normActive;
                const open = strip.mode === "open";
                return (
                  <button key={c.coin} type="button" className="nx-spot-row" data-active={isActive} onClick={() => onPick(c.coin)}>
                    <span className="nx-avatar-ring" aria-hidden style={{ width: 28, height: 28, borderRadius: "50%", background: BG, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 11, color: FOG }}>
                      {c.coin.slice(0, 1)}
                    </span>
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <span style={{ display: "block", fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: BRIGHT }}>{c.coin}</span>
                      <span style={{ display: "block", fontFamily: UI, fontSize: 11.5, color: MUT, marginTop: 1 }}>
                        {open ? openChipLine(c) : "Settled from public price"}
                      </span>
                    </span>
                    {open ? (
                      <span style={{ fontFamily: UI, fontSize: 12, fontWeight: 500, color: FOG, flexShrink: 0 }}>Load →</span>
                    ) : (
                      <span style={{ fontFamily: MONO, fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>
                        {c.wins > 0 && <span style={{ color: POS }}>{c.wins}W</span>}
                        {c.wins > 0 && c.losses > 0 && <span style={{ color: FAINT, fontWeight: 400 }}> · </span>}
                        {c.losses > 0 && <span style={{ color: NEG }}>{c.losses}L</span>}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )
        ) : !moversDone ? (
          <div aria-busy="true" style={{ padding: "8px 0" }}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 52, padding: "0 16px", borderTop: i === 0 ? "none" : "1px solid rgba(255,255,255,0.06)" }}>
                <span className="nx-spot-skel" style={{ width: 28, height: 28, borderRadius: "50%", flexShrink: 0 }} />
                <span className="nx-spot-skel" style={{ width: "28%" }} />
                <span className="nx-spot-skel" style={{ width: "20%", marginLeft: "auto" }} />
                <span className="nx-spot-skel" style={{ width: 56 }} />
              </div>
            ))}
          </div>
        ) : !moverRows.length ? (
          <div style={{ padding: "28px 16px", fontFamily: UI, fontSize: 13, color: MUT }}>
            Market movers unavailable right now. Search any ticker or contract above.
          </div>
        ) : (
          <div>
            {moverRows.slice(0, 6).map((r) => {
              const isActive = r.sym.toUpperCase() === normActive;
              const up = r.changePct >= 0;
              return (
                <button key={r.sym} type="button" className="nx-spot-row" data-active={isActive} onClick={() => onPick(r.sym)}>
                  <span className="nx-avatar-ring" aria-hidden style={{ width: 28, height: 28, borderRadius: "50%", background: BG, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 11, color: FOG }}>
                    {r.sym.slice(0, 1)}
                  </span>
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: BRIGHT }}>{r.sym}</span>
                      {isActive && <span style={{ width: 5, height: 5, borderRadius: "50%", background: BRIGHT, flexShrink: 0 }} aria-label="Loaded in ticket" />}
                    </span>
                    {tab === "active" && (
                      <span style={{ display: "block", fontFamily: MONO, fontSize: 10.5, color: MUT, fontVariantNumeric: "tabular-nums", marginTop: 1 }}>
                        Vol {fmtUsd(r.volUsd)}
                      </span>
                    )}
                  </span>
                  <span style={{ fontFamily: MONO, fontSize: 12.5, color: FOG, fontVariantNumeric: "tabular-nums", textAlign: "right", flexShrink: 0 }}>
                    {fmtPrice(r.price)}
                  </span>
                  <span style={{ fontFamily: MONO, fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: up ? POS : NEG, textAlign: "right", width: 64, flexShrink: 0 }}>
                    {up ? "+" : "−"}{Math.abs(r.changePct).toFixed(1)}%
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

// ── who's positioned on THIS coin — the moat FOMO can't copy ───────────────────
// Not self-reported "I'm long": credible callers with an OPEN position or an active graded
// call on this symbol right now, each with earned merit + graded record, and a merit-weighted
// lean. Sits in the ◆ NEXUS sidebar for a listed market; renders nothing for an uncalled coin.
function CallersStrip({ coin, data, onOpen, expanded, setExpanded }: { coin: string; data: SymbolCallers; onOpen: (wallet: string) => void; expanded: boolean; setExpanded: (fn: (x: boolean) => boolean) => void }) {
  const rows = expanded ? data.callers : data.callers.slice(0, 5);
  // A plain count, no lean: the strip used to crown a merit-weighted "70% LONG" in green. Every graded
  // caller is net-negative today, so no side split until the verified board has a net-positive caller
  // (borst, 2026-10-12). Each row's side is a label, monochrome (green/red is for money only).
  const nCallers = data.participants;
  return (
    <div style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 12, padding: 14, marginBottom: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
        <span style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: BRIGHT }}>Callers on {coin}</span>
        <span style={{ marginLeft: "auto", fontFamily: UI, fontSize: 12.5, color: FOG }}>{nCallers} positioned</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {rows.map((c) => {
          return (
            <button key={c.wallet} onClick={() => onOpen(c.wallet)} className="nx-card-interactive"
              style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", background: "none", border: `1px solid ${BORD2}`, borderRadius: 8, padding: "8px 10px", cursor: "pointer" }}>
              {c.pfp
                ? <img src={c.pfp} alt="" style={{ width: 20, height: 20, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
                : <div style={{ width: 20, height: 20, borderRadius: "50%", background: BG, border: `1px solid ${BORD}`, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 10, color: MUT }}>{(c.displayName || c.wallet).slice(0, 1).toUpperCase()}</div>}
              <span style={{ fontFamily: MONO, fontSize: 10.5, color: BRIGHT, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 92 }}>{c.displayName || shortAddr(c.wallet)}</span>
              {c.meritRank?.glyph && (
                <span title={`${c.meritRank.title} caller`} style={{ fontFamily: MONO, fontSize: 10, fontWeight: 700, color: FOG, flexShrink: 0 }}>{c.meritRank.glyph}</span>
              )}
              {/* Win rate only ever beside its R and sample (callerRecordLine); no record reads "ungraded". */}
              <span title={c.record ? "Settled from public price: closed public calls, win rate, average R" : "No closed calls yet"}
                style={{ fontFamily: MONO, fontSize: 10, color: FAINT, flexShrink: 0, whiteSpace: "nowrap" }}>{callerRecordLine(c.record) as string}</span>
              <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", color: FOG, border: `1px solid ${BORD}`, borderRadius: 5, padding: "2px 6px", flexShrink: 0 }}>{c.direction}</span>
            </button>
          );
        })}
      </div>
      {data.callers.length > 5 && (
        <button onClick={() => setExpanded((x) => !x)} style={{ width: "100%", marginTop: 8, background: "none", border: "none", color: MUT, fontFamily: "var(--nx-font-ui)", fontSize: 12, cursor: "pointer", padding: "4px 0" }}>{expanded ? "show less ▴" : `+${data.callers.length - 5} more ▾`}</button>
      )}
      <div style={{ fontFamily: MONO, fontSize: 10, color: FAINT, marginTop: 8, lineHeight: 1.4 }}>Open positions + active public calls. Records settled on public price.</div>
    </div>
  );
}

// One line item in the swap confirm modal — a label, a right-aligned value, and an optional
// sub-line. accent (bone) for the enforced floor, danger (red) for a high price impact.
function ModalRow({ label, value, sub, accent, danger }: { label: string; value: string; sub?: string; accent?: boolean; danger?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, padding: "7px 0", borderBottom: `1px solid ${BORD2}` }}>
      <span style={{ fontFamily: UI, fontSize: 12.5, color: MUT, flexShrink: 0 }}>{label}</span>
      <span style={{ textAlign: "right", minWidth: 0 }}>
        <span style={{ display: "block", fontFamily: UI, fontSize: 13.5, fontWeight: 600, fontVariantNumeric: "tabular-nums", color: danger ? NEG : accent ? BRIGHT : BRIGHT, wordBreak: "break-word" }}>{value}</span>
        {sub && <span style={{ display: "block", fontFamily: MONO, fontSize: 10, color: FAINT, marginTop: 2 }}>{sub}</span>}
      </span>
    </div>
  );
}

export default function TokenTerminal() {
  const isMobile = useIsMobile();
  const { query } = useParams();
  const navigate = useNavigate();
  // The bridge prompt hands the cross-chain card a destination (+ the user's own Solana address)
  // through router state, never the URL.
  const location = useLocation();
  // xcFund: open the card in "Fund my trading account" mode (USDC to the trading wallet, then deposit).
  const xcPreset = (location.state as { xcTo?: string; xcRecipient?: string; xcFund?: boolean; xcOpen?: boolean } | null) || null;
  const xcRef = useRef<HTMLDivElement | null>(null);
  // Phone: a thin Buy/Sell bar sits at the bottom edge whenever the ticket is off screen; a tap
  // picks the side and brings the ticket into view. Nothing signs from the bar.
  const ticketRef = useRef<HTMLDivElement | null>(null);
  const [ticketInView, setTicketInView] = useState(true);
  const [ticketMode, setTicketMode] = useState<"swap" | "crosschain">(() => (
    (xcPreset?.xcTo || xcPreset?.xcFund || xcPreset?.xcOpen || hasTransferInFlight()) && !query ? "crosschain" : "swap"
  ));
  useEffect(() => {
    if (!(xcPreset?.xcTo || xcPreset?.xcFund || xcPreset?.xcOpen) || query) return;
    setTicketMode("crosschain");
    const t = setTimeout(() => xcRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
    return () => clearTimeout(t);
  }, [xcPreset?.xcTo, xcPreset?.xcFund, xcPreset?.xcOpen, query]);
  const [searchParams] = useSearchParams();
  // The board's "Trade on Spot" deep-links /token/:sym?venue=spot so a LISTED perp opens on the
  // Spot door, not its own book. Non-perp tokens are spot-only regardless (the toggle is perp-only).
  const wantSpot = searchParams.get("venue") === "spot";
  const isLanding = !query;
  const [pickedQuery, setPickedQuery] = useState<string>(DEFAULT_SPOT_QUERY);
  const [userPicked, setUserPicked] = useState(false);
  const activeQuery = query || pickedQuery;
  const [input, setInput] = useState(query || "");
  const [pair, setPair] = useState<TokenPair | null>(null);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  // A perp-preferred major (BTC/ETH/SOL/…) has no trusted DEX spot pair — instead of bouncing the
  // user out to the /perp book, we KEEP them in the Spot terminal and offer WooFi (majors swap) +
  // a link to the perp book. Holds the base symbol when that's the case; null otherwise.
  const [perpOnly, setPerpOnly] = useState<string | null>(null);
  // Other pairs the search found (ranked by liquidity) → the "Not this one?" line under the card.
  const [alts, setAlts] = useState<TokenPair[]>([]);
  // Recently viewed: the last 5 tokens opened in this browser (spotDiscovery.mjs). No wallet needed.
  const [viewed, setViewed] = useState(() => readViewed(typeof window !== "undefined" ? (() => { try { return window.localStorage; } catch { return null; } })() : null));
  const [candles, setCandles] = useState<Candle[]>([]);
  const [chartLoading, setChartLoading] = useState(false);
  const [tf, setTf] = useState(1); // index into TIMEFRAMES (1H default)
  const [trades, setTrades] = useState<Trade[]>([]);
  const [perpSet, setPerpSet] = useState<Set<string>>(new Set());
  // ?side=buy|sell prefills the ticket — the thesis "Express on Spot" deep-link sets it
  // (LONG→buy, SHORT→sell), so a fade never lands on the wrong side.
  const [side, setSide] = useState<"buy" | "sell">(searchParams.get("side") === "sell" ? "sell" : "buy");
  // A LONG thesis "Express on Spot" also carries its FROZEN R-dollar stop / TP1 (&sl=&tp=) so the
  // Flash bracket inherits them; read once from the URL (Flash uses them on the BUY side only).
  const spotSl = searchParams.get("sl") || "";
  const spotTp = searchParams.get("tp") || "";
  const [amount, setAmount] = useState("");
  // Perp-listed tokens can trade EITHER our own book (perp) OR spot — this picks which panel.
  // A SPOT SELL is sized by a typed token amount (sellAmt) or MAX (sellMax = the whole balance).
  const [venue, setVenue] = useState<"perp" | "spot">(wantSpot || !query ? "spot" : "perp");
  const [sellAmt, setSellAmt] = useState("");
  const [sellMax, setSellMax] = useState(false);
  const [sellUnit, setSellUnit] = useState<"token" | "usd">("token"); // type the sell in tokens or $
  // Token→token: what a SELL receives. null = USDC (the default, plain sell); a target = rotate the
  // sold token straight into another token in ONE swap. The sold token is still the only approve.
  const [sellOut, setSellOut] = useState<{ token: string; sym: string; decimals: number } | null>(null);
  const [tradeOpen, setTradeOpen] = useState(true); // collapse the buy/sell panel to give the chart room
  // The live tape starts folded on a phone, so the ticket sits right under the chart.
  const [tapeOpen, setTapeOpen] = useState(() => !isMobile);   // collapse the live tape too (same fold-away pattern)
  // Phone only: the read + callers fold behind one Lab row, open or folded as this browser last left it.
  const [labOpen, setLabOpenState] = useState(() => readLabOpen(typeof window !== "undefined" ? window.localStorage : undefined));
  const setLabOpen = useCallback((open: boolean) => { setLabOpenState(open); writeLabOpen(typeof window !== "undefined" ? window.localStorage : undefined, open); }, []);
  // Spot TAKES — ungraded bull/bear conviction on this token + discussion (FOMO-style, on identity).
  const [takes, setTakes] = useState<Take[]>([]);
  const [takesLoading, setTakesLoading] = useState(false);
  const [takeDir, setTakeDir] = useState<"BULL" | "BEAR">("BULL");
  const [takeText, setTakeText] = useState("");
  const [takeTarget, setTakeTarget] = useState("");
  const [takeBusy, setTakeBusy] = useState(false);
  const [meritMap, setMeritMap] = useState<Record<string, CallerMerit>>({}); // author wallet → earned graded rank
  const [tokenTab, setTokenTab] = useState<"takes" | "about">("takes"); // below-terminal organizer (FOMO-style)
  const [costLots, setCostLots] = useState<CostLot[]>([]); // your in-app buy lots for this token (cost basis + chart pins)
  const [copied, setCopied] = useState(false);
  const [sig, setSig] = useState<NexusSignal | null>(null);
  // Graded call markers + estimated liq for the chart — only for a LISTED perp (the Lab data).
  const [chartCalls, setChartCalls] = useState<CallMark[]>([]);
  const [chartLiq, setChartLiq] = useState<LiqMap | null>(null);
  // Credible callers positioned on THIS coin (open positions + active public calls) — the ◆ NEXUS
  // "who's on it" strip. Listed markets only (same honesty gate as the signal); null = render nothing.
  const [callers, setCallers] = useState<SymbolCallers | null>(null);
  const [callersOpen, setCallersOpen] = useState(false); // the callers card shows all rows (the hero count opens it)
  // GeckoTerminal's logo when DexScreener's pair has none (the header falls back to a first letter).
  const [gtLogo, setGtLogo] = useState<string | null>(null);
  // The connected wallet's coins with an open public call → dots on the Recent chips. null = not read.
  const [openCoins, setOpenCoins] = useState<Set<string> | null>(null);
  const [postingCall, setPostingCall] = useState(false);

  // Connected wallet → read-only spot holdings (no txs). Disconnected → no strip.
  const { state: acct } = useAccount();
  const wallet = (acct as { address?: string })?.address ?? null;
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [holdingsLoading, setHoldingsLoading] = useState(false);
  useEffect(() => {
    if (!wallet) { setHoldings([]); setHoldingsLoading(false); return; }
    let alive = true;
    setHoldingsLoading(true);
    fetchHoldings(wallet)
      .then((h) => { if (alive) setHoldings(h); })
      .catch(() => { if (alive) setHoldings([]); })
      .finally(() => { if (alive) setHoldingsLoading(false); });
    return () => { alive = false; };
  }, [wallet]);

  useEffect(() => { orderlyPerpSet().then(setPerpSet).catch(() => { /* no perp routing */ }); }, []);
  useEffect(() => { setInput(query || ""); }, [query]);

  // ── resolve the active token (preloaded default on landing, or URL query) → the deepest pair ──
  useEffect(() => {
    if (!activeQuery) { setPair(null); setNotFound(false); setPerpOnly(null); setAlts([]); return; }
    let alive = true;
    setLoading(true); setNotFound(false); setPerpOnly(null); setAlts([]);
    // independent watchdog: never leave the terminal on a spinner if the fetch hangs
    const paint = setTimeout(() => { if (alive) setLoading(false); }, 6500);
    // DexScreener 429s/timeouts return an empty set → a FALSE "no token found" for a real ticker
    // (BNKR resolves to its Base pool the moment DS responds). Retry ONCE on an empty, no-perp
    // result before dead-ending, so a transient blip never loses a legit token.
    const resolveToken = async () => {
      let r = await searchToken(activeQuery);
      if (!r.best && !r.perpBase) { await new Promise((res) => setTimeout(res, 700)); r = await searchToken(activeQuery); }
      return r;
    };
    resolveToken()
      .then(({ best, alts: others, perpBase }) => {
        if (!alive) return;
        setAlts(others || []);
        // A perp-preferred major (BTC/ETH/ZEC/POL/…) has no trusted DEX spot pair. We no longer
        // bounce the user out to the /perp book — WooFi now fills majors in-app, so KEEP them in
        // the Spot terminal (perpOnly card) with a WooFi swap + a link to the perp book.
        if (perpBase) { setPerpOnly(perpBase); setPair(null); setNotFound(false); return; }
        setPair(best); setNotFound(!best);
      })
      .catch(() => { if (alive) { setPair(null); setNotFound(true); } })
      .finally(() => { if (alive) { setLoading(false); clearTimeout(paint); } });
    return () => { alive = false; clearTimeout(paint); };
  }, [activeQuery]);

  // ── Tier 3 spot→perp fallback ──
  // A searched ticker with NO legit spot pair (searchToken returns best:null after the scam filter —
  // e.g. ZEC/APT/DOT, native L1s with only impostor wrappers) that IS a Nexus perp → surface the
  // perpOnly card (WooFi swap + perp-book link) rather than leaving a dead "not found" or ever showing
  // the $4-vol scam. Perp-listed names with real spot (SOL/BTC) resolve to a pair, so notFound is false
  // and this never fires for them.
  useEffect(() => {
    if (loading || !notFound || !activeQuery) return;
    const base = activeQuery.trim().replace(/^\$/, "").replace(/^PERP_/i, "").replace(/_USDC$/i, "").toUpperCase();
    if (base && perpSet.has(base)) { setPerpOnly(base); setNotFound(false); }
  }, [notFound, activeQuery, perpSet, loading]);

  // ── logo fallback ── DexScreener carries no image for many tokens; GeckoTerminal often does.
  useEffect(() => {
    setGtLogo(null);
    if (!pair?.baseAddress || pair.imageUrl) return;
    let alive = true;
    tokenLogo(pair.chainId, pair.baseAddress).then((u) => { if (alive) setGtLogo(u); }).catch(() => { /* first letter */ });
    return () => { alive = false; };
  }, [pair?.baseAddress, pair?.chainId, pair?.imageUrl]); // eslint-disable-line react-hooks/exhaustive-deps
  const logoSrc = pair ? (pair.imageUrl || gtLogo) : null;

  // ── recently viewed, kept in step with other tabs ── a coin opened in another tab (the Lab's "Express on Spot", a
  // second Spot tab) writes the list there; this page re-reads it on that tab's write and when it comes back into view.
  useEffect(() => {
    const store = () => { try { return window.localStorage; } catch { return null; } };
    const reread = () => setViewed(readViewed(store()));
    const onStorage = (e: StorageEvent) => { if (viewedChanged(e)) reread(); };
    const onVisible = () => { if (document.visibilityState === "visible") reread(); };
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.removeEventListener("storage", onStorage); document.removeEventListener("visibilitychange", onVisible); };
  }, []);

  // ── recently viewed ── a resolved token (by chain + CA) or a perp-only major (by ticker). Skip the
  // silent default landing preload so we never pollute a visitor's Recent history before they interact.
  useEffect(() => {
    if (isLanding && !userPicked) return;
    const entry = pair?.baseAddress
      ? { kind: "spot", chain: pair.chainId, ca: pair.baseAddress, sym: pair.baseSymbol, img: logoSrc || undefined }
      : perpOnly && !pair ? { kind: "perp", sym: perpOnly } : null;
    if (!entry) return;
    setViewed((prev) => {
      const next = addViewed(prev, entry);
      try { writeViewed(window.localStorage, next); } catch { /* storage blocked */ }
      return next;
    });
  }, [pair?.baseAddress, pair?.chainId, pair?.baseSymbol, perpOnly, logoSrc, isLanding, userPicked]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── everything read FOR the pair is keyed on its chain + address, never on the `pair` object (2027-01-02) ──
  // The price refresh below puts a new object in `pair` every 25 s. With [pair] as the key, each one re-read the chart, the
  // swap route, the funding read and the liquidation map, and blanked the chart to "loading" (spotEffects.test.mjs).

  // ── chart for the resolved pair (+ on timeframe change), re-read quietly once a minute ──
  useEffect(() => {
    if (!pair) { setCandles([]); return; }
    let alive = true;
    setChartLoading(true);
    const { tf: gtf, agg } = TIMEFRAMES[tf];
    // GeckoTerminal rate-limits (429) → a momentary empty that read as "no chart data" for a
    // perfectly good pool. Retry once after a short beat before giving up.
    const fetchOnce = () => poolCandles(pair.chainId, pair.pairAddress, gtf, agg, 100);
    fetchOnce()
      .then(async (c) => {
        if (c.length || !alive) return c;
        await new Promise((r) => setTimeout(r, 900));
        return alive ? fetchOnce() : c;
      })
      .then((c) => { if (alive) setCandles(c); })
      .catch(() => { if (alive) setCandles([]); })
      .finally(() => { if (alive) setChartLoading(false); });
    // the last candle keeps moving: no spinner, and a failed re-read keeps the chart on screen
    const stop = pollWhileVisible(() => fetchOnce().then((c) => { if (alive && c.length) setCandles(c); }).catch(() => { /* keep last */ }), REREAD_MS);
    return () => { alive = false; stop(); };
  }, [pair?.chainId, pair?.pairAddress, tf]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── live tape (polled) ──
  useEffect(() => {
    if (!pair) { setTrades([]); return; }
    let alive = true;
    const load = () => poolTrades(pair.chainId, pair.pairAddress).then((t) => { if (alive) setTrades(t); }).catch(() => { /* keep last */ });
    load();
    const id = setInterval(load, 20000);
    return () => { alive = false; clearInterval(id); };
  }, [pair?.chainId, pair?.pairAddress]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── header stats refresh (price moves) ──
  useEffect(() => {
    if (!activeQuery || !pair) return;
    let alive = true;
    const id = setInterval(() => {
      searchToken(activeQuery).then(({ best }) => { if (alive && best) setPair(best); }).catch(() => { /* keep last */ });
    }, 25000);
    return () => { alive = false; clearInterval(id); };
  }, [activeQuery, pair?.chainId, pair?.pairAddress]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── the Nexus edge on a listed market ──
  // Only for a symbol we actually list — we don't compute funding/OI on arbitrary memecoins,
  // and inventing a read for one would be the exact dishonesty the rest of this page avoids.
  useEffect(() => {
    const sym = pair?.baseSymbol;
    if (!sym || !perpSet.has(sym)) { setSig(null); return; }
    let alive = true;
    const load = () => nexusSignal(sym).then((s) => { if (alive) setSig(s); }).catch(() => { if (alive) setSig(null); });
    load();
    const stop = pollWhileVisible(load, REREAD_MS);
    return () => { alive = false; stop(); };
  }, [pair?.baseSymbol, perpSet]);

  // ── chart overlays — graded calls + liq for a listed perp (fail-soft; empty for memecoins) ──
  useEffect(() => {
    const sym = pair?.baseSymbol;
    if (!sym || !perpSet.has(sym)) { setChartLiq(null); return; }
    let alive = true;
    const load = () => chartLiqMap(sym).then((l) => { if (alive) setChartLiq(l); }).catch(() => { if (alive) setChartLiq(null); });
    load();
    const stop = pollWhileVisible(load, REREAD_MS);
    return () => { alive = false; stop(); };
  }, [pair?.baseSymbol, perpSet]);
  const longChart = tf >= LONG_TF;
  useEffect(() => {
    const sym = pair?.baseSymbol;
    if (!sym || !perpSet.has(sym)) { setChartCalls([]); return; }
    let alive = true;
    chartCallMarks(sym, { whole: longChart }).then((c) => { if (alive) setChartCalls(c); }).catch(() => { if (alive) setChartCalls([]); });
    return () => { alive = false; };
  }, [pair?.baseSymbol, perpSet, longChart]);

  // ── callers positioned on this coin — the ◆ NEXUS "who's on it" strip (listed perps only) ──
  // Same honesty gate as the signal: only a market we list has a caller graph to show. Polls 45s;
  // fail-soft (an uncalled coin returns an empty list → the strip renders nothing).
  useEffect(() => { setCallersOpen(false); }, [pair?.baseSymbol]);
  useEffect(() => {
    const sym = pair?.baseSymbol;
    if (!sym || !perpSet.has(sym)) { setCallers(null); return; }
    let alive = true;
    const load = () => fetchSymbolCallers(sym).then((c) => { if (alive) setCallers(c); }).catch(() => { if (alive) setCallers(null); });
    load();
    const iv = setInterval(load, 45000);
    return () => { alive = false; clearInterval(iv); };
  }, [pair?.baseSymbol, perpSet]);

  // ── TAKES for this token (fetched by chain+CA; firewalled from the graded boards) ──
  useEffect(() => {
    if (!pair?.baseAddress) { setTakes([]); return; }
    let alive = true;
    setTakesLoading(true);
    fetchTakes(pair.chainId, pair.baseAddress)
      .then((t) => { if (alive) setTakes(t); })
      .catch(() => { if (alive) setTakes([]); })
      .finally(() => { if (alive) setTakesLoading(false); });
    // Author merit ranks (module-cached → cheap on repeat views) so each take shows the caller's
    // EARNED graded record, not a self-reported number.
    fetchCallerMerit().then((m) => { if (alive) setMeritMap(m); }).catch(() => { /* no badges */ });
    return () => { alive = false; };
  }, [pair?.baseAddress, pair?.chainId]);

  // (Cost-basis load effect moved below — it needs the Solana signer address, which is resolved
  // further down; see the "tracked cost basis" effect after the Solana balance read.)

  const loadIntoTicket = useCallback((q: string) => {
    const v = canonicalQueryFor(q);
    if (!v) return;
    setTicketMode("swap");
    setUserPicked(true);
    setVenue("spot");
    setPickedQuery(v);
    setInput("");
    setTimeout(() => ticketRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }, []);

  const submit = useCallback((q: string) => {
    const v = q.trim();
    if (!v) return;
    if (isLanding) loadIntoTicket(v);
    else navigate(`/token/${encodeURIComponent(canonicalQueryFor(v))}`);
  }, [isLanding, loadIntoTicket, navigate]);

  const isPerp = !!pair && perpSet.has(pair.baseSymbol);
  // "Not this one?": after a TICKER search, the deepest different token the search also found.
  const addrQuery = !!activeQuery && (/^0x[a-fA-F0-9]{40}$/.test(activeQuery.trim()) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(activeQuery.trim()));
  const dym = useMemo(() => didYouMean(pair, alts, { addressQuery: addrQuery }) as TokenPair | null, [pair, alts, addrQuery]);
  // Padded (liquidity ≈ market cap) or thin pool: a ticker search already skips these; a pasted
  // address still opens the exact token, with this one line under the card.
  const caution = useMemo(() => (pair && !perpOnly ? (poolCaution(pair) as string | null) : null), [pair, perpOnly]);
  // Recently viewed, minus the token on screen.
  const viewedChips = useMemo(() => viewed.filter((v) => !(pair && v.kind === "spot" && v.ca === pair.baseAddress) && !(perpOnly && v.kind === "perp" && v.sym === perpOnly)), [viewed, pair, perpOnly]);
  const clearViewed = useCallback(() => { setViewed([]); try { writeViewed(window.localStorage, []); } catch { /* storage blocked */ } }, []);
  const route = useMemo(() => (pair ? tradeLink(pair, isPerp) : null), [pair, isPerp]);
  // The SPOT route regardless of perp-listing — so a perp token can ALSO be spot-traded (the
  // Perp/Spot optionality). `route` above stays perp-aware for the Long/Short CTA.
  const spotRoute = useMemo(() => (pair ? tradeLink(pair, false) : null), [pair]);
  // Reset to the book (perp) view only on /token/:query without ?venue=spot; landing stays on Spot.
  useEffect(() => { setVenue(wantSpot || isLanding ? "spot" : "perp"); }, [pair?.baseAddress, wantSpot, isLanding]);

  // ── auto-hydrate recents (Order 0) ── When a connected wallet lands on a token's Spot page and
  // actually HOLDS it, remember it — so the chip self-heals across browsers/devices without a
  // re-buy (recents lives in this browser's localStorage; a share link opened in a fresh jar, or
  // a wallet's in-app browser vs Safari, would otherwise show nothing). Pure read, no signing.
  // Guarded to one probe per wallet+token per session so the 25s stats refresh can't re-run it.
  const hydratedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!wallet || !pair?.baseAddress || isPerp) return;
    const ca = pair.baseAddress;
    const key = `${wallet.toLowerCase()}:${pair.chainId}:${ca.toLowerCase()}`;
    if (hydratedRef.current.has(key)) return;
    hydratedRef.current.add(key);
    let alive = true;
    probeHeldToken(wallet, pair.chainId, ca).then((res) => {
      if (!alive || !res) return;
      addRecent(wallet, { ca, sym: pair.baseSymbol, chain: pair.chainId, decimals: res.decimals });
      fetchHoldings(wallet).then((h) => { if (alive) setHoldings(h); }).catch(() => { /* keep current */ });
    }).catch(() => { /* fail-soft */ });
    return () => { alive = false; };
  }, [pair?.chainId, pair?.baseAddress, wallet, isPerp]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── swap QUOTE (non-perp only; preview, no signing) ──
  // Perp-listed names keep Long/Short on Nexus and are never probed — the venue is our own book.
  // The probe tracks the AMOUNT box (impact is size-dependent), debounced so a keystroke doesn't
  // spam the router; empty/zero falls back to a $100 reference probe. Capped for a sane request.
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const probeUsd = useMemo(() => {
    const a = parseFloat(amount);
    return Number.isFinite(a) && a > 0 ? Math.min(a, 100000) : 100;
  }, [amount]);
  useEffect(() => {
    // Probe the SPOT route for every token (perp included) so the Spot panel — and its in-app
    // buy/sell gate — is available even on a listed-perp name (the Perp/Spot optionality).
    if (!pair) { setQuote(null); return; }
    let alive = true;
    let routed = false;
    const read = () => { swapQuote(pair, probeUsd).then((q) => { if (alive) { routed = !!q; setQuote(q); } }).catch(() => { if (alive) setQuote(null); }); };
    const t = setTimeout(read, 450);
    // No quote = no in-app Buy or Sell, so one timed-out read is tried again. Once a route answers it isn't asked again.
    const stop = pollWhileVisible(() => { if (!routed) read(); }, QUOTE_RETRY_MS);
    return () => { alive = false; clearTimeout(t); stop(); };
  }, [pair?.chainId, pair?.baseAddress, probeUsd]); // eslint-disable-line react-hooks/exhaustive-deps

  // spanDEX vs Flash on an EVM USDC buy at the ticket's size (GET /spot/best, routes-spotbest.mjs):
  // each router's own "you receive" estimate. Read-only; debounced like the quote probe.
  const [best, setBest] = useState<{ best: "spandex" | "flash" | "same" | null; spandex: number | null; flash: number | null; edgePct: number | null; gasIncluded?: boolean; gasUsd?: number | null; key?: string } | null>(null);
  // The exact inputs a comparison was made for. The main BUY routes on it only while they still
  // match the ticket, so a result from the previous amount (mid-debounce) never picks the router.
  const bestKey = (chain: string | undefined, token: string | undefined, amt: string) => `${chain}|${(token || "").toLowerCase()}|${amt}`;
  useEffect(() => {
    const evm = pair ? EVM_USDC[pair.chainId] : undefined;
    const a = parseFloat(amount);
    const token = pair?.baseAddress;
    if (!token || !evm || side !== "buy" || !(a > 0)) { setBest(null); return; }
    let alive = true;
    const t = setTimeout(() => {
      fetch(`https://og.nexustradinglabs.com/spot/best?chain=${evm.chainId}&tokenOut=${encodeURIComponent(token)}&amount=${Math.round(Math.min(a, 100000) * 1e6)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (alive) setBest(j && j.ok ? { ...j, key: bestKey(pair?.chainId, token, amount) } : null); })
        .catch(() => { if (alive) setBest(null); });
    }, 600);
    return () => { alive = false; clearTimeout(t); };
  }, [pair?.chainId, pair?.baseAddress, amount, side]);

  // The fill affordance, resolved once so the button and the honesty line agree:
  //  perp     → Long/Short on our book (unchanged).
  //  quote    → a real router quote (Jupiter) → "Swap via {router}" preview; still deep-links to
  //             the router to COMPLETE, since in-app signing is a later pass.
  //  deeplink → no quote but a named venue (Uniswap/Jupiter/pool) → honest named link. This is
  //             the $NEXUS / v4-gap case: aggregators miss it, Uniswap routes it, so Uniswap is
  //             the honest answer — not a dead button.
  //  noroute  → nothing to route to → disabled, says "no route". Never a fake Buy.
  // quoteRouter = who confirmed the route + impact (Jupiter / Fabric). completeVenue = where the
  // swap actually finishes until in-app signing lands (the deep-link). They're the same for
  // Jupiter (its own app completes it) and differ for Fabric-on-EVM (route via Fabric, complete
  // on Uniswap) — so the badge and the button name the truth for each, never a merged fiction.
  // The SPOT fill state (kind: quote | deeplink | noroute), computed for EVERY token — the perp
  // Long/Short CTA is now a SEPARATE surface (showPerp below), so a listed perp offers both.
  const swapState = useMemo(() => {
    if (quote && spotRoute) return { kind: "quote" as const, href: spotRoute.href, quoteRouter: quote.router, completeVenue: spotRoute.venue, impact: quote.priceImpactPct, probeUsd: quote.probeUsd };
    if (spotRoute && spotRoute.href && spotRoute.href !== "#") return { kind: "deeplink" as const, href: spotRoute.href, venue: spotRoute.venue };
    return { kind: "noroute" as const };
  }, [quote, spotRoute]);
  const estOut = useMemo(() => {
    const a = parseFloat(amount);
    if (!pair?.priceUsd || !Number.isFinite(a) || a <= 0) return null;
    return a / pair.priceUsd;
  }, [amount, pair]);

  // ── in-app SWAP (EVM · Fabric · BUY only) — gated, ADDITIVE to the deep-link ──
  // Offered only when a Fabric route confirmed (quote), the user is BUYING, and a wallet is
  // connected. Everything else (Solana/Jupiter, perp, no wallet) keeps the exact prior behavior.
  // The deep-link never goes away — this is the extra "don't leave to Uniswap" path, and any
  // failure falls back to it. planBuy validates hard before the modal; executeBuy signs only on
  // an explicit confirm.
  // Minimal shape shared by the Orderly + Privy connector wallets we read below (provider is a bag —
  // signTransaction/sendTransaction/network are read defensively via typeof).
  type WCWallet = { provider?: Record<string, unknown>; accounts?: { address?: string }[]; label?: string };
  const _wcCtx = useWalletConnector() as unknown as { wallet?: WCWallet | null; namespace?: string | null };
  const wc = _wcCtx.wallet || null;
  const provider = (wc?.provider as Eip1193 | undefined) || undefined;
  const wcNamespace = _wcCtx.namespace != null ? String(_wcCtx.namespace) : null;
  // ── Solana signer resolution ─────────────────────────────────────────────────────────────────
  // A connected Solana wallet exposes a SolanaWalletProvider ({ signTransaction, sendTransaction,
  // signMessage, network, rpcUrl }) + a base58 pubkey. It can surface on EITHER connector context,
  // so we scan both and take the first that carries a real Solana signer, most-reliable source first:
  //   1) Orderly useWalletConnector().wallet — the SAME context that renders the wallet chip, so it's
  //      the dependable one. WalletProvider = EIP1193 | SolanaWalletProvider, so when a Solana wallet
  //      is active, wallet.provider IS the Solana signer and namespace === "SOL".
  //   2) Privy useWalletConnectorPrivy().walletSOL / allWalletsSOL — secondary. This was the SOLE
  //      source before and came back null when the token page read it (a2cd8d8 still didn't mount on
  //      prod), so it can't be trusted as the only source. The one signing site stays solSwapExec.ts.
  const _privyCtx = (usePrivySolana() as { walletSOL?: WCWallet | null; allWalletsSOL?: { wallet?: WCWallet }[] }) || {};
  const _isSolAddr = (a: unknown): a is string => typeof a === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
  const _hasSolSigner = (w?: WCWallet | null): boolean => {
    const p = w?.provider;
    return (typeof p?.signTransaction === "function" || typeof p?.sendTransaction === "function") && _isSolAddr(w?.accounts?.[0]?.address);
  };
  const solSources: { src: string; w?: WCWallet | null }[] = [
    { src: "orderly", w: wc },
    { src: "privy.walletSOL", w: _privyCtx.walletSOL },
    { src: "privy.allSOL", w: _privyCtx.allWalletsSOL?.[0]?.wallet },
  ];
  const solPick = solSources.find((c) => _hasSolSigner(c.w)) || null;
  const solProvider = (solPick?.w?.provider as unknown as SolProvider | undefined) || undefined;
  const solSigner = (() => {
    const p = solPick?.w?.provider;
    return {
      hasSign: typeof p?.signTransaction === "function",
      hasSend: typeof p?.sendTransaction === "function",
      address: solPick?.w?.accounts?.[0]?.address ?? null,
      network: p?.network != null ? String(p.network) : null,
      label: solPick?.w?.label != null ? String(solPick.w.label) : null,
      src: solPick?.src ?? null,
    };
  })();
  // ── Solana in-app BUY (Jupiter, wSOL → token) — behind VITE_SOL_INAPP_BUY. Shows only for a Solana
  // token with a Jupiter quote and a reachable Solana signer. The one signing site is solSwapExec.ts. ──
  const SOL_INAPP_BUY = getRuntimeConfigBoolean("VITE_SOL_INAPP_BUY");
  const [solAmt, setSolAmt] = useState("");
  const [solUnit, setSolUnit] = useState<"sol" | "usd">("sol"); // SOL ticket: type in SOL or $ (Grok ticket parity)
  const [solPayWith, setSolPayWith] = useState<"sol" | "usdc">("sol"); // input token: native SOL or USDC
  const [solBalance, setSolBalance] = useState<number | null>(null); // wallet SOL balance (for 25/50/MAX)
  const [usdcBal, setUsdcBal] = useState<number | null>(null);       // wallet USDC balance (for the USDC ticket)
  const [solTokenBal, setSolTokenBal] = useState<number | null>(null); // current Solana token balance (YOUR WALLET chip)
  // Current EVM token balance for the SELL ticket, read via the wallet provider so it works on chains
  // the Base/Arb holdings sweep can't reach (e.g. Robinhood 4663). onChain:false = wallet is on another
  // network (prompt a switch, don't show a false "no balance").
  const [evmTokenBal, setEvmTokenBal] = useState<{ amount: number; onChain: boolean } | null>(null);
  const [balNonce, setBalNonce] = useState(0); // bump to force a balance re-read after a confirmed swap
  const [solUsd, setSolUsd] = useState<number | null>(null);         // USD per SOL (for USD chips + est out)
  const [solPlan, setSolPlan] = useState<SolBuyPlan | null>(null);
  const [solPlanDir, setSolPlanDir] = useState<"buy" | "sell">("buy"); // which flow built solPlan (drives modal copy + confirm)
  const [solModalOpen, setSolModalOpen] = useState(false);
  const [solPlanning, setSolPlanning] = useState(false);
  const [solBusy, setSolBusy] = useState(false);
  const [solStep, setSolStep] = useState("");
  const [solErr, setSolErr] = useState<string | null>(null);
  const [solDone, setSolDone] = useState<{ sig: string; confirmed: boolean } | null>(null);
  const [solRpcHealth, setSolRpcHealth] = useState<string | null>(null); // raw /sol/rpc status (diagnostic)
  const [solBalanceErr, setSolBalanceErr] = useState<string | null>(null); // why the SOL balance read failed (diagnostic)
  const [solUsdcErr, setSolUsdcErr] = useState<string | null>(null);       // why the USDC balance read failed (diagnostic + card)
  const SOL_BUILD = "solrpc-cors"; // build marker so a deploy can be confirmed on-device
  // Venue routing: a perp token can show BOTH — Long/Short on our book (showPerp) AND the spot
  // buy/sell panel (showSpot). A non-perp token is spot only. In-app fill is Fabric-on-EVM only.
  const showPerp = isPerp && venue === "perp";
  const showSpot = !isPerp || venue === "spot";
  const fabricEvm = swapState.kind === "quote" && EVM_SIGNABLE_ROUTERS.has(quote?.router ?? "") && !!wallet && !!provider;
  const canInAppBuy = showSpot && side === "buy" && fabricEvm;
  // Best price → which router the main BUY opens (spotBest routeFor): Flash when it clearly nets more
  // on THIS ticket's comparison, else spanDEX. Flash opens its own ticket on a market order, which
  // quotes again and waits for the user's confirm; the pick itself signs nothing.
  const bestNow = best && best.key === bestKey(pair?.chainId, pair?.baseAddress, amount) ? best : null;
  const buyRoute = canInAppBuy && !!pair && FLASH_EVM.has(pair.chainId) ? routeFor(bestNow) : "spandex";
  const [flashNonce, setFlashNonce] = useState(0);
  const isSolToken = pair?.chainId === "solana";
  // The wallet's on-chain holding of THIS token — a SELL needs it to mount + size. Resolved from ALL
  // sources so the ticket sees last night's fills regardless of chain: (1) the curated/recents sweep
  // (Base/Arb), (2) the Solana token balance, (3) an EVM provider read for chains the sweep can't
  // reach (Robinhood 4663). The SELL exec re-reads balance FRESH at plan time regardless — this only
  // decides the ticket.
  const held = useMemo(() => {
    const ca = pair?.baseAddress?.toLowerCase();
    if (!ca || !pair) return undefined;
    const swept = holdings.find((h) => (h.address || "").toLowerCase() === ca && h.chain === pair.chainId);
    if (swept) return swept;
    if (isSolToken && solTokenBal != null && solTokenBal > 0)
      return makeHolding(pair.baseSymbol, "solana", pair.baseAddress, solTokenBal, pair.priceUsd ?? null);
    if (!isSolToken && evmTokenBal?.onChain && evmTokenBal.amount > 0)
      return makeHolding(pair.baseSymbol, pair.chainId, pair.baseAddress, evmTokenBal.amount, pair.priceUsd ?? null);
    return undefined;
  }, [holdings, pair, isSolToken, solTokenBal, evmTokenBal]);
  const holdsToken = !!held && held.amount > 0;
  const canInAppSell = showSpot && side === "sell" && fabricEvm && holdsToken;
  const isSpotSell = showSpot && side === "sell";
  // Solana in-app BUY availability: flag on · Solana token · spot BUY · a Jupiter quote · a reachable
  // Solana signer + pubkey. Everything else (EVM, no signer, flag off) keeps the "Swap via Jupiter" deep-link.
  const canSolBuy = SOL_INAPP_BUY && isSolToken && showSpot && side === "buy" && swapState.kind === "quote" && quote?.router === "Jupiter" && (solSigner.hasSign || solSigner.hasSend) && !!solSigner.address;
  // The venue link (Uniswap / Jupiter / …) + its button text, for the swap notices (SwapNotice): the way
  // on when an in-app swap is refused or has no route. Computed here, outside the side/kind-narrowed JSX.
  const venueHref = swapState.kind === "quote" || swapState.kind === "deeplink" ? swapState.href : null;
  const venueName = swapState.kind === "quote" ? swapState.completeVenue : swapState.kind === "deeplink" ? swapState.venue : null;
  const venueLabel = pair && venueName ? `${side === "sell" ? "Sell" : "Buy"} ${tickerLabel(pair.baseSymbol)} on ${venueName} →` : undefined;
  // Solana in-app SELL (token → USDC): same gates as the buy + a detected on-chain token balance (a
  // sell needs something to sell). holdsToken here resolves from the Solana balance via `held` above.
  const canInAppSolSell = SOL_INAPP_BUY && isSolToken && showSpot && side === "sell" && swapState.kind === "quote" && quote?.router === "Jupiter" && (solSigner.hasSign || solSigner.hasSend) && !!solSigner.address && holdsToken;
  // The account that owns this token's tracked in-app fills: the Solana pubkey for a Solana token,
  // else the EVM wallet. Cost basis is keyed by it so YOUR POSITION attaches fills on the RIGHT chain
  // (a Solana buy was invisible before — it keyed off the null EVM wallet).
  const costOwner = isSolToken ? solSigner.address : wallet;
  // ── Solana buy ticket: pay with SOL (Jupiter wraps it) or USDC. The SOL ticket keeps the SOL/USD
  // unit math; the USDC ticket types USDC directly. ──
  const solInputDesc: SolInput = solPayWith === "usdc" ? USDC_INPUT : SOL_INPUT;
  const solInSol = (() => { // SOL the SOL-ticket resolves to (as typed, or $/SOL in USD mode)
    const v = parseFloat(solAmt);
    if (!Number.isFinite(v) || v <= 0) return 0;
    return solUnit === "usd" ? (solUsd && solUsd > 0 ? v / solUsd : 0) : v;
  })();
  // Amount in the INPUT token's units + that token's wallet balance.
  const solInputHuman = solPayWith === "usdc" ? Math.max(0, parseFloat(solAmt) || 0) : solInSol;
  // USD value of the input (USDC ≈ $; SOL via solUsd) → est tokens out.
  const solInUsd = solPayWith === "usdc" ? solInputHuman : (solUsd ? solInSol * solUsd : null);
  const solEstOut = (isSolToken && solInputHuman > 0 && solInUsd != null && (pair?.priceUsd || 0) > 0) ? (solInUsd as number) / (pair!.priceUsd as number) : null;
  // Affordability: SOL input → (SOL + buffer) ≤ SOL bal. USDC input → USDC ≤ USDC bal AND enough SOL
  // for fees/rent (a USDC swap still pays gas in SOL). Balance must be KNOWN — a green Confirm over an
  // unread "—" balance is wrong. Drives the ticket button + the modal Confirm gate.
  const SOL_FEE_BUFFER = 0.01;   // SOL reserved on a SOL-input buy (wrap + fee + rent)
  const SOL_FEE_RESERVE = 0.003; // SOL needed for fees/rent on a USDC-input buy
  const solBalanceKnown = solBalance != null;
  const solInputAffordable = solPayWith === "usdc"
    ? (usdcBal != null && solInputHuman > 0 && solInputHuman <= usdcBal && solBalanceKnown && (solBalance as number) >= SOL_FEE_RESERVE)
    : (solBalanceKnown && solInSol > 0 && solInSol + SOL_FEE_BUFFER <= (solBalance as number));
  // Modal Confirm gate off the PLAN's ACTUAL input (not the current toggle).
  const solPlanIsUsdc = solPlan?.inSym === "USDC";
  const solPlanBal = solPlan ? (solPlanIsUsdc ? usdcBal : solBalance) : null;
  const solPlanNeed = solPlan ? solPlan.inDisplay + (solPlanIsUsdc ? 0 : SOL_FEE_BUFFER) : null;
  const solPlanFeeOk = !solPlan || !solPlanIsUsdc ? true : (solBalance != null && solBalance >= SOL_FEE_RESERVE);
  const solPlanAffordable = solPlanBal != null && solPlanNeed != null && solPlanNeed <= solPlanBal && solPlanFeeOk;
  // SELL affordability: the token amount is pre-clamped to the on-chain balance (planSolSell), so the
  // only gate is enough SOL for network fees. solModalAffordable unifies the Confirm gate for both dirs.
  const solSellFeeOk = solBalance != null && solBalance >= SOL_FEE_RESERVE;
  const solModalAffordable = solPlanDir === "sell" ? solSellFeeOk : solPlanAffordable;
  // The token quantity a SELL resolves to, in EITHER unit (MAX = whole balance; USD = $/price).
  const sellPrice = pair?.priceUsd || 0;
  const sellTokens = sellMax && held ? held.amount
    : sellUnit === "usd" ? (sellPrice > 0 ? (parseFloat(sellAmt) || 0) / sellPrice : 0)
    : (parseFloat(sellAmt) || 0);
  const sellUsdEst = held && sellPrice > 0 ? sellTokens * sellPrice : null;
  // YOUR WALLET chips when a Solana wallet is connected: SOL / USDC / the current token — the EVM
  // holdings sweep is empty for a Solana pubkey, so build these from getSolWalletContext instead of
  // showing "No spot tokens". Read-only; each chip is a launcher like the EVM rows.
  const solHoldings = useMemo<Holding[]>(() => {
    if (!solSigner.address) return []; // any connected Solana wallet — SOL/USDC show on /spot home too
    const mk = (sym: string, amount: number, usd: number | null, address: string | null, dp = 4): Holding => ({
      sym, chain: "solana", amount, usd, address,
      amountLabel: amount.toLocaleString("en-US", { maximumFractionDigits: amount >= 1 ? dp : 6 }),
      usdLabel: usd != null ? `$${usd.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "unpriced",
    });
    const rows: Holding[] = [];
    if (solBalance != null && solBalance > 0) rows.push(mk("SOL", solBalance, solUsd ? solBalance * solUsd : null, null));
    if (usdcBal != null && usdcBal > 0) rows.push(mk("USDC", usdcBal, usdcBal, "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", 2));
    // The current token's chip only when we're actually on a Solana token (its mint = the launcher).
    if (isSolToken && solTokenBal != null && solTokenBal > 0 && pair?.baseAddress) rows.push(mk(pair.baseSymbol, solTokenBal, (pair.priceUsd || 0) > 0 ? solTokenBal * (pair.priceUsd as number) : null, pair.baseAddress));
    return rows;
  }, [isSolToken, solSigner.address, solBalance, usdcBal, solTokenBal, solUsd, pair]);

  // ── dots on the Recent chips ── an open public call on that coin (read from the wallet's call status),
  // or a buy of that exact token in this browser (holdings.ts recents). Read-only; no wallet → no dots.
  const callWallet = wallet || solSigner.address || null;
  useEffect(() => {
    if (!callWallet) { setOpenCoins(null); return; }
    let alive = true;
    openCallCoins(callWallet).then((c) => { if (alive) setOpenCoins(c); }).catch(() => { if (alive) setOpenCoins(null); });
    return () => { alive = false; };
  }, [callWallet]);
  const chipDots = useMemo(() => chipMarks(viewed, {
    openCoins: openCoins ?? undefined,
    listed: perpSet,
    // EVM buys from holdings.ts recents + Solana buys from their own store (base58, case kept).
    buys: [...(wallet ? getRecents(wallet) : []), ...(solSigner.address ? readSolBuys(window.localStorage, solSigner.address) : [])],
  }) as Record<string, { call: boolean; buy: boolean }>, [viewed, openCoins, perpSet, wallet, holdings, solSigner.address, solDone]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── "Post a call on X" ── opens the Lab's call draft with the entry at the Orderly mark (read now), so a
  // call published from it fills at the post. No side, no levels: the trader sets those. A failed mark read
  // still opens the draft, with no entry.
  const postCall = useCallback(async (coin: string) => {
    if (postingCall) return;
    setPostingCall(true);
    let mark: number | null = null;
    try { mark = await perpMark(coin); } catch { /* draft without an entry */ }
    const d = callDraft({ coin, mark });
    setPostingCall(false);
    if (!d) return;
    try { window.localStorage.setItem("nexus_thesis_draft", JSON.stringify(d)); } catch { /* private mode */ }
    try { window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "thesis" } })); window.dispatchEvent(new CustomEvent("nexus:thesis-draft")); } catch { /* ignore */ }
    navigate("/lab?tab=thesis");
  }, [postingCall, navigate]);
  // The "Nexus perp" badge: the ticket on our book, opened and in view (funding sits in its header).
  const openPerpTicket = useCallback(() => {
    setVenue("perp");
    setTradeOpen(true);
    setTimeout(() => document.getElementById("trade-ticket")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }, []);
  // The sticky bar: pick the side, unfold the ticket, bring it into view.
  const jumpToTicket = useCallback((s: "buy" | "sell") => {
    setSide(s);
    setTradeOpen(true);
    setTimeout(() => ticketRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }, []);
  // Watch the ticket against the viewport (the page scrolls inside the app shell; the observer's
  // default root still clips by every scrolling ancestor). Phone only; no ticket → nothing to watch.
  useEffect(() => {
    const el = ticketRef.current;
    if (!isMobile || !el || typeof IntersectionObserver === "undefined") { setTicketInView(true); return; }
    // The viewport's bottom edge is pulled up to the bar's bottom edge, so the bar hides the moment the
    // ticket's top reaches it: the bar never sits over the ticket.
    const io = new IntersectionObserver(([e]) => setTicketInView(e.isIntersecting), { threshold: 0, rootMargin: `0px 0px -${Math.round(STICKY_BAR_CLEARANCE + safeAreaBottomPx())}px 0px` });
    io.observe(el);
    return () => io.disconnect();
  }, [isMobile, pair?.pairAddress]);
  // Open the cross-chain card preset to USDC on Solana, paying this wallet (router state, never the URL).
  const getUsdcOnSolana = useCallback(() => {
    navigate("/token", { state: { xcTo: "USDC.sol", xcRecipient: solSigner.address || "" } });
  }, [navigate, solSigner.address]);
  // YOUR POSITION (from tracked in-app buys) — invested, avg entry, and P&L on the TRACKED tokens
  // (honest: we only know what you bought in-app, not external cost basis). null when nothing tracked.
  const position = useMemo(() => {
    if (!costLots.length) return null;
    const invested = costLots.reduce((s, l) => s + l.usd, 0);
    const boughtTokens = costLots.reduce((s, l) => s + l.tokens, 0);
    if (!(invested > 0) || !(boughtTokens > 0)) return null;
    const avgEntry = invested / boughtTokens;
    const price = pair?.priceUsd || 0;
    const trackedValue = price > 0 ? boughtTokens * price : null;
    const pnl = trackedValue != null ? trackedValue - invested : null;
    const pnlPct = pnl != null && invested > 0 ? (pnl / invested) * 100 : null;
    return { invested, boughtTokens, avgEntry, trackedValue, pnl, pnlPct };
  }, [costLots, pair?.priceUsd]);
  // Buy points for the chart (⊕ pins at your entry price/time).
  const chartEntries = useMemo(() => costLots.map((l) => ({ t: l.ts, price: l.tokens > 0 ? l.usd / l.tokens : 0 })).filter((e) => e.price > 0), [costLots]);
  // Token→token receive targets for a SELL: WETH (if the chain has one) + the wallet's own recents on
  // this chain, minus USDC (the default) and the token being sold. Each carries known decimals/sym, so
  // no arbitrary on-chain resolution — the received token is never spent, this is a convenience list.
  const receiveTargets = useMemo(() => {
    if (!pair) return [] as { token: string; sym: string; decimals: number }[];
    const evm = EVM_USDC[pair.chainId];
    if (!evm) return []; // token→token in-app is EVM/Fabric only
    const cur = (pair.baseAddress || "").toLowerCase();
    const seen = new Set<string>([evm.usdc.toLowerCase(), cur]);
    const out: { token: string; sym: string; decimals: number }[] = [];
    const push = (token: string, sym: string, decimals: number) => {
      const t = token.toLowerCase();
      if (!/^0x[a-f0-9]{40}$/.test(t) || seen.has(t) || !Number.isInteger(decimals)) return;
      seen.add(t); out.push({ token, sym, decimals });
    };
    const w = WETH_BY_CHAIN[pair.chainId];
    if (w) push(w, "WETH", 18);
    for (const r of getRecents(wallet || "")) if (r.chain === pair.chainId) push(r.ca, r.sym, r.decimals);
    return out.slice(0, 4);
  }, [pair, wallet]);
  // A new token/chain resets the receive pick (never carry a Base token to an Arbitrum pair).
  useEffect(() => { setSellOut(null); }, [pair?.baseAddress, pair?.chainId]);
  const [plan, setPlan] = useState<SwapPlan | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [swapBusy, setSwapBusy] = useState(false);
  const [swapStep, setSwapStep] = useState("");
  const [swapErr, setSwapErr] = useState<string | null>(null);
  const [swapDone, setSwapDone] = useState<{ hash: string } | null>(null);
  const [wooFiOpen, setWooFiOpen] = useState(false); // majors-swap panel (WooFi) — additive to the routing above

  // A changed token/side/amount invalidates a captured plan — close + clear so the modal can
  // never sign against a plan the numbers on screen no longer match.
  useEffect(() => { setModalOpen(false); setPlan(null); setSwapErr(null); setSwapDone(null); }, [pair?.baseAddress, side, amount, sellAmt, sellMax, sellUnit, sellOut, venue]);

  const openSwap = useCallback(async () => {
    const usd = parseFloat(amount);
    setSwapErr(null); setSwapDone(null);
    if (!pair?.baseAddress || !wallet || !provider) return;
    if (!Number.isFinite(usd) || usd < 1) { setSwapErr("Enter at least $1 to swap in-app."); return; }
    setPlanning(true);
    try {
      const p = await planBuy(pair.chainId, pair.baseAddress, pair.baseSymbol, usd, wallet, provider);
      setPlan(p); setModalOpen(true);
    } catch (e) {
      setSwapErr((e as Error)?.message || "Couldn't build the swap. Use the deep-link.");
    } finally { setPlanning(false); }
  }, [pair, wallet, provider, amount]);

  // SELL a % of the on-chain balance → USDC. planSell reads the balance + decimals FRESH and sizes
  // the exact base-units amount, so MAX sells the whole balance without a float that overshoots.
  const openSell = useCallback(async () => {
    setSwapErr(null); setSwapDone(null);
    if (!pair?.baseAddress || !wallet || !provider) return;
    if (!holdsToken) { setSwapErr("You don't hold this token to sell."); return; }
    // Resolve the typed amount to a TOKEN quantity. Token mode passes the exact typed string (no
    // float round-trip); USD mode converts $/price to tokens. planSell still reads the on-chain
    // balance and clamps to it, so a stale price can never oversell — the modal shows the real qty.
    const price = pair.priceUsd || 0;
    const tokens = sellUnit === "usd" ? (price > 0 ? (parseFloat(sellAmt) || 0) / price : 0) : (parseFloat(sellAmt) || 0);
    if (!sellMax && !(tokens > 0)) { setSwapErr(sellUnit === "usd" && price <= 0 ? "No price to size a USD sell. Switch to token amount." : "Enter an amount to sell."); return; }
    const req = sellMax ? { pct: 100 } : { amountStr: sellUnit === "usd" ? tokens.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 18 }) : sellAmt };
    setPlanning(true);
    try {
      const p = await planSell(pair.chainId, pair.baseAddress, pair.baseSymbol, req, wallet, provider, pair.priceUsd ?? null, sellOut ?? undefined);
      setPlan(p); setModalOpen(true);
    } catch (e) {
      setSwapErr((e as Error)?.message || "Couldn't build the sell. Use the deep-link.");
    } finally { setPlanning(false); }
  }, [pair, wallet, provider, sellAmt, sellMax, sellUnit, sellOut, holdsToken]);

  const confirmSwap = useCallback(async () => {
    if (!plan || !wallet || !provider) return;
    setSwapBusy(true); setSwapErr(null); setSwapStep("preparing…");
    try {
      const { swapHash, confirmed } = await executeSwap(provider, wallet, plan, setSwapStep);
      setSwapDone({ hash: swapHash });
      if (confirmed) reportSpotFill("spandex", swapHash, plan.chainId); // spot ledger, verified on-chain
      // Follow the fill on a CONFIRMED (status=1) swap. BUY: remember the bought token + show an
      // optimistic chip, then reconcile from chain. SELL: the balance just dropped (USDC rose) —
      // nothing to remember, just reconcile the strip. Either way, refetch from chain.
      if (confirmed && pair?.baseAddress) {
        if (plan.dir === "buy" && plan.decimalsOut != null) {
          addRecent(wallet, { ca: pair.baseAddress, sym: pair.baseSymbol, chain: pair.chainId, decimals: plan.decimalsOut });
          if (plan.outAmount != null) {
            const chip = optimisticHolding(pair.baseSymbol, pair.chainId, pair.baseAddress, plan.outAmount, plan.decimalsOut, pair.priceUsd ?? null);
            setHoldings((h) => [chip, ...h.filter((x) => !((x.address || "").toLowerCase() === pair.baseAddress.toLowerCase() && x.chain === pair.chainId))]);
            // Record the buy lot (USD spent + tokens received) → cost basis + a chart entry pin.
            const boughtTokens = Number(plan.outAmount) / 10 ** plan.decimalsOut;
            if (plan.usd && plan.usd > 0 && boughtTokens > 0) {
              addCostLot(wallet, pair.chainId, pair.baseAddress, { ts: Date.now(), usd: plan.usd, tokens: boughtTokens });
              setCostLots(getCostBasis(wallet, pair.chainId, pair.baseAddress));
            }
          }
        } else if (plan.dir === "sell" && plan.outSym !== "USDC" && plan.decimalsOut != null) {
          // token→token: remember the RECEIVED token so the strip shows it once the on-chain read lands.
          // addRecent validates the CA + decimals itself and fail-softs, so a bad value is a no-op.
          addRecent(wallet, { ca: plan.tokenOut, sym: plan.outSym, chain: pair.chainId, decimals: plan.decimalsOut });
        }
        fetchHoldings(wallet).then(setHoldings).catch(() => { /* keep what's shown */ });
        setBalNonce((n) => n + 1); // re-read the current-token provider balance too (covers 4663)
      }
    } catch (e) {
      const m = (e as Error)?.message || "swap failed";
      const lowBal = /insufficient|exceeds balance|transfer amount exceeds/i.test(m)
        ? (plan.dir === "sell" ? `Not enough ${pair?.baseSymbol ?? "token"} (+ a little ETH for gas) on this network.` : "Not enough USDC (+ a little ETH for gas) on this network.")
        : null;
      setSwapErr(lowBal ?? (/user rejected|user denied|rejected the request|4001/i.test(m) ? "Cancelled in your wallet." : m));
    } finally { setSwapBusy(false); setSwapStep(""); }
  }, [plan, wallet, provider, pair]);

  const [shareCopied, setShareCopied] = useState(false);
  const closeSwap = useCallback(() => {
    if (swapBusy) return; // never yank the modal out from under a pending signature
    setModalOpen(false); setPlan(null); setSwapErr(null); setSwapDone(null); setShareCopied(false);
  }, [swapBusy]);

  const copyCa = useCallback(() => {
    if (!pair?.baseAddress) return;
    try { navigator.clipboard.writeText(pair.baseAddress); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* ignore */ }
  }, [pair]);

  // Share-on-swap (Pass A): copy the token's Spot link to share the call. Verdict-only — the card
  // states the fact (you bought X of SYM on Nexus) + this link; no E[R], no conviction, no PnL.
  const copyShare = useCallback(() => {
    if (!pair?.baseAddress) return;
    const link = `${window.location.origin}/token/${pair.baseAddress}`;
    try { navigator.clipboard.writeText(link); setShareCopied(true); setTimeout(() => setShareCopied(false), 1600); } catch { /* clipboard blocked */ }
  }, [pair]);

  // Takes are signed with the wallet's Lab signature (one a day, shared with the Lab).
  const labWallet = useLabWallet();
  // Post a take → optimistic prepend, reconcile from the server's stamped row (id + pfp/name).
  const submitTake = useCallback(async () => {
    if (!pair?.baseAddress || !wallet || takeBusy) return;
    const text = takeText.trim();
    if (!text) return;
    const targetNum = parseFloat(takeTarget);
    const target = Number.isFinite(targetNum) && targetNum > 0 ? targetNum : null;
    setTakeBusy(true);
    try {
      const saved = await postTake(pair.chainId, pair.baseAddress, { wallet, direction: takeDir, text, target, sym: pair.baseSymbol }, labWallet);
      if (saved) { setTakes((ts) => [saved, ...ts]); setTakeText(""); setTakeTarget(""); }
    } finally { setTakeBusy(false); }
  }, [pair, wallet, labWallet, takeDir, takeText, takeTarget, takeBusy]);

  const removeTake = useCallback(async (id: string) => {
    if (!pair?.baseAddress || !wallet) return;
    const ok = await deleteTake(pair.chainId, pair.baseAddress, id, wallet, labWallet);
    if (ok) setTakes((ts) => ts.filter((t) => t.id !== id));
  }, [pair, wallet, labWallet]);

  // ── Solana in-app BUY handlers (Jupiter, wSOL → token) — plan validates + guards; execute re-fetches
  // fresh bytes, re-guards, simulates, then signs via the Privy Solana provider. Fail-soft → deep-link. ──
  // SOL + USDC balance (+ SOL/USD) for a connected Solana wallet — read whenever the wallet is
  // connected, NOT only on a Solana token page, so YOUR WALLET shows SOL/USDC chips on the /spot home
  // too (it used to say "No spot tokens" until a Solana token was opened). The current token's balance
  // is read only when we're actually on a Solana token (pass the mint only then). Fail-soft → nulls.
  useEffect(() => {
    if (!solProvider || !solSigner.address) { setSolBalance(null); setUsdcBal(null); setSolTokenBal(null); setSolUsd(null); return; }
    let alive = true;
    getSolWalletContext(solProvider, solSigner.address, isSolToken ? pair?.baseAddress : undefined)
      .then((c) => { if (alive) { setSolBalance(c.balanceSol); setUsdcBal(c.usdcBal); setSolUsdcErr(c.usdcErr); setSolTokenBal(c.tokenBal); setSolUsd(c.solUsd); setSolBalanceErr(c.balanceErr); } })
      .catch((e) => { if (alive) { setSolBalance(null); setUsdcBal(null); setSolUsdcErr((e as Error)?.message?.slice(0, 80) || "read failed"); setSolTokenBal(null); setSolUsd(null); setSolBalanceErr((e as Error)?.message?.slice(0, 80) || "read failed"); } });
    return () => { alive = false; };
  }, [isSolToken, solSigner.address, pair?.baseAddress, balNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Current EVM token balance for the SELL ticket via the wallet provider — covers chains the Base/Arb
  // sweep can't (Robinhood 4663). Only for a Fabric-supported EVM chain (EVM_USDC), a connected wallet,
  // and a non-perp token. Read-only; fail-soft → null. Re-reads on token/wallet change + after a swap.
  useEffect(() => {
    const evm = pair ? EVM_USDC[pair.chainId] : undefined;
    if (isSolToken || isPerp || !pair?.baseAddress || !wallet || !provider || !evm) { setEvmTokenBal(null); return; }
    let alive = true;
    readWalletTokenBalance(provider, pair.baseAddress, wallet, evm.chainId)
      .then((r) => { if (!alive) return; setEvmTokenBal(r == null ? null : r.onChain ? { amount: r.amount, onChain: true } : { amount: 0, onChain: false }); })
      .catch(() => { if (alive) setEvmTokenBal(null); });
    return () => { alive = false; };
  }, [pair?.baseAddress, pair?.chainId, wallet, provider, isSolToken, isPerp, balNonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Your tracked cost basis (in-app buy lots) for this token — powers YOUR POSITION + chart pins.
  // Keyed by costOwner (Solana pubkey or EVM wallet) so a fill on either chain attaches. Re-reads on
  // token/owner change + after a confirmed swap (balNonce).
  useEffect(() => {
    if (!pair?.baseAddress || !costOwner) { setCostLots([]); return; }
    setCostLots(getCostBasis(costOwner, pair.chainId, pair.baseAddress));
  }, [pair?.baseAddress, pair?.chainId, costOwner, balNonce]);

  // Diagnostic: hit the worker /sol/rpc directly with a getBalance and report the RAW HTTP status, so
  // a failed balance read is pinpointed on-device (502 = worker upstreams blocked → set SOLANA_RPC;
  // network/CORS = didn't reach the worker; 200 = proxy healthy). Never signs; read-only.
  useEffect(() => {
    if (!import.meta.env.DEV || !isSolToken || !solSigner.address) { setSolRpcHealth(null); return; }
    let alive = true;
    (async () => {
      try {
        const r = await fetch("https://og.nexustradinglabs.com/sol/rpc", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [solSigner.address] }),
        });
        const txt = await r.text();
        let note = "";
        try { const j = JSON.parse(txt); note = j?.result?.value != null ? "ok" : (typeof j?.error === "string" ? j.error : j?.error ? JSON.stringify(j.error) : ""); } catch { note = txt.slice(0, 40); }
        if (alive) setSolRpcHealth(`${r.status}${note ? " · " + String(note).slice(0, 48) : ""}`);
      } catch (e) { if (alive) setSolRpcHealth(`unreachable · ${(e as Error)?.message?.slice(0, 40) || "fetch failed"}`); }
    })();
    return () => { alive = false; };
  }, [isSolToken, solSigner.address]);

  const openSolBuy = useCallback(async () => {
    setSolErr(null); setSolDone(null);
    if (!pair?.baseAddress || !solProvider || !solSigner.address) return;
    // Amount in the input token's units (USDC ticket types USDC; SOL ticket resolves SOL/USD). planSolBuy
    // quotes + guards the exact amount against the chosen input mint.
    const amt = solInputHuman;
    const sym = solInputDesc.sym;
    if (!Number.isFinite(amt) || amt <= 0) { setSolErr(solPayWith === "sol" && solUnit === "usd" && !solUsd ? "No SOL price yet. Switch to SOL amount." : `Enter an amount of ${sym} to buy.`); return; }
    // Don't build a route we can't cover. Must KNOW the balances first (no green Confirm over "—").
    if (solPayWith === "usdc") {
      if (usdcBal == null) { setSolErr("USDC balance unavailable. Try again in a moment."); return; }
      if (amt > usdcBal) { setSolErr(`Not enough USDC: you have ${usdcBal.toLocaleString("en-US", { maximumFractionDigits: 2 })}. Try a smaller size.`); return; }
      if (solBalance == null || solBalance < SOL_FEE_RESERVE) { setSolErr(`Need ~${SOL_FEE_RESERVE} SOL for network fees to swap USDC.`); return; }
    } else {
      if (solBalance == null) { setSolErr("Balance unavailable. Can't verify you can cover this. Try again in a moment."); return; }
      if (amt + SOL_FEE_BUFFER > solBalance) { setSolErr(`Not enough SOL: you have ${solBalance.toLocaleString("en-US", { maximumFractionDigits: 4 })}, need ~${(amt + SOL_FEE_BUFFER).toLocaleString("en-US", { maximumFractionDigits: 4 })} (incl. ~${SOL_FEE_BUFFER} fees). Try a smaller size.`); return; }
    }
    setSolPlanning(true);
    try {
      const p = await planSolBuy(pair.baseAddress, pair.baseSymbol, solInputDesc, amt, solSigner.address, solProvider);
      setSolPlan(p); setSolPlanDir("buy"); setSolModalOpen(true);
    } catch (e) {
      setSolErr((e as Error)?.message || "Couldn't build the swap. Use the deep-link.");
    } finally { setSolPlanning(false); }
  }, [pair, solProvider, solSigner.address, solInputHuman, solInputDesc, solPayWith, solUnit, solUsd, solBalance, usdcBal, SOL_FEE_BUFFER, SOL_FEE_RESERVE]);

  const confirmSolBuy = useCallback(async () => {
    if (!solPlan || !solProvider) return;
    setSolBusy(true); setSolErr(null); setSolStep("preparing…");
    try {
      const { sig, confirmed } = await executeSolBuy(solProvider, solPlan, setSolStep);
      setSolDone({ sig, confirmed });
      if (confirmed) reportSpotFill("jupiter", sig);
      setBalNonce((n) => n + 1); // balances moved → re-read the ticket
      // Record the buy lot (USD spent + tokens received) so YOUR POSITION attaches this fill — the
      // Solana buy path recorded nothing before, so a Solana position always read "no buys tracked".
      // USD: USDC input ≈ $; SOL input priced via solUsd. tokens: quote out / decimals.
      if (confirmed && pair?.baseAddress && solSigner.address && solPlan.outAmount != null && solPlan.outDecimals != null) {
        const tokens = solPlan.outAmount / 10 ** solPlan.outDecimals;
        const usd = solPlan.inSym === "USDC" ? solPlan.inDisplay : (solUsd && solUsd > 0 ? solPlan.inDisplay * solUsd : 0);
        if (usd > 0 && tokens > 0) {
          addCostLot(solSigner.address, pair.chainId, pair.baseAddress, { ts: Date.now(), usd, tokens });
          setCostLots(getCostBasis(solSigner.address, pair.chainId, pair.baseAddress));
        }
      }
      // The Recent chip's buy dot, as the EVM path's addRecent gives it: confirmed buys only.
      if (confirmed && pair?.chainId === "solana" && pair.baseAddress && solSigner.address) {
        try { recordSolBuy(window.localStorage, solSigner.address, { ca: pair.baseAddress, sym: pair.baseSymbol }); } catch { /* storage blocked */ }
      }
    } catch (e) {
      const m = (e as Error)?.message || "swap failed";
      setSolErr(/user reject|denied|cancel|4001/i.test(m) ? "Cancelled in your wallet." : m);
    } finally { setSolBusy(false); setSolStep(""); }
  }, [solPlan, solProvider, pair, solSigner.address, solUsd]);

  // ── Solana in-app SELL (token → USDC). Same sell ticket the EVM path uses (sellAmt/sellMax/sellUnit);
  // planSolSell reads the balance + decimals FRESH and sizes the exact base-unit amount (MAX = whole
  // balance). Guards are the buy's, inverted. Fail-soft → the deep-link. ──
  const openSolSell = useCallback(async () => {
    setSolErr(null); setSolDone(null);
    if (!pair?.baseAddress || !solProvider || !solSigner.address) return;
    if (!holdsToken) { setSolErr("You don't hold this token to sell."); return; }
    // A sell still pays network fees in SOL — refuse over an unread or too-thin SOL balance.
    if (solBalance != null && solBalance < SOL_FEE_RESERVE) { setSolErr(`Need ~${SOL_FEE_RESERVE} SOL for network fees to sell.`); return; }
    const price = pair.priceUsd || 0;
    const tokens = sellUnit === "usd" ? (price > 0 ? (parseFloat(sellAmt) || 0) / price : 0) : (parseFloat(sellAmt) || 0);
    if (!sellMax && !(tokens > 0)) { setSolErr(sellUnit === "usd" && price <= 0 ? "No price to size a USD sell. Switch to token amount." : "Enter an amount to sell."); return; }
    const req = sellMax ? { pct: 100 } : { amountStr: sellUnit === "usd" ? tokens.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 18 }) : sellAmt };
    setSolPlanning(true);
    try {
      const p = await planSolSell(pair.baseAddress, pair.baseSymbol, req, solSigner.address, solProvider);
      setSolPlan(p); setSolPlanDir("sell"); setSolModalOpen(true);
    } catch (e) {
      setSolErr((e as Error)?.message || "Couldn't build the sell. Use the deep-link.");
    } finally { setSolPlanning(false); }
  }, [pair, solProvider, solSigner.address, sellAmt, sellMax, sellUnit, holdsToken, solBalance, SOL_FEE_RESERVE]);

  const confirmSolSell = useCallback(async () => {
    if (!solPlan || !solProvider) return;
    setSolBusy(true); setSolErr(null); setSolStep("preparing…");
    try {
      const { sig, confirmed } = await executeSolSell(solProvider, solPlan, setSolStep);
      setSolDone({ sig, confirmed });
      if (confirmed) reportSpotFill("jupiter", sig);
      setBalNonce((n) => n + 1); // token balance dropped, USDC rose → re-read the ticket
    } catch (e) {
      const m = (e as Error)?.message || "swap failed";
      setSolErr(/user reject|denied|cancel|4001/i.test(m) ? "Cancelled in your wallet." : m);
    } finally { setSolBusy(false); setSolStep(""); }
  }, [solPlan, solProvider]);

  const closeSolModal = useCallback(() => {
    if (solBusy) return; // never yank the modal mid-signature
    setSolModalOpen(false); setSolPlan(null); setSolErr(null); setSolDone(null);
  }, [solBusy]);
  // Escape = the backdrop click (closeSwap/closeSolModal already refuse mid-signature).
  useEscapeKey(() => setWooFiOpen(false), wooFiOpen);
  useEscapeKey(closeSwap, modalOpen);
  useEscapeKey(closeSolModal, solModalOpen);

  // A changed token/amount invalidates a captured Solana plan (buy inputs solAmt/solPayWith, sell
  // inputs sellAmt/sellMax) so the modal never signs a plan that no longer matches the ticket.
  useEffect(() => { setSolModalOpen(false); setSolPlan(null); setSolErr(null); setSolDone(null); }, [pair?.baseAddress, solAmt, solPayWith, sellAmt, sellMax]);

  const pageMeta = getPageMeta("/token");
  const pageTitle = generatePageTitle(pair ? `${pair.baseSymbol} · Spot` : "Spot");

  // Reusable integrated Obsidian Mercury search / contract lookup (no harsh flat-white Search button).
  const renderSearchBar = (compact = false) => (
    <form onSubmit={(e) => { e.preventDefault(); submit(input); }} style={{ marginBottom: compact ? 12 : 16, width: "100%" }}>
      <div className="nx-spot-search" style={{ minHeight: 46 }}>
        <Search size={15} aria-hidden style={{ color: MUT, flexShrink: 0 }} />
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Symbol or contract address"
          aria-label="Search token symbol or contract address"
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="nx-spot-search-input"
          style={{ height: 44 }}
        />
        {input && (
          <button type="button" aria-label="Clear search" title="Clear"
            onMouseDown={(e) => e.preventDefault()} onClick={() => setInput("")}
            style={{ width: 40, height: 40, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "none", border: "none", color: MUT, fontFamily: UI, fontSize: 14, lineHeight: 1, cursor: "pointer", borderRadius: 8 }}>✕</button>
        )}
        <button type="submit" aria-label="Load token" className="nx-pill-dark"
          style={{ flexShrink: 0, minWidth: 44, minHeight: 40, padding: "0 11px", color: BRIGHT, fontFamily: UI, fontSize: 12.5, fontWeight: 600 }}>
          <ArrowRight size={15} aria-hidden />
        </button>
      </div>
    </form>
  );

  // Shared live trade-ticket body — mounted at the top of /token landing AND in the /token/:query sidebar.
  // Keeping a single JSX definition guarantees zero execution/routing drift and preserves every source-pin test.
  const renderTradeTicketBody = () => {
    if (!pair) {
      return (
        <div className="nx-spot-wait">
          <div className="nx-seg" style={{ width: "100%", display: "flex", marginBottom: 12, boxSizing: "border-box" }}>
            {(["buy", "sell"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className="nx-seg-item"
                style={{ flex: 1, minHeight: 44, fontSize: 13.5 }}>
                {s === "buy" ? "Buy" : "Sell"}
              </button>
            ))}
          </div>
          <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", color: MUT, textTransform: "uppercase", marginBottom: 6 }}>Amount (USD)</div>
          <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="0.00"
            style={{ width: "100%", minHeight: 48, background: "rgba(8,8,10,0.78)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 12, color: BRIGHT, fontFamily: UI, fontSize: 20, fontWeight: 600, padding: "8px 14px", fontVariantNumeric: "tabular-nums", outline: "none", marginBottom: 10, boxSizing: "border-box" }} />
          <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
            {[50, 100, 250, 1000].map((v) => (
              <button key={v} type="button" onClick={() => setAmount(String(v))}
                className={amount === String(v) ? "nx-pill-silver" : "nx-pill-dark"}
                style={{ flex: 1, minHeight: 44, color: amount === String(v) ? BRIGHT : FOG, fontFamily: UI, fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                ${v}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontFamily: UI, fontSize: 13, color: MUT, marginBottom: 14 }}>
            <span>Est. output</span>
            <span style={{ color: FOG, fontVariantNumeric: "tabular-nums" }}>{loading ? "…" : "—"}</span>
          </div>
          <button type="button" disabled className="nx-pill-silver nx-spot-cta">
            {loading ? "Loading route…" : notFound ? "No verified market — search above" : "Select a token"}
          </button>
          <div style={{ fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: MUT, marginTop: 12 }}>
            Non-custodial routing. Your wallet signs every swap.
          </div>
        </div>
      );
    }
    return (
      <>
        {/* Perp/Spot venue — a listed perp trades BOTH our book AND spot; the toggle picks which. */}
        {isPerp && !isLanding && (
          <div className="nx-seg" style={{ width: "100%", display: "flex", marginBottom: 10, boxSizing: "border-box" }}>
            {(["perp", "spot"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={venue === v} onClick={() => setVenue(v)} className="nx-seg-item"
                style={{ flex: 1, minHeight: 44, fontSize: 13 }}>
                {v === "perp" ? "Perp · our book" : "Spot"}
              </button>
            ))}
          </div>
        )}

        {/* side — Long/Short on the perp book, Buy/Sell on spot */}
        <div className="nx-seg nx-spot-buysell" style={{ width: "100%", display: "flex", marginBottom: 12, boxSizing: "border-box" }}>
          {(["buy", "sell"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={side === s} onClick={() => setSide(s)} className="nx-seg-item"
              style={{ flex: 1, minHeight: 44, fontSize: 13.5 }}>
              {showPerp ? (s === "buy" ? "Long" : "Short") : (s === "buy" ? "Buy" : "Sell")}
            </button>
          ))}
        </div>

        {/* amount — USD for a buy / Long / Short; a typed token amount (any size, or MAX) for a SPOT SELL. */}
        {isSpotSell ? (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", color: MUT, textTransform: "uppercase", marginBottom: 6 }}>
              <span>Sell{held ? ` · bal ${held.amountLabel} ${pair.baseSymbol}` : " · no balance"}</span>
              <span style={{ display: "flex", gap: 4 }}>
                {(["token", "usd"] as const).map((u) => (
                  <button key={u} type="button" onClick={() => { setSellUnit(u); setSellAmt(""); setSellMax(false); }}
                    className={sellUnit === u ? "nx-pill-silver" : "nx-pill-dark"}
                    style={{ fontFamily: UI, fontSize: 11.5, fontWeight: 600, color: sellUnit === u ? BRIGHT : FOG, minHeight: 32, padding: "0 10px" }}>
                    {u === "usd" ? "USD" : pair.baseSymbol}
                  </button>
                ))}
              </span>
            </div>
            <input value={sellAmt} onChange={(e) => { setSellAmt(e.target.value.replace(/[^0-9.]/g, "")); setSellMax(false); }} inputMode="decimal" placeholder={sellUnit === "usd" ? "$0.00" : "0.0"}
              style={{ width: "100%", minHeight: 48, background: "rgba(8,8,10,0.78)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 12, color: BRIGHT, fontFamily: UI, fontSize: 20, fontWeight: 600, padding: "8px 14px", fontVariantNumeric: "tabular-nums", outline: "none", marginBottom: 10, boxSizing: "border-box" }} />
            <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
              {[25, 50, 100].map((v) => {
                const active = v === 100 && sellMax;
                const fill = (frac: number) => sellUnit === "usd" && sellPrice > 0 ? String(Number((frac * sellPrice).toFixed(2))) : String(Number(frac.toFixed(6)));
                return (
                  <button key={v} type="button" disabled={!held} onClick={() => {
                    if (!held) return;
                    if (v >= 100) { setSellMax(true); setSellAmt(fill(held.amount)); }
                    else { setSellMax(false); setSellAmt(fill(held.amount * v / 100)); }
                  }} className={active ? "nx-pill-silver" : "nx-pill-dark"}
                    style={{ flex: 1, fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: held ? BRIGHT : FAINT, minHeight: 44, cursor: held ? "pointer" : "not-allowed", opacity: held ? 1 : 0.55 }}>
                    {v === 100 ? "MAX" : `${v}%`}
                  </button>
                );
              })}
            </div>
            {canInAppSell && receiveTargets.length > 0 && (
              <>
                <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", color: MUT, textTransform: "uppercase", marginBottom: 6 }}>Receive</div>
                <div className="nx-chip-rail" style={{ marginBottom: 12 }}>
                  {[null, ...receiveTargets].map((t) => {
                    const key = t ? t.token.toLowerCase() : "usdc";
                    const sel = (sellOut ? sellOut.token.toLowerCase() : "usdc") === key;
                    return (
                      <button key={key} type="button" onClick={() => setSellOut(t)}
                        className={sel ? "nx-pill-silver" : "nx-pill-dark"}
                        style={{ flexShrink: 0, fontFamily: UI, fontSize: 12, fontWeight: 600, color: sel ? BRIGHT : FOG, minHeight: 40, padding: "0 12px" }}>
                        {t ? t.sym : "USDC"}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <div className="nx-spot-amtname" style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", color: MUT, textTransform: "uppercase", marginBottom: 6 }}>Amount (USD)</div>
            <input className="nx-spot-amt" onFocus={holdSpotCard} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="0.00"
              style={{ width: "100%", minHeight: 48, background: "rgba(8,8,10,0.78)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: 12, color: BRIGHT, fontFamily: UI, fontSize: 20, fontWeight: 600, padding: "8px 14px", fontVariantNumeric: "tabular-nums", outline: "none", marginBottom: 10, boxSizing: "border-box" }} />
            <div className="nx-spot-presets" style={{ display: "flex", gap: 6, marginBottom: 14 }}>
              {[50, 100, 250, 1000].map((v) => (
                <button key={v} type="button" onClick={() => setAmount(String(v))}
                  className={amount === String(v) ? "nx-pill-silver" : "nx-pill-dark"}
                  style={{ flex: 1, minHeight: 44, color: amount === String(v) ? BRIGHT : FOG, fontFamily: UI, fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
                  ${v}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="nx-spot-est" style={{ display: "flex", justifyContent: "space-between", fontFamily: UI, fontSize: 13, color: MUT, marginBottom: 4 }}>
          <span>Est. {isSpotSell || side === "sell" ? "value" : "output"}</span>
          <span style={{ color: BRIGHT, fontVariantNumeric: "tabular-nums" }}>{isSpotSell
            ? (sellUsdEst != null ? `~$${sellUsdEst.toLocaleString("en-US", { maximumFractionDigits: 2 })}` : "—")
            : (estOut != null ? `${estOut.toLocaleString("en-US", { maximumFractionDigits: estOut >= 1 ? 2 : 6 })} ${pair.baseSymbol}` : "—")}</span>
        </div>

        {/* route-confirmed preview badge (spot only) — a real quote (Jupiter / Fabric) */}
        {showSpot && swapState.kind === "quote" && (
          <div className="nx-spot-route" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 10, fontFamily: UI, fontSize: 12.5, color: FOG }}>
            <span>Route via {swapState.quoteRouter}</span>
            {swapState.impact != null && <span style={{ color: swapState.impact >= 3 ? NEG : MUT, fontVariantNumeric: "tabular-nums" }}>~{swapState.impact.toFixed(swapState.impact >= 1 ? 1 : 2)}% impact · ${Math.round(swapState.probeUsd).toLocaleString("en-US")}</span>}
          </div>
        )}

        {/* ── PERP: Long/Short on our own book ── */}
        {showPerp && route && (
          <a href={route.href} className="nx-pill-silver nx-spot-cta"
            style={{ marginTop: 12, textDecoration: "none" }}>
            {side === "buy" ? "Long" : "Short"} {pair.baseSymbol} on Nexus →
          </a>
        )}

        {/* ── SPOT: in-app buy/sell when we can sign it (Fabric · EVM · wallet), else the honest deep-link. ── */}
        {showSpot && (
          <>
            {side === "buy" && swapState.kind === "quote" && canInAppBuy && (
              <>
                <button type="button" onClick={buyRoute === "flash" ? () => setFlashNonce((n) => n + 1) : openSwap} disabled={planning}
                  className="nx-pill-silver nx-spot-cta" style={{ marginTop: 12, cursor: planning ? "wait" : "pointer" }}>
                  {planning ? "Building route…" : buyRoute === "flash" ? `Buy ${tickerLabel(pair.baseSymbol)} · best via Flash →` : `Buy ${tickerLabel(pair.baseSymbol)} in-app →`}
                </button>
                <div style={{ textAlign: "center", marginTop: 8, fontFamily: UI, fontSize: 12.5, color: MUT }}>
                  {buyRoute === "flash" && (<>
                    <button type="button" onClick={openSwap} disabled={planning} style={{ background: "none", border: "none", padding: 0, fontFamily: UI, fontSize: 12.5, color: MUT, textDecoration: "underline", cursor: planning ? "wait" : "pointer" }}>or buy via spanDEX</button>
                    <span style={{ color: FAINT }}> · </span>
                  </>)}
                  <a href={swapState.href} target="_blank" rel="noopener noreferrer" style={{ color: MUT, textDecoration: "none" }}>
                    or complete on {swapState.completeVenue} ↗
                  </a>
                </div>
              </>
            )}
            {side === "sell" && swapState.kind === "quote" && canInAppSell && (
              <>
                <button type="button" onClick={openSell} disabled={planning}
                  className="nx-pill-silver nx-spot-cta" style={{ marginTop: 12, cursor: planning ? "wait" : "pointer" }}>
                  {planning ? "Building route…" : sellOut ? `Sell ${tickerLabel(pair.baseSymbol)} → ${sellOut.sym} →` : `Sell ${tickerLabel(pair.baseSymbol)} in-app →`}
                </button>
                <a href={swapState.href} target="_blank" rel="noopener noreferrer"
                  style={{ display: "block", textAlign: "center", marginTop: 8, fontFamily: UI, fontSize: 12.5, color: MUT, textDecoration: "none" }}>
                  or complete on {swapState.completeVenue} ↗
                </a>
              </>
            )}
            {side === "sell" && canInAppSolSell && (
              <button type="button" onClick={openSolSell} disabled={solPlanning}
                className="nx-pill-silver nx-spot-cta" style={{ marginTop: 12, cursor: solPlanning ? "wait" : "pointer" }}>
                {solPlanning ? "Building route…" : `Sell ${tickerLabel(pair.baseSymbol)} → USDC →`}
              </button>
            )}
            {side === "sell" && canInAppSolSell && !solModalOpen && <SwapNotice msg={solErr} href={venueHref} label={venueLabel} />}
            {canSolBuy && (
              <div style={{ marginTop: 10, background: "rgba(8,8,10,0.68)", border: "1px solid rgba(255,255,255,0.09)", borderRadius: 12, padding: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", color: FOG, textTransform: "uppercase" }}>◎ Buy in-app · pay with</span>
                  <span style={{ display: "flex", gap: 4 }}>
                    {(["sol", "usdc"] as const).map((p) => (
                      <button key={p} type="button" onClick={() => { setSolPayWith(p); setSolAmt(""); }}
                        className={solPayWith === p ? "nx-pill-silver" : "nx-pill-dark"}
                        style={{ minHeight: 36, minWidth: 52, fontFamily: UI, fontSize: 12, fontWeight: 600, color: solPayWith === p ? BRIGHT : FOG, padding: "0 10px" }}>
                        {p === "usdc" ? "USDC" : "SOL"}
                      </button>
                    ))}
                  </span>
                </div>
                {needsSolanaFunds({ sol: solBalance, usdc: usdcBal }) && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", background: CARD, border: `1px solid ${BORD}`, borderRadius: 10, padding: "8px 10px", marginBottom: 8 }}>
                    <span style={{ fontFamily: UI, fontSize: 12.5, color: FOG }}>No SOL or USDC on Solana to pay with.</span>
                    <button type="button" onClick={() => navigate("/token", { state: { xcTo: "USDC.sol", xcRecipient: solSigner.address || "" } })}
                      style={{ background: "none", border: "none", padding: 0, minHeight: 36, fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: BRIGHT, cursor: "pointer" }}>Get USDC on Solana →</button>
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: MUT, textTransform: "uppercase", marginBottom: 6 }}>
                  <span>{solPayWith === "usdc"
                    ? (usdcBal != null ? `Bal ${usdcBal.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC` : "USDC bal —")
                    : (solBalance != null ? `Bal ${solBalance.toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL${solUsd ? ` · $${(solBalance * solUsd).toLocaleString("en-US", { maximumFractionDigits: 2 })}` : ""}` : "Balance —")}</span>
                  {solPayWith === "sol"
                    ? <span style={{ display: "flex", gap: 4 }}>{(["sol", "usd"] as const).map((u) => (
                        <button key={u} type="button" onClick={() => { setSolUnit(u); setSolAmt(""); }}
                          className={solUnit === u ? "nx-pill-silver" : "nx-pill-dark"}
                          style={{ fontFamily: UI, fontSize: 11.5, fontWeight: 600, color: solUnit === u ? BRIGHT : FOG, minHeight: 32, padding: "0 10px" }}>
                          {u === "usd" ? "USD" : "SOL"}
                        </button>
                      ))}</span>
                    : <span style={{ color: FAINT }}>Jupiter · you sign</span>}
                </div>
                <input onFocus={holdSpotCard} value={solAmt} onChange={(e) => setSolAmt(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder={solPayWith === "usdc" ? "0.00 USDC" : solUnit === "usd" ? "$0.00" : "0.0 SOL"}
                  style={{ width: "100%", minHeight: 44, boxSizing: "border-box", background: CARD, border: `1px solid ${BORD}`, borderRadius: 10, color: BRIGHT, fontFamily: MONO, fontSize: 16, fontWeight: 600, padding: "8px 12px", outline: "none", marginBottom: 8, fontVariantNumeric: "tabular-nums" }} />
                <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                  {solPayWith === "usdc"
                    ? [25, 50, 100].map((v) => {
                        const canFill = usdcBal != null && usdcBal > 0;
                        return (
                          <button key={v} type="button" disabled={!canFill} onClick={() => { if (!canFill) return; const frac = v >= 100 ? usdcBal! : (usdcBal! * v / 100); setSolAmt(String(Number(frac.toFixed(2)))); }}
                            className="nx-pill-dark"
                            style={{ flex: 1, fontFamily: UI, fontSize: 12, fontWeight: 600, color: canFill ? FOG : FAINT, minHeight: 40, cursor: canFill ? "pointer" : "not-allowed" }}>{v === 100 ? "Max" : `${v}%`}</button>
                        );
                      })
                    : solUnit === "usd"
                      ? [5, 25, 100].map((v) => (
                          <button key={v} type="button" onClick={() => setSolAmt(String(v))} className="nx-pill-dark"
                            style={{ flex: 1, fontFamily: UI, fontSize: 12, color: FOG, minHeight: 40 }}>${v}</button>
                        ))
                      : [25, 50, 100].map((v) => {
                          const canFill = solBalance != null && solBalance > 0;
                          return (
                            <button key={v} type="button" disabled={!canFill} onClick={() => { if (!canFill) return; const frac = v >= 100 ? Math.max(0, solBalance! - 0.01) : (solBalance! * v / 100); setSolAmt(String(Number(frac.toFixed(6)))); }}
                              className="nx-pill-dark"
                              style={{ flex: 1, fontFamily: UI, fontSize: 12, fontWeight: 600, color: canFill ? FOG : FAINT, minHeight: 40, cursor: canFill ? "pointer" : "not-allowed" }}>{v === 100 ? "Max" : `${v}%`}</button>
                          );
                        })}
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontFamily: MONO, fontSize: 10.5, color: MUT, marginBottom: 8, fontVariantNumeric: "tabular-nums" }}>
                  <span>Est. output{solInputHuman > 0 ? ` · ${solInputHuman.toLocaleString("en-US", { maximumFractionDigits: solPayWith === "usdc" ? 2 : 4 })} ${solInputDesc.sym}` : ""}</span>
                  <span style={{ color: BRIGHT }}>{solEstOut != null ? `≈ ${solEstOut.toLocaleString("en-US", { maximumFractionDigits: solEstOut >= 1 ? 2 : 6 })} ${pair.baseSymbol}` : "—"}</span>
                </div>
                {(() => {
                  const known = solPayWith === "usdc" ? (usdcBal != null && solBalance != null) : solBalanceKnown;
                  const insufficient = solInputHuman > 0 && known && !solInputAffordable;
                  const disabled = solPlanning || insufficient;
                  const insufLabel = solPayWith === "usdc"
                    ? (usdcBal != null && solInputHuman > usdcBal ? "Insufficient USDC" : "Need SOL for fees")
                    : "Insufficient SOL";
                  return (
                    <button type="button" onClick={openSolBuy} disabled={disabled}
                      className="nx-pill-silver nx-spot-cta" style={{ cursor: disabled ? (solPlanning ? "wait" : "not-allowed") : "pointer" }}>
                      {solPlanning ? "Building route…" : insufficient ? insufLabel : `Buy ${tickerLabel(pair.baseSymbol)} with ${solInputDesc.sym} →`}
                    </button>
                  );
                })()}
                {solInputHuman > 0 && (solPayWith === "usdc" ? (usdcBal == null && !solUsdcErr) || solBalance == null : !solBalanceKnown) && <div style={{ fontFamily: MONO, fontSize: 9.5, color: FAINT, marginTop: 6, textAlign: "center" }}>reading balance…</div>}
                {solPayWith === "usdc" && usdcBal == null && solUsdcErr && <div style={{ fontFamily: MONO, fontSize: 9.5, color: NEG, marginTop: 6, textAlign: "center", wordBreak: "break-word" }}>USDC read failed: {solUsdcErr}</div>}
                {!solModalOpen && <SwapNotice msg={solErr} href={venueHref} label={venueLabel} />}
              </div>
            )}
            {/* quote route but no in-app fill → honest deep-link */}
            {swapState.kind === "quote" && !(side === "buy" ? canInAppBuy : canInAppSell) && (
              <a href={swapState.href} target="_blank" rel="noopener noreferrer"
                className="nx-pill-silver nx-spot-cta" style={{ marginTop: 12, textDecoration: "none" }}>
                {side === "sell" ? "Sell" : "Buy"} {tickerLabel(pair.baseSymbol)} on {swapState.completeVenue} →
              </a>
            )}
            {swapState.kind === "deeplink" && (
              <a href={swapState.href} target="_blank" rel="noopener noreferrer"
                className="nx-pill-silver nx-spot-cta" style={{ marginTop: 12, textDecoration: "none" }}>
                {side === "sell" ? "Sell" : "Swap"} {tickerLabel(pair.baseSymbol)} on {swapState.venue} →
              </a>
            )}
            {swapState.kind === "noroute" && (
              <div style={{ textAlign: "center", marginTop: 12, minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: UI, fontSize: 13, fontWeight: 600, color: FAINT, background: "none", border: `1px solid ${BORD}`, borderRadius: 9999, cursor: "not-allowed" }}>
                No route
              </div>
            )}
            {!modalOpen && <SwapNotice msg={swapErr} href={venueHref} label={venueLabel} />}
            {side === "buy" && bestLine(bestNow, pair.baseSymbol) && (
              <div title={bestNow?.gasIncluded
                ? "Each router’s own estimate after its fees, both after network gas: Flash prices its gas in; for spanDEX an estimate from the live gas price is taken off. The approval isn’t counted (both need one)."
                : "Each router’s own estimate after its fees. Flash’s includes network gas; with spanDEX your wallet pays gas separately."}
                style={{ fontFamily: MONO, fontSize: 10.5, color: FOG, marginTop: 10, textAlign: "center" }}>
                {bestLine(bestNow, pair.baseSymbol)}
                <span style={{ color: FAINT }}> · {bestGasNote(bestNow)}</span>
              </div>
            )}
            <FlashSpotButton openNonce={flashNonce} chainId={pair.chainId} tokenAddress={pair.baseAddress} symbol={pair.baseSymbol} side={side} defaultAmount={side === "buy" ? amount : (sellTokens > 0 ? sellTokens.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 18 }) : "")} defaultSl={spotSl} defaultTp={spotTp} priceUsd={pair.priceUsd ?? null} walletAddress={wallet} provider={provider} />
            <FlashOrders chainId={pair.chainId} tokenAddress={pair.baseAddress} symbol={pair.baseSymbol} walletAddress={wallet} provider={provider} />
          </>
        )}

        <div className="nx-spot-foot">
        {/* honesty: where the order actually fills */}
        {(() => {
          const isPreviewOnlyQuote = !showPerp && swapState.kind === "quote" && !(side === "buy" ? canInAppBuy : canInAppSell) && !(side === "sell" && !holdsToken) && swapState.completeVenue === swapState.quoteRouter;
          if (isPreviewOnlyQuote) return null;
          return (
            <div className="nx-spot-note" style={{ fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: MUT, marginTop: 10 }}>
              {showPerp
                ? <>Nexus lists {pair.baseSymbol} as a perp. Trade it here on our book{isPerp ? <>, or switch to <b style={{ color: FOG }}>Spot</b> to buy/sell the token itself</> : null}.</>
                : swapState.kind === "quote"
                ? ((side === "buy" ? canInAppBuy : canInAppSell)
                  ? <>Route + price from <b style={{ color: FOG }}>{swapState.quoteRouter}</b>. Your wallet signs. Exact-amount approval. Minimum received enforced on-chain.</>
                  : <>Route + price from <b style={{ color: FOG }}>{swapState.quoteRouter}</b>{side === "sell" && !holdsToken ? <> — connect the wallet holding {pair.baseSymbol} to sell in-app; meanwhile you complete on <b style={{ color: FOG }}>{swapState.completeVenue}</b></> : <>; you complete on <b style={{ color: FOG }}>{swapState.completeVenue}</b></>}.</>)
                : swapState.kind === "deeplink"
                ? <>Nexus doesn’t run a spot book for {pair.baseSymbol}, so we route you to <b style={{ color: FOG }}>{swapState.venue}</b> where it can fill.</>
                : <>No router quotes {pair.baseSymbol} right now — no honest fill to offer, so we don’t fake it.</>}
            </div>
          );
        })()}

        <button type="button" onClick={() => { setWooFiOpen(true); reportSpotFill("woofi"); }} className="nx-pill-dark"
          style={{ width: "100%", minHeight: 44, marginTop: 10, gap: 6, fontFamily: UI, fontSize: 13, fontWeight: 600, color: FOG, padding: "0 14px", boxSizing: "border-box" }}>
          ⇄ Swap majors in-app <span style={{ color: FAINT, fontWeight: 400 }}>· WooFi</span>
        </button>
        </div>
      </>
    );
  };

  const holdingsStrip = (wallet || solSigner.address) && <HoldingsStrip holdings={holdings.length ? holdings : solHoldings} loading={holdingsLoading || (!!solSigner.address && solHoldings.length === 0 && solBalance == null && solBalanceErr == null)} onOpen={(h) => (isLanding ? loadIntoTicket(h.address || h.sym) : navigate(`/token/${encodeURIComponent(h.address || h.sym)}`))}
          empty={
            <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
              {solSigner.address && !wallet && needsSolanaFunds({ sol: solBalance, usdc: usdcBal })
                ? <>
                    <span style={{ fontFamily: UI, fontSize: 12.5, color: MUT }}>No SOL or USDC on Solana yet.</span>
                    <button type="button" onClick={getUsdcOnSolana} style={{ ...NEXT_ACTION, minHeight: 40 }}>Get USDC on Solana →</button>
                  </>
                : <>
                    <span style={{ fontFamily: UI, fontSize: 12.5, color: MUT }}>No spot tokens in this wallet.</span>
                    <button type="button" onClick={() => navigate("/lab?tab=agent")} style={{ ...NEXT_ACTION, minHeight: 40 }}>Run the agent on paper meanwhile. No funds needed →</button>
                  </>}
            </div>
          } />;

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <div id="spot-root" className="nx-sheen" style={{ background: BG, minHeight: isMobile ? undefined : "100dvh", overflowX: "clip" }}>
        <h1 className="nx-sr-only">Spot</h1>
        {/* Phone foot clearance is for the sticky Buy/Sell bar, which only mounts once a pair
            resolves; without one it is 96px of dead space above the dock (360px gate). */}
        {/* One padding string on phones, 12px sides like the header row above: a separate paddingLeft is lost when the shorthand next changes. */}
        <div className="nx-page" style={{ ...readingShell(isMobile, { top: 32, bottom: 80 }), ...(isMobile ? { padding: `8px 12px ${pair ? 96 : 24}px` } : {}) }}>
        <div className={isLanding ? "nx-spot-deck" : undefined}>
        <div className="nx-spot-head"><SectionHeader title="Trade any token" /></div>

        {/* Back to Spot home + quick Cross-chain switch on detail pages. */}
        {(query || (!isLanding && perpOnly)) && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
            <button type="button" onClick={() => { setInput(""); navigate("/token"); }} className="nx-pill-dark"
              style={{ minHeight: 40, gap: 6, color: FOG, fontFamily: UI, fontSize: 12.5, fontWeight: 600, padding: "0 14px" }}>
              ‹ Spot home
            </button>
            <button type="button" onClick={() => navigate("/token", { state: { xcOpen: true } })} className="nx-pill-dark"
              style={{ minHeight: 40, gap: 6, color: FOG, fontFamily: UI, fontSize: 12.5, fontWeight: 600, padding: "0 14px" }}>
              Cross-chain
            </button>
          </div>
        )}

        {!isLanding && holdingsStrip}

        {/* Detail-view search bar (landing puts search cleanly inside the top ticket card). */}
        {query && renderSearchBar(false)}

        {/* ── LANDING (no query) — Obsidian Mercury ticket first (Swap | Cross-chain), tabbed Markets below ── */}
        {isLanding && (
          <div className="nx-spot-fold" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {/* Under 1024px: holdings + card fill the first screen, so the card ends where Simple /perp's ticket does (index.css). */}
            <div className="nx-spot-first">
            {holdingsStrip}
            <section id="trade-ticket" ref={ticketRef} className="nx-obsidian" style={{ padding: isMobile ? 14 : 18, borderRadius: 16, scrollMarginTop: 72 }}>
              <span aria-hidden className="nx-sheen-panel" style={SPOT_SHEEN} />
              {/* Mode toggle: Swap | Cross-chain (replaces buried collapsible at bottom of page). */}
              <div className="nx-spot-mode" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 14 }}>
                <div className="nx-seg" role="group" aria-label="Trade mode">
                  <button type="button" aria-pressed={ticketMode === "swap"} onClick={() => setTicketMode("swap")} className="nx-seg-item"
                    style={{ minHeight: 44, padding: "0 14px", fontSize: 13 }}>
                    Swap
                  </button>
                  <button type="button" aria-pressed={ticketMode === "crosschain"} onClick={() => setTicketMode("crosschain")} className="nx-seg-item"
                    style={{ minHeight: 44, padding: "0 14px", fontSize: 13 }}>
                    Cross-chain
                  </button>
                </div>
                {ticketMode === "swap" && pair && (
                  <button type="button" onClick={() => navigate(`/token/${encodeURIComponent(pair.baseAddress || pair.baseSymbol)}?venue=spot`)}
                    style={{ background: "none", border: "none", padding: "0 4px", minHeight: 44, fontFamily: UI, fontSize: 12.5, fontWeight: 500, color: FOG, cursor: "pointer", whiteSpace: "nowrap" }}>
                    Chart &amp; tape ↗
                  </button>
                )}
              </div>

              {ticketMode === "crosschain" ? (
                <div id="cross-chain" ref={xcRef}>
                  <CrossChainCard
                    key={`xc:${xcPreset?.xcTo || ""}:${xcPreset?.xcRecipient || ""}:${xcPreset?.xcFund ? "fund" : ""}`}
                    walletAddress={wallet}
                    provider={provider}
                    initialTo={xcPreset?.xcTo}
                    initialRecipient={xcPreset?.xcRecipient}
                    fund={!!xcPreset?.xcFund}
                    solProvider={solProvider}
                    solAddress={solSigner.address}
                    embedded
                  />
                </div>
              ) : (
                <>
                  {/* Integrated token search / contract lookup (no flat-white button, no pill wall). */}
                  {renderSearchBar(true)}

                  {/* Compact recently viewed rail (only after user views tokens; single horizontal line). */}
                  {viewedChips.length > 0 && (
                    <div className="nx-chip-rail nx-spot-recent" style={{ marginBottom: 12 }}>
                      <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: FAINT, flexShrink: 0, marginRight: 2 }}>Recent</span>
                      {viewedChips.map((v) => {
                        const dot = chipDots[chipKey(v) as string];
                        const dotTitle = dot ? [dot.call ? `you have an open public call on ${v.sym}` : "", dot.buy ? "you bought this token here" : ""].filter(Boolean).join(" · ") : "";
                        return (
                          <button key={v.kind === "perp" ? `perp:${v.sym}` : `${v.chain}:${v.ca}`} type="button" onClick={() => loadIntoTicket(v.kind === "perp" ? v.sym : v.ca)}
                            title={`${v.kind === "perp" ? `${v.sym} · Nexus perp` : `${v.sym} · ${v.chain} · ${v.ca}`}${dotTitle ? ` · ${dotTitle}` : ""}`}
                            className="nx-pill-dark"
                            style={{ flexShrink: 0, gap: 5, minHeight: 36, padding: "0 11px", fontFamily: UI, fontSize: 12, fontWeight: 600, color: FOG }}>
                            <TokenLogo src={v.kind === "spot" ? (v as { img?: string }).img : null} sym={v.sym} size={14} />
                            <span>{v.sym}</span>
                            {dot && <span aria-label={dotTitle} style={{ width: 5, height: 5, borderRadius: "50%", background: C.brand, flexShrink: 0 }} />}
                          </button>
                        );
                      })}
                      <button type="button" onClick={clearViewed} style={{ flexShrink: 0, background: "none", border: "none", color: FAINT, fontFamily: UI, fontSize: 12, cursor: "pointer", padding: "0 8px", minHeight: 36 }}>Clear</button>
                    </div>
                  )}

                  {/* Active pair header strip — fixed minHeight avoids CLS while resolving. */}
                  {perpOnly && !pair ? (
                    <div className="nx-spot-nopool" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 12px", borderRadius: 12, background: "rgba(8,8,10,0.68)", border: "1px solid rgba(255,255,255,0.08)", minHeight: 56, boxSizing: "border-box" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                          <span className="nx-avatar-ring" aria-hidden style={{ width: 32, height: 32, borderRadius: "50%", background: BG, flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 13, color: FOG }}>{perpOnly.slice(0, 1)}</span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, color: BRIGHT }}>{perpOnly}</div>
                            <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", color: MUT, textTransform: "uppercase" }}>Nexus perp · WooFi majors</div>
                          </div>
                        </div>
                        <button type="button" onClick={() => navigate(`/perp/PERP_${perpOnly}_USDC`)} className="nx-pill-dark"
                          style={{ minHeight: 36, padding: "0 12px", fontFamily: UI, fontSize: 12, fontWeight: 600, color: FOG }}>
                          Perp →
                        </button>
                      </div>
                      <div style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.55, color: MUT }}>
                        No single canonical DEX spot pool for <b style={{ color: BRIGHT }}>{perpOnly}</b>. Swap majors in-app via WooFi, or trade the perp book directly.
                      </div>
                      <button type="button" onClick={() => { setWooFiOpen(true); reportSpotFill("woofi"); }} className="nx-pill-silver nx-spot-cta">
                        ⇄ Swap majors in-app · WooFi
                      </button>
                      <button type="button" onClick={() => navigate(`/perp/PERP_${perpOnly}_USDC`)} className="nx-pill-dark"
                        style={{ width: "100%", minHeight: 44, fontFamily: UI, fontSize: 13, fontWeight: 600, color: FOG }}>
                        Trade {perpOnly} on the Nexus perp book →
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="nx-spot-pair" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 12px", marginBottom: 14, borderRadius: 12, background: "rgba(8,8,10,0.68)", border: "1px solid rgba(255,255,255,0.08)", minHeight: 58, boxSizing: "border-box" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                          <TokenLogo src={pair ? logoSrc : null} sym={pair?.baseSymbol || "SOL"} size={32} />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: "flex", alignItems: "baseline", gap: 5, flexWrap: "wrap" }}>
                              <span style={{ fontFamily: UI, fontSize: 15.5, fontWeight: 600, color: BRIGHT }}>{pair?.baseSymbol || (loading ? "SOL" : "—")}</span>
                              <span style={{ fontFamily: UI, fontSize: 12.5, color: MUT }}>/ {pair?.quoteSymbol || "USDC"}</span>
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 1 }}>
                              <span style={{ fontFamily: MONO, fontSize: 10, color: MUT, textTransform: "capitalize" }}>{pair?.chainId || "solana"}</span>
                              {pair?.baseAddress && (
                                <button type="button" onClick={copyCa} title="Copy contract address"
                                  style={{ background: "none", border: "none", padding: 0, fontFamily: UI, fontSize: 11, color: copied ? BRIGHT : FAINT, cursor: "pointer" }}>
                                  {copied ? "copied ✓" : shortAddr(pair.baseAddress)}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                        <div style={{ textAlign: "right", flexShrink: 0 }}>
                          <div style={{ fontFamily: MONO, fontSize: 16, fontWeight: 600, color: BRIGHT, fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
                            {pair ? fmtPrice(pair.priceUsd) : "—"}
                          </div>
                          <div style={{ fontFamily: MONO, fontSize: 11.5, fontWeight: 600, fontVariantNumeric: "tabular-nums", marginTop: 2, color: pair?.priceChange24h != null ? (pair.priceChange24h > 0 ? POS : pair.priceChange24h < 0 ? NEG : MUT) : MUT }}>
                            {pair?.priceChange24h != null ? `${pair.priceChange24h > 0 ? "+" : "−"}${Math.abs(pair.priceChange24h).toFixed(2)}%` : loading ? "loading" : "24h —"}
                          </div>
                        </div>
                      </div>
                      {caution && (
                        <div style={{ fontFamily: UI, fontSize: 12, color: SIGNAL.watch, lineHeight: 1.45, marginBottom: 12 }}>{caution}</div>
                      )}
                      {renderTradeTicketBody()}
                    </>
                  )}
                </>
              )}
            </section>
            </div>

            <div className="nx-spot-pref"><TradeDeskFirst lead="Trade tab opens" /></div>

            {/* Compact tabbed Obsidian Mercury discovery below the ticket (zero pill clouds). */}
            <MarketDiscovery activeSym={pair?.baseSymbol || perpOnly || (loading ? "SOL" : null)} onPick={loadIntoTicket} onPost={() => navigate("/lab?tab=thesis")} />

            <div style={{ fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: FAINT, textAlign: "center" }}>
              If Nexus lists it, you trade it here. If not, you’re routed to its pool.
            </div>
          </div>
        )}

        {/* ── NOT FOUND — never a dead end (Grok P1): a real ticker (BNKR) resolves via DexScreener,
            and even a genuine miss offers the CA-paste path + a DexScreener lookup, not "no token". ── */}
        {query && notFound && !loading && (
          <div style={{ padding: "40px 0", display: "flex", flexDirection: "column", gap: 10, maxWidth: 480 }}>
            <div style={{ fontFamily: UI, fontSize: 16, fontWeight: 600, color: BRIGHT, overflowWrap: "anywhere" }}>No verified market for “{query}”.</div>
            <div style={{ fontFamily: UI, fontSize: 12, color: MUT, lineHeight: 1.6 }}>
              Paste the exact <b style={{ color: FOG }}>contract address</b> (0x… on EVM, or the mint on Solana) in the search above to trade it directly — or look it up on DexScreener and copy the address.
            </div>
            <a href={`https://dexscreener.com/search?q=${encodeURIComponent(query)}`} target="_blank" rel="noopener noreferrer"
              className="nx-pill-dark"
              style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: BRIGHT, textDecoration: "none", minHeight: 44, padding: "0 16px", alignSelf: "flex-start" }}>
              Open “{query}” on DexScreener ↗
            </a>
          </div>
        )}

        {/* ── LOADING ── */}
        {query && loading && !pair && (
          <div style={{ fontFamily: UI, fontSize: 13, color: MUT, padding: "40px 0" }}>Resolving {query}…</div>
        )}

        {/* ── PERP-PREFERRED MAJOR (no trusted spot pair) ── Kept in Spot instead of bouncing to the
            /perp book: WooFi fills the big majors in-app, and the perp book stays one tap away. ── */}
        {query && perpOnly && !pair && !loading && (
          <div className="nx-obsidian" style={{ padding: isMobile ? 18 : 24, maxWidth: 560, marginTop: 4, borderRadius: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
              <div className="nx-avatar-ring" style={{ width: 36, height: 36, borderRadius: "50%", background: BG, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 15, color: FOG }}>{perpOnly.slice(0, 1)}</div>
              <div>
                <div style={{ fontFamily: MONO, fontSize: 18, fontWeight: 700, color: BRIGHT }}>{perpOnly}</div>
                <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: MUT, textTransform: "uppercase" }}>Nexus perp market</div>
              </div>
            </div>
            <CoinPaperStrip coin={perpOnly} style={{ marginBottom: 12 }} />
            <div style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.6, color: MUT, marginBottom: 16 }}>
              There’s no trusted spot pool to price <b style={{ color: BRIGHT }}>{perpOnly}</b> here, so we don’t fake one. Swap the majors in-app via <b style={{ color: BRIGHT }}>WooFi</b>, or trade <b style={{ color: BRIGHT }}>{perpOnly}</b> on the Nexus perp book. A public call on it is settled from public price.
            </div>
            <button type="button" onClick={() => { setWooFiOpen(true); reportSpotFill("woofi"); }} className="nx-pill-silver nx-spot-cta"
              style={{ marginBottom: 10 }}>
              ⇄ Swap majors in-app · WooFi
            </button>
            <button type="button" onClick={() => navigate(`/perp/PERP_${perpOnly}_USDC`)} className="nx-pill-dark"
              style={{ width: "100%", minHeight: 44, textAlign: "center", fontFamily: UI, fontSize: 13, fontWeight: 600, color: FOG }}>
              Trade {perpOnly} on the Nexus perp book →
            </button>
            <button type="button" onClick={() => postCall(perpOnly)} disabled={postingCall} style={{ ...NEXT_ACTION, marginTop: 12, minHeight: 40 }}>
              {postingCall ? "Reading the mark…" : `Post a call on ${perpOnly} →`}
            </button>
            <CoinPaperRuns coin={perpOnly} style={{ marginTop: 14, marginBottom: 0 }} />
          </div>
        )}

        {/* ── THE TERMINAL ── */}
        {query && pair && (
          <>
            {/* header: identity + stats */}
            <div className="nx-obsidian" style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", padding: isMobile ? "14px" : "16px 18px", borderRadius: 16, marginBottom: 12, rowGap: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <TokenLogo src={logoSrc} sym={pair.baseSymbol} size={36} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap", rowGap: 4 }}>
                    <span style={{ fontFamily: UI, fontSize: 19, fontWeight: 600, color: BRIGHT }}>{pair.baseSymbol}</span>
                    <span style={{ fontFamily: UI, fontSize: 13, color: FAINT }}>/ {pair.quoteSymbol}</span>
                    {/* chain badge — a bare-ticker search picks the deepest pair across ALL chains, so
                        WETH can resolve to Solana when you meant Base; naming the chain here (+ the CA
                        below, + the switchable "Other pairs" chips) makes which token you're on unambiguous. */}
                    <span style={{ fontFamily: UI, fontSize: 11, fontWeight: 600, color: FOG, border: `1px solid ${BORD}`, borderRadius: 10, padding: "1px 8px", textTransform: "capitalize", alignSelf: "center" }}>{pair.chainId}</span>
                    {/* The badge opens the perp ticket (funding shown in its header); a call, not a trade, is what gets graded. */}
                    {isPerp && <button type="button" onClick={openPerpTicket} title="Trade it on the Nexus perp book"
                      style={{ fontFamily: UI, fontSize: 11, fontWeight: 600, color: C.brand, background: "none", border: `1px solid ${C.brand}55`, borderRadius: 10, padding: "1px 8px", alignSelf: "center", cursor: "pointer" }}>Nexus perp</button>}
                    {isPerp && <button type="button" onClick={() => postCall(pair.baseSymbol)} disabled={postingCall} title="Open a call draft in the Lab, entry at the Orderly mark"
                      style={{ ...NEXT_ACTION, fontSize: 12, padding: "0 2px", alignSelf: "center" }}>{postingCall ? "Reading the mark…" : `Post a call on ${pair.baseSymbol} →`}</button>}
                  </div>
                  <div style={{ fontFamily: UI, fontSize: 12.5, color: MUT, whiteSpace: isMobile ? "normal" : "nowrap", overflow: "hidden", textOverflow: isMobile ? "clip" : "ellipsis", overflowWrap: "anywhere", maxWidth: isMobile ? "100%" : 200, marginTop: 2 }}>{pair.baseName}</div>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontFamily: UI, fontSize: 26, fontWeight: 600, color: BRIGHT, letterSpacing: "-0.01em", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{fmtPrice(pair.priceUsd)}</span>
                {pair.priceChange24h != null && <span style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: pair.priceChange24h > 0 ? POS : pair.priceChange24h < 0 ? NEG : MUT }}>{pair.priceChange24h > 0 ? "+" : ""}{pair.priceChange24h.toFixed(2)}%</span>}
              </div>

              <div style={{ display: "flex", gap: isMobile ? 14 : 22, flexWrap: "wrap", marginLeft: isMobile ? 0 : "auto" }}>
                <Stat label="Mkt Cap" value={fmtUsd(pair.marketCap)} />
                <Stat label="FDV" value={fmtUsd(pair.fdv)} />
                <Stat label="24h Vol" value={fmtUsd(pair.volume24h)} />
                <Stat label="Liquidity" value={fmtUsd(pair.liquidityUsd)} />
                <Stat label="24h Buys" value={pair.buys24h != null ? pair.buys24h.toLocaleString() : "—"} />
                <Stat label="24h Sells" value={pair.sells24h != null ? pair.sells24h.toLocaleString() : "—"} />
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
                {pair.baseAddress && (
                  <button onClick={copyCa} title="Copy contract address" className="nx-press" style={{ display: "inline-flex", alignItems: "center", gap: 6, background: BG, border: `1px solid ${copied ? C.borderStrong : BORD}`, borderRadius: 15, color: copied ? BRIGHT : FOG, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, padding: "6px 12px", cursor: "pointer", lineHeight: 1 }}>
                    <span>{copied ? "copied ✓" : shortAddr(pair.baseAddress)}</span>
                    {!copied && <span style={{ color: FAINT, fontSize: 11 }}>⧉</span>}
                  </button>
                )}
                {pair.websites[0] && <a href={pair.websites[0]} target="_blank" rel="noopener noreferrer" className="nx-press" style={{ display: "inline-flex", alignItems: "center", fontFamily: UI, fontSize: 12.5, color: FOG, textDecoration: "none", border: `1px solid ${BORD}`, borderRadius: 15, padding: "6px 12px", lineHeight: 1 }}>web ↗</a>}
                {pair.socials.filter((s) => /twitter|x/i.test(s.type)).slice(0, 1).map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" className="nx-press" style={{ display: "inline-flex", alignItems: "center", fontFamily: UI, fontSize: 12.5, color: FOG, textDecoration: "none", border: `1px solid ${BORD}`, borderRadius: 15, padding: "6px 12px", lineHeight: 1 }}>𝕏 ↗</a>)}
              </div>
            </div>

            {/* Paper on this coin, one line under the price header (borst 2026-11-29: "move it up"); a tap goes to the card. */}
            <CoinPaperStrip coin={pair.baseSymbol} style={{ marginBottom: 12 }} />

            {/* Under the card: another token the ticker search found, and a plain count of open public
                calls on this coin (no long/short split until a verified caller is net-positive). */}
            {(dym || (callers && openCallCount(callers) > 0) || caution) && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, margin: "-4px 0 12px", padding: "0 4px" }}>
                {caution && (
                  <div style={{ fontFamily: UI, fontSize: 12.5, color: SIGNAL.watch, lineHeight: 1.5 }}>{caution}</div>
                )}
                {callers && openCallCount(callers) > 0 && (
                  <button type="button" onClick={() => { setCallersOpen(true); if (isMobile) setLabOpen(true); setTimeout(() => document.getElementById("callers-on-coin")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60); }}
                    style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, fontFamily: UI, fontSize: 12.5, color: FOG, cursor: "pointer", textAlign: "left" }}>
                    {callCountLine(openCallCount(callers), pair.baseSymbol)} · <span style={{ color: BRIGHT }}>see who</span>
                  </button>
                )}
                {dym && (
                  <button type="button" onClick={() => navigate(`/token/${encodeURIComponent(dym.baseAddress)}`)}
                    style={{ alignSelf: "flex-start", background: "none", border: "none", padding: 0, fontFamily: UI, fontSize: 12.5, color: MUT, cursor: "pointer", textAlign: "left", lineHeight: 1.5 }}>
                    Not this one? <span style={{ display: "inline-flex", verticalAlign: "-3px", marginRight: 4 }}><TokenLogo src={dym.imageUrl} sym={dym.baseSymbol} size={14} /></span><span style={{ color: BRIGHT }}>{dym.baseSymbol}</span> on <span style={{ textTransform: "capitalize" }}>{dym.chainId}</span>
                    {" · "}<span style={{ fontFamily: MONO, fontSize: 11.5 }}>{shortAddr(dym.baseAddress)}</span>
                    {" · "}{fmtUsd(dym.liquidityUsd)} liquidity →
                  </button>
                )}
              </div>
            )}

            {/* body: chart + tape (left) · trade panel (right) */}
            {/* Phone: one column, the two column wrappers flatten (display: contents) and `order` sets the
                sequence: chart → your position → ticket → Lab row (read + callers) → live tape.
                Desktop: chart + tape on the left, the read, callers and ticket in the 320px sidebar. */}
            <div style={isMobile ? { display: "flex", flexDirection: "column" } : { display: "grid", gridTemplateColumns: "1fr 320px", gap: 12, alignItems: "start" }}>
              <div style={isMobile ? { display: "contents" } : { minWidth: 0 }}>
                {/* chart + timeframe */}
                <div style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 12, padding: 12, marginBottom: 12, order: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 10 }}>
                    {TIMEFRAMES.map((t, i) => (
                      <Pill key={t.label} size="sm" active={i === tf} onClick={() => setTf(i)}>{t.label}</Pill>
                    ))}
                    <span style={{ marginLeft: "auto", fontFamily: UI, fontSize: 12, color: FAINT, alignSelf: "center" }}>Chart · GeckoTerminal</span>
                  </div>
                  <Chart candles={candles} loading={chartLoading} height={isMobile ? 300 : 460} calls={chartCalls} liq={chartLiq} entries={chartEntries} />
                </div>

                {/* ── YOUR POSITION — shown when you hold the token; cost basis from tracked in-app buys ── */}
                {held && (
                  <div style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 12, padding: 14, marginBottom: 12, order: 2 }}>
                    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 10 }}>
                      <span style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: BRIGHT }}>Your position</span>
                      {position?.pnlPct != null && <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, color: position.pnl! >= 0 ? POS : NEG }}>{position.pnl! >= 0 ? "+" : ""}{position.pnlPct.toFixed(2)}%</span>}
                    </div>
                    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, marginBottom: position ? 12 : 0 }}>
                      <div>
                        <div style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: BRIGHT, lineHeight: 1 }}>{held.usdLabel}</div>
                        <div style={{ fontFamily: MONO, fontSize: 11, color: MUT, marginTop: 4 }}>{held.amountLabel} {pair.baseSymbol}</div>
                      </div>
                      {position?.pnl != null && (
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontFamily: MONO, fontSize: 15, fontWeight: 700, color: position.pnl >= 0 ? POS : NEG }}>{position.pnl >= 0 ? "+" : "−"}${Math.abs(position.pnl).toLocaleString("en-US", { maximumFractionDigits: 2 })}</div>
                          <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", color: FAINT, textTransform: "uppercase", marginTop: 3 }}>tracked P&L</div>
                        </div>
                      )}
                    </div>
                    {position ? (
                      <>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(90px, 1fr))", gap: 8 }}>
                          {([
                            ["Invested", `$${position.invested.toLocaleString("en-US", { maximumFractionDigits: 2 })}`],
                            ["Avg entry", fmtPrice(position.avgEntry)],
                            ["Tracked", `${position.boughtTokens.toLocaleString("en-US", { maximumFractionDigits: position.boughtTokens >= 1 ? 2 : 6 })} ${pair.baseSymbol}`],
                          ] as const).map(([label, val]) => (
                            <div key={label} style={{ background: BG, border: `1px solid ${BORD}`, borderRadius: 7, padding: "8px 10px" }}>
                              <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: FAINT, textTransform: "uppercase", marginBottom: 3 }}>{label}</div>
                              <div style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, color: BRIGHT }}>{val}</div>
                            </div>
                          ))}
                        </div>
                        <div style={{ fontFamily: UI, fontSize: 9.5, color: FAINT, marginTop: 8, lineHeight: 1.5 }}>Cost basis + P&L from your <b style={{ color: MUT }}>in-app Nexus buys</b> only (we can’t see external buys). ⊕ marks your entries on the chart.</div>
                      </>
                    ) : (
                      <div style={{ fontFamily: UI, fontSize: 10, color: FAINT, lineHeight: 1.5 }}>No in-app buys tracked yet. Buy on Spot to track avg entry and P&L here.</div>
                    )}
                  </div>
                )}

                {/* ◎ SOLANA SIGNER — live diagnostic readout. DEV-ONLY (hidden on prod now that the
                    buy works): reports which source holds the signer, the /sol/rpc health, balance,
                    and every canSolBuy gate. Kept for local debugging; never shown to real users. */}
                {import.meta.env.DEV && pair.chainId === "solana" && (
                  <div style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 10, padding: "11px 14px", marginBottom: 12, order: 2 }}>
                    <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: FAINT, textTransform: "uppercase", marginBottom: 6 }}>◎ Solana signer · live check</div>
                    <div style={{ fontFamily: MONO, fontSize: 10.5, color: MUT, lineHeight: 1.65 }}>
                      <div>picked: <span style={{ color: solSigner.src ? BRIGHT : NEG }}>{solSigner.src ?? "none"}</span> · sign <span style={{ color: solSigner.hasSign ? BRIGHT : NEG }}>{solSigner.hasSign ? "✓" : "✗"}</span> · send <span style={{ color: solSigner.hasSend ? BRIGHT : NEG }}>{solSigner.hasSend ? "✓" : "✗"}</span> · net {solSigner.network ?? "—"}</div>
                      <div>pubkey: <span style={{ color: BRIGHT, wordBreak: "break-all" }}>{solSigner.address ?? "—"}</span></div>
                      <div style={{ color: FAINT }}>orderly ns: {wcNamespace ?? "—"} · orderly-sol {_hasSolSigner(wc) ? "✓" : "✗"} · privy.SOL {_privyCtx.walletSOL ? "set" : "null"} · privy.allSOL {_privyCtx.allWalletsSOL?.length ?? 0}</div>
                      <div style={{ color: FAINT }}>gate: flag {SOL_INAPP_BUY ? "✓" : "✗"} · spot {showSpot ? "✓" : "✗"} · buy {side === "buy" ? "✓" : "✗"} · quote {swapState.kind === "quote" ? "✓" : swapState.kind} · router {quote?.router ?? "—"}</div>
                      <div style={{ color: FAINT }}>balance: <span style={{ color: solBalance != null ? BRIGHT : NEG }}>{solBalance != null ? `${solBalance.toLocaleString("en-US", { maximumFractionDigits: 5 })} SOL` : `— ${solBalanceErr ?? "reading…"}`}</span>{solUsd != null ? ` · jup-proxy ✓ ($${solUsd.toLocaleString("en-US", { maximumFractionDigits: 2 })}/SOL)` : " · jup-proxy —"}</div>
                      <div style={{ color: FAINT }}>usdc: <span style={{ color: usdcBal != null ? BRIGHT : NEG }}>{usdcBal != null ? `${usdcBal.toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC` : `— ${solUsdcErr ?? "reading…"}`}</span></div>
                      <div style={{ color: FAINT }}>/sol/rpc: <span style={{ color: solRpcHealth?.startsWith("200") ? BRIGHT : NEG }}>{solRpcHealth ?? "…"}</span> · build <span style={{ color: MUT }}>{SOL_BUILD}</span></div>
                      <div style={{ color: canSolBuy ? BRIGHT : NEG, fontWeight: 700, marginTop: 3 }}>canSolBuy: {canSolBuy ? "TRUE — Buy-with-SOL card should mount below ▾" : "false"}</div>
                    </div>
                    {!(solSigner.hasSign || solSigner.hasSend) && (
                      <div style={{ fontFamily: UI, fontSize: 10, color: FAINT, lineHeight: 1.5, marginTop: 6 }}>No Solana wallet connected yet — connect a <b style={{ color: MUT }}>Solana wallet</b> from the connect menu (not the Jupiter in-app browser), then reopen this token.</div>
                    )}
                  </div>
                )}

                {/* live tape — collapsible (fold it away to give the chart room, like the trade panel) */}
                <div style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 12, overflow: "hidden", order: 5 }}>
                  <button onClick={() => setTapeOpen((o) => !o)} style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", background: "none", border: "none", borderBottom: tapeOpen ? `1px solid ${BORD}` : "none", padding: "12px 14px", cursor: "pointer" }}>
                    <span style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: BRIGHT }}>Live tape{trades.length ? <span style={{ color: FAINT, fontWeight: 400 }}> · {trades.length}</span> : null}</span>
                    <Chevron open={tapeOpen} />
                  </button>
                  {tapeOpen && (<>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 64px", gap: 8, padding: "9px 14px", borderBottom: `1px solid ${BORD}`, fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: FAINT, textTransform: "uppercase" }}>
                      <span>Amount</span><span>Price</span><span>Wallet</span><span style={{ textAlign: "right" }}>Age</span>
                    </div>
                    <div style={{ maxHeight: 260, overflowY: "auto" }}>
                      {trades.length === 0
                        ? <div style={{ fontFamily: MONO, fontSize: 11, color: FAINT, padding: "18px 12px" }}>waiting for trades…</div>
                        : trades.map((t, i) => (
                          <div key={t.tx + i} style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr 64px", gap: 8, padding: "7px 14px", borderTop: i === 0 ? "none" : `1px solid ${BORD2}`, fontFamily: MONO, fontSize: 12 }}>
                            <span style={{ color: t.kind === "buy" ? POS : NEG }}>{fmtTapeUsd(t.amountUsd)}</span>
                            <span style={{ color: MUT }}>{fmtPrice(t.priceUsd)}</span>
                            <span style={{ color: FAINT }}>{shortAddr(t.wallet)}</span>
                            <span style={{ color: FAINT, textAlign: "right" }}>{fmtAge(t.ts)}</span>
                          </div>
                        ))}
                    </div>
                  </>)}
                </div>
              </div>

              <div style={isMobile ? { display: "contents" } : { minWidth: 0 }}>
              {/* ── LAB ROW (phone) — the read and the callers fold behind one row that still says
                  something: who pays funding and how many public calls are open (spotDiscovery.mjs
                  labRowLine). Open or folded as this browser last left it. Desktop shows both open. */}
              {isMobile && (
                <button type="button" onClick={() => setLabOpen(!labOpen)} aria-expanded={labOpen} aria-controls="spot-lab-block"
                  style={{ order: 4, width: "100%", display: "flex", alignItems: "center", gap: 10, textAlign: "left", background: CARD, border: `1px solid ${BORD}`, borderRadius: 12, padding: "12px 14px", marginBottom: 12, cursor: "pointer" }}>
                  <span style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0, flex: 1 }}>
                    <span style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: BRIGHT }}>Lab</span>
                    <span style={{ fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.45 }}>
                      {labRowLine({ isPerp, fundingAnnualPct: sig?.fundingAnnualPct, callCount: callers ? openCallCount(callers) : undefined, coin: pair.baseSymbol })}
                    </span>
                  </span>
                  <Chevron open={labOpen} />
                </button>
              )}
              {/* Phone: the paper card stays outside the Lab fold, so a read's open trade is seen without a tap. */}
              {isMobile && <div style={{ order: 4 }}><CoinPaperRuns coin={pair.baseSymbol} /></div>}
              {(!isMobile || labOpen) && (<>
              {/* ── NEXUS — the read, and the agent you can ask ──────────────────
                  The differentiator vs every other token terminal: a swap page anyone can
                  clone, but not the graded funding verdict beside it, and not an analyst you
                  can interrogate about the thing you're looking at. */}
              <div id="spot-lab-block" style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 12, padding: 14, marginBottom: 12, order: 4 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
                  <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.brand, textTransform: "uppercase" }}>Nexus read</span>
                  {isPerp && <span style={{ fontFamily: UI, fontSize: 12, color: FAINT }}>· listed market</span>}
                </div>

                {sig ? (() => {
                  const r = nexusReadLabel(sig);
                  // One line: funding + who pays + open public calls + "a mechanical rule, not graded." The call
                  // count is left out (never shown as 0) until the callers read lands.
                  const brief = readBrief({ fundingAnnualPct: sig.fundingAnnualPct, callCount: callers ? openCallCount(callers) : undefined }) as string | null;
                  return (
                    <div style={{ marginBottom: 12 }}>
                      <div style={{ fontFamily: MONO, fontSize: 13, fontWeight: 700, letterSpacing: "0.04em", color: r.color, marginBottom: 4 }}>{r.label}</div>
                      {brief && <div style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.55, color: FOG }}>{brief}</div>}
                      <div style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.55, color: MUT, marginTop: 2 }}>{r.why}</div>
                    </div>
                  );
                })() : (
                  <div style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.55, color: FOG, marginBottom: 14 }}>
                    {isPerp
                      ? "Reading the funding tape for this market…"
                      : <>Nexus reads funding and positioning on the markets it lists. {pair.baseSymbol} isn’t one, so there’s no read to show. Ask below for what can be seen from public data.</>}
                  </div>
                )}

                <button
                  onClick={() => askNexus(isPerp
                    ? `Give me your read on ${pair.baseSymbol} right now — funding, positioning, and whether there's a real edge here. Then the one thing to watch. Be honest if there isn't a setup.`
                    : `What can you tell me about the token ${pair.baseSymbol}${pair.baseAddress ? ` (${pair.baseAddress} on ${pair.chainId})` : ""}? It trades around ${fmtPrice(pair.priceUsd)} with ${fmtUsd(pair.liquidityUsd)} liquidity and ${fmtUsd(pair.volume24h)} 24h volume. Be explicit about what you can and can't verify.`)}
                  className="nx-card-interactive"
                  style={{ width: "100%", fontFamily: UI, fontSize: 13, fontWeight: 600, color: BRIGHT, background: "none", border: `1px solid ${C.borderStrong}`, borderRadius: 10, padding: "10px 0", cursor: "pointer" }}
                >Ask Nexus about {pair.baseSymbol} →</button>
              </div>

              {/* who's positioned on this coin — credible callers, graded, not self-reported */}
              {isPerp && callers && callers.callers.length > 0 && (
                <div id="callers-on-coin" style={{ order: 4 }}><CallersStrip coin={pair.baseSymbol} data={callers} onOpen={(w) => navigate(`/trader/${w}`)} expanded={callersOpen} setExpanded={setCallersOpen} /></div>
              )}
              {/* Which registered reads hold a paper trade on this coin right now (the Wire's runs; borst 2026-11-29). */}
              {!isMobile && <div style={{ order: 4 }}><CoinPaperRuns coin={pair.baseSymbol} /></div>}
              {/* Nobody on it yet → the next real action is a call, which is what gets graded. */}
              {isPerp && callers && callers.callers.length === 0 && (
                <div style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 12, padding: 14, marginBottom: 12, order: 4 }}>
                  <div style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: BRIGHT, marginBottom: 4 }}>Callers on {pair.baseSymbol}</div>
                  <div style={{ fontFamily: UI, fontSize: 12.5, color: MUT, marginBottom: 6 }}>No open positions or public calls on {pair.baseSymbol} right now.</div>
                  <button type="button" onClick={() => postCall(pair.baseSymbol)} disabled={postingCall} style={NEXT_ACTION}>{postingCall ? "Reading the mark…" : `Post the first call on ${pair.baseSymbol} →`}</button>
                </div>
              )}

              </>)}

              {/* trade panel — honest routing, no fake fills */}
              <div id="trade-ticket" ref={ticketRef} className="nx-obsidian" style={{ borderRadius: 16, padding: 14, scrollMarginTop: 72, order: 3, marginBottom: isMobile ? 12 : 0 }}>
                {/* collapse toggle — fold the buy/sell panel to give the chart + tape the room */}
                <button type="button" onClick={() => setTradeOpen((o) => !o)} style={{ width: "100%", minHeight: 40, display: "flex", alignItems: "center", justifyContent: "space-between", background: "none", border: "none", padding: 0, marginBottom: tradeOpen ? 12 : 0, cursor: "pointer" }}>
                  <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, minWidth: 0 }}>
                    <span style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: BRIGHT }}>{showPerp ? "Trade perp" : "Trade spot"}</span>
                    {(() => {
                      const fund = showPerp && sig ? (fundingPayLine(sig.fundingAnnualPct) as string | null) : null;
                      const n = callers ? openCallCount(callers) : 0;
                      const parts = [fund, n > 0 ? `${n} public call${n === 1 ? "" : "s"} open` : null].filter(Boolean);
                      return parts.length ? <span style={{ fontFamily: UI, fontSize: 12, color: MUT, textAlign: "left" }}>{parts.join(" · ")}</span> : null;
                    })()}
                  </span>
                  <Chevron open={tradeOpen} />
                </button>
                {tradeOpen && renderTradeTicketBody()}
              </div>
              </div>
            </div>

            {/* ── TAKES — spot thesis + discussion (FOMO-style, on verifiable wallet identity).
                Firewalled server-side: never enters grading / the caller leaderboard / the ledger. ── */}
            <div style={{ marginTop: 18 }}>
              {/* token tabs (Takes | About) — FOMO-style below-terminal organizer */}
              <div style={{ marginBottom: 12 }}>
                <Tabs items={[{ id: "takes", label: "Takes", count: takes.length }, { id: "about", label: "About" }]} active={tokenTab} onChange={setTokenTab}
                  right={tokenTab === "takes" ? "Discussion only" : undefined} />
              </div>

              {tokenTab === "takes" ? (<>
              {wallet ? (
                <div style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 12, padding: 12, marginBottom: 12 }}>
                  <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                    {(["BULL", "BEAR"] as const).map((d) => (
                      <button key={d} onClick={() => setTakeDir(d)} style={{ flex: 1, fontFamily: UI, fontSize: 13, fontWeight: 600, color: takeDir === d ? "#050608" : d === "BULL" ? POS : NEG, background: takeDir === d ? (d === "BULL" ? POS : NEG) : "none", border: `1px solid ${d === "BULL" ? POS : NEG}55`, borderRadius: 10, padding: "8px 0", cursor: "pointer" }}>{d === "BULL" ? "Bull" : "Bear"}</button>
                    ))}
                  </div>
                  <textarea value={takeText} onChange={(e) => setTakeText(e.target.value.slice(0, 280))} placeholder={`Your take on ${pair.baseSymbol}…`} rows={2}
                    style={{ width: "100%", boxSizing: "border-box", background: BG, border: `1px solid ${BORD}`, borderRadius: 8, color: BRIGHT, fontFamily: UI, fontSize: 13, padding: "9px 11px", outline: "none", resize: "vertical", marginBottom: 8 }} />
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input value={takeTarget} onChange={(e) => setTakeTarget(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="Target $ (optional)"
                      style={{ flex: 1, minWidth: 0, background: BG, border: `1px solid ${BORD}`, borderRadius: 8, color: MUT, fontFamily: MONO, fontSize: 12, padding: "8px 10px", outline: "none", boxSizing: "border-box" }} />
                    <button onClick={submitTake} disabled={takeBusy || !takeText.trim()}
                      style={{ flexShrink: 0, fontFamily: UI, fontSize: 13, fontWeight: 600, color: "#050608", background: takeText.trim() ? BRIGHT : BORD, border: "none", borderRadius: 8, padding: "9px 18px", cursor: takeBusy ? "wait" : takeText.trim() ? "pointer" : "not-allowed", opacity: takeBusy ? 0.7 : 1 }}>{takeBusy ? "Posting…" : "Post take"}</button>
                  </div>
                  <div style={{ fontFamily: UI, fontSize: 10, color: FAINT, marginTop: 8, lineHeight: 1.5 }}>Public + attributed to your wallet. An opinion, on no record — {isPerp ? <>for a scored call, <a href="/lab?tab=thesis" style={{ color: MUT }}>post a public call in the Lab ↗</a>.</> : <>Nexus doesn’t settle calls on unlisted tokens, so this is a take, not a signal.</>}</div>
                </div>
              ) : (
                <div style={{ fontFamily: UI, fontSize: 13, color: MUT, padding: "10px 0", marginBottom: 4 }}>Connect a wallet to post a take.</div>
              )}

              {takesLoading ? (
                <div style={{ fontFamily: UI, fontSize: 13, color: MUT, padding: "12px 0" }}>Loading takes…</div>
              ) : takes.length === 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, padding: "12px 0" }}>
                  <span style={{ fontFamily: UI, fontSize: 13, color: MUT }}>{wallet ? "No takes yet. Add the first one above." : `No takes on ${pair.baseSymbol} yet.`}</span>
                  {isPerp && <button type="button" onClick={() => postCall(pair.baseSymbol)} disabled={postingCall} style={NEXT_ACTION}>Takes aren’t settled. A call is: post one on {pair.baseSymbol} →</button>}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {takes.map((tk) => {
                    const bull = tk.direction === "BULL";
                    const mine = !!wallet && tk.wallet.toLowerCase() === wallet.toLowerCase();
                    const merit = meritMap[tk.wallet.toLowerCase()]; // earned graded rank, or undefined
                    return (
                      <div key={tk.id} style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 12, padding: "12px 14px" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                          {tk.pfp
                            ? <img src={tk.pfp} alt="" style={{ width: 22, height: 22, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
                            : <div style={{ width: 22, height: 22, borderRadius: "50%", background: BG, border: `1px solid ${BORD}`, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 10, color: MUT }}>{(tk.displayName || tk.wallet).slice(0, 1).toUpperCase()}</div>}
                          <span style={{ fontFamily: MONO, fontSize: 11, color: MUT }}>{tk.displayName || shortAddr(tk.wallet)}</span>
                          {merit && (
                            <span title={`${merit.title} caller · ${merit.hitRate}% hit · ${merit.avgR >= 0 ? "+" : ""}${merit.avgR}R avg over ${merit.calls} closed calls`}
                              style={{ display: "inline-flex", alignItems: "center", gap: 3, fontFamily: MONO, fontSize: 10, fontWeight: 700, letterSpacing: "0.04em", color: BRIGHT, background: "#ededf012", border: "1px solid #ededf033", borderRadius: 9999, padding: "2px 8px" }}>
                              {merit.glyph} {merit.title.toUpperCase()} · {merit.hitRate}%
                            </span>
                          )}
                          <span style={{ fontFamily: MONO, fontSize: 10, fontWeight: 700, letterSpacing: "0.06em", color: bull ? POS : NEG, background: (bull ? POS : NEG) + "18", border: `1px solid ${(bull ? POS : NEG)}44`, borderRadius: 5, padding: "2px 6px" }}>{tk.direction}</span>
                          <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 9.5, color: FAINT }}>{takeAge(tk.createdAt)}</span>
                          {mine && <button onClick={() => removeTake(tk.id)} title="Delete" style={{ background: "none", border: "none", color: FAINT, cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 12.5, padding: 0 }}>✕</button>}
                        </div>
                        <div style={{ fontFamily: UI, fontSize: 13, color: BRIGHT, lineHeight: 1.55, wordBreak: "break-word" }}>{tk.text}</div>
                        {tk.target ? <div style={{ fontFamily: MONO, fontSize: 10, color: MUT, marginTop: 6 }}>target {fmtPrice(tk.target)}</div> : null}
                        <SocialBar autoload thesisId={tk.id} walletAddress={wallet} take={{ chain: pair.chainId, ca: pair.baseAddress }} />
                      </div>
                    );
                  })}
                </div>
              )}
              </>) : (
                /* ── ABOUT — the token's identity + public stats, one clean reference ── */
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8 }}>
                    {([
                      ["Price", fmtPrice(pair.priceUsd)],
                      ["24h", pair.priceChange24h != null ? `${pair.priceChange24h >= 0 ? "+" : ""}${pair.priceChange24h.toFixed(2)}%` : "—"],
                      ["Liquidity", fmtUsd(pair.liquidityUsd)],
                      ["24h Vol", fmtUsd(pair.volume24h)],
                      ["Market Cap", fmtUsd(pair.marketCap ?? pair.fdv)],
                      ["Age", tokenAgeLabel(pair.createdAt)],
                    ] as const).map(([label, val]) => (
                      <div key={label} style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 8, padding: "10px 12px" }}>
                        <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: FAINT, textTransform: "uppercase", marginBottom: 4 }}>{label}</div>
                        <div style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: label === "24h" && pair.priceChange24h != null ? (pair.priceChange24h >= 0 ? POS : NEG) : BRIGHT }}>{val}</div>
                      </div>
                    ))}
                  </div>

                  <div style={{ background: CARD, border: `1px solid ${BORD}`, borderRadius: 12, padding: 14 }}>
                    <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.1em", color: FAINT, textTransform: "uppercase", marginBottom: 10 }}>Identity</div>
                    {([
                      ["Name", pair.baseName || pair.baseSymbol],
                      ["Symbol", pair.baseSymbol],
                      ["Chain", pair.chainId],
                      ["DEX", pair.dexId],
                      ...(pair.buys24h != null ? [["24h trades", `${pair.buys24h} buys · ${pair.sells24h ?? 0} sells`] as const] : []),
                    ] as const).map(([label, val]) => (
                      <div key={label} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "5px 0", borderBottom: `1px solid ${BORD2}`, fontFamily: MONO, fontSize: 11 }}>
                        <span style={{ color: FAINT }}>{label}</span>
                        <span style={{ color: MUT, textAlign: "right", wordBreak: "break-word" }}>{val}</span>
                      </div>
                    ))}
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "5px 0", fontFamily: MONO, fontSize: 11 }}>
                      <span style={{ color: FAINT }}>Contract</span>
                      <button onClick={copyCa} style={{ background: "none", border: "none", color: MUT, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, cursor: "pointer", padding: 0 }}>{shortAddr(pair.baseAddress)} {copied ? "✓" : "⧉"}</button>
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                      {pair.websites[0] && <a href={pair.websites[0]} target="_blank" rel="noopener noreferrer" style={{ fontFamily: UI, fontSize: 12.5, color: FOG, textDecoration: "none", border: `1px solid ${BORD}`, borderRadius: 15, padding: "6px 12px" }}>web ↗</a>}
                      {pair.socials.filter((s) => /twitter|x/i.test(s.type)).slice(0, 1).map((s) => <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" style={{ fontFamily: UI, fontSize: 12.5, color: FOG, textDecoration: "none", border: `1px solid ${BORD}`, borderRadius: 15, padding: "6px 12px" }}>𝕏 ↗</a>)}
                      {pair.url && <a href={pair.url} target="_blank" rel="noopener noreferrer" style={{ fontFamily: UI, fontSize: 12.5, color: FOG, textDecoration: "none", border: `1px solid ${BORD}`, borderRadius: 15, padding: "6px 12px" }}>DexScreener ↗</a>}
                    </div>
                  </div>

                  <div style={{ fontFamily: UI, fontSize: 11, lineHeight: 1.55, color: FAINT }}>
                    {isPerp
                      ? <>Nexus lists <b style={{ color: MUT }}>{pair.baseSymbol}</b> as a perp market. Calls on it are settled against public price. The funding and positioning read is ours.</>
                      : <><b style={{ color: MUT }}>Unverified token.</b> No perp market on Nexus. Stats are public, from DexScreener and GeckoTerminal. Takes here are opinions, not signals.</>}
                  </div>
                </div>
              )}
            </div>

            {/* provenance */}
            <div style={{ fontFamily: MONO, fontSize: 10, color: FAINT, marginTop: 14, letterSpacing: "0.04em" }}>
              Stats + tape from DexScreener &amp; GeckoTerminal · public data · not advice. {pair.url && <a href={pair.url} target="_blank" rel="noopener noreferrer" style={{ color: MUT }}>view pair ↗</a>}
            </div>
          </>
        )}
        {!isLanding && <div className="nx-spot-pref"><TradeDeskFirst lead="Trade tab opens" /></div>}
        </div>
        </div>
      </div>

      {/* ── STICKY LONG/SHORT (phone, perp view only; spot has no bar over its chart) — at the bottom edge, below the ◆ orb, only while the ticket is
          off screen. Each button only picks the side and scrolls to the ticket: the ticket's own
          quote, checks and confirm step are the only way an order goes out. */}
      {isMobile && pair && showPerp && !ticketInView && (
        <div style={{ position: "fixed", left: 12, right: 12, bottom: STICKY_BAR_BOTTOM, zIndex: 90, display: "flex", gap: 8, padding: 6, background: "rgba(15,15,17,0.94)", border: `1px solid ${C.borderStrong}`, borderRadius: 14, boxShadow: "0 8px 24px rgba(0,0,0,0.45)" }}>
          {(["buy", "sell"] as const).map((s) => (
            <button key={s} type="button" onClick={() => jumpToTicket(s)} className="nx-press"
              style={{ flex: 1, minWidth: 0, height: 42, padding: "0 8px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontFamily: UI, fontSize: 14, fontWeight: 600, borderRadius: 10, cursor: "pointer",
                color: s === "buy" ? "#050608" : NEG, background: s === "buy" ? POS : "none", border: s === "buy" ? "none" : `1px solid ${NEG}88` }}>
              {s === "buy" ? "Long" : "Short"} {tickerLabel(pair.baseSymbol)}
            </button>
          ))}
        </div>
      )}

      {/* ── WooFi majors-swap panel (modal) — self-custodial widget, its own token picker + chain
          switch + execution. Additive: mounted lazily on open, never touches the Fabric/Jupiter
          per-token routing. Backdrop-click / ✕ closes; the widget keeps its own confirm flow. ── */}
      {wooFiOpen && (
        <div role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setWooFiOpen(false); }} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: 16, overflowY: "auto" }}>
          <div role="dialog" aria-modal="true" aria-label="Swap majors" style={{ width: "100%", maxWidth: 460, marginTop: "6vh", background: RAISED, border: `1px solid ${BORD}`, borderRadius: 12, padding: 16 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <div>
                <div style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, color: BRIGHT }}>Swap majors</div>
                <div style={{ fontFamily: UI, fontSize: 10, color: FAINT, marginTop: 2 }}>WooFi · self-custodial · you sign in your own wallet</div>
              </div>
              <button onClick={() => setWooFiOpen(false)} style={{ background: "none", border: "none", color: MUT, fontSize: 16, cursor: "pointer", lineHeight: 1 }}>✕</button>
            </div>
            <Suspense fallback={<div style={{ fontFamily: MONO, fontSize: 11, color: FAINT, textAlign: "center", padding: "40px 0" }}>loading swap…</div>}>
              <WooFiWidget />
            </Suspense>
          </div>
        </div>
      )}

      {/* ── swap confirm modal (in-app EVM/Fabric buy) — nothing signs until "Confirm swap" ── */}
      {modalOpen && plan && pair && (
        <div role="presentation" onClick={(e) => { if (e.target === e.currentTarget) closeSwap(); }} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.72)", display: "flex", padding: 16, overflowY: "auto" }}>
          <div role="dialog" aria-modal="true" aria-label="Confirm swap" style={{ margin: "auto", width: "100%", maxWidth: 384, background: RAISED, border: `1px solid ${BORD}`, borderRadius: 12, padding: 18 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <span style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, color: BRIGHT }}>Confirm swap</span>
              <button onClick={closeSwap} disabled={swapBusy} style={{ background: "none", border: "none", color: swapBusy ? FAINT : MUT, fontSize: 16, cursor: swapBusy ? "default" : "pointer", lineHeight: 1 }}>✕</button>
            </div>

            {(() => {
              // Dir-aware display. BUY = USDC → token; SELL = token → USDC, OR token → token. The plan's
              // guards are identical in every case; only the labels flip. The received side is USD-priced
              // only when the OUT is USDC (a plain sell) — a token→token receive shows the token amount +
              // its symbol instead. `plan.inSym`/`plan.outSym` carry the two symbols so nothing is hardcoded.
              const isSell = plan.dir === "sell";
              const usdStr = (plan.usd ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
              const payAmt = isSell ? (fmtTokenAmount(plan.amountIn, plan.decimalsIn) ?? "—") : `$${usdStr}`;
              const recvUsd = isSell && plan.outSym === "USDC"; // render the received side as ~$amount only for a plain sell
              const recvFmt = fmtTokenAmount(plan.outAmount, plan.decimalsOut);
              const recvVal = recvFmt ? (recvUsd ? `~$${recvFmt}` : `${recvFmt} ${plan.outSym}`) : "—";
              const minFmt = fmtTokenAmount(plan.minOut, plan.decimalsOut);
              const minVal = minFmt ? (recvUsd ? `~$${minFmt}` : `${minFmt} ${plan.outSym}`) : "—";
              const approveStr = isSell ? `${payAmt} ${plan.inSym}` : `$${usdStr} of USDC`;
              return !swapDone ? (
              <>
                <ModalRow label={isSell ? "You sell" : "You pay"} value={isSell ? `${payAmt} ${plan.inSym}` : payAmt} sub={isSell ? `on ${pair.chainId}` : `${usdStr} USDC · ${pair.chainId}`} />
                {plan.feeBps > 0 && <ModalRow label="Nexus fee" value={`${plan.feeBps} bps`} sub="included in the swap — not added on top" />}
                <ModalRow label="Receive (est.)" value={recvVal} />
                <ModalRow label="Minimum received" value={minVal} sub={slippagePct(plan.outAmount, plan.minOut) != null ? `reverts below this · ≤${slippagePct(plan.outAmount, plan.minOut)!.toFixed(2)}% slippage` : "on-chain slippage floor applies"} accent />
                <ModalRow label="Route" value={plan.router} />
                {plan.priceImpactPct != null && <ModalRow label="Price impact" value={`~${plan.priceImpactPct.toFixed(plan.priceImpactPct >= 1 ? 1 : 2)}%`} danger={plan.priceImpactPct >= 3} />}

                <div style={{ fontFamily: UI, fontSize: 10, lineHeight: 1.5, color: FAINT, margin: "12px 0 14px" }}>
                  You approve <b style={{ color: MUT }}>exactly {approveStr}</b> (never more), then sign the swap — both in your own wallet. Non-custodial: Nexus never holds your funds or keys.
                </div>

                {swapBusy && <div style={{ fontFamily: MONO, fontSize: 11, color: FOG, marginBottom: 10, textAlign: "center" }}>{swapStep || "working…"}</div>}
                <SwapNotice compact msg={swapErr} href={venueHref} label={venueLabel} />

                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" onClick={closeSwap} disabled={swapBusy} className="nx-pill-dark" style={{ flex: 1, fontFamily: UI, fontSize: 13, fontWeight: 600, color: FOG, minHeight: 44, padding: "0 12px", cursor: swapBusy ? "default" : "pointer" }}>Cancel</button>
                  <button type="button" onClick={confirmSwap} disabled={swapBusy} className="nx-pill-silver" style={{ flex: 2, fontFamily: UI, fontSize: 13, fontWeight: 600, color: BRIGHT, minHeight: 44, padding: "0 12px", cursor: swapBusy ? "wait" : "pointer", opacity: swapBusy ? 0.7 : 1 }}>{swapBusy ? "Confirming…" : "Confirm swap"}</button>
                </div>
              </>
              ) : (
              <div style={{ textAlign: "center", padding: "8px 0 4px" }}>
                <div style={{ fontSize: 28, marginBottom: 8, color: BRIGHT }}>✓</div>
                <div style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, color: BRIGHT, marginBottom: 6 }}>Swap sent</div>
                <div style={{ fontFamily: UI, fontSize: 11, color: MUT, marginBottom: 14 }}>Your {isSell ? plan.outSym : pair.baseSymbol} lands once it confirms on-chain.</div>

                {/* share-on-swap card — the fact + a link to the token's Spot page. Verdict-only. */}
                <div style={{ background: BG, border: `1px solid ${BORD}`, borderRadius: 8, padding: "10px 12px", marginBottom: 14, textAlign: "left" }}>
                  <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: FAINT, marginBottom: 3 }}>{pair.baseSymbol} · {isSell ? "SOLD" : "BOUGHT"} ON NEXUS</div>
                  <div style={{ fontFamily: MONO, fontSize: 14, fontWeight: 700, color: BRIGHT, marginBottom: 9 }}>{isSell ? `${payAmt} ${plan.inSym} → ${recvVal}` : `${recvFmt ?? "—"} ${pair.baseSymbol}`}</div>
                  <button type="button" onClick={copyShare} className="nx-pill-dark" style={{ width: "100%", fontFamily: UI, fontSize: 13, fontWeight: 600, color: BRIGHT, minHeight: 44, borderColor: shareCopied ? "rgba(255,255,255,0.4)" : undefined }}>
                    {shareCopied ? "✓ Link copied" : `Copy ${pair.baseSymbol} link ↗`}
                  </button>
                </div>

                {explorerTx(plan.chainId, swapDone.hash) && (
                  <a href={explorerTx(plan.chainId, swapDone.hash)!} target="_blank" rel="noopener noreferrer" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: BRIGHT, textDecoration: "none", display: "inline-block", marginBottom: 14 }}>view transaction ↗</a>
                )}
                <button type="button" onClick={closeSwap} className="nx-pill-silver nx-spot-cta">Done</button>
              </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── Solana in-app BUY confirm modal (Jupiter · wSOL→token) — nothing signs until "Confirm swap".
          The plan is re-fetched + re-guarded + simulated on fresh bytes at confirm time. ── */}
      {solModalOpen && solPlan && pair && (
        <div role="presentation" onClick={(e) => { if (e.target === e.currentTarget) closeSolModal(); }} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.72)", display: "flex", padding: 16, overflowY: "auto" }}>
          <div role="dialog" aria-modal="true" aria-label="Confirm Solana swap" style={{ margin: "auto", width: "100%", maxWidth: 384, background: RAISED, border: `1px solid ${BORD}`, borderRadius: 12, padding: 18 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <span style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, color: BRIGHT }}>Confirm {solPlanDir === "sell" ? "sell" : "swap"} · Solana</span>
              <button onClick={closeSolModal} disabled={solBusy} style={{ background: "none", border: "none", color: solBusy ? FAINT : MUT, fontSize: 16, cursor: solBusy ? "default" : "pointer", lineHeight: 1 }}>✕</button>
            </div>
            {(() => {
              const recvFmt = fmtSolTokenAmount(solPlan.outAmount, solPlan.outDecimals);
              const minFmt = fmtSolTokenAmount(solPlan.minOut, solPlan.outDecimals);
              const slip = solSlippagePct(solPlan.outAmount, solPlan.minOut);
              const isSolSell = solPlanDir === "sell";
              return !solDone ? (
                <>
                  <ModalRow label={isSolSell ? "You sell" : "You pay"} value={`${solPlan.inDisplay.toLocaleString("en-US", { maximumFractionDigits: isSolSell ? (solPlan.inDisplay >= 1 ? 4 : 8) : solPlanIsUsdc ? 2 : 6 })} ${solPlan.inSym}`} sub={isSolSell ? "on Solana (fees paid in SOL)" : solPlanIsUsdc ? "USDC · Solana (fees paid in SOL)" : "native SOL · Solana"} />
                  {isSolSell ? (
                    <ModalRow label="Wallet balance" value={held ? `${held.amountLabel} ${solPlan.inSym}` : "—"} sub={solBalance == null ? "couldn't read your SOL for fees" : solSellFeeOk ? `to USDC · ~${SOL_FEE_RESERVE} SOL covers fees` : `need ~${SOL_FEE_RESERVE} SOL for network fees`} danger={!solSellFeeOk} />
                  ) : (
                    <ModalRow label="Wallet balance" value={solPlanBal != null ? `${solPlanBal.toLocaleString("en-US", { maximumFractionDigits: solPlanIsUsdc ? 2 : 4 })} ${solPlan.inSym}` : "unavailable"} sub={solPlanBal == null ? "couldn't read your balance" : solPlanIsUsdc ? (solPlanFeeOk ? `need ${solPlan.inDisplay.toLocaleString("en-US", { maximumFractionDigits: 2 })} + ~${SOL_FEE_RESERVE} SOL fees` : `need ~${SOL_FEE_RESERVE} SOL for fees`) : `need ~${(solPlan.inDisplay + SOL_FEE_BUFFER).toLocaleString("en-US", { maximumFractionDigits: 4 })} incl. fees`} danger={!solPlanAffordable} />
                  )}
                  <ModalRow label="Receive (est.)" value={recvFmt ? `${recvFmt} ${solPlan.outSym}` : "—"} />
                  <ModalRow label="Minimum received" value={minFmt ? `${minFmt} ${solPlan.outSym}` : "on-chain floor applies"} sub={slip != null ? `reverts below this · ≤${slip.toFixed(2)}% slippage` : "slippage floor enforced on-chain"} accent />
                  <ModalRow label="Route" value={solPlan.router} />
                  {solPlan.feeBps > 0 && <ModalRow label="Nexus fee" value={`${(solPlan.feeBps / 100).toFixed(2)}%`} sub="included in the amounts above" />}
                  {solPlan.priceImpactPct != null && <ModalRow label="Price impact" value={`~${solPlan.priceImpactPct.toFixed(solPlan.priceImpactPct >= 1 ? 1 : 2)}%`} danger={solPlan.priceImpactPct >= 3} />}
                  <div style={{ fontFamily: UI, fontSize: 10, lineHeight: 1.5, color: FAINT, margin: "12px 0 14px" }}>
                    You sign in your own Solana wallet. The route is <b style={{ color: MUT }}>simulated</b> and its programs allow-listed before signing; the minimum-received floor is enforced on-chain. Non-custodial.
                  </div>
                  {solBusy && <div style={{ fontFamily: MONO, fontSize: 11, color: FOG, marginBottom: 10, textAlign: "center" }}>{solStep || "working…"}</div>}
                  <SwapNotice compact msg={solErr} href={venueHref} label={venueLabel} />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button type="button" onClick={closeSolModal} disabled={solBusy} className="nx-pill-dark" style={{ flex: 1, fontFamily: UI, fontSize: 13, fontWeight: 600, color: FOG, minHeight: 44, padding: "0 12px", cursor: solBusy ? "default" : "pointer" }}>Cancel</button>
                    <button type="button" onClick={isSolSell ? confirmSolSell : confirmSolBuy} disabled={solBusy || !solModalAffordable} className="nx-pill-silver nx-spot-cta" style={{ flex: 2, width: "auto", cursor: solBusy ? "wait" : solModalAffordable ? "pointer" : "not-allowed" }}>{solBusy ? "Confirming…" : !solBalanceKnown ? "SOL balance unavailable" : !solModalAffordable ? "Need SOL for fees" : isSolSell ? "Confirm sell" : "Confirm swap"}</button>
                  </div>
                </>
              ) : (
                <div style={{ textAlign: "center", padding: "8px 0 4px" }}>
                  {(() => {
                    // Only an on-chain confirmation reads as success (app/lib/solSwapGuards.mjs swapOutcome).
                    const o = swapOutcome(solDone.confirmed);
                    return (
                      <>
                        {o.ok && <div style={{ fontSize: 28, marginBottom: 8, color: BRIGHT }}>✓</div>}
                        <div style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, color: BRIGHT, marginBottom: 6 }}>{o.title}</div>
                        <div style={{ fontFamily: UI, fontSize: 11, color: MUT, marginBottom: 14 }}>{o.ok ? `Your ${solPlan.outSym} is in your wallet.` : o.note}</div>
                      </>
                    );
                  })()}
                  <a href={solscanTx(solDone.sig)} target="_blank" rel="noopener noreferrer" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: BRIGHT, textDecoration: "none", display: "inline-block", marginBottom: 14, wordBreak: "break-all" }}>view on Solscan ↗</a>
                  <button type="button" onClick={closeSolModal} className="nx-pill-silver nx-spot-cta">Done</button>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </>
  );
}
