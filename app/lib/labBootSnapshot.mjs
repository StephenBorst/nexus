// ── /lab, drawn before the app boots (borst 2026-12-17) ──────────────────────────────────────────────────────────────
// The Lab takes seconds to boot on a phone (Privy-free since Phase 2, but still the Orderly SDK). Its page Function
// (functions/lab/index.js → seoGate.mjs gateLabPage) reads GET /lab/boot (labBoot.mjs) and draws this static copy of
// the Lab's top as a fixed layer OUTSIDE #root (bootLayer.mjs); the Lab page removes it on its first commit. Text only:
// no links, no buttons (nothing to tap that the live page would move), no green or red (nothing here is money). Every
// line is a pre-written string the live Lab prints; this file only escapes and places them. Pure: no fetch, no DOM.

import { BRAND } from "./brand.mjs";
import { bootLayerHtml } from "./bootLayer.mjs";

export const LAB_BOOT_LAYER_ID = "nx-lab-boot";
export const LAB_BOOT_LOADING = "Loading the live Lab…";

const escH = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MONO = "ui-monospace,Menlo,monospace";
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
  const { regime, status, active } = boot;
  if (!regime && !status && !active) return null;
  const B = BRAND;
  const cell = `padding:7px 10px 7px 0;border-top:1px solid ${B.border};vertical-align:top`;
  const rows = (active?.groups || []).map((g) => `<tr>`
    + `<td style="${cell};font:600 13px/1.4 ${MONO};color:${B.bright};white-space:nowrap">${escH(g.coin)}</td>`
    + `<td style="${cell};font-size:13px;line-height:1.4;color:${B.fog}">${escH(g.reads || "")}</td>`
    + `<td style="${cell};font:12px/1.4 ${MONO};color:${B.muted};white-space:nowrap;text-align:right">${escH(g.stage || "")}</td>`
    + `</tr>`).join("");
  const head = activeHead(active);
  const more = active && active.groupCount > (active.groups?.length || 0)
    ? `<p style="margin:8px 0 0;font-size:12px;color:${B.muted}">+ ${plural(active.groupCount - active.groups.length, "more coin", "more coins")}</p>` : "";
  const asOf = bootAsOf(boot.builtAt);
  const inner = `<main style="max-width:920px;margin:0 auto;padding:20px 16px 32px">`
    + `<div style="font:500 10px/1.4 ${MONO};letter-spacing:.2em;text-transform:uppercase;color:${B.fog};margin-bottom:10px">// The Lab</div>`
    + (regime ? `<p style="margin:0;font:12.5px/1.5 ${MONO};color:${B.fog}">${escH(regime.line)}`
      + (regime.note ? ` <span style="color:${B.muted}">· ${escH(regime.note)}</span>` : "") + `</p>` : "")
    + (status ? `<p style="margin:8px 0 0;font:13px/1.5 ${MONO};color:${B.bright}">${escH(status.line)}</p>` : "")
    + (head ? `<div style="margin:18px 0 0"><div style="font:500 10px/1.4 ${MONO};letter-spacing:.14em;text-transform:uppercase;color:${B.fog};margin-bottom:6px">${escH(head)}</div>`
      + (rows ? `<table style="width:100%;border-collapse:collapse">${rows}</table>` : "") + more + `</div>` : "")
    + `<p style="margin:18px 0 0;font-size:12.5px;color:${B.muted}">${escH(LAB_BOOT_LOADING)}${asOf ? ` · ${escH(asOf)}` : ""}</p>`
    + `</main>`;
  return bootLayerHtml(LAB_BOOT_LAYER_ID, inner, { canvas: B.canvas, bright: B.bright });
}
