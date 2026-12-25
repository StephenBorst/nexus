// THE MARKET TABLE (Lab home, under the Wire; borst 2026-11-20, terminal step 4): one row per coin, each input in its own
// column, sortable by any of them. GET /intel/table (lab-api routes-table.mjs, rules app/lib/marketTable.mjs). No
// combined score; the default order is open interest, and a cell past a stated line is marked, never summed. Tapping a
// row opens the coin's drawer. Phone: the coin column stays put while the rest scrolls sideways.
// YOUR COINS FIRST (borst 2026-11-20): coins on this device's watchlist (the drawer's ☆, or the ☆ on a row) stay on top
// whatever the table sorts by; they sort among themselves by the same column, everything else sorts underneath.
// TABS (visual pass, borst 2026-11-26): Funding · Venues · Positioning · Smart over the table, chips like the Wire's
// (a scrolling row on a phone). A tab = the coin, that one column and OI, sorted by it, with its full board one tap away.
// (2026-12-06: the tabs and the "Paper open" chip left; this raw table now lives under Tools · Market boards.)
// Plain-language words (borst 2026-12-03): copy only. The component, its props and every computed number are unchanged.
// Column names, tab names, the paper chip and the cell words come from app/lib/marketTable.mjs (shared with other
// surfaces), and the board names from app/lib/intelLenses.mjs, so they are not reworded here.
// Fit (borst 2026-12-03): the compact fit (tighter cell padding and type, headers and cells may wrap onto a second line,
// the coin cell stacks: name, price, move, then ☆ and Call underneath, and no 760px minimum width) applies on a phone AND
// whenever the table's own box is narrower than the full desktop table (TIGHT_BELOW px), measured, not guessed from the
// screen width. So at any desktop width the last column headers ("Reads", "OI") are never cut mid-word and OI is not hidden
// behind a sideways scroll. A box wide enough for the full table keeps the roomy desktop layout; the phone view is
// unchanged. Layout only: no wording, no number, no column or sort changed. The sideways scroll box stays as the safety net.
// All black (borst 2026-12-23): the table box paints canvas, same as the sticky coin/Call columns, so the middle
// columns no longer sit on the obsidian card's grey graphite as visible bands.
// Filter chips + sort pill (borst 2026-12-25, rules app/lib/marketFilters.mjs): one sideways-scrolling row on every width, each chip
// with its live count; the phone, which has no headers to tap, sorts from the pill. The table's outer box is gone: hairlines on the page.
// Phone fix (borst 2026-12-04): #502's coin cell carried overflowWrap "anywhere", which made its narrowest possible width
// one character, so the column fell to ~32px ("HYP" / "E", vertical "Call"). The cell now breaks only between words, holds
// a 76px floor (minWidth, not just width), Call never wraps, and on a phone the "All columns" table keeps a 560px floor
// (above the ~480px the nine columns need): the sticky coin column + sideways scroll is the phone design. The floor is
// phone-only: a narrow desktop box (the 1280px terminal's ~510px centre) fits its own natural width, as #503 intended.
import { ArrowRight as LxArrowRight } from "lucide-react";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAccount, usePositionStream } from "@orderly.network/hooks";
import { handOffCall } from "@/lib/callHandoff";
import { regimeFacts } from "@/lib/callLink.mjs";
import { useRegime } from "./RegimeLine";
import { L as C, MONO, UI, SIGNAL, LINE } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { pressKey } from "@/utils/a11y";
import { openMarket, openBracket } from "@/lib/marketDrawerEvent.mjs";
import { bracketOffer } from "@/lib/bracketHandoff.mjs";
import { boardsAt, boardForColumn } from "@/lib/intelLenses.mjs";
import {
  TABLE_COLUMNS, DEFAULT_SORT, nextSort, usdShort, fundingCell, oiVolCell, volCell, smartCell, forecastCell,
  newsCell, readsCell, yourCoinsFirst, yourMarks, openCallCoins, sinceLook, sinceLookCell,
  TABLE_INTRO, tableColumns, rowBadges, leanPoint, rangePoint, fundingWord, fundingEvery, INLINE_COLUMNS,
} from "@/lib/marketTable.mjs";
import { MARKET_FILTERS, MARKET_SORTS, filterCounts, filterEmpty, filterView } from "@/lib/marketFilters.mjs";
import { SortPill } from "@/components/ui/SortPill";
import { readWatch, toggleWatchCoin } from "@/lib/watchStore";
import { WATCH_EVENT, WATCH_MAX } from "@/lib/watchlist.mjs";
import { wireWhen } from "@/lib/wire.mjs";
import { useFeed, useNow } from "@/hooks/useLabFeed";
import { TABLE_URL, TABLE_COPY, tableOk, statusUrl, statusOk } from "@/lib/feedSources.mjs";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { useLiveRows, liveMark, liveChange24h } from "@/hooks/useLivePrices";
import { CoinLogo } from "@/components/CoinLogo";
import { EveryTag, LeanMark } from "./marketMarks";
import { resolvePerpSymbol } from "@/lib/ticker.mjs";

