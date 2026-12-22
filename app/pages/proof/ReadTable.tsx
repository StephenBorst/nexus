// ── /proof's first view: every registered read as one row a trader already knows how to read (borst 2026-11-29) ───
// Read · Win rate · Net Record · Status. One set of numbers (every trade since the read was registered, the set its
// stage is computed on); win rate leads, the stage and the share of random entries beaten sit secondary. Net Record is
// avg R times trades (borst 2026-12-03: it replaces the Trades and Avg R columns; Status is the stage column, there is
// no second one). /proof's own order (Cleared → Leads → Still testing, failing last); a header tap re-sorts. A row
// opens its detail: the read block (stage, what it still needs, the one-liner), each side on its own, and the history
// it was picked on, labelled as not counted. Rules: app/lib/readTable.mjs (tested). Display only. Every percentage here
// is a WIN RATE and says so in full (borst 2026-12-02); a hit rate never appears in this table.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { C } from "@/config/theme";
import { pressKey } from "@/utils/a11y";
import { ReadBlock } from "@/components/ReadBlock";
import { WideStopSection } from "@/components/WideStopSection";
import { WIDE_STOP_READS } from "@/lib/wideStop.mjs";
import { PROMOTION_LOCKS } from "@/lib/promotionLocks.mjs";
import {
  readTableRows, sortRows, statusLine, statusNote, winCell, netRecordOf, netRecordCell, netRecordTip, sideLines, pickedOnLine, recordSample,
  COLUMNS, TABLE_TITLE, TABLE_NOTE, TABLE_CLAIM_LINE, DIRECTION_FILTERS, filterByDirection, readDirection,
  STATUS_FILTERS, filterByStatus, countByStatus, filterEmptyLine,
} from "@/lib/readTable.mjs";
import type { Scorecard, AxisRow } from "./SignalBoard";
import type { Judgment } from "@/hooks/usePaperJudgments";
import type { PaperCount } from "@/hooks/usePaperCounts";
import { paperCountLine, paperRun } from "@/lib/paperRun.mjs";
import { paperProgress } from "@/lib/paperProgress.mjs";
import { paperHref, callHref, bracketHref, regimeFacts } from "@/lib/callLink.mjs";
import { regimeFit } from "@/lib/trendCheck.mjs";
import { useRegime } from "@/pages/lab/RegimeLine";
import { canRunOnPaper } from "@/utils/agentPrefill";

const MONO = "var(--nx-font-mono)";
const UI = "var(--nx-font-ui, sans-serif)";
const { bright: BRIGHT, fog: FOG, muted: MUTED, faint: FAINT } = C.text;
const REPO = "https://github.com/StephenBorst/nexus/blob/main/";

type Row = ReturnType<typeof readTableRows> extends (infer R)[] | null ? R : never;
type SortKey = "status" | "read" | "winRate" | "netRecord";

// A row's small lines break only between their " · " pieces, never inside one ("7 / stop" alone on a line, 2026-12-04).
// A " · " piece stays whole only while it is short (KEEP_MAX chars, the Wire's fitUnits rule); a long one wraps at its spaces. Unbreakable
// long pieces ("Paper run (separate, judged at 30): 32 trades (the first 30 judged)", ~400 px) widened the phone row's grid track and
// pushed the stage pill off the right edge (phone QA 2026-12-15).
const KEEP_MAX = 26;
const Keep = ({ text }: { text: string }) => <>{text.split(" · ").map((piece, i) => <Fragment key={i}>{i ? " " : ""}<span style={piece.length <= KEEP_MAX ? { whiteSpace: "nowrap" } : undefined}>{i ? "· " : ""}{piece}</span></Fragment>)}</>;
const rTone = (v: number | null) => (v == null ? FAINT : v > 0 ? C.pos : v < 0 ? C.neg : FOG);

