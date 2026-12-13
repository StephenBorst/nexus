// ── /proof/timeline — every dated change to every registered read, newest first ───────────────────────────────────────
// borst 2026-11-29: the public timeline. Built only from records already in the repo (rules app/lib/pipelineTimeline.mjs):
// the daily watcher's recorded history (app/lib/pipelineHistory.mjs, generated), each registration, each own paper wallet
// recorded on the pipeline, each own 30-trade judgment page signed, and the signed rule pages. No request: the page is
// the record as committed. `?read=<axis>` shows one read, `?kind=<filter>` one kind of change (stage moves, locks,
// failing, signed pages). Months can be jumped to. Every row carries its receipt: that date’s git commits on the file
// that recorded it (+ the page and its history for a signed page). Facts in ink: no grade, no ranking, no green or red.

import { ArrowRight as LxArrowRight } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { C } from "@/config/theme";
import { PageMeta } from "@/components/PageMeta";
import { Pill } from "@/components/ui";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { PIPELINE_HISTORY } from "@/lib/pipelineHistory.mjs";
import { timelineRows, TIMELINE_LINE, HISTORY_FROM, TIMELINE_FILTERS, filterRows, groupRows, receiptsFor } from "@/lib/pipelineTimeline.mjs";
import { REGISTERED_READS } from "@/lib/readPipeline.mjs";
import { PAPER_WALLET_RECORDS } from "@/lib/pipelineRecords.mjs";
import { PAPER_JUDGMENTS } from "@/lib/paperJudge.mjs";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;

type Row = { at: string; read: string | null; kind: string; line: string; doc?: string | null; scope?: string };

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const jump = (month: string) => document.getElementById(`m-${month}`)?.scrollIntoView({ behavior: "smooth", block: "start" });

