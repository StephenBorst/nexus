// What a crawler gets for a call permalink (/feed/thesis/:wallet/:id), decided at the edge.
//
// The site is a single-page app: every path serves the same index.html with a 200, so a
// call that doesn't exist (or isn't public) came back as a 200 app shell with nothing in it,
// and Google flagged it as a Soft 404 (Search Console, first seen 2026-10-19). The Pages
// Function at functions/feed/thesis/[wallet]/[id].js asks lab-api whether the call is public
// (GET /thesis/:w/:id/meta, the same isPublicCall rule the page and the share card use) and
// turns a definite "not found" into a real 404 + noindex. People still see the page's own
// "This call isn't public, or doesn't exist." screen: the body is the same app.
//
// Fail OPEN: only a 404 from lab-api means missing. A timeout, a 5xx, a 405 or a network error
// serves the page exactly as before (no injected tags).

import { injectCallMeta } from "./callPageMeta.mjs";
import { routeMetaFor, SITE_TITLE, dailyImage } from "./routeMeta.mjs";
import { autopsyView } from "./shadowLane.mjs";
import { paperRunLine, paperRunSnapshotHtml } from "./paperRun.mjs";
import { proofSnapshotHtml } from "./proofSnapshot.mjs";
import { labBootSnapshotHtml } from "./labBootSnapshot.mjs";
import { withBootLayer } from "./bootLayer.mjs";
import { xraySnapshotHtml, xrayAddressFrom } from "./xraySnapshot.mjs";
import { SITE } from "./callPageMeta.mjs";
import { xHandleMeta, xBoardMeta, isXBoardSearch, xHandleLookupUrl, xBoardLookupUrl } from "./xHandleMeta.mjs";
import { traderMeta } from "./traderMeta.mjs";

export const LAB_API = "https://og.nexustradinglabs.com";
export const LOOKUP_TIMEOUT_MS = 2500;

export const ROOT_META = Object.freeze({
  title: "Nexus Trading Labs",
  headline: "Nexus Trading Labs",
  description: "An onchain perps terminal. 30+ trading strategies run here on paper, in public. Every published call is graded from public price.",
  url: "https://trade.nexustradinglabs.com",
  image: "https://trade.nexustradinglabs.com/embed-mini.png?v=2026-12-22",
  type: "website",
  publishedAt: null,
});

export function is1200x630Png(imageUrl) {
  if (!imageUrl || typeof imageUrl !== "string") return false;
  const clean = imageUrl.split("?")[0].toLowerCase();
  if (!clean.endsWith(".png")) return false;
  if (clean.includes("favicon") || clean.includes("icon") || clean.includes("logo") || clean.includes("badge")) {
    return false;
  }
  return (
    clean.includes("embed-mini.png") ||
    clean.includes("/og/") ||
    imageUrl.includes("og.nexustradinglabs.com")
  );
}

export function injectOgDimensions(html, imageUrl) {
  if (!html || !is1200x630Png(imageUrl)) return html;
  let cleanHtml = html.replace(/\s*<meta\s+property="og:image:(?:width|height|type)"[^>]*>/gi, "");
  const dims = `\n    <meta property="og:image:width" content="1200" />\n    <meta property="og:image:height" content="630" />\n    <meta property="og:image:type" content="image/png" />`;
  return cleanHtml.replace(/(<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>)/i, `$1${dims}`);
}

export function thesisLookupUrl(wallet, id) {
  const w = String(wallet || "").trim();
  const i = String(id || "").trim();
  if (!w || !i || w.length > 100 || i.length > 200) return null;
  return `${LAB_API}/thesis/${encodeURIComponent(w)}/${encodeURIComponent(i)}/meta`;
}

// lab-api status → "found" | "missing" | "unknown".
export function lookupVerdict(status) {
  if (status === 404) return "missing";
  if (status >= 200 && status < 300) return "found";
  return "unknown";
}

// The same body (the app), with the status a crawler should see. HTML always revalidates
// (Function responses don't get public/_headers, so set it here).
export function withStatus(res, status, { noindex = false } = {}) {
  const headers = new Headers(res.headers);
  headers.set("Cache-Control", "no-cache");
  if (noindex) headers.set("X-Robots-Tag", "noindex");
  return new Response(res.body, { status, statusText: status === 404 ? "Not Found" : res.statusText, headers });
}

