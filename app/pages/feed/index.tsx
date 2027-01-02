/**
 * /feed — Public Thesis Feed
 *
 * Shows all theses marked isPublic=true across all wallets.
 * Phase 6: COPY button — pre-fills a modal so any trader can copy a thesis into their LAB.
 * Phase 7: RANKS view — thesis leaderboard aggregated from feed data.
 */

import { Fragment, useState, useEffect, useMemo, lazy, Suspense } from "react";
import { FEED_FIRST_COPY, FEED_FIRST_URL, FEED_PAGE, FEED_URL, feedRows, firstOk, firstPage } from "@/lib/feedFirst.mjs";
import { FIRST_MAX_AGE_MS, needsWholeFeed } from "@/lib/feedWhole.mjs";
import { writeLastCopy } from "@/lib/lastCopy.mjs";
import { sharedJson } from "@/lib/sharedJson.mjs";
import { labFeed, useFeed } from "@/hooks/useLabFeed";
import { agoShort } from "@/lib/callPulse.mjs";
import { feedRecords, recordLine, repeatedOnFeed, watchedFeed } from "@/lib/feedRecord.mjs";
import { leverageInline } from "@/lib/leverageText.mjs";
import { readWatch } from "@/lib/watchStore";
import { readingShell, readingShellClearLauncher } from "@/lib/pageShell.mjs";
import { launcherPlacement } from "@/lib/launcherRules.mjs";
import { WATCH_EVENT } from "@/lib/watchlist.mjs";
import { CoinLink } from "@/components/CoinLink";
import { AskNexusButton } from "@/components/AskNexusButton";
import { useAccount, useCollateral } from "@orderly.network/hooks";
import { useNavigate } from "react-router-dom";
import { useScreen } from "@orderly.network/ui";
import { useLivePrices, calcUnrealizedPnl, distancePct } from "@/hooks/useLivePrices";
import { showsLivePnl } from "@/lib/callLifecycle.mjs";
import { callRR, runnerRR, fmtRR, liveMove, fmtLiveMove, splitRunnerStopped, copiedExitPlan, copiedTimeStop, copiedFillWindow, timeExitLabel, runnerExitLabel } from "@/lib/callMath.mjs";
import { AwaitingFill, awaitingLabel } from "@/components/AwaitingFill";
import { useLabWallet, appendToLab, sendSigned } from "@/hooks/useLabAuth";
import { NexusTierBadge } from "@/components/NexusTierBadge";
import { MessageTraderButton } from "@/components/MessageTraderButton";
import { TreasuryInventory } from "@/components/TreasuryInventory";
import { NexusTicker } from "@/components/NexusTicker";
import { NexusBuyBar } from "@/components/NexusBuyBar";
import type { ThesisTrade } from "@/pages/lab/types";
import { SocialBar } from "@/components/SocialBar";
import { callPx } from "@/lib/callPx.mjs";
import { callTradeHref } from "@/lib/tradeHandoff.mjs";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { Sparkline } from "@/pages/lab/components";
import { agentAuthed } from "@/pages/lab/agentKeys";
import { configIsLive } from "@/lib/agentSession.mjs";
import { agentRequest } from "@/lib/agentRequest.mjs";
import { chartImageList, effectiveStatus } from "@/pages/lab/helpers";
import LiveNow from "./LiveNow";
import TakesStrip from "./TakesStrip";
import Contested from "./Contested";
import Contrarians from "./Contrarians";
import Resolved, { type ResolutionEvent } from "./Resolved";
import LeakReport from "./LeakReport";
import { lifecycleState, describeUpdate, updateKind } from "@/lib/lifecycle.mjs";
import Desks from "./Desks";
import XAuthorsBoard, { useXBoardRead } from "./XAuthorsBoard";
import { showXBoardPill } from "@/lib/xBoardPromo.mjs";
import ProofAvatar from "@/pages/proof/ProofAvatar";
import { bareTicker } from "@/utils/utils";
import { pressKey, useEscapeKey } from "@/utils/a11y";
import { L as C, LAB_LINE, LAB_SIGNAL as SIGNAL, SURFACE, sideColor } from "@/config/theme";
import { Button, Pill, SortPill } from "@/components/ui";
import { sourcePostLink } from "@/lib/xCallImport.mjs";
import { normalizeHandle } from "@/lib/xHandle.mjs";
import { parseBoardParam, syncBoardParam } from "@/lib/feedBoardParam.mjs";
import { shareImportFromSearch } from "@/lib/shareImport.mjs";
import { xShareHref } from "@/lib/xShare.mjs";
import { SideWords } from "@/components/SideWords";

const SHEEN: React.CSSProperties = { position: "absolute", inset: 0, borderRadius: "inherit", pointerEvents: "none" };
// Reading, or not loaded: one line in a block as tall as the list's first screen, so nothing under it jumps and no void is left.
const listHold: React.CSSProperties = { display: "flex", justifyContent: "center", paddingTop: 60, boxSizing: "border-box", minHeight: "calc(100svh - 190px)", fontFamily: "var(--nx-font-mono)", fontSize: 12, color: C.text.fog };
const silverCls = (on: boolean): string | undefined => (on ? "nx-pill-silver" : undefined);
const XImportDialog = lazy(() => import("@/components/XImportDialog").then((m) => ({ default: m.XImportDialog })));

const API_BASE = "https://og.nexustradinglabs.com";

// Regime buckets → the trader's own words. Server keys are stable; labels aren't.
const REGIME_LABEL: Record<string, string> = {
  "trend:TREND_UP": "uptrends",
  "trend:TREND_DOWN": "downtrends",
  "trend:CHOP": "chop",
  "align:WITH_TREND": "trend-following",
  "align:AGAINST_TREND": "fading moves",
  "align:CHOP": "rangebound tape",
  "vol:CALM": "calm tape",
  "vol:NORMAL": "normal vol",
  "vol:VOLATILE": "volatile tape",
};

/** "From X · @handle": the post a call was imported from. Only the canonical x.com link is ever drawn (sourcePostLink). */
function FromXLink({ value, compact, verified }: { value?: string; compact?: boolean; verified?: boolean }) {
  const navigate = useNavigate();
  const link = sourcePostLink(value);
  if (!link) return null;
  const record = `/feed/x/${encodeURIComponent(link.handle)}`;
  const quiet: React.CSSProperties = { color: C.text.fog, textDecoration: "none", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 };
  return (
    <>
      <a href={record} onClick={(e) => { e.stopPropagation(); e.preventDefault(); navigate(record); }}
        title={verified
          ? `Posted by the wallet that verified @${link.handle}. Open @${link.handle}’s record on Nexus.`
          : `Imported from @${link.handle}’s post on X by this wallet (community-imported, not verified). Settled from when it was posted on Nexus. Open @${link.handle}’s record.`}
        style={quiet}>
        · {compact ? `@${link.handle}` : link.label}
      </a>
      <a href={link.url} target="_blank" rel="noopener noreferrer nofollow" onClick={(e) => e.stopPropagation()}
        title="Open the original post on X" aria-label={`Open @${link.handle}’s post on X`} style={{ ...quiet, flexShrink: 0 }}>↗</a>
    </>
  );
}

/** The ✓ VERIFIED / ✓ VERIFIED AUTHOR pill: drawn once per card from the server's sourceVerified flag, with or without a
 *  sourcePost. flexShrink 0, so on a 360px header row the handle text gives way first. A native call (no post) gets its own "·". */
function VerifiedPill({ value, compact }: { value?: string; compact?: boolean }) {
  const link = sourcePostLink(value);
  return (
    <>
      {!link && <span aria-hidden style={{ flexShrink: 0 }}>·</span>}
      <span title={link ? `Posted by the wallet that verified @${link.handle}.` : "Posted by a wallet that verified its X handle on Nexus."}
        style={{ flexShrink: 0, fontFamily: "var(--nx-font-mono)", fontSize: 10, letterSpacing: "0.08em", padding: "1px 6px", borderRadius: 999, border: `1px solid ${C.borderStrong}`, color: C.text.bright }}>
        ✓{compact ? " VERIFIED" : " VERIFIED AUTHOR"}
      </span>
    </>
  );
}

type FeedThesis = {
  id: string;
  symbol: string;
  direction: "LONG" | "SHORT";
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  exitPlan?: "SPLIT_50" | "SPLIT_50_BE";  // declared split exit (lab-api gradeCall); a copy keeps it
  timeStopH?: number;
  fillWithinH?: number;    // declared order expiry in hours (callMath fillWindowPlan); a copy keeps it     // declared time stop in hours (callMath timeStopPlan); a copy keeps it
  exitReason?: "TIME";    // server: a declared time stop closed the graded call
  riskReward: number;
  positionSize: number;
  leverage: number;
  status: "ACTIVE" | "HIT_TP" | "STOPPED_OUT" | "INVALIDATED" | "CLOSED";
  gradedOutcome?: "WIN" | "LOSS"; // trustless price-grade (cron-stamped); absent = not yet graded
  fillState?: "WORKING" | "OPEN" | "EXPIRED"; expiredReason?: string; trailStop?: number;  // server: has the entry traded yet (grading.mjs applyFillStamp)
  filledAt?: number;
  publishMark?: { px: number; at: number };
  gradedR?: number;               // graded R-multiple result (present once resolved)
  actualPnl: number | null;
  createdAt: number;
  notes: string;
  chartUrls?: string[];  // optional charts — render via chartImageList()
  chartUrl?: string;     // legacy single-chart field, still honoured
  wallet: string;
  pfp: string | null;
  displayName: string | null;
  fundingCost72h?: number;
  riskPercent?: number;
  accountSize?: number;
  onChainId?: number;
  onChainTxHash?: string;
  copyCount?: number;
  agent?: boolean; // autonomous-agent call (surfaced from agent:feed:* by lab-api)
  // The base rate this call was taken against, frozen at publish (rides the wholesale
  // thesis spread from /feed) — the version other people see; weak-hist honesty made public.
  sourcePost?: string;   // imported from this post on X (xCallImport.mjs); server keeps only the canonical link
  sourceVerified?: boolean; // server, on read: this call's author wallet holds a verified X handle (app/lib/xHandle.mjs); an imported call (sourcePost) keeps the stricter rule, the wallet must be the one bound to the post's handle
  startedFrom?: string;
  baseRateAtEntry?: { hitRate?: number; expectancyR?: number; revertedPct?: number; samples: number; tier?: string };
  // Append-only lifecycle timeline (app/lib/lifecycle.mjs). Rides the feed payload
  // via the wholesale thesis spread. Narrative only — never affects the grade.
  updates?: { at: number; kind: string; price?: number; sizePct?: number; note?: string }[];
};

const STATUS_CONFIG = {
  ACTIVE:      { label: "ACTIVE",      color: "#d4d4d8", bg: "transparent", border: "#33333a" },
  HIT_TP:      { label: "HIT TP",      color: "#3ecf8e", bg: "transparent", border: "#33333a" },
  STOPPED_OUT: { label: "STOPPED OUT", color: "#f7525f", bg: "transparent", border: "#33333a" },
  INVALIDATED: { label: "INVALIDATED", color: "#a1a1aa", bg: "transparent", border: "#33333a" },
  CLOSED:      { label: "CLOSED",      color: "#a1a1aa", bg: "transparent", border: "#33333a" },
};

// ─── Calc helper (mirrors lab/index.tsx calcThesis) ─────────────────────────
function calcCopy(
  entry: number,
  sl: number,
  tp1: number,
  accountSize: number,
  riskPct: number,
  fundingRate: number,
  _direction: "LONG" | "SHORT",
) {
  if (!entry || !sl || !tp1 || !accountSize || !riskPct) return null;
  const stopDistancePct = Math.abs(entry - sl) / entry;
  const rewardDistance = Math.abs(tp1 - entry) / entry;
  if (stopDistancePct === 0) return null;
  const riskAmount = accountSize * (riskPct / 100);
  const positionSize = Math.min(riskAmount / stopDistancePct, accountSize * 100);
  const leverage = positionSize / accountSize;
  const riskReward = rewardDistance / stopDistancePct;
  const fundingPerPeriod = positionSize * (Math.abs(fundingRate) / 100);
  return { positionSize, leverage, riskReward, riskAmount, fundingPerPeriod };
}

const COPY_PREFS_KEY = "nexus-copy-prefs";

