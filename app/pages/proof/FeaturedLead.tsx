// ── The top of /proof: the market story from the paper bots (open observatory step 2, 2026-12-22), the money gate, the method ──
import { ArrowRight as LxArrowRight } from "lucide-react";
import { usePaperJudgments } from "@/hooks/usePaperJudgments";
import { PROMOTION_LOCKS } from "@/lib/promotionLocks.mjs";
import { C } from "@/config/theme";
import { useStory, StoryNumbers } from "@/components/MarketStory";
import { proofHeadline, PROOF_BAR_LINE } from "@/lib/proofCopy.mjs";
import { STORY_NOTE } from "@/lib/storyWords.mjs";
import { PROOF_HEAD_MIN_H_MOBILE, PROOF_STORY_MIN_H } from "@/lib/labReserve.mjs";
import Fold from "./Fold";
import type { Scorecard } from "./SignalBoard";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;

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
  // The claim is computed from the served stage, never typed (proofCopy.test.mjs pins this). It is the one gate: a read
  // that clears is named here; until then the line says nothing has.
  const head = proofHeadline(scorecard ?? null, Date.now(), { judgments, locks: PROMOTION_LOCKS });
  const { story } = useStory();

  return (
    <header style={{ marginBottom: isMobile ? 16 : 10, width: "100%", overflowX: "clip" }}>
      <div style={{ minWidth: 0, overflowWrap: "anywhere", marginBottom: 6 }}>
        <div style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.2em", textTransform: "uppercase", color: FOG, marginBottom: 6 }}>
          The proof · Paper strategies, live
        </div>
        {/* One height while reading, read or unread: nothing under the story moves when it lands. */}
        <div style={{ minHeight: isMobile ? PROOF_STORY_MIN_H.mobile : PROOF_STORY_MIN_H.desktop }}>
          <div style={{ minHeight: isMobile ? PROOF_HEAD_MIN_H_MOBILE : undefined, marginBottom: 12 }}>
          <h1 style={{ margin: 0, fontFamily: UI, fontSize: "clamp(20px, 2.6vw, 26px)", fontWeight: 600, color: BRIGHT, letterSpacing: "-0.02em", lineHeight: 1.15 }}>
            {story ? story.title : story === null ? "The paper strategies couldn’t be read right now." : "Reading the paper strategies…"}
          </h1>
          <div style={{ fontFamily: UI, fontSize: 14, color: FOG, marginTop: 4, lineHeight: "20px" }}>{story ? story.sub : "\u00a0"}</div>
          </div>
          <StoryNumbers story={story} big />
          <div style={{ fontFamily: MONO, fontSize: 12, lineHeight: "18px", color: BRIGHT, marginTop: 10 }}>{story ? story.regime : "\u00a0"}</div>
          <div style={{ fontFamily: UI, fontSize: 12, lineHeight: "18px", color: MUTED }}>{story ? STORY_NOTE : null}</div>
        </div>
        <div style={{ fontFamily: UI, fontSize: 13, color: head.cleared ? BRIGHT : FOG, marginTop: 6, lineHeight: 1.5 }}>
          {head.cleared ? `${head.title} ${head.sub}` : `Paper only. ${head.title}`}
        </div>
      </div>

      {/* Collapsible methodology / explainer copy */}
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
              How it’s measured <LxArrowRight size="0.95em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4 }} />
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
