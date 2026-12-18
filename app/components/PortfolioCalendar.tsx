import { useEffect, useMemo, useRef, useState } from "react";
import { useAccount, usePrivateQuery } from "@orderly.network/hooks";
import { TRADING_ENABLED } from "@/lib/bracketView.mjs";
import { processTrades, dayGroupsOf } from "@/lib/pnlCalendar.mjs";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { TradeLogView } from "@/pages/lab/TradeLog";
import type { DayGroup } from "@/pages/lab/types";
import { PnlCalendarView, type YearMonth } from "./PnlCalendar";

// ── /portfolio's monthly trading log (borst 2026-12-18) ──────────────────────────────────────────────────────────────
// Reads the account's closed Orderly positions and renders the ONE shared calendar (PnlCalendar.tsx, the same view the
// Lab's Trading Log shows). A tap on a traded day opens the Lab's own day view (TradeLogView) in its place, built from
// the same rows by the same rules (processTrades / dayGroupsOf); Back returns to the month you were on. Day notes stay
// in the Lab (they need the wallet's Lab storage), so this day view has no notes box.

export default function PortfolioCalendar() {
  const isMobile = useIsMobile();
  const { state } = useAccount();
  const canTrade = Number((state as { status?: number })?.status) >= TRADING_ENABLED;
  const { data, error, isLoading } = usePrivateQuery(canTrade ? "/v1/position_history?limit=500" : (null as unknown as string));
  const rows = Array.isArray(data) ? (data as unknown[]) : (data as { rows?: unknown[] } | undefined)?.rows;

  const now = new Date();
  const [ym, setYm] = useState<YearMonth>({ year: now.getFullYear(), month: now.getMonth() });
  const [openKey, setOpenKey] = useState<string | null>(null);
  const groups = useMemo(() => dayGroupsOf(processTrades(rows)) as Record<string, DayGroup>, [rows]);
  const day = openKey ? groups[openKey] : undefined;
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { if (openKey) top.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, [openKey]);

  return (
    <div ref={top} style={{ width: "100%", maxWidth: "100%", overflowX: "clip", boxSizing: "border-box" }}>
      {openKey && day ? (
        <div style={{ padding: isMobile ? "12px 8px" : "16px 0", minWidth: 0 }}>
          <TradeLogView dayKey={openKey} data={day} onBack={() => setOpenKey(null)} />
        </div>
      ) : (
        <PnlCalendarView rows={rows} status={canTrade ? (isLoading ? "loading" : "ready") : "connect"} error={error}
          month={ym} onMonthChange={setYm} onOpenDay={(key) => setOpenKey(key)} />
      )}
    </div>
  );
}
