// THE MARKET TABLE (Lab home, under the Wire; borst 2026-11-20, terminal step 4): one row per coin, each input in its own
// column, sortable by any of them. GET /intel/table (lab-api routes-table.mjs, rules app/lib/marketTable.mjs). No
// combined score; the default order is open interest, and a cell past a stated line is marked, never summed. Tapping a
// row opens the coin's drawer. Phone: the coin column stays put while the rest scrolls sideways.
// YOUR COINS FIRST (borst 2026-11-20): coins on this device's watchlist (the drawer's ☆, or the ☆ on a row) stay on top
// whatever the table sorts by; they sort among themselves by the same column, everything else sorts underneath.
// TABS (visual pass, borst 2026-11-26): Funding · Venues · Positioning · Smart over the table, chips like the Wire's
// (a scrolling row on a phone). A tab = the coin, that one column and OI, sorted by it, with its full board one tap away.
// "All columns" is the full table, unchanged. Rules: TABLE_TABS / tabColumns / tabSort in app/lib/marketTable.mjs.
// Plain-language words (borst 2026-12-03): copy only. The component, its props and every computed number are unchanged.
// Column names, tab names, the paper chip and the cell words come from app/lib/marketTable.mjs (shared with other
// surfaces), and the board names from app/lib/intelLenses.mjs, so they are not reworded here.
// Fit (borst 2026-12-03): the compact fit (tighter cell padding and type, headers and cells may wrap onto a second line,
// the coin cell stacks: name, price, move, then ☆ and Call underneath, and no 760px minimum width) applies on a phone AND
// whenever the table's own box is narrower than the full desktop table (TIGHT_BELOW px), measured, not guessed from the
// screen width. So at any desktop width the last column headers ("Reads", "OI") are never cut mid-word and OI is not hidden
// behind a sideways scroll. A box wide enough for the full table keeps the roomy desktop layout; the phone view is
// unchanged. Layout only: no wording, no number, no column or sort changed. The sideways scroll box stays as the safety net.
// Phone fix (borst 2026-12-04): #502's coin cell carried overflowWrap "anywhere", which made its narrowest possible width
// one character, so the column fell to ~32px ("HYP" / "E", vertical "Call"). The cell now breaks only between words, holds
// a 76px floor (minWidth, not just width), Call never wraps, and on a phone the "All columns" table keeps a 560px floor
// (above the ~480px the nine columns need): the sticky coin column + sideways scroll is the phone design. The floor is
// phone-only: a narrow desktop box (the 1280px terminal's ~510px centre) fits its own natural width, as #503 intended.
import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAccount, usePositionStream } from "@orderly.network/hooks";
import { handOffCall } from "@/lib/callHandoff";
import { C, MONO, UI, SIGNAL, LINE, CHIP_SCROLL_GAP } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { pressKey } from "@/utils/a11y";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { boardsAt, boardForColumn } from "@/lib/intelLenses.mjs";
import {
  TABLE_COLUMNS, DEFAULT_SORT, nextSort, usdShort, fundingCell, oiVolCell, gapCell, smartCell, forecastCell,
  newsCell, readsCell, yourCoinsFirst, paperOpenRows, paperOpenChip, TABLE_TABS, tabSort, yourMarks, openCallCoins, sinceLook, sinceLookCell,
  TABLE_INTRO, tableColumns, rowBadges, leanPoint, rangePoint, fundingWord, INLINE_COLUMNS,
} from "@/lib/marketTable.mjs";
import { readWatch, toggleWatchCoin } from "@/lib/watchStore";
import { WATCH_EVENT, WATCH_MAX } from "@/lib/watchlist.mjs";
import { wireWhen } from "@/lib/wire.mjs";
import { readLastCopy, writeLastCopy } from "@/lib/lastCopy.mjs";
import { useLiveRows, liveMark, liveChange24h } from "@/hooks/useLivePrices";
import { CoinLogo } from "@/components/CoinLogo";
import { resolvePerpSymbol } from "@/lib/ticker.mjs";

const TABLE_URL = "https://og.nexustradinglabs.com/intel/table";
const LAST_KEY = "nx_table_last_v1"; // the last table this device read: drawn at once on the next visit, with its own age
const tableOk = (b: { rows?: unknown[] }) => Array.isArray(b?.rows) && b.rows.length > 0;
const REFRESH_MS = 60_000;
const FIRST = 15;
// Below this box width the full desktop table (760px minimum, roomy cells) would scroll sideways and cut its last headers.
const TIGHT_BELOW = 900;
const UNREAD_WORDS: Record<string, string> = { markets: "Orderly markets", venues: "other venues' funding", smart: "smart money", forecasts: "forecasts", news: "news", reads: "paper trades" };

