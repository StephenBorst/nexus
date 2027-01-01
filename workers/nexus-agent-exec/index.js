// ═══════════════════════════════════════════════════════════
// nexus-agent-exec — Multi-User Execution Engine
// Cron: every 1 minute
// KV binding: NEXUS_AGENT
// Secrets: SUPABASE_URL, SUPABASE_ANON_KEY
//
// Reads agent:users → for each active user:
//   - Checks kill switch
//   - If holding position → monitor TP/SL/timeout
//   - If no position → read signal → execute if conditions met
//   - Logs trades to Supabase
// ═══════════════════════════════════════════════════════════

import { orderlyGet } from "../nexus-lab-api/orderlyGet.mjs";
import { mapLimit } from "../nexus-lab-api/orderlyGet.mjs";
import { recordFunnelEvent } from "../nexus-lab-api/funnelStore.mjs";
import { liveFunnelId } from "../../app/lib/funnel.mjs";
import * as ed from "@noble/ed25519";
import bs58 from "bs58";
import { accruePaperAgg } from "../../app/lib/paperStats.mjs";
import { nextPaperHead, paperSeqKey, GENESIS_HEAD } from "../../app/lib/paperLedger.mjs";
import { runKill, switchOff } from "./killSwitch.mjs";
import { stopKey, stopAsked } from "../../app/lib/agentStop.mjs";
import { delistedNow, nextDelist, delistConfirmed, refusedRead } from "./delisted.mjs";
import { backstopWanted, backstopTrigger, backstopOrder, cancelPath, backstopHit, sweepStaleBackstops, restingListPath, restingBackstop, attachStop, stopPctOf, stopEntryOf, stopCheckDue, stopStillThere, BACKSTOP_MULT, STOP_UNREAD_ALERT_MS } from "./backstop.mjs";
import { saveTrade, alreadySaved, queueUnsaved, resendUnsaved } from "./tradeLog.mjs";
import { outsideClose, closingFills, ownExits, tradesPath, historyPath, dustOf, worstPrice, GONE_WAIT_MS, OUTSIDE, LIQUIDATED } from "./outsideClose.mjs";
import { judgePrice, nearPrice, LOOK_AGAIN_MS } from "./priceCheck.mjs";
import { marketRefusal as unfitMarket, bookOf, maxLeverage, accountOf, liquidationPrice, liquidationRefusal, ENTRY_SLIPPAGE } from "./entryQuality.mjs";
import { budgetLeft, fitBudget, ladderAdds, budgetRefusal, budgetCutLine } from "./dailyBudget.mjs";
import { afterForcedClose, FORCED_CLOSE_REASON } from "../../app/lib/autoPause.mjs";
import { twapBlocked, TWAP_STOPPED_LINE, TWAP_OPEN, TWAP_CLOSED_STOP_LINE } from "../../app/lib/twapGate.mjs";
import { placesNoOrders } from "../../app/lib/dryRun.mjs";
import { paperOnlyRefusal } from "../../app/lib/liveArming.mjs";
import { registeredReadRefusal } from "../nexus-lab-api/registeredReadLive.mjs";
import { levelReclaimRefusal } from "../../app/lib/levelReclaim.mjs";
import { marketApproved, marketRefusal, directOrderRefusal, directOrderState, directOrderEnd, orderEndedBefore } from "../../app/lib/agentEntryRules.mjs";
import { OUT_KEY, newSky, isExit, isOpening, saysMissing, readStatus, stillAway, outAfterPass } from "./orderlyLine.mjs";
import { sweepLeftovers } from "./leftovers.mjs";
import { awayWhy, closeSayDue, closeWhy, restWontCancelText, stuckDue, stuckEntryText, stuckGoneText, keyStanding, troubleOf, nextTrouble, troubleText, troubleOverText, freeCheckDue, noteMargin } from "../../app/lib/agentTrouble.mjs";
import { sendOrder, letGo, clientOrderId, entryOrderId, isAgentOrder, entryBlock, filledPosition, trimQty, CLAIM_TTL_MS } from "./liveOrder.mjs";
import { clearMark, holdLease, LOCK_KEYS, markedAt } from "../nexus-lab-api/lock.mjs";
import { resolveKeyRecord, keyHoldRefusal, keyAlertDue, keyAlertText, isKeyPointer } from "./agentKey.mjs";
import { LIVE_HALT_KEY, parseLiveHalt, HALT_READ_FAILED, haltBlocksEntry } from "../../app/lib/liveHalt.mjs";
import { evaluateAgentGuardrails, capHold, holdUpdate, guardAfterClose } from "../../app/lib/agentGuardrails.mjs";
// Live slippage: each exchange-confirmed fill vs the mark it was decided on (state.live_slip). Fills that go bad pause new live trades.
import { slipRecord, pushSlip } from "../../app/lib/slippage.mjs";
import { slipBreach, slipPauseOf, slipAlert, slipWhy, opensLive } from "../../app/lib/slippagePause.mjs";
import { legOf, oneTrade } from "../../app/lib/tradeLegs.mjs";
import { usesForkExit, forkExitRefusal, forkContractOf, forkPlanAt, forkStamp, exitConfigOf, holdStartOf } from "../../app/lib/forkExit.mjs";
import { TAP_KINDS, HALF_REASON, tapKey, tapAsked, tapFailedText, breakevenNow, breakevenPct, breakevenProblem, halfOf, ladderBase } from "../../app/lib/tradeTaps.mjs";
import { marketFees } from "../../app/lib/marketFees.mjs";
import { barsOf, dayOf, dayStart, voteOn, votedOtherwise } from "../../app/lib/slowTrend.mjs";
import { historyReader } from "../nexus-lab-api/histArchive.mjs";
import { usesTrendExit, usesGradedExit, gradedContractOf, gradedExitRefusal, gradedExitLevelsFromHourly, GRADED_EXIT_LOOKBACK_H } from "../../app/lib/gradedExit.mjs";
import { usesRiskSizing, riskSizingRefusal, riskSizedMargin, riskTaken } from "../../app/lib/riskSizing.mjs";
import { parseLiveLift, liveLifted, liveLiftNote, liftedSignalRefusal, LIVE_LIFT_VAR } from "../../app/lib/liveLift.mjs";
import { isHousePaper } from "../../app/lib/housePaper.mjs";
import { EXIT_WORDS } from "../../app/lib/exitWords.mjs";
import { logSkip, logDryRun } from "../../app/lib/skipLog.mjs";
import { isDryRun, dryRunStarted, startDryRun, endDryRun } from "../../app/lib/dryRun.mjs";
import { sealed, isSealed, publicBook, crossCost, fillAt, dryAccount, levelsAt } from "./dryRun.mjs";
import { PAPER_BEAT_KEY, PAPER_OWN_BEAT_KEY, PAPER_TAKEOVER_MS, isPaperRun, needsLivePass, paperPassMine } from "./passes.mjs";
import { snapQty, shouldResetDaily, entryCapBlocked, computePnl, agentThesisLevels, agentCloseStatus, volScaledLevels, evaluateExit, normTakeProfits, dcaUnitMargin, nextSafetyOrder, blendAvg, resolveExitPrice, directiveShouldFill, directiveLevels, volScaledCapital, realizedVolPct, selectCopySignal, AUTOCOPY_MAX_LEADERS, twapDueSlices, twapProgress, twapSliceFailed, brainSignalKey, alreadyTradedSignal, portfolioDeltaCheck, buildCallbackPayload, exchangePositionQty, exchangePositionRows } from "./logic.mjs";

const ORDERLY_API = "https://api-evm.orderly.org";
const COOLDOWN_MS = 15 * 60 * 1000; // 15 min between trades
const ORDERLY_TIMEOUT_MS = 8_000;      // a signed request with no answer by then = no answer (it may still have gone through)
const KILL_MARK_MS = 15 * 60_000;      // a KILL's mark on the lock (killAsked) counts this long; the flag in KV has no end
const TAKEOVER_MS = 1_000;             // how often a KILL asks for a trade another tick is holding …
const TAKEOVER_TRIES = 40;             // … and how many times: past the lease of a tick that died holding it
const LIVE_LEASE_MS = 90_000;          // one live tick per wallet; runs out by itself if the worker dies holding it
const ENTRY_NOTE_TTL_S = 24 * 3600;    // agent:entry:{addr}, the note of an order about to be sent
const PROPAGATE_MS = 120_000;          // Orderly's position read can trail a fill: "flat" means flat only after this
const CLOSE_TRIES = 3;                 // orders per close per tick (a part-filled close sends the rest at once)
const KEY_GONE_AFTER_MS = 2 * 60_000, KEY_GONE_AGAIN_MS = 60 * 60_000; // a live position with no usable key: said after this long (one bad read is not a lost key), then this often
const ADD_AGAIN_MS = 10 * 60_000;      // a safety order Orderly refused is tried again this often

// Orderly sits behind Cloudflare bot-management, which intermittently serves an
// HTML 403 challenge to our header-light Worker fetches (breaks position reads /
// mark price → reconcile + adoption fail). Sending realistic browser headers clears
// the challenge; a bounded retry rides out a transient one within a tick.
const BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
};

// Public (unauthed) Orderly GET → parsed JSON. One implementation with lab-api (orderlyGet.mjs, tested): a JSON 429 and an HTML challenge are
// retried with backoff + jitter and logged `[orderly] RATE LIMITED`; the final failure THROWS.
// Before, a JSON 429 came back as data: callers crashed on `data.data.…` (tick lost, unlogged) or
// fell back to defaults. Other JSON error bodies still come back as data, as they did.
const orderlyPublicGet = (url) => orderlyGet(url, { httpErrors: "return" });

// Funnel (app/lib/funnel.mjs): a wallet's first LIVE agent order, counted once under a one-way hash of the wallet. Best-effort:
// a failed count never touches the trade, and the flag keeps it to one attempt per agent.
async function reportFirstLiveOrder(env, address, state) {
  if (state.funnel_live_sent) return;
  try {
    await recordFunnelEvent(env.NEXUS_AGENT, { step: "first_order_submitted", id: await liveFunnelId(address), vp: "s", detail: "agent_live" });
    state.funnel_live_sent = true;
  } catch { /* analytics never touches a trade */ }
}

// ── Agent → public Feed bridge ────────────────────────────────────────────────
// Surfaces the bot's real autonomous trades on the public feed so it has a live
// heartbeat instead of looking abandoned (cold-start fix). Records are written
// per-user to agent:feed:{address} (single-writer: only this user's processUser
// touches its own key, so no cross-user race). lab-api's /feed merges them.
// Re-enabled: the agent's win rate / track record is already public on the agents
// leaderboard, so withholding entries from the feed wasn't actually hiding the
// performance — it just made the agent look abandoned. The OWNER always sees full
// truth on their dash; this surfaces real autonomous entries/closes publicly again.
const PUBLISH_AGENT_FEED = true;
// Keep simulated PAPER trades OUT of the public feed — the feed is the "these are
// real calls" surface and mixing sims (even labeled) dilutes the trust moat.
const PUBLISH_PAPER_TO_FEED = false;
const AGENT_FEED_CAP = 12; // keep the last N agent calls per user

// Build + store a public feed thesis for a fresh agent entry; returns its id so
// the close path can find and resolve it. Shape matches the human-thesis feed
// record so the existing feed UI renders it unchanged.
async function publishAgentEntry(address, env, { config, signal, markPrice, qty }) {
  const now = Date.now();
  const { stopLoss, takeProfit1, riskReward } = agentThesisLevels({
    entryPrice: markPrice, direction: signal.direction,
    tpPercent: config.tpPercent, slPercent: config.slPercent,
  });
  // Style is defined by hold time (mirrors the frontend deriveStyle).
  const style = (config.maxHoldHours ?? 0) <= 8 ? "DAY" : (config.maxHoldHours ?? 0) <= 120 ? "SWING" : "POSITION";
  const strategy = `${style} · ${config.signalMode || "CONFLUENCE"}${config.dcaEnabled ? " · DCA" : ""}`;
  const record = {
    id: `agent_${address.slice(2, 8)}_${now}`,
    symbol: signal.symbol,
    direction: signal.direction,
    entryPrice: markPrice,
    stopLoss,
    takeProfit1,
    takeProfit2: 0,
    riskReward,
    positionSize: qty * markPrice,
    leverage: config.leverage,
    status: "ACTIVE",
    actualPnl: null,
    createdAt: now,
    strategy,
    notes: `[${strategy}] Autonomous agent entry (confidence ${signal.confidence}%). Plan: TP +${config.tpPercent}% / SL -${config.slPercent}% / ${config.maxHoldHours}h max hold.`,
    isPublic: true,
    agent: true,
  };
  const raw = await env.NEXUS_AGENT.get(`agent:feed:${address}`);
  const list = raw ? JSON.parse(raw) : [];
  list.unshift(record);
  if (list.length > AGENT_FEED_CAP) list.length = AGENT_FEED_CAP;
  await env.NEXUS_AGENT.put(`agent:feed:${address}`, JSON.stringify(list));
  return record.id;
}

// Self-heal stray ACTIVE feed cards. When the agent is flat, NO published entry
// should still read ACTIVE — closePosition/reconcile normally resolve them, but a
// pre-fix orphan (state cleared without resolving the feed) can strand one as a
// zombie the user sees trading on the feed while the agent is idle. Called on the
// flat path: flip any lingering ACTIVE entries to CLOSED. One KV read; writes only
// when something actually changed (the common case is a no-op).
async function reconcileStaleFeed(address, env) {
  const raw = await env.NEXUS_AGENT.get(`agent:feed:${address}`);
  if (!raw) return;
  const list = JSON.parse(raw);
  let changed = false;
  for (const item of list) {
    if (item.status === "ACTIVE") { item.status = "CLOSED"; item.closedAt = Date.now(); changed = true; }
  }
  if (changed) await env.NEXUS_AGENT.put(`agent:feed:${address}`, JSON.stringify(list));
}

// Resolve a published agent thesis when its position closes.
async function publishAgentClose(address, env, feedId, { reason, pnlUsdc, exitPrice }) {
  if (!feedId) return;
  const raw = await env.NEXUS_AGENT.get(`agent:feed:${address}`);
  if (!raw) return;
  const list = JSON.parse(raw);
  const item = list.find((t) => t.id === feedId);
  if (!item) return;
  item.status = agentCloseStatus(reason);
  item.actualPnl = pnlUsdc;
  item.exitPrice = exitPrice;
  item.closedAt = Date.now();
  await env.NEXUS_AGENT.put(`agent:feed:${address}`, JSON.stringify(list));
}

// Fire a Telegram DM to the agent's owner if they've linked a chat (tg:chat:{addr},
// written by lab-api's /tg/webhook). Fire-and-forget + fully fail-soft — a notify
// failure must NEVER touch the trade lifecycle. No-ops unless TELEGRAM_TOKEN is set.
async function sendTelegram(env, chatId, text) {
  await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
  });
}
async function notifyTelegram(address, env, text) {
  if (!env.TELEGRAM_TOKEN) return null;
  try {
    const chatId = await env.NEXUS_AGENT.get(`tg:chat:${address}`);
    if (chatId) await sendTelegram(env, chatId, isSealed(env) ? `🧪 <b>Dry run, no order placed</b>\n${text}` : text);
    return chatId;
  } catch (e) { console.error(`[exec] ${address.slice(0, 10)} tg notify failed:`, e.message); return null; }
}

// A live-order failure goes on record in state.live_incidents (last 20; the next state write saves it), so it is kept even
// when Telegram is down, and to the agent's owner AND the ops chat (OPS_TELEGRAM_CHAT_ID, wrangler.toml), once if they are
// the same chat.
function noteIncident(address, state, { kind, symbol, detail }) {
  console.error(`[exec] ${address.slice(0, 10)} LIVE INCIDENT ${kind} ${symbol}: ${detail}`);
  state.live_incidents = [{ at: Date.now(), kind, symbol, detail: String(detail || "").slice(0, 200) }, ...(state.live_incidents || [])].slice(0, 20);
}
async function liveAlert(address, env, text) {
  const owner = await notifyTelegram(address, env, text);
  const ops = env.OPS_TELEGRAM_CHAT_ID;
  if (isSealed(env)) return; // nothing real happened: its owner's business only
  if (!env.TELEGRAM_TOKEN || !ops || String(owner) === String(ops)) return;
  try { await sendTelegram(env, ops, `${text}\n<i>Agent ${address.slice(0, 6)}…${address.slice(-4)}</i>`); }
  catch (e) { console.error(`[exec] ${address.slice(0, 10)} ops alert failed:`, e.message); }
}
const costOf = (bps, usd) => ({ bps, costUsd: bps == null ? null : (usd * bps) / 10_000 }); // for the skip log
const coinOf = (symbol) => String(symbol || "").replace("PERP_", "").replace("_USDC", "");
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Execution push callbacks (PRO) ───────────────────────────────────────────
// Outbound, HMAC-SHA256-signed POSTs to a user-registered callbackUrl, fired the
// tick an agent event lands (entry fill / DCA add / partial TP / close) so an
// operator never has to poll. Best-effort + bounded (3s/attempt, 1 retry) so a
// slow or dead endpoint can never stall the executor. Gated purely by the user
// having set callbackUrl + webhookSecret (PRO-enforced at config-write in lab-api).
async function hmacHex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function fireCallback(address, config, env, event, data) {
  const url = config?.callbackUrl, secret = config?.webhookSecret;
  if (!url || !secret || isSealed(env)) return; // a dry run tells nobody else a trade happened
  try {
    const body = JSON.stringify(buildCallbackPayload(event, { address, ...data, ts: Date.now() }));
    const sig = await hmacHex(secret, body);
    const headers = { "Content-Type": "application/json", "X-Nexus-Event": event, "X-Nexus-Signature": `sha256=${sig}` };
    for (let attempt = 0; attempt < 2; attempt++) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      try {
        const r = await fetch(url, { method: "POST", headers, body, signal: ctrl.signal });
        clearTimeout(t);
        if (r.ok) return;
      } catch { clearTimeout(t); }
      if (attempt === 0) await new Promise((res) => setTimeout(res, 300));
    }
    console.warn(`[exec] ${address.slice(0, 10)} callback ${event} undelivered after retry`);
  } catch (e) { console.error(`[exec] ${address.slice(0, 10)} callback ${event} failed:`, e.message); }
}

// Live open positions on the account as signed-notional legs for the portfolio
// delta cap — the WHOLE account (covers manual / Bankr / concurrent trades), not
// just this agent's tracked position. null = couldn't read (caller fails open).
async function fetchAccountPositions(keyData) {
  try {
    const res = await orderlyRequest(keyData, "GET", "/v1/positions");
    const rows = exchangePositionRows(res);
    if (rows === null) return null; // an error answer is unreadable, never "no positions"
    return rows
      .map((r) => ({ signedQty: Number(r.position_qty), mark: Number(r.mark_price ?? r.index_price ?? r.average_open_price) }))
      .filter((p) => Number.isFinite(p.signedQty) && Number.isFinite(p.mark) && p.signedQty !== 0);
  } catch { return null; }
}

// ── Decrypt the trading key stored at rest (AES-256-GCM, "v1:<iv>:<ct>") ──────
// Legacy plaintext keys (no "v1:" prefix) are passed through for backward compat
// until the user re-activates and the key is re-stored encrypted.
async function decryptTradingKey(stored, env) {
  if (typeof stored !== "string" || !stored.startsWith("v1:")) return stored; // legacy plaintext
  if (!env.AGENT_ENC_KEY) throw new Error("AGENT_ENC_KEY not configured");
  const [, ivB64, ctB64] = stored.split(":");
  const rawKey = Uint8Array.from(atob(env.AGENT_ENC_KEY), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]);
  const iv = Uint8Array.from(atob(ivB64), (c) => c.charCodeAt(0));
  const ct = Uint8Array.from(atob(ctB64), (c) => c.charCodeAt(0));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt);
}

// What resolveKeyRecord needs to follow a v2 pointer (agentKey.mjs) and open a sealed key.
// A dry run's env is sealed (dryRun.mjs): this is the one way to a trading key, so under it no request can be signed at all,
// not even a read.
const keyIo = (address, env) => {
  if (isSealed(env)) throw new Error("dry run: no trading key is opened");
  return { address, kv: env.NEXUS_AGENT, decrypt: (locked) => decryptTradingKey(locked, env), line: skyOf(env).line(address) };
};
// What this pass knows about Orderly (orderlyLine.mjs): full, away, and how long each key has already waited.
const skies = new WeakMap();
const skyOf = (env) => { if (!skies.has(env)) skies.set(env, newSky()); return skies.get(env); };

// Was a KILL pressed since? Asked of the wallet's lock, which is never behind; KV can answer from a copy a minute old (lock.mjs).
// One from before the agent last went on or off is over. A lock that can't be reached: KV, whatever it still knows.
async function killAsked(address, env, state, kv = true) {
  try {
    const at = await markedAt(env, LOCK_KEYS.agentLive(address));
    return at > Math.max(Number(state?.activated_at) || 0, Number(state?.off_at) || 0) && Date.now() - at < KILL_MARK_MS;
  } catch {
    try { return kv && !!(await env.NEXUS_AGENT.get(`agent:kill:${address}`)); } catch { return false; }
  }
}
// This wallet's lock, for a KILL that finds another tick holding it: that tick sees the KILL too and mostly carries it out itself. If
// it died, its lease runs out here instead of costing another minute. null = still held; throws = the lock can't be reached.
async function takeOver(address, env) {
  for (let i = 0; ; i++) {
    const lease = await holdLease(env, LOCK_KEYS.agentLive(address), LIVE_LEASE_MS);
    if (lease || i >= TAKEOVER_TRIES) return lease;
    await sleepMs(TAKEOVER_MS);
  }
}

// What sendOrder (liveOrder.mjs) needs to talk to Orderly about one market's orders.
const orderIo = (keyData, symbol, extra = {}) => ({
  away: () => !!keyData.line?.sky.out,
  find: async (cid) => {
    try {
      const r = await orderlyRequest(keyData, "GET", `/v1/client/order/${encodeURIComponent(cid)}`);
      return r?.success === true ? { order: r.data } : saysMissing(r) ? { missing: true } : null;
    } catch (e) { return e.missing ? { missing: true } : null; }
  },
  list: () => orderlyRequest(keyData, "GET", `/v1/orders?symbol=${encodeURIComponent(symbol)}&page=1&size=50`),
  get: (id) => orderlyRequest(keyData, "GET", `/v1/order/${id}`),
  cancel: (id) => orderlyRequest(keyData, "DELETE", `/v1/order?order_id=${encodeURIComponent(id)}&symbol=${encodeURIComponent(symbol)}`),
  post: (body) => orderlyRequest(keyData, "POST", "/v1/order", body),
  sleep: sleepMs,
  ...extra,
});
// The lock on one order id (never given back once the order may have gone out: it runs out after CLAIM_TTL_MS).
const claimOrder = (env, cid) => () => holdLease(env, LOCK_KEYS.agentOrder(cid), CLAIM_TTL_MS);
// The price a live order is booked at: Orderly's own average fill, else the mark, tagged so a reader can tell.
const fillOf = (r, mark) => (r.price > 0 ? { price: r.price, source: "exchange" } : { price: mark, source: "mark" });
// This market's position size on Orderly, or null when it can't be read (never "flat").
async function readPositionQty(keyData, symbol) {
  try { return exchangePositionQty(await orderlyRequest(keyData, "GET", `/v1/position/${symbol}`)); } catch { return null; }
}

// Sign Orderly API request with a user's delegated trading key.
//
// Proven pattern from the original single-user bot (Session Handoff 012):
//   - Orderly secret keys are 44-char base58-encoded 32-byte ed25519 seeds.
//   - Web Crypto (crypto.subtle) CANNOT sign with raw ed25519 seeds — must use
//     @noble/ed25519 signAsync(), which handles seed expansion internally.
//   - Signatures must be base64URL (not standard base64): +→-, /→_, strip =.
//   - The orderly-key header is the PUBLIC key (ed25519: prefix), derived from
//     the private key — NOT a slice of the secret.
const seedOf = (keyData) => bs58.decode(keyData.tradingKey.replace(/^ed25519:/, ""));
const publicKeyOf = async (keyData) => `ed25519:${bs58.encode(await ed.getPublicKeyAsync(seedOf(keyData)))}`;
async function orderlyRequest(keyData, method, path, body = null) {
  const bodyStr = body ? JSON.stringify(body) : "";
  const privKey = seedOf(keyData), orderlyKey = await publicKeyOf(keyData);

  // Orderly expects application/json for POST/PUT bodies and
  // application/x-www-form-urlencoded for GET (per Handoff 012).
  // DELETE (cancel an algo order, params in the query) is form-encoded too, as the SDK sends it.
  const contentType = method === "GET" || method === "DELETE"
    ? "application/x-www-form-urlencoded"
    : "application/json";

  // Full or away: orderlyLine.mjs. While this key is full, nothing that opens a trade is even sent.
  const line = keyData.line, exit = isExit(method, path, body), full = { success: false, code: -1003, message: "Orderly is limiting requests" };
  if (line && !line.open(method, path, body, Date.now())) return full;

  // Retry the Cloudflare 403 bot-challenge a couple of times, RE-SIGNING each attempt
  // (the signature is bound to a fresh timestamp — a reused stale one is rejected).
  // Browser headers clear the challenge; the retry rides out a transient one.
  let lastErr, sends = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const timestamp = Date.now().toString();
    const message = `${timestamp}${method}${path}${bodyStr}`;
    const sig = await ed.signAsync(new TextEncoder().encode(message), privKey);
    const signature = btoa(String.fromCharCode(...sig))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    let res, text;
    try {
    res = await fetch(`${ORDERLY_API}${path}`, {
      method,
      headers: {
        ...BROWSER_HEADERS,
        "Content-Type": contentType,
        "orderly-timestamp": timestamp,
        "orderly-account-id": keyData.accountId,
        "orderly-key": orderlyKey,
        "orderly-signature": signature,
      },
      body: body ? bodyStr : undefined,
      signal: AbortSignal.timeout(ORDERLY_TIMEOUT_MS),
    });
    text = await res.text();
    } catch (e) { line?.failed(); throw Object.assign(e, { away: true }); }
    sends++;
    // A 429 is said before the request is read: nothing happened, so the same one may go again, after a wait.
    if (res.status === 429) {
      const wait = line?.full({ retryAfter: res.headers.get("retry-after"), sends, opening: isOpening(method, path, body), exit, now: Date.now() }) ?? null;
      console.error(`[exec] orderly 429 ${method} ${path.split("?")[0]} (try ${sends})${wait === null ? "" : `: again in ${wait} ms`}`);
      if (wait === null) return full;
      if (!exit && line.kill !== "on" && await line.killed()) return full; // it would be waiting for something nobody needs any more
      await sleepMs(wait);
      attempt--; continue;
    }
    // A 5xx is a gateway giving up, not Orderly saying no: the request may have gone through. Never read as a refusal.
    if (res.status >= 500) {
      let missing = false;
      try { missing = saysMissing(JSON.parse(text)); } catch { /* a page, not an answer */ }
      if (missing) line?.answered(); else line?.failed();
      throw Object.assign(new Error(`orderly ${method} ${path.split("?")[0]} HTTP ${res.status}`), missing ? { missing } : { away: true });
    }

    // Orderly normally returns JSON; a Cloudflare challenge / outage to the worker
    // IP returns an HTML page, which res.json() would surface as the opaque
    // "Unexpected token '<'". Parse defensively so logs name the real failure.
    try { const answer = JSON.parse(text); line?.answered(); return answer; }
    catch {
      lastErr = new Error(`orderly ${method} ${path} non-JSON (HTTP ${res.status}): ${text.slice(0, 80)}`);
      if (res.status === 403 && attempt < 2) { await new Promise((r) => setTimeout(r, 300 * (attempt + 1))); continue; }
      line?.failed();
      throw lastErr;
    }
  }
  throw lastErr;
}

