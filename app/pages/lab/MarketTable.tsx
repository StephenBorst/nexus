// EVERY MARKET (Lab · Boards): the ONE list of coins (borst 2026-12-25). It took in the Crowd board and wears its row: a title,
// one toolbar (filter pills + sort) and one hairline card at every width (borst 2027-01-01, the Snapshot board's look), a
// hairline between coins, every row the same height, nothing to press in a row but the row. GET /intel/table (lab-api
// routes-table.mjs, rules app/lib/marketTable.mjs), plus the coins Orderly lists only under a venue name.
//   Coin          ticker + one quiet pill: Divergent (crowdBoard.mjs) or headlines today · then price and 24h (their own
//                 columns from 1080px, where a row is one line)
//   Fee           per 8h (a 4h / 1h tag = how often that market charges), amber past the Intel tape's line; a high fee sits on a
//                 tint of the paying side's colour · under it OI/Vol and 24h vol on a phone (wider screens have their columns)
//   Top wallets   short · long, over a 2px split bar
// A tap opens the coin's sheet (CoinSheet.tsx, loaded then; /markets opens the same one): Trade, Bracket, Call, ☆, the fee, the range, open interest, news.
// Layout is CSS (.nx-mkt-*, index.css), so nothing is measured and nothing moves. No combined score; a sort is one input.
// YOUR COINS FIRST (borst 2026-11-20): the coins on this device's watchlist stay on top, whatever the sort.
// Filter pills (a zero count is muted) + sort pill: rules app/lib/marketFilters.mjs.
// Old Crowd links (?lens=crowd, &play=COIN) land here, biggest fee first.
import { ChevronRight } from "lucide-react";
import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAccount, usePositionStream } from "@orderly.network/hooks";
import { L as C, MONO, UI, LAB_SIGNAL as SIGNAL, sideColor } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { feeFirst } from "@/lib/intelLenses.mjs";
import {
  TABLE_COLUMNS, TABLE_INTRO, DEFAULT_SORT, nextSort, usdShort, oiVolCell, volCell, smartCell, readsCell,
  yourCoinsFirst, yourMarks, openCallCoins, leanPoint, priceCell,
} from "@/lib/marketTable.mjs";
import { CHIP_KEY, MARKET_FILTERS, MARKET_SORTS, SORT_KEY, filterCounts, filterEmpty, filterView, parseChip, parseSort } from "@/lib/marketFilters.mjs";
import { feeRow, rowTag } from "@/lib/crowdBoard.mjs";
import { neighbours } from "@/lib/coinSwipe.mjs";
import { SortPill } from "@/components/ui/SortPill";
import { readWatch } from "@/lib/watchStore";
import { WATCH_EVENT } from "@/lib/watchlist.mjs";
import { useFeed } from "@/hooks/useLabFeed";
import { TABLE_URL, TABLE_COPY, tableOk, statusUrl, statusOk } from "@/lib/feedSources.mjs";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { useLiveRows, liveMark, liveChange24h } from "@/hooks/useLivePrices";
import { CoinLogo } from "@/components/CoinLogo";
import { EveryTag, SplitMark } from "./marketMarks";
import { coinLabel } from "@/lib/ticker.mjs";
import type { CrowdRow } from "./CrowdSheet";
import type { MarketRow as Row } from "./CoinSheet";
import { useRailFade } from "@/hooks/useRailFade";
import { SideWords } from "@/components/SideWords";

// One coin, opened: loaded on the first tap. /markets opens the same one.
const CoinSheet = lazy(() => import("./CoinSheet"));

// Read through the Lab feed (Spine S2, 2026-12-11): the Hero Table's one request and its saved copy (TABLE_COPY), drawn
// at once; nothing read in a hidden tab; a refresh the moment the tab shows again; the age and any failed refresh said.
const REFRESH_MS = 60_000;
const FIRST = 20;
const FEE_SORT = { col: "funding", dir: "desc" };
const UNREAD_WORDS: Record<string, string> = { markets: "Orderly markets", funding: "funding", venues: "other venues' funding", smart: "smart money", forecasts: "forecasts", news: "news", reads: "paper trades" };
const { bright: BRIGHT, fog: FOG } = C.text;
const MUTED = FOG;

type Table = { rows: Row[]; venue?: Row[]; others?: Row[]; leftOut: number; unread: string[]; builtAt: number };

