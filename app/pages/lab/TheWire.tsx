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
// Layout (borst 2026-12-03): the "PAPER TRADES OPEN NOW · N" label never splits, so the count can't wrap onto a line by
// itself at any width; the "See the full record" link drops under it instead. The label is one inline-block, nowrap and
// never shrunk by its flex row, so it is a single unbreakable unit (ordinary spaces kept, so the text is unchanged).
// Layout only: no wording or number changed.
import { Fragment, useEffect, useState } from "react";
import { useAccount } from "@orderly.network/hooks";
import { Link } from "react-router-dom";
import { C, MONO, UI, CHIP_SCROLL_GAP } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { WIRE_FILTERS, WIRE_KINDS, filterWire, wireWhen, myCallRows, withMine, wireSeenSplit, wireSummary, WIRE_SEEN_KEY, WIRE_DEFAULT_FILTER, WIRE_FILTER_KEY } from "@/lib/wire.mjs";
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

type Row = { id: string; kind: string; t: number; coin: string | null; title: string; detail?: string | null; source?: string; graded?: string | null; path?: string | null; link?: string | null };
type Soon = { id: string; kind: "MACRO" | "MARKET"; t: number; title: string; impact?: string | null; detail?: string | null; coins?: string[] };
// A paper peek (borst 2026-11-29): a registered read whose paper run holds an open trade (app/lib/wirePipeline.mjs).
type Peek = { axis: string; name: string; count: number | null; target: number; open: { coin: string; side: string; openedAt: string | null }; last: { coin: string; side: string; exit: string; r: number | null } | null };
type PaperEvent = { axis: string; name: string; kind: "open" | "close"; coin: string; side: string; exit?: string; r?: number | null; t: string };
type Wire = { rows: Row[]; upcoming: Soon[]; unread: string[]; builtAt: number; runs?: Peek[]; paperRecent?: PaperEvent[] };
const PEEKS_FIRST = 3;
/** Filters the paper peeks show under: the reads' own views. */
const startFilter = () => {
  try { const v = localStorage.getItem(WIRE_FILTER_KEY); if (v && WIRE_FILTERS.some((f) => f.id === v && !("wallet" in f && f.wallet))) return v; } catch { /* storage blocked */ }
  return WIRE_DEFAULT_FILTER;
};

