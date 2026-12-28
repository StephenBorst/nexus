// ── THE FULL FUNDING READ of one coin ─────────────────────────────────────────
// The Board side of a coin's sheet in Every market (CrowdSheet.tsx): price and funding on one time axis, what price did the last
// times funding ran this hot, the crowd / tracked wallets / callers side by side, and the fade as a draft for the Thesis
// Engine. Paying funding means one side is crowded; betting on the other side (the fade) is a mechanical rule, not measured yet.
import { ArrowLeft as LxArrowLeft, ArrowRight as LxArrowRight, ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { useAccount } from "@orderly.network/hooks";
import { L as C, MONO, UI, SIGNAL, sideColor } from "@/config/theme";
import { SideWords } from "@/components/SideWords";
import { AGENT_API } from "./agentTypes";
import { FADE_FUNDING_FLOOR_PCT_YR } from "./briefing";
import { useIsMobile } from "./useIsMobile";
import { Collapsible } from "./Collapsible";
import { Simulate } from "./Simulate";
import { ProjectionBand } from "@/components/ProjectionBand";
import { coinLabel, perpSymbolOf } from "@/lib/ticker.mjs";
import { useFeed } from "@/hooks/useLabFeed";
import { FEES_URL, FEES_COPY, feesOk } from "@/lib/feedSources.mjs";
import { xShareHref } from "@/lib/xShare.mjs";

type EdgeQuality = { tier: "PROVEN" | "TRAP" | "MIXED" | "UNPROVEN"; revertedPct: number | null; samples: number };
// The SYNTHESIS input — where the graded top Orderly traders (the sharp capital) actually
// sit on this market, + the long/short split. Funding = the crowd (fade it); smartMoney =
// the real money (ride with it). When they disagree, that tension is the read.
type SmartMoney = { side: "LONG" | "SHORT"; count: number; long: number | null; short: number | null };
type Market = {
  symbol: string; coin: string; markPrice: number;
  funding8hPct: number; fundingAnnualPct: number; oiUsd: number;
  change24hPct: number | null; direction: "LONG" | "SHORT" | "NONE";
  edge: number; status: "MISPRICED" | "PRICED_FAIR";
  reversion?: { revertedPct: number; avgReversionPct: number; samples: number; horizonDays: number } | null;
  edgeQuality?: EdgeQuality; // flagged markets: has fading this HISTORICALLY paid?
  smartMoney?: SmartMoney | null; // sharp-capital consensus (merged server-side into the board)
  // ── THE ONE PIERCE + VERDICT (Grok #1) — stamped by /intel/mispriced from the SAME oi:hist
  // funding test THE BOARD's /signals uses, so the card can't read FADE on the Board and
  // "within range · WATCHING" here. The card AND the detail ticket read this one flag.
  stretched?: boolean | null;
  verdict?: "FADE" | "WATCH" | "NONE";
};

// ── Funding: the PERIOD rate beside the annualized one ─────────────────────────
// %/yr is per-8h × 1095 — arithmetically real, but on a thin FX perp a −0.19%/8h print
// annualizes to −206%/yr and reads like a bug. Show both so the reader sees the source.
// Never clamp: the number is the number.
const signed = (n: number, body: string) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${body}`;
function fmt8h(pct8h: number): string {
  const a = Math.abs(pct8h);
  const body = a === 0 ? "0" : a >= 0.1 ? a.toFixed(2) : Number(a.toPrecision(2)).toString();
  return `${signed(pct8h, body)}%/8h`;
}
function fmtYr(pctYr: number): string { return `${signed(pctYr, String(Math.abs(pctYr)))}%/yr`; }
// Low-confidence liquidity band. The server floor is $50k OI (below it a market never
// reaches the board); between $50k and this, a wide funding print is real but THIN —
// a few positions can set it. Flagged, not hidden.
const THIN_OI_USD = 250_000;
const isThinOi = (m: { oiUsd: number }) => Number.isFinite(m.oiUsd) && m.oiUsd < THIN_OI_USD;
const THIN_TITLE = `Under $${THIN_OI_USD / 1000}k open interest. A handful of positions can set this funding rate. Low confidence.`;
type BoardResp = { markets?: Market[] };
type Lean = { side: "LONG" | "SHORT" | "SPLIT"; lean: number; longCount: number; shortCount: number; participants: number };
type ConsensusResp = { consensus?: Record<string, Lean> };
type Reversion = { samples: number; horizonDays: number; avgReversionPct: number; medianReversionPct: number; revertedPct: number; crowd: "long" | "short" };
type PosResp = { coin: string; points: { t: number; f: number }[]; reversion: Reversion | null };

const fmtPrice = (n: number) => n >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : n >= 1 ? n.toFixed(2) : n.toPrecision(4);

// Desktop chart caps (borst 2026-12-11, standing rule): on a desktop detail view no single chart may push the rest of the
// read below the fold. The price chart tops out at 190px, the funding chart at 120px, the projection is drawn at 160px.
const PRICE_CHART_MAX_H = 190;
const FUND_CHART_MAX_H = 120;
const PROJECTION_H = 160;

const stanceLabel = (dir: string) => dir === "SHORT" ? "Crowd over-long" : dir === "LONG" ? "Crowd over-short" : "Balanced";

// Plain-English translation — the readability layer. A first-timer reads this; a pro
// reads the numbers above it. Both are true, neither is dumbed down. verdict === "WATCH"
// tells the truth Grok flagged: funding can be HIGH in absolute terms yet not STRETCHED
// vs its own range — that's a watch, not a fade.
const plainRead = (m: Market, weakEdge?: boolean, tooSmall?: boolean, stretched?: boolean | null) => {
  const pct = Math.abs(m.fundingAnnualPct);
  const crowd = m.direction === "SHORT" ? "long" : "short";
  // The pierce is NECESSARY (Grok / the ZEC rule): NOT pierced its own band → no fade, no matter
  // the magnitude or edge. The badge stays WATCHING and we NEVER also call it "stretched" — the
  // "within range" vs "stretched" contradiction on one scroll was the ORDER bug.
  if (stretched !== true && m.direction !== "NONE")
    return `Funding on ${coinLabel(m.coin)} is ${pct >= 10 ? "elevated" : "modest"} (${m.fundingAnnualPct >= 0 ? "+" : ""}${m.fundingAnnualPct}%/yr) but sitting within its own typical range. The crowd isn't stretched right now, so there's no clean fade yet. Watch for it to pierce out of the band.`;
  // Pierced, but the annualized cost is trivial — the crowd is barely paying to hold.
  if (tooSmall && m.direction !== "NONE")
    return `Funding on ${coinLabel(m.coin)} is only ${m.fundingAnnualPct >= 0 ? "+" : ""}${m.fundingAnnualPct}%/yr. Even poking out of its recent range, the crowd is barely paying to hold ${crowd}, so there's no meaningful fade to take. Watch for a bigger stretch.`;
  // Pierced + large, but the reversion clock says fading it has bled.
  if (weakEdge && m.direction !== "NONE")
    return `Funding on ${coinLabel(m.coin)} is stretched (the crowd is one-sided ${crowd}), but the last times it ran this hot the fade mostly DIDN'T pay. Historically it has underperformed here. Treat it as a watch; draft only on your own read, not the fade.`;
  // Pierced + large + not weak → the clean fade. The PLAY word, not "lean" (banned).
  if (m.direction === "SHORT") return `Traders are paying ${pct}%/yr to stay long ${coinLabel(m.coin)}. The crowd is stretched one-sided; that crowding usually unwinds, so the play is FADE SHORT.`;
  if (m.direction === "LONG") return `Shorts are paying ${pct}%/yr to stay short ${coinLabel(m.coin)}. The crowd is stretched one-sided the other way, so the play is FADE LONG.`;
  return `${coinLabel(m.coin)} funding is close to balanced. No clear crowd to fade right now.`;
};

