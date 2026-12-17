import { useState, useMemo, useEffect, useLayoutEffect, lazy, Suspense } from "react";
import { dismissBootLayer } from "@/lib/bootLayer.mjs";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useCollateral, usePrivateQuery, useAccount } from "@orderly.network/hooks";
import { useLabStorage } from "@/hooks/useLabStorage";
import { useLabStats } from "@/hooks/useLabStats";
import { NexusTicker } from "@/components/NexusTicker";
import { NexusBuyBar } from "@/components/NexusBuyBar";
import { NexusPro } from "@/components/NexusPro";
import type { TabId, DayGroup, ProcessedTrade } from "./types";
import { getDayKey } from "./helpers";
import { useIsMobile } from "./useIsMobile";
import { deployToAgent, runReadOnPaper, canRunOnPaper } from "@/utils/agentPrefill";
import { parsePaperLink, parseBracketLink } from "@/lib/callLink.mjs";
import { openBracket } from "@/lib/marketDrawerEvent.mjs";
import { readTitle } from "@/lib/agentShowcase.mjs";
import { LEVEL_RECLAIM_DEPLOY, LEVEL_RECLAIM_PAPER_CONFIG } from "@/lib/levelReclaim.mjs";
import { OI_DIV_4H_DEPLOY, OI_DIV_4H_PAPER_CONFIG } from "@/lib/oiDivReversal.mjs";
import { BTC_LEAD_LAG_DEPLOY, BTC_LEAD_LAG_PAPER_CONFIG } from "@/lib/btcLeadLagPaper.mjs";
import { READ_PAPER_DEPLOY_PREFIX, setupForDeploy } from "@/lib/paperClaim.mjs";
// Extracted Lab views
import { TheWire } from "./TheWire";
import { LabStatusBar } from "./LabStatusBar";
import TimeStopReminder from "@/components/TimeStopReminder";
import { TERMINAL_W, TERMINAL_COLUMNS, TERMINAL_GAP } from "@/lib/pageShell.mjs";
import { HeroTable } from "./HeroTable";
// Phase 3a (borst 2026-12-17): every non-default tab is its own chunk, prefetched once the page is idle (labTabs.lazy.ts).
import {
  AnalyticsView, TradeLogAllView, TradeLogView, ThesisView, ThesisAnalyticsView, AgentView, CopiesView, MarketIntelView,
  NewsWire, MarketTable, FlowMap, SmartMoneyView, MispricedBoard, CatalystBoard, ForecastDivergence, QSignals, DeepBoard,
  PositioningBoard, FundingVenues, EventsCalendar, HoldersRoom, prefetchLabTabs,
} from "./labTabs.lazy";
// The Proof tab IS /proof's page (borst 2026-12-11), loaded when the tab opens: the same chunk /proof serves.
const ProofPage = lazy(() => import("../proof"));
import { PaperToasts } from "./PaperToasts";
import { normTab as normLabTab, tabFromParams, modeOfTab, LAB_MODES, TOOL_TABS, toolTabs } from "@/lib/labModes.mjs";
import { MarketTape } from "./MarketTape";
import { initialBoard, boardPills, BOARD_PILL_DEFAULT } from "@/lib/intelLenses.mjs";
import { labHeaderNumbers, labStatsNote } from "@/lib/labStats.mjs";
import { Collapsible } from "./Collapsible";
import { LabWelcome, OnboardingChecklist } from "./Onboarding";
import { LabStanding } from "./LabStanding";
import { CommandPalette } from "./CommandPalette";
import { CreatorEarnings } from "./CreatorEarnings";
import { NexusBriefing } from "./NexusBriefing";
import { DecisionBoard } from "./DecisionBoard";
import { WatchlistPanel } from "./WatchlistPanel";
import { RiskDeskPanel } from "./RiskDeskPanel";
import { LabTitleBar, LabStats, LabTabs, type LabTab } from "./LabHeader";
import { LabStatsNote } from "./LabStatsNote";
import type { OrderlyPositionRow } from "@/utils/orderlyTypes";
import { C } from "@/config/theme";

// Legacy alias: the old MISPRICED/GAPS tab was folded into SMART MONEY (Phase 1 re-slice),
// so any ?tab=mispriced deep-link, shared OG link, or copilot nav resolves to smart.
// One column for the header and every tab, so nothing sits indented against its neighbours.
const LAB_MAX_W = TERMINAL_W;

const signedUsd = (v: number) => `${v >= 0 ? "+" : "-"}$${Math.abs(v).toFixed(2)}`;

// Every link's tab, folded into the Lab's three modes (app/lib/labModes.mjs): old ids keep working.
const normTab = (t: string | null | undefined): TabId | null => normLabTab(t) as TabId | null;

const TAPE_HIDDEN_KEY = "nx_lab_tape_hidden_v1";

