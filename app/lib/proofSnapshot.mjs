// ── /proof, written into the HTML before the app boots ─────────────────────────────────────────────
// The app takes seconds to boot on a phone (the Orderly SDK); until then the HTML's boot screen is all anyone
// sees. The page's Function (functions/proof/index.js → seoGate.mjs gateProofPage) reads GET /calls/pulse
// (routes-pulse.mjs: the scoreboard's own headline, the cleared reads' paper counts, the week's call counts)
// plus GET /signals/story (the market story, marketStory.mjs)
// and draws a fixed layer outside #root (bootLayerHtml). React dismisses it on mount (dismissBootLayer).
//
// Same rules as the live header (FeaturedLead.tsx): the story leads (its finished strings, in ink here); an unread
// story leaves the claim as the headline. The claim is COMPUTED (proofHeadline, served
// by the pulse; an unread or stale board = `headline: null` = the no-claim default), paper = a COUNT, never a
// P&L. People and our engine callers counted apart, never blended. No green or red: nothing here is money.
// Pure: no fetch, no DOM. Zero links or buttons inside the static layer.

import { bootLayerHtml } from "./bootLayer.mjs";
import { clearedSignals } from "./signalProgress.mjs";
import { BRAND } from "./brand.mjs";
import { HEADLINE_DEFAULT, PROOF_BAR_LINE, paperGateLine } from "./proofCopy.mjs";
import { paperLine } from "./signalProgress.mjs";

export const PROOF_BOOT_LAYER_ID = "nx-proof-boot";

const escH = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const count = (n) => (Number.isInteger(n) && n >= 0 ? n : null);
const calls = (n) => `${n} ${n === 1 ? "call" : "calls"}`;

/** The week's call counts in one line, people and engines apart; null when either side is unread. */
export function pulseCountsLine(pulse) {
  const pg = count(pulse?.gradedWeek), po = count(pulse?.open);
  const eg = count(pulse?.engines?.gradedWeek), eo = count(pulse?.engines?.open);
  if (pg == null || po == null || eg == null || eo == null) return null;
  const days = count(pulse?.windowDays) || 7;
  return `Last ${days} days: ${calls(pg)} graded from people, ${eg} from our engine callers. Open now: ${po} from people, ${eo} from engines.`;
}

/** The static header as a fixed boot layer, or null for an unreadable pulse (the boot screen stays). */
export function proofSnapshotHtml(pulse, _story = null) {
  if (!pulse || pulse.ok !== true) return null;
  const B = BRAND;
  const h = pulse.headline && typeof pulse.headline.title === "string" ? pulse.headline : HEADLINE_DEFAULT;
  // Paper progress only beside a claim the headline makes (FeaturedLead shows it only for a cleared headline).
  // Zero links/buttons inside the static layer.
  const signals = clearedSignals(pulse);
  const progress = signals.map((p) => `<p style="margin:12px 0 0;font-size:14px;line-height:1.5;max-width:640px">${escH(paperLine(p))} `
    + `<span style="color:${B.fog}">${escH(paperGateLine(count(p.paper?.target) || 30))}</span>`
    + `</p>`).join("");
  const counts = pulseCountsLine(pulse);
  const top = `<h1 style="margin:0;font-size:28px;font-weight:600;letter-spacing:-.02em;line-height:1.15;max-width:760px">Strategies, on paper, in public</h1>`
    + (h.cleared ? `<p style="margin:6px 0 0;font-size:13px;line-height:1.5;color:${B.fog}">${escH(`${h.title} ${h.sub}`)}</p>` : "");
  const inner = `<div class="nx-proof-snapshot" style="min-height:100vh;background:${B.canvas};color:${B.bright};font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">`
    + `<main style="max-width:920px;margin:0 auto;padding:28px 16px 48px">`
    + `<div style="font:500 10px/1.4 ui-monospace,Menlo,monospace;letter-spacing:.2em;text-transform:uppercase;color:${B.fog};margin-bottom:12px">The proof</div>`
    + top
    + progress
    + `<p style="margin:14px 0 0;font-size:15px;line-height:1.55;color:${B.fog};max-width:640px">${escH(PROOF_BAR_LINE)}</p>`
    + (counts ? `<p style="margin:18px 0 0;padding-top:14px;border-top:1px solid ${B.border};font:12.5px/1.6 ui-monospace,Menlo,monospace;color:${B.fog};max-width:640px">${escH(counts)}</p>` : "")
    + `<p style="margin:16px 0 0;font-size:12.5px;color:${B.muted}">Graded from public Orderly price. Loading the full record…</p>`
    + `</main></div>`;
  return bootLayerHtml(PROOF_BOOT_LAYER_ID, inner, { canvas: B.canvas, bright: B.bright });
}
