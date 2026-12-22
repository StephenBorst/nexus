// Phone first load, Phase 3a (borst 2026-12-17): the Lab used to import every tab statically, so a cold visit to /lab
// (default tab = Runs) downloaded the Thesis Engine, the Agent, Smart Money, the Flow map, Analytics, the Trading log,
// Copies, Holders and every deep board before it could paint. Now each non-default tab is its own chunk: the SAME
// loader (memoised by shareLoad, so a chunk downloads once) backs both the lazy() component and the idle prefetch, so
// once the page has loaded and gone idle every tab is already on the device and the first switch is instant.
//
// Runs (TheWire, HeroTable, risk, Watching) stays static: it IS the first paint. The Lab's other default-screen parts, none
// of them on a visitor's first screen, load beside it as their own chunks (LAB_PART_LOADERS, borst 2026-12-22, −44 KB gzip).
import { lazy } from "react";
import { shareLoad } from "@/lib/routePreload.mjs";
import { scheduleDeferredMount } from "@/lib/deferredMount.mjs";

/** One loader per tab chunk. lazy() and the prefetch call the same function. */
export const LAB_TAB_LOADERS = {
  thesis: shareLoad(() => import("./ThesisView")),
  agent: shareLoad(() => import("./AgentView")),
  smart: shareLoad(() => import("./SmartMoneyView")),
  flow: shareLoad(() => import("./FlowMap")),
  analytics: shareLoad(() => import("./AnalyticsView")),
  tradelog: shareLoad(() => import("./TradeLog")),
  copies: shareLoad(() => import("./CopiesView")),
  holders: shareLoad(() => import("@/components/HoldersRoom")),
  marketTable: shareLoad(() => import("./MarketTable")),
  deepBoard: shareLoad(() => import("./DeepBoard")),
  intel: shareLoad(() => import("./MarketIntel")),
  news: shareLoad(() => import("./NewsWire")),
  funding: shareLoad(() => import("./MispricedBoard")),
  venues: shareLoad(() => import("./FundingVenues")),
  calendar: shareLoad(() => import("./EventsCalendar")),
  positioning: shareLoad(() => import("./PositioningBoard")),
  catalysts: shareLoad(() => import("./CatalystBoard")),
  forecast: shareLoad(() => import("./ForecastDivergence")),
  qsignals: shareLoad(() => import("./QSignals")),
} as const;

const L = LAB_TAB_LOADERS;
export const ThesisView = lazy(() => L.thesis().then((m) => ({ default: m.ThesisView })));
export const ThesisAnalyticsView = lazy(() => L.thesis().then((m) => ({ default: m.ThesisAnalyticsView })));
export const AgentView = lazy(() => L.agent().then((m) => ({ default: m.AgentView })));
export const SmartMoneyView = lazy(() => L.smart().then((m) => ({ default: m.SmartMoneyView })));
export const FlowMap = lazy(() => L.flow().then((m) => ({ default: m.FlowMap })));
export const AnalyticsView = lazy(() => L.analytics().then((m) => ({ default: m.AnalyticsView })));
export const TradeLogView = lazy(() => L.tradelog().then((m) => ({ default: m.TradeLogView })));
export const TradeLogAllView = lazy(() => L.tradelog().then((m) => ({ default: m.TradeLogAllView })));
export const CopiesView = lazy(() => L.copies().then((m) => ({ default: m.CopiesView })));
export const HoldersRoom = lazy(() => L.holders().then((m) => ({ default: m.HoldersRoom })));
export const MarketTable = lazy(() => L.marketTable().then((m) => ({ default: m.MarketTable })));
export const DeepBoard = lazy(() => L.deepBoard().then((m) => ({ default: m.DeepBoard })));
export const MarketIntelView = lazy(() => L.intel().then((m) => ({ default: m.MarketIntelView })));
export const NewsWire = lazy(() => L.news().then((m) => ({ default: m.NewsWire })));
export const MispricedBoard = lazy(() => L.funding().then((m) => ({ default: m.MispricedBoard })));
export const FundingVenues = lazy(() => L.venues().then((m) => ({ default: m.FundingVenues })));
export const EventsCalendar = lazy(() => L.calendar().then((m) => ({ default: m.EventsCalendar })));
export const PositioningBoard = lazy(() => L.positioning().then((m) => ({ default: m.PositioningBoard })));
export const CatalystBoard = lazy(() => L.catalysts().then((m) => ({ default: m.CatalystBoard })));
export const ForecastDivergence = lazy(() => L.forecast().then((m) => ({ default: m.ForecastDivergence })));
export const QSignals = lazy(() => L.qsignals().then((m) => ({ default: m.QSignals })));

