// ── An X handle's record, as a share card (borst 2026-12-19) ─────────────────────────────────────────────────────
//   GET /og/xhandle/:handle(.png) → the card (PNG; SVG without .png) that /feed/x/:handle's link preview points at
//
// Reads exactly what GET /x/handle/:handle reads (the cached import index + the bindings, handleRecord) and draws it
// through app/lib/xHandleCard.mjs, the view the preview's words use too, so the picture and the text never split
// differently: verified = the verified wallet's OWN calls, unverified = labelled community imports, bindings unread =
// neither claimed, nothing imported = a plain card. Net R in green / red (a graded R is money on every card); every other
// mark ink. Never a 500: records unread = a plain card that claims nothing, a PNG failure = the SVG. Public, read-only.
//
// Caching: the URL carries `v` (xHandleCardVersion: state + the numbers). A request whose `v` is the record's current
// version is cached a day (the picture can't change without the version changing); any other request (no `v`, an old
// `v`, an unread record) 60 s, the same as the preview's lookup. index.js's edge cache keys every /og/*.png by its URL.
import { BRAND, moneyColor } from "../../app/lib/brand.mjs";
import { heroLight, heroBrandRow, statusPill, monoSize } from "./ogCards.mjs";
import { normalizeHandle, handleRecord } from "../../app/lib/xHandle.mjs";
import { xHandleView, xHandleCardModel, xHandleCardVersion } from "../../app/lib/xHandleCard.mjs";
import { cachedImportIndex, readBindings } from "./routes-xhandle.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const LONG_TTL_S = 86_400;
export const SHORT_TTL_S = 60;
const defaultCache = () => {
  try { return globalThis.caches?.default || null; } catch { return null; }
};

// 1200×630, the record card's grammar: bone on near-black, a bone top rule, mono type, the status as an outlined pill.
export function buildXHandleCardSvg(card, { fontFamily = "'JetBrains Mono'" } = {}) {
  const { bone: BONE, bright: BRIGHT, fog: FOG, muted: MUTED, faint: FAINT, border: BORDER, panel: PANEL, canvas: CANVAS, brand: MARK } = BRAND;
  const light = heroLight();
  const size = monoSize(card.handle, 1104, 84);
  const pill = card.pill
    ? statusPill(48, 214, card.pill, card.state === "verified" ? BONE : MUTED, 16) : "";
  const colX = [48, 420, 792];
  const body = card.stats
    ? card.stats.map((c, i) => `
  <text x="${colX[i]}" y="332" fill="${FAINT}" font-size="16" letter-spacing="3">${esc(c.label)}</text>
  <text x="${colX[i]}" y="404" fill="${c.tone === "money" ? moneyColor(c.r) : BRIGHT}" font-size="64" font-weight="bold">${esc(c.value)}</text>
  <text x="${colX[i]}" y="442" fill="${FOG}" font-size="19">${esc(c.sub)}</text>`).join("")
    : `
  <text x="48" y="392" fill="${BRIGHT}" font-size="40" font-weight="bold">${esc(card.note)}</text>`;
  const note = card.stats ? `
  <text x="48" y="514" fill="${FOG}" font-size="20">${esc(card.note)}</text>` : "";
  return `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <defs><style>text { font-family: ${fontFamily}; }</style>${light.defs}</defs>
  <rect width="1200" height="630" fill="${CANVAS}"/>
  <rect x="16" y="16" width="1168" height="598" fill="${PANEL}" stroke="${BORDER}" stroke-width="1" rx="10"/>
  ${light.body}
  <rect x="16" y="16" width="1168" height="3" fill="${MARK}" rx="1"/>

  ${heroBrandRow(48, 34)}
  <text x="1152" y="54" fill="${MUTED}" font-size="15" letter-spacing="3" text-anchor="end">X CALL RECORD</text>
  <text x="48" y="${110 + Math.round(size * 0.8)}" fill="${BRIGHT}" font-size="${size}" font-weight="bold">${esc(card.handle)}</text>
  ${pill}

  <line x1="48" y1="282" x2="1152" y2="282" stroke="${BORDER}" stroke-width="1"/>
  ${body}
  ${note}

  <line x1="48" y1="556" x2="1152" y2="556" stroke="${BORDER}" stroke-width="1"/>
  <text x="48" y="590" fill="${MUTED}" font-size="15">${esc(card.footer)}</text>
  <text x="1152" y="590" fill="${FAINT}" font-size="14" text-anchor="end">${esc(card.path)}</text>
</svg>`;
}

/**
 * The handle's record as /x/handle/:handle builds it, or null when the Lab records can't be read (never a throw).
 * deps.loadRecord(env, key) replaces the read in tests.
 */
async function loadView(env, key, deps) {
  try {
    if (deps.loadRecord) return xHandleView(key, await deps.loadRecord(env, key));
    const index = await cachedImportIndex(env, deps.dataCache === undefined ? defaultCache() : deps.dataCache, deps.waitUntil);
    let binding = null, verifiedUnread = false;
    try { binding = (await readBindings(env)).handles?.[key] || null; } catch { verifiedUnread = true; }
    const rec = handleRecord(index, key, binding);
    if (!index.some((r) => r.handle === key)) rec.display = binding?.display || key;
    return xHandleView(key, { ...rec, verifiedUnread });
  } catch {
    return null;
  }
}

// deps.renderPng(svg) → Uint8Array (index.js supplies resvg + the mono font).
export async function handleXHandleCard(parts, request, env, deps = {}) {
  if (parts[0] !== "og" || parts[1] !== "xhandle" || parts.length !== 3) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("method not allowed", { status: 405 });
  const isPng = /\.png$/i.test(parts[2]);
  let raw = parts[2].replace(/\.png$/i, "");
  try { raw = decodeURIComponent(raw); } catch { /* keep */ }
  const h = normalizeHandle(raw);
  if (!h) return new Response("not found", { status: 404, headers: { "Cache-Control": `public, max-age=${SHORT_TTL_S}` } });

  const asked = new URL(request.url).searchParams.get("v");
  const view = await loadView(env, h.key, deps);
  // Records unread = the plain card under the asked name: no numbers, no status claimed, cached briefly.
  const shown = view || xHandleView(h.key, null);
  if (shown.state === "empty") shown.display = h.display;
  const fresh = !!view && asked != null && asked === xHandleCardVersion(view);
  const cacheControl = `public, max-age=${fresh ? LONG_TTL_S : SHORT_TTL_S}`;
  const svg = buildXHandleCardSvg(xHandleCardModel(shown, { recordUnread: !view }));
  if (isPng && deps.renderPng) {
    try {
      const png = await deps.renderPng(svg);
      return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": cacheControl, "Access-Control-Allow-Origin": "*" } });
    } catch (e) {
      console.error("[og xhandle PNG] failed, falling back to SVG:", String(e));
    }
  }
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": `public, max-age=${SHORT_TTL_S}`, "Access-Control-Allow-Origin": "*" } });
}