/** While a tab's chunk is still on its way (only before the idle prefetch has fetched it). */
function TabLoading() {
  return <div role="status" style={{ fontFamily: "var(--nx-font-ui, sans-serif)", fontSize: 13, color: C.text.muted, padding: "14px 0" }}>Loading…</div>;
}

export default function TheLabPage() {
  const [searchParams] = useSearchParams();
  // the deep board open under the market table (one at a time); `/lab?lens=<id>` opens one directly
  const [deepBoard, setDeepBoard] = useState<string | null>(() => initialBoard(searchParams.get("lens")));
  // The Lab's boot snapshot (functions/lab → labBootSnapshot.mjs) is a fixed layer outside #root: it goes the moment the
  // Lab's own first render commits, before the browser paints it, so the two are never on screen together.
  useLayoutEffect(() => { dismissBootLayer(); }, []);
  // Phase 3a: fetch every other tab's chunk once the page has loaded and gone idle, so the first switch is instant.
  useEffect(() => prefetchLabTabs(), []);
  useEffect(() => { const b = initialBoard(searchParams.get("lens")); if (b) setDeepBoard(b); }, [searchParams]);
  // Runs · Shelf · Tools (borst 2026-12-06): the tab a link names, else ?mode=, else ?lens= (Market boards), else Runs.
  const [activeTab, setActiveTab] = useState<TabId>(() => tabFromParams(searchParams) as TabId);
  // Agent tab: the tier / unlock grid starts folded; ProLockNote's "See PRO" fires `nexus:open-pro` to open it.
  const [tierOpen, setTierOpen] = useState(false);
  useEffect(() => {
    const open = () => setTierOpen(true);
    window.addEventListener("nexus:open-pro", open);
    return () => window.removeEventListener("nexus:open-pro", open);
  }, []);
  // The market tape (borst 2026-11-29): dismissible; this device remembers it (a convenience, never state that matters).
  const [tapeHidden, setTapeHiddenRaw] = useState<boolean>(() => { try { return localStorage.getItem(TAPE_HIDDEN_KEY) === "1"; } catch { return false; } });
  const setTapeHidden = (v: boolean) => { setTapeHiddenRaw(v); try { if (v) localStorage.setItem(TAPE_HIDDEN_KEY, "1"); else localStorage.removeItem(TAPE_HIDDEN_KEY); } catch { /* storage blocked */ } };
  // Honor ?tab= deep-links (e.g. the AI assistant's draft_thesis → /lab?tab=thesis).
  useEffect(() => {
    const t = normTab(searchParams.get("tab"));
    if (t) { setActiveTab(t); return; }
    if (searchParams.get("mode") || searchParams.get("lens")) setActiveTab(tabFromParams(searchParams) as TabId);
  }, [searchParams]);
  // The level_reclaim paper wallet's setup (borst, 2026-11-05): a HIDDEN link, linked from nowhere in the app, that
  // hands the exact registered config (app/lib/levelReclaim.mjs) to the Agent tab as a whole strategy. PAPER only:
  // the brain refuses this mode on any other config, and lab-api refuses the graded exit off PAPER. deployToAgent
  // navigates to ?tab=agent, which drops the param, so it loads once.
  const navigate = useNavigate();
  useEffect(() => {
    if (searchParams.get("deploy") !== LEVEL_RECLAIM_DEPLOY) return;
    deployToAgent({ ...LEVEL_RECLAIM_PAPER_CONFIG, symbols: [...LEVEL_RECLAIM_PAPER_CONFIG.symbols], takeProfits: [] },
      "the level_reclaim paper setup (as registered)",
      "level_reclaim, exactly as graded: the registered rule, the graded exit (1.2× H4 ATR stop, 1.5× target, 168h), the 11 main-card coins, PAPER only. Use a FRESH wallet so its record starts at zero. Its 30-trade test is judged after fees (paper-costs), with parity CLEAN.",
      navigate, { start: true, replaceFilters: true });
  }, [searchParams, navigate]);
  // The oi_div_reversal_4h paper wallet's setup (served TRADEABLE 2026-11-13): the same kind of hidden link, the same
  // rules (app/lib/oiDivReversal.mjs). PAPER only: the brain refuses this mode on any other config.
  useEffect(() => {
    if (searchParams.get("deploy") !== OI_DIV_4H_DEPLOY) return;
    deployToAgent({ ...OI_DIV_4H_PAPER_CONFIG, symbols: [...OI_DIV_4H_PAPER_CONFIG.symbols], takeProfits: [] },
      "the oi_div_reversal_4h paper setup (as registered)",
      "oi_div_reversal_4h, exactly as graded: the registered rule, the graded exit (1.2× H4 ATR stop, 1.5× target, 168h), the 11 main-card coins, PAPER only. Use a FRESH wallet so its record starts at zero. Parity must read CLEAN.",
      navigate, { start: true, replaceFilters: true });
  }, [searchParams, navigate]);
  // btc_lead_lag's paper wallet setup (served TRADEABLE 2026-11-26, borst 2026-11-27): the same kind of hidden link, the
  // house run's config exactly (app/lib/btcLeadLagPaper.mjs). PAPER only: the brain refuses REGISTERED_READ off paper.
  useEffect(() => {
    if (searchParams.get("deploy") !== BTC_LEAD_LAG_DEPLOY) return;
    deployToAgent({ ...BTC_LEAD_LAG_PAPER_CONFIG, symbols: [...BTC_LEAD_LAG_PAPER_CONFIG.symbols], takeProfits: [] },
      "the btc_lead_lag paper setup (as registered)",
      "btc_lead_lag, exactly as graded: the registered rule, the graded exit (1.2× H4 ATR stop, 1.5× target, 168h), the 11 main-card coins, PAPER only. Use a FRESH wallet so its record starts at zero. Parity must read CLEAN.",
      navigate, { start: true, replaceFilters: true });
  }, [searchParams, navigate]);
  // Every other read's own paper wallet (borst 2026-12-04, one tap from a read to a running paper agent): the same kind
  // of hidden link, `deploy=read-paper-<read>`, for each read in PAPER_SETUPS (paperClaim.mjs: the house config
  // exactly). Like the three above it loads the exact config AND starts it on paper (one signature); then the owner
  // registers the wallet on /ops.
  useEffect(() => {
    const slug = searchParams.get("deploy");
    if (!slug || !slug.startsWith(READ_PAPER_DEPLOY_PREFIX)) return;
    const s = setupForDeploy(slug);
    if (!s) return;
    deployToAgent({ ...s.config, symbols: [...s.config.symbols], takeProfits: [] },
      `the ${s.axis} paper setup (as registered)`,
      `${s.axis}, exactly as graded: the registered rule, the graded exit (1.2× H4 ATR stop, 1.5× target, 168h), the 11 main-card coins, PAPER only. Use a FRESH wallet so its record starts at zero. Register it on /ops once it runs. Parity must read CLEAN.`,
      navigate, { start: true, replaceFilters: true });
  }, [searchParams, navigate]);
  // Programmatic tab switches (deployToAgent / deployDirectiveFromThesis) fire this
  // event so they work even when the URL's ?tab= is stale (tab clicks use local
  // state, not the URL) — a plain navigate would no-op in that case.
  useEffect(() => {
    const onTab = (e: Event) => {
      const t = normTab((e as CustomEvent).detail?.tab);
      if (t) setActiveTab(t);
    };
    window.addEventListener("nexus:lab-tab", onTab);
    return () => window.removeEventListener("nexus:lab-tab", onTab);
  }, []);
  // Onboarding: mark the agent step done once the user has opened the flagship at least
  // once (persisted so it stays checked across sessions). Live state so the checkmark
  // ticks the moment they land on the tab, not on next mount.
  const [agentVisited, setAgentVisited] = useState(
    () => typeof window !== "undefined" && window.localStorage.getItem("nexus_agent_visited") === "1"
  );
  useEffect(() => {
    if (activeTab === "agent" && !agentVisited) {
      setAgentVisited(true);
      try { window.localStorage.setItem("nexus_agent_visited", "1"); } catch { /* ignore */ }
    }
  }, [activeTab, agentVisited]);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [showAllTabs, setShowAllTabs] = useState(false); // More expands the condensed nav → full set
  const today = new Date();

  // ── Persistence (KV + localStorage) ─────────────────────
  const { state: rootAccountState } = useAccount();
  const rootWalletAddress = (rootAccountState as { address?: string })?.address ?? null;
  const { theses, notes, saveNote, syncing, synced, authState, signToSync } = useLabStorage(rootWalletAddress);
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [viewYear, setViewYear] = useState(today.getFullYear());

  const { data: positionHistory } = usePrivateQuery("/v1/position_history?limit=500");
  const { availableBalance } = useCollateral();

  const processedTrades = useMemo<ProcessedTrade[]>(() => {
    if (!positionHistory || !Array.isArray(positionHistory)) return [];
    return (positionHistory as Record<string, unknown>[])
      .filter((o) => o.position_status === "closed")
      .map((o) => ({
        symbol: String(o.symbol ?? ""),
        direction: (String(o.side ?? "").toUpperCase() === "LONG" ? "LONG" : "SHORT") as "LONG" | "SHORT",
        side: String(o.side ?? ""),
        pnl: parseFloat(String(o.realized_pnl ?? 0)),
        // ⚠️ Orderly SIGNS the price fields by direction — avg_open_price and
        // avg_close_price come back NEGATIVE on shorts (verified on prod: 91 of 136
        // rows negative, exactly the 91 short trades). A price is never negative;
        // direction already lives in `side`/`direction`. Without abs(), volume summed
        // to −$20,087 and rendered "—" instead of $42,464, and every short showed a
        // negative entry/exit price.
        qty: Math.abs(parseFloat(String(o.closed_position_qty ?? 0))),
        price: Math.abs(parseFloat(String(o.avg_close_price ?? 0))),
        entryPrice: Math.abs(parseFloat(String(o.avg_open_price ?? 0))),
        timestamp: Number(o.close_timestamp ?? Date.now()),
        openTimestamp: Number(o.open_timestamp ?? 0),
        leverage: parseFloat(String(o.leverage ?? 0)),
      }));
  }, [positionHistory]);

  const dayGroups = useMemo<Record<string, DayGroup>>(() => {
    const groups: Record<string, DayGroup> = {};
    processedTrades.forEach((trade) => {
      const key = getDayKey(trade.timestamp);
      if (!groups[key]) groups[key] = { pnl: 0, trades: 0, wins: 0, tradeList: [] };
      groups[key].pnl += trade.pnl; groups[key].trades += 1;
      if (trade.pnl > 0) groups[key].wins += 1;
      groups[key].tradeList.push(trade);
    });
    return groups;
  }, [processedTrades]);

  // The header's closed-trade numbers are computed by the worker (POST /lab/:address/stats, app/lib/labStats.mjs) and
  // only shown here. The browser works out none of them: no worker answer (no signature yet, no trading key, an error)
  // is a dash, never a number made from `processedTrades`. `processedTrades.length` only tells the hook the trade list
  // changed, so it asks again.
  const { state: statsState, stats: labStatsValues, sign: signStats } = useLabStats(rootWalletAddress, processedTrades.length);
  const headerNums = labHeaderNumbers(labStatsValues);
  const statsNote = labStatsNote(statsState);
  // AnalyticsView and NexusBriefing take headerNums.winRate and headerNums.lockedIn (as totalPnl) as props, so they carry the
  // header's null rule: null (a dash) with no worker answer, null when finished is 0. Never 0 as a stand-in for "no answer".

  const handleDayClick = (key: string, day: number) => { setSelectedDayKey(key); setSelectedDay(day); setActiveTab("tradelog"); };
  const prevMonth = () => { if (viewMonth === 0) { setViewMonth(11); setViewYear((y) => y - 1); } else setViewMonth((m) => m - 1); };
  const nextMonth = () => { if (viewMonth === 11) { setViewMonth(0); setViewYear((y) => y + 1); } else setViewMonth((m) => m + 1); };
  const goToday = () => { const now = new Date(); setViewMonth(now.getMonth()); setViewYear(now.getFullYear()); };

  const isMobile = useIsMobile();
  const wide = !useIsMobile(1280); // the side-by-side terminal (Wire · table · one coin)

  // ── Open positions (for briefing header) ─────────────────
  const { data: posData } = usePrivateQuery("/v1/positions", { revalidateOnFocus: false });
  // Orderly's /v1/positions returns a row for every symbol the account has state on —
  // including CLOSED ones (position_qty 0) that linger until settled. Counting raw rows
  // showed "OPEN 2" while actually flat, so keep only rows with real size.
  const posRows = (posData as { rows?: OrderlyPositionRow[] } | null | undefined)?.rows ?? [];
  const openPositions = posRows.filter((p) => Math.abs(Number(p?.position_qty ?? 0)) > 1e-9);
  const openCount = openPositions.length;
  const unrealizedPnl = openPositions.reduce((s: number, p) => s + (p.unsettled_pnl ?? 0), 0);
  // Positions in the shape The Briefing reads (direction from signed qty).
  const briefingPositions = openPositions
    .map((p) => ({ symbol: String(p.symbol ?? ""), direction: (Number(p.position_qty ?? 0) >= 0 ? "LONG" : "SHORT") as "LONG" | "SHORT" }))
    .filter((p) => p.symbol);

  // THREE MODES (borst 2026-12-06, the Lab synthesis pass): Runs (the Hero Table + the live Wire) · Shelf (every
  // strategy, Clone to Paper) · Tools (one switcher: Smart Money · Thesis Engine · Auto trader (Quick Trade retired 2026-12-11), the rest
  // under More). Rules + the old-link map: app/lib/labModes.mjs. The tab ids stay, so every deep link still lands.
  const mode = modeOfTab(activeTab);
  const [lastTool, setLastTool] = useState<TabId>(() => (mode === "tools" ? activeTab : "boards")); // Tools opens on Market boards
  useEffect(() => { if (mode === "tools") setLastTool(activeTab); }, [mode, activeTab]);
  const modeTabs: LabTab[] = LAB_MODES.map((m) => ({ id: m.tab as TabId, label: m.label, short: m.label }));
  const modeActive: TabId = mode === "runs" ? "intel" : mode === "flow" ? "flow" : mode === "proof" ? "proof" : "boards";
  const selectMode = (t: TabId) => setActiveTab(t === "boards" ? (mode === "tools" ? activeTab : lastTool) : t);
  const toolsShown = toolTabs(activeTab, showAllTabs) as LabTab[];
  const toolInMore = TOOL_TABS.some((t) => t.more && t.id === activeTab); // a More tool open = the full row, no toggle

  const calendarProps = { dayGroups, onDayClick: handleDayClick, viewMonth, viewYear, onPrevMonth: prevMonth, onNextMonth: nextMonth, onToday: goToday };

  const connected = !!rootWalletAddress;
  // "Run this on paper" from anywhere = ONE link, /lab?tab=agent&paper=<read> (callLink.mjs paperHref, borst 2026-12-05).
  // Connected: the read's exact paper config loads and starts (runReadOnPaper; its navigate drops the param, so once).
  // Not connected: the param stays, the note below says so, and connecting a wallet lands right on that read.
  const paperAxis = parsePaperLink(searchParams);
  useEffect(() => {
    if (!paperAxis || !connected || !canRunOnPaper(paperAxis)) return;
    runReadOnPaper(paperAxis, readTitle(paperAxis), navigate);
  }, [paperAxis, connected, navigate]);
  // The Bracket Ticket as ONE link, /lab?bracket=<market>&side=…[&pick=1]&src=…[&read=…] (callLink.mjs bracketHref, borst
  // 2026-12-11, PR B): opens the coin panel with the ticket open, once per link (reload and back open it again). A side
  // rides only when the trader tapped it; the ticket re-reads everything else itself.
  const bracketKey = searchParams.get("bracket") ? searchParams.toString() : "";
  useEffect(() => {
    if (!bracketKey) return;
    const b = parseBracketLink(bracketKey);
    if (b) openBracket(b.market, b.read, window, b.side);
  }, [bracketKey]);
  // ── Guest Lab ───────────────────────────────────────────────────────────────
  // Once a visitor is past the funnel — ?guest=1 (documented read-only preview), a
  // prior visit's ntl_onboarded, or a Skip that set it — the Market Intel first paint
  // is THE BOARD, not the six-tile marketing splash. Read at render (uncached) so a
  // Skip that flips ntl_onboarded reveals the board on the very next paint; the URL
  // param still counts when storage is blocked. Guest is READ-ONLY — COPY / PUBLISH /
  // ARM LIVE stay wallet-gated in their own surfaces (untouched here).
  const guestPreview = (() => {
    try {
      if (searchParams.get("guest") === "1") return true;
      return localStorage.getItem("ntl_onboarded") === "true";
    } catch { return false; }
  })();

  // Lab-only: hide the scaffold's native scrollbar while this page is open (see index.css).
  useEffect(() => {
    document.documentElement.classList.add("nx-lab-route");
    return () => document.documentElement.classList.remove("nx-lab-route");
  }, []);

  // Account numbers, connected only: a guest would see six dashes over the board.
  const statsRow = connected ? (
    <LabStats isMobile={isMobile} stats={[
      { label: "OPEN TRADES", num: openCount, fmt: (v) => String(Math.round(v)) },
      { label: "FINISHED TRADES", num: headerNums.finished, fmt: (v) => String(Math.round(v)) },
      { label: "WIN RATE", num: headerNums.winRate, fmt: (v) => `${v.toFixed(1)}%` },
      { label: "LOCKED IN", num: headerNums.lockedIn, fmt: signedUsd, money: true },
      { label: "STILL RUNNING", num: openCount > 0 ? unrealizedPnl : null, fmt: signedUsd, money: true },
      { label: "CASH AVAILABLE", num: availableBalance != null ? (availableBalance as number) : null, fmt: (v) => `$${v.toFixed(2)}` },
    ]} aside={<LabStatsNote note={statsNote} onSign={signStats} isMobile={isMobile} inline />} />
  ) : null;
  const modeRow = (
    <LabTabs isMobile={isMobile} tabs={modeTabs} activeTab={modeActive} onSelect={selectMode} inline={!isMobile}
      canCondense={false} condensed={false} onToggleMore={() => {}} ariaLabel="Lab modes" />
  );

  return (
    <div className="nx-sheen" style={{ background: C.canvas, padding: 0 }}>
      {/* ── LIVE MARKET TAPE ── directly under the site nav, like Feed and the landing page (2026-12-06); a thin,
          dismissible strip (borst 2026-11-29): this device remembers a ✕ and the footer offers it back. */}
      {!tapeHidden && <NexusTicker thin onDismiss={() => setTapeHidden(true)} />}
      <header style={{ background: "rgba(255,255,255,0.02)", borderBottom: `1px solid ${C.border}` }}>
        <div style={{ maxWidth: LAB_MAX_W, margin: "0 auto" }}>
        {/* Desktop (borst 2026-12-11, PR C, the desktop fit pass): the mode tabs ride the title's row and the account numbers
            sit in their own strip under the header, so the header is one row. A phone keeps title → numbers → tabs. */}
        <LabTitleBar isMobile={isMobile} sync={{ connected, authOk: authState === "ok", syncing, synced, onSign: () => { void signToSync(); } }}
          tabs={isMobile ? undefined : modeRow} />
        {isMobile && statsRow}
        {isMobile && modeRow}
        {mode === "tools" && (
          <LabTabs isMobile={isMobile} tabs={toolsShown} activeTab={activeTab} onSelect={setActiveTab} secondary
            canCondense={!toolInMore} condensed={!showAllTabs} onToggleMore={setShowAllTabs} ariaLabel="Lab tools" />
        )}
        </div>
      </header>
      {!isMobile && statsRow && (
        <div style={{ borderBottom: `1px solid ${C.border}` }}><div style={{ maxWidth: LAB_MAX_W, margin: "0 auto" }}>{statsRow}</div></div>
      )}
      {/* The market regime and the strategies' summary, ONE bar (2026-12-06, LabStatusBar): a label, not a signal. */}
      <LabStatusBar onProof={activeTab === "proof"} onOpenProof={() => setActiveTab("proof")} />
      {/* A bracket past (or within 24h of) its 168h time stop, with its open position read and matched (PR 4). */}
      <TimeStopReminder />
      {/* Extra bottom padding on phones so the last board rows (and their → ) can scroll clear
          of the fixed bottom-right NEXUS FAB, instead of resting under it. */}
      <div style={{ padding: isMobile ? "14px 14px 88px" : "14px 20px 24px", maxWidth: LAB_MAX_W, margin: "0 auto" }}>
        {/* Information hierarchy: the graded record (the moat claim) + onboarding
            lead, then the active tab — the task the user came for. The ambient promo/
            status chrome (market, network-verify, PRO badge) used to stack ~415px
            ABOVE the content (≈43% of the fold); it now lives in a context strip
            below. Renders nothing when disconnected. */}
        <LabStanding address={rootWalletAddress} />
        {connected && (
          <OnboardingChecklist
            hasThesis={theses.length > 0}
            hasTrade={processedTrades.length > 0}
            hasAgent={agentVisited}
            onGoThesis={() => setActiveTab("thesis")}
            onGoAgent={() => setActiveTab("agent")}
            onGoAnalytics={() => setActiveTab("analytics")}
          />
        )}
        {/* Regime strip on the DECISION tabs only — the tape informs the trade you're
            about to size/automate. Outside the keyed div so it stays mounted (no
            re-fetch) when switching between thesis and agent. */}
        {connected && (activeTab === "thesis" || activeTab === "agent") && <MarketTape compact />}
        {/* key={activeTab} re-mounts the content on tab switch → the .nx-fade-in
            entrance replays, giving a considered transition instead of a hard swap. */}
        <div key={activeTab} className="nx-fade-in">
        <Suspense fallback={<TabLoading />}>
        {activeTab === "analytics" && (
          <AnalyticsView orders={processedTrades} totalPnl={headerNums.lockedIn} winRate={headerNums.winRate} collateral={availableBalance ?? 0} theses={theses} wallet={rootWalletAddress} />
        )}
        {activeTab === "tradelog" && (
          selectedDayKey && selectedDay !== null && dayGroups[selectedDayKey]
            ? <TradeLogView
                dayKey={selectedDayKey}
                data={dayGroups[selectedDayKey]}
                onBack={() => { setSelectedDayKey(null); setSelectedDay(null); }}
                initialNote={notes[selectedDayKey]}
                onSaveNote={saveNote}
              />
            : <TradeLogAllView
                dayGroups={dayGroups}
                onDaySelect={(key, day) => { setSelectedDayKey(key); setSelectedDay(day); }}
                notes={notes}
                calendarProps={calendarProps}
              />
        )}
        {activeTab === "thesis" && (
          <>
            <ThesisView realizedTrades={connected ? processedTrades : undefined} wallet={rootWalletAddress} />
            {/* Lead with the call form + THE READ; the thesis analytics collapse below. */}
            <Collapsible title="Thesis analytics" subtitle="how your calls have performed" storageKey="nx_thesis_analytics_open">
              <ThesisAnalyticsView />
            </Collapsible>
          </>
        )}
        {activeTab === "copies" && <CopiesView />}
        {activeTab === "intel" && (() => {
          // The Briefing reads the MARKET for everyone (wallet-free) and adds a personal
          // lens when connected — so the Lab feels intelligent on the first visit.
          // flat: the one "Briefing & all coins" toggle below owns the fold, so the Briefing renders its body with NO
          // inner accordion (it keeps its own Collapsible everywhere else it is mounted).
          const briefing = (
            <NexusBriefing
              flat
              trades={connected ? processedTrades : []}
              winRate={headerNums.winRate}
              totalPnl={headerNums.lockedIn}
              openPositions={connected ? briefingPositions : []}
              wallet={rootWalletAddress}
              onSelectTab={setActiveTab}
            />
          );
          // Connected → the Briefing IS your terminal read, so it leads, then the
          // instruments. Disconnected → lead with the welcome (the value prop / the
          // prize), Briefing below as proof the Lab is already intelligent — so a
          // first-timer isn't met with a wall of market rows before the pitch.
          // The Board (every market, one verifiable read) sits between the narrative
          // Briefing and the deep Market Intel — scan the whole book at a glance. Shown
          // to everyone; it's market-level, no wallet needed.
          // No inner fold here any more (2026-12-07): the board mounts directly under the briefing, both opened by the
          // one toggle below.
          const board = (
            <div style={{ marginTop: 18 }}>
              <DecisionBoard hideHeader onSelectTab={setActiveTab} trades={connected ? processedTrades : undefined} wallet={rootWalletAddress} theses={connected ? theses : undefined} positions={connected ? briefingPositions : undefined} />
            </div>
          );
          // No Calls panel here (borst 2026-11-21): the graded calls live on /proof and the Wire; Lab home ends on
          // Watching → the briefing → the board.
          // THE DEEP BOARDS live under Tools · Market boards (borst 2026-12-06); a board link from the Wire opens one there.
          const openBoard = (id: string) => { setDeepBoard(id); setActiveTab("boards"); };
          // The splash only greets a brand-new DISCONNECTED visitor who hasn't cleared
          // onboarding yet (in practice the full-screen modal covers this — it's a
          // defensive fallback). Everyone else — connected, or a guest/onboarded preview
          // — lands straight on the Briefing → Board → lenses read. No wallet needed to
          // scan the whole book; only COPY / PUBLISH / ARM LIVE ask for a connect.
          const showSplash = !connected && !guestPreview;
          // WATCHING (2026-11-14): the coins this device watches, what changed since the last look. Above the briefing.
          // borst 2026-11-20: Wire → table → positions. The Wire (what changed), every market as one table, then YOUR OPEN RISK.
          // RUNS (borst 2026-12-06): the live Wire (chronological changes only; it has no open-runs card since 2026-12-10) and
          // the Hero Table, the ONE home for open paper runs. No coin dock: a row opens the Inspector drawer. Wide screens:
          // side by side, the Wire on a sticky left rail. Narrower (borst 2026-12-10): stacked, the Hero Table first, then
          // the Wire, never folded. The Flow Map has its own tab (borst 2026-12-11, Runs · Flow · Shelf · Tools).
          const runs = wide ? (
            <div style={{ display: "grid", gridTemplateColumns: TERMINAL_COLUMNS, gap: TERMINAL_GAP, alignItems: "start", marginBottom: 8 }}>
              <div style={{ position: "sticky", top: 72, maxHeight: "calc(100vh - 88px)", overflowY: "auto", paddingRight: 4 }}><TheWire onOpenBoard={openBoard} /></div>
              <div style={{ minWidth: 0 }}><HeroTable /></div>
            </div>
          ) : <><HeroTable /><div style={{ marginTop: 14 }}><TheWire onOpenBoard={openBoard} /></div></>;
          // borst 2026-12-04 / 2026-12-07: the briefing and the board sit under ONE fold at the bottom (kept, never deleted).
          // ONE tap opens BOTH, the briefing on top and every coin at a glance below, with no accordion inside.
          return <>{showSplash && <LabWelcome />}{runs}<RiskDeskPanel /><WatchlistPanel />
            <Collapsible title="Briefing & all coins" subtitle="what matters now, and every coin at a glance" shortTitle="Briefing & all coins" shortSub="what matters now" storageKey="nx_lab_more_open">{briefing}{board}</Collapsible></>;
        })()}
        {/* FLOW (borst 2026-12-11): the Flow Map on its own tab, one tap from anywhere: 4h price vs 4h open interest. */}
        {activeTab === "flow" && <FlowMap />}
        {/* PROOF (borst 2026-12-11): /proof's own page, inside the Lab. It replaced the Shelf tab: the same reads in the same
            order, a win-rate / stage sort, a direction filter and `Paper →` on each. The Lab's status bar already prints the
            stage counts, so the embedded page leaves its headline + summary line out. */}
        {activeTab === "proof" && (
          <Suspense fallback={<div style={{ fontFamily: "var(--nx-font-ui, sans-serif)", fontSize: 13, color: "#71717a", padding: "14px 0" }}>Reading the scoreboard…</div>}>
            <ProofPage embedded />
          </Suspense>
        )}
        {activeTab === "boards" && (() => {
          // TOOLS · MARKET BOARDS (borst 2026-12-06): every deep board one tap away, and the raw market table (every
          // column, sorted by its headers). The Runs screen carries the read; these carry the raw inputs.
          const pick = deepBoard || BOARD_PILL_DEFAULT;
          const renderBoard = (id: string) => {
            if (id === "news") return <NewsWire />;
            if (id === "funding") return <MispricedBoard />;
            if (id === "venues") return <FundingVenues />;
            if (id === "calendar") return <EventsCalendar />;
            if (id === "positioning") return <PositioningBoard trades={connected ? processedTrades : undefined} />;
            if (id === "catalysts") return <CatalystBoard />;
            if (id === "forecast") return <ForecastDivergence />;
            if (id === "qsignals") return <QSignals address={rootWalletAddress} />;
            return <MarketIntelView />;
          };
          return (
            <>
              <div role="group" aria-label="Market boards" style={{ display: "flex", gap: 6, flexWrap: isMobile ? "nowrap" : "wrap", overflowX: isMobile ? "auto" : "visible", paddingBottom: isMobile ? 4 : 8, marginBottom: isMobile ? 6 : 10 }}>
                {boardPills().map((b: { id: string; label: string }) => {
                  const on = pick === b.id;
                  return (
                    <button key={b.id} type="button" aria-pressed={on} onClick={() => setDeepBoard(b.id)}
                      style={{ flexShrink: 0, minHeight: isMobile ? 30 : 36, fontFamily: "var(--nx-font-ui)", fontSize: isMobile ? 12 : 13, fontWeight: on ? 600 : 500, cursor: "pointer", padding: isMobile ? "3px 10px" : "6px 12px", borderRadius: 999, background: on ? C.accent : "transparent", color: on ? C.canvas : C.text.fog, border: `1px solid ${on ? C.accent : C.borderStrong}` }}>{b.label}</button>
                  );
                })}
              </div>
              {pick === "table" ? <MarketTable /> : <DeepBoard id={pick} onClose={() => setDeepBoard(null)} render={renderBoard} />}
            </>
          );
        })()}
        {activeTab === "smart" && (
          // Smart Money is now the DEEP WALLET DRILL-DOWN the Intel funnel's Positioning lens
          // links into — every tracked wallet, consensus, you-vs-smart, watchlist. The
          // crowd-vs-smart SYNTHESIS + the funding board moved into the Intel spine (the
          // Positioning + Funding lenses), so this tab no longer competes with The Board as a
          // second synthesis surface — it's the destination for the wallet-level detail.
          <SmartMoneyView myPositions={openPositions} />
        )}
        {activeTab === "agent" && paperAxis && (!connected || !canRunOnPaper(paperAxis)) && (
          <div role="status" style={{ marginBottom: 12, padding: "10px 12px", border: `1px solid ${C.border}`, borderRadius: 8, fontFamily: "var(--nx-font-ui)", fontSize: 13, lineHeight: 1.5, color: C.text.fog }}>
            {canRunOnPaper(paperAxis)
              ? `Connect a wallet to run ${readTitle(paperAxis)} on paper. This link keeps your pick: once connected it loads that read and starts it on paper (one signature, no orders).`
              : `${readTitle(paperAxis)} has no paper agent, so there is nothing to run on paper.`}
          </div>
        )}
        {activeTab === "agent" && <AgentView />}
        {activeTab === "holders" && <HoldersRoom walletAddress={rootWalletAddress} />}
        </Suspense>
        </div>
        {/* Slim footer — the live $NEXUS price now lives in the top ticker, so the
            bulky 4-stat market card + the lone "verify on Orderly" band were just
            redundant clutter. Keep only the actionable bits: a thin BUY $NEXUS row
            and (connected) the PRO status/upsell. Hairline rule separates it from
            the working surface above. */}
        {/* Mobile: the page now sizes to content (no minHeight:100dvh canyon), so the footer sits on
            the last lens. Just a small bottom pad keeps BUY $NEXUS ~24px clear of the floating ◆ — no
            140px black lake. Desktop spacing is unchanged. */}
        <div style={{ marginTop: isMobile ? 14 : 24, paddingTop: 16, paddingBottom: isMobile ? 88 : 0, borderTop: `1px solid ${C.border}`, display: "flex", flexDirection: "column", gap: 12 }}>
          <NexusBuyBar />
          {tapeHidden && (
            <button type="button" className="nx-text-action" onClick={() => setTapeHidden(false)}
              style={{ alignSelf: "flex-start", fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: C.text.fog, background: "none", border: "none", padding: 0, cursor: "pointer" }}>
              Show the market tape
            </button>
          )}
          {connected && <CreatorEarnings address={rootWalletAddress} />}
          {/* #nexus-pro: a PRO-locked click's "See PRO" scrolls here (ProLockNote.tsx). */}
          {/* Agent tab: the tier / unlock grid folds into one line ("Tier & unlocks"); a PRO lock's "See PRO" opens it (`nexus:open-pro`). */}
          {connected && (
            <div id="nexus-pro" style={{ scrollMarginTop: 80 }}>
              {activeTab === "agent"
                ? <Collapsible title="Tier & unlocks" subtitle="what PRO unlocks · hold $NEXUS or subscribe" shortSub="what PRO unlocks" open={tierOpen} onToggle={() => setTierOpen((v) => !v)}>
                    <NexusPro walletAddress={rootWalletAddress} />
                  </Collapsible>
                : <NexusPro walletAddress={rootWalletAddress} />}
            </div>
          )}
        </div>
      </div>
      <CommandPalette onSelectTab={setActiveTab} />
      <PaperToasts />
    </div>
  );
}
