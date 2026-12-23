// Each engine's recorded first 30 trades, as plain data (borst 2026-12-22: "keep them honestly visible"). Live from
// GET /signals/paper-verdicts, so a new one shows on its own; none is ever typed here (openBoardView.mjs first30Rows).
import { Link } from "react-router-dom";
import { C, MONO, UI } from "@/config/theme";
import { useStory, toneInk, type Tone } from "@/components/MarketStory";
import { FIRST30_NOTE, FIRST30_TITLE, first30Rows } from "@/lib/openBoardView.mjs";
import type { Judgment } from "@/hooks/usePaperJudgments";

export default function First30({ judgments }: { judgments: Record<string, Judgment> }) {
  const { story } = useStory();
  const name = (axis: string) => story?.board?.rows.find((r) => r.axis === axis)?.name ?? axis;
  const rows = first30Rows(judgments);
  if (!rows.length) return null;
  return (
    <section aria-labelledby="first-30" style={{ marginTop: 28 }}>
      <h2 id="first-30" style={{ margin: 0, fontFamily: UI, fontSize: 18, fontWeight: 600, letterSpacing: "-0.02em", color: C.text.bright }}>{FIRST30_TITLE}</h2>
      <p style={{ margin: "4px 0 6px", fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.fog, maxWidth: 720 }}>{FIRST30_NOTE}</p>
      {rows.map((r) => (
        <Link key={r.axis} to={`/proof/paper/${encodeURIComponent(r.axis)}`} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", columnGap: 14, alignItems: "center", minHeight: 44, padding: "6px 0", borderTop: `1px solid ${C.border}`, textDecoration: "none", fontFamily: UI, fontSize: 13, color: C.text.fog }}>
          <span style={{ minWidth: 0 }}>{name(r.axis)}</span>
          <span style={{ textAlign: "right", fontFamily: MONO, fontSize: 12, whiteSpace: "nowrap" }}><span style={{ color: toneInk(r.tone as Tone) }}>{r.avg} a trade</span> · {r.recorded} · {r.day}</span>
        </Link>
      ))}
    </section>
  );
}
