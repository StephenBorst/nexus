// ◆ The Lab pulse: a thin strip on Trade and Spot → /proof.
//   "LAB · PEOPLE 2 open · last graded 21d ago · OUR ENGINES 0 open · 11 graded this week · See the record →"
// The point is the graded loop on the first screen a trader sees. Counts come from GET /calls/pulse
// (lab-api routes-pulse.mjs, rule app/lib/callPulse.mjs): people and our engine callers counted APART,
// never blended (borst, 2026-11-05); no copies, no house callers. Real numbers always; a quiet week reads
// "last graded 21d ago" instead of a bare 0. Unreadable = no numbers, just the method line. No wallet,
// no key, no money: a link and a GET. `trailing` (Trade only) = the "post your position as a call"
// button, a sibling of the link (never nested inside it). `paper` (Trade only, 2026-12-06) = the coin's paper line as
// a second segment of the SAME bar, so Trade carries one Lab strip, not two.
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { pulseLine } from "@/lib/callPulse.mjs";
import { LAB_STRIP_ROW_H } from "@/lib/labReserve.mjs";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { C, MONO, UI } from "@/config/theme";

const PULSE_URL = "https://og.nexustradinglabs.com/calls/pulse";
const REFRESH_MS = 5 * 60000;

interface Block { open: number; gradedWeek: number; last: { at: number } | null }
interface Pulse extends Block { engines?: Block }

export default function LabPulseChip({ trailing, paper }: { trailing?: ReactNode; paper?: ReactNode } = {}) {
  const isMobile = useIsMobile();
  const [pulse, setPulse] = useState<Pulse | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const r = await fetch(PULSE_URL);
        const j = r.ok ? await r.json() : null;
        if (alive && j && j.ok) setPulse(j as Pulse);
      } catch { /* keep the last good read; the line falls back on its own */ }
    };
    load();
    const iv = setInterval(load, REFRESH_MS);
    return () => { alive = false; clearInterval(iv); };
  }, []);

  const { segments, title } = pulseLine(pulse);
  const dot = <span style={{ color: C.text.muted }}>·</span>;

  const counts = segments ? segments.map((s, i) => (
    <span key={s.label} style={{ display: "flex", alignItems: "baseline", gap: isMobile ? 5 : 6, minWidth: 0, flexShrink: isMobile ? 0 : 1, overflow: "hidden", textOverflow: "ellipsis" }}>
      {isMobile && !i ? null : dot}
      <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: isMobile ? "0.04em" : "0.1em", color: C.text.muted, textTransform: "uppercase", flexShrink: 0 }}>{isMobile && s.label === "Our engines" ? "Engines" : s.label}</span>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{isMobile ? s.short : s.text}</span>
    </span>
  )) : <span style={{ display: "flex", gap: 8, flexShrink: isMobile ? 0 : 1 }}>{dot}<span>every call scored from public price</span></span>;

  return (
    // A phone stacks fixed rows (LAB_STRIP_ROW_H): the record, then on Trade the paper line + the call button. A row never
    // wraps and never grows with its data; a line too long for the screen scrolls sideways whole, like the market strip below.
    <div style={{ display: "flex", flexWrap: isMobile ? "wrap" : "nowrap", alignItems: "stretch", background: C.surfaceAlt, borderBottom: `1px solid ${C.border}`, height: isMobile ? "auto" : 28 }}>
    <Link
      to="/proof"
      title={title}
      aria-label={segments ? `Lab. ${segments.map((s) => `${s.label}: ${s.text}`).join(". ")}. See the record.` : "Lab. Every call is scored from public price. See the record."}
      style={{
        display: "flex", alignItems: "center", gap: 8, flex: isMobile ? "1 1 100%" : 1, minWidth: 0, height: isMobile ? LAB_STRIP_ROW_H : undefined,
        padding: isMobile ? "0 12px" : "0 16px", fontFamily: UI, fontSize: 12,
        color: C.text.fog, textDecoration: "none", whiteSpace: "nowrap", overflow: "hidden",
      }}
    >
      <span style={{ fontFamily: MONO, fontSize: 11, color: C.text.bright, letterSpacing: "0.12em", fontWeight: 600, flexShrink: 0 }}>LAB</span>
      {isMobile ? (
        <span className="nx-noscrollbar" style={{ display: "flex", alignItems: "baseline", gap: 6, flex: 1, minWidth: 0, overflowX: "auto", overflowY: "hidden" }}>
          {counts}
        </span>
      ) : counts}
      <span style={{ marginLeft: "auto", color: C.text.muted, flexShrink: 0 }}>{isMobile ? "→" : "See the record →"}</span>
    </Link>
    {/* Trade only: this coin's paper line, a sibling of the link (a button never nests inside it). */}
    {paper}
    {trailing}
    </div>
  );
}