const kept = <T,>(key: string, parse: (raw: string | null) => T | null) => { try { return parse(localStorage.getItem(key)); } catch { return null; } };
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode: the pick lasts this visit */ } };
const nameOf = (id: string) => MARKET_SORTS.find((s) => s.id === id)?.label ?? id;
const HELP = ["coin", "funding", "oiVol", "vol", "smart", "reads", "oi"];
const textButton: React.CSSProperties = { fontFamily: UI, fontSize: 12.5, color: FOG, background: "none", border: "none", padding: 0, minHeight: 32, cursor: "pointer" };

export function MarketTable() {
  const isMobile = useIsMobile();
  const feed = useFeed<Table>(TABLE_URL, { everyMs: REFRESH_MS, copyKey: TABLE_COPY, valid: tableOk });
  const table = feed.data ?? null;
  const unread = feed.data === null; // no good read yet and the last one failed
  const [params, setParams] = useSearchParams();
  const byFee = feeFirst(params.get("lens")); // a link to the old Crowd board: this table, biggest fee first
  // the sort and chip this device last picked, read before the first draw so nothing moves; a link that names its own order wins and isn't kept
  const [sort, setSort] = useState<{ col: string; dir: string }>(() => (byFee ? { ...FEE_SORT } : kept(SORT_KEY, parseSort) ?? { ...DEFAULT_SORT }));
  const pick = (next: { col: string; dir: string }) => { setSort(next); keep(SORT_KEY, JSON.stringify(next)); };
  const [chip, setChip] = useState<string>(() => (byFee || params.get("play") ? null : kept(CHIP_KEY, parseChip)) ?? "all");
  // A kept chip can leave two rows where "Reading the markets…" held a screen: that screen stays held until you tap a chip.
  const [hold, setHold] = useState(chip !== "all");
  const pickChip = (id: string) => { setChip(id); setAll(false); setHold(false); keep(CHIP_KEY, id); };
  // …and its pill is brought into view before the first paint: a short list never goes unexplained
  const rail = useRef<HTMLDivElement | null>(null);
  const setRailFade = useRailFade<HTMLDivElement>();
  useLayoutEffect(() => { const on = rail.current?.querySelector<HTMLElement>('[aria-pressed="true"]'); if (on && rail.current) rail.current.scrollLeft = on.offsetLeft - rail.current.offsetLeft - 48; }, []);
  const [all, setAll] = useState(false);
  const [help, setHelp] = useState(false);
  const [open, setOpen] = useState<string | null>(null); // the coin in the sheet
  const [watched, setWatched] = useState<string[]>(() => readWatch().coins);
  // Activity dots on your coins (2026-11-21): YOUR open public call (the Spot chips' source) and YOUR open Orderly position.
  const { state: acct } = useAccount();
  const wallet = (acct as { address?: string })?.address ?? null;
  const [{ rows: positionRows }] = usePositionStream();
  // the Wire's own read of your calls (one request in the feed); unread = no ● dot, never a guess
  const status = useFeed<unknown>(statusUrl(wallet), { everyMs: REFRESH_MS, valid: statusOk }).data;
  const openCalls = useMemo(() => (wallet && status ? (openCallCoins(status) as Set<string> | null) : null), [wallet, status]);
  const marks = useMemo(() => yourMarks(watched, { openCalls, positions: (positionRows ?? null) as Array<{ symbol: string; position_qty?: number }> | null }) as Record<string, { call: boolean; position: boolean }>,
    [watched, openCalls, positionRows]);
  // One price for every Lab surface (borst 2026-12-04): the shared live mark (useLivePrices.ts), else the table build's own copy.
  const live = useLiveRows();

  // the device watchlist: the sheet's ☆, the coin panel's, the Watching panel and this table stay in step (WATCH_EVENT)
  useEffect(() => {
    const sync = () => setWatched(readWatch().coins);
    window.addEventListener(WATCH_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(WATCH_EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  useEffect(() => { if (byFee) { setSort({ ...FEE_SORT }); setChip("all"); setHold(false); } }, [byFee]);
  // A shared read's link names its coin (&play=COIN): it opens once, then the link forgets it, so coming back doesn't reopen it.
  const play = coinLabel(params.get("play"));
  useEffect(() => {
    if (!play) return;
    setOpen(play);
    setParams((p) => { const n = new URLSearchParams(p); n.delete("play"); return n; }, { replace: true });
  }, [play, setParams]);

  const view = useMemo(() => (table ? yourCoinsFirst(table, watched, sort.col, sort.dir) : { pinned: [], rest: [], missing: [] }) as { pinned: Row[]; rest: Row[]; missing: string[] }, [table, watched, sort]);
  const list = useMemo(() => filterView(view, chip) as typeof view, [view, chip]);
  const counts = useMemo(() => (table ? (filterCounts(view, table.unread) as Record<string, number | null>) : null), [view, table]);
  const shown = all ? list.rest : list.rest.slice(0, FIRST);
  const empty = list.pinned.length + list.rest.length === 0;
  // The coin in the sheet. A re-read can drop a coin while it is open: the sheet keeps the last row it had.
  const last = useRef<Row | null>(null);
  const picked = !open ? null : [...(table?.rows ?? []), ...(table?.venue ?? []), ...(table?.others ?? [])].find((r) => r.coin === open) ?? (last.current?.coin === open ? last.current : null);
  last.current = picked;
  // Its neighbours: the list as it stood when the sheet opened, so a refresh or a new star never reshuffles it under your thumb.
  const order = useRef<string[] | null>(null);
  if (!open) order.current = null;
  else if (!order.current && table) order.current = [...list.pinned, ...list.rest].map((r) => r.coin);
  const side = neighbours(order.current, open, (c: string) => [...view.pinned, ...view.rest].some((r) => r.coin === c));
  const to = (coin: string | null) => (coin ? { label: coin, go: () => setOpen(coin) } : null);
  const walletsRead = !!table && !table.unread.includes("smart");
  const liveOf = (row: Row): Row => {
    const px = liveMark(live, row.symbol ?? row.coin);
    return px == null ? row : { ...row, price: px, change24hPct: liveChange24h(live, row.symbol ?? row.coin) ?? row.change24hPct };
  };

  const num: React.CSSProperties = { textAlign: "right", fontFamily: MONO, fontSize: 12.5, color: FOG, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const sub: React.CSSProperties = { fontFamily: MONO, fontSize: 10.5, lineHeight: "14px", color: MUTED, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const caps: React.CSSProperties = { fontFamily: MONO, fontSize: 10, letterSpacing: "0.07em", textTransform: "uppercase", whiteSpace: "nowrap" };
  const head = (col: string, cls = "", left = false) => {
    const on = sort.col === col, name = col === "coin" ? "Coin" : nameOf(col);
    return (
      <button key={col} type="button" className={`nx-mkt-head ${cls}`} aria-pressed={on} aria-label={`Sort by ${name}`} onClick={() => pick(nextSort(sort, col))}
        style={{ ...caps, fontWeight: on ? 600 : 400, color: on ? BRIGHT : MUTED, textAlign: left ? "left" : "right", background: "none", border: "none", padding: 0, cursor: "pointer" }}>
        {col === "smart" ? <><span className="nx-mkt-desk-word">Top </span>wallets</> : col === "funding" ? "Fee 8h" : name}{on ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
      </button>
    );
  };
  const group = (label: string) => <div className="nx-mkt-line" style={{ ...caps, paddingBlock: "9px 6px", borderTop: `1px solid ${C.border}`, color: MUTED }}>{label}</div>;

  const renderRow = (row: Row) => {
    const r = liveOf(row), f = feeRow(r, walletsRead) as CrowdRow, ch = r.change24hPct, mark = marks[r.coin];
    const tag = rowTag(r, f) as { text: string; title: string; strong?: boolean } | null;
    const change = ch == null ? null : <span style={{ color: ch > 0 ? C.pos : ch < 0 ? C.neg : MUTED }}>{ch > 0 ? "+" : ch < 0 ? "−" : ""}{Math.abs(ch).toFixed(1)}%</span>;
    // a high fee: a faint wash of the paying side's colour behind the number. Nothing added to the row, so no row grows.
    const tint: React.CSSProperties = f.high && f.pays ? { background: `color-mix(in srgb, ${sideColor(f.pays)} 16%, transparent)`, borderRadius: 5, padding: "1px 4px", marginRight: -4 } : {};
    return (
      <button key={r.coin} type="button" className="nx-row-tap nx-mkt-row" data-coin={r.coin} aria-haspopup="dialog" aria-label={`Open ${r.coin}`} onClick={() => setOpen(r.coin)} style={{ borderTop: `1px solid ${C.border}` }}>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 5, height: 18, minWidth: 0, overflow: "hidden" }}>
            <CoinLogo coin={r.coin} size={15} />
            <span style={{ fontFamily: MONO, fontSize: 13.5, fontWeight: 600, color: BRIGHT, whiteSpace: "nowrap" }}>{r.coin}</span>
            {mark?.call && <span title="You have an open public call on it" aria-label="your open call" style={{ fontSize: 9, color: BRIGHT }}>●</span>}
            {mark?.position && <span title="You hold an open position in it on Orderly" aria-label="your open position" style={{ fontSize: 9, color: FOG }}>○</span>}
            {r.thin && <span title="Under $30k of open interest" style={{ fontFamily: UI, fontSize: 10.5, color: MUTED }}>small</span>}
            {tag && <span title={tag.title} className={tag.strong ? "nx-mkt-tag nx-mkt-tag-strong" : "nx-mkt-tag"}>{tag.text}</span>}
          </span>
          <span className="nx-mkt-under" style={{ ...sub, gap: 5 }}>
            <span>{priceCell(r.price)}</span>
            {change}
            {/* under 1080px there is no Paper trades column, and it is the default sort: the count says why a coin is on top */}
            {!!r.reads?.length && <span className="nx-mkt-count nx-mkt-paper" title="Open paper trades">{readsCell(r)} paper</span>}
          </span>
        </span>
        <span className="nx-mkt-wide" style={num}>{priceCell(r.price)}</span>
        <span className="nx-mkt-wide" style={num}>{change ?? "—"}</span>
        <span style={num} title={f.high ? f.paysText : undefined}>
          <span style={{ display: "block", lineHeight: "18px" }}>
            <EveryTag every={f.every} /><span style={{ ...tint, color: f.past ? SIGNAL.watch : f.high ? BRIGHT : FOG, fontWeight: f.high ? 600 : 400 }}>{f.feeText}</span>
          </span>
          <span className="nx-mkt-phone" style={{ ...sub, fontSize: 10 }}><span style={{ color: r.oiVolPast ? SIGNAL.watch : undefined }}>{oiVolCell(r)}</span> · {volCell(r)}</span>
        </span>
        <span className="nx-mkt-desk" style={{ ...num, color: r.oiVolPast ? SIGNAL.watch : FOG }}>{oiVolCell(r)}</span>
        <span className="nx-mkt-desk" style={num}>{volCell(r)}</span>
        <span style={{ ...num, color: f.wallets ? FOG : MUTED }}>
          <span className="nx-mkt-wallets">{walletsRead ? <SideWords text={smartCell(r)} /> : "unread"}<SplitMark p={leanPoint(r.smart)} /></span>
        </span>
        <span className="nx-mkt-wide" style={{ ...num, color: MUTED }}>{r.reads?.length ? <span className="nx-mkt-count">{readsCell(r)}</span> : readsCell(r)}</span>
        <span className="nx-mkt-wide" style={num}>{usdShort(r.oiUsd)}</span>
        <ChevronRight className="nx-mkt-chev" size={14} strokeWidth={2} aria-hidden="true" style={{ color: MUTED }} />
      </button>
    );
  };

  return (
    <section aria-label="Every market" className="nx-mkt" style={{ marginBottom: isMobile ? 24 : 32 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
        <h2 style={{ margin: 0, fontFamily: UI, fontSize: 17, fontWeight: 600, lineHeight: "22px", letterSpacing: "-0.01em", color: BRIGHT, whiteSpace: "nowrap" }}>Every market</h2>
        <div style={{ minWidth: 0, textAlign: "right" }}>{table && <FeedAgeLine entry={feed.entry} everyMs={REFRESH_MS} />}</div>
      </div>
      <div style={{ marginTop: 4, fontFamily: UI, fontSize: 13, lineHeight: 1.45, color: C.text.muted }}>One row per coin. Tap one to open it.</div>
      <div className="nx-mkt-bar">
        <div ref={(el: HTMLDivElement | null) => { rail.current = el; setRailFade(el); }} role="group" aria-label="Filter the markets" className="nx-chip-rail nx-mkt-tabs">
          {MARKET_FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={chip === f.id} data-zero={counts?.[f.id] === 0 ? "" : undefined} className="nx-hit nx-mkt-tab" onClick={() => pickChip(f.id)}>
              {f.label}<span style={{ minWidth: "2ch", textAlign: "right", fontFamily: MONO, fontSize: 11, fontWeight: 400, color: MUTED, fontVariantNumeric: "tabular-nums" }}>{counts?.[f.id] ?? "—"}</span>
            </button>
          ))}
          <span aria-hidden="true" className="nx-fade-end" />
        </div>
        <SortPill label="Sort markets" options={MARKET_SORTS} value={sort.col} onChange={(col) => { if (col !== sort.col) pick(nextSort(sort, col)); }} dir={sort.dir as "asc" | "desc"} onDir={() => pick(nextSort(sort, sort.col))} />
      </div>

      <div className="nx-mkt-card">
      <div className="nx-mkt-row nx-mkt-heads">
        {head("coin", "", true)}<span className="nx-mkt-wide" style={{ ...caps, textAlign: "right", color: MUTED }}>Price</span>{head("change", "nx-mkt-wide")}{head("funding")}{head("oiVol", "nx-mkt-desk")}{head("vol", "nx-mkt-desk")}{head("smart")}{head("reads", "nx-mkt-wide")}{head("oi", "nx-mkt-wide")}<span className="nx-mkt-chev" />
      </div>
      <div style={{ minHeight: hold && !unread ? "100vh" : undefined }}>
      {feed.data === undefined && <div role="status" className="nx-mkt-line" style={{ minHeight: "100vh", paddingBlock: 14, borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: MUTED }}>Reading the markets…</div>}
      {unread && <div role="status" className="nx-mkt-line" style={{ paddingBlock: 14, borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: FOG }}>Couldn’t load the market table right now. It retries every minute and when you come back to this tab.</div>}
      {table && (empty ? (
        <div role="status" className="nx-mkt-line" style={{ paddingBlock: 14, borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: FOG }}>{filterEmpty(chip, table.unread)}</div>
      ) : (
        <div className="nx-mkt-list">
          {list.pinned.length > 0 && group("Your coins")}
          {list.pinned.map(renderRow)}
          {list.pinned.length > 0 && shown.length > 0 && group("Every other market")}
          {shown.map(renderRow)}
        </div>
      ))}
      </div>
      </div>

      {table && (
        <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: "2px 14px", alignItems: "center", fontFamily: UI, fontSize: 12, color: MUTED, lineHeight: 1.5 }}>
          {list.rest.length > FIRST && <button type="button" className="nx-text-action" onClick={() => setAll(!all)} style={textButton}>{all ? "Show fewer" : `Show all ${list.pinned.length + list.rest.length}`}</button>}
          <button type="button" className="nx-text-action" aria-expanded={help} onClick={() => setHelp(!help)} style={textButton}>What the columns mean {help ? "▴" : "▾"}</button>
          {table.leftOut > 0 && <span>{table.leftOut} small markets (under $30k open interest) are hidden unless you watch one.</span>}
          {view.missing.length > 0 && <span>Watching {view.missing.join(", ")}: not listed on Orderly right now.</span>}
          {Object.keys(marks).length > 0 && <span>● your open call · ○ your open position</span>}
          {table.unread.length > 0 && <span>Couldn’t load right now: {table.unread.map((u) => UNREAD_WORDS[u] ?? u).join(", ")}.</span>}
        </div>
      )}
      {help && (
        <div style={{ marginTop: 4, maxWidth: 760, fontFamily: UI, fontSize: 12.5, lineHeight: 1.55, color: MUTED }}>
          <p style={{ margin: 0 }}><SideWords text={TABLE_INTRO} /></p>
          <p style={{ margin: "6px 0 0" }}>A tinted fee is 12% a year or more. The tint is the colour of the side paying it.</p>
          {TABLE_COLUMNS.filter((c) => HELP.includes(c.id)).map((c) => <p key={c.id} style={{ margin: "6px 0 0" }}><span style={{ color: FOG }}>{c.id === "coin" ? c.label : nameOf(c.id)}.</span> <SideWords text={c.help} /></p>)}
        </div>
      )}

      {picked && <Suspense fallback={null}><CoinSheet row={picked} walletsRead={walletsRead} sourceChip={chip} turn={{ prev: to(side.prev), next: to(side.next) }} onClose={() => setOpen(null)} /></Suspense>}
    </section>
  );
}

export default MarketTable;