// ── THE HONEST EDGE TEST (Grok) — funding is a FADE only when it's stretched vs its OWN
// recent range (pierces p25–p75), not merely high in absolute terms. Needs enough history
// to judge; null = can't confirm a stretch → the ticket treats it as WATCH, never FADE.
function fundingStretched(points?: { f: number }[]): boolean | null {
  const fs = (points || []).map((p) => p.f).filter((f) => Number.isFinite(f));
  if (fs.length < 8) return null;
  const srt = [...fs].sort((a, b) => a - b);
  const q = (p: number) => srt[Math.min(srt.length - 1, Math.max(0, Math.round(p * (srt.length - 1))))];
  const lf = fs[fs.length - 1];
  return lf > q(0.75) || lf < q(0.25);
}

// ── ONE VERDICT (Grok #1) — the SINGLE gate behind the badge AND the Draft button
// ticket, so a card can never read a different verdict than the ticket it opens ("do not
// split the flag"). `stretched` is the server pierce (m.stretched — from the SAME oi:hist
// test THE BOARD's /signals uses). A clean FADE needs the crowd STRETCHED (pierced its own
// funding range) AND an economically large band AND a base rate that isn't a known TRAP; a
// stretch over a weak/absent clock is a WATCH you may still draft on your own read.
function ticketVerdict(m: Market, stretched: boolean | null) {
  const q = m.edgeQuality;
  const weakEdge = !!q && (q.tier === "TRAP" || (q.revertedPct != null && q.revertedPct < 40));
  const bigEnough = Math.abs(m.fundingAnnualPct) >= FADE_FUNDING_FLOOR_PCT_YR;
  const tooSmall = stretched === true && !bigEnough;         // pierced its range, but trivially small
  const isFade = m.direction !== "NONE" && stretched === true && bigEnough && !weakEdge;
  const draftAnyway = m.direction !== "NONE" && stretched === true && bigEnough && weakEdge;
  const verdict: "FADE" | "WATCH" | "NONE" = m.direction === "NONE" ? "NONE" : isFade ? "FADE" : "WATCH";
  return { verdict, isFade, draftAnyway, weakEdge, bigEnough, tooSmall };
}

// SIDES (docs/brand.md rule 5, borst 2026-12-28): the colour follows the side the words NAME. Long is green, short is red,
// never flipped between the crowd and the fade. So "Crowd over-long" (green) sits on the same card as "FADE SHORT" (red):
// they name opposite sides, and that is right. Don't "fix" it. Who pays the fee ("paying to be long") stays neutral.
const dirChip = (dir: string): React.CSSProperties => ({
  fontFamily: MONO, fontSize: 9, fontWeight: 700, letterSpacing: "0.06em",
  padding: "2px 6px", borderRadius: 999, whiteSpace: "nowrap",
  color: sideColor(dir, C.text.faint),
  background: C.surface, border: `1px solid ${C.border}`,
});

// The positioning read: a bar whose fill leans toward the crowded side (from a
// balanced center), with both fade poles labeled. Static in tier 1; tier 2 threads a
// funding-history line through it. crowd long → fill right (fade short) & vice-versa.
function PositionBar({ m, maxEdge, big }: { m: Market; maxEdge: number; big?: boolean }) {
  const pct = Math.min(46, (m.edge / Math.max(1, maxEdge)) * 46);
  const crowdLong = m.direction === "SHORT";  // paying to be long → fade short
  const crowdShort = m.direction === "LONG";
  return (
    <div>
      <div style={{ position: "relative", height: big ? 8 : 6, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, overflow: "hidden" }}>
        <div style={{ position: "absolute", left: "50%", top: -1, bottom: -1, width: 1, background: C.borderStrong }} />
        {m.direction !== "NONE" && (
          <div style={{ position: "absolute", top: 0, bottom: 0, background: C.accent, opacity: 0.9,
            ...(crowdLong ? { left: "50%", width: `${pct}%` } : { right: "50%", width: `${pct}%` }) }} />
        )}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", marginTop: big ? 8 : 6, fontFamily: MONO, fontSize: big ? 10 : 8.5, letterSpacing: "0.05em" }}>
        <span style={{ color: crowdShort ? sideColor("LONG") : C.text.faint }}>◄ FADE LONG</span>
        <span style={{ color: crowdLong ? sideColor("SHORT") : C.text.faint }}>FADE SHORT ►</span>
      </div>
    </div>
  );
}

