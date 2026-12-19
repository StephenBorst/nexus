// ── The Verified X board, as a share card (borst 2026-12-19) ──────────────────────────────────────────────────────
//   GET /og/xboard(.png) → the card (PNG; SVG without .png) that /feed?board=x's link preview points at
//
// Reads exactly what GET /x/leaderboard reads (the cached import index + the bindings, verifiedLeaderboard) and draws it
// through app/lib/xBoardCard.mjs, the view the preview uses too, so the picture and the link never disagree on who
// ranks. Top 5 by rank: #, @handle, closed calls, win %, Net R (green / red: a graded R is money); every other mark ink.
// Never a 500: records or bindings unread = a plain card that claims nothing; nothing ranked = a plain card that says so;
// a PNG failure = the SVG. Public, read-only.
//
// Caching (as /og/xhandle/:handle.png): the URL carries `v` (xBoardCardVersion). A request whose `v` is the board's
// current version is cached a day (the picture can't change without the version changing); any other request (no `v`,
// an old `v`, an unread board) 60 s. index.js's edge cache keys every /og/*.png by its URL.
import { BRAND, moneyColor } from "../../app/lib/brand.mjs";
import { heroLight, heroBrandRow, monoSize } from "./ogCards.mjs";
import { verifiedLeaderboard } from "../../app/lib/xHandle.mjs";
import { xBoardCardModel, xBoardCardVersion } from "../../app/lib/xBoardCard.mjs";
import { cachedImportIndex, readBindings } from "./routes-xhandle.mjs";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const LONG_TTL_S = 86_400;
export const SHORT_TTL_S = 60;
const defaultCache = () => {
  try { return globalThis.caches?.default || null; } catch { return null; }
};

// Columns: rank · handle · closed · win % · Net R (right-aligned numbers).
const COL = { rank: 48, handle: 140, closed: 780, win: 930, net: 1152 };
const ROW_Y0 = 250, ROW_H = 60;

