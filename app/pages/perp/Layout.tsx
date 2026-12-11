import { Outlet } from "react-router-dom";
import { Scaffold } from "@orderly.network/ui-scaffold";
import { useOrderlyConfig } from "@/utils/config";
import { useNav } from "@/hooks/useNav";
import LabPulseChip from "@/components/LabPulseChip";
import PositionCallButton from "@/components/PositionCallButton";
import MarketStripBar from "@/components/MarketStripBar";
import { TradePaperSegment } from "@/components/CoinPaperRuns";
import PositionRiskLine from "@/components/PositionRiskLine";
import TimeStopReminder from "@/components/TimeStopReminder";

export default function PerpLayout() {
  const config = useOrderlyConfig();
  const { onRouteChange } = useNav();

  return (
    <Scaffold
      mainNavProps={config.scaffold.mainNavProps}
      footerProps={config.scaffold.footerProps}
      routerAdapter={{
        onRouteChange,
        currentPath: "/",
      }}
      bottomNavProps={config.scaffold.bottomNavProps}
    >
      {/* One Lab bar: the record, then this coin's paper line (only when a read holds / just closed a trade here), then the call button. */}
      <LabPulseChip paper={<TradePaperSegment />} trailing={<PositionCallButton />} />
      {/* The read on the market on screen, one line; tap → the drawer with every lens and its grade. */}
      <MarketStripBar />
      {/* Your risk on this market, only while you hold it: liquidation, stop, funding a day. */}
      <PositionRiskLine />
      <TimeStopReminder />
      <Outlet />
    </Scaffold>
  );
}

