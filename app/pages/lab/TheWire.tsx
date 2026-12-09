// THE WIRE (top of Lab home, borst 2026-11-20, terminal step 2): what changed in the last day, from every board, on one
// clock. GET /intel/wire (lab-api routes-wire.mjs, rules app/lib/wire.mjs). Each row keeps its own source and its own
// grade line; nothing adds rows up into a call. A coin opens its drawer; a row with a page opens it. Phone first: the
// newest few, filter chips, "Show all". What's scheduled in the next 12h sits above the stream.
// Your own calls (2026-11-21): the connected wallet's GET /theses/status/:wallet, read here in the browser (the shared
// route never carries a wallet), merged in as "Your call" rows by myCallRows / withMine.
// New since your last look (2026-11-21): the time this device last opened the Wire (localStorage WIRE_SEEN_KEY) splits
// the stream; it is read once on mount and moved to now once the Wire has loaded, so the next visit starts from here.
// Plain-language words (borst 2026-12-03): the section reads "What changed today"; the component, its props and every
// computed number are unchanged. Filter chips, row kinds and the summary line come from app/lib/wire.mjs and the
// paper lines from app/lib/wirePipeline.mjs (shared with other surfaces), so they are not reworded here.
//
// One system (borst 2026-12-04, the Wire design pass). Layout and type only: no word, number, filter, link or behaviour
// changed. The section reads as one story, top to bottom: what happened (the summary, counted from the rows below, is
// the lead and carries the answer's weight), what is coming (Coming up), what is open (Paper trades open now), then the
// stream, split by what is new since this device last looked.
//  - One inset (WIRE_INSET): every line of text in the section, and in the pipeline bar above it, starts at the same x.
//  - One time gutter (WIRE_GUTTER, mono 12): every time in the section, past or ahead, sits in the same column, so a
//    "5m" → "6m" tick never re-lays out a row.
//  - One card (wireCard + CardHead): Coming up, Paper trades open now and Latest paper trades share border, radius,
//    background, padding, header (label left, action right) and inner spacing. LabPipelineBar uses the same card.
//  - One type scale, from the existing sizes only: 17 the lead · 15 a row title (every screen) · 13 body · 12 times,
//    actions, footnotes and the provenance line · 10 labels. No one-offs.
//  - Same rows on every screen: kind · coin, the title, the detail (now on a phone too), then where it came from · how it
//    was graded, in that order on every row.
//  - The section's memory is one system (Marker): "N new since your last look", the ALREADY SEEN divider and the quiet
//    state share one label style; empty and could-not-load states are rows, in the rows' own type and spacing.
//  - Fast: the cached copy paints first; with no cache, a skeleton in the final layout's shapes holds the space. Chips
//    and Show all are 44px touch targets.
import { ArrowRight as LxArrowRight, ArrowUpRight as LxArrowUpRight } from "lucide-react";
import { Fragment, useEffect, useState } from "react";
import { useAccount } from "@orderly.network/hooks";
import { Link, useNavigate } from "react-router-dom";
import { openPaperLink, canRunOnPaper } from "@/utils/agentPrefill";
import { C, MONO, UI, CHIP_SCROLL_GAP } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { WIRE_FILTERS, WIRE_CHIPS, WIRE_KINDS, filterWire, wireWhen, myCallRows, withMine, wireSeenSplit, wireSummary, WIRE_SEEN_KEY, WIRE_DEFAULT_FILTER, WIRE_FILTER_KEY, fitUnits } from "@/lib/wire.mjs";
import { peekLine, PEEKS_LINE, paperEventLine } from "@/lib/wirePipeline.mjs";
import { CoinLink } from "@/components/CoinLink";
import { boardsAt } from "@/lib/intelLenses.mjs";
import { readLastCopy, writeLastCopy } from "@/lib/lastCopy.mjs";

