// ── CATALYST READ — world events → the Nexus markets you can trade ───────────
// The event layer of the engine. Liquid Polymarket macro/geopolitical markets, mapped
// to the LISTED markets they move here: oil-region geopolitics → CL (crude), rates →
// NAS, risk-on/off → BTC/SPX. The crowd probability shows how PRICED it already is. A
// setup to stake a graded thesis + execute here — not a fair-value oracle, not advice.
import { useEffect, useState } from "react";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { SectionHeader } from "./components";
import { useIsMobile } from "./useIsMobile";
import { C } from "@/config/theme";
import { AGENT_API } from "./agentTypes";
function cleanEventSlug(s: string): string {
  if (!s) return s;
  const map: Record<string, string> = {
    macro_window: "Macro window",
    weekend_drift: "Weekend drift",
    session_open: "Session open",
    session_fade: "Session fade",
    vol_expansion: "Volatility expansion",
    liquidity_sweep: "Liquidity sweep",
    basis_dislocation: "Basis dislocation",
    funding_extreme: "Funding extreme",
  };
  return map[s] || s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

import { R_CONTRACT } from "@/lib/rContract.mjs";
import { frozenLevelsFor } from "@/lib/frozenDraft";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";

type Impact = { coin: string; market: string; direction: "LONG" | "SHORT"; rationale: string };
type Catalyst = { question: string; category: string; riskLens: string; yesProbPct: number; volumeUsd: number; endDate: string | null; clobTokenId: string | null; impacts: Impact[] };
type Board = { asOf?: string; count: number; catalysts: Catalyst[]; note?: string };
// The funding verdict per coin, from /signals — the SAME verdict object the Board/ticket use
// (FADE LONG / FADE SHORT / WATCH). An impact can draft ONLY if its coin has one (which also
// guarantees a live mark + ≥60h tv/history for the H4 ATR stop) — no verdict ⇒ it stays a chip.
type Verdict = { verdict: "FADE" | "WATCH" | "NONE"; fadeDir: "LONG" | "SHORT" | "NONE"; ann: number };

// ── CATALYST → FROZEN THESIS (Grok gate) — an event drafts ONLY if it fills the object with
// NO invention: coin+side (the impact), live mark, stop = 1.2× H4 ATR14 (h4Atr14Frac — the ONE
// ruler the harness grades in), TP = 1.5R, 7d time-stop, why = the event sentence + the funding
// verdict object. baseRateAtEntry is NOT set here — it's frozen at PUBLISH from the reversion
// clock (the Thesis Engine's LiveRead). Same schema + prefill as a fade draft: it lands in the
// Thesis Engine looking like any other draft, and gradeCall grades the published dollars. No new
// grader, no LEAN/HIGH/fake E[R], RSI never enters. Returns false if the live data can't fill it.
const THESIS_DRAFT_KEY = "nexus_thesis_draft";
async function draftCatalyst(im: Impact, c: Catalyst, v: Verdict): Promise<boolean> {
  // The frozen levels (1.2× H4 ATR-14 stop, 1.5R, 7d) come from the ONE shared helper — the SAME
  // object The Board's PLAY → draft uses, so a fade drafted from either surface is one schema.
  const lv = await frozenLevelsFor(im.market, im.direction);
  if (!lv) return false; // can't fill the frozen object → no draft
  const { entryPrice: entry, stopLoss, takeProfit1, riskReward: RR, holdDays } = lv;
  // The funding verdict comes straight from /signals — the floor now lives in readVerdict there
  // (one path owns it), so no client clamp: a below-floor pierce already arrives as WATCH.
  const fundLens = v.verdict === "FADE" ? `FADE ${v.fadeDir}` : v.verdict === "WATCH" ? "WATCH — funding not stretched" : "funding balanced";
  const fundNote = v.verdict === "FADE"
    ? (v.fadeDir === im.direction ? " (funding agrees)" : " (funding fades the other way — this is an event-driven directional call, not a funding fade)")
    : "";
  const draft = {
    symbol: im.coin,
    direction: im.direction,
    entryPrice: String(entry),
    stopLoss: String(stopLoss),
    takeProfit1: String(takeProfit1),
    catalyst: `Event · ${cleanEventSlug(c.question)}`,
    targetWindow: `${holdDays}d`,
    notes: `${c.question} — ${im.rationale} (${im.coin} ${im.direction}). Funding lens: ${fundLens}${fundNote}. Frozen: entry at mark, stop ${R_CONTRACT.atrMult}× H4 ATR(14), TP +${RR}R, ${holdDays}-day time-stop. Event-driven directional call, graded first-touch on published dollars.`,
  };
  try { window.localStorage.setItem(THESIS_DRAFT_KEY, JSON.stringify(draft)); } catch { /* private mode */ }
  try {
    window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "thesis" } }));
    window.dispatchEvent(new CustomEvent("nexus:thesis-draft"));
  } catch { /* non-browser — ignore */ }
  return true;
}