// Per-invocation mark-price cache. The public futures price is identical for
// every user watching a symbol, so fetch it once per symbol per tick instead of
// once per user. Stores the in-flight promise so concurrent users in a batch
// dedupe onto the same request.
function getMarkPrice(symbol, env, cache) {
  if (!cache.has(symbol)) cache.set(symbol, getMarketRow(symbol, cache).then((row) => parseFloat(row.mark_price)));
  return cache.get(symbol);
}

// The whole public row behind that price (index, 24h volume): the same one request a tick. No row = throws, as the price does.
function getMarketRow(symbol, cache, look = "row") {
  const key = `${look}:${symbol}`;
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      const { data } = await orderlyPublicGet(`${ORDERLY_API}/v1/public/futures/${symbol}`);
      if (!data) throw new TypeError(`no market data for ${symbol}`);
      return data;
    })());
  }
  return cache.get(key);
}

// The price a LIVE position may be closed on (priceCheck.mjs, 2026-12-26): the public one, checked against the one Orderly gives
// this very position (`own`, read a moment ago). Doubtful = both are read again; still doubtful = the last good price, so
// nothing exits on a bad number while the time limit and the stop resting on Orderly carry on.
async function livePrice(address, state, env, cache, keyData, own) {
  const pos = state.current_position, now = Date.now();
  const read = async (look) => { try { return parseFloat((await getMarketRow(pos.symbol, cache, look)).mark_price); } catch (e) { return { e }; } };
  let mark = await read("row");
  if (mark?.e) {
    console.error(`[exec] ${address.slice(0, 10)} mark price fetch failed:`, mark.e.message);
    pos.delist = nextDelist(pos.delist, !refusedRead(mark.e) && await marketDelisted(pos.symbol, cache), now);
    if (delistConfirmed(pos.delist) && !pos.delist_said) {
      pos.delist_said = now;
      await liveAlert(address, env, `🚨 <b>Orderly has delisted ${coinOf(pos.symbol)} and the agent holds a ${pos.direction}</b>\nIts price is gone, so the agent's own stop and target can't work. Close it yourself on the Trade page, or press KILL.`);
    }
    mark = null;
  } else delete pos.delist;
  const seen = { last: pos.current_price, lastAt: pos.price_at, doubt: pos.price_doubt ?? null, now };
  let r = judgePrice({ mark, own, ...seen });
  if (r.look) {
    await sleepMs(LOOK_AGAIN_MS);
    mark = await read("again"); // one second look a market a tick, whoever asks
    if (keyData) { try { own = parseFloat((await orderlyRequest(keyData, "GET", `/v1/position/${pos.symbol}`))?.data?.mark_price); } catch { own = null; } }
    r = judgePrice({ mark: mark?.e ? null : mark, own, ...seen, again: true });
  }
  if (r.doubt) {
    if (!pos.price_doubt) keepSkip(address, state, { by: "price_doubt", symbol: pos.symbol, direction: pos.direction });
    if (!pos.price_doubt) noteIncident(address, state, { kind: "price_doubt", symbol: pos.symbol, detail: `public ${mark?.e ? "unread" : mark}, own position ${own || "unread"}, last ${pos.current_price}` });
    pos.price_doubt = r.doubt;
  } else delete pos.price_doubt;
  if (r.price === null) return pos.current_price;
  pos.price_at = now;
  return r.price;
}

// A dry run's price: the live rule with one number to go on (nothing of its own sits on Orderly), so a jump has to hold for a
// minute before anything would close on it. Throws when the price can't be read, like getMarkPrice.
async function dryPrice(address, state, cache) {
  const pos = state.current_position, now = Date.now();
  const seen = { own: null, last: pos.current_price, lastAt: pos.price_at, doubt: pos.price_doubt ?? null, now };
  let r = judgePrice({ mark: parseFloat((await getMarketRow(pos.symbol, cache)).mark_price), ...seen });
  if (r.look) {
    await sleepMs(LOOK_AGAIN_MS);
    const again = await getMarketRow(pos.symbol, cache, "again").then((row) => parseFloat(row.mark_price), () => null);
    r = judgePrice({ mark: again, ...seen, again: true });
  }
  if (r.doubt) {
    if (!pos.price_doubt) keepSkip(address, state, { by: "price_doubt", symbol: pos.symbol, direction: pos.direction });
    pos.price_doubt = r.doubt;
  } else delete pos.price_doubt;
  if (r.price === null) return pos.current_price;
  pos.price_at = now;
  return r.price;
}

// Is this market gone from Orderly right now (delisted.mjs)? Its own strict reads: orderlyPublicGet hands back the JSON of
// a 5xx as if it were an answer, so here anything but a 2xx throws and counts as "not delisted". Once per symbol per tick.
function marketDelisted(symbol, cache) {
  const strict = (path) => {
    const key = `strict:${path}`;
    if (!cache.has(key)) cache.set(key, orderlyGet(`${ORDERLY_API}${path}`, { httpErrors: "throw" }));
    return cache.get(key);
  };
  return delistedNow(symbol, strict);
}

const BATCH_SIZE = 10; // bounded concurrency — fast without hammering the APIs

export default {
  // Read-only health/heartbeat endpoint for ops monitoring.
  async fetch(request, env) {
    let users = 0, lastTick = null;
    try {
      const u = await env.NEXUS_AGENT.get("agent:users");
      users = u ? JSON.parse(u).length : 0;
      lastTick = await env.NEXUS_AGENT.get("ops:exec:heartbeat");
    } catch (e) { return new Response("boot error: " + e.message, { status: 500 }); }
    const tickAgeSec = lastTick ? Math.round((Date.now() - Number(lastTick)) / 1000) : null;
    return new Response(JSON.stringify({ ok: true, users, lastTickAgeSec: tickAgeSec }), { headers: { "content-type": "application/json" } });
  },

  // Two passes a minute (passes.mjs): this run is the live one unless a paper schedule started it.
  async scheduled(event, env) {
    try {
      if (isPaperRun(event?.cron)) { await paperPass(env, true); return; }
      const started = Date.now();
      // Heartbeat so ops can monitor that the 1-min cron is firing (mirrors the
      // brain's ops:brain:heartbeat). Cheap; lets us distinguish "agent idle by
      // design" from "exec cron actually stopped".
      await beat(env, "ops:exec:heartbeat");

      // One shared price cache for the whole pass.
      const priceCache = new Map();

      // The owner's live-entry pause (app/lib/liveHalt.mjs), read once per tick. Unreadable = live
      // entries wait this tick (fail closed); exits and PAPER never read it.
      let liveHalt;
      try { liveHalt = parseLiveHalt(await env.NEXUS_AGENT.get(LIVE_HALT_KEY)); }
      catch (e) { liveHalt = HALT_READ_FAILED; console.error("[exec] halt flag read failed:", e.message); }

      const out = await lookOut(env);
      try { await runPass(env, "live", priceCache, liveHalt); } catch (e) { console.error("[exec] live pass:", e.message); }
      await keepOut(env, out);

      // ── TWAP pass — fire any due order slices ─────────────────────────────
      // Independent of the agent user set (a wallet can run a TWAP without the
      // agent). Shares the price cache. Each processTwap is fail-isolated.
      try {
        const twapRaw = await env.NEXUS_AGENT.get("twap:users");
        const twapUsers = twapRaw ? JSON.parse(twapRaw) : [];
        for (let i = 0; i < twapUsers.length; i += BATCH_SIZE) {
          const batch = twapUsers.slice(i, i + BATCH_SIZE);
          await Promise.all(
            batch.map((address) =>
              processTwap(address, env, priceCache).catch((e) =>
                console.error(`[twap] ${address.slice(0, 10)} error:`, e.message)
              )
            )
          );
        }
      } catch (e) { console.error("[twap] pass error:", e.message); }

      // Real money is done. Has the paper pass's own schedule started it this minute? If not, it is done here.
      const wait = started + PAPER_TAKEOVER_MS - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      await paperPass(env, false);
    } catch (e) {
      console.error("[exec] fatal:", e.message);
    }
  },
};

// A stamp that can't be written is logged: it says a run started, it must never stop one.
const beat = (env, key) => env.NEXUS_AGENT.put(key, String(Date.now())).catch((e) => console.error(`[exec] ${key} not written:`, e.message));

// Was Orderly away a minute ago? Then its status page is asked, once, before anything else is (orderlyLine.mjs).
async function lookOut(env) {
  let rec = null, status = null;
  try { rec = JSON.parse((await env.NEXUS_AGENT.get(OUT_KEY)) || "null"); } catch { /* unread: this pass finds out for itself */ }
  if (rec) {
    try { status = readStatus(await (await fetch(`${ORDERLY_API}/v1/public/system_info`, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(ORDERLY_TIMEOUT_MS) })).json()); } catch { status = { up: false, maint: false }; }
  }
  skyOf(env).begin({ away: stillAway(rec, status, Date.now()), maint: !!status?.maint });
  return { rec, status };
}
async function keepOut(env, { rec, status }) {
  try {
    const r = outAfterPass(rec, skyOf(env), status, Date.now());
    if (r.put) await env.NEXUS_AGENT.put(OUT_KEY, JSON.stringify(r.put));
    if (r.del) await env.NEXUS_AGENT.delete(OUT_KEY);
    if (r.say && env.TELEGRAM_TOKEN && env.OPS_TELEGRAM_CHAT_ID) await sendTelegram(env, env.OPS_TELEGRAM_CHAT_ID, r.say);
  } catch (e) { console.error("[exec] outage note:", e.message); }
}

async function paperPass(env, ownSchedule) {
  if (!(await paperPassMine((ttl) => holdLease(env, LOCK_KEYS.agentPaperPass(), ttl), ownSchedule))) {
    if (ownSchedule) console.warn("[exec] the paper schedule never got its turn: another run held the paper pass throughout");
    return;
  }
  if (!ownSchedule) console.warn("[exec] the paper schedule didn't start this minute: the live run does its pass");
  await beat(env, PAPER_BEAT_KEY);
  if (ownSchedule) await beat(env, PAPER_OWN_BEAT_KEY);
  // Paper never reads the pause. Handed over as ON, so nothing live could open from here even by mistake.
  await runPass(env, "paper", new Map(), HALT_READ_FAILED);
}

// Every wallet that belongs to this pass, BATCH_SIZE at a time: a slow one holds up its own place, never the others. The
// price cache keeps public fetches at O(unique symbols) however many wallets there are.
async function runPass(env, pass, priceCache, liveHalt) {
  const usersRaw = await env.NEXUS_AGENT.get("agent:users");
  const users = usersRaw ? JSON.parse(usersRaw) : [];
  const one = (address, later) => runUser(address, env, priceCache, liveHalt, pass, later).catch((e) => console.error(`[exec] ${address.slice(0, 10)} error:`, e.message));
  if (pass !== "live") { await mapLimit(users, BATCH_SIZE, (address) => one(address), { gapMs: 0 }); return; }
  // Open trades first (2026-12-27): an agent with one, or with an order nobody has settled, never queues behind agents that could only
  // open something. Those wait in `flat` until everyone has been looked at once. A wallet that hangs still holds one place, no more.
  const todo = users.filter((a) => !isHousePaper(a)), flat = [];
  const work = async () => { while (todo.length || flat.length) await (todo.length ? one(todo.shift(), flat) : one(flat.shift())); };
  await Promise.all(Array.from({ length: BATCH_SIZE }, work));
}
const parsed = (raw) => { try { return JSON.parse(raw); } catch { return null; } };
const liveTrade = (raw) => { const p = parsed(raw)?.current_position; return !!p && !p.paper; };
const hasBusiness = (raw) => { const s = parsed(raw); return !s || liveTrade(raw) || !!s.stuck || !!s.kill_requested; };

// Remove a wallet from the twap:users index (called when a TWAP reaches a terminal
// state). Best-effort; the per-address state carries the authoritative status.
async function twapRemoveUser(address, env) {
  try {
    const raw = await env.NEXUS_AGENT.get("twap:users");
    const users = raw ? JSON.parse(raw) : [];
    const next = users.filter((a) => String(a).toLowerCase() !== String(address).toLowerCase());
    if (next.length !== users.length) await env.NEXUS_AGENT.put("twap:users", JSON.stringify(next));
  } catch { /* index cleanup is best-effort */ }
}

// Process one wallet's active TWAP: fire every child slice whose offset has elapsed,
// via the SAME order-only signing path the agent uses. SINGLE-WRITER: exec owns
// twap:{addr} once lab-api has created it. Idempotency: each slice is marked done +
// persisted the instant it fires, so a mid-tick failure never double-places it. A
// cancel is a dedicated twap:cancel:{addr} flag (consumed here) so it can't be lost
// to a state-write race — the agent:kill pattern.
async function processTwap(address, env, cache) {
  const raw = await env.NEXUS_AGENT.get(`twap:${address}`);
  if (!raw) { await twapRemoveUser(address, env); return; }
  const state = JSON.parse(raw);

  // Honor a cancel flag (dedicated key so it can't race the state write).
  const cancelled = await env.NEXUS_AGENT.get(`twap:cancel:${address}`);
  if (cancelled) {
    state.status = "CANCELLED";
    state.endedAt = Date.now();
    await env.NEXUS_AGENT.put(`twap:${address}`, JSON.stringify(state));
    await env.NEXUS_AGENT.delete(`twap:cancel:${address}`);
    await twapRemoveUser(address, env);
    console.log(`[twap] ${address.slice(0, 10)} cancelled at ${twapProgress(state).filled}/${state.slices.length}`);
    return;
  }

  const now = Date.now();
  const { due, complete } = twapDueSlices(state, now);
  if (complete) {
    if (state.status !== "COMPLETE") {
      state.status = "COMPLETE";
      state.endedAt = now;
      await env.NEXUS_AGENT.put(`twap:${address}`, JSON.stringify(state));
    }
    await twapRemoveUser(address, env);
    return;
  }
  const stop = async (by, line) => {
    Object.assign(state, { status: "CANCELLED", endedAt: now, stoppedBy: by });
    await env.NEXUS_AGENT.put(`twap:${address}`, JSON.stringify(state));
    await twapRemoveUser(address, env);
    const p = twapProgress(state);
    console.warn(`[twap] ${address.slice(0, 10)} stopped at ${p.filled}/${p.total}: ${by}`);
    await notifyTelegram(address, env, `⏹ <b>TWAP on ${coinOf(state.symbol)} stopped at ${p.filled} of ${p.total} slices</b>\n${line}`);
  };
  // Closed for everyone until these slices go through sendOrder (app/lib/twapGate.mjs): one started before that ends here.
  if (!TWAP_OPEN) { await stop("closed", TWAP_CLOSED_STOP_LINE); return; }
  if (!due.length) return;

  // Never beside a live agent (app/lib/twapGate.mjs): these slices have no stop, no lock and no fill check. lab-api refuses
  // both ways round; this is the check that counts. Unread = no slice this tick.
  const blocked = await twapBlocked(env.NEXUS_AGENT, address);
  if (blocked === null) { console.error(`[twap] ${address.slice(0, 10)} couldn't check for a live agent: no slice this tick`); return; }
  if (blocked) { await stop("live_agent", TWAP_STOPPED_LINE); return; }

  // Decrypt the order-only key once for this tick's fires.
  const keyRaw = await env.NEXUS_AGENT.get(`twap:key:${address}`);
  if (!keyRaw) { console.error(`[twap] no key for ${address.slice(0, 10)}`); return; }
  const keyData = await resolveKeyRecord(JSON.parse(keyRaw), keyIo(address, env));

  // Set leverage once, before the first fill of the whole schedule.
  if (twapProgress(state).filled === 0 && state.leverage) {
    try { await orderlyRequest(keyData, "POST", "/v1/client/leverage", { symbol: state.symbol, leverage: state.leverage }); }
    catch (e) { console.error(`[twap] ${address.slice(0, 10)} leverage set failed:`, e.message); }
  }

  const mark = await getMarkPrice(state.symbol, env, cache);
  for (const slice of due) {
    const target = state.slices.find((s) => s.seq === slice.seq);
    if (!target || target.done) continue;
    try {
      const order = await orderlyRequest(keyData, "POST", "/v1/order", {
        symbol: state.symbol,
        order_type: "MARKET",
        side: state.side,
        order_quantity: target.qty,
        broker_id: "nexus_trading",
      });
      if (order && order.success === false) {
        Object.assign(target, twapSliceFailed(target, order.message || order.code || "rejected"));
        console.error(`[twap] ${address.slice(0, 10)} slice ${target.seq} rejected (try ${target.attempts}${target.skipped ? ", skipped" : ""}):`, target.error);
        // Retried next tick, up to TWAP_MAX_ATTEMPTS (logic.mjs); then skipped, never sent again, and
        // shown as skipped (not filled) in the status endpoint and the panel. Retrying forever kept the
        // TWAP open and could fill a slice hours late at a very different price.
      } else {
        target.done = true;
        target.firedAt = Date.now();
        target.orderId = order?.data?.order_id ?? null;
        target.filledNotional = mark ? parseFloat((target.qty * mark).toFixed(2)) : target.notionalEst;
        target.error = null;
      }
    } catch (e) {
      Object.assign(target, twapSliceFailed(target, e.message));
      console.error(`[twap] ${address.slice(0, 10)} slice ${target.seq} error (try ${target.attempts}${target.skipped ? ", skipped" : ""}):`, e.message);
    }
    // Persist after EACH slice → a crash can't double-fire an already-placed slice.
    await env.NEXUS_AGENT.put(`twap:${address}`, JSON.stringify(state));
  }

  // Terminal check after this tick's fires.
  if (twapDueSlices(state, Date.now()).complete) {
    state.status = "COMPLETE";
    state.endedAt = Date.now();
    await env.NEXUS_AGENT.put(`twap:${address}`, JSON.stringify(state));
    await twapRemoveUser(address, env);
    console.log(`[twap] ${address.slice(0, 10)} complete — ${state.slices.length} slices`);
  }
}

// Recover an untracked live position (a "ghost"): the agent is flat in KV but a real
// position exists on the exchange — e.g. a reconcile misfire or a rare KV-write miss
// after entry. Because Orderly nets all exposure per symbol into ONE position, any
// live position on a CONFIGURED symbol is the agent's to manage (the product rule is
// that the user stays flat while the agent runs). Re-attach it so the monitor resumes
// TP/SL/timeout instead of letting it sit unmanaged. AUTONOMOUS-only (the only mode
// that places real orders) and rate-limited so flat agents don't poll positions every
// tick. Returns true if a position was adopted (caller manages it next tick), "unread"
// when Orderly couldn't be asked: unknown is not flat, so the caller opens nothing.
async function adoptOrphanPosition(address, state, config, env, cache) {
  const now = Date.now();
  // Probed every flat tick — a ghost is urgent (an unmanaged live position), so we
  // don't defer it. Cost is 1 authed GET per configured symbol until one hits; at
  // scale (hundreds of flat agents) this is the lever to time-shard, not now.
  const keyRaw = await env.NEXUS_AGENT.get(`agent:key:${address}`);
  if (!keyRaw) return false;
  const symbols = config.symbols || [];
  let live = null, keyData = null;
  try {
    keyData = await resolveKeyRecord(JSON.parse(keyRaw), keyIo(address, env));
    // Probe each configured symbol with the SAME singular endpoint the reconcile
    // self-heal uses (proven to work with the order-only key) — the plural
    // /v1/positions returned nothing here. Stop at the first live one (the agent
    // manages one position at a time).
    for (const sym of symbols) {
      const res = await orderlyRequest(keyData, "GET", `/v1/position/${sym}`);
      if (exchangePositionQty(res) === null) throw Object.assign(new Error(`position read refused for ${sym}`), { full: Number(res?.code) === -1003 });
      const p = res?.data;
      if (p && Math.abs(parseFloat(p.position_qty) || 0) > 1e-9) { live = { symbol: sym, ...p }; break; }
    }
  } catch (e) {
    console.error(`[exec] ${address.slice(0, 10)} orphan check failed:`, e.message);
    if (keyData) await accountTrouble(address, state, env, cache, keyData, e);
    return "unread";
  }
  await accountFine(address, state, env);
  if (!live) return false;

  const signedQty = parseFloat(live.position_qty);
  const qty = Math.abs(signedQty);
  const direction = signedQty > 0 ? "LONG" : "SHORT";
  const entry = parseFloat(live.average_open_price) || parseFloat(live.mark_price) || 0;
  if (!(entry > 0)) return "unread";

  // Step/min constraints for future reduce-only slices (mirrors enterPosition).
  let baseTick = 0.001, baseMin = baseTick, minNotional = 0, quoteTick = null;
  try {
    const infoData = await orderlyPublicGet(`${ORDERLY_API}/v1/public/info/${live.symbol}`);
    const info = infoData.data || {};
    baseTick = info.base_tick || baseTick; baseMin = info.base_min || baseTick; minNotional = info.min_notional || 0;
    quoteTick = Number(info.quote_tick) > 0 ? Number(info.quote_tick) : null;
  } catch { /* fall back to defaults */ }

  // opened_at = now: we don't have the true open time, so the max-hold clock restarts
  // from adoption (conservative — never force-closes on adoption). TP/SL are computed
  // off the REAL average entry, so profit/loss exits are accurate immediately.
  state.current_position = {
    symbol: live.symbol, direction, entry_price: entry,
    current_price: parseFloat(live.mark_price) || entry, pnl_percent: 0,
    qty, opened_at: now, order_id: null, paper: false,
    tpPercent: config.tpPercent, slPercent: config.slPercent,
    strategy: `${(config.maxHoldHours ?? 0) <= 8 ? "DAY" : (config.maxHoldHours ?? 0) <= 120 ? "SWING" : "POSITION"} · ${config.signalMode || "CONFLUENCE"} · adopted`,
    takeProfits: normTakeProfits({ takeProfits: config.takeProfits, tpPercent: config.tpPercent }, config),
    remaining_qty: qty, tp_hits: [], peak_pnl_pct: 0,
    base_tick: baseTick, base_min: baseMin, min_notional: minNotional, quote_tick: quoteTick,
    adopted: true,
  };
  if (!(await protectOrClose(address, state, config, env, cache, keyData))) return true;
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  console.log(`[exec] ${address.slice(0, 10)} ADOPTED untracked ${direction} ${live.symbol} qty=${qty} entry=${entry}`);
  const tk = live.symbol.replace("PERP_", "").replace("_USDC", "");
  await notifyTelegram(address, env,
    `♻️ <b>Adopted untracked ${direction} ${tk}</b>\nA live position with no agent record was found on the exchange — resuming management (TP ${config.tpPercent}% / SL ${config.slPercent}%).`);
  return true;
}

// Orderly refused a signed read, or didn't answer. Its public record says whether that is the key (agentTrouble.mjs). A dead key is
// said after two minutes, since nothing can be managed with it; anything else only after ten, and only with a trade open.
// `why` = the failed read: { away } = no answer, { full } = a 429. Neither is the key's doing, so its record isn't asked for.
async function accountTrouble(address, state, env, cache, keyData, why = {}) {
  let reply = null;
  const { out, maint } = skyOf(env), said = awayWhy({ maint, away: out || why.away, full: why.full });
  if (!said) try { reply = await orderlyPublicGet(`${ORDERLY_API}/v1/get_orderly_key?account_id=${encodeURIComponent(keyData.accountId)}&orderly_key=${encodeURIComponent(await publicKeyOf(keyData))}`); } catch { /* unread: not blamed on the key */ }
  const pos = state.current_position ?? null, t = nextTrouble(state.account_trouble, foundOf(troubleOf(keyStanding(reply), state.account_trouble), said, out || maint), { now: Date.now(), open: !!pos });
  state.account_trouble = t.trouble;
  if (t.trouble.kind === "key") cache.set(`dead:${address}`, true); // for the rest of this tick: an order signed with it can't go anywhere
  if (t.changed) await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  if (t.say) await (pos && !t.trouble.away ? liveAlert : notifyTelegram)(address, env, troubleText(t.trouble, pos));
}
const foundOf = (found, said, away) => (found.kind === "reads" && said ? { ...found, why: said, ...(away ? { away: true } : {}) } : found);
async function accountFine(address, state, env) {
  const t = state.account_trouble;
  if (!t) return;
  delete state.account_trouble;
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  if (t.said) await notifyTelegram(address, env, troubleOverText(t));
}

async function keyExpiryAlert(address, state, env) {
  const rec = JSON.parse((await env.NEXUS_AGENT.get(`agent:key:${address}`)) || "null");
  if (!isKeyPointer(rec)) return;
  const key = JSON.parse((await env.NEXUS_AGENT.get(`v2key:${address}`)) || "null");
  const a = keyAlertDue({ expiresAt: key?.expiresAt, now: Date.now(), lastAlertDay: state.key_alert_day });
  if (!a.due) return;
  state.key_alert_day = a.day;
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  await notifyTelegram(address, env, keyAlertText(a));
}