// ── THE SYNTH CHART — one premium, time-aligned frame ─────────────────────────
// PRICE (top) over FUNDING (bottom), sharing an x-axis + real date ticks, with
// Quotient-style right-edge value boxes and the SMART-MONEY marker riding the live
// price. The funding band is ADAPTIVE — the window's own typical range (p25–p75) — so
// the current reading visibly PIERCES OUT of "typical" and the panel is never the dead
// gray space it used to be. Renders on EVERY market: price is the always-available spine
// (Orderly candles), funding layers in from recorded OR public history. Uniform scaling
// (no preserveAspectRatio distortion) keeps labels crisp; fail-soft to the two-pole gauge
// only if there is truly no price AND no funding.
function SynthChart({ points, price, direction, smartMoney, markPrice, fundingAnnualPct, maxEdge, m, split }: {
  points: { t: number; f: number }[]; price: { t: number; c: number }[]; direction: string;
  smartMoney?: SmartMoney | null; markPrice: number; fundingAnnualPct: number; maxEdge: number; m: Market;
  split?: boolean; // desktop detail: price and funding as two separate, height-capped charts
}) {
  const pc = (price || []).filter((p) => Number.isFinite(p.c) && p.c > 0);
  const fpts = (points || []).filter((p) => Number.isFinite(p.f) && Number.isFinite(p.t));
  const hasPrice = pc.length >= 2, hasFunding = fpts.length >= 2;
  if (!hasPrice && !hasFunding) return <PositionBar m={m} maxEdge={maxEdge} big />;

  const VB_W = 440, padL = 3, gutterR = 66, plotW = VB_W - padL - gutterR;
  const priceTop = 13, priceH = 116, priceBot = priceTop + priceH;
  const dateY = priceBot + 15;
  const fundTop = priceBot + 32, fundH = 62, fundBot = fundTop + fundH, fundMid = fundTop + fundH / 2;
  const VB_H = hasFunding ? fundBot + 6 : priceBot + 20;

  // shared time domain across both series (true time alignment, not index)
  const times: number[] = [];
  if (hasPrice) times.push(pc[0].t, pc[pc.length - 1].t);
  if (hasFunding) times.push(fpts[0].t, fpts[fpts.length - 1].t);
  const t0 = Math.min(...times), t1 = Math.max(...times), tspan = (t1 - t0) || 1;
  const X = (t: number) => padL + ((t - t0) / tspan) * plotW;

  const gx = VB_W - gutterR + 5, boxW = gutterR - 8;

  // PRICE geometry
  let priceLine = "", priceArea = "", priceUp = false, changePct: number | null = null, lastPx = markPrice, lastPy = 0, lastPxX = plotW;
  if (hasPrice) {
    const cs = pc.map((p) => p.c);
    const lo = Math.min(...cs), hi = Math.max(...cs), sp = (hi - lo) || 1;
    const py = (c: number) => priceBot - 8 - ((c - lo) / sp) * (priceH - 16);
    const pts = pc.map((p) => [X(p.t), py(p.c)] as const);
    priceLine = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    priceArea = `${priceLine} L${pts[pts.length - 1][0].toFixed(1)},${priceBot} L${pts[0][0].toFixed(1)},${priceBot} Z`;
    changePct = Math.round(((cs[cs.length - 1] - cs[0]) / cs[0]) * 1000) / 10;
    priceUp = changePct >= 0;
    lastPx = pc[pc.length - 1].c; lastPy = py(lastPx); lastPxX = pts[pts.length - 1][0];
  }

  // FUNDING geometry — adaptive band = the window's own p25–p75
  let fundLine = "", bandTop = fundMid, bandH = 0, zeroY = fundMid, lastFx = plotW, lastFy = fundMid, pierced = false;
  if (hasFunding) {
    const fs = fpts.map((p) => p.f);
    const srt = [...fs].sort((a, b) => a - b);
    const q = (p: number) => srt[Math.min(srt.length - 1, Math.max(0, Math.round(p * (srt.length - 1))))];
    const p25 = q(0.25), p75 = q(0.75);
    const refF = Math.max(Math.abs(Math.min(...fs)), Math.abs(Math.max(...fs)), 1e-9) * 1.08;
    const fy = (f: number) => fundMid - Math.max(-1, Math.min(1, f / refF)) * (fundH / 2 - 8);
    const xy = fpts.map((p) => [X(p.t), fy(p.f)] as const);
    fundLine = xy.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    const b0 = fy(p75), b1 = fy(p25);
    bandTop = Math.min(b0, b1); bandH = Math.abs(b1 - b0) || 1; zeroY = fy(0);
    lastFx = xy[xy.length - 1][0]; lastFy = xy[xy.length - 1][1];
    const lf = fs[fs.length - 1]; pierced = lf > p75 || lf < p25;
  }

  // date ticks (~4, evenly spaced across the shared window)
  const NT = 4;
  const ticks = Array.from({ length: NT }, (_, i) => {
    const tt = t0 + (tspan * i) / (NT - 1);
    const anchor: "start" | "middle" | "end" = i === 0 ? "start" : i === NT - 1 ? "end" : "middle";
    return { x: X(tt), label: new Date(tt).toLocaleDateString(undefined, { month: "short", day: "numeric" }), anchor };
  });

  const smSide = smartMoney?.side;
  const MF = "ui-monospace,monospace";
  // The caption + fade-accent must follow the SAME pierce the badge uses (Grok): m.stretched
  // (the server oi:hist pierce), not the chart's own read of the plotted window — else the panel
  // prints "within its typical range · no crowd extreme" under a FADE LONG badge. Fall back to
  // the chart's pierce only when the server didn't stamp one. Trivial band (< floor) is not stretched.
  const badgePierced = m.stretched != null ? m.stretched === true : pierced;
  const stretchedEnough = badgePierced && Math.abs(fundingAnnualPct) >= FADE_FUNDING_FLOOR_PCT_YR;
  const priceBody = (<>{/* ── PRICE PANEL ── */}
        {hasPrice && <>
          <text x={padL} y={priceTop - 3} fill={C.text.faint} fontFamily={MF} fontSize="7.5" letterSpacing="1.4">PRICE</text>
          {changePct != null && <text x={padL + 34} y={priceTop - 3} fill={priceUp ? C.pos : C.neg} fontFamily={MF} fontSize="7.5">{priceUp ? "+" : ""}{changePct}%</text>}
          <path d={priceArea} fill={priceUp ? C.pos : C.neg} opacity="0.07" />
          <polyline points={priceLine} fill="none" stroke={priceUp ? C.pos : C.neg} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" opacity="0.92" />
          {/* current price value box (Quotient-style right rail) */}
          <line x1={lastPxX} y1={lastPy} x2={VB_W - gutterR} y2={lastPy} stroke={C.borderStrong} strokeWidth="0.5" strokeDasharray="2 2" />
          <rect x={VB_W - gutterR} y={lastPy - 8} width={boxW} height={16} rx="2" fill={C.surface} stroke={C.borderStrong} />
          <text x={gx} y={lastPy + 3.4} fill={C.text.bright} fontFamily={MF} fontSize="9" fontWeight="700">${fmtPrice(lastPx)}</text>
          {/* SMART-MONEY marker on the live price: the ring stays bone, the arrow wears its side */}
          {smSide && <>
            <circle cx={lastPxX} cy={lastPy} r="5.6" fill="none" stroke={C.accent} strokeWidth="1.4" />
            <circle cx={lastPxX} cy={lastPy} r="2.1" fill={C.accent} />
            <text x={Math.max(padL + 2, lastPxX - 9)} y={lastPy - 9} textAnchor="end" fill={C.accent} fontFamily={MF} fontSize="7.5" fontWeight="700">SMART $ <tspan fill={sideColor(smSide)}>{smSide === "LONG" ? "▲" : "▼"}</tspan></text>
          </>}
        </>}

        </>);
  const axisBody = (<>{/* ── DATE AXIS (shared) ── */}
        <line x1={padL} y1={dateY - 9} x2={plotW} y2={dateY - 9} stroke={C.border} strokeWidth="0.75" />
        {ticks.map((tk, i) => (
          <text key={i} x={Math.max(padL, Math.min(plotW, tk.x))} y={dateY} textAnchor={tk.anchor} fill={C.text.faint} fontFamily={MF} fontSize="7.5">{tk.label}</text>
        ))}

        </>);
  const fundBody = (<>{/* ── FUNDING PANEL ── */}
        {hasFunding && <>
          <text x={padL} y={fundTop - 4} fill={C.text.faint} fontFamily={MF} fontSize="7.5" letterSpacing="1.4">FUNDING</text>
          <text x={padL + 48} y={fundTop - 4} fill={direction === "SHORT" ? C.text.muted : C.text.faint} fontFamily={MF} fontSize="7">{direction === "SHORT" ? <><tspan fill={sideColor("SHORT")}>▲ fade short</tspan> · <tspan fill={sideColor("LONG")}>crowd long</tspan></> : "▲ fade short · crowd long"}</text>
          {/* adaptive TYPICAL band (p25–p75) — the current reading pierces out of it */}
          <rect x={padL} y={bandTop} width={plotW} height={bandH} fill={C.text.bright} opacity="0.05" />
          <text x={plotW - 2} y={bandTop - 2} textAnchor="end" fill={C.text.faint} fontFamily={MF} fontSize="6.5" letterSpacing="0.5">TYPICAL</text>
          <line x1={padL} y1={zeroY} x2={plotW} y2={zeroY} stroke={C.borderStrong} strokeWidth="0.75" strokeDasharray="3 4" />
          <text x={padL + 2} y={zeroY - 3} fill={C.text.faint} fontFamily={MF} fontSize="6.5" letterSpacing="0.5">BALANCED</text>
          <polyline points={fundLine} fill="none" stroke={C.text.bright} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={lastFx} cy={lastFy} r="5.6" fill={C.accent} opacity="0.14" />
          <circle cx={lastFx} cy={lastFy} r="2.6" fill={C.accent} />
          {/* current funding value box — highlighted when pierced (stretched) */}
          <line x1={lastFx} y1={lastFy} x2={VB_W - gutterR} y2={lastFy} stroke={stretchedEnough ? C.accent : C.borderStrong} strokeWidth="0.5" strokeDasharray="2 2" />
          <rect x={VB_W - gutterR} y={lastFy - 8} width={boxW} height={16} rx="2" fill={C.surface} stroke={stretchedEnough ? C.accent : C.borderStrong} />
          <text x={gx} y={lastFy + 3.4} fill={stretchedEnough ? C.accent : C.text.bright} fontFamily={MF} fontSize="8.5" fontWeight="700">{fundingAnnualPct >= 0 ? "+" : ""}{fundingAnnualPct}%</text>
          <text x={padL + 48} y={fundBot - 1} fill={direction === "LONG" ? C.text.muted : C.text.faint} fontFamily={MF} fontSize="7">{direction === "LONG" ? <><tspan fill={sideColor("LONG")}>▼ fade long</tspan> · <tspan fill={sideColor("SHORT")}>crowd short</tspan></> : "▼ fade long · crowd short"}</text>
        </>}
      </>);
  const caption = (<>{/* the read the chart is making, one line */}
      <div style={{ fontFamily: MONO, fontSize: 8.5, color: C.text.muted, marginTop: 8, lineHeight: 1.5 }}>
        {hasFunding
          ? (stretchedEnough
              ? "Funding has pierced its typical range. The crowd is stretched. Watch whether price gives it back."
              : badgePierced
              ? `Funding poked out of its range, but at ${fundingAnnualPct >= 0 ? "+" : ""}${fundingAnnualPct}%/yr the cost to hold is trivial. Not stretched enough to fade.`
              : "Funding is within its typical range. No crowd extreme to fade right now.")
          : "Price over the window. Funding history is still accumulating for this market."}
      </div></>);
  // Desktop detail (borst 2026-12-11): price and funding are two separate charts, each height-capped, so neither one
  // pushes the rest of the read below the fold. The single stacked chart below is the phone's, unchanged.
  if (split) {
    return (
      <div>
        {hasPrice && (
          <svg viewBox={`0 0 ${VB_W} ${priceBot + 20}`} style={{ display: "block", width: "100%", height: "auto", maxHeight: PRICE_CHART_MAX_H }} role="img" aria-label="Price over the window, with the smart-money marker on the live price.">{priceBody}{axisBody}</svg>
        )}
        {hasFunding && (
          <svg viewBox={`0 ${fundTop - 14} ${VB_W} ${fundH + 20}`} style={{ display: "block", width: "100%", height: "auto", maxHeight: FUND_CHART_MAX_H, marginTop: 4 }} role="img" aria-label="Funding over the same window, against its typical range.">{fundBody}</svg>
        )}
        {caption}
      </div>
    );
  }
  return (
    <div>
      <svg viewBox={`0 0 ${VB_W} ${VB_H}`} style={{ display: "block", width: "100%", height: "auto" }} role="img" aria-label="Price over funding, time-aligned, with the smart-money marker on the live price.">
        {priceBody}{axisBody}{fundBody}
      </svg>
      {caption}
    </div>
  );
}