type Row = {
  coin: string; price: number; change24hPct: number | null; oiUsd: number; volUsd: number | null;
  funding8hPct: number | null; fundingPast: "LONGS" | "SHORTS" | null; oiVol: number | null; oiVolPast: boolean;
  gap: number | null; smart: { long: number; short: number; side: string } | null;
  forecast: { divergent: number; total: number } | null; news: number | null; reads: Array<{ axis: string; side: string }> | null;
  pinned?: boolean; thin?: boolean;
};
type Table = { rows: Row[]; others?: Row[]; leftOut: number; unread: string[]; builtAt: number };

const price = (p: number) => (p >= 1000 ? p.toLocaleString("en-US", { maximumFractionDigits: 0 }) : p >= 1 ? p.toFixed(2) : p.toPrecision(3));

/**
 * A cell past its stated line (borst 2026-12-04, "outliers jump off the table"): the value in a soft amber pill, the
 * caution colour's own background and hairline (theme SIGNAL.watchBg / LINE.watch); funding adds the Intel tape's word.
 * Under the line it is the plain value.
 */
function PastPill({ on, word, children }: { on: boolean; word?: string | null; children: React.ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end" }}>
      <span style={{ color: SIGNAL.watch, fontWeight: 600, background: SIGNAL.watchBg, border: `1px solid ${LINE.watch}`, borderRadius: 4, padding: "1px 5px" }}>{children}</span>
      {word && <span style={{ fontFamily: MONO, fontSize: 9.5, color: SIGNAL.watch, marginTop: 2 }}>{word}</span>}
    </span>
  );
}

/** Top wallets' lean as a dot on a short track: short end left, long end right, a tick at even. Ink, never green/red. */
function LeanMark({ p }: { p: { pos: number; side: string } | null }) {
  if (!p) return null;
  const leaning = p.side === "LONG" || p.side === "SHORT";
  return (
    <span aria-hidden="true" title="Tracked wallets: short end left, long end right" style={{ display: "block", position: "relative", width: 40, height: 8, margin: "4px 0 0 auto" }}>
      <span style={{ position: "absolute", left: 0, right: 0, top: 3.5, height: 1, background: C.borderStrong }} />
      <span style={{ position: "absolute", left: "50%", top: 1, width: 1, height: 6, background: C.borderStrong }} />
      <span style={{ position: "absolute", left: `calc(${p.pos * 100}% - 3px)`, top: 1, width: 6, height: 6, borderRadius: "50%", background: leaning ? C.text.bright : C.text.muted }} />
    </span>
  );
}

/** Where the live mark sits in the last 24h: a dot between the day's low (left) and high (right). Ink; a fact, no cue. */
function RangeMark({ p }: { p: { pos: number; low: number; high: number } | null }) {
  if (!p) return null;
  return (
    <span title={`24h range ${p.low} – ${p.high}`} aria-label={`24 hour range: ${Math.round(p.pos * 100)}% of the way from the low to the high`}
      style={{ display: "block", position: "relative", width: 52, height: 6, marginTop: 4 }}>
      <span style={{ position: "absolute", left: 0, right: 0, top: 2.5, height: 1, background: C.borderStrong }} />
      <span style={{ position: "absolute", left: 0, top: 0, width: 1, height: 6, background: C.borderStrong }} />
      <span style={{ position: "absolute", right: 0, top: 0, width: 1, height: 6, background: C.borderStrong }} />
      <span style={{ position: "absolute", left: `calc(${p.pos * 100}% - 2.5px)`, top: 0.5, width: 5, height: 5, borderRadius: "50%", background: C.text.fog }} />
    </span>
  );
}

