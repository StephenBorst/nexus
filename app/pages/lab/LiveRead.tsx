import { ChevronDown as LxChevronDown, ChevronRight as LxChevronRight } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { Link } from "react-router-dom";
import { readUnreadLine } from "@/lib/thesisRead.mjs";
import { coinRegimeLine, coinRecordLine } from "@/lib/coinRegime.mjs";
import { fetchDeribitTerm } from "@/lib/deribit.mjs";
import { Simulate } from "./Simulate";
import { useIsMobile } from "./useIsMobile";
import type { ProcessedTrade } from "./types";
import { L as C, LAB_SIGNAL as SIGNAL, sideColor } from "@/config/theme";
import { SideWords } from "@/components/SideWords";
import { xShareHref } from "@/lib/xShare.mjs";

// ── THE READ — the pre-trade inputs panel ────────────────────────────────────
// The decision moment used to be intelligence-blind: the Thesis Engine showed funding cost and
// R:R but none of the Lab's reads. The instant you enter a symbol this pulls the SAME reads
// scattered across the Lab (positioning, the funding stretch, the graded-caller crowd, flow,
// liquidations, YOUR OWN record on this market) and lays them out where the decision happens,
// each with its own number and the side it points to.
//
// Inputs, not a verdict (2026-09-30). It used to count them ("3/4 independent reads align"),
// crown the count ("STRONG READ", "◆ ALIGNED SETUP") and tint the panel green. None of these
// reads is graded as an edge in the form shown here (the scoreboard grades its own rules on
// /proof), so a tally of them was a blended score with no grade behind it. Now: no tally, no
// conviction word, no green. Colour is left for caution (soft amber).
// It can warn. It can't endorse.
//
// One request (borst 2026-12-11, PR A of the Lab synthesis audit): the inputs come from GET /intel/market/:coin?with=read
// (app/lib/thesisRead.mjs composes them server-side from the same boards the coin panel reads). It used to fire ~10
// requests of its own. Only the advice POST (needs your levels) and Deribit (blocks the worker) stay in the browser. A
// board the server couldn't read is named ("Couldn’t read: …"), never shown as "nothing on it".

const AGENT_API = "https://og.nexustradinglabs.com";
const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const BONE = "#ededf0", FOG = "#a1a1aa", MUTED = "#71717a", FAINT = "#52525b";
const WATCH = SIGNAL.watch, BORDER = "#232327", INSET = C.surfaceAlt;

const bare = (s: string) => String(s || "").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");

type Fused = { coin: string; verdict: "CONFLUENCE" | "SPLIT" | "CROWD" | "SMART"; crowdFade: "LONG" | "SHORT" | null; smartSide: "LONG" | "SHORT" | null; fundingAnnualPct: number | null; smartTraders: number };
type Regime = { trend?: string; vol?: string; atrPct?: number };
type Warning = { text: string; severity?: string; kind?: string };
type Advice = { regime: Regime | null; alignment: string | null; warnings: Warning[]; plan: { flags?: string[] } | null; yourRecord: { trend?: { avgR: number; calls: number } | null; vol?: { avgR: number; calls: number } | null } | null } | null;
type Levels = { entryPrice: number; stopLoss: number; takeProfit1: number };

// ── MARKET BREADTH — the tape a single-name read is posted INTO: how many markets' crowds lean long vs short
// (thesisRead.mjs fundingBreadth, server-side). Context, the backdrop, not a per-coin signal.
type Breadth = { crowdLong: number; crowdShort: number; total: number; lean: "LONG" | "SHORT" | null; sharePct: number };
type Momentum = { state: "BUILDING" | "UNWINDING" | "PEAKING" | "RESET" | "STABLE" | "FLAT"; windowHours: number; fundingChangePct: number; oiChangePct: number; headline: string };
type Magnet = { price: number; side: string; mag?: number };
type Magnets = { below: Magnet[]; above: Magnet[]; currentPrice: number };
type Beta = { beta: number; correlation: number; drivenPct: number; verdict: "BTC_DRIVEN" | "IDIOSYNCRATIC" | "MIXED" };