// The fused verdict — funding (crowd) vs smart money (real capital), stated plainly and
// EXPLAINABLY (never a black-box score). Aligned = the sharp money is fading with you;
// divergence = it's riding with the crowd, so the fade isn't clean.
function synthVerdict(m: Market): { tone: "aligned" | "conflict"; text: string } | null {
  const sm = m.smartMoney;
  if (m.direction === "NONE" || !sm || !sm.side) return null;
  if (sm.side === m.direction)
    return { tone: "aligned", text: `The crowd is offside and the sharp money is already positioned ${sm.side.toLowerCase()}. The smart money is fading it with you.` };
  return { tone: "conflict", text: `The crowd is offside, but the sharp money is riding ${sm.side.toLowerCase()} WITH them. Not a clean fade. The real money is on the crowd's side here.` };
}

// The reversion proof stat (tier 2), phrased plainly — and HONESTLY when the fade
// historically failed (positive = price gave back / reverted; negative = it kept going).
function reversionSentence(coin: string, r: Reversion): string {
  const mag = Math.abs(r.avgReversionPct);
  const d = `${r.horizonDays} day${r.horizonDays === 1 ? "" : "s"}`;
  if (r.avgReversionPct > 0)
    return `The last ${r.samples} times ${coin} funding ran this hot, price gave back an average of ${mag}% over ${d}. It reverted ${r.revertedPct}% of the time.`;
  return `Careful: the last ${r.samples} times ${coin} funding ran this hot, price kept going the crowd's way by ${mag}% on average over ${d}. The fade only worked ${r.revertedPct}% of the time.`;
}

// Share the READ as a branded, verifiable card (verdict only — no fake R/stops). ONE helper so
// the phone head and the desktop footer can never put different words on the same read; the card
// it links to is server-rendered from the canonical verdict, so the artifact can't drift either.
function shareRead(m: Market, isFade: boolean, draftAnyway: boolean) {
  // The share IS the board row — the firm's /signals PLAY and nothing else: symbol · verdict ·
  // %/yr (· HIST n when a track record is flagged). No conviction/HIGH, no price outlook, no
  // DexScreener MC. verdict names the side exactly as the card badge does; a WATCH shares as WATCH.
  void draftAnyway; // kept for the call signature; the verdict below already encodes it
  const pct = `${m.fundingAnnualPct >= 0 ? "+" : ""}${m.fundingAnnualPct}%/yr`;
  const verdict = isFade ? `FADE ${m.direction}` : "WATCH";
  const hist = m.edgeQuality ? ` · HIST ${m.edgeQuality.samples}` : "";
  const text = `${coinLabel(m.coin)} · ${verdict} · ${pct}${hist}`;
  // Link opens Every market, by fee — read-only guest (?guest=1 suppresses the wall), with this coin's
  // sheet open (?play=). The recipient lands on the firm's verdict, not a
  // DexScreener token page or a static card.
  const url = `https://trade.nexustradinglabs.com/lab?lens=crowd&guest=1&play=${encodeURIComponent(m.coin)}`;
  window.open(
    xShareHref(text, url),
    "_blank", "noopener",
  );
}

// The sharp callers' second opinion (merit-weighted lean), phrased plainly.
function Callers({ m, lean }: { m: Market; lean?: Lean }) {
  if (!lean) return <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text.muted }}>— no one’s called it yet</span>;
  const diverges = lean.side !== "SPLIT" && m.direction !== "NONE" && lean.side !== m.direction;
  return (
    <>
      <span style={dirChip(lean.side)}>{lean.side === "SPLIT" ? "SPLIT" : `betting ${lean.side}`}</span>
      <span style={{ fontFamily: MONO, fontSize: 8.5, color: C.text.muted }}>{lean.participants}</span>
      {diverges
        ? <span title="The sharp callers disagree with the fade" style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 9, fontWeight: 700, color: SIGNAL.watch }}>⚡ they disagree</span>
        : lean.side !== "SPLIT" && <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 9, color: C.text.muted }}>✓ same side as the fade</span>}
    </>
  );
}

// One row of THE READ — a lens (crowd / smart $ / callers), its value, and whether it
// sides WITH the fade or AGAINST it. A side wears its colour; with / against stays bone / amber (emphasis and
// caution, not a side).
function LensRow({ label, value, tag, tagTone, first }: { label: string; value: React.ReactNode; tag?: string; tagTone?: string; first?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 8, padding: "7px 0", borderTop: first ? "none" : `1px solid ${C.border}`, fontFamily: MONO, fontSize: 11 }}>
      <span style={{ width: 58, flexShrink: 0, color: C.text.muted, fontSize: 8.5, letterSpacing: "0.1em", textTransform: "uppercase", paddingTop: 2 }}>{label}</span>
      <span style={{ color: C.text.bright, minWidth: 0, flex: 1, overflowWrap: "anywhere", lineHeight: 1.45 }}>{value}</span>
      {tag && <span style={{ marginLeft: "auto", flexShrink: 0, fontSize: 9, fontWeight: 700, letterSpacing: "0.04em", color: tagTone || C.text.muted }}>{tag}</span>}
    </div>
  );
}