// The whole decision, with fetch injected so it's testable without the network. `loadApp`
// returns the app's HTML (the Function asks the static assets for "/"): with public/404.html in
// place, an unmatched asset path would answer 404, so the Function never relies on the fallback.
// Found → the call's own title / description / grade go into the HTML (callPageMeta.mjs), so a
// search engine reads the call, not the site blurb. A reply without a `meta` (an older lab-api) or
// any failure serves the page exactly as before.
export async function gateThesisPage({ wallet, id, loadApp, fetchImpl = fetch, timeoutMs = LOOKUP_TIMEOUT_MS }) {
  const page = await loadApp();
  const url = thesisLookupUrl(wallet, id);
  if (!url) return withStatus(page, 404, { noindex: true });
  let meta = null;
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (lookupVerdict(r.status) === "missing") return withStatus(page, 404, { noindex: true });
    if (lookupVerdict(r.status) === "found") meta = (await r.json())?.meta || null;
  } catch { /* fail open */ }
  if (!meta || typeof meta.title !== "string") return withStatus(page, 200);
  let html;
  try { html = await page.text(); } catch { return withStatus(page, 200); }
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "no-cache");
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.delete("Content-Length");
  headers.delete("ETag");
  const out = injectOgDimensions(injectCallMeta(html, meta), meta?.image);
  return new Response(out, { status: 200, headers });
}

// An indexed app route (/proof, /lab, …): the same app HTML with that route's own title, description and
// card (routeMeta.mjs), so a crawler or a link preview reads the page, not the site blurb. Pure string
// work on the app's HTML; anything unexpected serves the page exactly as before (fail open).
export async function gateRoutePage({ pathname, loadApp }) {
  const page = await loadApp();
  const meta = routeMetaFor(pathname) || (pathname === "/" || pathname === "" ? ROOT_META : null);
  if (!meta || !page || page.status !== 200) return page;
  let html;
  try { html = await page.clone().text(); } catch { return withStatus(page, 200); }
  const out = injectOgDimensions(injectCallMeta(html, meta), meta?.image);
  if (out === html) return withStatus(page, 200);
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "no-cache");
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.delete("Content-Length");
  headers.delete("ETag");
  return new Response(out, { status: 200, headers });
}

// The app's HTML with `meta` in its head (one set of tags), as a fresh 200. Anything unexpected = the page as it came.
async function withMeta(page, meta) {
  if (!meta || !page || page.status !== 200) return page;
  let html;
  try { html = await page.clone().text(); } catch { return withStatus(page, 200); }
  const out = injectOgDimensions(injectCallMeta(html, meta), meta?.image);
  if (out === html) return withStatus(page, 200);
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "no-cache");
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.delete("Content-Length");
  headers.delete("ETag");
  return new Response(out, { status: 200, headers });
}

// /feed: the route's own meta (no fetch, no wait), or for ?board=x the Verified X board's (xHandleMeta.mjs). The board's
// picture is its own top-5 card (GET /og/xboard.png, versioned) only while GET /x/leaderboard reads with at least one
// author ranked, cached at the edge 60 s (lab-api keeps the index 5 min); empty, a miss, a 4xx/5xx, a slow reply (2.5 s)
// or any error = the site card. The words are the same either way, and the page is always the app: never a 500.
export async function gateFeedPage({ pathname, search = "", loadApp, fetchImpl = fetch, timeoutMs = LOOKUP_TIMEOUT_MS }) {
  if (!isXBoardSearch(search)) return gateRoutePage({ pathname, loadApp });
  const [page, reply] = await Promise.all([loadApp(), (async () => {
    try {
      const r = await fetchImpl(xBoardLookupUrl(LAB_API), { signal: AbortSignal.timeout(timeoutMs), cf: { cacheTtl: 60, cacheEverything: true } });
      return r.status >= 200 && r.status < 300 ? await r.json() : null;
    } catch { return null; } // fail open: the site card
  })()]);
  let meta;
  try { meta = xBoardMeta(search, reply); } catch { meta = xBoardMeta(search, null); }
  return withMeta(page, meta);
}

// /feed/x/:handle: the handle's record in the head (xHandleMeta.mjs) from GET /x/handle/:handle, cached at the edge for
// 60 s (lab-api keeps the index 5 min). Verified = that wallet's own slice; unverified = labelled; nothing imported, a
// miss, a 4xx/5xx, a slow reply (2.5 s) or any error = the plain "@handle on Nexus" card. Never a 404 or a 500: the
// page is the app either way. A path that isn't a handle = the page as it came.
export async function gateXHandlePage({ handle, loadApp, fetchImpl = fetch, timeoutMs = LOOKUP_TIMEOUT_MS }) {
  const page = await loadApp();
  const url = xHandleLookupUrl(LAB_API, handle);
  if (!url) return page;
  let reply = null;
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), cf: { cacheTtl: 60, cacheEverything: true } });
    if (r.status >= 200 && r.status < 300) reply = await r.json();
  } catch { /* fail open: the fallback card */ }
  let meta = null;
  try { meta = xHandleMeta(handle, reply); } catch { meta = xHandleMeta(handle, null); }
  return withMeta(page, meta);
}

