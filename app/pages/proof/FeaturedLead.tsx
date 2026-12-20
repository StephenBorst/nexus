// ── The top of /proof: visual scoreboard, closest-to-verdict runs & fold ───────────────────────
import { ArrowRight as LxArrowRight } from "lucide-react";
import { usePaperJudgments } from "@/hooks/usePaperJudgments";
import { PROMOTION_LOCKS } from "@/lib/promotionLocks.mjs";
import { useEffect, useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { C, SERIF } from "@/config/theme";
import { proofHeadline, PROOF_BAR_LINE } from "@/lib/proofCopy.mjs";
import { statusCounts } from "@/lib/proofLayout.mjs";
import { readTitle } from "@/lib/agentShowcase.mjs";
import { useBoardGroups } from "./SignalBoard";
import Fold from "./Fold";
import type { Scorecard } from "./SignalBoard";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;
const AGENT_API = "https://og.nexustradinglabs.com";

type PaperRunCount = {
  wallet: string;
  house: boolean;
  count: number;
  wins: number;
  target: number;
  open: boolean;
  openCoin?: string | null;
  openSide?: string | null;
};

function usePaperFeed() {
  const [runs, setRuns] = useState<Record<string, PaperRunCount>>({});
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`${AGENT_API}/signals/paper-counts`);
        const data = await res.json();
        if (alive && data?.runs) setRuns(data.runs);
      } catch {
        /* ignore */
      }
    })();
    return () => { alive = false; };
  }, []);
  return runs;
}

