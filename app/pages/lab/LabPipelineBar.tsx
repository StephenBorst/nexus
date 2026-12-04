// The Lab's pipeline bar (borst 2026-11-29, "make the Lab Wire the home"): one thin line at the top of Lab home that
// matches /proof exactly: "0 cleared · 2 leads · 15 still testing". Served by GET /intel/wire (`pipeline`, computed with
// /proof's own boardGroups + statusCounts + paper verdicts + locks: app/lib/wirePipeline.mjs), read through sharedJson so
// it shares the Wire's own request. Unread says so; never a guess. Display only.
// Plain-language words (borst 2026-12-02): the label, the link and the hover text only. The count line itself is served
// and shared with /proof, so it is left as is.
// One system (borst 2026-12-04, the Wire design pass): the bar is the section's header strip and wears the Wire's own
// card (wireCard: border, radius, background, the 12px inset), label (mono 10 caps), line (mono 12) and action (UI 12).
// Phone and desktop read the same three parts in the same order; on a phone the whole bar is the link, a 44px target,
// like the Wire's chips. The line keeps its place while it reads, so nothing shifts when the count lands.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { useIsMobile } from "./useIsMobile";
import { wireCard, wireLabel, WIRE_TYPE } from "./TheWire";

const WIRE_URL = "https://og.nexustradinglabs.com/intel/wire";

// Said on hover, in plain words. Local on purpose: BAR_LINE in wirePipeline.mjs stays as it is.
const BAR_HOVER = "How each strategy is doing so far. Only the cleared ones are a claim.";
const BAR_LABEL = "How the strategies are doing";
const BAR_LINK = "See the full record";

type Pipeline = { counts: { cleared: number; lead: number; testing: number }; line: string } | null;

export function LabPipelineBar() {
  const isMobile = useIsMobile();
  const [pipeline, setPipeline] = useState<Pipeline | undefined>(undefined); // undefined = reading, null = unread
  useEffect(() => {
    let alive = true;
    const load = () => sharedJson(WIRE_URL)
      .then((j: { pipeline?: Pipeline } | null) => { if (alive) setPipeline(j && j.pipeline ? j.pipeline : null); })
      .catch(() => { if (alive) setPipeline(null); });
    load();
    const iv = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(iv); };
  }, []);

  const line = pipeline === undefined ? "reading…" : pipeline ? pipeline.line : "unread right now";
  const lineStyle: React.CSSProperties = { fontFamily: MONO, fontSize: WIRE_TYPE.small, lineHeight: 1.4, color: pipeline ? C.text.bright : C.text.muted, fontVariantNumeric: "tabular-nums" };
  const frame: React.CSSProperties = { ...wireCard, paddingTop: 10, paddingBottom: 10, marginBottom: 12 };

  // Phone: the whole bar is the link (a 44px target); the label sits over the line, the arrow on the right.
  if (isMobile) {
    return (
      <nav aria-label={BAR_LABEL} title={BAR_HOVER} style={{ marginBottom: 12 }}>
        <Link to="/proof" aria-label={`${BAR_LABEL}: ${line}. ${BAR_LINK}`} style={{
          ...frame, marginBottom: 0, display: "flex", alignItems: "center", gap: 8, minHeight: 44, boxSizing: "border-box", textDecoration: "none",
        }}>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ ...wireLabel, display: "block" }}>{BAR_LABEL}</span>
            <span style={{ ...lineStyle, display: "block", marginTop: 4 }}>{line}</span>
          </span>
          <span aria-hidden="true" style={{ fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog }}>→</span>
        </Link>
      </nav>
    );
  }
  return (
    <nav aria-label={BAR_LABEL} title={BAR_HOVER} style={{
      ...frame, display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "4px 16px",
    }}>
      <span style={wireLabel}>{BAR_LABEL}</span>
      <span style={lineStyle}>{line}</span>
      <Link to="/proof" style={{ marginLeft: "auto", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog, whiteSpace: "nowrap", textDecoration: "none" }}>{BAR_LINK} →</Link>
    </nav>
  );
}

export default LabPipelineBar;