const API = "https://og.nexustradinglabs.com";
const WIRE_URL = `${API}/intel/wire`;
const REFRESH_MS = 60_000;
const LAST_KEY = "nx_wire_last_v1"; // the last Wire this device read: drawn at once on the next visit, with its own age
const wireOk = (b: { rows?: unknown }) => Array.isArray(b?.rows);
const FIRST = 8;

// ── The system (shared with LabPipelineBar) ──
/** Where every line of text starts, inside a card and out. */
export const WIRE_INSET = 12;
/** The time column: fits the longest time wireWhen writes ("in 59m") in mono 12. */
export const WIRE_GUTTER = 44;
/** The only type sizes in the section. */
export const WIRE_TYPE = Object.freeze({ lead: 17, title: 15, body: 13, small: 12, label: 10 });
/** The one card: Coming up, Paper trades open now, Latest paper trades, the pipeline bar. */
export const wireCard: React.CSSProperties = { border: `1px solid ${C.border}`, borderRadius: 8, background: C.surfaceAlt, padding: `12px ${WIRE_INSET - 1}px` }; // + its 1px border = the inset
/** A card's label (and every mono label in the section): one unbreakable unit, never shrunk by its row. */
export const wireLabel: React.CSSProperties = { display: "inline-block", flexShrink: 0, whiteSpace: "nowrap", fontFamily: MONO, fontSize: WIRE_TYPE.label, letterSpacing: "0.12em", textTransform: "uppercase", color: C.text.muted };
/** A card's action and every text action: 12px, with a 44px touch target that doesn't add to the row's height. */
export const wireAction: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", minHeight: 44, margin: "-14px 0", whiteSpace: "nowrap",
  fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.fog, background: "none", border: "none", padding: 0, cursor: "pointer", textDecoration: "none",
};
const timeStyle: React.CSSProperties = { fontFamily: MONO, fontSize: WIRE_TYPE.small, lineHeight: 1.4, color: C.text.muted, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
/** A row with a time: the gutter, then the content. The same grid in every card and in the stream. */
const timedRow: React.CSSProperties = { display: "grid", gridTemplateColumns: `${WIRE_GUTTER}px minmax(0, 1fr)`, columnGap: 10, alignItems: "baseline" };
const GAP = 12; // between the section's blocks
const INNER = 8; // between a card's header and rows, and row to row

/** A card's header: its label (with its count) on the left. */
export function CardHead({ label }: { label: React.ReactNode }) {
  return <div><span style={wireLabel}>{label}</span></div>;
}

/** A card's foot: its actions, on one line under its rows (Show all on the left, where it goes on the right). Measured:
 *  "PAPER TRADES OPEN NOW · 10" and "See the full record →" don't fit one line at 360px or in the 300px desktop column,
 *  so every card keeps its actions here, the same on every screen. */
export function CardFoot({ left, right }: { left?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: "0 12px", marginTop: INNER }}>
      <span>{left}</span>
      <span style={{ marginLeft: "auto" }}>{right}</span>
    </div>
  );
}

/** The section's memory, one style: a label then a hairline ("3 new since your last look 2h ago", "Already seen"). */
function Marker({ text, separator }: { text: string; separator?: boolean }) {
  return (
    <div role={separator ? "separator" : undefined} aria-label={separator ? text : undefined}
      style={{ display: "flex", alignItems: "center", gap: 8, padding: `${GAP}px ${WIRE_INSET}px 6px` }}>
      <span style={{ ...wireLabel, flexShrink: 1, whiteSpace: "normal" }}><Fit text={text} /></span>
      <span aria-hidden style={{ flex: 1, minWidth: 16, height: 1, background: C.borderStrong }} />
    </div>
  );
}

/** A stream row's frame: the gutter grid, the hairline above, the inset. Empty and error states use it too. */
const rowFrame: React.CSSProperties = { ...timedRow, padding: `12px ${WIRE_INSET}px`, borderTop: `1px solid ${C.border}` };

/** Text for a narrow column (borst 2026-12-04): fitUnits' pieces, each unbreakable, so no value lands alone on a line
 *  and no stat splits across two; the spaces between pieces are the only breaks. */
