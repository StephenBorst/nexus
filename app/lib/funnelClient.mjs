// ── Funnel beacons from the browser ──────────────────────────────────────────────────────────────
// Fire-and-forget, like spotReport.ts: a failed or blocked beacon never slows or breaks a trade, and every call
// is wrapped so it can't throw. What is sent: a step name, a random id kept in this browser, the viewport, and a
// route / surface / source from a fixed list. No wallet address, no key, no order detail. Do Not Track and Global
// Privacy Control turn it off. Rules and enums: app/lib/funnel.mjs; the receiving end: lab-api routes-funnel.mjs.
import { viewportOf, sourceOf } from "./funnel.mjs";

export const FUNNEL_URL = "https://og.nexustradinglabs.com/funnel/event";
const ID_KEY = "nx_fid";
const SESSION_PREFIX = "nxf:";
const ID_RE = /^[a-f0-9]{16,64}$/;

export function newFunnelId(cryptoLike) {
  const b = new Uint8Array(12);
  cryptoLike.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/**
 * env: { local, session, nav, crypto, fetchFn, BlobCtor, search, referrer, width } (search/referrer/width are read at
 * call time, so pass getters in the browser). Returns track(step, detail?) -> true when a beacon went out.
 * Each (step, detail) fires once per browser session; the server dedups per id on top of that.
 */
export function createTracker(env) {
  const funnelId = () => {
    try {
      let id = env.local.getItem(ID_KEY);
      if (!ID_RE.test(id || "")) { id = newFunnelId(env.crypto); env.local.setItem(ID_KEY, id); }
      return id;
    } catch { return null; }
  };
  return function track(step, detail) {
    try {
      const nav = env.nav;
      if (nav && (nav.doNotTrack === "1" || nav.globalPrivacyControl === true)) return false;
      const mark = `${SESSION_PREFIX}${step}:${detail || ""}`;
      try {
        if (env.session.getItem(mark)) return false;
        env.session.setItem(mark, "1");
      } catch { /* storage blocked: the server still dedups per id */ }
      const id = funnelId();
      if (!id) return false;
      const body = { step, id, vp: viewportOf(env.width) };
      if (detail) body.detail = detail;
      if (step === "app_entry") body.src = sourceOf({ srcParam: new URLSearchParams(env.search || "").get("src") || "", referrer: env.referrer || "" });
      const json = JSON.stringify(body);
      let sent = false;
      // text/plain keeps it a "simple" request: no CORS preflight, and sendBeacon survives a page unload.
      if (nav && typeof nav.sendBeacon === "function" && env.BlobCtor) sent = !!nav.sendBeacon(FUNNEL_URL, new env.BlobCtor([json], { type: "text/plain" }));
      if (!sent && env.fetchFn) {
        const p = env.fetchFn(FUNNEL_URL, { method: "POST", headers: { "Content-Type": "text/plain" }, body: json, keepalive: true });
        if (p && typeof p.catch === "function") p.catch(() => {});
        sent = true;
      }
      return sent;
    } catch { return false; }
  };
}

let tracker = null;
/** The app's tracker. Safe anywhere: outside a browser it does nothing. */
export function trackFunnel(step, detail) {
  try {
    if (typeof window === "undefined") return false;
    if (!tracker) {
      tracker = createTracker({
        local: window.localStorage,
        session: window.sessionStorage,
        nav: window.navigator,
        crypto: window.crypto,
        BlobCtor: window.Blob,
        fetchFn: (...a) => window.fetch(...a),
        get search() { return window.location.search; },
        get referrer() { return document.referrer; },
        get width() { return window.innerWidth; },
      });
    }
    return tracker(step, detail);
  } catch { return false; }
}
