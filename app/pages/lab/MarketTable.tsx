// EVERY MARKET (Lab · Boards): the ONE list of coins (borst 2026-12-25). It took in the Crowd board and wears its row: bare on the
// page, a hairline between coins, two tight lines, nothing to press in a row but the row. GET /intel/table (lab-api
// routes-table.mjs, rules app/lib/marketTable.mjs), plus the coins Orderly lists only under a venue name.
//   Coin          ticker · then price, 24h and one quiet tag: Divergent (crowdBoard.mjs) or headlines today
//   Fee           per 8h (a 4h / 1h tag = how often that market charges), amber past the Intel tape's line · then what a high fee
//                 adds up to in a year, else OI/Vol and 24h vol on a phone (a desktop has their columns)
//   Top wallets   short · long, and where they lean
// A tap opens the coin's sheet (CrowdSheet.tsx, loaded then): Trade, Bracket, Call, ☆, the fee, the range, open interest, news.
// Layout is CSS (.nx-mkt-*, index.css), so nothing is measured and nothing moves. No combined score; a sort is one input.
// YOUR COINS FIRST (borst 2026-11-20): the coins on this device's watchlist stay on top, whatever the sort.
// Filter chips + sort pill: rules app/lib/marketFilters.mjs. Old Crowd links (?lens=crowd, &play=COIN) land here, biggest fee first.
import { ChevronRight } from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAccount, usePositionStream } from "@orderly.network/hooks";
import { handOffCall } from "@/lib/callHandoff";
import { regimeFacts } from "@/lib/callLink.mjs";
import { useRegime } from "./RegimeLine";
import { L as C, MONO, UI, SIGNAL } from "@/config/theme";
import { useIsMobile } from "./useIsMobile";
import { openMarket, openBracket } from "@/lib/marketDrawerEvent.mjs";
import { bracketOffer } from "@/lib/bracketHandoff.mjs";
import { feeFirst } from "@/lib/intelLenses.mjs";
import {
  TABLE_COLUMNS, TABLE_INTRO, DEFAULT_SORT, nextSort, usdShort, oiVolCell, volCell, smartCell, readsCell,
  yourCoinsFirst, yourMarks, openCallCoins, sinceLook, sinceLookCell, leanPoint,
} from "@/lib/marketTable.mjs";
import { MARKET_FILTERS, MARKET_SORTS, filterCounts, filterEmpty, filterView } from "@/lib/marketFilters.mjs";
import { feeRow, rowTag } from "@/lib/crowdBoard.mjs";
import { SortPill } from "@/components/ui/SortPill";
import { readWatch } from "@/lib/watchStore";
import { WATCH_EVENT } from "@/lib/watchlist.mjs";
import { useFeed, useNow } from "@/hooks/useLabFeed";
import { TABLE_URL, TABLE_COPY, tableOk, statusUrl, statusOk } from "@/lib/feedSources.mjs";
import { FeedAgeLine } from "@/components/FeedAgeLine";
import { useLiveRows, liveMark, liveChange24h } from "@/hooks/useLivePrices";
import { CoinLogo } from "@/components/CoinLogo";
import { EveryTag, LeanMark } from "./marketMarks";
import { coinLabel } from "@/lib/ticker.mjs";
import type { CrowdRow } from "./CrowdSheet";

// One coin, opened: loaded on the first tap.
const CrowdSheet = lazy(() => import("./CrowdSheet"));

// Read through the Lab feed (Spine S2, 2026-12-11): the Hero Table's one request and its saved copy (TABLE_COPY), drawn
// at once; nothing read in a hidden tab; a refresh the moment the tab shows again; the age and any failed refresh said.
const REFRESH_MS = 60_000;
const FIRST = 20;
const FEE_SORT = { col: "funding", dir: "desc" };
const UNREAD_WORDS: Record<string, string> = { markets: "Orderly markets", funding: "funding", venues: "other venues' funding", smart: "smart money", forecasts: "forecasts", news: "news", reads: "paper trades" };
const { bright: BRIGHT, fog: FOG, muted: MUTED } = C.text;