export function Fit({ text }: { text: string | null | undefined }) {
  const parts = fitUnits(text) as string[];
  return <>{parts.map((u, i) => <Fragment key={i}>{i > 0 ? " " : null}<span style={{ whiteSpace: "nowrap" }}>{u}</span></Fragment>)}</>;
}
/** Paragraph-level balance: the last line never holds one short word where the browser supports it. */
const pretty = { textWrap: "pretty" } as React.CSSProperties;

/** A grey bar in a skeleton, the height of the line it stands in for. */
const bar = (w: string, h: number, mt = 0): React.ReactElement => <span aria-hidden style={{ display: "block", width: w, height: h, marginTop: mt, borderRadius: 4, background: C.border }} />;

type Row = { id: string; kind: string; t: number; coin: string | null; title: string; detail?: string | null; source?: string; graded?: string | null; path?: string | null; link?: string | null };
type Soon = { id: string; kind: "MACRO" | "MARKET"; t: number; title: string; impact?: string | null; detail?: string | null; coins?: string[] };
// A paper peek (borst 2026-11-29): a registered read whose paper run holds an open trade (app/lib/wirePipeline.mjs).
type Peek = { axis: string; name: string; count: number | null; target: number; open: { coin: string; side: string; openedAt: string | null }; last: { coin: string; side: string; exit: string; r: number | null } | null };
type PaperEvent = { axis: string; name: string; kind: "open" | "close"; coin: string; side: string; exit?: string; r?: number | null; t: string };
// A macro print that came out in the last 18h (borst 2026-12-04, rules app/lib/macroPrints.mjs): every line built by
// lab-api, drawn as is. Above / below forecast in ink, never green or red.
type ReleasedItem = { title: string; impact: string | null; actual: string | null; forecast: string | null; vs: string | null; line: string };
type Released = { id: string; at: number; impact: string | null; items: ReleasedItem[]; sources: { name: string; url: string }[]; btcLine: string; paperLine: string; summary?: string | null };
type Wire = { rows: Row[]; upcoming: Soon[]; released?: Released[]; unread: string[]; builtAt: number; runs?: Peek[]; paperRecent?: PaperEvent[] };
const PEEKS_FIRST = 3;
/** Filters the paper peeks show under: the reads' own views. */
const startFilter = () => {
  try { const v = localStorage.getItem(WIRE_FILTER_KEY); if (v && (WIRE_CHIPS as readonly string[]).includes(v)) return v; } catch { /* storage blocked */ }
  return WIRE_DEFAULT_FILTER;
};

/**
 * `hideRuns` (borst 2026-12-06, the Lab synthesis pass): in the Lab's Runs mode the Hero Table is the one home for open
 * paper runs, so the Wire beside it leaves out its "PAPER TRADES OPEN NOW" card and stays the chronological stream.
 */
