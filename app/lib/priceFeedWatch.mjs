// The live price feed's watchdog (borst 2026-12-19). Pure rules; hooks/useAppResumeReconnect.ts runs them every
// WATCH_EVERY_MS while the page is visible. Tested by priceFeedWatch.test.mjs.
//
// Why it exists: the old hook listened for ws.on("message") and called ws.getState() / ws.reconnect(). Orderly's WS
// (@orderly.network/net 3.5.0) emits only "status:change" and has neither method, so no tick was ever recorded: every
// resume after 15 s read as "stale", the pill showed 3 s later on a healthy feed, and its tap reconnected nothing.
// The SDK's own check only closes a silent socket after 2 MINUTES, and only on visibilitychange / online.
//
// Now: the hook listens on the public WebSocket itself (ws.client.public, re-bound when the SDK replaces it). Orderly's
// server pings every 10 s, so a socket silent for NUDGE_AFTER_MS is dead: the watchdog closes it (the SDK reopens and
// re-subscribes) or reopens a closed one, with backoff. The pill shows only once prices have been quiet for
// PILL_AFTER_MS since the page came back into view: a drop the SDK heals on its own never shows it.

export const WATCH_EVERY_MS = 2_000;
/** A closed socket the SDK hasn't reopened within this long gets a reopen from us. */
export const CLOSED_GRACE_MS = 3_000;
/** Orderly's server pings every 10 s: an open socket silent this long is half-dead (a sleeping phone, a network switch). */
export const NUDGE_AFTER_MS = 12_000;
/** The pill: prices quiet this long while the page is in view. */
export const PILL_AFTER_MS = 15_000;
export const NUDGE_BACKOFF_MAX_MS = 30_000;

/** Wait before nudge number n (0-based): 0, 4 s, 8 s, 16 s, 30 s, 30 s … */
export function nudgeBackoff(n) {
  if (!(n > 0)) return 0;
  return Math.min(2_000 * 2 ** n, NUDGE_BACKOFF_MAX_MS);
}

/**
 * One watchdog look.
 * @param {object} s
 * @param {number} s.now
 * @param {number} s.lastMessageAt  last message on the public socket (any socket, ms)
 * @param {number} s.visibleSince   when the page last came into view (quiet time never counts hidden time)
 * @param {number|null} s.readyState WebSocket readyState of ws.client.public; null = no socket yet
 * @param {boolean} s.visible
 * @param {boolean} s.online
 * @param {number} s.lastNudgeAt
 * @param {number} s.nudges         nudges since the last message
 * @returns {{ quietMs: number, pill: boolean, nudge: null | "close" | "reopen" }}
 */
export function feedVerdict(s) {
  const quietMs = Math.max(0, s.now - Math.max(s.lastMessageAt || 0, s.visibleSince || 0));
  if (!s.visible) return { quietMs, pill: false, nudge: null };
  const pill = quietMs >= PILL_AFTER_MS;
  if (!s.online) return { quietMs, pill, nudge: null }; // the SDK and we both wait for "online"
  const due = s.now - (s.lastNudgeAt || 0) >= nudgeBackoff(s.nudges || 0);
  if (!due) return { quietMs, pill, nudge: null };
  const rs = s.readyState;
  if (rs === 3 || rs === null || rs === undefined) {
    return { quietMs, pill, nudge: quietMs >= CLOSED_GRACE_MS ? "reopen" : null };
  }
  // OPEN, CONNECTING or CLOSING and silent past the ping period: close it so the SDK reconnects and re-subscribes.
  return { quietMs, pill, nudge: quietMs >= NUDGE_AFTER_MS ? (rs === 2 ? "reopen" : "close") : null };
}