// "Paper →": jump from the public record to running this read on paper (the one link /lab?tab=agent&paper=<read>, a visitor's own
// run, never judged). Only for a read that can run on paper. A tap here never opens the row.
function PaperButton({ axis, full }: { axis: string; full?: boolean }) {
  const to = canRunOnPaper(axis) ? paperHref(axis) : null;
  if (!to) return <span aria-hidden="true" />;
  return (
    <Link to={to} title="Run this read on paper as your own run. Not judged, moves no stage." onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}
      className="nx-btn" style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box", minHeight: 32, padding: "0 12px", whiteSpace: "nowrap",
        fontFamily: UI, fontSize: 12.5, color: BRIGHT, textDecoration: "none", border: `1px solid ${C.borderStrong}`, borderRadius: 6,
        width: full ? "100%" : undefined,
      }}>Paper <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></Link>
  );
}

// The stage word as a pill: CLEARED wears the bone mark, every other stage is ink. Never green or red.
function StatusPill({ row }: { row: Row }) {
  const lit = row.cleared;
  return (
    <span title="Its stage on the pipeline. Only CLEARED is a claim." style={{
      display: "inline-block", flexShrink: 0, fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", whiteSpace: "nowrap",
      color: lit ? C.canvas : row.failing ? FOG : BRIGHT, background: lit ? C.accent : "transparent",
      border: `1px solid ${lit ? C.accent : row.failing ? C.border : C.borderStrong}`, borderRadius: 4, padding: "3px 7px",
    }}>{row.statusWord}</span>
  );
}

// A Link that reads as a button (UI font, ink border): Call / Bracket from a read's open paper trade.
const actionLink: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box", minHeight: 36, padding: "0 14px", whiteSpace: "nowrap",
  fontFamily: UI, fontSize: 13, color: BRIGHT, textDecoration: "none", border: `1px solid ${C.borderStrong}`, borderRadius: 6,
};

// Start from where this read's paper run is now (borst 2026-12-11, PR B): its open trade's coin, into the Thesis Engine
// (the side outlined, yours to tap) or the Bracket Ticket (no side until you pick one). The links carry only where you
// came from and what you saw; both screens re-read every live number on arrival. Never the read's name unless CLEARED
// (callLink.mjs startedFromLine; the ticket's own ticketFrame).
function StartFromRun({ row, paper, regime }: { row: Row; paper: PaperCount | undefined; regime: unknown }) {
  const coin = paper && !paper.unread ? paper.openCoin : null;
  const side = paper?.openSide === "LONG" || paper?.openSide === "SHORT" ? paper.openSide : null;
  if (!coin || !side) return null;
  const call = callHref({ market: coin, side, chosen: false, source: "proof", facts: { g: row.group, ...regimeFacts(regime) } });
  const bracket = bracketHref({ market: coin, source: "proof", read: row.axis });
  if (!call && !bracket) return null;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ fontFamily: UI, fontSize: 13, color: FOG, lineHeight: 1.5 }}>Its paper run holds a {side.toLowerCase()} on {coin} now. Start your own from there: you pick the side.</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {call && <Link to={call} className="nx-btn" style={actionLink} title="Opens the Thesis Engine on this coin. Live numbers are read again there.">Call {coin}</Link>}
        {bracket && <Link to={bracket} className="nx-btn" style={actionLink} title="Opens the Bracket Ticket on this coin, the house contract. You pick the side.">Bracket {coin}</Link>}
      </div>
    </div>
  );
}