// One agent's tick. A live agent that is flat takes a lock first (inside processUser); it is given back here, whatever happened.
// `later` = put a wallet with nothing open on this list instead of handling it now.
async function runUser(address, env, cache, liveHalt, pass, later = null) {
  // Read once: what decides the pass is exactly what the tick then acts on. An unread config (undefined; a missing one is
  // null) goes on as live, so it can't hold up a KILL, which needs none.
  let [stateRaw, configRaw] = await Promise.all([
    env.NEXUS_AGENT.get(`agent:state:${address}`),
    env.NEXUS_AGENT.get(`agent:config:${address}`).catch(() => undefined),
  ]);
  if (needsLivePass(address, stateRaw, configRaw) !== (pass === "live")) return;
  if (later && !hasBusiness(stateRaw)) { later.push(address); return; }
  const held = [];
  // One run at a time on an open live trade (2026-12-27), as flat agents have had since 2026-12-24: a minute that Orderly makes slow
  // can still be closing when the next one starts, and both would close it and count it. A lock that can't be reached holds nothing back.
  if (pass === "live" && liveTrade(stateRaw)) {
    let lease = null, asked = true;
    try {
      lease = await holdLease(env, LOCK_KEYS.agentLive(address), LIVE_LEASE_MS);
      if (!lease && await killPending(address, env, stateRaw)) lease = await takeOver(address, env);
    } catch { asked = false; }
    if (asked && !lease) { console.log(`[exec] ${address.slice(0, 10)} another tick is still working on this trade`); return; }
    if (lease) held.push(lease);
  }
  const line = pass === "live" && !isHousePaper(address) ? skyOf(env).line(address) : null;
  try {
    if (held.length) {
      stateRaw = await env.NEXUS_AGENT.get(`agent:state:${address}`); // as that run left it
      if (!liveTrade(stateRaw)) return; // closed since: the next run reads the rest
    }
    const kill = !!line && await killAsked(address, env, parsed(stateRaw), false); // processUser reads KV itself
    if (line) line.watch(() => killAsked(address, env, parsed(stateRaw)));
    let error = null;
    try { await processUser(address, env, cache, liveHalt, held, stateRaw, configRaw, kill); } catch (e) { error = e; }
    // Pressed while that was going on: it stopped where it was, saved what it knew, and the KILL is carried out now, under the same lock.
    if (line?.ask && held.length && line.kill !== "on" && await line.killed()) {
      console.log(`[exec] ${address.slice(0, 10)} KILL pressed during this tick${error ? ` (${error.message})` : ""}: carried out now`);
      await processUser(address, env, cache, liveHalt, held, await env.NEXUS_AGENT.get(`agent:state:${address}`), configRaw, true);
    } else if (error) throw error;
  } finally { line?.watch(null); for (const l of held) await l.release(); }
}
const killPending = async (address, env, stateRaw) => !!(await env.NEXUS_AGENT.get(`agent:kill:${address}`)) || killAsked(address, env, parsed(stateRaw));

async function processUser(address, env, cache, liveHalt, held, stateRaw, configRaw, marked = false) {
  if (!stateRaw) return;
  // A house paper run is never asked to stop this way (lab-api refuses every write for one), so it costs no read.
  const [flag, stopRaw] = await Promise.all([
    env.NEXUS_AGENT.get(`agent:kill:${address}`),
    isHousePaper(address) ? null : env.NEXUS_AGENT.get(stopKey(address)),
  ]);
  const state = JSON.parse(stateRaw), killRaw = flag || marked;

  // Closed trades the ledger hasn't taken yet, whether or not the agent still runs (tradeLog.mjs).
  if (state.unsaved_trades?.length) await sendUnsavedTrades(address, state, env);

  // What switching off needs, for KILL and for DEACTIVATE (agentStop.mjs).
  const offIo = {
    saveState: (s) => env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(s)),
    clearFlag: async () => {
      await env.NEXUS_AGENT.delete(`agent:kill:${address}`);
      if (killRaw && !isHousePaper(address)) { try { await clearMark(env, LOCK_KEYS.agentLive(address)); } catch { /* off_at makes it an old one */ } }
      if (stopRaw) await env.NEXUS_AGENT.delete(stopKey(address));
    },
    clearDirective: () => env.NEXUS_AGENT.delete(`agent:directive:${address}`),
    deleteKey: () => env.NEXUS_AGENT.delete(`agent:key:${address}`),
    hasKey: async () => !!(await env.NEXUS_AGENT.get(`agent:key:${address}`)),
    // Before the key goes: retry the cancels of backstops left by earlier closes (a stale position
    // stop would close the owner's next position on that market). Returns what still rests.
    sweep: async () => {
      const keyRaw = await env.NEXUS_AGENT.get(`agent:key:${address}`);
      const left = () => [...(state.backstop_cleanup || []), ...(state.leftovers || [])];
      if (!keyRaw) return left();
      const keyData = await resolveKeyRecord(JSON.parse(keyRaw), keyIo(address, env));
      for (let i = 0; i < 3 && left().length; i++) { // Orderly can still show the closed position a moment later: look again before the key goes
        if (i) await sleepMs(1000 * i);
        await clearLeftovers(address, state, env, keyData);
        await sweepBackstops(address, state, keyData, env);
      }
      return left();
    },
    notify: (text) => notifyTelegram(address, env, text),
    alert: (text) => liveAlert(address, env, text),
  };
  // Kill switch — honored via a DEDICATED agent:kill key (set by lab-api) so an
  // emergency stop can never be lost to a state-write race. Legacy in-flight
  // state.kill_requested is still respected for backward compatibility.
  // Close first (with the key), then stop + delete the key: killSwitch.mjs.
  if (killRaw || state.kill_requested) {
    skyOf(env).line(address).startKill();
    let killConfig = {};
    try { killConfig = JSON.parse((await env.NEXUS_AGENT.get(`agent:config:${address}`)) || "{}") || {}; } catch { killConfig = {}; }
    // Flat, but another tick may be sending an entry this instant: finishing now would delete the key over it. Wait for that
    // tick (takeOver), then read what it left. A lock that can't be reached never holds a kill back.
    if (held.length) { // ours already: its time starts again, a close can need most of it
      try { if (!(await held[0].renew())) { console.log(`[exec] ${address.slice(0, 10)} KILL: another tick took this trade over`); return; } } catch { /* the lock can't be reached */ }
    } else if (!state.current_position && killConfig.mode !== "PAPER") {
      let lease = null, asked = true;
      try { lease = await takeOver(address, env); } catch { asked = false; }
      if (asked && !lease) { console.log(`[exec] ${address.slice(0, 10)} KILL waits for a tick still placing an order`); return; }
      if (lease) held.push(lease);
      const was = state.active;
      Object.assign(state, JSON.parse((await env.NEXUS_AGENT.get(`agent:state:${address}`)) || "{}"));
      if (was && !state.active && !state.current_position) return; // that tick carried it out
    }
    const r = await runKill({
      state,
      io: {
        ...offIo,
        close: () => closePosition(address, state, killConfig, env, "KILLED", cache),
        // An entry sent on a tick that never finished: find what it became first, or KILL would delete the key over it.
        recover: () => recoverEntry(address, state, killConfig, env, cache, { protect: false }),
      },
    });
    console.log(`[exec] ${address.slice(0, 10)} KILL ${r.outcome} (attempt ${r.attempts})`);
    return;
  }

  // DEACTIVATE (agentStop.mjs, 2026-12-26): nothing new opens from here on; what is open is managed to its own exit, and the
  // agent switches off once flat (below, under the wallet's lock).
  const stop = stopAsked(stopRaw, state);
  if (!state.active && !stop) return;
  const winding = stop && state.current_position ? stop.at : null; // shown on the Agent tab
  if ((state.stopping ?? null) !== winding) {
    if (winding) state.stopping = winding; else delete state.stopping;
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  }
  const slipOver = !!state.slip_pause && !slipPauseOf(state);
  if (state.active && (state.auto_pause || state.direct_order || slipOver)) { // its owner switched it back on
    delete state.auto_pause;
    delete state.direct_order;
    if (slipOver) delete state.slip_pause;
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  }

  // Read config
  if (configRaw === undefined) throw new Error("config unread");
  if (!configRaw) {
    if (stop && !state.current_position) await switchOff({ state, io: offIo, name: "Deactivate" }); // never set up: nothing can be under way
    return;
  }
  const config = JSON.parse(configRaw);

  // A dry run (app/lib/dryRun.mjs) uses none of the real day's counts, and never touches a trade it didn't make up: a real or
  // paper one still open from before is finished the way it was opened, first.
  const dry = isDryRun(config) && !isHousePaper(address), started = dry && dryRunStarted(state);
  if (!dry && (state.before_dry || state.current_position?.dry)) {
    endDryRun(state);
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    console.log(`[exec] ${address.slice(0, 10)} dry run over`);
  }
  // From here on no trading key can be opened (dryRun.mjs), so nothing below can send Orderly anything.
  if (started) env = sealed(env);

  // Auth v2: a live agent on the wallet's 30-day key gets one "rotate your key" alert a day from 3
  // days out (agentKey.mjs). Reads the key's public fields only; never blocks the tick.
  if (config.mode !== "PAPER" && !dry) {
    try { await keyExpiryAlert(address, state, env); } catch (e) { console.error(`[exec] ${address.slice(0, 10)} key alert:`, e.message); }
  }

  // Daily reset check. Persist immediately when it fires — otherwise the reset
  // only mutates the in-memory state and is lost unless the agent happens to
  // trade this tick, leaving the API/UI showing a stale trades_today/daily_pnl.
  const now = Date.now();
  if (shouldResetDaily(state.last_reset, now)) {
    state.daily_pnl = 0;
    state.daily_r = 0; // the circuit breakers' day count in R (agentGuardrails.mjs), reset with the day
    state.trades_today = 0;
    state.last_reset = now;
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  }


  // ── WEBHOOK INTENT (TradingView / external) ───────────
  // The user's OWN signal, consumed once (delete on read) and given priority over
  // the brain. A CLOSE acts even while holding; an OPEN is dispatched below through
  // the normal mode logic (so it inherits PAPER/ASSISTED/AUTONOMOUS + guardrails).
  let whSignal = null;
  const logged = (entry) => keepSkip(address, state, entry); // goes out with the next state write
  const whRaw = await env.NEXUS_AGENT.get(`agent:webhook_signal:${address}`);
  if (whRaw) {
    await env.NEXUS_AGENT.delete(`agent:webhook_signal:${address}`);
    try {
      const wh = JSON.parse(whRaw);
      if (now - (wh.timestamp || 0) <= 10 * 60 * 1000) { // ignore stale alerts
        if (wh.action === "CLOSE") {
          if (state.current_position) {
            await closePosition(address, state, config, env, "WEBHOOK_CLOSE", cache);
            console.log(`[exec] ${address.slice(0, 10)} WEBHOOK CLOSE`);
          }
          return;
        }
        if (wh.direction === "LONG" || wh.direction === "SHORT") {
          whSignal = { symbol: wh.symbol, direction: wh.direction, confidence: 100, price: 0, funding: 0, timestamp: wh.timestamp, source: "WEBHOOK" };
        }
      } else await skipNote(address, state, env, { by: "stale_webhook", symbol: wh.symbol, direction: wh.direction });
    } catch { /* ignore malformed intent */ }
  }

  // ── DIRECTIVE INTENT (the user's exact directional trade — one-shot) ────────
  // A directive is honored VERBATIM (direction is the user's, not the brain's).
  // ARMED + flat + fill-gate passes → becomes THIS entry's signal, carrying its own
  // sizing/levels via signal.directive (enterPosition reads them). Priority over the
  // brain, bypasses cooldown, retired on close. Only read when flat + no webhook, so
  // it adds no subrequest for holding users. See docs/directional-agent-spec.md.
  // While one waits nothing else opens (app/lib/agentEntryRules.mjs, 2026-12-26: a waiting SHORT used to let the agent's own
  // LONG through); one that ended unfilled stops the agent below, once the state is known to be flat.
  let directiveSignal = null, waiting = null, ended = null;
  if (!state.current_position) {
    const dirRaw = await env.NEXUS_AGENT.get(`agent:directive:${address}`);
    if (dirRaw) {
      let dir = null;
      try { dir = JSON.parse(dirRaw); } catch { /* ignore malformed */ }
      const stand = directOrderState(dir, now);
      if (stand) {
        if (stand !== "waiting") {
          ended = { directive: dir, result: stand };
        } else {
          waiting = dir;
          // MARKET fills immediately; LIMIT (Phase 2) only inside the entry band.
          let fillOk = true;
          if ((dir.entryType || "MARKET") !== "MARKET") {
            try { fillOk = directiveShouldFill(dir, await getMarkPrice(dir.symbol, env, cache)); }
            catch { fillOk = false; }
          }
          if (fillOk) {
            directiveSignal = {
              symbol: dir.symbol, direction: dir.direction, confidence: 100,
              price: Number(dir.entryPrice) || 0, funding: 0, source: "DIRECTIVE",
              timestamp: now, directive: dir,
            };
          }
        }
      }
    }
  }

  // ── HOLDING POSITION ──────────────────────────────────
  // (after the webhook CLOSE check above so an external CLOSE can flatten.) An OPEN
  // that arrives while already in a position is dropped — we don't stack entries.
  if (state.current_position) {
    if (whSignal) logged({ by: "busy", symbol: whSignal.symbol, direction: whSignal.direction });
    await monitorPosition(address, state, config, env, cache);
    return;
  }

  if (state.account_trouble && config.mode !== "AUTONOMOUS") { delete state.account_trouble; await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state)); } // off live, flat: nothing there to lose hold of

  // Flat and live: one tick at a time (2026-12-24). A slow tick can still be placing an order when the next one starts, and
  // KV can hand that one a copy from before the order. So: take this wallet's lock, read the state again under it, then
  // finish any entry an earlier tick couldn't (recoverEntry). No lock = nothing opens; recovery and adoption still run.
  // A dry run does this once, before its first look at the market: a live order still being placed when it was switched is
  // settled as the live order it is.
  let entriesOk = true;
  if (config.mode !== "PAPER" && !started) {
    try {
      const lease = await holdLease(env, LOCK_KEYS.agentLive(address), LIVE_LEASE_MS);
      if (!lease) { console.log(`[exec] ${address.slice(0, 10)} another tick is still working on this agent`); return; }
      held.push(lease);
    } catch (e) {
      entriesOk = false;
      console.error(`[exec] ${address.slice(0, 10)} lock unreachable, no live entry this tick:`, e.message);
    }
    const again = JSON.parse((await env.NEXUS_AGENT.get(`agent:state:${address}`)) || "null");
    if (!again || again.current_position) return; // opened (or reset) since this tick began: the next one reads it whole
    if ((await recoverEntry(address, state, config, env, cache)) !== "clear") return;
    if (state.leftovers?.length && !skyOf(env).out) { // a market that couldn't be looked at right after its trade closed
      const keyData = await tradingKeyOf(address, env);
      if (keyData) { await clearLeftovers(address, state, env, keyData); await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state)); }
    }
  }

  // Deactivated and flat, with no order left to settle: off, and the key goes. Before adoption on purpose: a position its
  // owner opens by hand now is theirs, not the agent's. No lock = another tick may still be placing an order: next minute.
  if (stop) {
    if (!entriesOk) return;
    await switchOff({ state, io: offIo, name: "Deactivate" });
    console.log(`[exec] ${address.slice(0, 10)} DEACTIVATED`);
    if (config.mode !== "PAPER" && !dry) await notifyTelegram(address, env, "⏹ <b>The agent is off</b>\nIt holds nothing and its key is removed. Your settings are kept.");
    return;
  }

  // Orderly is answering nobody (orderlyLine.mjs): nothing to ask it with no trade open. Said on the Agent tab, once in the record.
  if (config.mode === "AUTONOMOUS" && skyOf(env).out) {
    const t = nextTrouble(state.account_trouble, foundOf(troubleOf({ state: "unread" }, state.account_trouble), awayWhy({ away: true, maint: skyOf(env).maint }), true), { now, open: false });
    if (t.changed) { state.account_trouble = t.trouble; await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state)); }
    return;
  }

  // Flat: recover any untracked live position (ghost) before doing anything else —
  // if the exchange holds a position the agent lost track of, re-adopt + manage it
  // next tick rather than opening a new one on top. AUTONOMOUS-only. An exchange
  // that can't be read is not "flat": nothing opens this tick.
  if (config.mode === "AUTONOMOUS" && await adoptOrphanPosition(address, state, config, env, cache)) return;
  if (!entriesOk) return;
  // Paused on bad live fills (slippagePause.mjs), and flat now: off, until its owner switches it on again. They were told when it happened.
  if (opensLive(config) && slipPauseOf(state)) {
    state.active = false;
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    console.log(`[exec] ${address.slice(0, 10)} paused on live slippage → agent off`);
    return;
  }
  if (dry && !started) {
    startDryRun(state, now);
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    console.log(`[exec] ${address.slice(0, 10)} dry run started`);
    return; // sealed from the next tick on
  }

  // A direct order that ended unfilled ends the agent's run with it, unless its owner asked for its strategy to carry on.
  if (ended && orderEndedBefore(ended.directive, state.activated_at)) {
    if (now - state.activated_at < PROPAGATE_MS) return; // the record may be a stale copy of an order replaced since: look again
    ended = null;
  }
  if (ended) { await endDirectOrder(address, state, env, ended.directive, ended.result); return; }

  // Daily limits gate NEW entries only (tested in logic.mjs). They sit below the position monitor and
  // ghost adoption on purpose: until 2026-11-06 this check ran first, so the day's last allowed trade
  // (trades_today is bumped at entry) was never monitored again until the 24h reset: no SL, TP or
  // timeout on a live position.
  // The user's circuit breakers (app/lib/agentGuardrails.mjs: daily stop in R, losing-streak pause) sit with the caps:
  // opt-in, off unless the config sets them, entries only, every intent (brain, webhook, directive, autocopy). No KV
  // read: the counters ride in this agent's state. Why it held is kept in state.last_skip, written once per hold.
  const cap = entryCapBlocked(state, config);
  const hold = cap.blocked ? capHold(cap, state, config, now) : evaluateAgentGuardrails(config, state, now);
  if (!hold.allowed) {
    console.log(`[exec] ${address.slice(0, 10)} entries held (${hold.blockedBy}): ${hold.reason}`);
    const rec = holdUpdate(state.last_skip, hold, now);
    if (rec) {
      state.last_skip = rec;
      logged({ by: hold.blockedBy, why: hold.reason, n: {
        daily_trades: { count: Number(state.trades_today) || 0, cap: config.maxTradesPerDay }, daily_loss_usd: { pnl: state.daily_pnl, cap: config.maxDailyLossUsdc },
        daily_loss_r: { r: state.daily_r, cap: config.maxDailyLossR }, loss_streak: { losses: state.cooldown_losses },
      }[hold.blockedBy] });
      await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    }
    return;
  }

  // Flat: make sure no published feed card is still stuck ACTIVE (zombie cleanup).
  if (PUBLISH_AGENT_FEED) await reconcileStaleFeed(address, env);

  // Your waiting direct order comes first: a webhook, a copy or the strategy opens nothing beside it.
  if (waiting && !directiveSignal) {
    if (whSignal) await noteSkip(address, state, env, "direct_order", `your ${waiting.direction === "SHORT" ? "short" : "long"} ${coinOf(waiting.symbol)} order is still waiting, so the ${coinOf(whSignal.symbol)} webhook was skipped`, { symbol: whSignal.symbol, direction: whSignal.direction, n: { order: `${waiting.direction === "SHORT" ? "short" : "long"} ${coinOf(waiting.symbol)}` } });
    return;
  }
  // The market list and the paper-only rule are asked of every agent but a house paper run, whose record is frozen.
  const house = isHousePaper(address);

  // ── AUTOCOPY — mirror a followed leader's OPEN position ───
  // Trustless copy-trading: the follower opted into config.autocopy.leaders (via the
  // owner-authed config path). We adopt a followed leader's real open position as a
  // signal (symbol + direction only) — it then flows through the SAME enterPosition
  // path, inheriting THIS agent's mode (PAPER/AUTONOMOUS), sizing, TP/SL and every
  // guardrail. Only when flat + no webhook/directive; capped subrequests; deduped by
  // state.last_copy_key so we mirror each NEW leader position exactly once.
  let copySignal = null;
  if (!whSignal && !directiveSignal && !state.current_position && config.autocopy?.enabled) {
    const leaderWallets = (config.autocopy.leaders || [])
      .map((w) => String(w).toLowerCase())
      .filter((w) => w !== address)               // can't copy yourself
      .slice(0, AUTOCOPY_MAX_LEADERS);
    const leaders = await Promise.all(leaderWallets.map(async (lw) => {
      let position = null, latestCall = null;
      try {
        const s = await env.NEXUS_AGENT.get(`agent:state:${lw}`);
        position = s ? (JSON.parse(s).current_position || null) : null;
      } catch { /* leader unreadable → treated as flat */ }
      try {
        const c = await env.NEXUS_AGENT.get(`caller:latest:${lw}`);
        latestCall = c ? JSON.parse(c) : null;    // human caller's freshest public call
      } catch { /* no recent call */ }
      return { wallet: lw, position, latestCall };
    }));
    // Only trades in this agent's own markets are copied; one outside them is passed over for the next.
    const ok = (x) => (x && marketApproved(config, x.symbol) ? x : null);
    const pick = selectCopySignal(config, leaders.map((l) => ({ ...l, position: ok(l.position), latestCall: ok(l.latestCall) })), state.last_copy_key, now);
    const outside = pick ? null : selectCopySignal(config, leaders, state.last_copy_key, now);
    if (outside) await noteSkip(address, state, env, "market_list", marketRefusal(config, outside.symbol), { symbol: outside.symbol, direction: outside.direction });
    if (pick) {
      copySignal = { symbol: pick.symbol, direction: pick.direction, confidence: 100, price: 0, funding: 0, timestamp: now, source: "COPY", leader: pick.leader, key: pick.key };
      state.last_copy_key = pick.key;             // persisted by enterPosition → mirror once
      console.log(`[exec] ${address.slice(0, 10)} AUTOCOPY ${pick.kind} ${pick.direction} ${pick.symbol} from ${pick.leader.slice(0, 10)}`);
    }
  }

  // ── NO POSITION — CHECK FOR SIGNAL ────────────────────
  // Prefer the user's own intent (webhook, directive, autocopy); otherwise the brain's.
  let signal = directiveSignal || whSignal || copySignal;
  if (!signal) {
    const signalRaw = await env.NEXUS_AGENT.get(`agent:signal:${address}`);
    if (!signalRaw) return;
    signal = JSON.parse(signalRaw);
    const age = now - signal.timestamp;
    if (age > 10 * 60 * 1000) return; // hard cap: never act on a >10min-old signal
    // The trades this agent's own filters held back this time round (nexus-agent-brain logic.mjs).
    if (Array.isArray(signal.skipped) && signal.skipped.filter((x) => logged(x)).length) await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    // Opt-in tighter freshness for FAST-reverting edges. Backtest finding (hunt6): the
    // regime-gated invert reverts within a bar, so a signal even a few minutes stale is
    // a LATE entry that loses — better to skip and wait for a fresh one. Off by default
    // (existing agents keep the 10min cap); the fast presets set ~180s. House signal only.
    const passed = (by, n) => skipNote(address, state, env, { by, symbol: signal.symbol, direction: signal.direction, n });
    const real = signal.direction !== "NONE" && !alreadyTradedSignal(state, signal);
    if ((config.maxSignalAgeSec ?? 0) > 0 && age > config.maxSignalAgeSec * 1000) { if (real) await passed("stale_signal", { min: Math.max(1, Math.round(age / 60_000)) }); return; }
    if (signal.direction === "NONE") return;
    if (signal.confidence < 50) { if (real) await passed("low_confidence"); return; }
  }

  // Cooldown check — user-authored intents (webhook / directive / autocopy) are
  // explicit, so they bypass it; only the brain's own signals are cooldown-gated.
  const userAuthored = signal.source === "WEBHOOK" || signal.source === "DIRECTIVE" || signal.source === "COPY";
  if (!userAuthored && state.last_trade_time && now - state.last_trade_time < COOLDOWN_MS) {
    if (!alreadyTradedSignal(state, signal)) await skipNote(address, state, env, { by: "cooldown", symbol: signal.symbol, direction: signal.direction });
    return;
  }
  // One entry per signal: the brain repeats a read until its next row lands (logic.mjs).
  if (!userAuthored && alreadyTradedSignal(state, signal)) return;

  if (!house) {
    // Whoever asked for it, only a market on the agent's list (agentEntryRules.mjs). lab-api refuses these first; this is the
    // check that counts (the list may have changed since).
    const off = marketRefusal(config, signal.symbol);
    const at = { symbol: signal.symbol, direction: signal.direction };
    if (off) {
      if (directiveSignal) await endDirectOrder(address, state, env, directiveSignal.directive, off);
      else await noteSkip(address, state, env, "market_list", off, at);
      return;
    }
    const paperOnly = userAuthored ? null : paperOnlyRefusal(config)
      ?? (placesNoOrders(config.mode) ? null : registeredReadRefusal(config)) // a stopped, inverted or unknown read never opens live
      ?? levelReclaimRefusal(config, { liveLift: liveLifted(config, address, parseLiveLift(env[LIVE_LIFT_VAR])) }); // a signal written while it ran on paper never opens anything live
    if (paperOnly) { await noteSkip(address, state, env, "paper_only", paperOnly, at); return; }
  }

  // Mode check
  if (config.mode === "ASSISTED") {
    // In assisted mode — generate a thesis for review, don't execute.
    const pendingRaw = await env.NEXUS_AGENT.get(`agent:pending:${address}`);
    const pending = pendingRaw ? JSON.parse(pendingRaw) : [];

    // Dedupe: the exec runs every minute and ASSISTED never sets last_trade_time,
    // so without this the same signal floods the queue. Only add a new thesis if
    // the most recent one differs in symbol/direction OR is older than the cooldown.
    const latest = pending[0];
    const isDuplicate = latest
      && latest.symbol === signal.symbol
      && latest.direction === signal.direction
      && (now - latest.generatedAt) < COOLDOWN_MS;
    if (isDuplicate) {
      console.log(`[exec] ${address.slice(0, 10)} ASSISTED signal unchanged, skipping duplicate thesis`);
      return;
    }

    const thesis = {
      id: `agent_${now}`,
      symbol: signal.symbol,
      direction: signal.direction,
      entryPrice: signal.price,
      confidence: signal.confidence,
      funding: signal.funding,
      source: "AGENT",
      generatedAt: now,
      status: "PENDING_REVIEW",
    };
    pending.unshift(thesis);
    if (pending.length > 20) pending.pop(); // keep last 20
    await env.NEXUS_AGENT.put(`agent:pending:${address}`, JSON.stringify(pending));
    console.log(`[exec] ${address.slice(0, 10)} ASSISTED thesis generated: ${signal.direction} ${signal.symbol}`);
    return;
  }

  // ── LIVE-ENTRY PAUSE (owner switch, /ops/halt) ─────────
  // Live agents open nothing while it's on; the signal is skipped, not queued. A directive stays
  // ARMED until it expires; a webhook OPEN was consumed above and is dropped. PAPER never stops.
  if (haltBlocksEntry(liveHalt, config.mode)) {
    console.log(`[exec] ${address.slice(0, 10)} live entries paused (${liveHalt.reason || "owner switch"}) · skipped ${signal.direction} ${signal.symbol}`);
    await skipNote(address, state, env, { by: "live_paused", symbol: signal.symbol, direction: signal.direction });
    return;
  }

  // ── AUTONOMOUS MODE — EXECUTE ─────────────────────────
  await enterPosition(address, state, config, signal, env, cache);
}