// Read through the Lab feed (Spine S2, 2026-12-11): the Hero Table's one request and its saved copy (TABLE_COPY), drawn
// at once; nothing read in a hidden tab; a refresh the moment the tab shows again; the age and any failed refresh said.
const REFRESH_MS = 60_000;
const FIRST = 15;
// Below this box width the full desktop table (760px minimum, roomy cells) would scroll sideways and cut its last headers.
const TIGHT_BELOW = 900;
const UNREAD_WORDS: Record<string, string> = { markets: "Orderly markets", funding: "funding", venues: "other venues' funding", smart: "smart money", forecasts: "forecasts", news: "news", reads: "paper trades" };

type Row = {
  coin: string; price: number; change24hPct: number | null; oiUsd: number; volUsd: number | null;
  funding8hPct: number | null; fundingPeriodH: number | null; fundingPast: "LONGS" | "SHORTS" | null; oiVol: number | null; oiVolPast: boolean;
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

/** Where the live mark sits in the last 24h: a dot between the day's low (left) and high (right). Ink; a fact, no cue. */
function RangeMark({ p, w = 52, mt = 4 }: { p: { pos: number; low: number; high: number } | null; w?: number; mt?: number }) {
  if (!p) return null;
  return (
    <span title={`24h range ${p.low} – ${p.high}`} aria-label={`24 hour range: ${Math.round(p.pos * 100)}% of the way from the low to the high`}
      style={{ display: "block", position: "relative", width: w, height: 6, marginTop: mt, flexShrink: 0 }}>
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
  const [boxW, setBoxW] = useState(() => (typeof window === "undefined" ? 0 : window.innerWidth)); // first draw already tight/roomy right: no re-layout when measured
  // The sticky Coin column's real width: scroll-padding on the box and a snap on every other header, so sideways scrolling
  // settles with a column header just right of Coin, never half under it (borst 2026-12-11).
  const [coinW, setCoinW] = useState(0);
  useEffect(() => {
    if (!box) return;
    const read = () => { setBoxW(box.clientWidth); const c = box.querySelector("th") as HTMLElement | null; setCoinW(c ? c.offsetWidth : 0); };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(read);
    ro.observe(box);
    return () => ro.disconnect();
  }, [box]);
  const tight = isMobile || (boxW > 0 && boxW < TIGHT_BELOW);
  const feed = useFeed<Table>(TABLE_URL, { everyMs: REFRESH_MS, copyKey: TABLE_COPY, valid: tableOk });
  const table = feed.data ?? null;
  const unread = feed.data === null; // no good read yet and the last one failed
  const [sort, setSort] = useState<{ col: string; dir: string }>({ ...DEFAULT_SORT });
  const [all, setAll] = useState(false);
  const [chip, setChip] = useState<string>("all");
  const tab = "all"; // one view: every column (the column pills left 2026-12-06)
  const cols = tableColumns(tab) as string[]; // Prediction bets + News show as row tags (rowBadges), not columns
  const shows = (id: string) => cols.includes(id);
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
  // the Wire's own read of your calls (one request in the feed); unread = no ● dot, never a guess
  const status = useFeed<unknown>(statusUrl(wallet), { everyMs: REFRESH_MS, valid: statusOk }).data;
  const openCalls = useMemo(() => (wallet && status ? (openCallCoins(status) as Set<string> | null) : null), [wallet, status]);
  const marks = useMemo(() => yourMarks(watched, { openCalls, positions: (positionRows ?? null) as Array<{ symbol: string; position_qty?: number }> | null }) as Record<string, { call: boolean; position: boolean }>,
    [watched, openCalls, positionRows]);
  const now = useNow(30_000); // "since your look 45m ago" and the build's age move on their own, without a read

  // the device watchlist: the drawer's ☆, the Watching panel and this table stay in step (WATCH_EVENT)
  useEffect(() => {
    const sync = () => { const w = readWatch(); setWatched(w.coins); setSeen(w.seen as Record<string, { price?: number; at?: number }>); };
    window.addEventListener(WATCH_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(WATCH_EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const star = (coin: string) => { const r = toggleWatchCoin(coin); setFull(r.full); };

  // One price for every Lab surface (borst 2026-12-04): each row's price is the shared live mark (useLivePrices.ts, the
  // tape's and the coin panel's feed), else the table build's own copy.
  const live = useLiveRows();
  const regimeNow = useRegime(); // the Lab's status bar already reads it: one shared request
  const view = useMemo(() => {
    if (!table) return { pinned: [], rest: [], missing: [] };
    const v = yourCoinsFirst(table, watched, sort.col, sort.dir) as { pinned: Row[]; rest: Row[]; missing: string[] };
    return v;
  }, [table, watched, sort]);
  const kept = useMemo(() => filterView(view, chip) as typeof view, [view, chip]);
  const counts = useMemo(() => (table ? (filterCounts(view, table.unread) as Record<string, number | null>) : null), [view, table]);
  const sorted = kept.rest;
  const shown = all ? sorted : sorted.slice(0, FIRST);
  // Compact fit: tighter cells and type, wrapping allowed, so all the columns share the box width (roomy layout when it is wide).
  const cellPad = tight ? "10px 4px" : "10px";
  const cellSize = tight ? 10.5 : 12;
  const group = (label: string) => (
    <tr aria-hidden="true">
      <td colSpan={cols.length + 1} style={{ padding: 0, borderTop: `1px solid ${C.borderStrong}` }}>
        <div style={{ position: "sticky", left: 0, display: "inline-block", padding: "6px 10px", fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted }}>{label}</div>
      </td>
    </tr>
  );

  const renderMobileCard = (row: Row) => {
    const livePx = liveMark(live, row.coin), liveCh = liveChange24h(live, row.coin);
    const r: Row = livePx != null ? { ...row, price: livePx, change24hPct: liveCh ?? row.change24hPct } : row;
    const on = watched.includes(r.coin);
    const asking = callFor === r.coin;
    const b = bracketOffer(r.coin);
    const callOn = (side: "LONG" | "SHORT") => handOffCall(resolvePerpSymbol(r.coin, Object.keys(live || {})), side, navigate, "market-table",
      { facts: { f8: row.funding8hPct, ov: row.oiVol, ...regimeFacts(regimeNow) } });
    const sideBtn = (_side: "LONG" | "SHORT"): React.CSSProperties => ({
      fontFamily: UI, fontSize: 13, fontWeight: 600, minHeight: 38, padding: "0 14px", color: C.text.bright,
    });

    return (
      <div key={r.coin} style={{ borderBottom: `1px solid ${C.border}`, padding: "10px 0" }}>
        <div role="button" tabIndex={0} aria-label={`Open ${r.coin}`} onClick={() => openMarket(r.coin)} onKeyDown={pressKey(() => openMarket(r.coin))}
          style={{ cursor: "pointer", display: "flex", flexDirection: "column", gap: 6 }}>
          {/* Line 1: Coin icon + symbol, price, 24h %, compact star button, and compact Call / Bracket action */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: "1 1 auto" }}>
              <button type="button" aria-pressed={on} aria-label={on ? `Unpin ${r.coin}` : `Pin ${r.coin} to the top`}
                onClick={(e) => { e.stopPropagation(); star(r.coin); }} onKeyDown={(e) => e.stopPropagation()}
                style={{ fontFamily: UI, fontSize: 14, lineHeight: 1, padding: "2px 4px", background: "none", border: "none", cursor: "pointer", color: on ? C.text.bright : C.text.faint }}>
                {on ? "★" : "☆"}
              </button>
              <CoinLogo coin={r.coin} size={15} />
              <span style={{ fontFamily: MONO, fontSize: 13, fontWeight: 600, color: C.text.bright, flexShrink: 0 }}>
                {r.coin}
              </span>
              {marks[r.coin]?.call && <span title="You have an open public call on it" aria-label="your open call" style={{ fontSize: 9, color: C.text.bright, flexShrink: 0 }}>●</span>}
              {marks[r.coin]?.position && <span title="You hold an open position in it on Orderly" aria-label="your open position" style={{ fontSize: 9, color: C.text.fog, flexShrink: 0 }}>○</span>}
              <span style={{ fontFamily: MONO, fontSize: 11.5, color: C.text.muted, marginLeft: 1, whiteSpace: "nowrap" }}>
                {price(r.price)}
              </span>
              {r.change24hPct != null && (
                <span style={{ fontFamily: MONO, fontSize: 11, color: r.change24hPct > 0 ? C.pos : r.change24hPct < 0 ? C.neg : C.text.muted }}>
                  {r.change24hPct > 0 ? "+" : r.change24hPct < 0 ? "−" : ""}{Math.abs(r.change24hPct).toFixed(1)}%
                </span>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 5, flexShrink: 0 }}>
              {b && (
                <button type="button" className="nx-pill-dark" aria-label={b.aria} onClick={(e) => { e.stopPropagation(); openBracket(b.coin, b.read); }}
                  style={{ fontFamily: UI, fontSize: 11.5, fontWeight: 600, minHeight: 28, padding: "0 10px", color: C.text.bright }}>
                  Bracket
                </button>
              )}
              <button type="button" className={asking ? "nx-pill-silver" : "nx-pill-dark"} aria-expanded={asking} aria-label={`Post a call on ${r.coin}`}
                onClick={(e) => { e.stopPropagation(); setCallFor(asking ? null : r.coin); }} onKeyDown={(e) => e.stopPropagation()}
                style={{ fontFamily: UI, fontSize: 11.5, fontWeight: 600, minHeight: 28, padding: "0 10px", color: asking ? C.text.bright : C.text.fog }}>
                Call
              </button>
            </div>
          </div>

          {/* Line 2: fee, per 8h · OI/Vol · 24h vol in dollars · top wallets. 24h vol took the exchange gap's place (borst 2026-12-24). */}
          <div className="nx-recessed" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontFamily: MONO, fontSize: 10.5, color: C.text.fog, padding: "6px 10px", borderRadius: 12 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 1 }}>
              <span style={{ fontSize: 9, color: C.text.muted, fontFamily: UI }}>Fee</span>
              <span style={{ whiteSpace: "nowrap" }}><PastPill on={!!r.fundingPast} word={fundingWord(r)}><EveryTag every={fundingEvery(r)} />{fundingCell(r)}</PastPill></span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 1, alignItems: "center" }}>
              <span style={{ fontSize: 9, color: C.text.muted, fontFamily: UI }}>OI/Vol</span>
              <PastPill on={r.oiVolPast}>{oiVolCell(r)}</PastPill>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 1, alignItems: "center" }}>
              <span style={{ fontSize: 9, color: C.text.muted, fontFamily: UI }}>24h vol</span>
              <span style={{ whiteSpace: "nowrap", color: r.volUsd == null ? C.text.muted : C.text.fog }}>{volCell(r)}</span>
            </div>
            {r.smart && (
              <div style={{ display: "flex", flexDirection: "column", gap: 1, alignItems: "flex-end" }}>
                <span style={{ fontSize: 9, color: C.text.muted, fontFamily: UI }}>Top wallets</span>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <span style={{ color: r.smart.side === "NONE" ? C.text.muted : C.text.bright }}>{smartCell(r)}</span>
                  <LeanMark p={leanPoint(r.smart)} />
                </div>
              </div>
            )}
          </div>
          {rowBadges(r).length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, minWidth: 0 }}>
              {rowBadges(r).map((b) => <span key={b.id} title={b.title} className="nx-badge-pill" style={{ color: C.text.fog, fontSize: 9 }}>{b.text}</span>)}
            </div>
          )}
        </div>

        {asking && (
          <div className="nx-fade-in nx-obsidian-card" style={{ marginTop: 8, padding: "10px 12px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <span style={{ fontFamily: UI, fontSize: 12, color: C.text.fog, flexBasis: "100%" }}>Your call on {r.coin}. Which way? Levels build from live price; you post it, and it’s settled from public price.</span>
            <button type="button" className="nx-pill-dark" style={sideBtn("LONG")} onClick={() => callOn("LONG")}>↑ Long {r.coin}</button>
            <button type="button" className="nx-pill-dark" style={sideBtn("SHORT")} onClick={() => callOn("SHORT")}>↓ Short {r.coin}</button>
            <button type="button" className="nx-text-action" onClick={() => setCallFor(null)} style={{ fontFamily: UI, fontSize: 12, color: C.text.muted, background: "none", border: "none", padding: "0 4px", cursor: "pointer" }}>Cancel</button>
          </div>
        )}
      </div>
    );
  };

  const renderRow = (row: Row) => {
    const livePx = liveMark(live, row.coin), liveCh = liveChange24h(live, row.coin);
    const r: Row = livePx != null ? { ...row, price: livePx, change24hPct: liveCh ?? row.change24hPct } : row;
    const on = watched.includes(r.coin);
    const asking = callFor === r.coin;
    // What the trader saw at the tap rides as facts ("Started from" only; the Thesis Engine re-reads every live number).
    const callOn = (side: "LONG" | "SHORT") => handOffCall(resolvePerpSymbol(r.coin, Object.keys(live || {})), side, navigate, "market-table",
      { facts: { f8: row.funding8hPct, ov: row.oiVol, ...regimeFacts(regimeNow) } });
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
              <RangeMark p={rangePoint(live[`PERP_${r.coin}_USDC`])} w={tight ? 52 : 88} />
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
          </div>
        </td>
        {shows("funding") && td(<PastPill on={!!r.fundingPast} word={fundingWord(r)}><EveryTag every={fundingEvery(r)} />{fundingCell(r)}</PastPill>)}
        {shows("oiVol") && td(<PastPill on={r.oiVolPast}>{oiVolCell(r)}</PastPill>)}
        {shows("vol") && td(volCell(r), { dim: r.volUsd == null })}
        {shows("smart") && td(<>{smartCell(r)}<LeanMark p={leanPoint(r.smart)} /></>, { dim: !r.smart || r.smart.side === "NONE" })}
        {shows("forecast") && td(forecastCell(r), { dim: !r.forecast || r.forecast.divergent === 0 })}
        {shows("news") && td(newsCell(r), { dim: !r.news })}
        {shows("reads") && <td title={r.reads && r.reads.length ? r.reads.map((x) => `${x.axis} (${x.side.toLowerCase()})`).join(", ") : undefined}
          style={{ padding: cellPad, borderTop: `1px solid ${C.border}`, textAlign: "right", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: cellSize, color: r.reads && r.reads.length ? C.text.bright : C.text.muted }}>{readsCell(r)}</td>}
        {shows("oi") && td(usdShort(r.oiUsd), { dim: true })}
        {/* Call: its own unlabelled last column, pinned to the box's right edge (sticky, so a sideways scroll never takes it away). */}
        <td style={{ position: "sticky", right: 0, zIndex: 1, background: C.canvas, padding: tight ? "8px 6px 8px 4px" : "8px 10px 8px 4px", borderTop: `1px solid ${C.border}`, textAlign: "right", whiteSpace: "nowrap", width: 1 }}>
          <button type="button" aria-expanded={asking} aria-label={`Post a call on ${r.coin}`} title={`Post a call on ${r.coin}: you pick the side, levels build from live price`}
            onClick={(e) => { e.stopPropagation(); setCallFor(asking ? null : r.coin); }} onKeyDown={(e) => e.stopPropagation()}
            style={{ fontFamily: UI, fontSize: tight ? 11 : 12, fontWeight: 600, padding: tight ? "4px 7px" : "4px 9px", borderRadius: 7, cursor: "pointer", whiteSpace: "nowrap", background: asking ? C.accent : "transparent", color: asking ? C.canvas : C.text.fog, border: `1px solid ${asking ? C.accent : C.borderStrong}` }}>Call</button>
        </td>
      </tr>
      {asking && (
        <tr>
          <td colSpan={cols.length + 1} style={{ padding: 0, background: C.canvas }}>
            <div className="nx-fade-in" style={{ position: "sticky", left: 0, display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 8, padding: "10px 10px 12px", maxWidth: "min(100vw - 32px, 640px)" }}>
              <span style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, flexBasis: "100%" }}>Your call on {r.coin}. Which way? Levels build from live price; you post it, and it’s settled from public price.</span>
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
        style={{ position: col === "coin" ? "sticky" : undefined, left: col === "coin" ? 0 : undefined, zIndex: col === "coin" ? 2 : 1, background: C.canvas, padding: 0, textAlign: align, borderBottom: `1px solid ${C.borderStrong}`, whiteSpace: tight && col !== "coin" ? "normal" : "nowrap", verticalAlign: "bottom", minWidth: tight && col !== "coin" ? 72 : undefined, scrollSnapAlign: tight && col !== "coin" ? "start" : undefined }}>
        <button type="button" onClick={() => setSort(nextSort(sort, col))}
          style={{ fontFamily: UI, fontSize: tight ? 10.5 : 12, lineHeight: tight ? 1.2 : undefined, fontWeight: on ? 700 : 500, color: on ? C.text.bright : C.text.muted, background: "none", border: "none", cursor: "pointer", padding: tight ? "8px 4px" : "8px 10px", width: "100%", textAlign: align }}>
          {label}{on ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
        </button>
      </th>
    );
  };
  const td = (content: React.ReactNode, { past = false, dim = false } = {}): React.ReactNode => (
    <td style={{ padding: cellPad, borderTop: `1px solid ${C.border}`, textAlign: "right", whiteSpace: tight ? "normal" : "nowrap", fontFamily: MONO, fontVariantNumeric: "tabular-nums", fontSize: cellSize, color: past ? SIGNAL.watch : dim ? C.text.muted : C.text.fog, fontWeight: past ? 600 : 400 }}>{content}</td>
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
                    style={{ fontFamily: UI, fontSize: 12, color: C.text.bright, background: "none", border: "none", padding: 0, cursor: "pointer" }}>More detail <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button></>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {/* No column pills (borst 2026-12-06, the Lab synthesis pass): this raw table lives under Tools · Market boards, every
          column at once, sorted by its headers. The Hero Table on Runs is the read; the drawer carries each coin's raw numbers. */}

      {unread && <div style={{ marginTop: 12, fontFamily: UI, fontSize: 13, color: C.text.fog }}>Couldn’t load the market table right now. It retries every minute and when you come back to this tab.</div>}
      <div role="group" aria-label="Filter the markets" className="nx-chip-rail" style={{ marginTop: 10 }}>
        {MARKET_FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={chip === f.id} className={`nx-hit ${chip === f.id ? "nx-pill-silver" : "nx-pill-dark"}`} onClick={() => { setChip(f.id); setAll(false); }}
            style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 6, minHeight: 32, padding: "0 12px", fontFamily: UI, fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap", color: chip === f.id ? C.text.bright : C.text.fog }}>
            {f.label}<span style={{ minWidth: "2ch", textAlign: "right", fontFamily: MONO, fontSize: 11, fontWeight: 400, color: C.text.muted, fontVariantNumeric: "tabular-nums" }}>{counts?.[f.id] ?? "—"}</span>
          </button>
        ))}
        <span aria-hidden="true" className="nx-fade-end" />
      </div>
      <div style={{ marginTop: 8, minHeight: 32, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <span style={{ minWidth: 0 }}>{table && <FeedAgeLine entry={feed.entry} everyMs={REFRESH_MS} label="Table" />}</span>
        <SortPill label="Sort markets" options={MARKET_SORTS} value={sort.col} onChange={(col) => { if (col !== sort.col) setSort(nextSort(sort, col)); }} dir={sort.dir as "asc" | "desc"} onDir={() => setSort(nextSort(sort, sort.col))} />
      </div>
      {feed.data === undefined && <div style={{ marginTop: 12, minHeight: "100vh", fontFamily: MONO, fontSize: 11, color: C.text.muted }}>Loading…</div>}

      {table && table.rows.length > 0 && kept.pinned.length + sorted.length === 0 && (
        <div role="status" style={{ marginTop: 10, padding: "14px 0", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: C.text.fog }}>{filterEmpty(chip, table.unread)}</div>
      )}
      {table && kept.pinned.length + sorted.length > 0 && (
        isMobile ? (
          <div style={{ marginTop: 10, display: "flex", flexDirection: "column" }}>
            {kept.pinned.length > 0 && (
              <>
                <div style={{ padding: "6px 0", fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted, borderBottom: `1px solid ${C.borderStrong}` }}>YOUR COINS</div>
                {kept.pinned.map(renderMobileCard)}
                {shown.length > 0 && <div style={{ padding: "10px 0 6px", fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.muted, borderBottom: `1px solid ${C.borderStrong}` }}>EVERY MARKET</div>}
              </>
            )}
            {shown.map(renderMobileCard)}
          </div>
        ) : (
          <div ref={setBox} style={{ marginTop: 10, background: C.canvas, overflowX: "auto", WebkitOverflowScrolling: "touch", scrollSnapType: tight ? "x proximity" : undefined, scrollPaddingLeft: tight && coinW > 0 ? coinW : undefined }}>
            <table style={{ borderCollapse: "separate", borderSpacing: 0, width: "100%", minWidth: tab === "all" ? (tight ? undefined : 760) : undefined }}>
              <thead>
                <tr>
                  {TABLE_COLUMNS.filter((c) => shows(c.id)).map((c) => th(c.id, c.label, c.id === "coin" ? "left" : "right"))}
                  <th scope="col" style={{ position: "sticky", right: 0, zIndex: 2, background: C.canvas, padding: 0, width: 1, borderBottom: `1px solid ${C.borderStrong}` }}>
                    <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" }}>Call</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {kept.pinned.length > 0 && group("YOUR COINS")}
                {kept.pinned.map(renderRow)}
                {kept.pinned.length > 0 && shown.length > 0 && group("EVERY MARKET")}
                {shown.map(renderRow)}
              </tbody>
            </table>
          </div>
        )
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
              style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, background: "none", border: "none", padding: 0, cursor: "pointer" }}>{b.label} <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} /></button>
          ))}
        </div>
      )}
    </section>
  );
}

export default MarketTable;
