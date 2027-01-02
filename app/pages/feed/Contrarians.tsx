// ⚡ CONTRARIANS — who's right when they FADE the crowd.
// The caller-graph's sharpest signal: callers whose calls made AGAINST the merit-
// weighted consensus lean (at the moment they posted) actually paid. Graded from
// persisted stance snapshots joined to the same trustless first-touch outcome —
// gradeCall is never touched, this is attribution. Pure public read
// (GET /theses/contrarians), fail-soft, sparse until stance history accrues.
import { StripHead } from "@/components/ui/StripHead";
import { useEffect, useState } from "react";
import { pollWhileVisible } from "@/lib/visiblePoll.mjs";
import { useNavigate } from "react-router-dom";
import { pressKey } from "@/utils/a11y";

const API_BASE = "https://og.nexustradinglabs.com";

type MeritRank = { tier: string; title: string; glyph: string } | null;
type Row = {
  rank: number; wallet: string; displayName: string | null; meritRank: MeritRank;
  contrarianCalls: number; contrarianAvgR: number; contrarianWinRate: number | null;
  edge: number; score: number; withCrowdAvgR: number | null; withCrowdCalls: number;
};

const short = (w: string) => `${w.slice(0, 6)}…${w.slice(-4)}`;
const rStr = (n: number) => `${n >= 0 ? "+" : ""}${n}R`;

export default function Contrarians() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    let cancel = false;
    const load = () => fetch(`${API_BASE}/theses/contrarians`)
      .then((r) => r.json())
      .then((d) => { if (!cancel) setRows(Array.isArray(d?.contrarians) ? d.contrarians : []); })
      .catch(() => { if (!cancel) setRows([]); }); // fail-soft
    load();
    const stop = pollWhileVisible(load, 60000);
    return () => { cancel = true; stop(); };
  }, []);

  // Cold-start: nothing until stance history has accrued AND someone clears the
  // contrarian sample gate. An empty board is correct, not broken.
  if (!rows || rows.length === 0) return null;

  return (
    <div style={{ marginBottom: 24 }}>
      <StripHead title="Contrarians" sub="public record on calls made against the crowd's lean" />

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {rows.map((r) => (
          <div role="link" tabIndex={0} key={r.wallet} onClick={() => navigate(`/feed/trader/${r.wallet}`)} onKeyDown={pressKey(() => navigate(`/feed/trader/${r.wallet}`))} title="Open this caller's profile"
            style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", cursor: "pointer", background: "#121417", border: "1px solid #232327", borderRadius: 12, padding: "9px 12px", minWidth: 0, maxWidth: "100%", boxSizing: "border-box" }}>
            <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", width: 20, flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>#{r.rank}</span>
            {r.meritRank && r.meritRank.glyph !== "▪" && <span title={r.meritRank.title} style={{ fontSize: 10, color: "#ededf0", flexShrink: 0 }}>{r.meritRank.glyph}</span>}
            <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#ededf0", minWidth: 0, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", textDecoration: "underline", textDecorationColor: "#33333a" }}>{r.displayName || short(r.wallet)}</span>
            {/* The stat block may shrink (minWidth: 0, no flexShrink: 0) and wraps onto its own line on a phone;
                each stat wraps its own text (overflowWrap) so nothing runs past the card's right edge. */}
            <span style={{ marginLeft: "auto", display: "flex", alignItems: "baseline", justifyContent: "flex-end", gap: 12, flexWrap: "wrap", rowGap: 2, minWidth: 0, maxWidth: "100%" }}>
              <span title="average R on calls made against the crowd's lean" style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#ededf0", minWidth: 0, overflowWrap: "anywhere", fontVariantNumeric: "tabular-nums" }}>
                {rStr(r.contrarianAvgR)} <span style={{ color: "#a1a1aa" }}>· {r.contrarianCalls} against the crowd{r.contrarianWinRate != null ? ` · ${r.contrarianWinRate}%` : ""}</span>
              </span>
              <span title="average R against the crowd minus average R with it" style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa", minWidth: 0, overflowWrap: "anywhere", fontVariantNumeric: "tabular-nums" }}>
                {rStr(r.edge)} vs with the crowd{r.withCrowdCalls ? ` (${r.withCrowdCalls})` : ""}
              </span>
            </span>
          </div>
        ))}
      </div>
      <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", marginTop: 8, lineHeight: 1.5 }}>
        A call is contrarian if it opposed the merit-weighted consensus lean that preceded it. Ordered by that average R, pulled toward zero for few calls; only net-positive records are listed. Settled like every call; a small sample, not an edge.
      </div>
    </div>
  );
}