// The skip log (app/lib/skipLog.mjs): one more line on this agent's own record, once an hour a reason. keepSkip changes the state
// the caller is about to save; skipNote saves it itself, only when there was something new. A house paper run has no skip log:
// its record is frozen, and this costs it no KV write.
const keepSkip = (address, state, entry) => !isHousePaper(address) && logSkip(state, entry, Date.now());
async function skipNote(address, state, env, entry) {
  if (keepSkip(address, state, entry)) await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
}

// Right after a live fill is noted: do the fills now call for a pause (slippagePause.mjs)? Only marks the state its caller is about to
// save, so nothing comes between a fill and its stop. Returns the message to send once that is saved, or null.
function slipCheck(address, state, config) {
  if (!opensLive(config) || state.stopping || slipPauseOf(state)) return null;
  const p = slipBreach(state.live_slip, { since: state.activated_at, now: Date.now() });
  if (!p) return null;
  state.slip_pause = p;
  const { at: _at, symbol, ...n } = p;
  keepSkip(address, state, { by: "slippage_pause", symbol, n });
  console.warn(`[exec] ${address.slice(0, 10)} LIVE SLIPPAGE PAUSE ${symbol} ${p.bps} bps (${p.kind})`);
  return () => slipAlert(p, state.current_position);
}

// Why an entry was held back, kept for the Agent tab (state.last_skip). The same reason is written once an hour, not every tick.
async function noteSkip(address, state, env, by, reason, entry = {}) {
  console.log(`[exec] ${address.slice(0, 10)} entry held (${by}): ${reason}`);
  const p = state.last_skip, now = Date.now();
  if (p?.by === by && p.reason === reason && now - p.at < 3600_000) return;
  keepSkip(address, state, { by, why: reason, ...entry });
  state.last_skip = { by, reason, at: now, until: null };
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
}

// A live entry held because of the market itself, not the agent. Written once an hour a reason (the numbers in it move every
// minute). A direct order keeps waiting until it fits or expires, so its owner is told why it hasn't gone in.
async function holdEntry(address, state, env, symbol, { by, why, n }, directive = null, { direction = directive?.direction, add = false } = {}) {
  console.log(`[exec] ${address.slice(0, 10)} live entry held on ${symbol} (${by}): ${why}`);
  const p = state.last_skip, now = Date.now(), id = `${by}:${symbol}`;
  if (p?.by === id && now - p.at < 3600_000) return;
  keepSkip(address, state, { by, symbol, direction, why, n: { ...n, ...(add ? { add: true } : {}) } });
  state.last_skip = { by: id, reason: why, at: now, until: null };
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  if (directive) await notifyTelegram(address, env, `⏳ <b>Your ${directive.direction === "SHORT" ? "short" : "long"} ${coinOf(symbol)} order is waiting</b>\nNot placed yet: ${why}. It is tried again every minute until it expires.`);
}

// A market with no price at entry. Delisted (both witnesses, delisted.mjs) = no live entry there, its owner and ops told once a
// day, a direct order for it ended. Anything else = just not this minute.
async function noPrice(address, state, env, cache, symbol, e, directive, direction) {
  if (refusedRead(e) || !(await marketDelisted(symbol, cache))) { await holdEntry(address, state, env, symbol, { by: "price_unread", why: `${coinOf(symbol)}’s price couldn’t be read` }, directive, { direction }); return; }
  const why = `Orderly has delisted ${coinOf(symbol)}`, now = Date.now(), told = state.delisted_told || {};
  if (now - (told[symbol] || 0) >= 24 * 3600_000) {
    state.delisted_told = { ...told, [symbol]: now };
    await liveAlert(address, env, `⚠️ <b>${why}</b>\nThe agent opens nothing there. Take ${coinOf(symbol)} off its markets.`);
  }
  if (directive) await endDirectOrder(address, state, env, directive, why);
  else await noteSkip(address, state, env, "delisted", why, { symbol, direction });
}

// A direct order is over and nothing filled. The agent stops (unless `resumeSignals`): it was switched on for that one trade.
// State first: if the second write is lost the agent is already off, never on with nothing left to say why.
async function endDirectOrder(address, state, env, directive, result) {
  const now = Date.now();
  const end = directOrderEnd(directive, result, now);
  if (result !== "cancelled") keepSkip(address, state, { by: "order_over", symbol: directive.symbol, direction: directive.direction, why: result });
  if (!directive.resumeSignals) { state.active = false; state.direct_order = end; } // the Agent tab says why it is off
  state.last_trade_time = now; // carrying on, its strategy still waits out the usual 15 minutes
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  await env.NEXUS_AGENT.put(`agent:directive:${address}`, JSON.stringify({ ...directive, status: "DONE", result, closedAt: now }), { expirationTtl: 3600 });
  console.log(`[exec] ${address.slice(0, 10)} direct order over (${result})${directive.resumeSignals ? "" : " → agent off"}`);
  await notifyTelegram(address, env, `⏹ <b>Direct order over</b>\n${end.line}`);
}

// The trade a direct order opened is over, however it closed: retire the order so it can never fill again, and switch the agent
// off unless its owner asked for its strategy to carry on. The caller saves the state.
async function retireFilledOrder(address, state, env, id, result) {
  if (!id) return;
  try {
    const d = JSON.parse((await env.NEXUS_AGENT.get(`agent:directive:${address}`)) || "null");
    if (!d || (d.id && d.id !== id)) return;
    Object.assign(d, { status: "DONE", result, closedAt: Date.now() });
    await env.NEXUS_AGENT.put(`agent:directive:${address}`, JSON.stringify(d), { expirationTtl: 24 * 3600 });
    if (!d.resumeSignals) {
      state.active = false;
      console.log(`[exec] ${address.slice(0, 10)} directive done (${result}) → agent idle`);
    }
  } catch { /* best-effort — never block the close */ }
}

// ── The stop on Orderly (backstop.mjs): a reduce-only stop resting on the exchange, wider than exec's own, so a
// stalled worker never leaves a live position with no stop. Placed right after the fill, then READ BACK. A position whose
// stop can't be confirmed is closed at market in the same tick (borst 2026-12-24: never a live position unprotected).
// Cancelled on every exit exec makes.
//
// true = protected (pos.backstop says by what; the caller saves state). false = it wasn't, and the close has been sent:
// closePosition saved the state, and if Orderly didn't confirm that either the monitor keeps closing it every tick.
async function protectOrClose(address, state, config, env, cache, keyData) {
  const pos = state.current_position;
  if (!pos || pos.paper || (pos.backstop?.id && !pos.backstop.unconfirmed)) return true;
  const { symbol, direction } = pos;
  const tk = coinOf(symbol);
  // A KILL is waiting: this position closes, it doesn't need a stop. Saved as it is; runUser carries on from there.
  const leaveToKill = async (id = null, trigger = null) => {
    if (id) pos.backstop = { id, trigger, mult: BACKSTOP_MULT, unconfirmed: true };
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    return false;
  };
  if (await keyData.line?.killed()) return leaveToKill();
  const trigger = backstopWanted(pos) ? backstopTrigger({ direction, entryPrice: stopEntryOf(pos), slPercent: stopPctOf(pos), quoteTick: pos.quote_tick }) : null;
  const r = await attachStop({ pos, trigger, io: {
    place: () => orderlyRequest(keyData, "POST", "/v1/algo/order", backstopOrder({ symbol, direction, triggerPrice: trigger })),
    list: () => orderlyRequest(keyData, "GET", restingListPath(symbol)),
    sleep: sleepMs, now: () => Date.now(), killed: () => keyData.line?.killed(),
  } });
  if (r.killed) return leaveToKill(r.id, trigger);
  if (r.ok && r.foreign) {
    // The owner's own position TP/SL holds the slot: record it so exec never places a second one
    // and never cancels it (it isn't ours).
    pos.backstop = { id: r.id, trigger: r.trigger, foreign: true, seenAt: Date.now() };
    console.warn(`[exec] ${address.slice(0, 10)} ${symbol}: a position TP/SL set outside the agent is resting (id ${r.id}), no backstop placed`);
    await notifyTelegram(address, env, `ℹ️ <b>Your own stop is resting on ${tk}</b> at $${r.trigger}\nOrderly allows one position stop per market, so the agent didn't place its backstop. The agent still runs its own stop every minute and won't cancel yours.`);
    return true;
  }
  if (r.ok) {
    pos.backstop = { id: r.id, trigger, mult: BACKSTOP_MULT, placedAt: Date.now(), ...(r.recovered ? { recovered: true } : {}) };
    console.log(`[exec] ${address.slice(0, 10)} stop confirmed on Orderly ${symbol} @ ${trigger} (id ${r.id}, try ${r.tries})`);
    return true;
  }
  if (r.id) pos.backstop = { id: r.id, trigger, mult: BACKSTOP_MULT, unconfirmed: true }; // taken, never seen: cancelled with the close
  noteIncident(address, state, { kind: "no_stop", symbol, detail: r.why });
  pos.close_progress = { reason: "NO_STOP", alertedAt: Date.now(), alerts: 1 }; // the monitor finishes this close if this tick can't
  await closePosition(address, state, config, env, "NO_STOP", cache, pos.current_price);
  const closed = !state.current_position;
  if (closed && !r.id && trigger) { // a stop whose reply was lost may still have landed on the now-flat market
    try {
      const late = restingBackstop(await orderlyRequest(keyData, "GET", restingListPath(symbol)), { symbol, trigger });
      if (late?.found && late.ours) await orderlyRequest(keyData, "DELETE", cancelPath({ id: late.id, symbol }));
    } catch { /* the check before the next entry refuses this market while one rests */ }
  }
  await liveAlert(address, env, closed
    ? `🛑 <b>Closed ${direction} ${tk}: no stop could be set on Orderly</b>\nThe agent couldn't confirm a stop after ${r.tries} tries (${r.why}), so it closed the position at market. Nothing of the agent's is open there now.`
    : `🚨 <b>${direction} ${tk} is OPEN WITH NO STOP</b>\nThe agent couldn't set a stop (${r.why}) and Orderly hasn't confirmed the close either. It tries again every minute. Close it yourself on the Trade page now.`);
  return false;
}

// Every few minutes: is the stop still resting on Orderly? (borst 2026-12-24; it was only ever checked once, right after
// the fill.) Gone = put back at the same distance, or the position is closed like any other with no stop. A list that can't
// be read is not "gone": it is asked again every tick, and said once if that goes on.
// true = carry on with this tick. false = the position is being closed (as protectOrClose).
async function recheckStop(address, state, config, env, cache, keyData) {
  const pos = state.current_position, bs = pos.backstop, now = Date.now();
  if (!stopCheckDue(bs, now)) return true;
  let reply = null;
  try { reply = await orderlyRequest(keyData, "GET", restingListPath(pos.symbol)); } catch { reply = null; }
  const seen = stopStillThere(reply, pos);
  if (seen.state === "unread") {
    bs.unreadSince = bs.unreadSince || now;
    if (now - bs.unreadSince >= STOP_UNREAD_ALERT_MS && !bs.unreadSaid) {
      bs.unreadSaid = true;
      await liveAlert(address, env, `⚠️ <b>Can't check the stop on ${coinOf(pos.symbol)}</b>\nOrderly hasn't shown the agent its resting stops for ${Math.round((now - bs.unreadSince) / 60_000)} minutes. The agent still runs its own stop every minute. Check TP/SL orders on the Trade page.`);
    }
    return true;
  }
  if (seen.state === "resting") {
    const { unreadSince, unreadSaid, firedAt, foreign, ...rest } = bs;
    pos.backstop = { ...rest, id: seen.id, trigger: seen.trigger, checkedAt: now, ...(seen.foreign ? { foreign: true } : {}) };
    return true;
  }
  // Not there because it fired? Then the position is on its way out: give it one tick to read flat (clearGone says it).
  if (!seen.off && !bs.firedAt) {
    let fired = false;
    try { fired = backstopHit(await orderlyRequest(keyData, "GET", `/v1/algo/order/${bs.id}`)); } catch { fired = false; }
    if (fired) { bs.firedAt = now; return true; }
  }
  noteIncident(address, state, { kind: "stop_gone", symbol: pos.symbol, detail: seen.off ? "its stop leg was switched off" : "no stop resting on Orderly" });
  if (seen.off) { // ours, but switched off: it holds Orderly's one slot
    try { await orderlyRequest(keyData, "DELETE", cancelPath({ id: seen.off, symbol: pos.symbol })); } catch { /* the placement below says */ }
  }
  delete pos.backstop;
  if (!(await protectOrClose(address, state, config, env, cache, keyData))) return false;
  if (!pos.backstop || pos.backstop.foreign) return true; // the owner's own stop took the slot meanwhile: protectOrClose said so
  await liveAlert(address, env, `🛡 <b>The stop on ${pos.direction} ${coinOf(pos.symbol)} was gone, so the agent put it back</b> at $${pos.backstop.trigger}\nIf you cancelled it yourself: a live agent never holds a position without one. Use KILL to close the position.`);
  return true;
}

// Cancel this position's backstop after exec closed it. A cancel that doesn't go through is kept in
// state.backstop_cleanup and retried before the next live entry (sweepBackstops).
async function cancelBackstop(address, state, pos, keyData) {
  const bs = pos?.backstop;
  if (!bs?.id || bs.foreign) return; // a stop the owner set is theirs: exec never cancels it
  let ok = false;
  if (keyData) {
    try { ok = (await orderlyRequest(keyData, "DELETE", cancelPath({ id: bs.id, symbol: pos.symbol })))?.success === true; }
    catch (e) { console.error(`[exec] ${address.slice(0, 10)} backstop cancel failed:`, e.message); }
  }
  if (!ok) {
    state.backstop_cleanup = [...(state.backstop_cleanup || []), { id: bs.id, symbol: pos.symbol, tries: 0 }];
    console.warn(`[exec] ${address.slice(0, 10)} backstop ${bs.id} not cancelled yet — queued for cleanup`);
  }
}

// The market a trade just closed on: every exit still resting there goes (leftovers.mjs). One that can't be looked at now is looked at
// again while the agent is flat; a cancel that fails joins the queue above. The caller saves the state.
async function clearLeftovers(address, state, env, keyData, pos = null) {
  if (pos) state.leftovers = [...(state.leftovers || []).filter((it) => it.symbol !== pos.symbol), { symbol: pos.symbol, tries: 0, ...(pos.backstop?.id && !pos.backstop.foreign ? { skip: pos.backstop.id } : {}) }];
  if (!keyData || !state.leftovers?.length) return;
  const r = await sweepLeftovers(state.leftovers, {
    orders: (symbol) => orderlyRequest(keyData, "GET", `/v1/algo/orders?symbol=${encodeURIComponent(symbol)}&status=INCOMPLETE`),
    qty: (symbol) => readPositionQty(keyData, symbol),
    cancel: async (id, symbol) => (await orderlyRequest(keyData, "DELETE", cancelPath({ id, symbol })))?.success === true,
  });
  if (r.left.length) state.leftovers = r.left; else delete state.leftovers;
  if (r.stuck.length) state.backstop_cleanup = [...(state.backstop_cleanup || []), ...r.stuck];
  for (const [symbol, n] of Object.entries(r.cancelled)) {
    console.log(`[exec] ${address.slice(0, 10)} ${n} leftover exit order(s) cancelled on ${symbol}`);
    await notifyTelegram(address, env, `🧹 <b>Cancelled ${n} old exit order${n > 1 ? "s" : ""} on ${coinOf(symbol)}</b>\nThe position ${n > 1 ? "they were" : "it was"} for is closed. Left there, ${n > 1 ? "they" : "it"} would have closed your next one.`);
  }
}

// Retry the queued cancels. Returns the symbols that still carry a stale backstop (no entry there).
async function sweepBackstops(address, state, keyData, env) {
  if (!keyData || !(state.backstop_cleanup || []).length) return new Set();
  const r = await sweepStaleBackstops(state.backstop_cleanup, {
    cancel: (it) => orderlyRequest(keyData, "DELETE", cancelPath(it)),
    status: (it) => orderlyRequest(keyData, "GET", `/v1/algo/order/${it.id}`),
  });
  state.backstop_cleanup = r.left;
  for (const it of r.dropped) {
    const tk = it.symbol.replace("PERP_", "").replace("_USDC", "");
    await notifyTelegram(address, env, `⚠️ <b>Old backstop stop on ${tk} may still be resting</b>\nCouldn't cancel order ${it.id} after ${it.tries} tries. Check open orders on ${tk} and cancel it by hand.`);
  }
  if (r.done.length || r.dropped.length) await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  return new Set(r.left.map((it) => it.symbol));
}

