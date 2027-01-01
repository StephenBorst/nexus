// ── /proof's table: every registered strategy as one row of raw numbers (open testing, borst 2026-12-23) ─────────────
// Win rate over the rate it needed, expectancy over the realized reward to risk, net over drawdown, then the rest. Rows come
// finished from GET /signals/story (openBoard.mjs) with one number from the scoreboard (app/lib/readTable.mjs, tested). A row
// opens the board's own detail. Green / red on the money only.
import { GitFork as LxGitFork } from "lucide-react";
import { lazy, Suspense, useMemo, useState } from "react";
import { L as C, MONO, UI } from "@/config/theme";
import { pressKey } from "@/utils/a11y";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { useStory, toneInk, type BoardRow } from "@/components/MarketStory";
import { canRunOnPaper } from "@/utils/agentPrefill";
import { COLUMNS, TABLE_TITLE, TABLE_NOTE, DIRECTION_FILTERS, RANK_KEY, RANK_LABEL, readRows, rankGroups, filterRows, emptyLine } from "@/lib/readTable.mjs";
import type { Scorecard } from "./scorecardTypes";
import { SideWords } from "@/components/SideWords";

const Detail = lazy(() => import("@/components/OpenBoardDetail"));
const ForkSheet = lazy(() => import("@/components/ForkSheet"));

const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG; // small labels read at 4.5:1 or better on this canvas
// Under this width a row is a card: eight columns need a laptop.
const CARDS_UNDER_PX = 1024;
const GRID = "var(--nx-proof-cols, minmax(0, 1fr) 78px 80px 72px 86px 74px 56px 84px 136px)";
const num = { fontFamily: MONO, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" } as const;
type Hero = { win: string; needed: string; exp: string; expTone: "pos" | "neg" | "flat"; rr: string | null };
type Group = { id: string; title: string; line: string; empty: string | null; rows: Row[] };
type Row = BoardRow & { hero: Hero; stopped: boolean; random: string; randomUnder: string | null; randomLine: string; footer: string; notes: string[] };

// An active run wears no badge; Stopped is muted, and sorted last. Never "Live": every record in this table is paper (borst 2027-01-01).
function Status({ r }: { r: Row }) {
  if (!r.stopped) return null;
  return <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", whiteSpace: "nowrap", color: C.text.muted, border: `1px solid ${C.border}`, borderRadius: 4, padding: "2px 6px" }}>Stopped</span>;
}

// A group's own line: its name, how many, and the rule that put them there.
function GroupHead({ g, isMobile }: { g: Group; isMobile: boolean }) {
  return (
    <div role="row" style={{ borderTop: "1px solid var(--nx-hairline, rgba(255, 255, 255, 0.06))", background: "var(--nx-canvas)", padding: isMobile ? "14px 12px 10px" : "14px 14px 10px" }}>
      <div role="cell" style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "2px 10px", minWidth: 0 }}>
        <h3 style={{ margin: 0, fontFamily: UI, fontSize: 14, fontWeight: 600, lineHeight: "20px", color: BRIGHT }}>{g.title} <span style={{ ...num, fontSize: 12, fontWeight: 400, color: FOG }}>{g.rows.length}</span></h3>
        <span style={{ fontFamily: UI, fontSize: 12.5, lineHeight: 1.45, color: FOG, textWrap: "pretty" }}>{g.line}{g.empty ? ` ${g.empty}` : ""}</span>
      </div>
    </div>
  );
}

// Create a risk-free paper copy of this strategy (ForkSheet, loaded on the tap).
// A tap here never opens the row.
function ForkButton({ r, full, onFork }: { r: Row; full?: boolean; onFork: (r: Row) => void }) {
  if (!canRunOnPaper(r.axis)) return <span aria-hidden="true" />;
  return (
    <button type="button" title="Copy this strategy: Paper, Assisted or Live" aria-label={`Copy ${r.name}: choose Paper, Assisted or Live`} aria-haspopup="dialog"
      onClick={(e) => { e.stopPropagation(); onFork(r); }} onKeyDown={(e) => e.stopPropagation()} className="nx-pill-silver"
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box", minHeight: full ? 40 : 32, padding: full ? "0 14px" : "0 12px", whiteSpace: "nowrap", fontFamily: UI, fontSize: 12.5, fontWeight: 500, color: BRIGHT, width: full ? "100%" : undefined }}>
      <LxGitFork size="1.05em" strokeWidth={2} aria-hidden="true" style={{ marginRight: 5, flexShrink: 0 }} />Copy
    </button>
  );
}

