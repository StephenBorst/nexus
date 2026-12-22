// ── /lab, drawn before the app boots (borst 2026-12-17) ──────────────────────────────────────────────────────────────
// The Lab takes seconds to boot on a phone (Privy-free since Phase 2, but still the Orderly SDK). Its page Function
// (functions/lab/index.js → seoGate.mjs gateLabPage) reads GET /lab/boot (labBoot.mjs) and draws this static copy of
// the Lab's top as a fixed layer OUTSIDE #root (bootLayer.mjs); the Lab page removes it on its first commit. Text only:
// no links, no buttons (nothing to tap that the live page would move), no green or red (nothing here is money). Every
// line is a pre-written string the live Lab prints; this file only escapes and places them. Pure: no fetch, no DOM.
//
// Layout alignment pass (borst 2026-12-18, perf/lab-boot-alignment):
// The static boot layer mirrors the unauthenticated mobile baseline geometry (NexusTicker 25px + header title & mode
// tabs + LabStatusBar minHeight + 14px 14px 88px content padding) so the regime line and first coin rows sit on
// the exact pixel coordinates before and after dismissBootLayer().

import { BRAND } from "./brand.mjs";
import { bootLayerHtml } from "./bootLayer.mjs";
import { STORY_TOTAL } from "./storyWords.mjs";
import { STATUS_BAR_MIN_H } from "./labReserve.mjs";

export const LAB_BOOT_LAYER_ID = "nx-lab-boot";
export const LAB_BOOT_LOADING = "Loading the live Lab…";

const escH = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MONO = "ui-monospace,Menlo,monospace";
const UI = "var(--nx-font-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif)";
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** "as of 14:05 UTC" from the reply's build time, or "" when it isn't a time. */
export function bootAsOf(builtAt) {
  if (!Number.isFinite(builtAt) || builtAt <= 0) return "";
  const d = new Date(builtAt);
  const hh = String(d.getUTCHours()).padStart(2, "0"), mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `as of ${hh}:${mm} UTC`;
}

/** The Active view's head as the Runs pill counts it ("Active · 11 coins"), or the view's own empty line. */
export function activeHead(a) {
  if (!a) return null;
  if (a.count === 0) return a.empty || `${a.label} · nothing open or closed in the last 24h`;
  return `${a.label} · ${plural(a.groupCount, "coin", "coins")}`;
}

/** The layer's HTML, or null when nothing read (the boot screen alone stays). */
export function labBootSnapshotHtml(boot) {
  if (!boot || boot.v !== 1) return null;
  const { regime, story, active } = boot;
  if (!regime && !story && !active) return null;
  const B = BRAND;

  // Exact mobile GroupRow card styling mirroring HeroTable.tsx
  const rows = (active?.groups || []).map((g) => `<div style="padding:10px 12px;border-top:1px solid ${B.border};min-height:44px;box-sizing:border-box">`
    + `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px">`
    + `<span style="font:${UI};font-size:15px;font-weight:600;color:${B.bright};white-space:nowrap">${escH(g.coin)}</span>`
    + `<span style="font:${MONO};font-size:12px;color:${B.muted};white-space:nowrap;text-align:right">${escH(g.stage || "")}</span>`
    + `</div>`
    + (g.reads ? `<div style="margin-top:4px;font:${UI};font-size:13px;line-height:1.4;color:${B.fog}">${escH(g.reads)}</div>` : "")
    + `</div>`).join("");

  const head = activeHead(active);
  const more = active && active.groupCount > (active.groups?.length || 0)
    ? `<div style="padding:10px 12px;border-top:1px solid ${B.border};font-size:12px;color:${B.muted}">+ ${plural(active.groupCount - active.groups.length, "more coin", "more coins")}</div>` : "";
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
    + `<span style="height:34px;line-height:32px;padding:0 13px;border-radius:17px;box-sizing:border-box;font-family:${UI};font-size:13px;font-weight:600;color:${B.bright};background:rgba(255,255,255,0.06);border:1px solid ${B.borderStrong}">Runs</span>`
    + `<span style="height:34px;line-height:32px;padding:0 13px;border-radius:17px;box-sizing:border-box;font-family:${UI};font-size:13px;font-weight:500;color:${B.muted};border:1px solid ${B.border}">Shelf</span>`
    + `<span style="height:34px;line-height:32px;padding:0 13px;border-radius:17px;box-sizing:border-box;font-family:${UI};font-size:13px;font-weight:500;color:${B.muted};border:1px solid ${B.border}">Tools</span>`
    + `</div>`
    + `</div>`
    + `</header>`;

  // 3. LabStatusBar container: its own minHeight (statusBarMinHeight), the story's title, its numbers, then the regime
  const cell = (v, extra) => `<span style="font:500 13px/18px ${MONO};min-width:58px;text-align:right;color:${B.fog};${extra || ""}">${escH(v)}</span>`;
  const th = (v, right) => `<span style="font:11px/16px ${UI};color:${B.muted}${right ? ";text-align:right" : ""}">${v}</span>`;
  const statusBar = `<div style="border-bottom:1px solid ${B.border}">`
    + `<div style="max-width:1400px;margin:0 auto;box-sizing:border-box;padding:8px 14px;min-height:${STATUS_BAR_MIN_H.mobile}px;display:flex;flex-wrap:wrap;align-items:center;align-content:center;justify-content:space-between;gap:6px 12px">`
    + (story ? `<div style="flex:1 1 100%;font:600 14px/20px ${UI};color:${B.bright}">${escH(story.title)}<div style="font:400 12px/16px ${UI};color:${B.muted}">${escH(STORY_TOTAL)}</div></div>`
      + `<div style="display:grid;grid-template-columns:repeat(3,max-content);column-gap:16px;align-items:baseline;font-variant-numeric:tabular-nums">`
      + th("Total") + th("Longs", true) + th("Shorts", true)
      + story.rows.map(([label, l, s]) => `<span style="font:12px/18px ${UI};color:${B.fog}">${escH(label)}</span>${cell(l)}${cell(s)}`).join("")
      + `</div>` : "")
    + (regime ? `<div style="flex:1 1 100%;font:11px/1.5 ${MONO};color:${B.fog}">`
      + `<span>${escH(regime.line)}</span>`
      + (regime.note ? ` <span style="color:${B.muted}">· ${escH(regime.note)}</span>` : "")
      + `</div>` : "")
    + `</div>`
    + `</div>`;

  // 4. Main content wrapper: padding 14px 14px 88px, max-width 1400px
  const mainContent = `<main style="max-width:1400px;margin:0 auto;padding:14px 14px 88px;box-sizing:border-box">`
    + (head ? `<section style="background:rgba(255,255,255,0.015);border:1px solid ${B.border};border-radius:6px;overflow:hidden;box-sizing:border-box">`
      + `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:12px 12px 8px">`
      + `<span style="font-family:${UI};font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${B.fog}">${escH(head)}</span>`
      + `</div>`
      + (rows ? `<div>${rows}</div>` : "") + more
      + `</section>` : "")
    + `<p style="margin:18px 0 0;font-size:12.5px;color:${B.muted};font-family:${UI}">${escH(LAB_BOOT_LOADING)}${asOf ? ` · ${escH(asOf)}` : ""}</p>`
    + `</main>`;

  const inner = tickerBand + headerChrome + statusBar + mainContent;
  return bootLayerHtml(LAB_BOOT_LAYER_ID, inner, { canvas: B.canvas, bright: B.bright });
}