export default function TimelinePage() {
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const only = params.get("read");
  const kindParam = params.get("kind");
  const kind = TIMELINE_FILTERS.some((f) => f.key === kindParam) ? (kindParam as string) : "all";
  const all = useMemo(() => timelineRows({
    history: PIPELINE_HISTORY as unknown as object[], reads: REGISTERED_READS as unknown as { axis: string; registeredAt?: string }[],
    walletRecords: PAPER_WALLET_RECORDS as Record<string, { at?: string; wallet?: string }>,
    judgments: PAPER_JUDGMENTS as Record<string, { signedAt?: string; signature?: string; house?: boolean }>,
  }) as Row[], []);
  const reads = useMemo(() => [...new Set(all.map((r) => r.read).filter((x): x is string => !!x))].sort(), [all]);
  const known = !only || reads.includes(only);
  const forRead = only ? all.filter((r) => r.read === only) : all;
  const rows = filterRows(forRead, kind) as Row[];
  const months = groupRows(rows) as { month: string; label: string; days: { day: string; rows: Row[] }[] }[];
  const pad = isMobile ? 16 : 32;
  const set = (next: { read?: string | null; kind?: string }) => {
    const r = next.read !== undefined ? next.read : only;
    const k = next.kind !== undefined ? next.kind : kind;
    const p: Record<string, string> = {};
    if (r) p.read = r;
    if (k && k !== "all") p.kind = k;
    setParams(p);
  };

  return (
    <main style={{ maxWidth: 920, margin: "0 auto", padding: `${isMobile ? 24 : 48}px ${pad}px 64px`, fontFamily: UI, color: BRIGHT }}>
      <PageMeta route="/proof/timeline" />
      <div style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.2em", textTransform: "uppercase", color: FOG, marginBottom: 12 }}>
        <Link to="/proof" style={{ color: FOG, textDecoration: "none" }}>The proof</Link> · The timeline
      </div>
      <h1 style={{ margin: 0, fontSize: isMobile ? 28 : 40, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1.1 }}>
        {only ? `${only}, dated.` : "The timeline."}
      </h1>
      <p style={{ margin: "12px 0 0", fontSize: 15, lineHeight: 1.6, color: FOG, maxWidth: 680 }}>{TIMELINE_LINE}</p>
      <p style={{ margin: "8px 0 0", fontSize: 13, lineHeight: 1.5, color: MUTED, maxWidth: 680 }}>
        The watcher’s record starts {dayLabel(HISTORY_FROM.slice(0, 10))}. Reads registered before that have their registration here, but no
        recorded moves before it. A stage move is dated by the scoreboard build the watcher read, so it happened between that
        build and the one before. Every row links its receipt in the public git history: that date’s commits on the file
        that recorded it (GitHub’s own date-filtered list), and for a signed page, the page and its history.
      </p>

      {/* Don't trust: verify. One standalone script checks the rules were applied to the published numbers
          (public/verify/pipeline.mjs). It says plainly what it can't check: the events behind the numbers. */}
      <div style={{ marginTop: 18, border: `1px solid ${C.border}`, borderRadius: 8, padding: "14px 16px", background: C.surface, maxWidth: 720 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: BRIGHT }}>Check it yourself</div>
        <p style={{ margin: "6px 0 10px", color: FOG, fontSize: 13, lineHeight: 1.6 }}>
          One script, no dependencies, public reads only. It checks the frozen bars against their signed page, re-runs the
          stage rule on every read’s published numbers, and replays every lock on this page against the lock rule. It
          doesn’t recount the events behind the numbers: those come from our own hourly recordings, which aren’t published
          as history. Read it before you run it.
        </p>
        <pre style={{ margin: 0, padding: "10px 12px", background: C.inset, border: `1px solid ${C.border}`, borderRadius: 6, fontFamily: MONO, fontSize: 12, lineHeight: 1.6, color: BRIGHT, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {`curl -sO https://trade.nexustradinglabs.com/verify/pipeline.mjs\nnode pipeline.mjs${only && known ? ` ${only}` : ""}`}
        </pre>
        <p style={{ margin: "8px 0 0", color: MUTED, fontSize: 12, lineHeight: 1.5 }}>
          Node 18 or newer. It reads the board and this repo, and exits 1 on any disagreement.{" "}
          <a href="https://github.com/StephenBorst/nexus/blob/main/public/verify/pipeline.mjs" target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>The source</a>
        </p>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", margin: "20px 0 0" }}>
        <label htmlFor="tl-read" style={{ fontFamily: MONO, fontSize: 11, color: FOG }}>Read</label>
        <select id="tl-read" value={only || ""} onChange={(e) => set({ read: e.target.value || null })}
          style={{ background: C.surface, color: BRIGHT, border: `1px solid ${C.border}`, borderRadius: 6, padding: "6px 8px", fontFamily: MONO, fontSize: 12, maxWidth: "100%" }}>
          <option value="">Every read</option>
          {reads.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        {only && known && <Link to={`/proof/paper/${encodeURIComponent(only)}`} style={{ fontFamily: UI, fontSize: 13, color: FOG }}>Its paper run <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></Link>}
      </div>

      <div role="group" aria-label="Show" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
        {TIMELINE_FILTERS.map((f) => (
          <Pill key={f.key} size="sm" active={kind === f.key} onClick={() => set({ kind: f.key })}>
            {f.label} <span style={{ color: MUTED, marginLeft: 4 }}>{filterRows(forRead, f.key).length}</span>
          </Pill>
        ))}
      </div>

      {months.length > 1 && (
        <div role="group" aria-label="Jump to a month" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginTop: 10 }}>
          <span style={{ fontFamily: MONO, fontSize: 11, color: FOG, marginRight: 2 }}>Jump to</span>
          {months.map((m) => <Pill key={m.month} size="sm" onClick={() => jump(m.month)}>{m.label}</Pill>)}
        </div>
      )}

      {!known && <p style={{ marginTop: 20, fontSize: 15, color: FOG }}>No recorded read named “{only}”.</p>}
      {known && rows.length === 0 && <p style={{ marginTop: 20, fontSize: 15, color: FOG }}>Nothing of this kind recorded{only ? " for this read" : ""} yet.</p>}

      {months.map((m) => (
        <section key={m.month} id={`m-${m.month}`} style={{ marginTop: 28, scrollMarginTop: 72 }}>
          <h2 style={{ margin: 0, fontSize: isMobile ? 20 : 24, fontWeight: 600, letterSpacing: "-0.02em" }}>{m.label}</h2>
          {m.days.map((d) => (
            <div key={d.day} style={{ marginTop: 16 }}>
              <h3 style={{ margin: "0 0 8px", fontFamily: MONO, fontSize: 12, fontWeight: 500, letterSpacing: "0.06em", color: FOG }}>{dayLabel(d.day)}</h3>
              <div style={{ display: "grid", gap: 0, borderTop: `1px solid ${C.border}` }}>
                {d.rows.map((r, i) => {
                  const receipts = receiptsFor(r);
                  return (
                    <div key={`${r.kind}-${r.read}-${i}`} style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "200px 1fr", gap: isMobile ? 2 : 14, padding: "10px 0", borderBottom: `1px solid ${C.border}` }}>
                      <span style={{ fontFamily: MONO, fontSize: 12.5, color: r.read ? BRIGHT : FOG, overflowWrap: "anywhere" }}>
                        {r.read
                          ? <Link to={`/proof/timeline?read=${encodeURIComponent(r.read)}`} style={{ color: BRIGHT, textDecoration: "none" }}>{r.read}</Link>
                          : (r.scope || "Every read")}
                      </span>
                      <span style={{ fontSize: 14, lineHeight: 1.5, color: BRIGHT, overflowWrap: "anywhere" }}>
                        {r.line}
                        {receipts.length > 0 && (
                          <span style={{ display: "block", marginTop: 3, fontSize: 12.5, color: FOG }}>
                            {receipts.map((x, j) => (
                              <span key={x.href}>
                                {j > 0 && " · "}
                                <a href={x.href} target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>{x.label} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></a>
                              </span>
                            ))}
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      ))}

      <p style={{ marginTop: 32, fontSize: 13, color: MUTED, lineHeight: 1.5 }}>
        <Link to="/proof/graveyard" style={{ color: FOG }}>The graveyard</Link> lists what failed or fell back as it stands today.
        This page lists every change, in order.
      </p>
    </main>
  );
}
