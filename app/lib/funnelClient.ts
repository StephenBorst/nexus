// ── Funnel client: one fire-and-forget beacon per funnel step (borst 2026-12-19) ──────────────────────────────────────
// Rules (what an event may carry, per-session de-duplication): app/lib/funnel.mjs. Receiver: lab-api POST /funnel/event.
// Never blocks, never throws, never reads or sends a wallet address, IP or order details: a step name, mobile|desktop, a
// random id that lives in this tab's sessionStorage, and one small tag. sendBeacon first, a keepalive fetch if the browser
// refuses; a failed send is simply lost (like reportSpotFill).
import { claimStep, deviceOf, sourceOf } from "./funnel.mjs";

const ENDPOINT = "https://og.nexustradinglabs.com/funnel/event";
const SESSION_KEY = "ntl_fn_v1";
const FIRST_ORDER_KEY = "ntl_fn_first_order"; // "first" = once per browser, ever

export type FunnelStep = "landing_cta_click" | "app_entry" | "wallet_connected" | "orderly_key_enabled" | "first_order_submitted";
export type FunnelExtra = { route?: string; surface?: "perp" | "spot" | "agent_live" };

let memSession: string | null = null; // storage-less browsers (private mode): de-dupe within this page load at least

function newSid(): string {
  try {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  } catch {
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

function send(body: string): void {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function" && navigator.sendBeacon(ENDPOINT, new Blob([body], { type: "text/plain" }))) return;
    // text/plain keeps it a simple request: no CORS preflight to wait on
    void fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain" }, body, keepalive: true }).catch(() => {});
  } catch { /* analytics never touches the app */ }
}

/** Fire a funnel step once per session (first_order_submitted: once per browser). Safe to call from anywhere, any number of times. */
export function trackFunnel(step: FunnelStep, extra: FunnelExtra = {}): void {
  try {
    if (typeof window === "undefined") return;
    if (step === "first_order_submitted") {
      try { if (localStorage.getItem(FIRST_ORDER_KEY)) return; } catch { /* no storage: the session claim below still holds */ }
    }
    let raw: string | null = memSession;
    try { raw = sessionStorage.getItem(SESSION_KEY) ?? memSession; } catch { /* private mode: page memory */ }
    const claim = claimStep(raw, step, {
      newSid,
      srcNow: () => sourceOf({
        srcParam: new URLSearchParams(window.location.search).get("src") || "",
        referrer: document.referrer || "",
        selfHost: window.location.hostname,
      }),
    });
    memSession = claim.next;
    try { sessionStorage.setItem(SESSION_KEY, claim.next); } catch { /* ignore */ }
    if (!claim.fresh) return;
    if (step === "first_order_submitted") { try { localStorage.setItem(FIRST_ORDER_KEY, "1"); } catch { /* ignore */ } }
    const body: Record<string, string> = { step, device: deviceOf(window.innerWidth), sid: claim.sid };
    if (step === "app_entry") { if (extra.route) body.route = extra.route; if (claim.src) body.src = claim.src; }
    if (step === "first_order_submitted" && extra.surface) body.surface = extra.surface;
    send(JSON.stringify(body));
  } catch { /* analytics never touches the app */ }
}