export function TheWire({ onOpenBoard }: { onOpenBoard?: (id: string) => void }) {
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
  const summary = wire ? (wireSummary(merged, lastLook, now) as string | null) : null;
  const split = wireSeenSplit(rows, lastLook) as { newCount: number; at: number } | null;
  const shown = all ? rows : rows.slice(0, Math.max(FIRST, split && split.newCount < 20 ? split.newCount + 1 : 0));
  const newLine = split ? `${split.newCount === 0 ? "Nothing new" : `${split.newCount} new`} since your last look ${wireWhen(split.at, now)}${wireWhen(split.at, now) === "now" ? "" : " ago"}` : null;
  const chip = (on: boolean): React.CSSProperties => ({
    flexShrink: 0, fontFamily: UI, fontSize: 13, fontWeight: on ? 600 : 500, cursor: "pointer", padding: "6px 12px",
    borderRadius: 999, background: on ? C.accent : "transparent", color: on ? C.canvas : C.text.fog,
    border: `1px solid ${on ? C.accent : C.borderStrong}`,
  });
  const link: React.CSSProperties = { fontFamily: UI, fontSize: 13, color: C.text.fog, background: "none", border: "none", padding: 0, cursor: "pointer" };
  // The paper-trades label: one atomic, unbreakable unit (inline-block + nowrap, never shrunk by its flex row).
  const paperLabel: React.CSSProperties = { display: "inline-block", flexShrink: 0, whiteSpace: "nowrap", fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted };
  // The full boards behind the Wire's rows: every headline, the week ahead, world-event markets (app/lib/intelLenses.mjs).
  const WIRE_BOARD_WORDS: Record<string, string> = { news: "All headlines", calendar: "The week ahead", catalysts: "World events" };
  const titleStyle: React.CSSProperties = { display: "block", fontFamily: UI, fontSize: isMobile ? 15 : 14, fontWeight: 600, lineHeight: 1.35, color: C.text.bright, textDecoration: "none", marginTop: 3 };

  return (
    <section aria-label="What changed today" style={{ marginTop: isMobile ? 8 : 16, marginBottom: isMobile ? 24 : 32 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <div style={{ fontFamily: UI, fontSize: 17, fontWeight: 600, letterSpacing: "-0.01em", color: C.text.bright }}>What changed today</div>
        {wire && <span style={{ fontFamily: MONO, fontSize: 10, color: C.text.muted }}>updated {wireWhen(wire.builtAt, now)}{wireWhen(wire.builtAt, now) === "now" ? "" : " ago"}</span>}
      </div>
      <div style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, marginTop: 4, lineHeight: 1.45 }}>
        Everything that moved in the last day, newest first. Each row says where it came from and how it was graded.
      </div>

      {/* The summary (visual pass 2026-11-26): counted from the rows below, every filter, since this device's last look. */}
      {summary && <p style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 14.5, lineHeight: 1.5, color: C.text.bright }}>{summary}</p>}

      {wire && wire.upcoming.length > 0 && (
        <div style={{ marginTop: 12, padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 8, background: C.surfaceAlt }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
            <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted }}>COMING UP · NEXT 12 HOURS</span>
            {onOpenBoard && <button type="button" className="nx-text-action" style={{ ...link, fontSize: 12 }} onClick={() => onOpenBoard("calendar")}>The week →</button>}
          </div>
          {wire.upcoming.map((s) => (
            <div key={s.id} style={{ display: "flex", gap: 10, marginTop: 6, alignItems: "baseline" }}>
              <span style={{ flexShrink: 0, width: 56, fontFamily: MONO, fontSize: 11, color: C.text.fog }}>{wireWhen(s.t, now)}</span>
              <span style={{ fontFamily: UI, fontSize: 13, lineHeight: 1.4, color: C.text.bright }}>
                {s.title}{s.impact ? <span style={{ color: C.text.muted }}> · {s.impact}</span> : null}
                {s.detail ? <span style={{ color: C.text.muted }}> · {s.detail}</span> : null}
              </span>
            </div>
          ))}
        </div>
      )}

      <div role="group" aria-label="Filter" style={{ display: "flex", gap: 8, marginTop: 12, overflowX: isMobile ? "auto" : "visible", flexWrap: isMobile ? "nowrap" : "wrap", paddingBottom: isMobile ? CHIP_SCROLL_GAP : 2, WebkitOverflowScrolling: "touch" }}>
        {WIRE_FILTERS.filter((f) => !("wallet" in f && f.wallet) || wallet).map((f) => (
          <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); setAll(false); }} style={chip(filter === f.id)}>{f.label}</button>
        ))}
      </div>

      {/* Paper runs now (borst 2026-11-29): each registered read holding an open paper trade, newest first. A count of 30
          and one trade's R each, never a sum; the row opens the read's paper run. */}
      {/* Pinned on every filter (borst 2026-11-29). Nothing open = says so, with the last paper event. */}
      {wire && Array.isArray(wire.runs) && wire.runs.length === 0 && (
        <div style={{ marginTop: 12, padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 8, background: C.surfaceAlt }}>
          <span style={paperLabel}>PAPER TRADES OPEN NOW · 0</span>
          <div style={{ marginTop: 6, fontFamily: UI, fontSize: 13, color: C.text.fog, lineHeight: 1.45 }}>No strategy has a paper trade open right now.</div>
          {Array.isArray(wire.paperRecent) && wire.paperRecent[0] && (() => { const e = wire.paperRecent[0]; return (
            <Link to={`/proof/paper/${encodeURIComponent(e.axis)}`} style={{ display: "block", textDecoration: "none", marginTop: 4, fontFamily: UI, fontSize: 13, color: C.text.bright, lineHeight: 1.4 }}>
              Latest: {e.name}<span style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog }}> · {paperEventLine(e)} · {wireWhen(Date.parse(e.t), now)}{wireWhen(Date.parse(e.t), now) === "now" ? "" : " ago"}</span>
            </Link>
          ); })()}
        </div>
      )}
      {wire && Array.isArray(wire.runs) && wire.runs.length > 0 && (
        <div style={{ marginTop: 12, padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 8, background: C.surfaceAlt }}>
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "4px 8px", alignItems: "baseline" }}>
            <span style={paperLabel}>PAPER TRADES OPEN NOW · {wire.runs.length}</span>
            <Link to="/proof" className="nx-text-action" style={{ ...link, fontSize: 12 }}>See the full record →</Link>
          </div>
          {(allPeeks ? wire.runs : wire.runs.slice(0, PEEKS_FIRST)).map((p) => (
            <Link key={p.axis} to={`/proof/paper/${encodeURIComponent(p.axis)}`} style={{ display: "block", textDecoration: "none", marginTop: 8 }}>
              <span style={{ display: "block", fontFamily: UI, fontSize: 13, fontWeight: 600, color: C.text.bright, lineHeight: 1.35 }}>{p.name}</span>
              <span style={{ display: "block", fontFamily: MONO, fontSize: 11, color: C.text.fog, marginTop: 2, lineHeight: 1.45 }}>{peekLine(p)}</span>
            </Link>
          ))}
          {wire.runs.length > PEEKS_FIRST && (
            <button type="button" onClick={() => setAllPeeks(!allPeeks)} className="nx-text-action" style={{ ...link, fontSize: 12, marginTop: 8 }}>
              {allPeeks ? "Show fewer" : `Show all ${wire.runs.length}`}
            </button>
          )}
          <div style={{ marginTop: 8, fontFamily: UI, fontSize: 11.5, color: C.text.muted, lineHeight: 1.45 }}>{PEEKS_LINE}</div>
        </div>
      )}

      {failed && !wire && <div style={{ marginTop: 12, fontFamily: UI, fontSize: 13, color: C.text.muted }}>Couldn’t load updates right now.</div>}
      {failed && wire && <div style={{ marginTop: 10, fontFamily: UI, fontSize: 12, color: C.text.muted }}>Couldn’t refresh: showing the version from {wireWhen(wire.builtAt, now)} ago.</div>}
      {!wire && !failed && <div style={{ marginTop: 12, fontFamily: MONO, fontSize: 11, color: C.text.faint }}>Loading…</div>}

      {wire && (
        <div style={{ marginTop: 10 }}>
          {newLine && (
            <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", color: C.text.muted, paddingBottom: 6 }}>{newLine.toUpperCase()}</div>
          )}
          {/* The quiet state (borst 2026-11-29): when nothing is new, or nothing is on this filter, the last 3 paper events
              across every read still show, so the engine is visible between events. One trade's R each, never a sum. */}
          {((split && split.newCount === 0) || rows.length === 0) && Array.isArray(wire.paperRecent) && wire.paperRecent.length > 0 && (
            <div style={{ margin: "0 0 10px", padding: "8px 12px", border: `1px solid ${C.border}`, borderRadius: 8, background: C.surfaceAlt }}>
              <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted }}>LATEST PAPER TRADES</div>
              {wire.paperRecent.map((e) => (
                <Link key={`${e.axis}:${e.kind}:${e.t}`} to={`/proof/paper/${encodeURIComponent(e.axis)}`} style={{ display: "flex", gap: 10, alignItems: "baseline", textDecoration: "none", marginTop: 6 }}>
                  <span style={{ flexShrink: 0, width: 32, fontFamily: MONO, fontSize: 11, color: C.text.muted }}>{wireWhen(Date.parse(e.t), now)}</span>
                  <span style={{ minWidth: 0, fontFamily: UI, fontSize: 13, lineHeight: 1.4, color: C.text.bright }}>
                    {e.name}<span style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog }}> · {paperEventLine(e)}</span>
                  </span>
                </Link>
              ))}
            </div>
          )}
          {shown.map((r, i) => (
            <Fragment key={r.id}>
            {split && split.newCount > 0 && i === split.newCount && (
              <div role="separator" aria-label="Already seen" style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0 2px", fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted }}>
                <span style={{ flex: 1, height: 1, background: C.borderStrong }} />ALREADY SEEN<span style={{ flex: 1, height: 1, background: C.borderStrong }} />
              </div>
            )}
            <article style={{ display: "flex", gap: 10, padding: "11px 0", borderTop: `1px solid ${C.border}` }}>
              <span style={{ flexShrink: 0, width: 32, fontFamily: MONO, fontSize: 11, color: C.text.muted, paddingTop: 1 }}>{wireWhen(r.t, now)}</span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "baseline", fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", color: C.text.muted }}>
                  <span style={{ color: C.text.fog, textTransform: "uppercase" }}>{(WIRE_KINDS as Record<string, string>)[r.kind] ?? r.kind}</span>
                  {r.coin && <span style={{ color: C.text.bright }}><CoinLink coin={r.coin} /></span>}
                  {r.source && <span>{r.source}</span>}
                </div>
                {r.link ? (
                  <a href={r.link} target="_blank" rel="noopener noreferrer nofollow" style={titleStyle}>{r.title}</a>
                ) : r.path ? (
                  <Link to={r.path} style={titleStyle}>{r.title}</Link>
                ) : (
                  <div style={titleStyle}>{r.title}</div>
                )}
                {r.detail && !isMobile && <div style={{ marginTop: 3, fontFamily: UI, fontSize: 13, lineHeight: 1.45, color: C.text.fog }}>{r.detail}</div>}
                {r.graded && <div style={{ marginTop: 3, fontFamily: UI, fontSize: 12, lineHeight: 1.45, color: C.text.muted }}>{r.graded}</div>}
              </div>
            </article>
            </Fragment>
          ))}
          {rows.length === 0 && (
            <div style={{ padding: "11px 0", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: C.text.muted }}>
              {filter === "mine" ? (mine !== null ? "None of your calls opened, hit their first target or were graded in the last day." : "Couldn’t load your calls right now.") : "Nothing here in the last day."}
            </div>
          )}
          {rows.length > FIRST && (
            <button type="button" onClick={() => setAll(!all)} className="nx-text-action" style={{ marginTop: 8, fontFamily: UI, fontSize: 13, color: C.text.fog, background: "none", border: "none", padding: 0, cursor: "pointer" }}>
              {all ? "Show fewer" : `Show all ${rows.length}`}
            </button>
          )}
          {(wire.unread.length > 0 || (wallet && mine === null)) && (
            <div style={{ marginTop: 8, fontFamily: UI, fontSize: 12, color: C.text.muted }}>Couldn’t load right now: {[...wire.unread, ...(wallet && mine === null ? ["your calls"] : [])].join(", ")}.</div>
          )}
          {onOpenBoard && (
            <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: "6px 14px", alignItems: "baseline" }}>
              <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted }}>MORE DETAIL</span>
              {boardsAt("wire").map((b) => (
                <button key={b.id} type="button" className="nx-text-action" style={link} onClick={() => onOpenBoard(b.id)}>{WIRE_BOARD_WORDS[b.id] ?? b.label} →</button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default TheWire;
