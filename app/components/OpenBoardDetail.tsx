// What a tap on the open board shows: each side on its own, since when, where to check it, how to start from its open trade,
// its whole signal record in one line (ReadBlock.tsx) and the wider stop tested beside it. Loaded with the first tap.
import { Link } from "react-router-dom";
import { C, UI } from "@/config/theme";
import { ReadBlock } from "@/components/ReadBlock";
import { WideStopSection } from "@/components/WideStopSection";
import type { BoardRow } from "@/components/MarketStory";
import { WIDE_STOP_READS } from "@/lib/wideStop.mjs";
import { YARDSTICK_IDS } from "@/lib/housePaper.mjs";
import { paperHref, callHref, bracketHref, regimeFacts } from "@/lib/callLink.mjs";
import { useRegime } from "@/pages/lab/RegimeLine";
import { canRunOnPaper } from "@/utils/agentPrefill";
import { SideWords } from "@/components/SideWords";

const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG;
const btn: React.CSSProperties = { display: "inline-flex", alignItems: "center", boxSizing: "border-box", minHeight: 36, padding: "0 14px", fontFamily: UI, fontSize: 13, color: BRIGHT, textDecoration: "none", border: `1px solid ${C.borderStrong}`, borderRadius: 6 };
const link: React.CSSProperties = { display: "inline-flex", alignItems: "center", minHeight: 32, color: FOG };

// `running` = "27 trades · running 42 days", for /proof's card, which no longer prints it (its table has the columns).
export default function OpenBoardDetail({ r, isMobile, notes = [], running }: { r: BoardRow; isMobile: boolean; notes?: string[]; running?: string }) {
  const regime = useRegime();
  const yard = (YARDSTICK_IDS as Record<string, string>)[r.axis];
  const side = r.openSide === "LONG" || r.openSide === "SHORT" ? r.openSide : null;
  // A side is only suggested: both screens ask for it, and read every live number again (callLink.mjs).
  const call = !yard && r.openCoin && side ? callHref({ market: r.openCoin, side, chosen: false, source: "proof", facts: regimeFacts(regime) }) : null;
  const bracket = !yard && r.openCoin && side ? bracketHref({ market: r.openCoin, source: "proof", read: r.axis }) : null;
  const facts = [r.what, ...r.sides, r.book?.line, [r.perTrade, r.since, running].filter(Boolean).join(" · "), r.leftOut, ...notes].filter(Boolean);
  return (
    <div style={{ display: "grid", gap: 10, padding: isMobile ? "2px 12px 14px" : "2px 14px 16px", fontFamily: UI, fontSize: 13, lineHeight: 1.5, color: FOG }}>
      <div>{facts.map((f) => <div key={f}><SideWords text={f} /></div>)}</div>
      {(call || bracket) && (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <span style={{ flexBasis: isMobile ? "100%" : undefined }}>Start from its open {r.openCoin} trade. You pick the side.</span>
          {call && <Link to={call} className="nx-btn" style={btn}>Call {r.openCoin}</Link>}
          {bracket && <Link to={bracket} className="nx-btn" style={btn}>Bracket {r.openCoin}</Link>}
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0 18px" }}>
        {yard ? <a href={`https://og.nexustradinglabs.com/agent/${yard}`} target="_blank" rel="noopener noreferrer" style={link}>Its raw record</a>
          : <><Link to={`/proof/paper/${encodeURIComponent(r.axis)}`} style={{ ...link, color: BRIGHT }}>Every trade it made</Link>
            {canRunOnPaper(r.axis) && paperHref(r.axis) && <Link to={paperHref(r.axis)!} style={link}>Run this on paper yourself</Link>}</>}
      </div>
      {!yard && <ReadBlock read={r.axis} size="compact" />}
      {!yard && WIDE_STOP_READS.includes(r.axis) && (
        <details>
          <summary style={{ cursor: "pointer", padding: "6px 0", color: MUTED }}>The same trades with a wider stop</summary>
          <WideStopSection read={r.axis} compact />
        </details>
      )}
    </div>
  );
}