// ── LIQ-MAGNET PULL — the directional read from the liquidation heatmap. Long-liq
// clusters BELOW pull price down; short-liq clusters ABOVE pull it up. For your drafted
// direction one side is a TARGET (tailwind), the other a COUNTER (headwind). We score each
// magnet by strength ÷ distance (a near, heavy cluster pulls hardest) and compare the best
// tailwind to the best headwind. A clear tailwind = a natural target in your favor; a
// closer/heavier counter = price likely pulled against you first. Shown with the side it pulls.
function magnetPull(m: Magnets | null, direction: "LONG" | "SHORT"): { side: "LONG" | "SHORT"; targetPrice: number; distPct: number } | null {
  if (!m || !(m.currentPrice > 0)) return null;
  const px = m.currentPrice;
  const score = (mag: Magnet) => {
    const distPct = Math.abs(mag.price - px) / px * 100;
    if (!(distPct > 0.05)) return 0;
    return (Number(mag.mag) || 1) / distPct;
  };
  const best = (arr: Magnet[]) => arr.reduce((b, x) => (score(x) > score(b || x) ? x : (b || x)), null as Magnet | null);
  const tailArr = direction === "SHORT" ? m.below : m.above; // target side
  const headArr = direction === "SHORT" ? m.above : m.below; // counter side
  const tail = best(tailArr), head = best(headArr);
  const ts = tail ? score(tail) : 0, hs = head ? score(head) : 0;
  if (ts <= 0) return null;
  if (ts >= hs * 1.3 && tail) return { side: direction, targetPrice: tail.price, distPct: Math.round(Math.abs(tail.price - px) / px * 1000) / 10 };
  if (hs >= ts * 1.3 && head) return { side: direction === "SHORT" ? "LONG" : "SHORT", targetPrice: head.price, distPct: Math.round(Math.abs(head.price - px) / px * 1000) / 10 };
  return null; // no decisive gradient
}

type ReadBlock = {
  fused: Fused | null; callers: { side: "LONG" | "SHORT"; participants: number } | null; breadth: Breadth | null;
  beta: Beta | null; magnets: Magnets | null; basis: { side: "LONG" | "SHORT"; basisPct: number } | null;
  ob: { side: "LONG" | "SHORT"; imbalance: number } | null; cvd: { side: "LONG" | "SHORT"; kind: string } | null;
  rawBasis: number | null; flush: { side: "UP" | "DOWN"; ratio: number } | null;
  reversion: { revertedPct: number; samples: number; tier: string } | null; momentum: Momentum | null; unread: string[];
};

