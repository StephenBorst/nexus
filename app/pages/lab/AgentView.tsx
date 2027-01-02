// The Trading Agent tab: config / status / history / leaderboard, the agent
// track-record panels, and the Orderly delegated-key readers.
// Extracted from index.tsx (god-file split).
import { Bolt } from "@/components/Bolt";
import { callPx } from "@/lib/callPx.mjs";
import { pollWhileVisible } from "@/lib/visiblePoll.mjs";
import { ArrowDown as LxArrowDown, ArrowRight as LxArrowRight, ArrowUp as LxArrowUp, ArrowUpRight as LxArrowUpRight, X as LxX } from "lucide-react";
import { useState, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import { useIsMobile } from "./useIsMobile";
import type { AgentConfig, AgentState, AgentTrade, AgentLeaderboardEntry, AgentPendingThesis } from "./types";
import { DEFAULT_CONFIG, PLAIN_CONFIG } from "./types";
import { onDefaultStrategy, stepOff } from "@/lib/defaultAgent.mjs";
import { agentCardStyle, agentLabelStyle, agentHelperStyle, agentInputStyle, btnPrimary, btnGhost, navBtnStyle } from "./styles";
import { useSubscription } from "@/hooks/useSubscription";
import { isProStrategy } from "@/config/subscription";
import { STRATEGY_PRESETS } from "@/config/strategyPresets";
import { fmtUsdLoss } from "@/lib/fmtUsd.mjs";
import { paperSummary } from "@/lib/paperStats.mjs";
import { STYLE_PRESETS, deriveStyle, type TradingStyle } from "@/config/agentStyles";
import { AGENT_PREFILL_KEY, AGENT_PREFILL_EVENT, DIRECTIVE_PREFILL_KEY, EXPERIMENTAL_FILTERS_OFF, type AgentPrefill, type DirectiveDraft } from "@/utils/agentPrefill";
import { PnlChart, CountUp, TableSkeleton, Coachmark } from "./components";
import { AgentShowcase } from "./AgentShowcase";
import { X as LxDismiss } from "lucide-react";
import { Collapsible } from "./Collapsible";
import { AgentAccordion } from "./AgentAccordion";
import { AgentBreakers } from "./AgentBreakers";
import { AgentExitMap } from "./AgentExitMap";
import { TradeTaps } from "./TradeTaps";
import { AgentSkipLog } from "./AgentSkipLog";
import KillConfirm from "./KillConfirm";
import { DryRunMode } from "./DryRunMode";
import { DRY_RUN_NOTE, isDryRun, isDryRunMode, modeLabel, placesNoOrders } from "@/lib/dryRun.mjs";
import { guardrailSummary } from "@/lib/agentGuardrails.mjs";
import { formatAgentBlueprint, detectAgentPreset, applyAgentPreset, presetModeNote, AGENT_PRESETS, AGENT_PRESET_ORDER } from "@/lib/agentBlueprint.mjs";
import { shortName, signalModeLabel, formatTradeStrategy } from "@/lib/strategyNames.mjs";
import { SharePoster, type PosterData } from "./SharePoster";


// ── Extracted modules (god-file split) ──────────────────────────────────────
// Constants/local types, leaf components, and the Orderly key + ownership-proof
// readers now live beside this file. Behavior is unchanged — the move was purely
// mechanical, which matters because this is the agent MONEY PATH.
import { AGENT_API, AVAILABLE_SYMBOLS, type ActiveDirective, type AgentStanding, type SavedStrategy, type CommunityStrategy } from "./agentTypes";
import type { BacktestResult, SweepResult, ValidationResult } from "./backtestTypes";
import { errText } from "./helpers";
import { NumberField, AgentTrackRecord, AgentToggleCard, PaperBlotter, PaperCostLine, PaperRecordCard, LiveSlippageLine } from "./AgentPanels";
import { gradedExitRefusal } from "@/lib/gradedExit.mjs";
import { isFork, keepFork } from "@/lib/forkExit.mjs";
import { riskSizingRefusal, RISK_PER_TRADE_MAX_USD } from "@/lib/riskSizing.mjs";
import { deactivateWarning, deactivatedMessage } from "@/lib/agentStop.mjs";
import { AgentBacktestCard } from "./AgentBacktestCard";
import { AgentStrategyLibrary } from "./AgentStrategyLibrary";
import { TelegramLinkPanel } from "./TelegramLink";
import { getWalletAddress, agentAuthed, formatAgentTime } from "./agentKeys";
import { activationIsLive, configIsLive, keyMissing, KEY_NEEDED_LINE } from "@/lib/agentSession.mjs";
import { useLabWallet } from "@/hooks/useLabAuth";
import { bareTicker } from "@/utils/utils";
import { quietLine, quietAgeText } from "@/lib/quietLine.mjs";
import { agentStory, dayWindowCaption } from "@/lib/agentStory.mjs";
import { troubleSeverity } from "@/lib/liveCheckView.mjs";
import { useExecutionGap } from "@/hooks/useExecutionGap";
import { ReadBlock } from "@/components/ReadBlock";
import { axisForConfig } from "@/lib/paperParity.mjs";
import { pressKey } from "@/utils/a11y";
import { L as C, LAB_SIGNAL as SIGNAL, CHIP_SCROLL_GAP, sideColor } from "@/config/theme";
import { SideWords } from "@/components/SideWords";
import { ProLockNote } from "./ProLockNote";

const SHEEN: React.CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };
const MERC_CARD: React.CSSProperties = { ...agentCardStyle, background: undefined, border: undefined, borderRadius: undefined, boxShadow: undefined };
// The go-live box + its trading-key step load on demand (auth v2 PR 4b-3), never on /lab's first load.
const LiveArmingConfirm = lazy(() => import("./LiveArmingConfirm"));
const ForkCard = lazy(() => import("@/components/ForkCard"));
import { needsLiveConfirm, firstOrderLine, paperAndDryOnly } from "@/lib/liveArming.mjs";
import { BOX_CLOSED_LINE, createWalletScope, goLiveBody, goLiveSnapshot, snapshotRefusal, walletKey } from "@/lib/agentWalletScope.mjs";
import { agentRequest } from "@/lib/agentRequest.mjs";
import { coinLabel } from "@/lib/ticker.mjs";
import { apiErrorText } from "@/lib/apiError.mjs";

