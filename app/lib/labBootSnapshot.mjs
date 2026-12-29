// ── /lab, drawn before the app boots (borst 2026-12-17) ──────────────────────────────────────────────────────────────
// The Lab takes seconds to boot on a phone (Privy-free since Phase 2, but still the Orderly SDK). Its page Function
// (functions/lab/index.js → seoGate.mjs gateLabPage) reads GET /lab/boot (labBoot.mjs) and draws this static copy of
// the Lab's top as a fixed layer OUTSIDE #root (bootLayer.mjs); the Lab page removes it on its first commit. Text only:
// no links, no buttons (nothing to tap that the live page would move), no green or red (nothing here is money). Every
// line is a pre-written string the live Lab prints; this file only escapes and places them. Pure: no fetch, no DOM.
//
// Layout alignment pass (borst 2026-12-18, perf/lab-boot-alignment):
// The static boot layer mirrors the unauthenticated mobile baseline geometry (NexusTicker 25px + header title & mode
// tabs + 14px 14px 88px content padding; no story block, borst 2026-12-22) so the first row sits on
// the exact pixel coordinates before and after dismissBootLayer().

import { BRAND } from "./brand.mjs";
import { bootLayerHtml } from "./bootLayer.mjs";

export const LAB_BOOT_LAYER_ID = "nx-lab-boot";
export const LAB_BOOT_LOADING = "Loading the live Lab…";

const escH = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MONO = "ui-monospace,Menlo,monospace";
const UI = "var(--nx-font-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif)";

/** "as of 14:05 UTC" from the reply's build time, or "" when it isn't a time. */
export function bootAsOf(builtAt) {
  if (!Number.isFinite(builtAt) || builtAt <= 0) return "";
  const d = new Date(builtAt);
  const hh = String(d.getUTCHours()).padStart(2, "0"), mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `as of ${hh}:${mm} UTC`;
}

/** The layer's HTML, or null when nothing read (the boot screen alone stays). */
export function labBootSnapshotHtml(boot) {
  if (!boot || boot.v !== 1) return null;
  const { regime, story, styles } = boot; // regime/styles stay in the reply; the one-line bar draws neither
  if (!regime && !story && !styles) return null;
  const B = BRAND;

  const asOf = bootAsOf(boot.builtAt);

  // Structural skeleton matching unauthenticated TheLabPage mobile layout:
  // 1. Live Market Tape placeholder band (25px height, border-bottom 1px solid border)
  const tickerBand = `<div style="height:24px;border-bottom:1px solid ${B.border};box-sizing:border-box"></div>`;

  // 2. Header: Title bar (48px) + Mode tabs row (34px pills + 10px pad = 44px) inside 1400px container
  const headerChrome = `<header style="background:rgba(255,255,255,0.02);border-bottom:1px solid ${B.border}">`
    + `<div style="max-width:1400px;margin:0 auto">`
    + `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 14px 10px;box-sizing:border-box">`
    + `<h1 style="margin:0;font-family:${UI};font-size:17px;font-weight:600;letter-spacing:-0.02em;color:${B.bright};line-height:1.15">The Lab</h1>`
    + `<div style="font:500 10px/1.4 ${MONO};letter-spacing:.2em;text-transform:uppercase;color:${B.fog}">// The Lab</div>`
    + `</div>`
    + `<div style="display:flex;gap:6;padding:0 14px 10px;box-sizing:border-box;overflow:hidden">`
    + `<span style="height:34px;line-height:32px;padding:0 13px;border-radius:17px;box-sizing:border-box;font-family:${UI};font-size:13px;font-weight:600;color:${B.bright};background:rgba(255,255,255,0.06);border:1px solid ${B.borderStrong}">Boards</span>`
    + `<span style="height:34px;line-height:32px;padding:0 13px;border-radius:17px;box-sizing:border-box;font-family:${UI};font-size:13px;font-weight:500;color:${B.muted};border:1px solid ${B.border}">Flow</span>`
    + `<span style="height:34px;line-height:32px;padding:0 13px;border-radius:17px;box-sizing:border-box;font-family:${UI};font-size:13px;font-weight:500;color:${B.muted};border:1px solid ${B.border}">Smart</span>`
    + `<span style="height:34px;line-height:32px;padding:0 13px;border-radius:17px;box-sizing:border-box;font-family:${UI};font-size:13px;font-weight:500;color:${B.muted};border:1px solid ${B.border}">Call</span>`
    + `<span style="height:34px;line-height:32px;padding:0 13px;border-radius:17px;box-sizing:border-box;font-family:${UI};font-size:13px;font-weight:500;color:${B.muted};border:1px solid ${B.border}">Auto</span>`
    + `<span style="height:34px;line-height:32px;padding:0 13px;border-radius:17px;box-sizing:border-box;font-family:${UI};font-size:13px;font-weight:500;color:${B.muted};border:1px solid ${B.border}">More +</span>`
    + `</div>`
    + `</div>`
    + `</header>`;

  // 4. Main content wrapper: padding 14px 14px 88px, max-width 1400px
  const mainContent = `<main class="nx-page" style="max-width:1400px;margin:0 auto;padding:14px 14px 88px;box-sizing:border-box">`
    + `<p style="margin:18px 0 0;font-size:12.5px;color:${B.muted};font-family:${UI}">${escH(LAB_BOOT_LOADING)}${asOf ? ` · ${escH(asOf)}` : ""}</p>`
    + `</main>`;

  const inner = tickerBand + headerChrome + mainContent;
  return bootLayerHtml(LAB_BOOT_LAYER_ID, inner, { canvas: B.canvas, bright: B.bright });
}