const CAT_LABEL: Record<string, string> = { RATES: "RATES", ECONOMY: "ECONOMY", CRYPTO_POLICY: "CRYPTO POLICY", GEOPOLITICS: "GEOPOLITICS", ELECTION: "ELECTION" };
const fmtVol = (n: number) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(0)}K` : `$${n.toFixed(0)}`);
const fmtEnds = (iso: string | null) => { if (!iso) return null; const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString(undefined, { month: "short", day: "numeric" }); };

function ImpactChip({ im, c, verdict }: { im: Impact; c: Catalyst; verdict?: Verdict }) {
  // A side is not money: ink (green/red is P&L and price only). The mapping is a fixed rule, not graded.
  const col = C.text.bright;
  // The gate (Grok): an impact can draft the frozen thesis ONLY when its coin has a funding
  // verdict object (⇒ live mark + deep tv/history for the H4 ATR stop, no invention). Else it
  // stays a calendar chip with no draft CTA — "not a trade yet."
  const canDraft = !!verdict && verdict.verdict !== "NONE";
  const [drafting, setDrafting] = useState(false);
  return (
    <div title={canDraft ? `Draft a graded thesis: ${im.coin} ${im.direction} — ${im.rationale}` : `${im.coin} has no funding verdict on the board — not a tradeable thesis yet`}
      style={{ display: "flex", alignItems: "center", gap: 8, background: C.inset, border: `1px solid ${C.border}`, borderLeft: `2px solid ${canDraft ? col : C.border}`, borderRadius: 5, padding: "7px 10px" }}>
      <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, color: C.text.bright, minWidth: 54 }}>{im.coin}</span>
      <span style={{ fontFamily: MONO, fontSize: 10, fontWeight: 700, color: col, letterSpacing: "0.04em" }}>{im.direction === "LONG" ? "▲ LONG" : "▼ SHORT"}</span>
      <span style={{ fontFamily: UI, fontSize: 11.5, color: C.text.fog, flex: 1, minWidth: 0 }}>{im.rationale}</span>
      {canDraft ? (
        <button onClick={async () => { if (drafting) return; setDrafting(true); const ok = await draftCatalyst(im, c, verdict!); if (!ok) setDrafting(false); }}
          className="nx-press"
          style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600, color: C.accent, background: "none", border: `1px solid ${C.borderStrong}`, borderRadius: 4, padding: "4px 9px", cursor: "pointer", whiteSpace: "nowrap" }}>
          {drafting ? "drafting…" : "Draft a call →"}
        </button>
      ) : (
        <span style={{ fontFamily: MONO, fontSize: 9, color: C.text.muted, whiteSpace: "nowrap" }} title="No funding verdict for this market — event stays a calendar chip until it can fill a frozen thesis">not a trade yet</span>
      )}
    </div>
  );
}

function CatalystCard({ c, verdicts }: { c: Catalyst; verdicts: Record<string, Verdict> }) {
  const ends = fmtEnds(c.endDate);
  const lensCol = C.text.muted;
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: 8, background: C.surfaceAlt, padding: "14px 16px", display: "flex", flexDirection: "column", gap: 11 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <span style={{ fontFamily: MONO, fontSize: 8.5, fontWeight: 700, letterSpacing: "0.1em", color: C.text.muted, border: `1px solid ${C.border}`, borderRadius: 3, padding: "1px 6px" }}>{CAT_LABEL[c.category] || c.category}</span>
        <span style={{ fontFamily: MONO, fontSize: 8.5, fontWeight: 700, letterSpacing: "0.08em", color: lensCol }}>{c.riskLens === "RISK_ON" ? "if yes: risk-on" : "if yes: risk-off"}</span>
        <span style={{ marginLeft: "auto", fontFamily: MONO, fontSize: 9, color: C.text.muted }}>{fmtVol(c.volumeUsd)} vol{ends ? ` · ends ${ends}` : ""}</span>
      </div>

      <div style={{ fontFamily: UI, fontSize: 13.5, color: C.text.bright, lineHeight: 1.45 }}>{c.question}</div>

      {/* crowd probability — how priced it already is */}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.1em", color: C.text.muted }}>CROWD</span>
        <div style={{ flex: 1, height: 6, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 4, overflow: "hidden" }}>
          <div style={{ width: `${Math.max(2, Math.min(100, c.yesProbPct))}%`, height: "100%", background: C.accent, opacity: 0.8 }} />
        </div>
        <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, color: C.text.bright }}>{c.yesProbPct}% YES</span>
      </div>

      {/* tradeable impacts — the markets it moves, here */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {c.impacts.map((im, i) => <ImpactChip key={`${im.market}-${i}`} im={im} c={c} verdict={verdicts[im.coin.toUpperCase()]} />)}
      </div>
    </div>
  );
}

export function CatalystBoard() {
  const isMobile = useIsMobile();
  const [board, setBoard] = useState<Board | null>(null);
  const [err, setErr] = useState(false);
  // The funding verdict per coin — the gate for drafting. From /signals (the SAME source The
  // Board reads), so a catalyst thesis and the funding read speak one verdict object. Fail-soft:
  // no verdicts ⇒ every impact reads "not a trade yet" (chip-only), never a fabricated draft.
  const [verdicts, setVerdicts] = useState<Record<string, Verdict>>({});

  useEffect(() => {
    let off = false;
    fetch(`${AGENT_API}/intel/catalysts-board`).then((r) => r.json())
      .then((d) => { if (!off) setBoard(d && Array.isArray(d.catalysts) ? d : { count: 0, catalysts: [] }); })
      .catch(() => { if (!off) setErr(true); });
    sharedJson(`${AGENT_API}/signals`)
      .then((d) => {
        if (off) return;
        const m: Record<string, Verdict> = {};
        for (const s of (d?.signals || [])) {
          const coin = String(s.symbol || "").toUpperCase();
          if (coin && (s.verdict === "FADE" || s.verdict === "WATCH" || s.verdict === "NONE")) {
            m[coin] = { verdict: s.verdict, fadeDir: (s.fade_dir === "LONG" || s.fade_dir === "SHORT") ? s.fade_dir : "NONE", ann: Number(s.funding_annual_pct) || 0 };
          }
        }
        setVerdicts(m);
      })
      .catch(() => { /* no verdicts → all chips, honest */ });
    return () => { off = true; };
  }, []);

  return (
    <div>
      <SectionHeader eyebrow="CATALYSTS" title="World events and the markets they touch" note="EVENT → MARKET, BY A FIXED RULE" />
      <div style={{ fontFamily: UI, fontSize: isMobile ? 12 : 13, color: C.text.fog, lineHeight: 1.45, maxWidth: 680, marginBottom: isMobile ? 8 : 14 }}>
        Liquid prediction-market events (rates, the economy, geopolitics), each mapped to the markets it touches on Nexus by a fixed rule, written on each chip.
        The mapping is not graded. Where the market has a funding verdict on the board, one tap drafts a call you can publish (mark, 1.2× ATR stop, 1.5R, 7d); a published call is graded like any other.
      </div>

      {err || (board && board.catalysts.length === 0)
        ? <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted, padding: "10px 2px" }}>No tradeable catalysts right now. Quiet event tape.</div>
        : !board
        ? <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted, padding: "10px 2px" }}>reading the event tape…</div>
        : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(340px, 100%), 1fr))", gap: 12 }}>
            {board.catalysts.map((c, i) => <CatalystCard key={`${c.clobTokenId || c.question}-${i}`} c={c} verdicts={verdicts} />)}
          </div>
        )}
      <div style={{ fontFamily: MONO, fontSize: 8, color: C.text.muted, marginTop: 12, lineHeight: 1.5 }}>
        Event probabilities via Polymarket. The impact mapping is a fixed rule, not graded, not a fair value. Not advice.
      </div>
    </div>
  );
}

export default CatalystBoard;
