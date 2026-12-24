// Pro: Orderly's whole trading page with our strips above it, as /perp has always been (moved out of Symbol.tsx + Layout.tsx,
// borst 2026-12-23, so Simple never downloads it). The Simple | Pro switch sits on the first row.
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { API } from "@orderly.network/types";
import { TradingPage } from "@orderly.network/trading";
import { updateSymbol } from "@/utils/storage";
import { useOrderlyConfig } from "@/utils/config";
import { phoneChartHeight, PHONE_CHART } from "@/lib/labReserve.mjs";
import LabPulseChip from "@/components/LabPulseChip";
import PositionCallButton from "@/components/PositionCallButton";
import MarketStripBar from "@/components/MarketStripBar";
import { TradePaperSegment } from "@/components/CoinPaperRuns";
import PositionRiskLine from "@/components/PositionRiskLine";
import { TradeDeskFirst, TradeDeskSwitch } from "@/components/TradeDeskSwitch";
import { TimeStopSlot } from "./TimeStopSlot";
import { TradeModeSwitch } from "./TradeModeSwitch";
import { TwapPanel } from "./TwapPanel";

// The chart height this device will draw, read once: the CSS holds it until the chart is in (.nx-trade-hold, index.css).
function storedChartHeight() {
  try { return phoneChartHeight(localStorage.getItem(PHONE_CHART.key)); } catch { return PHONE_CHART.max; }
}

export default function ProView() {
  const symbol = useParams().symbol!; // the address is the one place the market lives: a link or Simple's hand-off moves Pro too
  const config = useOrderlyConfig();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [chartHeight] = useState(storedChartHeight);

  useEffect(() => {
    updateSymbol(symbol);
  }, [symbol]);

  const onSymbolChange = useCallback(
    (data: API.Symbol) => {
      const searchParamsString = searchParams.toString();
      const queryString = searchParamsString ? `?${searchParamsString}` : "";

      navigate(`/perp/${data.symbol}${queryString}`);
    },
    [navigate, searchParams]
  );

  return (
    <div className="h-full" style={{ overflowX: "clip" }}>
      <div className="nx-pro-top">
        <div className="nx-perp-back">
          <a href="/markets" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 13, color: "var(--nx-fog, #a1a1aa)", textDecoration: "none" }}>← Markets</a>
        </div>
        <TradeModeSwitch />
        <TradeDeskFirst />
        <TradeDeskSwitch desk="perps" />
      </div>
      {/* One Lab bar: the record, then this coin's paper line (only when a read holds / just closed a trade here), then the call button. */}
      <LabPulseChip paper={<TradePaperSegment />} trailing={<PositionCallButton />} />
      {/* The read on the market on screen, one line; tap → the drawer with every lens and its grade. */}
      <MarketStripBar />
      {/* Your risk on this market, only while you hold it: liquidation, stop, funding a day. */}
      <PositionRiskLine />
      <TimeStopSlot />
      <div className="nx-trade-hold" style={{ "--nx-chart-h": `${chartHeight}px` } as React.CSSProperties}>
        <TradingPage
          symbol={symbol}
          onSymbolChange={onSymbolChange}
          tradingViewConfig={config.tradingPage.tradingViewConfig}
          sharePnLConfig={config.tradingPage.sharePnLConfig}
        />
      </div>
      {/* Native TWAP execution — work a large order over time (our own, on-infra) */}
      <TwapPanel symbol={symbol} />
      <div className="md:hidden pb-2 pt-8 text-center">
        <span className="oui-text-2xs oui-text-base-contrast-54">
          Charts powered by{" "}
          <a
            href="https://tradingview.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            TradingView
          </a>
        </span>
      </div>
    </div>
  );
}