function TableRow({ r, isMobile, open, onToggle, onFork, commonBookFrom }: { r: Row; isMobile: boolean; open: boolean; onToggle: () => void; onFork: (r: Row) => void; commonBookFrom: string | null }) {
  const h = r.hero, big = isMobile ? 18 : 14;
  const net = <span style={{ ...num, fontSize: big, fontWeight: 600, color: r.all ? toneInk(r.all.tone) : MUTED }}>{r.all?.usd ?? "—"}</span>;
  const dd = <span style={{ ...num, fontSize: isMobile ? 11.5 : 13, color: r.drawdown ? toneInk(r.drawdown.tone) : MUTED }}>{r.drawdown?.usd ?? "—"}</span>;
  const book = <span style={{ ...num, fontSize: 13, color: r.book ? toneInk(r.book.tone) : MUTED }}>{r.book?.value ?? "—"}</span>;
  const bookUnder = r.book?.under && r.book.under !== commonBookFrom ? r.book.under : null;
  const under = (v: React.ReactNode) => <span style={{ fontFamily: UI, fontSize: 11.5, lineHeight: "16px", color: MUTED, fontVariantNumeric: "tabular-nums" }}>{v}</span>;
  const win = <span style={{ ...num, fontSize: big, fontWeight: 600, color: BRIGHT }}>{h.win}</span>;
  const exp = <span style={{ ...num, fontSize: big, fontWeight: 600, color: toneInk(h.expTone) }}>{h.exp}</span>;
  const pair = (top: React.ReactNode, low: React.ReactNode) => <div role="cell" className="nx-proof-pair" style={{ display: "grid", justifyItems: "end", textAlign: "right" }}>{top}{under(low ?? "\u00a0")}</div>;
  // Phone: one of the three numbers that lead the card, its name over it and its companion under it.
  const lead = (label: string, v: React.ReactNode, low: React.ReactNode, at: "start" | "center" | "end") => (
    <div style={{ display: "grid", justifyItems: at, alignContent: "start", textAlign: at, minWidth: 0 }}>
      <span style={{ fontFamily: UI, fontSize: 11, lineHeight: "16px", color: MUTED }}><SideWords text={label} /></span>{v}{low && under(low)}
    </div>
  );
  return (
    <div style={{ borderTop: "1px solid var(--nx-hairline, rgba(255, 255, 255, 0.06))", background: open ? "var(--nx-canvas)" : undefined }}>
      <div role="row" tabIndex={0} aria-expanded={open} onClick={onToggle} onKeyDown={pressKey(onToggle)}
        className="nx-proof-row" style={{ cursor: "pointer", padding: isMobile ? 12 : "8px 14px", ...(isMobile ? { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 } : { display: "grid", gridTemplateColumns: GRID, columnGap: 12, alignItems: "center" }) }}>
        {isMobile ? (
          <>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
              <span style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, lineHeight: 1.3, color: BRIGHT, minWidth: 0, overflowWrap: "anywhere" }}><SideWords text={r.name} /></span><Status r={r} />
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
              {lead("Win rate", win, h.needed, "start")}{lead("Expectancy", exp, h.rr, "center")}{lead("Net", net, <>DD {dd}</>, "end")}
            </div>
            <div style={{ fontFamily: UI, fontSize: 11.5, lineHeight: "16px", color: FOG, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}><SideWords text={r.footer} /></div>
            <div style={{ fontFamily: UI, fontSize: 11.5, lineHeight: "16px", color: FOG, fontVariantNumeric: "tabular-nums" }}><SideWords text={r.randomLine} /></div>
            {!!r.book?.n && <div style={{ fontFamily: UI, fontSize: 11.5, lineHeight: "16px", color: FOG, fontVariantNumeric: "tabular-nums" }}>After slippage {book}{bookUnder ? <> · {bookUnder}</> : null} · {r.book.n} newer trades</div>}
            <ForkButton r={r} full onFork={onFork} />
          </>
        ) : (
          <>
            <div role="rowheader" style={{ minWidth: 0, display: "grid", gap: 4, justifyItems: "start" }}>
              <span style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, lineHeight: 1.3, color: BRIGHT }}><SideWords text={r.name} /></span><Status r={r} />
            </div>
            {pair(win, h.needed)}{pair(exp, h.rr)}{pair(net, null)}{pair(book, bookUnder)}{pair(dd, null)}{pair(<span style={{ ...num, fontSize: 12, color: FOG }}>{r.closed ?? "—"}</span>, r.days)}{pair(<span style={{ ...num, fontSize: 12, color: FOG }}>{r.random}</span>, r.randomUnder)}
            <span style={{ justifySelf: "end" }}><ForkButton r={r} onFork={onFork} /></span>
          </>
        )}
      </div>
      {open && <Suspense fallback={<div style={{ padding: "0 14px 14px", fontFamily: UI, fontSize: 13, color: MUTED }}>Reading…</div>}><Detail r={r} isMobile={isMobile} notes={r.notes} /></Suspense>}
    </div>
  );
}