export function TheWire({ onOpenBoard, hideRuns = false }: { onOpenBoard?: (id: string) => void; hideRuns?: boolean }) {
  const isMobile = useIsMobile();
  const [wire, setWire] = useState<Wire | null>(() => readLastCopy(LAST_KEY, { valid: wireOk }) as Wire | null);
  const [failed, setFailed] = useState(false);
  // Opens on the reads' paper trades + calls (borst 2026-11-29); this device remembers the last filter picked.
  const [filter, setFilterRaw] = useState<string>(startFilter);
  const setFilter = (f: string) => { setFilterRaw(f); try { localStorage.setItem(WIRE_FILTER_KEY, f); } catch { /* storage blocked */ } };
  const [allPeeks, setAllPeeks] = useState(false);
  const [all, setAll] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const { state: acct } = useAccount();
  const wallet = (acct as { address?: string })?.address ?? null;
  const [mine, setMine] = useState<Row[] | null | undefined>(undefined); // undefined = no wallet / reading, null = unread
  const [lastLook] = useState<number | null>(() => { try { const v = Number(localStorage.getItem(WIRE_SEEN_KEY)); return v > 0 ? v : null; } catch { return null; } });
  useEffect(() => {
    if (!wire) return;
    try { localStorage.setItem(WIRE_SEEN_KEY, String(Date.now())); } catch { /* private mode: no baseline, no divider */ }
  }, [wire]);

  useEffect(() => {
    let alive = true;
    const load = () => sharedJson(WIRE_URL)
      .then((j) => { if (!alive) return; if (Array.isArray(j?.rows)) { setWire(j as Wire); setFailed(false); writeLastCopy(LAST_KEY, j, { valid: wireOk }); } else setFailed(true); })
      .catch(() => { if (alive) setFailed(true); });
    load();
    const iv = setInterval(() => { load(); setNow(Date.now()); }, REFRESH_MS);
    return () => { alive = false; clearInterval(iv); };
  }, []);

  useEffect(() => {
    let alive = true;
    if (!wallet) { setMine(undefined); if (filter === "mine") setFilter(WIRE_DEFAULT_FILTER); return; }
    const load = () => sharedJson(`${API}/theses/status/${encodeURIComponent(wallet)}`)
      .then((j) => { if (alive) setMine(Array.isArray(j?.calls) ? (myCallRows(j, Date.now()) as Row[]) : null); })
      .catch(() => { if (alive) setMine(null); });
    load();
    const iv = setInterval(load, REFRESH_MS);
    return () => { alive = false; clearInterval(iv); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet]);

  const merged: Row[] = wire ? (withMine(wire.rows, mine ?? [], now) as Row[]) : [];
  const rows: Row[] = wire ? filterWire(merged, filter) : [];
  const summary = wire ? (wireSummary(rows, lastLook, now) as string | null) : null; // the current filter's rows (borst 2026-12-04)
  const split = wireSeenSplit(rows, lastLook) as { newCount: number; at: number } | null;
  // Short, so its last word never wraps alone in the column; the summary above says it in full.
  const quietNow = !!split && split.newCount === 0;
  const navigate = useNavigate();
  const newLine = split ? `${split.newCount === 0 ? "Nothing new" : `${split.newCount} new`} · last look ${wireWhen(split.at, now)}${wireWhen(split.at, now) === "now" ? "" : " ago"}` : null;
  // Show all only when rows are hidden (the collapsed view already holds the new rows + 1).
  const collapsedCount = Math.max(FIRST, split && split.newCount < 20 ? split.newCount + 1 : 0);
  const shown = all ? rows : rows.slice(0, collapsedCount);
  // A chip: a 44px touch target around the pill you see.
  const chip: React.CSSProperties = {
    flexShrink: 0, display: "inline-flex", alignItems: "center", minHeight: 44, padding: 0, background: "none", border: "none", cursor: "pointer",
  };
  const pill = (on: boolean): React.CSSProperties => ({
    fontFamily: UI, fontSize: WIRE_TYPE.body, fontWeight: on ? 600 : 500, padding: "6px 12px", borderRadius: 999, whiteSpace: "nowrap",
    background: on ? C.accent : "transparent", color: on ? C.canvas : C.text.fog, border: `1px solid ${on ? C.accent : C.borderStrong}`,
  });
  // The full boards behind the Wire's rows: every headline, the week ahead, world-event markets (app/lib/intelLenses.mjs).
  const WIRE_BOARD_WORDS: Record<string, string> = { news: "All headlines", calendar: "The week ahead", catalysts: "World events" };
  const titleStyle: React.CSSProperties = { display: "block", fontFamily: UI, fontSize: WIRE_TYPE.title, fontWeight: 600, lineHeight: 1.35, color: C.text.bright, textDecoration: "none", marginTop: 4, ...pretty };
  const ago = (t: number) => `${wireWhen(t, now)}${wireWhen(t, now) === "now" ? "" : " ago"}`;
  const blockGap = { marginTop: GAP };

  // ── The quiet state: the last paper events, when nothing is new or nothing is on this filter. ──
  const quiet = wire && ((split && split.newCount === 0) || rows.length === 0) && Array.isArray(wire.paperRecent) && wire.paperRecent.length > 0;

  return (
    <section aria-label="What changed today" aria-busy={!wire && !failed} style={{ marginTop: 0, marginBottom: isMobile ? 24 : 32 }}>
      {/* What happened: the label, then the summary as the answer, then what the section is. */}
      <div style={{ padding: `0 ${WIRE_INSET}px` }}>
        <h2 style={{ ...wireLabel, margin: 0, fontWeight: 400 }}>What changed today</h2>
        {/* The summary (visual pass 2026-11-26): counted from the rows below, on THIS filter (2026-12-04), since this device's last look. */}
        {/* Quiet (borst 2026-12-04): nothing new on this filter = one small live line, so Coming up and the paper card
            sit at eye level; the lead weight is kept for a summary that has news in it. */}
        {summary && quietNow && (
          <p style={{ margin: "8px 0 0", fontFamily: UI, fontSize: WIRE_TYPE.small, lineHeight: 1.45, color: C.text.fog, ...pretty }}>
            <span className="nx-pulse" aria-hidden="true" style={{ display: "inline-block", width: 6, height: 6, borderRadius: "50%", background: C.text.bright, marginRight: 7, verticalAlign: "1px" }} />
            <span style={{ color: C.text.bright }}>Live</span> · <Fit text={summary} />
          </p>
        )}
        {summary && !quietNow && <p style={{ margin: "8px 0 0", fontFamily: UI, fontSize: WIRE_TYPE.lead, fontWeight: 500, letterSpacing: "-0.01em", lineHeight: 1.4, color: C.text.bright, ...pretty }}><Fit text={summary} /></p>}
        {!wire && !failed && <div aria-hidden>{bar("92%", 17, 12)}{bar("70%", 17, 7)}</div>}
        <p style={{ margin: "8px 0 0", fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.muted, lineHeight: 1.45 }}>
          Everything that moved in the last day, newest first. Each row says where it came from and how it was graded.
        </p>
      </div>

      {/* What just came out (borst 2026-12-04): a release stays 18h with its actual from the publisher, the forecast in
          neutral words, BTC's own 15-minute move after it (no cause claimed) and the paper engine around it as counts. */}
      {wire && Array.isArray(wire.released) && wire.released.length > 0 && (
        <div style={{ ...wireCard, ...blockGap }}>
          <CardHead label="RELEASED · LAST 18 HOURS" />
          {wire.released.map((c) => (
            <div key={c.id} style={{ ...timedRow, marginTop: INNER }}>
              <span style={timeStyle}>{wireWhen(c.at, now)}</span>
              <div style={{ minWidth: 0, fontFamily: UI, fontSize: WIRE_TYPE.body, lineHeight: 1.4, color: C.text.bright, ...pretty }}>
                {/* The brief (stored by lab-api once the actuals and BTC's move are in): 2–3 factual sentences, ink. */}
                {c.summary && <p style={{ margin: "0 0 6px", fontFamily: UI, fontSize: WIRE_TYPE.body, lineHeight: 1.45, color: C.text.bright, ...pretty }}><Fit text={c.summary} /></p>}
                {c.items.map((i) => (
                  <div key={i.title} style={{ marginTop: i === c.items[0] ? 0 : 6 }}>
                    <Fit text={i.title} />
                    <span style={{ display: "block", marginTop: 2, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: i.actual ? C.text.fog : C.text.muted, ...pretty }}><Fit text={i.line} /></span>
                  </div>
                ))}
                <span style={{ display: "block", marginTop: 6, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, ...pretty }}><Fit text={c.btcLine} /></span>
                <span style={{ display: "block", marginTop: 2, fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.muted, ...pretty }}><Fit text={c.paperLine} /></span>
                <span style={{ display: "flex", flexWrap: "wrap", gap: "0 12px", marginTop: 4, fontFamily: UI, fontSize: WIRE_TYPE.small }}>
                  {c.sources.map((src) => (
                    <a key={src.url} href={src.url} target="_blank" rel="noopener noreferrer nofollow" className="nx-text-action" style={{ ...wireAction, margin: 0 }}>{src.name} <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></a>
                  ))}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* What is coming. */}
      {wire && wire.upcoming.length > 0 && (
        <div style={{ ...wireCard, ...blockGap }}>
          <CardHead label="COMING UP · NEXT 12 HOURS" />
          {wire.upcoming.map((s) => (
            <div key={s.id} style={{ ...timedRow, marginTop: INNER }}>
              <span style={s.t - now <= 3_600_000 ? { ...timeStyle, color: C.text.bright } : timeStyle}>{wireWhen(s.t, now)}</span>
              <span style={{ minWidth: 0, fontFamily: UI, fontSize: WIRE_TYPE.body, lineHeight: 1.4, color: C.text.bright, ...pretty }}>
                <Fit text={s.title} />
                {/* Its stats on their own line, each one whole ("forecast 4.1%", "previous 165K"). */}
                {(s.impact || s.detail) && <span style={{ display: "block", marginTop: 2, color: C.text.muted, ...pretty }}><Fit text={[s.impact, s.detail].filter(Boolean).join(" · ")} /></span>}
              </span>
            </div>
          ))}
          {onOpenBoard && <CardFoot right={<button type="button" className="nx-text-action" style={wireAction} onClick={() => onOpenBoard("calendar")}>The week <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button>} />}
        </div>
      )}

      {/* What is open. Paper runs now (borst 2026-11-29): each registered read holding an open paper trade, newest first.
          A count of 30 and one trade's R each, never a sum; the row opens the read's paper run. Pinned on every filter
          (borst 2026-11-29). Nothing open = says so, with the last paper event. */}
      {!hideRuns && wire && Array.isArray(wire.runs) && wire.runs.length === 0 && (
        <div style={{ ...wireCard, ...blockGap }}>
          <CardHead label="PAPER TRADES OPEN NOW · 0" />
          <div style={{ marginTop: INNER, fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog, lineHeight: 1.45 }}>No strategy has a paper trade open right now.</div>
          {Array.isArray(wire.paperRecent) && wire.paperRecent[0] && (() => { const e = wire.paperRecent[0]; return (
            <Link to={`/proof/paper/${encodeURIComponent(e.axis)}`} style={{ display: "block", textDecoration: "none", marginTop: INNER, fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.bright, lineHeight: 1.4 }}>
              <Fit text={`Latest: ${e.name}`} /><span style={{ display: "block", marginTop: 2, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}><Fit text={`${paperEventLine(e)} · ${ago(Date.parse(e.t))}`} /></span>
            </Link>
          ); })()}
        </div>
      )}
      {!hideRuns && wire && Array.isArray(wire.runs) && wire.runs.length > 0 && (
        <div style={{ ...wireCard, ...blockGap }}>
          <CardHead label={`PAPER TRADES OPEN NOW · ${wire.runs.length}`} />
          {(allPeeks ? wire.runs : wire.runs.slice(0, PEEKS_FIRST)).map((p) => (
            <div key={p.axis} style={{ marginTop: INNER }}>
              <Link to={`/proof/paper/${encodeURIComponent(p.axis)}`} style={{ display: "block", textDecoration: "none" }}>
                <span style={{ display: "block", fontFamily: UI, fontSize: WIRE_TYPE.body, fontWeight: 600, color: C.text.bright, lineHeight: 1.35, ...pretty }}><Fit text={p.name} /></span>
                <span style={{ display: "block", fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog, marginTop: 2, lineHeight: 1.45, ...pretty }}><Fit text={peekLine(p)} /></span>
              </Link>
              {/* Run this on paper (borst 2026-12-04): your own paper agent on this read, one tap + one signature. */}
              {canRunOnPaper(p.axis) && (
                <button type="button" className="nx-text-action" onClick={() => openPaperLink(p.axis, navigate)}
                  style={{ ...wireAction, margin: "-10px 0 -14px" }}>Run this on paper <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button>
              )}
            </div>
          ))}
          <div style={{ marginTop: INNER, fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.muted, lineHeight: 1.45 }}>{PEEKS_LINE}</div>
          <CardFoot
            left={wire.runs.length > PEEKS_FIRST && (
              <button type="button" onClick={() => setAllPeeks(!allPeeks)} className="nx-text-action" style={wireAction}>
                {allPeeks ? "Show fewer" : `Show all ${wire.runs.length}`}
              </button>
            )}
            right={<Link to="/proof" className="nx-text-action" style={wireAction}>See the full record <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></Link>} />
        </div>
      )}
      {!wire && !failed && (
        <div aria-hidden style={{ ...wireCard, ...blockGap }}>
          {bar("46%", 10)}{bar("64%", 13, INNER + 2)}{bar("88%", 12, 4)}{bar("58%", 13, INNER + 2)}{bar("80%", 12, 4)}
        </div>
      )}

      {/* The filter: right above the stream it filters. Each chip is a 44px target. */}
      <div role="group" aria-label="Filter" style={{ display: "flex", gap: "0 8px", marginTop: 4, paddingLeft: WIRE_INSET, paddingRight: WIRE_INSET, overflowX: isMobile ? "auto" : "visible", flexWrap: isMobile ? "nowrap" : "wrap", paddingBottom: isMobile ? CHIP_SCROLL_GAP : 2, WebkitOverflowScrolling: "touch" }}>
        {WIRE_CHIPS.map((id) => WIRE_FILTERS.find((f) => f.id === id)!).map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); setAll(false); }} style={chip}>
            <span style={pill(filter === f.id)}>{f.label}</span>
          </button>
        ))}
      </div>

      {failed && wire && <div style={{ padding: `0 ${WIRE_INSET}px`, fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.muted, lineHeight: 1.45 }}>Couldn’t refresh: showing the version from {wireWhen(wire.builtAt, now)} ago.</div>}

      {/* What is new since you looked, then the rest. Could not load = a row in the rows' own type, never a blank. */}
      {failed && !wire && (
        <div style={{ ...rowFrame, marginTop: 6 }}><span /><span style={{ fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog, lineHeight: 1.45 }}>Couldn’t load updates right now.</span></div>
      )}
      {!wire && !failed && (
        <div aria-hidden style={{ marginTop: 6 }}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} style={{ ...rowFrame, alignItems: "start" }}>
              {bar("70%", 12, 1)}
              <span>{bar("34%", 10)}{bar("90%", 15, 6)}{bar("62%", 12, 6)}</span>
            </div>
          ))}
        </div>
      )}

      {wire && (
        <div>
          {newLine && !quietNow && <Marker text={newLine} />}
          {/* The quiet state (borst 2026-11-29): when nothing is new, or nothing is on this filter, the last 3 paper events
              across every read still show, so the engine is visible between events. One trade's R each, never a sum. */}
          {quiet && (
            <div style={{ ...wireCard, margin: `${newLine ? 6 : GAP}px 0 ${GAP}px` }}>
              <CardHead label="LATEST PAPER TRADES" />
              {wire.paperRecent!.map((e) => (
                <Link key={`${e.axis}:${e.kind}:${e.t}`} to={`/proof/paper/${encodeURIComponent(e.axis)}`} style={{ ...timedRow, textDecoration: "none", marginTop: INNER }}>
                  <span style={timeStyle}>{wireWhen(Date.parse(e.t), now)}</span>
                  <span style={{ minWidth: 0, fontFamily: UI, fontSize: WIRE_TYPE.body, lineHeight: 1.4, color: C.text.bright }}>
                    <Fit text={e.name} /><span style={{ display: "block", marginTop: 2, fontFamily: MONO, fontSize: WIRE_TYPE.small, color: C.text.fog }}><Fit text={paperEventLine(e)} /></span>
                  </span>
                </Link>
              ))}
            </div>
          )}
          {shown.map((r, i) => (
            <Fragment key={r.id}>
            {split && split.newCount > 0 && i === split.newCount && <Marker text="Already seen" separator />}
            <article style={r.kind === "NEWS" ? rowFrame : { ...rowFrame, boxShadow: `inset 2px 0 0 ${C.borderStrong}` }}>
              <span style={{ ...timeStyle, paddingTop: 1 }}>{wireWhen(r.t, now)}</span>
              <div style={{ minWidth: 0 }}>
                {/* What it is: the kind, then the coin. */}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline", fontFamily: MONO, fontSize: WIRE_TYPE.label, letterSpacing: "0.06em", color: C.text.fog, textTransform: "uppercase" }}>
                  <span>{(WIRE_KINDS as Record<string, string>)[r.kind] ?? r.kind}</span>
                  {r.coin && <span style={{ color: C.text.bright }}><CoinLink coin={r.coin} /></span>}
                </div>
                {r.link ? (
                  <a href={r.link} target="_blank" rel="noopener noreferrer nofollow" style={titleStyle}><Fit text={r.title} /></a>
                ) : r.path ? (
                  <Link to={r.path} style={titleStyle}><Fit text={r.title} /></Link>
                ) : (
                  <div style={titleStyle}><Fit text={r.title} /></div>
                )}
                {r.detail && <div style={{ marginTop: 4, fontFamily: UI, fontSize: WIRE_TYPE.body, lineHeight: 1.45, color: C.text.fog, ...pretty }}><Fit text={r.detail} /></div>}
                {/* Where it came from, then how it was graded: one line, the same order on every row. */}
                {(r.source || r.graded) && (
                  <div style={{ marginTop: 4, fontFamily: UI, fontSize: WIRE_TYPE.small, lineHeight: 1.45, color: C.text.muted, overflowWrap: "break-word" }}>
                    {r.source && <span style={{ color: C.text.fog }}><Fit text={`${r.source}${r.graded ? " ·" : ""}`} /></span>}
                    {r.source && r.graded ? " " : ""}
                    <Fit text={r.graded} />
                  </div>
                )}
              </div>
            </article>
            </Fragment>
          ))}
          {rows.length === 0 && (
            <div style={rowFrame}>
              <span />
              <span style={{ fontFamily: UI, fontSize: WIRE_TYPE.body, color: C.text.fog, lineHeight: 1.45 }}>
                {filter === "mine" ? (mine !== null ? "None of your calls opened, hit their first target or were graded in the last day." : "Couldn’t load your calls right now.") : "Nothing here in the last day."}
              </span>
            </div>
          )}
          {rows.length > collapsedCount && (
            <div style={{ padding: `${INNER}px ${WIRE_INSET}px 0`, borderTop: `1px solid ${C.border}` }}>
              <button type="button" onClick={() => setAll(!all)} className="nx-text-action" style={{ ...wireAction, margin: 0 }}>
                {all ? "Show fewer" : `Show all ${rows.length}`}
              </button>
            </div>
          )}
          {(wire.unread.length > 0 || (wallet && mine === null)) && (
            <div style={{ padding: `${INNER}px ${WIRE_INSET}px 0`, fontFamily: UI, fontSize: WIRE_TYPE.small, color: C.text.muted, lineHeight: 1.45, ...pretty }}><Fit text={`Couldn’t load right now: ${[...wire.unread, ...(wallet && mine === null ? ["your calls"] : [])].join(", ")}.`} /></div>
          )}
          {onOpenBoard && (
            <div style={{ padding: `${INNER}px ${WIRE_INSET}px 0`, display: "flex", flexWrap: "wrap", gap: "0 14px", alignItems: "center" }}>
              <span style={wireLabel}>MORE DETAIL</span>
              {boardsAt("wire").map((b) => (
                <button key={b.id} type="button" className="nx-text-action" style={{ ...wireAction, margin: 0 }} onClick={() => onOpenBoard(b.id)}>{WIRE_BOARD_WORDS[b.id] ?? b.label} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default TheWire;