export function MarketTable({ onOpenBoard }: { onOpenBoard?: (id: string) => void }) {
  const isMobile = useIsMobile();
  // The table box's own width (ResizeObserver): the compact fit follows the box, not the screen.
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [boxW, setBoxW] = useState(0);
  useEffect(() => {
    if (!box) return;
    const read = () => setBoxW(box.clientWidth);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);
  const tight = isMobile || (boxW > 0 && boxW < TIGHT_BELOW);
  const [table, setTable] = useState<Table | null>(() => readLastCopy(LAST_KEY, { valid: tableOk }) as Table | null);
  const [failed, setFailed] = useState(false);
  const [sort, setSort] = useState<{ col: string; dir: string }>({ ...DEFAULT_SORT });
  const [all, setAll] = useState(false);
  const [tab, setTab] = useState("all");
  const [paperOnly, setPaperOnly] = useState(false); // "Paper open (N)": the strict view; the default keeps every market
  const cols = tableColumns(tab) as string[]; // Prediction bets + News show as row tags (rowBadges), not columns
  const shows = (id: string) => cols.includes(id);
  const tabNow = TABLE_TABS.find((t) => t.id === tab) ?? TABLE_TABS[0];
  const pickTab = (id: string) => { setTab(id); setSort(tabSort(id) as { col: string; dir: string }); setAll(false); };
  const [help, setHelp] = useState(false);
  const [watched, setWatched] = useState<string[]>(() => readWatch().coins);
  // the Watching panel's baselines (price + time of your last look), READ only here: the table never moves them
  const [seen, setSeen] = useState<Record<string, { price?: number; at?: number }>>(() => readWatch().seen as Record<string, { price?: number; at?: number }>);
  const [full, setFull] = useState(false);
  // Table → call (2026-11-21): "Call" on a row asks the side right under it; the trader picks, never the table.
  const [callFor, setCallFor] = useState<string | null>(null);
  const navigate = useNavigate();
  // Activity dots on your coins (2026-11-21): YOUR open public call (the Spot chips' source) and YOUR open Orderly position.
  const { state: acct } = useAccount();
  const wallet = (acct as { address?: string })?.address ?? null;
  const [{ rows: positionRows }] = usePositionStream();
  const [openCalls, setOpenCalls] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!wallet) { setOpenCalls(null); return; }
    let alive = true;
    sharedJson(`https://og.nexustradinglabs.com/theses/status/${encodeURIComponent(wallet)}`)
      .then((j) => { if (alive) setOpenCalls(openCallCoins(j) as Set<string> | null); })
      .catch(() => { if (alive) setOpenCalls(null); });
    return () => { alive = false; };
  }, [wallet]);
  const marks = useMemo(() => yourMarks(watched, { openCalls, positions: (positionRows ?? null) as Array<{ symbol: string; position_qty?: number }> | null }) as Record<string, { call: boolean; position: boolean }>,
    [watched, openCalls, positionRows]);
  const [now, setNow] = useState(() => Date.now());

  // the device watchlist: the drawer's ☆, the Watching panel and this table stay in step (WATCH_EVENT)
  useEffect(() => {
    const sync = () => { const w = readWatch(); setWatched(w.coins); setSeen(w.seen as Record<string, { price?: number; at?: number }>); };
    window.addEventListener(WATCH_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(WATCH_EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const star = (coin: string) => { const r = toggleWatchCoin(coin); setFull(r.full); };

  useEffect(() => {
    let alive = true;
    const load = () => sharedJson(TABLE_URL)
      .then((j) => { if (!alive) return; if (Array.isArray(j?.rows)) { setTable(j as Table); setFailed(false); writeLastCopy(LAST_KEY, j, { valid: tableOk }); } else setFailed(true); })
      .catch(() => { if (alive) setFailed(true); });
    load();
    const iv = setInterval(() => { load(); setNow(Date.now()); }, REFRESH_MS);
    return () => { alive = false; clearInterval(iv); };
  }, []);

  // One price for every Lab surface (borst 2026-12-04): each row's price is the shared live mark (useLivePrices.ts, the
  // tape's and the coin panel's feed), else the table build's own copy.
  const live = useLiveRows();
  const view = useMemo(() => {
    if (!table) return { pinned: [], rest: [], missing: [] };
    const v = yourCoinsFirst(table, watched, sort.col, sort.dir) as { pinned: Row[]; rest: Row[]; missing: string[] };
    return paperOnly ? { pinned: paperOpenRows(v.pinned) as Row[], rest: paperOpenRows(v.rest) as Row[], missing: [] } : v;
  }, [table, watched, sort, paperOnly]);
  const paperChip = table ? (paperOpenChip(table) as string | null) : null;
  const sorted = view.rest;
  const shown = all ? sorted : sorted.slice(0, FIRST);
  // Compact fit: tighter cells and type, wrapping allowed, so all the columns share the box width (roomy layout when it is wide).
  const cellPad = tight ? "10px 4px" : "10px";
  const cellSize = tight ? 10.5 : 12;
  const group = (label: string) => (
    <tr aria-hidden="true">
      <td colSpan={cols.length} style={{ padding: 0, borderTop: `1px solid ${C.borderStrong}` }}>
        <div style={{ position: "sticky", left: 0, display: "inline-block", padding: "6px 10px", fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted }}>{label}</div>
      </td>
    </tr>
  );
  const renderRow = (row: Row) => {
    const livePx = liveMark(live, row.coin), liveCh = liveChange24h(live, row.coin);
    const r: Row = livePx != null ? { ...row, price: livePx, change24hPct: liveCh ?? row.change24hPct } : row;
    const on = watched.includes(r.coin);
    const asking = callFor === r.coin;
    const callOn = (side: "LONG" | "SHORT") => handOffCall(resolvePerpSymbol(r.coin, Object.keys(live || {})), side, navigate, "market-table");
    const sideBtn = (_side: "LONG" | "SHORT"): React.CSSProperties => ({
      fontFamily: UI, fontSize: 13, fontWeight: 600, padding: "7px 12px", borderRadius: 8, cursor: "pointer", background: "transparent",
      // A side is not money: both in ink (green/red is P&L and price only).
      color: C.text.bright, border: `1px solid ${C.borderStrong}`,
    });
    return (
      <Fragment key={r.coin}>
      <tr role="button" tabIndex={0} aria-label={`Open ${r.coin}`} onClick={() => openMarket(r.coin)} onKeyDown={pressKey(() => openMarket(r.coin))}
        style={{ cursor: "pointer", borderTop: `1px solid ${C.border}` }}>
        <td style={{ position: "sticky", left: 0, zIndex: 1, background: C.canvas, padding: tight ? "8px 4px" : "8px 10px 8px 4px", borderTop: `1px solid ${C.border}`, whiteSpace: tight ? "normal" : "nowrap", width: tight ? 76 : undefined, minWidth: tight ? 76 : undefined }}>
          <div style={{ display: "flex", flexWrap: tight ? "wrap" : "nowrap", alignItems: "center", gap: tight ? "3px 4px" : 4 }}>
            <button type="button" aria-pressed={on} aria-label={on ? `Unpin ${r.coin}` : `Pin ${r.coin} to the top`} title={on ? "Watching: pinned to the top" : "Watch: pin to the top"}
              onClick={(e) => { e.stopPropagation(); star(r.coin); }} onKeyDown={(e) => e.stopPropagation()}
              style={{ order: tight ? 1 : undefined, fontFamily: UI, fontSize: 15, lineHeight: 1, padding: "4px", background: "none", border: "none", cursor: "pointer", color: on ? C.text.bright : C.text.faint }}>{on ? "★" : "☆"}</button>
            <div style={{ order: tight ? 0 : undefined, flexBasis: tight ? "100%" : undefined, minWidth: tight ? 0 : 88 }}>
              <div style={{ fontFamily: MONO, fontSize: 13, fontWeight: 600, color: C.text.bright, display: "flex", alignItems: "center", gap: 5 }}>
                <CoinLogo coin={r.coin} size={14} />
                {r.coin}
                {marks[r.coin]?.call && <span title="You have an open public call on it" aria-label="your open call" style={{ marginLeft: 5, fontSize: 9, color: C.text.bright, verticalAlign: "2px" }}>●</span>}
                {marks[r.coin]?.position && <span title="You hold an open position in it on Orderly" aria-label="your open position" style={{ marginLeft: 3, fontSize: 9, color: C.text.fog, verticalAlign: "2px" }}>○</span>}
              </div>
              <div style={{ fontFamily: MONO, fontSize: 11, color: C.text.muted }}>
                {price(r.price)}{" "}
                {r.change24hPct != null && <span style={{ display: tight ? "block" : undefined, color: r.change24hPct > 0 ? C.pos : r.change24hPct < 0 ? C.neg : C.text.muted }}>{r.change24hPct > 0 ? "+" : r.change24hPct < 0 ? "−" : ""}{Math.abs(r.change24hPct).toFixed(1)}%</span>}
                {r.thin && <span style={{ display: tight ? "block" : undefined }}>{tight ? "small" : " · small"}</span>}
              </div>
              <RangeMark p={rangePoint(live[`PERP_${r.coin}_USDC`])} />
              {rowBadges(r).length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4 }}>
                  {rowBadges(r).map((b) => <span key={b.id} title={b.title} style={{ fontFamily: MONO, fontSize: 9.5, color: C.text.fog, border: `1px solid ${C.borderStrong}`, borderRadius: 4, padding: "0 4px", whiteSpace: "nowrap" }}>{b.text}</span>)}
                </div>
              )}
              {on && (() => {
                const sl = sinceLookCell(sinceLook(r, seen[r.coin]), now) as { move: string; ago: string; dir: number } | null;
                return sl ? (
                  <div title="The price move since you last opened this coin in the Watching panel (this device)" style={{ fontFamily: MONO, fontSize: 10.5, color: C.text.muted }}>
                    <span style={{ color: sl.dir > 0 ? C.pos : sl.dir < 0 ? C.neg : C.text.muted }}>{sl.move}</span> since you last looked {sl.ago}
                  </div>
                ) : null;
              })()}
            </div>
            <button type="button" aria-expanded={asking} aria-label={`Post a call on ${r.coin}`} title={`Post a call on ${r.coin}: you pick the side, levels build from live price`}
              onClick={(e) => { e.stopPropagation(); setCallFor(asking ? null : r.coin); }} onKeyDown={(e) => e.stopPropagation()}
              style={{ order: tight ? 2 : undefined, marginLeft: tight ? 0 : 6, fontFamily: UI, fontSize: tight ? 11 : 12, fontWeight: 600, padding: tight ? "4px 7px" : "4px 9px", borderRadius: 7, cursor: "pointer", whiteSpace: "nowrap", background: asking ? C.accent : "transparent", color: asking ? C.canvas : C.text.fog, border: `1px solid ${asking ? C.accent : C.borderStrong}` }}>Call</button>
          </div>
        </td>
        {shows("funding") && td(<PastPill on={!!r.fundingPast} word={fundingWord(r)}>{fundingCell(r)}</PastPill>)}
        {shows("oiVol") && td(<PastPill on={r.oiVolPast}>{oiVolCell(r)}</PastPill>)}
        {shows("gap") && td(gapCell(r), { dim: r.gap == null })}
        {shows("smart") && td(<>{smartCell(r)}<LeanMark p={leanPoint(r.smart)} /></>, { dim: !r.smart || r.smart.side === "NONE" })}
        {shows("forecast") && td(forecastCell(r), { dim: !r.forecast || r.forecast.divergent === 0 })}
        {shows("news") && td(newsCell(r), { dim: !r.news })}
        {shows("reads") && <td title={r.reads && r.reads.length ? r.reads.map((x) => `${x.axis} (${x.side.toLowerCase()})`).join(", ") : undefined}
          style={{ padding: cellPad, textAlign: "right", fontFamily: MONO, fontSize: cellSize, color: r.reads && r.reads.length ? C.text.bright : C.text.muted }}>{readsCell(r)}</td>}
        {shows("oi") && td(usdShort(r.oiUsd), { dim: true })}
      </tr>
      {asking && (
        <tr>
          <td colSpan={cols.length} style={{ padding: 0, background: C.surfaceAlt }}>
            <div className="nx-fade-in" style={{ position: "sticky", left: 0, display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "10px 10px 12px", maxWidth: "min(100vw - 32px, 640px)" }}>
              <span style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, flexBasis: "100%" }}>Your call on {r.coin}. Which way? Levels build from live price; you post it, and it’s graded from public price.</span>
              <button type="button" style={sideBtn("LONG")} onClick={() => callOn("LONG")}>↑ Long {r.coin}</button>
              <button type="button" style={sideBtn("SHORT")} onClick={() => callOn("SHORT")}>↓ Short {r.coin}</button>
              <button type="button" className="nx-text-action" onClick={() => setCallFor(null)} style={{ fontFamily: UI, fontSize: 13, color: C.text.muted, background: "none", border: "none", padding: "0 4px", cursor: "pointer" }}>Cancel</button>
            </div>
          </td>
        </tr>
      )}
      </Fragment>
    );
  };

  const th = (col: string, label: string, align: "left" | "right" = "right") => {
    const on = sort.col === col;
    return (
      <th key={col} scope="col" aria-sort={on ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
        style={{ position: col === "coin" ? "sticky" : undefined, left: col === "coin" ? 0 : undefined, zIndex: col === "coin" ? 2 : 1, background: C.canvas, padding: 0, textAlign: align, borderBottom: `1px solid ${C.borderStrong}`, whiteSpace: tight && col !== "coin" ? "normal" : "nowrap", verticalAlign: "bottom" }}>
        <button type="button" onClick={() => setSort(nextSort(sort, col))}
          style={{ fontFamily: UI, fontSize: tight ? 10.5 : 12, lineHeight: tight ? 1.2 : undefined, fontWeight: on ? 700 : 500, color: on ? C.text.bright : C.text.muted, background: "none", border: "none", cursor: "pointer", padding: tight ? "8px 4px" : "8px 10px", width: "100%", textAlign: align }}>
          {label}{on ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
        </button>
      </th>
    );
  };
  const td = (content: React.ReactNode, { past = false, dim = false } = {}): React.ReactNode => (
    <td style={{ padding: cellPad, textAlign: "right", whiteSpace: tight ? "normal" : "nowrap", fontFamily: MONO, fontSize: cellSize, color: past ? SIGNAL.watch : dim ? C.text.muted : C.text.fog, fontWeight: past ? 600 : 400 }}>{content}</td>
  );

  return (
    <section aria-label="Every market" style={{ marginBottom: isMobile ? 24 : 32 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "4px 12px", flexWrap: "wrap" }}>
        <div style={{ fontFamily: UI, fontSize: 17, fontWeight: 600, letterSpacing: "-0.01em", color: C.text.bright }}>Every market</div>
        <button type="button" onClick={() => setHelp(!help)} aria-expanded={help} className="nx-text-action"
          style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, background: "none", border: "none", padding: 0, cursor: "pointer" }}>
          {help ? "Hide" : "What the columns mean"}
        </button>
      </div>
      {/* The intro line lives in the drawer (borst 2026-12-04), so the chips and the table sit higher. */}
      {help && <p style={{ margin: "8px 0 0", fontFamily: UI, fontSize: 13, color: C.text.fog, lineHeight: 1.45 }}>{TABLE_INTRO}</p>}
      {help && (
        <dl style={{ margin: "10px 0 0", fontFamily: UI, fontSize: 12, lineHeight: 1.5, color: C.text.fog }}>
          {TABLE_COLUMNS.map((c) => (
            <div key={c.id} style={{ display: "flex", gap: 8, marginTop: 4 }}>
              <dt style={{ flexShrink: 0, width: 84, color: C.text.bright }}>{c.label}</dt>
              <dd style={{ margin: 0 }}>
                {c.help}{INLINE_COLUMNS.includes(c.id) ? " Shown as a small tag on a row, only where there is one." : ""}
                {onOpenBoard && boardForColumn(c.id) && (
                  <> <button type="button" className="nx-text-action" onClick={() => onOpenBoard(boardForColumn(c.id)!.id)}
                    style={{ fontFamily: UI, fontSize: 12, color: C.text.bright, background: "none", border: "none", padding: 0, cursor: "pointer" }}>More detail →</button></>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {/* The tabs: chips like the Wire's, a scrolling row on a phone. */}
      <div role="group" aria-label="Columns" style={{ display: "flex", gap: 8, marginTop: 12, overflowX: isMobile ? "auto" : "visible", flexWrap: isMobile ? "nowrap" : "wrap", paddingBottom: isMobile ? CHIP_SCROLL_GAP : 2, WebkitOverflowScrolling: "touch" }}>
        {/* The strict view (borst 2026-11-29): only coins a registered read holds a paper trade on. Off = every market. */}
        {paperChip && (
          <button type="button" aria-pressed={paperOnly} onClick={() => { setPaperOnly(!paperOnly); setAll(false); }}
            title="Only the coins with a paper trade open right now. A count, not a grade."
            style={{ flexShrink: 0, fontFamily: UI, fontSize: 13, fontWeight: paperOnly ? 600 : 500, cursor: "pointer", padding: "6px 12px", borderRadius: 999, background: paperOnly ? C.accent : "transparent", color: paperOnly ? C.canvas : C.text.fog, border: `1px solid ${paperOnly ? C.accent : C.borderStrong}` }}>{paperChip}</button>
        )}
        {TABLE_TABS.map((t) => {
          const on = tab === t.id;
          return (
            <button key={t.id} type="button" aria-pressed={on} onClick={() => pickTab(t.id)}
              style={{ flexShrink: 0, fontFamily: UI, fontSize: 13, fontWeight: on ? 600 : 500, cursor: "pointer", padding: "6px 12px", borderRadius: 999, background: on ? C.accent : "transparent", color: on ? C.canvas : C.text.fog, border: `1px solid ${on ? C.accent : C.borderStrong}` }}>{t.label}</button>
          );
        })}
      </div>
      {tabNow.col && (
        <div style={{ marginTop: 8, fontFamily: UI, fontSize: 12.5, lineHeight: 1.5, color: C.text.fog }}>
          {TABLE_COLUMNS.find((c) => c.id === tabNow.col)?.help}
          {onOpenBoard && tabNow.board && (
            <> <button type="button" className="nx-text-action" onClick={() => onOpenBoard(tabNow.board!)}
              style={{ fontFamily: UI, fontSize: 12.5, color: C.text.bright, background: "none", border: "none", padding: 0, cursor: "pointer" }}>More detail →</button></>
          )}
        </div>
      )}

      {failed && !table && <div style={{ marginTop: 12, fontFamily: UI, fontSize: 13, color: C.text.muted }}>Couldn’t load the market table right now.</div>}
      {failed && table && <div style={{ marginTop: 10, fontFamily: UI, fontSize: 12, color: C.text.muted }}>Couldn’t refresh: showing the version from {wireWhen(table.builtAt, now)} ago.</div>}
      {!table && !failed && <div style={{ marginTop: 12, fontFamily: MONO, fontSize: 11, color: C.text.faint }}>Loading…</div>}

      {table && table.rows.length > 0 && (
        <div ref={setBox} style={{ marginTop: 10, overflowX: "auto", WebkitOverflowScrolling: "touch", border: `1px solid ${C.border}`, borderRadius: 8 }}>
          <table style={{ borderCollapse: "separate", borderSpacing: 0, width: "100%", minWidth: tab === "all" ? (isMobile ? 560 : tight ? undefined : 760) : undefined }}>
            <thead>
              <tr>{TABLE_COLUMNS.filter((c) => shows(c.id)).map((c) => th(c.id, c.label, c.id === "coin" ? "left" : "right"))}</tr>
            </thead>
            <tbody>
              {view.pinned.length > 0 && group("YOUR COINS")}
              {view.pinned.map(renderRow)}
              {view.pinned.length > 0 && group("EVERY MARKET")}
              {shown.map(renderRow)}
            </tbody>
          </table>
        </div>
      )}

      {table && (
        <div style={{ marginTop: 8, display: "flex", flexWrap: "wrap", gap: 12, alignItems: "baseline", fontFamily: UI, fontSize: 12, color: C.text.muted }}>
          {sorted.length > FIRST && (
            <button type="button" onClick={() => setAll(!all)} className="nx-text-action"
              style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, background: "none", border: "none", padding: 0, cursor: "pointer" }}>
              {all ? "Show fewer" : `Show all ${sorted.length}`}
            </button>
          )}
          {table.leftOut > 0 && <span>{table.leftOut} small markets (under $30k open interest) are hidden unless you watch one.</span>}
          {view.missing.length > 0 && <span>Watching {view.missing.join(", ")}: not listed on Orderly right now.</span>}
          {full && <span>Your watchlist holds {WATCH_MAX} coins. Unpin one first.</span>}
          {Object.keys(marks).length > 0 && <span>● your open call · ○ your open position</span>}
          <span>Sources: Orderly markets, other venues, smart money, forecasts, news and paper trades · updated {wireWhen(table.builtAt, now)}{wireWhen(table.builtAt, now) === "now" ? "" : " ago"}.</span>
          {table.unread.length > 0 && <span>Couldn’t load right now: {table.unread.map((u) => UNREAD_WORDS[u] ?? u).join(", ")}.</span>}
        </div>
      )}
      {onOpenBoard && (
        <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: "6px 14px", alignItems: "baseline" }}>
          <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted }}>MORE DETAIL</span>
          {boardsAt("table").map((b) => (
            <button key={b.id} type="button" className="nx-text-action" onClick={() => onOpenBoard(b.id)}
              style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, background: "none", border: "none", padding: 0, cursor: "pointer" }}>{b.label} →</button>
          ))}
        </div>
      )}
    </section>
  );
}

export default MarketTable;