// /proof: the route's meta (gateRoutePage) plus a static copy of the page's header in place of the boot screen
// (proofSnapshot.mjs), from GET /calls/pulse cached at the edge for 60 s. An unreadable pulse, a slow one or any
// error = the page with its meta only, exactly as gateRoutePage serves it (fail open).
export async function gateProofPage({ pathname, loadApp, fetchImpl = fetch, timeoutMs = LOOKUP_TIMEOUT_MS }) {
  const page = await gateRoutePage({ pathname, loadApp });
  if (!page || page.status !== 200) return page;
  let snapshot = null;
  try {
    const read = (path) => fetchImpl(`${LAB_API}${path}`, { signal: AbortSignal.timeout(timeoutMs), cf: { cacheTtl: 60, cacheEverything: true } })
      .then((r) => (r.status >= 200 && r.status < 300 ? r.json() : null));
    const [pulse, story] = await Promise.all([read("/calls/pulse"), read("/signals/story").catch(() => null)]);
    snapshot = proofSnapshotHtml(pulse, story);
  } catch { /* fail open */ }
  if (!snapshot) return page;
  let html;
  try { html = await page.clone().text(); } catch { return page; }
  const out = withBootLayer(html, snapshot);
  if (out === html) return page;
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "no-cache");
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.delete("Content-Length");
  headers.delete("ETag");
  return new Response(out, { status: 200, headers });
}

// /lab: the route's meta (gateRoutePage) plus the Lab's top drawn as a fixed layer OUTSIDE #root (labBootSnapshot.mjs,
// bootLayer.mjs), from GET /lab/boot cached at the edge for 60 s; the Lab page removes the layer on its first commit and
// a CSS cap hides it after 30 s. The boot screen inside #root is left as it is. An unreadable reply, a slow one (2.5 s)
// or any error = the page with its meta only, exactly as gateRoutePage serves it (fail open).
export async function gateLabPage({ pathname, loadApp, fetchImpl = fetch, timeoutMs = LOOKUP_TIMEOUT_MS }) {
  const page = await gateRoutePage({ pathname, loadApp });
  if (!page || page.status !== 200) return page;
  let layer = null;
  try {
    const r = await fetchImpl(`${LAB_API}/lab/boot`, { signal: AbortSignal.timeout(timeoutMs), cf: { cacheTtl: 60, cacheEverything: true } });
    if (r.status >= 200 && r.status < 300) layer = labBootSnapshotHtml(await r.json());
  } catch { /* fail open */ }
  if (!layer) return page;
  let html;
  try { html = await page.clone().text(); } catch { return page; }
  const out = withBootLayer(html, layer);
  if (out === html) return page;
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "no-cache");
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.delete("Content-Length");
  headers.delete("ETag");
  return new Response(out, { status: 200, headers });
}

// /analyze: the route's meta (gateRoutePage) plus the X-Ray frame in place of the boot screen (xraySnapshot.mjs):
// the header, and for a shared link (?address=0x…) that wallet with an "analyzing" line. No fetch, so no wait.
// Anything unexpected = the page with its meta only (fail open).
export async function gateAnalyzePage({ pathname, search = "", loadApp }) {
  const page = await gateRoutePage({ pathname, loadApp });
  if (!page || page.status !== 200) return page;
  let html;
  try { html = await page.clone().text(); } catch { return page; }
  const out = withSnapshot(html, xraySnapshotHtml(xrayAddressFrom(search)));
  if (out === html) return page;
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "no-cache");
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.delete("Content-Length");
  headers.delete("ETag");
  return new Response(out, { status: 200, headers });
}

// A cleared read's paper run (/proof/paper/:axis): the live count in the head, so a shared link reads
// "level_reclaim on paper: 5 of 30 trades. 2 TP · 3 SL." A read with no paper wallet = a real 404 (lab-api
// answers 404). Anything else unexpected serves the page as before (fail open).
export function paperRunMeta(axis, run, now = Date.now()) {
  const line = paperRunLine(run);
  if (!line) return null;
  const a = encodeURIComponent(String(axis));
  return {
    title: `${line.replace(/\.$/, "").split(". ")[0]} | ${SITE_TITLE}`,
    headline: line,
    description: `${line} Every trade in R, graded on public price. No dollar P&L until the sample is complete.`,
    url: `${SITE}/proof/paper/${a}`,
    image: dailyImage("https://og.nexustradinglabs.com/og/record.png", now),
    type: "website",
    publishedAt: null,
  };
}

