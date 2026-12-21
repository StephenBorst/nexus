// ONE status bar under the Lab header: the market regime on the left, the strategies' summary on the right
// ("0 cleared · 2 leads · 15 still testing", the line /proof prints, served by /intel/wire `pipeline`), on a single rule.
// The PAPER OPEN chips left this bar (borst 2026-12-06, the Lab synthesis pass): open paper runs have ONE home, the Hero
// Table. Both reads come from the Lab feed (useFeed): one request per URL. Nothing graded, ink only. The bar holds its loaded
// height in every state, its lines centred (labReserve.mjs), so a read landing or failing moves nothing under it (the /lab
// CLS pass).
import { ArrowRight as LxArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { terminalStrip } from "@/lib/pageShell.mjs";
import { useFeed } from "@/hooks/useLabFeed";
import { WIRE_URL, WIRE_COPY, wireOk } from "@/lib/feedSources.mjs";
import { useIsMobile } from "./useIsMobile";
import { useRegime, RegimeText } from "./RegimeLine";
import { statusBarMinHeight } from "@/lib/labReserve.mjs";

type Pipeline = { line: string } | null;

export function usePipelineLine() {
  // the Wire's own shared read (one request with the Wire and the paper toasts)
  const d = useFeed<{ pipeline?: Pipeline }>(WIRE_URL, { everyMs: 60_000, copyKey: WIRE_COPY, valid: wireOk }).data;
  return d === undefined ? undefined : d && d.pipeline ? d.pipeline : null; // undefined = reading, null = unread
}

/**
 * `onOpenProof` = switch the Lab to its Proof tab (borst 2026-12-11: "Full record" used to leave the Lab for /proof; the
 * same page now lives in the tab). `onProof` = the Proof tab is open: the line stays, the link has nothing left to open.
 */
export function LabStatusBar({ onProof = false, onOpenProof }: { onProof?: boolean; onOpenProof?: () => void } = {}) {
  const isMobile = useIsMobile();
  const regime = useRegime();
  const pipeline = usePipelineLine();
  const line = pipeline === undefined ? "reading…" : pipeline ? pipeline.line : "strategies unread right now";
  return (
    <div style={{ borderBottom: `1px solid ${C.border}` }}>
      <div style={{
        ...terminalStrip(isMobile, { top: 6, bottom: 6 }),
        minHeight: statusBarMinHeight(isMobile),
        display: "flex", flexWrap: "wrap", alignItems: "center", alignContent: "center", justifyContent: "space-between", gap: isMobile ? "6px 12px" : "4px 24px",
      }}>
        {regime === undefined
          ? <span role="status" style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted }}>Regime · reading…</span>
          : <RegimeText r={regime} />}
        {onProof ? (
          <span style={{ display: "inline-flex", alignItems: "baseline", minHeight: 32, alignContent: "center", flexWrap: "wrap" }}><span style={{ fontFamily: MONO, fontSize: 12, color: pipeline ? C.text.bright : C.text.muted, fontVariantNumeric: "tabular-nums" }}>{line}</span></span>
        ) : (
          <Link to={isMobile ? "/proof" : "/lab?tab=proof"} title="How each strategy is doing so far. Only the cleared ones are a claim."
            onClick={(e) => { if (onOpenProof && !isMobile) { e.preventDefault(); onOpenProof(); } }}
            style={{ display: "inline-flex", alignItems: "baseline", gap: 8, minHeight: 32, alignContent: "center", textDecoration: "none", flexWrap: "wrap" }}>
            <span style={{ fontFamily: MONO, fontSize: 12, color: pipeline ? C.text.bright : C.text.muted, fontVariantNumeric: "tabular-nums" }}>{line}</span>
            <span style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, whiteSpace: "nowrap" }}>Full record <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></span>
          </Link>
        )}
      </div>
    </div>
  );
}

export default LabStatusBar;
