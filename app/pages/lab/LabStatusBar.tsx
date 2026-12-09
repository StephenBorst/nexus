// ONE status bar under the Lab header: the market regime on the left, the strategies' summary on the right
// ("0 cleared · 2 leads · 15 still testing", the line /proof prints, served by /intel/wire `pipeline`), on a single rule.
// The PAPER OPEN chips left this bar (borst 2026-12-06, the Lab synthesis pass): open paper runs have ONE home, the Hero
// Table. Both reads keep their own shared requests (sharedJson). Nothing graded, ink only. Renders nothing while both are
// unread / reading.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { terminalStrip } from "@/lib/pageShell.mjs";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { useIsMobile } from "./useIsMobile";
import { useRegime, RegimeText } from "./RegimeLine";

const WIRE_URL = "https://og.nexustradinglabs.com/intel/wire";
type Pipeline = { line: string } | null;

export function usePipelineLine() {
  const [p, setP] = useState<Pipeline | undefined>(undefined); // undefined = reading, null = unread
  useEffect(() => {
    let alive = true;
    const load = () => sharedJson(WIRE_URL)
      .then((j: { pipeline?: Pipeline } | null) => { if (alive) setP(j && j.pipeline ? j.pipeline : null); })
      .catch(() => { if (alive) setP(null); });
    load();
    const iv = setInterval(load, 60_000);
    return () => { alive = false; clearInterval(iv); };
  }, []);
  return p;
}

export function LabStatusBar() {
  const isMobile = useIsMobile();
  const regime = useRegime();
  const pipeline = usePipelineLine();
  if (regime === undefined && pipeline === undefined) return null;
  const line = pipeline === undefined ? "reading…" : pipeline ? pipeline.line : "strategies unread right now";
  return (
    <div style={{ borderBottom: `1px solid ${C.border}` }}>
      <div style={{
        ...terminalStrip(isMobile, { top: 6, bottom: 6 }),
        display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: isMobile ? "6px 12px" : "4px 24px",
      }}>
        <RegimeText r={regime} />
        <Link to="/proof" title="How each strategy is doing so far. Only the cleared ones are a claim."
          style={{ display: "inline-flex", alignItems: "baseline", gap: 8, minHeight: 32, alignContent: "center", textDecoration: "none", flexWrap: "wrap" }}>
          <span style={{ fontFamily: MONO, fontSize: 12, color: pipeline ? C.text.bright : C.text.muted, fontVariantNumeric: "tabular-nums" }}>{line}</span>
          <span style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, whiteSpace: "nowrap" }}>Full record <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></span>
        </Link>
      </div>
    </div>
  );
}

export default LabStatusBar;