type Row = {
  coin: string; price: number; change24hPct: number | null; oiUsd: number; volUsd: number | null;
  funding8hPct: number | null; fundingPeriodH: number | null; fundingPast: "LONGS" | "SHORTS" | null; oiVol: number | null; oiVolPast: boolean;
  gap: number | null; smart: { long: number; short: number; side: string } | null;
  forecast: { divergent: number; total: number } | null; news: number | null; reads: Array<{ axis: string; side: string }> | null;
  pinned?: boolean; thin?: boolean;
  symbol?: string; // only on a coin Orderly lists under a venue name; the short name is `coin`
};
type Table = { rows: Row[]; venue?: Row[]; others?: Row[]; leftOut: number; unread: string[]; builtAt: number };

const price = (p: number) => (p >= 1000 ? p.toLocaleString("en-US", { maximumFractionDigits: 0 }) : p >= 1 ? p.toFixed(2) : p.toPrecision(3));
const nameOf = (id: string) => MARKET_SORTS.find((s) => s.id === id)?.label ?? id;
const HELP = ["coin", "funding", "oiVol", "vol", "smart", "reads", "oi"];
const textButton: React.CSSProperties = { fontFamily: UI, fontSize: 12.5, color: FOG, background: "none", border: "none", padding: 0, minHeight: 32, cursor: "pointer" };