/**
 * The Lab's parts that a cold first screen doesn't draw: a connected wallet's record / PRO / earnings / time-stop lines, the
 * briefing + board fold, ⌘K and the paper toasts. Not in the idle prefetch: each is fetched as soon as the Lab renders it.
 */
export const LAB_PART_LOADERS = {
  standing: shareLoad(() => import("./LabStanding")),
  timeStop: shareLoad(() => import("@/components/TimeStopReminder")),
  briefing: shareLoad(() => import("./NexusBriefing")),
  board: shareLoad(() => import("./DecisionBoard")),
  earnings: shareLoad(() => import("./CreatorEarnings")),
  pro: shareLoad(() => import("@/components/NexusPro")),
  palette: shareLoad(() => import("./CommandPalette")),
  toasts: shareLoad(() => import("./PaperToasts")),
} as const;

const P = LAB_PART_LOADERS;
export const LabStanding = lazy(() => P.standing().then((m) => ({ default: m.LabStanding })));
export const TimeStopReminder = lazy(() => P.timeStop());
export const NexusBriefing = lazy(() => P.briefing().then((m) => ({ default: m.NexusBriefing })));
export const DecisionBoard = lazy(() => P.board().then((m) => ({ default: m.DecisionBoard })));
export const CreatorEarnings = lazy(() => P.earnings().then((m) => ({ default: m.CreatorEarnings })));
export const NexusPro = lazy(() => P.pro().then((m) => ({ default: m.NexusPro })));
export const CommandPalette = lazy(() => P.palette().then((m) => ({ default: m.CommandPalette })));
export const PaperToasts = lazy(() => P.toasts().then((m) => ({ default: m.PaperToasts })));

/** The order the idle prefetch fetches in: the tabs people open first, then the deep boards. */
export const PREFETCH_ORDER: readonly (keyof typeof LAB_TAB_LOADERS)[] = Object.freeze([
  "thesis", "agent", "smart", "flow", "analytics", "tradelog", "copies", "holders",
  "marketTable", "deepBoard", "intel", "news", "funding", "venues", "calendar", "positioning", "catalysts", "forecast", "qsignals",
]);

/** Is the visitor asking to save data (Android's Data Saver / Chrome Lite)? Then nothing is prefetched. */
function saveData(): boolean {
  try { return !!(navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData; } catch { return false; }
}

/**
 * Once the page has loaded, no spinner is on screen and the browser is idle (the overlays' own rule), fetch every tab
 * chunk one after another, so a slow phone never has them compete with each other or with a tab the visitor opened.
 * A failed fetch is dropped (shareLoad keeps no failure): the tab's lazy() fetches fresh when it is opened.
 * @returns cleanup (stops the schedule and any remaining fetches)
 */
export function prefetchLabTabs(): () => void {
  if (typeof window === "undefined" || saveData()) return () => {};
  let stopped = false;
  const run = async () => {
    for (const key of PREFETCH_ORDER) {
      if (stopped) return;
      try { await LAB_TAB_LOADERS[key](); } catch { /* the tab loads it fresh when opened */ }
    }
  };
  const cancel = scheduleDeferredMount(window, () => { void run(); });
  return () => { stopped = true; cancel(); };
}
