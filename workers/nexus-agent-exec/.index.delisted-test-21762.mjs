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
import { recordFunnelEvent } from "../nexus-lab-api/funnelStore.mjs";
import { liveFunnelId } from "../../app/lib/funnel.mjs";
import * as ed from "@noble/ed25519";
import bs58 from "bs58";
import { accruePaperAgg } from "../../app/lib/paperStats.mjs";
import { nextPaperHead, paperSeqKey, GENESIS_HEAD } from "../../app/lib/paperLedger.mjs";
import { runKill } from "./killSwitch.mjs";
import { delistedNow, nextDelist, delistConfirmed, refusedRead } from "./delisted.mjs";
import { backstopWanted, backstopTrigger, backstopOrder, algoOrderIdFrom, cancelPath, backstopHit, sweepStaleBackstops, restingListPath, restingBackstop, BACKSTOP_MAX_TRIES, BACKSTOP_MULT } from "./backstop.mjs";
import { resolveKeyRecord, keyHoldRefusal, keyAlertDue, keyAlertText, isKeyPointer } from "./agentKey.mjs";
import { LIVE_HALT_KEY, parseLiveHalt, HALT_READ_FAILED, haltBlocksEntry } from "../../app/lib/liveHalt.mjs";
import { evaluateAgentGuardrails, capHold, holdUpdate, guardAfterClose } from "../../app/lib/agentGuardrails.mjs";
// Live slippage: each exchange-confirmed fill vs the mark it was decided on (state.live_slip, record only).
import { slipRecord, pushSlip } from "../../app/lib/slippage.mjs";
import { usesGradedExit, gradedContractOf, gradedExitRefusal, gradedExitLevelsFromHourly, GRADED_EXIT_LOOKBACK_H } from "../../app/lib/gradedExit.mjs";
import { usesRiskSizing, riskSizingRefusal, riskSizedMargin, riskTaken } from "../../app/lib/riskSizing.mjs";
import { parseLiveLift, liveLifted, liveLiftNote, liftedSignalRefusal, LIVE_LIFT_VAR } from "../../app/lib/liveLift.mjs";
import { isHousePaper } from "../../app/lib/housePaper.mjs";
import { snapQty, shouldResetDaily, entryCapBlocked, computePnl, agentThesisLevels, agentCloseStatus, volScaledLevels, evaluateExit, normTakeProfits, dcaUnitMargin, nextSafetyOrder, blendAvg, breakevenArmed, resolveExitPrice, directiveExpired, directiveShouldFill, directiveLevels, volScaledCapital, realizedVolPct, selectCopySignal, AUTOCOPY_MAX_LEADERS, twapDueSlices, twapProgress, twapSliceFailed, brainSignalKey, alreadyTradedSignal, portfolioDeltaCheck, buildCallbackPayload, exchangePositionQty, exchangePositionRows, fillPriceFrom } from "./logic.mjs";

const ORDERLY_API = "https://api-evm.orderly.org";
const COOLDOWN_MS = 15 * 60 * 1000; // 15 min between trades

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
async function notifyTelegram(address, env, text) {
  if (!env.TELEGRAM_TOKEN) return;
  try {
    const chatId = await env.NEXUS_AGENT.get(`tg:chat:${address}`);
    if (!chatId) return;
    await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
    });
  } catch (e) { console.error(`[exec] ${address.slice(0, 10)} tg notify failed:`, e.message); }
}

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
  if (!url || !secret) return;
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
const keyIo = (address, env) => ({ address, kv: env.NEXUS_AGENT, decrypt: (sealed) => decryptTradingKey(sealed, env) });

// The price a live market order actually filled at (logic.mjs fillPriceFrom), read right after the
// order: once now, once more ~0.5 s later if Orderly hasn't reported the fill yet. Never throws; an
// unreadable answer books the fallback (the mark) tagged source "mark".
async function readFill(keyData, orderId, fallback) {
  if (!orderId) return { price: fallback, source: "mark" };
  for (let i = 0; i < 2; i++) {
    try {
      const f = fillPriceFrom(await orderlyRequest(keyData, "GET", `/v1/order/${orderId}`), fallback);
      if (f.source === "exchange") return f;
    } catch { /* fall through */ }
    if (i === 0) await new Promise((r) => setTimeout(r, 500));
  }
  return { price: fallback, source: "mark" };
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
async function orderlyRequest(keyData, method, path, body = null) {
  const bodyStr = body ? JSON.stringify(body) : "";
  const secret = keyData.tradingKey.replace(/^ed25519:/, "");
  const privKey = bs58.decode(secret);
  const pubKeyBytes = await ed.getPublicKeyAsync(privKey);
  const orderlyKey = `ed25519:${bs58.encode(pubKeyBytes)}`;

  // Orderly expects application/json for POST/PUT bodies and
  // application/x-www-form-urlencoded for GET (per Handoff 012).
  // DELETE (cancel an algo order, params in the query) is form-encoded too, as the SDK sends it.
  const contentType = method === "GET" || method === "DELETE"
    ? "application/x-www-form-urlencoded"
    : "application/json";

  // Retry the Cloudflare 403 bot-challenge a couple of times, RE-SIGNING each attempt
  // (the signature is bound to a fresh timestamp — a reused stale one is rejected).
  // Browser headers clear the challenge; the retry rides out a transient one.
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const timestamp = Date.now().toString();
    const message = `${timestamp}${method}${path}${bodyStr}`;
    const sig = await ed.signAsync(new TextEncoder().encode(message), privKey);
    const signature = btoa(String.f