// 1200×630, the record cards' grammar: bone on near-black, a bone top rule, mono type, hairline rules.
export function buildXBoardCardSvg(card, { fontFamily = "'JetBrains Mono'" } = {}) {
  const { bright: BRIGHT, fog: FOG, muted: MUTED, faint: FAINT, border: BORDER, panel: PANEL, canvas: CANVAS, brand: MARK } = BRAND;
  const light = heroLight();
  const sub = card.state === "ranked"
    ? `TOP ${card.rows.length} BY NET R · ${card.ranked} RANKED`
    : card.state === "empty" ? "RANKED BY NET R" : "";
  const head = card.rows.length ? `
  <text x="${COL.rank}" y="${ROW_Y0 - 34}" fill="${FAINT}" font-size="15" letter-spacing="3">RANK</text>
  <text x="${COL.handle}" y="${ROW_Y0 - 34}" fill="${FAINT}" font-size="15" letter-spacing="3">HANDLE</text>
  <text x="${COL.closed}" y="${ROW_Y0 - 34}" fill="${FAINT}" font-size="15" letter-spacing="3" text-anchor="end">CLOSED</text>
  <text x="${COL.win}" y="${ROW_Y0 - 34}" fill="${FAINT}" font-size="15" letter-spacing="3" text-anchor="end">WIN %</text>
  <text x="${COL.net}" y="${ROW_Y0 - 34}" fill="${FAINT}" font-size="15" letter-spacing="3" text-anchor="end">NET R</text>` : "";
  const rows = card.rows.map((r, i) => {
    const y = ROW_Y0 + i * ROW_H + 20;
    const hs = monoSize(r.handle, COL.closed - 120 - COL.handle, 34);
    return `
  <line x1="48" y1="${ROW_Y0 + i * ROW_H - 18}" x2="1152" y2="${ROW_Y0 + i * ROW_H - 18}" stroke="${BORDER}" stroke-width="1"/>
  <text x="${COL.rank}" y="${y}" fill="${MUTED}" font-size="28">${esc(r.rank)}</text>
  <text x="${COL.handle}" y="${y}" fill="${BRIGHT}" font-size="${hs}" font-weight="bold">${esc(r.handle)}</text>
  <text x="${COL.closed}" y="${y}" fill="${FOG}" font-size="28" text-anchor="end">${esc(r.closed)}</text>
  <text x="${COL.win}" y="${y}" fill="${FOG}" font-size="28" text-anchor="end">${esc(r.winRate)}</text>
  <text x="${COL.net}" y="${y}" fill="${moneyColor(r.r)}" font-size="30" font-weight="bold" text-anchor="end">${esc(r.netR)}</text>`;
  }).join("");
  const note = card.note ? `
  <text x="48" y="360" fill="${BRIGHT}" font-size="${monoSize(card.note, 1104, 36)}" font-weight="bold">${esc(card.note)}</text>` : "";
  return `<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">
  <defs><style>text { font-family: ${fontFamily}; }</style>${light.defs}</defs>
  <rect width="1200" height="630" fill="${CANVAS}"/>
  <rect x="16" y="16" width="1168" height="598" fill="${PANEL}" stroke="${BORDER}" stroke-width="1" rx="10"/>
  ${light.body}
  <rect x="16" y="16" width="1168" height="3" fill="${MARK}" rx="1"/>

  ${heroBrandRow(48, 34)}
  <text x="1152" y="54" fill="${MUTED}" font-size="15" letter-spacing="3" text-anchor="end">X LEADERBOARD</text>
  <text x="48" y="140" fill="${BRIGHT}" font-size="52" font-weight="bold">Verified X authors</text>
  <text x="48" y="176" fill="${FOG}" font-size="17" letter-spacing="2">${esc(sub)}</text>
  ${head}
  ${rows}
  ${note}

  <line x1="48" y1="556" x2="1152" y2="556" stroke="${BORDER}" stroke-width="1"/>
  <text x="48" y="590" fill="${MUTED}" font-size="15">${esc(card.footer)}</text>
  <text x="1152" y="590" fill="${FAINT}" font-size="14" text-anchor="end">${esc(card.path)}</text>
</svg>`;
}

/**
 * The board as /x/leaderboard builds it, or null when the records or the bindings can't be read (never a throw).
 * deps.loadBoard(env) replaces the read in tests.
 */
async function loadBoard(env, deps) {
  try {
    if (deps.loadBoard) return await deps.loadBoard(env);
    const index = await cachedImportIndex(env, deps.dataCache === undefined ? defaultCache() : deps.dataCache, deps.waitUntil);
    const doc = await readBindings(env);
    return verifiedLeaderboard(index, doc.handles || {});
  } catch {
    return null;
  }
}

// deps.renderPng(svg) → Uint8Array (index.js supplies resvg + the mono font).
export async function handleXBoardCard(parts, request, env, deps = {}) {
  if (parts[0] !== "og" || parts.length !== 2 || !/^xboard(\.png)?$/i.test(parts[1])) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("method not allowed", { status: 405 });
  const isPng = /\.png$/i.test(parts[1]);
  const asked = new URL(request.url).searchParams.get("v");
  const board = await loadBoard(env, deps);
  const model = xBoardCardModel(board);
  const fresh = model.state !== "unread" && asked != null && asked === xBoardCardVersion(model);
  const cacheControl = `public, max-age=${fresh ? LONG_TTL_S : SHORT_TTL_S}`;
  const svg = buildXBoardCardSvg(model);
  if (isPng && deps.renderPng) {
    try {
      const png = await deps.renderPng(svg);
      return new Response(png, { headers: { "Content-Type": "image/png", "Cache-Control": cacheControl, "Access-Control-Allow-Origin": "*" } });
    } catch (e) {
      console.error("[og xboard PNG] failed, falling back to SVG:", String(e));
    }
  }
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": `public, max-age=${SHORT_TTL_S}`, "Access-Control-Allow-Origin": "*" } });
}