async function enterPosition(address, state, config, signal, env, cache) {
  // PAPER mode simulates the full trade lifecycle without ever touching a real
  // trading key or placing a live order. Everything else (sizing, mark price,
  // TP/SL/timeout management, daily limits) runs identically so results are
  // realistic — they're just recorded to a separate paper ledger in state.
  const paper = config.mode === "PAPER";
  // A dry run takes every live branch below that only reads the market, and none that needs the account. It stops at the first
  // thing that would be sent.
  const dry = isSealed(env), live = !paper && !dry;
  const passed = (by, why, n) => skipNote(address, state, env, { by, symbol: signal.symbol, direction: signal.direction, why, n });
  // A house paper run (app/lib/housePaper.mjs) trades on paper only, whatever its config says. Refused before anything.
  if (isHousePaper(address) && !paper) { console.error(`[exec] ${address.slice(0, 10)} house paper run refused a non-PAPER entry`); return; }
  // A directive is the user's exact directional trade — it overrides sizing/levels
  // for THIS entry (the user supplies the edge). null for normal signal entries.
  const directive = signal.directive || null;
  // The graded exit (the scoreboard's R contract) is never live and the WHOLE contract. Refused here,
  // before any price read, key read, order or state write (app/lib/gradedExit.mjs; borst 2026-10-15:
  // the uncapped stop never reaches live money without its own review).
  // The one-wallet live lift (app/lib/liveLift.mjs, build #3 of the live plan): only a listed wallet trading the plan's
  // exact config. The var is EMPTY in wrangler.toml (disarmed), so this is false for every wallet today.
  const lifts = parseLiveLift(env[LIVE_LIFT_VAR]);
  const liveLift = !paper && liveLifted(config, address, lifts);
  const liftNote = !paper ? liveLiftNote(config, address, lifts) : null;
  if (liftNote) console.error(`[exec] ${address.slice(0, 10)} live lift listed but not lifted: ${liftNote}`);
  // A lifted wallet opens only the brain's read on the plan's coins: no webhook, directive or autocopy entry
  // (a directive carries its own size), whatever the config says. Refused before anything is read or placed.
  if (liveLift) {
    const why = liftedSignalRefusal(signal, config);
    if (why) { console.error(`[exec] ${address.slice(0, 10)} live-plan entry refused: ${why}`); await passed("live_plan", why); return; }
  }
  const gradedRefusal = gradedExitRefusal(config, !live, { liveLift }); // a dry run is simulated too: it trades any exit Paper does
  if (gradedRefusal) {
    console.error(`[exec] ${address.slice(0, 10)} graded exit refused: ${gradedRefusal}`);
    await passed(live ? "paper_exit" : "exit_setup");
    return;
  }
  // A fork's own exits (app/lib/forkExit.mjs): never live, read from the coin's ATR below like the graded exit.
  // A direct order brings its own levels and never uses them.
  const forkRefusal = directive ? null : forkExitRefusal(config, !live);
  if (forkRefusal) { console.error(`[exec] ${address.slice(0, 10)} fork exits refused: ${forkRefusal}`); await passed(live ? "paper_exit" : "exit_setup"); return; }
  // Fixed-risk sizing (app/lib/riskSizing.mjs): never live, graded exit only, never with DCA or vol-targeted
  // capital. Refused here, before anything is read or placed. A directive keeps its own size.
  const riskSized = !directive && usesRiskSizing(config);
  const riskRefusal = riskSized ? riskSizingRefusal(config, !live, { liveLift }) : null;
  if (riskRefusal) {
    console.error(`[exec] ${address.slice(0, 10)} fixed-risk sizing refused: ${riskRefusal}`);
    await passed("size_setup");
    return;
  }
  let effLeverage = (directive && directive.leverage > 0) ? directive.leverage : config.leverage;
  let effCapital = (directive && directive.capitalPerTrade > 0) ? directive.capitalPerTrade : config.capitalPerTrade;

  const symbol = signal.symbol;
  const side = signal.direction === "SHORT" ? "SELL" : "BUY";

  // Fetch current mark price (shared per-symbol cache) + tick size
  let markPrice;
  try { markPrice = await getMarkPrice(symbol, env, cache); }
  catch (e) { if (paper) { await passed("price_unread"); throw e; } await noPrice(address, state, env, cache, symbol, e, directive, signal.direction); return; }

  // B — volatility-targeted sizing (opt-in). Scale capital inversely to recent
  // realized vol so risk-per-trade is steady across symbols/regimes. Gated on
  // config.volTargetPct>0 and NOT for directives (user set their own size). Fully
  // fail-safe: any fetch/vol error leaves effCapital unchanged (existing agents
  // with volTargetPct unset are byte-for-byte identical).
  if (config.volTargetPct > 0 && !directive) {
    try {
      const nowSec = Math.floor(Date.now() / 1000);
      const hist = await orderlyPublicGet(`${ORDERLY_API}/tv/history?symbol=${symbol}&resolution=15&from=${nowSec - 24 * 3600}&to=${nowSec}`);
      const closes = (hist && hist.s === "ok" && Array.isArray(hist.c)) ? hist.c.map(Number) : null;
      const rv = realizedVolPct(closes);
      if (rv) {
        const scaled = volScaledCapital(effCapital, rv, config.volTargetPct);
        if (scaled > 0) {
          console.log(`[exec] ${address.slice(0, 10)} vol-sizing: rv=${rv.toFixed(2)}% target=${config.volTargetPct}% cap ${effCapital}→${scaled}`);
          effCapital = scaled;
        }
      }
    } catch (e) { /* fail-safe: keep effCapital as-is */ }
  }

  // Fetch symbol info for step size + min order constraints
  const infoData = await orderlyPublicGet(`${ORDERLY_API}/v1/public/info/${symbol}`);
  const info = infoData.data || {};
  const baseTick = info.base_tick || 0.001;
  const baseMin = info.base_min || baseTick;
  const minNotional = info.min_notional || 0;
  const quoteTick = Number(info.quote_tick) > 0 ? Number(info.quote_tick) : null;
  // LIVE: never more leverage than this market allows (entryQuality.mjs). Lowered = the same margin, a smaller trade.
  let levLine = null;
  if (!paper) {
    const top = maxLeverage(info), open = info.status === undefined || info.status === "ACTIVE";
    if (!top || !open) { await holdEntry(address, state, env, symbol, top ? { by: "market_closed", why: `${coinOf(symbol)} isn’t open for trading on Orderly` } : { by: "rules_unread", why: `${coinOf(symbol)}’s trading rules couldn’t be read` }, directive, { direction: signal.direction }); return; }
    if (effLeverage > top) { levLine = `Leverage lowered from ${effLeverage}× to ${top}×, the most ${coinOf(symbol)} allows.`; effLeverage = top; }
  }

  // DCA mode reserves the rest of capitalPerTrade for safety orders, so the BASE
  // order is only a fraction of it (the ladder sums back to capitalPerTrade). DCA is
  // disabled for directives — a directive is one managed trade, not an averaging ladder.
  const dca = (config.dcaEnabled && !directive) ? config.dca : null;
  const baseMargin = dca ? dcaUnitMargin(effCapital, dca) : effCapital;

  // Resolve a directive's %-levels off the CURRENT mark BEFORE placing any order. If
  // they're inverted at fill time (e.g. price already blew past the stop), refuse the
  // entry and retire the directive — never enter a self-contradicting trade.
  let directiveLv = null;
  if (directive) {
    directiveLv = directiveLevels(directive, markPrice);
    // Inside the agent's own margin and leverage, its stop in the live range, measured at today's price (agentEntryRules.mjs).
    const why = directiveLv.error ? "the price had already passed its stop or its target"
      : directOrderRefusal({ directive, config, slPercent: directiveLv.slPercent, atFill: true });
    if (why) { await endDirectOrder(address, state, env, directive, why); return; }
  }

  // Graded-exit levels are read BEFORE anything is placed (and before sizing: fixed-risk needs the stop): no H4 ATR → sit this one out, never a
  // fallback to the flat config % (that would trade an exit the scoreboard didn't grade).
  let gradedLv = null;
  // The trend exit (slowTrend.mjs): a side its stop closed is left alone until the daily vote has changed, and its stop is measured on
  // the candles closed by the signal's own time, as the scoreboard measures it.
  const trendAt = !directive && usesTrendExit(config) ? Number(signal.sourceT) || dayStart(Date.now()) : null;
  if (trendAt !== null && state.trend_stop?.symbol === symbol && state.trend_stop.side === signal.direction
    && !(await trendChangedSince(symbol, state.trend_stop, dayOf(trendAt), env))) {
    state.last_signal_key = brainSignalKey(signal) ?? state.last_signal_key; // this signal is spent: not asked again every minute
    await passed("trend_wait");
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    return;
  }
  if (!directive && (usesGradedExit(config) || usesForkExit(config))) {
    gradedLv = await fetchGradedExitLevels(symbol, gradedContractOf(config) || forkContractOf(config), trendAt);
    if (!gradedLv) {
      console.error(`[exec] ${address.slice(0, 10)} graded exit: no H4 ATR for ${symbol}, sitting out`);
      await passed("no_range");
      return;
    }
  }

  // Fixed-risk sizing: the margin that makes this trade's own graded stop lose riskPerTradeUsd, capped at
  // capitalPerTrade (the margin ceiling).
  let sizeMargin = baseMargin;
  if (riskSized) {
    const rs = riskSizedMargin({ riskPerTradeUsd: config.riskPerTradeUsd, slPercent: gradedLv?.slPercent, leverage: effLeverage, maxMargin: config.capitalPerTrade });
    if (!rs) { console.error(`[exec] ${address.slice(0, 10)} fixed-risk sizing: no stop for ${symbol}, sitting out`); await passed("no_stop"); return; }
    sizeMargin = rs.margin;
    console.log(`[exec] ${address.slice(0, 10)} fixed-risk: $${config.riskPerTradeUsd} at sl=${gradedLv.slPercent}% → margin $${rs.margin}${rs.capped ? " (capped at capitalPerTrade)" : ""}`);
  }

  // Calculate qty, snapped to base_tick (tested in logic.mjs — guards the
  // -1104 step-size float artifact + base_min / min_notional constraints).
  const snap = snapQty({
    capitalPerTrade: sizeMargin, leverage: effLeverage,
    markPrice, baseTick, baseMin, minNotional,
  });
  if (!snap.ok) {
    console.error(`[exec] ${address.slice(0, 10)} ${snap.reason} for ${symbol}`);
    await passed("size", null, minNotional ? { min: minNotional } : null);
    return;
  }
  let qty = snap.qty; // a live one may be made smaller below, to fit the day's loss limit
  const entryNotional = qty * markPrice;

  // Load the (decrypted) trading key up front for LIVE — needed for both the
  // portfolio delta-cap read and the order itself. PAPER never touches a key.
  let keyData = null;
  if (live) {
    const keyRaw = await env.NEXUS_AGENT.get(`agent:key:${address}`);
    if (!keyRaw) { console.error(`[exec] no key for ${address.slice(0, 10)}`); await passed("no_key"); return; }
    try { keyData = await resolveKeyRecord(JSON.parse(keyRaw), keyIo(address, env)); }
    catch (e) { await passed("no_key"); throw e; }
    // Auth v2: a 30-day key must outlive the position's max hold, or the agent could be left unable
    // to close it (agentKey.mjs). v1 keys pass.
    const keyWhy = keyHoldRefusal({ keyData, now: Date.now(), maxHoldHours: config.maxHoldHours });
    if (keyWhy) { console.error(`[exec] ${address.slice(0, 10)} entry skipped: ${keyWhy}`); await passed("key_expiring"); return; }
    // A backstop left over from an earlier close must be gone before a new position on that market
    // (a positional stop would attach to it).
    const stale = await sweepBackstops(address, state, keyData, env);
    if (stale.has(symbol)) { console.error(`[exec] ${address.slice(0, 10)} entry skipped: an old backstop on ${symbol} isn't cancelled yet`); await passed("old_stop"); return; }
  }

  // ── Portfolio delta cap (PRO) ── Reject an entry that would push the account's
  // NET directional exposure past config.maxPortfolioDeltaUsd. LIVE sums the REAL
  // account's open positions (manual / Bankr / concurrent trades included); PAPER
  // has no exchange account, so it checks this agent's own book only (a dry run too). Fail-OPEN
  // only when the live read truly fails (null) — never silently over-leverage a
  // real account on a transient read error.
  if (Number(config.maxPortfolioDeltaUsd) > 0) {
    const positions = !live
      ? (state.current_position
          ? [{ signedQty: (state.current_position.direction === "SHORT" ? -1 : 1) * (state.current_position.total_qty ?? state.current_position.qty ?? 0), mark: state.current_position.current_price }]
          : [])
      : await fetchAccountPositions(keyData);
    if (positions) {
      const dc = portfolioDeltaCheck(positions, entryNotional, signal.direction, config.maxPortfolioDeltaUsd);
      if (dc.blocked) {
        console.log(`[exec] ${address.slice(0, 10)} delta cap: projected $${dc.projectedDelta.toFixed(0)} > cap $${dc.cap} (existing $${dc.existingDelta.toFixed(0)}) — ${signal.direction} ${symbol} entry blocked`);
        await passed("exposure", null, { cap: dc.cap });
        return;
      }
    }
  }

  // Effective TP/SL — fixed config %, or volatility-scaled to recent ATR (opt-in
  // config.volScaledStops). Resolved per-entry + stored on the position so the
  // monitor exits on THESE levels, not the flat config %. Computed for paper too,
  // so PAPER validates the exact behavior before anyone goes live with it.
  // Worked out BEFORE the order (2026-12-24), so the stop can go on the moment it fills.
  let effTp = config.tpPercent, effSl = config.slPercent;
  let takeProfits, forkPlan = null;
  if (directive) {
    // Directive: honor the user's explicit levels (converted off the fill above).
    // Skip volatility-scaling — the user gave concrete prices, not a % to scale.
    effTp = directiveLv.tpPercent; effSl = directiveLv.slPercent;
    takeProfits = normTakeProfits({ takeProfits: directiveLv.takeProfits, tpPercent: effTp }, config);
  } else if (gradedLv) {
    effTp = gradedLv.tpPercent; effSl = gradedLv.slPercent;
    console.log(`[exec] ${address.slice(0, 10)} graded exit → tp=${effTp} sl=${effSl} hold=${config.maxHoldHours}h`);
    forkPlan = forkPlanAt(config, gradedLv); // null for every agent but a fork with its own exits
    takeProfits = normTakeProfits({ takeProfits: forkPlan?.takeProfits, tpPercent: effTp, no_target: trendAt !== null }, {});
  } else {
    if (config.volScaledStops) {
      const atrPct = await fetchAtrPct(symbol, env);
      const lv = volScaledLevels(atrPct, config);
      effTp = lv.tpPercent; effSl = lv.slPercent;
      console.log(`[exec] ${address.slice(0, 10)} volScaledStops atr%=${atrPct == null ? "n/a" : atrPct.toFixed(2)} → tp=${effTp} sl=${effSl}`);
    }
    // Resolve the take-profit ladder for this entry. Explicit config.takeProfits
    // (multi-level scale-out) wins; otherwise a single 100%-size level from the
    // effective tpPercent — so legacy/simple configs behave exactly as before.
    takeProfits = normTakeProfits({ takeProfits: config.takeProfits, tpPercent: effTp }, config);
  }

  // LIVE: what this trade loses at its stop has to fit in what is left of the day's loss limit (dailyBudget.mjs, 2026-12-26):
  // made smaller, or not placed. A DCA ladder counts whole, and its later orders are cut by the same share (`capital`).
  let cut = null;
  if (!paper) {
    const left = budgetLeft(state, config), adds = ladderAdds(config.capitalPerTrade, dca, effLeverage);
    const fit = fitBudget({ left, qty, price: markPrice, slPercent: effSl, adds, rules: { baseTick, baseMin, minNotional } });
    if (!fit.ok) {
      const why = budgetRefusal({ left, config, coin: coinOf(symbol) });
      if (directive) await endDirectOrder(address, state, env, directive, why);
      else await noteSkip(address, state, env, "daily_budget", why, { symbol, direction: signal.direction, n: { left: Math.max(0, left), cap: config.maxDailyLossUsdc } });
      return;
    }
    if (fit.scale < 1) {
      cut = { line: budgetCutLine({ from: qty * markPrice + adds, to: fit.qty * markPrice + adds * fit.scale, left }), ...(dca ? { capital: config.capitalPerTrade * fit.scale } : {}) };
      console.log(`[exec] ${address.slice(0, 10)} ${symbol} ${qty} → ${fit.qty}: ${cut.line}`);
      qty = fit.qty;
    }
  }

  // The position as planned. Its size, price, risk and open time are set from what actually filled (filledPosition).
  const plan = {
    symbol,
    direction: signal.direction,
    current_price: markPrice,
    pnl_percent: 0,
    paper: !live, // a dry run's trade is on paper for every reader: it isn't on Orderly
    ...(dry ? { dry: true } : {}),
    leverage: effLeverage,
    tpPercent: effTp,
    slPercent: effSl,
    // Fixed-risk sizing: the dollars this position actually risks to its stop (after snapping and any cap),
    // so P&L ÷ risk_usd = the trade's R.
    ...(riskSized ? { sizing: "RISK", risk_target_usd: Number(config.riskPerTradeUsd) } : {}),
    // Strategy label stamped at ENTRY (config can change before close) so the trade
    // record + History tab can show which strategy produced each trade.
    strategy: directive
      ? `DIRECTIVE · ${signal.direction}`
      : `${(config.maxHoldHours ?? 0) <= 8 ? "DAY" : (config.maxHoldHours ?? 0) <= 120 ? "SWING" : "POSITION"} · ${config.signalMode || "CONFLUENCE"}${config.dcaEnabled ? " · DCA" : ""}`,
    // Copy-loop provenance: which leader this trade mirrors, if any. An autocopy
    // COPY signal carries signal.leader; a smart-money ⚡ copy arrives as a directive
    // whose `source` is the leader's 0x address (THESIS / non-address sources → none).
    // Stamped so the closed trade can prove "copies of leader X actually returned Y".
    ...(() => {
      const lead = signal.leader
        || (directive && /^0x[a-fA-F0-9]{40}$/.test(String(directive.source || "")) ? String(directive.source) : null);
      return lead ? { source_leader: lead.toLowerCase() } : {};
    })(),
    // A fork's own trade: whose fork, which version of it, and its exits in % of this entry (app/lib/forkExit.mjs).
    ...(directive ? {} : forkStamp(config, brainSignalKey(signal))),
    ...(forkPlan ? { exit_plan: forkPlan.exit_plan } : {}),
    // The trend exit: no target, out when the daily vote changes, its 7 days counted from the signal's own time.
    ...(trendAt !== null ? { turn: true, no_target: true, hold_from: trendAt, vote_day: dayOf(trendAt) } : {}),
    // A frozen contract that closes in two parts (the runner exit): on paper its closes are booked as ONE trade (tradeLegs.mjs).
    ...(forkPlan && usesGradedExit(config) && !live ? { one_row: true } : {}),
    // Back-link to the source directive so the one-shot close can retire it.
    ...(directive ? { directive_id: directive.id } : {}),
    // Multi-TP + trailing exit state (evaluateExit). remaining_qty shrinks as
    // levels scale out; tp_hits records filled levels; peak_pnl_pct ratchets the
    // trailing stop. Legacy positions without these fall back to single-TP/SL.
    takeProfits,
    tp_hits: [],
    peak_pnl_pct: 0,
    // Exchange step/min constraints, stored so partial scale-outs can snap the
    // reduce-only slice to base_tick (avoids -1104) without re-fetching info.
    base_tick: baseTick,
    base_min: baseMin,
    min_notional: minNotional,
    quote_tick: quoteTick,
    // DCA state (averaging mode). The monitor manages these on a separate path:
    // base_entry_price anchors the safety-order triggers; avg_entry/total_qty are
    // the running blended position; TP is taken off avg_entry, not the base.
    ...(dca ? { dca: { ...dca, takeProfitPct: config.tpPercent }, filled_safety_orders: 0 } : {}),
    ...(cut ? { cut } : {}),
    ...(levLine ? { lev_line: levLine } : {}),
    ...(paper ? {} : { price_at: Date.now() }),
  };
  const note = {
    at: Date.now(), mark: markPrice, plan, signal: { symbol, direction: signal.direction, confidence: signal.confidence },
    signalKey: brainSignalKey(signal), copyKey: signal.key ?? null,
  };
  if (paper) {
    await openFilled(address, state, config, env, cache, null, note, { qty, price: markPrice, source: "paper", orderId: null }, directive);
    return;
  }

  // ── The live order ── never sent unless its stop can exist, Orderly says this market is empty, and this exact signal
  // hasn't been sent before (liveOrder.mjs).
  if (!backstopWanted({ ...plan, paper: false, entry_price: markPrice }) || !backstopTrigger({ direction: plan.direction, entryPrice: markPrice, slPercent: stopPctOf(plan), quoteTick })) {
    console.error(`[exec] ${address.slice(0, 10)} entry refused: no usable stop for ${signal.direction} ${symbol}`);
    await passed("no_stop");
    return;
  }
  const cid = await entryOrderId(address, config, signal);
  if (!cid) { console.error(`[exec] ${address.slice(0, 10)} entry refused: the signal carries no time or id`); await passed("no_id"); return; }
  const answer = async (path) => { try { return await orderlyRequest(keyData, "GET", path); } catch { return null; } };
  const at = `symbol=${encodeURIComponent(symbol)}&status=INCOMPLETE`;
  let blocked = null;
  if (live) {
    const [positionQty, orders, algos] = [await readPositionQty(keyData, symbol), await answer(`/v1/orders?${at}`), await answer(`/v1/algo/orders?${at}`)];
    blocked = entryBlock({ positionQty, orders, algos });
  }
  if (blocked) {
    console.error(`[exec] ${address.slice(0, 10)} entry held on ${symbol}: ${blocked}`);
    const rec = holdUpdate(state.last_skip, { allowed: false, blockedBy: "exchange_check", reason: `${coinOf(symbol)}: ${blocked}`, until: null }, Date.now());
    if (rec) { state.last_skip = rec; keepSkip(address, state, { by: "exchange_check", symbol, direction: signal.direction, why: blocked }); await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state)); }
    return;
  }

  // Is the market itself fit for this, right now? (entryQuality.mjs: a real price, traded enough, cheap to get in and out of, and a
  // stop that comes before liquidation.) The last thing read before the order.
  const usd = qty * markPrice, whole = usd + ladderAdds(cut?.capital ?? config.capitalPerTrade, dca, effLeverage), coin = coinOf(symbol);
  const market = await marketCheck(keyData, cache, { symbol, mark: markPrice, notional: usd, dayUsd: whole });
  const unfit = market.unfit ?? liquidationRefusal({
    coin, direction: plan.direction, mark: markPrice,
    stop: backstopTrigger({ direction: plan.direction, entryPrice: markPrice, slPercent: stopPctOf(plan), quoteTick }),
    liq: liquidationPrice({ direction: plan.direction, mark: markPrice, notional: whole, info, account: live ? accountOf(await answer("/v1/positions")) : dryAccount(whole / effLeverage) }),
  });
  if (unfit) { await holdEntry(address, state, env, symbol, unfit, directive, { direction: signal.direction }); return; }

  // A dry run ends here: everything above read the market, everything below sends Orderly something.
  if (dry) {
    const bps = crossCost(market.book, side === "BUY", usd);
    await openFilled(address, state, config, env, cache, null, note, { qty, price: fillAt(markPrice, side === "BUY", bps), source: "dry", orderId: null, bps }, directive);
    return;
  }

  if (await keyData.line?.killed()) return; // KILL was pressed while the market was being looked at
  // Orderly has to take the leverage first: its refusal used to be ignored, and the order went out on whatever was set before.
  let lev = null;
  try { lev = await orderlyRequest(keyData, "POST", "/v1/client/leverage", { symbol, leverage: effLeverage }); } catch { /* no answer = not set */ }
  if (lev?.success !== true) { await holdEntry(address, state, env, symbol, { by: "leverage", why: `Orderly didn’t take ${effLeverage}× leverage on ${coin}${lev?.message ? ` (${String(lev.message).slice(0, 80)})` : ""}`, n: { lev: effLeverage } }, directive, { direction: signal.direction }); return; }
  const noteKey = `agent:entry:${address}`;
  const sent = await sendOrder({
    cid,
    body: { symbol, order_type: "MARKET", side, order_quantity: qty, slippage: ENTRY_SLIPPAGE, broker_id: "nexus_trading" },
    io: orderIo(keyData, symbol, {
      claim: claimOrder(env, cid),
      // Written before the order, so a tick that dies between the two leaves something to find it by (recoverEntry).
      journal: () => env.NEXUS_AGENT.put(noteKey, JSON.stringify({ ...note, cid }), { expirationTtl: ENTRY_NOTE_TTL_S }),
    }),
  });
  if (sent.state === "filled" || sent.state === "open") {
    if (sent.qty < qty) console.warn(`[exec] ${address.slice(0, 10)} ${symbol} filled ${sent.qty} of ${qty}`);
    await openFilled(address, state, config, env, cache, keyData, { ...note, cid }, sent, directive);
    return;
  }
  console.error(`[exec] ${address.slice(0, 10)} entry ${sent.state} for ${signal.direction} ${symbol}${sent.why ? `: ${sent.why}` : ""}`);
  if (sent.state === "refused") { // nothing was placed: the next tick may try again
    await env.NEXUS_AGENT.delete(noteKey);
    await passed("order_refused", sent.why);
  }
  if (sent.state === "none") { // finished with nothing executed: this signal has had its one order
    if (note.signalKey) state.last_signal_key = note.signalKey;
    state.last_trade_time = Date.now();
    if (directive) await endDirectOrder(address, state, env, directive, "not filled");
    else {
      keepSkip(address, state, { by: "not_filled", symbol, direction: signal.direction });
      await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state)); // also keeps last_copy_key
    }
    await env.NEXUS_AGENT.delete(noteKey);
  }
  // "unknown" keeps the note: the next tick looks the order up before anything else.
}

// The market checks of entryQuality.mjs on live reads: the public row this tick already has, and the order book through the agent's
// own key. No key = a dry run: the same book from Orderly's public socket (dryRun.mjs). → { unfit: refusal|null, book }
async function marketCheck(keyData, cache, { symbol, mark, notional, dayUsd }) {
  let row = null, book = null;
  try { row = await getMarketRow(symbol, cache); } catch { /* unread = refused */ }
  if (!keyData) book = await publicBook(symbol, cache, notional);
  else try { book = bookOf(await orderlyRequest(keyData, "GET", `/v1/orderbook/${symbol}?max_level=100`), notional); } catch { /* unread = refused */ }
  return { unfit: unfitMarket({ coin: coinOf(symbol), mark, notional, dayUsd, row, book }), book };
}

// An entry that filled (or a paper one): protect it first, then save and tell. Also the end of a recovered entry.
async function openFilled(address, state, config, env, cache, keyData, note, fill, directive = null) {
  const paper = !!note.plan.paper, dry = !!note.plan.dry;
  const entryFill = paper ? { price: fill.price, source: fill.source } : fillOf(fill, note.mark);
  const { qty } = fill;
  state.current_position = filledPosition(note.plan, { qty, ...entryFill, orderId: fill.orderId ?? null, at: note.at });
  const pos = state.current_position;
  const { symbol, direction } = pos, markPrice = note.mark;
  if (fill.state === "open") { pos.entry_open = note.cid; pos.entry_open_at = Date.now(); } // the rest wouldn't cancel: the monitor keeps at it
  // Its position shows and its own order doesn't yet: the size is what is open now. The order corrects it when it shows (settleOpenEntry).
  if (fill.state === "absent") { pos.entry_open = note.cid; pos.entry_unseen = note.at; }
  if (!paper) state.last_entry_cid = note.cid; // on record: a note that outlives the trade is never booked again (recoverEntry)
  state.last_trade_time = Date.now();
  state.trades_today = (state.trades_today || 0) + 1;
  if (note.signalKey) state.last_signal_key = note.signalKey; // this read is now traded
  if (note.copyKey) state.last_copy_key = note.copyKey;
  let paused = null;
  if (!paper) {
    state.live_slip = pushSlip(state.live_slip, slipRecord({ t: Date.now(), symbol, direction, kind: "entry", mark: markPrice, fill: entryFill, orderId: fill.orderId }));
    paused = slipCheck(address, state, config);
    // Nothing comes between the fill and its stop. No stop = the position is closed here, and this entry is over.
    if (!(await protectOrClose(address, state, config, env, cache, keyData))) {
      await env.NEXUS_AGENT.delete(`agent:entry:${address}`);
      if (paused) await liveAlert(address, env, paused());
      return;
    }
    await reportFirstLiveOrder(env, address, state);
  }

  // Mark the directive LIVE (a position is now open for it) so the UI/API reflect it
  // and a second directive can't arm on top. Retired to DONE by closePosition.
  if (directive) {
    directive.status = "LIVE";
    directive.filledPrice = markPrice;
    directive.filledAt = Date.now();
    await env.NEXUS_AGENT.put(`agent:directive:${address}`, JSON.stringify(directive));
  }
  const { tpPercent: effTp, slPercent: effSl, leverage: effLeverage } = pos;
  const signal = note.signal;

  // Publish to the public feed (real trades only by default). Store the feed id
  // on the position so the close path can resolve it. Best-effort — a feed write
  // failure must never block the actual trade lifecycle.
  if (PUBLISH_AGENT_FEED && (!paper || PUBLISH_PAPER_TO_FEED)) {
    try {
      // Feed card should reflect the levels/leverage actually used (directive overrides).
      const feedConfig = directive ? { ...config, leverage: effLeverage, tpPercent: effTp, slPercent: effSl } : pos.lev_line ? { ...config, leverage: effLeverage } : config;
      state.current_position.feed_id = await publishAgentEntry(address, env, { config: feedConfig, signal, markPrice, qty });
    } catch (e) {
      console.error(`[exec] ${address.slice(0, 10)} agent feed publish failed:`, e.message);
    }
  }

  if (dry) {
    const usd = qty * markPrice;
    logDryRun(state, { kind: "open", symbol, direction, n: {
      usd: Math.round(usd * 100) / 100, lev: effLeverage, entry: pos.entry_price, ...levelsAt(pos), ...costOf(fill.bps, usd), ...(pos.cut ? { cut: true } : {}),
    } });
  }
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  if (!paper) await env.NEXUS_AGENT.delete(`agent:entry:${address}`);

  console.log(`[exec] ${address.slice(0, 10)} ${dry ? "DRY RUN " : paper ? "PAPER " : ""}ENTER ${signal.direction} ${symbol} @ ${markPrice} qty=${qty}`);

  const tkEnter = symbol.replace("PERP_", "").replace("_USDC", "");
  await notifyTelegram(address, env,
    `${dry ? "Would open: " : paper ? "📝 <b>[PAPER]</b> " : "🟢 "}<b>OPEN ${signal.direction} ${tkEnter}</b> @ $${markPrice}\n` +
    `${effTp == null ? "No target" : `TP ${effTp}%`} · SL ${effSl}% · ${effLeverage}x${directive ? " · directive" : ` · ${config.signalMode || "CONFLUENCE"}`}${pos.cut ? `\n${pos.cut.line}` : ""}${pos.lev_line ? `\n${pos.lev_line}` : ""}`);

  if (paused) await liveAlert(address, env, paused());

  await fireCallback(address, config, env, "ENTRY", {
    symbol, direction: signal.direction, qty, price: markPrice, leverage: effLeverage, paper,
  });
}

// An entry order an earlier tick sent and never finished (the worker died, KV or Orderly didn't answer): find out what it
// became, by its id, and pick the position up with the plan it was opened on. Never sends anything.
// "clear" = nothing left to settle · "spent" = it filled and is over already · "opened" = picked up (and protected) · "wait" = not known yet, so nothing opens.
async function recoverEntry(address, state, config, env, cache, { protect = true } = {}) {
  const key = `agent:entry:${address}`;
  const raw = await env.NEXUS_AGENT.get(key);
  if (!raw) return "clear";
  let note = null;
  try { note = JSON.parse(raw); } catch { /* unreadable: nothing to look up */ }
  if (!note?.cid || !note.plan?.symbol) { await env.NEXUS_AGENT.delete(key); return "clear"; }
  const keyRaw = await env.NEXUS_AGENT.get(`agent:key:${address}`);
  if (!keyRaw) return "clear"; // no key: nothing here can be read or closed
  const { symbol, direction } = note.plan;
  // Not known yet: on the record and the Agent tab from the first minute, said after five (agentTrouble.mjs).
  const wait = async () => {
    const s = state.stuck?.cid === note.cid ? state.stuck : { cid: note.cid, symbol, direction, at: note.at }, now = Date.now(), say = protect && stuckDue(s.at, s.said, now);
    if (say) s.said = now;
    if (say || state.stuck !== s) { state.stuck = s; await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state)); }
    if (say) await liveAlert(address, env, stuckEntryText(s, now));
    return "wait";
  };
  let keyData, res;
  try {
    keyData = await resolveKeyRecord(JSON.parse(keyRaw), keyIo(address, env));
    res = await orderlyRequest(keyData, "GET", `/v1/position/${symbol}`);
  } catch (e) { console.error(`[exec] ${address.slice(0, 10)} entry ${note.cid} not settled yet:`, e.message); return wait(); }
  const liveQty = exchangePositionQty(res);
  const r = await sendOrder({ cid: note.cid, lookOnly: true, io: orderIo(keyData, symbol) });
  if (liveQty === null || r.state === "unread" || r.state === "unknown") { if (liveQty === null) await accountTrouble(address, state, env, cache, keyData, { full: Number(res?.code) === -1003 }); return wait(); }
  const signed = parseFloat(res.data?.position_qty) || 0, stuck = state.stuck;
  delete state.stuck;
  if (liveQty > 1e-9 && (signed > 0) === (direction === "LONG")) {
    const known = r.state === "filled" || r.state === "open";
    // The whole fill, even if part of it has been closed by hand since: an exit is sized to what is open, and that part is counted with it.
    const fill = { state: r.state, orderId: r.orderId, qty: known ? r.qty : liveQty, price: (known && r.price) || parseFloat(res.data.average_open_price) || null };
    console.warn(`[exec] ${address.slice(0, 10)} picked up an unfinished entry: ${direction} ${symbol} qty=${fill.qty}`);
    if (!protect) { // KILL closes it next
      state.current_position = filledPosition(note.plan, { qty: fill.qty, ...fillOf(fill, note.mark), orderId: fill.orderId ?? null, at: note.at });
      return "opened";
    }
    let directive = null;
    if (note.plan.directive_id) {
      try { directive = JSON.parse((await env.NEXUS_AGENT.get(`agent:directive:${address}`)) || "null"); } catch { directive = null; }
      if (directive?.id !== note.plan.directive_id) directive = null;
    }
    await openFilled(address, state, config, env, cache, keyData, note, fill, directive);
    return "opened";
  }
  // The order or its position may still be on its way.
  if (Date.now() - note.at < PROPAGATE_MS || (r.state === "absent" && !letGo(note.at, r.sure, Date.now()))) { state.stuck = stuck; return wait(); }
  const spent = r.qty > 0;
  if (spent && state.last_entry_cid !== note.cid) { // it filled and is already closed (its stop, or by hand): this signal is spent, and the trade counts
    if (note.signalKey) state.last_signal_key = note.signalKey;
    state.last_entry_cid = note.cid;
    state.trades_today = (state.trades_today || 0) + 1;
    state.current_position = filledPosition(note.plan, { qty: r.qty, ...fillOf(r, note.mark), orderId: r.orderId ?? null, at: note.at });
    await clearGone(address, state, config, env, cache, keyData, { wait: protect });
  }
  await env.NEXUS_AGENT.delete(key);
  if (stuck) await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  if (stuck?.said && !spent) await liveAlert(address, env, stuckGoneText(stuck));
  return spent ? "spent" : "clear"; // spent: this tick may still hold the same direct order in memory, so it opens nothing
}