// THE READ — the complete synthesis, three independent lenses answering one question:
// CROWD (funding, fade it) · SMART $ (sharp capital, ride it) · CALLERS (graded second
// opinion). Each shows which side it takes vs the fade; the verdict fuses crowd + smart
// money. Explainable end to end — the inputs stay visible, the verdict just reads them.
function SynthesisRead({ m, lean, active }: { m: Market; lean?: Lean; active: boolean }) {
  if (m.direction === "NONE") return null;
  const fadeDir = m.direction; // the fade side (opposite the crowd)
  const crowdSide = fadeDir === "SHORT" ? "long" : "short";
  const sm = m.smartMoney;
  const v = active ? synthVerdict(m) : null; // the fade verdict exists only when there IS a fade
  const withTag = "✓ WITH THE FADE", againstTag = "⚡ AGAINST";
  const callerSides = lean && lean.side !== "SPLIT";
  // n=1 caller is CONTEXT, not confirmation (Grok) — need ≥2 to tag it with/against the fade.
  const callerConfirms = !!lean && lean.side !== "SPLIT" && lean.participants >= 2;
  return (
    <div style={{ marginTop: 14, border: `1px solid ${C.border}`, borderRadius: 12, padding: "9px 13px 11px", background: C.surfaceAlt }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 1 }}>
        <span style={{ fontFamily: MONO, fontSize: 9, letterSpacing: "0.18em", textTransform: "uppercase", color: C.text.muted }}>The read · three lenses</span>
        {!active && <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 8.5, color: C.text.muted }}>current positioning · no fade yet</span>}
      </div>
      <LensRow first label="Crowd" value={<>{m.fundingAnnualPct >= 0 ? "+" : ""}{m.fundingAnnualPct}%/yr · paying to be {crowdSide}</>} tag={active ? `FADE ${fadeDir}` : "within range"} tagTone={active ? sideColor(fadeDir) : C.text.faint} />
      <LensRow label="Smart $"
        value={<SideWords text={sm?.side ? `${sm.count} sharp${sm.count === 1 ? "" : "s"} ${sm.side}${sm.long != null && sm.short != null ? ` · ${sm.long}L/${sm.short}S` : ""}` : "no read"} />}
        tag={active && sm?.side ? (sm.side === fadeDir ? withTag : againstTag) : undefined}
        tagTone={sm?.side ? (sm.side === fadeDir ? C.accent : SIGNAL.watch) : undefined} />
      <LensRow label="Callers"
        value={<SideWords text={callerSides ? `betting ${lean!.side} · ${lean!.participants}${lean!.participants < 2 ? " (thin)" : ""}` : lean ? `split · ${lean.participants}` : "no one's called it"} />}
        tag={active && callerConfirms ? (lean!.side === fadeDir ? withTag : againstTag) : undefined}
        tagTone={callerConfirms ? (lean!.side === fadeDir ? C.accent : SIGNAL.watch) : undefined} />
      {v && (
        <div style={{ marginTop: 9, paddingTop: 9, borderTop: `1px solid ${C.border}`, display: "flex", gap: 8, alignItems: "flex-start" }}>
          <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: 12, lineHeight: 1.2, color: v.tone === "aligned" ? C.accent : SIGNAL.watch }}>{v.tone === "aligned" ? "◆" : "⚠"}</span>
          <span style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: v.tone === "aligned" ? C.text.bright : C.text.fog }}><SideWords text={v.text} /></span>
        </div>
      )}
    </div>
  );
}

