// The crash screen's one beacon (rules + exactly what is sent: crashReport.mjs). Fire-and-forget; each distinct crash once a
// tab. Do Not Track and Global Privacy Control turn it off, and it runs only on our own site, never in local dev or CI.
// ON since 2026-12-24 (public/config.js VITE_CRASH_COUNTS "true"), once the privacy page named it. Anything else = nothing sent.
import { crashKey, crashOf } from "./crashReport.mjs";

export const CRASH_FLAG = "VITE_CRASH_COUNTS";
export const CRASH_URL = "https://og.nexustradinglabs.com/crash";
const OUR_HOST = /(^|\.)(nexustradinglabs\.com|nexus-trading-lab\.pages\.dev)$/;

/** win = window (handed in by tests). @returns true when a beacon went out */
export function reportCrash({ chunk, name, stack }, win = globalThis.window) {
  try {
    if (win.__RUNTIME_CONFIG__?.[CRASH_FLAG] !== "true") return false;
    const nav = win.navigator;
    if (!OUR_HOST.test(win.location.hostname) || nav.doNotTrack === "1" || nav.globalPrivacyControl === true) return false;
    const crash = crashOf({ pathname: win.location.pathname, chunk, name, stack });
    const mark = `nx_crash:${crashKey(crash)}`;
    try { if (win.sessionStorage.getItem(mark)) return false; win.sessionStorage.setItem(mark, "1"); } catch { /* storage blocked */ }
    return !!nav.sendBeacon(CRASH_URL, new win.Blob([JSON.stringify(crash)], { type: "text/plain" }));
  } catch { return false; }
}
