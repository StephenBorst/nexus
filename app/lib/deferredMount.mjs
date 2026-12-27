// Phone first load, Phase 1 (borst 2026-12-16): the overlays every page mounts (the copilot, the coin drawer, live
// alerts) used to mount on requestIdleCallback with a 2.5 s timeout. On a slow phone that timer fired while the route was
// still downloading, so ~85 KB gzip of overlay code shared the line with the page's own chunk. Now they wait until the
// page has finished loading (window "load"), no loading spinner is left on screen (dynamic imports don't hold "load"
// back: measured, "load" fired ~1.5 s before the wallet connector's chunk had arrived) and the browser is idle, or until
// someone asks for one of them first.
//
// Early taps are never dropped: an intent event (a coin tap, a Bracket tap, Ask ◆, an "Ask Nexus about this" chip)
// mounts the overlays at once. The coin drawer already picks up a tap parked before it mounted (marketDrawerEvent.mjs);
// the copilot's ask / open is parked here (catchAssistantIntents) and taken once its listener is live.

// The drawer's two event names, copied (not imported: marketDrawerEvent.mjs pulls marketRead.mjs into the entry chunk).
// deferredMount.test.mjs pins them equal to marketDrawerEvent.mjs's MARKET_EVENT / BRACKET_EVENT.
const MARKET_EVENT = "nexus:market";
const BRACKET_EVENT = "nexus:bracket";

export const ASSISTANT_ASK = "nexus:assistant-ask";
export const ASSISTANT_OPEN = "nexus:assistant-open";
/** Events that mean "someone wants an overlay now". */
export const INTENT_EVENTS = Object.freeze([MARKET_EVENT, BRACKET_EVENT, ASSISTANT_ASK, ASSISTANT_OPEN]);
/** After "load", how long the browser may stay busy before we mount anyway. */
export const IDLE_TIMEOUT_MS = 3000;
/** If "load" never fires or a spinner never leaves (a hung request), mount after this long anyway. */
export const LOAD_CAP_MS = 30000;
/** While a route / provider spinner is still on screen, look again this often. */
export const RECHECK_MS = 500;
/** The loading state LoadingSpinner.tsx renders (a route chunk or the wallet connector still on its way). */
export const LOADING_SELECTOR = ".nx-loading";

/**
 * Call `onReady` once: after the page has loaded and gone idle, after LOAD_CAP_MS, or at the first intent event.
 * @param {any} w a window
 * @param {() => void} onReady
 * @param {{ idleTimeoutMs?: number, capMs?: number }} [opts]
 * @returns {() => void} cleanup
 */
export function scheduleDeferredMount(w, onReady, opts = {}) {
  const idleTimeoutMs = opts.idleTimeoutMs ?? IDLE_TIMEOUT_MS;
  const capMs = opts.capMs ?? LOAD_CAP_MS;
  let done = false;
  /** @type {any} */ let idleId = null;
  /** @type {any} */ let idleTimer = null;
  const fire = () => {
    if (done) return;
    done = true;
    cleanup();
    onReady();
  };
  const loading = () => { try { return !!w.document?.querySelector?.(LOADING_SELECTOR); } catch { return false; } };
  const whenIdle = () => {
    idleId = null; idleTimer = null;
    if (done) return;
    if (loading()) { idleTimer = w.setTimeout(afterLoad, RECHECK_MS); return; }
    fire();
  };
  const afterLoad = () => {
    idleTimer = null;
    if (done) return;
    if (typeof w.requestIdleCallback === "function") idleId = w.requestIdleCallback(whenIdle, { timeout: idleTimeoutMs });
    else idleTimer = w.setTimeout(whenIdle, 300);
  };
  const capTimer = w.setTimeout(fire, capMs);
  function cleanup() {
    w.clearTimeout(capTimer);
    if (idleTimer != null) w.clearTimeout(idleTimer);
    if (idleId != null && typeof w.cancelIdleCallback === "function") w.cancelIdleCallback(idleId);
    w.removeEventListener("load", afterLoad);
    for (const t of INTENT_EVENTS) w.removeEventListener(t, fire);
  }
  for (const t of INTENT_EVENTS) w.addEventListener(t, fire);
  if (w.document?.readyState === "complete") afterLoad();
  else w.addEventListener("load", afterLoad);
  return () => { if (!done) { done = true; cleanup(); } };
}

const PARKED = "__nxPendingAssistant";
const LIVE = "__nxAssistantLive";
const CATCHING = "__nxAssistantCatching";

/**
 * Park the copilot's ask / open while its listener isn't live yet (the newest one wins). Installed once per window.
 * @param {any} w
 */
export function catchAssistantIntents(w) {
  if (!w || w[CATCHING]) return;
  w[CATCHING] = true;
  w.addEventListener(ASSISTANT_ASK, (/** @type {any} */ e) => {
    if (w[LIVE]) return;
    const seed = e?.detail?.seed;
    if (typeof seed === "string" && seed) { w[PARKED] = { kind: "seed", seed }; return; }
    const prompt = e?.detail?.prompt;
    if (typeof prompt === "string" && prompt) w[PARKED] = { kind: "ask", prompt };
  });
  w.addEventListener(ASSISTANT_OPEN, () => {
    if (w[LIVE]) return;
    if (!w[PARKED]) w[PARKED] = { kind: "open" };
  });
}

/**
 * The copilot marks its listener live (true on mount, false on unmount) and takes what was parked before it.
 * @param {any} w
 * @param {boolean} live
 * @returns {{ kind: "ask", prompt: string } | { kind: "seed", seed: string } | { kind: "open" } | null} the parked intent (only when going live)
 */
export function assistantLive(w, live) {
  if (!w) return null;
  w[LIVE] = !!live;
  if (!live) return null;
  const p = w[PARKED];
  w[PARKED] = undefined;
  if (p && p.kind === "seed" && typeof p.seed === "string" && p.seed) return { kind: "seed", seed: p.seed };
  if (p && p.kind === "ask" && typeof p.prompt === "string" && p.prompt) return { kind: "ask", prompt: p.prompt };
  if (p && p.kind === "open") return { kind: "open" };
  return null;
}
