// A coin's sheet with its buttons wired (borst 2026-12-25): one row of GET /intel/table in, CrowdSheet.tsx out. Every market and
// /markets both open THIS, so a tap on a coin reads and does the same thing on either list. Trade is its first button: on a Lab board it picks no side, on /markets it opens on Long (borst 2027-01-01).
import { simpleHref } from "@/lib/quickTicket.mjs";
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { handOffCall } from "@/lib/callHandoff";
import { regimeFacts } from "@/lib/callLink.mjs";
import { openMarket, openBracket } from "@/lib/marketDrawerEvent.mjs";
import { bracketOffer } from "@/lib/bracketHandoff.mjs";
import { priceCell, sinceLook, sinceLookCell } from "@/lib/marketTable.mjs";
import { feeRow } from "@/lib/crowdBoard.mjs";
import { readWatch } from "@/lib/watchStore";
import { useNow } from "@/hooks/useLabFeed";
import { useLiveRows, liveMark, liveChange24h } from "@/hooks/useLivePrices";
import { boardTradeHref } from "@/lib/tradeHandoff.mjs";
import { useRegime } from "./RegimeLine";
import { useIsMobile } from "./useIsMobile";
import CrowdSheet, { type CoinTurn, type CrowdRow } from "./CrowdSheet";

/** One row of GET /intel/table (marketTable.mjs). */
export type MarketRow = {
  coin: string; price: number; change24hPct: number | null; oiUsd: number; volUsd: number | null;
  funding8hPct: number | null; fundingPeriodH: number | null; fundingPast: "LONGS" | "SHORTS" | null; oiVol: number | null; oiVolPast: boolean;
  gap: number | null; smart: { long: number; short: number; side: string } | null;
  forecast: { divergent: number; total: number } | null; news: number | null; reads: Array<{ axis: string; side: string }> | null;
  pinned?: boolean; thin?: boolean;
  symbol?: string; // only on a coin Orderly lists under a venue name; the short name is `coin`
};

export default function CoinSheet({ row: read, walletsRead, turn, onClose: close, sourceChip }: { row: MarketRow; walletsRead: boolean; turn: CoinTurn; onClose: () => void; sourceChip?: string }) {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const now = useNow(30_000);
  const live = useLiveRows();
  const regimeNow = useRegime();
  // the Watching panel's baseline for this coin (price + time of your last look), READ only here: the sheet never moves it
  const seen = useMemo(() => (readWatch().seen as Record<string, { price?: number; at?: number }>)[read.coin], [read.coin]);
  const px = liveMark(live, read.symbol ?? read.coin);
  const row: MarketRow = px == null ? read : { ...read, price: px, change24hPct: liveChange24h(live, read.symbol ?? read.coin) ?? read.change24hPct };
  const r = feeRow(row, walletsRead) as CrowdRow, offer = row.symbol ? null : bracketOffer(row.coin);
  // The other side of a high fee, as a SUGGESTION the trader commits in the Thesis Engine; the two inputs ride as facts.
  const fade = r.pays === "LONG" ? "SHORT" as const : "LONG" as const;
  const facts = { f: r.yr == null ? null : Math.round(r.yr * 10) / 10, fade, s: r.side && r.wallets ? r.wallets[r.side === "LONG" ? "long" : "short"] : null, ss: r.side };
  const look = sinceLookCell(sinceLook(row, seen), now) as { move: string; ago: string } | null;
  const more = [
    ...(row.reads?.length ? [{ label: "Paper trades", value: `${row.reads.length} ${row.reads.length === 1 ? "strategy holds" : "strategies hold"} one now` }] : []),
    ...(look ? [{ label: "Since you last looked", value: `${look.move} · ${look.ago}` }] : []),
  ];
  return (
    <CrowdSheet r={r} price={priceCell(row.price)} change24hPct={row.change24hPct} more={more} isMobile={isMobile} turn={turn} onClose={close}
      onTrade={() => navigate(sourceChip ? boardTradeHref({ symbol: r.symbol, chip: sourceChip }) : simpleHref(r.symbol, "LONG"))}
      onBracket={offer ? () => { close(); openBracket(offer.coin, offer.read); } : null}
      onCall={row.symbol ? null : () => { close(); handOffCall(r.symbol, fade, navigate, "crowd-smart", { chosen: false, facts }); }}
      onSide={(side) => { close(); handOffCall(r.symbol, side, navigate, "market-table", { facts: { f8: row.funding8hPct, ov: row.oiVol, ...regimeFacts(regimeNow) } }); }}
      onOpen={() => { close(); openMarket(r.key); }} />
  );
}