// ─── Copy Modal ──────────────────────────────────────────────────────────────
function CopyModal({
  thesis,
  walletAddress,
  accountBalance,
  onClose,
}: {
  thesis: FeedThesis;
  walletAddress: string;
  accountBalance?: number | null;
  onClose: () => void;
}) {
  useEscapeKey(onClose);
  const ticker = bareTicker(thesis.symbol);
  const traderName = thesis.displayName ?? `${thesis.wallet.slice(0, 6)}…${thesis.wallet.slice(-4)}`;

  // Auto-sized from the connected trading balance — no manual account number to type.
  // A stored override (if the user edited it before) still wins.
  const autoSize = accountBalance != null && accountBalance > 0 ? String(Math.floor(accountBalance)) : "";
  const [accountSize, setAccountSize] = useState(() => {
    try { const stored = JSON.parse(localStorage.getItem(COPY_PREFS_KEY) ?? "{}").accountSize; if (stored) return stored; }
    catch { /* ignore */ }
    return autoSize;
  });
  const usingAutoSize = accountSize === autoSize && autoSize !== "";
  const [riskPct, setRiskPct] = useState(() => {
    try { return JSON.parse(localStorage.getItem(COPY_PREFS_KEY) ?? "{}").riskPct ?? "1.5"; }
    catch { return "1.5"; }
  });
  const [fundingRate, setFundingRate] = useState("0.01");
  const [extraNotes, setExtraNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState("");
  const labWallet = useLabWallet();

  // Persist prefs on change
  useEffect(() => {
    try { localStorage.setItem(COPY_PREFS_KEY, JSON.stringify({ accountSize, riskPct })); }
    catch { /* ignore */ }
  }, [accountSize, riskPct]);

  const accNum = parseFloat(accountSize);
  const riskNum = parseFloat(riskPct);
  const accErr = accountSize !== "" && (isNaN(accNum) || accNum <= 0) ? "must be > 0" : "";
  const riskErr = riskPct !== "" && (isNaN(riskNum) || riskNum < 0.1 || riskNum > 100) ? "must be 0.1–100" : "";
  const hasValidationErr = !!accErr || !!riskErr;

  const calc = useMemo(() => {
    if (hasValidationErr) return null;
    const acc = parseFloat(accountSize);
    const risk = parseFloat(riskPct);
    const fund = parseFloat(fundingRate);
    if (!acc || !risk) return null;
    return calcCopy(
      thesis.entryPrice, thesis.stopLoss, thesis.takeProfit1,
      acc, risk, fund, thesis.direction,
    );
  }, [accountSize, riskPct, fundingRate, thesis, hasValidationErr]);

  const inputStyle: React.CSSProperties = {
    background: "#121417",
    border: "1px solid #232327",
    borderRadius: 12,
    color: "#ededf0",
    fontFamily: "var(--nx-font-mono)",
    fontSize: 11,
    padding: "6px 8px",
    outline: "none",
    width: "100%",
    boxSizing: "border-box",
  };

  const labelStyle: React.CSSProperties = {
    fontSize: 9,
    color: "#a1a1aa",
    fontFamily: "var(--nx-font-mono)",
    marginBottom: 4,
    letterSpacing: "0.05em",
  };

  async function handleSave() {
    if (!calc || hasValidationErr) { setErr("check inputs"); return; }
    setSaving(true);
    setErr("");
    try {
      const attribution = `Copied from ${traderName}${thesis.notes ? `\n\n${thesis.notes}` : ""}${extraNotes ? `\n\n${extraNotes}` : ""}`;

      const newThesis: ThesisTrade = {
        id: `copy_${Date.now()}`,
        symbol: thesis.symbol,
        direction: thesis.direction,
        entryPrice: thesis.entryPrice,
        stopLoss: thesis.stopLoss,
        takeProfit1: thesis.takeProfit1,
        takeProfit2: thesis.takeProfit2,
        // Keep the source's split: TP2 without exitPlan grades as a TP1-only call (callMath copiedExitPlan).
        exitPlan: copiedExitPlan(thesis),
        timeStopH: copiedTimeStop(thesis), // and its time stop: without it the copy grades a different trade
        fillWithinH: copiedFillWindow(thesis), // and its order expiry
        riskPercent: parseFloat(riskPct),
        accountSize: parseFloat(accountSize),
        fundingRate: parseFloat(fundingRate),
        positionSize: calc.positionSize,
        leverage: calc.leverage,
        riskReward: calc.riskReward,
        fundingCost8h: calc.fundingPerPeriod,
        fundingCost24h: calc.fundingPerPeriod * 3,
        fundingCost72h: calc.fundingPerPeriod * 9,
        notes: attribution,
        createdAt: Date.now(),
        status: "ACTIVE",
        actualPnl: null,
        isPublic: false,
        copiedFromWallet: thesis.wallet,
        copiedFromId: thesis.id, // the original, so Copy Trades can show its grade (a private copy is never graded)
      };

      // Signed by this wallet, appended to its FULL record (nothing is written if that can't be read).
      const r = await appendToLab(walletAddress, labWallet, newThesis, {
        copiedFromWallet: thesis.wallet,
        copiedThesisSymbol: thesis.symbol,
        copiedThesisDirection: thesis.direction,
        copiedThesisId: thesis.id,
      });
      if (!r.ok) { setErr(r.error); return; }

      setSaved(true);
      setTimeout(onClose, 1200);
    } catch {
      setErr("Save failed. Check your connection.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: "fixed", inset: 0, zIndex: 1000,
        background: "rgba(0,0,0,0.75)",
        display: "flex", alignItems: "center", justifyContent: "center",
        padding: 16,
      }}
    >
      <div style={{
        background: SURFACE.raised,
        border: "1px solid #232327",
        borderRadius: 12,
        padding: 20,
        width: "100%",
        maxWidth: 420,
        maxHeight: "90vh",
        overflowY: "auto",
      }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
          <div>
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 16, fontWeight: "bold", color: "#fff" }}>
              {ticker}
              <span style={{ fontSize: 11, marginLeft: 8, color: "#ededf0" }}>
                <SideWords text={`${thesis.direction === "LONG" ? "↑" : "↓"} ${thesis.direction}`} />
              </span>
            </div>
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", marginTop: 2 }}>
              copying from {traderName}
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: "none", border: "none", color: "#a1a1aa", cursor: "pointer", fontSize: 16, padding: 0 }}
          >✕</button>
        </div>

        {/* Original levels (read-only) */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(70px, 1fr))", gap: "8px 12px", marginBottom: 16, padding: 10, background: "#121417", borderRadius: 12, border: "1px solid #232327" }}>
          {[
            { label: "ENTRY", val: `$${callPx(thesis.entryPrice)}`, color: "#a1a1aa" },
            { label: "STOP",  val: `$${callPx(thesis.stopLoss)}`,   color: "#f7525f" },
            { label: "TP1",   val: `$${callPx(thesis.takeProfit1)}`, color: "#ededf0" },
            { label: "R:R",   val: fmtRR(callRR(thesis)), color: "#ededf0" },
          ].map(({ label, val, color }) => (
            <div key={label}>
              <div style={{ fontSize: 9, color: "#a1a1aa", fontFamily: "var(--nx-font-mono)" }}>{label}</div>
              <div style={{ fontSize: 11, color, fontFamily: "var(--nx-font-mono)", fontWeight: "bold" }}>{val}</div>
            </div>
          ))}
        </div>

        {/* Editable: account size + risk + funding */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(90px, 1fr))", gap: 10, marginBottom: 4 }}>
          <div>
            <div style={labelStyle}>ACCOUNT SIZE ($){usingAutoSize && <span style={{ color: "#a1a1aa", letterSpacing: 0 }}> · from your balance</span>}</div>
            <input
              style={{ ...inputStyle, borderColor: accErr ? "#d4d4d8" : "#232327" }}
              type="number"
              placeholder="10000"
              value={accountSize}
              onChange={(e) => setAccountSize(e.target.value)}
            />
            {accErr && <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#f7525f", marginTop: 3 }}>{accErr}</div>}
          </div>
          <div>
            <div style={labelStyle}>RISK %</div>
            <input
              style={{ ...inputStyle, borderColor: riskErr ? "#d4d4d8" : "#232327" }}
              type="number"
              placeholder="1.5"
              step="0.1"
              value={riskPct}
              onChange={(e) => setRiskPct(e.target.value)}
            />
            {riskErr && <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#f7525f", marginTop: 3 }}>{riskErr}</div>}
          </div>
          <div>
            <div style={labelStyle}>FUNDING %</div>
            <input
              style={inputStyle}
              type="number"
              placeholder="0.01"
              step="0.001"
              value={fundingRate}
              onChange={(e) => setFundingRate(e.target.value)}
            />
          </div>
        </div>

        {/* Live calc output */}
        <div style={{ marginBottom: 12, marginTop: 10 }}>
          {calc ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(70px, 1fr))", gap: "8px 10px", padding: 10, background: "#181b20", borderRadius: 12, border: "1px solid #232327" }}>
              <div>
                <div style={labelStyle}>YOUR SIZE</div>
                <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 13, color: "#ededf0", fontWeight: "bold" }}>${calc.positionSize.toFixed(0)}</div>
              </div>
              <div>
                <div style={labelStyle}>LEVERAGE</div>
                <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: "bold", color: calc.leverage > 10 ? SIGNAL.watch : "#ededf0" }}>
                  {calc.leverage.toFixed(1)}x
                </div>
              </div>
              <div>
                <div style={labelStyle}>R:R</div>
                <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: "bold", color: "#ededf0" }}>
                  1:{calc.riskReward.toFixed(2)}
                </div>
              </div>
              <div>
                <div style={labelStyle}>MAX LOSS</div>
                <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 13, color: "#f7525f", fontWeight: "bold" }}>${calc.riskAmount.toFixed(2)}</div>
              </div>
            </div>
          ) : (
            <div style={{ padding: 10, background: "#121417", borderRadius: 12, border: "1px solid #232327", fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", textAlign: "center" }}>
              enter account size + risk % to calculate your position
            </div>
          )}
        </div>

        {/* Additional notes */}
        <div style={{ marginBottom: 14 }}>
          <div style={labelStyle}>ADDITIONAL NOTES (optional)</div>
          <textarea
            style={{ ...inputStyle, resize: "vertical", minHeight: 60 }}
            placeholder="your thoughts on this trade..."
            value={extraNotes}
            onChange={(e) => setExtraNotes(e.target.value)}
          />
        </div>

        {/* Attribution preview */}
        <div style={{ marginBottom: 14, padding: 8, background: "#121417", borderRadius: 12, border: "1px solid #232327" }}>
          <div style={labelStyle}>ATTRIBUTION (auto-added to notes)</div>
          <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 9, color: "#a1a1aa", lineHeight: 1.5 }}>
            Copied from {traderName}
          </div>
        </div>

        {/* Error */}
        {err && (
          <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#f7525f", marginBottom: 10 }}>{err}</div>
        )}

        {/* Save button */}
        <button
          onClick={handleSave}
          disabled={saving || saved || !calc || hasValidationErr}
          style={{
            width: "100%",
            background: saved ? "#181b20" : calc && !hasValidationErr ? "#181b20" : "#121417",
            border: `1px solid ${saved ? "#ededf0" : calc && !hasValidationErr ? "#ededf0" : "#232327"}`,
            color: saved ? "#ededf0" : calc && !hasValidationErr ? "#ededf0" : "#33333a",
            fontFamily: "var(--nx-font-ui)",
            fontSize: 12.5,
            padding: "10px 0",
            borderRadius: 12,
            cursor: calc && !saving && !saved && !hasValidationErr ? "pointer" : "default",
          }}
        >
          {saved ? "✓ Saved to Lab" : saving ? "saving..." : "Save to Lab"}
        </button>
      </div>
    </div>
  );
}

// ─── Avatar ──────────────────────────────────────────────────────────────────
function WalletIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="6" width="20" height="14" rx="2" />
      <path d="M16 12h4" />
      <circle cx="18" cy="12" r="1" fill="currentColor" />
      <path d="M6 2h8a2 2 0 0 1 2 2v2H4V4a2 2 0 0 1 2-2z" />
    </svg>
  );
}

// A trader's avatar or name opens their profile, the way every social app does (borst 2026-11-21). An <a> with the
// real href (long-press / new tab work); a tap navigates in-app and never reaches the row or card underneath.
function ProfileLink({ wallet, label, children, style }: { wallet: string; label: string; children: React.ReactNode; style?: React.CSSProperties }) {
  const navigate = useNavigate();
  const to = `/feed/trader/${wallet}`;
  return (
    <a href={to} aria-label={`Open ${label}’s profile`} title="Open profile"
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigate(to); }}
      onKeyDown={(e) => e.stopPropagation()}
      style={{ color: "inherit", textDecoration: "none", cursor: "pointer", minWidth: 0, ...style }}>
      {children}
    </a>
  );
}

function Avatar({ pfp, displayName, size = 32 }: { pfp: string | null; displayName: string | null; size?: number }) {
  const [err, setErr] = useState(false);
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%",
      border: "1px solid #232327", background: "#121417",
      overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center",
      color: "#a1a1aa", flexShrink: 0,
    }}>
      {pfp && !err ? (
        <img src={pfp} alt={displayName ?? ""} onError={() => setErr(true)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        <WalletIcon />
      )}
    </div>
  );
}

