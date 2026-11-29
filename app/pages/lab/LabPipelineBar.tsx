// The Lab's pipeline bar (borst 2026-11-29, "make the Lab Wire the home"): one thin line at the top of Lab home that
// matches /proof exactly: "0 cleared · 2 leads · 15 still testing". Served by GET /intel/wire (`pipeline`, computed with
// /proof's own boardGroups + statusCounts + paper verdicts + locks: app/lib/wirePipeline.mjs), read through sharedJson so
// it shares the Wire's own request. Unread says so; never a guess. Display only.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { BAR_LINE } from "@/lib/wirePipeline.mjs";
import { useIsMobile } from "./useIsMobile";

const WIRE_URL = "https://og.nexustradinglabs.com/intel/wire";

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
      <nav aria-label="Where the reads stand" title={BAR_LINE} style={{ marginBottom: 6 }}>
        <Link to="/proof" aria-label={`The pipeline: ${line}. Every read on /proof`} style={{
          ...box, display: "flex", alignItems: "center", gap: 8, padding: "7px 12px", textDecoration: "none",
        }}>
          <span style={{ ...lineStyle, fontSize: 12, flex: 1, minWidth: 0 }}>{line}</span>
          <span aria-hidden="true" style={{ fontFamily: UI, fontSize: 13, color: C.text.fog }}>→</span>
        </Link>
      </nav>
    );
  }
  return (
    <nav aria-label="Where the reads stand" title={BAR_LINE} style={{
      ...box, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 16px", padding: "8px 14px", marginBottom: 12,
    }}>
      <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.14em", color: C.text.muted }}>THE PIPELINE</span>
      <span style={lineStyle}>{line}</span>
      <Link to="/proof" style={{ marginLeft: "auto", fontFamily: UI, fontSize: 12.5, color: C.text.fog, whiteSpace: "nowrap" }}>Every read on /proof →</Link>
    </nav>
  );
}

export default LabPipelineBar;