function Detail({ row, axis, paper, isMobile, regime, dimWhy }: { row: Row; axis: AxisRow | null; paper: PaperCount | undefined; isMobile: boolean; regime: unknown; dimWhy: string | null }) {
  const sides = sideLines(axis) as { side: string; trades: number; text: string }[];
  const picked = pickedOnLine(axis);
  return (
    <div style={{ padding: isMobile ? "4px 0 16px" : "6px 12px 18px", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12 }}>
      <ReadBlock read={row.axis} size="compact" paper={paper && !paper.unread ? { count: paper.count, target: paper.target } : undefined} />
      {(row.trendLine || dimWhy) && (
        <div style={{ display: "grid", gap: 2, fontFamily: UI, fontSize: 12.5, color: FOG, lineHeight: 1.5 }}>
          {row.trendLine && <div>{row.trendLine}</div>}
          {dimWhy && <div style={{ color: MUTED }}>{dimWhy}</div>}
        </div>
      )}
      <StartFromRun row={row} paper={paper} regime={regime} />
      {sides.length > 0 && (
        <div style={{ display: "grid", gap: 4 }}>
          <div style={{ fontFamily: MONO, fontSize: 9.5, letterSpacing: "0.14em", textTransform: "uppercase", color: MUTED }}>Each side on its own</div>
          {sides.map((s) => <div key={s.side} style={{ fontFamily: UI, fontSize: 13, color: FOG, lineHeight: 1.5 }}>{s.text}</div>)}
        </div>
      )}
      {picked && <div style={{ fontFamily: UI, fontSize: 12.5, color: MUTED, lineHeight: 1.5 }}>{picked}</div>}
      {/* The wide stop (exit-wide-stop-prereg.md, signed 2026-12-11): read only once a row is opened (one request). */}
      {WIDE_STOP_READS.includes(row.axis) && <WideStopSection read={row.axis} compact />}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 18px", fontFamily: UI, fontSize: 13 }}>
        {/* Only a read with its own paper run has a run page (NY open drive has none: no dead link). Any read can still be
            run on paper as YOUR run (the Shelf's rule), so that link stands on canRunOnPaper. */}
        {(paper || paperRun(row.axis, null)) && <Link to={`/proof/paper/${encodeURIComponent(row.axis)}`} style={{ color: BRIGHT }}>Its paper run, trade by trade <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></Link>}
        {canRunOnPaper(row.axis) && paperHref(row.axis) && <Link to={paperHref(row.axis)!} style={{ color: FOG }}>Run this on paper <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></Link>}
        <Link to={`/proof/timeline?read=${encodeURIComponent(row.axis)}`} style={{ color: FOG }}>Every dated change <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></Link>
      </div>
    </div>
  );
}

// A hairline of how far a paper run is toward its judgment at 30 (PR 6). Monochrome, static, counts only: no R, no money, no
// colour. Only an active run draws one; an unread run, or one already at its target, draws nothing.
function PaperBar({ run, mt = 0 }: { run: PaperCount | undefined; mt?: number }) {
  const p = paperProgress(run);
  if (!p || p.done) return null;
  return (
    <span role="progressbar" aria-label="Paper run progress" aria-valuemin={0} aria-valuemax={p.target} aria-valuenow={p.count} aria-valuetext={p.label} title={p.label}
      style={{ display: "block", flex: "0 0 auto", width: 96, maxWidth: "100%", height: 2, marginTop: mt, borderRadius: 1, background: C.border, overflow: "hidden" }}>
      <span style={{ display: "block", width: `${p.pct}%`, height: "100%", background: FOG }} />
    </span>
  );
}

