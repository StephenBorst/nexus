// ── LIVE ADVISOR — intelligence at the decision, not after it ──
// Every other readout in the Lab is retrospective: you visit Analytics AFTER the
// trade. That's a dashboard. This is the coach — it speaks while the plan is still
// editable, which is the only moment the information can actually prevent anything.
//
// Two things, both from POST /theses/advice:
//   1. What market this symbol is in RIGHT NOW, and your graded record in that market
//      ("SOL is chopping. Your chop record: −0.8R over 11 calls.")
//   2. Whether this draft plan is well-formed — scored by the SAME planQuality that
//      will grade the call once posted, so the preview can't disagree with the grade.
//
// Never blocks submission and never nags: it's information, the trader decides. Silent
// while incomplete, on error, or when there's nothing worth saying.
import { useEffect, useRef, useState } from "react";
import { L as C, MONO, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { bareTicker } from "@/utils/utils";
import { coinRegimeLine } from "@/lib/coinRegime.mjs";
import { SideWords } from "@/components/SideWords";

const AGENT_API = "https://og.nexustradinglabs.com";

type Bucket = { bucket: string; calls: number; avgR: number; hitRate: number };
type Advice = {
  regime: { trend: string; vol: string; movePct: number } | null;
  alignment: string | null;
  yourRecord: { trend: Bucket | null; vol: Bucket | null; align: Bucket | null; calls: number } | null;
  plan: { score: number; flags: string[] } | null;
  warnings: { severity: string; kind: string; text: string }[];
  eta: { hours: number; label: string; basis: string } | null;
};

// The coin's own last 48h (the grader's classifyRegime window), always named as the coin's, never "the regime": that
// word belongs to the Lab bar's market regime (coinRegime.mjs, borst 2026-12-11).

export function ThesisAdvisor({ symbol, direction, entryPrice, stopLoss, takeProfit1, riskReward, wallet, compact = false }: {
  symbol: string;
  /** Omitted on surfaces where the side isn't chosen yet (a coin before its side) — the server
   *  then withholds the alignment claim rather than inventing one. */
  direction?: "LONG" | "SHORT";
  entryPrice?: string;
  stopLoss?: string;
  takeProfit1?: string;
  riskReward?: number;
  wallet?: string | null;
  /** One-line variant for surfaces with no written plan to score (a coin before its side). */
  compact?: boolean;
}) {
  const [advice, setAdvice] = useState<Advice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounced — the levels change on every keystroke, and each call costs the worker
  // a candle fetch plus a KV read.
  useEffect(() => {
    if (!symbol) { setAdvice(null); return; }
    if (timer.current) clearTimeout(timer.current);
    let cancel = false;
    timer.current = setTimeout(() => {
      fetch(`${AGENT_API}/theses/advice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wallet, symbol, direction, entryPrice, stopLoss, takeProfit1, riskReward }),
      })
        .then((r) => r.json())
        .then((d) => { if (!cancel) setAdvice(d); })
        .catch(() => { if (!cancel) setAdvice(null); }); // fail-soft: never block the composer
    }, 600);
    return () => { cancel = true; if (timer.current) clearTimeout(timer.current); };
  }, [symbol, direction, entryPrice, stopLoss, takeProfit1, riskReward, wallet]);

  if (!advice?.regime) return null;

  const { regime, yourRecord, warnings } = advice;
  // The record in the dimension that actually differentiates: prefer alignment
  // (with/against the tape), fall back to the raw trend bucket.
  const rec = yourRecord?.align || yourRecord?.trend || null;
  const recTone = rec ? (rec.avgR > 0 ? C.pos : C.neg) : C.text.fog;
  const high = warnings.filter((w) => w.severity === "high");
  const medium = warnings.filter((w) => w.severity !== "high");

  // Compact: market character + your record in it, one line. Used where there's no
  // written plan to score — the point is context BEFORE a one-tap market order.
  if (compact) {
    return (
      <div style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, padding: "8px 11px", fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: C.text.fog, lineHeight: 1.55 }}>
        {coinRegimeLine(bareTicker(symbol), { trend: regime.trend, vol: regime.vol }) ?? `${bareTicker(symbol)}’s own last 48h: unread.`}
        {rec
          ? <> Your record in this market: <strong style={{ color: recTone, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>{rec.avgR > 0 ? "+" : ""}{rec.avgR}R</strong> over {rec.calls}.</>
          : <> No public record here yet.</>}
      </div>
    );
  }

  return (
    <div style={{ background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12, padding: "9px 11px", marginBottom: 8 }}>
      <div style={{ fontSize: 9, color: C.text.fog, fontFamily: MONO, letterSpacing: "0.1em", marginBottom: 5 }}>
        BEFORE YOU POST
      </div>

      {/* The market you're about to trade into + your record in it. */}
      <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.fog, lineHeight: 1.55 }}>
        {coinRegimeLine(bareTicker(symbol), regime) ?? `${bareTicker(symbol)}’s own last 48h: unread.`}
        {rec ? (
          <> Your record here: <strong style={{ color: recTone, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>{rec.avgR > 0 ? "+" : ""}{rec.avgR}R</strong> over {rec.calls} call{rec.calls === 1 ? "" : "s"}.</>
        ) : (
          <span style={{ color: C.text.fog }}> No public record in this market yet.</span>
        )}
      </div>

      {/* When this gets graded. A call resolves on first touch, so levels a few hours
          apart are a coin flip on noise and levels weeks apart are a different trade
          than the one being written. */}
      {advice.eta && (
        <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: C.text.fog, marginTop: 5, lineHeight: 1.5 }}>
          Typically resolves in <strong style={{ color: C.text.bright }}>{advice.eta.label}</strong>
          <span style={{ color: C.text.fog }}> — {advice.eta.basis}</span>
        </div>
      )}

      {/* Plan defects, present tense, each naming the fix. Amber = caution. */}
      {(high.length > 0 || medium.length > 0) && (
        <div style={{ marginTop: 7, paddingTop: 7, borderTop: `1px solid ${C.border}` }}>
          {[...high, ...medium].map((w) => (
            <div key={w.kind} style={{ display: "flex", gap: 6, alignItems: "flex-start", marginBottom: 3 }}>
              <span style={{ flexShrink: 0, color: w.severity === "high" ? SIGNAL.watch : C.text.fog, fontFamily: MONO, fontSize: 10 }}>
                {w.severity === "high" ? "⚠" : "·"}
              </span>
              <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: w.severity === "high" ? C.text.bright : C.text.fog, lineHeight: 1.5 }}>
                <SideWords text={w.text} />
              </span>
            </div>
          ))}
        </div>
      )}

      <div style={{ fontSize: 9, color: C.text.fog, fontFamily: MONO, marginTop: 6, lineHeight: 1.5 }}>
        information, not a gate — scored by the same functions that will settle this call
      </div>
    </div>
  );
}
