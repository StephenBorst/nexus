// The Trading Agent tab before a wallet connects: live proof first (borst 2026-11-21). Rules app/lib/agentShowcase.mjs.
// Every registered read runs its own paper agent in public; shown as trade COUNTS (what each made is on /proof). Plus whether live
// entries are open platform-wide and how many live agents publish now. Each row opens the read's public paper page.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { L as C, MONO, UI, SIGNAL } from "@/config/theme";
import { useLabSnapshot } from "@/hooks/useLabSnapshot";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { paperRows, haltLine, liveLine, runsSummary, readLabels } from "@/lib/agentShowcase.mjs";
import { useIsMobile } from "./useIsMobile";

const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;

type Rows = ReturnType<typeof paperRows>;

export function AgentShowcase() {
  const isMobile = useIsMobile();
  const [all, setAll] = useState(false);
  // One request (Live Spine S3, GET /lab/snapshot): the paper counts, the board's names for any read with no paper agent,
  // the live-entry switch and the live agents, refreshed while the tab shows. A part that didn't read says "unread".
  const { snap, entry, everyMs, part } = useLabSnapshot();
  const counts = part<{ runs?: object }>("counts");
  const board = part<object>("board");
  const runs = useMemo<Rows | null>(() => (counts === undefined ? null : paperRows(counts as never, undefined, readLabels(board))), [counts, board]);
  const halt = snap === undefined ? null : haltLine(part("halt") as never);
  const live = snap === undefined ? null : liveLine(part("live") as never);

  const shown = runs ? (all ? runs.rows : runs.rows.slice(0, 8)) : [];
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: 10, background: C.surfaceAlt, padding: isMobile ? "14px 14px 10px" : "18px 20px 12px", marginTop: 8 }}>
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
          <Link key={r.id} to={`/proof/paper/${r.id}`} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", alignItems: "center", gap: 12, padding: "9px 0", borderTop: `1px solid ${C.border}`, textDecoration: "none", minHeight: 40 }}>
            <span style={{ minWidth: 0 }}>
              <span style={{ fontFamily: UI, fontSize: 13.5, color: BRIGHT }}>{r.title}</span>
              {r.open && <span style={{ marginLeft: 8, fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.08em", color: BRIGHT, border: `1px solid ${C.borderStrong}`, borderRadius: 3, padding: "1px 5px" }}>TRADE OPEN</span>}
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontFamily: MONO, fontSize: 12, color: r.unread ? MUTED : FOG, whiteSpace: "nowrap", minWidth: 74, textAlign: "right" }}>
                {r.unread ? "unread" : `${r.count} trade${r.count === 1 ? "" : "s"}`}
              </span>
              <span aria-hidden style={{ color: MUTED }}><LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></span>
            </span>
          </Link>
        ))}
        {runs && runs.rows.length > 8 && (
          <button type="button" onClick={() => setAll((v) => !v)} style={{ background: "none", border: "none", padding: "8px 0", minHeight: 36, cursor: "pointer", fontFamily: UI, fontSize: 12.5, color: FOG }}>
            {all ? "Show fewer ↑" : `Show all ${runs.rows.length} ↓`}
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
