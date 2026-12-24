// SIMPLE TRADE (borst 2026-12-23, the /perp redesign): one header row, our own candle chart, the ticket, your positions and
// open orders. No order book, no tabs, no strips above the chart.
// One column on a phone and a tablet; from 1024px the ticket is a panel beside the chart that stays in view (.nx-simple). Every number and word comes from app/lib/simpleTrade.mjs,
// candleChart.mjs, simpleTicket.mjs + openOrders.mjs; every order goes through useSimpleOrders.ts. The sizes that hold the page still while it loads are CSS (.nx-simple).
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMarkPrice, useSymbolsInfoStore } from "@orderly.network/hooks";
import { C, MONO, UI } from "@/config/theme";
import { Button, Chevron } from "@/components/ui";
import { CandleChart } from "@/components/CandleChart";
import { CoinLogo } from "@/components/CoinLogo";
import { TradeDeskFirst, TradeDeskSwitch } from "@/components/TradeDeskSwitch";
import { TimeStopSlot } from "./TimeStopSlot";
import { useLiveRows } from "@/hooks/useLivePrices";
import { useChartLines } from "@/hooks/useChartLines";
import { useSimpleOrders } from "@/hooks/useSimpleOrders";
import { updateSymbol } from "@/utils/storage";
import { coinLabel, resolvePerpSymbol } from "@/lib/ticker.mjs";
import { tickPrice } from "@/lib/tickPrice.mjs";
import { liveFunding } from "@/lib/fundingLine.mjs";
import { feedTicks } from "@/lib/priceFeedWatch.mjs";
import { openMarket } from "@/lib/marketDrawerEvent.mjs";
import { change24h, headerMark, marketName, markReadAt } from "@/lib/simpleTrade.mjs";
import { TIMEFRAMES, TIMEFRAME_KEY, timeframeOf } from "@/lib/candleChart.mjs";
import { SimpleOpenOrders } from "./SimpleOpenOrders";
import { SimplePositions } from "./SimplePositions";
import { SimpleTicket } from "./SimpleTicket";
import { TradeModeSwitch } from "./TradeModeSwitch";
import { MarketPicker } from "./views";
import { TONE } from "./tone";

const savedTimeframe = () => { try { return timeframeOf(localStorage.getItem(TIMEFRAME_KEY)).id; } catch { return timeframeOf(null).id; } };

export default function SimpleView({ symbol }: { symbol: string }) {
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const [tf, setTf] = useState(savedTimeframe);
  const [picking, setPicking] = useState(false);
  const live = useLiveRows();
  const socket = useMarkPrice(symbol).data as number | undefined;
  const infos = useSymbolsInfoStore();
  const ticks = useMemo(() => Object.fromEntries(Object.entries((infos ?? {}) as Record<string, { quote_tick?: number }>).map(([s, i]) => [s, Number(i?.quote_tick)])), [infos]);
  const row = live[symbol];
  // the 5 s public read hands over a new rows object each time it lands
  const rowsAt = useRef<{ live: unknown; at: number | null }>({ live: null, at: null });
  if (rowsAt.current.live !== live) rowsAt.current = { live, at: row ? Date.now() : null };
  const source = { socket, socketAt: feedTicks.publicAt(), row, rowAt: rowsAt.current.at, now: Date.now() };
  const mark = headerMark(source);
  const orders = useSimpleOrders(symbol);
  const change = change24h(row);
  const coin = coinLabel(symbol), tick = ticks[symbol] || null;

  const { lines, onPosition, onOrders, onDraft } = useChartLines();

  // both of Orderly's lists have to be in and neither has it: a link to a coin's plain name goes to its real market, else it says so
  const rules = infos as unknown as Record<string, object> | null, listed = !!rules?.[symbol];
  const missing = !listed && !row && Object.keys(rules ?? {}).length > 0 && Object.keys(live).length > 0;
  const real = missing ? resolvePerpSymbol(coin, Object.keys(rules ?? {})) : symbol;
  const moved = missing && !!rules?.[real], unlisted = missing && !moved;
  useEffect(() => { if (listed) updateSymbol(symbol); }, [listed, symbol]); // a dead link is never the market the next visit opens on
  useEffect(() => { if (moved) navigate(`/perp/${real}`, { replace: true }); }, [moved, real, navigate]);
  const pick = useCallback((next: string) => {
    setPicking(false);
    if (next === symbol) return;
    const q = query.toString();
    navigate(`/perp/${next}${q ? `?${q}` : ""}`);
  }, [navigate, query, symbol]);
  const pickTf = (id: string) => { setTf(id); try { localStorage.setItem(TIMEFRAME_KEY, id); } catch { /* storage blocked */ } };

  return (
    <div className="nx-simple">
      <header className="nx-simple-head">
        <button type="button" onClick={() => setPicking(true)} aria-haspopup="dialog" aria-expanded={picking} aria-label={`${marketName(symbol)}. Change market`} className="nx-simple-coin">
          <CoinLogo coin={coin} size={20} />
          <span className="nx-simple-name" style={{ fontFamily: UI, fontSize: 15, fontWeight: 700, color: C.text.bright }}><span>{coin}</span><span>-PERP</span></span>
          <Chevron open={picking} />
        </button>
        <div className="nx-simple-price">
          <span aria-label="Mark price" style={{ fontFamily: MONO, fontWeight: 600, color: C.text.bright }}>{tickPrice(mark, tick)}</span>
          <span aria-label="24 hour change" style={{ fontFamily: MONO, color: TONE[change.tone] }}>{change.text}</span>
        </div>
        <TradeModeSwitch />
        <TradeDeskSwitch desk="perps" />
      </header>

      <div className="nx-simple-chart">
        <div role="group" aria-label="Candle size" className="nx-simple-tfs">
          {TIMEFRAMES.map((t) => (
            <button key={t.id} type="button" aria-pressed={t.id === tf} className="nx-hit" onClick={() => pickTf(t.id)}
              style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, color: t.id === tf ? C.text.bright : C.text.fog }}>{t.label}</button>
          ))}
        </div>
        <CandleChart symbol={symbol} market={marketName(symbol)} tfId={tf} mark={mark} tick={tick} lines={lines}
          instead={unlisted && <span style={{ display: "grid", justifyItems: "center", gap: 12 }}>{coin} isn’t listed here.<Button size="sm" className="nx-hit" onClick={() => setPicking(true)}>Pick a market</Button></span>} />
      </div>

      <SimpleTicket key={symbol} symbol={symbol} mark={mark} priceAt={markReadAt(source)} infos={rules} orders={orders} unlisted={unlisted} funding={liveFunding(row, rules?.[symbol], Date.now())} onLines={onDraft} />

      <div className="nx-simple-book">
        <TimeStopSlot />
        <SimplePositions symbol={symbol} ticks={ticks} live={live} onPick={pick} orders={orders} onLines={onPosition} />
        <SimpleOpenOrders symbol={symbol} ticks={ticks} live={live} orders={orders} onLines={onOrders} />
        <button type="button" onClick={() => openMarket(symbol)} className="nx-simple-read">
          <span style={{ fontFamily: UI, fontSize: 13.5, fontWeight: 600, color: C.text.bright }}>Read {coin} →</span>
          <span style={{ fontFamily: UI, fontSize: 12, color: C.text.fog }}>Funding, smart money, our paper trades</span>
        </button>
        <TradeDeskFirst lead="Trade tab opens" />
      </div>
      {picking && <Suspense fallback={null}><MarketPicker symbol={symbol} ticks={ticks} onPick={pick} onClose={() => setPicking(false)} /></Suspense>}
    </div>
  );
}