// The rest of a part-filled entry that wouldn't cancel at the time: cancel it now, and count anything it filled since.
async function settleOpenEntry(address, pos, keyData) {
  const r = await sendOrder({ cid: pos.entry_open, lookOnly: true, io: orderIo(keyData, pos.symbol) });
  if (r.state === "absent" && pos.entry_unseen && letGo(pos.entry_unseen, false, Date.now())) { delete pos.entry_open; delete pos.entry_unseen; }
  if (r.state !== "filled" && r.state !== "open") return;
  pos.order_id ??= r.orderId ?? null;
  if (pos.entry_unseen) { delete pos.entry_unseen; pos.entry_open_at = Date.now(); }
  const more = r.qty - pos.qty;
  if (more > 0 && !pos.dca) {
    pos.qty = r.qty;
    pos.remaining_qty = trimQty((pos.remaining_qty ?? 0) + more);
    if (r.price > 0) pos.entry_price = r.price;
    if (pos.sizing === "RISK") pos.risk_usd = riskTaken(pos.qty, pos.entry_price, pos.slPercent);
    console.warn(`[exec] ${address.slice(0, 10)} ${pos.symbol} entry filled ${more} more, now ${pos.qty}`);
  }
  if (r.state === "filled") { delete pos.entry_open; delete pos.entry_open_at; delete pos.entry_open_said; }
}

// The graded exit's stop/target from the coin's H4 ATR-14 — built from the last 80h of 1h candles by
// the SAME function the scoreboard's R grade uses (app/lib/atr.mjs via gradedExit.mjs). null on any
// failure; the caller sits out. `contract` = the config's graded contract (the house one, or the wide paper test).
// `closedBy` (ms) = only the hours closed by then: the trend exit's stop is the scoreboard's own (slowTrend.mjs walkTrend).
async function fetchGradedExitLevels(symbol, contract, closedBy = null) {
  try {
    const now = Math.floor(Date.now() / 1000);
    const from = now - (GRADED_EXIT_LOOKBACK_H + 2) * 3600;
    const d = await orderlyPublicGet(`${ORDERLY_API}/tv/history?symbol=${symbol}&resolution=60&from=${from}&to=${now}`);
    if (!d || d.s !== "ok" || !Array.isArray(d.t)) return null;
    const hourly = d.t.map((t, i) => ({ t: Number(t), h: Number(d.h[i]), l: Number(d.l[i]), c: Number(d.c[i]) }))
      .filter((b) => closedBy === null || (b.t + 3600) * 1000 <= closedBy);
    return gradedExitLevelsFromHourly(hourly, contract || undefined);
  } catch { return null; }
}

// ATR as a % of price from recent 1h candles (public /tv/history). Used to scale
// the agent's stop to each symbol's real volatility (opt-in volScaledStops).
async function fetchAtrPct(symbol, env, periods = 14) {
  try {
    const now = Math.floor(Date.now() / 1000);
    const from = now - (periods + 5) * 3600;
    const d = await orderlyPublicGet(`${ORDERLY_API}/tv/history?symbol=${symbol}&resolution=60&from=${from}&to=${now}`);
    if (!d || d.s !== "ok" || !Array.isArray(d.t) || d.t.length < 3) return null;
    const { h: H, l: L, c: C, t } = d;
    const n = t.length;
    let trSum = 0, cnt = 0;
    for (let i = Math.max(1, n - periods); i < n; i++) {
      const tr = Math.max(H[i] - L[i], Math.abs(H[i] - C[i - 1]), Math.abs(L[i] - C[i - 1]));
      if (Number.isFinite(tr)) { trSum += tr; cnt++; }
    }
    const lastClose = C[n - 1];
    return cnt && lastClose > 0 ? (trSum / cnt / lastClose) * 100 : null;
  } catch { return null; }
}

// `need` of this position went some other way than by the agent: what to look for in Orderly's fills.
const askFills = (state, need) => { const pos = state.current_position; return { pos, need, ours: ownExits(pos, state.live_slip) }; };
// How `need` of the position closed, read from Orderly's own fills and position history (outsideClose.mjs). null = not known yet.
async function readOutsideClose(state, keyData, need, tries = 1) {
  const pos = state.current_position;
  const ask = async (path) => { try { return await orderlyRequest(keyData, "GET", path); } catch { return null; } };
  for (let i = 0; i < tries; i++) {
    if (i) await sleepMs(500 * i);
    const [trades, history] = [await ask(tradesPath(pos.symbol, pos.opened_at)), await ask(historyPath(pos.symbol))];
    const read = outsideClose({ trades, history, ...askFills(state, need) });
    if (read) return read;
  }
  return null;
}

// Put a close exec didn't make on the public live record, from Orderly's own fill: its price, its time, its order id. `part` = one of several rows for this position.
// Returns true when it was on the record already.
async function logOutsideClose(address, state, env, { qty, read, pnlUsdc, pnlPct, reason, part = false }) {
  const pos = state.current_position, seq = slicesOf(pos);
  const row = {
    symbol: pos.symbol, direction: pos.direction, entry_price: pos.avg_entry ?? pos.entry_price, exit_price: read.price, qty,
    leverage: pos.leverage ?? null, pnl: pnlUsdc, pnl_percent: pnlPct, reason, strategy: pos.strategy ?? null,
    opened_at: new Date(pos.opened_at).toISOString(), closed_at: new Date(read.at).toISOString(),
    // One order of the owner's can close it in pieces: its id goes on the first row, or the next would read as saved already.
    entry_order_id: pos.order_id ?? null, close_order_id: read.orderId != null && read.orderId !== pos.outside_order ? read.orderId : null,
    ...(pos.source_leader ? { source_leader: pos.source_leader } : {}),
    ...(seq || part ? { parent_id: `agent_${address.slice(2, 8)}_${pos.opened_at}`, exit_seq: seq + 1 } : {}),
  };
  return logAgentTrade(address, state, env, row);
}

// Nobody would say how `qty` of the position closed: count it in the limits at the worst price known, never as a gain, and say so.
// An estimate never goes on the public record.
async function countUnread(address, state, env, qty, prices) {
  const pos = state.current_position;
  const price = worstPrice(pos, prices) ?? pos.entry_price;
  const loss = Math.min(0, computePnl(pos.direction, pos.avg_entry ?? pos.entry_price, price, qty).pnlUsdc);
  noteIncident(address, state, { kind: "close_unread", symbol: pos.symbol, detail: `${qty} closed on Orderly, fill not read; counted $${loss.toFixed(2)} at ${price}` });
  await liveAlert(address, env, `⚠️ <b>Couldn't read how ${pos.direction} ${coinOf(pos.symbol)} closed</b>\nOrderly shows it closed but not at what price. To be safe the agent counts ${loss < 0 ? `a loss of $${Math.abs(loss).toFixed(2)}` : "no gain"} in the day's limits. This close isn't on the public record: check it in your Orderly history.`);
  return { price, loss };
}

// Orderly says the position is gone and exec didn't close it: closed by hand, by the stop resting there, or liquidated. Read how,
// count it in the daily limit and the losing streak, put it on the record, then clear it (borst 2026-12-26: it used to be cleared
// with nothing counted). Until it can be read the record stays, so nothing new opens; asked again every tick, for ten minutes.
// `wait: false` (KILL) settles it now. `open` = Orderly shows a position in this market again.
// Returns false only when the position turns out to be open after all: no closing fill, and Orderly shows it.
async function clearGone(address, state, config, env, cache, keyData, { wait = true, open = false } = {}) {
  const pos = state.current_position, now = Date.now(), tk = coinOf(pos.symbol);
  const g = pos.gone = pos.gone || { at: now };
  delete pos.close_progress; // nothing of ours left to close
  // Did the stop resting on Orderly close it? Read the order; never guessed.
  if (pos.backstop?.id && !g.fired) {
    let known = !!pos.backstop.firedAt, hit = known;
    if (!known) {
      try {
        const reply = await orderlyRequest(keyData, "GET", `/v1/algo/order/${pos.backstop.id}`);
        known = reply?.success === true; hit = backstopHit(reply);
      } catch { known = false; }
    }
    if (known) g.fired = hit;
    if (!hit && !g.cancelled) { await cancelBackstop(address, state, pos, keyData); g.cancelled = true; } // closed some other way: cancel what's resting
  }
  const qty = pos.remaining_qty ?? pos.qty;
  const read = await readOutsideClose(state, keyData, qty, wait ? 1 : CLOSE_TRIES);
  if (open && !read) { // it never left (one wrong answer): carry on with it, and put a stop back if ours went
    if (g.cancelled) delete pos.backstop;
    delete pos.gone;
    return false;
  }
  if (!read && wait && now - g.at < GONE_WAIT_MS) {
    console.log(`[exec] ${address.slice(0, 10)} ${pos.symbol} is flat on Orderly; its closing fill can't be read yet, nothing opens`);
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    return true;
  }

  const reason = read?.liquidated ? LIQUIDATED : g.fired ? "SL" : OUTSIDE;
  let exitPrice, pnlUsdc, pnlPct = null, told = false;
  if (read) {
    exitPrice = read.price;
    ({ pnlPct, pnlUsdc } = computePnl(pos.direction, pos.avg_entry ?? pos.entry_price, exitPrice, qty));
    told = await logOutsideClose(address, state, env, { qty, read, pnlUsdc, pnlPct, reason }); // its owner heard when it was booked
  } else {
    let mark = null;
    try { mark = await getMarkPrice(pos.symbol, env, cache); } catch { /* the last price seen will do */ }
    ({ price: exitPrice, loss: pnlUsdc } = await countUnread(address, state, env, qty, g.fired ? [pos.backstop.trigger] : [mark, pos.current_price]));
  }
  state.daily_pnl = (state.daily_pnl || 0) + pnlUsdc;
  // An unread close that may have been a gain says nothing about the streak: only a loss counts there.
  if (read || pnlUsdc < 0) Object.assign(state, guardAfterClose(state, config, { pnl: pnlUsdc + (Number(pos.partial_pnl) || 0), riskUsd: pos.risk_usd, at: now }));
  if (g.fired) state.last_backstop_hit = { symbol: pos.symbol, direction: pos.direction, trigger: pos.backstop.trigger, at: now };
  // Resolve the published feed card too, or it stays ACTIVE for good while the agent is flat.
  if (pos.feed_id) {
    try { await publishAgentClose(address, env, pos.feed_id, { reason: "CLOSED", pnlUsdc, exitPrice }); }
    catch (e) { console.error(`[exec] ${address.slice(0, 10)} feed resolve on reconcile failed:`, e.message); }
  }
  await clearLeftovers(address, state, env, keyData, pos);
  state.current_position = null;
  await retireFilledOrder(address, state, env, pos.directive_id, "closed on Orderly"); // its one trade is over: the strategy doesn't take its place
  state.last_trade_time = now; // respect cooldown before any re-entry
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  console.log(`[exec] ${address.slice(0, 10)} ${pos.direction} ${pos.symbol} closed on Orderly (${reason}${read ? "" : ", fill unread"}) pnl=$${pnlUsdc.toFixed(4)}`);
  if (told) return true;
  if (read) {
    const who = reason === LIQUIDATED ? "🔴 <b>Orderly liquidated" : reason === "SL" ? `🛡 <b>${pos.backstop.foreign ? "Your own position stop" : "Backstop stop"} closed` : "ℹ️ <b>Closed on Orderly, not by the agent:";
    await notifyTelegram(address, env, `${who} ${pos.direction} ${tk}</b> at $${parseFloat(exitPrice.toPrecision(8))}\nP&L ${pnlUsdc >= 0 ? "+" : "−"}$${Math.abs(pnlUsdc).toFixed(2)}. It counts in the day's limits and is on the record.`);
  }
  await fireCallback(address, config, env, "CLOSE", {
    symbol: pos.symbol, direction: pos.direction, qty, price: exitPrice, leverage: pos.leverage, reason, pnl: pnlUsdc, pnlPercent: pnlPct, paper: false,
  });
  return true;
}

// Part of the position was closed on Orderly by someone else: put it on the record now and manage what is left (borst 2026-12-27; it
// used to wait for the final close, with every target still sized to a position that was no longer there). Only once Orderly's own
// fills show all of it: until then nothing changes and it is asked again every minute.
async function countPart(address, state, env, keyData, liveQty) {
  const pos = state.current_position, open = pos.remaining_qty ?? pos.qty, part = trimQty(open - liveQty);
  if (pos.entry_open || !(part > dustOf(pos)) || Date.now() - pos.opened_at < PROPAGATE_MS) return;
  let trades = null;
  try { trades = await orderlyRequest(keyData, "GET", tradesPath(pos.symbol, pos.opened_at)); } catch { trades = null; }
  const f = closingFills(trades, askFills(state, part));
  if (!f || part - f.qty > dustOf(pos) || !(f.price > 0)) return;
  // An exit of the agent's own whose note was lost isn't someone else's: it is found by its id when that exit is asked again.
  let placed = null;
  try { placed = await orderIo(keyData, pos.symbol).list(); } catch { placed = null; }
  if (placed?.success !== true || !Array.isArray(placed.data?.rows) || placed.data.rows.some((o) => f.orders.includes(String(o?.order_id)) && isAgentOrder(o.client_order_id))) return;
  const entry = pos.avg_entry ?? pos.entry_price, { pnlPct, pnlUsdc } = computePnl(pos.direction, entry, f.price, part);
  const told = await logOutsideClose(address, state, env, { qty: part, read: f, pnlUsdc, pnlPct, reason: OUTSIDE, part: true });
  state.daily_pnl = (state.daily_pnl || 0) + pnlUsdc;
  pos.partial_pnl = (Number(pos.partial_pnl) || 0) + pnlUsdc;
  pos.outside_rows = (pos.outside_rows || 0) + 1;
  pos.outside_qty = trimQty((pos.outside_qty || 0) + part);
  pos.outside_order = f.orderId;
  pos.remaining_qty = liveQty;
  if (pos.dca) pos.qty = pos.total_qty = liveQty; else pos.ladder_qty = ladderBase(pos) * (liveQty / open); // the targets left keep their shares of the rest
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  console.log(`[exec] ${address.slice(0, 10)} ${part} of ${pos.symbol} closed on Orderly, ${liveQty} left`);
  if (!told) await notifyTelegram(address, env, `ℹ️ <b>Part of ${pos.direction} ${coinOf(pos.symbol)} was closed on Orderly, not by the agent</b>\n${part} at $${parseFloat(f.price.toPrecision(8))}, P&L ${pnlUsdc >= 0 ? "+" : "−"}$${Math.abs(pnlUsdc).toFixed(2)}. It counts in the day's limits. The agent carries on with the ${liveQty} left.`);
}

// The account's margin under an open live trade: Orderly's own liquidation estimate comes with the position read; free collateral is
// one more read every few minutes. Said and shown (agentTrouble.mjs), nothing else changes. The caller saves the state.
async function checkMargin(address, state, env, keyData, row) {
  const pos = state.current_position, now = Date.now();
  if (freeCheckDue(pos, now)) {
    pos.free_at = now;
    try { const r = await orderlyRequest(keyData, "GET", "/v1/positions"); pos.free_margin = r?.success === true && Number.isFinite(parseFloat(r.data?.free_collateral)) ? parseFloat(r.data.free_collateral) : null; } catch { pos.free_margin = null; }
  }
  const say = noteMargin(pos, { liq: row?.est_liq_price, mark: row?.mark_price, free: pos.free_margin, now });
  if (!say) return;
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  await (say.urgent ? liveAlert : notifyTelegram)(address, env, say.text);
}

// A live position and no key to manage it with: nothing can be read, moved or closed from here. The record stays as it is
// (it may well still be open), and the owner and ops are told after two minutes, then once an hour. Only what rests on Orderly protects it.
async function keyGone(address, state, env) {
  const pos = state.current_position, bs = pos.backstop;
  console.error(`[exec] ${address.slice(0, 10)} ${pos.symbol} is open and there is no usable trading key`);
  const now = Date.now(), first = !pos.key_gone, g = pos.key_gone = pos.key_gone || { at: now };
  const say = now - g.at >= KEY_GONE_AFTER_MS && now - (Number(g.said) || 0) >= KEY_GONE_AGAIN_MS;
  if (say) g.said = now;
  if (first || say) await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  if (say) await liveAlert(address, env, `🚨 <b>The agent can't manage ${pos.direction} ${coinOf(pos.symbol)}</b>\nIts trading key is missing, so it can't close the position or move its stop.${bs?.id && bs.trigger ? ` The stop at $${bs.trigger} still rests on Orderly.` : " No stop is known to rest on Orderly."} Register a trading key in Settings, or close it yourself on the Trade page now.`);
}

// Finish an exit an earlier tick started and couldn't confirm. Still open after ten minutes of trying = said again.
async function finishClose(address, state, config, env, cache) {
  const p = state.current_position.close_progress;
  const { symbol, direction } = state.current_position;
  const again = closeSayDue(p, Date.now());
  if (again) { p.alerts = (p.alertedAt ? Number(p.alerts) || 0 : 0) + 1; p.alertedAt = Date.now(); }
  await closePosition(address, state, config, env, p.reason, cache, Number(p.mark) || null);
  if (state.current_position && again) await liveAlert(address, env, `🚨 <b>Still trying to close ${direction} ${coinOf(symbol)}</b>\n${cache.get(`dead:${address}`) ? "The agent's trading key no longer works, so the close can't be sent. It goes out as soon as you set up a new key in Settings." : `${(state.current_position.close_progress.why ?? "Orderly hasn’t confirmed it").replace(/’/g, "'")}. The agent tries again every minute.`} Close it yourself on the Trade page now.`);
}

// ── The daily trend (app/lib/slowTrend.mjs), read from the recorded hours the strategy itself trades on ─────────────────
const trendBars = async (symbol, env) => barsOf(await historyReader(env.NEXUS_AGENT)(`candle:hist:${symbol}`));
/** Has the day's vote turned against this trade? Asked until it has an answer, then once a day: every minute in the first hour (the
 *  last candle of the day before lands a few minutes in), then once an hour. No answer = no: the stop and the 7 days still run. */
async function trendTurned(pos, env) {
  const now = Date.now(), day = dayOf(now);
  if (pos.vote_day === day || (now - dayStart(now) >= 3_600_000 && Math.floor(now / 60_000) % 60 !== 0)) return false;
  let vote = null;
  try { vote = voteOn(coinOf(pos.symbol), await trendBars(pos.symbol, env), day); } catch (e) { console.error(`[exec] ${pos.symbol} daily trend unread:`, e.message); }
  if (!vote) return false;
  if (vote !== pos.direction) return true;
  pos.vote_day = day;
  return false;
}
/** After a stop: has the vote been anything else since that day? Unread = no, so nothing opens. */
async function trendChangedSince(symbol, stop, day, env) {
  try { return votedOtherwise(coinOf(symbol), await trendBars(symbol, env), stop.side, stop.day, day) === true; }
  catch (e) { console.error(`[exec] ${symbol} daily trend unread:`, e.message); return false; }
}