export default function ReadTable({ scorecard, judgments, paperCounts, counts, isMobile, onWords, embedded }: {
  scorecard: Scorecard | null; judgments: Record<string, Judgment>; paperCounts: Record<string, PaperCount>;
  counts: { cleared: number; lead: number; testing: number } | null; isMobile: boolean; onWords?: () => void;
  /** Inside the Lab's Proof tab (borst 2026-12-11): the Lab's status bar already prints the status line, so it isn't said twice. */
  embedded?: boolean;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "status", dir: "desc" });
  const [open, setOpen] = useState<string | null>(null);
  // The market regime now (the Lab bar's one request): carried as what-you-saw on Call, and the only input besides the
  // trend study's verdict that the row's dimming reads (regimeFit: armed by AGAINST_WORSE alone).
  const regimeNow = useRegime();
  const reg = regimeNow as { stale?: boolean; trend?: { state?: string | null } } | null | undefined;
  const btcTrend = reg && !reg.stale ? reg.trend?.state ?? null : null;
  // Direction filter (borst 2026-12-11): which side a read trades. It only drops rows; the order stays the board's (or the sort's).
  const [direction, setDirection] = useState("all");
  // Status filter (PR 6): the stage buckets the status line counts. Same rule as Direction: it only drops rows.
  const [status, setStatus] = useState("all");
  const base = useMemo(() => (scorecard && !scorecard.failed ? readTableRows(scorecard, { judgments, locks: PROMOTION_LOCKS }) as Row[] | null : null), [scorecard, judgments]);
  const rows = useMemo(() => (base ? filterByStatus(filterByDirection(sortRows(base, sort.key, sort.dir), direction), status) as Row[] : null), [base, sort, direction, status]);
  // The Status pills count within the chosen Direction, so a pill's number is what it would show.
  const statusN = useMemo(() => countByStatus(base ? filterByDirection(base, direction) : []), [base, direction]);
  const axes = useMemo(() => new Map((scorecard?.axes || []).map((a) => [a.name, a])), [scorecard]);
  const tap = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: key === "read" ? "asc" : "desc" }));
  const grid = "minmax(0, 1fr) 76px 150px 150px 92px"; // read · win rate · net record (+ its sample, one line) · status · paper action

  const head = (c: (typeof COLUMNS)[number], align: "left" | "right" = "right") => {
    const on = sort.key === c.key;
    return (
      <button key={c.key} type="button" title={"tip" in c ? c.tip : undefined} onClick={() => tap(c.key as SortKey)} aria-pressed={on}
        className="nx-btn" style={{ all: "unset", cursor: "pointer", textAlign: align, fontFamily: UI, fontSize: 12, color: on ? BRIGHT : MUTED, whiteSpace: "nowrap" }}>
        {c.label}{on && sort.key !== "status" ? (sort.dir === "desc" ? " ↓" : " ↑") : ""}
      </button>
    );
  };

  // The filter bar, one block on both layouts (kept under its old name so the Direction-pill pins stay). Status (PR 6)
  // then Direction. Both only drop rows. The active pill wears the silver rim (.nx-pill-silver owns its fill and border).
  const pill = (key: string, label: string, on: boolean, pick: () => void, n?: number) => (
    <button key={key} type="button" onClick={pick} aria-pressed={on} className={on ? "nx-pill-silver" : "nx-btn"}
      style={{ fontFamily: UI, fontSize: 12, color: on ? BRIGHT : FOG, background: on ? undefined : "transparent", border: on ? undefined : `1px solid ${C.border}`, borderRadius: 999, padding: "4px 10px", minHeight: 28, cursor: "pointer", whiteSpace: "nowrap" }}>
      {label}{n != null && <span style={{ marginLeft: 5, fontFamily: MONO, fontSize: 11, color: on ? FOG : MUTED }}>{n}</span>}
    </button>
  );
  const dirPills = (
    <div style={{ display: "flex", flexWrap: "wrap", gap: isMobile ? 8 : "6px 22px", alignItems: "center" }}>
      <div role="group" aria-label="Status" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <span style={{ fontFamily: UI, fontSize: 12, color: MUTED, marginRight: 2 }}>Status</span>
        {STATUS_FILTERS.map((st) => pill(st.id, st.label, status === st.id, () => setStatus(st.id), statusN[st.id as keyof typeof statusN]))}
      </div>
      <div role="group" aria-label="Direction" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        <span style={{ fontFamily: UI, fontSize: 12, color: MUTED, marginRight: 2 }}>Direction</span>
        {DIRECTION_FILTERS.map((d) => pill(d.id, d.label, direction === d.id, () => setDirection(d.id)))}
      </div>
    </div>
  );

  return (
    <section id="proof-reads-table" style={{ marginTop: isMobile ? 28 : 12, scrollMarginTop: 96 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: "6px 16px" }}>
        <h2 style={{ margin: 0, fontFamily: UI, fontSize: isMobile ? 22 : 26, fontWeight: 600, letterSpacing: "-0.02em", color: BRIGHT }}>{TABLE_TITLE}</h2>
        {!embedded && <div style={{ fontFamily: MONO, fontSize: 12.5, color: FOG }}>{statusLine(counts)}</div>}
      </div>
      <p style={{ margin: isMobile ? "6px 0 10px" : "4px 0 8px", fontFamily: UI, fontSize: isMobile ? 12 : 13.5, lineHeight: 1.45, color: FOG, maxWidth: 760 }}>{TABLE_NOTE}</p>

      {!rows && <div style={{ fontFamily: UI, fontSize: 13, color: MUTED, padding: "14px 0", minHeight: scorecard?.failed ? undefined : "100vh" }}>{scorecard?.failed ? "The scoreboard couldn’t be read right now. Nothing is shown rather than a guess." : "Reading the scoreboard…"}</div>}

      {rows && (
        <div role="table" aria-label="Every registered read" className="nx-obsidian" style={{ overflow: "hidden" }}>
          <span aria-hidden="true" className="nx-sheen-panel" style={{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" }} />
          {!isMobile && <div style={{ padding: "6px 14px", borderBottom: `1px solid ${C.border}`, background: C.surfaceAlt }}>{dirPills}</div>}
          {!isMobile && (
            <div role="row" style={{ display: "grid", gridTemplateColumns: grid, columnGap: 14, padding: "6px 14px", borderBottom: `1px solid ${C.border}`, background: C.surfaceAlt }}>
              {head(COLUMNS[0], "left")}{head(COLUMNS[1])}{head(COLUMNS[2])}{head(COLUMNS[3], "left")}<span aria-hidden="true" />
            </div>
          )}
          {isMobile && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "10px 12px", borderBottom: `1px solid ${C.border}`, background: C.surfaceAlt, alignItems: "center" }}>
              <span style={{ fontFamily: UI, fontSize: 12, color: MUTED, marginRight: 2 }}>Sort</span>
              {COLUMNS.filter((c) => c.key !== "read").map((c) => (
                <button key={c.key} type="button" onClick={() => tap(c.key as SortKey)} aria-pressed={sort.key === c.key} className="nx-btn"
                  style={{ fontFamily: UI, fontSize: 12, color: sort.key === c.key ? BRIGHT : FOG, background: "transparent", border: `1px solid ${sort.key === c.key ? C.borderStrong : C.border}`, borderRadius: 999, padding: "4px 10px", cursor: "pointer" }}>
                  {c.key === "status" ? "Stage" : c.label}{sort.key === c.key && c.key !== "status" ? (sort.dir === "desc" ? " ↓" : " ↑") : ""}
                </button>
              ))}
              <div style={{ flexBasis: "100%" }}>{dirPills}</div>
            </div>
          )}
          {rows.length === 0 && (
            <div role="status" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 14px", padding: "14px", fontFamily: UI, fontSize: 13, color: MUTED }}>
              <span>{filterEmptyLine(status, direction)}</span>
              {(status !== "all" || direction !== "all") && (
                <button type="button" className="nx-btn" onClick={() => { setStatus("all"); setDirection("all"); }}
                  style={{ fontFamily: UI, fontSize: 12, color: BRIGHT, background: "transparent", border: `1px solid ${C.borderStrong}`, borderRadius: 999, padding: "4px 12px", minHeight: 28, cursor: "pointer" }}>Show all reads</button>
              )}
            </div>
          )}
          {rows.map((r) => {
            const isOpen = open === r.axis;
            const toggle = () => setOpen(isOpen ? null : r.axis);
            const note = statusNote(r);
            // The paper run is a different sample from the record beside it: named apart, counts only (borst 2026-12-04).
            const rowPaper = paperCounts[r.axis] ? paperCountLine(paperCounts[r.axis]) : null;
            const fit = regimeFit({ verdict: r.trendVerdict, side: readDirection(r.axis), btcTrend });
            return (
              <Fragment key={r.axis}>
                <div role="row" tabIndex={0} aria-expanded={isOpen} onClick={toggle} onKeyDown={pressKey(toggle)} title={fit.why ?? undefined}
                  style={{ cursor: "pointer", borderBottom: `1px solid ${C.border}`, padding: isMobile ? "12px 12px" : "6px 14px", background: isOpen ? C.surfaceAlt : "transparent", opacity: fit.dim ? 0.55 : 1 }}>
                  {isMobile ? (
                    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                        <span style={{ fontFamily: UI, fontSize: 14.5, fontWeight: 600, color: r.failing ? FOG : BRIGHT, lineHeight: 1.3, minWidth: 0, overflowWrap: "anywhere" }}>{r.name}</span>
                        <span style={{ flexShrink: 0 }}><StatusPill row={r} /></span>
                      </div>
                      <div style={{ display: "flex", alignItems: "baseline", gap: 14, fontFamily: MONO, fontVariantNumeric: "tabular-nums" }}>
                        <span title={COLUMNS[1].tip}><span style={{ fontSize: 20, color: BRIGHT }}>{winCell(r)}</span> <span style={{ fontFamily: UI, fontSize: 11.5, color: MUTED }}>win rate</span></span>
                        <span title={netRecordTip(r)} style={{ fontSize: 13, color: rTone(netRecordOf(r)) }}>{netRecordCell(r)} <span style={{ fontFamily: UI, fontSize: 11.5, color: MUTED }}>net record</span></span>
                      </div>
                      <div style={{ fontFamily: UI, fontSize: 11.5, color: MUTED }}><Keep text={`${recordSample(r)}${note ? ` · ${note}` : ""}`} /></div>
                      {rowPaper && <div style={{ fontFamily: UI, fontSize: 11.5, color: FOG, lineHeight: 1.4 }}><Keep text={rowPaper} /><PaperBar run={paperCounts[r.axis]} mt={6} /></div>}
                      {canRunOnPaper(r.axis) && paperHref(r.axis) && <div style={{ marginTop: 2 }}><PaperButton axis={r.axis} full /></div>}
                    </div>
                  ) : (
                    <div style={{ display: "grid", gridTemplateColumns: grid, columnGap: 14, alignItems: "center" }}>
                      <span style={{ minWidth: 0, fontFamily: UI, fontSize: 14, fontWeight: 600, color: r.failing ? FOG : BRIGHT, lineHeight: 1.3 }}>
                        {r.name}{r.aside && <span style={{ fontWeight: 400, color: MUTED }}> {r.aside}</span>}
                      </span>
                      <span title={COLUMNS[1].tip} style={{ textAlign: "right", fontFamily: MONO, fontSize: 18, color: BRIGHT, fontVariantNumeric: "tabular-nums" }}>{winCell(r)}</span>
                      <span style={{ display: "grid", justifyItems: "end", gap: 2 }}>
                        <span title={netRecordTip(r)} style={{ fontFamily: MONO, fontSize: 13, color: rTone(netRecordOf(r)), fontVariantNumeric: "tabular-nums" }}>{netRecordCell(r)}</span>
                        <span style={{ fontFamily: UI, fontSize: 11, color: MUTED, whiteSpace: "nowrap" }}>{recordSample(r)}</span>
                      </span>
                      <span style={{ display: "grid", gap: 3, justifyItems: "start" }}>
                        <StatusPill row={r} />
                        {note && <span style={{ fontFamily: UI, fontSize: 11, color: MUTED, lineHeight: 1.35 }}>{note}</span>}
                      </span>
                      <span style={{ justifySelf: "end" }}><PaperButton axis={r.axis} /></span>
                      {rowPaper && <span style={{ gridColumn: "1 / -1", marginTop: 2, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 14px", fontFamily: UI, fontSize: 11.5, color: FOG }}><Keep text={rowPaper} /><PaperBar run={paperCounts[r.axis]} /></span>}
                    </div>
                  )}
                </div>
                {isOpen && (
                  <div role="row" style={{ borderBottom: `1px solid ${C.border}`, padding: isMobile ? "0 12px" : "0 14px", background: C.surfaceAlt }}>
                    <Detail row={r} axis={axes.get(r.axis) || null} paper={paperCounts[r.axis]} isMobile={isMobile} regime={regimeNow} dimWhy={fit.why} />
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
      )}

      <p style={{ margin: "12px 0 0", fontFamily: UI, fontSize: 13, color: MUTED, lineHeight: 1.55 }}>{TABLE_CLAIM_LINE} Tap a row for what it still needs and each side on its own.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 18px", marginTop: 8, fontFamily: UI, fontSize: 13 }}>
        {onWords && <button type="button" onClick={onWords} className="nx-btn" style={{ all: "unset", cursor: "pointer", color: FOG, textDecoration: "underline" }}>What the words mean</button>}
        <Link to="/proof/timeline" style={{ color: FOG }}>The timeline: every dated change</Link>
        <Link to="/proof/graveyard" style={{ color: FOG }}>The graveyard</Link>
        <Link to="/proof/studies" style={{ color: FOG }}>Studies: stress, trend, macro, weekend</Link>
        <a href={`${REPO}public/verify/pipeline.mjs`} target="_blank" rel="noopener noreferrer" style={{ color: FOG }}>Check it yourself (verify script)</a>
      </div>
    </section>
  );
}
