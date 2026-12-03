// The Lab's pipeline bar (borst 2026-11-29, "make the Lab Wire the home"): one thin line at the top of Lab home that
// matches /proof exactly: "0 cleared · 2 leads · 15 still testing". Served by GET /intel/wire (`pipeline`, computed with
// /proof's own boardGroups + statusCounts + paper verdicts + locks: app/lib/wirePipeline.mjs), read through sharedJson so
// it shares the Wire's own request. Unread says so; never a guess. Display only.
// Plain-language words (borst 2026-12-02): the label, the link and the hover text only. The count line itself is served
// and shared with /proof, so it is left as is.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { useIsMobile } from "./useIsMobile";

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
  const lineStyle = { fontFamily: MONO, fontSize: 12.5, color: pipeline ? C.text.bright : C.text.muted, fontVariantNumeric: "tabular-nums" } as const;
  const box = { border: `1px solid ${C.border}`, borderRadius: 8, background: C.surfaceAlt } as const;

  // Phone: the whole bar is the link, one line, so nothing wraps under it.
  if (isMobile) {
    return (
      <nav aria-label={BAR_LABEL} title={BAR_HOVER} style={{ marginBottom: 6 }}>
        <Link to="/proof" aria-label={`${BAR_LABEL}: ${line}. ${BAR_LINK}`} style={{
          ...box, display: "flex", alignItems: "center", gap: 8, padding: "7px 12px", textDecoration: "none",
        }}>
          <span style={{ ...lineStyle, fontSize: 12, flex: 1, minWidth: 0 }}>{line}</span>
          <span aria-hidden="true" style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>→</span>
        </Link>
      </nav>
    );
  }
  return (
    <nav aria-label={BAR_LABEL} title={BAR_HOVER} style={{
      ...box, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 16px", padding: "8px 14px", marginBottom: 12,
    }}>
      <span style={{ fontFamily: UI, fontSize: 12.5, color: C.text.muted }}>{BAR_LABEL}</span>
      <span style={lineStyle}>{line}</span>
      <Link to="/proof" style={{ marginLeft: "auto", fontFamily: UI, fontSize: 12.5, color: C.text.fog, whiteSpace: "nowrap" }}>{BAR_LINK} →</Link>
    </nav>
  );
}

export default LabPipelineBar;
