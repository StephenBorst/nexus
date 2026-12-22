/**
 * nexus-lab-api — Cloudflare Worker
 *
 * KV namespace binding: LAB_STORE  (set in Cloudflare dashboard)
 *
 * Routes:
 *   GET    /lab/:address              → fetch all LAB data for wallet
 *   PUT    /lab/:address              → save all LAB data for wallet
 *   DELETE /lab/:address/thesis/:id   → remove one thesis
 *   GET    /profile/:address          → fetch profile { pfp, displayName }
 *   PUT    /profile/:address          → save profile { pfp, displayName }
 *   GET    /feed                      → public theses feed (all wallets, isPublic=true)
 *   GET    /og/trader/:wallet(.png)   → 301 to /og/identity (the graded caller record card)
 *   GET    /wallets/onchain           → Ph17: on-chain wallet discovery (incremental registry-log index, onchainWallets.mjs)
 */

// Ph21: resvg-wasm for PNG generation (Twitter support)
// Bundled by wrangler esbuild — run `npm install` in this directory before `wrangler deploy`
import { spotQuote } from "./spotQuote.mjs";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import resvgWasm from "@resvg/resvg-wasm/index_bg.wasm";
// Holders Room signature gate — EIP-191 ecrecover (verifies wallet ownership)
import { hexToBytes } from "@noble/hashes/utils.js";
import { gradeCall, callR, verifyErc20Payment, simCreditsFor, nexusMinUnits, resolveHostedModel, shapeHostedBody, hostedCacheBreakpoints, resolveAiUpstream, HOSTED_BODY_MAX_BYTES, questionId, takeHostedSlot, buildChallenge, verifyV2, AUTH_V2_ACTIONS, parseWebhookAlert, normalizeSymbol, percentileRank, oiStats, safeChartUrl, symbolToQuery, diffCopyLeaders, mispricedBoard, staleBoardFallback, fundingReversion, edgeQuality, EDGE_QUALITY_RANK, mergeFundingPrice, forecastDivergence, forecastBarCoins, quotientSignals, macroEvents, houseCallFromSignal, wargameScenario, catalystBoard, attachCatalystTheses, catalystHouseCall, CATALYST_MARKETS, boardCardRows, fundingStretched, readVerdict, creatorEarnings, CREATOR_FEE, validateOperatorConfig } from "./logic.mjs";
import { orderlyGet, mapLimit, whyFailed, ORDERLY_CONCURRENCY } from "./orderlyGet.mjs";
import { loadForecastBars } from "./forecastBars.mjs";
// v2 (2026-11-23): each market carries `history` + `crowdGapPts`, and forecastLean is the crowd vs history.
const FORECASTS_CACHE_KEY = "intel:forecasts:v2";
const FORECASTS_LASTGOOD_KEY = "intel:forecasts:lastgood:v1"; // the last board Polymarket answered for, ≤ 24h (served stale when it fails)
import { serveScoreboard, rebuildScoreboard, SCOREBOARD_CRON } from "./scoreboardCache.mjs";

// ── Autocopy copiers reverse-index ───────────────────────────────────────────
// Keep copy:copiers:{leader} = [followers] in sync when a follower's config
// (autocopy.leaders) changes. Read-modify-write per changed leader (small N).
// Fail-soft — a bookkeeping miss must never block a config save.
async function applyCopiersDiff(env, follower, added, removed) {
  const KV = env.NEXUS_AGENT || env.LAB_STORE;
  const f = String(follower).toLowerCase();
  const upd = async (leader, add) => {
    const key = `copy:copiers:${leader}`;
    let set;
    try { set = new Set((JSON.parse((await KV.get(key)) || "[]") || []).map((x) => String(x).toLowerCase())); }
    catch { set = new Set(); }
    if (add) set.add(f); else set.delete(f);
    await KV.put(key, JSON.stringify([...set]));
  };
  await Promise.all([...added.map((l) => upd(l, true)), ...removed.map((l) => upd(l, false))]);
}
// Read the follower's previously-stored autocopy leaders (for the diff).
async function prevCopyLeaders(env, address) {
  const KV = env.NEXUS_AGENT || env.LAB_STORE;
  try { const c = await KV.get(`agent:config:${address}`); return c ? (JSON.parse(c).autocopy?.leaders || []) : []; }
  catch { return []; }
}

import { backtestConfig, runSweep, runBasisSweep, walkForwardValidate, fetchCandles, evidenceAcrossMarkets, basisAtForConfig } from "./backtest.mjs";
import { AXIS_EXITS } from "../../app/lib/axisExits.mjs";
import { thesisCardVersion } from "../../app/lib/callPageMeta.mjs";
import { snapshotLiquidations } from "./liquidations.mjs";
import { snapshotFlow } from "./flow.mjs";
import { runScorecard, runHoldoutScorecard, withoutHoldoutFlow, OVERLAP_PAIRS } from "./axisbt.mjs";
import { BASKET_COINS } from "./relativeReversal.mjs";
import { pickHouseBoard, houseRunSummary } from "./houseBoard.mjs";
import { keyProxyOriginOk, makeRateLimiter, flashUpstream, withFlashFee, withFlashAttribution, oneClickUpstream, XC_BODY_MAX } from "./keyProxy.mjs";
import { handleFlashSettlement } from "./routes-flashcheck.mjs";
import { handleXcSettlement, settleDeposit } from "./routes-xcsettle.mjs";
import { handleSpotBest } from "./routes-spotbest.mjs";
import { jupFeeConfig, validFeeAccounts, jupQuoteParams, jupBuildParams, withJupSwapFee } from "./jupFee.mjs";
import { parseFillReport, bookFill, logFlashOrder, settleFlashOrders, EVM_RPCS } from "./spotLedger.mjs";
import { MIROSHARK_PAYTO, usdcUnits, pickServerPayment, redeemedAs, redeemOnce, alreadyRedeemedMsg, takeSimCredit, refundSimCredit, addSimCredits, takeCapSlot, releaseCapSlot } from "./payGuards.mjs";
import { lockFor, LockBusy, LockError, LOCK_KEYS } from "./lock.mjs";
export { NexusLock } from "./lock.mjs";
// Leases on the paid paths: held for milliseconds (a KV read + write), so a short wait covers a race.
const PAY_LOCK = { ttlMs: 30_000, waitMs: 3_000 };
import { paperParity, axisForConfig, parityWindowStart } from "../../app/lib/paperParity.mjs";
import { paperCostReread, paperFeeRate } from "../../app/lib/paperCosts.mjs";
import { deactivatedMessage } from "../../app/lib/agentControls.mjs";
import { okxJson } from "./okx.mjs";
import { rankUniverse, RECORDED_COINS, HOLDOUT_COINS, UNIVERSE_RULES } from "./universe.mjs";
import { FLOW_COINS, HOLDOUT_AXES, HOLDOUT_SIGNED_OFF, isHoldoutCoin } from "../../app/lib/recordedUniverse.mjs";
import { REGISTERED_READS, PIPELINE_RULES, pipelineStage, registeredMs } from "../../app/lib/readPipeline.mjs";
import { REGIME_WINDOW, regimeFromMs, btcDailyRegimes, regimeConditionMet, regimeLabel } from "../../app/lib/regimeWindow.mjs";
import { runStressStudy, STRESS_DOC } from "./stressStudy.mjs";
import { runTrendStudy, studyEventsFor, TREND_DOC } from "./trendStudy.mjs";
import { STRESS_STUDY } from "./stressHours.mjs";
import { TREND_GATE_STUDY } from "./trendGate.mjs";
import { runCalendarStudy, CALENDAR_DOC } from "./calendarStudy.mjs";
import { CALENDAR_STUDY } from "./calendarWindows.mjs";
import { runMacroLog, readMacroIndex } from "./macroLog.mjs";
// TWAP planner/status — reuse the exec worker's tested logic (wrangler bundles the
// cross-dir import, same as backtest.mjs). ONE planner, so start-validation and the
// cron fire from identical rules.
import { twapSchedule, twapProgress } from "../nexus-agent-exec/logic.mjs";
// Route families lifted out of the 74-route fetch handler (see shared.mjs for the
// migration rules — one family per commit, read-only families first).
import { handleSmart, refreshSmartSeed, sweepTrackedXray, snapshotSmartConsensus, readXrayHist } from "./routes-smart.mjs";
import { handleHlTape, sweepHlTapes } from "./routes-hltape.mjs";
import { handleXrayShare } from "./routes-xrayshare.mjs";
import { handleRevenue, freshRevenue } from "./routes-revenue.mjs";
import { handleHalt } from "./routes-halt.mjs";
import { handleFunnel } from "./routes-funnel.mjs";
import { opsTriggerRefusal } from "./opsTriggers.mjs";
import { handlePaperClaim, readPaperClaims } from "./routes-paperclaim.mjs";
import { handleSealed } from "./routes-sealed.mjs";
import { handleJudgeSign } from "./routes-judgesign.mjs";
import { handlePlanSign } from "./routes-plansign.mjs";
import { runOpsDigest, sendOwner } from "./opsDigest.mjs";
import { DIGEST_RUN_MINUTE } from "../../app/lib/opsDigest.mjs";
import { readsWithClaims } from "../../app/lib/paperClaim.mjs";
import { LIVE_HALT_KEY, parseLiveHalt, publicHalt } from "../../app/lib/liveHalt.mjs";
import { capsRefusal, killRefusal, liveArmingRefusal, liveConfirmRefusal } from "../../app/lib/liveArming.mjs";
import { handlePush } from "./routes-push.mjs";
import { handleThesisRegistration, indexRegistration, makeRpc } from "./routes-thesisreg.mjs";
import { handleCallStatus } from "./routes-callstatus.mjs";
import { handleVerify, isPublicCall } from "./routes-verify.mjs";
import { runMinuteGrades } from "./minuteGrader.mjs";
import { runMacroResolve } from "./macroResolve.mjs";
import { handleMinuteArchive } from "./minuteCandles.mjs";
import { runPaperTape, handlePaperTape } from "./paperTape.mjs";
import { handlePreflight } from "./routes-preflight.mjs";
import { handleSlippage } from "./routes-slippage.mjs";
import { handleOgThesis } from "./routes-ogthesis.mjs";
import { handleCallMeta } from "./routes-callmeta.mjs";
import { handlePulse } from "./routes-pulse.mjs";
import { handleRuleCheck } from "./routes-rulecheck.mjs";
import { handleLabSnapshot } from "./routes-labsnapshot.mjs";
import { handleLabBoot } from "./routes-labboot.mjs";
import { handleXPost } from "./routes-xpost.mjs";
import { handleXHandle } from "./routes-xhandle.mjs";
import { handleXHandleCard } from "./routes-xhandlecard.mjs";
import { unhandledResponse, logError } from "./safeError.mjs";
import { handleXBoardCard } from "./routes-xboardcard.mjs";
import { handleMarket, handleMarkets, handleFadeGrade } from "./routes-market.mjs";
import { runWalletWatch } from "./walletWatch.mjs";
import { runRegWatch, envLogsRpc, ownRpcNote } from "./regWatch.mjs";
import { stampJob } from "./jobBeats.mjs";
import { sweepOk } from "./xraySweepHealth.mjs";
import { handleBell, composeBell } from "./routes-bell.mjs";
import { handleVenues } from "./routes-venues.mjs";
import { handleEvents } from "./routes-events.mjs";
import { runSurgeWatch, handleSurgeShadow } from "./surgeWatch.mjs";
import { runRegime, handleRegime } from "./regime.mjs";
import { handleNews } from "./routes-news.mjs";
import { handleWire } from "./routes-wire.mjs";
import { handleTable } from "./routes-table.mjs";
import { handleFlow } from "./routes-flow.mjs";
import { snapshotForecasts, FORECAST_HIST_PREFIX } from "./forecastHist.mjs";
import { snapshotStable, STABLE_HIST_KEY } from "./stableHist.mjs";
import { ensureHousePaper } from "./housePaperSetup.mjs";
import { runLedger, LEDGER_RUN_MINUTE } from "./runLedger.mjs";
import { isHousePaper } from "../../app/lib/housePaper.mjs";
import { marketCoin } from "../../app/lib/marketRead.mjs";
import { handlePaperRun } from "./routes-paperrun.mjs";
import { handleStory } from "./routes-story.mjs";
import { gapFor } from "./routes-gap.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { runPaperJudge, handlePaperJudge, handlePaperJudgeWide, handlePaperVerdicts } from "./paperJudge.mjs";
import { runAutopsies, handleAutopsy, AUTOPSY_RUN_MINUTE } from "./autopsyJob.mjs";
import { readShadowInputs, shadowBlock, freezeClosed } from "./shadowCount.mjs";
import { wideStopPart1 } from "./wideStopPart1.mjs";
import { handleWideStop } from "./routes-widestop.mjs";
import { runHistArchive, historyReader, ARCHIVE_RUN_MINUTE } from "./histArchive.mjs";
import { runOkxOi, handleOkxOi, OKX_OI_RUN_MINUTE } from "./okxOi.mjs";
import { runBasis, handleBasisCoverage, BASIS_RUN_MINUTES } from "./basisRecorder.mjs";
import { ledgerRows, checkHistory, BUILD_MS_KEY } from "./historyLedger.mjs";
import { readGamma, gammaUnread } from "./polymarketGamma.mjs";
import { handleFlowHistory, handleSeriesHistory } from "./routes-flowhist.mjs";
import { handleCoinReads, handleCoinMarketReads } from "./routes-coinreads.mjs";
import { handleReadSignals } from "./routes-readsignals.mjs";
import { runReadHouseCallers, handleReadHouse, READ_HOUSE_RUN_MINUTES } from "./readHouseCaller.mjs";
import { runWeekly, handleWeekly, WEEKLY_RUN_MINUTE } from "./weeklyScorecard.mjs";
import { handleRecordShare } from "./routes-recordshare.mjs";
import { handleVerdictShare } from "./routes-verdictshare.mjs";
import { handleAlertShare } from "./routes-alertshare.mjs";
import { handlePriceAlerts } from "./routes-pricealerts.mjs";
import { runPriceWatch } from "./priceWatch.mjs";
import { runAgentWatch } from "./push.mjs";
import { runMarketWatch } from "./marketWatch.mjs";
import { buildBoardOgSvg, buildReadOgSvg, buildIdentitySvg, buildThesisOgSvg, buildArenaAgentSvg } from "./ogCards.mjs";
import { isOgPngRoute, makeEdgeCacheKey, shouldPutEdgeCache, FONT_CACHE_URL } from "./edgeOgCache.mjs";
import { isPublicJsonCacheEligible, getPublicJsonTtl, makeJsonCacheKey, withCorsHeaders, shouldPutJsonCache, applyEdgeCacheControl } from "./edgeJsonCache.mjs";
import { loadIdentity, identityCardVersion } from "./identity.mjs";
import { identityShareText } from "../../app/lib/identityCard.mjs";
import { handleTheses } from "./routes-theses.mjs";
import { handleAgents } from "./routes-agents.mjs";
import { handleArena, loadArenaCard } from "./routes-arena.mjs";
import { handleFeed } from "./routes-feed.mjs";
import { handleSocial } from "./routes-social.mjs";
import { handleAccount, orderHistoryResult } from "./routes-account.mjs";
import { handleTelegram, secureTelegramWebhook } from "./routes-telegram.mjs";
import { handleProfile, handleLab } from "./routes-lab.mjs";
import { loadOiHistForBacktest, revalidateStrategy, OI_BACKTEST_MIN_DAYS, OI_BACKTEST_MIN_SAMPLES, MIN_VALIDATE_SYMBOLS, oiCoverageText, shortSymbols, loadFlowHistForBacktest, flowCoverageText, BASIS_BACKTEST_MIN_DAYS, BASIS_BACKTEST_MIN_SAMPLES } from "./strategies.mjs";
import { strategyLabel, backtestGateSupport } from "../../app/lib/strategyLabel.mjs";
import { json, cors, normalizeAddress, recoverEthAddress, appendNotification } from "./shared.mjs";
import { revokedWallets, revokedTradingRefusal } from "./revokedTrading.mjs";
import { v1RetiredRefusal } from "./v1Retire.mjs";
import { handleRemoveKey } from "./routes-removekey.mjs";
import { handleSession } from "./routes-session.mjs";
import { handleKey, checkChallenge, Refused as KeyRefused } from "./routes-key.mjs";
import { wantsV2, v2Signer, hasV2Key, storedKeySigner } from "./tradingSigner.mjs";
import { sessionOrV1Caller, hasSession } from "./sessionCaller.mjs";
import { handleAgentKill } from "./routes-kill.mjs";
import { agentOwnerRefusal, v2KeyPointer, twapFitsKey, configChallengeNeeded } from "./agentAuth.mjs";
import { bankrWithdrawV2, withdrawPrepareV2, withdrawSubmitV2, answer as withdrawAnswer, freeCollateralFrom, insufficientFree } from "./withdrawV2.mjs";
import { runSettle, settleFailure, settleNonceFrom, settleMessage, settleTypedData, settleRefusal, settleSigner, settleRequestBody, nothingToSettle } from "./settlePnl.mjs";
import { v1RegisterOff, v1RegistrationRefusal, bankrRegisterV2Refusal, registerPageV2Html } from "./v1Registration.mjs";
import { gradedStatusOf, fetchGradeHistory, gradePublicTheses, computeCallerStats, snapshotStances, isCurrentStamp, applyFillStamp } from "./grading.mjs";
import { handleDesks } from "./routes-desks.mjs";
import { prepareSeal } from "./labWrite.mjs";
import { aesGcmEncrypt, scrubStoredSeeds } from "./seedVault.mjs";
import { readPublishMark } from "./publishMark.mjs";
import { resolveDuplicates, REPORT_KEY as DEDUPE_REPORT_KEY } from "./callDedupe.mjs";
import { computeSignalRows, deliverSignals, snapshotTrendRegimes } from "./signal-delivery.mjs";
// The SAME synthesis the Lab + trader page render (pure, dependency-free), so the
// shareable card can never disagree with the profile it depicts. Bundled cross-dir by
// wrangler like the other ../ imports.
import { h4Atr14Frac } from "../../app/lib/atr.mjs";
import { gradedExitRefusal } from "../../app/lib/gradedExit.mjs";
import { riskSizingRefusal } from "../../app/lib/riskSizing.mjs";
import { guardrailConfigRefusal, recordedPause } from "../../app/lib/agentGuardrails.mjs";
import { parseLiveLift, liveLifted, liveLiftNote, LIVE_LIFT_VAR } from "../../app/lib/liveLift.mjs";
// Directive level validation lives with the exec's money-path logic (single source);
// wrangler bundles the cross-dir import (same as backtest.mjs).
import { directiveLevels } from "../nexus-agent-exec/logic.mjs";
import { handleBasisSignals } from "./basisSignals.mjs";
import { advanceIndex, onchainResponse, ONCHAIN_INDEX_KEY } from "./onchainWallets.mjs";

// The scoreboard's cache key, one place: GET /intel/axis-backtest writes it and /calls/pulse reads the
// headline from it. Bump the version here when the scoreboard payload changes (see that route's notes).
const axisbtCacheKey = (min) => `axisbt:v44:min${min}`; // v44 = + range_z_fade (batch 12, counts from 2026-12-23) + its overlap pair · v43 = + oi_coil_break_okx (batch 13, counts from 2026-12-23) + its five overlap pairs · v42 = + `history` (archive status + settled events that changed between builds, retention fix 2026-12-22) · v41 = + basis_relative_fade (batch 11, registered 2026-12-19, no overlap pair) · v40 = + relative_reversal (batch 10, registered 2026-12-18) + its two overlap pairs · v39 = + `calendarStudy.macroLog.gaps` / `uncoveredHours` (the release log's permanent holes, for the daily watcher) · v38 = + `calendarStudy` (macro print window + weekend hours, macro-weekend-prereg.md, DRAFT) · v37 = + oi_coil_break_v2 (oi-coil-break-v2-prereg.md) + its overlap pairs · v36 = + `wideStop` (the wide stop's Part 1, exit-wide-stop-prereg.md, 2026-12-11) · v35 = + `shadow` (shadow candidates counted forward, autopsy-rules.md §4, 2026-12-10) · v34 = + sfp_oi_trap (Wave 1, registered 2026-12-09) · v33 = + holdout/gradedExit on pipeline.reads (liquidation_flush_absorb has no holdout line, 2026-12-08) · v32 = + oi_trend_confirm, or_squeeze_break (registered 2026-11-30, batch 6) + their overlap pairs · v31 = + `pipeline.reads[].gates` (the `next` bars as data, readPipeline.mjs); v30 = + `trendGate`

// Orderly sits behind Cloudflare bot-management, which intermittently serves an HTML
// 403 challenge to header-light Worker fetches — which would break the mini-app money
// path (register / key / trade / close / withdraw), /agents/live mark-price, and
// backtest data reads. Rather than touch ~30 call sites in this money-path worker, wrap
// the global fetch ONCE to attach realistic browser headers to Orderly requests only;
// every non-Orderly fetch (Supabase, RPC, Anthropic) passes through untouched. Mirrors
// the header fix in nexus-agent-exec / -brain.
const ORDERLY_BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
};
const _origFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = (input, init = {}) => {
  const url = typeof input === "string" ? input : (input && input.url) || "";
  if (url.includes("api-evm.orderly.org")) {
    init = { ...init, headers: { ...ORDERLY_BROWSER_HEADERS, ...(init.headers || {}) } };
  }
  return _origFetch(input, init);
};

// URL-safe random token (hook secret / passphrase). Crypto-strong via Web Crypto.
function randToken(bytes = 24) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}


// Hosted-AI access challenge (proves the caller owns a PRO wallet).
function aiAccessMessage(address, ts) {
  return `Nexus AI Access\nAddress: ${address.toLowerCase()}\nTimestamp: ${ts}`;
}

// ── Request-bound (v2) auth gate — Phase 2 of #14 ────────────────────────────
// ADDITIVE + flag-gated: a no-op unless env.AUTH_V2 === "true", so enabling it is a
// deliberate migration step and merging this changes no live behavior. When on, a
// high-risk route requires a FRESH per-request challenge signature (single-use nonce
// + action + amount + domain + short expiry) on top of the existing walletSig — so a
// captured static walletSig alone can no longer move funds / arm an agent. The signed
// fields are read back from the server-minted KV record (never the client body), then
// the nonce is burned on success (replay guard). Returns a 401 json Response to short-
// circuit the route, or null to proceed. recoverEthAddress is injected into verifyV2.
async function requireOwnerV2(env, request, { action, wallet, amount, nonce, v2Sig }) {
  if (env.AUTH_V2 !== "true") return null; // disabled during migration → no-op
  const KV = env.NEXUS_AGENT || env.LAB_STORE;
  if (!nonce || !v2Sig) {
    return json({ error: "v2_auth_required",
      hint: "GET /auth/challenge?wallet=&action=&amount= then sign the returned challenge; send { nonce, v2Sig } in the body." },
      request, 401);
  }
  const recRaw = await KV.get(`auth:nonce:${nonce}`);
  if (!recRaw) return json({ error: "challenge_unknown_or_expired" }, request, 401);
  let record;
  try { record = JSON.parse(recRaw); } catch { return json({ error: "challenge_corrupt" }, request, 401); }
  const v = verifyV2({
    record, sig: v2Sig, expected: { action, amount, wallet }, now: Date.now(), recover: recoverEthAddress,
  });
  if (!v.ok) return json({ error: "v2_verify_failed", reason: v.reason }, request, 401);
  await KV.delete(`auth:nonce:${nonce}`); // single-use → burn so it can't be replayed
  return null;
}

let resvgReady = false;
let fontCache = null;

async function ensureResvg() {
  if (!resvgReady) {
    await initWasm(resvgWasm);
    resvgReady = true;
  }
}

// JetBrains Mono TTF — cached in edge cache (caches.default) + memory, fetched once on cold miss
async function getMonoFont(ctx) {
  if (fontCache) return fontCache;
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const fontReq = makeEdgeCacheKey(FONT_CACHE_URL);
  if (cache) {
    try {
      const match = await cache.match(fontReq);
      if (match && match.ok) {
        fontCache = new Uint8Array(await match.arrayBuffer());
        return fontCache;
      }
    } catch { /* edge cache match fail-soft */ }
  }
  const resp = await fetch(
    "https://github.com/JetBrains/JetBrainsMono/raw/v2.304/fonts/ttf/JetBrainsMono-Regular.ttf"
  );
  if (!resp.ok) throw new Error("font fetch failed: " + resp.status);
  const buf = await resp.arrayBuffer();
  fontCache = new Uint8Array(buf);
  if (cache && resp.status === 200) {
    try {
      const cacheRes = new Response(buf, {
        status: 200,
        headers: {
          "Content-Type": "font/ttf",
          "Cache-Control": "public, max-age=31536000, immutable",
          "Access-Control-Allow-Origin": "*"
        }
      });
      const putPromise = cache.put(fontReq, cacheRes);
      if (ctx && typeof ctx.waitUntil === "function") {
        try { ctx.waitUntil(putPromise); } catch { /* fail-soft */ }
      } else {
        await putPromise;
      }
    } catch { /* edge cache put fail-soft */ }
  }
  return fontCache;
}






// SVG → PNG for the hero-style cards (thesis + Arena). Mono-only since Dec 8, 2026 —
// the serif headline was dropped, so this is the same path as renderMonoPng.
async function renderHeroPng(svg) {
  return renderMonoPng(svg);
}

// SVG → PNG with the shared mono font (the same path every OG card here uses).
async function renderMonoPng(svg, ctx) {
  await ensureResvg();
  const font = await getMonoFont(ctx);
  return new Resvg(svg, { font: { loadSystemFonts: false, fontBuffers: [font], defaultFontFamily: "JetBrains Mono" } }).render().asPng();
}

// ── Agent key encryption at rest (AES-256-GCM via Web Crypto) ──────────────────
// Trading keys are encrypted before being written to KV so a KV dump alone is
// useless without the AGENT_ENC_KEY Worker secret. Format: "v1:<b64 iv>:<b64 ct>".
async function encryptSecret(plaintext, env) {
  return aesGcmEncrypt(plaintext, env.AGENT_ENC_KEY); // seedVault.mjs: throws without the secret
}

// base58 encode (Bitcoin alphabet) — matches the `bs58` npm pkg the exec signer
// uses (it does bs58.decode(tradingKey) → 32-byte ed25519 seed).
const B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function bs58Encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = "";
  while (n > 0n) { out = B58_ALPHABET[Number(n % 58n)] + out; n = n / 58n; }
  for (const b of bytes) { if (b === 0) out = "1" + out; else break; }
  return out || "1";
}

// Derive the agent's trading secret from a wallet signature, the SAME way
// /trade and bankr-register do: seed = SHA-256(sigBytes) (the 32-byte ed25519
// seed), then bs58-encode so the exec's bs58.decode + noble signer reproduce the
// exact registered key. Possessing a valid walletSig IS the auth — only the
// wallet owner can produce it (via Bankr sign_message).
async function agentSecretFromWalletSig(walletSig) {
  const sigHex = walletSig.startsWith("0x") ? walletSig.slice(2) : walletSig;
  const seedBytes = new Uint8Array(await crypto.subtle.digest(
    "SHA-256",
    new Uint8Array(sigHex.match(/.{2}/g).map((b) => parseInt(b, 16)))
  ));
  return bs58Encode(seedBytes);
}


// ── Nexus PRO gate (server-side, source of truth) ─────────────────────────────
// PRO agent strategies (MOMENTUM, MEAN_REVERSION) require Nexus PRO. PRO resolves
// two ways: (1) an active paid subscription record (sub:{addr} — paid rail, when
// live) OR (2) holder-unlock = holding ARCHITECT-tier $NEXUS (100M) on Base. The
// UI gated these before; this makes the paywall real at the API too.
const PRO_STRATEGIES = ["MOMENTUM", "MEAN_REVERSION"];
async function walletIsPro(address, env) {
  // 1) Paid subscription (future-proof — no-ops until the payment rail writes sub:{addr}).
  try {
    const subRaw = await env.LAB_STORE.get(`sub:${address}`);
    if (subRaw) { const s = JSON.parse(subRaw); if (s.expiresAt && s.expiresAt > Date.now()) return true; }
  } catch { /* ignore */ }
  // 2) Holder-unlock: $NEXUS balanceOf(address) >= ARCHITECT tier (100M) on Base.
  const NEXUS_TOKEN = "0x3D958634ab725B627919EF8F2Ed59227309fDba3";
  const ARCHITECT_MIN = 100000000n * (10n ** 18n); // PRO_HOLDER_TIER = ARCHITECT
  const callData = "0x70a08231000000000000000000000000" + address.slice(2);
  for (const rpc of ["https://base-rpc.publicnode.com", "https://mainnet.base.org", "https://base.llamarpc.com"]) {
    try {
      const res = await fetch(rpc, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: NEXUS_TOKEN, data: callData }, "latest"] }),
      });
      const j = await res.json();
      if (j.result) return BigInt(j.result) >= ARCHITECT_MIN;
    } catch { /* try next rpc */ }
  }
  return false; // RPC unreachable → fail closed (paywall stays shut)
}


// ── Ph27: notification helpers ────────────────────────────────────────────────
// ── Ph16: SVG OG image helpers ────────────────────────────────────────────────
function esc(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Fetch a thesis chart for embedding in the OG card. Every guard here matters because
// the URL originates in user data:
//   • safeChartUrl() blocks non-https, non-allowlisted hosts, and SSRF targets
//     (169.254.169.254, localhost, file://) BEFORE any network call
//   • 4s timeout so a slow host can't hang OG rendering
//   • content-type must be image/*, and we cap at 1.5MB so a huge file can't blow the
//     worker's memory during base64 + resvg rasterisation
// Fails soft in every case — the card just renders without a chart.
const CHART_MAX_BYTES = 1_500_000;
async function fetchChartDataUri(rawUrl) {
  const url = safeChartUrl(rawUrl);
  if (!url) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(4000), redirect: "follow" });
    if (!r.ok) return null;
    const ct = (r.headers.get("content-type") || "").toLowerCase();
    if (!ct.startsWith("image/")) return null;
    const len = parseInt(r.headers.get("content-length") || "0", 10);
    if (len && len > CHART_MAX_BYTES) return null;
    const buf = await r.arrayBuffer();
    if (buf.byteLength > CHART_MAX_BYTES) return null;   // covers chunked/no content-length
    const b = new Uint8Array(buf);
    let s = "";
    for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return `data:${ct.split(";")[0]};base64,${btoa(s)}`;
  } catch { return null; }
}

// ── Ph17: On-chain wallet discovery ──────────────────────────────────────────
// ARB_RPC resolved at runtime — Alchemy if ALCHEMY_KEY secret set, public RPC fallback
// One Arbitrum receipt (null on any failure). The double-count resolver reads the thesis registry's
// event from it to prove which wallet made a copied call.
async function arbReceipt(env, txHash) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(getArbRpc(env), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getTransactionReceipt", params: [txHash] }) });
      const d = await r.json();
      if (d && d.result) return d.result;
    } catch { /* one retry */ }
  }
  return null;
}

function getArbRpc(env) {
  return env.ALCHEMY_KEY
    ? `https://arb-mainnet.g.alchemy.com/v2/${env.ALCHEMY_KEY}`
    : "https://arb1.arbitrum.io/rpc";
}

// Live $NEXUS/USD price for the pay-in-$NEXUS subscription path. DexScreener is
// server-friendly (no key, unlike GeckoTerminal which 403s worker IPs). Returns
// the deepest Base pair's USD price, or null → caller fails closed (use USDC).
async function getNexusPriceUsd() {
  try {
    const r = await fetch("https://api.dexscreener.com/latest/dex/tokens/0x3D958634ab725B627919EF8F2Ed59227309fDba3");
    const j = await r.json();
    const pairs = (j && j.pairs) || [];
    const base = pairs.filter((p) => String(p.chainId || "").toLowerCase() === "base");
    const best = base.sort((a, b) => ((b.liquidity && b.liquidity.usd) || 0) - ((a.liquidity && a.liquidity.usd) || 0))[0] || pairs[0];
    const price = best && parseFloat(best.priceUsd);
    return price && isFinite(price) && price > 0 ? price : null;
  } catch { return null; }
}
// Incremental index of the ThesisRegistry's registrants (onchainWallets.mjs). getLogs goes to a
// PUBLIC Arbitrum RPC (Alchemy's free tier caps getLogs at 10 blocks); override with ARB_LOGS_RPC,
// pin the start block with THESIS_REGISTRY_FROM_BLOCK. Until the backfill reaches the chain head every
// request advances it; after that it refreshes at most every 5 min.
const ONCHAIN_TTL_MS = 5 * 60 * 1000;

// The watchdog's reader (regWatch.mjs makeLogsRpc): ARBITRUM_RPC_URL / ARB_LOGS_RPC first, then the public endpoints,
// moving on when one rate-limits (2026-11-16: a single public endpoint answered 429 from the shared Worker IP). This runs
// inside a request, so one short wait before the next endpoint instead of the cron's longer backoff.
function arbLogsRpc(env) {
  return envLogsRpc(env, { waits: [300] });
}

async function getOnChainWallets(env) {
  let stored = null;
  try { stored = JSON.parse((await env.LAB_STORE.get(ONCHAIN_INDEX_KEY)) || "null"); } catch { stored = null; }
  if (stored?.backfilledAt && Date.now() - (stored.updatedAt || 0) < ONCHAIN_TTL_MS) {
    return onchainResponse(stored, { fromCache: true });
  }
  const pinned = parseInt(env.THESIS_REGISTRY_FROM_BLOCK || "", 10);
  const r = await advanceIndex({ rpc: arbLogsRpc(env), state: stored, fromBlock: Number.isFinite(pinned) ? pinned : undefined });
  const next = { ...r.state, updatedAt: Date.now(), backfilledAt: stored?.backfilledAt || (r.backfilled ? Date.now() : null) };
  if (r.error) console.error("[onchain] index scan:", r.error);
  // Keep progress even when this run stopped on an error (the scan resumes from scannedTo); a clean
  // run also refreshes updatedAt so the 5-min TTL holds.
  if (!r.error || r.scanned > 0 || next.startBlock !== stored?.startBlock) {
    try { await env.LAB_STORE.put(ONCHAIN_INDEX_KEY, JSON.stringify(next)); } catch (e) { console.error("[onchain] index write:", String(e)); }
  }
  return onchainResponse(next, { latestBlock: r.latestBlock, error: r.error });
}

// ── HOUSE SIGNALS — seed the caller board with a systematic, graded track record ──
// The all-markets Orderly futures snapshot (mark_price, funding, OI for every symbol) —
// the ONE input every funding-edge intelligence board reads. Proxy-FIRST: the orderly-proxy
// is cached and the only path that reliably works from the Worker IP — direct api-evm calls
// intermittently 403/rate-limit from here and were ZEROING these boards ("no rows this tick" /
// "No liquid markets"). Direct api-evm is the fallback (browser UA) so a proxy blip can't zero
// it either. Returns the rows array ([] only if BOTH fail). One path, no drift — same fix as
// computeSignalRows (/signals) in signal-delivery.mjs.
async function fetchAllFuturesDetailed() {
  const why = [];
  try {
    const all = await orderlyGet("https://orderly-proxy.stephenpatrick24.workers.dev", { tries: 1 });
    const rows = all?.data?.rows || [];
    if (rows.length) return { rows, why: null };
    why.push("proxy: empty");
  } catch (e) { why.push(`proxy: ${whyFailed(e)}`); }
  try {
    const rows = (await orderlyGet("https://api-evm.orderly.org/v1/public/futures"))?.data?.rows || [];
    if (rows.length) return { rows, why: null };
    why.push("direct: empty");
  } catch (e) { why.push(`direct: ${whyFailed(e)}`); }
  console.error(`[orderly] all-markets futures unavailable — ${why.join("; ")}`);
  return { rows: [], why: why.join("; ") };
}
async function fetchAllFutures() { return (await fetchAllFuturesDetailed()).rows; }

// Takes the current top funding-fade off the mispriced board and publishes it as a
// graded thesis under the house identity (HOUSE_CALLER_ADDRESS), so the empty caller
// boards fill with REAL graded outcomes (same public first-touch engine as any human
// call). Deduped per coin (skip if an ungraded house call on that coin exists, or one
// was posted <24h ago). dryRun previews WITHOUT writing — safe to expose. The whole
// feature stays DARK until HOUSE_SIGNALS_ENABLED="true" (the caller checks the flag).
async function generateHouseCalls(env, { dryRun = false, max = 1, liveAttempts = 1 } = {}) {
  const houseAddr = String(env.HOUSE_CALLER_ADDRESS || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(houseAddr)) return { skipped: "HOUSE_CALLER_ADDRESS not set" };
  // The board: the Lab's cached one only while it's fresh (a house call's ENTRY is its mark), else
  // our own live build, retried once when the cron allows (pickHouseBoard, houseBoard.mjs). It used
  // to take the cache at any age and give up silently when the cache was cold.
  let cachedRaw = null;
  try { cachedRaw = await env.LAB_STORE.get("intel:mispriced:v1"); } catch { /* treat as cold */ }
  const pick = await pickHouseBoard({ cachedRaw, fetchDetailed: fetchAllFuturesDetailed, buildBoard: mispricedBoard, attempts: liveAttempts });
  if (pick.error) return { error: pick.error };
  const boardSource = pick.source === "cache" ? `cache, ${Math.round(pick.ageMs / 60000)} min old` : "live";
  const fades = (pick.markets || []).filter((m) => m.status === "MISPRICED" && m.direction !== "NONE").sort((a, b) => b.edge - a.edge);
  if (!fades.length) return { posted: [], note: "no fade signal right now", boardSource };

  const raw = await env.LAB_STORE.get(`lab:${houseAddr}`);
  const data = raw ? JSON.parse(raw) : { theses: [] };
  const existing = data.theses || [];
  const now = Date.now(), DAY = 24 * 3600 * 1000;
  const toPost = [];
  for (const m of fades) {
    if (toPost.length >= max) break;
    // dedup: skip a coin with a house call <24h old OR an ungraded (still-ACTIVE) one
    const recent = existing.find((t) => t.symbol === m.coin &&
      ((now - (t.createdAt || 0) < DAY) || (t.status === "ACTIVE" && t.gradedOutcome !== "WIN" && t.gradedOutcome !== "LOSS")));
    if (recent) continue;
    const call = houseCallFromSignal(m, now);
    if (call) toPost.push(call);
  }
  if (dryRun) return { dryRun: true, house: houseAddr, candidates: toPost, boardSource };
  if (!toPost.length) return { posted: [], note: "top fades all deduped (recent/active)", boardSource };
  // Through the same seal as a user's save: house calls are published calls too (permanent, server-timed).
  const prep = await prepareSeal(env, houseAddr, existing, [...toPost, ...existing], Date.now(), { readMark: readPublishMark });
  if (prep.error) return { error: prep.error };
  await prep.commit(data);
  // Ensure the feed/leaderboard has a name for the house identity (one-time seed).
  try {
    const pk = `profile:${houseAddr}`;
    if (!(await env.LAB_STORE.get(pk)))
      await env.LAB_STORE.put(pk, JSON.stringify({ displayName: env.HOUSE_CALLER_NAME || "Nexus Signals", bio: "Systematic funding-fade signals — graded trustlessly from public price." }));
  } catch { /* best-effort */ }
  return { house: houseAddr, boardSource, posted: toPost.map((c) => ({ id: c.id, symbol: c.symbol, direction: c.direction, entry: c.entryPrice, tp: c.takeProfit1, sl: c.stopLoss })) };
}

// Every scheduled house run leaves one log line and a 7-day note at `house:lastrun:<kind>`, read
// back by GET /signals/house and its catalyst twin — so "why is it quiet?" has an answer without log access.
async function recordHouseRun(env, kind, result) {
  const line = houseRunSummary(result);
  (result?.error ? console.error : console.log)(`[${kind}] ${line}`);
  try { await env.LAB_STORE.put(`house:lastrun:${kind}`, JSON.stringify({ at: new Date().toISOString(), line }), { expirationTtl: 7 * 86400 }); } catch { /* best-effort */ }
}
async function readHouseRun(env, kind) {
  try { const raw = await env.LAB_STORE.get(`house:lastrun:${kind}`); return raw ? JSON.parse(raw) : null; } catch { return null; }
}

// Build the Catalyst Read board fresh: liquid Polymarket macro/geo events → tradeable
// impacts → a gradeable thesis per impact (live marks in one futures fetch). Extracted so
// the route AND the house-call generator build it identically. Returns the response object.
async function buildCatalystBoard(env) {
  // Every failed page is counted (polymarketGamma.mjs): all four failed = an error, not an empty board; some = named.
  const gamma = await readGamma([0, 100, 200, 300].map((off) => `https://gamma-api.polymarket.com/markets?closed=false&active=true&limit=100&offset=${off}&order=volumeNum&ascending=false`));
  if (gamma.failed === gamma.total) throw new Error("polymarket unread (every page failed)");
  const rows = gamma.rows;
  const board = { ...catalystBoard(rows), ...(gammaUnread(gamma) ? { unread: [gammaUnread(gamma)] } : {}) };
  let markByCoin = {};
  try {
    const bySym = {};
    for (const m of await fetchAllFutures()) bySym[m.symbol] = parseFloat(m.mark_price); // proxy-first
    for (const [coin, sym] of Object.entries(CATALYST_MARKETS)) { if (Number.isFinite(bySym[sym])) markByCoin[coin] = bySym[sym]; }
    if (markByCoin.SPX != null) markByCoin.SPX500 = markByCoin.SPX;
    if (markByCoin.NAS != null) markByCoin.NAS100 = markByCoin.NAS;
    if (markByCoin.OIL != null) markByCoin.CL = markByCoin.OIL;
  } catch { markByCoin = {}; }

  // ── THE GATE (Grok) — the API must match the card: a catalyst mints a PUBLIC thesis ONLY
  // for a coin that has a /signals funding VERDICT (computeSignalRows — the ONE verdict source,
  // crypto signals set only, so SPX500/NAS100/CL never qualify) AND an H4 ATR-14 (candle:hist)
  // to fill the frozen 1.2×ATR / 1.5R / 7d object. Everything else stays a chip (thesis:null) —
  // never a fabricated RR-2 draft. Fail-soft: any error ⇒ empty gate ⇒ all chips (honest).
  const gateByCoin = {};
  try {
    const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
    const sigRows = await computeSignalRows(env);
    const verdictByCoin = {};
    for (const r of sigRows || []) if (r && r.symbol && r.verdict) verdictByCoin[String(r.symbol).toUpperCase()] = r.verdict;
    const coins = new Set();
    for (const c of board.catalysts || []) for (const im of (c.impacts || [])) if (im && im.coin) coins.add(String(im.coin).toUpperCase());
    await Promise.all([...coins].map(async (coin) => {
      const verdict = verdictByCoin[coin];
      if (!verdict) return;                            // no /signals row → chip
      try {
        const raw = await AGENT_KV.get(`candle:hist:PERP_${coin}_USDC`);
        const candles = raw ? JSON.parse(raw) : [];
        // candle:hist stores t in ms; h4Atr14Frac wants seconds. null until ~60h of history.
        const atrFrac = h4Atr14Frac((candles || []).map((k) => ({ t: Number(k.t) / 1000, h: Number(k.h), l: Number(k.l), c: Number(k.c) })));
        if (Number.isFinite(atrFrac) && atrFrac > 0) gateByCoin[coin] = { verdict, atrFrac };
      } catch { /* no candle history → no ATR → chip */ }
    }));
  } catch { /* no signals / ATR → gateByCoin empty → every impact a chip */ }

  return {
    asOf: new Date().toISOString(), ...attachCatalystTheses(board, markByCoin, gateByCoin),
    note: "World events mapped to markets you can trade on Nexus — crowd probability shows how priced it already is. A coin drafts a GRADEABLE thesis ONLY when it has a funding verdict on the board and can fill the frozen object (mark, 1.2× H4 ATR stop, 1.5R, 7d, why = event + funding); the rest stay event chips. A setup to stake a graded thesis + execute here, not advice, not a signal.",
  };
}

// ── CATALYST HOUSE CALLS — the Catalyst Read's OWN auto-graded track record ───────
// Same DARK-by-default posture as generateHouseCalls, but on a SEPARATE identity
// (HOUSE_CATALYST_ADDRESS → "Catalyst Read") so catalyst calls never mix into the human
// caller leaderboard or the funding-fade record. Takes the actionable, PRICED impacts off
// the catalyst board, dedups per symbol+direction (<24h or still-active), and posts up to
// `max` full graded thesis records. Graded by the same public first-touch engine on the
// next grade cron. dryRun previews WITHOUT writing.
async function generateCatalystHouseCalls(env, { dryRun = false, max = 2 } = {}) {
  const houseAddr = String(env.HOUSE_CATALYST_ADDRESS || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(houseAddr)) return { skipped: "HOUSE_CATALYST_ADDRESS not set" };
  let board = null;
  try { const c = await env.LAB_STORE.get("intel:catalystboard:v1"); if (c) board = JSON.parse(c); } catch { /* build fresh */ }
  if (!board || !Array.isArray(board.catalysts)) {
    try { board = await buildCatalystBoard(env); } catch (e) { return { error: `no catalyst board available: ${e}` }; }
  }
  const raw = await env.LAB_STORE.get(`lab:${houseAddr}`);
  const data = raw ? JSON.parse(raw) : { theses: [] };
  const existing = data.theses || [];
  const now = Date.now(), DAY = 24 * 3600 * 1000;
  const toPost = [], seenKey = new Set();
  for (const c of board.catalysts || []) {
    if (toPost.length >= max) break;
    for (const im of (c.impacts || [])) {
      if (toPost.length >= max) break;
      if (!im.thesis) continue; // unpriced → ungradeable
      const key = `${im.thesis.symbol}|${im.direction}`;
      if (seenKey.has(key)) continue; // one call per symbol+direction per run
      // dedup vs existing house calls on this symbol+direction: recent (<24h) OR still active
      const recent = existing.find((t) => t.symbol === im.thesis.symbol && t.direction === im.direction &&
        ((now - (t.createdAt || 0) < DAY) || (t.status === "ACTIVE" && t.gradedOutcome !== "WIN" && t.gradedOutcome !== "LOSS")));
      if (recent) continue;
      const call = catalystHouseCall(im, { thesis: im.thesis, question: c.question, category: c.category, now });
      if (call) { toPost.push(call); seenKey.add(key); }
    }
  }
  if (dryRun) return { dryRun: true, house: houseAddr, candidates: toPost };
  if (!toPost.length) return { posted: [], note: "no fresh catalyst impacts (all deduped or unpriced)" };
  const prep = await prepareSeal(env, houseAddr, existing, [...toPost, ...existing], Date.now(), { readMark: readPublishMark });
  if (prep.error) return { error: prep.error };
  await prep.commit(data);
  try {
    const pk = `profile:${houseAddr}`;
    if (!(await env.LAB_STORE.get(pk)))
      await env.LAB_STORE.put(pk, JSON.stringify({ displayName: env.HOUSE_CATALYST_NAME || "Catalyst Read", bio: "World events → tradeable Nexus markets. Deterministic levels, graded trustlessly from public price." }));
  } catch { /* best-effort */ }
  return { house: houseAddr, posted: toPost.map((c) => ({ id: c.id, symbol: c.symbol, direction: c.direction, entry: c.entryPrice, tp: c.takeProfit1, sl: c.stopLoss, catalyst: c.catalyst })) };
}

// Per-IP budgets for the routes that spend OUR API keys (see keyProxy.mjs). Isolate-local.
const flashLimiter = makeRateLimiter({ limit: 30, windowMs: 60000 });
const flashReadLimiter = makeRateLimiter({ limit: 40, windowMs: 60000 }); // open-orders list + status polls
const spotFillLimiter = makeRateLimiter({ limit: 30, windowMs: 60000 }); // spot ledger reports (verified on-chain)
const spotBestLimiter = makeRateLimiter({ limit: 60, windowMs: 60000 }); // spanDEX vs Flash price compare
const jupLimiter = makeRateLimiter({ limit: 120, windowMs: 60000 });
const xcLimiter = makeRateLimiter({ limit: 60, windowMs: 60000 }); // 1Click quotes (partner key)
// Gate for a key-carrying proxy: our own origin only, within the per-IP budget. Returns a
// Response to send (refusal) or null to proceed.
// Server-side Solana JSON-RPC read (same upstream order as /sol/rpc). Returns `result`; throws on failure.
async function solRpcServer(env, method, params) {
  const upstreams = [env.SOLANA_RPC, "https://solana-rpc.publicnode.com", "https://rpc.ankr.com/solana", "https://solana.drpc.org", "https://api.mainnet-beta.solana.com"].filter(Boolean);
  for (const u of upstreams) {
    try {
      const r = await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      if (!r.ok) continue;
      const j = await r.json();
      if (j && !j.error) return j.result;
    } catch { /* next */ }
  }
  throw new Error("sol rpc unavailable");
}

function keyProxyGate(request, limiter) {
  if (!keyProxyOriginOk(request.headers.get("Origin"))) return json({ error: "origin_not_allowed" }, request, 403);
  if (limiter(request.headers.get("CF-Connecting-IP") || "unknown")) return json({ error: "rate_limited", retryAfterSec: 60 }, request, 429);
  return null;
}

// The scoreboard payload for GET /intel/axis-backtest (moved unchanged from the route, 2026-11-13). Built by its own
// hourly cron (SCOREBOARD_CRON) and on a request only when no stored copy exists (scoreboardCache.mjs).
// `timing` (optional) is handed back `loadMs`: a Worker's clock only moves on I/O, so every series is read before
// anything is graded and the two parts can be told apart.
async function buildAxisScorecard(env, min, timing = {}) {
  const startedMs = Date.now();
  const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
  const COINS = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ARB", "AVAX", "LINK", "HYPE", "SUI", "WLD"];
  // A series that can't be read FAILS the build (strictRead.mjs; silent-error sweep 2026-12-06): the cron keeps the last
  // good board served, instead of a board built on fewer events, which could move stages.
  // Archive + rolling window as one series (histArchive.mjs, retention fix 2026-12-22): "since registration" never loses the
  // rows an event needs, and a missing piece of archive fails the build too.
  const readHistory = historyReader(AGENT_KV);
  const loadSets = async (coins) => {
  const coinSets = [];
  for (const coin of coins) {
    const [oiHist, cvdHist, smHist, candleHist, basisHist, liqHist, spotCvdHist, okxOiHist] = await Promise.all([
      readHistory(`oi:hist:PERP_${coin}_USDC`),
      readHistory(`cvd:hist:${coin}`),
      readHistory(`sm:hist:${coin}`),
      readHistory(`candle:hist:PERP_${coin}_USDC`),
      readHistory(`basis:hist:${coin}`),
      readHistory(`liq:hist:${coin}`),
      readHistory(`spotcvd:hist:${coin}`), // spot-book CVD, read only by spot_absorb (spot-absorb-prereg.md)
      readHistory(`okxoi:hist:${coin}`), // OKX open interest, read only by oi_coil_break_okx (batch13-oi-coil-break-okx-prereg.md)
    ]);
    // Include the coin if EITHER series has data — the candle axes grade off candle:hist
    // depth (backfilled), so a coin with deep candles but shallow oi still belongs. The
    // basis/liq axes ride the same price spine (oi/candle) for forward-return + R grading.
    if ((oiHist || []).length >= 2 || (candleHist || []).length >= 2) coinSets.push({ coin, oiHist, cvdHist, smHist, candleHist, basisHist, liqHist, spotCvdHist, okxOiHist });
  }
  return coinSets;
  };
  // Main card: the twelve, with any holdout coin's basis + CVD left out (never pooled).
  const coinSets = withoutHoldoutFlow(await loadSets(COINS), isHoldoutCoin);
  const holdoutSets = await loadSets(HOLDOUT_COINS);
  timing.loadMs = Date.now() - startedMs;
  // Pipeline reads (app/lib/readPipeline.mjs): each gets an out-of-sample grade (`oos`) from its
  // registration on; the full-history row stays, labelled in-sample.
  const registered = REGISTERED_READS.map((r) => ({ axis: r.axis, fromMs: registeredMs(r) }));
  // Registered tests of a read that isn't a pipeline read: the Basis × CVD regime window (signed
  // 2026-10-26), graded from its own date on both lines. Measurement only.
  const tests = [{ axis: REGIME_WINDOW.axis, key: "regimeWindow", fromMs: regimeFromMs() }];
  let randomPools = null; // the scorecard's own random pools, reused by the shadow counter (no second grading pass)
  const scorecard = runScorecard(coinSets, { horizons: [4, 12, 24], minSamples: min, registered, oosExclude: isHoldoutCoin, tests, onPools: (p) => { randomPools = p; }, overlapPairs: OVERLAP_PAIRS });
  // Holdout line: the signed-off eight on their own — the basis reads (holdout prereg) + every
  // pipeline read registered with a holdout line (its own registration doc).
  const holdoutRegs = registered.filter((x) => REGISTERED_READS.find((r) => r.axis === x.axis)?.holdout);
  const holdout = {
    signedOff: HOLDOUT_SIGNED_OFF, listed: [...HOLDOUT_COINS],
    // The main card's 11 coins ride along as CONTEXT only (ctxSets: never graded, never pooled): btc_lead_lag reads
    // BTC's tape, relative_reversal measures each holdout coin against the 11's median and basis_relative_fade against the
    // nine basis coins' median basis (a holdout coin never joins either).
    ...runHoldoutScorecard(holdoutSets, { horizons: [4, 12, 24], minSamples: min, axes: [...HOLDOUT_AXES, ...holdoutRegs.map((x) => x.axis)], registered: holdoutRegs, tests, ctxSets: coinSets.filter((c) => BASKET_COINS.includes(c.coin)) }),
    note: "Coins the basis read was never looked at on, picked on liquidity only and recorded from the sign-off date. Graded by the same code, never pooled into the main card. Accrues: basis needs 48h of history before it can fire, and the R grade needs hourly prices recorded since the sign-off. See docs/research/holdout-universe-prereg.md.",
  };
  // The stress-hour study (signed 2026-10-30): stress hours from the nine RECORDED_COINS, each read's
  // events + R from this scorecard's own generators on the main card (holdout coins out, as `oos`)
  // and on the holdout line, judged by stressGrading.mjs. Measurement only; a failure is reported,
  // never a blank study.
  // The two conditioner studies share one build of their reads' events (the union of both lists, main card + holdout
  // with BTC as context only): the trend gate adds ~100 ms a rebuild over the stress study alone (trendStudy.mjs).
  const studyMain = coinSets.filter((c) => !isHoldoutCoin(c.coin));
  let studyEv = null, studyEvError = null;
  try {
    studyEv = studyEventsFor([...new Set([...STRESS_STUDY.reads, ...TREND_GATE_STUDY.reads])],
      { mainSets: studyMain, holdoutSets, ctxSets: coinSets.filter((c) => c.coin === "BTC") });
  } catch (e) { studyEvError = whyFailed(e); }
  let stressStudy;
  try {
    if (studyEvError) throw new Error(studyEvError);
    stressStudy = runStressStudy({
      panelSets: coinSets.filter((c) => RECORDED_COINS.includes(c.coin)),
      mainSets: studyMain,
      holdoutSets,
      events: studyEv,
    });
  } catch (e) { stressStudy = { name: "stress_hours", doc: STRESS_DOC, error: whyFailed(e) }; }
  // The trend gate (signed 2026-11-16): BTC's 4h trend from the main card's BTC tape, judged by trendGrading.mjs.
  let trendGate;
  try {
    if (studyEvError) throw new Error(studyEvError);
    trendGate = runTrendStudy({
      btcCandles: coinSets.find((c) => c.coin === "BTC")?.candleHist,
      events: studyEv,
      registeredAt: Object.fromEntries(REGISTERED_READS.map((r) => [r.axis, r.registeredAt])),
    });
  } catch (e) { trendGate = { name: "trend_gate", doc: TREND_DOC, error: whyFailed(e) }; }
  // The calendar-windows study (macro-weekend-prereg.md, signed 2026-12-13): the trend gate's 13 reads (test-pinned
  // equal, so studyEv already holds them), labelled by the macro print window (the regime's Macro rule on the logged
  // high-impact releases) and by weekend hours. Measurement only; an unread release log leaves the macro arm unread.
  let calendarStudy;
  try {
    if (studyEvError) throw new Error(studyEvError);
    let macroIdx = null, macroError = null;
    try { macroIdx = await readMacroIndex(env); } catch (e) { macroError = whyFailed(e); }
    calendarStudy = runCalendarStudy({
      events: studyEv, macroIdx, macroError,
      registeredAt: Object.fromEntries(REGISTERED_READS.map((r) => [r.axis, r.registeredAt])),
    });
  } catch (e) { calendarStudy = { name: CALENDAR_STUDY.name, doc: CALENDAR_DOC, error: whyFailed(e) }; }
  // Shadow candidates (autopsy-rules.md §4, signed 2026-12-10): each counted forward from its own start on the parent's
  // main-coin events, kept vs removed by its check, R on the frozen contract, vs random entries. A closed one with every
  // event finished is frozen once (shadow:final:{id}). An unread list / frozen record is named, never blank; a failure
  // here never fails the board.
  let shadow;
  try {
    shadow = shadowBlock(await readShadowInputs(env), { mainSets: studyMain, pools: randomPools });
    await freezeClosed(env, shadow, { lock: lockFor(env) });
  } catch (e) { shadow = { error: whyFailed(e), candidates: null }; }
  // The wide stop, Part 1 (exit-wide-stop-prereg.md, signed 2026-12-11): the 27 reads' main-coin events from 2026-12-13
  // graded on both stops, each against random entries on its own stop. Decides nothing; a failure is named, never blank.
  let wideStop;
  try { wideStop = wideStopPart1({ mainSets: studyMain }); } catch (e) { wideStop = { error: whyFailed(e), reads: null }; }
  // Settled events re-checked against the last build (historyLedger.mjs): a change is recorded, served and alerted. A
  // failure here is named and never fails the board.
  let history;
  try {
    const rows = [...ledgerRows(registered, studyMain, coinSets, "main"), ...ledgerRows(holdoutRegs, holdoutSets, coinSets.filter((c) => BASKET_COINS.includes(c.coin)), "holdout")];
    history = { archive: await readHistory.status(), ...(await checkHistory(env.LAB_STORE, rows)) };
  } catch (e) { history = { error: whyFailed(e), changes: null }; }
  // The regime window's BTC day counts, from Orderly daily candles (one read). A failed read is
  // reported as an error, never as zero days.
  let regime;
  try {
    const nowS = Math.floor(Date.now() / 1000), fromS = Math.floor(regimeFromMs() / 1000) - (REGIME_WINDOW.lookbackDays + 2) * 86400;
    const tv = await orderlyGet(`https://api-evm.orderly.org/tv/history?symbol=${REGIME_WINDOW.symbol}&resolution=D&from=${fromS}&to=${nowS}`);
    if (tv?.s !== "ok" && tv?.s !== "no_data") throw new Error(`tv/history answered ${tv?.s || "nothing"}`);
    const daily = (tv.t || []).map((t, i) => ({ t, c: tv.c?.[i] }));
    const r = btcDailyRegimes(daily);
    regime = { ...r, met: regimeConditionMet(r.counts), label: regimeLabel(r.counts) };
  } catch (e) { regime = { error: whyFailed(e) }; }
  // Unreadable claims THROW (silent-error sweep, 2026-12-06): the build fails and the last good board keeps serving.
  // It used to read {}: a claimed read served TRADEABLE instead of PAPER, and the watcher would record that as a
  // backwards move (a promotion lock, 7+ days to clear).
  const paperClaims = await readPaperClaims(env);
  const out = {
    asOf: new Date().toISOString(),
    config: { horizonsHours: [4, 12, 24], minSamples: min, coins: coinSets.map((c) => c.coin) },
    regimeWindow: { ...REGIME_WINDOW, regime, note: "Basis × CVD graded exit, regime window. The axis row's `regimeWindow` block (main card and holdout) grades only events and trades at or after registeredAt. Judged per docs/research/graded-exit-regime-prereg.md; nothing here judges it." },
    ...scorecard,
    history,
    holdout,
    calendarStudy,
    stressStudy,
    trendGate,
    shadow,
    wideStop,
    pipeline: {
      rules: PIPELINE_RULES,
      // A signed paper-wallet claim (routes-paperclaim.mjs) fills `paperWallet` until the watcher writes it into the code.
      reads: readsWithClaims(paperClaims).map((reg) => {
        const main = scorecard.axes.find((a) => a.name === reg.axis);
        const hold = (holdout.axes || []).find((a) => a.name === reg.axis);
        return { axis: reg.axis, side: reg.side, registeredAt: reg.registeredAt, doc: reg.doc, paperWallet: reg.paperWallet || null, holdout: reg.holdout, gradedExit: reg.gradedExit, ...pipelineStage(reg, main?.oos || null, hold?.oos || null) };
      }),
      note: "Stages count out-of-sample events only (after each read's registration). The axis rows above are the whole recorded history = in-sample. docs/research/read-pipeline.md.",
    },
    note: "Walk-forward event study on self-logged history — forward returns, no lookahead, first/second-half stability. Axes read INSUFFICIENT until the series matures. A read is not an edge until it's PREDICTIVE here. `exit` (on reads a preset trades) grades the read through that preset's own TP/SL/max-hold along the logged candles, one position per market, net of a 3 bps/side taker fee; `exit24h` is the same exit with a 24h hold on the same entry window; `oos` counts only trades entered after 2026-09-25 04:00 UTC. Informational — they do not change the read's verdict. `random` replays every R-graded event at a random hour — same market, same side, same frozen R contract, drawn only from the window the read fired in — 300 seeded runs, pooled and per side; BEATS_RANDOM (≥95% of replays beaten) / LEANS_ABOVE (≥80%) / NOT_DISTINGUISHABLE / BELOW_RANDOM (≤5% — reliably worse than random; not a licence to invert) / TOO_FEW (<5 events), the same ladder as the Lab backtest. It separates 'the signal picked good moments' from 'the window did the work'. `tide` is what a random long vs a random short earned under the same R contract across every recorded market-hour — what a read's side has to beat. (Distinct from each horizon's `drift`, which subtracts the coin's average h-hour move over its whole recorded history, in bps.) Informational — neither changes any verdict.",
  };
  return out;
}

// Named so a route can call the worker's own handler in-process (routes-market.mjs composes the boards that way).
const worker = {
  // Cron (wrangler.toml [triggers]) — best-effort refresh of the Smart Money
  // tracked set from the live HL leaderboard. Fails safe: on error the routes
  // fall back to the static SMART_SEED, so a heavy/failed parse never breaks the tab.
  async scheduled(event, env, ctx) {
    // Once an hour, on its OWN cron: rebuild the scoreboard (GET /intel/axis-backtest) so no visitor ever waits on it; a
    // failed build leaves the last good board served (scoreboardCache.mjs). Its own trigger because Cloudflare gives an
    // hourly cron 15 min of CPU and the minute cron 30 s. It RETURNS: no other job runs on this trigger.
    if (event.cron === SCOREBOARD_CRON) {
      ctx.waitUntil((async () => {
        const t0 = Date.now(), timing = {};
        try {
          await rebuildScoreboard(env.LAB_STORE, axisbtCacheKey(20), () => buildAxisScorecard(env, 20, timing));
          const took = { ms: Date.now() - t0, loadMs: timing.loadMs };
          console.log(`[scoreboard] rebuilt in ${took.ms} ms (${took.loadMs} ms reading history)`);
          await stampJob(env, "scoreboard");
          await env.LAB_STORE.put(BUILD_MS_KEY, JSON.stringify(took));
        } catch (e) { console.error("[scoreboard] rebuild failed:", whyFailed(e)); }
      })());
      return;
    }
    // Every minute: the minute grader (minuteGrader.mjs) fills and settles open minute-graded calls.
    // Every 5th minute: phone alerts for agent opens/closes (push.mjs; reads agent:state only; no-op
    // until VAPID_PRIVATE_JWK is set). It RETURNS here: every job below is hourly and must not start
    // running every minute (several of them write the engine's history series).
    if (event.cron === "* * * * *") {
      ctx.waitUntil((async () => {
        try {
          const r = await runMinuteGrades(env);
          if (r.triggered || r.graded || r.fills || r.skipped) console.log(`[m1] ${JSON.stringify(r)}`);
          // jobBeats.mjs: every 5th minute is enough for the monitor (a 15-min limit), and 1/5 the KV writes.
          if (new Date(event.scheduledTime || Date.now()).getUTCMinutes() % 5 === 0) await stampJob(env, "m1");
        } catch (e) { console.error("[m1] minute grader failed:", String(e?.message || e)); }
      })());
      const minute = new Date(event.scheduledTime || Date.now()).getUTCMinutes();
      // Once an hour, its own invocation, away from the :17 jobs: paper fills against the public
      // 1-minute tape (paperTape.mjs; reads agent state, writes only its own ptape:* keys).
      if (minute === 41) {
        ctx.waitUntil((async () => {
          try { const r = await runPaperTape(env); console.log(`[tape] ${JSON.stringify(r)}`); await stampJob(env, "tape"); }
          catch (e) { console.error("[tape] run failed:", String(e?.message || e)); }
        })());
      }
      // Hourly at :44, before the judge: closed paper trades into the permanent ledger (runLedger.mjs). Reads agent state,
      // writes only its own pledger:* keys.
      if (minute === LEDGER_RUN_MINUTE) {
        ctx.waitUntil((async () => {
          try {
            const r = await runLedger(env, { lock: lockFor(env, { ttlMs: 5 * 60_000 }) });
            if (r.added || !r.ok || r.short.length) console[r.ok && !r.short.length ? "log" : "error"](`[ledger] ${JSON.stringify(r)}`);
            if (r.ok) await stampJob(env, "ledger");
          } catch (e) { console.error("[ledger] run failed:", String(e?.message || e)); }
        })());
      }
      // Once an hour, after the tape check: the 30-trade paper judgment (paperJudge.mjs; rules locked in
      // docs/research/paper-judgment-level-reclaim.md). Reads only; writes a FINAL verdict once to pjudge:*.
      if (minute === 47) {
        ctx.waitUntil((async () => {
          try { const r = await runPaperJudge(env); console.log(`[judge] ${JSON.stringify(r)}`); await stampJob(env, "judge"); }
          catch (e) { console.error("[judge] run failed:", String(e?.message || e)); }
          // The wide-stop runs (exit-wide-stop-prereg.md Part 2): the same rules, their own entries and keys (pjudgewide:*).
          try { const r = await runPaperJudge(env, { wide: true }); console.log(`[judge-wide] ${JSON.stringify(r)}`); }
          catch (e) { console.error("[judge-wide] run failed:", String(e?.message || e)); }
        })());
      }
      // Once an hour, after the judge and the digest: the autopsy of each newly judged paper run (autopsyJob.mjs, rules
      // docs/research/autopsy-rules.md). Writes nothing while that page is unsigned; then each autopsy once to autopsy:*
      // and its shadow candidates to shadow:candidates:v1 (forward-only; never traded, never a stage).
      if (minute === AUTOPSY_RUN_MINUTE) {
        ctx.waitUntil((async () => {
          try { const r = await runAutopsies(env, { scorecardKey: axisbtCacheKey(20) }); if (r.skipped !== "unsigned") console.log(`[autopsy] ${JSON.stringify(r)}`); }
          catch (e) { console.error("[autopsy] run failed:", String(e?.message || e)); }
        })());
      }
      // Once an hour: the weekly scorecard for /proof (weeklyScorecard.mjs). Builds the last complete week once, if it
      // isn't stored yet; a written week is never rewritten. Reads only, writes proof:weekly:* in LAB_STORE.
      if (minute === WEEKLY_RUN_MINUTE) {
        ctx.waitUntil((async () => {
          try { const r = await runWeekly(env, { scorecardKey: axisbtCacheKey(20) }); if (r.written || r.skipped !== "done") console.log(`[weekly] ${JSON.stringify(r)}`); }
          catch (e) { console.error("[weekly] run failed:", String(e?.message || e)); }
        })());
      }
      // Once an hour, after the judge: the owner's Telegram alerts (what changed and needs attention) and, once a
      // day, the digest (opsDigest.mjs; rules app/lib/opsDigest.mjs). Reads only; sends to OPS_TELEGRAM_CHAT_ID.
      if (minute === DIGEST_RUN_MINUTE) {
        ctx.waitUntil((async () => {
          try { const r = await runOpsDigest(env, { scorecardKey: axisbtCacheKey(20) }); if (r.alerts || r.digest || !r.sent) console.log(`[digest] ${JSON.stringify(r)}`); }
          catch (e) { console.error("[digest] run failed:", String(e?.message || e)); }
        })());
      }
      // The house caller for a CLEARED read (readHouseCaller.mjs, rules app/lib/readHouseCall.mjs; borst 2026-11-27): OFF
      // until the read is CLEARED (the paid feed's gate, re-read each run) and HOUSE_READ_CALLER_ADDRESS is set.
      if (READ_HOUSE_RUN_MINUTES.includes(minute)) {
        ctx.waitUntil((async () => {
          try { const r = await runReadHouseCallers(env, { scorecardKey: axisbtCacheKey(20) }); if (Object.values(r).some((x) => !x.skipped)) console.log(`[read-house] ${JSON.stringify(r)}`); }
          catch (e) { console.error("[read-house] run failed:", String(e?.message || e)); }
        })());
      }
      // Hourly check, every 6h of work: the recorders' rolling windows copied into chunks nothing trims (histArchive.mjs).
      if (minute === ARCHIVE_RUN_MINUTE) {
        ctx.waitUntil((async () => {
          try {
            const r = await runHistArchive(env, { lock: lockFor(env, { ttlMs: 5 * 60_000 }) });
            if (r.added || r.failed?.length) console.log(`[histarc] ${JSON.stringify(r)}`);
            if (r.ok) await stampJob(env, "histarc"); // only a run with nothing left unarchived
          } catch (e) { console.error("[histarc] run failed:", String(e?.message || e)); }
        })());
      }
      // OKX spot-perp basis into basis:hist (basisRecorder.mjs): three runs an hour, each filling only the coins this hour
      // still lacks, all before the hour closes at :30. Stamped only while every coin's last 24 hours are ≥ 90% covered.
      if (BASIS_RUN_MINUTES.includes(minute)) {
        ctx.waitUntil((async () => {
          try {
            const r = await runBasis(env);
            if (!r.skipped) console[r.missing.length ? "error" : "log"](`[basis] ${JSON.stringify(r)}`);
            if (r.ok) await stampJob(env, "basis");
          } catch (e) { console.error("[basis] run failed:", String(e?.message || e)); }
        })());
      }
      // Hourly: OKX open interest into okxoi:hist (okxOi.mjs), any missed hour refilled (oi_coil_break_okx reads it).
      if (minute === OKX_OI_RUN_MINUTE) {
        ctx.waitUntil((async () => {
          try {
            const r = await runOkxOi(env, { lock: lockFor(env, { ttlMs: 5 * 60_000 }) });
            console.log(`[okx-oi] ${JSON.stringify(r)}`);
            if (r.ok) await stampJob(env, "okxoi");
          } catch (e) { console.error("[okx-oi] run failed:", String(e?.message || e)); }
        })());
      }
      if (minute % 5 === 0) {
        ctx.waitUntil((async () => {
          try {
            const r = await runAgentWatch(env, (w, n) => appendNotification(env, w, n, { telegram: false }));
            if (r.events) console.log(`[push] agent watch: ${r.events} alert(s) across ${r.watched} wallets`);
          } catch (e) { console.error("[push] agent watch failed:", String(e)); }
        })());
        // Market alerts on change for coins a device watches (marketWatch.mjs): bell + phone + Telegram.
        ctx.waitUntil((async () => {
          try {
            const dispatch = (path) => worker.fetch(new Request(new URL(path, "https://og.nexustradinglabs.com")), env, ctx);
            const r = await runMarketWatch(env, (w, n) => appendNotification(env, w, n), dispatch);
            if (r.events) console.log(`[push] market watch: ${r.events} change(s) on ${r.coins} coins, ${r.sent} sent`);
          } catch (e) { console.error("[push] market watch failed:", String(e)); }
        })());
        // Macro releases (macroResolve.mjs, rules app/lib/macroPrints.mjs): each US print that came out is recorded once,
        // its actual read from the publisher (BLS) and BTC's 15-minute move after it; filled fields are never rewritten.
        ctx.waitUntil((async () => {
          try {
            const dispatch = (path) => worker.fetch(new Request(new URL(path, "https://og.nexustradinglabs.com")), env, ctx);
            const r = await runMacroResolve(env, { dispatch });
            if (r.created || r.actuals || r.btc || (r.bls && r.bls !== "read" && r.bls !== "read (no key)")) console.log(`[macro] ${JSON.stringify(r)}`);
          } catch (e) { console.error("[macro] resolve failed:", String(e)); }
        })());
        // Market regime (regime.mjs, words app/lib/regimeLine.mjs): the snapshot now + forward-only stamps of every
        // registered read's new paper entries and live signals with the regime at their own time. A label, not a read.
        ctx.waitUntil((async () => {
          try {
            const dispatch = (path) => worker.fetch(new Request(new URL(path, "https://og.nexustradinglabs.com")), env, ctx);
            const r = await runRegime(env, { dispatch });
            if (r.stamped || r.unread) console.log(`[regime] ${JSON.stringify(r)}`);
          } catch (e) { console.error("[regime] run failed:", String(e)); }
        })());
        // The calendar-windows study's macro release log (macroLog.mjs): each high-impact US release kept once it is out,
        // with the hours the calendar reads covered. Recording only.
        ctx.waitUntil((async () => {
          try {
            const dispatch = (path) => worker.fetch(new Request(new URL(path, "https://og.nexustradinglabs.com")), env, ctx);
            const r = await runMacroLog(env, { dispatch });
            if (r.added || !r.read) console.log(`[macrolog] ${JSON.stringify(r)}`);
            if (r.read) await stampJob(env, "macrolog"); // only a run that read the macro calendar covers hours
          } catch (e) { console.error("[macrolog] run failed:", String(e)); }
        })());
        // Volume surges, SHADOW (surgeWatch.mjs, rules app/lib/volumeSurge.mjs): logged to KV only for 7 days. No Wire
        // row, no bell, no push until the rate is checked and the rule is pre-registered.
        ctx.waitUntil((async () => {
          try {
            const dispatch = (path) => worker.fetch(new Request(new URL(path, "https://og.nexustradinglabs.com")), env, ctx);
            // The 15m track only (BTC / ETH / SOL / NVDA). The 1h track (XAU / XAG / NAS100 / SPX500) retired 2026-12-11:
            // 0 events in its week, its line unreachable on bars with no volume (surgeWatch.mjs SURGE_1H_RETIRED).
            let symbols = null;
            const listed = async () => (symbols ??= new Set((await fetchAllFutures()).map((row) => String(row?.symbol ?? ""))));
            const macro = async () => { const res = await dispatch("/intel/calendar"); return res.ok ? ((await res.json()).events ?? []).filter((e) => e.kind === "MACRO") : null; };
            for (const track of ["15m"]) {
              try {
                const r = await runSurgeWatch(env, { track, listed, macro });
                if (r.created || r.updated || r.missing.length || r.unread.length) console.log(`[surge] ${JSON.stringify(r)}`);
              } catch (e) { console.error(`[surge] shadow run failed (${track}):`, String(e)); }
            }
          } catch (e) { console.error("[surge] shadow run failed:", String(e)); }
        })());
        // Price alerts you set (priceWatch.mjs, rules app/lib/priceAlerts.mjs): 1-minute highs/lows since the last look,
        // fired once; the in-app list always, the phone and Telegram each behind the alert's own switch.
        ctx.waitUntil((async () => {
          try {
            const r = await runPriceWatch(env, (w, n, opts) => appendNotification(env, w, n, opts));
            if (r.fired || r.unread?.length) console.log(`[price-watch] ${JSON.stringify(r)}`);
          } catch (e) { console.error("[price-watch] failed:", String(e)); }
        })());
        // On-chain → Lab watchdog (regWatch.mjs): a registration missing from the Lab 5 min after it's seen is indexed
        // here (indexRegistration, the /theses/index path) and the owner is told; one that can't be is reported.
        ctx.waitUntil((async () => {
          try {
            const indexRpc = makeRpc([getArbRpc(env), "https://arb1.arbitrum.io/rpc"].filter((u, i, a) => a.indexOf(u) === i));
            const r = await runRegWatch(env, {
              logsRpc: envLogsRpc(env),   // ARBITRUM_RPC_URL first, then public endpoints, backoff on 429
              index: (txHash, wallet) => indexRegistration(env, { txHash, wallet, rpc: indexRpc, readMark: readPublishMark }),
              send: (text) => sendOwner(env, text),
            });
            if (r.found || r.attempted || r.scanError || r.held) console.log(`[regwatch] ${JSON.stringify(r)}`);
            await stampJob(env, "regwatch");
          } catch (e) { console.error("[regwatch] failed:", String(e)); }
        })());
        // Moves of tracked wallets people starred on Smart Money (walletWatch.mjs): bell + phone (wallets switch) + Telegram.
        ctx.waitUntil((async () => {
          try {
            const r = await runWalletWatch(env, (w, n) => appendNotification(env, w, n), { readHist: (a) => readXrayHist(env, a) });
            if (r.events) console.log(`[push] wallet watch: ${r.events} move(s), ${r.sent} sent`);
          } catch (e) { console.error("[push] wallet watch failed:", String(e)); }
        })());
      }
      return;
    }
    // Hourly: book finished Flash orders on the spot ledger (their fill + our fee), spotLedger.mjs.
    ctx.waitUntil((async () => {
      try {
        const r = await settleFlashOrders(env, { lock: lockFor(env, { ttlMs: 15_000, waitMs: 5_000 }) });
        if (r.seen) console.log(`[spot] flash orders: ${r.booked} booked · ${r.waiting} waiting · ${r.dropped} dropped · ${r.failed} failed`);
      } catch (e) { console.error("[spot] flash settle failed:", String(e)); }
    })());
    // Hourly: register the Telegram webhook's secret header (routes-telegram.mjs). A no-op once done.
    ctx.waitUntil((async () => {
      try {
        const r = await secureTelegramWebhook(env);
        if (r.result !== "already_secured" && r.result !== "no_token") console.log(`[tg] webhook secret: ${r.result}`);
      } catch (e) { console.error("[tg] webhook secret failed:", String(e)); }
    })());
    // Hourly: remove trading-key seeds older code cached in user:{addr} (seedVault.mjs). Ends itself.
    ctx.waitUntil((async () => {
      try {
        const r = await scrubStoredSeeds(env.LAB_STORE);
        if (r.ran) console.log(`[seeds] scrub: ${r.scrubbed} removed of ${r.scanned} records, pass ${r.passes}${r.done ? ", done" : ""}`);
      } catch (e) { console.error("[seeds] scrub failed:", String(e)); }
    })());
    // Hourly ("17 * * * *"): objectively grade public theses from public price.
    // Every run also grades (cheap, idempotent) so a fresh deploy resolves immediately.
    ctx.waitUntil((async () => {
      try { const n = await gradePublicTheses(env); console.log(`[grade] cron resolved ${n} calls`); }
      catch (e) { console.error("[grade] cron failed:", String(e)); }
      // Then the minute grader's full sweep: every open minute-graded call re-graded with no trigger,
      // the safety net under a run that fetched bars but died before its grade landed.
      try { const r = await runMinuteGrades(env, { full: true }); console.log(`[m1] full sweep ${JSON.stringify(r)}`); }
      catch (e) { console.error("[m1] full sweep failed:", String(e?.message || e)); }
    })());
    // Hourly: settle calls copied between wallets (callDedupe.mjs). Report-only until CALL_DEDUPE_LIVE.
    ctx.waitUntil((async () => {
      try {
        const r = await resolveDuplicates(env, { fetchReceipt: (h) => arbReceipt(env, h) });
        console.log(`[dedupe] ${r.duplicated} copied calls, ${r.resolved} proven, ${r.copiesToMark} copies to mark, ${r.marksWritten} marked (live=${r.live})`);
      } catch (e) { console.error("[dedupe] failed:", String(e)); }
    })());
    // Hourly: snapshot the merit-weighted consensus lean per symbol so calls can be
    // graded contrarian-vs-crowd over time (docs/historical-stance-snapshots-spec.md).
    ctx.waitUntil((async () => {
      try { const n = await snapshotStances(env); console.log(`[stances] snapshotted ${n} symbol leans`); }
      catch (e) { console.error("[stances] snapshot failed:", String(e)); }
    })());
    // Hourly: snapshot the smart-money consensus lean per symbol → appends the
    // sm:hist:{coin} TIME SERIES reliably (not just on board views), so the
    // smart-money-conditioned fade becomes backtestable as the history matures
    // (mirrors how the brain accrues oi:hist). Fail-soft; best-effort.
    ctx.waitUntil((async () => {
      try { const n = await snapshotSmartConsensus(env); console.log(`[smart] consensus snapshot: ${n} traders`); }
      catch (e) { console.error("[smart] consensus snapshot failed:", String(e)); }
    })());
    // Hourly: accumulate the LIVE liquidation feed (OKX) into liq:hist:{coin} — the
    // real forced-unwind flow per coin. Seeds the liquidation-flush signal (our best
    // backtest lead) with REAL data (vs the OHLC proxy), same accumulate-hourly pattern
    // as oi:hist. Fail-soft; best-effort per coin.
    ctx.waitUntil((async () => {
      try {
        const coins = ["BTC", "ETH", "SOL", "BNB", "XRP", "LINK", "DOGE", "AVAX", "HYPE"];
        const n = await snapshotLiquidations(env, coins);
        console.log(`[liq] snapshotted ${n} coins' liquidation flow`);
      } catch (e) { console.error("[liq] snapshot failed:", String(e)); }
    })());
    // Hourly: accumulate perp + spot CVD (OKX aggressor flow) into cvd:hist / spotcvd:hist — tool #4. Fail-soft.
    // Basis has its own recorder on the minute cron (basisRecorder.mjs).
    ctx.waitUntil((async () => {
      try {
        // The nine + the signed-off holdout (app/lib/recordedUniverse.mjs; changes only by a reviewed edit).
        const n = await snapshotFlow(env, [...FLOW_COINS]);
        console.log(`[flow] snapshotted ${n} coins' cvd`);
      } catch (e) { console.error("[flow] snapshot failed:", String(e)); }
    })());
    // Hourly: record the forecast board per coin into forecast:hist:{COIN} (forecastHist.mjs) — the input lens read B
    // (forecast_divergence, docs/research/lens-reads-prereg.md) needs 14 days of before it can be registered.
    // RECORDING ONLY: nothing grades, trades or shows it. Reads /intel/forecasts through the worker's own handler.
    ctx.waitUntil((async () => {
      try {
        const r = await snapshotForecasts(env.NEXUS_AGENT || env.LAB_STORE, async () => {
          const res = await worker.fetch(new Request("https://og.nexustradinglabs.com/intel/forecasts"), env, ctx);
          return res.ok ? res.json() : null;
        });
        console.log(`[forecast:hist] recorded ${r.rows} rows on ${r.coins} coins`);
      } catch (e) { console.error("[forecast:hist] snapshot failed:", String(e)); }
    })());
    // Every 6h at most: total USD stablecoin supply from DefiLlama into stable:hist (stableHist.mjs), the "liquidity
    // pulse" series (borst 2026-11-16). RECORDING ONLY: nothing grades, trades or gates on it.
    ctx.waitUntil((async () => {
      try {
        const r = await snapshotStable(env.NEXUS_AGENT || env.LAB_STORE);
        console.log(`[stable:hist] ${r.stored ? "stored" : "kept"} ${r.rows} days${r.reason ? ` (${r.reason})` : ""}`);
      } catch (e) { console.error("[stable:hist] read failed:", String(e)); }
    })());
    // Hourly: the house paper runs (housePaperSetup.mjs, rules app/lib/housePaper.mjs; behind HOUSE_PAPER_RUNS): one keyless
    // paper record per registered read, created once, never rewritten. Paper only; moves no stage.
    ctx.waitUntil((async () => {
      try {
        const r = await ensureHousePaper(env);
        if (!r.off) console.log(`[house-paper] ${r.running ?? 0} running${r.created.length ? `, created ${r.created.join(",")}` : ""}${r.issues.length ? `, issues: ${r.issues.join(" | ")}` : ""}`);
      } catch (e) { console.error("[house-paper] setup failed:", String(e)); }
    })());
    // Hourly: classify each core symbol's trend regime (the momentum signal source),
    // cached for the /signals hot path + the fusion. Runs BEFORE delivery so the push
    // reads fresh trend data.
    ctx.waitUntil((async () => {
      try { const n = await snapshotTrendRegimes(env); console.log(`[regime] classified ${n} symbol trends`); }
      catch (e) { console.error("[regime] snapshot failed:", String(e)); }
    })());
    // Hourly: push the single highest-conviction signal to opted-in Telegram subscribers
    // (throttled + deduped inside). Signals reach traders when the app is closed.
    ctx.waitUntil((async () => {
      try {
        const bell = () => composeBell((path) => worker.fetch(new Request(`https://og.nexustradinglabs.com${path}`), env, ctx));
        const r = await deliverSignals(env, { bell });
        if (r.sent) console.log(`[signals] pushed ${r.id} to ${r.sent} chats`);
      }
      catch (e) { console.error("[signals] delivery failed:", String(e)); }
    })());
    // Hourly: generate the systematic HOUSE CALL that seeds the caller board — DARK by
    // default; only runs (writes/publishes) when HOUSE_SIGNALS_ENABLED="true". Graded by
    // the same public engine as everyone else on the next grade cron.
    if (env.HOUSE_SIGNALS_ENABLED === "true") {
      ctx.waitUntil((async () => {
        try { await recordHouseRun(env, "house", await generateHouseCalls(env, { liveAttempts: 2 })); }
        catch (e) { await recordHouseRun(env, "house", { error: `generation failed: ${String(e).slice(0, 120)}` }); }
      })());
      // The Catalyst Read's own auto-graded track record — same gate, SEPARATE identity
      // (HOUSE_CATALYST_ADDRESS). Only runs when that address is set, so it stays dark until
      // borst opts the second producer in. Graded by the same public engine next grade cron.
      if (env.HOUSE_CATALYST_ADDRESS) {
        ctx.waitUntil((async () => {
          try { await recordHouseRun(env, "catalyst-house", await generateCatalystHouseCalls(env)); }
          catch (e) { await recordHouseRun(env, "catalyst-house", { error: `generation failed: ${String(e).slice(0, 120)}` }); }
        })());
      }
    }
    // 12h: refresh the Smart Money tracked set + snapshot every watched wallet's
    // Tracked Record (accrues even when nobody's viewing it).
    if (event.cron === "0 */12 * * *") {
      ctx.waitUntil((async () => {
        try { const n = await refreshSmartSeed(env); console.log(`[smart] refreshed tracked set: ${n}`); }
        catch (e) { console.error("[smart] refresh failed (using static seed):", String(e)); }
      })());
      ctx.waitUntil((async () => {
        try {
          const r = await sweepTrackedXray(env);
          console.log(`[xray] snapshotted ${r.snapped}/${r.watched} watched wallets · ${r.partial} partial, ${r.failed} failed${r.aborted ? " · STOPPED: indexer down" : ""} · board ${r.board.source}/${r.board.traders} · HL ${r.hl.snapped}/${r.hl.watched} (${r.hl.partial} partial, ${r.hl.gap} past the fill window)`);
          if (sweepOk(r)) await stampJob(env, "xraysweep"); // only a sweep that read most of its wallets
        }
        catch (e) { console.error("[xray] sweep failed:", String(e)); }
      })());
      // Grow every watched wallet's Hyperliquid fill tape before HL's 10k window drops fills.
      ctx.waitUntil((async () => {
        try { const r = await sweepHlTapes(env); console.log(`[hltape] synced ${r.synced}/${r.watched} watched · +${r.added} fills · ${r.gaps} gaps · ${r.failed} failed`); }
        catch (e) { console.error("[hltape] sweep failed:", String(e)); }
      })());
      // Owner revenue page: one snapshot a day so it can say what changed (reads balances, moves nothing).
      ctx.waitUntil((async () => {
        try { await freshRevenue(env, { nexusPrice: getNexusPriceUsd }); console.log("[revenue] snapshot checked"); }
        catch (e) { console.error("[revenue] snapshot failed:", String(e)); }
      })());
    }
  },

  async fetch(request, env, ctx) {
    // Preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors(request) });
    }

    try {
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);

    // The "run this job now" links (deliver-now, grade-now, smart/refresh) need the owner's token (opsTriggers.mjs).
    const opsRefusal = opsTriggerRefusal(parts, request, env);
    if (opsRefusal) return json(opsRefusal.body, request, opsRefusal.status);

    // A wallet whose trading signature leaked is refused here, in front of every route
    // (revokedTrading.mjs). Off while REVOKED_TRADING_WALLETS is empty.
    {
      const revoked = revokedWallets(env);
      if (revoked.size && request.method !== "GET" && request.method !== "HEAD") {
        let body = null;
        try { body = JSON.parse(await request.clone().text()); } catch { body = null; }
        const refusal = revokedTradingRefusal({ method: request.method, parts, body, revoked, recover: recoverEthAddress });
        if (refusal) return json(refusal.body, request, refusal.status);
      }
    }
    // A wallet that moved to v2 and had its v1 key removed (v1Retire.mjs): its v1 walletSig = 401.
    if (request.method !== "GET" && request.method !== "HEAD" && env.NEXUS_AGENT) {
      let body = null;
      try { body = JSON.parse(await request.clone().text()); } catch { body = null; }
      const refusal = await v1RetiredRefusal({ method: request.method, parts, body, kv: env.NEXUS_AGENT, recover: recoverEthAddress });
      if (refusal) return json(refusal.body, request, refusal.status);
    }

    // ── GET /smart/board — graded top traders + their live positions ────────────
    // Multi-source: ORDERLY primary (public dashboard indexer — native venue, all
    // positions copyable) + HYPERLIQUID secondary (wider discovery). Unified shape
    // with a `source` tag. KV-cached 10min so browsers get a light payload.
    // Smart Money family → routes-smart.mjs (migration rules in shared.mjs).
    // GET /xray/hltape — the stored, forward-collected Hyperliquid fill tape (routes-hltape.mjs).
    {
      const tapeRes = await handleHlTape(parts, request, env);
      if (tapeRes) return tapeRes;
    }
    // GET /share/xray/:address + /og/xray/:address(.png) — X-Ray share links (routes-xrayshare.mjs).
    // /alerts/price/:wallet — price alerts you set (routes-pricealerts.mjs), Lab-signed, private.
    {
      const paRes = await handlePriceAlerts(parts, request, env);
      if (paRes) return paRes;
    }
    // /push/* — phone alerts (routes-push.mjs).
    {
      const pushRes = await handlePush(parts, request, env);
      if (pushRes) return pushRes;
    }
    // Sealed reads: a fire signed by the read's own wallet becomes a public call (routes-sealed.mjs).
    {
      const sealedRes = await handleSealed(parts, request, env);
      if (sealedRes) return sealedRes;
    }
    {
      // POST /funnel/event + GET /admin/funnel — first visit to first trade, counted (routes-funnel.mjs).
      const funnelRes = await handleFunnel(parts, request, env, { ctx });
      if (funnelRes) return funnelRes;
    }
    {
      const revenueRes = await handleRevenue(parts, request, env, { nexusPrice: getNexusPriceUsd });
      if (revenueRes) return revenueRes;
      const claimRes = await handlePaperClaim(parts, request, env, { scorecardKey: axisbtCacheKey(20) });
      if (claimRes) return claimRes;
      const judgeSignRes = await handleJudgeSign(parts, request, env);
      if (judgeSignRes) return judgeSignRes;
      const planSignRes = await handlePlanSign(parts, request, env, { scorecardKey: axisbtCacheKey(20) });
      if (planSignRes) return planSignRes;
      const haltRes = await handleHalt(parts, request, env);
      if (haltRes) return haltRes;
      const shareRes = await handleXrayShare(parts, request, env, { renderPng: renderMonoPng });
      if (shareRes) return shareRes;
    }
    {
      const smartRes = await handleSmart(parts, request, env, ctx);
      if (smartRes) return smartRes;
    }
    {
      // Telegram link + bot webhook (routes-telegram.mjs): links need a one-time code from the app.
      const tgRes = await handleTelegram(parts, request, env);
      if (tgRes) return tgRes;
    }
    {
      // POST /proxy/bankr-remove-key: remove a leaked trading key at Orderly (routes-removekey.mjs).
      const rmRes = await handleRemoveKey(parts, request, env);
      if (rmRes) return rmRes;
    }
    {
      // POST /v2/session/end-all: end every older trading session (auth v2, routes-session.mjs).
      const sessRes = await handleSession(parts, request, env);
      if (sessRes) return sessRes;
    }
    {
      // /v2/key/*: random trading keys (auth v2 step 2, routes-key.mjs). Off unless AUTH_V2_KEYS="true".
      const keyRes = await handleKey(parts, request, env);
      if (keyRes) return keyRes;
    }

    // ── /og/trader/:wallet(.png)? → the graded record card ─────────────────────
    // The legacy trader card printed a self-scored "REP" (hit rate + planned R:R bonus). Old shared links
    // still point here, so it now answers with the graded caller record card (/og/identity).
    if (parts[0] === "og" && parts[1] === "trader" && parts[2]) {
      if (request.method !== "GET") return new Response("method not allowed", { status: 405 });
      const isPng = parts[2].endsWith(".png");
      const wallet = normalizeAddress(isPng ? parts[2].slice(0, -4) : parts[2]);
      return Response.redirect(`https://og.nexustradinglabs.com/og/identity/${wallet}${isPng ? ".png" : ""}`, 301);
    }

    // ── /og/board(.png)? → shareable card of THE BOARD's live confluence read ─────
    // The distribution flywheel (borst's ask). Assembles the SAME inputs as the live Board
    // WITHOUT a Worker self-fetch: computeSignalRows(env) for the play + KV for the lenses
    // (smart / catalyst / forecast). PNG for X, SVG for other crawlers. Fail-soft:
    // any missing lens just reads dim. Cached 5 min.
    if (parts[0] === "og" && (parts[1] === "board" || parts[1] === "board.png")) {
      if (request.method !== "GET") return new Response("method not allowed", { status: 405 });
      const isPng = parts[1].endsWith(".png");
      const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
      const domLean = (t) => (t.L > t.S ? "LONG" : t.S > t.L ? "SHORT" : null);
      let signals = [], smart = {}, catalyst = {}, forecast = {};
      try { signals = await computeSignalRows(env); } catch (e) { console.error("[og board] signals", String(e)); }
      try {
        const c = await AGENT_KV.get("sm:consensus"); const m = c ? JSON.parse(c) : {};
        for (const [k, v] of Object.entries(m)) if (v && (v.side === "LONG" || v.side === "SHORT")) smart[k.toUpperCase()] = v.side;
      } catch { /* smart lens dim */ }
      try {
        const c = await env.LAB_STORE.get("intel:catalystboard:v1"); const b = c ? JSON.parse(c) : null;
        if (b && Array.isArray(b.catalysts)) {
          const t = {};
          for (const cat of b.catalysts) for (const im of (cat.impacts || [])) { const co = String(im.coin || "").toUpperCase(); if (!co) continue; t[co] = t[co] || { L: 0, S: 0 }; if (im.direction === "LONG") t[co].L++; else if (im.direction === "SHORT") t[co].S++; }
          for (const [co, x] of Object.entries(t)) { const d = domLean(x); if (d) catalyst[co] = d; }
        }
      } catch { /* catalyst lens dim */ }
      try {
        const c = await env.LAB_STORE.get(FORECASTS_CACHE_KEY); const b = c ? JSON.parse(c) : null;
        if (b && Array.isArray(b.markets)) {
          const t = {};
          for (const m of b.markets) { if (m.markPrice == null || !m.forecastLean) continue; const co = String(m.coin || "").toUpperCase(); if (!co) continue; t[co] = t[co] || { L: 0, S: 0 }; if (m.forecastLean === "UP") t[co].L++; else if (m.forecastLean === "DOWN") t[co].S++; }
          for (const [co, x] of Object.entries(t)) { const d = domLean(x); if (d) forecast[co] = d; }
        }
      } catch { /* forecast lens dim */ }
      const rows = boardCardRows({ signals, consensus: {}, smart, catalyst, forecast }, 6);
      const asOf = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
      if (isPng) {
        try {
          await ensureResvg();
          const font = await getMonoFont(ctx);
          const svg = buildBoardOgSvg(rows, asOf, { fontFamily: "'JetBrains Mono'" });
          const png = new Resvg(svg, { font: { loadSystemFonts: false, fontBuffers: [font], defaultFontFamily: "JetBrains Mono" } }).render().asPng();
          return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=300, stale-while-revalidate=60", "Access-Control-Allow-Origin": "*" } });
        } catch (e) { console.error("[og board png]", String(e)); }
      }
      return new Response(buildBoardOgSvg(rows, asOf), { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=300, stale-while-revalidate=60", "Access-Control-Allow-Origin": "*" } });
    }

    // ── /og/read/:coin(.png)? → shareable card of ONE coin's frozen funding verdict ─
    // Computed the SAME way the ticket is (mispriced board row + the p25–p75 pierce test on
    // oi:hist funding) so the card can't drift from what the user sees. READ ONLY — no E[R]/
    // stops/edge (Grok). Cached 5 min, fail-soft.
    if (parts[0] === "og" && parts[1] === "read" && parts[2]) {
      if (request.method !== "GET") return new Response("method not allowed", { status: 405 });
      const isPng = parts[2].endsWith(".png");
      const coin = String(isPng ? parts[2].slice(0, -4) : parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
      const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
      // 1) the coin's board row — cache first, else one futures fetch → mispricedBoard.
      let row = null;
      try {
        let markets = null;
        const cached = await env.LAB_STORE.get("intel:mispriced:v1");
        if (cached) { const c = JSON.parse(cached); if (Array.isArray(c?.markets)) markets = c.markets; }
        if (!markets) markets = mispricedBoard(await fetchAllFutures()).markets; // proxy-first, [] on failure → NONE card
        row = (markets || []).find((m) => String(m.coin).toUpperCase() === coin) || null;
      } catch { /* row stays null → NONE card */ }
      // 2) the pierce test on recorded funding (oi:hist) → the frozen verdict.
      let stretched = null;
      try {
        const raw = await AGENT_KV.get(`oi:hist:PERP_${coin}_USDC`);
        const hist = raw ? JSON.parse(raw) : [];
        stretched = fundingStretched((hist || []).map((h) => Number(h.funding)));
      } catch { /* stretched null → WATCH */ }
      const direction = row?.direction === "LONG" || row?.direction === "SHORT" ? row.direction : "NONE";
      const verdict = readVerdict(direction, stretched, Number(row?.fundingAnnualPct) || 0);
      const mp = Number(row?.markPrice) || 0;
      const payload = {
        coin,
        markPrice: mp >= 1000 ? mp.toLocaleString("en-US", { maximumFractionDigits: 0 }) : mp >= 1 ? mp.toFixed(2) : mp ? mp.toPrecision(4) : "—",
        verdict, direction,
        fundingAnnualPct: Number(row?.fundingAnnualPct) || 0,
        stretched,
        smartMoney: row?.smartMoney || null,
        // HIST — the canonical reversion record the mispriced board already stamps (edgeQuality's
        // own source): how often fading this market actually reverted, on how many samples. Only
        // FLAGGED rows carry it, so it's absent — and simply not drawn — on the rest.
        hist: Number.isFinite(row?.reversion?.revertedPct) && Number(row?.reversion?.samples) > 0
          ? { pct: Math.round(Number(row.reversion.revertedPct)), n: Number(row.reversion.samples) }
          : null,
      };
      if (isPng) {
        try {
          await ensureResvg();
          const font = await getMonoFont(ctx);
          const png = new Resvg(buildReadOgSvg(payload, { fontFamily: "'JetBrains Mono'" }), { font: { loadSystemFonts: false, fontBuffers: [font], defaultFontFamily: "JetBrains Mono" } }).render().asPng();
          return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=300, stale-while-revalidate=60", "Access-Control-Allow-Origin": "*" } });
        } catch (e) { console.error("[og read png]", String(e)); }
      }
      return new Response(buildReadOgSvg(payload), { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=300, stale-while-revalidate=60", "Access-Control-Allow-Origin": "*" } });
    }

    // ── GET /share/read/:coin — crawler-friendly OG proxy for a funding-ticket card ─
    if (parts[0] === "share" && parts[1] === "read" && parts[2]) {
      const coin = String(parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
      // Land on the GUEST Lab with this row in view — a share that drops you on a generic tab is
      // just a screenshot. ?guest=1 clears the funnel, &coin= scrolls/highlights the row, and the
      // row's → still drafts the frozen thesis.
      const appUrl = `https://trade.nexustradinglabs.com/lab?guest=1&coin=${encodeURIComponent(coin)}`;
      const img = `https://og.nexustradinglabs.com/og/read/${encodeURIComponent(coin)}.png`;
      const shareUrl = `https://og.nexustradinglabs.com/share/read/${encodeURIComponent(coin)}`;
      const title = `${coin} funding read: the crowd's positioning`;
      const desc = `Is ${coin} funding stretched enough to fade, or just elevated? The verdict and the lenses, live on Nexus. A positioning read, not graded yet. Not advice.`;
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${img}">
<meta property="og:url" content="${shareUrl}">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${img}">
<meta http-equiv="refresh" content="0; url=${appUrl}">
<script>location.replace(${JSON.stringify(appUrl)})</script>
</head><body style="background:#0a0a0b;color:#a1a1aa;font-family:monospace;padding:40px">
Loading the ${esc(coin)} read… <a style="color:#ededf0" href="${appUrl}">open the Lab →</a>
</body></html>`;
      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=120", "Access-Control-Allow-Origin": "*" } });
    }

    // ── Ph17: /wallets/onchain → on-chain trader discovery ─
    if (parts[0] === "wallets" && parts[1] === "onchain") {
      if (request.method !== "GET") return json({ error: "method not allowed" }, request, 405);
      const result = await getOnChainWallets(env);
      // Whether the configured endpoint (ARBITRUM_RPC_URL / ARB_LOGS_RPC) reached this worker: a yes/no, never the value.
      return json({ ...result, ownRpc: ownRpcNote(env) ? "not in use" : "in use" }, request);
    }

    // Account setup, the retired /account-snapshot (410) and seed-scrub progress (routes-account.mjs).
    {
      // AUTH_V1_REGISTER_OFF="true": /derive-key and /proxy/register-key are retired (v1Registration.mjs).
      const v1Off = v1RegistrationRefusal(parts, request.method, env);
      if (v1Off) return json(v1Off.body, request, v1Off.status);
      const accountRes = await handleAccount(parts, request, env);
      if (accountRes) return accountRes;
    }

    // ── /intel/market/:coin → every lens on one coin in one request, read through this worker's own boards
    //    in-process (routes-market.mjs, rules app/lib/marketRead.mjs). Read-only, 60 s cache.
    {
      const marketRes = await handleMarket(parts, request, env, {
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: request.headers }), env, ctx),
      });
      if (marketRes) return marketRes;
    }
    {
      const marketsRes = await handleMarkets(parts, request, env, {
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: request.headers }), env, ctx),
      });
      if (marketsRes) return marketsRes;
    }
    // ── /lab/snapshot → the Lab's slow boards in one request, each part with its own etag (304 when nothing changed);
    //    a part that didn't read is said unread (routes-labsnapshot.mjs, rules app/lib/labSnapshot.mjs). Live Spine S3.
    {
      const snapRes = await handleLabSnapshot(parts, request, env, {
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: { Origin: request.headers.get("Origin") || "" } }), env, ctx),
        waitUntil: (p) => ctx.waitUntil(p),
      });
      if (snapRes) return snapRes;
    }
    // ── /lab/boot → the Lab's first paint in ~2 KB: regime line, status line, Active coin groups (routes-labboot.mjs,
    //    rules app/lib/labBoot.mjs). Read by the /lab page Function before the app boots; a part that didn't read is null.
    {
      const bootRes = await handleLabBoot(parts, request, env, {
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: { Origin: request.headers.get("Origin") || "" } }), env, ctx),
        waitUntil: (p) => ctx.waitUntil(p),
      });
      if (bootRes) return bootRes;
    }
    // ── GET /x/post/:id → one public post on X for "Import from X" (routes-xpost.mjs, app/lib/xCallImport.mjs). Read-only.
    {
      const xRes = await handleXPost(parts, request, env, { waitUntil: (p) => ctx.waitUntil(p) });
      if (xRes) return xRes;
    }
    // ── GET /x/handle/:handle (an X handle's imported record) · GET /x/leaderboard (verified authors) · POST /x/claim (verify a handle) → routes-xhandle.mjs.
    {
      const xhRes = await handleXHandle(parts, request, env, { waitUntil: (p) => ctx.waitUntil(p) });
      if (xhRes) return xhRes;
    }
    // ── GET /og/xhandle/:handle(.png) → an X handle's record as the link card /feed/x/:handle points at (routes-xhandlecard.mjs).
    {
      const xcRes = await handleXHandleCard(parts, request, env, { renderPng: renderMonoPng, waitUntil: (p) => ctx.waitUntil(p) });
      if (xcRes) return xcRes;
    }
    // ── GET /og/xboard(.png) → the Verified X board's top 5 as the link card /feed?board=x points at (routes-xboardcard.mjs).
    {
      const xbRes = await handleXBoardCard(parts, request, env, { renderPng: renderMonoPng, waitUntil: (p) => ctx.waitUntil(p) });
      if (xbRes) return xbRes;
    }
    // ── /intel/bell → the Signals bell, each row with its grade (routes-bell.mjs, app/lib/signals.mjs). 60 s cache.
    {
      const bellRes = await handleBell(parts, request, env, {
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: request.headers }), env, ctx),
        waitUntil: (p) => ctx.waitUntil(p),
      });
      if (bellRes) return bellRes;
    }
    // ── /intel/funding-venues[/:coin] → funding on Orderly, Hyperliquid and OKX side by side (routes-venues.mjs). 5 min cache.
    {
      const venuesRes = await handleVenues(parts, request, env, {
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: request.headers }), env, ctx),
      });
      if (venuesRes) return venuesRes;
      // ── GET /intel/calendar — macro releases + dated world-event markets (routes-events.mjs) ──
      const eventsRes = await handleEvents(parts, request, env, {
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: request.headers }), env, ctx),
      });
      if (eventsRes) return eventsRes;
      // ── GET /intel/regime[?month=] — the market regime now + its forward-only stamp ledger (regime.mjs) ──
      const regimeRes = await handleRegime(parts, request, env);
      if (regimeRes) return regimeRes;
      // ── GET /intel/surge/shadow — volume surges, SHADOW log (surgeWatch.mjs; read-only, nothing shown on the Wire) ──
      const surgeRes = await handleSurgeShadow(parts, request, env);
      if (surgeRes) return surgeRes;
      // ── GET /intel/news[?coin=] — the news wire, read by us, coin-tagged (routes-news.mjs) ──
      const newsRes = await handleNews(parts, request, env);
      if (newsRes) return newsRes;
      // ── GET /intel/wire — one stream of what changed, across every board (routes-wire.mjs, app/lib/wire.mjs) ──
      const wireRes = await handleWire(parts, request, env, {
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: request.headers }), env, ctx),
        waitUntil: (p) => ctx.waitUntil(p),
      });
      if (wireRes) return wireRes;
      // ── GET /intel/table — one row per coin, every input its own column (routes-table.mjs, app/lib/marketTable.mjs) ──
      const tableRes = await handleTable(parts, request, env, {
        futures: () => fetchAllFutures(),
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: request.headers }), env, ctx),
        waitUntil: (p) => ctx.waitUntil(p),
      });
      if (tableRes) return tableRes;
      // ── GET /intel/flow — the Flow Map: 4h price vs 4h open interest per market, from oi:hist (routes-flow.mjs) ──
      const flowRes = await handleFlow(parts, request, env, {
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: request.headers }), env, ctx),
        waitUntil: (p) => ctx.waitUntil(p),
      });
      if (flowRes) return flowRes;
    }
    {
      const fadeRes = await handleFadeGrade(parts, request, {
        dispatch: (path) => worker.fetch(new Request(new URL(path, request.url), { headers: request.headers }), env, ctx),
      });
      if (fadeRes) return fadeRes;
    }
    // ── /proof/weekly[/:week] → the frozen weekly scorecards and their sha256 (weeklyScorecard.mjs) ─────────────
    {
      const weeklyRes = await handleWeekly(parts, request, env);
      if (weeklyRes) return weeklyRes;
    }
    // ── /calls/pulse → open calls + graded this week, for the Trade/Spot chip and the landing (routes-pulse.mjs) ─
    {
      const pulseRes = await handlePulse(parts, request, env, { scorecardKey: axisbtCacheKey(20) });
      if (pulseRes) return pulseRes;
    }
    // ── /engines/rule-check/:wallet → an engine's posted calls vs its own registered rules (routes-rulecheck.mjs) ─
    {
      const ruleRes = await handleRuleCheck(parts, request, env);
      if (ruleRes) return ruleRes;
    }
    // ── /signals/paper-run/:axis → a cleared read's paper run, trade by trade, in R (routes-paperrun.mjs) ─
    {
      const runRes = await handlePaperRun(parts, request, env);
      if (runRes) return runRes;
    }
    // ── /signals/story → what the paper bots say about the market: story line, families, agreement (routes-story.mjs) ─
    {
      const storyRes = await handleStory(parts, request, env, { waitUntil: (p) => ctx.waitUntil(p) });
      if (storyRes) return storyRes;
    }
    // ── /signals/paper-judge/:axis → the 30-trade paper judgment, rules locked before trade 30 (paperJudge.mjs) ─
    {
      const judgeRes = await handlePaperJudge(parts, request, env);
      if (judgeRes) return judgeRes;
      const judgeWideRes = await handlePaperJudgeWide(parts, request, env);
      if (judgeWideRes) return judgeWideRes;
      // /signals/wide-stop/:read → its Part 1 row + its wide-stop run, in one read (routes-widestop.mjs)
      const wideRes = await handleWideStop(parts, request, env, { scorecardKey: axisbtCacheKey(20) });
      if (wideRes) return wideRes;
    }
    // ── /signals/paper-verdicts → every recorded 30-trade verdict, any stage (paperJudge.mjs, FAIL-day drill) ─
    {
      const verdictsRes = await handlePaperVerdicts(parts, request, env);
      if (verdictsRes) return verdictsRes;
    }
    // ── /autopsy/:read + /shadow/candidates → a judged run's autopsy and the shadow candidates (autopsyJob.mjs) ─
    {
      const autopsyRes = await handleAutopsy(parts, request, env);
      if (autopsyRes) return autopsyRes;
    }
    // ── /share/record + /og/record(.png) → the week's record as a share card (routes-recordshare.mjs) ─
    {
      const recordRes = await handleRecordShare(parts, request, env, { renderPng: renderMonoPng, scorecardKey: axisbtCacheKey(20) });
      if (recordRes) return recordRes;
    }
    // ── /share/verdict/:read + /og/verdict/:read(.png) → a recorded 30-trade paper verdict as a card (routes-verdictshare.mjs) ─
    {
      const verdictRes = await handleVerdictShare(parts, request, env, { renderPng: renderMonoPng });
      if (verdictRes) return verdictRes;
    }
    // ── /share/alert + /og/alert(.png) → a fired price alert, re-checked on Orderly's bars (routes-alertshare.mjs) ─
    {
      const alertRes = await handleAlertShare(parts, request, env, { renderPng: renderMonoPng });
      if (alertRes) return alertRes;
    }

    // ── /thesis/:wallet/:id/meta → the call page's head tags (routes-callmeta.mjs) ─
    {
      const callMetaRes = await handleCallMeta(parts, request, env);
      if (callMetaRes) return callMetaRes;
    }

    // ── Ph22: /og/thesis/:wallet/:id(.png)? → thesis OG image ─
    {
      const ogThesisRes = await handleOgThesis(parts, request, env, {
        // Chart is fetched ONLY for the PNG path — the SVG path would need the same
        // inlining anyway (resvg can't pull remote refs), and X/Twitter unfurls the PNG.
        // Only the FIRST chart goes on the share card — an unfurl needs one legible
        // image, not four thumbnails. Also keeps the fetch/size budget bounded.
        renderPng: async (payload, thesis) => {
          const firstChart = (thesis.chartUrls && thesis.chartUrls[0]) || thesis.chartUrl;
          const chartDataUri = await fetchChartDataUri(firstChart);
          return renderHeroPng(buildThesisOgSvg({ ...payload, chartDataUri, fontFamily: "'JetBrains Mono'" }));
        },
      });
      if (ogThesisRes) return ogThesisRes;
    }

    // ── /og/arena/:wallet(.png)? — an Arena agent's PAPER record card ───────────
    // Only for an agent with a graded paper close (404 otherwise). Paper only: this
    // path never reads Supabase, so the card can't be slowed by the live ledger.
    if (parts[0] === "og" && parts[1] === "arena" && parts[2]) {
      if (request.method !== "GET") return new Response("method not allowed", { status: 405 });
      const isPng = parts[2].endsWith(".png");
      const wallet = normalizeAddress(isPng ? parts[2].slice(0, -4) : parts[2]);
      let card;
      try { card = await loadArenaCard(env, wallet); } catch {
        return new Response("arena record unread, try again", { status: 503, headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" } });
      }
      if (!card) return new Response("no graded arena record", { status: 404, headers: { "Access-Control-Allow-Origin": "*" } });
      const svg = buildArenaAgentSvg(card);
      if (isPng) {
        try {
          const png = await renderHeroPng(svg);
          return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=300, stale-while-revalidate=60", "Access-Control-Allow-Origin": "*" } });
        } catch (e) {
          console.error("[og arena PNG] failed, falling back to SVG:", String(e));
        }
      }
      return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" } });
    }

    // ── /og/identity/:wallet(.png)? — the graded caller record card ─────────────
    // GRADED data only (loadIdentity = the /theses/process record), words from identityCardModel.
    // SVG for most crawlers; .png for X (raster).
    if (parts[0] === "og" && parts[1] === "identity" && parts[2]) {
      if (request.method !== "GET") return new Response("method not allowed", { status: 405 });
      const isPng = parts[2].endsWith(".png");
      const wallet = normalizeAddress(isPng ? parts[2].slice(0, -4) : parts[2]);
      const { profile, record } = await loadIdentity(env, wallet);

      if (isPng) {
        try {
          await ensureResvg();
          const font = await getMonoFont(ctx);
          const svg = buildIdentitySvg({ profile, record, fontFamily: "'JetBrains Mono'" });
          const resvg = new Resvg(svg, { font: { loadSystemFonts: false, fontBuffers: [font], defaultFontFamily: "JetBrains Mono" } });
          const png = resvg.render().asPng();
          return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=300, stale-while-revalidate=60", "Access-Control-Allow-Origin": "*" } });
        } catch (e) {
          console.error("[og identity PNG] failed, falling back to SVG:", String(e));
        }
      }
      const svg = buildIdentitySvg({ profile, record });
      return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*" } });
    }

    // ── GET /share/identity/:wallet — crawler-friendly OG proxy ─────────────────
    // Mirrors /share/thesis: real OG meta a JS-less crawler can read (unfurling the
    // identity card), then bounces humans to the trader page. Share links point here.
    if (parts[0] === "share" && parts[1] === "identity" && parts[2]) {
      const wallet = normalizeAddress(parts[2]);
      const appUrl = `https://trade.nexustradinglabs.com/feed/trader/${wallet}`;
      const { profile, record, displayName } = await loadIdentity(env, wallet);
      // Versioned by the record, so a re-share after new grades gets a fresh image (X caches by URL).
      const img = `https://og.nexustradinglabs.com/og/identity/${wallet}.png?v=${identityCardVersion(record, profile.meritRank)}`;
      const shareUrl = `https://og.nexustradinglabs.com/share/identity/${wallet}`;
      const name = esc(displayName || `${wallet.slice(0, 6)}…${wallet.slice(-4)}`);
      const title = `${name} on Nexus · graded caller record`;
      const desc = identityShareText(record, profile.meritRank);
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta property="og:title" content="${title}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${img}">
<meta property="og:url" content="${shareUrl}">
<meta property="og:type" content="profile">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${img}">
<meta http-equiv="refresh" content="0; url=${appUrl}">
<script>location.replace(${JSON.stringify(appUrl)})</script>
</head><body style="background:#0a0a0b;color:#a1a1aa;font-family:monospace;padding:40px">
Loading the record… <a style="color:#ededf0" href="${appUrl}">view on Nexus →</a>
</body></html>`;
      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=120", "Access-Control-Allow-Origin": "*" } });
    }

    // ── GET /share/board — crawler-friendly OG proxy for THE BOARD share card ────
    // Share links point HERE (not the SPA, whose OG tags are JS-injected): a JS-less crawler
    // reads real og:image (the live board card) + unfurls it; humans bounce to the Lab.
    if (parts[0] === "share" && parts[1] === "board") {
      // Land on the GUEST Lab: the funnel is already cleared there, so a link shared out of the
      // building opens on the board itself rather than a connect wall.
      const appUrl = "https://trade.nexustradinglabs.com/lab?guest=1";
      const img = "https://og.nexustradinglabs.com/og/board.png";
      const shareUrl = "https://og.nexustradinglabs.com/share/board";
      const title = "The Board: every market, one read";
      const desc = "FADE only when funding is stretched vs its own range, and how many independent reads confirm it. A mechanical rule, not graded yet. Not advice.";
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta property="og:title" content="${title}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${img}">
<meta property="og:url" content="${shareUrl}">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${img}">
<meta http-equiv="refresh" content="0; url=${appUrl}">
<script>location.replace(${JSON.stringify(appUrl)})</script>
</head><body style="background:#0a0a0b;color:#a1a1aa;font-family:monospace;padding:40px">
Loading the board… <a style="color:#ededf0" href="${appUrl}">open the Lab →</a>
</body></html>`;
      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=120", "Access-Control-Allow-Origin": "*" } });
    }


    // ── Ph22: /thesis/:wallet/:id → single thesis data ─────
    if (parts[0] === "thesis" && parts[1] && parts[2]) {
      if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method not allowed" }, request, 405);
      const wallet = normalizeAddress(parts[1]);
      const thesisId = parts[2];
      const [raw, profileRaw] = await Promise.all([
        env.LAB_STORE.get(`lab:${wallet}`),
        env.LAB_STORE.get(`profile:${wallet}`),
      ]);
      if (!raw) return json({ error: "not found" }, request, 404);
      const data = JSON.parse(raw);
      const thesis = (data.theses || []).find((t) => t && t.id === thesisId && isPublicCall(t));
      if (!thesis) return json({ error: "not found" }, request, 404);
      // HEAD = "is this call public?" (the site's permalink Function asks, to 404 missing calls).
      // Answer before the live grade: no candle read for an existence check.
      if (request.method === "HEAD") return new Response(null, { status: 200, headers: { "Cache-Control": "public, max-age=60" } });
      const profile = profileRaw ? JSON.parse(profileRaw) : {};
      // Grade LIVE on read (one symbol) unless the current grader already stamped it — the
      // permalink + its OG card should never lag the market by up to an hour, and a stamp from an
      // older grader (or one a client wrote) is never shown as the grade.
      if (!isCurrentStamp(thesis)) {
        try {
          const cd = await fetchGradeHistory(thesis.symbol, thesis.createdAt, env);
          const g = gradeCall(thesis, cd);
          if (g.outcome === "WIN" || g.outcome === "LOSS") {
            thesis.gradedOutcome = g.outcome; thesis.gradedR = g.r; thesis.gradedAt = thesis.gradedAt || Date.now();
          } else {
            delete thesis.gradedOutcome; delete thesis.gradedR; delete thesis.gradedAt;
          }
          thesis.status = gradedStatusOf(thesis.gradedOutcome);
          // Has the entry traded? Read live too, so the page never shows P&L on an unfilled order.
          if (cd) applyFillStamp(thesis, g, cd);
        } catch { /* fall through with the stored value */ }
      }
      return json({ thesis: { ...thesis, wallet, pfp: profile.pfp || null, displayName: profile.displayName || null } }, request);
    }

    // ── GET /share/thesis/:w/:id — crawler-friendly OG proxy ────────────────────
    // The app is a SPA: its per-thesis OG tags are injected by JS AFTER load, but
    // X/Telegram crawlers DON'T run JS — they read static index.html and got
    // the generic site card. This route returns real per-thesis OG meta a crawler can
    // read, and redirects humans to the actual app page. Share links point here.
    if (parts[0] === "share" && parts[1] === "thesis" && parts[2] && parts[3]) {
      const wallet = normalizeAddress(parts[2]);
      const thesisId = parts[3];
      const appUrl = `https://trade.nexustradinglabs.com/feed/thesis/${wallet}/${thesisId}`;
      const [raw, profileRaw] = await Promise.all([
        env.LAB_STORE.get(`lab:${wallet}`),
        env.LAB_STORE.get(`profile:${wallet}`),
      ]);
      const data = raw ? JSON.parse(raw) : null;
      const thesis = data && (data.theses || []).find((t) => t && t.id === thesisId && isPublicCall(t));
      // Unknown/private → just bounce to the app; nothing to preview.
      if (!thesis) return Response.redirect(appUrl, 302);
      const profile = profileRaw ? JSON.parse(profileRaw) : {};
      const ticker = thesis.symbol.replace("PERP_", "").replace("_USDC", "");
      const name = esc(profile.displayName || `${wallet.slice(0, 6)}…${wallet.slice(-4)}`);
      // Resolved calls lead the unfurl copy with the TRUSTLESS RESULT (+R), matching the
      // card image; unresolved keep the plan (entry/stop/target).
      const resolved = thesis.gradedOutcome === "WIN" || thesis.gradedOutcome === "LOSS";
      const rTxt = resolved && typeof thesis.gradedR === "number" ? `${thesis.gradedR >= 0 ? "+" : ""}${thesis.gradedR.toFixed(2)}R` : "";
      const title = resolved
        ? `${esc(ticker)} ${esc(thesis.direction)} · ✓ GRADED ${thesis.gradedOutcome}${rTxt ? " " + rTxt : ""} · by ${name}`
        : `${esc(ticker)} ${esc(thesis.direction)} by ${name} · ACTIVE`;
      const desc = resolved
        ? `Graded ${thesis.gradedOutcome}${rTxt ? " " + rTxt : ""} — first-touch vs public price, on-chain. The tape marked this, not the trader.`
        : `Entry $${(+thesis.entryPrice).toFixed(2)} · SL $${(+thesis.stopLoss).toFixed(2)} · TP $${(+thesis.takeProfit1).toFixed(2)} · R:R 1:${(callR(thesis) ?? 0).toFixed(2)} — graded from public price, on-chain.`;
      const img = `https://og.nexustradinglabs.com/og/thesis/${wallet}/${thesisId}.png?v=${thesisCardVersion(thesis, resolved ? { outcome: thesis.gradedOutcome, r: thesis.gradedR } : null)}`;
      const shareUrl = `https://og.nexustradinglabs.com/share/thesis/${wallet}/${thesisId}`;
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta property="og:title" content="${title}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${img}">
<meta property="og:url" content="${shareUrl}">
<meta property="og:type" content="article">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${img}">
<meta http-equiv="refresh" content="0; url=${appUrl}">
<script>location.replace(${JSON.stringify(appUrl)})</script>
</head><body style="background:#0a0a0b;color:#a1a1aa;font-family:monospace;padding:40px">
Redirecting to the call… <a style="color:#ededf0" href="${appUrl}">view on Nexus →</a>
</body></html>`;
      return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=120", "Access-Control-Allow-Origin": "*" } });
    }

    // ── GET /theses/grade-now — ops trigger for the objective grader (owner token,
    // opsTriggers.mjs: a full pass over every Lab record is ours to start). Returns how many calls resolved this run. ──────────────────────
    if (parts[0] === "theses" && parts[1] === "grade-now" && request.method === "GET") {
      try { const n = await gradePublicTheses(env); return json({ graded: n }, request); }
      catch (e) { return json({ error: logError("grade-now", e) }, request, 500); }
    }

    // ── /notifications/:wallet + /follows/:wallet → routes-social.mjs (owner-signed writes) ─
    {
      const socialRes = await handleSocial(parts, request, env);
      if (socialRes) return socialRes;
    }

    // ── /verify/:wallet/:id → re-grade one public call with the real grader (routes-verify.mjs) ─
    {
      const archiveRes = await handleMinuteArchive(parts, request, env);
      if (archiveRes) return archiveRes;
      const paperTapeRes = await handlePaperTape(parts, request, env);
      if (paperTapeRes) return paperTapeRes;
      const preflightRes = await handlePreflight(parts, request, env);
      if (preflightRes) return preflightRes;
      const slipRes = await handleSlippage(parts, request, env);
      if (slipRes) return slipRes;
      const verifyRes = await handleVerify(parts, request, env);
      if (verifyRes) return verifyRes;
    }

    // ── Nexus PRO — subscription payment rail (USDC on Arbitrum) ──
    // A sub payment = an ERC-20 transfer to the treasury receiver. We verify ONE
    // tx receipt (no indexer): success + correct token + to===receiver + amount≥price
    // + txHash not already redeemed → grant PRO to the tx's `from` (spoof-proof).
    {
      const SUB_RECEIVER = "0x06cd9c281e6ab09906b46a10e059f2770efde49a";
      const USDC_ARBITRUM = "0xaf88d065e77c8cc2239327c5edb3a432268e5831";
      const NEXUS_BASE = "0x3d958634ab725b627919ef8f2ed59227309fdba3";
      const NEXUS_DISCOUNT_USD = 15;  // $20 - 25% = $15 when paying in $NEXUS
      const NEXUS_TOLERANCE = 0.12;   // accept ≥88% of target (low-liq token slippage)
      const SUB_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

      // GET /sub/stats → aggregate PRO conversion (COUNTS ONLY — no addresses, no $ amounts) so
      // the founder can actually SEE whether PRO is converting instead of flying blind. Cached 60s
      // (reads every sub key to check expiry). Low-sensitivity by design; doubles as social proof.
      if (parts[0] === "sub" && parts[1] === "stats" && request.method === "GET") {
        const CK = "cache:sub:stats";
        try { const c = await env.LAB_STORE.get(CK); if (c) return json(JSON.parse(c), request); } catch { /* recompute */ }
        try {
          const now = Date.now();
          let activePro = 0, totalSubs = 0, payments = 0;
          const byToken = { USDC: 0, NEXUS: 0 };
          let cursor;
          do {
            const page = await env.LAB_STORE.list({ prefix: "sub:", cursor });
            for (const k of page.keys) {
              if (k.name.startsWith("sub:redeemed:")) { payments++; continue; }
              if (!/^sub:0x[0-9a-fA-F]{40}$/.test(k.name)) continue; // only real subscriber keys
              totalSubs++;
              try {
                const s = JSON.parse((await env.LAB_STORE.get(k.name)) || "null");
                if (s?.expiresAt && s.expiresAt > now) {
                  activePro++;
                  if (String(s.token || "").toUpperCase().includes("NEXUS")) byToken.NEXUS++; else byToken.USDC++;
                }
              } catch { /* skip a bad record */ }
            }
            cursor = page.list_complete ? null : page.cursor;
          } while (cursor);
          const payload = { activePro, totalSubs, payments, byToken, at: now };
          try { await env.LAB_STORE.put(CK, JSON.stringify(payload), { expirationTtl: 60 }); } catch { /* best-effort */ }
          return json(payload, request);
        } catch { return json({ activePro: 0, totalSubs: 0, payments: 0, byToken: { USDC: 0, NEXUS: 0 } }, request); }
      }

      // GET /sub/:address → { expiresAt, active }  (read by useSubscription)
      if (parts[0] === "sub" && parts[1] && parts[1] !== "verify" && request.method === "GET") {
        try {
          const raw = await env.LAB_STORE.get(`sub:${parts[1].toLowerCase()}`);
          const s = raw ? JSON.parse(raw) : null;
          const expiresAt = s?.expiresAt || 0;
          return json({ expiresAt, active: expiresAt > Date.now() }, request);
        } catch { return json({ expiresAt: 0, active: false }, request); }
      }

      // POST /sub/verify { txHash, chain } → verify payment + grant 30 days.
      // arbitrum = USDC ($20, fixed). base = $NEXUS ($15 worth, live-priced).
      if (parts[0] === "sub" && parts[1] === "verify" && request.method === "POST") {
        try {
          const body = await request.json().catch(() => ({}));
          const txHash = String(body?.txHash || "").trim().toLowerCase();
          const chain = String(body?.chain || "arbitrum").toLowerCase();
          if (!/^0x[0-9a-f]{64}$/.test(txHash)) return json({ error: "invalid txHash" }, request, 400);

          // Resolve chain → token + min amount + RPC endpoints.
          let token, minUnits, rpcs;
          if (chain === "arbitrum") {
            token = USDC_ARBITRUM;
            minUnits = 198n * 100000n; // 19.8 USDC (6 dec) — 1% under $20
            rpcs = [getArbRpc(env)];
          } else if (chain === "base") {
            token = NEXUS_BASE;
            const price = await getNexusPriceUsd();
            minUnits = nexusMinUnits(price, NEXUS_DISCOUNT_USD, NEXUS_TOLERANCE);
            if (!minUnits) return json({ error: "could not price $NEXUS right now — please pay with USDC on Arbitrum" }, request, 503);
            rpcs = ["https://base-rpc.publicnode.com", "https://mainnet.base.org", "https://base.llamarpc.com"];
          } else {
            return json({ error: "unsupported chain" }, request, 400);
          }

          // Replay guard — a tx buys ONE product, once (a PRO period OR sim credits, not both).
          const redeemed = await redeemedAs(env.LAB_STORE, txHash);
          if (redeemed) return json({ error: alreadyRedeemedMsg(redeemed) }, request, 409);

          // Fetch the receipt (try RPCs in order for reliability).
          let receipt = null;
          for (const rpc of rpcs) {
            try {
              const res = await fetch(rpc, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getTransactionReceipt", params: [txHash] }),
              });
              const j = await res.json();
              if (j && j.result) { receipt = j.result; break; }
            } catch { /* try next rpc */ }
          }
          if (!receipt) return json({ error: "tx not found or still pending — wait for confirmation, then retry" }, request, 404);

          const v = verifyErc20Payment(receipt, { token, receiver: SUB_RECEIVER, minAmount: minUnits });
          if (!v.ok) {
            const hint = chain === "base"
              ? `Send $NEXUS worth ≥ $${NEXUS_DISCOUNT_USD} on Base to ${SUB_RECEIVER}`
              : `Send ≥ 20 USDC on Arbitrum to ${SUB_RECEIVER}`;
            return json({ error: v.reason || "verification failed", hint }, request, 400);
          }

          const r = await redeemOnce(env.LAB_STORE, txHash, "sub:redeemed:", v.from, async () => {
            const now = Date.now();
            const existingRaw = await env.LAB_STORE.get(`sub:${v.from}`);
            const existing = existingRaw ? JSON.parse(existingRaw) : null;
            const base = existing?.expiresAt && existing.expiresAt > now ? existing.expiresAt : now;
            const expiresAt = base + SUB_PERIOD_MS;
            await env.LAB_STORE.put(`sub:${v.from}`, JSON.stringify({ expiresAt, lastTx: txHash, chain, token, amount: v.amount, updatedAt: now }));
            return expiresAt;
          }, lockFor(env, PAY_LOCK));
          if (!r.ok) return json({ error: alreadyRedeemedMsg(r.as) }, request, 409);
          return json({ ok: true, address: v.from, expiresAt: r.value, active: true }, request);
        } catch (e) {
          if (e instanceof LockBusy) return json({ error: "this transaction is being redeemed right now", hint: "Wait a few seconds and check your status; don't resend." }, request, 409);
          if (e instanceof LockError) return json({ error: "couldn't lock this transaction — nothing was granted. Try again in a minute." }, request, 503);
          logError("verify-failed", e); return json({ error: "verify failed" }, request, 500);
        }
      }

      // ── PAY-PER-SIM CREDITS ──────────────────────────────────────────────────
      // Miroshark sims cost the operator ~$1/run — so users buy credits (pay USDC/Arbitrum
      // or $NEXUS/Base to the receiver, same rail + verify as subs) and spend one per run.
      // Self-funding + drives $NEXUS demand. $1 = 1 credit. GET reads the balance.
      // $ price of one credit (=one sim). Default $1 = at-cost ("pressure-test any trade for
      // a buck" — a marketing line, not a profit center). Env-tunable via SIM_CREDIT_USD.
      const SIM_CREDIT_USD = Number(env.SIM_CREDIT_USD) || 1;
      if (parts[0] === "sim" && parts[1] === "credits" && parts[2] && parts[2] !== "verify" && request.method === "GET") {
        try { const raw = await env.LAB_STORE.get(`sim:credits:${parts[2].toLowerCase()}`); return json({ credits: raw ? Number(raw) : 0, priceUsd: SIM_CREDIT_USD }, request); }
        catch { return json({ credits: 0, priceUsd: SIM_CREDIT_USD }, request); }
      }
      if (parts[0] === "sim" && parts[1] === "credits" && parts[2] === "verify" && request.method === "POST") {
        try {
          const body = await request.json().catch(() => ({}));
          const txHash = String(body?.txHash || "").trim().toLowerCase();
          const chain = String(body?.chain || "arbitrum").toLowerCase();
          if (!/^0x[0-9a-f]{64}$/.test(txHash)) return json({ error: "invalid txHash" }, request, 400);
          let token, decimals, usdPerToken, minUnits, rpcs;
          if (chain === "arbitrum") {
            token = USDC_ARBITRUM; decimals = 6; usdPerToken = 1;
            minUnits = BigInt(Math.floor(SIM_CREDIT_USD * 1e6)); // ≥ 1 credit's worth of USDC
            rpcs = [getArbRpc(env)];
          } else if (chain === "base") {
            token = NEXUS_BASE; decimals = 18;
            const price = await getNexusPriceUsd();
            if (!price) return json({ error: "could not price $NEXUS right now — pay with USDC on Arbitrum" }, request, 503);
            usdPerToken = price;
            // Same rule as PRO: accept ≥88% of one credit's worth. This divided by 0.88 (asked for
            // ≥113.6%), so "send ≥ $1 of $NEXUS" as the UI says was rejected with no credit.
            minUnits = nexusMinUnits(price, SIM_CREDIT_USD, NEXUS_TOLERANCE);
            if (!minUnits) return json({ error: "could not price $NEXUS right now — pay with USDC on Arbitrum" }, request, 503);
            rpcs = ["https://base-rpc.publicnode.com", "https://mainnet.base.org", "https://base.llamarpc.com"];
          } else return json({ error: "unsupported chain" }, request, 400);
          const redeemed = await redeemedAs(env.LAB_STORE, txHash);
          if (redeemed) return json({ error: alreadyRedeemedMsg(redeemed) }, request, 409);
          let receipt = null;
          for (const rpc of rpcs) {
            try {
              const res = await fetch(rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getTransactionReceipt", params: [txHash] }) });
              const j = await res.json();
              if (j && j.result) { receipt = j.result; break; }
            } catch { /* try next rpc */ }
          }
          if (!receipt) return json({ error: "tx not found or still pending — wait for confirmation, then retry" }, request, 404);
          const v = verifyErc20Payment(receipt, { token, receiver: SUB_RECEIVER, minAmount: minUnits });
          if (!v.ok) return json({ error: v.reason || "verification failed", hint: chain === "base" ? `Send ≥ $${SIM_CREDIT_USD} of $NEXUS on Base to ${SUB_RECEIVER}` : `Send ≥ ${SIM_CREDIT_USD} USDC on Arbitrum to ${SUB_RECEIVER}` }, request, 400);
          const bought = simCreditsFor(v.amount, { decimals, usdPerToken, usdPerCredit: SIM_CREDIT_USD, slack: chain === "base" ? NEXUS_TOLERANCE : 0 });
          if (bought < 1) return json({ error: `payment below the 1-credit minimum ($${SIM_CREDIT_USD})` }, request, 400);
          const lock = lockFor(env, PAY_LOCK);
          const r = await redeemOnce(env.LAB_STORE, txHash, "sim:redeemed:", v.from,
            () => addSimCredits(env.LAB_STORE, `sim:credits:${v.from}`, bought, lock), lock);
          if (!r.ok) return json({ error: alreadyRedeemedMsg(r.as) }, request, 409);
          return json({ ok: true, address: v.from, added: bought, credits: r.value }, request);
        } catch (e) {
          if (e instanceof LockBusy) return json({ error: "this transaction is being redeemed right now", hint: "Wait a few seconds and check your credits; don't resend." }, request, 409);
          if (e instanceof LockError) return json({ error: "couldn't lock this transaction — nothing was granted. Try again in a minute." }, request, 503);
          logError("verify-failed", e); return json({ error: "verify failed" }, request, 500);
        }
      }
    }

    // ── Hosted NEXUS AI inference (PRO-gated proxy) ──────────────
    // PRO subscribers use NEXUS AI with no API key of their own — we inject ours
    // server-side. Auth = wallet-signed challenge (proves PRO wallet ownership, so
    // nobody freeloads on our LLM bill); per-wallet daily call cap controls spend.
    // The client keeps orchestrating its tool loop — this is a thin authed forwarder.
    if (parts[0] === "ai" && parts[1] === "chat" && request.method === "POST") {
      try {
        // Size first: the proxy spends our key, and output is capped but input is not.
        const raw = await request.text().catch(() => "");
        if (raw.length > HOSTED_BODY_MAX_BYTES) return json({ error: "too_long", hint: "This conversation is too long for hosted AI. Start a new chat (the ⟲ button) and ask again." }, request, 413);
        let body = null;
        try { body = JSON.parse(raw); } catch { body = null; }
        if (!body || typeof body !== "object") return json({ error: "bad request" }, request, 400);

        // Auth (in body to avoid CORS preflight on custom headers).
        const addr = String(body._addr || "").toLowerCase();
        const ts = Number(body._ts || 0);
        const sig = String(body._sig || "");
        if (!/^0x[a-f0-9]{40}$/.test(addr) || !ts || !sig) return json({ error: "auth required" }, request, 401);
        if (Math.abs(Date.now() - ts) > 30 * 60 * 1000) return json({ error: "auth expired — re-sign" }, request, 401);
        if (recoverEthAddress(aiAccessMessage(addr, ts), sig) !== addr) return json({ error: "bad signature" }, request, 401);
        if (!(await walletIsPro(addr, env))) return json({ error: "pro_required", hint: "Hosted NEXUS AI is a Nexus PRO benefit — subscribe or hold ARCHITECT $NEXUS." }, request, 402);

        // Per-MODEL daily spend cap. The PRO user picks a model (Haiku/Sonnet/Opus);
        // each tier has its OWN cap so our spend scales with model cost — stronger
        // model = lower cap, cheaper model = higher cap. resolveHostedModel whitelists
        // the requested id (an unknown/injected model falls back to the default
        // Sonnet tier) and returns its cap; see logic.mjs. The counter is keyed PER
        // MODEL so the tiers don't share a budget. BYOK remains the unlimited valve.
        const { model: hostedModel, cap: CAP } = resolveHostedModel(body.model, env);

        // Pick upstream: direct Anthropic (default) or the Bankr LLM Gateway when
        // AI_GATEWAY=bankr + BANKR_LLM_KEY are set. 503 only if neither is configured.
        const upstreamCfg = resolveAiUpstream(hostedModel, env);
        if (!upstreamCfg) return json({ error: "hosted inference not configured", hint: "set ANTHROPIC_API_KEY (or AI_GATEWAY=bankr + BANKR_LLM_KEY) on nexus-lab-api" }, request, 503);

        const usageKey = `ai:usage:${addr}:${hostedModel}:${new Date().toISOString().slice(0, 10)}`;
        // One slot per QUESTION: the client names each question (`_q`) and its tool rounds ride on
        // the first request's slot, up to the copilot's round limit (takeHostedSlot, logic.mjs).
        const qid = questionId(body._q);
        const qKey = qid ? `ai:q:${addr}:${qid}` : null;
        // Read + count under the counter's lease, so two calls at once can't both take the last slot.
        let slot;
        try {
          const lock = lockFor(env, { ttlMs: 10_000, waitMs: 3_000 });
          slot = await lock(LOCK_KEYS.aiUsage(usageKey), () => takeHostedSlot(env.LAB_STORE, { usageKey, qKey, cap: CAP, dayTtl: 60 * 60 * 48 }));
        } catch (e) {
          if (e instanceof LockBusy) return json({ error: "busy", hint: "Another NEXUS AI call from this wallet is starting. Try again in a moment." }, request, 409);
          if (e instanceof LockError) return json({ error: "couldn't check the daily cap — nothing was sent. Try again in a minute." }, request, 503);
          throw e;
        }
        if (!slot.ok && slot.reason === "question_rounds") return json({ error: "question_rounds", hint: "That question used every tool round it gets. Ask a narrower one." }, request, 429);
        if (!slot.ok) return json({ error: "daily_limit", model: hostedModel, cap: CAP, hint: `Hosted ${hostedModel} allows ${CAP} questions a day (resets 00:00 UTC). Switch to a lighter model in ⚙ for more, or use your own API key.` }, request, 429);

        // Forward the resolved (whitelisted) model with a server-set token ceiling; thinking tiers
        // also get effort "low" and lose fields they'd 400 on (shapeHostedBody, logic.mjs).
        // upstreamCfg.model is the provider-correct id (the gateway uses dot-notation).
        const upstreamBody = shapeHostedBody(body, hostedModel, upstreamCfg.model);

        // Prompt caching (hostedCacheBreakpoints, logic.mjs): the stable prompt (+ tools before it) and the
        // question's earlier tool rounds bill at ~0.1x on repeat. 5-min TTL.
        hostedCacheBreakpoints(upstreamBody);

        const upstream = await fetch(upstreamCfg.url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": upstreamCfg.apiKey, "anthropic-version": "2023-06-01" },
          body: JSON.stringify(upstreamBody),
        });

        if (upstreamBody.stream) {
          return new Response(upstream.body, {
            status: upstream.status,
            headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", ...cors(request) },
          });
        }
        return json(await upstream.json(), request, upstream.status);
      } catch (e) {
        logError("inference-error", e); return json({ error: "inference error" }, request, 500);
      }
    }

    // Feed / comments / reactions family → routes-feed.mjs.
    {
      const feedRes = await handleFeed(parts, request, env);
      if (feedRes) return feedRes;
    }
    // ⚠️ REMOVED: a SECOND, unreachable copy of /comments/:id and /reactions/:id lived
    // here. The blocks above match first and return, so ~85 lines never executed. The
    // dead pair had diverged and was arguably the better implementation (randomUUID ids,
    // 201 + the created object). Deleting the dead copy rather than promoting it keeps
    // the live API contract byte-identical — swapping response shapes is a frontend
    // change, not a cleanup.
    if (parts[0] === "trade" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }

      console.log("[trade] body:", JSON.stringify({ symbol: body.symbol, side: body.side, notional: body.notional, leverage: body.leverage, hasWalletSig: !!body.walletSig, walletAddress: body.walletAddress || null }));
      if (!body.symbol || !body.side || !body.notional) {
        return json({ error: "symbol, side, and notional (USDC) required" }, request, 400);
      }
      // Normalize symbol: "BTC" → "PERP_BTC_USDC", "ETH-PERP" → "PERP_ETH_USDC", "PERP_SOL_USDC" → unchanged
      const normalizeSymbol = (s) => {
        s = s.toUpperCase().trim();
        if (s.startsWith("PERP_")) return s;
        s = s.replace(/[-_]?(PERP|USDC|USD|USDT)$/i, "").replace(/[^A-Z0-9]/g, "");
        return "PERP_" + s + "_USDC";
      };
      const symbol    = normalizeSymbol(body.symbol);
      const { side, notional, leverage = 1, orderType = "MARKET", walletSig, walletAddress, stopLoss, takeProfit, reduceOnly = false, closePosition = false } = body;
      const isReduceOnly = reduceOnly || closePosition;

      const ORDERLY_BASE = "https://api-evm.orderly.org";
      const PKCS8_HDR = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
      let accountId, orderlyApiKey, signingKey;

      // Resolve accountId, orderlyApiKey, signingKey
      // Priority: per-user KV record > env secrets (platform account fallback)
      const useEnvSecrets = async () => {
        if (!env.ORDERLY_API_SECRET || !env.ORDERLY_API_KEY || !env.ORDERLY_ACCOUNT_ID) {
          return json({ error: "Orderly credentials not configured" }, request, 500);
        }
        accountId     = env.ORDERLY_ACCOUNT_ID;
        orderlyApiKey = env.ORDERLY_API_KEY;
        let pb = Uint8Array.from(atob(env.ORDERLY_API_SECRET), c => c.charCodeAt(0));
        if (pb.length === 32) {
          const full = new Uint8Array(48); full.set(PKCS8_HDR, 0); full.set(pb, 16); pb = full;
        }
        signingKey = await crypto.subtle.importKey("pkcs8", pb, { name: "Ed25519" }, false, ["sign"]);
      };

      if (wantsV2(body)) {
        // auth v2 (tradingSigner.mjs): the trading session proves the wallet and the order is signed
        // with its stored random key. No per-trade challenge (borst, 2026-10-31): the key is random,
        // so a challenge on each order would add a wallet prompt and no protection.
        const v2 = await v2Signer(env, body);
        if (!v2.ok) return json(v2.body, request, v2.status);
        accountId = v2.accountId; orderlyApiKey = v2.orderlyKey; signingKey = v2.signingKey;
      } else if (walletSig && walletAddress) {
        // Check KV for a registered per-user Orderly key
        const walletNorm = walletAddress.toLowerCase().trim();
        const userRaw    = await env.LAB_STORE.get("user:" + walletNorm);
        if (userRaw) {
          // Registered user: derive their private key from walletSig, use stored accountId/orderlyKey
          const rec  = JSON.parse(userRaw);
          accountId     = rec.accountId;
          orderlyApiKey = rec.orderlyKey;
          const hex  = walletSig.startsWith("0x") ? walletSig.slice(2) : walletSig;
          const seed = new Uint8Array(await crypto.subtle.digest("SHA-256",
            new Uint8Array(hex.match(/.{2}/g).map(b => parseInt(b, 16)))));
          const pk8  = new Uint8Array(48); pk8.set(PKCS8_HDR, 0); pk8.set(seed, 16);
          signingKey = await crypto.subtle.importKey("pkcs8", pk8, { name: "Ed25519" }, false, ["sign"]);
        } else {
          // Wallet provided but not registered — return specific error so skill can trigger registration
          return json({
            error: "wallet_not_registered",
            walletAddress: walletNorm,
            message: "Wallet not linked to a Nexus trading account. Register first at /register-orderly-key or via the skill registration flow.",
          }, request, 401);
        }
      } else if (walletAddress && !walletSig) {
        // walletAddress provided but sign_message was not called — reject
        return json({
          error: "walletSig_required",
          walletAddress,
          message: "sign_message('nexus-trading-key-v1') must be called before every trade. walletAddress alone is not enough — the server needs the signature to derive your private signing key.",
        }, request, 401);
      } else {
        // No walletSig, no walletAddress — platform account (single-user / direct call)
        const err = await useEnvSecrets();
        if (err) return err;
      }

      async function orderlySign(method, path, bodyStr) {
        const timestamp = Date.now();
        const msgBytes  = new TextEncoder().encode(timestamp + method.toUpperCase() + path + (bodyStr || ""));
        const sigBuf    = new Uint8Array(await crypto.subtle.sign("Ed25519", signingKey, msgBytes));
        const sig       = btoa(String.fromCharCode(...sigBuf)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
        return {
          "Content-Type":       "application/json",
          "orderly-timestamp":  String(timestamp),
          "orderly-account-id": accountId,
          "orderly-key":        orderlyApiKey,
          "orderly-signature":  sig,
        };
      }

      async function orderlyRequest(method, path, data) {
        const bodyStr = data ? JSON.stringify(data) : undefined;
        const headers = await orderlySign(method, path, bodyStr);
        const res = await fetch(ORDERLY_BASE + path, { method, headers, body: bodyStr });
        return res.json();
      }

      try {
        const priceData   = await (await fetch(ORDERLY_BASE + "/v1/public/futures/" + symbol)).json();
        const futuresInfo = priceData?.data || {};
        const markPrice   = futuresInfo.mark_price;
        if (!markPrice) return json({ error: "failed to fetch mark price", symbol, hint: "Symbol may not be listed on Orderly Network. Try PERP_BTC_USDC, PERP_ETH_USDC, PERP_SOL_USDC, PERP_ARB_USDC, PERP_HYPE_USDC.", raw: priceData }, request, 502);

        // ⚠️ Step size + min_notional live on /v1/public/info — NOT /v1/public/futures,
        // which returns null for them. Reading them off /futures silently defaulted
        // minNotional→1, so sub-minimum orders slipped past the guard and were then
        // rejected by the exchange (and that rejection used to be reported as success).
        const symInfo       = (await (await fetch(ORDERLY_BASE + "/v1/public/info/" + symbol)).json())?.data || {};
        const qtyStep       = symInfo.base_tick ?? futuresInfo.base_tick ?? futuresInfo.qty_step ?? 0.01;
        const baseMin       = symInfo.base_min ?? 0;
        const minNotional   = symInfo.min_notional ?? futuresInfo.min_notional ?? 10;
        const validNotional = notional;
        // Snap to the step with toFixed (avoids float artifacts like 0.17000000003
        // → Orderly -1104). decimals = -log10(step), e.g. 0.01 → 2dp.
        const decimals = Math.max(0, Math.round(-Math.log10(qtyStep)));
        const snap = (q) => parseFloat((Math.floor(q / qtyStep) * qtyStep).toFixed(decimals));
        let quantity = snap(validNotional / markPrice);
        // ⚠️ Floor-snapping a min-sized order can dip its VALUE just under min_notional
        // (e.g. $10 HYPE → 0.17 → $9.95) → Orderly "order value should be ≥ 10". Bump
        // up one step to clear the exchange minimum. Skip for reduce-only.
        if (!isReduceOnly && quantity * markPrice < minNotional) {
          quantity = parseFloat((Math.ceil((minNotional / markPrice) / qtyStep) * qtyStep).toFixed(decimals));
        }
        if (!isReduceOnly && baseMin && quantity < baseMin) quantity = baseMin;

        // ── Minimum notional / size guard (skip for reduce-only — qty comes from position) ──
        if (!isReduceOnly && (validNotional < minNotional || quantity <= 0)) {
          return json({
            error: "below_min_notional",
            notional: validNotional,
            minNotional,
            message: `Minimum order size for ${symbol.replace("PERP_", "").replace("_USDC", "")} is $${minNotional} notional. You tried $${validNotional}. Increase size (or leverage so the margin still fits).`,
            hint: `Minimum order size for ${symbol} is $${minNotional}. Requested: $${validNotional}.`,
          }, request, 400);
        }

        const authCheck = await orderlyRequest("GET", "/v1/client/holding", null);
        if (!authCheck.success) {
          return json({ error: "auth failed", detail: authCheck, hint: "key/secret mismatch" }, request, 401);
        }

        // ── Margin check (skip for reduce-only — closing never requires margin) ──
        // Use the ACTUAL order value (qty may have been bumped to clear min_notional),
        // not the requested notional, so the margin estimate is honest.
        const lev = Math.max(1, Number(leverage) || 1);
        const actualNotional = quantity * markPrice;
        if (!isReduceOnly) {
          const holdingRows    = authCheck?.data?.holding ?? [];
          const usdcHolding    = holdingRows.find(h => h.token === "USDC");
          const freeCollateral = Number(usdcHolding?.holding ?? usdcHolding?.available ?? 0);
          const requiredMargin = actualNotional / lev;
          if (freeCollateral > 0 && requiredMargin > freeCollateral * 0.95) {
            return json({
              error: "insufficient_margin",
              freeCollateral,
              requiredMargin,
              hint: `Trade requires ~$${requiredMargin.toFixed(2)} margin at ${lev}x but only $${freeCollateral.toFixed(2)} free collateral available. Reduce size or add collateral via /proxy/bankr-deposit.`,
            }, request, 400);
          }
        }

        const leverageResult = isReduceOnly ? null : await orderlyRequest("POST", "/v1/client/leverage", { leverage: lev });
        const orderBody = {
          symbol, order_type: orderType.toUpperCase(), side: side.toUpperCase(), order_quantity: quantity,
          ...(isReduceOnly && { reduce_only: true }),
        };
        const orderResult = await orderlyRequest("POST", "/v1/order", orderBody);

        // ⚠️ Don't report a rejected order as success. Orderly returns
        // { success:false, code, message } on reject (min-notional, step size,
        // margin, etc.); surfacing it as ok:true (the old behavior) made trades
        // "place" with no resulting position. Fail loudly with the real reason.
        if (!orderResult || orderResult.success === false) {
          return json({
            error: "order_rejected",
            code: orderResult?.code,
            message: orderResult?.message || "Orderly rejected the order — check size, min notional, step size, or margin.",
            detail: orderResult,
            quantity, validNotional, minNotional,
          }, request, 400);
        }

        // ── SL/TP via POSITIONAL_TP_SL algo order (optional) ───────────────────
        // Orderly requires child_orders array with CLOSE_POSITION type — NOT flat tp/sl fields.
        // Close side: LONG position (entry BUY) → SELL to close; SHORT (entry SELL) → BUY to close.
        let slTpResult = null;
        if (stopLoss || takeProfit) {
          const closeSide = side.toUpperCase() === "BUY" ? "SELL" : "BUY";
          const childOrders = [];
          if (takeProfit) childOrders.push({
            symbol, algo_type: "TAKE_PROFIT", side: closeSide, type: "CLOSE_POSITION",
            trigger_price_type: "MARK_PRICE", trigger_price: Number(takeProfit), reduce_only: true,
          });
          if (stopLoss) childOrders.push({
            symbol, algo_type: "STOP_LOSS", side: closeSide, type: "CLOSE_POSITION",
            trigger_price_type: "MARK_PRICE", trigger_price: Number(stopLoss), reduce_only: true,
          });
          const algoBody = {
            symbol, algo_type: "POSITIONAL_TP_SL",
            quantity: null,            // MUST be null for POSITIONAL_TP_SL — Orderly rejects any qty value
            trigger_price_type: "MARK_PRICE",
            child_orders: childOrders,
          };
          slTpResult = await orderlyRequest("POST", "/v1/algo/order", algoBody);
        }

        return json({
          ok: true, symbol, side: side.toUpperCase(), markPrice, qtyStep, minNotional,
          validNotional, actualNotional: Number(actualNotional.toFixed(2)), quantity, notional, leverage: lev, leverageResult, order: orderResult,
          slTp: slTpResult,
          mode: walletSig ? "multi-user" : "single-user",
        }, request);

      } catch (e) {
        logError("trade-execution-failed", e); return json({ error: "trade execution failed" }, request, 500);
      }
    }

    // ── /set-sl-tp — attach POSITIONAL_TP_SL to an existing open position ──────
    // Called after trade confirms. Looks up position qty from Orderly, then places algo order.
    // Same walletSig/walletAddress auth as /trade.
    if (parts[0] === "set-sl-tp" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { symbol: rawSym, stopLoss: sl, takeProfit: tp, walletSig: wSig2, walletAddress: wAddr2 } = body;
      if (!rawSym || (!sl && !tp)) {
        return json({ error: "symbol and at least one of stopLoss or takeProfit required" }, request, 400);
      }
      const normSym2 = (s) => {
        s = s.toUpperCase().trim();
        if (s.startsWith("PERP_")) return s;
        s = s.replace(/[-_]?(PERP|USDC|USD|USDT)$/i, "").replace(/[^A-Z0-9]/g, "");
        return "PERP_" + s + "_USDC";
      };
      const sym2 = normSym2(rawSym);
      const OBASE2 = "https://api-evm.orderly.org";
      const HDR2 = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
      let acctId2, apiKey2, signKey2;
      if (wantsV2(body)) {
        const v2 = await v2Signer(env, body); // auth v2: session + the stored random key
        if (!v2.ok) return json(v2.body, request, v2.status);
        acctId2 = v2.accountId; apiKey2 = v2.orderlyKey; signKey2 = v2.signingKey;
      } else if (wSig2 && wAddr2) {
        const wn2 = wAddr2.toLowerCase().trim();
        const ur2 = await env.LAB_STORE.get("user:" + wn2);
        if (!ur2) return json({ error: "wallet_not_registered" }, request, 401);
        const rec2 = JSON.parse(ur2);
        acctId2 = rec2.accountId; apiKey2 = rec2.orderlyKey;
        const hex2 = wSig2.startsWith("0x") ? wSig2.slice(2) : wSig2;
        const seed2 = new Uint8Array(await crypto.subtle.digest("SHA-256",
          new Uint8Array(hex2.match(/.{2}/g).map(b => parseInt(b, 16)))));
        const pk82 = new Uint8Array(48); pk82.set(HDR2, 0); pk82.set(seed2, 16);
        signKey2 = await crypto.subtle.importKey("pkcs8", pk82, { name: "Ed25519" }, false, ["sign"]);
      } else {
        if (!env.ORDERLY_API_SECRET || !env.ORDERLY_API_KEY || !env.ORDERLY_ACCOUNT_ID) {
          return json({ error: "credentials not configured" }, request, 500);
        }
        acctId2 = env.ORDERLY_ACCOUNT_ID; apiKey2 = env.ORDERLY_API_KEY;
        let pb2 = Uint8Array.from(atob(env.ORDERLY_API_SECRET), c => c.charCodeAt(0));
        if (pb2.length === 32) { const f2 = new Uint8Array(48); f2.set(HDR2,0); f2.set(pb2,16); pb2 = f2; }
        signKey2 = await crypto.subtle.importKey("pkcs8", pb2, { name: "Ed25519" }, false, ["sign"]);
      }
      const req2 = async (method, path, data) => {
        const bs = data ? JSON.stringify(data) : undefined;
        const ts2 = Date.now();
        const mb = new TextEncoder().encode(ts2 + method.toUpperCase() + path + (bs || ""));
        const sb = new Uint8Array(await crypto.subtle.sign("Ed25519", signKey2, mb));
        const b64 = btoa(String.fromCharCode(...sb)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
        const h = { "Content-Type":"application/json", "orderly-timestamp":String(ts2),
          "orderly-account-id":acctId2, "orderly-key":apiKey2, "orderly-signature":b64 };
        return (await fetch(OBASE2 + path, { method, headers: h, body: bs })).json();
      };
      // Fetch actual position quantity and direction from Orderly
      let posQty = null;
      let closeSide2 = "BUY";
      try {
        const pd = await req2("GET", "/v1/positions", null);
        const pos2 = (pd?.data?.rows || []).find(p => p.symbol === sym2);
        if (pos2) {
          const rawQty = Number(pos2.position_qty);
          posQty = Math.abs(rawQty);
          closeSide2 = rawQty >= 0 ? "SELL" : "BUY"; // LONG → SELL to close; SHORT → BUY to close
        }
      } catch { /* best-effort */ }
      if (!posQty) {
        return json({ error: "no_open_position", symbol: sym2, hint: "No open position found for this symbol — open a position first" }, request, 400);
      }
      const childOrders2 = [];
      if (tp) childOrders2.push({
        symbol: sym2, algo_type: "TAKE_PROFIT", side: closeSide2, type: "CLOSE_POSITION",
        trigger_price_type: "MARK_PRICE", trigger_price: Number(tp), reduce_only: true,
      });
      if (sl) childOrders2.push({
        symbol: sym2, algo_type: "STOP_LOSS", side: closeSide2, type: "CLOSE_POSITION",
        trigger_price_type: "MARK_PRICE", trigger_price: Number(sl), reduce_only: true,
      });
      const algoB = {
        symbol: sym2, algo_type: "POSITIONAL_TP_SL",
        quantity: null,                // MUST be null for POSITIONAL_TP_SL — Orderly rejects any qty value
        trigger_price_type: "MARK_PRICE",
        child_orders: childOrders2,
      };
      const algoRes = await req2("POST", "/v1/algo/order", algoB);
      return json({ ok: algoRes?.success ?? false, symbol: sym2, stopLoss: sl, takeProfit: tp, quantity: posQty, closeSide: closeSide2, raw: algoRes }, request);
    }


    // ── /close-position — close an open position at market price ────────────
    // Looks up current position qty, fires reduce_only opposite-side market order.
    // No margin check — closing never requires margin.
    if (parts[0] === "close-position" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { symbol: rawSym, walletSig: wSig3, walletAddress: wAddr3 } = body;
      if (!rawSym) return json({ error: "symbol required" }, request, 400);

      const normSym3 = (s) => {
        s = s.toUpperCase().trim();
        return s.startsWith("PERP_") ? s : "PERP_" + s + "_USDC";
      };
      const sym3 = normSym3(rawSym);

      const OBASE3 = "https://api-evm.orderly.org";
      const PKCS8_HDR3 = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
      let acctId3, apiKey3, signKey3;

      if (wantsV2(body)) {
        const v2 = await v2Signer(env, body); // auth v2: session + the stored random key
        if (!v2.ok) return json(v2.body, request, v2.status);
        acctId3 = v2.accountId; apiKey3 = v2.orderlyKey; signKey3 = v2.signingKey;
      } else if (wSig3 && wAddr3) {
        const walletNorm3 = wAddr3.toLowerCase().trim();
        const userRaw3 = await env.LAB_STORE.get("user:" + walletNorm3);
        if (!userRaw3) return json({ error: "wallet_not_registered" }, request, 401);
        const rec3 = JSON.parse(userRaw3);
        acctId3 = rec3.accountId; apiKey3 = rec3.orderlyKey;
        const hex3 = wSig3.startsWith("0x") ? wSig3.slice(2) : wSig3;
        const seed3 = new Uint8Array(await crypto.subtle.digest("SHA-256",
          new Uint8Array(hex3.match(/.{2}/g).map(b => parseInt(b, 16)))));
        const pk83 = new Uint8Array(48); pk83.set(PKCS8_HDR3, 0); pk83.set(seed3, 16);
        signKey3 = await crypto.subtle.importKey("pkcs8", pk83, { name: "Ed25519" }, false, ["sign"]);
      } else {
        return json({ error: "walletSig and walletAddress required" }, request, 401);
      }

      const req3 = async (method, path, data) => {
        const bs = data ? JSON.stringify(data) : undefined;
        const ts3 = Date.now();
        const mb3 = new TextEncoder().encode(ts3 + method.toUpperCase() + path + (bs || ""));
        const sb3 = new Uint8Array(await crypto.subtle.sign("Ed25519", signKey3, mb3));
        const b643 = btoa(String.fromCharCode(...sb3)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
        const h3 = { "Content-Type":"application/json", "orderly-timestamp":String(ts3),
          "orderly-account-id":acctId3, "orderly-key":apiKey3, "orderly-signature":b643 };
        return (await fetch(OBASE3 + path, { method, headers: h3, body: bs })).json();
      };

      // Fetch position to get qty and direction
      const pd3 = await req3("GET", "/v1/positions", null);
      const pos3 = (pd3?.data?.rows || []).find(p => p.symbol === sym3);
      if (!pos3 || Number(pos3.position_qty) === 0) {
        return json({ error: "no_open_position", symbol: sym3, hint: "No open position found for this symbol." }, request, 400);
      }
      const rawQty3 = Number(pos3.position_qty);
      const closeQty = Math.abs(rawQty3);
      const closeSide3 = rawQty3 > 0 ? "SELL" : "BUY"; // LONG→SELL, SHORT→BUY

      const closeOrder = await req3("POST", "/v1/order", {
        symbol: sym3, order_type: "MARKET", side: closeSide3,
        order_quantity: closeQty, reduce_only: true,
      });
      return json({
        ok: closeOrder?.success ?? false,
        symbol: sym3, closeSide: closeSide3, quantity: closeQty,
        markPrice: pos3.mark_price, entryPrice: pos3.average_open_price,
        unrealizedPnl: pos3.unsettled_pnl,
        raw: closeOrder,
      }, request);
    }

    // ── /proxy/thesis-register + /theses/index — a call registered on ThesisRegistry (Arbitrum) ─
    // routes-thesisreg.mjs: checks + simulation before gas, no double submits, keyless indexing.
    {
      const regRes = await handleThesisRegistration(parts, request, env, {
        rpcUrls: [getArbRpc(env), "https://arb1.arbitrum.io/rpc"].filter((u, i, a) => a.indexOf(u) === i),
        readMark: readPublishMark,
      });
      if (regRes) return regRes;
    }
    // ── GET /theses/status/:wallet — a wallet's public calls with live distances (routes-callstatus.mjs) ─
    {
      const statusRes = await handleCallStatus(parts, request, env);
      if (statusRes) return statusRes;
    }

    // ── /mark-price — get current mark price for a symbol ───────────────────
    // ── GET /auth/challenge — mint a request-bound (v2) signing challenge (Phase 2 of #14) ──
    // Public to ISSUE (it grants nothing); the signature proves ownership at verify time.
    // ?wallet=&action=&amount=  → { challenge, nonce, expires }. The client signs `challenge`
    // (personal_sign) and replays { nonce, v2Sig } on the high-risk call. The nonce + signed
    // fields are stored server-side (KV, ~120s TTL) so verifyV2 rebuilds the canonical message
    // from the TRUSTED record, not client input. Single-use: burned on first successful verify.
    if (parts[0] === "auth" && parts[1] === "challenge" && request.method === "GET") {
      const qa = url.searchParams;
      const wallet = (qa.get("wallet") || "").toLowerCase().trim();
      const action = qa.get("action") || "";
      const amount = qa.has("amount") ? qa.get("amount") : null;
      if (!/^0x[0-9a-f]{40}$/.test(wallet)) return json({ error: "valid wallet required (0x… 40 hex)" }, request, 400);
      if (!AUTH_V2_ACTIONS.has(action)) return json({ error: "unknown action", allowed: [...AUTH_V2_ACTIONS] }, request, 400);
      const TTL_SEC = 120;
      const nonce = crypto.randomUUID();
      const expires = Date.now() + TTL_SEC * 1000;
      const record = { action, wallet, nonce, amount, expires };
      const KV = env.NEXUS_AGENT || env.LAB_STORE;
      await KV.put(`auth:nonce:${nonce}`, JSON.stringify(record), { expirationTtl: TTL_SEC });
      const challenge = buildChallenge({ action, wallet, nonce, amount, expires });
      return json({ challenge, nonce, expires, action, wallet, amount, ttlSeconds: TTL_SEC }, request);
    }

    // Public endpoint, no auth required. Symbol: BTC, ETH, SOL, or PERP suffix.
    // Returns { symbol, markPrice, indexPrice, lastPrice }
    if (parts[0] === "mark-price" && request.method === "GET") {
      const qp2 = new URL(request.url).searchParams;
      const rawSym = qp2.get("symbol") || qp2.get("sym") || "";
      if (!rawSym) return json({ error: "symbol required — GET /mark-price?symbol=BTC" }, request, 400);
      const symMap = { BTC:"PERP_BTC_USDC", ETH:"PERP_ETH_USDC", SOL:"PERP_SOL_USDC", ARB:"PERP_ARB_USDC", LINK:"PERP_LINK_USDC", WIF:"PERP_WIF_USDC" };
      const mpSym = symMap[rawSym.toUpperCase()] || (rawSym.toUpperCase().startsWith("PERP_") ? rawSym.toUpperCase() : "PERP_" + rawSym.toUpperCase() + "_USDC");
      try {
        const mpRes = await fetch(`https://api-evm.orderly.org/v1/public/futures/${mpSym}`);
        const mpData = await mpRes.json();
        if (!mpData?.data) return json({ error: "symbol not found", symbol: mpSym }, request, 404);
        const d = mpData.data;
        return json({ symbol: mpSym, markPrice: d.mark_price, indexPrice: d.index_price, lastPrice: d.last_price, openInterest: d.open_interest, volume24h: d.volume }, request);
      } catch (e) {
        logError("price-fetch-failed", e); return json({ error: "price fetch failed" }, request, 500);
      }
    }


    // ── /intel/catalysts/:symbol — "why is X moving": move context + meta ─────
    // Powers the explain_move copilot tool + the Market Intel "Why?" chip. Returns
    // ONLY the Orderly public move (price/funding/OI) + the resolved search `query`
    // (symbolToQuery: "CL" → "crude oil"). ⚠ Headlines are NOT fetched here — rss2json
    // blocks Cloudflare Worker IPs, so a server-side fetch always came back empty; the
    // explain_move tool fetches news client-side (per-user IP) instead. Public/no-auth,
    // NO LLM spend (the copilot synthesizes + cites). Fail-soft. Edge-cached 120s.
    if (parts[0] === "intel" && parts[1] === "catalysts" && request.method === "GET") {
      const rawSym = parts[2] || new URL(request.url).searchParams.get("symbol") || "";
      const meta = symbolToQuery(rawSym);
      if (!meta) return json({ error: "symbol required — GET /intel/catalysts/BTC" }, request, 400);
      const perpSym = `PERP_${meta.ticker}_USDC`;
      // move context (fail-soft)
      let move = null;
      try {
        const d = (await (await fetch(`https://api-evm.orderly.org/v1/public/futures/${perpSym}`)).json())?.data;
        if (d) {
          const mark = Number(d.mark_price), open24 = Number(d["24h_open"]);
          move = {
            markPrice: d.mark_price,
            change24hPct: (mark && open24) ? Math.round(((mark - open24) / open24) * 10000) / 100 : null,
            fundingRate8h: d.last_funding_rate,
            openInterest: d.open_interest,
            volume24h: d["24h_amount"] ?? d.volume,
          };
        }
      } catch { /* fail-soft — return meta without move */ }
      // ⚠ Headlines are fetched CLIENT-side (explain_move tool in assistantTools.ts),
      // NOT here: rss2json blocks Cloudflare Worker IPs, so a server-side fetch always
      // timed out empty and just added ~6s of dead latency per call. We hand the client
      // the resolved search `query` (so "CL" → "crude oil", not a bare ticker) and let
      // the browser (per-user IP) fetch the news. catalysts stays [] for back-compat.
      return new Response(JSON.stringify({
        symbol: perpSym, ticker: meta.ticker, name: meta.name, assetClass: meta.assetClass,
        query: meta.query, move, catalysts: [], asOf: new Date().toISOString(),
        note: "Headlines are candidate context, not confirmed causes — correlation is not causation.",
      }), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=120", ...cors(request) } });
    }

    // ── POST /wargame — Miroshark trade SIMULATION (inline, no hand-off) ──────────
    // Builds the optimal Miroshark scenario, and when {run:true} + configured, executes
    // the paid simulation INLINE via x402 (x402.miroshark.xyz/run, $1 USDC/call on Base)
    // and returns the result so the whole flow stays in our UI. Payment is signed
    // server-side with MIROSHARK_PAYER_KEY (a funded Base wallet — set by the operator,
    // never handled here). A global daily cap bounds cost. Synthetic — a thinking tool,
    // NOT a signal.
    const MIRO_DISCLAIMER = "Simulation — hundreds of grounded AI agents react across markets and communities to surface the bull case, bear case, and blind spots. A thinking tool to pressure-test the trade, NOT a signal or a forecast.";
    if (parts[0] === "wargame" && request.method === "POST") {
      let body = {}; try { body = await request.json(); } catch { /* ignore */ }
      const scenario = wargameScenario(body || {});
      if (!scenario) return json({ error: "empty scenario — pass {kind:'thesis'|'macro', ...} or {query}" }, request, 400);
      const enabled = env.MIROSHARK_ENABLED === "true" && !!env.MIROSHARK_PAYER_KEY;
      // Scenario preview (no {run}) or not configured → return the scenario + state.
      if (!body.run || !enabled) {
        return json({ scenario, enabled, disclaimer: MIRO_DISCLAIMER }, request);
      }
      // PAY-PER-SIM — the user must hold a sim credit (bought via /sim/credits/verify).
      // walletSig identifies the payer (sign_message('nexus-trading-key-v1')). No sig or no
      // credit → 402 with buy info. The credit is spent only on a successful queue (below).
      const simPrice = Number(env.SIM_CREDIT_USD) || 1;
      // A 24h trading session (`session` + walletAddress) names the payer too (auth v2 PR 4b-1); a bad
      // session is refused as such, never read as "no credit".
      let simWallet = null;
      if (hasSession(body)) {
        const who = await sessionOrV1Caller(env, body, { recover: recoverEthAddress });
        if (!who.ok) return json({ scenario, enabled: true, ran: false, ...who.body }, request, who.status);
        simWallet = who.wallet;
      } else {
        simWallet = typeof body.walletSig === "string" ? recoverEthAddress("nexus-trading-key-v1", body.walletSig) : null;
      }
      if (!simWallet) return json({ scenario, enabled: true, ran: false, error: "credit_required", priceUsd: simPrice, hint: `Buy sim credits, then sign to run. Each simulation costs 1 credit ($${simPrice}).` }, request, 402);
      const creditKey = `sim:credits:${simWallet}`;
      // Global daily cap stays as an operator backstop (fail-closed) on top of credits.
      const cap = Number(env.MIROSHARK_DAILY_CAP || 20);
      const capKey = `miro:runs:${new Date().toISOString().slice(0, 10)}`;
      const CAP_TTL = 172800;
      // One request at a time per wallet's credits and per day's cap (lock.mjs). Busy or unreachable
      // lock = the take throws = 503 below, before any money moves.
      const simLock = lockFor(env, PAY_LOCK);
      // Take the credit and the day's slot BEFORE any money moves (payGuards.mjs); both come back
      // unless the run queues. It used to read, pay (~2s), then write — so parallel requests on one
      // credit each got a paid run. A KV error here stops the run: nothing has been paid yet.
      let credit, slot;
      try { credit = await takeSimCredit(env.LAB_STORE, creditKey, simLock); }
      catch { return json({ scenario, enabled: true, ran: false, error: "couldn't reserve a sim credit — nothing was charged. Try again." }, request, 503); }
      if (!credit.ok) return json({ scenario, enabled: true, ran: false, error: "no_credits", credits: 0, priceUsd: simPrice, hint: `You're out of sim credits — buy more (USDC on Arbitrum or $NEXUS on Base) to run. $${simPrice} = 1 credit.` }, request, 402);
      try { slot = await takeCapSlot(env.LAB_STORE, capKey, cap, CAP_TTL, simLock); } catch { slot = null; }
      if (!slot || !slot.ok) {
        try { await refundSimCredit(env.LAB_STORE, creditKey, simLock); } catch { console.error("[wargame] credit refund failed", simWallet); }
        return slot
          ? json({ scenario, enabled: true, ran: false, error: "daily simulation cap reached — try again tomorrow" }, request, 429)
          : json({ scenario, enabled: true, ran: false, error: "couldn't check the daily cap — nothing was charged. Try again." }, request, 503);
      }
      let queued = false;
      try {
        const { createSigner } = await import("x402-fetch");
        const { createPaymentHeader } = await import("x402/client");
        // Normalize the key: viem's privateKeyToAccount needs a 0x-prefixed 32-byte hex
        // string. Wallet exports often omit 0x, and a paste can leave whitespace/newline.
        const rawKey = String(env.MIROSHARK_PAYER_KEY || "").trim().replace(/\s+/g, "");
        const pk = rawKey.startsWith("0x") ? rawKey : `0x${rawKey}`;
        const signer = await createSigner("base", pk);
        const RUN_URL = "https://x402.miroshark.xyz/run";
        // Miroshark wants { prompt } and is x402 v2: the payment requirements come back in
        // the `payment-required` RESPONSE HEADER (base64 JSON), not the body — so x402-fetch
        // (v1, body-reader) can't drive it. Hand-build: 402 → decode header → sign payment →
        // retry with X-PAYMENT. /run is ASYNC (returns run_id + status_url to poll).
        const reqInit = (extra) => ({ method: "POST", headers: { "Content-Type": "application/json", ...(extra || {}) }, body: JSON.stringify({ prompt: scenario }) });
        const chal = await fetch(RUN_URL, reqInit());
        if (chal.status !== 402) {
          const j = await chal.json().catch(() => ({}));
          if (chal.ok) { queued = true; return json({ scenario, enabled: true, ran: "queued", job: j.data || j, creditsLeft: credit.left, disclaimer: MIRO_DISCLAIMER }, request); }
          return json({ scenario, enabled: true, ran: false, error: `unexpected ${chal.status} (no 402 challenge)`, detail: j }, request, 502);
        }
        const prb64 = chal.headers.get("payment-required");
        if (!prb64) return json({ scenario, enabled: true, ran: false, error: "402 had no payment-required header" }, request, 502);
        const bin = atob(prb64.replace(/-/g, "+").replace(/_/g, "/"));
        const challenge = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
        const accepts = challenge.accepts || [];
        if (!accepts.length) return json({ scenario, enabled: true, ran: false, error: "challenge had no payment options" }, request, 502);
        // Remap the v2 challenge (CAIP-2 network, `amount`) into the v1 PaymentRequirements
        // shape x402@1.2.0 expects (short network, `maxAmountRequired`, resource/mimeType).
        // Our key signs ONLY Base USDC, "exact", to MiroShark's published receiver, for no more than
        // the user paid us for the credit (payGuards.mjs). It used to sign whatever the 402 asked.
        const pick = pickServerPayment(accepts, { payTo: env.MIROSHARK_PAYTO || MIROSHARK_PAYTO, maxUnits: usdcUnits(Number(env.MIROSHARK_MAX_USD) || simPrice) });
        if (!pick.ok) return json({ scenario, enabled: true, ran: false, error: `refused to pay MiroShark: ${pick.reason}. Nothing was charged.` }, request, 502);
        const NET_MAP = { "eip155:8453": "base", "eip155:84532": "base-sepolia" };
        const a = pick.accept, rsrc = challenge.resource || {};
        const shortNet = NET_MAP[a.network] || a.network;
        const isBaseMainnet = shortNet === "base";
        // ⚠️ EIP-3009 domain (the 90% bug per Miroshark): the `extra` here becomes the
        // EIP-712 domain {name, version} the exact-scheme signer uses to sign the USDC
        // transferWithAuthorization. USDC on Base MAINNET is domain version "2" — x402@1.2.0
        // otherwise defaults it to "1", so the facilitator's verify() silently fails and
        // just re-emits the 402. Honor the challenge's own name/version when present, but
        // force version "2" + the canonical USDC contract on Base mainnet.
        const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
        const extra = { name: "USD Coin", version: "2", ...(a.extra || {}) };
        if (isBaseMainnet) extra.version = "2";
        const req0 = {
          scheme: a.scheme || "exact",
          network: shortNet,
          maxAmountRequired: String(a.amount ?? a.maxAmountRequired ?? "0"),
          resource: a.resource || rsrc.url || RUN_URL,
          description: a.description || rsrc.description || "MiroShark simulation",
          mimeType: a.mimeType || rsrc.mimeType || "application/json",
          payTo: a.payTo,
          maxTimeoutSeconds: a.maxTimeoutSeconds ?? 300,
          asset: a.asset || (isBaseMainnet ? BASE_USDC : a.asset),
          extra,
        };
        // ── Payer-balance precheck ────────────────────────────────────────────────
        // The x402 facilitator (CDP) verifies the SIGNER actually holds the funds on
        // Base mainnet before executing — an unfunded/underfunded payer silently fails
        // verify() and just re-emits the 402. Surface a precise, actionable balance
        // error (with the payer address, which is NOT secret) instead of the opaque
        // "facilitator did not accept the payment".
        let payerAddr = null;
        try { payerAddr = signer?.account?.address || signer?.address || null; } catch { /* derive below */ }
        if (!payerAddr) { try { const { privateKeyToAccount } = await import("viem/accounts"); payerAddr = privateKeyToAccount(pk).address; } catch { /* skip precheck */ } }
        if (payerAddr && isBaseMainnet) {
          const need = BigInt(req0.maxAmountRequired || "0");
          const bd = "0x70a08231000000000000000000000000" + payerAddr.slice(2);
          let bal = null;
          for (const rpc of ["https://base-rpc.publicnode.com", "https://mainnet.base.org", "https://base.llamarpc.com"]) {
            try {
              const r = await fetch(rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: req0.asset || BASE_USDC, data: bd }, "latest"] }) });
              const j = await r.json();
              if (j.result) { bal = BigInt(j.result); break; }
            } catch { /* try next rpc */ }
          }
          if (bal != null && bal < need) {
            return json({ scenario, enabled: true, ran: false, error: `payer wallet ${payerAddr} holds ${(Number(bal) / 1e6).toFixed(2)} USDC on Base — needs ≥ ${(Number(need) / 1e6).toFixed(2)} USDC for this run. Fund it and retry.`, payer: payerAddr, balanceUsdc: Number(bal) / 1e6, requiredUsdc: Number(need) / 1e6 }, request, 402);
          }
        }
        let xPayment = await createPaymentHeader(signer, 1, req0);
        // ⚠️ v2 PaymentPayload shape (founder-confirmed fix): the envelope must carry a
        // top-level `accepted` = the EXACT challenge entry we're paying for, VERBATIM (string
        // equality — asset checksummed, payTo lowercase, as received), NOT flat scheme/network
        // fields. x402@1.2.0 emits the v1 flat shape, so rebuild: keep only its signed
        // payload{signature,authorization} and wrap it in the v2 envelope. Flat fields made
        // their decoder fail → treated as unpaid → verify never ran (no invalidReason).
        try {
          const built = JSON.parse(atob(xPayment));
          const v2 = { x402Version: challenge.x402Version || 2, accepted: a, payload: built.payload };
          xPayment = btoa(JSON.stringify(v2));              // STANDARD base64 (no url-safe, no line breaks)
        } catch { /* send as built */ }
        // Attach X-PAYMENT to the PAID retry via a Headers object (most robust — a plain
        // object header can be dropped by some fetch impls), standard base64 only (the
        // founder confirmed verify expects standard, not url-safe), + mirror x402-fetch's
        // CORS expose header. Founder diag: "verify was never called" ⇒ the header wasn't
        // reaching their middleware — this is the belt-and-suspenders wiring for that.
        const paidHeaders = new Headers();
        paidHeaders.set("Content-Type", "application/json");
        // Miroshark's v2 server reads the payment from PAYMENT-SIGNATURE (their docs wrongly
        // said X-PAYMENT — the real cause of the whole saga). Send the spec-clean header +
        // keep X-PAYMENT for their compat fallback + other x402 facilitators.
        paidHeaders.set("PAYMENT-SIGNATURE", xPayment);
        paidHeaders.set("X-PAYMENT", xPayment);
        paidHeaders.set("Access-Control-Expose-Headers", "X-PAYMENT-RESPONSE");
        const paid = await fetch(RUN_URL, { method: "POST", headers: paidHeaders, body: JSON.stringify({ prompt: scenario }) });
        const out = await paid.json().catch(() => ({}));
        if (!paid.ok) {
          // Decode the re-challenge / error header for a precise reason (why the payment
          // was rejected) — invaluable while reconciling the v1 lib with the v2 facilitator.
          let reason = null;
          try { const h = paid.headers.get("payment-required") || paid.headers.get("x-payment-response"); if (h) reason = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(h.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)))); } catch { /* ignore */ }
          // Surface the facilitator's ACTUAL rejection reason in the visible error string
          // so a co-test tells us exactly why (invalid_signature vs insufficient_funds vs
          // invalid_network vs …) instead of the opaque "did not accept the payment".
          const facReason = reason?.error || reason?.reason || reason?.message || reason?.invalidReason
            || out?.error || out?.reason || out?.message || (Array.isArray(out?.accepts) ? "re-challenged (payload shape/network mismatch)" : null);
          const facStr = facReason ? (typeof facReason === "string" ? facReason : JSON.stringify(facReason)) : "no reason returned";
          // DEEP DEBUG: capture exactly WHAT WE SENT vs WHAT THE CHALLENGE ASKED, so the
          // field mismatch is visible in one co-test. Signature redacted; everything else
          // (challenge terms + our EIP-3009 authorization) is non-secret.
          let sent = null, sigCheck = null;
          try {
            const p = JSON.parse(atob(xPayment));
            const auth = p?.payload?.authorization || null;
            sent = { x402Version: p?.x402Version, hasAccepted: !!p?.accepted, acceptedNetwork: p?.accepted?.network,
              authorization: auth ? { from: auth.from, to: auth.to, value: auth.value, validAfter: auth.validAfter, validBefore: auth.validBefore } : null,
              hasSignature: !!p?.payload?.signature };
            // Recover the EIP-3009 signature ourselves with the exact Base-USDC domain — if it
            // resolves to the payer under version "2", our signature is unimpeachable and the
            // rejection is 100% facilitator-side.
            if (auth && p?.payload?.signature) {
              const { recoverTypedDataAddress } = await import("viem");
              const recovered = await recoverTypedDataAddress({
                domain: { name: extra.name || "USD Coin", version: String(extra.version || "2"), chainId: 8453, verifyingContract: req0.asset },
                types: { TransferWithAuthorization: [
                  { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
                  { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
                ] },
                primaryType: "TransferWithAuthorization",
                message: { from: auth.from, to: auth.to, value: BigInt(auth.value), validAfter: BigInt(auth.validAfter), validBefore: BigInt(auth.validBefore), nonce: auth.nonce },
                signature: p.payload.signature,
              });
              sigCheck = { recovered, matchesPayer: recovered.toLowerCase() === String(auth.from).toLowerCase() };
            }
          } catch (e) { sigCheck = { error: logError("wargame-sigcheck", e) }; }
          const debug = { challenge: { x402Version: challenge.x402Version, accepted: a }, sent, sigCheck, domainVersionUsed: extra.version, assetUsed: req0.asset, xPaymentLen: xPayment.length, xPaymentStdB64: /^[A-Za-z0-9+/]+={0,2}$/.test(xPayment) };
          return json({ scenario, enabled: true, ran: false, error: `run rejected (${paid.status}) — facilitator reason: ${facStr}`, detail: out, reason, payer: payerAddr, debug }, request, 502);
        }
        queued = true;
        return json({ scenario, enabled: true, ran: "queued", job: out.data || out, creditsLeft: credit.left, disclaimer: MIRO_DISCLAIMER }, request);
      } catch (e) {
        return json({ scenario, enabled: true, ran: false, error: `simulation error: ${logError("wargame", e)}` }, request, 502);
      } finally {
        // Anything short of a queued run gives the credit and the day's slot back — the credit is
        // spent only on a queued run, as before.
        if (!queued) {
          try { await refundSimCredit(env.LAB_STORE, creditKey, simLock); } catch { console.error("[wargame] credit refund failed", simWallet); }
          try { await releaseCapSlot(env.LAB_STORE, capKey, CAP_TTL, simLock); } catch { /* the cap over-counts: fail closed */ }
        }
      }
    }

    // ── GET /wargame/status?url= — poll a Miroshark run's status/report (async) ────
    // The sim runs async after payment; the client polls this proxy (SSRF-guarded to
    // miroshark hosts) until the report is ready. No payment here — the $1 was the /run.
    if (parts[0] === "wargame" && parts[1] === "status" && request.method === "GET") {
      const u = new URL(request.url).searchParams.get("url") || "";
      let host = ""; try { host = new URL(u).host; } catch { /* invalid */ }
      if (!/(^|\.)miroshark\.xyz$/i.test(host)) return json({ error: "invalid status url" }, request, 400);
      try {
        const r = await fetch(u, { headers: { "Accept": "application/json" } });
        const d = await r.json().catch(() => ({}));
        return json({ httpStatus: r.status, ...(d.data ? d : { data: d }) }, request);
      } catch (e) { return json({ error: logError("wargame-status", e) }, request, 502); }
    }

    // ── GET /creator/earnings/:leader — creator fee-share earned from copies (#2) ──
    // What a caller earned from being copied: the round-trip taker fee on Nexus agent
    // trades attributed to them (source_leader) × the creator share. Computed from the
    // same on-chain-auditable rows as copy-record; recomputable from public order data.
    // A COMMISSION for being copied, not a P&L or revenue share. Read-only (MVP); payout
    // is the follow-on. Fail-soft {available:false} if the Supabase query fails.
    if (parts[0] === "creator" && parts[1] === "earnings" && parts[2]) {
      if (request.method !== "GET") return new Response("method not allowed", { status: 405 });
      const leader = String(parts[2]).toLowerCase();
      if (!/^0x[a-f0-9]{40}$/.test(leader)) return json({ error: "valid 0x leader required" }, request, 400);
      if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return json({ leader, available: false, ...creatorEarnings([]) }, request);
      const CK = `creatorearn:${leader}`;
      const cached = await env.LAB_STORE.get(CK);
      if (cached) return json(JSON.parse(cached), request);
      let rows = [], available = true;
      try {
        const res = await fetch(
          `${env.SUPABASE_URL}/rest/v1/agent_trades?select=entry_price,qty,symbol,wallet_address&source_leader=ilike.${leader}&limit=10000`,
          { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}` } }
        );
        if (res.ok) rows = await res.json();
        else available = false; // query rejected / Supabase down
      } catch (e) { console.error("[creator-earnings] supabase error:", e); available = false; }
      // Guardrail: a caller can't earn from their OWN trades (copier === leader).
      rows = rows.filter((r) => String(r.wallet_address || "").toLowerCase() !== leader);
      const earn = creatorEarnings(rows);
      const paidUsd = Number(await env.LAB_STORE.get(`creator:paid:${leader}`)) || 0;
      const pendingUsd = Math.max(0, Math.round((earn.earnedUsd - paidUsd) * 100) / 100);
      const payload = {
        leader, available, ...earn, paidUsd, pendingUsd,
        minPayoutUsd: CREATOR_FEE.minPayoutUsd, claimable: pendingUsd >= CREATOR_FEE.minPayoutUsd,
        note: "Fee-share earned from Nexus agent copies attributed to this caller (source_leader) — round-trip taker fee × the creator share, recomputable from public order data. A commission for being copied, not a P&L or revenue share.",
      };
      await env.LAB_STORE.put(CK, JSON.stringify(payload), { expirationTtl: 300 });
      return json(payload, request);
    }

    // ── POST /creator/claim — claim pending creator fee-share (#1 payout) ─────────
    // walletSig-authed (the caller proves wallet ownership). Records a claim REQUEST for
    // operator settlement (USDC on Arbitrum from the treasury/broker pool) — deliberately
    // NOT an automated on-chain send here: paying out real funds is a money path that
    // gets a funded payout wallet + a co-test, never a blind auto-transfer. Idempotent-ish
    // via a short lock; the operator marks it paid (bumps creator:paid) on settlement.
    if (parts[0] === "creator" && parts[1] === "claim" && request.method === "POST") {
      let body = {}; try { body = await request.json(); } catch { /* ignore */ }
      const who = await sessionOrV1Caller(env, body, { recover: recoverEthAddress, v1Error: { error: "walletSig_required", hint: "Claim requires a 24h trading session (`session` + walletAddress) or walletSig = sign_message('nexus-trading-key-v1')." } });
      if (!who.ok) return json(who.body, request, who.status);
      const caller = who.wallet;
      const leader = caller.toLowerCase();
      if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return json({ error: "unavailable" }, request, 503);
      let rows = [];
      try {
        const res = await fetch(`${env.SUPABASE_URL}/rest/v1/agent_trades?select=entry_price,qty,symbol,wallet_address&source_leader=ilike.${leader}&limit=10000`,
          { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}` } });
        if (res.ok) rows = await res.json();
      } catch { /* treat as 0 */ }
      rows = rows.filter((r) => String(r.wallet_address || "").toLowerCase() !== leader);
      const earned = creatorEarnings(rows).earnedUsd;
      const paid = Number(await env.LAB_STORE.get(`creator:paid:${leader}`)) || 0;
      const pending = Math.max(0, Math.round((earned - paid) * 100) / 100);
      if (pending < CREATOR_FEE.minPayoutUsd) return json({ error: "below_min", pendingUsd: pending, minPayoutUsd: CREATOR_FEE.minPayoutUsd }, request, 400);
      // Record the claim request (dedupe re-submits within the window).
      const reqKey = `creator:claim_req:${leader}`;
      const existing = JSON.parse((await env.LAB_STORE.get(reqKey)) || "null");
      if (existing && existing.status === "pending") return json({ ok: true, status: "pending", amountUsd: existing.amountUsd, note: "A claim is already queued — you'll be paid to your wallet in USDC on Arbitrum shortly." }, request);
      await env.LAB_STORE.put(reqKey, JSON.stringify({ amountUsd: pending, wallet: leader, ts: Date.now(), status: "pending" }), { expirationTtl: 30 * 86400 });
      return json({ ok: true, status: "queued", amountUsd: pending, note: "Claim submitted — you'll be paid to your wallet in USDC on Arbitrum. A commission for calls people copied." }, request);
    }

    // ── /signals/house — the systematic house track record (seeds the caller board) ──
    // GET (?)= DRY preview: the calls that WOULD post right now, no write (safe, derived
    // from the public board). POST = actually publish, gated by the HOUSE_SIGNALS_ADMIN
    // secret so only the operator can force one; normal cadence is the hourly cron (which
    // only runs when HOUSE_SIGNALS_ENABLED="true"). Whole feature is DARK until configured.
    if (parts[0] === "signals" && parts[1] === "house") {
      if (request.method === "GET") {
        return json({ ...(await generateHouseCalls(env, { dryRun: true })), enabled: env.HOUSE_SIGNALS_ENABLED === "true", lastRun: await readHouseRun(env, "house") }, request);
      }
      if (request.method === "POST") {
        const admin = String(env.HOUSE_SIGNALS_ADMIN || "");
        let body = {}; try { body = await request.json(); } catch { /* ignore */ }
        if (!admin || body.secret !== admin) return json({ error: "unauthorized" }, request, 401);
        return json(await generateHouseCalls(env, { dryRun: false, max: Number(body.max) || 1 }), request);
      }
      return new Response("method not allowed", { status: 405 });
    }

    // ── /signals/catalyst-house — the Catalyst Read's OWN track record (roadmap #3) ──
    // Same shape as /signals/house: GET = DRY preview of the catalyst calls that WOULD post
    // (no write), POST = publish (HOUSE_SIGNALS_ADMIN-gated). Cron cadence is hourly, gated by
    // HOUSE_SIGNALS_ENABLED="true" AND HOUSE_CATALYST_ADDRESS being set. DARK until configured.
    if (parts[0] === "signals" && parts[1] === "catalyst-house") {
      if (request.method === "GET") {
        return json({ ...(await generateCatalystHouseCalls(env, { dryRun: true })), enabled: env.HOUSE_SIGNALS_ENABLED === "true" && !!env.HOUSE_CATALYST_ADDRESS, lastRun: await readHouseRun(env, "catalyst-house") }, request);
      }
      if (request.method === "POST") {
        const admin = String(env.HOUSE_SIGNALS_ADMIN || "");
        let body = {}; try { body = await request.json(); } catch { /* ignore */ }
        if (!admin || body.secret !== admin) return json({ error: "unauthorized" }, request, 401);
        return json(await generateCatalystHouseCalls(env, { dryRun: false, max: Number(body.max) || 2 }), request);
      }
      return new Response("method not allowed", { status: 405 });
    }

    // ── /intel/mispriced — the funding-edge board (price every market, show the gap) ──
    // Borrowed framing (Quotient): don't just list calls — price every market and surface
    // where it diverges from fair. Reads ONE Orderly public-futures snapshot (all symbols),
    // annualizes each funding rate into a comparable edge %/yr (the crowd's mispricing made
    // explicit), and marks the extreme tail MISPRICED · WATCHING. Pure market data, no auth,
    // fail-soft. KV-cached 180s so the board is cheap under the Lab's polling. The
    // caller-consensus companion is /theses/consensus, merged client-side — kept separate so
    // this stays a fast public read.
    if (parts[0] === "intel" && parts[1] === "mispriced" && request.method === "GET") {
      const CACHE_KEY = "intel:mispriced:v1", TTL_MS = 180 * 1000;
      // Outage copy, kept 2h. ONLY this route's fallback reads it: CACHE_KEY also feeds house calls
      // (entry = the board's mark), per-coin cards and the positioning stat, which must never
      // silently see a 2h-old board — so that key keeps its 10-min life.
      const LAST_GOOD_KEY = "intel:mispriced:lastgood";
      const respond = (payload) => new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=120", ...cors(request) },
      });
      let lastGood = null;
      try {
        const cached = await env.LAB_STORE.get(CACHE_KEY);
        if (cached) {
          const c = JSON.parse(cached);
          if (c && (Date.now() - (c.asOfMs || 0)) < TTL_MS) return respond(c);
          lastGood = c; // past 180s but still in KV (≤10 min) — the fallback if the fresh read fails
        }
      } catch { /* cache miss → recompute */ }
      // No fresh board: serve the freshest held copy ≤2h old, marked stale (staleBoardFallback),
      // else the empty fail-soft answer. Never re-cached, never edge-cached, so the next request
      // still tries fresh.
      const lastGoodOr = async (empty) => {
        let older = null;
        try { const raw = await env.LAB_STORE.get(LAST_GOOD_KEY); if (raw) older = JSON.parse(raw); } catch { /* none */ }
        return json(staleBoardFallback([lastGood, older]) || empty, request);
      };
      try {
        // All-markets snapshot via the shared proxy-first helper (see fetchAllFutures). The direct
        // api-evm path intermittently served an HTML 403 to header-light Worker fetches and dumped
        // the WHOLE board empty ("No liquid markets"); the proxy is cached and IP-reliable, with the
        // direct call as fallback. Fail-soft WITHOUT caching so the very next request retries fresh
        // (never pin an empty board for the cache TTL).
        const { rows, why } = await fetchAllFuturesDetailed();
        // Both paths fail together in bursts (Sept 27: ~30 min of empty boards, past the 10-min cache).
        // `why` names the cause (rate_limited 429 / challenge 403 / …) so a curl of this route says it.
        if (!rows.length) return lastGoodOr({ asOf: new Date().toISOString(), scanned: 0, mispricedCount: 0, markets: [], error: `futures unavailable (${why})` });
        const board = mispricedBoard(rows);

        // Self-awareness: enrich each FLAGGED market with whether fading it has
        // HISTORICALLY paid, then rank proven-edge first and traps last. Reversion is
        // built from Orderly's PUBLIC funding-rate history + 1h price candles (available
        // for EVERY market), so this works on long-tail markets too — not just the core
        // symbols we record oi:hist for. Bounded: only the flagged few fetch; cached 180s.
        const nowS = Math.floor(Date.now() / 1000);
        const fromS = nowS - 45 * 86400;
        const flagged = board.markets.filter((m) => m.status === "MISPRICED");
        // Paced: 2 Orderly reads per flagged market, ≤ORDERLY_CONCURRENCY markets in flight (was one
        // Promise.all — 2×flagged requests at once, enough alone to trip the 10 req/s per-IP limit).
        await mapLimit(flagged, ORDERLY_CONCURRENCY, async (m) => {
          // ── THE ONE PIERCE (Grok #1) — stamped from oi:hist INDEPENDENTLY of the reversion
          // fetch, so an Orderly fetch failure can NEVER clear stretched/verdict. (It did: when
          // funding_rate_history/tv-history 403'd for a symbol, the whole row fell to the catch →
          // stretched:null · WATCH, while /signals still read FADE off the same oi:hist. The pierce
          // must not depend on a fetch that can fail.) SAME source + test as /signals
          // (computeSignalRows → fundingStretched → readVerdict). Public funding is only a fallback
          // for long-tail names oi:hist doesn't record — filled in from the reversion fetch below.
          let fvals = [];
          try { const oh = await (env.NEXUS_AGENT || env.LAB_STORE).get(`oi:hist:${m.symbol}`); if (oh) fvals = (JSON.parse(oh) || []).map((h) => Number(h.funding)).filter(Number.isFinite); } catch { /* public fallback below */ }
          // The board REVERSION object (→ edgeQuality) — its own try, so a fetch failure nulls ONLY
          // the reversion, never the pierce. Also yields the public-funding pierce fallback.
          try {
            const [fh, ph] = await Promise.all([
              orderlyGet(`https://api-evm.orderly.org/v1/public/funding_rate_history?symbol=${m.symbol}&page=1&size=100`),
              orderlyGet(`https://api-evm.orderly.org/tv/history?symbol=${m.symbol}&resolution=60&from=${fromS}&to=${nowS}`).catch(() => null), // price is optional (as before)
            ]);
            const rows = fh?.data?.rows || [];
            const series = mergeFundingPrice(rows, (ph && ph.s === "ok" && Array.isArray(ph.t)) ? { t: ph.t, c: ph.c } : null);
            const rev = fundingReversion(series);
            m.reversion = rev ? { revertedPct: rev.revertedPct, avgReversionPct: rev.avgReversionPct, samples: rev.samples, horizonDays: rev.horizonDays } : null;
            if (fvals.length < 8) fvals = rows.map((r) => Number(r.funding_rate)).filter(Number.isFinite);
          } catch { m.reversion = null; }
          // Pierce + verdict ALWAYS stamped (oi:hist-first), regardless of the reversion fetch.
          m.stretched = fundingStretched(fvals);
          m.verdict = readVerdict(m.direction, m.stretched, m.fundingAnnualPct);
          m.edgeQuality = edgeQuality(m.reversion);
        });
        flagged.sort((a, b) => (EDGE_QUALITY_RANK[a.edgeQuality.tier] - EDGE_QUALITY_RANK[b.edgeQuality.tier]) || (b.edge - a.edge));
        board.markets = [...flagged, ...board.markets.filter((m) => m.status !== "MISPRICED")];

        // Smart-money lens: attach each market's sharp-capital consensus (which side the
        // graded top Orderly traders actually sit, + the long/short split) from the KV the
        // /smart/board build maintains. This is the SYNTHESIS input — funding = the crowd
        // (fade it), smartMoney = the real money (ride with it); when they disagree, that
        // tension is the read. One cheap KV get; fail-soft null so the row simply hides when
        // we have no read. Rides the board's 180s cache.
        try {
          const smRaw = await (env.NEXUS_AGENT || env.LAB_STORE).get("sm:consensus");
          const sm = smRaw ? JSON.parse(smRaw) : {};
          for (const m of board.markets) {
            const s = sm[m.coin];
            if (s && s.side) m.smartMoney = { side: s.side, count: s.count || 0, long: s.long ?? null, short: s.short ?? null };
          }
        } catch { /* no smart-money read → markets carry no smartMoney (row hides) */ }

        const payload = {
          asOf: new Date().toISOString(), asOfMs: Date.now(), ...board,
          criteria: { note: "Funding annualized (per-8h × 1095) = the crowd's mispricing. Positive funding ⇒ book lopsided LONG ⇒ fade edge is SHORT (and vice-versa). |edge| ≥ 12%/yr on ≥ $50k OI ⇒ MISPRICED · WATCHING. Flagged markets carry an edgeQuality from whether fading them has HISTORICALLY reverted (PROVEN = ≥55% AND a coin flip can't explain it, one-sided p ≤ 0.05 / TRAP ≤42% / MIXED / UNPROVEN=no recorded history); ranked proven-first, traps last. Not advice — a mean-reversion lens that says when the fade has paid and when it hasn't." },
        };
        try { await env.LAB_STORE.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: 600 }); } catch { /* cache write best-effort */ }
        try { await env.LAB_STORE.put(LAST_GOOD_KEY, JSON.stringify(payload), { expirationTtl: 7200 }); } catch { /* best-effort */ }
        return respond(payload);
      } catch (e) {
        // Fail-soft: the last good board if one is held, else 200 with an empty board so the Lab
        // renders "unavailable", not an error.
        return lastGoodOr({ asOf: new Date().toISOString(), scanned: 0, mispricedCount: 0, markets: [], error: logError("intel-mispriced", e) });
      }
    }

    // ── /intel/positioning/:coin — the funding story-line + reversion proof stat ──
    // Powers the Mispriced Board DETAIL view (tier 2). Reads the brain's hourly
    // oi:hist:{symbol} series ({t,price,funding}) — the ONLY funding history we have
    // (Orderly exposes none) — and returns (1) a compact funding series for the
    // two-pole story-line and (2) fundingReversion: "the last N times funding ran this
    // hot, what did price do over the next ~3 days". Only the core + watchlisted
    // symbols accumulate history, so long-tail coins return empty (the UI hides the
    // line + stat rather than faking them). Public, fail-soft, edge-cached 5 min.
    if (parts[0] === "intel" && parts[1] === "positioning" && parts[2] && request.method === "GET") {
      const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
      const coin = String(parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "");
      const symbol = `PERP_${coin}_USDC`;
      let hist = [];
      try { const raw = await AGENT_KV.get(`oi:hist:${symbol}`); hist = raw ? JSON.parse(raw) : []; } catch { /* absent → empty */ }
      // story-line: last ~180 hourly points, minimal payload ({t, f}).
      let points = hist.slice(-180)
        .map((p) => ({ t: p.t, f: Number(p.funding) }))
        .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.f));
      let source = points.length >= 12 ? "recorded" : "orderly-public";

      // ── ONE reversion clock (Grok) ────────────────────────────────────────────────
      // The reversion STAT (and its edgeQuality tier) is the number the card, scanner,
      // ticket-verdict, Quick Call AND this ticket all cite — so it must be the SAME
      // computation everywhere. It forked because this endpoint used the recorded oi:hist
      // reversion for core coins while the mispriced board used Orderly's PUBLIC funding
      // history (SOL read 63%/n8 here vs 80%/n5 on the card). Fix: the STAT always comes from
      // the board's object — fast-path reuse the board's cached row so it's byte-identical,
      // else recompute by the board's own method. The chart POINTS still prefer the richer
      // recorded oi:hist story-line; only the STAT is unified.
      let reversion = null, eq = null;
      try {
        const cached = await env.LAB_STORE.get("intel:mispriced:v1");
        if (cached) {
          const mk = (JSON.parse(cached)?.markets || []).find((x) => String(x.coin).toUpperCase() === coin);
          if (mk && mk.reversion) { reversion = mk.reversion; eq = mk.edgeQuality || null; source += "+board"; }
        }
      } catch { /* fall through to recompute */ }

      // Recompute from public funding history when the board cache had no row for this coin
      // (not flagged / cache cold), OR when we still need public points for the story-line.
      if (!reversion || points.length < 12) {
        try {
          const nowS = Math.floor(Date.now() / 1000), fromS = nowS - 45 * 86400;
          const [fh, ph] = await Promise.all([
            fetch(`https://api-evm.orderly.org/v1/public/funding_rate_history?symbol=${symbol}&page=1&size=100`, { headers: { "User-Agent": "Mozilla/5.0", "Accept": "application/json" } }).then((r) => r.json()),
            fetch(`https://api-evm.orderly.org/tv/history?symbol=${symbol}&resolution=60&from=${fromS}&to=${nowS}`).then((r) => r.json()),
          ]);
          const rows = fh?.data?.rows || [];
          if (!reversion) {
            const rev = fundingReversion(mergeFundingPrice(rows, (ph && ph.s === "ok" && Array.isArray(ph.t)) ? { t: ph.t, c: ph.c } : null));
            if (rev) { reversion = rev; eq = edgeQuality(rev); }   // same method as the board
          }
          if (points.length < 12) {
            const fpts = rows
              .map((r) => ({ t: Number(r.funding_rate_timestamp), f: Number(r.funding_rate) }))
              .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.f))
              .sort((a, b) => a.t - b.t);
            if (fpts.length >= 8) { points = fpts.slice(-180); source = source.startsWith("recorded") ? "orderly-public" : source; }
          }
        } catch { /* keep what we have */ }
      }
      if (!eq && reversion) eq = edgeQuality(reversion);
      return new Response(JSON.stringify({
        coin, symbol, points, reversion, edgeQuality: eq, source,
        note: "Funding story-line from recorded hourly history (core symbols) or Orderly public funding-rate history (all markets). Reversion = how price moved AGAINST the crowd over the next ~3 days the last times funding was this extreme — the SAME series the mispriced board / card cite (one clock).",
      }), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300", ...cors(request) } });
    }

    // ── GET /intel/forecast-history/:coin — read-only forecast:hist (forecastHist.mjs), for B's count-only power check.
    if (parts[0] === "intel" && parts[1] === "forecast-history" && request.method === "GET") {
      const coin = marketCoin(parts[2]);
      if (!coin) return json({ error: "coin required — GET /intel/forecast-history/BTC" }, request, 400);
      let rows = [];
      try { const raw = await (env.NEXUS_AGENT || env.LAB_STORE).get(FORECAST_HIST_PREFIX + coin); rows = raw ? JSON.parse(raw) : []; } catch { rows = []; }
      return json({ coin, rows, count: rows.length, from: rows[0]?.t ?? null, note: "Recording only (lens read B, not registered). Nothing grades or trades it." }, request);
    }

    // ── GET /intel/okx-oi[/:coin] — read-only okxoi:hist (okxOi.mjs): OKX's hourly open interest.
    {
      const okxOiRes = await handleOkxOi(parts, request, env);
      if (okxOiRes) return okxOiRes;
    }

    // ── GET /intel/basis-coverage — how complete basis:hist is over the last 24 hours (basisRecorder.mjs).
    {
      const basisRes = await handleBasisCoverage(parts, request, env);
      if (basisRes) return basisRes;
    }

    // ── GET /intel/stablecoin-history — read-only stable:hist (stableHist.mjs): total USD stablecoin supply, daily.
    if (parts[0] === "intel" && parts[1] === "stablecoin-history" && parts.length === 2 && request.method === "GET") {
      let s = null;
      try { s = JSON.parse((await (env.NEXUS_AGENT || env.LAB_STORE).get(STABLE_HIST_KEY)) || "null"); } catch { s = null; }
      const rows = Array.isArray(s?.rows) ? s.rows : [];
      return json({ rows, count: rows.length, from: rows[0]?.t ?? null, last: rows.at(-1)?.t ?? null, readAt: s?.readAt ?? null, source: s?.source ?? null,
        note: "Recording only (DefiLlama, USD-pegged total). Nothing grades, trades or gates on it." }, request);
    }

    // ── /intel/forecasts[/:coin] — the prediction-market lens (Forecast Divergence) ──
    // Quotient-informed sibling of /intel/mispriced: reads the FORECASTING crowd, not
    // the funding crowd. Pulls Polymarket's liquid crypto markets, joins each to our
    // tape (mark + funding from ONE Orderly public-futures snapshot), and on price-target
    // markets flags where the forecast DIRECTION disagrees with positioning — a divergence
    // worth a GRADED thesis. We never invent a fair probability (Q's model is their moat).
    // Public, fail-soft, KV-cached 5 min. Polymarket's gamma API is public + serves
    // datacenter IPs (verified), so the Worker fetch works where CoinGecko/rss2json don't.
    if (parts[0] === "intel" && parts[1] === "forecasts" && request.method === "GET") {
      const coin = parts[2] ? String(parts[2]).toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "") : null;
      const CACHE_KEY = FORECASTS_CACHE_KEY, TTL_MS = 300 * 1000;
      const respond = (payload) => new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=180", ...cors(request) },
      });
      // Board is computed for ALL assets once, cached, then optionally coin-filtered on read.
      const filterCoin = (board) => coin
        ? { ...board, markets: board.markets.filter((m) => m.coin === coin), divergentCount: board.markets.filter((m) => m.coin === coin && m.divergence).length }
        : board;
      try {
        const cached = await env.LAB_STORE.get(CACHE_KEY);
        if (cached) {
          const c = JSON.parse(cached);
          if (c && (Date.now() - (c.asOfMs || 0)) < TTL_MS) return respond(filterCoin(c));
        }
      } catch { /* cache miss → recompute */ }
      try {
        const [gamma, futRows] = await Promise.all([
          // Active crypto markets, deepest first. tag_id=21 = Polymarket's Crypto tag
          // (verified); order=volumeNum surfaces the liquid price-target markets. Our own
          // asset regex is the real filter, so a tag drift still yields correct input.
          readGamma(["https://gamma-api.polymarket.com/markets?closed=false&active=true&limit=200&order=volumeNum&ascending=false&tag_id=21"]),
          fetchAllFutures(), // proxy-first — direct api-evm was 403/rate-limiting → empty divergence board
        ]);
        // Polymarket unread (silent-error sweep 2026-12-06): it used to become an empty board, cached 15 min, read as
        // "no forecasts". Now: the last good board (≤ 24h) marked stale, else an error the Lab already names.
        if (gamma.failed) {
          let last = null;
          try { last = JSON.parse((await env.LAB_STORE.get(FORECASTS_LASTGOOD_KEY)) || "null"); } catch { last = null; }
          if (last && Array.isArray(last.markets)) return respond(filterCoin({ ...last, stale: true, unread: ["polymarket"] }));
          return json({ asOf: new Date().toISOString(), scanned: 0, divergentCount: 0, markets: [], unread: ["polymarket"], error: "polymarket unread" }, request);
        }
        const rows = gamma.rows;
        // Each strike's base rate: how often the coin made that move in that much time over its last year
        // (app/lib/forecastOdds.mjs). One daily-bar read per coin with a price-target market, cached 6h.
        const history = await loadForecastBars(env.LAB_STORE, forecastBarCoins(rows, futRows));
        const board = forecastDivergence(rows, futRows, undefined, { history });
        const payload = {
          asOf: new Date().toISOString(), asOfMs: Date.now(), ...board,
          criteria: { note: "Polymarket forecast probability joined to Orderly funding. For each price-target market, `history` = how often the coin itself made that move in the time left, from each start day of its last year (daily bars, overlapping windows: a base rate, not independent samples). The crowd LEANS only when its YES differs from that rate by 10+ points; a DIVERGENCE = that lean against funding's. Not a fair-value oracle and not advice: a prompt to investigate, and to stake a graded thesis on the gap." },
        };
        try { await env.LAB_STORE.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: 900 }); } catch { /* best-effort */ }
        try { await env.LAB_STORE.put(FORECASTS_LASTGOOD_KEY, JSON.stringify(payload), { expirationTtl: 86400 }); } catch { /* best-effort */ }
        return respond(filterCoin(payload));
      } catch (e) {
        // Fail-soft: 200 empty board so the Lab renders "no linked forecasts", not an error.
        return json({ asOf: new Date().toISOString(), scanned: 0, divergentCount: 0, markets: [], error: logError("intel-forecasts", e) }, request);
      }
    }

    // ── /intel/quotient — Quotient's Q-signals (the forecasting desk's fair value) ──
    // Quotient publishes, for liquid prediction markets, a model FAIR VALUE and a
    // convergence signal where fair value diverges from the live venue price. This is
    // the paid, credit-metered sibling of /intel/forecasts (which reads the Polymarket
    // CROWD for free and refuses to invent a probability). Surfaced honestly in the Lab
    // as a prompt to stake a GRADED thesis — never an oracle, never advice.
    // ⚠️ CREDITS: each upstream call spends a Quotient credit, so we cache HARD in shared
    // KV (10-min freshness) — every viewer draws from ONE cached pull, capping upstream
    // calls to ≤~6/hr no matter the traffic. The Lab lens is also collapsed-by-default and
    // lazy-mounted, so nothing here runs until a user actually opens it. Fail-soft: a
    // missing key or an out-of-credits 402 returns 200 with a reason the UI renders calmly.
    if (parts[0] === "intel" && parts[1] === "quotient" && request.method === "GET") {
      const CACHE_KEY = "intel:quotient:v1", TTL_MS = 600 * 1000; // 10-min shared freshness window
      const respond = (payload) => new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=300", ...cors(request) },
      });
      // Not configured yet → 200 so the lens shows "connect Quotient", not an error.
      if (!env.QUOTIENT_API_KEY) {
        return respond({ asOf: new Date().toISOString(), asOfMs: Date.now(), configured: false, ok: false, reason: "not_configured", scanned: 0, signals: [] });
      }
      try {
        const cached = await env.LAB_STORE.get(CACHE_KEY);
        if (cached) { const c = JSON.parse(cached); if (c && (Date.now() - (c.asOfMs || 0)) < TTL_MS) return respond(c); }
      } catch { /* cache miss → recompute */ }
      // min_conviction 1..5 (Quotient's tier gate). Query param wins, else the env default, else 3.
      const minConv = (() => {
        const raw = new URL(request.url).searchParams.get("min_conviction") || env.QUOTIENT_MIN_CONVICTION || "3";
        const v = parseInt(raw, 10);
        return Number.isFinite(v) && v >= 1 && v <= 5 ? v : 3;
      })();
      try {
        const r = await fetch(`https://quotient-api-gateway.onrender.com/api/v1/signals?min_conviction=${minConv}`, {
          headers: { "x-quotient-api-key": env.QUOTIENT_API_KEY, "Accept": "application/json" },
        });
        if (!r.ok) {
          // 402 = out of credits (fund the balance); anything else = upstream hiccup. Cache
          // the empty result briefly so a dry balance doesn't spend a check on every request.
          const reason = r.status === 402 ? "no_credits" : `upstream_${r.status}`;
          const payload = { asOf: new Date().toISOString(), asOfMs: Date.now(), configured: true, ok: false, reason, minConviction: minConv, scanned: 0, signals: [] };
          try { await env.LAB_STORE.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: 120 }); } catch { /* best-effort */ }
          return respond(payload);
        }
        const d = await r.json();
        const board = quotientSignals(Array.isArray(d?.signals) ? d.signals : []);
        const payload = {
          asOf: new Date().toISOString(), asOfMs: Date.now(), configured: true, ok: true, minConviction: minConv, ...board,
          criteria: { note: "Quotient prices a model fair value for liquid prediction markets and flags a convergence signal where fair value diverges from the live venue price. Q's number + Q's conviction, surfaced honestly as a prompt to stake a GRADED thesis — not a fair-value oracle, not advice." },
        };
        try { await env.LAB_STORE.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: 900 }); } catch { /* best-effort */ }
        return respond(payload);
      } catch (e) {
        return respond({ asOf: new Date().toISOString(), asOfMs: Date.now(), configured: true, ok: false, reason: "error", minConviction: minConv, scanned: 0, signals: [], error: logError("intel-quotient", e) });
      }
    }

    // ── /intel/quotient/challenge — hand the client the x402 payment challenge ──
    // Client-pays path (the PRO model): the USER'S wallet pays Quotient per pull, never our
    // credits. To sign, the client needs the current x402 requirements, so we PROBE Quotient
    // for its 402 challenge (`accepts[]` = network/asset/payTo/amount) and pass it through;
    // the client guards + signs it (qpay.ts). We try KEYLESS first (pure x402); if that gives
    // no usable challenge we retry WITH the api key — some gateways only issue the 402 to an
    // IDENTIFIED-but-unfunded account ($0 credits), and it also warms a cold Render dyno. A
    // zero-credit key can't spend credits, so the payment path still governs ("they pay, not
    // us"). Fail-soft + SELF-DIAGNOSING: on a miss we return the upstream status + a short body
    // snippet so the real cause is visible (open the URL in a browser to read it).
    if (parts[0] === "intel" && parts[1] === "quotient" && parts[2] === "challenge" && request.method === "GET") {
      const respondC = (payload) => new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60", ...cors(request) },
      });
      const CK = "intel:quotient:challenge:v1";
      try {
        const cached = await env.LAB_STORE.get(CK);
        if (cached) { const c = JSON.parse(cached); if (c && c.ok && (Date.now() - (c.asOfMs || 0)) < 300 * 1000) return respondC(c); }
      } catch { /* miss → probe */ }
      const QURL = "https://quotient-api-gateway.onrender.com/api/v1/signals?min_conviction=3";
      const attempts = [{ label: "keyless", headers: { "Accept": "application/json" } }];
      if (env.QUOTIENT_API_KEY) attempts.push({ label: "keyed", headers: { "Accept": "application/json", "x-quotient-api-key": env.QUOTIENT_API_KEY } });
      let lastStatus = 0, lastSnippet = "";
      for (const a of attempts) {
        try {
          const r = await fetch(QURL, { headers: a.headers });
          lastStatus = r.status;
          const text = await r.text();
          lastSnippet = text.slice(0, 400);
          let d = null; try { d = JSON.parse(text); } catch { /* non-JSON (cold dyno / html) */ }
          // x402 challenge shape: accepts[] at top level, or nested under an error envelope.
          const accepts = d ? (Array.isArray(d.accepts) ? d.accepts : (Array.isArray(d?.error?.accepts) ? d.error.accepts : null)) : null;
          if (accepts && accepts.length) {
            const payload = { asOfMs: Date.now(), ok: true, x402Version: d.x402Version || d?.error?.x402Version || 1, accepts, via: a.label };
            try { await env.LAB_STORE.put(CK, JSON.stringify(payload), { expirationTtl: 300 }); } catch { /* best-effort */ }
            return respondC(payload);
          }
        } catch (e) { lastSnippet = logError("quotient-challenge", e); }
      }
      return respondC({ asOfMs: Date.now(), ok: false, reason: `no_challenge_${lastStatus}`, upstreamStatus: lastStatus, upstreamSnippet: lastSnippet, accepts: [] });
    }

    // ── POST /intel/quotient — relay the USER'S signed x402 payment → the signals ──
    // The client signs an EIP-3009 USDC authorization (Base) and posts the X-PAYMENT header
    // here; we forward it to Quotient WITHOUT our api key, so the payment (user → Quotient)
    // is what unlocks the data — Nexus spends nothing. We only relay + shape (via the tested
    // quotientSignals), so Quotient's endpoint/shape never touch the browser and there's no
    // custom-header CORS to fight. NOT server-PRO-gated by design: the micro-payment IS the
    // barrier (no free data, and it costs us nothing), so the PRO framing lives in the UI
    // rather than a second wallet signature here. Never cached — each pull is a paid, per-user call.
    if (parts[0] === "intel" && parts[1] === "quotient" && parts.length === 2 && request.method === "POST") {
      const respondP = (payload) => new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors(request) },
      });
      let body = {};
      try { body = await request.json(); } catch { /* {} */ }
      const xPayment = typeof body.xPayment === "string" ? body.xPayment.trim() : "";
      // Base64 header, bounded — reject anything obviously not an x402 payment header.
      if (!xPayment || xPayment.length > 8000 || !/^[A-Za-z0-9+/=_-]+$/.test(xPayment))
        return respondP({ ok: false, reason: "bad_payment" });
      const minConv = (() => {
        const v = parseInt(body.minConviction, 10);
        return Number.isFinite(v) && v >= 1 && v <= 5 ? v : (parseInt(env.QUOTIENT_MIN_CONVICTION, 10) || 3);
      })();
      // Present the user's X-PAYMENT. Try keyless (pure x402) first; if the gateway wants the
      // account identified too, retry with the api key ALONGSIDE the payment — the $0-credit key
      // only identifies; the X-PAYMENT is what settles (the user pays, never our credits).
      const QURL = `https://quotient-api-gateway.onrender.com/api/v1/signals?min_conviction=${minConv}`;
      const attempts = [{ label: "keyless", headers: { "X-PAYMENT": xPayment, "Accept": "application/json" } }];
      if (env.QUOTIENT_API_KEY) attempts.push({ label: "keyed", headers: { "X-PAYMENT": xPayment, "Accept": "application/json", "x-quotient-api-key": env.QUOTIENT_API_KEY } });
      let lastStatus = 0, lastSnippet = "";
      for (const a of attempts) {
        try {
          const r = await fetch(QURL, { headers: a.headers });
          lastStatus = r.status;
          if (r.ok) {
            const d = await r.json().catch(() => null);
            const board = quotientSignals(Array.isArray(d?.signals) ? d.signals : []);
            return respondP({ asOf: new Date().toISOString(), ok: true, minConviction: minConv, paid: true, via: a.label, ...board });
          }
          lastSnippet = (await r.text().catch(() => "")).slice(0, 300);
        } catch (e) { lastSnippet = logError("quotient-relay", e); }
      }
      return respondP({ ok: false, reason: lastStatus === 402 ? "payment_declined" : `upstream_${lastStatus}`, upstreamStatus: lastStatus, upstreamSnippet: lastSnippet });
    }

    // ── /intel/events — the MACRO/EVENTS intelligence corner ─────────────────
    // The execution-layer seam for event traders (the Quotient overlap): pulls the most
    // liquid Polymarket markets, classifies the MACRO/geopolitical ones (Fed, recession,
    // war, elections, crypto policy), and attaches a directional RISK LENS only where the
    // relationship is textbook. Never a fair-value oracle — a prompt to stake a GRADED
    // thesis and execute it on Nexus. Public, fail-soft, KV-cached 5 min.
    // ── /intel/events/history?token= — YES-probability over time (the macro line) ──
    // Proxies Polymarket's public CLOB prices-history for one YES token (probability
    // 0..1 over ~1 month), so Macro Events can draw the crowd's belief as a LINE, not
    // just a snapshot. Server-side (the Worker already reaches Polymarket; avoids any
    // browser CORS question) + KV-cached 5 min. Fail-soft: empty history on any error.
    if (parts[0] === "intel" && parts[1] === "events" && parts[2] === "history" && request.method === "GET") {
      const token = (new URL(request.url).searchParams.get("token") || "").trim();
      const respondH = (payload) => new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=240", ...cors(request) },
      });
      if (!/^[0-9]{1,80}$/.test(token)) return respondH({ token: null, history: [] });
      const CK = `intel:evhist:${token}`;
      try {
        const cached = await env.LAB_STORE.get(CK);
        if (cached) { const c = JSON.parse(cached); if (c && (Date.now() - (c.asOfMs || 0)) < 300 * 1000) return respondH(c); }
      } catch { /* recompute */ }
      try {
        const r = await fetch(`https://clob.polymarket.com/prices-history?market=${token}&interval=1m&fidelity=360`, {
          headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36", "Accept": "application/json" },
        });
        const j = await r.json();
        const history = (Array.isArray(j?.history) ? j.history : [])
          .map((h) => ({ t: Number(h.t) * 1000, p: Number(h.p) }))
          .filter((h) => Number.isFinite(h.t) && Number.isFinite(h.p));
        const payload = { token, history, asOfMs: Date.now() };
        try { await env.LAB_STORE.put(CK, JSON.stringify(payload), { expirationTtl: 900 }); } catch { /* best-effort */ }
        return respondH(payload);
      } catch (e) {
        return respondH({ token, history: [], error: logError("intel-events-history", e) });
      }
    }

    if (parts[0] === "intel" && parts[1] === "events" && request.method === "GET") {
      const CACHE_KEY = "intel:events:v5", TTL_MS = 300 * 1000;
      const respond = (payload) => new Response(JSON.stringify(payload), {
        headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=180", ...cors(request) },
      });
      try {
        const cached = await env.LAB_STORE.get(CACHE_KEY);
        if (cached) {
          const c = JSON.parse(cached);
          if (c && (Date.now() - (c.asOfMs || 0)) < TTL_MS) return respond(c);
        }
      } catch { /* cache miss → recompute */ }
      try {
        // The gamma API caps limit at 100, so PAGINATE by offset to reach the near-term
        // Fed/CPI/recession markets that aren't in the top-100 by lifetime volume. No tag
        // filter — the classifier is the real filter (a tag drift can't break it).
        // Failed pages are counted (polymarketGamma.mjs): all failed = the error below; some = named, not cached.
        const gamma = await readGamma([0, 100, 200, 300].map((off) => `https://gamma-api.polymarket.com/markets?closed=false&active=true&limit=100&offset=${off}&order=volumeNum&ascending=false`));
        if (gamma.failed === gamma.total) throw new Error("polymarket unread (every page failed)");
        const rows = gamma.rows;
        const board = macroEvents(rows);
        const payload = {
          asOf: new Date().toISOString(), asOfMs: Date.now(), ...board, ...(gammaUnread(gamma) ? { unread: [gammaUnread(gamma)] } : {}),
          criteria: { note: "Liquid Polymarket macro/geopolitical markets, classified by category with a directional RISK LENS only where the macro relationship is textbook (rate cut → risk-on, war → risk-off). NOT a fair-value oracle and NOT advice — the crowd probability + lens are a starting point to stake a GRADED thesis and execute it on Nexus." },
        };
        if (!payload.unread) { try { await env.LAB_STORE.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: 900 }); } catch { /* best-effort */ } }
        return respond(payload);
      } catch (e) {
        return json({ asOf: new Date().toISOString(), scanned: 0, count: 0, events: [], unread: ["polymarket"], error: logError("intel-events", e) }, request);
      }
    }

    // ── GET /intel/catalysts-board — world events → tradeable Nexus markets ───────
    // The Catalyst Read: liquid Polymarket macro/geopolitical events, classified with a
    // risk lens, mapped to the LISTED markets they move here (BTC/SPX/NAS + crude CL for
    // oil-region geopolitics — e.g. Hormuz de-escalation → short crude). Crowd probability
    // says how priced it is. A setup to stake a graded thesis, never a signal. Cached 15m.
    if (parts[0] === "intel" && parts[1] === "catalysts-board" && request.method === "GET") {
      const CACHE_KEY = "intel:catalystboard:v1";
      try { const c = await env.LAB_STORE.get(CACHE_KEY); if (c) return json(JSON.parse(c), request); } catch { /* recompute */ }
      try {
        // Roadmap #3: buildCatalystBoard attaches a gradeable thesis (the ONE grader's schema)
        // to every impact, so a catalyst is a one-click GRADED call and both producers share
        // one grader in R. Shared with the catalyst house-call generator so they never drift.
        const out = await buildCatalystBoard(env);
        // A board missing Polymarket pages is served (named in `unread`) but not cached, so the next read retries.
        if (!out.unread?.length) { try { await env.LAB_STORE.put(CACHE_KEY, JSON.stringify(out), { expirationTtl: 900 }); } catch { /* best-effort */ } }
        return json(out, request);
      } catch (e) {
        return json({ asOf: new Date().toISOString(), count: 0, catalysts: [], unread: ["polymarket"], error: logError("intel-catalysts-board", e) }, request);
      }
    }

    // NB: news aggregation is CLIENT-side (app/pages/lab/MarketIntel.tsx) on purpose —
    // rss2json blocks Cloudflare Worker IPs, so a server-side /intel/news returns 0.
    // (Same reason /intel/catalysts comes back empty in prod — a known limitation.)

    // ── POST /upload/chart — host a chart image pasted from the clipboard ─────
    // Extends paste-to-fill: instead of hunting for a hosted URL, the trader pastes a
    // TradingView screenshot and we store it in KV + return a URL that chartImageSrc's
    // allowlist accepts (og.nexustradinglabs.com). Image-only + size-capped to bound
    // abuse; served immutably by GET /chart-img/:id below.
    if (parts[0] === "upload" && parts[1] === "chart" && request.method === "POST") {
      const ct = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      const ALLOWED = ["image/png", "image/jpeg", "image/webp", "image/gif"];
      if (!ALLOWED.includes(ct)) return json({ error: "unsupported type — png/jpeg/webp/gif only" }, request, 415);
      // Guard: per-IP hourly rate limit (KV counter, ~atomic enough for abuse control)
      // so an open upload endpoint can't be used to fill storage. Frictionless — no
      // signing prompt on every paste.
      const ip = request.headers.get("CF-Connecting-IP") || "unknown";
      const rlKey = `chartrl:${ip}:${Math.floor(Date.now() / 3_600_000)}`;
      const cnt = parseInt((await env.LAB_STORE.get(rlKey)) || "0", 10) || 0;
      if (cnt >= 30) return json({ error: "rate limit — too many uploads this hour" }, request, 429);
      const buf = await request.arrayBuffer();
      if (!buf.byteLength) return json({ error: "empty body" }, request, 400);
      if (buf.byteLength > 2 * 1024 * 1024) return json({ error: "image too large — 2MB max" }, request, 413);
      const id = crypto.randomUUID().replace(/-/g, "");
      await env.LAB_STORE.put(`chartimg:${id}`, buf, { metadata: { ct } });
      await env.LAB_STORE.put(rlKey, String(cnt + 1), { expirationTtl: 3600 });
      return json({ url: `https://og.nexustradinglabs.com/chart-img/${id}` }, request);
    }

    // ── GET /chart-img/:id — serve a pasted chart image ──────────────────────
    if (parts[0] === "chart-img" && parts[1] && request.method === "GET") {
      const rec = await env.LAB_STORE.getWithMetadata(`chartimg:${parts[1]}`, { type: "arrayBuffer" });
      if (!rec || !rec.value) return json({ error: "not found" }, request, 404);
      const ct = (rec.metadata && rec.metadata.ct) || "image/png";
      return new Response(rec.value, { headers: { "Content-Type": ct, "Cache-Control": "public, max-age=31536000, immutable", ...cors(request) } });
    }

    // ── /funding-rate — current funding rate for a symbol ────────────────────
    // Public endpoint, no auth. Returns current funding rate + next funding time.
    if (parts[0] === "funding-rate" && request.method === "GET") {
      const frSym = new URL(request.url).searchParams.get("symbol") || "";
      if (!frSym) return json({ error: "symbol required — GET /funding-rate?symbol=BTC" }, request, 400);
      const symMap2 = { BTC:"PERP_BTC_USDC", ETH:"PERP_ETH_USDC", SOL:"PERP_SOL_USDC", ARB:"PERP_ARB_USDC", LINK:"PERP_LINK_USDC", WIF:"PERP_WIF_USDC", HYPE:"PERP_HYPE_USDC", XMR:"PERP_XMR_USDC" };
      const frFull = symMap2[frSym.toUpperCase()] || (frSym.toUpperCase().startsWith("PERP_") ? frSym.toUpperCase() : "PERP_" + frSym.toUpperCase() + "_USDC");
      try {
        const frRes  = await fetch(`https://api-evm.orderly.org/v1/public/funding_rate/${frFull}`);
        const frData = await frRes.json();
        if (!frData?.data) return json({ error: "symbol not found or no funding data", symbol: frFull }, request, 404);
        const fd = frData.data;
        return json({
          symbol: frFull,
          fundingRate: fd.last_funding_rate,         // annualized rate as decimal (e.g. 0.0001 = 0.01%)
          fundingRatePct: (fd.last_funding_rate * 100).toFixed(6) + "%",
          nextFundingTime: fd.next_funding_time,     // unix ms
          estFundingRate: fd.est_funding_rate,
        }, request);
      } catch (e) {
        logError("funding-rate-fetch-failed", e); return json({ error: "funding rate fetch failed" }, request, 500);
      }
    }

    // ── /24h-stats — 24h volume, OI, price stats for a symbol ───────────────
    // Public endpoint, no auth.
    if ((parts[0] === "24h-stats" || parts[0] === "stats") && request.method === "GET") {
      const stSym = new URL(request.url).searchParams.get("symbol") || "";
      if (!stSym) return json({ error: "symbol required — GET /24h-stats?symbol=BTC" }, request, 400);
      const symMap3 = { BTC:"PERP_BTC_USDC", ETH:"PERP_ETH_USDC", SOL:"PERP_SOL_USDC", ARB:"PERP_ARB_USDC", LINK:"PERP_LINK_USDC", WIF:"PERP_WIF_USDC", HYPE:"PERP_HYPE_USDC", XMR:"PERP_XMR_USDC" };
      const stFull = symMap3[stSym.toUpperCase()] || (stSym.toUpperCase().startsWith("PERP_") ? stSym.toUpperCase() : "PERP_" + stSym.toUpperCase() + "_USDC");
      try {
        const stRes  = await fetch(`https://api-evm.orderly.org/v1/public/futures/${stFull}`);
        const stData = await stRes.json();
        if (!stData?.data) return json({ error: "symbol not found", symbol: stFull }, request, 404);
        const sd = stData.data;
        return json({
          symbol: stFull,
          markPrice: sd.mark_price,
          indexPrice: sd.index_price,
          lastPrice: sd.last_price,
          change24h: sd.change,                      // % price change 24h
          high24h: sd["24h_high"] || sd.high,
          low24h: sd["24h_low"] || sd.low,
          volume24h: sd.volume,                      // USDC volume
          openInterest: sd.open_interest,
          fundingRate: sd.last_funding_rate,
          nextFundingTime: sd.next_funding_time,
        }, request);
      } catch (e) {
        logError("stats-fetch-failed", e); return json({ error: "stats fetch failed" }, request, 500);
      }
    }

    // ── /order-history — recent filled/cancelled orders ──────────────────────
    // POST { walletAddress, walletSig, symbol?, limit? }
    // Returns last N orders (default 20, max 100). Requires walletSig auth.
    if (parts[0] === "order-history" && request.method === "POST") {
      let ohbody; try { ohbody = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { walletAddress: ohwa, walletSig: ohws, symbol: ohsym, limit: ohlim } = ohbody;
      let ohrec, ohsk;
      if (wantsV2(ohbody)) {
        const v2 = await v2Signer(env, ohbody); // auth v2: session + the stored random key
        if (!v2.ok) return json(v2.body, request, v2.status);
        ohrec = { accountId: v2.accountId, orderlyKey: v2.orderlyKey }; ohsk = v2.signingKey;
      } else {
        if (!ohwa || !ohws) return json({ error: "walletSig_required", hint: "POST { walletAddress, walletSig, symbol?, limit? }" }, request, 401);
        const ohNorm = ohwa.toLowerCase().trim();
        const ohRaw  = await env.LAB_STORE.get("user:" + ohNorm);
        if (!ohRaw) return json({ error: "wallet_not_registered" }, request, 401);
        ohrec  = JSON.parse(ohRaw);
        const OHHDR  = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
        const ohhex  = ohws.startsWith("0x") ? ohws.slice(2) : ohws;
        const ohseed = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(ohhex.match(/.{1,2}/g).map(b => parseInt(b, 16)))));
        const ohpk8  = new Uint8Array(48); ohpk8.set(OHHDR, 0); ohpk8.set(ohseed, 16);
        ohsk   = await crypto.subtle.importKey("pkcs8", ohpk8, { name: "Ed25519" }, false, ["sign"]);
      }
      const ohsign = async (method, path) => {
        const ts  = Date.now();
        const msg = new TextEncoder().encode(ts + method + path);
        const s   = new Uint8Array(await crypto.subtle.sign("Ed25519", ohsk, msg));
        const b64 = btoa(String.fromCharCode(...s)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
        return { "orderly-timestamp": String(ts), "orderly-account-id": ohrec.accountId, "orderly-key": ohrec.orderlyKey, "orderly-signature": b64 };
      };
      const pageSize = Math.min(Number(ohlim) || 20, 100);
      const symParam = ohsym ? `&symbol=${ohsym.toUpperCase().startsWith("PERP_") ? ohsym.toUpperCase() : "PERP_" + ohsym.toUpperCase() + "_USDC"}` : "";
      const ohPath   = `/v1/orders?size=${pageSize}&page=1${symParam}`;
      const ohHdrs   = await ohsign("GET", ohPath);
      const ohRes    = await fetch("https://api-evm.orderly.org" + ohPath, { headers: ohHdrs });
      // A refused read is an error, never an empty list (routes-account.mjs orderHistoryResult).
      const ohOut    = orderHistoryResult(ohRes.status, await ohRes.text());
      return json(ohOut.body, request, ohOut.status);
    }

    // ── /cancel — cancel an open (unfilled) order ────────────────────────────
    // POST { walletAddress, walletSig, orderId, symbol }
    // orderId from the original /trade response raw.data.order_id
    if (parts[0] === "cancel" && request.method === "POST") {
      let cbody; try { cbody = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { walletAddress: cwa, walletSig: cws, orderId: coid, symbol: csym } = cbody;
      if (!coid) return json({ error: "orderId required" }, request, 400);
      let curec, csk;
      if (wantsV2(cbody)) {
        const v2 = await v2Signer(env, cbody); // auth v2: session + the stored random key
        if (!v2.ok) return json(v2.body, request, v2.status);
        curec = { accountId: v2.accountId, orderlyKey: v2.orderlyKey }; csk = v2.signingKey;
      } else {
        if (!cwa || !cws) return json({ error: "walletSig_required", hint: "POST { walletAddress, walletSig, orderId, symbol }" }, request, 401);
        const cwNorm = cwa.toLowerCase().trim();
        const cuRaw = await env.LAB_STORE.get("user:" + cwNorm);
        if (!cuRaw) return json({ error: "wallet_not_registered" }, request, 401);
        curec = JSON.parse(cuRaw);
        const CPHDR = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
        const chex  = cws.startsWith("0x") ? cws.slice(2) : cws;
        const cseed = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(chex.match(/.{1,2}/g).map(b => parseInt(b, 16)))));
        const cpk8  = new Uint8Array(48); cpk8.set(CPHDR, 0); cpk8.set(cseed, 16);
        csk   = await crypto.subtle.importKey("pkcs8", cpk8, { name: "Ed25519" }, false, ["sign"]);
      }
      const csign = async (method, path, body2) => {
        const ts  = Date.now();
        const bs2 = body2 ? JSON.stringify(body2) : "";
        const msg = new TextEncoder().encode(ts + method + path + bs2);
        const s   = new Uint8Array(await crypto.subtle.sign("Ed25519", csk, msg));
        const b64 = btoa(String.fromCharCode(...s)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
        return { "Content-Type": "application/json", "orderly-timestamp": String(ts), "orderly-account-id": curec.accountId, "orderly-key": curec.orderlyKey, "orderly-signature": b64 };
      };
      const cancelSym = csym ? (csym.toUpperCase().startsWith("PERP_") ? csym.toUpperCase() : "PERP_" + csym.toUpperCase() + "_USDC") : undefined;
      const cancelPath = cancelSym ? `/v1/order?order_id=${coid}&symbol=${cancelSym}` : `/v1/order?order_id=${coid}`;
      const cancelHdrs = await csign("DELETE", cancelPath);
      const cancelRes  = await fetch("https://api-evm.orderly.org" + cancelPath, { method: "DELETE", headers: cancelHdrs });
      const cancelData = await cancelRes.json();
      return json({ ok: cancelData?.success ?? false, orderId: coid, raw: cancelData }, request);
    }

    // ── /order-status — check fill status of a specific order ────────────────
    // POST { walletAddress, walletSig, orderId }
    // Returns order status: NEW, PARTIAL_FILLED, FILLED, CANCELLED, REJECTED
    if (parts[0] === "order-status" && request.method === "POST") {
      let osbody; try { osbody = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { walletAddress: oswa, walletSig: osws, orderId: osoid } = osbody;
      if (!osoid) return json({ error: "orderId required" }, request, 400);
      let osrec, ossk;
      if (wantsV2(osbody)) {
        const v2 = await v2Signer(env, osbody); // auth v2: session + the stored random key
        if (!v2.ok) return json(v2.body, request, v2.status);
        osrec = { accountId: v2.accountId, orderlyKey: v2.orderlyKey }; ossk = v2.signingKey;
      } else {
        if (!oswa || !osws) return json({ error: "walletSig_required", hint: "POST { walletAddress, walletSig, orderId }" }, request, 401);
        const osNorm = oswa.toLowerCase().trim();
        const osRaw  = await env.LAB_STORE.get("user:" + osNorm);
        if (!osRaw) return json({ error: "wallet_not_registered" }, request, 401);
        osrec  = JSON.parse(osRaw);
        const OSPHDR = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
        const oshex  = osws.startsWith("0x") ? osws.slice(2) : osws;
        const osseed = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(oshex.match(/.{1,2}/g).map(b => parseInt(b, 16)))));
        const ospk8  = new Uint8Array(48); ospk8.set(OSPHDR, 0); ospk8.set(osseed, 16);
        ossk   = await crypto.subtle.importKey("pkcs8", ospk8, { name: "Ed25519" }, false, ["sign"]);
      }
      const ossign = async (method, path) => {
        const ts  = Date.now();
        const msg = new TextEncoder().encode(ts + method + path);
        const s   = new Uint8Array(await crypto.subtle.sign("Ed25519", ossk, msg));
        const b64 = btoa(String.fromCharCode(...s)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
        return { "orderly-timestamp": String(ts), "orderly-account-id": osrec.accountId, "orderly-key": osrec.orderlyKey, "orderly-signature": b64 };
      };
      const osPath = `/v1/order/${osoid}`;
      const osHdrs = await ossign("GET", osPath);
      const osRes  = await fetch("https://api-evm.orderly.org" + osPath, { headers: osHdrs });
      const osData = await osRes.json();
      if (!osData?.data) return json({ error: "order not found", orderId: osoid, raw: osData }, request, 404);
      const od = osData.data;
      return json({
        orderId: od.order_id, symbol: od.symbol, status: od.status,
        side: od.side, type: od.type, price: od.price, quantity: od.quantity,
        executedQty: od.executed, avgPrice: od.average_executed_price,
        filled: od.status === "FILLED", cancelled: od.status === "CANCELLED",
        raw: od,
      }, request);
    }

    // ── /derive-key — derive ed25519 public key from wallet signature ──────────
    // Browser sends walletSig from personal_sign, gets back orderlyKey (public only)
    if (parts[0] === "derive-key" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { walletSig } = body;
      if (!walletSig) return json({ error: "walletSig required" }, request, 400);
      try {
        const HDR  = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
        const B58C = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
        const hex  = walletSig.startsWith("0x") ? walletSig.slice(2) : walletSig;
        const seed = new Uint8Array(await crypto.subtle.digest("SHA-256",
          new Uint8Array(hex.match(/.{2}/g).map(b => parseInt(b, 16)))));
        const pk8  = new Uint8Array(48); pk8.set(HDR,0); pk8.set(seed,16);
        const priv = await crypto.subtle.importKey("pkcs8", pk8, { name: "Ed25519" }, true, ["sign"]);
        const jwk  = await crypto.subtle.exportKey("jwk", priv);
        const raw  = Uint8Array.from(atob(jwk.x.replace(/-/g,"+").replace(/_/g,"/")), c => c.charCodeAt(0));
        let n = BigInt("0x" + [...raw].map(b => b.toString(16).padStart(2,"0")).join(""));
        let s = ""; while (n > 0n) { s = B58C[Number(n%58n)] + s; n = n/58n; }
        for (const b of raw) { if (b===0) s="1"+s; else break; }
        return new Response(JSON.stringify({ orderlyKey: "ed25519:" + s }), {
          headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        });
      } catch (e) {
        return new Response(JSON.stringify({ error: logError("derive-key", e) }), {
          status: 500, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
        });
      }
    }

    // ── /positions and /balance — proxy to Orderly private API ─────────────
    // POST body { walletAddress, walletSig } only. walletSig derives the trading key and a URL
    // lands in logs, so a signature in the URL is refused, never used.
    if ((parts[0] === "positions" || parts[0] === "balance") && (request.method === "GET" || request.method === "POST")) {
      const qp = new URL(request.url).searchParams;
      if (qp.has("sig") || qp.has("walletSig") || qp.has("session")) return json({ error: "signature_in_url", hint: "Send walletSig (or session) in the JSON body of a POST, never in the URL. Sign again: the one in this URL may be in logs." }, request, 400);
      if (request.method !== "POST") return json({ error: "method not allowed", hint: "POST { walletAddress, walletSig }" }, request, 405);
      let pb; try { pb = await request.json(); } catch { pb = {}; }
      const wAddr = pb.walletAddress || pb.wallet;
      const wSig  = pb.walletSig    || pb.sig;
      let urec, psk;
      if (wantsV2(pb)) {
        const v2 = await v2Signer(env, pb); // auth v2: session + the stored random key
        if (!v2.ok) return json(v2.body, request, v2.status);
        urec = { accountId: v2.accountId, orderlyKey: v2.orderlyKey }; psk = v2.signingKey;
      } else {
        if (!wAddr || !wSig) return json({ error: "walletAddress and walletSig required — POST { walletAddress, walletSig }" }, request, 400);
        const wNorm = wAddr.toLowerCase().trim();
        const uRaw  = await env.LAB_STORE.get("user:" + wNorm);
        if (!uRaw) return json({ error: "wallet_not_registered" }, request, 401);
        urec  = JSON.parse(uRaw);
        const PHDR  = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
        const phex  = wSig.startsWith("0x") ? wSig.slice(2) : wSig;
        const pseed = new Uint8Array(await crypto.subtle.digest("SHA-256",
          new Uint8Array(phex.match(/.{1,2}/g).map(b => parseInt(b, 16)))));
        const ppk8  = new Uint8Array(48); ppk8.set(PHDR, 0); ppk8.set(pseed, 16);
        psk   = await crypto.subtle.importKey("pkcs8", ppk8, { name: "Ed25519" }, false, ["sign"]);
      }
      const OBASE = "https://api-evm.orderly.org";
      const psign = async (method, path) => {
        const ts  = Date.now();
        const msg = new TextEncoder().encode(ts + method + path);
        const s   = new Uint8Array(await crypto.subtle.sign("Ed25519", psk, msg));
        const b64 = btoa(String.fromCharCode(...s)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
        return { "orderly-timestamp": String(ts), "orderly-account-id": urec.accountId, "orderly-key": urec.orderlyKey, "orderly-signature": b64 };
      };
      const opath = parts[0] === "positions" ? "/v1/positions" : "/v1/client/holding";
      const ohdrs = await psign("GET", opath);
      const ores  = await fetch(OBASE + opath, { headers: ohdrs });
      return json(await ores.json(), request);
    }

    // ── /deposit/prepare — build signed tx data for Orderly vault deposit ────
    if (parts[0] === "deposit" && parts[1] === "prepare" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }

      const { wallet, amount } = body;
      if (!wallet || !amount) {
        return json({ error: "wallet and amount (USDC) required — accountId is fetched automatically" }, request, 400);
      }

      // Fetch accountId from Orderly (never require caller to pass it)
      const prepAcctRes  = await fetch(`https://api-evm.orderly.org/v1/get_account?address=${wallet.toLowerCase().trim()}&broker_id=nexus_trading`);
      const prepAcctData = await prepAcctRes.json();
      const accountId    = prepAcctData?.data?.account_id ?? null;
      if (!accountId) {
        return json({ error: "no_orderly_account", hint: "Register first via /proxy/bankr-register" }, request, 400);
      }

      // Orderly vault constants (Arbitrum One)
      const VAULT    = "0x816f722424B49Cf1275cc86DA9840Fbd5a6167e9";
      const USDC     = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";

      // Pre-computed hashes via solidityPackedKeccak256(["string"], [input])
      const BROKER_HASH = "69729be60357fd58653e988388922e200193543b4328eda1b9b9bdaaef2f1a70";
      const TOKEN_HASH  = "d6aca1be9729c13d677335161321649cccae6a591554772516700f986f942eaa";

      // Pad a hex string (with or without 0x) to 32 bytes (64 hex chars)
      function pad32(hex) {
        const h = hex.startsWith("0x") ? hex.slice(2) : hex;
        return h.padStart(64, "0");
      }

      // Make an eth_call to Arbitrum RPC
      // USDC has 6 decimals on Arbitrum
      const tokenAmountBig = BigInt(Math.round(Number(amount) * 1_000_000));
      const accountIdHex = pad32(accountId);

      // Deposit fee — depositFeeEnabled is true on Arbitrum mainnet.
      // Fee routes through LayerZero which refunds excess, so we send a fixed
      // generous amount (~$0.02) rather than computing dynamically.
      // Observed on-chain fee is ~0.000005 ETH; 0.00001 ETH gives 2x headroom.
      const feeHex = "0x" + (10000000000000n).toString(16); // 0.00001 ETH

      // Build approve calldata: approve(address spender, uint256 amount)
      // selector: 0x095ea7b3
      const approveData =
        "0x095ea7b3" +
        pad32(VAULT.replace(/^0x/, "").toLowerCase()) +
        pad32(tokenAmountBig.toString(16));

      // Build deposit calldata: deposit((bytes32,bytes32,bytes32,uint128))
      // selector: 0x322dda6d
      const depositData =
        "0x322dda6d" +
        accountIdHex +
        BROKER_HASH +
        TOKEN_HASH +
        pad32(tokenAmountBig.toString(16));

      return new Response(JSON.stringify({
        chainId: 42161,
        depositFee: feeHex,
        steps: [
          {
            step: 1,
            description: `Approve ${amount} USDC to Orderly vault`,
            to: USDC,
            data: approveData,
            value: "0x0",
          },
          {
            step: 2,
            description: `Deposit ${amount} USDC to Nexus trading account`,
            to: VAULT,
            data: depositData,
            value: feeHex,
          },
        ],
      }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*",
        },
      });
    }


    // ── /proxy/bankr-deposit — execute USDC deposit via Bankr /wallet/submit ────
    // Flow: fetch accountId → build approve calldata → /wallet/submit (approve)
    //       → build deposit calldata → /wallet/submit (deposit) → done
    // Requires Wallet & Agent API enabled on bankrApiKey, and NO allowedRecipients set.
    // If allowedRecipients is set on the key, /wallet/submit blocks raw tx — user must
    // clear it in bankr.bot/api settings or deposit manually at trade.nexustradinglabs.com.
    if (parts[0] === "proxy" && parts[1] === "bankr-deposit" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { walletAddress, bankrApiKey, amount } = body;
      if (!walletAddress || !bankrApiKey || !amount) {
        return json({ error: "walletAddress, bankrApiKey, and amount (USDC) required" }, request, 400);
      }
      try {
        const walletNorm    = walletAddress.toLowerCase().trim();
        const VAULT_D       = "0x816f722424B49Cf1275cc86DA9840Fbd5a6167e9";
        const USDC_D        = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";
        const BROKER_HASH_D = "69729be60357fd58653e988388922e200193543b4328eda1b9b9bdaaef2f1a70";
        const TOKEN_HASH_D  = "d6aca1be9729c13d677335161321649cccae6a591554772516700f986f942eaa";
        const feeWei        = "10000000000000"; // 0.00001 ETH LayerZero fee in wei (string for submit)
        const BANKR_SUBMIT  = "https://api.bankr.bot/wallet/submit";
        const CHAIN_D       = 42161; // Arbitrum One

        function pad32D(hex) {
          const h = hex.startsWith("0x") ? hex.slice(2) : hex;
          return h.padStart(64, "0");
        }

        // 1. Fetch accountId from Orderly
        const acctRes = await fetch(
          `https://api-evm.orderly.org/v1/get_account?address=${walletNorm}&broker_id=nexus_trading`
        );
        const acctData = await acctRes.json();
        const accountId = acctData?.data?.account_id ?? null;
        if (!accountId) {
          return json({
            error: "no_orderly_account",
            hint: "Wallet not registered. Call /proxy/bankr-register first.",
          }, request, 400);
        }

        const tokenAmountBig = BigInt(Math.round(Number(amount) * 1_000_000));

        // 2. Build calldata
        const approveCalldata =
          "0x095ea7b3" +
          pad32D(VAULT_D.replace(/^0x/, "").toLowerCase()) +
          pad32D(tokenAmountBig.toString(16));

        const depositCalldata =
          "0x322dda6d" +
          pad32D(accountId.replace(/^0x/, "")) +
          BROKER_HASH_D +
          TOKEN_HASH_D +
          pad32D(tokenAmountBig.toString(16));

        const bankrHeaders = { "X-API-Key": bankrApiKey, "Content-Type": "application/json" };

        // 3. Submit approve tx via Bankr /wallet/submit
        const approveRes = await fetch(BANKR_SUBMIT, {
          method: "POST",
          headers: bankrHeaders,
          body: JSON.stringify({
            transaction: { to: USDC_D, chainId: CHAIN_D, value: "0", data: approveCalldata },
            description: `Approve ${amount} USDC to Orderly vault`,
            waitForConfirmation: true,
          }),
        });
        const approveData = await approveRes.json();
        if (!approveData?.success) {
          // If blocked due to allowedRecipients, give clear guidance
          const isBlocked = approveRes.status === 403 || String(approveData?.error ?? "").includes("recipient");
          return json({
            ok: false,
            step: "approve",
            error: approveData?.error ?? "approve_failed",
            hint: isBlocked
              ? "Your Bankr API key has allowedRecipients set, which blocks raw tx submission. Go to bankr.bot/api and clear the allowedRecipients list, then retry. Or deposit manually at https://trade.nexustradinglabs.com"
              : "Approve transaction failed. Check your ETH balance on Arbitrum and try again.",
            raw: approveData,
          }, request, 400);
        }

        // 4. Submit deposit tx via Bankr /wallet/submit
        const depositRes = await fetch(BANKR_SUBMIT, {
          method: "POST",
          headers: bankrHeaders,
          body: JSON.stringify({
            transaction: { to: VAULT_D, chainId: CHAIN_D, value: feeWei, data: depositCalldata },
            description: `Deposit ${amount} USDC to Nexus trading account`,
            waitForConfirmation: true,
          }),
        });
        const depositData2 = await depositRes.json();
        if (!depositData2?.success) {
          return json({
            ok: false,
            step: "deposit",
            error: depositData2?.error ?? "deposit_failed",
            hint: "Approve succeeded but deposit tx failed. Ensure wallet has ~0.00001 ETH on Arbitrum for LayerZero fee.",
            approveTxHash: approveData.transactionHash,
            raw: depositData2,
          }, request, 400);
        }

        // 5. Success
        return json({
          ok: true,
          amount,
          accountId,
          approveTxHash: approveData.transactionHash,
          depositTxHash: depositData2.transactionHash,
          message: `${amount} USDC deposited to Nexus. Funds available in ~2 Arbitrum blocks (~4s).`,
        }, request);

      } catch (e) {
        logError("bankr-deposit-internal-error", e); return json({ error: "bankr-deposit internal error" }, request, 500);
      }
    }

    // ── /proxy/vault-deposit — deposit USDC into Orderly OmniVault ──────────────
    // Contract: 0x70fe7d65ac7c1a1732f64d2e6fc0e33622d0c991 (Arbitrum One, ERC1967 proxy)
    // Flow: approve USDC → deposit((payloadType,receiver,token,amount,brokerHash)) + LZ fee
    // Selector: 0x91ccaefd  payloadType: 0 = LP (standard user)
    if (parts[0] === "proxy" && parts[1] === "vault-deposit" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { walletAddress, bankrApiKey, amount } = body;
      if (!walletAddress || !bankrApiKey || !amount) {
        return json({ error: "walletAddress, bankrApiKey, and amount (USDC) required" }, request, 400);
      }
      if (Number(amount) < 10) {
        return json({ error: "minimum deposit is 10 USDC", minDeposit: 10 }, request, 400);
      }

      const VAULT_V        = "0x70fe7d65ac7c1a1732f64d2e6fc0e33622d0c991";
      const USDC_V         = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831";
      const CHAIN_V        = 42161;
      const BANKR_SUBMIT_V = "https://api.bankr.bot/wallet/submit";
      // bytes32(0) — unattributed deposit (isAllowedBroker is yield attribution only, not a gate)
      const BROKER_HASH_V  = "0000000000000000000000000000000000000000000000000000000000000000";

      function pad32V(hex) {
        const h = hex.startsWith("0x") ? hex.slice(2) : hex;
        return h.padStart(64, "0");
      }

      const walletNormV = walletAddress.toLowerCase().trim();
      const amountBigV  = BigInt(Math.round(Number(amount) * 1_000_000)); // USDC 6 decimals

      // ── Quote exact LayerZero fee via quoteOperation(uint8,address,uint256) ─
      // Selector 0xff6072f5. All static → inline encode. Call via Alchemy eth_call.
      const quoteCd =
        "0xff6072f5" +
        pad32V("0") +                        // payloadType = 0 (LP)
        pad32V(walletNormV.slice(2)) +       // receiver
        pad32V(amountBigV.toString(16));     // amount

      let lzFeeWei = "1000000000000000"; // 0.001 ETH fallback
      try {
        const quoteRes = await fetch(getArbRpc(env), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0", id: 1, method: "eth_call",
            params: [{ to: VAULT_V, data: quoteCd }, "latest"],
          }),
        });
        const quoteData = await quoteRes.json();
        if (quoteData.result && quoteData.result !== "0x") {
          // Returns uint256 fee in wei
          lzFeeWei = BigInt(quoteData.result).toString();
        }
      } catch (_) { /* use fallback */ }

      // approve(vault, amount) — selector 0x095ea7b3
      const approveCalldataV =
        "0x095ea7b3" +
        pad32V(VAULT_V.slice(2)) +
        pad32V(amountBigV.toString(16));

      // deposit((uint8 payloadType, address receiver, address token, uint256 amount, bytes32 brokerHash))
      // All static types → encode inline, no offset pointers
      const depositCalldataV =
        "0x91ccaefd" +
        pad32V("0") +                                   // payloadType = 0 (LP)
        pad32V(walletNormV.slice(2)) +                  // receiver
        pad32V(USDC_V.toLowerCase().slice(2)) +         // token (USDC on Arbitrum)
        pad32V(amountBigV.toString(16)) +               // amount
        BROKER_HASH_V;                                  // brokerHash bytes32(0)

      const bankrHdrsV = { "X-API-Key": bankrApiKey, "Content-Type": "application/json" };

      // Step 1 — approve USDC to vault
      const approveResV = await fetch(BANKR_SUBMIT_V, {
        method: "POST",
        headers: bankrHdrsV,
        body: JSON.stringify({
          transaction: { to: USDC_V, chainId: CHAIN_V, value: "0", data: approveCalldataV },
          description: `Approve ${amount} USDC to Orderly OmniVault`,
          waitForConfirmation: true,
        }),
      });
      const approveDataV = await approveResV.json();
      if (!approveDataV?.success) {
        const isBlocked = approveResV.status === 403 || String(approveDataV?.error ?? "").includes("recipient");
        return json({
          ok: false, step: "approve",
          error: approveDataV?.error ?? "approve_failed",
          hint: isBlocked
            ? "Bankr key has allowedRecipients set — clear it at bankr.bot/api then retry."
            : "USDC approval failed. Check ETH balance on Arbitrum.",
          raw: approveDataV,
        }, request, 400);
      }

      // Step 1.5 — simulate deposit via eth_call to capture revert reason before spending gas
      try {
        const simRes = await fetch(getArbRpc(env), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0", id: 99, method: "eth_call",
            params: [{
              from: walletNormV,
              to: VAULT_V,
              data: depositCalldataV,
              value: "0x" + BigInt(lzFeeWei).toString(16),
            }, "latest"],
          }),
        });
        const simData = await simRes.json();
        if (simData.error) {
          // Decode string revert if present (0x08c379a0 prefix)
          let reason = simData.error.message || "reverted";
          const hex = simData.error.data || "";
          if (hex.startsWith("0x08c379a0")) {
            try {
              const msgHex = hex.slice(10 + 64); // skip selector + offset
              const msgLen = parseInt(hex.slice(10 + 64, 10 + 128), 16);
              // ⚠️ Was Buffer.from(...) — Buffer does NOT exist in the Workers runtime
              // (no nodejs_compat flag), so this threw every time and the empty catch
              // swallowed it: the decoded revert reason was silently never produced.
              // Found by an eslint no-undef sweep, not by any test. hexToBytes is
              // already imported; TextDecoder is a Workers global.
              const bytes = hexToBytes(msgHex.slice(64, 64 + msgLen * 2));
              reason = new TextDecoder().decode(bytes);
            } catch { /* best-effort */ }
          }
          return json({
            ok: false, step: "simulate",
            revert: reason,
            revertHex: simData.error.data || null,
            lzFeeWei, lzFeeEth: (Number(lzFeeWei) / 1e18).toFixed(6),
            calldata: depositCalldataV,
            hint: "Deposit would revert on-chain. Check revert/revertHex to diagnose.",
          }, request, 400);
        }
      } catch (_) { /* simulation failed — proceed anyway */ }

      // Step 2 — deposit to vault with quoted LayerZero fee
      const depositResV = await fetch(BANKR_SUBMIT_V, {
        method: "POST",
        headers: bankrHdrsV,
        body: JSON.stringify({
          transaction: { to: VAULT_V, chainId: CHAIN_V, value: lzFeeWei, data: depositCalldataV },
          description: `Deposit ${amount} USDC into Orderly OmniVault`,
          waitForConfirmation: true,
        }),
      });
      const depositDataV = await depositResV.json();
      if (!depositDataV?.success) {
        return json({
          ok: false, step: "deposit",
          error: depositDataV?.error ?? "deposit_failed",
          hint: "Approve succeeded but deposit failed. Wallet needs ~0.00001 ETH for LayerZero fee. If fee error, try increasing payable ETH.",
          approveTxHash: approveDataV.txHash || approveDataV.transactionHash,
          raw: depositDataV,
        }, request, 400);
      }

      return json({
        ok: true,
        amount,
        lzFeeWei,
        lzFeeEth: (Number(lzFeeWei) / 1e18).toFixed(6),
        approveTxHash: approveDataV.txHash || approveDataV.transactionHash,
        depositTxHash: depositDataV.txHash || depositDataV.transactionHash,
        hint: "Deposited to Orderly OmniVault. 2-day lockup from start of current vault period (3-hour periods). Track at https://app.orderly.network/vaults",
      }, request);
    }

    // ── /set-leverage — set account-level max leverage ──────────────────────────
    // POST { walletAddress, walletSig, leverage }
    // leverage: integer 1–100. Sets the account-wide max leverage on Orderly.
    if (parts[0] === "set-leverage" && request.method === "POST") {
      let slbody; try { slbody = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { walletAddress: slwa, walletSig: slws, leverage: slev } = slbody;
      if (slev == null) return json({ error: "leverage required", hint: "POST { walletAddress, walletSig | session, leverage }" }, request, 400);
      if (typeof slev !== "number" || slev < 1 || slev > 100) return json({ error: "leverage must be a number between 1 and 100" }, request, 400);
      let slrec, slsk;
      if (wantsV2(slbody)) {
        const v2 = await v2Signer(env, slbody); // auth v2: session + the stored random key
        if (!v2.ok) return json(v2.body, request, v2.status);
        slrec = { accountId: v2.accountId, orderlyKey: v2.orderlyKey }; slsk = v2.signingKey;
      } else {
        if (!slwa || !slws || slev == null) return json({ error: "walletSig_required", hint: "POST { walletAddress, walletSig, leverage }" }, request, 401);
        const slNorm = slwa.toLowerCase().trim();
        const slRaw  = await env.LAB_STORE.get("user:" + slNorm);
        if (!slRaw) return json({ error: "wallet_not_registered" }, request, 401);
        slrec  = JSON.parse(slRaw);
        const SLHDR  = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
        const slhex  = slws.startsWith("0x") ? slws.slice(2) : slws;
        const slseed = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(slhex.match(/.{1,2}/g).map(b => parseInt(b, 16)))));
        const slpk8  = new Uint8Array(48); slpk8.set(SLHDR, 0); slpk8.set(slseed, 16);
        slsk   = await crypto.subtle.importKey("pkcs8", slpk8, { name: "Ed25519" }, false, ["sign"]);
      }
      const slsign = async (method, path, bodyObj) => {
        const ts  = Date.now();
        const bs  = bodyObj ? JSON.stringify(bodyObj) : "";
        const msg = new TextEncoder().encode(ts + method + path + bs);
        const s   = new Uint8Array(await crypto.subtle.sign("Ed25519", slsk, msg));
        const b64 = btoa(String.fromCharCode(...s)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
        return { "Content-Type": "application/json", "orderly-timestamp": String(ts), "orderly-account-id": slrec.accountId, "orderly-key": slrec.orderlyKey, "orderly-signature": b64 };
      };
      const levBody = { leverage: slev };
      const slHdrs = await slsign("POST", "/v1/client/leverage", levBody);
      const slRes  = await fetch("https://api-evm.orderly.org/v1/client/leverage", {
        method: "POST", headers: slHdrs,
        body: JSON.stringify(levBody),
      });
      const slData = await slRes.json();
      return json({
        ok: slData?.success ?? false,
        leverage: slev,
        raw: slData,
      }, request);
    }

        // ── /settle-pnl — book the account's unsettled PnL into its balance (settlePnl.mjs) ──
    // Auth as every trading route: { walletAddress, walletSig } or { walletAddress, session }. A settle
    // needs the WALLET's EIP-712 SettlePnl signature, so three ways in:
    //   • { …, bankrApiKey }             Bankr signs it; one call does nonce → sign → settle.
    //   • { … }                           prepare: returns { typedData, message } for the wallet to sign.
    //   • { …, message, signature }       submit: the signed SettlePnl (must recover to the wallet).
    // Orderly settles the whole account; `symbol` is ignored. Until 2026-11-06 this route posted
    // `{symbol}` / `{}`, which Orderly does not take, so nothing was ever settled through it.
    if (parts[0] === "settle-pnl" && request.method === "POST") {
      let spbody; try { spbody = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { walletAddress: spwa, walletSig: spws } = spbody;
      let sprec, spsk, spWallet;
      if (wantsV2(spbody)) {
        const v2 = await v2Signer(env, spbody); // auth v2: session + the stored random key
        if (!v2.ok) return json(v2.body, request, v2.status);
        sprec = { accountId: v2.accountId, orderlyKey: v2.orderlyKey }; spsk = v2.signingKey; spWallet = v2.wallet;
      } else {
        if (!spwa || !spws) return json({ error: "walletSig_required", hint: "POST { walletAddress, walletSig, symbol? }" }, request, 401);
        const spNorm = spwa.toLowerCase().trim();
        const spRaw  = await env.LAB_STORE.get("user:" + spNorm);
        if (!spRaw) return json({ error: "wallet_not_registered" }, request, 401);
        sprec  = JSON.parse(spRaw); spWallet = spNorm;
        const SPHDR  = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
        const sphex  = spws.startsWith("0x") ? spws.slice(2) : spws;
        const spseed = new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(sphex.match(/.{1,2}/g).map(b => parseInt(b, 16)))));
        const sppk8  = new Uint8Array(48); sppk8.set(SPHDR, 0); sppk8.set(spseed, 16);
        spsk   = await crypto.subtle.importKey("pkcs8", sppk8, { name: "Ed25519" }, false, ["sign"]);
      }
      const spsign = async (method, path, bodyObj) => {
        const ts  = Date.now();
        const bs  = bodyObj ? JSON.stringify(bodyObj) : "";
        const msg = new TextEncoder().encode(ts + method + path + bs);
        const s   = new Uint8Array(await crypto.subtle.sign("Ed25519", spsk, msg));
        const b64 = btoa(String.fromCharCode(...s)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
        return { "Content-Type": method === "GET" ? "application/x-www-form-urlencoded" : "application/json", "orderly-timestamp": String(ts), "orderly-account-id": sprec.accountId, "orderly-key": sprec.orderlyKey, "orderly-signature": b64 };
      };
      const spReq = async (method, path, bodyObj) => {
        const r = await fetch("https://api-evm.orderly.org" + path, { method, headers: await spsign(method, path, bodyObj), body: bodyObj ? JSON.stringify(bodyObj) : undefined });
        try { return await r.json(); } catch { return null; }
      };
      const getNonce = () => spReq("GET", "/v1/settle_nonce", null);
      const postSettle = (b) => spReq("POST", "/v1/settle_pnl", b);
      const settledReply = (raw) => nothingToSettle(raw)
        ? json({ ok: true, settled: false, nothingToSettle: true, scope: "account",
          hint: "Nothing to settle: this account has no unsettled PnL, so its balance is already final.", raw }, request)
        : json({ ok: raw?.success === true, settled: raw?.success === true, scope: "account",
          hint: raw?.success === true ? "PnL settled into the balance. Orderly books it within a few seconds; check /positions before withdrawing." : "Orderly refused the settle.",
          raw }, request, raw?.success === true ? 200 : 502);

      // 1) Bankr signs: the whole settle in one call.
      if (spbody.bankrApiKey) {
        const r = await runSettle({
          wallet: spWallet, now: Date.now(), getNonce, post: postSettle,
          signTyped: async (td) => {
            const sr = await fetch("https://api.bankr.bot/wallet/sign", {
              method: "POST", headers: { "Content-Type": "application/json", "X-API-Key": spbody.bankrApiKey },
              body: JSON.stringify({ signatureType: "eth_signTypedData_v4", typedData: td }),
            });
            return (await sr.json().catch(() => ({})))?.signature || null;
          },
        });
        if (!r.ok) { const f = settleFailure(r); delete f.withdrawnAmount; f.hint = f.hint.replace(" Nothing was withdrawn.", ""); return json(f, request, 502); }
        return settledReply(r.raw);
      }
      // 2) Submit a SettlePnl the wallet signed itself.
      if (spbody.message && spbody.signature) {
        const why = settleRefusal(spbody.message);
        if (why) return json({ ok: false, error: "bad_settle_message", reason: why }, request, 400);
        if ((await settleSigner(spbody.message, spbody.signature)) !== spWallet) {
          return json({ ok: false, error: "signature_mismatch", hint: "The SettlePnl must be signed by this wallet, over the typed data this route returned." }, request, 401);
        }
        return settledReply(await postSettle(settleRequestBody({ message: spbody.message, signature: spbody.signature, wallet: spWallet })));
      }
      // 3) Prepare: the typed data for the wallet to sign.
      const nonceReply = await getNonce();
      const settleNonce = settleNonceFrom(nonceReply);
      if (settleNonce == null) return json({ ok: false, error: "settle_nonce_unavailable", raw: nonceReply }, request, 502);
      const spMsg = settleMessage({ settleNonce, now: Date.now() });
      // Not "ok": nothing is settled yet. An agent reading the reply must not take this step as done.
      return json({ settled: false, step: "sign", typedData: settleTypedData(spMsg), message: spMsg,
        next: "Nothing is settled yet. Sign typedData with this wallet (eth_signTypedData_v4) and POST /settle-pnl again with the same auth plus { message, signature }, or send bankrApiKey to settle in one call." }, request);
    }

    // ── /proxy/bankr-withdraw — server-side withdrawal via Bankr Wallet API ────
    // Flow: get nonce → EIP-712 Withdraw → Bankr eth_signTypedData_v4 → POST /v1/withdraw_request
    // Bankr API key is only used transiently — never stored.
    if (parts[0] === "proxy" && parts[1] === "bankr-withdraw" && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { walletAddress, bankrApiKey, amount } = body;
      if (!walletAddress || !bankrApiKey || !amount) {
        return json({ error: "walletAddress, bankrApiKey, and amount (USDC) required" }, request, 400);
      }
      // Auth v2 (step 3c, withdrawV2.mjs): a wallet with a v2 key record withdraws with that key; Bankr
      // signs only the Withdraw itself, never the static trading message. Off unless AUTH_V2_KEYS="true".
      const v2Wallet = String(walletAddress).toLowerCase().trim();
      if (env.AUTH_V2_KEYS === "true" && /^0x[0-9a-f]{40}$/.test(v2Wallet) && await hasV2Key(env, v2Wallet)) {
        const signer = await storedKeySigner(env, v2Wallet);
        if (!signer.ok) return json(signer.body, request, signer.status);
        const out = await withdrawAnswer(() => bankrWithdrawV2(signer, { bankrApiKey, amount }));
        return json(out.body, request, out.status);
      }
      try {
        const walletNorm = walletAddress.toLowerCase().trim();
        const ORDERLY_BASE_W = "https://api-evm.orderly.org";
        const BANKR_API_W    = "https://api.bankr.bot";
        const BROKER_W       = "nexus_trading";
        const CHAIN_W        = 42161;
        const VC_W           = "0x6F7a338F2aA472838dEFD3283eB360d4Dff5D203"; // Orderly mainnet verifyingContract (mainnetVerifyAddress)
        const HDR_W          = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);

        // 1. Derive ed25519 key from Bankr personal_sign (for Orderly REST auth)
        const sigRes = await fetch(`${BANKR_API_W}/wallet/sign`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-API-Key": bankrApiKey },
          body: JSON.stringify({ signatureType: "personal_sign", message: "nexus-trading-key-v1" }),
        });
        if (!sigRes.ok) return json({ error: "Bankr personal_sign HTTP error", status: sigRes.status, body: await sigRes.text() }, request, 502);
        const sigData = await sigRes.json();
        if (!sigData.signature) return json({ error: "Bankr personal_sign returned no signature", detail: sigData }, request, 502);
        const sHex  = sigData.signature.startsWith("0x") ? sigData.signature.slice(2) : sigData.signature;
        const seed  = new Uint8Array(await crypto.subtle.digest("SHA-256",
          new Uint8Array(sHex.match(/.{2}/g).map(b => parseInt(b, 16)))));
        const pk8   = new Uint8Array(48); pk8.set(HDR_W, 0); pk8.set(seed, 16);
        const sk    = await crypto.subtle.importKey("pkcs8", pk8, { name: "Ed25519" }, false, ["sign"]);

        // Orderly REST signing helper
        const userRaw = await env.LAB_STORE.get("user:" + walletNorm);
        if (!userRaw) return json({ error: "wallet_not_registered" }, request, 401);
        const urec = JSON.parse(userRaw);
        const oSign = async (method, path, bodyStr) => {
          const ts  = Date.now();
          const msg = new TextEncoder().encode(ts + method.toUpperCase() + path + (bodyStr || ""));
          const sb  = new Uint8Array(await crypto.subtle.sign("Ed25519", sk, msg));
          const b64 = btoa(String.fromCharCode(...sb)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
          return { "Content-Type": "application/json", "orderly-timestamp": String(ts),
            "orderly-account-id": urec.accountId, "orderly-key": urec.orderlyKey, "orderly-signature": b64 };
        };
        const oReq = async (method, path, data) => {
          const bs   = data ? JSON.stringify(data) : undefined;
          const hdrs = await oSign(method, path, bs);
          const res  = await fetch(ORDERLY_BASE_W + path, { method, headers: hdrs, body: bs });
          return res.json();
        };

        // 2. Get withdrawal nonce
        const nonceData = await oReq("GET", "/v1/withdraw_nonce", null);
        const withdrawNonce = nonceData?.data?.withdraw_nonce;
        if (!withdrawNonce && withdrawNonce !== 0) {
          return json({ error: "failed to get withdraw nonce", detail: nonceData }, request, 502);
        }

        // 3. Build EIP-712 Withdraw message
        const ts2 = Date.now();
        const amountUnits = Math.round(Number(amount) * 1e6); // USDC 6 decimals
        const withdrawMsg = {
          brokerId: BROKER_W,
          chainId: CHAIN_W,
          receiver: walletNorm,
          token: "USDC",
          amount: amountUnits,           // uint256 — must be number, not string
          withdrawNonce: Number(withdrawNonce),
          timestamp: ts2,
        };
        const typedData = {
          types: {
            EIP712Domain: [
              { name: "name", type: "string" }, { name: "version", type: "string" },
              { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" },
            ],
            Withdraw: [
              { name: "brokerId", type: "string" }, { name: "chainId", type: "uint256" },
              { name: "receiver", type: "address" }, { name: "token", type: "string" },
              { name: "amount", type: "uint256" }, { name: "withdrawNonce", type: "uint64" },
              { name: "timestamp", type: "uint64" },
            ],
          },
          primaryType: "Withdraw",
          domain: { name: "Orderly", version: "1", chainId: CHAIN_W, verifyingContract: VC_W },
          message: withdrawMsg,
        };

        // 4. EIP-712 sign via Bankr
        const wSignRes = await fetch(`${BANKR_API_W}/wallet/sign`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-API-Key": bankrApiKey },
          body: JSON.stringify({ signatureType: "eth_signTypedData_v4", typedData }),
        });
        if (!wSignRes.ok) return json({ error: "Bankr EIP-712 HTTP error", status: wSignRes.status, body: await wSignRes.text() }, request, 502);
        const wSignData = await wSignRes.json();
        if (!wSignData.signature) return json({ error: "Bankr EIP-712 sign returned no signature", detail: wSignData }, request, 502);

        // 5. Submit withdrawal request to Orderly
        // verifyingContract IS required in the POST body (Orderly error -1005 if missing)
        let withdrawRes = await oReq("POST", "/v1/withdraw_request", {
          message: withdrawMsg,
          signature: wSignData.signature,
          userAddress: walletNorm,
          verifyingContract: VC_W,
        });

        // Auto-handle code 78 (margin occupied by unsettled PnL):
        // settle all positions, wait 4s, fetch free_collateral, retry with safe amount.
        const code78 = withdrawRes?.code === 78 || String(withdrawRes?.message ?? "").includes("occupied");
        if (code78) {
          // Settle PnL for real (settlePnl.mjs): nonce + SettlePnl signed by the wallet (Bankr) + POST.
          // Until 2026-11-06 this posted `{}`, which settled nothing; a failed settle now stops here.
          const settled = await runSettle({
            wallet: walletNorm, now: Date.now(),
            getNonce: () => oReq("GET", "/v1/settle_nonce", null),
            signTyped: async (td) => {
              const sr = await fetch(`${BANKR_API_W}/wallet/sign`, {
                method: "POST", headers: { "Content-Type": "application/json", "X-API-Key": bankrApiKey },
                body: JSON.stringify({ signatureType: "eth_signTypedData_v4", typedData: td }),
              });
              return (await sr.json().catch(() => ({})))?.signature || null;
            },
            post: (body) => oReq("POST", "/v1/settle_pnl", body),
          });
          if (!settled.ok) return json(settleFailure(settled), request, 502);
          // Wait for Orderly to process (~4s)
          await new Promise(r => setTimeout(r, 4000));
          // Free collateral from /v1/positions (withdrawV2.mjs freeCollateralFrom), never the holding:
          // holding includes margin held by positions and orders, so a retry sized from it hit 78 again.
          const freeGot = freeCollateralFrom(await oReq("GET", "/v1/positions", null));
          if (!freeGot) return json({ ok: false, error: "free_collateral_unread", withdrawnAmount: 0, hint: "Couldn't read free collateral after settling. Nothing was withdrawn; try again." }, request, 502);
          const freeCol = freeGot.free;
          // Leave 0.5 USDC buffer; cap at original requested amount
          const safeAmount = Math.min(Number(amount), Math.max(0, freeCol - 0.5));
          if (safeAmount <= 0) return json(insufficientFree(freeGot), request, 400);
          const safeUnits = Math.round(safeAmount * 1e6);
          // Rebuild message with safe amount + fresh nonce
          const nonceData2 = await oReq("GET", "/v1/withdraw_nonce", null);
          const nonce2 = nonceData2?.data?.withdraw_nonce;
          const ts3    = Date.now();
          const msg2   = { brokerId: BROKER_W, chainId: CHAIN_W, receiver: walletNorm, token: "USDC",
            amount: safeUnits, withdrawNonce: Number(nonce2), timestamp: ts3 };
          const td2    = { ...typedData, message: msg2 };
          const sig2Res = await fetch(`${BANKR_API_W}/wallet/sign`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-API-Key": bankrApiKey },
            body: JSON.stringify({ signatureType: "eth_signTypedData_v4", typedData: td2 }),
          });
          const sig2Data = await sig2Res.json();
          if (!sig2Data.signature) return json({ error: "re-sign after settle failed", detail: sig2Data }, request, 502);
          withdrawRes = await oReq("POST", "/v1/withdraw_request", {
            message: msg2, signature: sig2Data.signature, userAddress: walletNorm, verifyingContract: VC_W,
          });
          const retryOk = withdrawRes?.success === true;
          return json({
            ok: retryOk,
            autoSettled: true,
            originalAmount: amount,
            attemptedAmount: safeAmount,
            withdrawnAmount: retryOk ? safeAmount : 0, // what Orderly accepted, never what we tried
            freeCollateral: freeCol,
            openPositions: freeGot.openPositions,
            hint: retryOk && safeAmount < Number(amount) ? `Withdrew ${safeAmount} USDC (adjusted from ${amount}: ${freeCol} USDC was free after settling)` : undefined,
            raw: withdrawRes,
          }, request);
        }

        return json({
          ok: withdrawRes?.success ?? false,
          walletAddress: walletNorm,
          amount,
          amountUnits,
          withdrawNonce,
          raw: withdrawRes,
        }, request);
      } catch (e) {
        logError("bankr-withdraw-internal-error", e); return json({ error: "bankr-withdraw internal error" }, request, 500);
      }
    }

    // ── /withdraw/prepare + /withdraw/submit — client-side EOA withdrawal (wallet signs) ──
    // Same Orderly flow as /proxy/bankr-withdraw, but the EOA signs the Withdraw
    // EIP-712 CLIENT-SIDE (we never hold its key). prepare → returns typedData to sign;
    // submit → relays {message,signature} to Orderly. settle:true settles PnL first
    // (code-78 fix) and recomputes a safe amount from free_collateral.
    if (parts[0] === "withdraw" && (parts[1] === "prepare" || parts[1] === "submit") && request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      if (wantsV2(body)) {
        // Auth v2 (step 3c, withdrawV2.mjs): session + the stored key; submit always needs the challenge.
        const v2 = await v2Signer(env, body);
        if (!v2.ok) return json(v2.body, request, v2.status);
        const out = await withdrawAnswer(() => parts[1] === "prepare" ? withdrawPrepareV2(v2, body) : withdrawSubmitV2(env, v2, body));
        return json(out.body, request, out.status);
      }
      const { walletSig, walletAddress } = body;
      if (!walletSig || !walletAddress) return json({ error: "walletSig and walletAddress required" }, request, 400);
      try {
        const walletNorm = walletAddress.toLowerCase().trim();
        const ORDERLY_BASE_W = "https://api-evm.orderly.org";
        const BROKER_W = "nexus_trading";
        const CHAIN_W  = 42161;
        const VC_W     = "0x6F7a338F2aA472838dEFD3283eB360d4Dff5D203"; // Orderly mainnet verifyingContract (Withdraw)
        const HDR_W    = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);

        // Derive the ed25519 trading key from the wallet's personal_sig (Orderly REST auth).
        const sHex = walletSig.startsWith("0x") ? walletSig.slice(2) : walletSig;
        const seed = new Uint8Array(await crypto.subtle.digest("SHA-256",
          new Uint8Array(sHex.match(/.{2}/g).map(b => parseInt(b, 16)))));
        const pk8  = new Uint8Array(48); pk8.set(HDR_W, 0); pk8.set(seed, 16);
        const sk   = await crypto.subtle.importKey("pkcs8", pk8, { name: "Ed25519" }, false, ["sign"]);

        const userRaw = await env.LAB_STORE.get("user:" + walletNorm);
        if (!userRaw) return json({ error: "wallet_not_registered" }, request, 401);
        const urec = JSON.parse(userRaw);
        const oReq = async (method, path, data) => {
          const bs  = data ? JSON.stringify(data) : undefined;
          const ts  = Date.now();
          const m   = new TextEncoder().encode(ts + method.toUpperCase() + path + (bs || ""));
          const sb  = new Uint8Array(await crypto.subtle.sign("Ed25519", sk, m));
          const b64 = btoa(String.fromCharCode(...sb)).replace(/[+]/g,"-").replace(/[/]/g,"_").replace(/=+$/,"");
          const hdrs = { "Content-Type": "application/json", "orderly-timestamp": String(ts),
            "orderly-account-id": urec.accountId, "orderly-key": urec.orderlyKey, "orderly-signature": b64 };
          const res = await fetch(ORDERLY_BASE_W + path, { method, headers: hdrs, body: bs });
          return res.json();
        };
        const buildTyped = (message) => ({
          types: {
            EIP712Domain: [
              { name: "name", type: "string" }, { name: "version", type: "string" },
              { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" },
            ],
            Withdraw: [
              { name: "brokerId", type: "string" }, { name: "chainId", type: "uint256" },
              { name: "receiver", type: "address" }, { name: "token", type: "string" },
              { name: "amount", type: "uint256" }, { name: "withdrawNonce", type: "uint64" },
              { name: "timestamp", type: "uint64" },
            ],
          },
          primaryType: "Withdraw",
          domain: { name: "Orderly", version: "1", chainId: CHAIN_W, verifyingContract: VC_W },
          message,
        });

        if (parts[1] === "prepare") {
          const { amount, settle } = body;
          if (!amount || Number(amount) <= 0) return json({ error: "amount (USDC) required" }, request, 400);
          let effAmount = Number(amount);
          if (settle) {
            // A real settle needs the wallet's own SettlePnl signature (settlePnl.mjs) and this wallet signs
            // on its side, so the server can't settle here: settle:true caps the amount to what is free.
            // (Until 2026-11-06 it posted an empty settle that did nothing.) To settle: POST /settle-pnl.
            const freeGot = freeCollateralFrom(await oReq("GET", "/v1/positions", null)); // never the holding
            if (!freeGot) return json({ ok: false, error: "free_collateral_unread", hint: "Couldn't read free collateral. Try again." }, request, 502);
            effAmount = Math.min(Number(amount), Math.max(0, freeGot.free - 0.5));
            if (effAmount <= 0) return json(insufficientFree(freeGot), request, 400);
          }
          const nonceData = await oReq("GET", "/v1/withdraw_nonce", null);
          const withdrawNonce = nonceData?.data?.withdraw_nonce;
          if (withdrawNonce == null) return json({ error: "failed to get withdraw nonce", detail: nonceData }, request, 502);
          const message = { brokerId: BROKER_W, chainId: CHAIN_W, receiver: walletNorm, token: "USDC",
            amount: Math.round(effAmount * 1e6), withdrawNonce: Number(withdrawNonce), timestamp: Date.now() };
          return json({ typedData: buildTyped(message), message, amount: effAmount, verifyingContract: VC_W }, request);
        }

        // submit
        const { message, signature } = body;
        if (!message || !signature) return json({ error: "message and signature required" }, request, 400);
        // Guard: the signed receiver must be the caller's own wallet (no redirecting funds).
        if (String(message.receiver).toLowerCase() !== walletNorm) {
          return json({ error: "receiver_mismatch", hint: "Withdrawal receiver must equal your wallet address." }, request, 400);
        }
        // Request-bound (v2) auth — withdraw is the highest-blast-radius action, so it's
        // the first route gated (Phase 2 of #14). No-op unless AUTH_V2 is enabled. Binds the
        // single-use challenge to action+wallet (+amount if the client included one), so a
        // leaked static walletSig can't replay a withdrawal. Enforced on submit (the money move).
        {
          const denied = await requireOwnerV2(env, request, {
            action: "withdraw", wallet: walletNorm,
            amount: body.amount != null ? String(body.amount) : undefined,
            nonce: body.nonce, v2Sig: body.v2Sig,
          });
          if (denied) return denied;
        }
        const withdrawRes = await oReq("POST", "/v1/withdraw_request", {
          message, signature, userAddress: walletNorm, verifyingContract: VC_W,
        });
        const code78 = withdrawRes?.code === 78 || String(withdrawRes?.message ?? "").includes("occupied");
        if (code78) {
          return json({ ok: false, code: 78, needsSettle: true,
            hint: "Unsettled PnL is occupying margin. Re-run /withdraw/prepare with settle:true, re-sign, and resubmit." }, request);
        }
        return json({ ok: withdrawRes?.success ?? false, raw: withdrawRes }, request);
      } catch (e) {
        logError("withdraw-internal-error", e); return json({ error: "withdraw internal error" }, request, 500);
      }
    }

    // ── /proxy/bankr-register — fully server-side onboarding via Bankr Wallet API ──
    // Flow: check account → deposit if new → personal_sign → derive ed25519 → EIP-712 → register → KV
    // depositAmount defaults to 5 USDC. key is used transiently, never stored.
    if (parts[0] === "proxy" && parts[1] === "bankr-register" && request.method === "POST") {
      // AUTH_V1_REGISTER_OFF="true": the same call registers a random v2 key instead (v1Registration.mjs).
      if (v1RegisterOff(env)) {
        const no = bankrRegisterV2Refusal(env);
        if (no) return json(no.body, request, no.status);
        return handleKey(["v2", "key", "bankr-register"], request, env);
      }
      let body;
      try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }

      const { walletAddress, bankrApiKey } = body;
      if (!walletAddress || !bankrApiKey) {
        return json({ error: "walletAddress and bankrApiKey required" }, request, 400);
      }

      const walletNorm   = walletAddress.toLowerCase().trim();
      const ORDERLY_BASE = "https://api-evm.orderly.org";
      const BANKR_API    = "https://api.bankr.bot";
      const BROKER       = "nexus_trading";
      const CHAIN        = 42161;
      const VC           = "0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC";
      const HDR          = new Uint8Array([0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20]);
      const B58C         = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

      try {
        // ── Check if Orderly account exists ──
        let accountId = null;
        try {
          const ar = await fetch(`${ORDERLY_BASE}/v1/get_account?address=${walletNorm}&broker_id=${BROKER}`);
          accountId = (await ar.json())?.data?.account_id ?? null;
        } catch { /* best-effort */ }

        // ── No account: register via REST (no on-chain tx needed) ──
        if (!accountId) {
          // Step A: Get registration nonce
          const nonceRes  = await fetch(`${ORDERLY_BASE}/v1/registration_nonce`);
          const nonceData = await nonceRes.json();
          const registrationNonce = nonceData?.data?.registration_nonce;
          if (!registrationNonce) {
            return json({ error: "Failed to get registration nonce", detail: nonceData }, request, 500);
          }

          // Step B: EIP-712 sign the Registration typed data
          const regTs  = Date.now();
          const regMsg = { brokerId: BROKER, chainId: CHAIN, timestamp: regTs, registrationNonce: String(registrationNonce) };
          const regTypedData = {
            types: {
              EIP712Domain: [
                { name: "name",              type: "string"  },
                { name: "version",           type: "string"  },
                { name: "chainId",           type: "uint256" },
                { name: "verifyingContract", type: "address" },
              ],
              Registration: [
                { name: "brokerId",           type: "string"  },
                { name: "chainId",            type: "uint256" },
                { name: "timestamp",          type: "uint64"  },
                { name: "registrationNonce",  type: "uint256" },
              ],
            },
            primaryType: "Registration",
            domain: { name: "Orderly", version: "1", chainId: CHAIN, verifyingContract: VC },
            message: regMsg,
          };
          const regSignRes  = await fetch(`${BANKR_API}/wallet/sign`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-API-Key": bankrApiKey },
            body: JSON.stringify({ signatureType: "eth_signTypedData_v4", typedData: regTypedData }),
          });
          const regSignData = await regSignRes.json();
          if (!regSignData.success || !regSignData.signature) {
            return json({ error: "Bankr Registration EIP-712 sign failed", detail: regSignData }, request, 400);
          }

          // Step C: Register account with Orderly
          const acctRes  = await fetch(`${ORDERLY_BASE}/v1/register_account`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: regMsg, signature: regSignData.signature, userAddress: walletNorm }),
          });
          const acctData = await acctRes.json();
          if (!acctData.success && !acctData.data?.account_id) {
            return json({ error: "Orderly account registration failed", detail: acctData }, request, 400);
          }
          accountId = acctData?.data?.account_id ?? null;
        }

        // ── personal_sign → derive ed25519 key ──
        const s1 = await fetch(`${BANKR_API}/wallet/sign`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-API-Key": bankrApiKey },
          body: JSON.stringify({ signatureType: "personal_sign", message: "nexus-trading-key-v1" }),
        });
        const d1 = await s1.json();
        if (!d1.success || !d1.signature) {
          return json({ error: "Bankr personal_sign failed", detail: d1, hint: "Ensure Wallet & Agent API is enabled at bankr.bot/api" }, request, 400);
        }
        if (d1.signer && d1.signer.toLowerCase() !== walletNorm) {
          return json({ error: "Signer mismatch", expected: walletNorm, got: d1.signer.toLowerCase() }, request, 400);
        }

        const sigHex = d1.signature.startsWith("0x") ? d1.signature.slice(2) : d1.signature;
        const seed   = new Uint8Array(await crypto.subtle.digest("SHA-256",
          new Uint8Array(sigHex.match(/.{2}/g).map(b => parseInt(b, 16)))));
        const pk8    = new Uint8Array(48); pk8.set(HDR, 0); pk8.set(seed, 16);
        const priv   = await crypto.subtle.importKey("pkcs8", pk8, { name: "Ed25519" }, true, ["sign"]);
        const jwk    = await crypto.subtle.exportKey("jwk", priv);
        const rawPub = Uint8Array.from(atob(jwk.x.replace(/-/g,"+").replace(/_/g,"/")), c => c.charCodeAt(0));
        let n = BigInt("0x" + [...rawPub].map(b => b.toString(16).padStart(2,"0")).join(""));
        let b58 = ""; while (n > 0n) { b58 = B58C[Number(n%58n)] + b58; n = n/58n; }
        for (const b of rawPub) { if (b === 0) b58 = "1" + b58; else break; }
        const orderlyKey = "ed25519:" + b58;

        // ── EIP-712 typed data for Orderly key registration ──
        const ts  = Date.now();
        const exp = ts + 365 * 24 * 60 * 60 * 1000;
        const msg = { brokerId: BROKER, chainId: CHAIN, orderlyKey, scope: "read,trading", timestamp: ts, expiration: exp };
        const typedData = {
          types: {
            EIP712Domain: [
              { name: "name",              type: "string"  },
              { name: "version",           type: "string"  },
              { name: "chainId",           type: "uint256" },
              { name: "verifyingContract", type: "address" },
            ],
            AddOrderlyKey: [
              { name: "brokerId",   type: "string"  },
              { name: "chainId",    type: "uint256" },
              { name: "orderlyKey", type: "string"  },
              { name: "scope",      type: "string"  },
              { name: "timestamp",  type: "uint64"  },
              { name: "expiration", type: "uint64"  },
            ],
          },
          primaryType: "AddOrderlyKey",
          domain: { name: "Orderly", version: "1", chainId: CHAIN, verifyingContract: VC },
          message: msg,
        };

        // ── EIP-712 sign via Bankr ──
        const s2 = await fetch(`${BANKR_API}/wallet/sign`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-API-Key": bankrApiKey },
          body: JSON.stringify({ signatureType: "eth_signTypedData_v4", typedData }),
        });
        const d2 = await s2.json();
        if (!d2.success || !d2.signature) {
          return json({
            error: "Bankr EIP-712 sign failed", detail: d2,
            hint: "API key may have 'allowed recipients' restrictions blocking EIP-712 — generate a clean key at bankr.bot/api",
          }, request, 400);
        }

        // ── Register key with Orderly ──
        const rh = { "Content-Type": "application/json" };
        if (accountId) rh["X-Account-Id"] = accountId;
        const regRes  = await fetch(`${ORDERLY_BASE}/v1/orderly_key`, {
          method: "POST", headers: rh,
          body: JSON.stringify({ message: msg, signature: d2.signature, userAddress: walletNorm, orderlyKey }),
        });
        const regData = await regRes.json();
        if (!accountId) accountId = regData?.data?.account_id ?? null;

        // ── Store in KV ──
        // Stored only on Orderly's success, and never the seed (seedVault.mjs explains why).
        if (regData.success === true) {
          await env.LAB_STORE.put("user:" + walletNorm, JSON.stringify({
            accountId, orderlyKey, registeredAt: Date.now(),
          }));
          return json({ ok: true, walletAddress: walletNorm, orderlyKey, accountId }, request);
        } else {
          return json({ error: "Orderly registration failed", detail: regData }, request, 400);
        }
      } catch (e) {
        logError("registration-failed", e); return json({ error: "registration failed" }, request, 500);
      }
    }

    // ── /proxy/registration-nonce — GET Orderly registration nonce (CORS proxy) ──
    if (parts[0] === "proxy" && parts[1] === "registration-nonce" && request.method === "GET") {
      try {
        const r = await fetch("https://api-evm.orderly.org/v1/registration_nonce");
        const d = await r.json();
        return new Response(JSON.stringify(d), { headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
      } catch (e) {
        return new Response(JSON.stringify({ error: logError("registration-nonce", e) }), { status: 500, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
      }
    }

    // ── /proxy/register-account — create an Orderly account (browser-signed EIP-712 Registration) ──
    if (parts[0] === "proxy" && parts[1] === "register-account" && request.method === "POST") {
      let rb;
      try { rb = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      try {
        const r = await fetch("https://api-evm.orderly.org/v1/register_account", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(rb),
        });
        const d = await r.json();
        return new Response(JSON.stringify(d), { status: 200, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
      } catch (e) {
        return new Response(JSON.stringify({ error: logError("register-account", e) }), { status: 500, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
      }
    }


    // ── /register-orderly-key — deterministic wallet registration ───────────────
    // Flow: personal_sign("nexus-trading-key-v1") -> /derive-key -> EIP-712 sign -> /proxy/register-key
    // No private keys stored anywhere. Same wallet = same trading key every session.
    if (parts[0] === "register-orderly-key" && request.method === "GET") {
      if (v1RegisterOff(env)) {
        return new Response(registerPageV2Html(), { status: 200, headers: { "Content-Type": "text/html;charset=UTF-8" } });
      }
      const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Nexus - Connect Trading Wallet</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:monospace;background:#0a0a0b;color:#a1a1aa;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px}
.wrap{max-width:560px;width:100%}
h1{color:#f4f4f5;font-size:1.1rem;border-top:3px solid #fbbf24;padding-top:14px;letter-spacing:2px;margin-bottom:6px}
p.sub{color:#71717a;font-size:.75rem;margin-bottom:24px;line-height:1.7}
button{width:100%;background:#ededf0;color:#0a0a0b;border:none;padding:14px;border-radius:6px;font-family:monospace;font-size:.9rem;font-weight:bold;cursor:pointer;margin:8px 0;letter-spacing:1px}
button:disabled{opacity:.3;cursor:not-allowed}
.status{padding:13px 16px;border-radius:6px;font-size:.82rem;margin:10px 0;line-height:1.7}
.ok{background:#141416;border:1px solid #ededf0;color:#f4f4f5}
.err{background:#141416;border:1px solid #fbbf24;color:#fbbf24}
.info{background:#141416;border:1px solid #33333a;color:#a1a1aa}
</style>
</head>
<body>
<div class="wrap">
  <h1>NEXUS - CONNECT TRADING WALLET</h1>
  <p class="sub">Links your wallet to Nexus via Orderly Network.<br>
  Two MetaMask prompts. No private keys stored anywhere.<br>
  Same wallet always derives the same trading key.</p>
  <button id="btn">Connect MetaMask &amp; Register</button>
  <div id="out"></div>
</div>
<script>
const BROKER = "nexus_trading", CHAIN = 42161;
const VC = "0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC";
const MSG = "nexus-trading-key-v1";
function st(h,c){document.getElementById("out").innerHTML='<div class="status '+c+'">'+h+'</div>';}
async function go(){
  const btn=document.getElementById("btn");
  btn.disabled=true;
  try{
    if(!window.ethereum) throw new Error("MetaMask not found.");
    st("Step 1 / 3 - Connecting wallet...","info");
    const [wallet] = await ethereum.request({method:"eth_requestAccounts"});
    try{await ethereum.request({method:"wallet_switchEthereumChain",params:[{chainId:"0xa4b1"}]});}catch(_){}

    st("Step 2 / 3 - Sign to derive your trading key (MetaMask)...","info");
    const deriveSig = await ethereum.request({method:"personal_sign",params:[MSG,wallet]});
    const dk = await (await fetch("/derive-key",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({walletSig:deriveSig})})).json();
    if(!dk.orderlyKey) throw new Error("Derivation failed: "+JSON.stringify(dk));
    const ok = dk.orderlyKey;

    st("Step 3 / 3 - Register key with Orderly (MetaMask)...","info");
    const ts=Date.now(), exp=ts+365*24*60*60*1000;
    const msg={brokerId:BROKER,chainId:CHAIN,orderlyKey:ok,scope:"read,trading",timestamp:ts,expiration:exp};
    const td={
      types:{
        EIP712Domain:[{name:"name",type:"string"},{name:"version",type:"string"},{name:"chainId",type:"uint256"},{name:"verifyingContract",type:"address"}],
        AddOrderlyKey:[{name:"brokerId",type:"string"},{name:"chainId",type:"uint256"},{name:"orderlyKey",type:"string"},{name:"scope",type:"string"},{name:"timestamp",type:"uint64"},{name:"expiration",type:"uint64"}]
      },
      primaryType:"AddOrderlyKey",
      domain:{name:"Orderly",version:"1",chainId:CHAIN,verifyingContract:VC},
      message:msg
    };
    const sig = await ethereum.request({method:"eth_signTypedData_v4",params:[wallet,JSON.stringify(td)]});
    const res = await (await fetch("/proxy/register-key",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:msg,signature:sig,userAddress:wallet,orderlyKey:ok})})).json();
    console.log("Orderly:",res);
    if(res.success||res.data){
      st("Wallet connected to Nexus!<br><br>Wallet: <b>"+wallet+"</b><br>Key: <b>"+ok.slice(0,30)+"...</b><br><br>Open Bankr terminal in wallet mode, install the Nexus skill, and start trading.","ok");
      btn.textContent="Registered";
    } else {
      throw new Error(JSON.stringify(res));
    }
  }catch(e){
    st("Error: "+e.message,"err");
    btn.disabled=false; btn.textContent="Retry";
  }
}
document.getElementById("btn").addEventListener("click",go);
</script>
</body>
</html>`;
      return new Response(html, { status: 200, headers: { "Content-Type": "text/html;charset=UTF-8", "Access-Control-Allow-Origin": "*" } });
    }

    // ── POST /agent/backtest/sweep — rank a grid of configs (PRO) ────────────
    // Fetches each symbol's data once, runs ~27 mode×threshold×exit variants, and
    // returns them ranked by net P&L — the terminal sweep, in-app.
    if (parts[0] === "agent" && parts[1] === "backtest" && parts[2] === "sweep" && request.method === "POST") {
      let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { config } = body || {};
      const who = await sessionOrV1Caller(env, body, { recover: recoverEthAddress, v1Error: { error: "walletSig_required", hint: "Backtesting requires a 24h trading session (`session` + walletAddress) or walletSig = sign_message('nexus-trading-key-v1')." } });
      if (!who.ok) return json(who.body, request, who.status);
      const caller = who.wallet;
      if (!(await walletIsPro(caller, env))) return json({ error: "pro_backtest_locked", hint: "Strategy backtesting is a Nexus PRO feature — hold ARCHITECT-tier $NEXUS or subscribe." }, request, 402);
      const symbols = (Array.isArray(config?.symbols) && config.symbols.length ? config.symbols : ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"]).slice(0, 3);
      const days = Math.min(90, Math.max(7, Number(body.days) || 60));
      // BASIS_FADE → the basis sweep: confirm (none / CVD / smart) × exits × hold, over the
      // markets + window the recorded basis history actually covers.
      if (config?.signalMode === "BASIS_FADE") {
        try {
          const [base, cvd, smart] = await Promise.all([
            loadFlowHistForBacktest(symbols, env),
            loadFlowHistForBacktest(symbols, env, { needCvd: true }),
            loadFlowHistForBacktest(symbols, env, { needSmart: true }),
          ]);
          const runSymbols = base.matureSymbols;
          if (!runSymbols.length) {
            return json({ days, symbols, results: [], untestable: true, basisCoverage: base.perSymbol, note: `No market has enough recorded basis history yet (${flowCoverageText(base.perSymbol)}; needs ${BASIS_BACKTEST_MIN_DAYS}d + ${BASIS_BACKTEST_MIN_SAMPLES} samples).` }, request);
          }
          const cvdOk = runSymbols.every((s) => cvd.flowBySymbol[s]);
          const smartOk = runSymbols.every((s) => smart.flowBySymbol[s]);
          const flowBySymbol = {};
          for (const s of runSymbols) {
            flowBySymbol[s] = {
              basisHist: base.flowBySymbol[s].basisHist,
              cvdHist: cvdOk ? cvd.flowBySymbol[s].cvdHist : [], oiHist: cvdOk ? cvd.flowBySymbol[s].oiHist : [],
              smHist: smartOk ? smart.flowBySymbol[s].smHist : [],
            };
          }
          const confirms = [null, ...(cvdOk ? ["CVD"] : []), ...(smartOk ? ["SMART"] : [])];
          const windows = [base.windowDays, ...(cvdOk ? [cvd.windowDays] : []), ...(smartOk ? [smart.windowDays] : [])];
          const bDays = Math.max(7, Math.min(days, ...windows));
          const sweep = await runBasisSweep(config, { symbols: runSymbols, days: bDays }, flowBySymbol, { confirms });
          const skippedConfirms = [...(cvdOk ? [] : ["CVD"]), ...(smartOk ? [] : ["SMART"])];
          return json({
            ...sweep, basisWindowDays: bDays, basisCoverage: base.perSymbol, excludedSymbols: base.staleSymbols,
            note: `Basis sweep over ${bDays}d of recorded history on ${shortSymbols(runSymbols)} — ${sweep.results.length} variants (confirm × exits × hold), fees included. Ranked by net; prefer rows net-positive on most markets (posSymbols), not the single best.${skippedConfirms.length ? ` Not in the grid (confirm series not deep enough on every market yet): ${skippedConfirms.join(", ")}.` : ""}`,
          }, request);
        } catch (e) {
          console.error("[sweep] basis error:", e);
          logError("sweep-failed", e); return json({ error: "sweep failed" }, request, 500);
        }
      }
      try {
        // Fold CONFLUENCE / OI_ONLY into the discovery grid only once recorded OI is
        // deep enough; until then the sweep stays funding/price-only (still honest).
        const oi = await loadOiHistForBacktest(symbols, env);
        const sweep = await runSweep(config || {}, { symbols, days }, oi.oiMature ? oi.oiHistBySymbol : {});
        return json({ ...sweep, oiTested: oi.oiMature, oiCoverage: oi.gate }, request);
      } catch (e) {
        console.error("[sweep] error:", e);
        logError("sweep-failed", e); return json({ error: "sweep failed" }, request, 500);
      }
    }

    // ── POST /agent/validate — WALK-FORWARD robustness verdict (PRO) ─────────
    // The honest layer over backtest: replays the config across a DIVERSE symbol
    // universe AND multiple time folds, and returns ROBUST / FRAGILE / NOT_ROBUST.
    // This is the "verify, don't trust" test — an edge that only works on one symbol
    // in one window is NOT_ROBUST here, by design. PRO-gated (same as backtest).
    if (parts[0] === "agent" && parts[1] === "validate" && request.method === "POST") {
      let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { config } = body || {};
      if (!config || typeof config !== "object") return json({ error: "config required" }, request, 400);
      const who = await sessionOrV1Caller(env, body, { recover: recoverEthAddress, v1Error: { error: "walletSig_required", hint: "Validation requires a 24h trading session (`session` + walletAddress) or walletSig = sign_message('nexus-trading-key-v1')." } });
      if (!who.ok) return json(who.body, request, who.status);
      const caller = who.wallet;
      if (!(await walletIsPro(caller, env))) return json({ error: "pro_validate_locked", hint: "Walk-forward validation is a Nexus PRO feature — hold ARCHITECT-tier $NEXUS or subscribe." }, request, 402);
      // Fixed diverse universe (cross-market breadth is the whole point) — capped so it
      // fits a Worker's subrequest budget. Cross-time via folds.
      const UNIVERSE = ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC", "PERP_BNB_USDC", "PERP_XRP_USDC", "PERP_LINK_USDC"];
      const days = Math.min(90, Math.max(28, Number(body.days) || 60));
      const folds = Math.min(6, Math.max(3, Number(body.folds) || 4));
      // BASIS_FADE: walk-forward over the markets with mature recorded basis (+ confirm)
      // history, window sized to that history so empty pre-history can't read as losing folds.
      if (config.signalMode === "BASIS_FADE") {
        const label = strategyLabel(config);
        const flow = await loadFlowHistForBacktest(UNIVERSE, env, { needCvd: config.basisConfirm === "CVD", needSmart: config.basisConfirm === "SMART", needLiq: config.basisConfirm === "LIQ" });
        if (flow.matureSymbols.length < MIN_VALIDATE_SYMBOLS) {
          return json({
            days, folds, symbols: flow.matureSymbols, totalSymbols: flow.matureSymbols.length, perSymbol: [],
            untestable: true, strategyLabel: label, basisCoverage: flow.perSymbol, excludedSymbols: flow.staleSymbols,
            note: `${label} needs at least ${MIN_VALIDATE_SYMBOLS} markets with ${BASIS_BACKTEST_MIN_DAYS}d+ recorded basis history to walk-forward — ${flow.matureSymbols.length} qualify (${flowCoverageText(flow.perSymbol)}).`,
          }, request);
        }
        const bDays = Math.max(14, Math.min(days, flow.windowDays));
        try {
          const result = await walkForwardValidate(config, { symbols: flow.matureSymbols, days: bDays, folds }, {}, flow.flowBySymbol);
          return json({
            ...result, untestable: false, strategyLabel: label, gatesSkipped: backtestGateSupport(config).skipped,
            basisCoverage: flow.perSymbol, excludedSymbols: flow.staleSymbols, basisWindowDays: bDays,
            note: `${label} walk-forwarded on ${flow.matureSymbols.length} markets over ${bDays}d of recorded basis history, ${folds} folds, fees included.${flow.staleSymbols.length ? ` Excluded — not enough recorded history: ${shortSymbols(flow.staleSymbols)}.` : ""}`,
          }, request);
        } catch (e) {
          console.error("[validate] basis error:", e);
          logError("validate-failed", e); return json({ error: "validate failed" }, request, 500);
        }
      }
      const needsOi = ["CONFLUENCE", "OI_ONLY"].includes(config.signalMode);
      const oi = needsOi ? await loadOiHistForBacktest(UNIVERSE, env) : null;
      // ⚠️ Validate the markets that ACTUALLY have mature recorded OI. This used to gate on
      // min(days) across the whole fixed universe, so one never-recorded symbol (BNB/XRP/
      // LINK are only logged when a user watchlists them) reported "0/14d · still maturing"
      // for a config that /agent/backtest simultaneously reported testable over 81d.
      const runSymbols = needsOi ? oi.matureSymbols : UNIVERSE;
      const untestable = needsOi && runSymbols.length < MIN_VALIDATE_SYMBOLS;
      const label = strategyLabel(config);
      const gatesSkipped = backtestGateSupport(config).skipped;
      const oiInfo = needsOi ? { oiCoverage: oi.gate.perSymbol, excludedSymbols: oi.staleSymbols } : {};
      try {
        if (untestable) {
          // Don't burn a 6-symbol x 60d fetch just to report zeros.
          return json({
            days, folds, symbols: runSymbols, totalSymbols: runSymbols.length, perSymbol: [],
            untestable: true, strategyLabel: label, gatesSkipped, ...oiInfo,
            note: `${label} needs at least ${MIN_VALIDATE_SYMBOLS} markets with ${OI_BACKTEST_MIN_DAYS}d+ recorded OI to walk-forward — ${runSymbols.length} qualify. Coverage: ${oiCoverageText(oi.gate.perSymbol)}. (The brain records OI for core BTC/ETH/SOL plus watchlisted symbols, so the rest stay at 0 until someone watches them.)`,
          }, request);
        }
        const result = await walkForwardValidate(config, { symbols: runSymbols, days, folds }, needsOi ? oi.oiHistMature : {});
        return json({
          ...result, untestable: false, strategyLabel: label, gatesSkipped, ...oiInfo,
          note: needsOi
            ? `${label} walk-forwarded on ${runSymbols.length} markets with mature recorded OI (${oi.matureMinDays}d+)${oi.staleSymbols.length ? ` — excluded, no recorded OI yet: ${shortSymbols(oi.staleSymbols)}` : ""}.`
            : null,
        }, request);
      } catch (e) {
        console.error("[validate] error:", e);
        logError("validate-failed", e); return json({ error: "validate failed" }, request, 500);
      }
    }

    // ── POST /agent/backtest — run a config over real history (PRO) ──────────
    // "Test my strategy": replays the given config over Orderly OHLC + funding
    // history using the deployed deriveSignal/evaluateExit, returns per-symbol +
    // combined stats. PRO-gated (walletSig → ecrecover → walletIsPro). Read-only.
    // Note: CONFLUENCE/OI_ONLY are testable once recorded oi:hist matures past the gate
    // (loadOiHistForBacktest); until then they're flagged untestable + surfaced to the UI.
    if (parts[0] === "agent" && parts[1] === "backtest" && request.method === "POST") {
      let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { config } = body || {};
      if (!config || typeof config !== "object") return json({ error: "config required" }, request, 400);
      const who = await sessionOrV1Caller(env, body, { recover: recoverEthAddress, v1Error: { error: "walletSig_required", hint: "Backtesting requires a 24h trading session (`session` + walletAddress) or walletSig = sign_message('nexus-trading-key-v1')." } });
      if (!who.ok) return json(who.body, request, who.status);
      const caller = who.wallet;
      if (!(await walletIsPro(caller, env))) {
        return json({ error: "pro_backtest_locked", hint: "Strategy backtesting is a Nexus PRO feature — hold ARCHITECT-tier $NEXUS or subscribe." }, request, 402);
      }
      const symbols = (Array.isArray(config.symbols) && config.symbols.length ? config.symbols : ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC"]).slice(0, 3);
      const days = Math.min(90, Math.max(7, Number(body.days) || 60));
      // OI-dependent modes (CONFLUENCE / OI_ONLY) become testable once the brain's
      // recorded oi:hist has matured — load it, gate on coverage, feed the engine
      // only when deep enough; otherwise stay honestly "untestable".
      // BASIS_FADE replays off RECORDED basis history (+ the CVD / smart-money series its
      // confirm needs), evaluated exactly as the brain would at each bar close (shared rules,
      // prefix-only — no lookahead). Only markets whose recorded series clear the maturity
      // bar run; the rest are NAMED. The window is sized to the data that exists.
      if (config.signalMode === "BASIS_FADE") {
        const label = strategyLabel(config);
        const flow = await loadFlowHistForBacktest(symbols, env, { needCvd: config.basisConfirm === "CVD", needSmart: config.basisConfirm === "SMART", needLiq: config.basisConfirm === "LIQ" });
        if (!flow.anyMature) {
          return json({
            days, symbols, untestable: true, strategyLabel: label, basisCoverage: flow.perSymbol,
            combined: { trades: 0, winRate: 0, netUsd: 0 }, perSymbol: [],
            note: `${label} replays off recorded basis history — no market here qualifies yet (${flowCoverageText(flow.perSymbol)}; needs ${BASIS_BACKTEST_MIN_DAYS}d + ${BASIS_BACKTEST_MIN_SAMPLES} samples).`,
          }, request);
        }
        const bDays = Math.max(7, Math.min(days, flow.windowDays));
        try {
          const result = await backtestConfig(config, { symbols: flow.matureSymbols, days: bDays }, {}, flow.flowBySymbol);
          return json({
            ...result, untestable: false, strategyLabel: label, gatesSkipped: backtestGateSupport(config).skipped,
            basisCoverage: flow.perSymbol, excludedSymbols: flow.staleSymbols, basisWindowDays: bDays,
            note: `${label} replayed over ${bDays}d of recorded basis history${config.basisConfirm ? ` + the ${config.basisConfirm === "CVD" ? "CVD" : config.basisConfirm === "SMART" ? "smart-money" : "liquidation"} series` : ""}, bar by bar as the agent would have seen it (first ~2d are warm-up). Fees included.${flow.staleSymbols.length ? ` Excluded — not enough recorded history yet: ${shortSymbols(flow.staleSymbols)}.` : ""}`,
          }, request);
        } catch (e) {
          console.error("[backtest] basis error:", e);
          logError("backtest-failed", e); return json({ error: "backtest failed" }, request, 500);
        }
      }
      const needsOi = ["CONFLUENCE", "OI_ONLY"].includes(config.signalMode);
      const oi = needsOi ? await loadOiHistForBacktest(symbols, env) : null;
      // Per-symbol gate (same fix as /agent/validate): run the markets with mature recorded
      // OI and name the ones excluded; only when NONE qualify is the run honestly inert.
      const runSymbols = needsOi && oi.anyMature ? oi.matureSymbols : symbols;
      const untestable = needsOi && !oi.anyMature;
      const label = strategyLabel(config);
      const gatesSkipped = backtestGateSupport(config).skipped;
      try {
        const result = await backtestConfig(config, { symbols: runSymbols, days }, needsOi ? oi.oiHistMature : {});
        return json({
          ...result, untestable, strategyLabel: label, gatesSkipped,
          ...(needsOi ? { oiCoverage: oi.gate.perSymbol, excludedSymbols: oi.staleSymbols } : {}),
          ...(needsOi && oi.anyMature ? { oiWindowDays: oi.matureMinDays } : {}),
          note: untestable
            ? `${label} needs recorded OI history — no market here qualifies yet (${oiCoverageText(oi.gate.perSymbol)}; needs ${OI_BACKTEST_MIN_DAYS}d + ${OI_BACKTEST_MIN_SAMPLES} samples). Entries shown are funding/price-driven only; test MOMENTUM / MEAN_REVERSION / FUNDING_ONLY for a full backtest.`
            : (needsOi ? `${label} tested over ${oi.matureMinDays}d of recorded OI history (funding+price span the full ${days}d)${oi.staleSymbols.length ? ` — excluded, no recorded OI yet: ${shortSymbols(oi.staleSymbols)}` : ""}.` : null),
        }, request);
      } catch (e) {
        console.error("[backtest] error:", e);
        logError("backtest-failed", e); return json({ error: "backtest failed" }, request, 500);
      }
    }

    // ── GET /signals/context/:symbol — funding/OI percentile-vs-history ──────
    // "Is this extreme?" context. FUNDING percentile uses Orderly's months of
    // funding history (rich NOW); OI percentile uses our recorded oi:hist (matures
    // over weeks → `building` until it has enough samples). Public read-only.
    // ── /proxy/ls?symbols=BTC,ETH,SOL — real long/short ACCOUNT ratio ──────────
    // Market Intel needs a live L/S ratio + a real long/short liquidation lean.
    // Binance's endpoint 451s from restricted regions (incl. our worker + most US
    // users), so we source it from OKX's public rubik stats (no key, not geo-fenced)
    // and proxy server-side to dodge CORS. Returns { BTC: 1.25, ... }; null when a
    // symbol has no data. Fail-soft per symbol so one gap never blanks the rest.
    if (parts[0] === "proxy" && parts[1] === "ls" && request.method === "GET") {
      const syms = (url.searchParams.get("symbols") || "BTC,ETH,SOL")
        .split(",").map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 12);
      const out = {};
      await Promise.all(syms.map(async (sym) => {
        out[sym] = null;
        try {
          const r = await fetch(`https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=${sym}&period=5m`);
          if (!r.ok) return;
          const d = await r.json();
          const latest = d?.data?.[0]; // [ts, ratio], newest first
          const v = latest ? parseFloat(latest[1]) : NaN;
          if (Number.isFinite(v)) out[sym] = Math.round(v * 1000) / 1000;
        } catch { /* leave null */ }
      }));
      return json({ ls: out, source: "okx", ts: Date.now() }, request);
    }

    // ── /proxy/twelvedata?symbols=SPX,DXY,GOLD — TradFi macro quotes ──────────
    // Server-held key (secret TWELVEDATA_KEY) so the copilot's get_macro tool never
    // ships a key to the browser. Fail-soft: returns {error} (not a throw) when the
    // key is unset, so the tool degrades to "not configured" rather than breaking.
    // KV-cached 60s (free-tier request budgets are small).
    if (parts[0] === "proxy" && parts[1] === "twelvedata" && request.method === "GET") {
      const key = env.TWELVEDATA_KEY;
      if (!key) return json({ error: "macro data not configured (TWELVEDATA_KEY unset)" }, request);
      const syms = (url.searchParams.get("symbols") || "SPX,DXY,GOLD")
        .split(",").map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 8);
      const CACHE_KEY = `proxy:twelvedata:${syms.join(",")}`;
      try {
        const c = await env.LAB_STORE.get(CACHE_KEY);
        if (c) { const p = JSON.parse(c); if (Date.now() - (p.ts || 0) < 60_000) return json(p, request); }
      } catch { /* recompute */ }
      try {
        const r = await fetch(`https://api.twelvedata.com/quote?symbol=${encodeURIComponent(syms.join(","))}&apikey=${key}`);
        const d = await r.json();
        // One symbol → flat object; many → keyed by symbol. Normalize to {sym:{price,change_pct}}.
        const one = (o) => o && o.symbol ? { price: Number(o.close), change_pct: Number(o.percent_change) } : null;
        const quotes = {};
        if (d && d.symbol) quotes[d.symbol] = one(d);
        else for (const k of Object.keys(d || {})) if (d[k] && d[k].symbol) quotes[k] = one(d[k]);
        const payload = { quotes, source: "twelvedata", ts: Date.now() };
        try { await env.LAB_STORE.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: 120 }); } catch { /* best-effort */ }
        return json(payload, request);
      } catch (e) { return json({ error: logError("twelvedata", e) }, request); }
    }

    // ── /proxy/taapi?symbol=BTC&interval=1h&indicators=rsi,macd — TA indicators ──
    // Server-held key (secret TAAPI_KEY). Free tier is one indicator per request +
    // rate-limited, so we fetch a small bounded set sequentially and KV-cache 120s.
    if (parts[0] === "proxy" && parts[1] === "taapi" && request.method === "GET") {
      const key = env.TAAPI_KEY;
      if (!key) return json({ error: "indicator data not configured (TAAPI_KEY unset)" }, request);
      const sym = String(url.searchParams.get("symbol") || "BTC").toUpperCase().replace(/^PERP_/, "").replace(/_USDC$/, "").replace(/[^A-Z0-9]/g, "");
      const interval = String(url.searchParams.get("interval") || "1h").toLowerCase();
      const ALLOWED = new Set(["rsi", "macd", "ema", "bbands"]);
      const inds = (url.searchParams.get("indicators") || "rsi,macd")
        .split(",").map((s) => s.trim().toLowerCase()).filter((s) => ALLOWED.has(s)).slice(0, 3);
      if (!sym || !inds.length) return json({ error: "symbol + at least one of rsi,macd,ema,bbands required" }, request);
      const CACHE_KEY = `proxy:taapi:${sym}:${interval}:${inds.join(",")}`;
      try {
        const c = await env.LAB_STORE.get(CACHE_KEY);
        if (c) { const p = JSON.parse(c); if (Date.now() - (p.ts || 0) < 120_000) return json(p, request); }
      } catch { /* recompute */ }
      const pair = `${sym}/USDT`;
      const indicators = {};
      for (const ind of inds) {
        try {
          const r = await fetch(`https://api.taapi.io/${ind}?secret=${key}&exchange=binance&symbol=${encodeURIComponent(pair)}&interval=${encodeURIComponent(interval)}`);
          const d = await r.json();
          indicators[ind] = (d && d.error) ? null : d;
        } catch { indicators[ind] = null; }
      }
      const payload = { symbol: sym, interval, indicators, source: "taapi", ts: Date.now() };
      try { await env.LAB_STORE.put(CACHE_KEY, JSON.stringify(payload), { expirationTtl: 180 }); } catch { /* best-effort */ }
      return json(payload, request);
    }

    if (parts[0] === "signals" && parts[1] === "context" && parts[2] && request.method === "GET") {
      const symbol = parts[2];
      const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
      let rates = [];
      try {
        for (let page = 1; page <= 5; page++) {
          const r = await fetch(`https://api-evm.orderly.org/v1/public/funding_rate_history?symbol=${symbol}&page=${page}&size=100`);
          const d = await r.json();
          const rows = d?.data?.rows || [];
          rates.push(...rows.map((x) => Number(x.funding_rate)).filter(Number.isFinite));
          if (rows.length < 100) break;
        }
      } catch { /* ignore */ }
      const cur = rates.length ? rates[0] : null; // rows are newest-first
      const funding = cur == null ? null : {
        value: cur, pct: percentileRank(rates, cur), samples: rates.length,
        days: Math.round(rates.length / 3), // ~3 settlements/day
        min: Math.min(...rates), max: Math.max(...rates),
      };
      let oi = null;
      try {
        const raw = await AGENT_KV.get(`oi:hist:${symbol}`);
        const s = oiStats(raw ? JSON.parse(raw) : []);
        oi = { building: s.building, samples: s.samples, ...(s.oi || {}) };
      } catch { /* ignore */ }
      return json({ symbol, funding, oi }, request);
    }

    // ── GET /agent/{oi,candle,basis,flow}-history — recorded series, read-only (routes-flowhist.mjs) ─────
    {
      const flowRes = (await handleSeriesHistory(parts, request, env)) || (await handleFlowHistory(parts, request, env));
      if (flowRes) return flowRes;
    }

    // ── GET /intel/persistence/:coin + /intel/beta/:coin — per-coin reads over oi:hist (routes-coinreads.mjs) ──
    {
      const coinRes = await handleCoinReads(parts, request, env);
      if (coinRes) return coinRes;
    }

    // ── GET /intel/universe — which markets could be recorded (read-only report) ──
    // Ranks every Orderly perp that OKX also lists as spot + USDT perp by liquidity on all three legs
    // (universe.mjs). It changes nothing: the recorder reads app/lib/recordedUniverse.mjs, edited by review only.
    // Three upstream reads, cached 30 min; a failed leg is named and nothing is cached.
    if (parts[0] === "intel" && parts[1] === "universe" && !parts[2] && request.method === "GET") {
      const CACHE = "universe:candidates:v2"; // v2 = signed-off floors + price-match check + holdout flags
      const cached = await env.LAB_STORE.get(CACHE);
      if (cached) return json(JSON.parse(cached), request);
      const [ord, spot, swap] = await Promise.all([
        fetchAllFuturesDetailed(),
        okxJson("https://www.okx.com/api/v5/market/tickers?instType=SPOT"),
        okxJson("https://www.okx.com/api/v5/market/tickers?instType=SWAP"),
      ]);
      const failed = [];
      if (!ord.rows.length) failed.push(`orderly: ${ord.why || "empty"}`);
      if (spot.code !== "0") failed.push(`okx spot: ${spot.msg || spot.code}`);
      if (swap.code !== "0") failed.push(`okx perp: ${swap.msg || swap.code}`);
      if (failed.length) return json({ ok: false, error: failed.join("; ") }, request, 503);
      const report = { ok: true, asOf: new Date().toISOString(), recorded: [...RECORDED_COINS], holdout: [...HOLDOUT_COINS], ...rankUniverse({ orderlyRows: ord.rows, okxSpot: spot.data, okxSwap: swap.data, rules: UNIVERSE_RULES }) };
      await env.LAB_STORE.put(CACHE, JSON.stringify(report), { expirationTtl: 1800 });
      return json(report, request);
    }

    // ── GET /intel/axis-backtest — the AXIS SCORECARD (walk-forward event study) ──
    // For each candidate read, pool every hour it fired across the core coins and measure
    // the FORWARD return (no lookahead) + walk-forward stability → PREDICTIVE / PROMISING /
    // NOISE / INSUFFICIENT. Reads only the self-logged series (oi/cvd/sm:hist), so it stays
    // INSUFFICIENT until that history matures (~Sept 14) — by design. Cached 1h; heavy KV.
    if (parts[0] === "intel" && parts[1] === "axis-backtest" && request.method === "GET") {
      const url2 = new URL(request.url);
      const min = Math.max(8, Math.min(200, parseInt(url2.searchParams.get("min") || "20", 10) || 20));
      const CACHE = axisbtCacheKey(min); // v27 = + smart_consensus_2x (registered 2026-11-14, lens-reads-prereg.md A) + its overlap pair with smart_follow · v26 = + funding_basis_split (registered 2026-11-07, funding-basis-split-prereg.md) + its overlap pair with confluence_follow · v25 = overlap pair oi_div_reversal × oi_div_reversal_4h (#271) · v24 = + btc_lead_lag (registered 2026-11-07, btc-lead-lag-prereg.md); the holdout line gets BTC as context only · v23 = overlap block covers batch 3 (OVERLAP_PAIRS) · v22 = + batch 3 (session_fade, level_reclaim_tight, spot_absorb; registered 2026-11-06) and spotcvd:hist in each coin set · v21 = + `stressStudy` (the registered stress-hour study, judged live by stressGrading.mjs, docs/research/stress-hours-prereg.md) · v20 = exits fill at their level, not the hour's extreme (stepExit, docs/research/level-reclaim-exit-gap.md) · v19 = price spine: first oi:hist row in an hour wins (docs/research/price-spine-drift-2026-10-29.md) · v18 = + oi_coil_break (registered 2026-10-27, docs/research/oi-coil-break-prereg.md) · v17 = + oi_div_reversal_4h (registered 2026-10-27, docs/research/oi-div-reversal-4h-prereg.md) · v16 = + `regimeWindow` on basis_x_cvd (main + holdout) and the BTC regime day counts (docs/research/graded-exit-regime-prereg.md) · v15 = funding block carries `feesNetBps` (fee-net on the same covered trades) · v14 = + `exitGraded.funding` (the graded exit also net of the funding paid while open, an estimate; informational) · v13 = + the four registered explorer reads (level_reclaim, oi_div_reversal, session_momentum, confluence_follow) · v12 = main-card oos leaves holdout coins out (SUI was on both lines) · v11 = + read pipeline (`oos` per registered read, `pipeline` stages, rsi_reset_deep holdout + graded exit, `overlap`) · v10 = + `holdout` line (8 coins never pooled into the main card) · v9 = + `exitGraded` (the R contract as the agent trades it: fees in, market close at 168h) on basis_x_cvd · v8 = BELOW_RANDOM rung (≤5%) in the shared ladder — bumped so no cached verdict mislabels a reliably-worse read · v7 = random-entry baseline per read + side (`random`) and the population `tide` — merged with v6's per-horizon `drift` (a parallel build); bumped so no v6 payload lacking `random` is served · v6 = + drift baseline · v5 = per-side splits + shadow exit · v4 = + basis_dev axes · v3 = `exit` + `exit24h` (one position per market, shared window, oos)
      // Built on its own hourly cron (SCOREBOARD_CRON), served from KV; a request builds only when no copy
      // exists, and a failed build serves the last good copy marked stale (scoreboardCache.mjs).
      try { return json(await serveScoreboard(env.LAB_STORE, CACHE, () => buildAxisScorecard(env, min), { waitUntil: (p) => ctx.waitUntil(p) }), request); }
      catch (e) { return json({ ok: false, error: "scoreboard_unavailable", detail: whyFailed(e) }, request, 503); }
    }

    // ── GET /intel/evidence?axis=basis_x_cvd&hold=12|24 — does the SIGNAL carry information? ──
    // The preset's exact signal (AXIS_EXITS: signal, confirm, sizing, exit) replayed on EVERY market
    // with mature recorded history, each on its own, trades pooled, then the random-entry baseline
    // on the pool (+ how many trades a verdict still needs). Public + read-only (recorded series +
    // public candles), cached 1h — so the Oct-15 routine can read it without a wallet signature.
    // ⚠️ Markets move together: the pool is an honest aggregate, not independent tests.
    if (parts[0] === "intel" && parts[1] === "evidence" && request.method === "GET") {
      const q = new URL(request.url).searchParams;
      const axis = q.get("axis") || "basis_x_cvd";
      const contract = AXIS_EXITS[axis];
      if (!contract) return json({ ok: false, error: "unknown_axis", axes: Object.keys(AXIS_EXITS) }, request, 400);
      const hold = [contract.maxHoldHours, 24].includes(Number(q.get("hold"))) ? Number(q.get("hold")) : contract.maxHoldHours;
      const CACHE = `evidence:v6:${axis}:${hold}`; // v6 = exits fill at their level (stepExit) · v5 = price spine: first oi:hist row in an hour wins · v4 = holdout coins left out · v3 = BELOW_RANDOM rung in the baseline verdict
      try { const c = await env.LAB_STORE.get(CACHE); if (c) return json(JSON.parse(c), request); } catch { /* ignore */ }
      // The holdout coins (recordedUniverse.mjs) never join this pool — they have their own line.
      const COINS = ["BTC", "ETH", "SOL", "XRP", "DOGE", "BNB", "ARB", "AVAX", "LINK", "HYPE", "SUI", "WLD"].filter((c) => !isHoldoutCoin(c));
      const symbols = COINS.map((c) => `PERP_${c}_USDC`);
      const config = {
        signalMode: contract.signalMode, ...(contract.basisConfirm ? { basisConfirm: contract.basisConfirm } : {}),
        tpPercent: contract.tpPercent, slPercent: contract.slPercent, maxHoldHours: hold,
        leverage: contract.leverage, capitalPerTrade: contract.capitalPerTrade,
      };
      try {
        const flow = await loadFlowHistForBacktest(symbols, env, { needCvd: contract.basisConfirm === "CVD", needSmart: contract.basisConfirm === "SMART", needLiq: contract.basisConfirm === "LIQ" });
        if (!flow.anyMature) return json({ ok: false, axis, hold, note: `No market has enough recorded history yet (${flowCoverageText(flow.perSymbol)}).` }, request);
        const days = Math.max(7, Math.min(60, flow.windowDays));
        // Candles from the brain's RECORDED hourly series (candle:hist, the same tape the scoreboard
        // grades on) — no burst of Orderly calls (12 markets × 3 chunks tripped a Cloudflare challenge).
        // Orderly only as a per-market fallback when the recorded series is short; a market that
        // still fails is EXCLUDED and named, never allowed to sink the whole run.
        const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
        const since = Math.floor(Date.now() / 1000) - days * 86400;
        const markets = [], failed = [];
        for (const symbol of flow.matureSymbols) {
          let candles = [];
          try {
            const raw = await AGENT_KV.get(`candle:hist:${symbol}`);
            candles = (raw ? JSON.parse(raw) : [])
              .map((c) => ({ t: Math.floor(Number(c.t) / 1000), o: +c.o, h: +c.h, l: +c.l, c: +c.c }))
              .filter((c) => c.t >= since && c.c > 0 && Number.isFinite(c.h) && Number.isFinite(c.l))
              .sort((a, b) => a.t - b.t);
          } catch { candles = []; }
          if (candles.length < days * 24 * 0.8) {
            try { candles = await fetchCandles(symbol, days); } catch { /* keep whatever was recorded */ }
          }
          if (candles.length < 48) { failed.push(symbol); continue; }
          markets.push({ symbol, candles, feeds: { fundingAt: () => 0, basisAt: basisAtForConfig(config, flow.flowBySymbol[symbol]) } });
        }
        if (!markets.length) return json({ ok: false, axis, hold, note: "No market had usable candles for the replay window.", failedSymbols: failed }, request);
        const ev = evidenceAcrossMarkets(markets, config);
        const out = {
          ok: true, asOf: new Date().toISOString(), axis, preset: contract.preset, hold, days, config,
          excludedSymbols: [...flow.staleSymbols, ...failed], strategyLabel: strategyLabel(config), ...ev,
        };
        try { await env.LAB_STORE.put(CACHE, JSON.stringify(out), { expirationTtl: 3600 }); } catch { /* best-effort */ }
        return json(out, request);
      } catch (e) {
        console.error("[evidence]", e);
        logError("evidence-failed", e); return json({ ok: false, error: "evidence_failed" }, request, 500);
      }
    }

    // ── GET /intel/{baserate,liquidations,liqmap,flow}/:coin — per-coin market reads (routes-coinreads.mjs) ──
    {
      const mktRes = await handleCoinMarketReads(parts, request, env);
      if (mktRes) return mktRes;
    }

    // ── POST /agent/hook/:token — TradingView / external signal webhook ──────
    // Token-authed (no walletSig — TradingView can't sign). The token only
    // authorizes order placement on the user's order-only key (can't withdraw) and
    // is rotatable. We validate + write the intent to KV; the exec cron picks it up
    // through the normal pipeline, inheriting every guardrail. Must be fast (<3s,
    // TV timeout) so it never places the order inline.
    if (parts[0] === "agent" && parts[1] === "hook" && parts[2] && request.method === "POST") {
      const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
      const metaRaw = await AGENT_KV.get(`agent:webhook:${parts[2]}`);
      if (!metaRaw) return json({ error: "invalid or revoked token" }, request, 401);
      const meta = JSON.parse(metaRaw);
      if (!meta.enabled) return json({ error: "webhook disabled" }, request, 403);
      // Arena-minted tokens are free but SCOPED: they only fire while the agent's
      // brain stays EXTERNAL (bring-your-own-brain). Without this check, /arena/
      // register would be a free ride around the PRO webhook gate for house
      // strategies (register → grab token → flip signalMode).
      if (meta.arena) {
        const cfgRaw = await AGENT_KV.get(`agent:config:${meta.address}`);
        let cfg = null; try { cfg = cfgRaw ? JSON.parse(cfgRaw) : null; } catch { /* ignore */ }
        if (!cfg || cfg.signalMode !== "EXTERNAL") {
          return json({ error: "arena_token_scope", hint: "Arena webhook tokens only work while signalMode is EXTERNAL. Use the PRO webhook (POST /agent/:address/webhook/enable) for house strategies." }, request, 403);
        }
      }
      let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      if (meta.passphrase && String(body.passphrase || "") !== meta.passphrase) {
        return json({ error: "bad passphrase" }, request, 401);
      }
      const parsed = parseWebhookAlert(body);
      if (!parsed.ok) return json({ error: parsed.error }, request, 400);
      // TEST/PING — answer with wiring diagnostics, queue nothing. Lets a builder
      // verify token + passphrase + agent state without risking a trade.
      if (parsed.action === "TEST") {
        const [cfgR, stR] = await Promise.all([
          AGENT_KV.get(`agent:config:${meta.address}`),
          AGENT_KV.get(`agent:state:${meta.address}`),
        ]);
        let cfg = null, st = null;
        try { cfg = cfgR ? JSON.parse(cfgR) : null; } catch { /* ignore */ }
        try { st = stR ? JSON.parse(stR) : null; } catch { /* ignore */ }
        return json({
          ok: true, test: true, queued: false,
          agent: {
            active: !!st?.active, mode: cfg?.mode || null, signalMode: cfg?.signalMode || null,
            holding: !!st?.current_position, trades_today: st?.trades_today ?? 0,
          },
          hint: "Wiring verified. Send {action: BUY|SELL|CLOSE, symbol, passphrase} to trade.",
        }, request);
      }
      const intent = {
        action: parsed.action, direction: parsed.direction, symbol: parsed.symbol,
        sizeOverride: parsed.sizeOverride, timestamp: Date.now(), source: "WEBHOOK",
      };
      // Short TTL: a stale alert self-expires so it can't fire late (exec also gates
      // on age). Latest write wins — exec consumes (deletes) on pickup.
      await AGENT_KV.put(`agent:webhook_signal:${meta.address}`, JSON.stringify(intent), { expirationTtl: 600 });
      return json({ ok: true, queued: intent }, request);
    }

    // ── /feed ──────────────────────────────────────────────
    // ── /agent/:address — agent config, state, trade history ──
    // ── TWAP — native time-sliced execution (our own, on the order-only key) ──
    // Build-vs-buy: we run TWAP on our infra instead of the marketplace plugin's
    // third-party hosted backend. `start` validates + plans the schedule (the SAME
    // twapSchedule the cron fires from), provisions the order-only key from walletSig
    // (identical derivation to the agent — cannot withdraw), and hands the schedule to
    // the exec cron. Owner-authed on mutations; GET status is public. Fail-soft.
    if (parts[0] === "twap" && parts[1]) {
      const address = parts[1].toLowerCase();
      const TWAP_KV = env.NEXUS_AGENT || env.LAB_STORE;
      const TWAP_ORDERLY = "https://api-evm.orderly.org";
      // walletSig (v1) or a trading session (v2, AUTH_V2_KEYS): agentAuth.mjs. null = the owner.
      const twapRefusal = async (body) => {
        const r = await agentOwnerRefusal(env, address, body, { recover: recoverEthAddress });
        return r ? json(r.body, request, r.status) : null;
      };

      // GET /twap/:address — public status (progress from the same pure summary).
      if (request.method === "GET" && !parts[2]) {
        const raw = await TWAP_KV.get(`twap:${address}`);
        if (!raw) return json({ active: false, twap: null }, request);
        const state = JSON.parse(raw);
        return json({ active: state.status === "ACTIVE", twap: { ...state, progress: twapProgress(state) } }, request);
      }

      // POST /twap/:address/start
      if (request.method === "POST" && parts[2] === "start") {
        let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
        { const denied = await twapRefusal(body); if (denied) return denied; }
        // One active TWAP per wallet (child orders net per symbol/account anyway).
        const existing = await TWAP_KV.get(`twap:${address}`);
        if (existing) { const s = JSON.parse(existing); if (s.status === "ACTIVE") return json({ error: "twap_active", hint: "A TWAP is already running for this wallet — cancel it first." }, request, 409); }
        const symbol = normalizeSymbol(body?.symbol);
        const side = String(body?.side || "").toUpperCase();
        if (!symbol) return json({ error: "symbol required (e.g. BTC or PERP_BTC_USDC)" }, request, 400);
        if (!["BUY", "SELL"].includes(side)) return json({ error: "side must be BUY or SELL" }, request, 400);
        const totalNotional = Number(body?.totalNotional);
        const durationMin = Number(body?.durationMin);
        const slices = Number(body?.slices);
        const leverage = Math.max(1, Math.min(50, Number(body?.leverage) || 1));
        if (!(totalNotional > 0) || !(durationMin > 0) || !(slices >= 2)) return json({ error: "totalNotional (>0), durationMin (>0), slices (>=2) required" }, request, 400);
        // Step size + min_notional live on /v1/public/info; mark on /v1/public/futures.
        const info = (await (await fetch(`${TWAP_ORDERLY}/v1/public/info/${symbol}`)).json())?.data || {};
        const fut = (await (await fetch(`${TWAP_ORDERLY}/v1/public/futures/${symbol}`)).json())?.data || {};
        const markPrice = Number(fut.mark_price);
        if (!(markPrice > 0)) return json({ error: `no mark price for ${symbol}` }, request, 400);
        const plan = twapSchedule({ totalNotional, durationMin, slices, side, markPrice, baseTick: info.base_tick, baseMin: info.base_min, minNotional: info.min_notional ?? 10 });
        if (!plan.ok) return json({ error: "unschedulable", reason: plan.reason, hint: "Increase total size, reduce slices, or check the market." }, request, 400);
        if (wantsV2(body)) {
          // v2: link to the wallet's stored key (a pointer, never the secret). The whole schedule must
          // finish before the key expires at Orderly, or its last slices could never be placed.
          const link = await v2KeyPointer(env, address);
          if (!link.ok) return json(link.body, request, link.status);
          if (!twapFitsKey({ now: Date.now(), durationMin, expiresAt: link.expiresAt })) {
            return json({ error: "key_expires_first", expiresAt: link.expiresAt, hint: "This TWAP would outlast your trading key. Rotate the key (POST /v2/key/begin) or shorten the TWAP." }, request, 409);
          }
          await TWAP_KV.put(`twap:key:${address}`, JSON.stringify(link.record));
        } else {
          // Provision the order-only key from walletSig (same derivation as the agent;
          // Orderly order-scope only — can trade, never withdraw).
          const recRaw = await env.LAB_STORE.get("user:" + address);
          if (!recRaw) return json({ error: "wallet_not_registered", hint: "Enable trading first (place one manual trade to generate the Orderly key)." }, request, 401);
          const rec = JSON.parse(recRaw);
          if (!rec.accountId) return json({ error: "wallet_not_registered", hint: "No Orderly account on file." }, request, 401);
          const secret = await agentSecretFromWalletSig(body.walletSig);
          const encryptedKey = await encryptSecret(secret, env);
          await TWAP_KV.put(`twap:key:${address}`, JSON.stringify({ tradingKey: encryptedKey, accountId: rec.accountId, registeredAt: Date.now(), enc: "v1" }));
        }
        await TWAP_KV.delete(`twap:cancel:${address}`);
        const state = {
          status: "ACTIVE", startedAt: Date.now(), createdAt: Date.now(),
          symbol, side, leverage, markAtStart: markPrice,
          intervalMs: plan.intervalMs, totalNotional,
          slices: plan.slices.map((s) => ({ ...s, done: false, orderId: null, error: null })),
        };
        await TWAP_KV.put(`twap:${address}`, JSON.stringify(state));
        const usersRaw = await TWAP_KV.get("twap:users");
        const users = usersRaw ? JSON.parse(usersRaw) : [];
        if (!users.includes(address)) { users.push(address); await TWAP_KV.put("twap:users", JSON.stringify(users)); }
        return json({ ok: true, twap: { ...state, progress: twapProgress(state) }, note: "TWAP scheduled — the exec cron fires each slice via your order-only key. Cancel anytime; already-filled slices remain your position." }, request);
      }

      // POST /twap/:address/cancel — dedicated flag key (can't race the state write).
      if (request.method === "POST" && parts[2] === "cancel") {
        let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
        { const denied = await twapRefusal(body); if (denied) return denied; }
        await TWAP_KV.put(`twap:cancel:${address}`, "1", { expirationTtl: 3600 });
        return json({ ok: true, note: "Cancel requested — the next exec tick stops new slices. Already-filled slices remain your position." }, request);
      }

      return json({ error: "not found" }, request, 404);
    }

    if (parts[0] === "agent" && parts[1]) {
      const address = parts[1].toLowerCase();
      // A house paper run (app/lib/housePaper.mjs) is read only: its id is a hash no one can sign for, and nothing may
      // change its config, mode, key or record (the setup job writes it once). Reads stay public like any agent's.
      if (isHousePaper(address) && request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS") {
        return json({ error: "house_paper_readonly", hint: "A house paper run is set up once and never changed. It trades on paper only." }, request, 403);
      }
      // Agent data MUST live in the same KV namespace the brain/exec Workers read
      // (binding NEXUS_AGENT). Falling back to LAB_STORE only if the binding is
      // somehow absent so the route never hard-crashes.
      const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;

      // ── Ownership auth for agent MUTATIONS ──────────────────────────────────
      // Every state-changing agent op (activate, config, mode, deactivate, kill,
      // resolve pending) is an account-control action and MUST prove the caller
      // owns :address — otherwise anyone who knows a wallet could kill an agent or
      // force-close its positions. Auth = a personal_sign of "nexus-trading-key-v1"
      // (same sig the skill/web already produce); we ecrecover it and require the
      // recovered address to equal :address. GET reads stay public.
      // Auth v2 step 3b: a body with `session` (AUTH_V2_KEYS) is checked as a trading session instead
      // (agentAuth.mjs). Pass the whole JSON body.
      const requireOwner = async (body) => {
        const r = await agentOwnerRefusal(env, address, body, { recover: recoverEthAddress });
        return r ? json(r.body, request, r.status) : null;
      };
      // Spec §C on the session path, ALWAYS (not behind AUTH_V2): arming AUTONOMOUS, or raising its
      // capitalPerTrade / leverage, needs the per-request challenge (GET /auth/challenge) on top of the
      // session, so a stolen session alone can't go live or size up. null = passed (nonce burned).
      const sessionChallenge = async (body, action) => {
        try { await checkChallenge(env, { action, wallet: address, nonce: body?.nonce, v2Sig: body?.v2Sig, now: Date.now() }); return null; }
        catch (e) { if (e instanceof KeyRefused) return json(e.body, request, e.status); throw e; }
      };
      const storedConfig = async () => { try { return JSON.parse((await AGENT_KV.get(`agent:config:${address}`)) || "null"); } catch { return null; } };
      // Paper → live arming (app/lib/liveArming.mjs): a pending kill and the live-entry pause, read for a live config.
      // A read that fails is null, and liveArmingRefusal refuses on null (fail closed).
      const liveArmCtx = async () => {
        try {
          const [kill, halt] = await Promise.all([AGENT_KV.get(`agent:kill:${address}`), AGENT_KV.get(LIVE_HALT_KEY)]);
          return { killPending: !!kill, halt: parseLiveHalt(halt) };
        } catch { return { killPending: null, halt: null }; }
      };
      const liveArmReply = (r) => json({ error: r.error, hint: r.hint }, request, r.status);

      // GET /agent/:address/gap — this wallet's paper run of a registered read vs the read's own run (routes-gap.mjs,
      // rule app/lib/executionGap.mjs). Public, read-only.
      if (request.method === "GET" && parts[2] === "gap") {
        const { status, body } = await gapFor(address, env);
        return json(body, request, status);
      }

      // GET /agent/:address/parity — LIVE-vs-GRADED parity (public, read-only)
      // Pairs every paper entry with the scoreboard event it traded (same market, side, basis
      // hour) and lists every graded event the agent was free to take but didn't. Explained
      // misses (position open, cooldown, daily caps, brain picked another market) are listed;
      // anything left is DRIFT between the live path and the grade. ?since=&until= (ISO or ms);
      // since defaults to where the record began (parityWindowStart), else 24h. Same KV series the
      // scoreboard reads, same axis generator — see app/lib/paperParity.mjs.
      if (request.method === "GET" && parts[2] === "parity") {
        const [configRaw, stateRaw] = await Promise.all([AGENT_KV.get(`agent:config:${address}`), AGENT_KV.get(`agent:state:${address}`)]);
        const config = configRaw ? JSON.parse(configRaw) : null;
        const state = stateRaw ? JSON.parse(stateRaw) : {};
        const axis = axisForConfig(config);
        if (!axis) return json({ ok: false, error: "no_graded_axis", note: "Parity applies to BASIS_FADE configs (plain, CVD, SMART or LIQ confirm, not inverted) LEVEL_RECLAIM and OI_DIV_4H (not inverted) — the modes the scoreboard grades." }, request);
        const q = new URL(request.url).searchParams;
        const when = (v) => (v == null || v === "" ? null : (/^\d+$/.test(v) ? Number(v) : Date.parse(v)));
        const now = Date.now();
        // Window start: explicit ?since, else where the record began (parityWindowStart: the later of
        // the wallet's start and its last paper reset, bounded by the retained ledger), else the
        // oldest retained entry, else the last 24h. Events from before the run began aren't misses.
        const qSince = when(q.get("since"));
        const [since, sinceSource] = qSince != null ? [qSince, "query"] : parityWindowStart(state, now);
        const until = Math.min(when(q.get("until")) ?? now, now);
        if (!Number.isFinite(since) || !Number.isFinite(until) || since >= until) return json({ ok: false, error: "bad_window" }, request, 400);
        let events;
        try { events = await parityEvents(AGENT_KV, config, axis); } // parityEvents.mjs (shared with the 30-trade judge)
        catch (e) { logError("events-unread", e); return json({ ok: false, error: "events_unread" }, request, 503); } // never a DRIFT on unread events
        // The position the agent is in right now isn't in the (closed-only) ledger yet — pass it,
        // or the event it's trading reads as an unexplained miss.
        const openPosition = state.current_position?.paper ? state.current_position : null;
        const report = paperParity({ trades: state.paper_trades || [], events, config, since, until, openPosition, lastReset: state.last_reset ?? null, guard: recordedPause(state) });
        return json({
          ok: true, address, axis, mode: config.mode, maxHoldHours: config.maxHoldHours ?? null,
          paperResetAt: state.paper_reset_at ? new Date(state.paper_reset_at).toISOString() : null, sinceSource,
          ledgerWindowNote: "Checks the retained paper ledger (last 50 rows). Entries older than the oldest retained row can't be checked.",
          openPosition: openPosition ? { symbol: openPosition.symbol, direction: openPosition.direction, openedAt: new Date(openPosition.opened_at).toISOString() } : null,
          ...report,
        }, request);
      }

      // GET /agent/:address/paper-costs — the retained paper rows re-read with a taker fee on both
      // legs and the funding each position paid while held (oi:hist rates). Display only: paper P&L
      // carries neither, and nothing here writes the ledger. Fee = worker var PAPER_TAKER_FEE_BPS
      // (the account's rate), else the grader's 3 bps/side, labelled "assumed". Public, like parity.
      if (request.method === "GET" && parts[2] === "paper-costs") {
        const stateRaw = await AGENT_KV.get(`agent:state:${address}`);
        const state = stateRaw ? JSON.parse(stateRaw) : {};
        const trades = Array.isArray(state.paper_trades) ? state.paper_trades : [];
        const symbols = [...new Set(trades.map((t) => String(t?.symbol || "")).filter((s) => /^PERP_[A-Z0-9]+_USDC$/.test(s)))];
        const oiHistBySymbol = {};
        await Promise.all(symbols.map(async (sym) => {
          try { const r = await AGENT_KV.get(`oi:hist:${sym}`); oiHistBySymbol[sym] = r ? JSON.parse(r) : []; } catch { oiHistBySymbol[sym] = []; }
        }));
        const { feeBps, feeSource } = paperFeeRate(env.PAPER_TAKER_FEE_BPS);
        const lifetime = Number(state.paper_agg?.trades);
        return json({
          ok: true, address, feeSource, ...paperCostReread(trades, { feeBps, oiHistBySymbol }),
          lifetimeTrades: Number.isFinite(lifetime) ? lifetime : null,
          note: "Retained paper rows (last 50). Fees = taker rate on entry and exit notional. Funding = an estimate from the hourly recorded rates (each 8h rate spread over its hours).",
        }, request);
      }

      // GET /agent/:address
      if (request.method === "GET" && !parts[2]) {
        const [configRaw, stateRaw, pendingRaw, signalRaw, whMetaRaw, directiveRaw, haltRaw] = await Promise.all([
          AGENT_KV.get(`agent:config:${address}`),
          AGENT_KV.get(`agent:state:${address}`),
          AGENT_KV.get(`agent:pending:${address}`),
          AGENT_KV.get(`agent:signal:${address}`),
          AGENT_KV.get(`agent:webhook_meta:${address}`),
          AGENT_KV.get(`agent:directive:${address}`),
          AGENT_KV.get(LIVE_HALT_KEY),
        ]);
        const config = configRaw ? JSON.parse(configRaw) : null;
        const state = stateRaw ? JSON.parse(stateRaw) : null;
        const pending = pendingRaw ? JSON.parse(pendingRaw) : [];
        // Current directional directive (read-only) so the UI can render/cancel it.
        let directive = null;
        if (directiveRaw) { try { directive = JSON.parse(directiveRaw); } catch { /* ignore */ } }
        // last_signal is owned by the brain via agent:signal — merge it into the
        // state response (read-only) so the brain never has to write agent:state.
        if (state && signalRaw) {
          try { state.last_signal = JSON.parse(signalRaw); } catch { /* keep stored */ }
        }
        let trades = [];
        // Only query Supabase if configured — an undefined SUPABASE_URL produces a
        // relative fetch (self-subrequest) that fails the whole route (CF error 1042).
        if (env.SUPABASE_URL && env.SUPABASE_ANON_KEY) {
          try {
            const tradesRes = await fetch(
              `${env.SUPABASE_URL}/rest/v1/agent_trades?wallet_address=eq.${address}&order=closed_at.desc&limit=50`,
              { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}` } }
            );
            if (tradesRes.ok) trades = await tradesRes.json();
          } catch (e) { console.error("[agent-api] supabase fetch error:", e); }
        }
        // Non-secret webhook status only (the token is NEVER returned on the public GET).
        let webhook = null;
        if (whMetaRaw) { try { webhook = { enabled: !!JSON.parse(whMetaRaw).enabled }; } catch { /* ignore */ } }
        // Whether this wallet has linked a Telegram chat for agent trade alerts.
        const tgLinked = !!(await AGENT_KV.get(`tg:chat:${address}`));
        // The owner's live-entry pause (app/lib/liveHalt.mjs): live agents open nothing while it's on.
        const liveHalt = publicHalt(parseLiveHalt(haltRaw));
        return json({ config, state, trades, pending, webhook, directive, tgLinked, liveHalt }, request);
      }

      // POST /agent/:address/webhook/(enable|rotate|disable) — manage the signal
      // webhook. enable/rotate mint a fresh token+passphrase (rotate revokes the old
      // token); disable revokes without minting. PRO-gated. Owner-authed (walletSig).
      // The token is a SECRET — returned ONLY here, never on the public GET.
      if (request.method === "POST" && parts[2] === "webhook" && ["enable", "rotate", "disable"].includes(parts[3])) {
        const wbody = await request.json().catch(() => ({}));
        const denied = await requireOwner(wbody); if (denied) return denied;
        const metaKey = `agent:webhook_meta:${address}`;
        const prevRaw = await AGENT_KV.get(metaKey);
        const prev = prevRaw ? JSON.parse(prevRaw) : null;

        if (parts[3] === "disable") {
          if (prev?.token) await AGENT_KV.delete(`agent:webhook:${prev.token}`);
          await AGENT_KV.put(metaKey, JSON.stringify({ ...(prev || {}), enabled: false, token: null }));
          return json({ ok: true, enabled: false }, request);
        }

        // enable / rotate both require PRO and produce a new token.
        if (!(await walletIsPro(address, env))) {
          return json({ error: "pro_webhook_locked", hint: "The signal webhook is a Nexus PRO feature — hold ARCHITECT-tier $NEXUS or subscribe." }, request, 402);
        }
        if (prev?.token) await AGENT_KV.delete(`agent:webhook:${prev.token}`); // revoke old on rotate
        const token = randToken(24);
        const passphrase = randToken(9);
        await AGENT_KV.put(`agent:webhook:${token}`, JSON.stringify({ address, passphrase, enabled: true, createdAt: Date.now() }));
        await AGENT_KV.put(metaKey, JSON.stringify({ token, passphrase, enabled: true, createdAt: Date.now() }));
        const base = new URL(request.url).origin;
        return json({ ok: true, enabled: true, url: `${base}/agent/hook/${token}`, token, passphrase }, request);
      }

      // ── /agent/:address/strategies — personal saved-strategy library ──────
      // Compose a config in the builder, name it, save it, load it back later.
      // FREE (composing/saving is basic UX; backtest/sweep stay PRO). Save/delete
      // are owner-authed (walletSig); list is public (a config isn't secret, and it
      // sets up browsing/sharing strategies later).
      if (parts[2] === "strategies") {
        const key = `agent:strategies:${address}`;
        if (request.method === "GET" && !parts[3]) {
          const raw = await AGENT_KV.get(key);
          return json({ strategies: raw ? JSON.parse(raw) : [] }, request);
        }
        if (request.method === "POST" && !parts[3]) {
          const b = await request.json().catch(() => ({}));
          const denied = await requireOwner(b); if (denied) return denied;
          if (!b.name || !b.config) return json({ error: "name and config required" }, request, 400);
          const raw = await AGENT_KV.get(key);
          const list = raw ? JSON.parse(raw) : [];
          const strat = { id: `strat_${Date.now()}`, name: String(b.name).slice(0, 40), config: b.config, stats: b.stats || null, createdAt: Date.now() };
          list.unshift(strat);
          if (list.length > 20) list.pop();
          await AGENT_KV.put(key, JSON.stringify(list));
          return json({ ok: true, strategy: strat, strategies: list }, request);
        }
        // POST /agent/:address/strategies/:id/publish {public} — toggle sharing.
        if (request.method === "POST" && parts[3] && parts[4] === "publish") {
          const b = await request.json().catch(() => ({}));
          const denied = await requireOwner(b); if (denied) return denied;
          const raw = await AGENT_KV.get(key);
          const list = raw ? JSON.parse(raw) : [];
          const s = list.find((x) => x.id === parts[3]);
          if (!s) return json({ error: "not found" }, request, 404);
          s.public = !!b.public;
          s.publishedAt = s.public ? Date.now() : null;
          // Publishing kicks off a background walk-forward → trust badge on the board.
          if (s.public) s.validation = { status: "validating", requestedAt: Date.now() };
          else s.validation = null;
          await AGENT_KV.put(key, JSON.stringify(list));
          if (s.public && ctx?.waitUntil) ctx.waitUntil(revalidateStrategy(address, s.id, s.config, env));
          return json({ ok: true, strategies: list }, request);
        }
        if (request.method === "DELETE" && parts[3]) {
          const b = await request.json().catch(() => ({}));
          const denied = await requireOwner(b); if (denied) return denied;
          const raw = await AGENT_KV.get(key);
          const list = (raw ? JSON.parse(raw) : []).filter((s) => s.id !== parts[3]);
          await AGENT_KV.put(key, JSON.stringify(list));
          return json({ ok: true, strategies: list }, request);
        }
      }

      // POST /agent/:address/pending/:id/(deploy|dismiss) — resolve a thesis
      if (request.method === "POST" && parts[2] === "pending" && parts[3] && parts[4]) {
        const pbody = await request.json().catch(() => ({}));
        const denied = await requireOwner(pbody); if (denied) return denied;
        const action = parts[4];
        const pendingRaw = await AGENT_KV.get(`agent:pending:${address}`);
        const list = pendingRaw ? JSON.parse(pendingRaw) : [];
        const next = list.filter((t) => t.id !== parts[3]);
        await AGENT_KV.put(`agent:pending:${address}`, JSON.stringify(next));
        return json({ ok: true, action, remaining: next.length }, request);
      }

      // POST /agent/:address/paper/reset — clear the simulated paper ledger
      if (request.method === "POST" && parts[2] === "paper" && parts[3] === "reset") {
        const prbody = await request.json().catch(() => ({}));
        const denied = await requireOwner(prbody); if (denied) return denied;
        const stateRaw = await AGENT_KV.get(`agent:state:${address}`);
        if (!stateRaw) return json({ ok: true, cleared: 0 }, request);
        const state = JSON.parse(stateRaw);
        const cleared = (state.paper_trades || []).length;
        // A reset is public, not silent: record what was wiped (the lifetime figures
        // as they stood) and count it. The board shows the count; the log is capped.
        const wiped = state.paper_agg && Number(state.paper_agg.trades) > 0 ? state.paper_agg : null;
        state.paper_resets = (Number(state.paper_resets) || 0) + 1;
        state.paper_reset_log = [
          ...(Array.isArray(state.paper_reset_log) ? state.paper_reset_log : []),
          { at: Date.now(), cleared, wiped: wiped ? { trades: wiped.trades, wins: wiped.wins, net: wiped.net, firstTradeAt: wiped.firstTradeAt, lastTradeAt: wiped.lastTradeAt } : null },
        ].slice(-50);
        state.paper_trades = [];
        // RESET means the record starts clean — clear the LIFETIME aggregate too,
        // or the card would keep reporting totals for trades the user just wiped.
        state.paper_agg = null;
        // Also reset paper-mode daily counters so the record starts clean
        if (state.current_position?.paper) state.current_position = null;
        state.daily_pnl = 0;
        state.daily_r = 0; // the circuit breakers' day count, reset with the day's P&L (agentGuardrails.mjs)
        state.trades_today = 0;
        // When the clean record starts — the parity check's default window opens here.
        state.paper_reset_at = Date.now();
        await AGENT_KV.put(`agent:state:${address}`, JSON.stringify(state));
        return json({ ok: true, cleared }, request);
      }

      // POST /agent/:address/test-signal — DEV: inject a synthetic signal so a
      // PAPER trade fires on the next exec tick. Hard-refuses unless the user is
      // in PAPER mode, so it can never trigger a real order.
      if (request.method === "POST" && parts[2] === "test-signal") {
        const configRaw = await AGENT_KV.get(`agent:config:${address}`);
        if (!configRaw) return json({ error: "no agent config — activate first" }, request, 400);
        const config = JSON.parse(configRaw);
        if (config.mode !== "PAPER") return json({ error: "test-signal only allowed in PAPER mode" }, request, 403);
        let body = {};
        try { body = await request.json(); } catch { /* optional */ }
        const denied = await requireOwner(body); if (denied) return denied;
        const direction = body?.direction === "SHORT" ? "SHORT" : "LONG";
        const symbol = (config.symbols && config.symbols[0]) || "PERP_BTC_USDC";
        let price = 0;
        try {
          const r = await fetch(`https://api-evm.orderly.org/v1/public/futures/${symbol}`);
          const d = await r.json();
          price = parseFloat(d?.data?.mark_price) || 0;
        } catch { /* entry uses live mark price in exec anyway */ }
        const signal = { symbol, direction, funding: 0.05, oi: 0, confidence: 80, price, reason: "DEV test-signal", timestamp: Date.now(), user: address };
        await AGENT_KV.put(`agent:signal:${address}`, JSON.stringify(signal));
        // Clear cooldown so the next tick acts immediately
        const stateRaw = await AGENT_KV.get(`agent:state:${address}`);
        if (stateRaw) {
          const state = JSON.parse(stateRaw);
          state.last_trade_time = 0;
          await AGENT_KV.put(`agent:state:${address}`, JSON.stringify(state));
        }
        return json({ ok: true, signal }, request);
      }

      // PUT /agent/:address — activate (config + key)
      if (request.method === "PUT" && !parts[2]) {
        let body;
        try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
        const denied = await requireOwner(body); if (denied) return denied;
        const { config, tradingKey, accountId } = body;
        // PAPER mode is fully simulated — it never places real orders, so no
        // trading key is required or stored.
        const isPaper = config?.mode === "PAPER";
        // v2 (a session): the live agent links to the wallet's stored key; no key travels in the body.
        const v2Live = !isPaper && wantsV2(body);
        if (!config || (!isPaper && !v2Live && !tradingKey)) return json({ error: "config and tradingKey required" }, request, 400);
        let v2Link = null;
        if (v2Live) {
          v2Link = await v2KeyPointer(env, address);
          if (!v2Link.ok) return json(v2Link.body, request, v2Link.status);
        }
        if (config.signalMode && PRO_STRATEGIES.includes(config.signalMode) && !(await walletIsPro(address, env))) {
          return json({ error: "pro_strategy_locked", strategy: config.signalMode, hint: "MOMENTUM and MEAN_REVERSION require Nexus PRO — hold ARCHITECT-tier $NEXUS or subscribe. Free: CONFLUENCE, FUNDING_ONLY, OI_ONLY, BASIS_FADE." }, request, 402);
        }
        if (config.dcaEnabled && !(await walletIsPro(address, env))) {
          return json({ error: "pro_dca_locked", hint: "DCA / safety-order mode requires Nexus PRO — hold ARCHITECT-tier $NEXUS or subscribe." }, request, 402);
        }
        // The graded exit is PAPER ONLY (app/lib/gradedExit.mjs; exec refuses it too) — never stored on a live config.
        // The one-wallet live lift (app/lib/liveLift.mjs, build #3, disarmed: the var is empty in wrangler.toml).
        { const cfgL = config; const lifts = parseLiveLift(env[LIVE_LIFT_VAR]); const liveLift = liveLifted(cfgL, address, lifts); const note = liveLiftNote(cfgL, address, lifts);
          { const why = gradedExitRefusal(cfgL, config.mode === "PAPER", { liveLift }); if (why) return json({ error: "graded_exit_refused", hint: note ? `${why} (live lift: ${note})` : why }, request, 409); }
          { const why = riskSizingRefusal(cfgL, config.mode === "PAPER", { liveLift }); if (why) return json({ error: "risk_sizing_refused", hint: note ? `${why} (live lift: ${note})` : why }, request, 409); } }
        // The user's circuit breakers (app/lib/agentGuardrails.mjs): optional, off unless set; bounds checked here, exec reads them.
        { const why = guardrailConfigRefusal(config); if (why) return json({ error: "guardrail_invalid", hint: why }, request, 400); }
        // Going live (liveArming.mjs): real limits, your confirmation of exactly these limits, no kill still closing, live
        // trading open. Activating a stopped agent is going live again, so it confirms again. Any mode: activating deletes
        // the kill flag below, so while a kill is still closing a live trade, activation waits (409) instead.
        const armCtx = await liveArmCtx();
        { const why = killRefusal(armCtx); if (why) return json({ error: why.code, hint: why.line }, request, 409); }
        if (config.mode === "AUTONOMOUS") {
          let stateNow = null;
          try { stateNow = JSON.parse((await AGENT_KV.get(`agent:state:${address}`)) || "null"); } catch { stateNow = null; }
          const ctx = armCtx;
          const r = liveConfirmRefusal(stateNow?.active ? await storedConfig() : null, config, body, ctx);
          if (r) return liveArmReply(r);
          const why = liveArmingRefusal(config, ctx);
          if (why) return json({ error: why.code, hint: why.line }, request, 409);
        }
        // Operator features (portfolio delta cap + execution push callbacks): validate
        // shape, then gate behind the same PRO check as momentum/mean-reversion/DCA.
        const opv = validateOperatorConfig(config);
        if (!opv.ok) return json({ error: opv.error, hint: opv.hint }, request, 400);
        if (opv.usesPro && !(await walletIsPro(address, env))) {
          return json({ error: "pro_operator_locked", hint: "Portfolio delta caps and execution callbacks require Nexus PRO — hold ARCHITECT-tier $NEXUS or subscribe." }, request, 402);
        }
        if (v2Live && configChallengeNeeded(await storedConfig(), config)) {
          const ch = await sessionChallenge(body, "agent.activate"); if (ch) return ch;
        }
        const prevLeadersAct = await prevCopyLeaders(env, address);
        await AGENT_KV.put(`agent:config:${address}`, JSON.stringify(config));
        // Keep the public copiers count in sync (activate can also change autocopy).
        const cdAct = diffCopyLeaders(prevLeadersAct, config.autocopy?.leaders, address);
        if (cdAct.added.length || cdAct.removed.length) await applyCopiersDiff(env, address, cdAct.added, cdAct.removed).catch((e) => console.error("[copiers] sync", e));
        if (v2Link) {
          await AGENT_KV.put(`agent:key:${address}`, JSON.stringify(v2Link.record)); // a pointer, never the secret
        } else if (!isPaper) {
          // Encrypt the trading key at rest — KV never holds it in plaintext.
          const encryptedKey = await encryptSecret(tradingKey, env);
          await AGENT_KV.put(`agent:key:${address}`, JSON.stringify({ tradingKey: encryptedKey, accountId, registeredAt: Date.now(), enc: "v1" }));
        }
        // Re-activating cancels a pending kill (same as bankr/activate); a stale flag would stop it next tick.
        await AGENT_KV.delete(`agent:kill:${address}`);
        const existingState = await AGENT_KV.get(`agent:state:${address}`);
        const state = existingState ? JSON.parse(existingState) : { active: true, daily_pnl: 0, trades_today: 0, last_reset: Date.now(), started_at: Date.now(), current_position: null, last_signal: null };
        state.active = true;
        await AGENT_KV.put(`agent:state:${address}`, JSON.stringify(state));
        const usersRaw = await AGENT_KV.get("agent:users");
        const users = usersRaw ? JSON.parse(usersRaw) : [];
        if (!users.includes(address)) { users.push(address); await AGENT_KV.put("agent:users", JSON.stringify(users)); }
        return json({ ok: true, state }, request);
      }

      // PUT /agent/:address/config — update config only
      if (request.method === "PUT" && parts[2] === "config") {
        let body;
        try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
        const denied = await requireOwner(body); if (denied) return denied;
        const { config } = body;
        if (!config) return json({ error: "config required" }, request, 400);
        if (config.signalMode && PRO_STRATEGIES.includes(config.signalMode) && !(await walletIsPro(address, env))) {
          return json({ error: "pro_strategy_locked", strategy: config.signalMode, hint: "MOMENTUM and MEAN_REVERSION require Nexus PRO — hold ARCHITECT-tier $NEXUS or subscribe. Free: CONFLUENCE, FUNDING_ONLY, OI_ONLY, BASIS_FADE." }, request, 402);
        }
        if (config.dcaEnabled && !(await walletIsPro(address, env))) {
          return json({ error: "pro_dca_locked", hint: "DCA / safety-order mode requires Nexus PRO — hold ARCHITECT-tier $NEXUS or subscribe." }, request, 402);
        }
        // The graded exit is PAPER ONLY (app/lib/gradedExit.mjs; exec refuses it too) — never stored on a live config.
        // The one-wallet live lift (app/lib/liveLift.mjs, build #3, disarmed: the var is empty in wrangler.toml).
        { const cfgL = config; const lifts = parseLiveLift(env[LIVE_LIFT_VAR]); const liveLift = liveLifted(cfgL, address, lifts); const note = liveLiftNote(cfgL, address, lifts);
          { const why = gradedExitRefusal(cfgL, config.mode === "PAPER", { liveLift }); if (why) return json({ error: "graded_exit_refused", hint: note ? `${why} (live lift: ${note})` : why }, request, 409); }
          { const why = riskSizingRefusal(cfgL, config.mode === "PAPER", { liveLift }); if (why) return json({ error: "risk_sizing_refused", hint: note ? `${why} (live lift: ${note})` : why }, request, 409); } }
        // The user's circuit breakers (app/lib/agentGuardrails.mjs): optional, off unless set; bounds checked here, exec reads them.
        { const why = guardrailConfigRefusal(config); if (why) return json({ error: "guardrail_invalid", hint: why }, request, 400); }
        // A live config always runs under real limits; changing them, or going live, needs your confirmation (liveArming.mjs).
        if (config.mode === "AUTONOMOUS") {
          const r = liveConfirmRefusal(await storedConfig(), config, body, await liveArmCtx());
          if (r) return liveArmReply(r);
        }
        // Operator features (portfolio delta cap + execution push callbacks): validate
        // shape, then gate behind the same PRO check as momentum/mean-reversion/DCA.
        const opv = validateOperatorConfig(config);
        if (!opv.ok) return json({ error: opv.error, hint: opv.hint }, request, 400);
        if (opv.usesPro && !(await walletIsPro(address, env))) {
          return json({ error: "pro_operator_locked", hint: "Portfolio delta caps and execution callbacks require Nexus PRO — hold ARCHITECT-tier $NEXUS or subscribe." }, request, 402);
        }
        if (wantsV2(body) && configChallengeNeeded(await storedConfig(), config)) {
          const ch = await sessionChallenge(body, "agent.config"); if (ch) return ch;
        }
        const prevLeaders = await prevCopyLeaders(env, address);
        await AGENT_KV.put(`agent:config:${address}`, JSON.stringify(config));
        // Keep the public copiers count in sync with autocopy follow/unfollow.
        const cd = diffCopyLeaders(prevLeaders, config.autocopy?.leaders, address);
        if (cd.added.length || cd.removed.length) await applyCopiersDiff(env, address, cd.added, cd.removed).catch((e) => console.error("[copiers] sync", e));
        return json({ ok: true }, request);
      }

      // DELETE /agent/:address — deactivate
      if (request.method === "DELETE" && !parts[2]) {
        const dbody = await request.json().catch(() => ({}));
        const denied = await requireOwner(dbody); if (denied) return denied;
        await AGENT_KV.delete(`agent:key:${address}`);
        const stateRaw = await AGENT_KV.get(`agent:state:${address}`);
        let leftOpen = null; // a LIVE position the agent stops managing (only what rests on Orderly stays)
        let warning = null;
        let staleStops = null; // backstops left by earlier closes whose cancel never went through
        if (stateRaw) {
          const state = JSON.parse(stateRaw);
          const p = state.current_position;
          if (p && !p.paper) {
            leftOpen = { symbol: p.symbol, direction: p.direction, qty: p.remaining_qty ?? p.qty ?? null, backstop: p.backstop?.id ? { trigger: p.backstop.trigger ?? null, own: p.backstop.foreign === true } : null };
            warning = deactivatedMessage(p);
          }
          const stale = (state.backstop_cleanup || []).filter((it) => it && it.id && it.symbol);
          if (stale.length) {
            staleStops = stale.map((it) => ({ symbol: it.symbol, id: it.id }));
            const where = [...new Set(stale.map((it) => String(it.symbol).replace(/^PERP_|_USDC$/g, "")))].join(", ");
            warning = `${warning ? warning + " " : ""}An old backstop stop may still rest on ${where}: cancel it on the Trade page (TP/SL orders) before you trade there.`;
          }
          state.active = false;
          state.current_position = null;
          await AGENT_KV.put(`agent:state:${address}`, JSON.stringify(state));
        }
        const usersRaw = await AGENT_KV.get("agent:users");
        if (usersRaw) {
          const users = JSON.parse(usersRaw).filter((u) => u !== address);
          await AGENT_KV.put("agent:users", JSON.stringify(users));
        }
        return json(warning ? { ok: true, leftOpen, ...(staleStops ? { staleStops } : {}), warning } : { ok: true }, request);
      }

      // POST /agent/:address/kill — kill switch
      if (request.method === "POST" && parts[2] === "kill") {
        const kbody = await request.json().catch(() => ({}));
        const denied = await requireOwner(kbody); if (denied) return denied;
        // No per-request challenge on kill (borst 2026-10-31): stopping stays cheap. Owner proof only.
        // Emergency stop must be un-clobberable: a DEDICATED kill flag the exec consumes +
        // clears. The key + agent:users entry stay so exec can close first (routes-kill.mjs).
        const k = await handleAgentKill({ kv: AGENT_KV, address });
        return json(k.body, request);
      }

      // ── POST /agent/:address/directive — arm a directional "trade my thesis"
      // one-shot managed order (docs/directional-agent-spec.md). The direction is
      // honored VERBATIM (unlike the signal bot). PAPER simulates; AUTONOMOUS places
      // a real market order and requires confirm:"GO LIVE". Owner-authed. Phase 1 =
      // MARKET entries only.
      if (request.method === "POST" && parts[2] === "directive") {
        let body;
        try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
        const denied = await requireOwner(body); if (denied) return denied;

        const mode = body?.mode === "AUTONOMOUS" ? "AUTONOMOUS" : "PAPER";
        if (mode === "AUTONOMOUS" && body?.confirm !== "GO LIVE") {
          return json({ error: "confirm_required", hint: 'A live directive places a real market order — pass confirm:"GO LIVE". The order-only key cannot withdraw.' }, request, 409);
        }
        if (mode === "AUTONOMOUS" && !wantsV2(body)) { // the session path takes its own challenge below, always
          const deniedV2 = await requireOwnerV2(env, request, { action: "agent.activate", wallet: address, nonce: body?.nonce, v2Sig: body?.v2Sig });
          if (deniedV2) return deniedV2;
        }

        const d = body?.directive || {};
        const symbol = typeof d.symbol === "string" ? d.symbol : null;
        const direction = d.direction === "SHORT" ? "SHORT" : d.direction === "LONG" ? "LONG" : null;
        if (!symbol || !direction) return json({ error: "directive needs symbol + direction (LONG|SHORT)" }, request, 400);
        // MARKET fills next tick; LIMIT waits until mark reaches entryPrice (± tolerance,
        // within maxChase). Both require a planned entryPrice — MARKET uses it only to
        // validate level sides; LIMIT uses it as the trigger.
        const entryType = String(d.entryType || "MARKET").toUpperCase() === "LIMIT" ? "LIMIT" : "MARKET";
        if (!(Number(d.entryPrice) > 0)) return json({ error: "entryPrice required", hint: "Provide the entry price (MARKET: to validate stop/target sides; LIMIT: the fill trigger)." }, request, 400);
        const lv = directiveLevels({ ...d, direction }, Number(d.entryPrice));
        if (lv.error) return json({ error: "invalid_levels", hint: lv.error }, request, 400);

        // One active directive per wallet.
        const existingRaw = await AGENT_KV.get(`agent:directive:${address}`);
        if (existingRaw) {
          try {
            const ex = JSON.parse(existingRaw);
            if (ex.status === "ARMED" || ex.status === "LIVE") return json({ error: "directive_active", hint: "A directive is already armed/live — cancel it (DELETE) or kill the position first." }, request, 409);
          } catch { /* corrupt → overwrite below */ }
        }

        // AUTONOMOUS needs the order-only key — derive from walletSig (like activate).
        if (mode === "AUTONOMOUS" && wantsV2(body)) {
          const link = await v2KeyPointer(env, address);
          if (!link.ok) return json(link.body, request, link.status);
          const ch = await sessionChallenge(body, "agent.activate"); if (ch) return ch; // a live directive = a real order
          await AGENT_KV.put(`agent:key:${address}`, JSON.stringify(link.record)); // a pointer, never the secret
        } else if (mode === "AUTONOMOUS") {
          const haveKey = await AGENT_KV.get(`agent:key:${address}`);
          if (!haveKey) {
            const recRaw = await env.LAB_STORE.get("user:" + address);
            if (!recRaw) return json({ error: "wallet_not_registered", hint: "Register your Orderly account first, then retry." }, request, 401);
            const rec = JSON.parse(recRaw);
            if (!rec.accountId) return json({ error: "wallet_not_registered", hint: "No Orderly account on file." }, request, 401);
            const secret = await agentSecretFromWalletSig(body.walletSig);
            const encryptedKey = await encryptSecret(secret, env);
            await AGENT_KV.put(`agent:key:${address}`, JSON.stringify({ tradingKey: encryptedKey, accountId: rec.accountId, registeredAt: Date.now(), enc: "v1" }));
          }
        }

        // Ensure a config exists + set the execution mode so the exec dispatches it.
        const cfgRaw = await AGENT_KV.get(`agent:config:${address}`);
        const baseCfg = cfgRaw ? JSON.parse(cfgRaw) : { symbols: [symbol], leverage: 5, capitalPerTrade: 30, tpPercent: 1.5, slPercent: 0.75, maxHoldHours: 4, maxTradesPerDay: 4, maxDailyLossUsdc: 5, fundingThreshold: 0.01, signalMode: "FUNDING_ONLY" };
        baseCfg.mode = mode;
        await AGENT_KV.put(`agent:config:${address}`, JSON.stringify(baseCfg));

        // Build + store the ARMED directive.
        const now = Date.now();
        const MAX_HORIZON = 7 * 24 * 3600 * 1000;
        const validUntil = Math.min(now + MAX_HORIZON, Number(d.validUntil) || (now + 24 * 3600 * 1000));
        const directive = {
          id: `dir_${now}`,
          symbol, direction, source: d.source || "THESIS", thesisId: d.thesisId || null,
          entryType, entryPrice: Number(d.entryPrice) || 0,
          entryTolerancePct: entryType === "LIMIT" ? (Number(d.entryTolerancePct) > 0 ? Number(d.entryTolerancePct) : 0.15) : 0,
          maxChasePct: entryType === "LIMIT" ? (Number(d.maxChasePct) > 0 ? Number(d.maxChasePct) : 1.0) : 0,
          stopLoss: Number(d.stopLoss), takeProfit1: Number(d.takeProfit1),
          takeProfit2: Number(d.takeProfit2) || 0, tp1SizePct: Number(d.tp1SizePct) || 50,
          leverage: Number(d.leverage) > 0 ? Number(d.leverage) : 0,
          capitalPerTrade: Number(d.capitalPerTrade) > 0 ? Number(d.capitalPerTrade) : 0,
          resumeSignals: !!d.resumeSignals,
          status: "ARMED", validUntil, createdAt: now,
        };
        await AGENT_KV.put(`agent:directive:${address}`, JSON.stringify(directive));
        await AGENT_KV.delete(`agent:kill:${address}`); // clear a stale kill so it can fill

        // Activate + register so the exec picks it up next tick.
        const stRaw = await AGENT_KV.get(`agent:state:${address}`);
        const state = stRaw ? JSON.parse(stRaw) : { active: true, daily_pnl: 0, trades_today: 0, last_reset: now, started_at: now, current_position: null, last_signal: null };
        state.active = true;
        await AGENT_KV.put(`agent:state:${address}`, JSON.stringify(state));
        const usersRaw2 = await AGENT_KV.get("agent:users");
        const users2 = usersRaw2 ? JSON.parse(usersRaw2) : [];
        if (!users2.includes(address)) { users2.push(address); await AGENT_KV.put("agent:users", JSON.stringify(users2)); }

        const tkShort = symbol.replace("PERP_", "").replace("_USDC", "");
        const fillNote = entryType === "LIMIT" ? `waits until ${tkShort} reaches $${Number(d.entryPrice)}` : "fills next tick (~1 min)";
        return json({ ok: true, mode, directive, note: mode === "AUTONOMOUS"
          ? `Live: the agent ${fillNote} with a real order, then manages to your TP/SL.`
          : `Paper: simulated — ${fillNote}.` }, request);
      }

      // DELETE /agent/:address/directive — cancel an ARMED directive (no-op on LIVE;
      // use /kill to stop a live one).
      if (request.method === "DELETE" && parts[2] === "directive") {
        const dbody = await request.json().catch(() => ({}));
        const denied = await requireOwner(dbody); if (denied) return denied;
        const raw = await AGENT_KV.get(`agent:directive:${address}`);
        if (!raw) return json({ ok: true, cancelled: false }, request);
        let ex = null; try { ex = JSON.parse(raw); } catch { /* ignore */ }
        if (ex && ex.status === "LIVE") return json({ error: "directive_live", hint: "This directive already has an open position — use /agent/:address/kill to close it." }, request, 409);
        await AGENT_KV.delete(`agent:directive:${address}`);
        return json({ ok: true, cancelled: true }, request);
      }

      // ── POST /agent/:address/bankr/activate — deploy the agent from a Bankr chat ──
      // PAPER needs no key. ASSISTED/AUTONOMOUS derive the order-only key from the
      // provided walletSig (sign_message('nexus-trading-key-v1')) — same auth as
      // /trade. AUTONOMOUS (live) requires explicit confirm:"GO LIVE".
      if (request.method === "POST" && parts[2] === "bankr" && parts[3] === "activate") {
        let body;
        try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
        // Ownership auth for ALL modes (PAPER included) — activating/reconfiguring an
        // agent is a mutation. Live modes additionally derive the key from this sig below.
        const denied = await requireOwner(body); if (denied) return denied;
        const mode = ["PAPER", "ASSISTED", "AUTONOMOUS"].includes(body?.mode) ? body.mode : "PAPER";
        if (mode === "AUTONOMOUS" && body?.confirm !== "GO LIVE") {
          return json({ error: "confirm_required", hint: 'Live trading needs confirm:"GO LIVE". The agent uses an order-only key that cannot withdraw.' }, request, 409);
        }
        // Phase 3 (#14): going live (AUTONOMOUS) arms real-money trading → request-bound
        // v2 on top of confirm + static sig. Sim/assisted modes keep the static-sig gate.
        // The session path takes its own challenge below, always.
        if (mode === "AUTONOMOUS" && !wantsV2(body)) {
          const deniedV2 = await requireOwnerV2(env, request, { action: "agent.activate", wallet: address, nonce: body?.nonce, v2Sig: body?.v2Sig });
          if (deniedV2) return deniedV2;
        }
        const defaults = { symbols: ["PERP_BTC_USDC"], leverage: 5, capitalPerTrade: 30, tpPercent: 1.5, slPercent: 0.75, maxHoldHours: 4, maxTradesPerDay: 10, maxDailyLossUsdc: 5, fundingThreshold: 0.01 };
        const config = { ...defaults, ...(body?.config || {}), mode };

        // PRO strategy gate — reject before doing any key/crypto work.
        if (config.signalMode && PRO_STRATEGIES.includes(config.signalMode) && !(await walletIsPro(address, env))) {
          return json({ error: "pro_strategy_locked", strategy: config.signalMode, hint: "MOMENTUM and MEAN_REVERSION require Nexus PRO — hold ARCHITECT-tier $NEXUS or subscribe. Free strategies: CONFLUENCE, FUNDING_ONLY, OI_ONLY, BASIS_FADE." }, request, 402);
        }
        if (config.dcaEnabled && !(await walletIsPro(address, env))) {
          return json({ error: "pro_dca_locked", hint: "DCA / safety-order mode requires Nexus PRO — hold ARCHITECT-tier $NEXUS or subscribe." }, request, 402);
        }
        // The graded exit is PAPER ONLY (app/lib/gradedExit.mjs; exec refuses it too) — never stored on a live config.
        // The one-wallet live lift (app/lib/liveLift.mjs, build #3, disarmed: the var is empty in wrangler.toml).
        { const cfgL = config; const lifts = parseLiveLift(env[LIVE_LIFT_VAR]); const liveLift = liveLifted(cfgL, address, lifts); const note = liveLiftNote(cfgL, address, lifts);
          { const why = gradedExitRefusal(cfgL, config.mode === "PAPER", { liveLift }); if (why) return json({ error: "graded_exit_refused", hint: note ? `${why} (live lift: ${note})` : why }, request, 409); }
          { const why = riskSizingRefusal(cfgL, config.mode === "PAPER", { liveLift }); if (why) return json({ error: "risk_sizing_refused", hint: note ? `${why} (live lift: ${note})` : why }, request, 409); } }
        // The user's circuit breakers (app/lib/agentGuardrails.mjs): optional, off unless set; bounds checked here, exec reads them.
        { const why = guardrailConfigRefusal(config); if (why) return json({ error: "guardrail_invalid", hint: why }, request, 400); }
        // Live from chat runs under the same limits check as the Lab (liveArming.mjs; caps, no pending kill, live open).
        if (mode === "AUTONOMOUS") { const why = liveArmingRefusal(config, await liveArmCtx()); if (why) return json({ error: why.code, hint: why.line }, request, 409); }
        // Operator features (portfolio delta cap + execution push callbacks): validate
        // shape, then gate behind the same PRO check as momentum/mean-reversion/DCA.
        const opv = validateOperatorConfig(config);
        if (!opv.ok) return json({ error: opv.error, hint: opv.hint }, request, 400);
        if (opv.usesPro && !(await walletIsPro(address, env))) {
          return json({ error: "pro_operator_locked", hint: "Portfolio delta caps and execution callbacks require Nexus PRO — hold ARCHITECT-tier $NEXUS or subscribe." }, request, 402);
        }

        // Live modes need the delegated key. Derive it from the wallet signature
        // (auth) + the registered accountId.
        if (mode !== "PAPER" && wantsV2(body)) {
          const link = await v2KeyPointer(env, address);
          if (!link.ok) return json(link.body, request, link.status);
          if (configChallengeNeeded(await storedConfig(), config)) {
            const ch = await sessionChallenge(body, "agent.activate"); if (ch) return ch;
          }
          await AGENT_KV.put(`agent:key:${address}`, JSON.stringify(link.record)); // a pointer, never the secret
        } else if (mode !== "PAPER") {
          if (!body?.walletSig) return json({ error: "walletSig required", hint: "Call sign_message('nexus-trading-key-v1') and pass walletSig for live modes." }, request, 400);
          const recRaw = await env.LAB_STORE.get("user:" + address);
          if (!recRaw) return json({ error: "wallet_not_registered", hint: "Register first via POST /proxy/bankr-register, then retry." }, request, 401);
          const rec = JSON.parse(recRaw);
          if (!rec.accountId) return json({ error: "wallet_not_registered", hint: "No Orderly account on file — register first." }, request, 401);
          const secret = await agentSecretFromWalletSig(body.walletSig);
          const encryptedKey = await encryptSecret(secret, env);
          await AGENT_KV.put(`agent:key:${address}`, JSON.stringify({ tradingKey: encryptedKey, accountId: rec.accountId, registeredAt: Date.now(), enc: "v1" }));
        }

        await AGENT_KV.put(`agent:config:${address}`, JSON.stringify(config));
        await AGENT_KV.delete(`agent:kill:${address}`); // clear any stale kill flag from a prior KILL
        const existingState = await AGENT_KV.get(`agent:state:${address}`);
        const state = existingState ? JSON.parse(existingState) : { active: true, daily_pnl: 0, trades_today: 0, last_reset: Date.now(), started_at: Date.now(), current_position: null, last_signal: null };
        state.active = true;
        await AGENT_KV.put(`agent:state:${address}`, JSON.stringify(state));
        const usersRaw = await AGENT_KV.get("agent:users");
        const users = usersRaw ? JSON.parse(usersRaw) : [];
        if (!users.includes(address)) { users.push(address); await AGENT_KV.put("agent:users", JSON.stringify(users)); }
        return json({ ok: true, mode, config, state, note: "Order-only key — the agent can trade but never withdraw or transfer your funds." }, request);
      }

      // ── POST /agent/:address/bankr/mode — change execution mode by chat ──
      // PAPER → immediate. ASSISTED/AUTONOMOUS need the key present (provision from
      // walletSig if missing). AUTONOMOUS (live) requires confirm:"GO LIVE".
      if (request.method === "POST" && parts[2] === "bankr" && parts[3] === "mode") {
        let body;
        try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
        const denied = await requireOwner(body); if (denied) return denied;
        const mode = body?.mode;
        if (!["PAPER", "ASSISTED", "AUTONOMOUS"].includes(mode)) return json({ error: "mode must be PAPER | ASSISTED | AUTONOMOUS" }, request, 400);
        if (mode === "AUTONOMOUS" && body?.confirm !== "GO LIVE") {
          return json({ error: "confirm_required", hint: 'Going live needs confirm:"GO LIVE".' }, request, 409);
        }
        // Phase 3 (#14): flipping live → request-bound v2 (same as activate go-live).
        // The session path takes its own challenge below, always.
        if (mode === "AUTONOMOUS" && !wantsV2(body)) {
          const deniedV2 = await requireOwnerV2(env, request, { action: "agent.mode", wallet: address, nonce: body?.nonce, v2Sig: body?.v2Sig });
          if (deniedV2) return deniedV2;
        }
        const configRaw = await AGENT_KV.get(`agent:config:${address}`);
        if (!configRaw) return json({ error: "no_agent", hint: "Activate the agent first via /agent/:address/bankr/activate." }, request, 400);
        const config = JSON.parse(configRaw);
        // Live runs under real limits only (liveArming.mjs): a stored config without them stays where it is.
        if (mode !== "PAPER") { const why = capsRefusal(config); if (why) return json({ error: "caps_invalid", hint: why }, request, 400); }
        if (mode === "AUTONOMOUS") { const why = liveArmingRefusal(config, await liveArmCtx()); if (why) return json({ error: why.code, hint: why.line }, request, 409); }
        // The one-wallet live lift (app/lib/liveLift.mjs, build #3, disarmed: the var is empty in wrangler.toml).
        { const cfgL = { ...config, mode }; const lifts = parseLiveLift(env[LIVE_LIFT_VAR]); const liveLift = liveLifted(cfgL, address, lifts); const note = liveLiftNote(cfgL, address, lifts);
          { const why = gradedExitRefusal(cfgL, mode === "PAPER", { liveLift }); if (why) return json({ error: "graded_exit_refused", hint: note ? `${why} (live lift: ${note})` : why }, request, 409); }
          { const why = riskSizingRefusal(cfgL, mode === "PAPER", { liveLift }); if (why) return json({ error: "risk_sizing_refused", hint: note ? `${why} (live lift: ${note})` : why }, request, 409); } }

        // Live modes require the order-only key to exist; provision it from the
        // wallet signature if this agent was previously PAPER (no key stored).
        if (mode !== "PAPER" && wantsV2(body)) {
          const link = await v2KeyPointer(env, address);
          if (!link.ok) return json(link.body, request, link.status);
          if (configChallengeNeeded(config, { ...config, mode })) {
            const ch = await sessionChallenge(body, "agent.mode"); if (ch) return ch;
          }
          await AGENT_KV.put(`agent:key:${address}`, JSON.stringify(link.record)); // a pointer, never the secret
        } else if (mode !== "PAPER") {
          const haveKey = await AGENT_KV.get(`agent:key:${address}`);
          if (!haveKey) {
            if (!body?.walletSig) return json({ error: "walletSig required", hint: "Going live needs walletSig (sign_message('nexus-trading-key-v1'))." }, request, 400);
            const recRaw = await env.LAB_STORE.get("user:" + address);
            if (!recRaw) return json({ error: "wallet_not_registered", hint: "Register first via POST /proxy/bankr-register." }, request, 401);
            const rec = JSON.parse(recRaw);
            const secret = await agentSecretFromWalletSig(body.walletSig);
            const encryptedKey = await encryptSecret(secret, env);
            await AGENT_KV.put(`agent:key:${address}`, JSON.stringify({ tradingKey: encryptedKey, accountId: rec.accountId, registeredAt: Date.now(), enc: "v1" }));
          }
        }

        config.mode = mode;
        await AGENT_KV.put(`agent:config:${address}`, JSON.stringify(config));
        return json({ ok: true, mode }, request);
      }

      return json({ error: "not found" }, request, 404);
    }

    // ── /agents/leaderboard — public ranking of autonomous agents ──
    // Ranks by a risk-adjusted score (win rate + capped profit factor, shrunk by
    // sample size) so it reflects STRATEGY quality, not deposit size or a lucky
    // small sample. Live trades only (paper never reaches Supabase).
    // ── POST /live/publish — a human OPTS IN to broadcast their OPEN positions ──
    // We can't read a user's positions server-side (their Orderly key is private),
    // so the client publishes a snapshot. EPHEMERAL by design: stored with a ~6-min
    // TTL, so it self-expires the moment they stop refreshing — we retain nothing.
    // Auth = ecrecover of sign_message('nexus-trading-key-v1') === wallet. uPnL is
    // recomputed from PUBLIC mark price in /agents/live (we never trust client PnL).
    // Identity (name/pfp) is the user's own already-public profile data. Empty
    // positions → opt-out (delete the key).
    if (parts[0] === "live" && parts[1] === "publish" && request.method === "POST") {
      let body; try { body = await request.json(); } catch { return json({ error: "invalid json" }, request, 400); }
      const { walletAddress, walletSig, positions, displayName, pfpUrl } = body || {};
      if (!walletAddress || !walletSig) return json({ error: "walletAddress + walletSig required" }, request, 401);
      const addr = String(walletAddress).toLowerCase();
      if (recoverEthAddress("nexus-trading-key-v1", walletSig) !== addr) return json({ error: "bad signature" }, request, 401);
      const KV = env.NEXUS_AGENT || env.LAB_STORE;
      const clean = (Array.isArray(positions) ? positions : [])
        .filter((p) => p && p.symbol && Number(p.entry_price) > 0 && Number(p.qty) > 0 && (p.direction === "LONG" || p.direction === "SHORT"))
        .slice(0, 20)
        .map((p) => ({ symbol: String(p.symbol), direction: p.direction, entry_price: Number(p.entry_price), qty: Math.abs(Number(p.qty)), opened_at: Number(p.opened_at) || null }));
      if (!clean.length) { await KV.delete(`live:human:${addr}`); return json({ ok: true, cleared: true }, request); }
      await KV.put(`live:human:${addr}`, JSON.stringify({
        positions: clean,
        displayName: displayName ? String(displayName).slice(0, 40) : null,
        pfpUrl: pfpUrl ? String(pfpUrl).slice(0, 300) : null,
      }), { expirationTtl: 360 }); // self-expiring — nothing retained
      return json({ ok: true, count: clean.length }, request);
    }

    // Nexus Arena — open proving ground for external AI agents → routes-arena.mjs.
    {
      const arenaRes = await handleArena(parts, request, env);
      if (arenaRes) return arenaRes;
    }

    // Agents family → routes-agents.mjs (migration rules in shared.mjs).
    {
      const agentsRes = await handleAgents(parts, request, env, ctx);
      if (agentsRes) return agentsRes;
    }

    // Theses family → routes-theses.mjs (migration rules in shared.mjs).
    {
      // ── GET /theses/duplicates — the double-count report (callDedupe.mjs): every call that appears
      // in more than one wallet, who is proven to have made it, and what the board would count. Read
      // from the hourly pass; recomputed when older than 2h, or on ?refresh=1 at most every 10 minutes.
      if (parts[0] === "theses" && parts[1] === "duplicates" && request.method === "GET") {
        let report = null;
        try { report = JSON.parse((await env.LAB_STORE.get(DEDUPE_REPORT_KEY)) || "null"); } catch { report = null; }
        const age = report ? Date.now() - Number(report.at || 0) : Infinity;
        const refresh = new URL(request.url).searchParams.get("refresh") === "1";
        if (age > 2 * 3600e3 || (refresh && age > 10 * 60e3)) {
          try { report = await resolveDuplicates(env, { fetchReceipt: (h) => arbReceipt(env, h) }); }
          catch (e) { console.error("[dedupe] report failed:", String(e)); }
        }
        return json(report || { error: "no report yet, try again in a minute" }, request, report ? 200 : 503);
      }
      const thesesRes = await handleTheses(parts, request, env);
      if (thesesRes) return thesesRes;
    }
    // Ops/verify: what WOULD the Telegram push send right now, and why did/didn't it fire?
    // Dry-run by default (no send, no throttle write); `?send=1` actually delivers.
    // ── GET /signals/read-house — the CLEARED-read house caller's status (readHouseCaller.mjs); never its signals.
    {
      const rhRes = await handleReadHouse(parts, request, env, { scorecardKey: axisbtCacheKey(20) });
      if (rhRes) return rhRes;
    }
    // ── GET /signals/read/:axis — a registered read for the paid x402 feed, refused (403 not_cleared) until it is
    // CLEARED (routes-readsignals.mjs, rules app/lib/soldRead.mjs; borst 2026-11-27).
    {
      const soldRes = await handleReadSignals(parts, request, env, { scorecardKey: axisbtCacheKey(20) });
      if (soldRes) return soldRes;
    }
    // ── GET /signals/basis — STAGED for Oct-15 (404 until BASIS_SIGNALS_LIVE="true") ──
    // The graded basis-stack read per market, via the brain's own deriveSignal — the future
    // source of the paid nexus-signals feed. See basisSignals.mjs.
    if (parts[0] === "signals" && parts[1] === "basis" && request.method === "GET") {
      return handleBasisSignals(request, env, json);
    }

    if (parts[0] === "signals" && parts[1] === "deliver-now" && request.method === "GET") {
      const send = url.searchParams.get("send") === "1";
      const bell = () => composeBell((path) => worker.fetch(new Request(`https://og.nexustradinglabs.com${path}`), env, ctx));
      const result = await deliverSignals(env, { dryRun: !send, bell });
      return json({ mode: send ? "live" : "dry-run", ...result }, request);
    }
    // ── GET /signals/x402 — the graded edge, SOLD as data (x402, USDC on Base) ──────
    // The Proof story made real, curl-able: an agent pays USDC → gets the SAME graded
    // funding+OI reads the autonomous agent trades. UNPAID is fail-soft and NEVER a fake
    // grade — it returns the standard x402 402 challenge PLUS a redacted teaser (real
    // symbols + funding %/yr, but the verdict/edge/n LOCKED). A present X-PAYMENT settles
    // only when X402_LIVE is armed (after a live $1 co-test — we never blind-grant against
    // unverified money); until then it 402s with "arming pending" so no fabricated access.
    if (parts[0] === "signals" && parts[1] === "x402" && request.method === "GET") {
      const USDC_BASE = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
      const PAY_TO = env.X402_PAY_TO || "0x06cD9c281E6ab09906B46a10e059F2770EfdE49A"; // subs/AI receiver (Base EOA)
      const PRICE = String(env.X402_PRICE_USDC || "100000"); // 0.10 USDC (6 decimals)
      const RESOURCE = "https://og.nexustradinglabs.com/signals/x402";
      const payment = request.headers.get("x-payment") || request.headers.get("payment-signature");
      let rows = [];
      try { rows = await computeSignalRows(env); } catch { rows = []; }
      // Teaser: the row is REAL data with the grade withheld — the crowd read (funding %/yr)
      // is the free hook; verdict/edge/n unlock on payment. Never a fabricated verdict.
      const teaser = (Array.isArray(rows) ? rows : []).slice(0, 8).map((s) => ({
        sym: s.symbol, funding_annual_pct: s.funding_annual_pct ?? null,
        verdict: "▮ locked", edgeQuality: "▮ locked", n: "▮ locked",
      }));
      const challenge = {
        x402Version: 1,
        error: "payment required",
        accepts: [{
          scheme: "exact", network: "base", maxAmountRequired: PRICE, resource: RESOURCE,
          description: "Nexus graded signals — the autonomous agent's funding + OI-divergence edge, as machine-readable JSON.",
          mimeType: "application/json", payTo: PAY_TO, maxTimeoutSeconds: 120,
          asset: USDC_BASE, extra: { name: "USD Coin", version: "2" },
        }],
        preview: { note: "Pay to unlock the graded verdict, edge quality and sample size. This teaser is REAL data with the grade withheld — never a fabricated read.", rows: teaser },
      };
      if (!payment) return json(challenge, request, 402);
      // A payment is presented, but settlement is money-path: armed only after a live co-test.
      if (env.X402_LIVE !== "true") return json({ ...challenge, error: "x402 settlement arming — live co-test pending", pending: true }, request, 402);
      // (Armed) verify + settle the x402 payment before returning the full grade — added in the co-test.
      return json({ ...challenge, error: "x402 verify not yet implemented — arming" }, request, 402);
    }

    if (parts[0] === "signals") {
      if (request.method !== "GET") return json({ error: "method not allowed" }, request, 405);
      // Shared builder (signal-delivery.mjs) so the public API + the Telegram push agree.
      const signals = await computeSignalRows(env);
      return json({
        generated_at: new Date().toISOString(),
        note: "Funding-extreme (fade the crowd) + OI-divergence reads, same rules as the Nexus autonomous agent. confluence = both rules agree. Deltas vs ~5-min prior snapshot. Our scoreboard grades this read in public (funding_fade on /intel/axis-backtest, shown on /proof); it is not a proven edge.",
        signals,
      }, request);
    }

    // ── Flash (Definitive) proxy — Spot orders: market, limit, TWAP, stop, SL/TP ────────
    // The FLASH_API_KEY stays server-side (same model as the Jupiter proxy): the browser sends
    // the quote/order/cancel request here, we add x-definitive-api-key and forward VERBATIM to
    // Flash's v1 API, returning its body unchanged. The USER signs every order (EIP-712) and
    // every cancel (personal_sign) in their own wallet — we never sign, never hold funds.
    // flashUpstream (keyProxy.mjs, tested) whitelists the five routes the Spot ticket uses and
    // maps each to ONE fixed Flash URL (no SSRF, no other Flash endpoint on our key). A 401 here
    // means the key is a Portfolio key, not a Flash key — surfaced verbatim so the op knows.
    // ── NEAR Intents 1Click quote with our partner key — POST /xc/quote ─────────────────
    // Adds ONE_CLICK_JWT as a Bearer token (drops 1Click's unauthenticated fee) and forwards the body
    // verbatim to the one fixed upstream (oneClickUpstream, keyProxy.mjs). No key ⇒ 503
    // xc_not_configured and the browser quotes 1Click directly, as before (fetchOneClickQuote).
    // The browser checks 1Click's signature on the reply, so this hop adds no trust.
    // Read-only: did a 1Click swap really settle? Proven from the destination chain (routes-xcsettle.mjs).
    {
      const res = await handleXcSettlement(parts, request, env);
      if (res) return res;
    }
    if (parts[0] === "xc") {
      const up = oneClickUpstream(request.method, parts);
      if (!up) return json({ error: "xc_route_not_allowed" }, request, 404);
      const jwt = env.ONE_CLICK_JWT || "";
      if (!jwt) return json({ error: "xc_not_configured" }, request, 503);
      const gated = keyProxyGate(request, xcLimiter); if (gated) return gated;
      const body = await request.text();
      if (body.length > XC_BODY_MAX) return json({ error: "body_too_large" }, request, 413);
      try {
        const r = await fetch(up.url, { method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${jwt}` }, body });
        return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json", ...cors(request) } });
      } catch (e) {
        logError("xc-proxy-failed", e); return json({ error: "xc_proxy_failed" }, request, 502);
      }
    }

    // Read-only check of a settled order: our fee + Base builder code (routes-flashcheck.mjs).
    {
      const res = await handleFlashSettlement(parts, request, env);
      if (res) return res;
    }
    if (parts[0] === "flash") {
      const up = flashUpstream(request.method, parts, url.searchParams);
      if (!up) return json({ error: "flash_route_not_allowed" }, request, 404);
      const gated = keyProxyGate(request, up.method === "GET" ? flashReadLimiter : flashLimiter); if (gated) return gated;
      const key = env.FLASH_API_KEY || "";
      if (!key) return json({ error: "flash_not_configured", detail: "FLASH_API_KEY secret is not set" }, request, 503);
      try {
        const reqText = up.body ? await request.text() : "";
        const isOrder = /\/order$/.test(up.url);
        const r = await fetch(up.url, {
          method: up.method,
          headers: { "content-type": "application/json", "x-definitive-api-key": key },
          // quote + order carry OUR fee (FLASH_FEE_BPS; omitted when unset) — see withFlashFee;
          // the order also carries our Base builder code (FLASH_ATTRIBUTION_CODE) — withFlashAttribution.
          ...(up.body ? { body: /\/(quote|order)$/.test(up.url)
            ? withFlashAttribution(withFlashFee(reqText, env), env, { isOrder })
            : reqText } : {}),
        });
        const resText = await r.text();
        // Spot ledger: remember the order id so the hourly job can book its fill + our fee (spotLedger.mjs).
        if (isOrder && r.ok) ctx?.waitUntil?.(logFlashOrder(env, resText, reqText));
        return new Response(resText, { status: r.status, headers: { "Content-Type": "application/json", ...cors(request) } });
      } catch (e) {
        logError("flash-proxy-failed", e); return json({ error: "flash_proxy_failed" }, request, 502);
      }
    }

    // ── Jupiter (Solana) swap proxy — GET /swap/jup/quote + POST /swap/jup/swap ──
    // The Solana in-app BUY money-path (solSwapExec.ts) and the Spot preview call Jupiter THROUGH
    // here so our api.jup.ag x-api-key (paid tier) never reaches the browser. Thin AUTHENTICATED
    // passthrough to a FIXED host (no SSRF): the quote forwards only a whitelist of known params, the
    // swap forwards the JSON body verbatim. It returns Jupiter's raw body unchanged — the BROWSER
    // then runs every guard (input/amount/output bind, program allowlist, fee-payer, simulate) on the
    // returned bytes before any signature, so this relay adds no trust. Key from env.JUP_API_KEY
    // (JUPITER_API_KEY honored as an alt); with no key it still forwards and Jupiter decides.
    // OUR FEE (jupFee.mjs): platformFeeBps on the quote + our feeAccount on the swap, both set here from
    // wrangler vars, never from the browser. Off until JUP_FEE_BPS + a fee account are set and check out.
    // GET /spot/best — spanDEX vs Flash on an EVM USDC buy (routes-spotbest.mjs). Read-only.
    {
      const res = await handleSpotBest(parts, request, env, { gate: (req) => keyProxyGate(req, spotBestLimiter) });
      if (res) return res;
    }
    // POST /spot/fill {route, id, chainId?} — the app reports a finished spot trade; booked on the
    // spot ledger only once the chain / 1Click proves it (spotLedger.mjs). Counts only, no wallet stored.
    if (parts[0] === "spot" && parts[1] === "fill" && parts.length === 2) {
      if (request.method !== "POST") return json({ error: "method not allowed" }, request, 405);
      const gated = keyProxyGate(request, spotFillLimiter); if (gated) return gated;
      let body; try { body = await request.json(); } catch { return json({ error: "bad_json" }, request, 400); }
      const rep = parseFillReport(body);
      if (rep.error) return json({ error: rep.error }, request, 400);
      const io = {
        fetchImpl: fetch,
        nearSettle: (depositAddress) => settleDeposit(depositAddress, env),
        solRpc: (method, params) => solRpcServer(env, method, params),
        evmRpc: async (chainId, method, params) => {
          for (const u of EVM_RPCS[chainId] || []) {
            try {
              const r = await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
              const j = await r.json();
              if (j && !j.error && j.result !== undefined) return j.result;
            } catch { /* next */ }
          }
          return null;
        },
      };
      try {
        const result = await bookFill(env, rep, io, { lock: lockFor(env, { ttlMs: 15_000, waitMs: 3_000 }) });
        return json({ ok: result !== "unproven", result }, request, result === "unproven" ? 409 : 200);
      } catch (e) {
        if (e instanceof LockBusy) return json({ error: "busy" }, request, 409);
        return json({ error: "not_booked" }, request, 503);
      }
    }

    // GET /swap/jup/fee-status — read-only: is our Solana swap fee on, and do its accounts check out?
    if (parts[0] === "swap" && parts[1] === "jup" && parts[2] === "fee-status" && request.method === "GET") {
      const cfg = jupFeeConfig(env);
      const v = await validFeeAccounts(cfg, (method, params) => solRpcServer(env, method, params));
      return json({ feeBps: cfg.bps, live: cfg.live, usdc: { account: cfg.usdc || null, ok: v.usdc }, wsol: { account: cfg.wsol || null, ok: v.wsol },
        on: { usdcTrades: !!(cfg.live && cfg.bps && v.usdc), solBuys: !!(cfg.live && cfg.bps && v.wsol) },
        staged: !cfg.live && !!(cfg.bps && (v.usdc || v.wsol)) }, request);
    }
    if (parts[0] === "swap" && parts[1] === "jup" && (parts[2] === "quote" || parts[2] === "swap" || parts[2] === "build")) {
      const gated = keyProxyGate(request, jupLimiter); if (gated) return gated;
      const jupKey = env.JUP_API_KEY || env.JUPITER_API_KEY || "";
      const jupHdr = { Accept: "application/json" };
      if (jupKey) jupHdr["x-api-key"] = jupKey;
      const feeCfg = jupFeeConfig(env);
      const feeValid = await validFeeAccounts(feeCfg, (method, params) => solRpcServer(env, method, params));
      try {
        if (parts[2] === "quote" && request.method === "GET") {
          const p = jupQuoteParams(url.searchParams, feeCfg, feeValid);
          const r = await fetch(`https://api.jup.ag/swap/v1/quote?${p.toString()}`, { headers: jupHdr });
          return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json", ...cors(request) } });
        }
        // GET /swap/jup/build — Swap API V2 Router (v1's successor): quote + raw instructions, our fee set
        // here (jupBuildParams). The browser assembles + checks the transaction itself before signing.
        if (parts[2] === "build" && request.method === "GET") {
          const p = jupBuildParams(url.searchParams, feeCfg, feeValid);
          const r = await fetch(`https://api.jup.ag/swap/v2/build?${p.toString()}`, { headers: jupHdr });
          const text = await r.text();
          // /build states no fee field, so we say which fee we asked for (the browser checks our
          // account is in the swap instruction and the bps is within its cap).
          let out = text;
          if (r.ok) { try { const j = JSON.parse(text); j.nexus = { feeBps: Number(p.get("platformFeeBps") || 0), feeAccount: p.get("feeAccount") || null }; out = JSON.stringify(j); } catch { /* raw */ } }
          return new Response(out, { status: r.status, headers: { "Content-Type": "application/json", ...cors(request) } });
        }
        if (parts[2] === "swap" && request.method === "POST") {
          const fee = withJupSwapFee(await request.text(), feeCfg, feeValid); // { quoteResponse, userPublicKey, wrapAndUnwrapSol, ... }
          if (fee.error) return json({ error: fee.error }, request, fee.status);
          const inBody = fee.body;
          const r = await fetch("https://api.jup.ag/swap/v1/swap", { method: "POST", headers: { ...jupHdr, "Content-Type": "application/json" }, body: inBody });
          return new Response(await r.text(), { status: r.status, headers: { "Content-Type": "application/json", ...cors(request) } });
        }
        return json({ error: "method not allowed" }, request, 405);
      } catch (e) {
        logError("jup-proxy-failed", e); return json({ error: "jup_proxy_failed" }, request, 502);
      }
    }

    // ── POST /sol/rpc — Solana JSON-RPC proxy (server-side, reliable) ──
    // The public Solana RPC (api.mainnet-beta) 403s / rate-limits BROWSERS, so the in-app BUY's
    // balance read AND its simulate/send/confirm are routed through here — the client's web3.js
    // Connection points at this URL. Server-side fetch has no browser origin/CORS block. Passthrough
    // to a FIXED upstream set (no SSRF; upstream is env.SOLANA_RPC → publicnode → mainnet-beta, tried
    // in order). Method allowlist = reads (get*) + simulateTransaction + sendTransaction only, so it
    // can't be abused for requestAirdrop etc. The browser still runs every guard on the tx bytes
    // before signing, so this relay adds no trust — same model as the Jupiter proxy ("the read is ours").
    if (parts[0] === "sol" && parts[1] === "rpc") {
      if (request.method !== "POST") return json({ error: "method not allowed" }, request, 405);
      let rpcBody;
      try { rpcBody = await request.json(); } catch { return json({ error: "bad_json" }, request, 400); }
      const methodOk = (m) => typeof m === "string" && (/^get[A-Z]/.test(m) || m === "simulateTransaction" || m === "sendTransaction" || m === "isBlockhashValid");
      const calls = Array.isArray(rpcBody) ? rpcBody : [rpcBody];
      if (!calls.length || calls.length > 20 || !calls.every((c) => c && methodOk(c.method))) return json({ error: "method_not_allowed" }, request, 403);
      // Upstream is a FIXED set (env override → publicnode → mainnet-beta). env.SOLANA_RPC may carry
      // an api-key in its URL, so NEVER echo the upstream URL or a raw fetch-error string back to the
      // client — only a status code. (Workers fetch errors don't embed the URL, but keep it airtight.)
      // env.SOLANA_RPC (a keyed Helius/Triton URL) is the reliable one and is tried FIRST. The public
      // endpoints often 403 Cloudflare's egress, so several keyless fallbacks are tried in order — the
      // first that answers 200 wins. api.mainnet-beta is last (it blocks datacenter IPs the most).
      const upstreams = [env.SOLANA_RPC, "https://solana-rpc.publicnode.com", "https://rpc.ankr.com/solana", "https://solana.drpc.org", "https://api.mainnet-beta.solana.com"].filter(Boolean);
      const payload = JSON.stringify(rpcBody);
      let lastStatus = 502;
      for (const u of upstreams) {
        try {
          const r = await fetch(u, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: payload });
          if (r.ok) return new Response(await r.text(), { status: 200, headers: { "Content-Type": "application/json", ...cors(request) } });
          lastStatus = r.status;
        } catch { lastStatus = 502; }
      }
      return json({ error: "sol_rpc_upstream_failed", status: lastStatus }, request, 502);
    }

    // ── GET /swap/quote — EVM swap quote via spanDEX (spotQuote.mjs) ──
    // Fabric shut down Sept 16 2026; spanDEX asks Nordstern (keyless) and, when ZEROX_API_KEY is
    // set, 0x. Same response shape as before, so the Spot terminal's guards are unchanged. Nothing
    // here signs. Fail-soft: any miss returns ok:false and the client keeps the Uniswap link.
    if (parts[0] === "swap" && parts[1] === "quote") {
      if (request.method !== "GET") return json({ error: "method not allowed" }, request, 405);
      try {
        return json(await spotQuote(env, url.searchParams), request);
      } catch {
        return json({ available: true, ok: false, reason: "quote_error" }, request);
      }
    }

    // ── /desks (routes-desks.mjs): mutations take the Lab signature, never the trading one ──
    if (parts[0] === "desks") return await handleDesks(parts, request, env, { computeCallerStats });

    // awaited so a throw still lands in the topErr catch below (it did when this was inline)
    if (parts[0] === "profile") return await handleProfile(parts, request, env);

    // ── /lab/:address (routes-lab.mjs) — the last route: anything else is a 404 there ──
    return await handleLab(parts, request, env);
    } catch (topErr) {
      return unhandledResponse(topErr, request);
    }
  },
};

// ── Wrap worker.fetch with edge caching for GET /og/*.png and public read-only JSON ─────
const originalFetch = worker.fetch.bind(worker);
worker.fetch = async function(request, env, ctx) {
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const urlObj = new URL(request.url);
  const isOgPng = isOgPngRoute(request.method, urlObj.pathname);
  const isJsonEligible = isPublicJsonCacheEligible(request);
  const jsonTtl = isJsonEligible ? getPublicJsonTtl(request.method, urlObj.pathname) : null;

  const edgeKey = isOgPng ? makeEdgeCacheKey(request.url)
    : isJsonEligible ? makeJsonCacheKey(request.url)
    : null;

  if (cache && edgeKey) {
    try {
      const cached = await cache.match(edgeKey);
      if (cached) {
        return isJsonEligible ? withCorsHeaders(cached, request) : cached;
      }
    } catch { /* edge cache match fail-soft */ }
  }

  let response = await originalFetch(request, env, ctx);

  if (cache && edgeKey) {
    if (isOgPng && shouldPutEdgeCache(response)) {
      try {
        const putPromise = cache.put(edgeKey, response.clone());
        if (ctx && typeof ctx.waitUntil === "function") {
          try { ctx.waitUntil(putPromise); } catch { /* fail-soft */ }
        } else {
          await putPromise;
        }
      } catch { /* edge cache put fail-soft */ }
    } else if (isJsonEligible && shouldPutJsonCache(response) && jsonTtl !== null) {
      try {
        response = applyEdgeCacheControl(response, jsonTtl);
        const putPromise = cache.put(edgeKey, response.clone());
        if (ctx && typeof ctx.waitUntil === "function") {
          try { ctx.waitUntil(putPromise); } catch { /* fail-soft */ }
        } else {
          await putPromise;
        }
      } catch { /* edge cache put fail-soft */ }
    }
  }

  return response;
};

export default worker;
