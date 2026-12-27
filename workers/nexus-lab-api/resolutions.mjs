// ── Call resolution events ──
// A call used to resolve in total silence: the hourly cron stamped gradedOutcome and
// nobody was told. That's the single most engaging moment the product has — "your call
// hit target, +2R, you were right" — and it produced no signal anywhere.
//
// Post → silence is how a social product dies at cold start, so a resolution now fans
// out three ways:
//   1. an in-app notification for the author
//   2. a Telegram DM, if they've linked a chat
//   3. a PUBLIC feed event — free social proof, and the thing that makes an otherwise
//      quiet feed show movement
//
// ⚠️ Dispatch happens only AFTER the wallet's record is successfully written. Notifying
// first would tell someone their call resolved and then lose the stamp on a failed
// put, so the next cron pass would resolve and notify it all over again.
import { appendNotification } from "./shared.mjs";
import { fillEventMessage } from "./callStatus.mjs";
import { readSeriesStrict, putAgain } from "./strictRead.mjs";
import { withLock, LOCK_KEYS, claimOnce } from "./lock.mjs";

export const RESOLVED_FEED_KEY = "resolved:feed";
const MAX_FEED = 60;

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SENT_TTL_S = 90 * 86400;
export const sentKey = (wallet, id, kind) => `callsent:${String(wallet).toLowerCase()}:${id}:${kind}`;

/**
 * Tell one event of one call once, whichever checker gets there and whatever copy of the record it read: a lock claim stops two runs
 * at the same moment, a stored mark stops every later one. Marked before it is sent: a crash in between loses an alert (the call itself
 * is already saved and on its page); the other way round it would be told twice. Returns whether it was told now.
 */
export async function announceOnce(env, wallet, id, kind, send) {
  if (!(await claimOnce(env, LOCK_KEYS.callSent(wallet, id, kind)))) return false;
  const key = sentKey(wallet, id, kind);
  try { if (await env.LAB_STORE.get(key)) return false; } catch { /* unread: the claim above is the guard */ }
  try { await env.LAB_STORE.put(key, String(Date.now()), { expirationTtl: SENT_TTL_S }); } catch (e) { console.error("[resolve] mark not saved", e.message); }
  await send();
  return true;
}

/** appendNotification throws only before anything is sent, so a refused write (KV: one a second per list) is safe to ask again. */
async function noteAgain(env, wallet, note, opts, sleep) {
  try { return await appendNotification(env, wallet, note, opts); }
  catch { await sleep(1100); return appendNotification(env, wallet, note, opts); }
}

const bare = (s) => String(s || "").replace("PERP_", "").replace("_USDC", "");

/**
 * The copy for one resolution. Pure so the wording is testable and identical across
 * the in-app notification, the Telegram DM and the feed entry.
 * @returns {{ won:boolean, r:number, title:string, message:string, telegram:string }}
 */
export function resolutionMessage(t, outcome, r) {
  const won = outcome === "WIN";
  const sym = bare(t?.symbol);
  const dir = String(t?.direction || "").toUpperCase();
  const rTxt = `${r > 0 ? "+" : ""}${Math.round(r * 100) / 100}R`;
  const verb = won ? "hit target" : "stopped out";
  return {
    won,
    r,
    title: won ? "Call hit target" : "Call stopped out",
    // Deliberately plain. The grade is a fact about public price — it needs no
    // celebration on a win and no sympathy on a loss; both read as spin.
    message: `${sym} ${dir} ${verb} — ${rTxt}`,
    telegram: [
      `<b>${won ? "✅" : "✖"} ${sym} ${dir} ${verb}</b>`,
      `${rTxt} · settled from public price`,
      t?.entryPrice ? `entry ${t.entryPrice} · ${won ? "target" : "stop"} ${won ? t.takeProfit1 : t.stopLoss}` : "",
    ].filter(Boolean).join("\n"),
  };
}

/** Public feed entry for a resolved call — what makes the feed show movement. */
export function resolutionFeedEntry(wallet, t, outcome, r) {
  const m = resolutionMessage(t, outcome, r);
  return {
    kind: "RESOLUTION",
    wallet,
    thesisId: t?.id ?? null,
    symbol: bare(t?.symbol),
    direction: t?.direction ?? null,
    outcome,
    r: Math.round(r * 100) / 100,
    message: m.message,
    createdAt: Date.now(),
  };
}

/**
 * Fan out one resolution. Every leg is best-effort and independently guarded: a
 * Telegram outage must not cost the author their in-app notification, and neither may
 * break the grading cron that called us.
 */
export async function notifyResolution(env, wallet, t, outcome, r, { sleep = realSleep } = {}) {
  const m = resolutionMessage(t, outcome, r);

  try {
    await noteAgain(env, String(wallet).toLowerCase(), {
      id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: "call_resolved",
      message: m.message,
      thesisId: t?.id ?? undefined,
      createdAt: Date.now(),
      read: false,
    }, { telegram: false }, sleep); // this fn sends its own richer Telegram DM below
  } catch (e) { console.error("[resolve] notif failed", e.message); }

  try {
    const AGENT_KV = env.NEXUS_AGENT || env.LAB_STORE;
    const chatId = await AGENT_KV.get(`tg:chat:${String(wallet).toLowerCase()}`);
    if (chatId && env.TELEGRAM_TOKEN) {
      const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text: m.telegram, parse_mode: "HTML", disable_web_page_preview: true }),
        signal: AbortSignal.timeout(8000), // a silent Telegram must not hold up the calls after this one
      });
      if (!res.ok) console.error(`[resolve] telegram refused: HTTP ${res.status}`);
    }
  } catch (e) { console.error("[resolve] telegram failed", e.message); }

  try {
    // One writer at a time, one line a call. Unread = left as it is, never started again from nothing.
    await withLock(env, LOCK_KEYS.resolvedFeed(), async () => {
      const list = await readSeriesStrict(env.LAB_STORE, RESOLVED_FEED_KEY);
      if (t?.id != null && list.some((x) => x?.thesisId === t.id && String(x.wallet).toLowerCase() === String(wallet).toLowerCase())) return;
      list.unshift(resolutionFeedEntry(wallet, t, outcome, r));
      await putAgain(env.LAB_STORE, RESOLVED_FEED_KEY, JSON.stringify(list.slice(0, MAX_FEED)), undefined, { sleep });
    }, { ttlMs: 15_000, waitMs: 10_000 });
  } catch (e) { console.error("[resolve] feed failed", e.message); }
}

/**
 * A resting order that filled, or a split call whose TP1 half closed (callStatus.mjs fillEvents):
 * the owner's in-app notification, which also goes to their phone and Telegram. Not a public feed
 * event: the card already shows it. Best-effort, after the record is written, like a resolution.
 */
export async function notifyFillEvent(env, wallet, t, kind, { sleep = realSleep } = {}) {
  const m = fillEventMessage(t, kind);
  try {
    await noteAgain(env, String(wallet).toLowerCase(), {
      id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: m.type,
      message: m.message,
      thesisId: t?.id ?? undefined,
      createdAt: Date.now(),
      read: false,
    }, {}, sleep);
  } catch (e) { console.error("[fill] notif failed", e.message); }
}
