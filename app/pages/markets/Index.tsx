// /markets: Orderly's own list in Every market's row (CSS, .nx-markets-shell). Three things on it are ours (borst 2026-12-25):
//   - a tap on a coin opens the coin's sheet, the same one as Every market (CoinSheet.tsx, loaded then). Trade is its first button.
//     A market with no row in our table (the table didn't load, or a venue's second copy of a coin) goes straight to Trade.
//   - the ★ tab is the one Watchlist (watchStore.ts): it takes the place of Orderly's own favorites, which nothing here can add to.
//   - the list opens on the tab this device last picked (TAB_KEY), before the first paint.
//   - the ◆ sits beside the page's tabs wherever its floating button is off (launcherRules.mjs), never on the price column.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { MarketsHomePage, useMarketCategories, type MarketTabConfig } from "@orderly.network/markets";
import { useMarketList } from "@orderly.network/hooks";
import { useScreen } from "@orderly.network/ui";
import { Star } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { L as C, UI } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { TABLE_URL, TABLE_COPY, tableOk } from "@/lib/feedSources.mjs";
import { rowForSymbol } from "@/lib/marketRows.mjs";
import { neighbours, orderOfLines } from "@/lib/coinSwipe.mjs";
import { perpSymbolOf } from "@/lib/ticker.mjs";
import { WATCH_EVENT, WATCH_NONE, watchedSymbols } from "@/lib/watchlist.mjs";
import { readWatch } from "@/lib/watchStore";
import { generatePageTitle } from "@/utils/utils";
import { getPageMeta } from "@/utils/seo";
import { getRuntimeConfig, getRuntimeConfigBoolean } from "@/utils/runtime-config";
import { renderSEOTags } from "@/utils/seo-tags";
import type { MarketRow } from "../lab/CoinSheet";

const CoinSheet = lazy(() => import("../lab/CoinSheet"));
const WATCHLIST = "watchlist";
const TAB_KEY = "nx_markets_tab_v1";
const keyOf = (t: MarketTabConfig) => ("type" in t ? t.type : t.id); // the SDK's own tabKey
const keptTab = () => { try { return localStorage.getItem(TAB_KEY); } catch { return null; } };
/** Draws nothing: says, before the paint, that Orderly's list (its own lazy chunk) is on the page. */
function Mounted({ then }: { then: () => void }) { useLayoutEffect(then, [then]); return null; }
type Table = { rows: MarketRow[]; venue?: MarketRow[]; others?: MarketRow[]; unread: string[] };

export default function MarketsIndex() {
  const pageMeta = getPageMeta();
  const pageTitle = generatePageTitle("Markets");
  const navigate = useNavigate();
  const { isMobile: phonePage } = useScreen(); // Orderly's phone layout, tablets too: where launcherRules.mjs hides the floating ◆
  const table = useFeed<Table>(TABLE_URL, { everyMs: 60_000, copyKey: TABLE_COPY, valid: tableOk }).data ?? null;
  const [open, setOpen] = useState<string | null>(null); // the market in the sheet, Orderly's own symbol
  const found = open ? (rowForSymbol(table, open) as MarketRow | null) : null;
  // a re-read can drop a coin while it is open: the sheet keeps the last row it had
  const last = useRef<MarketRow | null>(null);
  last.current = open ? found ?? last.current : null;
  const row = last.current;
  // the coins either side, in the order the list showed when the sheet opened (Orderly's own sort, tab and search)
  const shell = useRef<HTMLDivElement | null>(null);
  const [order, setOrder] = useState<string[]>([]);
  const tap = (symbol: string) => {
    if (!rowForSymbol(table, symbol)) return navigate(`/perp/${symbol}`);
    const lines = [...(shell.current?.querySelectorAll<HTMLElement>("#oui-markets-list tbody tr") ?? [])].map((tr) => tr.innerText);
    setOrder(orderOfLines(lines, [...(table?.rows ?? []), ...(table?.venue ?? []), ...(table?.others ?? [])], perpSymbolOf));
    setOpen(symbol);
  };
  const side = neighbours(order, open, (s: string) => !!rowForSymbol(table, s));
  const to = (symbol: string | null) => (symbol ? { label: (rowForSymbol(table, symbol) as MarketRow).coin, go: () => setOpen(symbol) } : null);

  const [watched, setWatched] = useState<string[]>(() => readWatch().coins);
  useEffect(() => {
    const sync = () => setWatched(readWatch().coins);
    window.addEventListener(WATCH_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(WATCH_EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const listed = useMarketList();
  const mine = useMemo(() => watchedSymbols(watched, listed.map((m) => m.symbol)) as Set<string>, [watched, listed]);
  const original = useMarketCategories("marketsDataList");
  const allTabs = useMemo<MarketTabConfig[]>(() => original.map((t) => ("type" in t && t.type === "favorites"
    ? { id: WATCHLIST, name: "", icon: <Star size={16} fill="currentColor" role="img" aria-label="Watchlist" />, match: (m) => mine.has(m.symbol) } : t)), [original, mine]);
  // The SDK always starts on All, and has no prop for another: handed one tab, it starts on that one, and keeps it when the rest
  // arrive a moment later. Both happen before the paint (Mounted), so the strip is never seen short.
  const [first, setFirst] = useState<string | null>(keptTab);
  const start = first === "all" ? undefined : allTabs.find((t) => keyOf(t) === first);
  const settled = useCallback(() => setFirst(null), []);
  const tabs = useMemo<MarketTabConfig[]>(() => (start ? [start] : allTabs), [start, allTabs]);
  const opened = start ? <Mounted then={settled} /> : undefined;
  const keepTab = (e: React.MouseEvent) => {
    const id = (e.target as HTMLElement).closest('#oui-markets-list [role="tab"]')?.id.split("-trigger-")[1];
    if (id && allTabs.some((t) => keyOf(t) === id)) try { localStorage.setItem(TAB_KEY, id); } catch { /* private mode */ }
  };

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <div ref={shell} className="nx-markets-shell" onClickCapture={keepTab} style={{ position: "relative" }}>
        {phonePage && (
          <button type="button" className="nx-hit nx-markets-ask" onClick={() => window.dispatchEvent(new CustomEvent("nexus:assistant-open"))} aria-label="Ask Nexus" title="Ask Nexus"
            style={{ border: `1px solid ${C.border}`, color: C.text.fog }}>◆</button>
        )}
        <MarketsHomePage
          comparisonProps={{
            exchangesIconSrc:
              getRuntimeConfigBoolean("VITE_HAS_SECONDARY_LOGO")
                ? "/logo-secondary.webp"
                : undefined,
            exchangesName:
              getRuntimeConfig("VITE_ORDERLY_BROKER_NAME"),
          }}
          tabs={tabs}
          renderTabAfterContent={() => opened}
          renderTabContent={(_, key) => (key === WATCHLIST && opened ? opened : key === WATCHLIST && watched.length === 0
            ? <p role="status" style={{ margin: 0, padding: "20px 12px", fontFamily: UI, fontSize: 13, fontWeight: 400, color: C.text.fog }}>{WATCH_NONE}</p>
            : undefined)}
          onSymbolChange={({ symbol }) => tap(symbol)}
        />
      </div>
      {row && <Suspense fallback={null}><CoinSheet row={row} turn={{ prev: to(side.prev), next: to(side.next) }} walletsRead={!!table && !table.unread.includes("smart")} onClose={() => setOpen(null)} /></Suspense>}
    </>
  );
}