// ─── Feed Card ───────────────────────────────────────────────────────────────
function FeedCard({
  thesis,
  markPrice,
  walletAddress,
  onCopy,
  following,
  onFollowToggle,
  social,
  record,
  repeat,
}: {
  record?: { graded: number; wins: number; netR: number };
  repeat?: { record: boolean; note: boolean };
  thesis: FeedThesis;
  markPrice?: number | null;
  walletAddress: string | null;
  onCopy: (t: FeedThesis) => void;
  following: Set<string>;
  onFollowToggle: (wallet: string) => void;
  social?: { c: number; reactions: Record<string, number>; you: string[] };
}) {
  const isMobile = useIsMobile();
  const desk = !useIsMobile(1024);
  const eff = effectiveStatus(thesis);
  const shortAddr = `${thesis.wallet.slice(0, 6)}…${thesis.wallet.slice(-4)}`;
  const ticker = bareTicker(thesis.symbol);
  const isOwnThesis = walletAddress?.toLowerCase() === thesis.wallet.toLowerCase();
  const isFollowing = following.has(thesis.wallet.toLowerCase());
  const navigate = useNavigate();
  // A finished call is a one-line row until tapped (2026-11-14): graded cards were full-height, so a page of
  // closed calls buried the open ones.
  const [expanded, setExpanded] = useState(false);
  const timeAgo = (() => {
    const diff = Date.now() - thesis.createdAt;
    const h = Math.floor(diff / 3600000);
    const d = Math.floor(h / 24);
    if (d > 0) return `${d}d ago`;
    if (h > 0) return `${h}h ago`;
    return "just now";
  })();

  // The status pill carries the grade. Only a graded result takes a money colour (a win's R in
  // green, a loss's in red); an open call, an invalidation and a close stay monochrome.
  const rTxt = typeof thesis.gradedR === "number" ? ` ${thesis.gradedR >= 0 ? "+" : ""}${thesis.gradedR.toFixed(2)}R` : "";
  const runnerStopped = splitRunnerStopped(thesis);
  const timeExit = timeExitLabel(thesis);
  const runnerExit = runnerExitLabel(thesis);   // a breakeven runner's close, in words (callMath)
  const pill = timeExit ? { label: `${timeExit.charAt(0)}${timeExit.slice(1).toLowerCase()}${rTxt}`, color: (thesis.gradedR ?? 0) > 0 ? C.pos : C.neg, border: C.borderStrong }
    : runnerStopped ? { label: `TP1 hit, runner stopped${rTxt}`, color: (thesis.gradedR ?? 0) >= 0 ? C.pos : C.neg, border: C.borderStrong }
    : runnerExit ? { label: `${runnerExit.charAt(0)}${runnerExit.slice(1).toLowerCase().replace("tp1", "TP1").replace("tp2", "TP2")}${rTxt}`, color: C.pos, border: C.borderStrong }
    : eff === "HIT_TP" ? { label: `Won${rTxt}`, color: C.pos, border: C.borderStrong }
    : eff === "STOPPED_OUT" ? { label: `Stopped out${rTxt}`, color: C.neg, border: C.borderStrong }
    : eff === "INVALIDATED" ? { label: "Invalidated", color: C.text.fog, border: C.border }
    : awaitingLabel(thesis) ? { label: awaitingLabel(thesis)!, color: C.text.fog, border: C.borderStrong, dashed: true }
    : { label: "Open", color: C.text.bright, border: C.borderStrong };
  const MONO = "var(--nx-font-mono)", UI = "var(--nx-font-ui)";
  const levels = [
    { label: "ENTRY", val: `$${callPx(thesis.entryPrice)}` },
    { label: "STOP", val: `$${callPx(thesis.stopLoss)}` },
    { label: "TARGET", val: `$${callPx(thesis.takeProfit1)}` },
    { label: "R:R", val: fmtRR(callRR(thesis)).replace(":", " : ") },
    ...(runnerRR(thesis) != null ? [{ label: "RUNNER", val: fmtRR(runnerRR(thesis)).replace(":", " : ") }] : []),
  ];
  const size = (Number(thesis.positionSize) || 0) > 0 ? `$${thesis.positionSize.toFixed(0)}` : null;

  // An open call can be traded by anyone, wallet connected or not: the trade page asks for the wallet itself.
  const tradable = eff === "ACTIVE" && !thesis.gradedOutcome && thesis.fillState !== "EXPIRED";
  const finished = eff === "HIT_TP" || eff === "STOPPED_OUT" || !!timeExit || runnerStopped;
  if (finished && !expanded) {
    const who = thesis.agent ? "Nexus Agent" : (thesis.displayName ?? shortAddr);
    return (
      <div role="button" tabIndex={0} onClick={() => setExpanded(true)} onKeyDown={pressKey(() => setExpanded(true))}
        aria-label={`${ticker} ${thesis.direction} by ${who}, ${pill.label}. Show the call`}
        className="nx-card-interactive nx-feed-done"
        style={{ display: "flex", alignItems: "center", gap: isMobile ? 8 : 10, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: isMobile ? "11px 12px" : "12px 20px", cursor: "pointer" }}>
        <span style={{ fontFamily: UI, fontSize: 16, fontWeight: 600, color: C.text.bright, flexShrink: 0 }}><CoinLink coin={ticker}>{ticker}</CoinLink></span>
        <span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.06em", color: C.text.fog, border: `1px solid ${C.borderStrong}`, borderRadius: 999, padding: "1px 6px", flexShrink: 0 }}><span style={{ color: sideColor(thesis.direction) }}>{thesis.direction === "LONG" ? "↑" : "↓"}{isMobile ? "" : ` ${thesis.direction}`}</span></span>
        <span style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: isMobile ? "normal" : "nowrap", flex: "1 1 0", lineHeight: 1.35 }}>{isMobile ? <><span style={{ display: "block" }}>{who}</span><span style={{ display: "block", fontSize: 11.5 }}>{timeAgo}</span></> : <>{who} · {timeAgo}</>}</span>
        {desk && levels.slice(0, 4).map((l) => (
          <span key={l.label} className="nx-feed-done-lv"><span style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", color: C.text.fog }}>{l.label}</span><span style={{ fontFamily: MONO, fontSize: 12.5, color: C.text.bright }}>{l.val}</span></span>
        ))}
        <span style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, padding: "0 10px", height: 26, display: "inline-flex", alignItems: "center", borderRadius: 999, border: `1px solid ${pill.border}`, color: pill.color, flexShrink: 0 }}>{pill.label}</span>
        <span aria-hidden style={{ color: C.text.fog, fontSize: 14, flexShrink: 0 }}>›</span>
      </div>
    );
  }

  return (
    <div style={{
      background: C.surface,
      border: `1px solid ${C.border}`,
      borderRadius: 12,
      overflow: "hidden",
      opacity: eff === "INVALIDATED" ? 0.65 : 1,
    }}>
      <div style={{ padding: isMobile ? "14px 14px 4px" : "18px 20px 6px" }}>
      {/* Header: who posted it and when, then the grade. Wraps on narrow screens so the pill
          and Follow drop under the identity instead of overlapping it. */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, rowGap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        {thesis.agent
          ? <Avatar pfp={thesis.pfp} displayName={thesis.displayName} size={34} />
          : <ProfileLink wallet={thesis.wallet} label={thesis.displayName ?? shortAddr} style={{ flexShrink: 0, borderRadius: "50%" }}><Avatar pfp={thesis.pfp} displayName={thesis.displayName} size={34} /></ProfileLink>}
        <div style={{ flex: 1, minWidth: isMobile ? 180 : 120 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            {thesis.agent ? (
              <span style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>Nexus Agent</span>
            ) : (
              <ProfileLink wallet={thesis.wallet} label={thesis.displayName ?? shortAddr} style={{ fontFamily: UI, fontSize: 14, fontWeight: 600, color: C.text.bright, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {thesis.displayName ?? shortAddr}
              </ProfileLink>
            )}
            {thesis.agent ? (
              <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: 10, letterSpacing: "0.08em", padding: "1px 6px", borderRadius: 999, border: `1px solid ${C.borderStrong}`, color: C.text.fog }}>AGENT</span>
            ) : (
              <span style={{ flexShrink: 0 }}><NexusTierBadge address={thesis.wallet} /></span>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2, fontFamily: MONO, fontSize: 11, color: C.text.fog, whiteSpace: "nowrap", minWidth: 0 }}>
            <span style={{ flexShrink: 0 }}>{thesis.agent ? "autonomous agent" : thesis.displayName ? shortAddr : "wallet"}</span>
            <span aria-hidden>·</span>
            <span>{timeAgo}</span>
            <FromXLink value={thesis.sourcePost} compact={isMobile} verified={thesis.sourceVerified === true} />
            {thesis.sourceVerified === true && (
              <VerifiedPill value={thesis.sourcePost} compact={isMobile} />
            )}
            {thesis.onChainId !== undefined && (
              thesis.onChainTxHash ? (
                <a href={`https://arbiscan.io/tx/${thesis.onChainTxHash}`} target="_blank" rel="noopener noreferrer"
                  title={`Registered on Arbitrum · call #${thesis.onChainId}`} onClick={(e) => e.stopPropagation()}
                  style={{ color: C.text.fog, textDecoration: "none", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>· ⛓{isMobile ? "" : " onchain"}</a>
              ) : (
                <span title={`Registered on Arbitrum · call #${thesis.onChainId}`}>· ⛓{isMobile ? "" : " onchain"}</span>
              )
            )}
          </div>
        </div>
        {/* The status pill is the ONE open control: it carries the grade and opens the call's page. */}
        <a
          href={`/feed/thesis/${thesis.wallet}/${thesis.id}`}
          onClick={(e) => { e.preventDefault(); navigate(`/feed/thesis/${thesis.wallet}/${thesis.id}`); }}
          title="Open this call"
          className="nx-press"
          style={{ fontFamily: UI, fontSize: 12.5, fontWeight: 600, padding: "0 10px", height: isMobile ? 32 : 26, display: "inline-flex", alignItems: "center", borderRadius: 999, border: `1px ${"dashed" in pill ? "dashed" : "solid"} ${pill.border}`, color: pill.color, flexShrink: 0, whiteSpace: "nowrap", textDecoration: "none", cursor: "pointer" }}
        >
          {pill.label}
        </a>
        {finished && expanded && (
          <button type="button" onClick={() => setExpanded(false)} aria-label="Collapse this call" title="Collapse"
            style={{ fontFamily: UI, fontSize: 13, color: C.text.fog, background: "none", border: `1px solid ${C.border}`, borderRadius: 999, padding: "0 10px", height: isMobile ? 32 : 26, cursor: "pointer", flexShrink: 0 }}>
            Collapse ‹
          </button>
        )}
        {/* Follow: the one identity action in the header. Like / Comment / Share / Copy /
            Message all live in the SocialBar below. */}
        {walletAddress && !isOwnThesis && (
          <button
            onClick={() => onFollowToggle(thesis.wallet.toLowerCase())}
            title={isFollowing ? "Unfollow trader" : "Follow trader"}
            style={{
              flexShrink: 0, fontFamily: UI, fontSize: 12.5, fontWeight: 600, height: isMobile ? 32 : 26, padding: "0 12px",
              borderRadius: 999, cursor: "pointer",
              border: `1px solid ${isFollowing ? C.border : C.accent}`,
              background: isFollowing ? "none" : C.accent,
              color: isFollowing ? C.text.fog : C.canvas,
            }}
          >{isFollowing ? "Following" : "Follow"}</button>
        )}
        {/* The record gets the card's full width, and breaks only between its parts: beside the status pill it was cut mid-word. */}
        {!thesis.agent && !repeat?.record && (
          <div title="Every closed call of this caller in the feed, losses included. Settled from public price." style={{ flexBasis: "100%", marginTop: -2, fontFamily: UI, fontSize: 12, lineHeight: 1.4, color: C.text.fog }}>
            {`Record here: ${recordLine(record)}`.split(" · ").map((part, i) => <Fragment key={part}>{i > 0 && " · "}<span style={{ whiteSpace: "nowrap" }}>{part}</span></Fragment>)}
          </div>
        )}
      </div>

      {/* Market + side. The side is a monochrome chip: it's a position, not P&L. */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <span style={{ fontFamily: UI, fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em", color: C.text.bright, lineHeight: 1 }}><CoinLink coin={ticker}>{ticker}</CoinLink></span>
        <span style={{ fontFamily: MONO, fontSize: 11, fontWeight: 600, letterSpacing: "0.06em", color: C.text.bright, border: `1px solid ${C.borderStrong}`, borderRadius: 999, padding: "2px 7px" }}>
          <SideWords text={`${thesis.direction === "LONG" ? "↑" : "↓"} ${thesis.direction}`} />
        </span>
        {(Number(thesis.leverage) || 0) > 0 && <span style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog }}>{thesis.leverage.toFixed(1)}x</span>}
        {size && <span style={{ fontFamily: MONO, fontSize: 12, color: C.text.fog }}>· {size} size</span>}
        {(thesis.copyCount ?? 0) > 0 && (
          <span style={{ fontFamily: MONO, fontSize: 11, color: C.text.fog }}>
            · {thesis.copyCount} {thesis.copyCount === 1 ? "copy" : "copies"}
          </span>
        )}
      </div>

      {/* The levels: five fixed slots, monochrome (a stop is a level, not a loss). */}
      <div className="nx-feed-levels" style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: isMobile ? "12px 6px" : "12px 16px", marginBottom: 12 }}>
        {levels.map(({ label, val }) => (
          <div key={label} style={{ minWidth: 0 }}>
            <div style={{ fontFamily: UI, fontSize: isMobile ? 13 : 15, letterSpacing: isMobile ? "-0.01em" : undefined, fontWeight: 600, color: C.text.bright, fontVariantNumeric: "tabular-nums", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{val}</div>
            <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.fog, marginTop: 3 }}>{label}</div>
          </div>
        ))}
      </div>

      {/* Base rate at entry (Grok) — the frozen odds this call was taken against, made
          PUBLIC: the version other people see, weak hist and all. */}
      {thesis.baseRateAtEntry && (() => {
        const br = thesis.baseRateAtEntry!;
        // New cards freeze the reversion clock (revertedPct); old cards keep the backtest number.
        const isRev = br.revertedPct != null;
        const weak = isRev ? br.revertedPct! <= 42 : (br.hitRate ?? 0) < 40 || (br.expectancyR ?? 0) < 0;
        return (
          <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", marginBottom: 12, fontFamily: MONO, fontSize: 11.5, lineHeight: 1.5 }}>
            <span style={{ fontSize: 10, letterSpacing: "0.12em", color: C.text.fog }}>BASE RATE AT ENTRY</span>
            <span style={{ color: weak ? SIGNAL.watch : C.text.fog }}>taken vs <b style={{ color: weak ? SIGNAL.watch : C.text.fog }}>{isRev ? `${br.revertedPct}% reverted` : `${br.hitRate}% hit · ${br.expectancyR! >= 0 ? "+" : ""}${br.expectancyR}R`}</b> · n={br.samples}{weak ? " — a weak hist, taken anyway" : ""}</span>
          </div>
        );
      })()}

      {/* No position yet (a resting entry price hasn't reached, or not checked): the order, not P&L. */}
      <AwaitingFill thesis={thesis} markPrice={markPrice} style={{ marginBottom: 12 }} />

      {/* Live P&L — only for a call whose entry has traded (callLifecycle OPEN) */}
      {showsLivePnl(thesis) && markPrice != null && (() => {
        const { pnl, pct } = calcUnrealizedPnl(thesis.direction, thesis.entryPrice, markPrice, thesis.positionSize);
        const toSL = distancePct(markPrice, thesis.stopLoss);
        const toTP = distancePct(markPrice, thesis.takeProfit1);
        const isWinning = pnl > 0 || (pnl === 0 && pct >= 0);
        // Live P&L stats: on phones drop to a 2×2 grid so the UNREALIZED value (dollars +
        // parenthetical %) gets a full-width cell and can't spill into TO SL; desktop keeps 4-up.
        return (
          <div style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(2, minmax(0, 1fr))" : "repeat(4, minmax(0, 1fr))", gap: "12px 16px", marginBottom: 12, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
            {[
              { label: "MARK", val: `$${callPx(markPrice)}`, color: C.text.bright },
              // Public calls carry no size: read the move in R and %, never a "$0.00" that ignores the mark.
              (Number(thesis.positionSize) || 0) > 0
                ? { label: "UNREALIZED", val: `${pnl >= 0 ? "+" : ""}$${pnl.toFixed(2)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)`, color: isWinning ? C.pos : C.neg }
                : { label: "MOVE", val: fmtLiveMove(liveMove(thesis, markPrice)), color: pct >= 0 ? C.pos : C.neg },
              { label: "TO STOP", val: `${toSL.toFixed(2)}%`, color: C.text.bright },
              { label: "TO TARGET", val: `${toTP.toFixed(2)}%`, color: C.text.bright },
            ].map(({ label, val, color }) => (
              <div key={label} style={{ minWidth: 0 }}>
                <div style={{ fontFamily: UI, fontSize: 15, fontWeight: 600, color, fontVariantNumeric: "tabular-nums", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{val}</div>
                <div style={{ fontFamily: MONO, fontSize: 10, letterSpacing: "0.12em", color: C.text.fog, marginTop: 3 }}>{label}</div>
              </div>
            ))}
          </div>
        );
      })()}

      {/* Outcome is the public-price result only — no self-reported P&L. When the tape
          has resolved the call, we say so; the dollar figure a trader could type is
          gone (the status badge above already reflects the objective grade). */}

      {/* Charts — user-supplied, so ALWAYS through chartImageList (fails closed per item). */}
      {(() => {
        const charts = chartImageList(thesis);
        if (!charts.length) return null;
        return (
          <div style={{ display: "grid", gridTemplateColumns: charts.length === 1 ? "1fr" : "1fr 1fr", gap: 6, marginTop: 8 }}>
            {charts.map((src, i) => (
              <a key={i} href={src} target="_blank" rel="noopener noreferrer"
                 onClick={(e) => e.stopPropagation()} style={{ display: "block" }}>
                <img
                  src={src} alt={`${thesis.symbol} chart ${i + 1}`} loading="lazy" referrerPolicy="no-referrer"
                  style={{ width: "100%", maxHeight: charts.length === 1 ? 260 : 170, objectFit: "contain", borderRadius: 12, border: "1px solid #232327", background: "#050608" }}
                />
              </a>
            ))}
          </div>
        );
      })()}

      {/* Notes */}
      {thesis.notes && !repeat?.note && (
        <div style={{
          fontFamily: UI, fontSize: 13.5, color: C.text.fog,
          borderTop: `1px solid ${C.border}`, paddingTop: 12, marginTop: 4, marginBottom: 4,
          lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-word",
        }}>
          {thesis.notes}
        </div>
      )}

      {/* ── LIVE UPDATES — the call as an unfolding story, not a frozen post.
          Shows the most recent couple of updates + how much is still on. This is
          also the cheapest cold-start content: one call yields many posts.
          Self-reported narrative — the settled outcome still comes from the
          originally-posted levels. */}
      {(() => {
        const st = lifecycleState(thesis as unknown as Record<string, unknown>);
        if (!st.count) return null;
        const recent = st.timeline.slice(-2);
        return (
          <div style={{ borderTop: "1px solid #232327", paddingTop: 8, marginTop: 6 }}>
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa", letterSpacing: "0.1em", marginBottom: 5 }}>
              UPDATES · {st.count}{!st.closed && <span> · {st.size}% still on</span>}{st.closed && <span> · closed</span>}
            </div>
            {recent.map((u: { at: number; kind: string; note?: string }, i: number) => (
              <div key={`${u.at}-${i}`} style={{ display: "flex", gap: 6, alignItems: "baseline", marginBottom: 2 }}>
                <span style={{ flexShrink: 0, fontFamily: "var(--nx-font-mono)", fontSize: 9, color: "#a1a1aa" }}>{updateKind(u.kind)?.glyph}</span>
                <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#d4d4d8" }}><SideWords text={describeUpdate(u)} /></span>
                {u.note && <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 10, color: "#a1a1aa", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>— {u.note}</span>}
              </div>
            ))}
          </div>
        );
      })()}

      {/* Native social layer — one-tap 🔥 like, inline comments, one-tap ↗ Share to X
          (the distribution loop). No panels; everything happens in place. */}
      <SocialBar
        thesisId={thesis.id}
        walletAddress={walletAddress}
        authorWallet={thesis.wallet}
        initialReactions={social?.reactions}
        initialYouReacted={social?.you}
        initialCommentCount={social?.c ?? 0}
        shareHref={xShareHref(
          (thesis.gradedOutcome === "WIN" || thesis.gradedOutcome === "LOSS")
            // Resolved → lead with the RESULT, not the planned R:R.
            ? `${ticker} ${thesis.direction}. Settled ${thesis.gradedOutcome}${typeof thesis.gradedR === "number" ? ` ${thesis.gradedR >= 0 ? "+" : ""}${thesis.gradedR.toFixed(2)}R` : ""}.\n\nFirst touch vs public price. The tape marked it, not me.\n\nSettled on Nexus Trading Labs.`
            : `${ticker} ${thesis.direction}${leverageInline(thesis.leverage)}.\n\nEntry $${callPx(thesis.entryPrice)}. Stop $${callPx(thesis.stopLoss)}. TP $${callPx(thesis.takeProfit1)}. R:R ${fmtRR(callRR(thesis))}.\n\nSettled against public price on Nexus Trading Labs.`
        , `https://og.nexustradinglabs.com/share/thesis/${thesis.wallet.toLowerCase()}/${thesis.id}`)}
        onTrade={tradable ? () => navigate(callTradeHref({ symbol: thesis.symbol, direction: thesis.direction })) : undefined}
        onCopy={() => onCopy(thesis)}
        canCopy={!!walletAddress && !isOwnThesis}
        onMessage={() => navigate(`/messages?dm=${thesis.wallet}&re=${encodeURIComponent(`Re: your ${ticker} ${thesis.direction} call. `)}`)}
        canMessage={!!walletAddress && !isOwnThesis}
      />
      </div>
    </div>
  );
}

// ─── Leaderboard ─────────────────────────────────────────────────────────────
type TraderStats = {
  wallet: string;
  displayName: string | null;
  pfp: string | null;
  total: number;
  wins: number;
  losses: number;
  active: number;
  invalidated: number;
  winRate: number;
  avgRR: number;
  bestRR: number;
  bestTicker: string;
};

function buildLeaderboard(feed: FeedThesis[]): TraderStats[] {
  const map = new Map<string, TraderStats>();

  for (const t of feed) {
    const key = t.wallet.toLowerCase();
    if (!map.has(key)) {
      map.set(key, {
        wallet: t.wallet,
        displayName: t.displayName,
        pfp: t.pfp,
        total: 0, wins: 0, losses: 0, active: 0, invalidated: 0,
        winRate: 0, avgRR: 0, bestRR: 0, bestTicker: "",
      });
    }
    const s = map.get(key)!;
    s.total++;
    if (t.status === "ACTIVE") s.active++;
    else if (t.status === "HIT_TP") s.wins++;
    else if (t.status === "STOPPED_OUT") s.losses++;
    else if (t.status === "INVALIDATED") s.invalidated++;

    if (t.riskReward > s.bestRR) {
      s.bestRR = t.riskReward;
      s.bestTicker = bareTicker(t.symbol);
    }
  }

  // Compute derived stats
  for (const s of map.values()) {
    const closed = s.wins + s.losses;
    s.winRate = closed > 0 ? (s.wins / closed) * 100 : 0;

    // Avg R:R from all theses for this wallet
    const walletTheses = feed.filter(t => t.wallet.toLowerCase() === s.wallet.toLowerCase());
    const rrs = walletTheses.map((t) => callRR(t)).filter((r): r is number => r != null);
    s.avgRR = rrs.length > 0 ? rrs.reduce((a, b) => a + b, 0) / rrs.length : 0;
  }

  // Per-wallet display stats only, unordered: these counts are the Lab's own statuses, so the
  // board never ranks on them (LeaderboardView ranks graded callers only).
  return [...map.values()];
}


function LeaderboardView({ feed, walletAddress, onCopy }: {
  feed: FeedThesis[];
  walletAddress: string | null;
  onCopy: (t: FeedThesis) => void;
}) {
  const isMobile = useIsMobile();
  const agentWallet = useLabWallet(); // signs the autocopy change (WalletConnect / embedded too)
  const [expandedWallet, setExpandedWallet] = useState<string | null>(null);
  const board = useMemo(() => buildLeaderboard(feed), [feed]);
  const navigate = useNavigate();

  // ⚡ Autocopy a verified caller — your agent mirrors their next public call at your
  // own risk (backend reads config.autocopy.leaders → caller:latest). Load who you
  // already copy from your agent config; toggle by GET→merge→PUT (owner-authed).
  const [copyLeaders, setCopyLeaders] = useState<Set<string>>(new Set());
  const [copyBusy, setCopyBusy] = useState<string | null>(null);
  const [copyMsg, setCopyMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!walletAddress) { setCopyLeaders(new Set()); return; }
    let dead = false;
    fetch(`${API_BASE}/agent/${walletAddress}`).then((r) => r.json())
      .then((d) => { if (!dead) setCopyLeaders(new Set((d?.config?.autocopy?.leaders || []).map((w: string) => w.toLowerCase()))); })
      .catch(() => { /* no agent yet */ });
    return () => { dead = true; };
  }, [walletAddress]);
  async function toggleCopyCaller(callerWallet: string) {
    if (!walletAddress) return;
    const lw = callerWallet.toLowerCase();
    setCopyBusy(lw); setCopyMsg(null);
    try {
      const cur = await fetch(`${API_BASE}/agent/${walletAddress}`).then((r) => r.json()).catch(() => null);
      const config = cur?.config;
      if (!config) { setCopyMsg("Set up your agent in the Lab first. Autocopy runs through it."); return; }
      const leaders = (config.autocopy?.leaders || []).map((w: string) => w.toLowerCase());
      const following = leaders.includes(lw);
      const next = following ? leaders.filter((w: string) => w !== lw) : [...leaders, lw];
      const nextConfig = { ...config, autocopy: { enabled: next.length > 0, leaders: next } };
      // Every save rides the 24h trading session; an AUTONOMOUS one adds a confirmation when the server asks (agentLive).
      const send = (auth: object) => agentRequest(`${API_BASE}/agent/${walletAddress}/config`, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ config: nextConfig, ...auth }),
      }, { fallback: "Couldn't update autocopy" });
      const res = configIsLive(nextConfig)
        ? await (await import("@/pages/lab/agentLive")).agentLive(walletAddress, agentWallet, "agent.config", send)
        : await agentAuthed(walletAddress, agentWallet, false, send);
      if (!res.ok) throw new Error(res.line);
      setCopyLeaders(new Set(next));
      setCopyMsg(following ? "Stopped copying" : cur?.state?.active ? "Autocopying. Your agent mirrors their next call." : "Autocopy set. Activate your agent to start.");
      setTimeout(() => setCopyMsg(null), 3500);
    } catch (e) { setCopyMsg(e instanceof Error && e.message ? e.message : "Couldn't update autocopy"); } finally { setCopyBusy(null); }
  }

  // Trustless call grades (public-price graded, on-chain anchored) keyed by wallet.
  type GradedEntry = {
    displayName: string | null; pfp: string | null;
    hitRate: number; avgR: number; calls: number; score: number;
    meritRank: { tier: string; title: string; glyph: string } | null;
    rSeries: number[];
    discipline: { score: number; scored: number } | null;
    regimeEdge: { best: { bucket: string; avgR: number; calls: number } } | null;
    calibration: { calibrated: boolean; inverted: boolean; gap: number } | null;
    contrarian: { calls: number; avgR: number; edge: number; score: number } | null;
  };
  type EmergingEntry = { displayName: string | null; pfp: string | null; calls: number; toQualify: number };
  const [graded, setGraded] = useState<Map<string, GradedEntry>>(new Map());
  const [emerging, setEmerging] = useState<Map<string, EmergingEntry>>(new Map());
  const [showEmerging, setShowEmerging] = useState(false);
  const [callLedger, setCallLedger] = useState<{ ledgerHash?: string; onChain?: { verified?: boolean; explorer?: string } | null } | null>(null);
  const [gradedState, setGradedState] = useState<"loading" | "ok" | "error">("loading");
  useEffect(() => {
    let cancel = false;
    Promise.all([
      fetch(`${API_BASE}/theses/leaderboard`).then((r) => r.json()).catch(() => null),
      fetch(`${API_BASE}/theses/ledger`).then((r) => r.json()).catch(() => null),
    ]).then(([lb, led]) => {
      if (cancel) return;
      setGradedState(lb && Array.isArray(lb.leaderboard) ? "ok" : "error");
      const m = new Map<string, GradedEntry>();
      for (const e of (lb?.leaderboard || [])) {
        if (e.wallet) m.set(e.wallet.toLowerCase(), {
          displayName: e.displayName ?? null, pfp: e.pfp ?? null,
          hitRate: e.hitRate, avgR: e.avgR, calls: e.calls, score: e.score,
          meritRank: e.meritRank ?? null, rSeries: Array.isArray(e.rSeries) ? e.rSeries : [],
          discipline: e.discipline ?? null, regimeEdge: e.regimeEdge ?? null,
          calibration: e.calibration ?? null, contrarian: e.contrarian ?? null,
        });
      }
      setGraded(m);
      const em = new Map<string, EmergingEntry>();
      for (const e of (lb?.emerging || [])) {
        if (e.wallet) em.set(e.wallet.toLowerCase(), { displayName: e.displayName ?? null, pfp: e.pfp ?? null, calls: e.calls, toQualify: e.callsToQualify });
      }
      setEmerging(em);
      setCallLedger(led || null);
    });
    return () => { cancel = true; };
  }, []);

  // Only callers graded from public price are ranked, in the grader's own order
  // (/theses/leaderboard). EMERGING callers (1–4 graded calls) are tucked into a
  // collapsed secondary row so dash-only placeholders don't dilute the ranked board.
  const { verifiedRows, emergingRows } = useMemo(() => {
    const byWallet = new Map(board.map((t) => [t.wallet.toLowerCase(), t]));
    const build = (w: string) => {
      const g = graded.get(w) || null;
      const em = emerging.get(w) || null;
      const base: TraderStats = byWallet.get(w) ?? { wallet: w, displayName: null, pfp: null, total: 0, wins: 0, losses: 0, active: 0, invalidated: 0, winRate: 0, avgRR: 0, bestRR: 0, bestTicker: "" };
      return {
        ...base,
        displayName: base.displayName ?? g?.displayName ?? em?.displayName ?? null,
        pfp: base.pfp ?? g?.pfp ?? em?.pfp ?? null,
        graded: g,
        emerging: em,
      };
    };
    return {
      verifiedRows: [...graded.keys()].map(build),                        // Map order = the grader's rank
      emergingRows: [...emerging.keys()].filter((w) => !graded.has(w)).map(build),
    };
  }, [board, graded, emerging]);

  if (gradedState === "loading") {
    return <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 9, color: C.text.fog, padding: "12px 2px" }}>LOADING VERIFIED CALLERS…</div>;
  }
  if (gradedState === "error") {
    return <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.fog, padding: "12px 2px" }}>The verified callers board didn’t load. Nothing is ranked until it does.</div>;
  }
  if (verifiedRows.length === 0 && emergingRows.length === 0) {
    return <FeedEmptyState variant="ranks" />;
  }

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "6px 14px", marginBottom: 10, paddingLeft: 2 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <div style={{ width: 6, height: 6, borderRadius: "50%", background: graded.size > 0 ? C.text.bright : C.brand }} />
          <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, color: C.text.fog }}>
            {graded.size > 0
              ? `${graded.size} verified caller${graded.size !== 1 ? "s" : ""} · settled from public price`
              : `No verified callers yet · ${emergingRows.length} emerging caller${emergingRows.length !== 1 ? "s" : ""} · 5 closed calls to rank`}
          </span>
        </div>
        {callLedger?.ledgerHash && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, letterSpacing: "0.14em", color: C.text.fog }}>CALL LEDGER</span>
            <code style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10.5, color: C.text.fog, background: C.canvas, border: `1px solid ${C.border}`, borderRadius: 999, padding: "2px 7px" }}>
              {callLedger.ledgerHash.slice(0, 10)}…{callLedger.ledgerHash.slice(-8)}
            </code>
            <a href={`${API_BASE}/theses/ledger`} target="_blank" rel="noopener noreferrer" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.fog, textDecoration: "none" }}>verify ↗</a>
            {callLedger.onChain?.verified && (
              <a href={callLedger.onChain.explorer || "#"} target="_blank" rel="noopener noreferrer" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: C.text.fog, textDecoration: "none" }}>· ⛓ on-chain record ↗</a>
            )}
          </div>
        )}
      </div>
    {copyMsg && <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: C.text.bright, marginBottom: 8, paddingLeft: 2 }}>⚡ {copyMsg}</div>}
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {verifiedRows.map((trader, i) => {
        const rank = i + 1;
        const g = trader.graded!;
        const gWins = Math.round((g.hitRate / 100) * g.calls);
        const gLosses = Math.max(0, g.calls - gWins);
        const shortAddr = `${trader.wallet.slice(0, 6)}…${trader.wallet.slice(-4)}`;
        const isExpanded = expandedWallet === trader.wallet.toLowerCase();
        const traderTheses = feed.filter(t => t.wallet.toLowerCase() === trader.wallet.toLowerCase());
        const isOwn = walletAddress?.toLowerCase() === trader.wallet.toLowerCase();

        return (
          <div key={trader.wallet} className="nx-obsidian-card nx-obsidian-interactive" style={{
            borderColor: rank === 1 ? C.borderStrong : undefined,
            borderRadius: 18,
            overflow: "hidden",
          }}>
            {/* Verified caller row */}
            <div role="button" tabIndex={0}
              className="nx-ranks-row"
              onClick={() => setExpandedWallet(isExpanded ? null : trader.wallet.toLowerCase())} onKeyDown={pressKey(() => setExpandedWallet(isExpanded ? null : trader.wallet.toLowerCase()))}
            >
              {/* Rank */}
              <div className="nx-ranks-rank" style={{ fontFamily: "var(--nx-font-ui)", fontSize: 15, fontWeight: 600, color: C.text.bright }}>
                #{rank}
              </div>

              {/* Circular Obsidian Mercury Avatar (reuses #946 ProofAvatar) */}
              <ProfileLink wallet={trader.wallet} label={trader.displayName ?? shortAddr} style={{ gridArea: "avatar", flexShrink: 0, borderRadius: "50%" }}>
                <ProofAvatar src={trader.pfp} name={trader.displayName ?? shortAddr} seed={trader.wallet} size={isMobile ? 36 : 40} />
              </ProfileLink>

              {/* Identity */}
              <div className="nx-ranks-identity">
                <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <ProfileLink wallet={trader.wallet} label={trader.displayName ?? shortAddr} style={{ fontFamily: "var(--nx-font-ui)", fontSize: 15, fontWeight: 600, color: C.text.bright, letterSpacing: "-0.01em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {trader.displayName ?? shortAddr}
                  </ProfileLink>
                  {isOwn && <span style={{ fontFamily: "var(--nx-font-mono)", color: C.text.fog, fontSize: 10, letterSpacing: "0.1em", flexShrink: 0 }}>YOU</span>}
                </div>
                <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 5, marginTop: 5 }}>
                  <span className="nx-proof-pill nx-proof-pill-live" title="Closed calls, settled from public price.">✓ Verified</span>
                  {g.meritRank && <span className="nx-proof-pill" title={`${g.meritRank.title}. Earned from closed calls. Not bought.`}>{g.meritRank.title}</span>}
                  {g.calibration?.calibrated && <span className="nx-proof-pill" title="Their calls split at the median of their own stated size or R:R. A small sample, not a rating.">Bigger calls +{g.calibration.gap}R vs smaller</span>}
                  {g.contrarian && g.contrarian.avgR > 0 && (
                    <span
                      className="nx-proof-pill"
                      title={`Calls made against the crowd's lean at post time: +${g.contrarian.avgR}R average over ${g.contrarian.calls}; ${g.contrarian.edge >= 0 ? "+" : ""}${g.contrarian.edge}R vs their calls with the crowd. A small sample, not a rating.`}
                    >
                      Against the crowd +{g.contrarian.avgR}R · {g.contrarian.calls}
                    </span>
                  )}
                  <NexusTierBadge address={trader.wallet} />
                </div>
                <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10.5, color: C.text.fog, marginTop: 5, lineHeight: 1.45 }}>
                  {g.hitRate.toFixed(0)}% hit · <span title="R = profit per call in multiples of what was risked. +1R made the risk back. +2R made twice it. Averaged across every closed call.">{g.avgR > 0 ? "+" : ""}{g.avgR.toFixed(2)}R avg</span> · {g.calls} closed call{g.calls !== 1 ? "s" : ""}
                  {g.regimeEdge && (
                    <span title="Their highest average R among market states with 5+ closed calls, classified from the candles before each call. A slice of their own record, not a rating.">
                      {" "}· {REGIME_LABEL[g.regimeEdge.best.bucket] ?? g.regimeEdge.best.bucket}: {g.regimeEdge.best.avgR > 0 ? "+" : ""}{Number(g.regimeEdge.best.avgR).toFixed(2)}R over {g.regimeEdge.best.calls}
                    </span>
                  )}
                </div>
              </div>

              {/* Aligned stats + R-curve sparkline */}
              <div className="nx-ranks-stats">
                <div className="nx-ranks-stat-curve">
                  <div className="nx-ranks-stat-label" title="Running profit across closed calls, in R. Up and to the right = right, consistently.">R CURVE</div>
                  {g.rSeries.length >= 2
                    ? <Sparkline points={g.rSeries} width={isMobile ? 64 : 76} height={22} />
                    : <span style={{ fontFamily: "var(--nx-font-ui)", fontSize: 13, color: C.text.fog }}>—</span>}
                </div>
                <div className="nx-ranks-stat nx-ranks-stat-win">
                  <div className="nx-ranks-stat-label">WIN RATE</div>
                  <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: isMobile ? 15 : 16, fontWeight: 600, color: C.text.bright }}>
                    {g.hitRate.toFixed(0)}%
                  </div>
                </div>
                <div className="nx-ranks-stat nx-ranks-stat-wl">
                  <div className="nx-ranks-stat-label">W / L</div>
                  <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: isMobile ? 13 : 14, fontWeight: 600, whiteSpace: "nowrap" }}>
                    <span style={{ color: C.pos }}>{gWins}</span>
                    <span style={{ color: C.text.fog }}>/</span>
                    <span style={{ color: C.neg }}>{gLosses}</span>
                  </div>
                </div>
                <div className="nx-ranks-stat nx-ranks-stat-rr" title="Average planned reward-to-risk across this caller's public calls, read from their entry, stop and first target.">
                  <div className="nx-ranks-stat-label">R:R</div>
                  <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: isMobile ? 13 : 14, fontWeight: 600, color: C.text.bright, whiteSpace: "nowrap" }}>
                    1:{trader.avgRR.toFixed(1)}
                  </div>
                </div>
                <div className="nx-ranks-stat nx-ranks-stat-act">
                  <div className="nx-ranks-stat-label">ACTIVE</div>
                  <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: isMobile ? 13 : 14, fontWeight: 600, color: trader.active > 0 ? C.text.bright : C.text.fog }}>
                    {trader.active}
                  </div>
                </div>
              </div>

              {/* Trailing Autocopy + expand chevron */}
              <div className="nx-ranks-trail">
                {walletAddress && !isOwn && (
                  <button
                    onClick={(e) => { e.stopPropagation(); toggleCopyCaller(trader.wallet); }}
                    disabled={copyBusy === trader.wallet.toLowerCase()}
                    title="Your agent mirrors this caller's next public call. Your size, mode and guardrails."
                    style={{
                      flexShrink: 0, fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600,
                      background: copyLeaders.has(trader.wallet.toLowerCase()) ? C.accent : "none",
                      color: copyLeaders.has(trader.wallet.toLowerCase()) ? C.canvas : C.text.bright,
                      border: `1px solid ${C.accent}`, borderRadius: 999, height: 28, padding: "0 11px", cursor: "pointer", whiteSpace: "nowrap",
                    }}
                  >
                    {copyLeaders.has(trader.wallet.toLowerCase()) ? "Copying" : "Autocopy"}
                  </button>
                )}
                <div aria-hidden style={{ color: C.text.fog, fontSize: 14, width: 12, textAlign: "center", flexShrink: 0, transform: isExpanded ? "rotate(90deg)" : "none", transition: "transform 0.15s" }}>
                  ›
                </div>
              </div>
            </div>

            {/* Expanded: trader's theses */}
            {isExpanded && (
              <div style={{ borderTop: "1px solid #232327", padding: "10px 16px", display: "flex", flexDirection: "column", gap: 8 }}>
                {/* Profile link */}
                <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginBottom: 4 }}>
                  {/* Message this caller — wrapped so it doesn't toggle the row */}
                  <span role="presentation" onClick={(e) => e.stopPropagation()} style={{ display: "inline-flex" }}>
                    <MessageTraderButton wallet={trader.wallet} myWallet={walletAddress} variant="full" label="⬡ MESSAGE" />
                  </span>
                  {/* Verify the caller's real venue record before copying them. */}
                  <a
                    href={`/analyze?address=${trader.wallet}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    title="X-Ray this wallet's perp record on Hyperliquid and Orderly."
                    className="nx-btn nx-btn-icon"
                    style={{ textDecoration: "none" }}
                  >
                    ⌕ X-RAY ↗
                  </a>
                  <button
                    className="nx-btn nx-btn-icon"
                    onClick={(e) => { e.stopPropagation(); navigate(`/feed/trader/${trader.wallet}`); }}
                  >
                    VIEW PROFILE
                  </button>
                </div>
                {traderTheses.length === 0 ? (
                  <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#a1a1aa" }}>no theses</div>
                ) : traderTheses.map((t) => {
                  const cfg = STATUS_CONFIG[effectiveStatus(t)] ?? STATUS_CONFIG.ACTIVE;
                  const ticker = bareTicker(t.symbol);
                  return (
                    <div key={t.id} style={{
                      background: "#050608", border: `1px solid ${C.border}`,
                      borderRadius: 18, padding: "10px 12px",
                      display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap",
                    }}>
                      <div style={{ flex: 1, minWidth: isMobile ? 180 : 120 }}>
                        <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 13, fontWeight: "bold", color: "#fff" }}>{ticker}</span>
                        <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 11, marginLeft: 8, color: C.text.fog }}>
                          <SideWords text={`${t.direction === "LONG" ? "↑" : "↓"} ${t.direction}`} />
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 16 }}>
                        {[
                          { label: "ENTRY", val: `$${callPx(t.entryPrice)}`, color: "#a1a1aa" },
                          { label: "R:R",   val: fmtRR(callRR(t)), color: C.text.bright },
                        ].map(({ label, val, color }) => (
                          <div key={label}>
                            <div style={{ fontSize: 7, color: "#a1a1aa", fontFamily: "var(--nx-font-mono)" }}>{label}</div>
                            <div style={{ fontSize: 11, color, fontFamily: "var(--nx-font-mono)" }}>{val}</div>
                          </div>
                        ))}
                      </div>
                      <div style={{
                        fontFamily: "var(--nx-font-mono)", fontSize: 9, padding: "2px 6px",
                        borderRadius: 999, background: cfg.bg, border: `1px solid ${cfg.border}`, color: cfg.color,
                      }}>{cfg.label}</div>
                      {walletAddress && !isOwn && (
                        <button
                          onClick={(e) => { e.stopPropagation(); onCopy(t); }}
                          style={{
                            background: "none", border: "1px solid #232327", borderRadius: 999,
                            color: "#a1a1aa", fontFamily: "var(--nx-font-ui)", fontSize: 12,
                            padding: "2px 6px", cursor: "pointer",
                          }}
                        >Copy</button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
    {emergingRows.length > 0 && (
      <div style={{ marginTop: 10, background: C.surfaceAlt, border: `1px solid ${C.border}`, borderRadius: 18, overflow: "hidden" }}>
        <button
          type="button"
          className="nx-ranks-emerging-btn"
          aria-expanded={showEmerging}
          onClick={() => setShowEmerging((v) => !v)}
        >
          <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexWrap: "wrap" }}>
            <span style={{ color: C.text.bright, fontWeight: 500 }}>
              {emergingRows.length} emerging caller{emergingRows.length !== 1 ? "s" : ""}
            </span>
            <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10.5, color: C.text.fog }}>
              5 closed calls to rank
            </span>
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0, fontFamily: "var(--nx-font-mono)", fontSize: 10.5, color: C.text.fog }}>
            {showEmerging ? "Hide" : "Show"}
            <span aria-hidden style={{ display: "inline-block", fontSize: 13, transform: showEmerging ? "rotate(90deg)" : "none", transition: "transform 0.15s" }}>›</span>
          </span>
        </button>
        {showEmerging && (
          <div style={{ borderTop: `1px solid ${C.border}` }}>
            {emergingRows.map((row, idx) => {
              const shortAddr = `${row.wallet.slice(0, 6)}…${row.wallet.slice(-4)}`;
              const label = row.displayName ?? shortAddr;
              const info = row.emerging;
              return (
                <div
                  key={row.wallet}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "9px 14px",
                    borderTop: idx === 0 ? "none" : `1px solid ${C.border}`,
                    minWidth: 0,
                  }}
                >
                  <ProfileLink wallet={row.wallet} label={label} style={{ flexShrink: 0, borderRadius: "50%" }}>
                    <ProofAvatar src={row.pfp} name={label} seed={row.wallet} size={28} />
                  </ProfileLink>
                  <ProfileLink wallet={row.wallet} label={label} style={{ fontFamily: "var(--nx-font-ui)", fontSize: 13.5, fontWeight: 500, color: C.text.bright, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: "1 1 0" }}>
                    {label}
                  </ProfileLink>
                  {info && (
                    <span
                      className="nx-proof-pill"
                      title="Closed calls. 5 to become a Verified Caller."
                      style={{ color: SIGNAL.watch, borderColor: LAB_LINE.watch, background: SIGNAL.watchBg }}
                    >
                      {info.toQualify} to verify
                    </span>
                  )}
                  <span style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10.5, color: C.text.fog, flexShrink: 0, whiteSpace: "nowrap" }}>
                    {info ? `${info.calls} settled` : shortAddr}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    )}
    </>
  );
}

// ─── Cold-start empty state ──────────────────────────────────────────────────
// A recruit landing on an empty feed should see an invitation, not a dead app.
function FeedEmptyState({ variant }: { variant: "feed" | "ranks" }) {
  const navigate = useNavigate();
  const isRanks = variant === "ranks";
  const steps = [
    { n: "01", title: "Plan a thesis", desc: "Size it in the Nexus Thesis Engine. Entry, stop, targets, R:R." },
    { n: "02", title: "Publish it", desc: "Publish it to the feed. The server stamps the time; a published call can't be edited or deleted." },
    { n: "03", title: "Build your record", desc: "It gets settled from public price. The record is yours." },
  ];
  return (
    <div style={{ textAlign: "center", padding: "48px 16px", maxWidth: 620, margin: "0 auto" }}>
      <div style={{ fontSize: 30, color: "#ededf0", marginBottom: 12, textShadow: "0 0 16px rgba(237,237,240,0.4)" }}>
        {isRanks ? null : "⬡"}
      </div>
      <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 20, color: "#fff", fontWeight: "bold", marginBottom: 8, letterSpacing: "0.02em" }}>
        {isRanks ? "No verified callers yet." : "No public calls yet."}
      </div>
      <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 12, color: "#a1a1aa", lineHeight: 1.6, marginBottom: 26 }}>
        {isRanks
          ? "A caller is ranked after 5 calls settled from public price, with a positive average R. A call counts once price reaches its entry. Nothing here is self-reported."
          : "Publish a thesis from the Lab. It lands here and gets settled from public price."}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 26, textAlign: "left" }}>
        {steps.map((s) => (
          <div key={s.n} style={{ background: "#050608", border: "1px solid #232327", borderRadius: 18, padding: "12px 14px" }}>
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, color: "#ededf0", marginBottom: 6 }}>{s.n}</div>
            <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#fff", fontWeight: "bold", marginBottom: 4 }}>{s.title}</div>
            <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 10, color: "#a1a1aa", lineHeight: 1.5 }}>{s.desc}</div>
          </div>
        ))}
      </div>
      <button
        onClick={() => navigate("/lab")}
        style={{
          background: "#ededf015", border: "1px solid #ededf0", borderRadius: 999,
          color: "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 12, fontWeight: 600,
          padding: "10px 22px", cursor: "pointer",
        }}
      >
        OPEN THE LAB &amp; PUBLISH
      </button>
    </div>
  );
}

// ─── Thin-feed contribute prompt ─────────────────────────────────────────────
// Shown when the feed has a few theses but is still sparse — converts "looks
// quiet" into "be one of the first" instead of letting a recruit bounce.
function ContributePrompt({ prominent = false }: { prominent?: boolean }) {
  const navigate = useNavigate();
  return (
    <div style={{
      background: "#050608", border: `1px solid ${prominent ? "#ededf0" : "#33333a"}`,
      borderRadius: 18, padding: prominent ? "18px 20px" : "16px 18px", display: "flex", alignItems: "center",
      gap: 14, flexWrap: "wrap", marginBottom: prominent ? 12 : 0, marginTop: prominent ? 0 : 4,
      boxShadow: prominent ? "0 0 0 1px #ededf030, 0 8px 24px -12px #ededf040" : undefined,
    }}>
      <div style={{ flex: 1, minWidth: 200 }}>
        <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: prominent ? 14 : 12, color: "#ededf0", fontWeight: "bold", marginBottom: 4 }}>
          Post a call. Build a record.
        </div>
        <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: prominent ? 11 : 10, color: "#a1a1aa", lineHeight: 1.6 }}>
          {prominent
            ? "Symbol. Direction. Entry, stop, target. Settled against public price, not self-reported. 5 closed calls = Verified Caller."
            : "Publish a thesis. It is settled against public price. 5 closed calls = Verified Caller."}
        </div>
      </div>
      <button
        onClick={() => navigate("/lab?tab=thesis")}
        style={{
          background: prominent ? "#ededf0" : "#ededf015", border: "1px solid #ededf0", borderRadius: 999,
          color: prominent ? "#121417" : "#ededf0", fontFamily: "var(--nx-font-ui)", fontSize: 12.5, fontWeight: 600,
          padding: prominent ? "11px 18px" : "9px 16px", cursor: "pointer", flexShrink: 0,
        }}
      >
        Post your first call
      </button>
    </div>
  );
}

// ─── Live pulse strip ────────────────────────────────────────────────────────
// At-a-glance activity so even a thin feed reads as a living system, not a ghost
// town. Derived entirely from the already-loaded feed — no extra fetch.
function FeedPulse({ feed, isMobile = false }: { feed: FeedThesis[]; isMobile?: boolean }) {
  if (feed.length === 0) return null;
  const callers = new Set(feed.filter((t) => !t.agent).map((t) => t.wallet.toLowerCase())).size;
  // "Live" = open AND not yet price-graded. A call whose price already touched TP/SL is
  // decided even if the author never manually flipped its status, so it belongs in
  // GRADED, not LIVE — otherwise the same call is counted in both.
  const live = feed.filter((t) => t.status === "ACTIVE" && t.gradedOutcome !== "WIN" && t.gradedOutcome !== "LOSS").length;
  // ⚠️ GRADED, not self-reported. The old counter tallied HIT_TP/STOPPED_OUT — statuses
  // the author sets by hand — and displayed a big number of exactly the thing the moat
  // says not to trust (11 self-reported while only 3 were price-graded). Count the
  // trustless gradedOutcome so this agrees with the leaderboard's "graded call" language.
  const graded = feed.filter((t) => t.gradedOutcome === "WIN" || t.gradedOutcome === "LOSS").length;
  const agents = feed.filter((t) => t.agent).length;
  const newest = Math.max(...feed.map((t) => t.createdAt || 0));
  const ageStr = (() => {
    const d = Date.now() - newest, h = Math.floor(d / 3600000), dd = Math.floor(h / 24);
    if (dd > 0) return `${dd}d ago`;
    if (h > 0) return `${h}h ago`;
    const m = Math.floor(d / 60000);
    return m > 0 ? `${m}m ago` : "just now";
  })();
  const stats: { label: string; val: string }[] = [
    { label: "CALLERS", val: String(callers) },
    { label: "PUBLIC CALLS", val: String(feed.length) },
    { label: "LIVE", val: String(live) },
    { label: "SETTLED", val: String(graded) },
    ...(agents > 0 ? [{ label: "AGENT", val: String(agents) }] : []),
    { label: "LAST CALL", val: ageStr },
  ];
  return (
    <div data-feed-pulse="" className="nx-obsidian" style={{ display: "grid", gridTemplateColumns: isMobile ? "repeat(3, minmax(0, 1fr))" : "repeat(auto-fit, minmax(92px, 1fr))", gap: isMobile ? "12px 10px" : "14px 20px", padding: isMobile ? "12px 14px" : "14px 16px", marginBottom: 14 }}><span aria-hidden className="nx-sheen-panel" style={SHEEN} />
      {stats.map((s) => (
        <div key={s.label} style={{ minWidth: 0 }}>
          <div style={{ fontFamily: "var(--nx-font-ui)", fontSize: 17, fontWeight: 600, color: C.text.bright, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{s.val}</div>
          <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 10, letterSpacing: "0.12em", color: C.text.fog, marginTop: 3 }}>{s.label}</div>
        </div>
      ))}
    </div>
  );
}

// ─── Feed Page ───────────────────────────────────────────────────────────────
type FilterStatus = "ALL" | "ACTIVE" | "HIT_TP" | "STOPPED_OUT" | "INVALIDATED";
type DirFilter = "ALL" | "LONG" | "SHORT";

type CallerRecord = { graded: number; wins: number; netR: number };
type FirstPage = { v: 1; builtAt: number; feed: FeedThesis[]; records: Record<string, CallerRecord>; total: number };
const FIRST = { everyMs: 5 * 60_000, copyKey: FEED_FIRST_COPY, valid: firstOk, chase: FIRST_MAX_AGE_MS };
const WHOLE = { ttlMs: 5_000 }; // a double ask is one read, and a call you just posted is there when you come back
// The first page's read starts with this file, not after the page has mounted (feedFirst.mjs has the why). The whole feed waits until it is needed (feedWhole.mjs).
if (typeof window !== "undefined") setTimeout(labFeed().watch(FEED_FIRST_URL, FIRST), 15_000);
// Numeric fields made safe, so an agent row with no entry or R:R can't crash a card's .toFixed() (as on the trader + call pages).
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const cleanCall = (t: FeedThesis): FeedThesis => ({
  ...t,
  entryPrice: num(t.entryPrice), stopLoss: num(t.stopLoss),
  takeProfit1: num(t.takeProfit1), takeProfit2: num(t.takeProfit2),
  riskReward: num(t.riskReward), positionSize: num(t.positionSize),
  leverage: num(t.leverage),
  actualPnl: t.actualPnl == null ? null : num(t.actualPnl),
});
const SORTS = [{ id: "latest", label: "Latest" }, { id: "trending", label: "Most copied" }] as const;
const sentence = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

export default function FeedPage() {
  const isMobile = useIsMobile();
  const { isMobile: phonePage } = useScreen(); // Orderly's phone layout: tablets too
  const [feed, setFeed] = useState<FeedThesis[]>([]);
  // Real social summary per thesis id (batched, off the hot /feed path) → the SocialBar
  // shows true 🔥-like + comment counts (and whether YOU liked) upfront. Refetched when
  // the feed or the connected wallet changes.
  const [socialData, setSocialData] = useState<Record<string, { c: number; reactions: Record<string, number>; you: string[] }>>({});
  // Resolution events ride in the same /feed payload but are NOT thesis-shaped — they
  // carry no levels or status. Split out so FeedCard never sees one and so they can't
  // skew the trader/thesis counts derived from `feed`.
  const [resolutions, setResolutions] = useState<ResolutionEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState<FilterStatus>("ALL");
  // Ph23: direction filter
  const [dirFilter, setDirFilter] = useState<DirFilter>("ALL");
  const [search, setSearch] = useState("");
  // Two full rows of chips pushed the actual feed below the fold and read as noise.
  // Collapsed by default; the trigger carries a summary so an active filter is still
  // obvious while hidden.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [copyTarget, setCopyTarget] = useState<FeedThesis | null>(null);
  // Android / PWA share sheet (manifest share_target → /feed?share_url=…&share_text=…, or ?import=<link>): the first
  // valid X status link opens Import from X with it; the share params leave the URL at once (a refresh never re-opens
  // it), ?board= / ?x= stay. No valid link = nothing opens (shareImport.mjs).
  const [shared] = useState(() => (typeof window !== "undefined" ? shareImportFromSearch(window.location.search) : null));
  useEffect(() => {
    if (!shared?.present) return;
    const next = shareImportFromSearch(window.location.search).search;
    window.history.replaceState(window.history.state, "", window.location.pathname + next + window.location.hash);
  }, [shared]);
  const initialBoard = typeof window !== "undefined" ? parseBoardParam(window.location.search) : null;
  const [view, setView] = useState<"feed" | "ranks" | "following" | "coins">(initialBoard ? "ranks" : "feed");
  // Ranks has two separate boards, never merged: callers graded by wallet, and verified X authors (XAuthorsBoard).
  const [ranksBoard, setRanksBoard] = useState<"callers" | "x">(initialBoard ? "x" : "callers");
  // The Verified X board's read lives here so its pill can wait for it: no pill while the board has zero entries (xBoardPromo.mjs),
  // except for a visitor who opened ?board=x directly, who gets the board's own empty state.
  const [openedOnXBoard] = useState(() => !!initialBoard);
  const xRead = useXBoardRead(view === "ranks");
  // /feed?x=@handle (a shareable short form) opens that handle's record page (xHandle.mjs).
  const feedNav = useNavigate();
  useEffect(() => {
    const x = new URLSearchParams(window.location.search).get("x");
    const h = x ? normalizeHandle(x) : null;
    if (h) feedNav(`/feed/x/${encodeURIComponent(h.key)}`);
  }, [feedNav]);

  // Keep ?board=x in sync with current view and ranksBoard without spamming history
  useEffect(() => {
    if (typeof window === "undefined") return;
    const nextSearch = syncBoardParam(window.location.search, view, ranksBoard);
    const currentSearch = window.location.search || "";
    if (nextSearch !== currentSearch) {
      const nextUrl = window.location.pathname + nextSearch + window.location.hash;
      window.history.replaceState(window.history.state, "", nextUrl);
    }
  }, [view, ranksBoard]);
  // Your coins (2026-11-14): the coins this device watches (☆ in any coin's drawer), kept in step with the drawer.
  const [watchCoins, setWatchCoins] = useState<string[]>(() => readWatch().coins);
  useEffect(() => {
    const on = () => setWatchCoins(readWatch().coins);
    window.addEventListener(WATCH_EVENT, on);
    return () => window.removeEventListener(WATCH_EVENT, on);
  }, []);
  const [sortMode, setSortMode] = useState<"latest" | "trending">("latest");
  // The feed renders FEED_PAGE calls at a time. All of them at once (300+ cards) made the page about
  // 115 phone screens tall and slow to open and scroll. A new view, filter, search or sort starts over.
  const [shown, setShown] = useState(FEED_PAGE);
  // Ph19: on-chain trader count (trustless roster from ThesisRegistered logs)
  const [onChainCount, setOnChainCount] = useState<number | null>(null);
  // Ph24: follow graph
  const [following, setFollowing] = useState<Set<string>>(new Set());

  // Get connected wallet address
  const { state: accountState } = useAccount();
  const walletAddress = (accountState as { address?: string })?.address ?? null;
  const [importOpen, setImportOpen] = useState(() => !!shared?.url);
  const [importLink, setImportLink] = useState<string | undefined>(() => shared?.url ?? undefined);
  // Auto-size copies: pull the connected trading balance so the copy modal computes
  // your size instead of making you type an account number.
  const { availableBalance } = useCollateral();

  // Ph19: fetch on-chain wallet roster in parallel with feed. The count shows only once the
  // worker's index covers the registry's whole history (`backfilled`): a failed or partial scan
  // hides it rather than reading as "0 on-chain".
  useEffect(() => {
    fetch(`${API_BASE}/wallets/onchain`)
      .then((r) => r.json())
      .then((data: { wallets?: string[]; backfilled?: boolean }) => {
        setOnChainCount(data.backfilled === true && Array.isArray(data.wallets) ? data.wallets.length : null);
      })
      .catch(() => setOnChainCount(null));
  }, []);

  const followWallet = useLabWallet();

  // Ph24: load follow graph when wallet connects
  useEffect(() => {
    if (!walletAddress) { setFollowing(new Set()); return; }
    fetch(`${API_BASE}/follows/${walletAddress}`)
      .then((r) => r.json())
      .then((data: { following?: string[] }) => {
        setFollowing(new Set((data.following ?? []).map((a: string) => a.toLowerCase())));
      })
      .catch(() => {});
  }, [walletAddress]);

  // Ph24: follow/unfollow handler. Signed with the wallet's Lab signature; if it isn't saved
  // (signature declined, refused, offline) the button goes back to what the server holds.
  async function handleFollowToggle(targetWallet: string) {
    if (!walletAddress) return;
    const lower = targetWallet.toLowerCase();
    const prev = following;
    const next = new Set(following);
    if (next.has(lower)) next.delete(lower);
    else next.add(lower);
    setFollowing(next);
    const r = await sendSigned(`${API_BASE}/follows/${walletAddress}`, "PUT", walletAddress, followWallet, { following: [...next] });
    if (!r?.ok) setFollowing(prev);
  }

  // The whole feed: the search, the filters, Ranks and everything past the first page. Asked for only once one of them is
  // used (`asked`, then kept for the visit). Until it lands the newest calls stand in (`early`) and `loading` stays true.
  const [asked, setAsked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!asked) return;
    let live = true;
    setLoading(true);
    setError(false);
    sharedJson(FEED_URL, WHOLE).then((body) => {
      if (!live) return;
      const all = feedRows(body) as (FeedThesis & { resolution?: boolean })[] | null;
      setLoading(false);
      if (!all) { setError(true); return; }
      setFeed(all.filter((t) => !t.resolution).map(cleanCall));
      setResolutions(all.filter((t) => t.resolution) as unknown as ResolutionEvent[]);
      writeLastCopy(FEED_FIRST_COPY, firstPage(all), { valid: firstOk });
    });
    return () => { live = false; };
  }, [asked, attempt]);
  const whole = !loading && !error;
  const firstRead = useFeed<FirstPage>(whole ? null : FEED_FIRST_URL, FIRST);
  const firstCalls = useMemo(() => (firstRead.data ? firstRead.data.feed.map(cleanCall) : null), [firstRead.data]);
  // Only the plain newest-first list can be drawn from the first page. A search or a filter over 20 calls would say "no results" when there are some.
  const plain = view === "feed" && filter === "ALL" && dirFilter === "ALL" && !search && sortMode === "latest";
  const early = whole || !plain ? null : firstCalls;
  const needsWhole = needsWholeFeed({ plain, first: firstRead.entry });
  if (needsWhole && !asked) setAsked(true); // in render, not an effect: kept for the visit from the first moment it is needed
  const firstTotal = firstRead.data?.total ?? 0;
  const calls = early ?? feed;

  // Live prices for all active feed theses
  const activeSymbols = useMemo(
    () => [...new Set(calls.filter((t) => t.status === "ACTIVE").map((t) => t.symbol))],
    [calls]
  );
  const livePrices = useLivePrices(activeSymbols);

  // Ph24: following feed is the full feed filtered to followed wallets
  const followingFeed = feed.filter((t) => following.has(t.wallet.toLowerCase()));

  const baseForFilter = view === "following" ? followingFeed : view === "coins" ? (watchedFeed(feed, watchCoins) as FeedThesis[]) : calls;
  // Each caller's whole graded record in the feed (losses included), shown on every card.
  const records = useMemo<Map<string, CallerRecord>>(() => (early ? new Map(Object.entries(firstRead.data?.records ?? {})) : feedRecords(feed)), [early, firstRead.data, feed]);
  const filtered = baseForFilter.filter((t) => {
    if (filter !== "ALL" && t.status !== filter) return false;
    if (dirFilter !== "ALL" && t.direction !== dirFilter) return false; // Ph23
    if (search) {
      const q = search.toLowerCase();
      const ticker = bareTicker(t.symbol).toLowerCase();
      const name = (t.displayName ?? "").toLowerCase();
      const addr = t.wallet.toLowerCase();
      if (!ticker.includes(q) && !name.includes(q) && !addr.includes(q)) return false;
    }
    return true;
  });

  const sortedFiltered = sortMode === "trending"
    ? [...filtered].sort((a, b) => {
        const diff = (b.copyCount ?? 0) - (a.copyCount ?? 0);
        return diff !== 0 ? diff : b.createdAt - a.createdAt;
      })
    : [...filtered].sort((a, b) => b.createdAt - a.createdAt);
  const visibleCalls = sortedFiltered.slice(0, shown);
  const repeats = repeatedOnFeed(visibleCalls);
  const hiddenCalls = sortedFiltered.length - visibleCalls.length;
  useEffect(() => { setShown(FEED_PAGE); }, [view, filter, dirFilter, search, sortMode]);
  // Likes and comment counts for the calls on screen, in one request, re-read every 30 s while the tab shows. It used to ask
  // about every call in the feed; the server answers 200 at most, so the older ones always read 0.
  const shownIds = visibleCalls.map((t) => t.id).filter(Boolean).join("\n");
  useEffect(() => {
    if (!shownIds) return;
    let dead = false;
    const load = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      fetch(`${API_BASE}/comments/counts`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: shownIds.split("\n"), wallet: walletAddress }),
      }).then((r) => r.json()).then((d) => { if (!dead && d?.counts) setSocialData((s) => ({ ...s, ...d.counts })); }).catch(() => {});
    };
    load();
    const iv = setInterval(load, 30000);
    return () => { dead = true; clearInterval(iv); };
  }, [shownIds, walletAddress]);
  const moreLabel = (left: number) => `Show ${Math.min(FEED_PAGE, left)} more · ${left} left`;
  const showMore = early && !asked ? firstTotal > early.length && (
    <Button full onClick={() => { setAsked(true); setShown((n) => n + FEED_PAGE); }} style={{ marginTop: 4 }}>{moreLabel(firstTotal - early.length)}</Button>
  ) : early ? (
    <div role="status" style={{ minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center", gap: 12, fontFamily: "var(--nx-font-mono)", fontSize: 12, color: C.text.fog }}>
      {error ? <>
        Couldn’t load the rest. These were read {agoShort(firstRead.data?.builtAt, Date.now())} ago.
        <Button onClick={() => setAttempt((n) => n + 1)}>Retry</Button>
      </> : "Loading the rest…"}
    </div>
  ) : hiddenCalls > 0 && (
    <Button full onClick={() => setShown((n) => n + FEED_PAGE)} style={{ marginTop: 4 }}>
      {moreLabel(hiddenCalls)}
    </Button>
  );

  const navBtnStyle = (active: boolean): React.CSSProperties => ({
    background: active ? undefined : "none",
    border: active ? undefined : `1px solid ${C.border}`,
    color: active ? C.text.bright : C.text.fog,
    fontFamily: "var(--nx-font-ui)",
    fontSize: 12.5,
    fontWeight: active ? 600 : 500,
    minHeight: 32,
    height: 32,
    padding: "0 12px",
    cursor: "pointer",
    borderRadius: 16,
    whiteSpace: "nowrap",
  });

  // ⚠️ On DESKTOP the $NEXUS/treasury strip leads; on MOBILE it ate the entire first
  // screen and buried the calls (same problem the Lab had — promo chrome above the
  // fold). Rendered once, placed differently per breakpoint: top on desktop, foot on
  // mobile so the feed content leads.
  const flywheel = (
    <div className="nx-page" style={{ ...readingShell(isMobile, { top: 10, bottom: 10 }), display: "flex", flexDirection: "column", gap: 8 }}>
      {/* The bulky $NEXUS stat card was redundant with the top ticker — keep the slim
          BUY $NEXUS row; TreasuryInventory stays on Following (and HoldersRoom) only. */}
      <NexusBuyBar />
      {view === "following" && <TreasuryInventory />}
    </div>
  );

  // The ◆ has a place in the controls wherever its floating button is off (launcherRules.mjs), so it never sits on a card.
  const askHere = launcherPlacement({ pathname: "/feed", isMobile, phonePage }) === "hidden";
  const askButton = <AskNexusButton style={{ flexShrink: 0 }} />;

  // Editorial sub-nav — the same treatment as the Lab tabs (Manrope, underline-active,
  // no boxes/glyphs on desktop; compact chip on mobile).
  const feedTab = (active: boolean): React.CSSProperties => isMobile ? {
    background: active ? undefined : "none", border: active ? undefined : `1px solid ${C.border}`,
    color: active ? C.text.bright : C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 13,
    fontWeight: active ? 600 : 500, height: 32, padding: "0 12px", cursor: "pointer", borderRadius: 16,
    flexShrink: 0, whiteSpace: "nowrap",
  } : {
    background: "none", border: "none", borderBottom: `2px solid ${active ? C.brand : "transparent"}`,
    color: active ? C.text.bright : C.text.fog, fontFamily: "var(--nx-font-ui)", fontSize: 13.5,
    fontWeight: active ? 600 : 500, padding: "10px 0 11px", marginBottom: -1,
    cursor: "pointer", borderRadius: 0, whiteSpace: "nowrap", transition: "color 140ms ease",
  };

  return (
    <div className="nx-sheen" style={{ background: C.canvas, minHeight: "100svh", padding: 0, width: "100%", overflowX: "clip" }}>
      <h1 className="nx-sr-only">Feed</h1>
      {/* Live market tape — same Wall-Street ticker as the Lab, up top. */}
      <NexusTicker />
      {/* Copy modal */}
      {copyTarget && walletAddress && (
        <CopyModal
          thesis={copyTarget}
          walletAddress={walletAddress}
          accountBalance={typeof availableBalance === "number" ? availableBalance : null}
          onClose={() => setCopyTarget(null)}
        />
      )}

      {importOpen && (
        <Suspense fallback={null}>
          <XImportDialog walletAddress={walletAddress} initialLink={importLink} onClose={() => { setImportOpen(false); setImportLink(undefined); }} />
        </Suspense>
      )}

      {/* Row 1 of 2 (borst 2026-12-25): the views, then the order and Import. No headline, no rule sentence, no watch-only banner
          over it: the calls start above the fold, and the page is named by its tab. Straight on the canvas, one hairline under it. */}
      <div style={{ borderBottom: `1px solid ${C.border}` }}>
      <div className="nx-page" style={{ ...readingShell(isMobile, isMobile ? { top: 8, bottom: 8 } : {}), display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
        <div role="tablist" aria-label="Feed views" className="nx-noscrollbar" style={{ display: "flex", gap: isMobile ? 6 : 24, overflowX: "auto", scrollbarWidth: "none", flex: "1 1 auto", minWidth: 0, alignItems: "flex-end" }}>
          <button role="tab" aria-selected={view === "feed"} className={isMobile ? silverCls(view === "feed") : undefined} onClick={() => setView("feed")} style={feedTab(view === "feed")}>Feed</button>
          <button role="tab" aria-selected={view === "ranks"} className={isMobile ? silverCls(view === "ranks") : undefined} onClick={() => setView("ranks")} style={feedTab(view === "ranks")}>Ranks</button>
          {watchCoins.length > 0 && (
            <button role="tab" aria-selected={view === "coins"} className={isMobile ? silverCls(view === "coins") : undefined} onClick={() => setView("coins")} style={feedTab(view === "coins")}>Your coins · {watchCoins.length}</button>
          )}
          {walletAddress && (
            <button role="tab" aria-selected={view === "following"} className={isMobile ? silverCls(view === "following") : undefined} onClick={() => setView("following")} style={feedTab(view === "following")}>Following{following.size > 0 ? ` · ${following.size}` : ""}</button>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {view !== "ranks" && !isMobile && (
            <span style={{ marginRight: 6, fontFamily: "var(--nx-font-mono)", fontSize: 11, color: C.text.fog, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
              {early && !asked ? `${firstTotal} call${firstTotal !== 1 ? "s" : ""}` : loading ? "loading…" : error ? "not loaded" : `${filtered.length} call${filtered.length !== 1 ? "s" : ""}`}
              {onChainCount !== null && onChainCount > 0 ? ` · ⛓ ${onChainCount} onchain` : ""}
            </span>
          )}
          {view !== "ranks" && <SortPill label="Sort the calls" options={SORTS} value={sortMode} onChange={setSortMode} />}
          {view === "feed" && <button type="button" className="nx-hit" onClick={() => setImportOpen(true)} aria-label="Import a call from X" style={navBtnStyle(false)}>{isMobile ? "Import" : "Import from X"}</button>}
          {askHere && view !== "feed" && view !== "coins" && askButton}
        </div>
      </div>
      </div>

      <div className="nx-stagger nx-page" style={view === "ranks" && ranksBoard === "x" ? readingShellClearLauncher(isMobile, { top: 16 }) : readingShell(isMobile, { top: isMobile ? 10 : 16, bottom: 16 })}>

        {/* Cold-start: when the feed is sparse, put the "post the first call" CTA up top
            so every visitor sees it immediately (not buried at the bottom). */}
        {view === "feed" && !loading && !error && feed.length < 3 && <ContributePrompt prominent />}

        {/* ── FOLLOWING VIEW ── */}
        {view === "following" && (
          <>
            {following.size === 0 ? (
              <div style={{ textAlign: "center", padding: "60px 0" }}>
                <div style={{ fontSize: 20, color: "#a1a1aa", marginBottom: 8 }}>◈</div>
                <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#a1a1aa" }}>
                  not following anyone yet — hit + on a trader card to follow them
                </div>
              </div>
            ) : filtered.length === 0 ? (
              <div style={{ textAlign: "center", padding: "60px 0" }}>
                <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#a1a1aa" }}>
                  no public theses from traders you follow
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {visibleCalls.map((t, i) => (
                  <FeedCard
                    repeat={repeats[i]}
                    key={`${t.wallet}-${t.id}`}
                    thesis={t}
                    markPrice={livePrices[t.symbol] ?? null}
                    walletAddress={walletAddress}
                    onCopy={setCopyTarget}
                    following={following}
                    onFollowToggle={handleFollowToggle}
                    social={socialData[t.id]}
                    record={records.get(t.wallet.toLowerCase())}
                  />
                ))}
                {showMore}
              </div>
            )}
          </>
        )}

        {/* ── RANKS VIEW ── */}
        {view === "ranks" && (
          <>
            {loading && (
              <div role="status" style={listHold}>
                loading rankings...
              </div>
            )}
            {error && !loading && (
              <div role="status" style={{ ...listHold, color: C.text.fog }}>
                Feed didn’t load. Check your connection.
              </div>
            )}
            {/* Live scoreboard leads the Ranks view right under the header/tab bar. */}
            {!loading && !error && <FeedPulse feed={feed} isMobile={isMobile} />}
            {/* VERIFIED CALLERS is the headline of this tab — the ranked, publicly-graded
                callers. Everything below is tight supporting context. */}
            {!loading && !error && showXBoardPill(xRead, openedOnXBoard) && (
              <div role="group" aria-label="Which board" style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "2px 0 12px" }}>
                <Pill active={ranksBoard === "callers"} onClick={() => setRanksBoard("callers")}>Callers</Pill>
                <Pill active={ranksBoard === "x"} onClick={() => setRanksBoard("x")}>Verified X</Pill>
              </div>
            )}
            {!loading && !error && ranksBoard === "callers" && (
              <LeaderboardView feed={feed} walletAddress={walletAddress} onCopy={setCopyTarget} />
            )}
            {!loading && !error && ranksBoard === "x" && <XAuthorsBoard read={xRead} />}
            {/* Tight supporting proof strips right below the ranking. */}
            {!loading && !error && <Resolved events={resolutions} />}
            {!loading && !error && <Contrarians />}
            {!loading && !error && <LiveNow />}
            {!loading && !error && <TakesStrip />}
            {!loading && !error && <Contested />}
            {!loading && !error && <Desks walletAddress={walletAddress} />}
            {!loading && !error && <LeakReport />}
          </>
        )}

        {/* ── FEED VIEW (also "Your coins": the same list, narrowed to the watched coins) ── */}
        {(view === "feed" || view === "coins") && (
          <>
            {/* AgentTrackRecord hidden: paper-strat backtest shows the live agent's
                edge is net-negative/breakeven — don't surface it as social proof
                until its record is worth showing. Component kept for easy re-enable. */}
            {/* Filters — one-click disclosure. Search stays visible (it's the most-used
                control); the chip rows hide until asked for. */}
            {(() => {
              const activeBits = [
                filter !== "ALL" ? sentence(STATUS_CONFIG[filter].label) : null,
                dirFilter !== "ALL" ? sentence(dirFilter) : null,
              ].filter(Boolean) as string[];
              return (
                <>
                  {/* Row 2 of 2: search and Filters side by side; an active filter is named on the pill, "Clear" sits with the chips. */}
                  <div style={{ display: "flex", gap: 8, marginBottom: filtersOpen ? 8 : 12, alignItems: "center" }}>
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={isMobile ? "Search" : "Search market or trader"}
                      aria-label="Search market or trader"
                      className="nx-feed-search"
                      style={{ background: C.inset, border: `1px solid ${SURFACE.hairline}`, color: C.text.bright }}
                    />
                    <button
                      type="button"
                      onClick={() => setFiltersOpen((v) => !v)}
                      aria-expanded={filtersOpen}
                      className={["nx-hit", silverCls(activeBits.length > 0 || filtersOpen)].filter(Boolean).join(" ")}
                      title={filtersOpen ? "Hide filters" : "Filter by status or direction"}
                      style={{ ...navBtnStyle(activeBits.length > 0 || filtersOpen), flexShrink: 0 }}
                    >
                      <SideWords text={activeBits.length > 0 ? activeBits.join(" · ") : "Filters"} /> {filtersOpen ? "−" : "+"}
                    </button>
                    {askHere && askButton}
                  </div>
                  {filtersOpen && (
                    <div className="nx-fade-in" style={{ display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
                      {(["ALL", "ACTIVE", "HIT_TP", "STOPPED_OUT", "INVALIDATED"] as FilterStatus[]).map((f) => (
                        <button key={f} aria-pressed={filter === f} className={silverCls(filter === f)} onClick={() => setFilter(f)} style={navBtnStyle(filter === f)}>
                          {f === "ALL" ? "All" : sentence(STATUS_CONFIG[f].label)}
                        </button>
                      ))}
                      <div style={{ width: 1, height: 18, background: "#232327", margin: "0 2px" }} />
                      {(["ALL", "LONG", "SHORT"] as DirFilter[]).map((d) => (
                        <button
                          key={d}
                          aria-pressed={dirFilter === d}
                          className={silverCls(dirFilter === d)}
                          onClick={() => setDirFilter(d)}
                          style={{
                            ...navBtnStyle(dirFilter === d),
                          }}
                        >
                          <SideWords text={d === "ALL" ? "Both sides" : d === "LONG" ? "↑ Long" : "↓ Short"} />
                        </button>
                      ))}
                      {activeBits.length > 0 && (
                        <button type="button" onClick={() => { setFilter("ALL"); setDirFilter("ALL"); }} style={{ ...navBtnStyle(false), border: "none", color: C.text.fog }}>Clear</button>
                      )}
                    </div>
                  )}
                </>
              );
            })()}

            {loading && !early && (
              <div role="status" style={listHold}>
                loading feed...
              </div>
            )}

            {error && !loading && !early && (
              <div role="status" style={{ ...listHold, color: C.text.fog }}>
                Feed didn’t load. Check your connection.
              </div>
            )}

            {!loading && !error && filtered.length === 0 && (
              feed.length === 0
                ? <FeedEmptyState variant="feed" />
                : (
                  <div style={{ textAlign: "center", padding: "60px 0" }}>
                    <div style={{ fontFamily: "var(--nx-font-mono)", fontSize: 12, color: "#a1a1aa" }}>
                      no results for this filter
                    </div>
                  </div>
                )
            )}

            {/* THE CALLS LEAD — the whole point of opening /feed. Everything else
                (live positions, the just-resolved tape, pulse stats, token strip)
                now follows below so a visitor sees calls first, not chrome. */}
            {(whole || early) && filtered.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {visibleCalls.map((t, i) => (
                  <FeedCard
                    repeat={repeats[i]}
                    key={`${t.wallet}-${t.id}`}
                    thesis={t}
                    markPrice={livePrices[t.symbol] ?? null}
                    walletAddress={walletAddress}
                    onCopy={setCopyTarget}
                    following={following}
                    onFollowToggle={handleFollowToggle}
                    social={socialData[t.id]}
                    record={records.get(t.wallet.toLowerCase())}
                  />
                ))}
                {showMore}
                {/* Thin feed → invite contribution instead of just trailing off.
                    (Skip when very sparse — the prominent top nudge already shows.) */}
                {whole && feed.length >= 3 && feed.length < 12 && <ContributePrompt />}
              </div>
            )}

            {/* The feed ends with the feed — the ecosystem context (live positions,
                just-resolved tape, pulse stats) now lives in RANKS, its natural home,
                so this tab stays pure calls. */}
          </>
        )}
      </div>

      {/* Token chrome ($NEXUS buy + treasury) follows the RANKS/FOLLOWING views only —
          the FEED stays pure (the top ticker already carries the live $NEXUS price). */}
      {view !== "feed" && view !== "coins" && flywheel}
    </div>
  );
}