export function MarketTable() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const feed = useFeed<Table>(TABLE_URL, { everyMs: REFRESH_MS, copyKey: TABLE_COPY, valid: tableOk });
  const table = feed.data ?? null;
  const unread = feed.data === null; // no good read yet and the last one failed
  const [params, setParams] = useSearchParams();
  const byFee = feeFirst(params.get("lens")); // a link to the old Crowd board: this table, biggest fee first
  const [sort, setSort] = useState<{ col: string; dir: string }>(() => (byFee ? { ...FEE_SORT } : { ...DEFAULT_SORT }));
  const [chip, setChip] = useState<string>("all");
  const [all, setAll] = useState(false);
  const [help, setHelp] = useState(false);
  const [open, setOpen] = useState<string | null>(null); // the coin in the sheet
  const [watched, setWatched] = useState<string[]>(() => readWatch().coins);
  // the Watching panel's baselines (price + time of your last look), READ only here: the table never moves them
  const [seen, setSeen] = useState<Record<string, { price?: number; at?: number }>>(() => readWatch().seen as Record<string, { price?: number; at?: number }>);
  // Activity dots on your coins (2026-11-21): YOUR open public call (the Spot chips' source) and YOUR open Orderly position.
  const { state: acct } = useAccount();
  const wallet = (acct as { address?: string })?.address ?? null;
  const [{ rows: positionRows }] = usePositionStream();
  // the Wire's own read of your calls (one request in the feed); unread = no ● dot, never a guess
  const status = useFeed<unknown>(statusUrl(wallet), { everyMs: REFRESH_MS, valid: statusOk }).data;
  const openCalls = useMemo(() => (wallet && status ? (openCallCoins(status) as Set<string> | null) : null), [wallet, status]);
  const marks = useMemo(() => yourMarks(watched, { openCalls, positions: (positionRows ?? null) as Array<{ symbol: string; position_qty?: number }> | null }) as Record<string, { call: boolean; position: boolean }>,
    [watched, openCalls, positionRows]);
  const now = useNow(30_000);
  // One price for every Lab surface (borst 2026-12-04): the shared live mark (useLivePrices.ts), else the table build's own copy.
  const live = useLiveRows();
  const regimeNow = useRegime(); // the Lab's status bar already reads it: one shared request

  // the device watchlist: the sheet's ☆, the coin panel's, the Watching panel and this table stay in step (WATCH_EVENT)
  useEffect(() => {
    const sync = () => { const w = readWatch(); setWatched(w.coins); setSeen(w.seen as Record<string, { price?: number; at?: number }>); };
    window.addEventListener(WATCH_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(WATCH_EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  useEffect(() => { if (byFee) { setSort({ ...FEE_SORT }); setChip("all"); } }, [byFee]);
  // A shared read's link names its coin (&play=COIN): it opens once, then the link forgets it, so coming back doesn't reopen it.
  const play = coinLabel(params.get("play"));
  useEffect(() => {
    if (!play) return;
    setOpen(play);
    setParams((p) => { const n = new URLSearchParams(p); n.delete("play"); return n; }, { replace: true });
  }, [play, setParams]);

  const view = useMemo(() => (table ? yourCoinsFirst(table, watched, sort.col, sort.dir) : { pinned: [], rest: [], missing: [] }) as { pinned: Row[]; rest: Row[]; missing: string[] }, [table, watched, sort]);
  const kept = useMemo(() => filterView(view, chip) as typeof view, [view, chip]);
  const counts = useMemo(() => (table ? (filterCounts(view, table.unread) as Record<string, number | null>) : null), [view, table]);
  const shown = all ? kept.rest : kept.rest.slice(0, FIRST);
  const empty = kept.pinned.length + kept.rest.length === 0;
  // The coin in the sheet. A re-read can drop a coin while it is open: the sheet keeps the last row it had.
  const last = useRef<Row | null>(null);
  const picked = !open ? null : [...(table?.rows ?? []), ...(table?.venue ?? []), ...(table?.others ?? [])].find((r) => r.coin === open) ?? (last.current?.coin === open ? last.current : null);
  last.current = picked;
  const walletsRead = !!table && !table.unread.includes("smart");
  const liveOf = (row: Row): Row => {
    const px = liveMark(live, row.symbol ?? row.coin);
    return px == null ? row : { ...row, price: px, change24hPct: liveChange24h(live, row.symbol ?? row.coin) ?? row.change24hPct };
  };

  const num: React.CSSProperties = { textAlign: "right", fontFamily: MONO, fontSize: 12.5, color: FOG, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const sub: React.CSSProperties = { fontFamily: MONO, fontSize: 10.5, lineHeight: "14px", color: MUTED, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const head = (col: string, cls = "", left = false) => {
    const on = sort.col === col, name = col === "coin" ? "Coin" : nameOf(col);
    return (
      <button key={col} type="button" className={`nx-mkt-head ${cls}`} aria-pressed={on} aria-label={`Sort by ${name}`} onClick={() => setSort(nextSort(sort, col))}
        style={{ fontFamily: UI, fontSize: 11, fontWeight: on ? 600 : 400, color: on ? BRIGHT : MUTED, textAlign: left ? "left" : "right", whiteSpace: "nowrap", background: "none", border: "none", padding: 0, cursor: "pointer" }}>
        {name}{on ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
      </button>
    );
  };
  const group = (label: string) => <div style={{ padding: "8px 0 5px", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 11, color: MUTED }}>{label}</div>;

  const renderRow = (row: Row) => {
    const r = liveOf(row), f = feeRow(r, walletsRead) as CrowdRow, ch = r.change24hPct, mark = marks[r.coin];
    const tag = rowTag(r, f) as { text: string; title: string; strong?: boolean } | null;
    return (
      <button key={r.coin} type="button" className="nx-row-tap nx-mkt-row" data-coin={r.coin} aria-haspopup="dialog" aria-label={`Open ${r.coin}`} onClick={() => setOpen(r.coin)} style={{ borderTop: `1px solid ${C.border}` }}>
        <span style={{ minWidth: 0 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6, height: 18, minWidth: 0 }}>
            <CoinLogo coin={r.coin} size={15} />
            <span style={{ fontFamily: MONO, fontSize: 13.5, fontWeight: 600, color: BRIGHT, whiteSpace: "nowrap" }}>{r.coin}</span>
            {mark?.call && <span title="You have an open public call on it" aria-label="your open call" style={{ fontSize: 9, color: BRIGHT }}>●</span>}
            {mark?.position && <span title="You hold an open position in it on Orderly" aria-label="your open position" style={{ fontSize: 9, color: FOG }}>○</span>}
            {r.thin && <span title="Under $30k of open interest" style={{ fontFamily: UI, fontSize: 10.5, color: MUTED }}>small</span>}
          </span>
          <span style={{ ...sub, display: "flex", alignItems: "center", gap: 4, marginRight: -7, overflow: "hidden" }}>
            <span>{price(r.price)}</span>
            {ch != null && <span style={{ color: ch > 0 ? C.pos : ch < 0 ? C.neg : MUTED }}>{ch > 0 ? "+" : ch < 0 ? "−" : ""}{Math.abs(ch).toFixed(1)}%</span>}
            {tag && <span title={tag.title} style={{ fontFamily: UI, fontSize: 10, color: tag.strong ? BRIGHT : MUTED }}>{tag.text}</span>}
          </span>
        </span>
        <span style={num}>
          <EveryTag every={f.every} /><span style={{ color: f.past ? SIGNAL.watch : f.high ? BRIGHT : FOG, fontWeight: f.high ? 600 : 400 }}>{f.feeText}</span>
          {f.high ? <span style={{ ...sub, display: "block", fontSize: 10 }}>{f.paysText}</span>
            : <span className="nx-mkt-phone" style={{ ...sub, fontSize: 10 }}><span style={{ color: r.oiVolPast ? SIGNAL.watch : undefined }}>{oiVolCell(r)}</span> · {volCell(r)}</span>}
        </span>
        <span className="nx-mkt-desk" style={{ ...num, color: r.oiVolPast ? SIGNAL.watch : FOG }}>{oiVolCell(r)}</span>
        <span className="nx-mkt-desk" style={num}>{volCell(r)}</span>
        <span style={{ ...num, color: f.side ? BRIGHT : f.wallets ? FOG : MUTED }}>{walletsRead ? smartCell(r) : "unread"}<LeanMark p={leanPoint(r.smart)} /></span>
        <span className="nx-mkt-wide" style={{ ...num, color: r.reads?.length ? BRIGHT : MUTED }}>{readsCell(r)}</span>
        <span className="nx-mkt-wide" style={num}>{usdShort(r.oiUsd)}</span>
        <ChevronRight size={14} strokeWidth={2} aria-hidden="true" style={{ color: MUTED }} />
      </button>
    );
  };

  return (
    <section aria-label="Every market" style={{ marginBottom: isMobile ? 24 : 32 }}>
      <div style={{ minHeight: 32, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0, display: "flex", alignItems: "baseline", gap: 12 }}>
          {!isMobile && <div style={{ fontFamily: UI, fontSize: 17, fontWeight: 600, letterSpacing: "-0.01em", color: BRIGHT }}>Every market</div>}
          {table && <FeedAgeLine entry={feed.entry} everyMs={REFRESH_MS} />}
        </div>
        <SortPill label="Sort markets" options={MARKET_SORTS} value={sort.col} onChange={(col) => { if (col !== sort.col) setSort(nextSort(sort, col)); }} dir={sort.dir as "asc" | "desc"} onDir={() => setSort(nextSort(sort, sort.col))} />
      </div>
      <div role="group" aria-label="Filter the markets" className="nx-chip-rail" style={{ marginTop: 8 }}>
        {MARKET_FILTERS.map((f) => (
          <button key={f.id} type="button" aria-pressed={chip === f.id} className={`nx-hit ${chip === f.id ? "nx-pill-silver" : "nx-pill-dark"}`} onClick={() => { setChip(f.id); setAll(false); }}
            style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 6, minHeight: 32, padding: "0 12px", fontFamily: UI, fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap", color: chip === f.id ? BRIGHT : FOG }}>
            {f.label}<span style={{ minWidth: "2ch", textAlign: "right", fontFamily: MONO, fontSize: 11, fontWeight: 400, color: MUTED, fontVariantNumeric: "tabular-nums" }}>{counts?.[f.id] ?? "—"}</span>
          </button>
        ))}
        <span aria-hidden="true" className="nx-fade-end" />
      </div>

      <div className="nx-mkt-row nx-mkt-heads">
        {head("coin", "", true)}{head("funding")}{head("oiVol", "nx-mkt-desk")}{head("vol", "nx-mkt-desk")}{head("smart")}{head("reads", "nx-mkt-wide")}{head("oi", "nx-mkt-wide")}<span />
      </div>
      {feed.data === undefined && <div role="status" style={{ minHeight: "100vh", padding: "14px 0", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: MUTED }}>Reading the markets…</div>}
      {unread && <div role="status" style={{ padding: "14px 0", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: FOG }}>Couldn’t load the market table right now. It retries every minute and when you come back to this tab.</div>}
      {table && (empty ? (
        <div role="status" style={{ padding: "14px 0", borderTop: `1px solid ${C.border}`, fontFamily: UI, fontSize: 13, color: FOG }}>{filterEmpty(chip, table.unread)}</div>
      ) : (
        <div style={{ borderBottom: `1px solid ${C.border}` }}>
          {kept.pinned.length > 0 && group("Your coins")}
          {kept.pinned.map(renderRow)}
          {kept.pinned.length > 0 && shown.length > 0 && group("Every other market")}
          {shown.map(renderRow)}
        </div>
      ))}

      {table && (
        <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: "2px 14px", alignItems: "center", fontFamily: UI, fontSize: 12, color: MUTED, lineHeight: 1.5 }}>
          {kept.rest.length > FIRST && <button type="button" className="nx-text-action" onClick={() => setAll(!all)} style={textButton}>{all ? "Show fewer" : `Show all ${kept.pinned.length + kept.rest.length}`}</button>}
          <button type="button" className="nx-text-action" aria-expanded={help} onClick={() => setHelp(!help)} style={textButton}>What the columns mean {help ? "▴" : "▾"}</button>
          {table.leftOut > 0 && <span>{table.leftOut} small markets (under $30k open interest) are hidden unless you watch one.</span>}
          {view.missing.length > 0 && <span>Watching {view.missing.join(", ")}: not listed on Orderly right now.</span>}
          {Object.keys(marks).length > 0 && <span>● your open call · ○ your open position</span>}
          {table.unread.length > 0 && <span>Couldn’t load right now: {table.unread.map((u) => UNREAD_WORDS[u] ?? u).join(", ")}.</span>}
        </div>
      )}
      {help && (
        <div style={{ marginTop: 4, maxWidth: 760, fontFamily: UI, fontSize: 12.5, lineHeight: 1.55, color: MUTED }}>
          <p style={{ margin: 0 }}>{TABLE_INTRO}</p>
          {TABLE_COLUMNS.filter((c) => HELP.includes(c.id)).map((c) => <p key={c.id} style={{ margin: "6px 0 0" }}><span style={{ color: FOG }}>{c.id === "coin" ? c.label : nameOf(c.id)}.</span> {c.help}</p>)}
        </div>
      )}

      {picked && (() => {
        const row = liveOf(picked), r = feeRow(row, walletsRead) as CrowdRow, offer = row.symbol ? null : bracketOffer(row.coin);
        const close = () => setOpen(null);
        // The other side of a high fee, as a SUGGESTION the trader commits in the Thesis Engine; the two inputs ride as facts.
        const fade = r.pays === "LONG" ? "SHORT" as const : "LONG" as const;
        const facts = { f: r.yr == null ? null : Math.round(r.yr * 10) / 10, fade, s: r.side && r.wallets ? r.wallets[r.side === "LONG" ? "long" : "short"] : null, ss: r.side };
        const look = sinceLookCell(sinceLook(row, seen[row.coin]), now) as { move: string; ago: string } | null;
        const more = [
          ...(row.reads?.length ? [{ label: "Paper trades", value: `${row.reads.length} ${row.reads.length === 1 ? "strategy holds" : "strategies hold"} one now` }] : []),
          ...(look ? [{ label: "Since you last looked", value: `${look.move} · ${look.ago}` }] : []),
        ];
        return (
          <Suspense fallback={null}>
            <CrowdSheet key={r.key} r={r} price={price(row.price)} change24hPct={row.change24hPct} more={more} isMobile={isMobile} onClose={close}
              onTrade={() => navigate(`/perp/${r.symbol}`)}
              onBracket={offer ? () => { close(); openBracket(offer.coin, offer.read); } : null}
              onCall={row.symbol ? null : () => { close(); handOffCall(r.symbol, fade, navigate, "crowd-smart", { chosen: false, facts }); }}
              onSide={(side) => { close(); handOffCall(r.symbol, side, navigate, "market-table", { facts: { f8: row.funding8hPct, ov: row.oiVol, ...regimeFacts(regimeNow) } }); }}
              onOpen={() => { close(); openMarket(r.key); }} />
          </Suspense>
        );
      })()}
    </section>
  );
}

export default MarketTable;