/** `titled` = its own title and note, for the Lab's Proof tab. /proof's header already says both, so there the title is for screen readers only. */
export default function ReadTable({ scorecard, isMobile, titled, intro, onWords }: { scorecard: Scorecard | null; isMobile: boolean; titled: boolean; intro?: string; onWords?: () => void }) {
  const { story } = useStory();
  const cards = useIsMobile(CARDS_UNDER_PX);
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" }>({ key: RANK_KEY, dir: "desc" });
  const [direction, setDirection] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  const [fork, setFork] = useState<Row | null>(null);
  // The ranking reads the scoreboard too, so the rows wait for it (or for it to fail) instead of changing places under the reader.
  const base = useMemo(() => (scorecard ? readRows(story, scorecard) as Row[] | null : null), [story, scorecard]);
  const rows = useMemo(() => (base ? filterRows(base, { direction }) as Row[] : []), [base, direction]);
  const groups = useMemo(() => rankGroups(rows, sort.key, sort.dir) as Group[], [rows, sort]);
  const commonBookFrom = useMemo(() => {
    const froms = rows.map((r) => r.book?.under).filter((u): u is string => !!u && /^from /.test(u));
    return froms.length > 0 && froms.every((u) => u === froms[0]) ? froms[0] : null;
  }, [rows]);
  const tap = (key: string) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === "desc" ? "asc" : "desc") : key === "name" ? "asc" : "desc" }));
  const mark = (key: string) => (sort.key === key ? (sort.dir === "desc" ? " ↓" : " ↑") : "");

  const pill = (key: string, label: string, on: boolean, pick: () => void, n?: number) => (
    <button key={key} type="button" onClick={pick} aria-pressed={on} className={on ? "nx-pill-silver" : "nx-btn"}
      style={{ fontFamily: UI, fontSize: 12, color: on ? BRIGHT : FOG, background: on ? undefined : "transparent", border: on ? undefined : `1px solid ${C.border}`, borderRadius: 999, padding: "4px 10px", minHeight: 30, cursor: "pointer", whiteSpace: "nowrap" }}>
      <SideWords text={label} />{n != null && <span style={{ marginLeft: 5, fontFamily: MONO, fontSize: 11, color: on ? FOG : MUTED }}>{n}</span>}
    </button>
  );
  const group = (label: string, pills: React.ReactNode) => (
    <div role="group" aria-label={label} style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      <span style={{ fontFamily: UI, fontSize: 12, color: MUTED, marginRight: 2 }}><SideWords text={label} /></span>{pills}
    </div>
  );
  const head = (key: string, label: string, tip?: string, left = false, sub?: string | null) => (
    <div key={key} role="columnheader" aria-sort={sort.key === key ? (sort.dir === "desc" ? "descending" : "ascending") : "none"} style={{ textAlign: left ? "left" : "right" }}>
      <button type="button" title={tip} onClick={() => tap(key)} className="nx-btn" style={{ background: "none", border: "none", padding: sub ? "4px 0" : "6px 0", cursor: "pointer", fontFamily: UI, fontSize: 12, color: sort.key === key ? BRIGHT : MUTED, whiteSpace: "nowrap", display: sub ? "inline-grid" : undefined, justifyItems: sub ? (left ? "start" : "end") : undefined, lineHeight: sub ? 1.15 : undefined }}>
        <span><SideWords text={label} />{mark(key)}</span>
        {sub && <span style={{ fontSize: 10.5, fontWeight: 400, color: MUTED, fontVariantNumeric: "tabular-nums" }}>{sub}</span>}
      </button>
    </div>
  );

  // Lands in the same draw as the rows, so it moves nothing. Finished by the server (luckLine.mjs).
  const notes = (
    <>
      {base && story?.luck && <p id="proof-luck" style={{ margin: "0 0 10px", fontFamily: UI, fontSize: 13, lineHeight: 1.45, color: FOG, maxWidth: 760, fontVariantNumeric: "tabular-nums", textWrap: "pretty" }}><SideWords text={story.luck.line} /></p>}
      {base && !!story?.book?.n && <p id="proof-slippage" style={{ margin: "0 0 10px", fontFamily: UI, fontSize: 13, lineHeight: 1.45, color: FOG, maxWidth: 760, fontVariantNumeric: "tabular-nums", textWrap: "pretty" }}><SideWords text={story.book.line} /></p>}
    </>
  );

  return (
    <section id="proof-reads-table" style={{ marginTop: titled ? 4 : isMobile ? 0 : 8, scrollMarginTop: 96 }}>
      <h2 className={titled ? undefined : "nx-sr-only"} style={{ margin: 0, fontFamily: UI, fontSize: isMobile ? 22 : 26, fontWeight: 600, letterSpacing: "-0.02em", color: BRIGHT }}>{TABLE_TITLE}</h2>
      {titled && <p style={{ margin: "6px 0 10px", fontFamily: UI, fontSize: 13, lineHeight: 1.45, color: FOG, maxWidth: 760 }}><SideWords text={TABLE_NOTE} /></p>}

      {/* Desktop folds the luck check, slippage and the words behind one tap, like the phone.
          A phone folds the page's line, the luck check and slippage behind one tap, so the first strategy shows on load. */}
      {isMobile ? (
        <details style={{ marginBottom: 2 }}>
          <summary style={{ cursor: "pointer", minHeight: 44, lineHeight: "44px", margin: "-6px 0 -4px", fontFamily: UI, fontSize: 13, color: FOG }}>Methodology &amp; luck check</summary>
          {intro && <p style={{ margin: "0 0 10px", fontFamily: UI, fontSize: 13, lineHeight: 1.45, color: FOG }}>{intro}</p>}
          {notes}
        </details>
      ) : cards ? notes : (
        <details className="nx-proof-method">
          <summary>Methodology &amp; luck check</summary>
          {notes}
          {onWords && <button type="button" onClick={onWords} style={{ background: "none", border: "none", padding: 0, minHeight: 32, marginBottom: 8, cursor: "pointer", fontFamily: UI, fontSize: 13, color: FOG, textDecoration: "underline", textUnderlineOffset: 3, textDecorationColor: MUTED }}>What the words mean</button>}
        </details>
      )}

      {/* While reading it holds a screen, so nothing under it moves when the rows land. */}
      {!base && <div role="status" style={{ fontFamily: UI, fontSize: 13, color: MUTED, padding: "14px 0", minHeight: story === null ? undefined : "100vh" }}>{story === null ? "The paper records couldn’t be read right now. Nothing is shown rather than a guess." : "Reading the paper records…"}</div>}

      {base && (
        <div role="table" aria-label="Every registered strategy" className="nx-obsidian nx-proof-table" style={{ overflow: "hidden" }}>
          <span aria-hidden="true" className="nx-sheen-panel" style={{ position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" }} />
          <div style={{ display: "flex", flexWrap: "wrap", gap: isMobile ? 8 : "6px 22px", alignItems: "center", padding: isMobile ? "10px 12px" : "8px 14px", background: "var(--nx-canvas)" }}>
            {group("Side", DIRECTION_FILTERS.map((d) => pill(d.id, d.label, direction === d.id, () => setDirection(d.id))))}
            {!cards && group("Order", pill(RANK_KEY, RANK_LABEL, sort.key === RANK_KEY, () => setSort({ key: RANK_KEY, dir: "desc" })))}
            {cards && (
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: UI, fontSize: 12, color: MUTED }}>Sort by
                <select value={sort.key} onChange={(e) => setSort({ key: e.target.value, dir: "desc" })} style={{ height: 36, padding: "0 8px", borderRadius: 6, border: `1px solid ${C.borderStrong}`, background: C.inset, color: BRIGHT, fontFamily: UI, fontSize: 12.5 }}>
                  <option value={RANK_KEY}>{RANK_LABEL}</option>
                  {COLUMNS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              </label>
            )}
          </div>
          {!cards && (
            <div role="row" style={{ display: "grid", gridTemplateColumns: GRID, columnGap: 12, alignItems: "center", padding: "0 14px", borderTop: "1px solid var(--nx-hairline, rgba(255, 255, 255, 0.06))", background: "var(--nx-canvas)" }}>
              {head("name", "Strategy", undefined, true)}{COLUMNS.filter((c) => c.key !== "days" /* under Trades */).map((c) => head(c.key, c.label, c.tip, false, c.key === "book" ? commonBookFrom : null))}<span aria-hidden="true" />
            </div>
          )}
          {rows.length > 0 && groups.map((g) => (
            <div key={g.id} role="rowgroup" aria-label={g.title}>
              <GroupHead g={g} isMobile={cards} />
              {g.rows.map((r) => <TableRow key={r.axis} r={r} isMobile={cards} open={open === r.axis} onToggle={() => setOpen(open === r.axis ? null : r.axis)} onFork={setFork} commonBookFrom={commonBookFrom} />)}
            </div>
          ))}
          {rows.length === 0 && (
            <div role="status" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px 14px", padding: 14, borderTop: "1px solid var(--nx-hairline, rgba(255, 255, 255, 0.06))", fontFamily: UI, fontSize: 13, color: MUTED }}>
              <span><SideWords text={emptyLine("all", direction)} /></span>{pill("reset", "Show all", false, () => setDirection("all"))}
            </div>
          )}
        </div>
      )}
      {fork && <Suspense fallback={null}><ForkSheet read={fork.axis} record={fork.hero.exp === "—" ? null : `So far: ${fork.all?.usd ?? "—"} net · won ${fork.hero.win}, ${fork.hero.needed}`} onClose={() => setFork(null)} /></Suspense>}
    </section>
  );
}