export async function gatePaperRunPage({ axis, loadApp, fetchImpl = fetch, timeoutMs = LOOKUP_TIMEOUT_MS }) {
  const page = await loadApp();
  const a = String(axis || "").trim();
  if (!a || a.length > 64) return withStatus(page, 404, { noindex: true });
  let meta = null, run = null;
  try {
    // Cached at the edge for 60 s (the route's own max-age), so the HTML rarely waits on lab-api.
    const r = await fetchImpl(`${LAB_API}/signals/paper-run/${encodeURIComponent(a)}`, { signal: AbortSignal.timeout(timeoutMs), cf: { cacheTtl: 60, cacheEverything: true } });
    if (r.status === 404) return withStatus(page, 404, { noindex: true });
    if (r.status >= 200 && r.status < 300) { const d = await r.json(); if (d?.ok) { meta = paperRunMeta(a, d); run = d; } }
  } catch { /* fail open */ }
  if (!meta || !page || page.status !== 200) return withStatus(page, page?.status === 200 ? 200 : page.status);
  let html;
  try { html = await page.text(); } catch { return withStatus(page, 200); }
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "no-cache");
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.delete("Content-Length");
  headers.delete("ETag");
  const out = withSnapshot(injectOgDimensions(injectCallMeta(html, meta), meta?.image), paperRunSnapshotHtml(run));
  return new Response(out, { status: 200, headers });
}

// A read's autopsy (/proof/paper/:axis/autopsy, autopsy-rules.md §5): what its 30 judged paper trades looked like. The
// head says only what the page's own first line says (the words come from autopsyView, one source): the recorded
// verdict as a fact, never a prediction, plus "a description, not a result". No autopsy yet = a real 404 + noindex
// (the people-facing page still shows its "No autopsy yet" line: same app body). Fail open on anything else.
export function autopsyMeta(axis, reply, now = Date.now()) {
  const v = autopsyView(reply);
  if (v.state !== "ok") return null;
  const a = encodeURIComponent(String(axis));
  const description = `${v.name}: ${v.kicker ? `${v.kicker}. ` : ""}${v.note}`;
  return {
    title: `${v.title} | ${SITE_TITLE}`,
    headline: v.title,
    description,
    url: `${SITE}/proof/paper/${a}/autopsy`,
    image: dailyImage("https://og.nexustradinglabs.com/og/record.png", now),
    type: "website",
    publishedAt: null,
  };
}

export async function gateAutopsyPage({ axis, loadApp, fetchImpl = fetch, timeoutMs = LOOKUP_TIMEOUT_MS, now = Date.now() }) {
  const page = await loadApp();
  const a = String(axis || "").trim();
  if (!a || a.length > 64) return withStatus(page, 404, { noindex: true });
  let meta = null;
  try {
    const r = await fetchImpl(`${LAB_API}/autopsy/${encodeURIComponent(a)}`, { signal: AbortSignal.timeout(timeoutMs), cf: { cacheTtl: 60, cacheEverything: true } });
    if (r.status === 404 || r.status === 400) return withStatus(page, 404, { noindex: true });
    if (r.status >= 200 && r.status < 300) meta = autopsyMeta(a, { status: r.status, body: await r.json() }, now);
  } catch { /* fail open */ }
  if (!meta || !page || page.status !== 200) return withStatus(page, page?.status === 200 ? 200 : page.status);
  let html;
  try { html = await page.text(); } catch { return withStatus(page, 200); }
  const headers = new Headers(page.headers);
  headers.set("Cache-Control", "no-cache");
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.delete("Content-Length");
  headers.delete("ETag");
  const out = injectOgDimensions(injectCallMeta(html, meta), meta?.image);
  return new Response(out, { status: 200, headers });
}

// The boot screen inside #root (index.html: `<div id="root"><div class="nx-boot" …>…</div></div>`) swapped for
// a static snapshot of the page. No boot screen in the expected shape = the HTML unchanged.
const BOOT = /<div id="root">\s*<div class="nx-boot"[\s\S]*?<div class="nx-boot-sub">[^<]*<\/div>\s*<\/div>\s*<\/div>/;
export function withSnapshot(html, snapshot) {
  if (!snapshot || !BOOT.test(html)) return html;
  return html.replace(BOOT, () => `<div id="root">${snapshot}</div>`);
}

// /feed/trader/:wallet: the profile's own head (traderMeta.mjs), no fetch, no stats claimed.
// A param that isn't a wallet = the page as it came. Never a 404 or a 500.
export async function gateTraderPage({ wallet, loadApp }) {
  const page = await loadApp();
  let meta = null;
  try { meta = traderMeta(wallet); } catch { meta = null; }
  if (!meta) return page;
  return withMeta(page, meta);
}
