// ── /proof/timeline — every dated change to every registered read, newest first ───────────────────────────────────────
// borst 2026-11-29: the public timeline. Built only from records already in the repo (rules app/lib/pipelineTimeline.mjs):
// the daily watcher's recorded history (app/lib/pipelineHistory.mjs, generated), each registration, each own paper wallet
// recorded on the pipeline, each own 30-trade judgment page signed, and the signed rule pages. No request: the page is
// the record as committed. `?read=<axis>` shows one read. Facts in ink: no grade, no ranking, no green or red.

import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { C } from "@/config/theme";
import { PageMeta } from "@/components/PageMeta";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { PIPELINE_HISTORY } from "@/lib/pipelineHistory.mjs";
import { timelineRows, TIMELINE_LINE, HISTORY_FROM } from "@/lib/pipelineTimeline.mjs";
import { REGISTERED_READS } from "@/lib/readPipeline.mjs";
import { PAPER_WALLET_RECORDS } from "@/lib/pipelineRecords.mjs";
import { PAPER_JUDGMENTS } from "@/lib/paperJudge.mjs";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;
const REPO = "https://github.com/StephenBorst/nexus/blob/main/";

type Row = { at: string; read: string | null; kind: string; line: string; doc?: string };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export default function TimelinePage() {
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const only = params.get("read");
  const all = useMemo(() => timelineRows({
    history: PIPELINE_HISTORY as unknown as object[], reads: REGISTERED_READS as unknown as { axis: string; registeredAt?: string }[],
    walletRecords: PAPER_WALLET_RECORDS as Record<string, { at?: string; wallet?: string }>,
    judgments: PAPER_JUDGMENTS as Record<string, { signedAt?: string; signature?: string; house?: boolean }>,
  }) as Row[], []);
  const reads = useMemo(() => [...new Set(all.map((r) => r.read).filter((x): x is string => !!x))].sort(), [all]);
  const known = !only || reads.includes(only);
  const rows = only ? all.filter((r) => r.read === only) : all;
  const days: [string, Row[]][] = [];
  for (const r of rows) {
    const d = day(r.at);
    const g = days.find(([k]) => k === d);
    if (g) g[1].push(r); else days.push([d, [r]]);
  }
  const pad = isMobile ? 16 : 32;

  return (
    <main style={{ maxWidth: 920, margin: "0 auto", padding: `${isMobile ? 24 : 48}px ${pad}px 64px`, fontFamily: UI, color: BRIGHT }}>
      <PageMeta title="The timeline" description={TIMELINE_LINE} />
      <div style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.2em", textTransform: "uppercase", color: FOG, marginBottom: 12 }}>
        <Link to="/proof" style={{ color: FOG, textDecoration: "none" }}>The proof</Link> · The timeline
      </div>
      <h1 style={{ margin: 0, fontSize: isMobile ? 28 : 40, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.1 }}>
        {only ? `${only}, dated.` : "The timeline."}
      </h1>
      <p style={{ margin: "12px 0 0", fontSize: 15, lineHeight: 1.6, color: FOG, maxWidth: 680 }}>{TIMELINE_LINE}</p>
      <p style={{ margin: "8px 0 0", fontSize: 13, lineHeight: 1.5, color: MUTED, maxWidth: 680 }}>
        The watcher’s record starts {day(HISTORY_FROM)}. Reads registered before that have their registration here, but no
        recorded moves before it. A stage move is dated by the scoreboard build the watcher read, so it happened between that
        build and the one before.
      </p>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", margin: "20px 0 4px" }}>
        <label htmlFor="tl-read" style={{ fontFamily: MONO, fontSize: 11, color: FOG }}>Read</label>
        <select id="tl-read" value={only || ""} onChange={(e) => setParams(e.target.value ? { read: e.target.value } : {})}
          style={{ background: C.surface, color: BRIGHT, border: `1px solid ${C.border}`, borderRadius: 6, padding: "6px 8px", fontFamily: MONO, fontSize: 12, maxWidth: "100%" }}>
          <option value="">Every read</option>
          {reads.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        {only && known && <Link to={`/proof/paper/${encodeURIComponent(only)}`} style={{ fontFamily: UI, fontSize: 13, color: FOG }}>Its paper run →</Link>}
      </div>

      {!known && <p style={{ marginTop: 20, fontSize: 15, color: FOG }}>No recorded read named “{only}”.</p>}
      {known && rows.length === 0 && <p style={{ marginTop: 20, fontSize: 15, color: FOG }}>Nothing recorded for this read yet.</p>}

      {days.map(([d, list]) => (
        <section key={d} style={{ marginTop: 24 }}>
          <h2 style={{ margin: "0 0 8px", fontFamily: MONO, fontSize: 12, fontWeight: 500, letterSpacing: "0.06em", color: FOG }}>{d}</h2>
          <div style={{ display: "grid", gap: 0, borderTop: `1px solid ${C.border}` }}>
            {list.map((r, i) => (
              <div key={`${r.kind}-${r.read}-${i}`} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "200px 1fr", gap: isMobile ? 2 : 14, padding: "10px 0", borderBottom: `1px solid ${C.border}` }}>
                <span style={{ fontFamily: MONO, fontSize: 12.5, color: r.read ? BRIGHT : FOG, overflowWrap: "anywhere" }}>
                  {r.read
                    ? <Link to={`/proof/timeline?read=${encodeURIComponent(r.read)}`} style={{ color: BRIGHT, textDecoration: "none" }}>{r.read}</Link>
                    : "Every read"}
                </span>
                <span style={{ fontSize: 14, lineHeight: 1.5, color: BRIGHT, overflowWrap: "anywhere" }}>
                  {r.line}
                  {r.doc && <> <a href={`${REPO}${r.doc}`} target="_blank" rel="noopener noreferrer" style={{ color: FOG, fontSize: 13 }}>The page →</a></>}
                </span>
              </div>
            ))}
          </div>
        </section>
      ))}

      <p style={{ marginTop: 32, fontSize: 13, color: MUTED, lineHeight: 1.5 }}>
        <Link to="/proof/graveyard" style={{ color: FOG }}>The graveyard</Link> lists what failed or fell back as it stands today.
        This page lists every change, in order.
      </p>
    </main>
  );
}