export default function FeaturedLead({
  isMobile,
  onHowWeGrade,
  scorecard,
  shareHref,
}: {
  isMobile?: boolean;
  onHowWeGrade: () => void;
  scorecard?: Scorecard | null;
  shareHref?: string | null;
}) {
  const judgments = usePaperJudgments(scorecard?.pipeline?.reads);
  // The headline is a claim computed from the served stage, never typed (proofCopy.test.mjs pins this).
  const head = proofHeadline(scorecard ?? null, Date.now(), { judgments, locks: PROMOTION_LOCKS });
  const { groups: boardRows } = useBoardGroups(scorecard ?? null);
  const groups = scorecard && !scorecard.failed ? boardRows : null;
  const counts = groups ? statusCounts(groups, judgments ?? null) : null;
  const paperRuns = usePaperFeed();

  // Dynamic scoreboard stats
  const clearedCount = counts?.cleared ?? 0;
  const heldCount = useMemo(() => Object.keys(PROMOTION_LOCKS || {}).length, []);
  const failCount = useMemo(() => {
    const list = Object.values(judgments || {});
    return list.filter((j) => (j as { verdict?: string }).verdict === "FAIL").length;
  }, [judgments]);
  const testingCount = counts?.testing ?? 0;

  // Closest to verdict runs (active runs sorted by count descending)
  const closestRuns = useMemo(() => {
    const entries = Object.entries(paperRuns || {});
    return entries
      .map(([axis, r]) => ({
        axis,
        count: Math.min(r.count || 0, r.target || 30),
        target: r.target || 30,
        pct: Math.min(100, Math.round(((r.count || 0) / (r.target || 30)) * 100)),
        open: r.open,
        coin: r.openCoin,
        side: r.openSide,
      }))
      .filter((r) => r.count > 0 && r.count < r.target)
      .sort((a, b) => b.count - a.count)
      .slice(0, isMobile ? 3 : 4);
  }, [paperRuns, isMobile]);

  return (
    <header style={{ marginBottom: isMobile ? 16 : 10, width: "100%", overflowX: "clip" }}>
      <div style={{ minWidth: 0, overflowWrap: "anywhere", marginBottom: isMobile ? 14 : 8 }}>
        <div style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.2em", textTransform: "uppercase", color: FOG, marginBottom: 6 }}>
          The proof · Live pipeline
        </div>
        <h1 style={{ margin: 0, fontFamily: SERIF, fontSize: isMobile ? 26 : 36, fontWeight: 400, color: BRIGHT, letterSpacing: "-0.02em", lineHeight: 1.15 }}>
          {head.title}
        </h1>
        <div style={{ fontFamily: UI, fontSize: 13, color: MUTED, marginTop: 6, lineHeight: 1.5 }}>
          {head.sub} Every read is graded against public price, first touch of target or stop. The tape marks it, not the model.
        </div>
      </div>

      {/* 1. Scoreboard summary cards */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : "repeat(4, minmax(0, 1fr))",
          gap: 8,
          marginBottom: 14,
        }}
      >
        <div style={{ background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 12px" }}>
          <div style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.14em", textTransform: "uppercase", color: MUTED }}>Cleared</div>
          <div style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: clearedCount > 0 ? C.pos : BRIGHT, marginTop: 2 }}>
            {clearedCount}
          </div>
        </div>

        <div style={{ background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 12px" }}>
          <div style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.14em", textTransform: "uppercase", color: MUTED }}>Held / Locked</div>
          <div style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: C.warn, marginTop: 2 }}>
            {heldCount}
          </div>
        </div>

        <div style={{ background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 12px" }}>
          <div style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.14em", textTransform: "uppercase", color: MUTED }}>Judged Fail</div>
          <div style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: failCount > 0 ? C.neg : MUTED, marginTop: 2 }}>
            {failCount}
          </div>
        </div>

        <div style={{ background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 8, padding: "10px 12px" }}>
          <div style={{ fontFamily: MONO, fontSize: 8.5, letterSpacing: "0.14em", textTransform: "uppercase", color: MUTED }}>Still Testing</div>
          <div style={{ fontFamily: MONO, fontSize: 22, fontWeight: 700, color: FOG, marginTop: 2 }}>
            {testingCount}
          </div>
        </div>
      </div>

      {/* 2. Closest-to-verdict runs with progress bars */}
      {closestRuns.length > 0 && (
        <div
          style={{
            background: C.surfaceAlt,
            border: `1px solid ${C.border}`,
            borderRadius: 8,
            padding: "12px 14px",
            marginBottom: 14,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
            <span style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.15em", textTransform: "uppercase", color: FOG }}>
              Closest to 30-trade verdict
            </span>
            <span style={{ fontFamily: UI, fontSize: 12, color: MUTED }}>
              Paper validation gate
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {closestRuns.map((p) => (
              <div key={p.axis} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
                  <Link to={`/proof/paper/${encodeURIComponent(p.axis)}`}
                    style={{
                      textDecoration: "none",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <span style={{ fontFamily: MONO, fontSize: 12.5, fontWeight: 600, color: BRIGHT }}>
                      {readTitle(p.axis)}
                    </span>
                  </Link>
                  <span style={{ fontFamily: MONO, fontSize: 12, color: FOG, whiteSpace: "nowrap" }}>
                    {p.count} / {p.target} trades
                  </span>
                </div>
                {/* Visual Progress Bar */}
                <div
                  style={{
                    width: "100%",
                    height: 5,
                    borderRadius: 3,
                    background: C.inset,
                    border: `1px solid ${C.border}`,
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${p.pct}%`,
                      height: "100%",
                      borderRadius: 2,
                      background: p.pct >= 80 ? C.pos : C.accent,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. Collapsible methodology / explainer copy */}
      <Fold title="How the proof is measured & graded" note="Methodology, tradeable claims & the Oct 15 receipts">
        <div style={{ paddingTop: 8 }}>
          <p style={{ margin: 0, fontFamily: UI, fontSize: 14, color: FOG, lineHeight: 1.55, maxWidth: 640 }}>
            {PROOF_BAR_LINE}
          </p>
          <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap", marginTop: 12 }}>
            <button
              type="button"
              className="nx-btn"
              onClick={onHowWeGrade}
              style={{
                background: "none",
                border: "none",
                padding: "6px 0",
                minHeight: 32,
                cursor: "pointer",
                fontFamily: UI,
                fontSize: 13,
                color: BRIGHT,
                textDecoration: "underline",
                textUnderlineOffset: 3,
                textDecorationColor: MUTED,
              }}
            >
              How we grade <LxArrowRight size="0.95em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4 }} />
            </button>
            {shareHref && (
              <a
                href={shareHref}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  minHeight: 32,
                  fontFamily: UI,
                  fontSize: 13,
                  color: FOG,
                  textDecoration: "none",
                }}
              >
                𝕏 Share this week’s record
              </a>
            )}
          </div>
        </div>
      </Fold>
    </header>
  );
}

// ── The Oct 15 re-validation, as it was decided ──────────────────────────────────────────────
const NEG = C.neg;
const RECEIPTS: { label: string; value: string; tone?: string }[] = [
  { label: "basis × cvd · mean R", value: "+0.19R" },
  { label: "vs random entries", value: "beats 97.3%" },
  { label: "as traded · 12h · since Sep 25", value: "−33.9 bps · 20T", tone: NEG },
  { label: "as traded · 24h · since Sep 25", value: "−30.2 bps · 20T", tone: NEG },
];

export function Oct15Result({ isMobile }: { isMobile?: boolean }) {
  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
        {RECEIPTS.map((r) => (
          <div
            key={r.label}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 3,
              background: C.inset,
              border: `1px solid ${C.border}`,
              borderRadius: 6,
              padding: "10px 12px",
              flex: isMobile ? "1 1 44%" : "1 1 0",
              minWidth: 0,
            }}
          >
            <span style={{ fontFamily: MONO, fontSize: 8, letterSpacing: "0.12em", textTransform: "uppercase", color: MUTED, lineHeight: 1.4 }}>
              {r.label}
            </span>
            <span style={{ fontFamily: MONO, fontSize: 15, fontWeight: 700, color: r.tone || BRIGHT, whiteSpace: "nowrap" }}>
              {r.value}
            </span>
          </div>
        ))}
      </div>
      <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12.5, color: MUTED, lineHeight: 1.55 }}>
        Better entries than chance; its exits gave it back. Three other basis reads fell to noise. Paper wallets
        keep running. Measured Oct 15, 19:06 UTC.
      </p>
    </div>
  );
}