/** `embedded` = inside the coin's sheet: the one-column layout at any width, no frame and no back button of its own, the read open. */
export function FundingRead({ coin: openCoin, onBack, embedded = false }: { coin: string; onBack: () => void; embedded?: boolean }) {
  const phone = useIsMobile();
  const isMobile = phone || embedded;
  const { state: acct } = useAccount();
  const wallet = (acct as { address?: string })?.address?.toLowerCase() ?? null;
  // the sheet's own read of the fees (one request in the feed)
  const markets = useFeed<BoardResp>(FEES_URL, { everyMs: 90_000, copyKey: FEES_COPY, valid: feesOk }).data?.markets ?? null;
  const [lean, setLean] = useState<Record<string, Lean>>({});
  const [pos, setPos] = useState<PosResp | null>(null);
  const [price, setPrice] = useState<{ t: number; c: number }[] | null>(null);
  // The "? How to read" guide beside the detail card: closed by default so the charts get the full width;
  // the choice is kept on this device.
  const [legendOpen, setLegendOpen] = useState<boolean>(() => { try { return localStorage.getItem("nx_ticket_legend_v2") === "1"; } catch { return false; } });
  const toggleLegend = () => setLegendOpen((v) => { const n = !v; try { localStorage.setItem("nx_ticket_legend_v2", n ? "1" : "0"); } catch { /* private mode */ } return n; });
  // On opening a market, pull its funding history (story-line) + reversion stat, AND the
  // price over the same window — so the SynthChart shows the fade thesis on EVERY market.
  // Price is the always-available spine (fetched even when funding history is sparse, over
  // the funding window if present else the trailing 30d). Fail-soft throughout.
  useEffect(() => {
    let live = true; setPos(null); setPrice(null);
    fetch(`${AGENT_API}/intel/positioning/${openCoin}`).then((r) => r.json())
      .then(async (d: PosResp) => {
        if (!live) return;
        setPos(d);
        const toSec = (t: number) => (t > 1e12 ? Math.floor(t / 1000) : Math.floor(t));
        let from: number, to: number;
        if (d?.points && d.points.length >= 2) { from = toSec(d.points[0].t); to = toSec(d.points[d.points.length - 1].t); }
        else { to = Math.floor(Date.now() / 1000); from = to - 30 * 86400; }
        const pr = await fetch(`https://api-evm.orderly.org/tv/history?symbol=PERP_${openCoin}_USDC&resolution=60&from=${from}&to=${to}`)
          .then((r) => r.json()).catch(() => null);
        if (live && pr && pr.s === "ok" && Array.isArray(pr.t) && Array.isArray(pr.c)) {
          setPrice(pr.t.map((t: number, i: number) => ({ t: t * 1000, c: Number(pr.c[i]) })).filter((p: { c: number }) => p.c > 0));
        }
      })
      .catch(() => { if (live) setPos({ coin: openCoin, points: [], reversion: null }); });
    return () => { live = false; };
  }, [openCoin]);

  useEffect(() => {
    let live = true;
    sharedJson(`${AGENT_API}/theses/consensus`)
      .then((d: ConsensusResp) => { if (live) setLean(d?.consensus || {}); })
      .catch(() => { /* fail-soft: the read still renders */ });
    return () => { live = false; };
  }, []);

  const maxEdge = useMemo(() => Math.max(1, ...(markets || []).map((m) => m.edge)), [markets]);
  // Weave OBSERVE → PLAN: a stretched market is a thesis waiting to be written. Draft
  // the fade (symbol + direction + a funding catalyst) into the Thesis Engine for the
  // user to add levels + save. Reuses the assistant's draft contract (nexus_thesis_draft
  // + the tab/draft events the Lab already listens for) — no order, no auth.
  // ── FROZEN thesis draft (Grok — the last hole in the loop) ───────────────────
  // Draft must emit a REAL thesis, not a vibe short: side from the verdict (the caller only
  // fires this on FADE — WATCH never drafts), entry = live mark at click, stop = 1.2× ATR (the
  // SAME contract as the harness's gradeEventR — 1h ATR(24) when candles exist, else a labeled
  // ATR_proxy), TP = +1.5R, 7-day time-stop, why = stretched funding + crowd stance + smart $.
  // ⚠️ NOT sized off funding %/yr; NOT tightened because the fade "looks clean." Same gradeCall
  // fields (entry/stop/tp/direction) so Sept-14 doesn't grow a third object.
  const draftFade = async (m: Market) => {
    if (m.direction === "NONE") return;
    const isShort = m.direction === "SHORT";
    const crowd = isShort ? "long" : "short";
    let entry = m.markPrice, atr = 0, atrSource = "ATR_proxy (2% of price)";
    try {
      const now = Math.floor(Date.now() / 1000);
      const j = await fetch(`https://api-evm.orderly.org/tv/history?symbol=${perpSymbolOf(m)}&resolution=60&from=${now - 90 * 3600}&to=${now}`).then((r) => r.json());
      if (j?.s === "ok" && Array.isArray(j.c) && j.c.length >= 8) {
        const n = j.c.length;
        if (Number(j.c[n - 1]) > 0) entry = Number(j.c[n - 1]); // live mark at click
        // Aggregate 1h → H4 bars (Grok's H4 ATR) — a 1h ATR stop is far too tight for a
        // multi-day fade (noise stops it instantly); H4 gives a tradeable, honest stop.
        const h4: { h: number; l: number; c: number }[] = [];
        for (let i = 0; i < n; i += 4) {
          const cs = j.c.slice(i, i + 4);
          if (!cs.length) continue;
          h4.push({ h: Math.max(...j.h.slice(i, i + 4)), l: Math.min(...j.l.slice(i, i + 4)), c: Number(cs[cs.length - 1]) });
        }
        let trs = 0, cnt = 0;
        for (let i = Math.max(1, h4.length - 14); i < h4.length; i++) {
          const tr = Math.max(h4[i].h - h4[i].l, Math.abs(h4[i].h - h4[i - 1].c), Math.abs(h4[i].l - h4[i - 1].c));
          if (Number.isFinite(tr) && tr > 0) { trs += tr; cnt++; }
        }
        if (cnt) { atr = trs / cnt; atrSource = "H4 ATR(14), Orderly"; }
      }
    } catch { /* fall through to the labeled proxy */ }
    if (!(atr > 0)) atr = entry * 0.02;
    const risk = 1.2 * atr, RR = 1.5;
    const dp = entry >= 1000 ? 0 : entry >= 1 ? 2 : 6;
    const round = (v: number) => Number(v.toFixed(dp));
    const stopLoss = round(isShort ? entry + risk : entry - risk);
    const takeProfit1 = round(isShort ? entry - RR * risk : entry + RR * risk);
    const draft = {
      symbol: m.coin,
      direction: m.direction,
      entryPrice: String(round(entry)),
      stopLoss: String(stopLoss),
      takeProfit1: String(takeProfit1),
      catalyst: `Funding fade · ${m.fundingAnnualPct >= 0 ? "+" : ""}${m.fundingAnnualPct}%/yr stretched, crowd offside ${crowd}`,
      targetWindow: "7d",
      notes: `${coinLabel(m.coin)} funding has pierced its typical range (${m.fundingAnnualPct >= 0 ? "+" : ""}${m.fundingAnnualPct}%/yr). The crowd is stretched ${crowd}${m.smartMoney?.side ? `; smart money ${m.smartMoney.count} ${m.smartMoney.side}` : ""}. Fading the mean-revert. Frozen levels: entry at mark, stop 1.2× ${atrSource}, TP +${RR}R, 7-day time-stop. ATR-based. NOT sized off funding.`,
    };
    try { window.localStorage.setItem("nexus_thesis_draft", JSON.stringify(draft)); } catch { /* private mode */ }
    try {
      window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "thesis" } }));
      window.dispatchEvent(new CustomEvent("nexus:thesis-draft"));
    } catch { /* non-browser. Ignore */ }
  };

  const selected = (markets || []).find((m) => m.coin === openCoin) || null;

  // ── DETAIL VIEW — open one market, understand it deeply ──────────────────────
  if (selected) {
    const m = selected;
    const l = lean[m.coin];
    const change = m.change24hPct;
    // ── ONE pierce, ONE verdict (Grok #1) — header, copy, the read, and the Draft button all
    // read from this, so the page can never argue with itself (nor with the card that opened it).

    // Prefer the SERVER's stretch (m.stretched — the SAME oi:hist test THE BOARD's /signals
    // and this coin's board card use) so the ticket can NEVER disagree with the card that
    // opened it; fall back to the client pierce on the charted points only if the server
    // didn't stamp it (older cache). The verdict gate itself lives in the shared ticketVerdict
    // helper (card + ticket read the identical logic): a clean FADE needs a stretch AND a big
    // band AND a base rate that isn't a TRAP; a stretch over a weak clock is a draftable WATCH.
    const stretched = m.stretched != null ? m.stretched : fundingStretched(pos?.points);
    const { verdict, isFade, draftAnyway, weakEdge, tooSmall } = ticketVerdict(m, stretched);
    const canDraft = isFade || draftAnyway;
    // ── PHONE TICKET (Grok): the same two-line discipline the Board already runs — line 1 is the
    // verdict (badge · %/yr · HIST), line 2 is the action. The reasoning isn't cut, it moves one
    // tap down under WHY: on a phone the essay pushed the one button that answers this page's
    // question below three screens of prose. Desktop is untouched. Every value here reads the
    // SAME verdict object the badge and the Draft gate read, so the head cannot disagree.
    const verdictLabel = verdict === "NONE" ? "BALANCED" : isFade ? `FADE ${m.direction}` : draftAnyway ? "⚠ WATCH" : "WATCHING";
    const verdictColor = isFade ? sideColor(m.direction) : draftAnyway ? SIGNAL.watch : C.text.muted;
    const fundingLabel = `${fmt8h(m.funding8hPct)} → ${fmtYr(m.fundingAnnualPct)}`;
    // HIST is the canonical edgeQuality record (the source the share card already cites); absent
    // when the coin has no graded reversion history yet — then it simply isn't drawn.
    const histTag = m.edgeQuality && m.edgeQuality.revertedPct != null && m.edgeQuality.samples > 0
      ? `HIST ${m.edgeQuality.revertedPct}% · n=${m.edgeQuality.samples}`
      : null;
    // The reasoning stack — chart, projection, plain read, reversion proof, three-lens synthesis.
    // Inline on desktop; under WHY on a phone so the verdict and Draft are the FIRST screen.
    const projection = isMobile ? <ProjectionBand symbol={perpSymbolOf(m)} /> : <ProjectionBand symbol={perpSymbolOf(m)} height={PROJECTION_H} />;
    const plainReadEl = (
      <p style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.55, color: C.text.fog, marginTop: 14, padding: "11px 12px", background: "rgba(237,237,240,0.03)", border: `1px solid ${C.border}`, borderRadius: 12 }}>
              <SideWords text={plainRead(m, weakEdge, tooSmall, stretched)} caps />
            </p>
    );
    const reversionEl = (<>
      {pos?.reversion && (
              <p style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.fog, marginTop: 10, padding: "11px 12px", background: "rgba(237,237,240,0.03)", border: `1px solid ${C.border}`, borderRadius: 12 }}>
                {reversionSentence(coinLabel(m.coin), pos.reversion)}
                <span style={{ display: "block", fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.1em", textTransform: "uppercase", color: C.text.muted, marginTop: 6 }}>{coinLabel(m.coin)} · from recorded funding history</span>
              </p>
            )}
    </>);
    const synthEl = (<>
      {m.direction !== "NONE"
              ? <SynthesisRead m={m} lean={l} active={isFade} />
              : (
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, fontFamily: MONO, fontSize: 10 }}>
                  <span style={{ color: C.text.muted, textTransform: "uppercase", letterSpacing: "0.12em", fontSize: 8.5 }}>Second opinion</span>
                  <Callers m={m} lean={l} />
                </div>
              )}
    </>);
    const deepRead = (
      <>
            {/* two-pole positioning read */}
            <div style={{ margin: "18px 0 4px" }}>
              <div style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: 8, fontFamily: MONO, fontSize: 10, marginBottom: 8 }}>
                <span style={{ color: C.text.muted, textTransform: "uppercase", letterSpacing: "0.14em", fontSize: 8.5 }}>Funding stretch</span>
                <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 22, fontWeight: 600, color: C.text.bright }}>
                  <span title="Orderly's rate over 8 hours. A market that charges every 4h or 1h is scaled to 8h." style={{ fontSize: 11, fontWeight: 400, color: C.text.muted, marginRight: 8 }}>{fmt8h(m.funding8hPct)} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></span>
                  {m.fundingAnnualPct >= 0 ? "+" : ""}{m.fundingAnnualPct}%<span title="Annualized. Per-8h rate × 1095 (three periods a day). What it adds up to over a year if today's rate held." style={{ fontSize: 11, color: C.text.muted, marginLeft: 3 }}>/yr</span>
                </span>
                {isThinOi(m) && <span title={THIN_TITLE} style={{ fontSize: 8.5, color: SIGNAL.watch, letterSpacing: "0.08em" }}>THIN OI · LOW CONFIDENCE</span>}
              </div>
              <SynthChart points={pos?.points ?? []} price={price ?? []} direction={m.direction}
                smartMoney={m.smartMoney} markPrice={m.markPrice} fundingAnnualPct={m.fundingAnnualPct} maxEdge={maxEdge} m={m} />
            </div>

            {/* PROJECTION — the expected-move cone + this fade's directional target. */}
            <div style={{ marginTop: 14 }}>
              {projection}
            </div>

            {plainReadEl}

            {/* Reversion proof — what happened the last times it looked this stretched. */}
            {reversionEl}

            {/* THE READ — three-lens synthesis (crowd · smart $ · callers) + the fused verdict */}
            {synthEl}
      </>
    );
    // Desktop body (borst 2026-12-11): two columns so the whole coin read fits one screen. Left = the price chart and the
    // funding chart (each height-capped) and the reversion proof; right = the projection, the plain summary, The read ·
    // three lenses. The phone keeps the stacked read under Why.
    const deepReadDesktop = (
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 20, alignItems: "start", marginTop: 14 }}>
        <div style={{ minWidth: 0 }}>
          <SynthChart split points={pos?.points ?? []} price={price ?? []} direction={m.direction}
            smartMoney={m.smartMoney} markPrice={m.markPrice} fundingAnnualPct={m.fundingAnnualPct} maxEdge={maxEdge} m={m} />
          {reversionEl}
        </div>
        <div style={{ minWidth: 0 }}>
          {projection}
          {plainReadEl}
          {synthEl}
        </div>
      </div>
    );
    const legendBody = (
      <>
            <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.16em", textTransform: "uppercase", color: C.text.muted, marginBottom: 14 }}>Reading the card</div>
            {[
              ["The price, big", "Where the market is now, and today's move. No decoding."],
              ["The stance", "Which way the crowd is piled. “Over-long” means too many are betting up. The setup to fade."],
              ["The stretch + poles", "How far the crowd is from balanced, and which way to fade it. Bigger = more stretched."],
              ["The second opinion", "Where callers with a public record lean. When they disagree with the fade, that tension is flagged."],
              ["The move", "One tap turns it into a trade plan you review. Nothing fires on its own."],
            ].map(([t, d], i) => (
              <div key={i} style={{ position: "relative", paddingLeft: 34, paddingBottom: 15 }}>
                <span style={{ position: "absolute", left: 0, top: -2, width: 22, height: 22, border: `1px solid ${C.borderStrong}`, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO, fontSize: 10, color: C.text.fog }}>{i + 1}</span>
                <div style={{ fontFamily: UI, fontSize: 13, fontWeight: 600, color: C.text.bright }}>{t}</div>
                <div style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.fog, marginTop: 2 }}><SideWords text={d} /></div>
              </div>
            ))}
            {pos && pos.points.length < 8 && !pos.reversion && (
              <div style={{ fontFamily: MONO, fontSize: 9, color: C.text.muted, letterSpacing: "0.05em", marginTop: 4, lineHeight: 1.6 }}>
                Not enough funding history recorded for {coinLabel(m.coin)} yet. The story-line and reversion stat light up as it accumulates.
              </div>
            )}
      </>
    );
    return (
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: embedded ? 12 : 16, flexWrap: "wrap" }}>
          {!embedded && <button onClick={onBack} className="nx-pill-dark" style={{
            fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 500,
            color: C.text.fog, minHeight: 36, padding: "0 14px", flexShrink: 0,
          }}><LxArrowLeft size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /> Back to Crowd</button>}
          <button onClick={toggleLegend} aria-expanded={legendOpen} className={legendOpen ? "nx-pill-silver" : "nx-pill-dark"} style={{
            fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: legendOpen ? 600 : 500,
            color: legendOpen ? C.text.bright : C.text.fog, minHeight: 36, padding: "0 14px", flexShrink: 0,
          }}>? How to read</button>
        </div>

        {/* Primo layout: the card (with the hero chart) takes the bulk of the width so the
            SynthChart breathes; the learnable legend fills the right cleanly instead of a
            smushed card + a big empty gap. Capped so it doesn't sprawl on ultra-wide. */}
        <div style={{ display: isMobile || !legendOpen ? "block" : "grid", gridTemplateColumns: "minmax(0,1.75fr) minmax(260px,1fr)", gap: 32, alignItems: "start", maxWidth: legendOpen ? 1240 : undefined }}>
          {/* The card */}
          <div className={embedded ? undefined : "nx-obsidian-card"} style={embedded ? undefined : { borderColor: "rgba(255,255,255,0.22)", padding: isMobile ? "18px 16px" : "18px 22px", overflow: "hidden" }}>
            {isMobile ? (
              /* Line 1 the verdict, line 2 the action — nothing between them, so a phone answers
                 "is there a fade, and what do I do about it" without a scroll. */
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap", fontFamily: MONO, fontSize: 11, fontWeight: 700, letterSpacing: "0.04em" }}>
                  <span className="nx-badge-pill" style={{ color: verdictColor, borderColor: isFade ? C.borderStrong : `${verdictColor}55` }}>{verdictLabel}</span>
                  <span style={{ color: C.text.bright, flexShrink: 0 }}>{fundingLabel}</span>
                  {histTag && <><span style={{ color: C.text.muted, flexShrink: 0 }}>·</span><span style={{ color: C.text.muted, fontWeight: 400, flexShrink: 0 }}>{histTag}</span></>}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
                  <button onClick={() => canDraft && draftFade(m)} disabled={!canDraft} className={canDraft && isFade ? "nx-pill-silver" : "nx-pill-dark"} style={{
                    flex: 1, minWidth: 0, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 600,
                    color: isFade ? C.text.bright : draftAnyway ? SIGNAL.watch : C.text.faint,
                    minHeight: 44, padding: "0 14px", cursor: canDraft ? "pointer" : "not-allowed", opacity: canDraft ? 1 : 0.55,
                    ...(draftAnyway ? { borderColor: `${SIGNAL.watch}88` } : {}),
                  }}>{isFade ? "Draft this fade" : draftAnyway ? "Draft anyway" : "No fade to draft yet"}</button>
                  <button onClick={() => shareRead(m, isFade, draftAnyway)} title="Share this read as a card on X" className="nx-pill-dark" style={{
                    flexShrink: 0, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: C.text.fog,
                    minHeight: 44, minWidth: 44, padding: "0 12px",
                  }}><LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", flexShrink: 0 }} /></button>
                </div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 14 }}>
                  <span style={{ fontFamily: MONO, fontSize: 26, fontWeight: 600, color: C.text.bright, letterSpacing: "-0.02em", lineHeight: 1 }}>${fmtPrice(m.markPrice)}</span>
                  <span style={{ fontFamily: UI, fontSize: 12, color: C.text.muted }}>{coinLabel(m.coin)}</span>
                  {change != null && <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 12, color: change > 0 ? C.pos : change < 0 ? C.neg : C.text.muted }}>{change > 0 ? "+" : ""}{change}% today</span>}
                </div>
              </>
            ) : (
              <div style={{ display: "flex", alignItems: "baseline", gap: 14, rowGap: 6, flexWrap: "wrap" }}>
              <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.text.fog }}>Nexus · Funding stretch</span>
              <span style={{ fontFamily: UI, fontSize: 14, color: C.text.fog }}>{coinLabel(m.coin)} perpetual</span>
              <span style={{ fontFamily: MONO, fontSize: 24, fontWeight: 600, color: C.text.bright, letterSpacing: "-0.02em", lineHeight: 1 }}>${fmtPrice(m.markPrice)}</span>
              {change != null && <span style={{ fontFamily: MONO, fontSize: 13, color: change > 0 ? C.pos : change < 0 ? C.neg : C.text.muted }}>{change > 0 ? "+" : ""}{change}% today</span>}
              <span style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: MONO, fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase", color: C.text.bright }}>
                <span style={{ width: 14, height: 3, borderRadius: 2, background: C.accent }} /><SideWords text={stanceLabel(m.direction)} />
              </span>
              <span className="nx-badge-pill" style={{ color: verdictColor, borderColor: isFade ? C.borderStrong : `${verdictColor}55` }}>{verdict === "NONE" ? "BALANCED" : isFade ? `FADE ${m.direction}` : draftAnyway ? `⚠ WATCH · FADE ${m.edgeQuality?.revertedPct}% HIST` : "WATCHING"}</span>
              {isThinOi(m) && <span title={THIN_TITLE} className="nx-badge-pill" style={{ color: SIGNAL.watch, borderColor: `${SIGNAL.watch}55` }}>THIN OI · LOW CONFIDENCE</span>}
              <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 18, fontWeight: 600, color: C.text.bright }}>
                <span title="Orderly's rate over 8 hours. A market that charges every 4h or 1h is scaled to 8h." style={{ fontSize: 11, fontWeight: 400, color: C.text.muted, marginRight: 8 }}>{fmt8h(m.funding8hPct)} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></span>
                {m.fundingAnnualPct >= 0 ? "+" : ""}{m.fundingAnnualPct}%<span title="Annualized. Per-8h rate × 1095 (three periods a day). What it adds up to over a year if today's rate held." style={{ fontSize: 11, color: C.text.muted, marginLeft: 3 }}>/yr</span>
              </span>
            </div>
            )}

            {isMobile && (<>
            <div style={{ height: 1, background: C.border, margin: "16px 0" }} />
            <div style={{ display: "flex", alignItems: "center", gap: 10, fontFamily: MONO, fontSize: 12, letterSpacing: "0.12em", textTransform: "uppercase", color: C.text.bright }}>
              <span style={{ width: 16, height: 3, borderRadius: 2, background: C.accent }} /><SideWords text={stanceLabel(m.direction)} />
            </div>
            </>)}

            {embedded ? deepRead : isMobile
              ? <Collapsible title="Why" subtitle="the chart, the read, the history" storageKey="nx_ticket_why_open">{deepRead}</Collapsible>
              : deepReadDesktop}

            {/* Desktop keeps the footer action row. On a phone the SAME verdict-gated buttons are
                already in the head, and a second copy at the bottom is the essay this pass cuts. */}
            {!isMobile && <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.border}`, flexWrap: "wrap" }}>
              <span style={{ fontFamily: MONO, fontSize: 9.5, color: C.text.muted }}>{isFade ? "Live read · funding + smart money" : draftAnyway ? "Stretched, but there isn’t enough history of the fade here" : "Watching · funding not stretched right now"}</span>
              {/* Share the READ as a branded, verifiable card (verdict only — no fake R/stops).
                  A WATCH card shares as WATCH, a FADE as FADE; unfurls on X, links back. */}
              <button onClick={() => shareRead(m, isFade, draftAnyway)} title="Share this read as a card on X" className="nx-pill-dark" style={{
                marginLeft: "auto", fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 500, color: C.text.fog,
                minHeight: 36, padding: "0 14px",
              }}><LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /> Share</button>
              {/* One primary action, and it answers the page's one question: is there a fade NOW?
                  FADE → greenlight Draft. WATCH/NONE → Draft disabled (Simulate stays below). */}
              <button onClick={() => canDraft && draftFade(m)} disabled={!canDraft} title={isFade ? "Draft this fade into the Thesis Engine" : draftAnyway ? "Funding is stretched but fading it has historically underperformed. Draft it anyway on your own read, not the base rate" : "Funding isn't stretched vs its range right now"} className={canDraft && isFade ? "nx-pill-silver" : "nx-pill-dark"} style={{
                fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 600,
                color: isFade ? C.text.bright : draftAnyway ? SIGNAL.watch : C.text.faint,
                minHeight: 36, padding: "0 16px",
                cursor: canDraft ? "pointer" : "not-allowed", opacity: canDraft ? 1 : 0.55,
                ...(draftAnyway ? { borderColor: `${SIGNAL.watch}88` } : {}),
              }}>{isFade ? "Draft this fade" : draftAnyway ? "Draft anyway" : "No fade to draft yet"}</button>
            </div>}

            {/* Pressure-test the fade before you take it — run it through a simulation. */}
            {m.direction !== "NONE" && (
              <div style={{ marginTop: 12 }}>
                <Simulate label="Simulate this fade" wallet={wallet} body={{
                  kind: "thesis", coin: m.coin, direction: m.direction, entry: m.markPrice,
                  notes: `Funding fade. ${coinLabel(m.coin)} funding is ${m.fundingAnnualPct >= 0 ? "+" : ""}${m.fundingAnnualPct}%/yr, the crowd is offside ${m.direction === "SHORT" ? "long" : "short"}; fading for the mean-revert.`,
                }} />
              </div>
            )}
          </div>

          {/* Learnable legend — a side rail beside the card on desktop. On a phone it would be a
              five-step tutorial stacked under the verdict, so it collapses behind its own header:
              one tap away, never in front of the read. */}
          {legendOpen && <div style={{ paddingTop: isMobile ? 16 : 6 }}>{legendBody}</div>}
        </div>
      </div>
    );
  }

  // The board moved on while this was open (a coin under its $50k floor), or it never loaded.
  return (
    <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, lineHeight: 1.5 }}>
      <button type="button" onClick={onBack} className="nx-pill-dark" style={{ fontFamily: UI, fontSize: 12.5, color: C.text.fog, minHeight: 36, padding: "0 14px", marginBottom: 12 }}>Back to Crowd</button>
      <div role="status">{markets ? `${coinLabel(openCoin)} has no full read right now.` : "Reading the markets…"}</div>
    </div>
  );
}
