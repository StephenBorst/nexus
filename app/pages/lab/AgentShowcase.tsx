// The Trading Agent tab before a wallet connects: live proof first (borst 2026-11-21). Rules app/lib/agentShowcase.mjs.
// Every registered read runs its own paper agent in public; shown as trade COUNTS (what each made is on /proof). Plus whether live
// entries are open platform-wide and how many live agents publish now. Each row opens the read's public paper page.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { L as C, MONO, UI, LAB_SIGNAL as SIGNAL } from "@/config/theme";
import { useLabSnapshot } from "@/hooks/useLabSnapshot";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { useStory, toneInk } from "@/components/MarketStory";
import { paperRows, publicShowcaseRows, haltLine, liveLine, runsSummary, readLabels } from "@/lib/agentShowcase.mjs";
import { useIsMobile } from "./useIsMobile";
import { SideWords } from "@/components/SideWords";

const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG;

type Rows = ReturnType<typeof paperRows>;

export function AgentShowcase() {
  const isMobile = useIsMobile();
  const [all, setAll] = useState(false);
  // One request (Live Spine S3, GET /lab/snapshot): the paper counts, the board's names for any read with no paper agent,
  // the live-entry switch and the live agents, refreshed while the tab shows. A part that didn't read says "unread".
  const { snap, entry, everyMs, part } = useLabSnapshot();
  const { story } = useStory();
  const counts = part<{ runs?: object }>("counts");
  const board = part<object>("board");
  const runs = useMemo<Rows | null>(() => (counts === undefined ? null : paperRows(counts as never, undefined, readLabels(board))), [counts, board]);
  const ranked = useMemo(() => (runs ? publicShowcaseRows(runs.rows, story?.board?.rows) : []), [runs, story]);
  const halt = snap === undefined ? null : haltLine(part("halt") as never);
  const live = snap === undefined ? null : liveLine(part("live") as never);

  const shown = all ? ranked : ranked.slice(0, 8);
  return (
    <div className="nx-show" style={{ border: `1px solid ${C.border}`, borderRadius: 12, background: C.surfaceAlt, padding: isMobile ? "14px 14px 10px" : "18px 20px 12px", marginTop: 8 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.18em", color: MUTED }}>RUNNING NOW · IN PUBLIC</div>
        <Link to="/proof" style={{ fontFamily: UI, fontSize: 12.5, color: FOG, textDecoration: "none" }}>What each one made <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></Link>
      </div>
      <div style={{ fontFamily: UI, fontSize: 16, color: BRIGHT, fontWeight: 600, marginTop: 8, lineHeight: 1.35 }}>
        The same agent you’d run, running every one of our strategies on paper.
      </div>
      <div style={{ fontFamily: UI, fontSize: 12.5, color: FOG, marginTop: 4, lineHeight: 1.55 }}>
        {runs ? runsSummary(runs) : "Reading the paper runs…"}
      </div>

      <div style={{ marginTop: 12 }}>
        {shown.map((r) => (
          <Link key={r.id} className="nx-show-row" to={`/proof/paper/${r.id}`} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", alignItems: "center", gap: 12, padding: "9px 0", borderTop: `1px solid ${C.border}`, textDecoration: "none", minHeight: 44 }}>
            <span style={{ minWidth: 0, display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span className="nx-show-title" style={{ fontFamily: UI, fontSize: 13.5, color: BRIGHT, overflowWrap: "anywhere" }}><SideWords text={r.title} /></span>
              {r.open && <span style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.08em", color: BRIGHT, border: `1px solid ${C.borderStrong}`, borderRadius: 9999, padding: "1px 8px", whiteSpace: "nowrap" }}>TRADE OPEN</span>}
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
              <span style={{ display: "grid", justifyItems: "end", gap: 2, fontFamily: MONO, fontVariantNumeric: "tabular-nums", lineHeight: 1.2, textAlign: "right", whiteSpace: "nowrap", minWidth: 74 }}>
                <span className="nx-show-win" style={{ fontSize: 12, fontWeight: 600, color: r.winText === "—" ? MUTED : BRIGHT }}>{r.winText}</span>
                <span className="nx-show-net" style={{ fontSize: 11.5, color: r.net == null ? MUTED : toneInk(r.netTone) }}>
                  {r.netText}{r.rText ? ` · ${r.rText}` : ""}
                </span>
              </span>
              <span aria-hidden style={{ color: MUTED }}><LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 2, flexShrink: 0 }} /></span>
            </span>
          </Link>
        ))}
        {ranked.length > 8 && (
          <button type="button" onClick={() => setAll((v) => !v)} style={{ background: "none", border: "none", padding: "8px 0", minHeight: 36, cursor: "pointer", fontFamily: UI, fontSize: 12.5, color: FOG }}>
            {all ? "Show fewer ↑" : `Show all ${ranked.length} ↓`}
          </button>
        )}
      </div>

      <div style={{ borderTop: `1px solid ${C.border}`, marginTop: 4, paddingTop: 10, display: "flex", flexDirection: "column", gap: 4 }}>
        {halt && <div style={{ fontFamily: UI, fontSize: 12.5, color: halt.paused ? SIGNAL.watch : FOG, lineHeight: 1.5 }}>{halt.text}</div>}
        {live && <div style={{ fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.5 }}>{live}</div>}
        <FeedAgeLine entry={entry} everyMs={everyMs} unreadText="Retrying on its own, and when you come back to this tab." />
      </div>
    </div>
  );
}
