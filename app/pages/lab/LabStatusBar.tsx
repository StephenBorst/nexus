// ONE status bar under the Lab header (2026-12-06): the market regime on the left, the coins holding a paper trade on the right,
// on a single rule. Two stacked strips used to push the board down; this keeps both reads and spends one row (two on a phone,
// where the chips scroll sideways under the regime). Same data and words as before: RegimeLine / PaperCoinChips keep their own
// requests (shared via sharedJson). Nothing graded, ink only. Renders nothing while both are unread / empty.
import { C, CHIP_SCROLL_GAP } from "@/config/theme";
import { terminalStrip } from "@/lib/pageShell.mjs";
import { useIsMobile } from "./useIsMobile";
import { useRegime, RegimeText } from "./RegimeLine";
import { useOpenChips, PaperChipsRow } from "./PaperCoinChips";

export function LabStatusBar() {
  const isMobile = useIsMobile();
  const regime = useRegime();
  const chips = useOpenChips();
  if (regime === undefined && !chips.length) return null;
  return (
    <div style={{ borderBottom: `1px solid ${C.border}` }}>
      <div style={{
        ...terminalStrip(isMobile, { top: 6, bottom: isMobile && chips.length ? 6 + CHIP_SCROLL_GAP : 6 }),
        display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: isMobile ? "6px 12px" : "4px 24px",
      }}>
        <RegimeText r={regime} />
        <span style={{ minWidth: 0, maxWidth: "100%", flex: isMobile ? "1 1 100%" : "0 1 auto", display: "flex", justifyContent: isMobile ? "flex-start" : "flex-end" }}>
          <PaperChipsRow chips={chips} />
        </span>
      </div>
    </div>
  );
}

export default LabStatusBar;