// `foldable` (the Thesis Engine's Quick Call, 2026-11-14): the header is a one-line toggle and the body opens on
// tap, remembered per device (READ_OPEN_KEY). Still mounted and still reading while folded, so the WATCH gate
// (onWeakEdge / onBaseRate) works the same either way. Default: open on desktop, folded on a phone.
export const READ_OPEN_KEY = "nx_read_open";
export function LiveRead({ symbol, direction, trades, levels, wallet, onWeakEdge, onBaseRate, foldable = false }: { symbol: string; direction: "LONG" | "SHORT"; trades?: ProcessedTrade[]; levels?: Levels; wallet?: string | null; onWeakEdge?: (w: { weak: boolean; histPct: number | null }) => void; onBaseRate?: (br: { revertedPct: number; samples: number; tier: string } | null) => void; foldable?: boolean }) {
  const coin = bare(symbol);
  const isMobile = useIsMobile();
  const [openPref, setOpenPref] = useState<boolean | null>(() => {
    try { const v = window.localStorage.getItem(READ_OPEN_KEY); return v == null ? null : v === "1"; } catch { return null; }
  });
  const open = !foldable || (openPref ?? !isMobile);
  const toggleOpen = () => {
    const n = !open; setOpenPref(n);
    try { window.localStorage.setItem(READ_OPEN_KEY, n ? "1" : "0"); } catch { /* private mode */ }
  };
  // undefined = reading, null = the request failed (said as such, never "nothing on it").
  const [read, setRead] = useState<ReadBlock | null | undefined>(undefined);
  const [advice, setAdvice] = useState<Advice>(null);
  const [term, setTerm] = useState<{ structure: string; ratio: number; frontIv: number; backIv: number } | null>(null);

  // Every board input in ONE request (thesisRead.mjs on the server; shared per URL for 30 s).
  useEffect(() => {
    if (!coin) { setRead(undefined); return; }
    let off = false; setRead(undefined);
    sharedJson(`${AGENT_API}/intel/market/${coin}?with=read`)
      .then((d: { read?: ReadBlock } | null) => { if (!off) setRead(d && d.read ? d.read : null); })
      .catch(() => { if (!off) setRead(null); });
    return () => { off = true; };
  }, [coin]);
  const fused = read === undefined ? undefined : read?.fused ?? null;
  const callers = read?.callers ?? null, breadth = read?.breadth ?? null, momentum = read?.momentum ?? null;
  const flush = read?.flush ?? null, magnets = read?.magnets ?? null, beta = read?.beta ?? null;
  const basis = read?.basis ?? null, ob = read?.ob ?? null, cvd = read?.cvd ?? null, rawBasis = read?.rawBasis ?? null;
  const reversion = read?.reversion ?? null;

  // Vol regime (DVOL term structure) — fetched CLIENT-SIDE: Deribit hard-blocks the worker's
  // datacenter IP but works from the browser (same as our GeckoTerminal fetch). BTC/ETH/SOL.
  useEffect(() => {
    if (!coin) { setTerm(null); return; }
    let off = false;
    fetchDeribitTerm(coin).then((t) => { if (!off) setTerm(t && t.structure ? t : null); }).catch(() => { if (!off) setTerm(null); });
    return () => { off = true; };
  }, [coin]);

  // Once the LEVELS are set, run the SAME grading the call will get later (/theses/advice):
  // the coin's own last 48h (coinRegime.mjs: never called a "regime", that word is the Lab bar's), any plan defects (late entry, stop in noise, R:R mismatch…), and your
  // record IN that regime. The warnings match how it will actually be judged.
  const lv = levels && levels.entryPrice > 0 && levels.stopLoss > 0 && levels.takeProfit1 > 0 ? levels : null;
  useEffect(() => {
    if (!coin || !lv) { setAdvice(null); return; }
    let off = false;
    fetch(`${AGENT_API}/theses/advice`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet: wallet || undefined, symbol: coin, direction, entryPrice: lv.entryPrice, stopLoss: lv.stopLoss, takeProfit1: lv.takeProfit1 }),
    }).then((r) => r.json()).then((d) => { if (!off) setAdvice(d && !d.error ? d : null); }).catch(() => { if (!off) setAdvice(null); });
    return () => { off = true; };
  }, [coin, direction, lv?.entryPrice, lv?.stopLoss, lv?.takeProfit1, wallet]);

  // Your realized record on THIS market (edge-aware, at the decision).
  const record = useMemo(() => {
    const ts = (trades || []).filter((t) => bare(t.symbol) === coin);
    if (!ts.length) return null;
    const wins = ts.filter((t) => t.pnl > 0).length;
    const net = ts.reduce((s, t) => s + t.pnl, 0);
    const sideTs = ts.filter((t) => (t.direction || t.side) === direction);
    const sideWins = sideTs.filter((t) => t.pnl > 0).length;
    return {
      n: ts.length, wr: Math.round((wins / ts.length) * 100), net: Math.round(net),
      side: sideTs.length >= 2 ? { n: sideTs.length, wr: Math.round((sideWins / sideTs.length) * 100), net: Math.round(sideTs.reduce((s, t) => s + t.pnl, 0)) } : null,
    };
  }, [trades, coin, direction]);

  // Hooks MUST run before the `!coin` early return — a hook after a conditional return changes the
  // hook count when the coin changes (React throws). Both depend only on `reversion` (state).
  const revPct = reversion ? reversion.revertedPct : null;
  const revWeak = reversion ? (reversion.tier === "TRAP" || (revPct != null && revPct <= 42)) : false;
  // The WATCH/arming gate is the reversion clock (one clock ticket↔read↔thesis, no fork).
  useEffect(() => { onWeakEdge?.({ weak: revWeak, histPct: revPct }); }, [revWeak, revPct, onWeakEdge]);
  // FREEZE the odds at the click from the ONE reversion clock the ticket shows (Grok's ruling):
  // a new publish stamps {revertedPct, samples, tier} onto the card, labeled "taken vs" — the same
  // book as the live HIST line, just past tense. Old cards stay frozen on their backtest number.
  useEffect(() => { onBaseRate?.(reversion ? { revertedPct: reversion.revertedPct, samples: reversion.samples, tier: reversion.tier } : null); }, [reversion, onBaseRate]);

  if (!coin) return null;

  // The side the positioning board favours (the fade side, or smart money's when that is the
  // stronger read). Shown as the positioning input's side and nothing more.
  const boardLean: "LONG" | "SHORT" | null = fused
    ? (fused.verdict === "SMART" ? fused.smartSide : fused.crowdFade)
    : null;

  // ── THE INPUTS — every read on this market with its own number and the side it points to.
  // No vote, no count, no colour: the thresholds here aren't the scoreboard's graded rules, so
  // none of these is presented as an edge, and adding them up would be a score with no grade
  // behind it. Your own record carries no side: it's your past, not the market's lean.
  // The reversion clock (HIST, below) is the ONE history book for the fade; the /intel/baserate
  // backtest is not shown here.
  const reads: { label: string; val: string; side: "LONG" | "SHORT" | null }[] = [];
  if (fused?.crowdFade) reads.push({ label: "funding fade", val: fused.fundingAnnualPct != null ? `${fused.fundingAnnualPct > 0 ? "+" : ""}${fused.fundingAnnualPct}%/yr` : "stretched", side: fused.crowdFade });
  if (fused?.smartSide) reads.push({ label: "smart money", val: `${fused.smartTraders} sharp`, side: fused.smartSide });
  if (fused && (fused.verdict === "CONFLUENCE" || fused.verdict === "SPLIT")) reads.push({ label: "positioning", val: fused.verdict === "CONFLUENCE" ? "fade + smart agree" : "fade vs smart", side: fused.verdict === "CONFLUENCE" ? boardLean : null });
  if (callers) reads.push({ label: "callers", val: `${callers.participants} calling`, side: callers.side });
  if (flush) reads.push({ label: "liq flush", val: `${flush.ratio}× ${flush.side === "DOWN" ? "longs out" : "shorts out"}`, side: flush.side === "DOWN" ? "SHORT" : "LONG" });
  if (basis) reads.push({ label: "spot-perp basis", val: `${basis.basisPct > 0 ? "+" : ""}${basis.basisPct}% ${basis.basisPct > 0 ? "premium" : "discount"}`, side: basis.side });
  // funding × basis divergence is derived from the two reads above, not a separate source.
  if (fused?.crowdFade && fused.fundingAnnualPct != null && rawBasis != null && Math.abs(fused.fundingAnnualPct) >= 10) {
    const crowdLong = fused.fundingAnnualPct > 0;
    if (crowdLong !== rawBasis > 0) reads.push({ label: "funding×basis", val: "premium fading", side: crowdLong ? "LONG" : "SHORT" });
  }
  if (cvd) reads.push({ label: "CVD flow", val: cvd.kind === "distribution" ? "sold into" : "bought up", side: cvd.side });
  const pull = magnetPull(magnets, direction);
  if (pull) reads.push({ label: "liq pull", val: `${pull.distPct}% away`, side: pull.side });
  if (ob) reads.push({ label: "order book", val: `${ob.imbalance > 0 ? "bid" : "ask"}-heavy`, side: ob.side });
  if (record?.side) reads.push({ label: `your ${direction.toLowerCase()}s · ${coin}`, val: `${record.side.net >= 0 ? "+" : "−"}$${Math.abs(record.side.net)} · ${record.side.n}t · ${record.side.wr}%`, side: null });
  else if (record) reads.push({ label: `your ${coin}`, val: `${record.net >= 0 ? "+" : "−"}$${Math.abs(record.net)} · ${record.n}t`, side: null });
  const marketReads = reads.filter((r) => r.side);

  const loading = read === undefined;
  const failed = read === null;
  const nothing = !failed && fused === null && !callers && !record && !advice && !reversion && !flush && !basis && !ob && !magnets && !term;
  const unreadLine = readUnreadLine(read?.unread);

  // What the pressure-test sim is told: the direction and the market inputs as they stand.
  // No verdict, and never your own P&L.
  const simNotes = [
    `${direction} ${coin}.`,
    marketReads.length ? `Inputs: ${marketReads.map((r) => `${r.label} ${r.val} (${r.side})`).join("; ")}.` : "",
    term ? `Options curve: ${term.structure}.` : "",
  ].filter(Boolean).join(" ");

  return (
    <div style={{ border: `1px solid ${BORDER}`, borderLeft: `2px solid ${FAINT}`, background: C.surfaceAlt, borderRadius: 8, padding: foldable && !open ? "8px 12px" : "12px 14px", marginBottom: foldable ? 0 : 14 }}>
      {foldable ? (
        <button type="button" onClick={toggleOpen} aria-expanded={open} className="nx-press"
          style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, marginBottom: open ? 10 : 0, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left", minHeight: 28 }}>
          <span aria-hidden style={{ fontFamily: MONO, fontSize: 10, color: FOG, width: 10 }}>{open ? <LxChevronDown size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 0, flexShrink: 0 }} /> : <LxChevronRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 0, flexShrink: 0 }} />}</span>
          <span style={{ fontFamily: MONO, fontSize: 10, fontWeight: 700, letterSpacing: "0.14em", color: BONE }}>THE READ · {coin}</span>
          <span style={{ marginLeft: "auto", fontFamily: UI, fontSize: 11, color: MUTED, whiteSpace: "nowrap" }}>
            {open ? "raw inputs only" : loading ? "reading…" : failed ? "couldn’t read it now" : nothing ? "nothing on it now" : `${reads.length} ${reads.length === 1 ? "input" : "inputs"} · open before you post`}
          </span>
        </button>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
          <span style={{ width: 6, height: 6, borderRadius: "50%", background: FAINT }} />
          <span style={{ fontFamily: MONO, fontSize: 10, fontWeight: 700, letterSpacing: "0.14em", color: BONE }}>THE READ · {coin}</span>
          <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 8.5, color: MUTED }}>live · raw inputs only</span>
        </div>
      )}

      {!open ? null : loading ? (
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: MUTED }}>Reading {coin}…</div>
      ) : failed && !record && !advice && !term ? (
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: MUTED, lineHeight: 1.5 }}>Couldn’t read the inputs on {coin} right now. Nothing here means nothing about the market.</div>
      ) : nothing ? (
        <div style={{ fontFamily: MONO, fontSize: 10.5, color: MUTED, lineHeight: 1.5 }}>No inputs on {coin} right now. No funding stretch, no smart-money position, no record here yet.</div>
      ) : (
        <>
          {/* THE INPUTS — one grid, every read with its number and the side it points to, each side in
              its own colour (docs/brand.md rule 5). Your direction is stated once; the comparing is yours to do. */}
          {reads.length > 0 && (
            <>
              <div style={{ fontFamily: UI, fontSize: 12, color: FOG, lineHeight: 1.5, marginBottom: 8 }}>
                Drafting <SideWords text={direction} />. {reads.length} {reads.length === 1 ? "input" : "inputs"}. → is the side an input points to.
              </div>
              <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : "repeat(auto-fit, minmax(150px, 1fr))", gap: 6, marginBottom: 10 }}>
                {reads.map((r) => (
                  <div key={r.label} style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0, border: `1px solid ${BORDER}`, borderRadius: 12, padding: "6px 9px", background: INSET }}>
                    <span style={{ fontFamily: MONO, fontSize: 8, letterSpacing: "0.1em", color: MUTED, textTransform: "uppercase" }}><SideWords text={r.label} /></span>
                    <span style={{ fontFamily: MONO, fontSize: 10.5, fontWeight: 700, color: BONE, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><SideWords text={r.val} /></span>
                    {r.side && <span style={{ fontFamily: MONO, fontSize: 9, color: sideColor(r.side) }}>→ {r.side}</span>}
                  </div>
                ))}
              </div>
            </>
          )}

          {/* SETUP MOMENTUM — persistence/decay: the ONLY time-derivative read. Is the crowded
              funding-fade still building (early) or already unwinding (late)? From oi:hist. */}
          {momentum && momentum.state !== "FLAT" && (() => {
            const s = momentum.state;
            const tag = s === "BUILDING" ? "▲ BUILDING" : s === "UNWINDING" ? "▼ UNWINDING" : s === "PEAKING" ? "◆ PEAKING" : s === "RESET" ? "↻ RESET" : "= STABLE";
            return (
              <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
                <span style={{ fontFamily: MONO, fontSize: 8.5, fontWeight: 700, letterSpacing: "0.08em", color: FOG, border: `1px solid ${BORDER}`, borderRadius: 999, padding: "1px 6px", flexShrink: 0 }}>{tag}</span>
                <span style={{ fontFamily: UI, fontSize: 11.5, color: FOG, lineHeight: 1.5, flex: 1, minWidth: 180 }}>
                  <span style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.1em", color: MUTED }}>SETUP MOMENTUM · </span>
                  {momentum.headline}
                  <span style={{ color: MUTED }}> {momentum.fundingChangePct >= 0 ? "+" : ""}{momentum.fundingChangePct}% funding / {momentum.oiChangePct >= 0 ? "+" : ""}{momentum.oiChangePct}% OI over {momentum.windowHours}h.</span>
                </span>
              </div>
            );
          })()}

          {/* HIST — the ONE reversion clock (the SAME series the card / ticket / scanner cite):
              how often fading this stretch has reverted here. A rate, so it's plain ink; amber only
              when it has bled (a caution, and the same test that arms WATCH). No "real edge" copy:
              the scoreboard grades the fade on /proof, this is one market's past. */}
          {reversion && (
            <div style={{ marginTop: 8, fontFamily: UI, fontSize: 11.5, color: FOG, lineHeight: 1.5 }}>
              <span style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.1em", color: MUTED }}>HIST · </span>
              {revPct != null
                ? <>fading {coin} here has reverted <b style={{ color: revWeak ? WATCH : BONE }}>{revPct}%</b> of the last {reversion.samples} stretched-funding instances.{" "}
                    <span style={{ color: MUTED }}>{revWeak ? "This setup has bled here. Lean on your own thesis, not the fade." : "Past stretches on this market, not a forecast."}</span></>
                : <span style={{ color: MUTED }}>no reversion history for {coin} yet.</span>}
            </div>
          )}

          {/* LIQ MAGNETS — estimated pending liquidation clusters (heatmap-lite): where
              leveraged positions get force-closed = where price tends to get pulled. */}
          {magnets && (magnets.below.length > 0 || magnets.above.length > 0) && (
            <div style={{ marginTop: 8, fontFamily: UI, fontSize: 11.5, color: FOG, lineHeight: 1.5 }}>
              <span style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.1em", color: MUTED }}>LIQ MAGNETS · </span>
              {magnets.below[0] && <>downside pull <b style={{ color: BONE }}>${magnets.below[0].price >= 1000 ? magnets.below[0].price.toLocaleString() : magnets.below[0].price}</b> <span style={{ color: MUTED }}><SideWords text={"(long liqs)"} /></span></>}
              {magnets.below[0] && magnets.above[0] ? " · " : ""}
              {magnets.above[0] && <>upside pull <b style={{ color: BONE }}>${magnets.above[0].price >= 1000 ? magnets.above[0].price.toLocaleString() : magnets.above[0].price}</b> <span style={{ color: MUTED }}><SideWords text={"(short liqs)"} /></span></>}
              <span style={{ color: MUTED }}>. Estimated, where cascades sit.</span>
            </div>
          )}

          {/* VOL REGIME — DVOL term structure (BTC/ETH/SOL). Stated as a fact about the options
              curve; which regime fades "work best in" is a claim no grade here backs. */}
          {term && (
            <div style={{ marginTop: 8, fontFamily: UI, fontSize: 11.5, color: FOG, lineHeight: 1.5 }}>
              <span style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.1em", color: MUTED }}>VOL REGIME · </span>
              options are in <b style={{ color: BONE }}>{term.structure}</b> ({term.frontIv}v front / {term.backIv}v back).{" "}
              <span style={{ color: MUTED }}>{term.structure === "backwardation" ? "Front vol above back: near-term stress." : term.structure === "contango" ? "Back vol above front: a calm curve." : "A flat curve."}</span>
            </div>
          )}

          {/* MARKET BACKDROP — breadth/beta gate: the tape this single-name read is posted
              into. Broad one-sided funding = a market-wide fade lean that drags every name. */}
          {breadth && (
            <div style={{ marginTop: 8, fontFamily: UI, fontSize: 11.5, color: FOG, lineHeight: 1.5 }}>
              <span style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.1em", color: MUTED }}>MARKET BACKDROP · </span>
              {breadth.crowdLong >= breadth.crowdShort ? breadth.crowdLong : breadth.crowdShort} of {breadth.total} markets have crowds leaning <b><SideWords text={breadth.crowdLong >= breadth.crowdShort ? "long" : "short"} /></b>
              {breadth.lean
                ? <>. <b style={{ color: BONE }}>{breadth.lean === "SHORT" ? "Risk-on froth" : "Broad capitulation"}</b>, a market-wide <SideWords text={`fade-${breadth.lean.toLowerCase()}`} /> backdrop. <span style={{ color: MUTED }}>Your <SideWords text={direction.toLowerCase()} /> runs {breadth.lean === direction ? "with" : "against"} it.</span></>
                : <span style={{ color: MUTED }}>. Mixed, no broad tilt.</span>}
            </div>
          )}

          {/* BTC BETA — is this move the coin's own, or just market beta? Modulates how much
              the single-name reads mean; never votes a side. Skipped for BTC itself. */}
          {beta && (
            <div style={{ marginTop: 8, fontFamily: UI, fontSize: 11.5, color: FOG, lineHeight: 1.5 }}>
              <span style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.1em", color: MUTED }}>BTC BETA · </span>
              {coin}’s move is <b style={{ color: BONE }}>{beta.drivenPct}% BTC-driven</b> (β {beta.beta}).{" "}
              <span style={{ color: MUTED }}>{beta.verdict === "BTC_DRIVEN"
                ? <SideWords text={`A ${direction.toLowerCase()} here is largely a BTC bet. Check BTC first.`} />
                : beta.verdict === "IDIOSYNCRATIC"
                ? "Moving on its own, not with BTC."
                : "Part market beta, part its own move."}</span>
            </div>
          )}

          {/* GRADING PREVIEW — once levels are set, the SAME grading the call will get:
              regime it's posted into, your record there, and any plan defect. */}
          {advice && (advice.regime || (advice.warnings && advice.warnings.length > 0)) && (
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${BORDER}` }}>
              <div style={{ fontFamily: MONO, fontSize: 8, letterSpacing: "0.12em", color: MUTED, marginBottom: 6 }}>RECORD PREVIEW · how this call will be tracked</div>
              {advice.regime && coinRegimeLine(coin, advice.regime) && (
                <div style={{ fontFamily: UI, fontSize: 12, color: FOG, lineHeight: 1.5 }}>
                  {coinRegimeLine(coin, advice.regime)}
                  {advice.alignment === "AGAINST_TREND" ? <span> Your <SideWords text={direction.toLowerCase()} /> runs against it.</span> : advice.alignment === "WITH_TREND" ? <span> Your <SideWords text={direction.toLowerCase()} /> runs with it.</span> : null}
                  {coinRecordLine(coin, advice.regime, advice.yourRecord?.trend) ? <span style={{ color: MUTED }}> {coinRecordLine(coin, advice.regime, advice.yourRecord?.trend)}</span> : null}
                </div>
              )}
              {advice.warnings && advice.warnings.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 7 }}>
                  {advice.warnings.slice(0, 3).map((w, i) => (
                    <div key={i} style={{ fontFamily: UI, fontSize: 11.5, color: WATCH, lineHeight: 1.45, display: "flex", gap: 6 }}><span>⚠</span><span>{w.text}</span></div>
                  ))}
                </div>
              ) : (
                <div style={{ fontFamily: MONO, fontSize: 10.5, color: FOG, marginTop: 7 }}>No plan defects found. It counts once a 1-minute bar reaches your entry, then first touch of target vs stop.</div>
              )}
            </div>
          )}

          {/* PRESSURE-TEST — run the Miroshark sim on this exact trade: 25 agents react over
              10 rounds, surfacing the bull/bear case + where consensus lands. The decision-
              moment stress test, right in the read. */}
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${BORDER}`, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <Simulate
                label="◆ Pressure-test this trade →"
                wallet={wallet}
                body={{ kind: "thesis", coin, direction, notes: simNotes }}
              />
            </div>
            {marketReads.length >= 2 && (() => {
              // Share the read: the market inputs as they stand, fact first, no verdict and never
              // your own P&L (the record input has no side, so it can't reach this text).
              const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
              const lines = marketReads.slice(0, 4).map((r) => `${cap(r.label)}: ${r.val}, ${r.side}.`);
              const text = [`The read on ${coin}.`, "", ...lines, "", "Raw inputs only. Not advice."].join("\n");
              const xUrl = xShareHref(text, "https://trade.nexustradinglabs.com/lab");
              return (
                <a href={xUrl} target="_blank" rel="noopener noreferrer" title="Share this read on X" className="nx-press"
                  style={{ flexShrink: 0, fontFamily: "var(--nx-font-ui)", fontSize: 12, color: FOG, background: "transparent", border: `1px solid ${BORDER}`, borderRadius: 999, padding: "5px 11px", textDecoration: "none", whiteSpace: "nowrap" }}>𝕏 Share the read</a>
              );
            })()}
          </div>

          {unreadLine && <div style={{ fontFamily: UI, fontSize: 11, color: MUTED, marginTop: 8, lineHeight: 1.5 }}>{unreadLine}</div>}
          <div style={{ fontFamily: MONO, fontSize: 8, color: MUTED, marginTop: 8, lineHeight: 1.5 }}>
            Raw inputs only. None is tracked as an edge in this form. Public records live on{" "}
            <Link to="/proof" style={{ fontFamily: UI, color: FOG }}>Proof</Link>.
          </div>
        </>
      )}
    </div>
  );
}

export default LiveRead;