// A finished sentence with one signed figure in it: the figure wears the money colour, the words stay in ink.
const ToneFigure = ({ text, color }: { text: string; color: string }) => (
  <>{text.split(/([+\-−]\$?[\d,]+(?:\.\d+)?%?)/).map((p, i) => (i % 2 ? <span key={i} style={{ color, fontFamily: "var(--nx-font-mono)" }}>{p}</span> : p))}</>
);
// The status card's money line (2026-12-04): green / red only when money moved, ink at zero; the sign always printed.
const pnlTone = (v: number) => (v > 0 ? C.pos : v < 0 ? C.neg : C.text.bright);
const signedUsd = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}$${Math.abs(v).toFixed(2)}`;
// "09:14" today, "Dec 2, 09:14" on another day: the viewer's own clock.
const clockText = (ms: number) => {
  const d = new Date(ms), hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? hm : `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${hm}`;
};

/** What the go-live box shows and sends: a frozen copy of the settings, tied to one wallet (agentWalletScope.mjs). */
type GoLiveSnapshot = Readonly<{ wallet: string; cfg: AgentConfig; kind: "activate" | "save"; keyOnly: boolean }>;

// One panel per wallet: a switch or a disconnect remounts it, so no setting, check, box or running read of the last
// wallet is left. The Lab re-renders this on every Orderly account change, after the stored address has moved.
const pillBtn: React.CSSProperties = { minHeight: 44, padding: "0 18px", borderRadius: 9999, fontFamily: "var(--nx-font-ui)", fontSize: 13, fontWeight: 600, color: C.text.bright, cursor: "pointer" };

export function AgentView() {
  return <AgentPanel key={walletKey(getWalletAddress())} />;
}

function AgentPanel() {
  const isMobile = useIsMobile();
  const [config, setConfigRaw] = useState<AgentConfig>(DEFAULT_CONFIG);
  // Every edit goes through keepFork: picking another strategy or another exit ends a fork (app/lib/forkExit.mjs).
  const setConfig = useCallback((next: React.SetStateAction<AgentConfig>) => setConfigRaw((prev) => keepFork(typeof next === "function" ? next(prev) : next) as AgentConfig), []);
  const [featuresOpen, setFeaturesOpen] = useState(false); // disconnected view: the 4-stage blueprint folds under live proof
  // Desktop only: the connect hero can be put away, and stays away on reload. Connect stays in the top nav.
  const [heroGone, setHeroGone] = useState(() => { try { return window.localStorage.getItem("nexus_agent_hero_dismissed") === "1"; } catch { return false; } });
  const dismissHero = () => { setHeroGone(true); try { window.localStorage.setItem("nexus_agent_hero_dismissed", "1"); } catch { /* storage off: gone for this visit */ } };
  // Desktop only: the connected header intro can be put away too (#1140 only did the disconnected hero). Tabs stay.
  const [headGone, setHeadGone] = useState(() => { try { return window.localStorage.getItem("nexus_agent_header_dismissed") === "1"; } catch { return false; } });
  const dismissHead = () => { setHeadGone(true); try { window.localStorage.setItem("nexus_agent_header_dismissed", "1"); } catch { /* storage off: gone for this visit */ } };
  const [openStages, setOpenStages] = useState<Record<string, boolean>>({});
  // The config editor is a working copy: load the server config ONCE, then it's the
  // user's to edit. Without this, the 10s status poll re-set config on every tick and
  // silently reverted unsaved edits (worse on mobile, where editing is slower). Saving
  // updates local + server together, so we never need to re-pull it mid-session.
  const serverConfigLoadedRef = useRef(false);
  const [agentState, setAgentState] = useState<AgentState | null>(null);
  const [trades, setTrades] = useState<AgentTrade[]>([]);
  const [pending, setPending] = useState<AgentPendingThesis[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Paper → live (liveArming.mjs): the config waiting on the confirm step, and what the server has stored + whether it
  // runs (read on every poll), so the step opens exactly when the server would ask for it.
  const [pendingLive, setPendingLive] = useState<GoLiveSnapshot | null>(null);
  const serverAgentRef = useRef<{ config: AgentConfig | null; active: boolean }>({ config: null, active: false });
  // KILL has its own busy flag: a slow save must never leave the kill button disabled.
  const [killing, setKilling] = useState(false);
  const [killAsk, setKillAsk] = useState<string | null>(null); // the wallet KILL was tapped for
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  // Persistent (until dismissed) expectation banner, set when a prefill arrives from
  // a source whose semantics differ from the agent's (e.g. a directional thesis).
  const [prefillNotice, setPrefillNotice] = useState<string | null>(null);
  // Directional directive ("▶ TRADE managed"): a draft awaiting review/arm, and/or
  // the currently armed/live directive read from the server.
  const [activeDirective, setActiveDirective] = useState<ActiveDirective | null>(null);
  const [directiveDraft, setDirectiveDraft] = useState<DirectiveDraft | null>(null);
  const [directiveMode, setDirectiveMode] = useState<"PAPER" | "AUTONOMOUS">("PAPER");
  const [directiveEntry, setDirectiveEntry] = useState<"MARKET" | "LIMIT">("MARKET");
  const [directiveLimitPrice, setDirectiveLimitPrice] = useState("");
  const [directiveBusy, setDirectiveBusy] = useState(false);
  const [tgLinked, setTgLinked] = useState(false);
  // The owner's live-entry pause (GET /agent/:a liveHalt, app/lib/liveHalt.mjs).
  const [liveHalt, setLiveHalt] = useState<{ halted: boolean; since?: number | null; reason?: string } | null>(null);
  // History: which trade row is expanded (progressive-disclosure detail panel) + 10-trade cap toggle.
  const [expandedTrade, setExpandedTrade] = useState<string | null>(null);
  const [showAllTrades, setShowAllTrades] = useState(false);
  // Share poster (in-app branded card) — set to open the modal for a trade.
  const [posterData, setPosterData] = useState<PosterData | null>(null);
  const [tab, setTab] = useState<"config" | "status" | "history" | "leaderboard">("config");
  const [leaderboard, setLeaderboard] = useState<AgentLeaderboardEntry[] | null>(null);
  const [lbLoading, setLbLoading] = useState(false);
  const [ledgerInfo, setLedgerInfo] = useState<{ hash: string; count: number; onChain?: { verified?: boolean; explorer?: string } | null } | null>(null);

  const walletAddress = getWalletAddress();
  // The connected wallet signs agent actions (WalletConnect / embedded on phones too; agentSig.mjs). A ref, so every
  // handler reads the current one without joining effect deps.
  const labWallet = useLabWallet();
  const labWalletRef = useRef(labWallet);
  labWalletRef.current = labWallet;
  const scopeRef = useRef<ReturnType<typeof createWalletScope> | null>(null);
  // Both addresses as they are NOW: the one Orderly stores and the one that signs.
  const walletsNow = () => ({ account: getWalletAddress(), connected: labWalletRef.current?.address });
  // The signing wallet moved while Orderly kept its account (an unsupported chain), or it dropped: the box closes in this
  // same render, before a stale one can be drawn.
  if (pendingLive && snapshotRefusal(pendingLive, { account: walletAddress, connected: labWallet?.address })) {
    setPendingLive(null);
    setError(BOX_CLOSED_LINE);
  }
  // One read of this wallet's run vs the read's own run, shared by the Agent-tab card and the Shelf card (executionGap.mjs).
  const forked = isFork(config) as boolean; // a fork is its own strategy: its card compares it with the original, trade pairing would not
  const gapRead = useExecutionGap(walletAddress, !forked && config.mode === "PAPER" && !!axisForConfig(config as unknown as Record<string, unknown>));
  const { isPro, isLoading: subLoading } = useSubscription(walletAddress);
  // A PRO-locked click says so next to what was clicked (2026-11-22: it used to render far below, so a preset looked dead).
  const [proLock, setProLock] = useState<{ where: "preset" | "mode"; name: string } | null>(null);
  // Advanced config (scale-out exits, external webhooks) is collapsed
  // by default — the agent runs on sensible defaults; this is opt-in tuning.
  // null = not clicked yet: a saved config still running DCA opens Advanced, as legacy filters open their panel (#1066).
  const [advancedPick, setAdvancedPick] = useState<boolean | null>(null);
  const [standing, setStanding] = useState<AgentStanding | null>(null);
  const [backtest, setBacktest] = useState<BacktestResult | null>(null);
  const [backtesting, setBacktesting] = useState(false);
  const [sweep, setSweep] = useState<SweepResult | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [validating, setValidating] = useState(false);
  const [strategies, setStrategies] = useState<SavedStrategy[]>([]);
  const [stratName, setStratName] = useState("");
  const [webhookEnabled, setWebhookEnabled] = useState(false);
  const [webhookInfo, setWebhookInfo] = useState<{ url: string; passphrase: string } | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(`nexus_webhook_${(walletAddress || "").toLowerCase()}`) || "null"); }
    catch { return null; }
  });

  useEffect(() => {
    if (!walletAddress) { setLoading(false); return; }
    const scope = createWalletScope(walletAddress, getWalletAddress);
    scopeRef.current = scope;
    fetchAgentData();
    const stopPoll = pollWhileVisible(fetchAgentData, 10000); // a hidden tab asks for nothing; coming back reads at once
    window.addEventListener(AGENT_PREFILL_EVENT, fetchAgentData); // a hand-off made while this tab is open
    return () => { stopPoll(); window.removeEventListener(AGENT_PREFILL_EVENT, fetchAgentData); scope.end(); };
  }, [walletAddress]);

  // Consume a directive draft handed over from a thesis (▶ TRADE managed). Read once
  // on mount + when returning to the tab, then cleared so it doesn't re-apply. With no wallet it stays put: connecting
  // remounts the panel, and the draft must still be there.
  useEffect(() => {
    if (!walletAddress) return;
    try {
      const raw = window.localStorage.getItem(DIRECTIVE_PREFILL_KEY);
      if (raw) {
        window.localStorage.removeItem(DIRECTIVE_PREFILL_KEY);
        const p = JSON.parse(raw);
        if (p?.draft?.symbol) {
          setDirectiveDraft(p.draft);
          setDirectiveMode("PAPER"); // default risk-free; user opts into GO LIVE
          setDirectiveEntry("MARKET"); // default fill-now; user can switch to a resting limit
          setDirectiveLimitPrice(p.draft.entryPrice ? String(p.draft.entryPrice) : "");
          setTab("status");
        }
      }
    } catch { /* ignore malformed draft */ }
  }, []);

  // A direct order runs inside the agent's own leverage (the server refuses more), so the card shows and sends no more than that.
  const directiveLeverage = (d: DirectiveDraft) => (d.leverage ? Math.min(d.leverage, config.leverage) : undefined);

  async function armDirective() {
    if (!walletAddress || !directiveDraft) return;
    setDirectiveBusy(true); setError(null);
    try {
      // Fold the entry-type choice into the directive: MARKET fills now; LIMIT waits
      // for the given trigger price (defaults to the thesis entry).
      const dir: DirectiveDraft = { ...directiveDraft, entryType: directiveEntry, leverage: directiveLeverage(directiveDraft) };
      if (directiveEntry === "LIMIT") dir.entryPrice = parseFloat(directiveLimitPrice) || directiveDraft.entryPrice;
      const payload: Record<string, unknown> = { directive: dir, mode: directiveMode };
      if (directiveMode === "AUTONOMOUS") payload.confirm = "GO LIVE";
      // A live directive trades with the wallet's trading key on the 24h session + one confirmation (agentLive, loaded
      // on demand); a paper one rides the session alone.
      const send = (auth: object) => agentRequest(`${AGENT_API}/agent/${walletAddress}/directive`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...payload, ...auth }),
      }, { fallback: "Could not arm directive" });
      const r = directiveMode === "AUTONOMOUS"
        ? await (await import("./agentLive")).agentLive(walletAddress, labWalletRef.current, "agent.activate", send)
        : await agentAuthed(walletAddress, labWalletRef.current, false, send);
      if (r.unknown) { setError(r.line); void fetchAgentData(); return; }
      if (keyMissing(r)) { setError(KEY_NEEDED_LINE); return; }
      const data = (r.data || {}) as { directive?: ActiveDirective | null; error?: string };
      if (!r.ok) { setError(r.line || data.error || "Could not arm directive"); return; }
      setActiveDirective(data.directive || null);
      setDirectiveDraft(null);
      setSuccess(directiveMode === "AUTONOMOUS"
        ? "Directive armed. LIVE market order fires within ~1 min, then managed to your levels."
        : "Directive armed in PAPER. Simulated fill within ~1 min.");
      setTimeout(() => setSuccess(null), 6000);
      fetchAgentData();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Signing/submit failed");
    } finally { setDirectiveBusy(false); }
  }

  async function cancelDirective() {
    if (!walletAddress) return;
    setDirectiveBusy(true); setError(null);
    try {
      const res = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}/directive`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth }),
      }, { fallback: "Could not cancel directive" }));
      if (!res.ok) { setError(res.line); return; }
      setActiveDirective(null);
      setSuccess((res.data as { note?: string } | null)?.note || "Directive cancelled."); setTimeout(() => setSuccess(null), 5000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cancel failed");
    } finally { setDirectiveBusy(false); }
  }


  async function fetchAgentData() {
    const scope = scopeRef.current;
    if (!walletAddress || !scope?.live()) return;
    try {
      const res = await fetch(`${AGENT_API}/agent/${walletAddress}`, { signal: scope.signal });
      if (res.ok) {
        const data = await res.json();
        if (!scope.live()) return; // a late answer for the last wallet: nothing of it is applied, no hand-off consumed
        // Load config from the server only on the FIRST fetch — after that the editor
        // is the user's working copy (the poll must not clobber unsaved edits).
        if (data.config && !serverConfigLoadedRef.current) {
          setConfig(data.config);
          serverConfigLoadedRef.current = true;
        }
        // Cross-tab bridge: a prefill handed over from a thesis / signal / call
        // (deployToAgent) wins over the loaded config. Applied ONCE (key removed),
        // AFTER the server config so it can never be clobbered by the 10s refresh.
        try {
          const raw = window.localStorage.getItem(AGENT_PREFILL_KEY);
          if (raw) {
            window.localStorage.removeItem(AGENT_PREFILL_KEY);
            const p: AgentPrefill = JSON.parse(raw);
            if (p?.config && typeof p.config === "object") {
              // Nothing saved yet: a coin, levels or a strategy from another screen fill in the plain config, never the starting strategy.
              if (!data.config) setConfig((prev) => stepOff(prev, PLAIN_CONFIG));
              const onto = (prev: AgentConfig) => {
                const merged = { ...prev, ...(p.replaceFilters ? EXPERIMENTAL_FILTERS_OFF : {}), ...p.config } as AgentConfig;
                // a daily stop in R left over from the last strategy needs a fixed risk a trade: without one the server refuses the start
                const next = p.start && !merged.riskPerTradeUsd ? { ...merged, maxDailyLossR: undefined } : merged;
                // A fork's record is the strategy's own trades: copying others is switched off (who you follow is kept), and so is the
                // daily stop in R, which needs a fixed risk a trade.
                return p.config.fork ? { ...next, maxDailyLossR: undefined, ...(next.autocopy?.enabled ? { autocopy: { ...next.autocopy, enabled: false } } : {}) } : next;
              };
              setConfig(onto);
              setTab("config");
              setSuccess(`Config prefilled${p.source ? ` from ${p.source}` : ""}. Review, then Save or Backtest.`);
              setTimeout(() => setSuccess(null), 5000);
              // Persistent expectation (e.g. thesis → signal-bot direction mismatch).
              if (p.notice) setPrefillNotice(p.notice);
              // A setup link's one-tap paper start (2026-12-04): the exact config is activated as it lands.
              if (p.start) {
                const live = data.state?.active === true && !!data.config && !placesNoOrders(data.config.mode);
                void startPaper(onto(data.config || PLAIN_CONFIG), p.source || "this read", !!data.state?.current_position, live);
              }
            }
          }
        } catch { /* ignore */ }
        serverAgentRef.current = { config: data.config || null, active: data.state?.active === true && !data.state?.stopping }; // switching off = carrying on is going live again
        if (data.state) setAgentState(data.state);
        if (data.trades) setTrades(data.trades);
        if (data.pending) setPending(data.pending);
        setActiveDirective(data.directive || null);
        setTgLinked(!!data.tgLinked);
        setLiveHalt(data.liveHalt || null);
        setWebhookEnabled(!!data.webhook?.enabled);
      }
    } catch (e) {
      if (scope.live()) console.error("[agent] fetch error:", e);
    } finally {
      if (scope.live()) setLoading(false);
    }
    if (!scope.live()) return;
    // This agent's own leaderboard standing — fail-soft (a thin/new agent just
    // shows "not yet ranked"); separate try so it never blocks the core load.
    try {
      const sres = await fetch(`${AGENT_API}/agents/standing/${walletAddress}`, { signal: scope.signal });
      const data = sres.ok ? await sres.json() : null;
      if (data && scope.live()) setStanding(data);
    } catch { /* fail-soft */ }
    // Saved strategy library (public read).
    try {
      const lres = await fetch(`${AGENT_API}/agent/${walletAddress}/strategies`, { signal: scope.signal });
      const data = lres.ok ? await lres.json() : null;
      if (data && scope.live()) setStrategies(data.strategies || []);
    } catch { /* fail-soft */ }
  }

  // A refusal that means "review your limits" opens the confirm step instead of a dead-end error line.
  const reviewAgain = (r: { data?: { error?: string } | null }) => r.data?.error === "confirm_required" || r.data?.error === "limits_changed";

  // Opens the go-live box on a frozen copy of `cfg`, for this wallet. Refused while the signing wallet isn't this one.
  function openGoLive(cfg: AgentConfig, kind: "activate" | "save", keyOnly = false) {
    const snap: GoLiveSnapshot = goLiveSnapshot({ wallet: walletAddress || "", cfg, kind, keyOnly });
    const why = snapshotRefusal(snap, walletsNow());
    setError(why);
    setPendingLive(why ? null : snap);
  }

  // The daily loss limit edited in the box (or scaled to the balance): a new frozen copy, so what is shown is what is sent.
  function changeLossLimit(usdc: number) {
    if (!pendingLive) return;
    setConfig((c) => ({ ...c, maxDailyLossUsdc: usdc }));
    openGoLive({ ...pendingLive.cfg, maxDailyLossUsdc: usdc }, "activate");
  }

  // The box's button: exactly the settings it shows, only while its wallet is still the one connected.
  function confirmGoLive(snap: GoLiveSnapshot) {
    const why = snapshotRefusal(snap, walletsNow());
    if (why) { setPendingLive(null); setError(why); return; }
    if (snap.kind === "activate") void activateAgent(snap.cfg, snap); else void saveConfig(snap);
  }

  // Asked again before each request leaves: a wallet prompt can stay open for minutes.
  function assertStillMine(snap?: GoLiveSnapshot) {
    const why = snap ? snapshotRefusal(snap, walletsNow()) : null;
    if (why) throw new Error(why);
  }

  async function activateAgent(override?: AgentConfig, snap?: GoLiveSnapshot): Promise<boolean> {
    const cfg = snap?.cfg ?? override ?? config;
    if (!walletAddress) { setError("Connect wallet first"); return false; }
    // Going live (or live again after a stop) passes the confirm step first; the server refuses it otherwise.
    const srv = serverAgentRef.current;
    if (cfg.mode === "AUTONOMOUS" && !snap && needsLiveConfirm(srv.active ? srv.config : null, cfg)) {
      openGoLive(cfg, "activate"); return false;
    }
    setSaving(true);
    setError(null);
    try {
      // Paper activates on the 24h session. ASSISTED / AUTONOMOUS go live on the session too, linked to the wallet's
      // Nexus trading key, with one confirmation when the server asks (agentLive, loaded on demand). No key
      // ever travels from the browser.
      const send = (auth: object) => {
        assertStillMine(snap);
        return agentRequest(`${AGENT_API}/agent/${walletAddress}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...goLiveBody(cfg),
            ...auth,
          }),
        }, { fallback: "Failed to activate agent" });
      };
      const r = activationIsLive(cfg)
        ? await (await import("./agentLive")).agentLive(walletAddress, labWalletRef.current, "agent.activate", send)
        : await agentAuthed(walletAddress, labWalletRef.current, false, send);
      if (r.unknown) { setError(r.line); void fetchAgentData(); return false; }
      // No active trading key: the key step opens (in the go-live box for AUTONOMOUS, on its own for ASSISTED).
      if (keyMissing(r)) { openGoLive(cfg, "activate", cfg.mode !== "AUTONOMOUS"); return false; }
      if (!r.ok) {
        if (cfg.mode === "AUTONOMOUS" && reviewAgain(r)) { openGoLive(cfg, "activate"); }
        throw new Error(r.line);
      }
      setPendingLive(null);
      setSuccess(cfg.mode === "AUTONOMOUS" ? "Live. The agent places real orders from its next signal." : "Agent activated");
      setAgentState((prev) => prev ? { ...prev, active: true, stopping: undefined } : { active: true, daily_pnl: 0, trades_today: 0, current_position: null, last_signal: null });
      setTimeout(() => setSuccess(null), 3000);
      return true;
    } catch (e) {
      setError(errText(e));
      return false;
    } finally {
      setSaving(false);
    }
  }

  // One tap from a read to a running paper agent (borst 2026-12-04): the config is loaded AND activated, one signature.
  // Paper or a dry run, never inverted (the brain refuses REGISTERED_READ off paper; lab-api refuses the graded exit live). An
  // open position (paper or live) is never switched under: the config is loaded and Save stays the owner's step.
  // A live agent is never taken over by a tap elsewhere in the app either: its owner switches it off first.
  async function startPaper(cfg: AgentConfig, name: string, openPosition: boolean, live = false) {
    if (!placesNoOrders(cfg.mode) || cfg.invertSignal) return;
    const how = isDryRun(cfg) ? "as a dry run" : "on paper";
    if (live) {
      setSuccess(`Loaded "${name}" ${how}, not started: your agent is live. Deactivate it first, then activate this one.`);
      setTimeout(() => setSuccess(null), 12000);
      return;
    }
    if (openPosition) {
      setSuccess(`Loaded "${name}" ${how}. Your agent holds an open trade, so it wasn’t switched: Save below once it closes.`);
      setTimeout(() => setSuccess(null), 8000);
      return;
    }
    if (await activateAgent(cfg)) {
      setSuccess(isDryRun(cfg) ? `"${name}" is on as a dry run. It places no orders: what it would do is in the log on Status.`
        : `"${name}" is running on paper. This is your own paper run${cfg.signalMode === "REGISTERED_READ" ? `: the ${cfg.fork ? "original’s" : "read’s"} public record is its own run` : ""}.`);
      setTimeout(() => setSuccess(null), 8000);
    }
  }

  // Backtest the CURRENT config over real Orderly history (PRO). Reuses the same
  // engine the agent runs on, so results reflect real behavior — a "test before you
  // risk it" moment right in the Config tab.
  async function runConfigBacktest() {
    if (!walletAddress) { setError("Connect wallet first"); return; }
    setBacktesting(true); setError(null); setBacktest(null);
    try {
      // Read-only: the 24h trading session proves the wallet (auth v2 PR 4b-3), never the permanent signature.
      const res = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/backtest`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ config, walletAddress, ...auth, days: 60 }),
      }, { fallback: "Backtest failed", timeoutMs: 120_000 }));
      const data = (res.data || {}) as Record<string, unknown>;
      if (res.unknown) throw new Error(res.line);
      if (!res.ok) throw new Error(apiErrorText(data, "Backtest failed", { hintFirst: true }));
      setBacktest(data as unknown as BacktestResult);
    } catch (e) { setError(errText(e)); } finally { setBacktesting(false); }
  }

  // Sweep a grid of configs (mode × threshold × exit) and rank by net P&L — the
  // terminal sweep, in-app. Uses the base config's leverage/capital/symbols.
  async function runConfigSweep() {
    if (!walletAddress) { setError("Connect wallet first"); return; }
    setSweeping(true); setError(null); setSweep(null);
    try {
      // Read-only: the 24h trading session proves the wallet (auth v2 PR 4b-3), never the permanent signature.
      const res = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/backtest/sweep`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ config, walletAddress, ...auth, days: 60 }),
      }, { fallback: "Sweep failed", timeoutMs: 120_000 }));
      const data = (res.data || {}) as Record<string, unknown>;
      if (res.unknown) throw new Error(res.line);
      if (!res.ok) throw new Error(apiErrorText(data, "Sweep failed", { hintFirst: true }));
      setSweep(data as unknown as SweepResult);
    } catch (e) { setError(errText(e)); } finally { setSweeping(false); }
  }
  // Walk-forward VALIDATE — the honest layer. Replays the config across a diverse
  // symbol universe AND multiple time folds and returns ROBUST / FRAGILE / NOT_ROBUST.
  // "Verify, don't trust" applied to your own strategy: an edge that only works on one
  // symbol in one window fails here by design.
  async function runValidation() {
    if (!walletAddress) { setError("Connect wallet first"); return; }
    setValidating(true); setError(null); setValidation(null);
    try {
      // Read-only: the 24h trading session proves the wallet (auth v2 PR 4b-3), never the permanent signature.
      const res = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/validate`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ config, walletAddress, ...auth }),
      }, { fallback: "Validation failed", timeoutMs: 120_000 }));
      const data = (res.data || {}) as Record<string, unknown>;
      if (res.unknown) throw new Error(res.line);
      if (!res.ok) throw new Error(apiErrorText(data, "Validation failed", { hintFirst: true }));
      setValidation(data as unknown as ValidationResult);
    } catch (e) { setError(errText(e)); } finally { setValidating(false); }
  }

  // Apply a swept winner's strategy params into the editor (keeps the user's
  // symbols/leverage/capital/mode; swaps mode/threshold/exits). The bridge that
  // turns "here's what worked" into "now it's my config."
  function applySweepConfig(cfg: Record<string, unknown>) {
    const clean: Record<string, unknown> = Object.fromEntries(Object.entries(cfg).filter(([, v]) => v !== undefined));
    // A basis sweep row carries basisConfirm:null for the plain fade — that must CLEAR a
    // previously chosen confirm, so map it to "off" rather than dropping it.
    if (clean.basisConfirm === null) clean.basisConfirm = undefined;
    // A sweep row was graded WITHOUT the experimental filters (the sweep grid never sets
    // them). Applying the row on top of them saved a config the sweep never tested — with
    // INVERT on it traded the mirror image (+$12 → −$21 in the first real run). So the row
    // replaces the whole filter set: what you apply is exactly what was graded.
    setConfig((prev) => ({ ...stepOff(prev, PLAIN_CONFIG), ...EXPERIMENTAL_FILTERS_OFF, ...clean }));
    setSuccess("Row applied as tested. Experimental filters reset to off. Review, then Save or Backtest."); setTimeout(() => setSuccess(null), 5000);
  }

  // Strategy library — save the current composed config under a name, load one
  // back into the editor, or delete. The config IS the strategy object.
  async function saveStrategy() {
    if (!walletAddress) { setError("Connect wallet first"); return; }
    if (!stratName.trim()) { setError("Name your strategy first"); return; }
    setSaving(true); setError(null);
    try {
      const res = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}/strategies`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: stratName.trim(), config, stats: backtest?.combined || null, ...auth }),
      }, { fallback: "Save failed" }));
      const data = (res.data || {}) as { strategies?: SavedStrategy[]; error?: string };
      if (!res.ok) throw new Error(data.error || res.line);
      setStrategies(data.strategies || []);
      setStratName("");
      setSuccess("Strategy saved"); setTimeout(() => setSuccess(null), 3000);
    } catch (e) { setError(errText(e)); } finally { setSaving(false); }
  }
  function loadStrategy(s: SavedStrategy) {
    setConfig({ ...PLAIN_CONFIG, ...EXPERIMENTAL_FILTERS_OFF, ...s.config }); // whole strategy: no default/leftover filter rides along
    setSuccess(`Loaded "${s.name}". Review and activate.`); setTimeout(() => setSuccess(null), 3000);
  }
  async function deleteStrategy(id: string) {
    if (!walletAddress) return;
    try {
      const res = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}/strategies/${id}`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth }),
      }));
      const data = (res.data || {}) as { strategies?: SavedStrategy[] };
      if (res.ok) setStrategies(data.strategies || []);
    } catch { /* ignore */ }
  }
  async function togglePublish(s: SavedStrategy) {
    if (!walletAddress) return;
    try {
      const res = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}/strategies/${s.id}/publish`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth, public: !s.public }),
      }));
      const data = (res.data || {}) as { strategies?: SavedStrategy[] };
      if (res.ok) { setStrategies(data.strategies || []); setSuccess(!s.public ? "Published to community" : "Made private"); setTimeout(() => setSuccess(null), 3000); }
    } catch { /* ignore */ }
  }

  // Community strategy browse (public, ranked by author graded record).
  const [community, setCommunity] = useState<CommunityStrategy[] | null>(null);
  const [communityStyle, setCommunityStyle] = useState<string>("");
  async function loadCommunity(style: string) {
    setCommunityStyle(style);
    try {
      const res = await fetch(`${AGENT_API}/agents/strategies/public${style ? `?style=${style}` : ""}`);
      if (res.ok) setCommunity((await res.json()).strategies || []);
    } catch { setCommunity([]); }
  }
  function copyStrategy(s: SavedStrategy) {
    setConfig({ ...PLAIN_CONFIG, ...EXPERIMENTAL_FILTERS_OFF, ...s.config }); // whole strategy: no default/leftover filter rides along
    setSuccess(`Copied "${s.name}" into your editor. Set your own risk and save.`); setTimeout(() => setSuccess(null), 4000);
  }

  // Signal webhook (TradingView / external). enable & rotate mint a fresh secret
  // URL; disable revokes it. The URL is a secret — cache it client-side (session)
  // since the API only returns it on enable/rotate, never on the public GET.
  async function manageWebhook(op: "enable" | "rotate" | "disable") {
    if (!walletAddress) { setError("Connect wallet first"); return; }
    setSaving(true); setError(null);
    try {
      const res = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}/webhook/${op}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...auth }),
      }, { fallback: "Webhook request failed" }));
      const data = (res.data || {}) as { url?: string; passphrase?: string; error?: string };
      if (!res.ok) throw new Error(res.line);
      const key = `nexus_webhook_${walletAddress.toLowerCase()}`;
      if (op === "disable") {
        setWebhookEnabled(false); setWebhookInfo(null); sessionStorage.removeItem(key);
        setSuccess("Webhook disabled");
      } else {
        const info = { url: data.url || "", passphrase: data.passphrase || "" };
        setWebhookEnabled(true); setWebhookInfo(info);
        sessionStorage.setItem(key, JSON.stringify(info));
        setSuccess(op === "rotate" ? "Webhook rotated. Old URL revoked." : "Webhook enabled");
      }
      setTimeout(() => setSuccess(null), 3000);
    } catch (e) { setError(errText(e)); } finally { setSaving(false); }
  }

  /** One tap on the open trade (tradeTaps.mjs): the ask is stored, the agent does it on its next check. Returns when it was asked, or why not. */
  async function sendTap(action: "breakeven" | "half", trade: string): Promise<{ at: number } | { error: string }> {
    if (!walletAddress) return { error: "Connect your wallet first." };
    try {
      const r = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}/tap`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...auth, action, trade }),
      }, { fallback: "That didn’t go through. Nothing was sent." }));
      // A second tap on the same trade while the first waits is the same ask, so tapping again is safe.
      if (r.unknown) return { error: "No answer in time. It may have gone through: tap again to be sure, it is never done twice." };
      if (!r.ok) return { error: r.line };
      return { at: Number((r.data as { at?: number } | null)?.at) || Date.now() };
    } catch (e) { return { error: errText(e) }; }
  }

  async function deactivateAgent({ ask = true }: { ask?: boolean } = {}) {
    if (!walletAddress) return;
    // An open live trade is finished first, then the agent switches off (agentStop.mjs): say so before asking.
    const openPos = agentState?.current_position ?? null;
    const warning = ask ? deactivateWarning(openPos) : null;
    if (warning && !window.confirm(warning)) return;
    setSaving(true);
    try {
      const r = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...auth }),
      }, { fallback: "Failed to deactivate" }));
      if (r.unknown) { setError(r.line); void fetchAgentData(); return; }
      if (!r.ok) throw new Error(r.line);
      const reply = (r.data || {}) as { message?: string };
      serverAgentRef.current = { ...serverAgentRef.current, active: false };
      setAgentState((prev) => prev ? { ...prev, stopping: Date.now() } : null);
      setSuccess(typeof reply.message === "string" && reply.message ? reply.message : deactivatedMessage(openPos));
      setTimeout(() => setSuccess(null), openPos ? 12000 : 6000);
    } catch (e) {
      setError(errText(e));
    } finally {
      setSaving(false);
    }
  }

  async function saveConfig(snap?: GoLiveSnapshot) {
    if (!walletAddress) return;
    const cfg = snap?.cfg ?? config;
    // A live config whose limits change (or a switch to live) passes the confirm step first; the server refuses it otherwise.
    if (cfg.mode === "AUTONOMOUS" && !snap && needsLiveConfirm(serverAgentRef.current.config, cfg)) {
      openGoLive(cfg, "save"); return;
    }
    setSaving(true);
    setError(null);
    try {
      // Every save rides the 24h session; an AUTONOMOUS one adds a confirmation when it arms or sizes up (agentLive).
      const send = (auth: object) => {
        assertStillMine(snap);
        return agentRequest(`${AGENT_API}/agent/${walletAddress}/config`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...goLiveBody(cfg), ...auth }),
        }, { fallback: "Failed to save config" });
      };
      const r = configIsLive(cfg)
        ? await (await import("./agentLive")).agentLive(walletAddress, labWalletRef.current, "agent.config", send)
        : await agentAuthed(walletAddress, labWalletRef.current, false, send);
      if (r.unknown) { setError(r.line); void fetchAgentData(); return; }
      if (!r.ok) {
        if (cfg.mode === "AUTONOMOUS" && reviewAgain(r)) { openGoLive(cfg, "save"); }
        throw new Error(r.line);
      }
      setPendingLive(null);
      serverAgentRef.current = { ...serverAgentRef.current, config: cfg };
      setSuccess("Config saved");
      setTimeout(() => setSuccess(null), 3000);
    } catch (e) {
      setError(errText(e));
    } finally {
      setSaving(false);
    }
  }

  // ⚡ AUTOCOPY — follow/unfollow a leader agent. Trustless copy-trading: adds their
  // wallet to config.autocopy.leaders and persists via the owner-authed config path.
  // Your OWN agent then mirrors their trades at your mode/size/guardrails (exec side).
  async function toggleAutocopy(leaderWallet: string) {
    if (!walletAddress) { setError("Connect wallet first"); return; }
    const lw = leaderWallet.toLowerCase();
    const cur = (config.autocopy?.leaders || []).map((w) => w.toLowerCase());
    const following = cur.includes(lw);
    const nextLeaders = following ? cur.filter((w) => w !== lw) : [...cur, lw];
    const nextConfig = { ...config, autocopy: { enabled: nextLeaders.length > 0, leaders: nextLeaders } };
    setConfig(nextConfig);
    setSaving(true);
    try {
      const send = (auth: object) => agentRequest(`${AGENT_API}/agent/${walletAddress}/config`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: nextConfig, ...auth }),
      }, { fallback: "Failed to update autocopy" });
      const res = configIsLive(nextConfig)
        ? await (await import("./agentLive")).agentLive(walletAddress, labWalletRef.current, "agent.config", send)
        : await agentAuthed(walletAddress, labWalletRef.current, false, send);
      if (!res.ok) throw new Error(res.line);
      setSuccess(following
        ? "Stopped autocopying"
        : agentState?.active ? "Autocopying. Your agent mirrors their trades." : "Autocopy set. Activate your agent to start.");
      setTimeout(() => setSuccess(null), 3500);
    } catch (e) { setError(errText(e)); } finally { setSaving(false); }
  }

  async function resetPaperRecord() {
    if (!walletAddress) return;
    if (!window.confirm("Clear your paper track record? This wipes all simulated trades and resets paper daily stats. Your live record is untouched.")) return;
    setSaving(true);
    try {
      const res = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}/paper/reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...auth }),
      }, { fallback: "Failed to reset paper record" }));
      if (!res.ok) throw new Error(res.line);
      setSuccess("Paper record cleared");
      await fetchAgentData();
      setTimeout(() => setSuccess(null), 3000);
    } catch (e) {
      setError(errText(e));
    } finally {
      setSaving(false);
    }
  }

  async function forceTestSignal() {
    if (!walletAddress) return;
    setSaving(true);
    try {
      const res = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}/test-signal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ direction: "LONG", ...auth }),
      }, { fallback: "Failed to inject test signal" }));
      if (!res.ok) throw new Error((res.data as { error?: string } | null)?.error || res.line);
      setSuccess("Test signal injected. Paper trade fires within ~1 min.");
      setTimeout(() => setSuccess(null), 4000);
    } catch (e) {
      setError(errText(e));
    } finally {
      setSaving(false);
    }
  }

  async function loadLeaderboard() {
    setLbLoading(true);
    try {
      const [lbRes, ledRes] = await Promise.all([
        fetch(`${AGENT_API}/agents/leaderboard`),
        fetch(`${AGENT_API}/agents/ledger`).catch(() => null),
      ]);
      const data = await lbRes.json();
      setLeaderboard(Array.isArray(data?.leaderboard) ? data.leaderboard : []);
      if (ledRes && ledRes.ok) {
        const led = await ledRes.json();
        if (led?.ledgerHash) setLedgerInfo({ hash: led.ledgerHash, count: led.count ?? 0, onChain: led.onChain ?? null });
      }
    } catch {
      setLeaderboard([]);
    } finally {
      setLbLoading(false);
    }
  }

  function copyAgentConfig(entry: AgentLeaderboardEntry) {
    if (!entry.config) return;
    // Copy the STRATEGY only — keep the user's own capital/daily-loss budget,
    // and force PAPER so they prove the copied strategy before risking real funds.
    setConfig((from) => { const prev = stepOff(from, PLAIN_CONFIG); return {
      ...prev,
      symbols: entry.config!.symbols ?? prev.symbols,
      leverage: entry.config!.leverage ?? prev.leverage,
      tpPercent: entry.config!.tpPercent ?? prev.tpPercent,
      slPercent: entry.config!.slPercent ?? prev.slPercent,
      maxHoldHours: entry.config!.maxHoldHours ?? prev.maxHoldHours,
      maxTradesPerDay: entry.config!.maxTradesPerDay ?? prev.maxTradesPerDay,
      fundingThreshold: entry.config!.fundingThreshold ?? prev.fundingThreshold,
      signalMode: entry.config!.signalMode ?? prev.signalMode,
      oiChangeThreshold: entry.config!.oiChangeThreshold ?? prev.oiChangeThreshold,
      priceChangeThreshold: entry.config!.priceChangeThreshold ?? prev.priceChangeThreshold,
      mode: "PAPER",
    }; });
    setTab("config");
    const who = entry.displayName || `${entry.wallet.slice(0, 6)}…${entry.wallet.slice(-4)}`;
    setSuccess(`Copied ${who}'s strategy. Running in PAPER. Review and activate below.`);
    setTimeout(() => setSuccess(null), 5000);
  }

  async function killSwitch() {
    if (!walletAddress) return;
    setKilling(true);
    setError(null);
    try {
      // KILL rides the 24h session: no second signature when it's already signed today (agentSession.mjs).
      const r = await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}/kill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...auth }),
      }, { fallback: "Kill switch failed" }));
      // No answer: the kill may have landed. Say so, re-read, and leave KILL tappable to send it again.
      if (r.unknown) { setError("No answer to KILL in time. It may have gone through: re-reading your agent. If it still shows active, tap KILL again."); void fetchAgentData(); return; }
      if (!r.ok) throw new Error(r.line);
      setSuccess("Kill sent. Within about a minute the agent closes its position, stops, and removes its key.");
      setTimeout(() => setSuccess(null), 5000);
    } catch (e) {
      setError(errText(e));
    } finally {
      setKilling(false);
    }
  }

  // ─── Resolve a pending ASSISTED thesis (deploy = manual, dismiss) ──
  async function resolvePending(id: string, action: "deploy" | "dismiss") {
    if (!walletAddress) return;
    setPending((prev) => prev.filter((t) => t.id !== id));
    try {
      await agentAuthed(walletAddress, labWalletRef.current, false, (auth) => agentRequest(`${AGENT_API}/agent/${walletAddress}/pending/${id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...auth }),
      }));
    } catch (e) {
      console.error("[agent] resolve pending error:", e);
    }
  }

  if (!walletAddress) {
    // Disconnected → don't dead-end on "connect wallet". Show the agent's real arsenal
    // as a preview (eyes on the prize) with a connect prompt that points at the top-right
    // connector — the app's established pattern (LabWelcome does the same). No wallet needed.
    const stages = [
      {
        id: "setup",
        label: "01 · FINDS THE SETUP",
        chips: ["Funding", "OI", "Confluence", "Momentum", "Webhook"],
        desc: "Basis fade with a CVD, smart-money or liq-flush confirm. Funding, OI and confluence. Momentum and mean-reversion. Or your own signal by webhook.",
      },
      {
        id: "limits",
        label: "02 · CHECKS HARD LIMITS",
        chips: ["Daily loss cap", "Max hold", "One-tap KILL"],
        desc: "Daily-loss cap. Max trades per day. Take-profit, stop-loss, max hold. One-tap KILL. Order-only keys can't withdraw.",
      },
      {
        id: "exits",
        label: "03 · RUNS & MANAGES EXITS",
        chips: ["Paper → Dry run → Assisted → Live", "Scale-out", "Trailing", "Breakeven"],
        desc: "Paper: simulated fills, no key. Dry run: live checks on real book prices, zero orders sent, no key. Assisted: signals you place yourself. Live (Autonomous): trades inside your limits. Scale-out, trailing stop, breakeven. The agent manages the exit. Each slice goes on the record.",
      },
      {
        id: "proof",
        label: "04 · PROVES THE EDGE",
        tag: "♦ PRO",
        chips: ["Walk-forward", "vs Random", "Hash-chained ledger"],
        desc: "Replay a config on recorded history. Walk-forward across markets. Tested against random entries. Every live trade settles on Orderly with an order ID and is booked at the exchange’s fill, in a hash-chained ledger anyone can recompute. Ranked on Top Agents.",
      },
    ];
    return (
      <div>
        <div className="nx-obsidian" data-agent-hero={heroGone ? "gone" : "on"} style={{ ...MERC_CARD, textAlign: "center", padding: "28px 22px" }}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
          <button type="button" className="nx-agent-hero-x" aria-label="Dismiss this panel" onClick={dismissHero}><LxDismiss size={16} strokeWidth={2} aria-hidden="true" /></button>
          <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: C.text.fog, letterSpacing: "0.18em", textTransform: "uppercase", marginBottom: 8 }}>Automate</div>
          <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 26, fontWeight: 700, color: "#f4f4f5", lineHeight: 1.1, letterSpacing: "-0.01em" }}>Autonomous Trading Agent</div>
          <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: "#a1a1aa", lineHeight: 1.6, maxWidth: 560, margin: "12px auto 0" }}>
            Runs <strong style={{ color: "#d4d4d8" }}>your</strong> strategy 24/7 inside hard limits. Live trades booked from the exchange’s fills, paper fills checked against the public tape. Order-only keys. It can <strong style={{ color: "#d4d4d8" }}>never withdraw</strong>. Kill it anytime. Start on paper.
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, marginTop: 16, fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#ededf0", border: "1px solid #33333a", background: "#181b20", borderRadius: 9999, padding: "9px 18px", letterSpacing: "0.04em" }}>
            <span className="nx-pulse" style={{ width: 6, height: 6, borderRadius: "50%", background: "#ededf0", boxShadow: "0 0 8px #ededf0" }} />
            Connect a wallet to configure it
          </div>
        </div>
        {/* Live proof first (2026-11-21): our reads' own paper agents, trade counts, live-entry state. */}
        <AgentShowcase />
        <button type="button" onClick={() => setFeaturesOpen((v) => !v)} aria-expanded={featuresOpen}
          style={{ display: "block", margin: "10px 0 0", background: "none", border: "none", padding: "8px 0", minHeight: 36, cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 13, color: C.text.fog }}>
          {featuresOpen ? "Hide what it does ↑" : "What it does: modes, guardrails, exits ↓"}
        </button>
        {featuresOpen && (
          <section aria-label="How the agent thinks" style={{ marginTop: 6, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "4px 12px", flexWrap: "wrap", padding: "0 2px", marginBottom: 8 }}>
              <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9.5, letterSpacing: "0.16em", color: C.text.fog, textTransform: "uppercase" }}>HOW THE AGENT THINKS</span>
              <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10.5, color: C.text.fog }}>1. Setup → 2. Limits → 3. Exits → 4. Proof</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10, minWidth: 0 }}>
              {stages.map((st) => {
                const open = !!openStages[st.id];
                return (
                  <div key={st.id} className="nx-obsidian" style={{ ...MERC_CARD, marginBottom: 0, padding: isMobile ? "14px 14px 12px" : "16px 18px 14px", display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", minWidth: 0 }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 7, flexWrap: "wrap", minWidth: 0 }}>
                        <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, letterSpacing: "0.14em", color: C.text.bright }}>{st.label}</span>
                        {st.tag && <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, letterSpacing: "0.08em", color: C.text.bright, border: `1px solid ${C.borderStrong}`, borderRadius: 999, padding: "1px 6px", whiteSpace: "nowrap" }}>{st.tag}</span>}
                      </span>
                      <button type="button" aria-expanded={open} onClick={() => setOpenStages((prev) => ({ ...prev, [st.id]: !prev[st.id] }))}
                        style={{ background: "none", border: "none", padding: "4px 0", minHeight: 28, cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: C.text.fog, whiteSpace: "nowrap" }}>
                        {open ? "Hide ▴" : "Details ▾"}
                      </button>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, minWidth: 0 }}>
                      {st.chips.map((chip) => (
                        <span key={chip} style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, lineHeight: 1.2, color: C.text.fog, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 999, padding: "4px 9px", whiteSpace: "nowrap" }}>{chip}</span>
                      ))}
                    </div>
                    {open && (
                      <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.fog, lineHeight: 1.55, paddingTop: 8, borderTop: `1px solid ${C.border}` }}>{st.desc}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  if (loading) {
    return (
      <div style={agentCardStyle}>
        <div style={{ ...agentLabelStyle, opacity: 0.7 }}>LOADING AGENT STATE…</div>
        <TableSkeleton rows={5} />
      </div>
    );
  }

  const isActive = agentState?.active === true;
  const hasPosition = agentState?.current_position !== null && agentState?.current_position !== undefined;

  // ── Agent cockpit (UI only, 2026-12-13): the blueprint, the preset strip and the accordion summaries all read the form's
  // own config (app/lib/agentBlueprint.mjs). A preset writes existing config fields through setConfig like a hand edit and
  // is saved by the same buttons through the same server checks; nothing here changes a payload.
  const blueprint = formatAgentBlueprint(config);
  const activePreset = detectAgentPreset(config);
  const tapPreset = (key: string) => {
    const note = presetModeNote(key, config.mode);
    setConfig((prev) => applyAgentPreset(prev, key));
    setSuccess(`${AGENT_PRESETS[key as keyof typeof AGENT_PRESETS].label} loaded. ${note ? `${note} ` : ""}Review and Save below.`);
    setTimeout(() => setSuccess(null), 5000);
  };
  const nSymbols = (config.symbols || []).length;
  const universeSummary = `${modeLabel(config.mode)} · ${signalModeLabel(config.signalMode, config.read)} · ${nSymbols} market${nSymbols === 1 ? "" : "s"}`;
  const showAdvanced = advancedPick ?? !!config.dcaEnabled;
  const exitSummary = `${config.forkExit ? "Your fork’s own exits" : config.exitContract === "R_CONTRACT" ? "House contract" : config.exitContract === "R_CONTRACT_WIDE" ? "Wide contract" : config.exitContract === "R_CONTRACT_SNAP" ? "Snap contract" : config.exitContract === "R_CONTRACT_RUNNER" ? "Runner contract" : config.exitContract === "R_CONTRACT_TREND" ? "Trend contract" : `stop ${config.slPercent}% · target ${config.tpPercent}%`} · ${config.leverage}× · $${config.capitalPerTrade} margin${(config.riskPerTradeUsd ?? 0) > 0 ? ` · risk $${config.riskPerTradeUsd}` : ""}`;
  const limitsSummary = `up to ${config.maxTradesPerDay} trades a day · daily stop $${config.maxDailyLossUsdc}`;
  const breakersSummary = guardrailSummary(config);
  // Saved on the server and not touched here: the URL and secret are never sent back (types.ts callbackSet).
  const callbackSaved = config.callbackSet === true && config.callbackUrl === undefined;
  const notifySummary = `trading key in Settings · webhook ${webhookEnabled ? "on" : "off"} · callbacks ${config.callbackUrl || callbackSaved ? "on" : "off"}`;
  // The 11 numeric inputs, split by what they do. Same fields, bounds, steps and commit as before; one grid renderer.
  const PARAM_FIELDS: { key: keyof AgentConfig; label: string; suffix: string; min: number; max: number; step: number }[] = [
    { key: "leverage", label: "LEVERAGE", suffix: "x", min: 1, max: 20, step: 1 },
    { key: "capitalPerTrade", label: "CAPITAL / TRADE", suffix: "USDC", min: 10, max: 10000, step: 10 },
    { key: "tpPercent", label: "TAKE PROFIT", suffix: "%", min: 0.25, max: 10, step: 0.25 },
    { key: "slPercent", label: "STOP LOSS", suffix: "%", min: 0.25, max: 5, step: 0.25 },
    { key: "maxHoldHours", label: "MAX HOLD TIME", suffix: "hrs", min: 1, max: 336, step: 1 },
    { key: "maxTradesPerDay", label: "MAX TRADES / DAY", suffix: "", min: 1, max: 50, step: 1 },
    { key: "maxDailyLossUsdc", label: "MAX DAILY LOSS", suffix: "USDC", min: 1, max: 500, step: 1 },
    { key: "fundingThreshold", label: "FUNDING THRESHOLD", suffix: "%", min: 0.001, max: 0.1, step: 0.001 },
    { key: "fundingPercentileMin", label: "FUNDING %ILE MIN", suffix: "pct (0=off)", min: 0, max: 99, step: 5 },
    { key: "oiChangeThreshold", label: "OI MOVE THRESHOLD", suffix: "%", min: 0, max: 10, step: 0.05 },
    { key: "priceChangeThreshold", label: "PRICE MOVE THRESHOLD", suffix: "%", min: 0.1, max: 10, step: 0.1 },
  ];
  const paramGrid = (keys: (keyof AgentConfig)[], fill = false) => (
    <div style={{ ...(fill ? { display: "flex", flexWrap: "wrap" } : { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))" }), gap: 12, marginTop: 8 }}>
      {PARAM_FIELDS.filter((f) => keys.includes(f.key)).map(({ key, label, suffix, min, max, step }) => (
        <div key={key} style={{ minWidth: 0, ...(fill ? { flex: "1 1 130px" } : {}) }}>
          <div style={{ ...agentLabelStyle, fontSize: 9 }}>{label}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <NumberField
              value={Number(config[key] ?? 0)}
              min={min} max={max} step={step}
              onCommit={(n) => setConfig({ ...config, [key]: n })}
            />
            <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>{suffix}</span>
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div>
      {posterData && <SharePoster data={posterData} onClose={() => setPosterData(null)} />}
      {killAsk && killAsk === walletAddress && (
        <KillConfirm onCancel={() => setKillAsk(null)} onConfirm={() => { setKillAsk(null); void killSwitch(); }} />
      )}
      {pendingLive && (
        <Suspense fallback={null}>
          <LiveArmingConfirm apiBase={AGENT_API} walletAddress={pendingLive.wallet} config={pendingLive.cfg} busy={saving} keyOnly={pendingLive.keyOnly}
            onCancel={() => setPendingLive(null)}
            onConfirm={() => confirmGoLive(pendingLive)}
            onLossLimit={pendingLive.kind === "activate" ? changeLossLimit : undefined} />
        </Suspense>
      )}
      {liveHalt?.halted && !placesNoOrders(config.mode) && (
        <div role="status" style={{ border: `1px solid ${C.borderStrong}`, borderRadius: 12, padding: "10px 12px", marginBottom: 12, fontSize: 12, lineHeight: 1.5, color: C.text.fog }}>
          <span style={{ fontFamily: "var(--nx-font-mono)", fontWeight: 600, color: SIGNAL.watch, letterSpacing: "0.08em" }}>LIVE ENTRIES PAUSED</span>
          {" · "}Live agents open no new positions until this lifts. Open positions keep their exits. Paper agents keep running.
          {liveHalt.reason ? ` Reason: ${liveHalt.reason}` : ""}
        </div>
      )}
      {/* ─── Header ──────────────────────────────────────── */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, rowGap: 10, marginBottom: 16 }}>
        <div data-agent-head={headGone ? "gone" : "on"} style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ display: "inline-block" }}>
            <span style={{ display: "block", fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", letterSpacing: "0.18em", textTransform: "uppercase", marginBottom: 3 }}>Automate</span>
            <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 22, fontWeight: 700, color: "#f4f4f5", lineHeight: 1, letterSpacing: "-0.01em" }}>Autonomous Trading Agent</span>
              <span className={isActive ? "nx-pulse" : undefined} style={{
                fontFamily: "var(--nx-font-mono)", fontSize: 10, padding: "3px 10px", borderRadius: 999,
                background: isActive ? "#ededf012" : "transparent",
                border: `1px solid ${isActive ? "#ededf066" : "#33333a"}`,
                color: isActive ? "#ededf0" : "#a1a1aa",
                textTransform: "uppercase", letterSpacing: "0.1em", whiteSpace: "nowrap",
              }}>
                {isActive ? (hasPosition ? "● TRADING" : "● WATCHING") : "○ INACTIVE"}
              </span>
            </span>
            <span style={{ display: "block", fontFamily: "var(--nx-font-ui)", fontSize: 11, color: "#a1a1aa", marginTop: 6, lineHeight: 1.5, maxWidth: 520 }}>
              Runs <strong style={{ color: "#a1a1aa" }}>your</strong> strategy inside your caps. Live trades are booked from the exchange’s own fills into a hash-chained ledger anyone can recompute; paper trades are checked against the public tape. No self-reporting.
            </span>
          </span>
          <button type="button" className="nx-agent-head-x" aria-label="Dismiss this header" onClick={dismissHead}><LxDismiss size={16} strokeWidth={2} aria-hidden="true" /></button>
        </div>
        <div className="nx-seg" role="tablist" aria-label="Agent sections" style={{ display: "inline-flex", flexWrap: "wrap", gap: 4 }}>
          {(["config", "status", "history", "leaderboard"] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t}
              className={`nx-seg-item${tab === t ? " is-active" : ""}`}
              onClick={() => { setTab(t); if (t === "leaderboard" && !leaderboard) loadLeaderboard(); }}
              style={{
                fontFamily: "var(--nx-font-ui)", fontSize: 12, padding: "6px 12px", minHeight: 34,
                cursor: "pointer", whiteSpace: "nowrap",
              }}>
              {t === "leaderboard" ? "Top agents" : t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div style={{ ...agentCardStyle, borderColor: C.border, background: C.inset, marginBottom: 12 }}>
          <span style={{ color: "#ededf0", fontFamily: "var(--nx-font-mono)", fontSize: 12 }}>⚠ {error}</span>
          <span role="button" tabIndex={0} aria-label="Dismiss error" onClick={() => setError(null)} onKeyDown={pressKey(() => setError(null))} style={{ float: "right", cursor: "pointer", color: "#a1a1aa" }}><LxX size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></span>
        </div>
      )}
      {success && (
        <div style={{ ...agentCardStyle, borderColor: C.border, background: C.inset, marginBottom: 12 }}>
          <span style={{ color: "#ededf0", fontFamily: "var(--nx-font-mono)", fontSize: 12 }}>✓ {success}</span>
        </div>
      )}
      {prefillNotice && (
        <div style={{ ...agentCardStyle, borderColor: C.border, marginBottom: 12, display: "flex", gap: 10, alignItems: "flex-start" }}>
          <span style={{ color: SIGNAL.watch, fontFamily: "var(--nx-font-mono)", fontSize: 13, flexShrink: 0 }}>⚠</span>
          <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12, lineHeight: 1.5, flex: 1 }}>{prefillNotice}</span>
          <span role="button" tabIndex={0} aria-label="Dismiss" onClick={() => setPrefillNotice(null)} onKeyDown={pressKey(() => setPrefillNotice(null))} title="Dismiss" style={{ cursor: "pointer", color: SIGNAL.watch, flexShrink: 0 }}><LxX size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /></span>
        </div>
      )}

      {/* ── WHAT YOUR AGENT IS DOING (2026-11-14): on/off + mode, what it holds or why it sits out (the brain's last
          check), its last action, today vs its caps. Plain words, rules app/lib/agentStory.mjs. ── */}
      {(() => {
        const story = agentStory({ config, state: agentState, trades });
        const toneColor = (t?: string) => (t === "pos" ? C.pos : t === "neg" ? C.neg : t === "watch" ? SIGNAL.watch : C.text.bright);
        return (
          <section aria-label="What your agent is doing" style={{ ...agentCardStyle, marginBottom: 12, borderColor: isActive ? "#33333a" : "#232327" }}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, marginBottom: 6 }}>
              <span style={{ ...agentLabelStyle, marginBottom: 0 }}>WHAT YOUR AGENT IS DOING</span>
              <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: isActive ? "#ededf0" : "#a1a1aa", letterSpacing: "0.1em" }}>{story.status}{isActive ? ` · ${modeLabel(config.mode)}` : ""}</span>
            </div>
            {story.lines.map((l) => {
              // Trouble with the key or margin: red when an open trade is at risk, else the watch colour.
              const alarm = l.k === "trouble" ? (troubleSeverity(agentState) === "critical" ? C.neg : SIGNAL.watch) : null;
              return (
              <div key={l.k} style={{ display: "flex", gap: 10, padding: "6px 0", borderTop: l.k === "status" ? "none" : "1px solid #232327", alignItems: "baseline" }}>
                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, letterSpacing: "0.12em", color: alarm ?? "#a1a1aa", textTransform: "uppercase", width: isMobile ? 58 : 72, flexShrink: 0 }}>{l.k}</span>
                <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 13, lineHeight: 1.5, color: alarm ? C.text.bright : l.k === "status" || l.k === "watching" ? (l.tone === "watch" ? SIGNAL.watch : C.text.fog) : l.tone === "watch" ? SIGNAL.watch : C.text.bright, minWidth: 0, overflowWrap: "anywhere" }}>{l.tone === "pos" || l.tone === "neg" ? <ToneFigure text={l.text} color={toneColor(l.tone)} /> : l.text}</span>
              </div>
              );
            })}
          </section>
        );
      })()}

      {/* ── The read block (app/components/ReadBlock.tsx, full): the agent's read, running or live, its record, and
          (on paper) this run vs the read's own run. A strategy that isn't a registered read says so in one line. ── */}
      <div style={{ marginBottom: 12 }}>
        {forked && <Suspense fallback={null}><ForkCard config={config} wallet={walletAddress} refresh={`${isActive}:${saving}:${agentState?.paper_trades?.[0]?.closed_at ?? ""}`} /></Suspense>}
        <ReadBlock read={axisForConfig(config as unknown as Record<string, unknown>)} wallet={forked ? null : walletAddress}
          gap={!forked && config.mode === "PAPER" ? (gapRead ?? null) : null} size="full" showNone title={forked ? "THE ORIGINAL" : "YOUR AGENT’S READ"} />
      </div>

      {/* ── DIRECTIVE: review a draft from a thesis, then arm it ─────────── */}
      {directiveDraft && (() => {
        const tk = bareTicker(directiveDraft.symbol);
        const isLong = directiveDraft.direction === "LONG";
        const rr = Math.abs(directiveDraft.entryPrice - directiveDraft.stopLoss) > 0
          ? Math.abs(directiveDraft.takeProfit1 - directiveDraft.entryPrice) / Math.abs(directiveDraft.entryPrice - directiveDraft.stopLoss)
          : 0;
        const live = directiveMode === "AUTONOMOUS";
        const num = (n?: number) => (n && n > 0 ? `$${n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 4 : 2 })}` : "—");
        return (
          <div className="nx-obsidian" style={{ ...MERC_CARD, borderColor: C.accent, marginBottom: 12 }}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
            <div style={agentLabelStyle}>▶ TRADE THIS THESIS <span style={{ color: C.text.fog }}>· one shot, managed by the agent</span></div>
            <div style={{ marginTop: 10 }}>
              <Coachmark storageKey="nexus_coach_arm_v1" badge="STEP 2 / 2" title="Arm in PAPER first">
                The agent takes <strong style={{ color: "#d4d4d8" }}>this exact trade</strong>. Your direction, stops and targets. It manages the exit: scale-out, trailing, breakeven, timeout. Start on <strong style={{ color: "#d4d4d8" }}>paper</strong>. Go live when you trust it. Every close goes on the record.
              </Coachmark>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 12, marginTop: 10, marginBottom: 10, fontFamily: "var(--nx-font-mono)" }}>
              <span style={{ fontSize: 18, color: "#fff", fontWeight: "bold" }}>{tk}</span>
              <span style={{ fontSize: 13, color: sideColor(directiveDraft.direction), fontWeight: "bold" }}>{isLong ? <><LxArrowUp size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /><SideWords text={"LONG"} /></> : <><LxArrowDown size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /><SideWords text={"SHORT"} /></>}</span>
              {directiveDraft.leverage ? <span style={{ fontSize: 12, color: "#a1a1aa" }}>{directiveLeverage(directiveDraft)}x{directiveDraft.leverage > config.leverage ? " (your agent’s limit)" : ""}</span> : null}
              <span style={{ fontSize: 12, color: C.text.bright }}>R:R 1:{rr.toFixed(2)}</span>
            </div>
            {/^0x[a-f0-9]{40}$/i.test(directiveDraft.source || "") && (
              <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa", marginBottom: 10 }}>
                ◆ copied from {directiveDraft.source!.slice(0, 6)}…{directiveDraft.source!.slice(-4)} — this close counts on their public copy record.
              </div>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(88px, 1fr))", gap: 8, marginBottom: 12 }}>
              {[
                { label: "ENTRY", val: num(directiveDraft.entryPrice), color: "#a1a1aa" },
                { label: "STOP", val: num(directiveDraft.stopLoss), color: "#ededf0" },
                { label: "TP1", val: num(directiveDraft.takeProfit1), color: "#ededf0" },
                ...(directiveDraft.takeProfit2 ? [{ label: "TP2", val: num(directiveDraft.takeProfit2), color: "#ededf0" }] : []),
              ].map(({ label, val, color }) => (
                <div key={label} style={{ background: "#050608", border: "1px solid #232327", borderRadius: 12, padding: "6px 10px" }}>
                  <div style={{ fontSize: 9, color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", letterSpacing: "0.16em", textTransform: "uppercase" }}>{label}</div>
                  <div style={{ fontSize: 13, color, fontFamily: "var(--nx-font-mono)", fontWeight: "bold" }}>{val}</div>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: "#ededf0", fontFamily: "var(--nx-font-ui)", lineHeight: 1.5, marginBottom: 12 }}>
              The agent enters <SideWords text={isLong ? "LONG" : "SHORT"} /> {tk} and manages to your stop/targets (scale-out, trailing, breakeven, timeout). It stops after this one trade.
            </div>
            {/* Entry type: fill now (MARKET) vs wait for a price (LIMIT) */}
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 9, color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", letterSpacing: "0.08em", marginBottom: 6 }}>ENTRY</div>
              <div style={{ display: "flex", gap: 6 }}>
                {(["MARKET", "LIMIT"] as const).map((et) => (
                  <button key={et} onClick={() => setDirectiveEntry(et)} style={{
                    flex: 1, padding: "7px 0", fontFamily: "var(--nx-font-ui)", fontSize: 11.5, cursor: "pointer", borderRadius: 999,
                    border: `1px solid ${directiveEntry === et ? "#ededf0" : "#232327"}`,
                    background: directiveEntry === et ? "#181b20" : "#121417",
                    color: directiveEntry === et ? "#ededf0" : "#a1a1aa",
                  }}>{et === "MARKET" ? "Market (fill now)" : "Limit (wait for price)"}</button>
                ))}
              </div>
              {directiveEntry === "LIMIT" && (
                <div style={{ marginTop: 8 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ fontSize: 10, color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", flexShrink: 0 }}>trigger&nbsp;$</span>
                    <input value={directiveLimitPrice} onChange={(e) => setDirectiveLimitPrice(e.target.value)} type="number"
                      style={{ flex: 1, minWidth: 0, background: "#050608", border: "1px solid #232327", borderRadius: 8, color: "#fff", fontFamily: "var(--nx-font-mono)", fontSize: 13, padding: "7px 10px" }} />
                  </div>
                  <div style={{ fontSize: 9, color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", marginTop: 4, lineHeight: 1.4 }}>
                    Waits until {tk} reaches this price (±0.15%), then enters + manages. Won&apos;t chase if it gaps &gt;1% through.
                  </div>
                </div>
              )}
            </div>
            {/* Mode toggle */}
            <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
              {(["PAPER", "AUTONOMOUS"] as const).map((m) => (
                <button key={m} onClick={() => setDirectiveMode(m)} style={{
                  flex: 1, padding: "8px 0", fontFamily: "var(--nx-font-ui)", fontSize: 11, cursor: "pointer", borderRadius: 999,
                  border: `1px solid ${directiveMode === m ? (m === "PAPER" ? "#d4d4d8" : SIGNAL.watch) : "#232327"}`,
                  background: directiveMode === m ? (m === "PAPER" ? "#181b20" : SIGNAL.watchBg) : "#121417",
                  color: directiveMode === m ? (m === "PAPER" ? "#d4d4d8" : SIGNAL.watch) : "#a1a1aa",
                }}>{m === "PAPER" ? "Paper (simulated)" : "Autonomous (real $)"}</button>
              ))}
            </div>
            {live && (
              <div style={{ fontSize: 10, color: SIGNAL.watch, fontFamily: "var(--nx-font-ui)", lineHeight: 1.5, marginBottom: 10 }}>
                ⚠ REAL FUNDS. This places a live market order on your next tick (~1 min) via your order-only key (cannot withdraw). Confirming = &quot;GO LIVE&quot;.
              </div>
            )}
            <div style={{ display: "flex", gap: 6 }}>
              <button onClick={() => setDirectiveDraft(null)} disabled={directiveBusy} style={{
                flex: 1, padding: "9px 0", fontFamily: "var(--nx-font-ui)", fontSize: 11, cursor: "pointer", borderRadius: 999,
                border: "1px solid #232327", background: "#050608", color: "#a1a1aa",
              }}>Dismiss</button>
              <button onClick={armDirective} disabled={directiveBusy} style={{
                flex: 2, padding: "9px 0", fontFamily: "var(--nx-font-ui)", fontSize: 11, fontWeight: "bold",
                cursor: directiveBusy ? "wait" : "pointer", borderRadius: 999,
                border: `1px solid ${live ? SIGNAL.watch : "#33333a"}`, background: live ? SIGNAL.watchBg : "#181b20",
                color: live ? SIGNAL.watch : "#ededf0",
              }}>{directiveBusy ? "Arming…" : live ? "▶ Arm live" : "▶ Arm (paper)"}</button>
            </div>
          </div>
        );
      })()}

      {/* ── DIRECTIVE: currently armed / live ────────────────────────────── */}
      {!directiveDraft && activeDirective && (activeDirective.status === "ARMED" || activeDirective.status === "LIVE") && (() => {
        const tk = bareTicker(activeDirective.symbol);
        const isLong = activeDirective.direction === "LONG";
        const armed = activeDirective.status === "ARMED";
        const num = (n?: number) => (n && n > 0 ? `$${n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 4 : 2 })}` : "—");
        return (
          <div style={{ ...agentCardStyle, borderColor: C.border, marginBottom: 12 }}>
            <div style={agentLabelStyle}>
              {"// "}DIRECTIVE <span style={{ color: armed ? "#d4d4d8" : "#ededf0" }}>{armed ? "◷ ARMED" : "● LIVE"}</span>
              <span style={{ color: "#a1a1aa" }}> — {armed
                ? (activeDirective.entryType === "LIMIT" ? `waiting for ${num(activeDirective.entryPrice)}` : "waiting to fill (next tick ~1 min)") + ". Nothing else opens while it waits"
                : "position open, managed by the agent"}</span>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 12, marginTop: 10, marginBottom: 10, fontFamily: "var(--nx-font-mono)" }}>
              <span style={{ fontSize: 16, color: "#fff", fontWeight: "bold" }}>{tk}</span>
              <span style={{ fontSize: 12, color: sideColor(activeDirective.direction), fontWeight: "bold" }}>{isLong ? <><LxArrowUp size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /><SideWords text={"LONG"} /></> : <><LxArrowDown size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /><SideWords text={"SHORT"} /></>}</span>
              {activeDirective.leverage ? <span style={{ fontSize: 11, color: "#a1a1aa" }}>{activeDirective.leverage}x</span> : null}
              {activeDirective.filledPrice ? <span style={{ fontSize: 11, color: "#ededf0" }}>filled {num(activeDirective.filledPrice)}</span> : null}
            </div>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", marginBottom: armed ? 12 : 0 }}>
              <span>entry {num(activeDirective.entryPrice)}</span>
              <span style={{ color: "#ededf0" }}>stop {num(activeDirective.stopLoss)}</span>
              <span style={{ color: "#ededf0" }}>tp1 {num(activeDirective.takeProfit1)}</span>
              {activeDirective.takeProfit2 ? <span style={{ color: "#ededf0" }}>tp2 {num(activeDirective.takeProfit2)}</span> : null}
            </div>
            {armed && (
              <button onClick={cancelDirective} disabled={directiveBusy} style={{
                padding: "7px 16px", fontFamily: "var(--nx-font-ui)", fontSize: 11.5, cursor: directiveBusy ? "wait" : "pointer",
                borderRadius: 999, border: "1px solid #33333a", background: "transparent", color: "#f7525f",
              }}>{directiveBusy ? "…" : "Cancel directive"}</button>
            )}
            {!armed && (
              <div style={{ fontSize: 10, color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", marginTop: 8 }}>
                To stop early, use the KILL switch below (closes the position).
              </div>
            )}
          </div>
        );
      })()}

      {/* ─── CONFIG TAB ──────────────────────────────────── */}
      {tab === "config" && (
        <div>
          {/* Live blueprint: the config in plain words + the worst 3-loss streak, from the form's own numbers. Facts and arithmetic only. */}
          <div style={{ ...agentCardStyle }}>
            <div style={agentLabelStyle}>AGENT BLUEPRINT <span style={{ color: C.text.fog }}>· what this config does</span></div>
            {blueprint.lines.map((l, i) => (
              <p key={i} style={{ margin: i === 0 ? "6px 0 0" : "4px 0 0", color: i === 0 ? C.text.bright : C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" }}>{l}</p>
            ))}
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.border}` }}>
              <div style={{ ...agentLabelStyle, fontSize: 9, marginBottom: 2 }}>WORST {blueprint.stress.streak}-LOSS STREAK</div>
              <div style={{ color: C.text.bright, fontFamily: "var(--nx-font-mono)", fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" }}>{blueprint.stress.line}</div>
              <div style={{ color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 11.5, lineHeight: 1.5, marginTop: 2 }}>{blueprint.stress.note}</div>
            </div>
          </div>
          {/* One-tap presets: each writes existing fields into the form; Custom lights up when any of them is hand-edited. */}
          <div role="group" aria-label="Agent presets" className="nx-agent-presets" style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: CHIP_SCROLL_GAP, marginBottom: 4, minWidth: 0 }}>
            {AGENT_PRESET_ORDER.map((key) => {
              const p = AGENT_PRESETS[key as keyof typeof AGENT_PRESETS];
              const on = activePreset === key;
              return (
                <button key={key} type="button" title={p.hint} aria-pressed={on} className={on ? "nx-pill-silver" : "nx-pill-dark"} onClick={() => tapPreset(key)} style={{
                  flexShrink: 0, minHeight: 36, padding: "0 14px", borderRadius: 9999, cursor: "pointer", whiteSpace: "nowrap",
                  fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: on ? 600 : 500,
                  color: on ? C.text.bright : C.text.fog,
                }}>{p.label}{on ? " ✓" : ""}<span className="nx-preset-hint">{p.hint}</span></button>
              );
            })}
            <span aria-current={activePreset === "custom" ? "true" : undefined} style={{
              flexShrink: 0, display: "inline-flex", alignItems: "center", minHeight: 36, padding: "0 14px", borderRadius: 9999, whiteSpace: "nowrap",
              fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: activePreset === "custom" ? 600 : 500,
              border: `1px dashed ${activePreset === "custom" ? C.text.bright : C.border}`, color: activePreset === "custom" ? C.text.bright : C.text.fog,
            }}>Custom{activePreset === "custom" ? " ✓" : ""}</span>
          </div>
          {/* Proof lives in the Lab's Proof tab now (borst 2026-12-11, #660): its `Paper →` is the one-tap paper run the Shelf's
              Clone made (/lab?tab=agent&paper=<read> → startPaper). So the Shelf block is gone from here, one link stays. */}
          <button type="button" className="nx-text-action"
            onClick={() => { try { window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "proof" } })); } catch { /* non-browser */ } }}
            style={{ display: "flex", alignItems: "center", minHeight: 36, padding: 0, background: "none", border: "none", cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 13, color: C.text.fog, textAlign: "left" }}>
            Browse every strategy and run one on paper in Proof <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
          </button>
          {/* ── Telegram trade alerts — Config only (moved out of History / Status) ── */}
          {walletAddress && (
            <div style={{ ...agentCardStyle, marginTop: 8, marginBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, fontWeight: 600, color: tgLinked ? C.text.bright : C.text.fog, flexShrink: 0 }}>
                  {tgLinked ? "✓ Telegram linked" : "Telegram alerts"}
                </span>
                <span style={{ ...agentHelperStyle, flex: 1, minWidth: 150 }}>
                  A DM on every open and close.
                </span>
                <TelegramLinkPanel wallet={walletAddress} linked={tgLinked} />
              </div>
            </div>
          )}
          {/* Quick-start (style + presets) is the ONBOARDING on-ramp — collapsed once the
              user has configured (has symbols), so the config opens on the essentials, not
              the onboarding. Open by default for a fresh, unconfigured agent. */}
          <Collapsible title="Quick start" subtitle="pick a style or load a preset" defaultOpen={!(config.symbols && config.symbols.length)} storageKey="nx_agent_quickstart">
          {/* ── TRADING STYLE — the friendly on-ramp: pick a horizon, get a tuned
              starting config. Day/Swing are the agent's honest home (hourly data +
              1-min cron + funding edge); scalping/position are intentionally absent. */}
          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>TRADING STYLE <span style={{ color: C.text.fog }}>· pick a horizon</span></div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              {(Object.keys(STYLE_PRESETS) as TradingStyle[]).map((k) => {
                const p = STYLE_PRESETS[k];
                const active = deriveStyle(config) === k;
                return (
                  <button key={k} type="button" onClick={() => {
                    setConfig((prev) => ({ ...stepOff(prev, PLAIN_CONFIG), ...p.config }));
                    setSuccess(`${p.label} style loaded. Review and Save below.`);
                    setTimeout(() => setSuccess(null), 5000);
                  }} className={active ? "nx-obsidian-card" : "nx-obsidian-card nx-obsidian-interactive"} style={{
                    flex: "1 1 200px", textAlign: "left", cursor: "pointer",
                    borderColor: active ? C.text.bright : undefined, borderRadius: 10, padding: "12px 14px",
                  }}>
                    <div style={{ color: active ? C.text.bright : C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 13.5, fontWeight: 600 }}>{p.label}{active ? " ✓" : ""}</div>
                    <div style={{ color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 12, marginTop: 4, lineHeight: 1.45 }}><SideWords text={p.blurb} /></div>
                  </button>
                );
              })}
            </div>
            <div style={{ color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 11, marginTop: 10, lineHeight: 1.5 }}><SideWords text={"The agent works day to swing. Scalping needs sub-minute data it doesn’t use. Position trading is buy-and-hold. Neither fits, so we don’t fake them."} /></div>
          </div>

          {/* Quick-start preset templates: crisp 2-line Obsidian Mercury grid (no mobile right-edge clipping).
              Loads into config for review; user still saves explicitly. PRO presets gated by isPro. */}
          <div style={agentCardStyle}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div style={{ ...agentLabelStyle, marginBottom: 0 }}>QUICK-START PRESETS <span style={{ color: C.text.fog }}>· load, review, save</span></div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button type="button" className="nx-pill-dark"
                  onClick={() => { try { window.dispatchEvent(new CustomEvent("nexus:lab-tab", { detail: { tab: "proof" } })); } catch { /* non-browser */ } }}
                  style={{ minHeight: 30, padding: "0 11px", fontFamily: "var(--nx-font-ui)", fontSize: 11.5, fontWeight: 600, color: C.text.fog }}>
                  Proof <LxArrowRight size="0.95em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", marginLeft: 3, flexShrink: 0 }} />
                </button>
                <button type="button" className="nx-pill-dark"
                  onClick={() => { try { window.dispatchEvent(new CustomEvent("nexus:assistant-open")); } catch { /* non-browser */ } }}
                  style={{ minHeight: 30, padding: "0 11px", fontFamily: "var(--nx-font-ui)", fontSize: 11.5, fontWeight: 600, color: C.text.bright }}>
                  Ask Nexus
                </button>
              </div>
            </div>
            <div className="nx-preset-grid" style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0, 1fr)" : "repeat(auto-fill, minmax(220px, 1fr))", gap: 8, marginTop: 10 }}>
              {STRATEGY_PRESETS.map((p) => {
                const locked = !!p.pro && !isPro;
                return (
                  <button key={p.id} type="button" title={locked ? "Advanced strategy — PRO" : p.blurb}
                    className="nx-obsidian-card nx-obsidian-interactive nx-preset-btn"
                    onClick={() => {
                      if (locked) { setProLock({ where: "preset", name: p.name }); return; }
                      setProLock(null);
                      // A preset is a whole strategy — it replaces the filter set (its own filters,
                      // if any, come back in via p.config), so nothing ungraded rides along.
                      setConfig((prev) => ({ ...stepOff(prev, PLAIN_CONFIG), ...EXPERIMENTAL_FILTERS_OFF, ...p.config }));
                      setSuccess(`Loaded "${p.name}" exactly. Filters reset to the preset's. Review and Save below.`);
                      setTimeout(() => setSuccess(null), 5000);
                    }}
                    style={{
                      width: "100%", minWidth: 0, textAlign: "left", cursor: "pointer",
                      borderRadius: 10, padding: "11px 12px",
                    }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8, minWidth: 0 }}>
                      <span style={{ fontSize: 13, color: locked ? C.text.fog : C.text.bright, fontFamily: "var(--nx-font-ui)", fontWeight: 600, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}{locked ? " ◆" : ""}</span>
                      <span style={{ fontSize: 9.5, color: p.tag.includes("EXPERIMENTAL") || p.tag.includes("LOSING") || p.tag.includes("WEAK") ? SIGNAL.watch : C.text.fog, fontFamily: "var(--nx-font-ui)", letterSpacing: "0.04em", flexShrink: 0, whiteSpace: "nowrap" }}>{p.pro ? "PRO" : p.tag.includes("PAPER") ? "Paper" : p.tag.charAt(0) + p.tag.slice(1).toLowerCase()}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: C.text.fog, fontFamily: "var(--nx-font-ui)", lineHeight: 1.45, marginTop: 4, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}><SideWords text={p.blurb} /></div>
                  </button>
                );
              })}
            </div>
            {proLock?.where === "preset" && <ProLockNote name={proLock.name} loading={subLoading} onClose={() => setProLock(null)} />}
          </div>
          </Collapsible>

          {/* Track record — surfaced before activation so users judge on real numbers.
              Live (Supabase) and Paper (state ledger) are kept strictly separate. */}
          {(config.mode === "PAPER" || (agentState?.paper_trades?.length ?? 0) > 0) && (
            <>
              {/* summary = the LIFETIME aggregate exec accrues at close; the trades prop is
                  the rolling last-50 window. The card shows lifetime totals + names the window. */}
              <AgentTrackRecord title="PAPER TRACK RECORD" accent="#d4d4d8" trades={agentState?.paper_trades ?? []} paper onReset={resetPaperRecord}
                resetAt={(agentState as unknown as { paper_reset_at?: number } | null)?.paper_reset_at ?? null}
                summary={paperSummary((agentState as unknown as { paper_agg?: unknown } | null)?.paper_agg ?? null)} />
              <PaperCostLine address={walletAddress} refreshKey={`${agentState?.paper_trades?.length ?? 0}:${agentState?.paper_trades?.[0]?.closed_at ?? ""}`} />
              <PaperBlotter trades={agentState?.paper_trades ?? []} currentNotional={(config.capitalPerTrade || 0) * (config.leverage || 1)} maxHoldHours={config.maxHoldHours ?? null} />
            </>
          )}

          {/* Live execution cost: shows once a live order has filled (nothing on paper to measure). */}
          <LiveSlippageLine slip={(agentState as { live_slip?: unknown } | null)?.live_slip} />

          {/* The user's own paper record (paperGraduation.mjs): from 30 trades it reads after fees and funding.
              It replaced READY TO GO LIVE?, which offered "Go autonomous" after 5 fee-free paper trades. */}
          {config.mode === "PAPER" && (
            <PaperRecordCard
              address={walletAddress}
              refreshKey={`${agentState?.paper_trades?.length ?? 0}:${agentState?.paper_trades?.[0]?.closed_at ?? ""}`}
              lifetimeTrades={(() => {
                const agg = (agentState as unknown as { paper_agg?: { trades?: number } } | null)?.paper_agg;
                const n = Number(agg?.trades);
                return Number.isFinite(n) && n > 0 ? n : (agentState?.paper_trades?.length ?? 0) || null;
              })()}
              trades={agentState?.paper_trades ?? []}
              stop={config}
              onAssisted={() => { setConfig({ ...config, mode: "ASSISTED" }); setSuccess("Mode → Assisted: the agent signals, you place each order. Review, then Update below."); setTimeout(() => setSuccess(null), 5000); }}
            />
          )}

          <AgentTrackRecord title="LIVE TRACK RECORD" accent="#a1a1aa" trades={trades} summary={standing?.stats ?? null} />

          {/* Onboarding (the key-status box moved into Notifications & Wallet) */}
          <AgentAccordion id="how" title="How the agent works" summary="order-only key · you set the limits · every trade goes on the record">
          <div style={{ ...agentCardStyle, borderColor: "#232327" }}>
            <div style={agentLabelStyle}>HOW THE AGENT WORKS</div>
            <p style={{ margin: "8px 0 0", color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 11, lineHeight: 1.6 }}>
              The agent is a disciplined operator of <strong style={{ color: "#d4d4d8" }}>your</strong> strategy — you choose the strategy and risk limits, it runs them tirelessly and <strong style={{ color: "#d4d4d8" }}>every trade goes on the public record</strong>. It doesn’t promise alpha; it proves what actually worked.
            </p>
            <ol style={{ margin: "8px 0 0", paddingLeft: 18, color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 11, lineHeight: 1.7 }}>
              <li>Live modes trade with your Nexus trading key: set it up in Settings, or when you go live. It places and closes orders only. It <strong style={{ color: "#d4d4d8" }}>cannot withdraw funds</strong>. Paper needs no key.</li>
              <li>Pick your symbols, risk params, and mode below.</li>
              <li><strong style={{ color: "#d4d4d8" }}>Assisted</strong> = the agent surfaces signals for you to place yourself. <strong style={{ color: "#d4d4d8" }}>Autonomous</strong> = it trades within your risk limits.</li>
              <li>Activate. Deactivate or KILL anytime. The record stays public either way.</li>
            </ol>
          </div>
          </AgentAccordion>

          <AgentAccordion id="universe" title="Universe & Mode" summary={universeSummary} defaultOpen>
          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>EXECUTION MODE</div>
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              {([
                { mode: "PAPER" as const,      color: "#d4d4d8", desc: "Simulated fills. No orders. No key." },
                { mode: "ASSISTED" as const,   color: "#ededf0", desc: "Agent drafts the trade. You review and deploy." },
                { mode: "AUTONOMOUS" as const, color: SIGNAL.watch, desc: "Agent executes automatically within your risk params" },
              ]).map(({ mode, color, desc }) => {
                const sel = config.mode === mode;
                return (
                  <button key={mode} onClick={() => setConfig({ ...config, mode })} style={{
                    flex: 1,
                    background: sel ? `${color}20` : "#050608",
                    border: `1px solid ${sel ? color : "#232327"}`,
                    borderRadius: 16, padding: "10px 8px", minWidth: 0, cursor: "pointer",
                    color: sel ? color : "#a1a1aa",
                    fontFamily: "var(--nx-font-ui)", fontSize: 12,
                  }}>
                    <div style={{ fontWeight: 600 }}>{mode[0] + mode.slice(1).toLowerCase()}</div>
                    <div style={{ fontSize: 10, lineHeight: 1.4, marginTop: 4 }}>{desc}</div>
                  </button>
                );
              })}
            </div>
            <DryRunMode config={config} onPick={setConfig} />
            {config.mode === "AUTONOMOUS" && (
              <div style={{ marginTop: 8, padding: 8, background: C.inset, border: `1px solid ${C.border}`, borderRadius: 12 }}>
                <span style={{ color: SIGNAL.watch, fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>
                  ⚠ Autonomous mode — Agent will execute trades using your Orderly trading key. Your wallet keys are never stored. The trading key can place orders but cannot withdraw funds. You can deactivate at any time.
                </span>
                <div style={{ marginTop: 6, fontFamily: "var(--nx-font-ui)", fontSize: 11, lineHeight: 1.5, color: C.text.fog }}>
                  Once a market goes flat, leftover resting exits there are cancelled automatically, yours included, so they can’t clip the next trade.
                </div>
              </div>
            )}
            {config.mode === "PAPER" && (
              <div style={{ marginTop: 8, padding: 8, background: "#181b20", border: "1px solid #d4d4d830", borderRadius: 12 }}>
                <span style={{ color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>
                  Paper mode. The agent runs its full strategy against live prices and places <strong>zero real orders</strong>. No key. Results go to a separate paper record below.
                </span>
              </div>
            )}
          </div>

          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>STRATEGY — SIGNAL MODE</div>
            {/* LEVEL_RECLAIM has no mode button: only its hidden setup link loads it (paper wallet, 2026-11-05). */}
            {config.signalMode === "LEVEL_RECLAIM" && (
              <div style={{ marginTop: 8, display: "inline-block", background: "#ededf015", border: "1px solid #ededf060", borderRadius: 12, padding: "4px 10px", color: "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 11 }}>
                {shortName("level_reclaim")} · as registered
              </div>
            )}
            {/* REGISTERED_READ has no mode button: the Proof tab’s “Paper →” loads it, any registered read on paper (2026-11-22). */}
            {config.signalMode === "REGISTERED_READ" && (
              <div style={{ marginTop: 8, display: "inline-block", background: "#ededf015", border: "1px solid #ededf060", borderRadius: 12, padding: "4px 10px", color: "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 11 }}>
                {config.read ? shortName(config.read) : "Registered read"} · as registered
              </div>
            )}
            {/* OI_DIV_4H has no mode button either: only its hidden setup link loads it (paper wallet, 2026-11-13). */}
            {config.signalMode === "OI_DIV_4H" && (
              <div style={{ marginTop: 8, display: "inline-block", background: "#ededf015", border: "1px solid #ededf060", borderRadius: 12, padding: "4px 10px", color: "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 11 }}>
                {shortName("oi_div_reversal_4h")} · as registered
              </div>
            )}
            <div className="nx-mode-grid" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
              {([
                { v: "CONFLUENCE", label: "Confluence", hint: "Funding and OI must agree. Strictest filter. Fewest entries." },
                { v: "FUNDING_ONLY", label: "Funding", hint: "Fade funding extremes only" },
                { v: "OI_ONLY", label: "OI divergence", hint: "Open-interest divergence only" },
                { v: "MOMENTUM", label: "Momentum", hint: "Trade with the move (trend-follow)" },
                { v: "MEAN_REVERSION", label: "Mean reversion", hint: "Fade the move (buy dip / sell rip)" },
                { v: "BASIS_FADE", label: "Basis fade", hint: "Fade an extreme spot-perp basis. Experimental." },
              ] as const).map(({ v, label, hint }) => {
                const sel = (config.signalMode ?? "FUNDING_ONLY") === v;
                const locked = isProStrategy(v) && !isPro;
                return (
                  <button key={v} className="nx-mode-btn" title={locked ? "Advanced strategy — PRO" : hint}
                    onClick={() => { if (locked) { setProLock({ where: "mode", name: label }); return; } setProLock(null); setConfig({ ...stepOff(config, PLAIN_CONFIG), signalMode: v }); }}
                    style={{
                    background: sel ? "#ededf015" : "#050608",
                    border: `1px solid ${sel ? "#ededf060" : "#232327"}`,
                    borderRadius: 999, padding: "4px 10px", cursor: "pointer",
                    color: locked ? "#a1a1aa" : sel ? "#ededf0" : "#a1a1aa",
                    fontFamily: "var(--nx-font-ui)", fontSize: 11,
                  }}>{label}{locked ? " ◆" : ""}</button>
                );
              })}
            </div>
            {proLock?.where === "mode" && <ProLockNote name={proLock.name} loading={subLoading} onClose={() => setProLock(null)} />}
            <div style={{ ...agentHelperStyle, marginTop: 8 }}>
              <SideWords text={({
                CONFLUENCE: "Strictest filter. Acts only when the crowd is offside two ways at once: paying to hold one side (funding) and piling into it (open interest). Fewest trades.",
                FUNDING_ONLY: "Acts when traders pay an extreme rate to hold one side. The agent fades the crowded book. More trades than Confluence.",
                OI_ONLY: "Acts on open interest alone. A fast pile-in of new positions. Funding ignored.",
                MOMENTUM: "Trades with a price move once it clears your threshold. Noisy on small moves. Test on paper first.",
                MEAN_REVERSION: "Fades a sharp move once it clears your threshold. Bets it snaps back. Test on paper first.",
                LEVEL_RECLAIM: `The registered ${shortName("level_reclaim")} read: price sweeps the prior UTC day’s high or low by 0.4× the H4 ATR and closes back inside within 6h; it fades the sweep. Traded on the house exit only (stop 1.2× H4 ATR, target 1.5×, 168h). Paper & Dry run only. Pick another mode above to leave it.`,
                REGISTERED_READ: `A registered read from the Proof tab, traded at its exact rule by the scoreboard’s own code, on its house exit only (stop 1.2× H4 ATR, target 1.5×, 168h, unless the strategy has its own). ${paperAndDryOnly(config) ? "Paper & Dry run only for now." : "Runs on Paper, Dry run, Assisted and Live."} Its record is on the Proof tab. Pick another mode above to leave it.`,
                OI_DIV_4H: `The registered ${shortName("oi_div_reversal_4h")} read: a 4h move at or above its own 90th percentile of the last 30 days while open interest fell at least 2% over the same 4h; it fades the move. 12h cooldown per coin. Traded on the house exit only (stop 1.2× H4 ATR, target 1.5×, 168h). Paper & Dry run only. Pick another mode above to leave it.`,
                BASIS_FADE: "Fades an extreme spot-perp basis: a perp trading far above spot is froth (short it), far below is capitulation (long it). Extreme is measured against this market's own last week, not a fixed number. The scoreboard rates the read, not a strategy. Entries, exits and fees are untested. Experimental. Test on paper first.",
              } as Record<string, string>)[config.signalMode ?? "FUNDING_ONLY"]} />
            </div>
          </div>

          {/* Basis STACK — only meaningful on BASIS_FADE. Take the fade only when a second,
              harder-to-arb read agrees in the SAME hour — the scoreboard's basis_x_cvd /
              basis_x_smart intersections (shared rules: app/lib/basisStack.mjs, parity-tested). */}
          {config.signalMode === "BASIS_FADE" && (
            <div style={agentCardStyle}>
              <div style={agentLabelStyle}>CONFIRM THE FADE <span style={{ color: "#a1a1aa" }}>— the basis stack</span></div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                {([
                  { v: undefined, label: "Off", hint: "Plain basis fade. Trade every extreme." },
                  { v: "CVD" as const, label: "CVD", hint: "Only when aggressor flow in the same hour diverges the same way (price up on net selling → short; down on net buying → long). Measured as Basis extreme × CVD divergence." },
                  { v: "SMART" as const, label: "Smart money", hint: "Only when the tracked smart-money wallets lean the same side in the same hour. Measured as Basis extreme × smart money agrees. Unvalidated — test on paper first." },
                  { v: "LIQ" as const, label: "Liq flush", hint: "Only when a same-hour liquidation cascade reverts to the same side (longs flushed → long, shorts squeezed → short). Measured as Basis extreme × liq-flush timing. Unvalidated — test on paper first." },
                ]).map((o) => {
                  const on = (config.basisConfirm ?? undefined) === o.v;
                  return (
                    <button key={o.label} title={o.hint} onClick={() => setConfig({ ...config, basisConfirm: o.v })} style={{
                      flex: "1 1 90px", cursor: "pointer", fontFamily: "var(--nx-font-ui)", fontSize: 11, fontWeight: 600,
                      padding: "8px 10px", borderRadius: 999, background: on ? "#ededf010" : "#050608",
                      border: `1px solid ${on ? "#ededf0" : "#232327"}`, color: on ? "#ededf0" : "#a1a1aa",
                    }}>{o.label}{on ? " ✓" : ""}</button>
                  );
                })}
              </div>
              <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 11, lineHeight: 1.5, marginTop: 8 }}>
                {config.basisConfirm === "CVD"
                  ? "Weak data feed: its order flow is only the last 100 trades each hour. Takes the basis fade only when that flow agrees. Rarer entries. When it sits out, the status says why."
                  : config.basisConfirm === "SMART"
                    ? "Takes the basis fade only when the same-hour smart-money lean agrees. Rarer entries. When it sits out, the status says why. Unvalidated — test on paper first."
                    : config.basisConfirm === "LIQ"
                    ? "Takes the basis fade only when a same-hour liquidation cascade reverts the same way. Rarer entries. When it sits out, the status says why. Unvalidated — test on paper first."
                    : "Off. The plain basis fade. Pick a confirm to trade only the stacked reads the scoreboard measures."}
              </div>
            </div>
          )}

          {/* Filters & conditioning: Invert signal + Min vol (4 dead entry filters pruned per #1064).
              Legacy saved fields stay intact on load/save until the user clicks Clear. */}
          <Collapsible title="Filters & conditioning" subtitle="experimental · validate on Test / Sweep first"
            defaultOpen={!!(config.invertSignal || config.respectRegime || config.respectSmartMoney || config.volScaledStops || (config.exitContract && !onDefaultStrategy(config)) || (config.tradeSessions && config.tradeSessions.length) || config.minVolAtrPct || config.maxVolAtrPct)}
            storageKey="nx_agent_filters">
          {/* Opt-in INVERT — the "fade your own signal" lever. An inverted rule is a NEW rule: it is tested
              before it is trusted (CLAUDE.md: BELOW_RANDOM is never a licence to invert). */}
          <AgentToggleCard
            label="INVERT SIGNAL — trade the opposite side"
            description={<><SideWords text={"Flip every entry. Short when the signal says long, and the reverse. A config that loses is not a fade that wins: the inverted rule is a new rule. "} /><b style={{ color: "#ededf0" }}>Test it first:</b> run Test / Sweep with this on and compare the net R against it off. Off by default.</>}
            on={!!config.invertSignal}
            onToggle={() => setConfig({ ...config, invertSignal: !config.invertSignal })}
          />

          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>MIN VOL — ATR% / 1H</div>
            <div style={{ marginTop: 6 }}>
              <NumberField value={config.minVolAtrPct ?? 0} onCommit={(v) => setConfig({ ...config, minVolAtrPct: v > 0 ? v : undefined })} min={0} max={5} step={0.1} />
            </div>
            <div style={{ ...agentHelperStyle, marginTop: 6, fontSize: 11.5, color: C.text.fog }}>
              0 = off. Skips calm hours; passed early tests on volatile moves, still measuring across up-markets.
            </div>
          </div>

          {(() => {
            const legacyActive = [
              config.respectRegime ? "Market tape" : null,
              config.respectSmartMoney ? "Smart-money" : null,
              Array.isArray(config.tradeSessions) && config.tradeSessions.length ? `Sessions (${config.tradeSessions.join(", ")})` : null,
              (config.maxVolAtrPct ?? 0) > 0 ? `Max vol (${config.maxVolAtrPct}%)` : null,
            ].filter(Boolean) as string[];
            if (!legacyActive.length) return null;
            return (
              <div role="status" style={{ ...agentCardStyle, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", padding: "12px 14px" }}>
                <span style={{ ...agentHelperStyle, fontSize: 11.5, color: C.text.fog, flex: 1, minWidth: 180 }}>
                  Legacy filter{legacyActive.length === 1 ? "" : "s"} active: <span style={{ color: C.text.fog }}>{legacyActive.join(" · ")}</span>. Saved configs keep working; click Clear to turn {legacyActive.length === 1 ? "it" : "them"} off.
                </span>
                <button type="button" className="nx-pill-dark" onClick={() => setConfig({ ...config, respectRegime: false, respectSmartMoney: false, tradeSessions: undefined, maxVolAtrPct: undefined })}
                  style={{ minHeight: 36, padding: "0 14px", fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.bright, cursor: "pointer", flexShrink: 0 }}>
                  Clear
                </button>
              </div>
            );
          })()}

          <AgentToggleCard
            label="VOLATILITY-SCALED STOPS"
            description={<>Sizes TP/SL to each symbol&apos;s recent ATR instead of a flat %. A high-vol coin isn&apos;t noise-stopped. A calm one isn&apos;t over-given. Keeps your R:R. Test on paper first.</>}
            on={!!config.volScaledStops}
            onToggle={() => setConfig({ ...config, volScaledStops: !config.volScaledStops })}
          />

          {/* The scoreboard's graded exit (R contract), traded on PAPER. Turning it on sets the whole
              contract at once (168h hold, no ladder/trail/breakeven/DCA/vol-scaled) and moves a live mode to PAPER:
              live, exec and lab-api take it only on a registered read (app/lib/gradedExit.mjs). */}
          <AgentToggleCard
            label="HOUSE EXIT"
            description={<>The exit the scoreboard measures every read with. Stop = 1.2× the coin&apos;s 4-hour ATR, so it is wider on volatile coins. Target = 1.5× the stop. Holds up to 7 days. No 3% stop cap, so it runs live only on a strategy from the Proof tab. Turning it on moves a live mode to Paper and replaces your TP / SL / hold.</>}
            on={!!config.exitContract}
            onToggle={() => setConfig(config.exitContract
              ? { ...config, exitContract: undefined, riskPerTradeUsd: undefined, maxDailyLossR: undefined }
              : { ...config, exitContract: "R_CONTRACT", mode: placesNoOrders(config.mode) ? config.mode : "PAPER", maxHoldHours: 168, volScaledStops: false, takeProfits: undefined, trailingStopPct: undefined, breakevenTriggerPct: undefined, dcaEnabled: false })}
          />
          {config.exitContract === "R_CONTRACT_WIDE" ? (
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", margin: "-4px 0 10px" }}>This config trades the wide stop: 2.0× the 4-hour ATR, same 1.5R target and 7-day hold. Paper and Dry run only, never live.</div>
          ) : null}
          {config.exitContract === "R_CONTRACT_SNAP" ? (
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", margin: "-4px 0 10px" }}>This config trades the snap exit: the same stop, a 0.75R target and a 24-hour hold. It needs about 57% wins to break even.</div>
          ) : null}
          {config.exitContract === "R_CONTRACT_TREND" ? (
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", margin: "-4px 0 10px" }}>This config trades the trend exit: a stop at 5× the 4-hour ATR and no target. It closes when the daily trend turns or after 7 days, and opens again while the trend holds. Paper and Dry run only for now.</div>
          ) : null}
          {config.exitContract === "R_CONTRACT_RUNNER" ? (
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#a1a1aa", margin: "-4px 0 10px" }}>This config trades the runner exit: the same stop, half off at 2R with the stop then at break-even, the rest at 5R or after 7 days. Paper and Dry run only for now.</div>
          ) : null}
          {(() => {
            const why = gradedExitRefusal(config, placesNoOrders(config.mode));
            return why ? <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: SIGNAL.watch, margin: "-4px 0 10px" }}>House exit can&apos;t run: {why}.</div> : null;
          })()}
          {/* Fixed-risk sizing (app/lib/riskSizing.mjs): PAPER + graded exit only. Notional = this many dollars ÷
              the trade's own graded stop, so a stop-out loses the same dollars on every coin. CAPITAL / TRADE stays
              the margin ceiling. 0 = off (size by margin, as before). */}
          {config.exitContract ? (
            <div style={{ ...agentCardStyle, marginTop: -4 }}>
              <div style={{ ...agentLabelStyle, fontSize: 9 }}>FIXED RISK / TRADE · PAPER & DRY RUN ONLY</div>
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6 }}>
                <NumberField
                  value={Number(config.riskPerTradeUsd ?? 0)}
                  min={0} max={RISK_PER_TRADE_MAX_USD} step={1}
                  onCommit={(n) => setConfig({ ...config, riskPerTradeUsd: n > 0 ? n : undefined, ...(n > 0 ? {} : { maxDailyLossR: undefined }) })}
                />
                <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>USDC lost at the stop (0 = off)</span>
              </div>
              <div style={{ ...agentHelperStyle, marginTop: 6 }}>
                Sizes each trade from its own house stop, so a stop-out costs the same dollars on BTC as on WLD. {config.exitContract === "R_CONTRACT_TREND" ? "A win has no fixed size." : `A win at the target pays ${config.exitContract === "R_CONTRACT_SNAP" ? "0.75" : config.exitContract === "R_CONTRACT_RUNNER" ? "1 to 3.5" : "1.5"}× that.`} Capital per trade caps the margin.
              </div>
              {(() => {
                const why = riskSizingRefusal(config, placesNoOrders(config.mode));
                return why ? <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: SIGNAL.watch, marginTop: 6 }}>Fixed risk can&apos;t run: {why}.</div> : null;
              })()}
            </div>
          ) : null}
          </Collapsible>

          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>WATCHLIST — SELECT SYMBOLS</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
              {AVAILABLE_SYMBOLS.map((sym) => {
                const selected = config.symbols.includes(sym);
                const label = bareTicker(sym);
                return (
                  <button key={sym} onClick={() => {
                    setConfig({
                      ...config,
                      symbols: selected
                        ? config.symbols.filter((s) => s !== sym)
                        : [...config.symbols, sym],
                    });
                  }} style={{
                    background: selected ? "#ededf015" : "#050608",
                    border: `1px solid ${selected ? "#ededf060" : "#232327"}`,
                    borderRadius: 999, padding: "4px 10px", cursor: "pointer",
                    color: selected ? "#ededf0" : "#a1a1aa",
                    fontFamily: "var(--nx-font-ui)", fontSize: 11,
                  }}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>SIGNAL THRESHOLDS</div>
            {paramGrid(["fundingThreshold", "fundingPercentileMin", "oiChangeThreshold", "priceChangeThreshold"])}
          </div>
          </AgentAccordion>

          <AgentAccordion id="exit" title="Exit Contract & Sizing" summary={exitSummary}>
          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>EXIT & SIZING</div>
            {paramGrid(["leverage", "capitalPerTrade", "tpPercent", "slPercent", "maxHoldHours"], true)}
            <div style={{ ...agentHelperStyle, marginTop: 10 }}>
              Entry settings (mode, thresholds, symbols, leverage, capital) apply to your next trade.
              <br />
              TP, SL, and max hold apply live — changing them adjusts an open position immediately.
            </div>
          </div>

          {/* Vol-target size and DCA were cut (#1070). Saved values stay intact on load/save until Clear. 0 / false
              is off everywhere (exec gates on > 0), and it survives JSON where undefined would be dropped. */}
          {(() => {
            const legacy = [
              (config.volTargetPct ?? 0) > 0 ? `Vol-target size (${config.volTargetPct}%)` : null,
              config.dcaEnabled ? "DCA" : null,
            ].filter(Boolean) as string[];
            if (!legacy.length) return null;
            return (
              <div role="status" style={{ ...agentCardStyle, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", padding: "12px 14px" }}>
                <span style={{ ...agentHelperStyle, fontSize: 11.5, color: C.text.fog, flex: 1, minWidth: 180 }}>
                  Legacy sizing active: <span style={{ color: C.text.fog }}>{legacy.join(" · ")}</span>. Saved configs keep working; click Clear, then save, to turn {legacy.length === 1 ? "it" : "them"} off.
                </span>
                <button type="button" className="nx-pill-dark" onClick={() => setConfig({ ...config, volTargetPct: 0, dcaEnabled: false })}
                  style={{ minHeight: 36, padding: "0 14px", fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.bright, cursor: "pointer", flexShrink: 0 }}>
                  Clear
                </button>
              </div>
            );
          })()}

          {/* Advanced config — power-user surfaces (scale-out exits,
              external webhooks) collapsed by default so the core "set style → pick
              mode → activate" flow stays clean. The agent runs on the defaults;
              open this only to hand-tune. */}
          {(() => {
            const advancedActive = (Array.isArray(config.takeProfits) && config.takeProfits.length > 1)
              || (config.trailingStopPct ?? 0) > 0 || (config.breakevenTriggerPct ?? 0) > 0
              || webhookEnabled;
            return (
              <div style={{ display: "flex", justifyContent: "center", margin: "4px 0 8px" }}>
                <button onClick={() => setAdvancedPick(!showAdvanced)} style={{
                  fontFamily: "var(--nx-font-ui)", fontSize: 11.5,
                  padding: "7px 16px", borderRadius: 999, cursor: "pointer",
                  background: showAdvanced || advancedActive ? "#ededf015" : "transparent",
                  border: `1px solid ${showAdvanced || advancedActive ? "#ededf0" : "#232327"}`,
                  color: showAdvanced || advancedActive ? "#ededf0" : "#a1a1aa",
                }}>{showAdvanced ? "▾ Hide advanced settings" : advancedActive ? "▸ Advanced settings · on · scale-out, webhooks" : "▸ Advanced settings · scale-out, webhooks"}</button>
              </div>
            );
          })()}
          {showAdvanced && (<>
          {/* ── ADVANCED EXITS — multi-level take-profit + trailing stop ── */}
          {(() => {
            const tps = config.takeProfits;
            const scaleOut = Array.isArray(tps) && tps.length > 1;
            const ladder = scaleOut ? tps! : [
              { pct: config.tpPercent, sizePct: 50 },
              { pct: Math.round(config.tpPercent * 1.8 * 4) / 4, sizePct: 50 },
            ];
            const setTp = (i: number, field: "pct" | "sizePct", val: number) => {
              const next = ladder.map((t) => ({ ...t }));
              next[i] = { ...next[i], [field]: val };
              // keep sizes summing to 100 across the two legs
              if (field === "sizePct") next[i === 0 ? 1 : 0].sizePct = Math.max(0, 100 - val);
              setConfig({ ...config, takeProfits: next, tpPercent: next[0].pct });
            };
            const toggleScaleOut = () => setConfig(scaleOut
              ? { ...config, takeProfits: undefined }
              : { ...config, takeProfits: ladder });
            return (
              <div style={agentCardStyle}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <div style={agentLabelStyle}>ADVANCED EXITS</div>
                  <button onClick={toggleScaleOut} style={{
                    fontFamily: "var(--nx-font-ui)", fontSize: 11.5, padding: "4px 12px", borderRadius: 999, cursor: "pointer",
                    background: scaleOut ? "#ededf015" : "#050608",
                    border: `1px solid ${scaleOut ? "#ededf0" : "#232327"}`,
                    color: scaleOut ? "#ededf0" : "#a1a1aa",
                  }}>
                    Scale-out {scaleOut ? "on" : "off"}
                  </button>
                </div>

                {scaleOut && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginTop: 10 }}>
                    {ladder.slice(0, 2).map((leg, i) => (
                      <div key={i} style={{ display: "flex", gap: 10 }}>
                        <div style={{ flex: 1 }}>
                          <div style={{ ...agentLabelStyle, fontSize: 9 }}>TP{i + 1} TARGET</div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <NumberField value={leg.pct} min={0.25} max={20} step={0.25} onCommit={(n) => setTp(i, "pct", n)} />
                            <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>%</span>
                          </div>
                        </div>
                        <div style={{ flex: 1 }}>
                          <div style={{ ...agentLabelStyle, fontSize: 9 }}>TP{i + 1} SIZE</div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <NumberField value={leg.sizePct} min={5} max={95} step={5} onCommit={(n) => setTp(i, "sizePct", n)} />
                            <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>%</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginTop: 12 }}>
                  <div>
                    <div style={{ ...agentLabelStyle, fontSize: 9 }}>TRAILING STOP</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <NumberField value={config.trailingStopPct ?? 0} min={0} max={5} step={0.1} onCommit={(n) => setConfig({ ...config, trailingStopPct: n })} />
                      <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>% below peak (0 = off)</span>
                    </div>
                  </div>
                  <div>
                    <div style={{ ...agentLabelStyle, fontSize: 9 }}>BREAKEVEN STOP</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <NumberField value={config.breakevenTriggerPct ?? 0} min={0} max={10} step={0.1} onCommit={(n) => setConfig({ ...config, breakevenTriggerPct: n })} />
                      <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>% in profit arms it (0 = off)</span>
                    </div>
                  </div>
                  {(config.breakevenTriggerPct ?? 0) > 0 && (
                    <div>
                      <div style={{ ...agentLabelStyle, fontSize: 9 }}>BREAKEVEN BUFFER</div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <NumberField value={config.breakevenBufferPct ?? 0} min={0} max={2} step={0.05} onCommit={(n) => setConfig({ ...config, breakevenBufferPct: n })} />
                        <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>% above entry the stop locks to</span>
                      </div>
                    </div>
                  )}
                </div>

                <div style={{ ...agentHelperStyle, marginTop: 10 }}>
                  {scaleOut
                    ? "Scale-out takes partial profit at TP1 and runs the rest to TP2. Each slice is booked on its own."
                    : "Single take-profit at the take-profit % above. Scale-out banks partial profit early."}
                  {(config.trailingStopPct ?? 0) > 0 && " Trailing stop arms at TP1 and locks gains as price runs."}
                  {(config.breakevenTriggerPct ?? 0) > 0 && ` Breakeven stop arms at +${config.breakevenTriggerPct}% and moves the stop loss to +${config.breakevenBufferPct ?? 0}%. Once armed, the trade can't close at a real loss.`}
                </div>
              </div>
            );
          })()}

          </>)}
          </AgentAccordion>

          <AgentAccordion id="limits" title="Risk Limits & Cooldowns" summary={limitsSummary}>
          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>DAILY CAPS</div>
            {paramGrid(["maxTradesPerDay", "maxDailyLossUsdc"])}
          </div>
          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>RISK SUMMARY</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 12, marginTop: 8 }}>
              {[
                { label: "NOTIONAL / TRADE", value: `$${(config.capitalPerTrade * config.leverage).toFixed(0)}` },
                { label: "MAX RISK / TRADE", value: `$${(config.capitalPerTrade * (config.slPercent / 100) * config.leverage).toFixed(2)}` },
                { label: "R:R RATIO", value: `${(config.tpPercent / config.slPercent).toFixed(1)}:1` },
                { label: "MAX DAILY EXPOSURE", value: `$${(config.capitalPerTrade * config.leverage * config.maxTradesPerDay).toFixed(0)}` },
              ].map(({ label, value }) => (
                <div key={label}>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>{label}</div>
                  <div style={{ color: "#f4f4f5", fontFamily: "var(--nx-font-mono)", fontSize: 16, fontWeight: 600 }}>{value}</div>
                </div>
              ))}
            </div>
          </div>
          </AgentAccordion>

          <AgentAccordion id="breakers" title="Circuit breakers" summary={breakersSummary}>
            <AgentBreakers config={config} onChange={(patch) => setConfig((prev) => ({ ...prev, ...patch }))} />
          </AgentAccordion>

          <AgentAccordion id="notify" title="Notifications & Wallet" summary={notifySummary}>
            <div style={{
              marginBottom: 10, padding: "8px 10px", borderRadius: 12,
              background: "#181b20", border: "1px solid #33333a",
              fontFamily: "var(--nx-font-mono)", fontSize: 11, color: "#ededf0",
            }}>
              Live trading uses your Nexus trading key: Settings → Trading key. Sealed on the server, 30 days, places and closes orders only, never withdraws.
            </div>
          {!showAdvanced && (
            <div style={{ color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 12.5, lineHeight: 1.5 }}>
              Signal webhook and operator callbacks sit under Advanced settings above.
            </div>
          )}
          {showAdvanced && (<>
          {/* ── SIGNAL WEBHOOK — TradingView / external signal → your agent (PRO) ── */}
          <div style={agentCardStyle}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div style={agentLabelStyle}>SIGNAL WEBHOOK</div>
              <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#ededf0", border: "1px solid #33333a", borderRadius: 999, padding: "2px 8px" }}>◆ PRO</span>
            </div>
            {!isPro ? (
              <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 11, marginTop: 10, lineHeight: 1.5 }}>
                Route TradingView (or any external) alerts straight to your agent — it executes them through the same guardrails and public-price tracking. A Nexus PRO feature: hold ARCHITECT-tier $NEXUS or subscribe.
              </div>
            ) : !webhookEnabled ? (
              <div style={{ marginTop: 10 }}>
                <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 11, lineHeight: 1.5, marginBottom: 10 }}>
                  Generate a private webhook URL. Point a TradingView alert (or any system) at it and your agent trades the signal in its current mode — {config.mode === "PAPER" ? "simulated on paper" : isDryRunMode(config.mode) ? "checked in the Dry run, nothing sent" : config.mode === "ASSISTED" ? "queued for review in Assisted" : "executed live in Autonomous"}.
                </div>
                <button onClick={() => manageWebhook("enable")} disabled={saving} className="nx-pill-dark" style={{ ...btnPrimary, opacity: saving ? 0.5 : 1 }}>
                  ENABLE WEBHOOK
                </button>
              </div>
            ) : (
              <div style={{ marginTop: 10 }}>
                {webhookInfo ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div>
                      <div style={{ ...agentLabelStyle, fontSize: 9 }}>WEBHOOK URL (secret — keep private)</div>
                      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                        <code style={{ flex: 1, minWidth: 0, overflowX: "auto", whiteSpace: "nowrap", color: "#ededf0", background: "#050608", border: "1px solid #232327", borderRadius: 12, padding: "6px 8px", fontSize: 11 }}>{webhookInfo.url}</code>
                        <button onClick={() => navigator.clipboard?.writeText(webhookInfo.url)} style={{ ...navBtnStyle, fontSize: 9, padding: "5px 10px" }}>COPY</button>
                      </div>
                    </div>
                    <div>
                      <div style={{ ...agentLabelStyle, fontSize: 9 }}>ALERT MESSAGE (paste into TradingView)</div>
                      <code style={{ display: "block", color: "#d4d4d8", background: "#050608", border: "1px solid #232327", borderRadius: 12, padding: "8px", fontSize: 10, whiteSpace: "pre-wrap", lineHeight: 1.5 }}>
                        {`{ "action": "BUY", "symbol": "BTC", "passphrase": "${webhookInfo.passphrase}" }`}
                      </code>
                      <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 9, marginTop: 6, lineHeight: 1.5 }}><SideWords text={"action = BUY (long) · SELL (short) · CLOSE (flatten). symbol = any perp (BTC, ETH, SOL…). Webhook signals bypass the cooldown; while a position is open, a new OPEN is ignored (no stacking)."} /></div>
                    </div>
                  </div>
                ) : (
                  <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 11, lineHeight: 1.5 }}>
                    Webhook is enabled, but the secret URL is only shown on this device when created. Rotate to reveal a fresh URL (this revokes the old one).
                  </div>
                )}
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <button onClick={() => manageWebhook("rotate")} disabled={saving} style={{ ...navBtnStyle, fontSize: 10, padding: "6px 14px", opacity: saving ? 0.5 : 1 }}>ROTATE URL</button>
                  <button onClick={() => manageWebhook("disable")} disabled={saving} style={{ ...navBtnStyle, fontSize: 10, padding: "6px 14px", color: "#a1a1aa", borderColor: "#33333a", opacity: saving ? 0.5 : 1 }}>DISABLE</button>
                </div>
              </div>
            )}
          </div>

          {/* ── OPERATOR · PRO — portfolio delta cap + execution push callbacks.
              Same 100M-$NEXUS gate as strategies/DCA; saved via the config path and
              enforced in the executor (delta cap rejects over-exposed entries; the
              callback fires an HMAC-signed POST on each fill/close). ── */}
          <div style={agentCardStyle}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div style={agentLabelStyle}>OPERATOR</div>
              <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#ededf0", border: "1px solid #33333a", borderRadius: 999, padding: "2px 8px" }}>◆ PRO</span>
            </div>
            {!isPro ? (
              <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 11, marginTop: 10, lineHeight: 1.5 }}>
                A portfolio-wide directional risk cap + execution push callbacks — your agent POSTs a signed event the moment a fill or close lands, so you never poll. A Nexus PRO feature: hold ARCHITECT-tier $NEXUS or subscribe.
              </div>
            ) : (
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 14 }}>
                {/* Portfolio delta cap */}
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>PORTFOLIO DELTA CAP</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <NumberField
                      value={config.maxPortfolioDeltaUsd ?? 0}
                      min={0} max={1000000} step={100}
                      onCommit={(n) => setConfig({ ...config, maxPortfolioDeltaUsd: n })}
                    />
                    <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>USD net (0 = off)</span>
                  </div>
                  <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 9, marginTop: 6, lineHeight: 1.5 }}>
                    Caps total signed notional across ALL open positions on the account. A new entry that would push net directional exposure past this is rejected; a trade that reduces exposure always passes.
                  </div>
                </div>
                {/* Execution push callbacks */}
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>EXECUTION CALLBACK URL (https)</div>
                  <input
                    value={config.callbackUrl ?? ""}
                    onChange={(e) => setConfig({ ...config, callbackUrl: e.target.value.trim() })}
                    placeholder={callbackSaved ? "saved · type a new URL to replace it" : "https://your-endpoint.example/nexus"}
                    spellCheck={false} autoCapitalize="off" autoCorrect="off"
                    style={{ ...agentInputStyle, width: "100%", boxSizing: "border-box" }}
                  />
                  <div style={{ ...agentLabelStyle, fontSize: 9, marginTop: 8 }}>WEBHOOK SECRET (≥16 chars — HMAC-signs each callback)</div>
                  <input
                    value={config.webhookSecret ?? ""}
                    onChange={(e) => setConfig({ ...config, webhookSecret: e.target.value })}
                    placeholder={callbackSaved ? "saved · never shown again" : "a long random string"}
                    spellCheck={false} autoCapitalize="off" autoCorrect="off"
                    style={{ ...agentInputStyle, width: "100%", boxSizing: "border-box" }}
                  />
                  <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 9, marginTop: 6, lineHeight: 1.5 }}>
                    The agent POSTs an HMAC-SHA256-signed JSON body (header <code>X-Nexus-Signature: sha256=…</code>) on ENTRY · DCA_ADD · PARTIAL_TP · CLOSE — within-tick, one retry. Verify the signature with your secret before trusting a payload.
                  </div>
                </div>
                {callbackSaved && (
                  <button type="button" onClick={() => setConfig({ ...config, callbackUrl: "", webhookSecret: undefined })}
                    className="nx-pill-dark" style={{ ...btnGhost, alignSelf: "flex-start" }}>
                    Turn callbacks off
                  </button>
                )}
                <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 9, lineHeight: 1.5 }}>
                  Changes apply on SAVE CONFIG below.
                </div>
              </div>
            )}
          </div>
          </>)}
          </AgentAccordion>

          <AgentBacktestCard
            isPro={isPro} config={config}
            backtest={backtest} backtesting={backtesting}
            sweep={sweep} sweeping={sweeping}
            validation={validation} validating={validating}
            runConfigBacktest={runConfigBacktest} runConfigSweep={runConfigSweep}
            runValidation={runValidation} applySweepConfig={applySweepConfig}
          />
          <AgentStrategyLibrary
            stratName={stratName} setStratName={setStratName} saving={saving}
            strategies={strategies} saveStrategy={saveStrategy} loadStrategy={loadStrategy}
            deleteStrategy={deleteStrategy} togglePublish={togglePublish}
            community={community} communityStyle={communityStyle}
            loadCommunity={loadCommunity} copyStrategy={copyStrategy}
          />

          {!isActive && (
            <div style={{ marginTop: 16, padding: "8px 10px", borderRadius: 12, background: "#050608", border: "1px solid #232327" }}>
              <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 10, color: "#a1a1aa", lineHeight: 1.6 }}>
                {isDryRunMode(config.mode) ? DRY_RUN_NOTE : config.mode === "PAPER"
                  ? <>Paper is fully simulated. <strong style={{ color: "#a1a1aa" }}>No key stored. No orders placed. No funds at risk.</strong> Activate to start a paper record against live prices.</>
                  : <>Activating stores your order-only Orderly key, encrypted, so the agent can trade for you. It <strong style={{ color: "#a1a1aa" }}>cannot withdraw or transfer funds</strong>. Trading is risky. Only deploy what you can afford to lose. Deactivate anytime.</>}
              </span>
            </div>
          )}

          {(() => {
            // After going live: what the first live order is doing (liveArming.mjs firstOrderLine, exec's own record).
            const first = firstOrderLine(agentState, isActive ? serverAgentRef.current.config : null);
            return first ? (
              <div role="status" style={{ marginTop: 12, padding: "8px 10px", border: `1px solid ${C.border}`, borderRadius: 12,
                fontFamily: "var(--nx-font-ui)", fontSize: 12, lineHeight: 1.5, color: first.tone === "done" ? C.text.bright : C.text.fog }}>
                {first.line}
              </div>
            ) : null;
          })()}

          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
            {!isActive ? (
              <>
                <button onClick={() => activateAgent()} disabled={saving || (config.symbols?.length ?? 0) === 0} className="nx-btn-primary" style={{
                  ...pillBtn,
                  opacity: saving || config.symbols.length === 0 ? 0.5 : 1,
                  flex: 1,
                }}>
                  {saving ? "Activating…" : "Activate agent"}
                </button>
                <button onClick={() => saveConfig()} disabled={saving} className="nx-pill-dark" style={{ ...pillBtn, flex: "0 0 auto" }}>
                  Save config
                </button>
              </>
            ) : (
              <>
                <button onClick={() => saveConfig()} disabled={saving} className="nx-btn-primary" style={{ ...pillBtn, flex: "1 1 150px" }}>
                  {saving ? "Saving…" : "Update config"}
                </button>
                {agentState?.stopping ? (
                  <button onClick={() => activateAgent()} disabled={saving} className="nx-pill-dark" style={pillBtn}>
                    Keep running
                  </button>
                ) : (
                  <button onClick={() => deactivateAgent()} disabled={saving} className="nx-pill-dark" style={pillBtn}>
                    Deactivate
                  </button>
                )}
                <button onClick={() => setKillAsk(walletAddress ?? null)} disabled={killing} className="nx-pill-dark" style={{ ...pillBtn, color: "#f7525f", borderColor: "#f7525f" }}>
                  {killing ? "Killing…" : "Kill"}
                </button>
              </>
            )}
          </div>

          {!placesNoOrders(config.mode) && (
            <div style={{ marginTop: 12, color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 12, lineHeight: 1.5 }}>
              Live modes trade with your Nexus trading key. If you don’t have one yet, the go-live step sets it up (one signature on Arbitrum). Or run on paper: no key needed.
            </div>
          )}
        </div>
      )}

      {/* ─── STATUS TAB ──────────────────────────────────── */}
      {tab === "status" && (
        <div>
          {/* DEV-only: force a paper signal so the open→close loop can be tested
              in minutes instead of waiting for real funding/OI confluence. */}
          {import.meta.env.DEV && isActive && config.mode === "PAPER" && (
            <div style={{ ...agentCardStyle, borderColor: "#33333a", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#d4d4d8" }}>
                <Bolt />DEV — inject a synthetic PAPER signal (refused outside paper mode)
              </span>
              <button onClick={forceTestSignal} disabled={saving} style={{ ...navBtnStyle, fontSize: 10, padding: "6px 14px", color: "#d4d4d8", borderColor: "#33333a", opacity: saving ? 0.5 : 1 }}>
                FORCE TEST SIGNAL
              </button>
            </div>
          )}
          {/* Pending theses — ASSISTED mode review queue */}
          {pending.length > 0 && (
            <div style={{ ...agentCardStyle, borderColor: C.border }}>
              <div style={{ ...agentLabelStyle, color: SIGNAL.watch }}>THESES AWAITING REVIEW ({pending.length})</div>
              {pending.map((t) => (
                <div key={t.id} style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  gap: 12, padding: "10px 0", borderBottom: "1px solid #232327",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
                    <span style={{ color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: 600 }}>
                      {bareTicker(t.symbol)}
                    </span>
                    <span style={{ color: sideColor(t.direction), fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: 600 }}>
                      {t.direction}
                    </span>
                    <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 11 }}>
                      @ ${callPx(t.entryPrice)}
                    </span>
                    <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 11 }}>
                      conf {t.confidence}% · funding {(t.funding * 100).toFixed(4)}%
                    </span>
                    <span style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>
                      {formatAgentTime(Date.now() - t.generatedAt)} ago
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => resolvePending(t.id, "deploy")} style={{
                      background: "#ededf020", border: "1px solid #ededf0", borderRadius: 999,
                      color: "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 11.5, padding: "5px 12px",
                      cursor: "pointer",
                    }}>
                      ✓ Reviewed
                    </button>
                    <button onClick={() => resolvePending(t.id, "dismiss")} style={{
                      background: "none", border: "1px solid #f7525f50", borderRadius: 999,
                      color: "#f7525f", fontFamily: "var(--nx-font-ui)", fontSize: 11.5, padding: "5px 12px",
                      cursor: "pointer",
                    }}>
                      <LxX size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /> Dismiss
                    </button>
                  </div>
                </div>
              ))}
              <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10, marginTop: 8 }}>
                Assisted mode generates these for manual review — the agent does not execute them. Place the trade yourself if you agree, then mark Reviewed.
              </div>
            </div>
          )}

          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>AGENT STATUS</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 12, marginTop: 8 }}>
              <div>
                <div style={{ ...agentLabelStyle, fontSize: 9 }}>STATE</div>
                <div style={{ color: isActive ? C.text.bright : C.text.fog, fontFamily: "var(--nx-font-mono)", fontSize: 16, fontWeight: 600 }}>
                  {isActive ? (hasPosition ? "TRADING" : "WATCHING") : "INACTIVE"}
                </div>
              </div>
              <div>
                <div style={{ ...agentLabelStyle, fontSize: 9 }}>MODE</div>
                <div style={{ color: config.mode === "AUTONOMOUS" ? SIGNAL.watch : C.text.bright, fontFamily: "var(--nx-font-mono)", fontSize: 16, fontWeight: 600 }}>
                  {modeLabel(config.mode)}
                </div>
              </div>
              <div>
                <div style={{ ...agentLabelStyle, fontSize: 9 }}>TRADES TODAY</div>
                <div style={{ color: C.text.bright, fontFamily: "var(--nx-font-mono)", fontSize: 16, fontWeight: 600 }}>
                  {agentState?.trades_today ?? 0} / {config.maxTradesPerDay}
                </div>
              </div>
              <div>
                <div style={{ ...agentLabelStyle, fontSize: 9 }}>DAILY P&L</div>
                {/* Money: green / red only when it moved; $0.00 stays ink (it used to print green). */}
                <div style={{ color: pnlTone(agentState?.daily_pnl ?? 0), fontFamily: "var(--nx-font-mono)", fontSize: 16, fontWeight: 600 }}>
                  {signedUsd(agentState?.daily_pnl ?? 0)}
                </div>
                {/* Its "day" is a rolling 24h from its own reset, not midnight (exec shouldResetDaily): say when it started. */}
                {/* Always said (borst 2026-12-04: it was missing on an INACTIVE agent, which carries no running day). */}
                <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: C.text.fog, marginTop: 2 }} title="The agent's day is a rolling 24 hours from its own reset, not midnight. Its caps and this P&L count inside it, and only while it runs.">
                  {dayWindowCaption(agentState, Date.now(), clockText)}
                </div>
              </div>
              <div>
                <div style={{ ...agentLabelStyle, fontSize: 9 }}>STRATEGY</div>
                <div style={{ color: C.text.bright, fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: 600 }}>
                  {deriveStyle(config)} · {signalModeLabel(config.signalMode, config.read)}{config.dcaEnabled ? " · DCA" : ""}
                </div>
              </div>
            </div>
          </div>

          {/* ── LEADERBOARD STANDING — why this agent is / isn't on TOP AGENTS ── */}
          {standing && standing.stats && standing.stats.trades > 0 && (
            <div style={{ ...agentCardStyle, borderColor: standing.eligible ? C.border : C.borderStrong }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <div style={{ ...agentLabelStyle, color: standing.eligible ? C.text.bright : SIGNAL.watch }}>
                  ◆ LEADERBOARD STANDING
                </div>
                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: standing.eligible ? C.text.bright : SIGNAL.watch }}>
                  {standing.eligible ? "✓ RANKED ON TOP AGENTS" : `${standing.metCount} of ${standing.total} criteria met`}
                </span>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginTop: 12 }}>
                {standing.criteria.map((c) => (
                  <div key={c.key} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span style={{ color: c.met ? C.text.bright : C.text.muted, fontFamily: "var(--nx-font-mono)", fontSize: 13 }}>
                      {c.met ? "✓" : "✗"}
                    </span>
                    <div>
                      <div style={{ color: c.met ? C.text.bright : C.text.muted, fontFamily: "var(--nx-font-mono)", fontSize: 11 }}>{c.label}</div>
                      <div style={{ color: C.text.fog, fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>
                        {c.key === "profitable"
                          ? `now: ${c.value >= 0 ? "+" : ""}$${c.value.toFixed(2)}`
                          : `${c.value} / ${c.target}`}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ color: C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 10, marginTop: 10, lineHeight: 1.5 }}>
                {standing.eligible
                  ? `Ranked — score ${standing.stats.score}/100 · ${standing.stats.winRate}% win · PF ${standing.stats.profitFactor} over ${standing.stats.trades} closed trades.`
                  : standing.criteria.find((c) => c.key === "profitable" && !c.met)
                    ? `Your agent is recording fine (${standing.stats.trades} trades, ${standing.stats.winRate}% win) — TOP AGENTS only ranks net-positive agents, so it appears automatically once P&L turns green. Not a bug.`
                    : `Recording fine — keep trading to meet the remaining criteria; ranking is automatic once all three are met.`}
              </div>
            </div>
          )}

          {/* ── GUARDRAILS (always visible while live) ── */}
          {(() => {
            const dailyLoss = Math.max(0, -(agentState?.daily_pnl ?? 0));
            const lossPct = Math.min(100, (dailyLoss / (config.maxDailyLossUsdc || 1)) * 100);
            const tradesPct = Math.min(100, ((agentState?.trades_today ?? 0) / (config.maxTradesPerDay || 1)) * 100);
            // A cap filling up is caution, not money: ink, then amber, then danger (never green / red).
            const barColor = (pct: number) => pct >= 90 ? C.warn : pct >= 60 ? SIGNAL.watch : C.text.fog;
            return (
              <div style={{ ...agentCardStyle, borderColor: lossPct >= 90 ? `${C.warn}60` : C.border }}>
                <div style={agentLabelStyle}>ACTIVE GUARDRAILS</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 16, marginTop: 10 }}>
                  {/* Daily loss limit */}
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                      <span style={{ ...agentLabelStyle, fontSize: 9 }}>DAILY LOSS LIMIT</span>
                      <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: barColor(lossPct) }}>${dailyLoss.toFixed(2)} / ${config.maxDailyLossUsdc}</span>
                    </div>
                    <div style={{ height: 6, background: C.inset, borderRadius: 3, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${lossPct}%`, background: barColor(lossPct), transition: "width 0.3s" }} />
                    </div>
                    <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: C.text.fog, marginTop: 4 }}>auto-halts trading at limit</div>
                  </div>
                  {/* Trades today */}
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                      <span style={{ ...agentLabelStyle, fontSize: 9 }}>TRADES TODAY</span>
                      <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: barColor(tradesPct) }}>{agentState?.trades_today ?? 0} / {config.maxTradesPerDay}</span>
                    </div>
                    <div style={{ height: 6, background: C.inset, borderRadius: 3, overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${tradesPct}%`, background: barColor(tradesPct), transition: "width 0.3s" }} />
                    </div>
                    <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: C.text.fog, marginTop: 4 }}>stops opening new trades at cap</div>
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 12, marginTop: 14, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
                  {[
                    { label: "MAX LEVERAGE", value: `${config.leverage}x` },
                    { label: "STOP / TRADE", value: `${config.slPercent}%` },
                    { label: "MAX HOLD", value: `${config.maxHoldHours}h` },
                    { label: "MAX RISK / TRADE", value: `$${(config.capitalPerTrade * (config.slPercent / 100) * config.leverage).toFixed(2)}` },
                  ].map(({ label, value }) => (
                    <div key={label}>
                      <div style={{ ...agentLabelStyle, fontSize: 9 }}>{label}</div>
                      <div style={{ color: C.text.fog, fontFamily: "var(--nx-font-mono)", fontSize: 14, fontWeight: 600 }}>{value}</div>
                    </div>
                  ))}
                </div>
                <div style={{ marginTop: 12, fontFamily: "var(--nx-font-ui)", fontSize: 10, color: C.text.fog, lineHeight: 1.5 }}>
                  Order-only key. The agent <strong style={{ color: C.text.fog }}>cannot withdraw or transfer funds</strong>. <Bolt />KILL on the config tab flattens and stops it.
                </div>
              </div>
            );
          })()}

          {hasPosition && agentState?.current_position && (
            <div style={{ ...agentCardStyle, borderColor: C.borderStrong }}>
              <div style={{ ...agentLabelStyle, display: "flex", alignItems: "center", gap: 8 }}>
                {"// "}CURRENT POSITION
                {agentState.current_position.paper && (
                  <span style={{ color: C.text.bright, border: `1px solid ${C.borderStrong}`, borderRadius: 999, padding: "1px 6px", fontSize: 9 }}>{agentState.current_position.dry ? "DRY RUN" : "PAPER"}</span>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))", gap: 12, marginTop: 8 }}>
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>SYMBOL</div>
                  <div style={{ color: C.text.bright, fontFamily: "var(--nx-font-mono)", fontSize: 14, fontWeight: 600 }}>
                    {bareTicker(agentState.current_position.symbol)}
                  </div>
                </div>
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>DIRECTION</div>
                  <div style={{ color: sideColor(agentState.current_position.direction), fontFamily: "var(--nx-font-mono)", fontSize: 14, fontWeight: 600 }}>
                    {agentState.current_position.direction}
                  </div>
                </div>
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>ENTRY</div>
                  <div style={{ color: C.text.bright, fontFamily: "var(--nx-font-mono)", fontSize: 14 }}>
                    ${(agentState.current_position.entry_price ?? 0).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>CURRENT</div>
                  <div style={{ color: C.text.bright, fontFamily: "var(--nx-font-mono)", fontSize: 14 }}>
                    ${(agentState.current_position.current_price ?? agentState.current_position.entry_price ?? 0).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>P&L</div>
                  <div style={{ color: pnlTone(agentState.current_position.pnl_percent ?? 0), fontFamily: "var(--nx-font-mono)", fontSize: 14, fontWeight: 600 }}>
                    {(agentState.current_position.pnl_percent ?? 0) > 0 ? "+" : (agentState.current_position.pnl_percent ?? 0) < 0 ? "−" : ""}{Math.abs(agentState.current_position.pnl_percent ?? 0).toFixed(3)}%
                  </div>
                </div>
              </div>
              {/* Where it closes: stop → target track + the levels, R, time stop and backstop (app/lib/agentExitMap.mjs). */}
              <AgentExitMap position={agentState.current_position as unknown as Record<string, unknown>} config={config as unknown as Record<string, unknown>} isMobile={isMobile} />
              {isActive && (
                <TradeTaps position={agentState.current_position as unknown as Record<string, unknown>} config={config as unknown as Record<string, unknown>} stopping={!!agentState.stopping} busy={saving}
                  send={sendTap} onPause={() => deactivateAgent({ ask: false })} onKeep={() => activateAgent()} />
              )}
            </div>
          )}

          {isActive && !hasPosition && (
            <div style={{ ...agentCardStyle, textAlign: "center", padding: 24 }}>
              <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 12 }}>
                {"// "}SCANNING FOR SIGNALS ON {config.symbols.map((s) => coinLabel(s)).join(", ")}
              </div>
              {/* Why it's quiet: the brain's last check (agent:signal, brain quietReason → app/lib/quietLine.mjs). */}
              {(() => {
                const q = quietLine(agentState?.last_signal ?? null);
                if (!q) return (
                  <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10, marginTop: 6 }}>
                    Checking every 5 minutes · no check recorded yet
                  </div>
                );
                return (
                  <div style={{ marginTop: 8, lineHeight: 1.5 }}>
                    <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 11 }}>{q.text}</div>
                    <div style={{ color: q.stale ? SIGNAL.watch : "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 10, marginTop: 4 }}>
                      {quietAgeText(q)} · the brain checks every 5 minutes
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Why it passed on trades, and what a dry run would have done (app/lib/skipLog.mjs). */}
          {agentState && <div style={{ marginBottom: agentCardStyle.marginBottom }}><AgentSkipLog log={agentState.skip_log} mode={config.mode} /></div>}

          {agentState?.last_signal && agentState.last_signal.symbol && (
            <div style={agentCardStyle}>
              <div style={agentLabelStyle}>LAST SIGNAL</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 12, marginTop: 8 }}>
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>SYMBOL</div>
                  <div style={{ color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", fontSize: 13 }}>
                    {bareTicker(agentState.last_signal.symbol)}
                  </div>
                </div>
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>DIRECTION</div>
                  <div style={{ color: sideColor(agentState.last_signal.direction, C.text.fog), fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: 600 }}>
                    {agentState.last_signal.direction}
                  </div>
                </div>
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>FUNDING</div>
                  <div style={{ color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", fontSize: 13 }}>
                    {(agentState.last_signal.funding * 100).toFixed(4)}%
                  </div>
                </div>
                <div>
                  <div style={{ ...agentLabelStyle, fontSize: 9 }}>AGE</div>
                  <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 13 }}>
                    {formatAgentTime(Date.now() - agentState.last_signal.timestamp)}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div style={agentCardStyle}>
            <div style={agentLabelStyle}>WATCHING</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
              {config.symbols.map((sym) => (
                <span key={sym} style={{
                  background: "#121417", border: "1px solid #232327", borderRadius: 999,
                  padding: "3px 8px", fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa",
                }}>
                  {bareTicker(sym)}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ─── HISTORY TAB ─────────────────────────────────── */}
      {tab === "history" && (() => {
        const isPaperHist = config.mode === "PAPER";
        const histTrades = isPaperHist ? (agentState?.paper_trades ?? []) : trades;
        const HIST_LIMIT = 10;
        const shownHistTrades = showAllTrades ? histTrades : histTrades.slice(0, HIST_LIMIT);
        return (
        <div>
          {histTrades.length > 0 && (() => {
            const agentTotalPnl = histTrades.reduce((s, t) => s + t.pnl, 0);
            const agentWins = histTrades.filter((t) => t.pnl > 0).length;
            const agentWinRate = ((agentWins / histTrades.length) * 100).toFixed(1);
            const agentAvgWin = histTrades.filter((t) => t.pnl > 0).reduce((s, t) => s + t.pnl, 0) / (agentWins || 1);
            const agentLosses = histTrades.filter((t) => t.pnl <= 0);
            const agentAvgLoss = agentLosses.reduce((s, t) => s + Math.abs(t.pnl), 0) / (agentLosses.length || 1);
            // Cumulative equity curve — histTrades is newest-first, so walk it in
            // reverse (chronological) and running-sum the P&L.
            const equityPoints = (() => {
              const pts: number[] = [];
              let run = 0;
              for (let k = histTrades.length - 1; k >= 0; k--) { run += histTrades[k].pnl; pts.push(run); }
              return pts;
            })();
            const usd = (v: number) => `${v >= 0 ? "" : "-"}$${Math.abs(v).toFixed(2)}`;
            const stats: { label: string; value: number; fmt: (v: number) => string; color: string }[] = [
              { label: "TOTAL P&L", value: agentTotalPnl, fmt: (v) => `${v >= 0 ? "+" : "-"}$${Math.abs(v).toFixed(2)}`, color: agentTotalPnl >= 0 ? "#3ecf8e" : "#f7525f" },
              { label: "WIN RATE", value: parseFloat(agentWinRate), fmt: (v) => `${v.toFixed(1)}%`, color: "#d4d4d8" },
              { label: "TRADES", value: histTrades.length, fmt: (v) => `${Math.round(v)}`, color: "#d4d4d8" },
              { label: "AVG WIN", value: agentAvgWin, fmt: usd, color: "#ededf0" },
              { label: "AVG LOSS", value: agentAvgLoss, fmt: (v) => fmtUsdLoss(v, { compact: false }), color: "#f7525f" },
            ];
            return (
              <div style={agentCardStyle} className="nx-fade-in">
                <div style={{ ...agentLabelStyle, display: "flex", alignItems: "center", gap: 8 }}>
                  {"// "}AGENT PERFORMANCE
                  {isPaperHist && <span style={{ color: "#d4d4d8", border: "1px solid #d4d4d840", borderRadius: 999, padding: "1px 6px", fontSize: 9 }}>PAPER</span>}
                </div>
                {equityPoints.length >= 2 && (
                  <div style={{ marginTop: 10, marginBottom: 4 }}>
                    <div style={{ ...agentLabelStyle, fontSize: 9, marginBottom: 2 }}>CUMULATIVE P&amp;L</div>
                    <PnlChart points={equityPoints} />
                  </div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))", gap: 12, marginTop: 8 }}>
                  {stats.map(({ label, value, fmt, color }) => (
                    <div key={label}>
                      <div style={{ ...agentLabelStyle, fontSize: 9 }}>{label}</div>
                      <div style={{ color, fontFamily: "var(--nx-font-mono)", fontSize: 16, fontWeight: 600 }}>
                        <CountUp value={value} format={fmt} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          <div style={agentCardStyle}>
            <div style={{ ...agentLabelStyle, display: "flex", alignItems: "center", gap: 8 }}>
              {"// "}AGENT TRADE HISTORY
              {isPaperHist && <span style={{ color: "#d4d4d8", border: "1px solid #d4d4d840", borderRadius: 999, padding: "1px 6px", fontSize: 9 }}>PAPER</span>}
            </div>
            {histTrades.length === 0 ? (
              <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 12, padding: 20, textAlign: "center" }}>
                {isPaperHist
                  ? "No paper trades yet. Activate on paper to start simulating."
                  : isDryRunMode(config.mode) ? "A dry run keeps no trade record. What it would have done is in the Dry run log on Status."
                  : "No trades recorded yet. Agent will log trades here once active."}
              </div>
            ) : (
              <div style={{ marginTop: 8, overflowX: isMobile ? "visible" : "auto" }}>
                {!isMobile && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 0.6fr 1fr 1fr 0.8fr 0.6fr 1.3fr", gap: 8, minWidth: 580, padding: "6px 0", borderBottom: "1px solid #232327" }}>
                  {["SYMBOL", "DIR", "ENTRY", "EXIT", "P&L", "REASON", "STRATEGY"].map((h) => (
                    <span key={h} style={{ ...agentLabelStyle, fontSize: 9, marginBottom: 0 }}>{h}</span>
                  ))}
                </div>
                )}
                {shownHistTrades.map((trade, i) => {
                  const rowId = trade.id || String(i);
                  const open = expandedTrade === rowId;
                  const asset = bareTicker(trade.symbol);
                  const strategyLabel = formatTradeStrategy(trade.strategy);
                  const qty = trade.qty ?? 0;
                  const notional = qty * (trade.entry_price || 0);
                  const openedMs = trade.opened_at ? new Date(trade.opened_at).getTime() : 0;
                  const closedMs = trade.closed_at ? new Date(trade.closed_at).getTime() : 0;
                  const holdMin = openedMs && closedMs ? Math.max(0, Math.round((closedMs - openedMs) / 60000)) : null;
                  const holdLabel = holdMin == null ? null : holdMin >= 60 ? `${(holdMin / 60).toFixed(1)}h` : `${holdMin}m`;
                  // R-multiple = realized P&L% ÷ risk taken (stop distance). Only when we
                  // have both the trade's %P&L and its stop; the true measure of a call.
                  const rMultiple = (trade.pnl_percent != null && (trade as unknown as { slPercent?: number }).slPercent)
                    ? trade.pnl_percent / ((trade as unknown as { slPercent: number }).slPercent * (trade.leverage || 1))
                    : null;
                  const entryRef = (trade as unknown as { entry_order_id?: string }).entry_order_id;
                  const closeRef = (trade as unknown as { close_order_id?: string }).close_order_id;
                  const chip = (label: string, value: string, color = "#a1a1aa") => (
                    <span><span style={{ color: "#a1a1aa" }}>{label} </span><span style={{ color }}>{value}</span></span>
                  );
                  return (
                  <div
                    key={rowId}
                    className={`nx-trade-row is-clickable${open ? " is-open" : ""}`}
                    style={{ minWidth: isMobile ? undefined : 580, borderBottom: "1px solid #232327" }}
                    onClick={() => setExpandedTrade(open ? null : rowId)}
                    role="button" tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setExpandedTrade(open ? null : rowId); } }}
                  >
                    {/* Phone: two lines, nothing off-screen (the 580px row scrolled sideways and hid the P&L).
                        Tap still opens the same detail panel. */}
                    {isMobile ? (
                    <div style={{ padding: "10px 0" }}>
                      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                        <span style={{ color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: 600 }}>{asset}</span>
                        <span style={{ color: sideColor(trade.direction), fontFamily: "var(--nx-font-mono)", fontSize: 11 }}>{trade.direction}</span>
                        <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>{trade.reason}</span>
                        <span style={{ marginLeft: "auto", color: trade.pnl >= 0 ? "#3ecf8e" : "#f7525f", fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: 600 }}>
                          {trade.pnl >= 0 ? "+" : ""}${trade.pnl.toFixed(2)}
                        </span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>
                        <span style={{ whiteSpace: "nowrap" }}>${trade.entry_price.toLocaleString()} → ${trade.exit_price.toLocaleString()}</span>
                        <span style={{ flex: 1, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontFamily: "var(--nx-font-ui)" }} title={strategyLabel}>{trade.strategy ? strategyLabel : ""}</span>
                        <span className="nx-chevron" style={{ flexShrink: 0, fontSize: 10 }}>&#9656;</span>
                      </div>
                    </div>
                    ) : (
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 0.6fr 1fr 1fr 0.8fr 0.6fr 1.3fr", gap: 8, padding: "9px 0" }}>
                      <span style={{ color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", fontSize: 12 }}>{asset}</span>
                      <span style={{ color: sideColor(trade.direction), fontFamily: "var(--nx-font-mono)", fontSize: 12 }}>
                        {trade.direction}
                      </span>
                      <span style={{ color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", fontSize: 12 }}>${trade.entry_price.toLocaleString()}</span>
                      <span style={{ color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", fontSize: 12 }}>${trade.exit_price.toLocaleString()}</span>
                      <span style={{ color: trade.pnl >= 0 ? "#3ecf8e" : "#f7525f", fontFamily: "var(--nx-font-mono)", fontSize: 12, fontWeight: 600 }}>
                        {trade.pnl >= 0 ? "+" : ""}${trade.pnl.toFixed(2)}
                      </span>
                      <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>
                        {trade.reason}
                      </span>
                      <span style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: "#a1a1aa", minWidth: 0 }}>
                        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={strategyLabel}>
                          {strategyLabel}
                        </span>
                        <span className="nx-chevron" style={{ marginLeft: "auto", flexShrink: 0, fontSize: 10 }}>&#9656;</span>
                      </span>
                    </div>
                    )}
                    {/* Progressive-disclosure detail panel */}
                    <div className={`nx-expand${open ? " is-open" : ""}`}>
                      <div className="nx-expand-inner">
                        <div style={{ padding: "2px 0 12px", display: "flex", flexDirection: "column", gap: 8 }}>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, fontFamily: "var(--nx-font-mono)", fontSize: 10 }}>
                            {trade.leverage != null && chip("LEV", `${trade.leverage}x`)}
                            {qty > 0 && chip("SIZE", `${qty.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${asset}`)}
                            {notional > 0 && chip("NOTIONAL", `$${notional.toLocaleString(undefined, { maximumFractionDigits: 0 })}`)}
                            {trade.pnl_percent != null && chip("P&L", `${trade.pnl_percent >= 0 ? "+" : ""}${trade.pnl_percent.toFixed(2)}%`, trade.pnl_percent >= 0 ? "#3ecf8e" : "#f7525f")}
                            {rMultiple != null && isFinite(rMultiple) && chip("R", `${rMultiple >= 0 ? "+" : ""}${rMultiple.toFixed(2)}R`, rMultiple >= 0 ? "#3ecf8e" : "#f7525f")}
                            {holdLabel && chip("HELD", holdLabel)}
                          </div>
                          {/* Outcome micro-viz: a zero-centered bar, length ∝ |P&L%|
                              (capped), extending right for a win / left for a loss. */}
                          {trade.pnl_percent != null && (() => {
                            const cap = 6; // % that maps to a full half-track
                            const mag = Math.min(1, Math.abs(trade.pnl_percent) / cap);
                            const winSide = trade.pnl_percent >= 0;
                            const col = winSide ? "#3ecf8e" : "#f7525f";
                            return (
                              <div style={{ display: "flex", alignItems: "center", gap: 8, maxWidth: 320 }}>
                                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", letterSpacing: "0.16em", textTransform: "uppercase", width: 30 }}>MOVE</span>
                                <div style={{ position: "relative", flex: 1, height: 6, background: "#121417", borderRadius: 3 }}>
                                  <div style={{ position: "absolute", left: "50%", top: -2, bottom: -2, width: 1, background: "#33333a" }} />
                                  <div style={{
                                    position: "absolute", top: 0, bottom: 0, borderRadius: 3, background: col,
                                    ...(winSide ? { left: "50%", width: `${mag * 50}%` } : { right: "50%", width: `${mag * 50}%` }),
                                  }} />
                                </div>
                              </div>
                            );
                          })()}
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, fontFamily: "var(--nx-font-mono)", fontSize: 9 }}>
                            {openedMs > 0 && chip("OPENED", new Date(openedMs).toLocaleString(), "#a1a1aa")}
                            {closedMs > 0 && chip("CLOSED", new Date(closedMs).toLocaleString(), "#a1a1aa")}
                          </div>
                          {(entryRef || closeRef) && (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, fontFamily: "var(--nx-font-mono)", fontSize: 9 }}>
                              <span style={{ color: "#a1a1aa" }}>ORDERLY REF</span>
                              {entryRef && chip("entry", String(entryRef), "#a1a1aa")}
                              {closeRef && chip("close", String(closeRef), "#a1a1aa")}
                              <span style={{ color: "#a1a1aa" }}>· independently exchange-auditable</span>
                            </div>
                          )}
                          <div>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setPosterData({
                                  kind: "trade", symbol: trade.symbol, direction: trade.direction,
                                  entry: trade.entry_price, exit: trade.exit_price,
                                  pnlPct: trade.pnl_percent ?? null, pnlUsd: trade.pnl,
                                  leverage: trade.leverage ?? null, reason: trade.reason ?? null, held: holdLabel,
                                });
                              }}
                              style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: "#a1a1aa", background: "none", border: "1px solid #33333a", borderRadius: 999, padding: "4px 10px", cursor: "pointer" }}
                            ><LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginRight: 4, flexShrink: 0 }} /> Share card</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  );
                })}
                {histTrades.length > HIST_LIMIT && (
                  <button
                    type="button"
                    aria-expanded={showAllTrades}
                    onClick={() => setShowAllTrades((v) => !v)}
                    className="nx-pill-dark"
                    style={{
                      display: "flex", alignItems: "center", justifyContent: "center",
                      width: "100%", minHeight: 40, marginTop: 10, padding: "6px 14px",
                      fontFamily: "var(--nx-font-ui)", fontSize: 12.5, color: C.text.bright, cursor: "pointer",
                    }}
                  >
                    {showAllTrades ? `Show latest ${HIST_LIMIT}` : `Show all ${histTrades.length}`}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
        );
      })()}

      {/* ─── TOP AGENTS (public leaderboard) ─────────────── */}
      {tab === "leaderboard" && (
        <div>
          <div style={{ ...agentCardStyle, borderColor: "#232327" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={agentLabelStyle}>TOP AUTONOMOUS AGENTS</div>
              <button onClick={loadLeaderboard} disabled={lbLoading} style={{ ...navBtnStyle, fontSize: 9, padding: "3px 10px", color: "#a1a1aa" }}>
                {lbLoading ? "…" : "↻ REFRESH"}
              </button>
            </div>
            <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 10, color: "#a1a1aa", marginTop: 6, lineHeight: 1.5 }}>
              Ranked by risk-adjusted score (win rate + profit factor, weighted by sample size) over <strong style={{ color: "#a1a1aa" }}>≥10 live trades spanning ≥3 days</strong>. Paper excluded.
              {" "}<strong style={{ color: "#a1a1aa" }}><Bolt />Autocopy</strong> mirrors an agent’s trades with YOUR agent — at your size, mode &amp; guardrails. Their record comes from settled exchange trades, not self-reported.
            </div>
            {(config.autocopy?.leaders?.length ?? 0) > 0 && (
              <div style={{ marginTop: 8, fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#ededf0", letterSpacing: "0.02em" }}>
                <Bolt />Autocopying {config.autocopy!.leaders.length} agent{config.autocopy!.leaders.length === 1 ? "" : "s"}
                {!agentState?.active && <span style={{ color: SIGNAL.watch }}> — activate your agent to start mirroring</span>}
              </div>
            )}
            {/* Congruence bridge: this board is agents built HERE. The Arena is the
                same trustless grading opened to agents built ANYWHERE (external AI). */}
            <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #232327", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 10, color: "#a1a1aa", lineHeight: 1.5 }}>
                Building an AI agent elsewhere? It can trade on paper here too, in the open <strong style={{ color: "#a1a1aa" }}>Arena</strong>.
              </span>
              <a href="/arena" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: "#ededf0", textDecoration: "none", border: "1px solid #33333a", borderRadius: 999, padding: "3px 9px", background: "#181b20", whiteSpace: "nowrap" }}>
                Enter the Arena <LxArrowRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
              </a>
            </div>
            {ledgerInfo && (
              <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #232327", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#ededf0" }}>LEDGER SHA-256</span>
                <code style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", background: "#050608", border: "1px solid #232327", borderRadius: 12, padding: "2px 6px" }}>
                  {ledgerInfo.hash.slice(0, 10)}…{ledgerInfo.hash.slice(-8)}
                </code>
                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa" }}>· {ledgerInfo.count} records ·</span>
                <a href={`${AGENT_API}/agents/ledger`} target="_blank" rel="noopener noreferrer" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: "#d4d4d8", textDecoration: "none" }}>
                  verify <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
                </a>
                {ledgerInfo.onChain?.verified && (
                  <a href={ledgerInfo.onChain.explorer || "#"} target="_blank" rel="noopener noreferrer"
                    style={{ fontFamily: "var(--nx-font-ui)", fontSize: 11.5, color: "#ededf0", textDecoration: "none", border: "1px solid #33333a", borderRadius: 999, padding: "2px 6px", background: "#181b20" }}>
                    ⛓ On-chain record <LxArrowUpRight size="1.05em" strokeWidth={2} aria-hidden="true" style={{ display: "inline-block", verticalAlign: "-0.12em", marginLeft: 4, flexShrink: 0 }} />
                  </a>
                )}
              </div>
            )}
          </div>

          {lbLoading && (!leaderboard || leaderboard.length === 0) ? (
            <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-mono)", fontSize: 12, padding: 24, textAlign: "center" }}>loading leaderboard…</div>
          ) : !leaderboard || leaderboard.length === 0 ? (
            <div style={{ ...agentCardStyle, textAlign: "center", padding: 28 }}>
              <div style={{ fontSize: 22, color: "#ededf0", marginBottom: 8 }}>◆</div>
              <div style={{ color: "#fff", fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: "bold", marginBottom: 6 }}>No ranked agents yet</div>
              <div style={{ color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 11, lineHeight: 1.6 }}>
                Agents qualify after 10 live trades over 3+ days. Run yours live and claim rank #1 — your strategy becomes copyable by everyone.
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, overflowX: isMobile ? "visible" : "auto" }}>
              {leaderboard.map((e) => {
                const isMe = e.wallet.toLowerCase() === (walletAddress ?? "").toLowerCase();
                const isCopying = (config.autocopy?.leaders || []).map((w) => w.toLowerCase()).includes(e.wallet.toLowerCase());
                const who = e.displayName || `${e.wallet.slice(0, 6)}…${e.wallet.slice(-4)}`;
                // Silver scale, never gold or bronze (brand: no gold): bone → silver → fog, then faint.
                const medal = e.rank === 1 ? C.text.bright : e.rank === 2 ? C.info : C.text.fog;
                return (
                  <div key={e.wallet} style={isMobile
                    ? { ...agentCardStyle, borderColor: isMe ? "#ededf0" : "#232327", display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }
                    : { ...agentCardStyle, borderColor: isMe ? "#ededf0" : "#232327", display: "grid", gridTemplateColumns: "34px 1fr repeat(4, auto) 134px", gap: 12, minWidth: 540, alignItems: "center" }}>
                    <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 18, fontWeight: 700, color: medal, textAlign: "center", width: isMobile ? 28 : undefined }}>{e.rank}</div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: isMobile ? "1 1 calc(100% - 44px)" : undefined }}>
                      {e.pfp
                        ? <img src={e.pfp} alt="" style={{ width: 24, height: 24, borderRadius: "50%", objectFit: "cover", flexShrink: 0 }} />
                        : <div style={{ width: 24, height: 24, borderRadius: "50%", background: "#181b20", border: "1px solid #232327", flexShrink: 0 }} />}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#fff", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {who}{isMe && <span style={{ color: "#ededf0", fontSize: 9 }}> (you)</span>}
                        </div>
                        <div style={{ display: "flex", gap: 3, marginTop: 2, flexWrap: "wrap" }}>
                          {(e.config?.symbols ?? []).slice(0, 4).map((s) => (
                            <span key={s} style={{ fontSize: 9, color: "#d4d4d8", fontFamily: "var(--nx-font-mono)", background: "#181b20", border: "1px solid #232327", borderRadius: 999, padding: "1px 4px" }}>
                              {bareTicker(s)}
                            </span>
                          ))}
                        </div>
                        {(e.copiers ?? 0) > 0 && (
                          <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", marginTop: 3, letterSpacing: "0.02em" }}>
                            <Bolt />{e.copiers} copier{e.copiers === 1 ? "" : "s"}
                          </div>
                        )}
                      </div>
                    </div>
                    {[
                      { label: "SCORE", val: e.score.toFixed(1), color: "#ededf0" },
                      { label: "NET P&L", val: `${e.netPnl >= 0 ? "+" : "−"}$${Math.abs(e.netPnl).toFixed(0)}`, color: e.netPnl >= 0 ? "#3ecf8e" : "#f7525f" },
                      { label: "WIN", val: `${e.winRate.toFixed(0)}%`, color: "#d4d4d8" },
                      { label: "PF", val: e.profitFactor.toFixed(2), color: "#d4d4d8" },
                    ].map(({ label, val, color }) => (
                      <div key={label} style={{ textAlign: isMobile ? "left" : "right", flex: isMobile ? "1 1 20%" : undefined }}>
                        <div style={{ ...agentLabelStyle, fontSize: 9 }}>{label}</div>
                        <div style={{ color, fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{val}</div>
                        {label === "SCORE" && <div style={{ fontSize: 9, color: "#a1a1aa", fontFamily: "var(--nx-font-mono)" }}>{e.trades}t · {e.daysActive}d</div>}
                      </div>
                    ))}
                    <div style={{ display: "flex", flexDirection: isMobile ? "row" : "column", gap: 6, flex: isMobile ? "1 1 100%" : undefined }}>
                      {/* ⚡ AUTOCOPY — the flagship: your agent mirrors theirs, trustlessly. */}
                      <button
                        onClick={() => toggleAutocopy(e.wallet)}
                        disabled={isMe || saving}
                        title={isMe ? "This is your agent" : "Your agent mirrors this agent's trades — at your own size, mode & guardrails"}
                        style={{
                          background: isMe ? "#050608" : isCopying ? "#ededf0" : "#ededf015",
                          border: `1px solid ${isMe ? "#232327" : "#ededf0"}`,
                          borderRadius: 999, color: isMe ? "#a1a1aa" : isCopying ? "#050608" : "#ededf0",
                          fontFamily: "var(--nx-font-ui)", fontSize: 11.5, fontWeight: 600, padding: "7px 10px",
                          cursor: isMe ? "default" : "pointer", whiteSpace: "nowrap",
                        }}
                      >
                        {isMe ? "Your agent" : isCopying ? <><Bolt />Copying</> : <><Bolt />Autocopy</>}
                      </button>
                      {!isMe && (
                        <button
                          onClick={() => copyAgentConfig(e)}
                          disabled={!e.config}
                          title="Copy this agent's strategy settings into your config (edit before use)"
                          style={{
                            background: "#050608",
                            border: `1px solid ${e.config ? "#33333a" : "#232327"}`,
                            borderRadius: 999, color: "#a1a1aa",
                            fontFamily: "var(--nx-font-ui)", fontSize: 11.5, padding: "5px 10px",
                            cursor: e.config ? "pointer" : "default", whiteSpace: "nowrap",
                          }}
                        >
                          Copy config
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
