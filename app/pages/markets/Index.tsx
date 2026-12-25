// /markets: Orderly's own list in Every market's row (CSS, .nx-markets-shell). Three things on it are ours (borst 2026-12-25):
//   - a tap on a coin opens the coin's sheet, the same one as Every market (CoinSheet.tsx, loaded then). Trade is its first button.
//     A market with no row in our table (the table didn't load, or a venue's second copy of a coin) goes straight to Trade.
//   - the ★ tab is the one Watchlist (watchStore.ts): it takes the place of Orderly's own favorites, which nothing here can add to.
//   - the ◆ sits beside the page's tabs wherever its floating button is off (launcherRules.mjs), never on the price column.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { MarketsHomePage, useMarketCategories, type MarketTabConfig } from "@orderly.network/markets";
import { useMarketList } from "@orderly.network/hooks";
import { useScreen } from "@orderly.network/ui";
import { Star } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { L as C, UI } from "@/config/theme";
import { useFeed } from "@/hooks/useLabFeed";
import { TABLE_URL, TABLE_COPY, tableOk } from "@/lib/feedSources.mjs";
import { rowForSymbol } from "@/lib/marketRows.mjs";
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
  const order = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const r of [...(table?.rows ?? []), ...(table?.venue ?? []), ...(table?.others ?? [])]) {
      const sym = perpSymbolOf(r);
      if (!seen.has(sym)) { seen.add(sym); out.push(sym); }
    }
    return out;
  }, [table]);
  const stepSymbol = (dir: 1 | -1) => {
    if (!open || order.length < 2) return;
    const i = order.indexOf(open);
    if (i < 0) return;
    setOpen(order[(i + dir + order.length) % order.length]);
  };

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
  const tabs = useMemo<MarketTabConfig[]>(() => original.map((t) => ("type" in t && t.type === "favorites"
    ? { id: WATCHLIST, name: "", icon: <Star size={16} fill="currentColor" role="img" aria-label="Watchlist" />, match: (m) => mine.has(m.symbol) } : t)), [original, mine]);

  return (
    <>
      {renderSEOTags(pageMeta, pageTitle)}
      <div className="nx-markets-shell" style={{ position: "relative" }}>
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
          renderTabContent={(_, key) => (key === WATCHLIST && watched.length === 0
            ? <p role="status" style={{ margin: 0, padding: "20px 12px", fontFamily: UI, fontSize: 13, fontWeight: 400, color: C.text.fog }}>{WATCH_NONE}</p>
            : undefined)}
          onSymbolChange={({ symbol }) => (rowForSymbol(table, symbol) ? setOpen(symbol) : navigate(`/perp/${symbol}`))}
        />
      </div>
      {row && <Suspense fallback={null}><CoinSheet row={row} walletsRead={!!table && !table.unread.includes("smart")} onClose={() => setOpen(null)} onStep={order.length > 1 ? stepSymbol : undefined} /></Suspense>}
    </>
  );
}