async function monitorPosition(address, state, config, env, cache) {
  const pos = state.current_position;
  if (!pos) return;

  // ── Reconcile with the exchange ──────────────────────────
  // The user may have closed this position manually in the UI. The agent tracks
  // positions from KV, so without this it would monitor a ghost and eventually
  // log a bogus trade. Verify the position still exists on Orderly; if the
  // exchange shows flat, clear the stale record and resume scanning (honoring
  // the cooldown). If the check itself fails (API hiccup), fall through and
  // manage on cached data rather than risk discarding a real position.
  // Paper positions have no exchange counterpart — skip reconciliation entirely.
  const keyData = pos.paper ? null : await tradingKeyOf(address, env);
  let liveKey = null; // the key, once the reconcile read worked (the backstop uses it below)
  let openQty = null; // what is open on Orderly, from that read: no exit is ever sized past it
  let ownMark = null; // Orderly's price on this very position, from the same read: the second opinion on the public one
  if (!pos.paper && !keyData) { await keyGone(address, state, env); return; }
  delete pos.key_gone;
  if (keyData) {
    try {
      const posRes = await orderlyRequest(keyData, "GET", `/v1/position/${pos.symbol}`);
      // An error answer reads as null (unreadable), never as flat: logic.mjs exchangePositionQty.
      const liveQty = exchangePositionQty(posRes);
      if (liveQty === null) throw Object.assign(new Error(`position read refused: ${String(posRes?.message || posRes?.code || "no answer").slice(0, 80)}`), { full: Number(posRes?.code) === -1003 });
      await accountFine(address, state, env);
      // Grace window: a just-opened position may not have propagated to the position
      // endpoint yet — a 0-qty read here would wrongly discard a REAL fill (→ ghost).
      // Defer the reconcile-clear until the position has had time to settle; adoption
      // self-heals anyway if we ever miss one.
      // An exit already under way: finish it (it may be what emptied the position), whatever the price does now.
      if (pos.close_progress?.reason) { await finishClose(address, state, config, env, cache); return; }
      if (Number.isFinite(liveQty) && liveQty < 1e-9 && Date.now() - pos.opened_at < PROPAGATE_MS) {
        console.log(`[exec] ${address.slice(0, 10)} exchange flat but position <2m old — deferring reconcile (fill may be propagating)`);
        return;
      }
      // Flat, or turned round by hand (a bigger order the other way closes ours first). One already read as gone is settled
      // before anything else in this market is managed.
      const flipped = liveQty > 1e-9 && ((parseFloat(posRes.data?.position_qty) || 0) > 0) !== (pos.direction === "LONG");
      if (liveQty < 1e-9 || flipped || pos.gone) {
        if (await clearGone(address, state, config, env, cache, keyData, { open: liveQty > 1e-9 && !flipped })) return;
      }
      liveKey = keyData;
      openQty = liveQty;
      ownMark = parseFloat(posRes.data?.mark_price);
      await countPart(address, state, env, keyData, liveQty);
      await checkMargin(address, state, env, keyData, posRes.data);
    } catch (e) {
      if (!liveKey) await accountTrouble(address, state, env, cache, keyData, e);
      if (pos.gone) { console.error(`[exec] ${address.slice(0, 10)} ${pos.symbol} close not settled yet:`, e.message); return; }
      console.error(`[exec] ${address.slice(0, 10)} position reconcile failed, managing on cached data:`, e.message);
      if (pos.close_progress?.reason && state.current_position) { await finishClose(address, state, config, env, cache); return; }
    }
  }

  if (liveKey) {
    const stopSeen = () => `${pos.backstop?.id}|${pos.backstop?.trigger}|${pos.backstop?.firedAt}|${pos.entry_open}|${pos.qty}`;
    const had = stopSeen();
    if (pos.entry_open) {
      await settleOpenEntry(address, pos, liveKey);
      const now = Date.now();
      if (pos.entry_open && !pos.entry_unseen && stuckDue(pos.entry_open_at ??= now, pos.entry_open_said, now)) {
        pos.entry_open_said = now;
        await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
        await liveAlert(address, env, restWontCancelText(pos, now));
      }
    }
    // A live position with no confirmed stop (opened before 2026-12-24): get one on, or close it. Saved at once
    // (some paths below return without a state write).
    if (!(await protectOrClose(address, state, config, env, cache, liveKey))) return;
    if (!(await recheckStop(address, state, config, env, cache, liveKey))) return;
    if (had !== stopSeen()) await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  }

  // Fetch current price (shared per-symbol cache). If the public price fetch
  // fails (transient Orderly outage / HTML challenge to the worker IP), fall back
  // to the last known price so the SAFETY-NET exits still run — otherwise a price
  // hiccup strands the position open indefinitely past its max hold (the exit
  // checks live below getMarkPrice, so an unguarded throw here skips them).
  // A LIVE position asks for more than one number before it exits on price (livePrice, priceCheck.mjs).
  let currentPrice;
  if (!pos.paper) currentPrice = await livePrice(address, state, env, cache, keyData, ownMark);
  else try {
    currentPrice = pos.dry ? await dryPrice(address, state, cache) : await getMarkPrice(pos.symbol, env, cache);
    delete pos.delist; // Orderly still answers for this market
  } catch (e) {
    currentPrice = pos.current_price;
    console.error(`[exec] ${address.slice(0, 10)} mark price fetch failed, using cached ${currentPrice}:`, e.message);
    // No price because Orderly DELISTED the market? A refused read (429, timeout, challenge page) is an
    // OrderlyError and is never asked. Ten minutes of the exact delisted answer (delisted.mjs) closes the position at the
    // last mark read; anything else in between starts the count again.
    // Paper only: a live position is told to its owner instead (livePrice).
    pos.delist = nextDelist(pos.delist, !refusedRead(e) && await marketDelisted(pos.symbol, cache), Date.now());
    if (delistConfirmed(pos.delist) && Number.isFinite(currentPrice) && currentPrice > 0) {
      console.log(`[exec] ${address.slice(0, 10)} ${pos.symbol} is delisted on Orderly: closing the paper position at the last mark ${currentPrice}`);
      await closePosition(address, state, config, env, "DELISTED", cache, currentPrice);
      return;
    }
  }

  // No usable price at all (no cached value either): the only exit we can judge
  // without a price is the time-based TIMEOUT. Fire it so a position can't be held
  // forever during a price outage, then bail.
  if (!Number.isFinite(currentPrice) || currentPrice <= 0) {
    if (Date.now() - holdStartOf(pos) >= exitConfigOf(pos, config).maxHoldHours * 60 * 60 * 1000) {
      console.log(`[exec] ${address.slice(0, 10)} no price + past max hold — force TIMEOUT close`);
      await closePosition(address, state, config, env, "TIMEOUT", cache);
    }
    return;
  }

  // The owner's taps on this trade (app/lib/tradeTaps.mjs). A house paper run is never asked, so it costs no read.
  const taps = isHousePaper(address) ? {} : await readTaps(address, pos, env);

  // ── DCA / averaging path ──────────────────────────────
  // Managed separately from evaluateExit: P&L is off the BLENDED avg, TP is taken
  // off avg, adverse moves ADD safety orders (up to maxSafetyOrders), and only once
  // the ladder is exhausted does the slPercent stop cut the loss. The daily-loss cap
  // + kill switch stay absolute overrides (enforced in processUser).
  if (pos.dca) {
    if (liveKey && pos.order_pending?.add) await settleAdd(address, pos, liveKey);
    const { pnlPct: dcaPnl } = computePnl(pos.direction, pos.avg_entry, currentPrice, pos.total_qty);
    pos.current_price = currentPrice;
    pos.pnl_percent = dcaPnl;
    const holdMs = Date.now() - pos.opened_at;
    const maxSO = Math.floor(Number(pos.dca.maxSafetyOrders) || 0);

    // Breakeven on the BLENDED avg entry: once the averaged-in position recovers
    // past the trigger, latch and protect it at (blended entry + buffer). This is
    // the honest way breakeven coexists with DCA — it only acts AFTER you're in
    // profit, never fighting the averaging-down thesis, and takes priority over a
    // new safety order or TP so a recovered position can't round-trip to a loss.
    if (taps.breakeven) await tapBreakeven(address, pos, config, env, taps.breakeven, dcaPnl, keyData);
    const be = holdBreakeven(pos, dcaPnl, config);
    if (be.armed && dcaPnl <= be.bufferPct) {
      await closePosition(address, state, config, env, "BE", cache, currentPrice); return;
    }

    if (dcaPnl >= (pos.dca.takeProfitPct || config.tpPercent)) {
      await closePosition(address, state, config, env, "TP", cache, currentPrice); return;
    }
    if (holdMs >= config.maxHoldHours * 60 * 60 * 1000) {
      await closePosition(address, state, config, env, "TIMEOUT", cache, currentPrice); return;
    }
    const so = nextSafetyOrder(pos, currentPrice, pos.cut?.capital ?? config.capitalPerTrade, pos.dca);
    if (so.shouldAdd) { await addSafetyOrder(address, state, config, env, so, currentPrice, cache); return; }
    pos.next_safety_price = so.trigger ?? pos.next_safety_price;
    // Final stop — only after the whole ladder is spent (averaging is done).
    if ((pos.filled_safety_orders || 0) >= maxSO && pos.slPercent && dcaPnl <= -pos.slPercent) {
      await closePosition(address, state, config, env, "SL", cache, currentPrice); return;
    }
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    console.log(`[exec] ${address.slice(0, 10)} ${pos.paper ? "PAPER " : ""}DCA HOLD ${pos.direction} ${pos.symbol.replace("PERP_", "").replace("_USDC", "")} avgPnl=${dcaPnl.toFixed(3)}% SOs=${pos.filled_safety_orders || 0}/${maxSO}`);
    return;
  }

  // Calculate P&L % (tested in logic.mjs)
  const { pnlPct } = computePnl(pos.direction, pos.entry_price, currentPrice, pos.qty);

  // Update current price in state
  pos.current_price = currentPrice;
  pos.pnl_percent = pnlPct;

  // Breakeven / "risk-free trade" stop: latch pos.be_armed once price has moved
  // breakevenTriggerPct in our favor (stays latched even through a pullback —
  // evaluateExit just reads it below). No-op unless the user set a trigger.
  const exits = exitConfigOf(pos, config); // a fork's trade carries its own exits, fixed at entry; every other one reads the config
  if (taps.breakeven) await tapBreakeven(address, pos, exits, env, taps.breakeven, pnlPct, keyData);
  const be = holdBreakeven(pos, pnlPct, exits);

  // Exit decision: multi-TP scale-out + trailing stop, with hard-stop priority
  // BE→SL→TIMEOUT→trail over take-profit (tested in logic.mjs). Uses per-position
  // levels resolved at entry, falling back to config for legacy positions.
  const action = evaluateExit(pos, pnlPct, Date.now() - holdStartOf(pos), {
    tpPercent: pos.tpPercent ?? config.tpPercent,
    slPercent: pos.slPercent ?? config.slPercent,
    maxHoldHours: exits.maxHoldHours,
    takeProfits: pos.takeProfits,
    trailingStopPct: exits.trailingStopPct,
    trailActivatePct: exits.trailActivatePct,
    breakevenBufferPct: be.bufferPct,
    targetsFirst: exits.targetsFirst,
  });

  // The trend exit's own way out, after the stop (the same minute = the stop).
  if (pos.turn === true && action?.reason !== "SL" && await trendTurned(pos, env)) {
    await closePosition(address, state, config, env, "TURN", cache, currentPrice);
    return;
  }
  if (action && action.type === "FULL_CLOSE") {
    await closePosition(address, state, config, env, action.reason, cache, currentPrice);
    return;
  }
  if (action && action.type === "PARTIAL_TP") {
    if (exits.targetsFirst) pos.peak_pnl_pct = Math.max(Number(pos.peak_pnl_pct) || 0, pnlPct); // the high it was taken on counts for the trail
    await partialClose(address, state, config, env, action, cache, openQty);
    return; // partialClose persists state (and full-closes if only dust remains)
  }
  if (action && action.type === "TRAIL_UPDATE") {
    pos.peak_pnl_pct = action.peak;
    pos.trail_stop = action.trailStop;
  }
  // A target or half that got no clear answer, with price no longer asking for it: only looked for, never sent again from here.
  if (liveKey && pos.order_pending?.action) { await partialClose(address, state, config, env, { ...pos.order_pending.action, look: true }, cache, openQty); return; }
  // Half off now, at market: after every exit above, so a trade that is closing closes whole.
  if (taps.half) {
    const part = taps.half.late ? null : halfOf({ open: Math.min(pos.remaining_qty ?? pos.qty, openQty ?? Infinity), step: pos.base_tick, min: pos.base_min, minNotional: pos.min_notional, price: currentPrice });
    if (part) { await partialClose(address, state, config, env, { type: "HALF", tap: taps.half, qty: part.qty }, cache, openQty); return; }
    await tapDone(address, pos, env, "half", taps.half, { why: taps.half.late ? "late" : "small" });
  }

  // Still holding — save updated state
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  console.log(`[exec] ${address.slice(0, 10)} HOLDING ${pos.direction} ${pos.symbol.replace("PERP_","").replace("_USDC","")} pnl=${pnlPct.toFixed(3)}%`);
}

// What the owner asked of this trade and exec hasn't answered yet. An ask that can't be read is asked again next minute.
async function readTaps(address, pos, env) {
  const got = await Promise.all(TAP_KINDS.map((k) => env.NEXUS_AGENT.get(tapKey(k, address)).catch(() => null)));
  return Object.fromEntries(TAP_KINDS.map((k, i) => [k, tapAsked(got[i], pos, k)]).filter(([, t]) => t));
}

// The answer, kept on the position (saved with the state): it is what stops the ask being acted on twice.
async function tapDone(address, pos, env, kind, tap, { why = null, price = null } = {}) {
  pos.taps = { ...(pos.taps || {}), [kind]: why ? { at: tap.at, ok: false, why } : { at: tap.at, ok: true, price } };
  console.log(`[exec] ${address.slice(0, 10)} TAP ${kind} ${why ? `not done: ${why}` : `done at ${price}`}`);
  if (why) await notifyTelegram(address, env, tapFailedText(pos, kind, why));
}

// Move the stop to break-even: both taker fees paid back, at this account's own rate when it is live and readable.
async function tapBreakeven(address, pos, exits, env, tap, pnlPct, keyData) {
  if (pos.price_doubt && !tap.late) return; // no price to judge it on this minute: asked again on the next
  let bps;
  if (keyData && !tap.late) {
    try { bps = marketFees((await orderlyRequest(keyData, "GET", "/v1/client/info"))?.data, pos.symbol, null).taker ?? undefined; }
    catch (e) { console.error(`[exec] ${address.slice(0, 10)} fee rate unread, the assumed one is used:`, e.message); }
  }
  const pct = breakevenPct(pos.direction, bps), why = tap.late ? "late" : breakevenProblem(pos, pnlPct, exits, pct);
  if (!why) pos.be_tap = { pct, own: breakevenNow(pos, pnlPct, exits).own };
  const entry = pos.avg_entry ?? pos.entry_price;
  await tapDone(address, pos, env, "breakeven", tap, why ? { why } : { price: entry * (1 + (pos.direction === "SHORT" ? -pct : pct) / 100) });
}

// The break-even stop this minute, latched on the position. With no tap this is breakevenArmed's own rule, unchanged.
function holdBreakeven(pos, pnlPct, exits) {
  const be = breakevenNow(pos, pnlPct, exits);
  pos.be_armed = be.armed;
  if (pos.be_tap) pos.be_tap.own = be.own;
  return be;
}

// Closes of this position booked before the last one: target slices, halves taken off by hand, parts closed on Orderly.
const slicesOf = (pos) => (pos.tp_hits || []).length + (pos.halves || 0) + (pos.outside_rows || 0);

// Supabase as tradeLog.mjs asks for it. SERVICE key = least privilege (anon RLS blocks forged inserts).
const ledgerRequest = (env) => async (method, path, body) => {
  const key = env.SUPABASE_SERVICE_KEY || env.SUPABASE_ANON_KEY;
  const res = await fetch(`${env.SUPABASE_URL}${path}`, {
    method,
    headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(ORDERLY_TIMEOUT_MS),
  });
  return { ok: res.ok, status: res.status, text: await res.text().catch(() => "") };
};

// Put a closed trade (or a scale-out slice) on the public live ledger: the full auditable row, with order IDs + ladder
// parent_id/exit_seq + strategy + source_leader. Shared by closePosition + partialClose, so the write path can't drift.
// Whatever the database says, the trade isn't lost: tradeLog.mjs. A row saved WITHOUT its order IDs is unauditable, so it
// logs an error, not a warning. Queued rows are kept by the caller's own state write.
// The record is asked for this close first (2026-12-26): two ticks finishing one close, or a state write lost after it, used to
// book it twice. Returns true when it was on the record already.
async function logAgentTrade(address, state, env, auditable) {
  const row = { wallet_address: address, ...auditable };
  const there = await alreadySaved(row, ledgerRequest(env));
  if (there) return true;
  if (there === null) { // it can't be asked: kept, and asked again before it is sent
    state.unsaved_trades = queueUnsaved(state.unsaved_trades, row);
    return false;
  }
  const r = await saveTrade(row, ledgerRequest(env));
  if (!r.saved) {
    state.unsaved_trades = queueUnsaved(state.unsaved_trades, row);
    console.error(`[exec] ${address.slice(0, 10)} supabase log failed, trade kept to send again:`, r.why);
  } else if (r.as !== "full") {
    console.error(`[exec] ${address.slice(0, 10)} auditable insert REJECTED (${r.why}): saved as ${r.as}, reason ${auditable.reason}`);
  }
  return false;
}

// Send the rows that never landed again. Under the wallet's own lock, on a fresh read: never beside a tick that is still
// placing an order (its state would be written over), and never two ticks sending the same row.
async function sendUnsavedTrades(address, state, env) {
  let lease = null;
  try { lease = await holdLease(env, LOCK_KEYS.agentLive(address), LIVE_LEASE_MS); } catch { return; }
  if (!lease) return;
  try {
    const fresh = JSON.parse((await env.NEXUS_AGENT.get(`agent:state:${address}`)) || "null");
    if (!fresh) return;
    for (const k of Object.keys(state)) delete state[k];
    Object.assign(state, fresh);
    if (!state.unsaved_trades?.length) return;
    const r = await resendUnsaved(state.unsaved_trades, ledgerRequest(env));
    if (r.left.length) state.unsaved_trades = r.left; else delete state.unsaved_trades;
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    for (const t of r.alert) await liveAlert(address, env, `⚠️ <b>A closed trade isn't on the live record yet</b>\n${t.direction} ${coinOf(t.symbol)} · ${t.reason}: the database hasn't taken it. The agent keeps it and keeps trying.`);
  } finally { await lease.release(); }
}

// An add or a slice that executed nothing this tick. Asked again under a NEW id only when Orderly says the last one is
// finished ("none"); one whose fate isn't known keeps its id, so the next tick finds it instead of sending another.
async function orderNotFilled(address, state, env, r, what) {
  console.error(`[exec] ${address.slice(0, 10)} ${what} ${r.state}${r.why ? `: ${r.why}` : ""}`);
  if (r.state !== "none") return;
  state.current_position.order_try = (state.current_position.order_try || 0) + 1;
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
}

// Average INTO a position (DCA safety order): place a same-side market order for
// this safety order's margin, blend it into avg_entry/total_qty, advance the ladder.
// Not reduce-only — it ADDS to the position. The whole ladder is pre-budgeted within
// capitalPerTrade so total exposure stays bounded.
// A safety order that filled: the ladder's size and average, in one place.
function countAdd(pos, qty, price) {
  const blended = blendAvg(pos.total_qty, pos.avg_entry, qty, price);
  pos.avg_entry = blended.newAvg;
  pos.total_qty = pos.remaining_qty = pos.qty = blended.newQty; // qty in sync: the reduce-only close uses it
  pos.filled_safety_orders = (pos.filled_safety_orders || 0) + 1;
}
// A safety order that got no clear answer: count it once Orderly shows it, let it go once it is sure it never landed.
async function settleAdd(address, pos, keyData) {
  const a = pos.order_pending, r = await sendOrder({ cid: a.cid, lookOnly: true, io: orderIo(keyData, pos.symbol) });
  if (r.qty > 0) {
    countAdd(pos, r.qty, r.price > 0 ? r.price : a.price);
    console.warn(`[exec] ${address.slice(0, 10)} ${pos.symbol} safety order found: ${r.qty} more`);
  } else if (r.state !== "none" && !(r.state === "absent" && letGo(a.at, r.sure, Date.now()))) return;
  delete pos.order_pending;
}

async function addSafetyOrder(address, state, config, env, so, price, cache) {
  const pos = state.current_position;
  if (!pos) return;
  const paper = !!pos.paper && !pos.dry; // a dry run sizes and checks an add as a live agent does
  const tick = pos.base_tick || 0.001;
  const snap = snapQty({
    // Live: the leverage the position was opened on (this market may allow less than the settings ask for).
    capitalPerTrade: so.soMargin, leverage: paper ? config.leverage : Math.min(config.leverage, pos.leverage || config.leverage),
    markPrice: price, baseTick: tick, baseMin: pos.base_min || tick, minNotional: pos.min_notional || 0,
  });
  if (!snap.ok) {
    // This safety order is too small to place — consume the level so we advance the
    // ladder (and can still hit the final stop) instead of retrying forever.
    pos.filled_safety_orders = (pos.filled_safety_orders || 0) + 1;
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
    console.log(`[exec] ${address.slice(0, 10)} DCA SO${so.level} skipped (${snap.reason})`);
    return;
  }
  let addQty = snap.qty;
  let addPrice = price; // live: the safety order's own fill
  const side = pos.direction === "LONG" ? "BUY" : "SELL";
  // Adding to a position asks the same of the market as opening one. Not fit = not this minute, and every exit above ran
  // first. The final stop only runs once the ladder is spent, so a refused order must not hold it up: past it = closed.
  const asked = { symbol: pos.symbol, mark: price, notional: addQty * price, dayUsd: (pos.total_qty + addQty) * price };
  const notNow = async (unfit) => {
    if (Math.abs(price / stopEntryOf(pos) - 1) * 100 >= (stopPctOf(pos) ?? Infinity)) { await closePosition(address, state, config, env, "SL", cache, price); return; }
    await holdEntry(address, state, env, pos.symbol, unfit, null, { direction: pos.direction, add: true });
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  };
  // Paused on bad live fills: the ladder stops where it is. notNow still closes the trade once price is past its final stop.
  const slip = pos.paper ? null : slipPauseOf(state);
  if (slip) { await notNow({ by: "slippage_pause", why: slipWhy(slip), n: { kind: slip.kind, bps: slip.bps, hits: slip.hits, of: slip.of } }); return; }
  if (pos.add_refused && Date.now() - pos.add_refused.at < ADD_AGAIN_MS) { await notNow({ by: "order_refused", why: pos.add_refused.why }); return; }
  if (pos.order_pending?.add) { await notNow({ by: "order_unsure" }); return; } // the last one may have landed: settleAdd asks every minute
  let paused = null;
  let bps = null; // dry run: what crossing the book would have cost
  if (pos.dry) {
    const { unfit, book } = await marketCheck(null, cache, asked);
    if (unfit) { await notNow(unfit); return; }
    bps = crossCost(book, side === "BUY", asked.notional);
    addPrice = fillAt(price, side === "BUY", bps);
  } else if (!paper) {
    const keyRaw = await env.NEXUS_AGENT.get(`agent:key:${address}`);
    if (keyRaw) {
      try {
        const keyData = await resolveKeyRecord(JSON.parse(keyRaw), keyIo(address, env));
        const { unfit } = await marketCheck(keyData, cache, asked);
        if (unfit) { await notNow(unfit); return; }
        if (await keyData.line?.killed()) return; // the ladder ends here
        const cid = await clientOrderId("add", address, pos.symbol, pos.opened_at, so.level, pos.order_try || 0);
        const r = await sendOrder({ cid, body: { symbol: pos.symbol, order_type: "MARKET", side, order_quantity: addQty, slippage: ENTRY_SLIPPAGE, broker_id: "nexus_trading" },
          io: orderIo(keyData, pos.symbol, { claim: claimOrder(env, cid) }) });
        if (!(r.qty > 0)) {
          await orderNotFilled(address, state, env, r, `DCA SO${so.level}`);
          // Refused (no margin left, most likely): not sent again every minute, and never in the way of the final stop (2026-12-27).
          if (r.state === "refused") { pos.add_refused = { at: Date.now(), why: r.why }; await notNow({ by: "order_refused", why: r.why }); }
          else if (r.state !== "none") { // no clear answer, or another run holds it
            if (r.state === "unknown") pos.order_pending = { add: true, cid, at: Date.now(), qty: addQty, price };
            await notNow({ by: "order_unsure" });
          }
          return;
        }
        delete pos.add_refused;
        addQty = r.qty; // what Orderly executed, never what was asked for
        const addFill = fillOf(r, price);
        addPrice = addFill.price;
        state.live_slip = pushSlip(state.live_slip, slipRecord({ t: Date.now(), symbol: pos.symbol, direction: pos.direction, kind: "add", mark: price, fill: addFill, orderId: r.orderId }));
        paused = slipCheck(address, state, config);
      } catch (e) { console.error(`[exec] ${address.slice(0, 10)} DCA SO error:`, e.message); await notNow({ by: "order_unsure" }); return; }
    } else {
      // No key = no order placed: never book a safety order that didn't happen.
      console.error(`[exec] ${address.slice(0, 10)} DCA SO skipped: no key`);
      return;
    }
  }
  countAdd(pos, addQty, addPrice);
  if (pos.dry) logDryRun(state, { kind: "add", symbol: pos.symbol, direction: pos.direction, n: { usd: Math.round(asked.notional * 100) / 100, entry: pos.avg_entry, ...costOf(bps, asked.notional) } });
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  console.log(`[exec] ${address.slice(0, 10)} ${pos.dry ? "DRY RUN " : paper ? "PAPER " : ""}DCA SO${so.level} +${addQty} @ ${price} → avg ${pos.avg_entry.toFixed(4)} qty ${pos.total_qty}`);
  if (paused) await liveAlert(address, env, paused());
  await fireCallback(address, config, env, "DCA_ADD", {
    symbol: pos.symbol, direction: pos.direction, qty: addQty, price, leverage: paper ? config.leverage : pos.leverage ?? config.leverage, paper,
  });
}

// Scale OUT a fraction of an open position at a take-profit level (multi-TP). Sends
// a reduce-only market order for the slice, realizes its P&L to a per-slice Supabase
// row (shared parent_id, exit_seq), and keeps the runner. If what would remain is
// dust (below base_min / min_notional), close the whole thing instead so we never
// strand an unsellable remainder.
// `action.type` HALF = the owner's tap instead of a target: half of what is open (tradeTaps.mjs, sized by the caller).
// `openQty` = what Orderly shows open (null = unread): less than the record holds while a part closed by hand isn't counted yet.
async function partialClose(address, state, config, env, action, cache, openQty = null) {
  const pos = state.current_position;
  if (!pos) return;
  const paper = !!pos.paper;
  const remaining = pos.remaining_qty ?? pos.qty;
  const tick = pos.base_tick || 0.001;
  const decimals = Math.max(0, Math.round(-Math.log10(tick)));

  const half = action.type === "HALF", reason = half ? HALF_REASON : "TP_PARTIAL", label = half ? "half" : `partial TP L${action.level}`;

  // Slice = sizePct of the ORIGINAL qty (less what the owner took off by hand), snapped to the tick.
  const rawSlice = ladderBase(pos) * (action.sizePct / 100);
  let slice = half ? action.qty : parseFloat((Math.floor(rawSlice / tick) * tick).toFixed(decimals));
  const cid = paper ? null : await clientOrderId(half ? "half" : "slice", address, pos.symbol, pos.opened_at, half ? action.tap.at : action.level, pos.order_try || 0);
  const pend = pos.order_pending?.cid === cid && !paper ? pos.order_pending : null; // sent before, and no clear answer
  const short = openQty !== null && remaining - openQty > dustOf(pos);
  if (short || pend) {
    // Less is open than the record holds. This very order, its note lost? Then it is booked below. Else part was closed by hand: an
    // order for more than is open would be refused every minute. Can't tell = next minute; every stop ran before this.
    let was = null;
    try { const key = await tradingKeyOf(address, env); was = key && await sendOrder({ cid, lookOnly: true, io: orderIo(key, pos.symbol) }); } catch { was = null; }
    if (was?.state === "filled" || was?.state === "open") openQty = null;
    else if (!was || was.state === "unread" || was.state === "unknown" || (pend && !letGo(pend.at, was.sure, Date.now()))) { await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state)); return; }
    else {
      delete pos.order_pending; // it never landed
      if (action.look) { await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state)); return; }
      if (short) slice = Math.min(slice, openQty);
    }
  }
  let afterRemain = parseFloat((Math.min(remaining, openQty ?? remaining) - slice).toFixed(decimals));

  // Dust guard: if the slice is too small to place, or the leftover would be below
  // the exchange minimum, just close the full remainder as a TP.
  const price = pos.current_price;
  let slicePrice = price; // live: the slice's own fill
  const tooSmallSlice = slice < (pos.base_min || tick) || slice <= 0;
  const leftoverDust = afterRemain > 0 && (afterRemain < (pos.base_min || tick) ||
    (pos.min_notional && afterRemain * price < pos.min_notional));
  if (tooSmallSlice || leftoverDust || afterRemain <= 0) {
    await closePosition(address, state, config, env, "TP", cache, price);
    return;
  }

  let bps = null; // dry run: what crossing the book would have cost
  if (pos.dry) {
    bps = crossCost(await publicBook(pos.symbol, cache, slice * price), pos.direction !== "LONG", slice * price);
    slicePrice = fillAt(price, pos.direction !== "LONG", bps);
  }
  // Place the reduce-only slice (real positions only).
  let sliceOrderId = null, paused = null;
  if (!paper) {
    const keyRaw = await env.NEXUS_AGENT.get(`agent:key:${address}`);
    if (keyRaw) {
      try {
        const keyData = await resolveKeyRecord(JSON.parse(keyRaw), keyIo(address, env));
        const closeSide = pos.direction === "LONG" ? "SELL" : "BUY";
        if (!pend && await keyData.line?.killed()) return; // the whole of it is about to close
        const r = await sendOrder({ cid, body: { symbol: pos.symbol, order_type: "MARKET", side: closeSide, order_quantity: slice, reduce_only: true, broker_id: "nexus_trading" }, lookOnly: !!action.look, sentAt: pos.order_pending?.cid === cid ? pend.at : null, io: orderIo(keyData, pos.symbol) });
        if (r.state === "unknown") { // it may have gone out: nothing like it is sent again until that is settled
          pos.order_pending ??= { cid, at: Date.now(), action: { type: action.type, level: action.level, sizePct: action.sizePct, tap: action.tap, qty: action.qty } };
          await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
        } else if (r.state !== "unread") delete pos.order_pending;
        if (!(r.qty > 0)) { await orderNotFilled(address, state, env, r, label); return; } // position intact; next tick tries again
        slice = r.qty; // what Orderly executed: the rest stays on the runner and leaves with it
        afterRemain = trimQty(remaining - slice);
        sliceOrderId = r.orderId ?? null;
        if (sliceOrderId != null) pos.exit_orders = [...(pos.exit_orders || []), sliceOrderId];
        const sliceFill = fillOf(r, price);
        slicePrice = sliceFill.price;
        state.live_slip = pushSlip(state.live_slip, slipRecord({ t: Date.now(), symbol: pos.symbol, direction: pos.direction, kind: "partial", mark: price, fill: sliceFill, orderId: sliceOrderId }));
        paused = slipCheck(address, state, config);
      } catch (e) {
        console.error(`[exec] ${address.slice(0, 10)} ${label} error:`, e.message);
        return;
      }
    } else {
      // No key = no reduce-only order placed: never book a slice that didn't happen.
      console.error(`[exec] ${address.slice(0, 10)} ${label} skipped: no key`);
      return;
    }
  }

  // Realize this slice's P&L and advance the ladder state.
  const { pnlPct, pnlUsdc } = computePnl(pos.direction, pos.entry_price, slicePrice, slice);
  state.daily_pnl = (state.daily_pnl || 0) + pnlUsdc;
  pos.partial_pnl = (Number(pos.partial_pnl) || 0) + pnlUsdc; // the whole position's P&L at close (circuit breakers)
  pos.remaining_qty = afterRemain;
  if (half) {
    pos.ladder_qty = ladderBase(pos) * (afterRemain / remaining); // the targets left keep their shares of the rest
    pos.halves = (pos.halves || 0) + 1;
    await tapDone(address, pos, env, "half", action.tap, { price: slicePrice });
  } else pos.tp_hits = [...(pos.tp_hits || []), action.level];

  // One trade, one row: this close waits on the position and is booked with the last one.
  const held = paper && !pos.dry && pos.one_row === true;
  if (held) pos.legs = [...(pos.legs || []), legOf({ px: slicePrice, qty: slice, at: Date.now(), reason, pct: half ? null : pos.takeProfits?.[action.level]?.pct })];
  const sliceTrade = {
    symbol: pos.symbol, direction: pos.direction, entry_price: pos.entry_price,
    exit_price: slicePrice, qty: slice, leverage: pos.leverage ?? null, pnl: pnlUsdc, pnl_percent: pnlPct,
    reason,
    opened_at: new Date(pos.opened_at).toISOString(), closed_at: new Date().toISOString(),
  };
  if (pos.dry) { // never on a record: not the paper one, not the live one
    logDryRun(state, { kind: "trim", by: reason, symbol: pos.symbol, direction: pos.direction, n: { pnl: pnlUsdc, exit: slicePrice, ...costOf(bps, slice * price) } });
  } else if (held) { // nothing on the record yet
  } else if (paper) {
    // tp_level is added on the PAPER row only — the live insert keeps its exact
    // existing column set (an unmigrated column would drop the row to the fallback).
    const paperSlice = { id: `paper_${Date.now()}`, ...(half ? {} : { tp_level: action.level }), ...sliceTrade };
    state.paper_trades = state.paper_trades || [];
    state.paper_trades.unshift(paperSlice);
    if (state.paper_trades.length > 50) state.paper_trades.pop();
    state.paper_agg = accruePaperAgg(state.paper_agg, paperSlice);
  } else {
    await logAgentTrade(address, state, env, {
      ...sliceTrade,
      entry_order_id: pos.order_id ?? null, close_order_id: sliceOrderId,
      ...(pos.source_leader ? { source_leader: pos.source_leader } : {}),
      parent_id: `agent_${address.slice(2, 8)}_${pos.opened_at}`, exit_seq: slicesOf(pos),
    });
  }

  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  console.log(`[exec] ${address.slice(0, 10)} ${paper ? "PAPER " : ""}${label} slice=${slice} pnl=$${pnlUsdc.toFixed(4)} remaining=${afterRemain}`);
  if (paused) await liveAlert(address, env, paused());
  await fireCallback(address, config, env, "PARTIAL_TP", {
    symbol: pos.symbol, direction: pos.direction, qty: slice, price, leverage: pos.leverage, reason, pnl: pnlUsdc, pnlPercent: pnlPct, paper,
  });
}

