// ONE status bar under the Lab header: the market story from every paper bot (longs and shorts, this week beside 30 days,
// GET /signals/story, MarketStory.tsx) and the market regime, on a single rule. It replaced the stage counts ("0 cleared ·
// 4 leads · …") 2026-12-22, open observatory step 2. Open paper runs have ONE home, the Hero Table. Both reads come from the
// Lab feed (useFeed): one request per URL. The bar holds its loaded height in every state, its lines centred
// (labReserve.mjs), so a read landing or failing moves nothing under it (the /lab CLS pass).
// `slim` (Flow and every tool, 2026-12-23): the regime alone, one line. The story is Runs' and Proof's headline; repeating
// it over every tool cost a phone 170 px before the tool began.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { terminalStrip } from "@/lib/pageShell.mjs";
import { useStory, StoryNumbers } from "@/components/MarketStory";
import { STORY_NOTE, STORY_TOTAL } from "@/lib/storyWords.mjs";
import { useIsMobile } from "./useIsMobile";
import { useRegime, RegimeText } from "./RegimeLine";
import { slimBarMinHeight, statusBarMinHeight } from "@/lib/labReserve.mjs";

/**
 * `onOpenProof` = switch the Lab to its Proof tab (borst 2026-12-11: "Full record" used to leave the Lab for /proof; the
 * same page now lives in the tab). `onProof` = the Proof tab is open: the story stays, the link has nothing left to open.
 */
export function LabStatusBar({ onProof = false, onOpenProof, slim = false }: { onProof?: boolean; onOpenProof?: () => void; slim?: boolean } = {}) {
  const isMobile = useIsMobile();
  const regime = useRegime();
  const { story } = useStory();
  const regimeRead = regime === undefined
    ? <span role="status" style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted }}>Regime · reading…</span>
    : <RegimeText r={regime} />;
  if (slim) return (
    <div style={{ borderBottom: `1px solid ${C.border}` }}>
      <div style={{ ...terminalStrip(isMobile, { top: 6, bottom: 6 }), minHeight: slimBarMinHeight(isMobile), display: "flex", alignItems: "center" }}>{regimeRead}</div>
    </div>
  );
  const link = (
    <Link to={isMobile ? "/proof" : "/lab?tab=proof"} title="Every paper strategy, by family and one by one."
      onClick={(e) => { if (onOpenProof && !isMobile) { e.preventDefault(); onOpenProof(); } }}
      style={{ display: "inline-flex", alignItems: "center", minHeight: 32, flexShrink: 0, fontFamily: UI, fontSize: 12, color: C.text.fog, whiteSpace: "nowrap", textDecoration: "none" }}>Full record <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ marginLeft: 4, flexShrink: 0 }} /></Link>
  );
  return (
    <div style={{ borderBottom: `1px solid ${C.border}` }}>
      <div style={{
        ...terminalStrip(isMobile, { top: 8, bottom: 8 }),
        minHeight: statusBarMinHeight(isMobile),
        display: "flex", flexWrap: "wrap", alignItems: "center", alignContent: "center", justifyContent: "space-between", gap: isMobile ? "6px 12px" : "4px 20px",
      }}>
        <div role="status" title={STORY_NOTE} style={{ flex: isMobile ? "1 1 100%" : "0 0 330px", minWidth: 0 }}>
          <div style={{ fontFamily: UI, fontSize: 14, lineHeight: "20px", fontWeight: 600, color: story ? C.text.bright : C.text.muted }}>{story ? story.title : story === null ? "Paper strategies unread right now." : "Reading the paper strategies…"}</div>
          {!isMobile && <div style={{ fontFamily: UI, fontSize: 12, lineHeight: "18px", color: C.text.fog }}>{story ? story.sub : "\u00a0"}</div>}
          <div style={{ fontFamily: UI, fontSize: 12, lineHeight: "16px", color: C.text.muted }}>{STORY_TOTAL}</div>
        </div>
        <StoryNumbers story={story} />
        {isMobile && !onProof && link}
        <div style={{ display: "grid", justifyItems: "start", flex: isMobile ? "1 1 100%" : "1 1 300px", minHeight: isMobile ? 33 : undefined }}>{regimeRead}</div>
        {!isMobile && !onProof && link}
      </div>
    </div>
  );
}

export default LabStatusBar;