// Append this paper close to the wallet's hash-chained paper ledger (app/lib/paperLedger.mjs).
// Rows live under their own KV keys, so they survive a reset and are never truncated.
// Never throws: a KV failure is logged loudly and the trade still closes. The head only
// advances after the row is stored, so a failed write leaves a visible gap, not a fake row.
async function appendPaperLog(address, state, env, row) {
  try {
    const seq = (Number(state.paper_seq) || 0) + 1;
    const head = await nextPaperHead(state.paper_head || GENESIS_HEAD, seq, row);
    await env.NEXUS_AGENT.put(paperSeqKey(address, seq), JSON.stringify({ seq, row, head }));
    state.paper_seq = seq;
    state.paper_head = head;
  } catch (e) {
    console.error(`[exec] ${address.slice(0, 10)} paper log REJECTED:`, String(e?.message || e).slice(0, 200));
  }
}

// A paper row's target % for the tape's trigger check: the one level a single-target position closes at, else
// null (a ladder of several levels, or none). Record only: nothing trades on it.
function paperTpPercent(pos) {
  const ladder = Array.isArray(pos?.takeProfits) ? pos.takeProfits.filter((l) => Number(l?.pct) > 0) : [];
  if (ladder.length > 1) return null;
  const tp = ladder.length === 1 ? Number(ladder[0].pct) : Number(pos?.tpPercent);
  return tp > 0 ? tp : null;
}

// Close what is left of the live position with reduce-only market orders, sized to what is really open, and count what
// each one EXECUTED. A part-filled close sends the rest at once (CLOSE_TRIES); anything still left waits for the next tick
// in pos.close_progress { reason, mark, n, qty, value, priced, orderId, pending }, so one exit is booked once, whole.
// `pending` = the last order's answer was lost: it is looked up by its id before another is sent.
// Reduce-only throughout: a repeat can never open the other side.
// @returns {{ done?: boolean, gone?: boolean, qty?: number, orderId?: any, fill?: { price: number|null, source: string } }}
async function closeOnExchange(address, state, keyData, reason, decisionPrice) {
  const pos = state.current_position;
  const p = pos.close_progress = { n: 0, qty: 0, value: 0, priced: true, ...(pos.close_progress || {}) };
  p.reason = reason === "KILLED" ? reason : p.reason || reason;
  p.mark = p.mark || (Number.isFinite(decisionPrice) && decisionPrice > 0 ? decisionPrice : pos.current_price);
  p.at ||= Date.now();
  const away = () => !!keyData.line?.sky.out;
  let refused = null;
  const side = pos.direction === "LONG" ? "SELL" : "BUY";
  const io = orderIo(keyData, pos.symbol);
  let left = pos.remaining_qty ?? pos.qty;
  const add = (r) => {
    if (!(r.qty > 0)) return;
    p.qty = trimQty(p.qty + r.qty);
    p.value += r.qty * (r.price > 0 ? r.price : p.mark);
    if (!(r.price > 0)) p.priced = false;
    p.orderId = r.orderId;
    if (r.orderId != null) pos.exit_orders = [...(pos.exit_orders || []), r.orderId]; // ours: never read back as someone else's close
    left = pos.remaining_qty = trimQty(left - r.qty);
  };
  const count = (r) => { p.n += 1; p.pending = false; add(r); };
  const idOf = () => clientOrderId("close", address, pos.symbol, pos.opened_at, p.n);
  let flat = false;
  // Closes sent before that Orderly didn't show then: one that turns up now is ours, and counts.
  for (const cid of [...(p.unseen || [])]) {
    const was = await sendOrder({ cid, lookOnly: true, io });
    if (was.state !== "filled" && was.state !== "none") continue;
    p.unseen = p.unseen.filter((c) => c !== cid);
    add(was);
  }
  for (let i = 0; i < (away() ? 1 : CLOSE_TRIES) && left > 0; i++) {
    if (i) await sleepMs(400 * i);
    // KILL's first order doesn't wait for this read when the key is full: it is reduce-only, so it can't close more than is open.
    if (keyData.line) keyData.line.rush = (reason === "KILLED" || keyData.line.kill === "asked") && !i && !pos.order_pending?.add;
    const live = await readPositionQty(keyData, pos.symbol); // null = unreadable: close what we hold, reduce-only
    const empty = live !== null && live < 1e-9;
    // A safety order nobody has settled may have made it bigger: that part is the agent's too, and goes with it.
    const extra = pos.order_pending?.add && live !== null ? Math.min(trimQty(live - left), pos.order_pending.qty) : 0;
    if (extra > dustOf(pos)) { countAdd(pos, extra, pos.order_pending.price); left = pos.remaining_qty; delete pos.order_pending; }
    if (p.pending) {
      const was = await sendOrder({ cid: await idOf(), lookOnly: true, io });
      if (was.state === "unread" || was.state === "unknown") continue;
      // Flat, and the list doesn't show our order yet: give it a few looks before calling it someone else's close.
      if (was.state === "absent" && empty && (p.lost = (p.lost || 0) + 1) < CLOSE_TRIES * 3) continue;
      if (was.state === "absent") p.unseen = [...(p.unseen || []), await idOf()].slice(-4);
      count(was);
      if (!(left > 0)) break;
    }
    if (empty) {
      if (p.qty > 0) { flat = true; break; } // part of it was ours; the rest closed elsewhere
      if (Date.now() - pos.opened_at >= PROPAGATE_MS) return { gone: true };
    }
    const r = await sendOrder({
      cid: await idOf(), fresh: true, io,
      body: { symbol: pos.symbol, order_type: "MARKET", side, order_quantity: live > 0 ? Math.min(left, live) : left, reduce_only: true, broker_id: "nexus_trading" },
    });
    if (r.state === "unknown") { p.pending = true; console.error(`[exec] ${address.slice(0, 10)} close order: no clear answer (${r.why || "not finished"})`); }
    else {
      if (r.state === "refused") { refused = r.why; console.error(`[exec] ${address.slice(0, 10)} close order REJECTED: ${r.why}`); }
      count(r);
    }
  }
  if (left > 0 && !flat) {
    if (refused || p.reason === "KILLED") p.alerts = Math.max(1, Number(p.alerts) || 0); // the status box turns critical on this (troubleSeverity)
    p.why = closeWhy({ maint: keyData.line?.sky.maint, away: away(), full: keyData.line?.hits > 0, refused });
    return { done: false };
  }
  return { done: true, qty: p.qty, orderId: p.orderId ?? null, fill: p.priced ? { price: p.value / p.qty, source: "exchange" } : { price: null, source: "mark" } };
}

// The agent's signing key, or null when there is none it can use (nothing stored, or a link to a key that is gone).
async function tradingKeyOf(address, env) {
  const raw = await env.NEXUS_AGENT.get(`agent:key:${address}`);
  if (!raw) return null;
  try { return await resolveKeyRecord(JSON.parse(raw), keyIo(address, env)); }
  catch (e) { console.error(`[exec] ${address.slice(0, 10)} trading key unusable:`, e.message); return null; }
}

// A dry run's close: what a live one would have got, at the price it was decided on less what crossing the book would cost. It
// moves the dry run's own day (its limits and pauses work as they would live) and goes in the skip log. It is on no record: not
// the paper one, not the live one, not the public feed.
async function closeDry(address, state, config, realEnv, reason, cache, decisionPrice) {
  const env = sealed(realEnv), pos = state.current_position, buy = pos.direction !== "LONG";
  const qty = pos.remaining_qty ?? pos.qty, mark = decisionPrice > 0 ? decisionPrice : pos.current_price, usd = qty * mark;
  const bps = crossCost(await publicBook(pos.symbol, cache, usd), buy, usd), exit = fillAt(mark, buy, bps);
  const { pnlUsdc, pnlPct } = computePnl(pos.direction, pos.avg_entry ?? pos.entry_price, exit, qty), whole = pnlUsdc + (Number(pos.partial_pnl) || 0);
  state.daily_pnl = (state.daily_pnl || 0) + pnlUsdc;
  Object.assign(state, guardAfterClose(state, config, { pnl: whole, riskUsd: pos.risk_usd, at: Date.now() }));
  state.current_position = null;
  state.last_trade_time = Date.now();
  logDryRun(state, { kind: "close", by: reason, symbol: pos.symbol, direction: pos.direction, n: { pnl: pnlUsdc, exit, ...costOf(bps, usd) } });
  await retireFilledOrder(address, state, env, pos.directive_id, reason);
  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  console.log(`[exec] ${address.slice(0, 10)} DRY RUN CLOSE ${pos.direction} ${pos.symbol} reason=${reason} pnl=$${pnlUsdc.toFixed(4)}`);
  const sign = pnlUsdc >= 0 ? "+" : "";
  await notifyTelegram(address, env, `Would close: <b>${pos.direction} ${coinOf(pos.symbol)}</b> at ${EXIT_WORDS[reason] ?? "its exit"}\nP&L ${sign}$${pnlUsdc.toFixed(2)} (${sign}${pnlPct.toFixed(2)}%), before fees and funding`);
}

async function closePosition(address, state, config, env, reason, cache, decisionPrice = null) {
  const pos = state.current_position;
  if (!pos) return;
  if (pos.dry) { await closeDry(address, state, config, env, reason, cache, decisionPrice); return; }
  const paper = !!pos.paper;
  let closeOrderId = null;
  let closeFill = null; // live: { price, source } of the reduce-only close (averaged over its orders)
  let paused = null; // live: this fill was one too many (slippagePause.mjs)
  // Decided on a price read this minute, or an older one (a close tried again, KILL, a webhook)? Then the gap isn't the fill's doing.
  const late = !(decisionPrice > 0) || !!pos.close_progress;
  // Paper positions never touched the exchange, so the close is always "confirmed".
  // For real positions this only flips true once Orderly says the size was EXECUTED —
  // otherwise we must NOT mark the trade closed (see the guard below).
  let closeConfirmed = paper;
  // After multi-TP scale-outs only the runner remains — close THAT, not the
  // original size (legacy positions have no remaining_qty → fall back to qty).
  let closeQty = pos.remaining_qty ?? pos.qty; // live: replaced by what the exchange executed
  let closeKey = null; // live: the key the close was sent with (the backstop cancel uses it)

  // Real positions: send a reduce-only market close. Paper positions never
  // touched the exchange, so there's nothing to close — skip straight to P&L.
  if (!paper) {
    // No usable key = no close can be sent, so none is booked (borst 2026-12-26: it used to log one while the position stayed
    // open). The exit is remembered: it goes out as soon as there is a key again.
    const keyData = cache.get(`dead:${address}`) ? null : await tradingKeyOf(address, env);
    if (!keyData) {
      const p = pos.close_progress = pos.close_progress || {};
      p.reason = reason === "KILLED" ? reason : p.reason || reason;
      p.mark = p.mark || (Number.isFinite(decisionPrice) && decisionPrice > 0 ? decisionPrice : pos.current_price);
      p.at ||= Date.now();
      p.why = closeWhy({ dead: true });
    } else {
      closeKey = keyData;
      if (pos.order_pending?.add) await settleAdd(address, pos, keyData);
      let r;
      try { r = await closeOnExchange(address, state, keyData, reason, decisionPrice); } finally { if (keyData.line) keyData.line.rush = false; }
      reason = pos.close_progress.reason;
      if (r.gone) { await clearGone(address, state, config, env, cache, keyData, { wait: reason !== "KILLED" }); return; } // someone else closed it
      if (r.done) {
        closeConfirmed = true;
        closeQty = r.qty;
        closeOrderId = r.orderId;
        closeFill = r.fill;
        // The mark the close was decided on: the monitor's price, else the position's last mark.
        state.live_slip = pushSlip(state.live_slip, slipRecord({ t: Date.now(), symbol: pos.symbol, direction: pos.direction, kind: "close", mark: pos.close_progress.mark, fill: closeFill, orderId: closeOrderId, late }));
        paused = slipCheck(address, state, config);
      }
    }
  }

  // If a real close was attempted but the exchange never confirmed it, DO NOT clear
  // state or log a close — the position is still open. Keep it so the next tick
  // retries; the reconcile self-heal clears it only once the exchange truly shows
  // flat. This is what prevents the unmanaged ghost the user hit (agent shows flat
  // while a live position sits on Orderly unmanaged).
  if (!closeConfirmed) {
    console.warn(`[exec] ${address.slice(0, 10)} close NOT confirmed (reason=${reason}) — keeping position open for retry next tick`);
    await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state)); // what did fill, and the order still being looked for
    return;
  }

  // Closed: the resting backstop goes too (queued for cleanup if the cancel doesn't go through).
  if (!paper) await cancelBackstop(address, state, pos, closeKey);

  // Book the close. PAPER books at the price the exit was DECIDED on — there is no real
  // fill to approximate, and a second mark read only lets the booked price drift from the
  // one that triggered the exit (that drift is how a "TP" row gets recorded red: the
  // monitor can fall back to the last known price, decide TP on it, and then this read
  // succeeds with a worse one). LIVE still re-fetches — there the fresh mark is the best
  // proxy for the price the exchange actually filled at.
  let exitPrice = pos.current_price;
  if (!paper && closeFill?.source === "exchange") {
    exitPrice = closeFill.price; // what the exchange actually filled the close at
  } else if (paper && Number.isFinite(decisionPrice) && decisionPrice > 0) {
    exitPrice = resolveExitPrice({ paper, decisionPrice, fetchedPrice: exitPrice });
  } else {
    try {
      const seen = await getMarkPrice(pos.symbol, env, cache);
      // Live: a number far from the price this exit was decided on is the bad read, not the fill (priceCheck.mjs).
      exitPrice = resolveExitPrice({ paper, decisionPrice, fetchedPrice: !paper && decisionPrice > 0 && !nearPrice(seen, decisionPrice) ? decisionPrice : seen });
    } catch { /* best-effort */ }
  }

  // DCA positions realize P&L against the BLENDED average entry (the honest cost
  // basis after averaging in); single-entry positions use their entry price.
  const entryForPnl = pos.avg_entry ?? pos.entry_price;
  const { pnlPct, pnlUsdc } = computePnl(pos.direction, entryForPnl, exitPrice, closeQty);

  // Part of it was closed by hand before this: that part counts too, from Orderly's own fill (outsideClose.mjs).
  if (closeKey && pos.remaining_qty > dustOf(pos)) {
    const part = pos.remaining_qty, read = await readOutsideClose(state, closeKey, part, CLOSE_TRIES);
    let pnl;
    if (read) {
      const m = computePnl(pos.direction, entryForPnl, read.price, part);
      pnl = m.pnlUsdc;
      await logOutsideClose(address, state, env, { qty: part, read, pnlUsdc: pnl, pnlPct: m.pnlPct, reason: read.liquidated ? LIQUIDATED : OUTSIDE, part: true });
      pos.outside_rows = (pos.outside_rows || 0) + 1;
    } else pnl = (await countUnread(address, state, env, part, [exitPrice])).loss;
    state.daily_pnl = (state.daily_pnl || 0) + pnl;
    pos.partial_pnl = (Number(pos.partial_pnl) || 0) + pnl;
  }

  if (!paper) await clearLeftovers(address, state, env, closeKey, pos);

  // Update daily P&L
  state.daily_pnl = (state.daily_pnl || 0) + pnlUsdc;
  // The circuit breakers' counters (agentGuardrails.mjs): day R, losing streak, pause. Counted on the WHOLE position
  // (scale-out slices included); the pause starts only when the user switched it on. The parity check replays the same rule.
  Object.assign(state, guardAfterClose(state, config, { pnl: pnlUsdc + (Number(pos.partial_pnl) || 0), riskUsd: pos.risk_usd, at: Date.now() }));
  state.current_position = null;
  // The trend exit: after a stop, that side waits for the vote to change; any other way out clears the wait.
  if (pos.turn === true) { if (reason === "SL") state.trend_stop = { symbol: pos.symbol, side: pos.direction, day: dayOf(Date.now()) }; else delete state.trend_stop; }
  // Closed because no stop would rest: the second one in 24h switches the agent off, now that it is flat (autoPause.mjs).
  const forced = !paper && reason === FORCED_CLOSE_REASON;
  if (forced) Object.assign(state, afterForcedClose(state, Date.now()));
  // The cooldown counts from the exit too, as the reconcile path and parity already assume
  // (paperParity: an entry occupies [open, close + 15 min)). It used to count from the entry
  // only, so a stop inside 15 min of the entry allowed an immediate re-entry.
  state.last_trade_time = Date.now();

  const trade = {
    symbol: pos.symbol,
    direction: pos.direction,
    entry_price: entryForPnl,
    exit_price: exitPrice,
    qty: closeQty,
    leverage: pos.leverage ?? null,
    pnl: pnlUsdc,
    pnl_percent: pnlPct,
    reason,
    strategy: pos.strategy ?? null,
    opened_at: new Date(pos.opened_at).toISOString(),
    closed_at: new Date().toISOString(),
  };
  // Orderly order IDs make every record independently auditable against the
  // exchange (anyone can verify the order existed + its fill). Optional columns.
  // If this position scaled out (tp_hits), tag the final row with the same
  // parent_id so the slices + runner read as one position in the ledger.
  const slices = slicesOf(pos), whole = paper && pos.one_row === true && pos.legs?.length > 0, laddered = slices > 0 && !whole;
  // A paper trade that closed in parts under one frozen contract: every close together, as the one trade it is.
  if (whole) Object.assign(trade, oneTrade([...pos.legs, legOf({ px: exitPrice, qty: closeQty, at: trade.closed_at, reason, pct: reason === "TP" ? pos.takeProfits?.at(-1)?.pct : null })],
    pnlUsdc + (Number(pos.partial_pnl) || 0), { entry: entryForPnl, direction: pos.direction }));
  const auditable = {
    ...trade, entry_order_id: pos.order_id ?? null, close_order_id: closeOrderId,
    ...(pos.source_leader ? { source_leader: pos.source_leader } : {}),
    ...(laddered ? { parent_id: `agent_${address.slice(2, 8)}_${pos.opened_at}`, exit_seq: slices + 1 } : {}),
  };

  if (paper) {
    // Paper trades live in state (rides along in the API's state response) so
    // they stay completely separate from the real Supabase track record.
    state.paper_trades = state.paper_trades || [];
    // A fixed-risk position carries the dollars it risked, so the row reads in R (pnl ÷ risk_usd). Paper rows
    // only: the live Supabase row's columns are unchanged. `sl_percent` = the stop distance this trade was
    // managed with (the graded stop for R_CONTRACT), so any row reads in R from its own fill: R = the move ÷
    // sl_percent (app/lib/paperRun.mjs, the /proof/paper page). Record only, 2026-11-12; nothing reads it to trade.
    // `tp_percent`: a single-target position's target, so the tape check can ask whether a TP exit's level
    // actually traded (paperTape.mjs trigger check). A TP ladder has no one level: not stamped. Record only.
    // `entry_avg`: a DCA position's entry_price is the blended average of its adds, a price no single trade
    // printed, so the tape check (lab-api paperTape.mjs) labels it AVERAGED instead of judging it. Record
    // only, 2026-11-13.
    const row = { id: `paper_${Date.now()}`, ...auditable, ...(pos.risk_usd > 0 ? { risk_usd: pos.risk_usd } : {}), ...(Number(pos.slPercent) > 0 ? { sl_percent: Number(pos.slPercent) } : {}), ...(paperTpPercent(pos) ? { tp_percent: paperTpPercent(pos) } : {}), ...(pos.dca ? { entry_avg: true } : {}), ...(pos.fork_of ? { fork_of: pos.fork_of, fork_at: pos.fork_at } : {}), ...(pos.be_tap || pos.halves ? { by_hand: true } : {}) };
    state.paper_trades.unshift(row);
    if (state.paper_trades.length > 50) state.paper_trades.pop(); // keep last 50
    // ⚠️ That pop is why the window is NOT the record. Accrue the LIFETIME aggregate
    // here, once, at close — it cannot be rebuilt from a truncated window later.
    state.paper_agg = accruePaperAgg(state.paper_agg, auditable);
    // The full row, stop and target distances included, so R can be read from the log too. The chain hashes only
    // PAPER_FIELDS (paperLedger.mjs, frozen): the extra fields change no head.
    await appendPaperLog(address, state, env, row);
  } else {
    await logAgentTrade(address, state, env, auditable);
  }

  // One-shot directive: retire it on close so it can never re-enter. By default a
  // directive means "make THIS trade" — so the agent goes idle afterward rather than
  // silently drifting into brain-signal trades the user never asked for. A user who
  // wants the signal bot to keep running sets resumeSignals on the directive.
  await retireFilledOrder(address, state, env, pos.directive_id, reason);

  // Resolve the published feed thesis (if this trade was published on entry).
  // NOT gated by PUBLISH_AGENT_FEED: if an entry was published (has a feed_id),
  // always resolve it to CLOSED on exit — otherwise toggling the publish flag off
  // between entry and close orphans the card as ACTIVE forever (zombie position).
  if (pos.feed_id) {
    try {
      await publishAgentClose(address, env, pos.feed_id, { reason, pnlUsdc, exitPrice });
    } catch (e) {
      console.error(`[exec] ${address.slice(0, 10)} agent feed close failed:`, e.message);
    }
  }

  await env.NEXUS_AGENT.put(`agent:state:${address}`, JSON.stringify(state));
  console.log(`[exec] ${address.slice(0, 10)} ${paper ? "PAPER " : ""}CLOSE ${pos.direction} ${pos.symbol} reason=${reason} pnl=$${pnlUsdc.toFixed(4)}`);

  const tkClose = pos.symbol.replace("PERP_", "").replace("_USDC", "");
  const shown = whole ? trade.pnl : pnlUsdc, sign = shown >= 0 ? "+" : "";
  await notifyTelegram(address, env,
    `${paper ? "📝 <b>[PAPER]</b> " : (pnlUsdc >= 0 ? "✅ " : "🔴 ")}<b>CLOSE ${pos.direction} ${tkClose}</b> · ${reason}\n` +
    `P&L ${sign}$${shown.toFixed(2)} (${sign}${(whole ? trade.pnl_percent : pnlPct).toFixed(2)}%)`);
  if (forced && state.auto_pause) {
    await liveAlert(address, env, `⏸ <b>The agent paused itself</b>\n${state.auto_pause.count} positions in 24 hours had to be closed because no stop would rest on Orderly. It opens nothing until you activate it again in the Lab.`);
  }

  if (paused) await liveAlert(address, env, paused());

  await fireCallback(address, config, env, "CLOSE", {
    symbol: pos.symbol, direction: pos.direction, qty: closeQty, price: exitPrice,
    leverage: pos.leverage, reason, pnl: pnlUsdc, pnlPercent: pnlPct, paper,
  });
}
