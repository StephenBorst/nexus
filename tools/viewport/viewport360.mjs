#!/usr/bin/env node
// 360px mobile viewport gate. Loads each route of the BUILT app (build/client) in headless Chromium at 360×800 and
// fails if the page scrolls sideways or the app throws / logs an error. Rules + the allowed noise: viewportRules.mjs.
//
//   yarn build                                         # or: yarn vite build
//   NODE_PATH=$(npm root -g) node tools/viewport/viewport360.mjs            # all 7 routes
//   NODE_PATH=$(npm root -g) node tools/viewport/viewport360.mjs /lab /feed # some
//   … --dir build/client --shots <dir>                 # also save a screenshot per route
//
// Playwright is not a repo dependency (no lockfile churn): it resolves through NODE_PATH, the pre-installed global
// copy in cloud sessions, `npm i -g playwright` + `npx playwright install chromium` in CI (.github/workflows/viewport-360.yml).
// Offline by design: every request that isn't the local build is aborted (see viewportRules.mjs).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { ROUTES, VIEWPORT, isLocal, routeVerdict, barVerdict, headerVerdict, deadGapFor, BAR_EXTRA_ROUTES } from "./viewportRules.mjs";

const require = createRequire(import.meta.url);
const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const dir = path.resolve(flag("--dir") || "build/client");
const shots = flag("--shots");
const routes = argv.length ? argv : ROUTES;

const SETTLE_MS = 2500;      // after the route's content is up: lazy panels, deferred mounts, fonts
const READY_MAX_MS = 20000;  // the route must be drawn by then

if (!fs.existsSync(path.join(dir, "index.html"))) {
  console.error(`No build at ${dir}. Run \`yarn build\` first.`);
  process.exit(2);
}

let chromium;
try { ({ chromium } = require("playwright")); } catch {
  console.error("Playwright not found. Run with NODE_PATH=$(npm root -g), or `npm i -g playwright && npx playwright install chromium`.");
  process.exit(2);
}

// Static server for build/client with the SPA fallback _redirects gives every app route.
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".woff": "font/woff", ".ico": "image/x-icon",
  ".webp": "image/webp", ".wasm": "application/wasm", ".txt": "text/plain", ".xml": "application/xml" };
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split("?")[0]); } catch { p = "/"; }
  let f = path.join(dir, p);
  if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dir, "index.html");
  res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const results = [];
const barResults = [];
try {
  for (const route of routes) results.push(await checkRoute(route));
  // Phone bottom nav: present and right at 360 (and with a forced 34px inset) on every route; absent at 768 and 1280.
  for (const route of [...routes, ...BAR_EXTRA_ROUTES.filter((r) => !routes.includes(r))]) barResults.push(await checkBar(route));
  barResults.push(await checkBarUnderDisclaimer("/lab"));
  barResults.push(await checkMenuDrawer("/lab"));
  for (const w of [768, 1280]) barResults.push(await checkBarAbsent(w, routes[0]));
} finally {
  await browser.close();
  server.close();
}

let failed = 0;
for (const r of results) {
  if (r.ok) { console.log(`PASS ${r.route}  (scrollWidth ${r.widths.join(" / ")})`); continue; }
  failed++;
  console.log(`FAIL ${r.route}`);
  for (const p of r.problems) console.log(`     - ${p}`);
}
console.log(`\n${results.length - failed} of ${results.length} routes pass at ${VIEWPORT.width}×${VIEWPORT.height}.`);
let barFailed = 0;
for (const r of barResults) {
  if (r.ok) { console.log(`PASS ${r.route}`); continue; }
  barFailed++;
  console.log(`FAIL ${r.route}`);
  for (const p of r.problems) console.log(`     - ${p}`);
}
console.log(`${barResults.length - barFailed} of ${barResults.length} bottom nav checks pass.`);
process.exit(failed || barFailed ? 1 : 0);

async function checkRoute(route) {
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
    serviceWorkers: "block" });
  const page = await ctx.newPage();
  const pageErrors = [], consoleErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e && (e.stack || e.message) || String(e)));
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  await ctx.route("**/*", (r) => (isLocal(r.request().url(), origin) ? r.continue() : r.abort("internetdisconnected")));
  await ctx.routeWebSocket(/.*/, (ws) => ws.close());

  const samples = [], widths = [];
  let loadError = null, offenders = [];
  try {
    await page.goto(origin + route, { waitUntil: "load", timeout: READY_MAX_MS });
    // Drawn = React replaced the boot screen and no full-page spinner is up (the wallet-connector Suspense).
    await page.waitForFunction(() => {
      const root = document.getElementById("root");
      return root && root.children.length > 0 && !document.querySelector("#root .nx-loading");
    }, null, { timeout: READY_MAX_MS }).catch(() => { loadError = `not drawn within ${READY_MAX_MS / 1000}s`; });
    await page.waitForTimeout(SETTLE_MS);
    samples.push({ at: "after load", ...(await measure(page)) });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(1500);
    samples.push({ at: "scrolled to the bottom", ...(await measure(page)) });
    if (samples.some((s) => s.scrollWidth > s.clientWidth)) offenders = await page.evaluate(findOffenders);
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: path.join(shots, (route.replace(/\W+/g, "_") || "_root") + ".png"), fullPage: true });
    }
  } catch (e) {
    loadError = loadError || (e && e.message) || String(e);
  }
  for (const s of samples) widths.push(s.scrollWidth);
  await ctx.close();
  return { ...routeVerdict({ route, samples, pageErrors, consoleErrors, offenders, loadError }), widths };
}

function measure(page) {
  return page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }));
}

// Runs in the page: the outermost elements whose box ends past the right edge and that no ancestor clips sideways.
function findOffenders() {
  const cw = document.documentElement.clientWidth;
  const clips = (el) => /(hidden|clip|auto|scroll)/.test(getComputedStyle(el).overflowX);
  const label = (el) => el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") +
    (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : "");
  const pathOf = (el) => { const out = []; for (let n = el; n && n !== document.body && out.length < 4; n = n.parentElement) out.unshift(label(n)); return out.join(" > "); };
  const past = new Set();
  for (const el of document.body.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.right <= cw + 0.5) continue;
    let clipped = false;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) if (clips(a)) { clipped = true; break; }
    if (!clipped && getComputedStyle(el).position !== "fixed") past.add(el);
  }
  return [...past]
    .filter((el) => !past.has(el.parentElement))
    .map((el) => ({ path: pathOf(el), right: Math.round(el.getBoundingClientRect().right) }))
    .sort((a, b) => b.right - a.right)
    .slice(0, 8);
}

// ── Phone bottom nav checks. Their own contexts, so the checks above see exactly what they always saw. The app shows an onboarding
// modal and the Service Disclaimer on a fresh browser, and the bar hides under a dialog by design, so these contexts are marked
// onboarded and the disclaimer accepted: the layout checks read the screen a returning visitor sees.
async function barContext(width, height, { accepted = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: width < 768, hasTouch: width < 768, serviceWorkers: "block" });
  await ctx.addInitScript((ok) => {
    try { localStorage.setItem("ntl_onboarded", "true"); if (ok) localStorage.setItem("orderly_service_disclaimer_accepted", "true"); } catch { /* storage blocked */ }
  }, accepted);
  await ctx.route("**/*", (r) => (isLocal(r.request().url(), origin) ? r.continue() : r.abort("internetdisconnected")));
  await ctx.routeWebSocket(/.*/, (ws) => ws.close());
  return ctx;
}

async function openDrawn(page, route) {
  await page.goto(origin + route, { waitUntil: "load", timeout: READY_MAX_MS });
  await page.waitForFunction(() => {
    const root = document.getElementById("root");
    return root && root.children.length > 0 && !document.querySelector("#root .nx-loading");
  }, null, { timeout: READY_MAX_MS });
  await page.waitForTimeout(SETTLE_MS);
}

// The other half: while the disclaimer is up, the bar is gone (a tab must not walk past it).
async function checkBarUnderDisclaimer(route) {
  const label = `bar hidden under the disclaimer ${route}`;
  const ctx = await barContext(VIEWPORT.width, VIEWPORT.height, { accepted: false });
  const page = await ctx.newPage();
  const problems = [];
  try {
    await openDrawn(page, route);
    const seen = await page.evaluate(() => ({ dialog: (document.querySelector('[role="dialog"][data-state="open"]')?.textContent || "").includes("Service Disclaimer"), bar: !!document.querySelector(".nx-bottom-nav") }));
    if (!seen.dialog) problems.push("the Service Disclaimer did not open for a fresh visitor");
    else if (seen.bar) problems.push("the bottom nav shows under the open disclaimer");
  } catch (e) {
    problems.push(`did not load: ${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: label, ok: problems.length === 0, problems };
}

async function checkBar(route) {
  const label = `bar ${route}`;
  const ctx = await barContext(VIEWPORT.width, VIEWPORT.height);
  const page = await ctx.newPage();
  const problems = [];
  try {
    await openDrawn(page, route);
    // Offline a page can be shorter than the screen, which would skip the dead-gap check (a doubled pad on /markets passed that
    // way). A tall spacer above the page's content makes every route scroll, and leaves the bottom spacing as it is.
    const spaced = await page.evaluate(() => {
      const host = document.querySelector(".oui-scaffold-container");
      if (!host) return false;
      const s = document.createElement("div");
      s.style.cssText = "height:1200px;flex-shrink:0";
      host.prepend(s);
      return true;
    });
    if (!spaced) problems.push("no .oui-scaffold-container to measure");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(800);
    const a = await page.evaluate(readBar);
    const maxGap = deadGapFor(route);
    problems.push(...headerVerdict(await page.evaluate(readHeader)));
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: path.join(shots, `dock${route.replace(/\W+/g, "_")}.png`) });
    }
    problems.push(...barVerdict({ width: VIEWPORT.width, bar: a.bar, scrollable: a.scrollable, maxGap }));
    // The same page with a 34px bottom inset (a 3-button or gesture bar on an edge-to-edge window), forced through the one variable.
    await page.evaluate(() => document.documentElement.style.setProperty("--nx-safe-bottom", "34px"));
    await page.waitForTimeout(500);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    const b = await page.evaluate(readBar);
    problems.push(...barVerdict({ width: VIEWPORT.width, bar: b.bar, scrollable: b.scrollable, inset: 34, label: "with a 34px inset", maxGap }));
  } catch (e) {
    problems.push(`did not load: ${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: label, ok: problems.length === 0, problems: [...new Set(problems)] };
}

// Menu opens the drawer, the dock steps aside, and the drawer holds the language picker the header gave up; its sheet opens on top.
async function checkMenuDrawer(route) {
  const label = `menu drawer ${route}`;
  const ctx = await barContext(VIEWPORT.width, VIEWPORT.height);
  const page = await ctx.newPage();
  const problems = [];
  try {
    await openDrawn(page, route);
    await page.locator(".nx-bottom-nav button", { hasText: "Menu" }).tap();
    const row = page.locator('[role="dialog"] button', { hasText: "Language" });
    await row.waitFor({ state: "visible", timeout: 5000 });
    await page.waitForTimeout(400);
    if (await page.locator(".nx-bottom-nav, .nx-bottom-fade").count()) problems.push("the dock shows over the open drawer");
    await row.tap();
    const pick = page.getByRole("button", { name: "Español" });
    await pick.waitFor({ state: "visible", timeout: 5000 }).catch(() => problems.push("the language sheet did not open from the drawer"));
    await page.waitForTimeout(400);
    if (!problems.length) {
      const onTop = await pick.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); });
      if (!onTop) problems.push("something covers the language sheet");
    }
  } catch (e) {
    problems.push(`${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: label, ok: problems.length === 0, problems };
}

async function checkBarAbsent(width, route) {
  const label = `bar absent at ${width}px ${route}`;
  const ctx = await barContext(width, 900);
  const page = await ctx.newPage();
  const problems = [];
  try {
    await openDrawn(page, route);
    const a = await page.evaluate(readBar);
    problems.push(...barVerdict({ width, bar: a.bar }));
  } catch (e) {
    problems.push(`did not load: ${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: label, ok: problems.length === 0, problems };
}

// Runs in the page.
function readHeader() {
  const el = document.querySelector(".oui-scaffold-topNavbar");
  if (!el) return null;
  const layer = getComputedStyle(el, "::before");
  return { ownBlur: getComputedStyle(el).backdropFilter, layerBlur: layer.backdropFilter, layerBg: layer.backgroundColor };
}

// Runs in the page. Last content row = the lowest bottom edge of a leaf element that is not fixed (the bar, toasts, the
// launcher) and not clipped away by a scroller or overflow:hidden ancestor.
function readBar() {
  const el = document.querySelector(".nx-bottom-nav");
  const vh = window.innerHeight;
  const doc = document.documentElement;
  const scrollable = doc.scrollHeight > doc.clientHeight + 2;
  if (!el) return { bar: null, scrollable };
  const r = el.getBoundingClientRect();
  let last = null;
  const walk = (node, clip) => {
    for (const c of node.children) {
      if (c === el) continue;
      const cs = getComputedStyle(c);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.position === "fixed") continue;
      const b = c.getBoundingClientRect();
      if (!c.children.length) {
        if (b.width > 0 && b.height > 0 && b.bottom > 0) { const bottom = Math.min(b.bottom, clip); last = last == null ? bottom : Math.max(last, bottom); }
      } else {
        walk(c, cs.overflowY === "visible" ? clip : Math.min(clip, b.bottom));
      }
    }
  };
  walk(document.body, Infinity);
  const cs = getComputedStyle(el);
  const hit = document.elementFromPoint(r.left / 2, r.top + r.height / 2);
  return { bar: { bg: cs.backgroundColor, blur: cs.backdropFilter, radius: parseFloat(cs.borderTopLeftRadius), height: r.height, top: r.top,
    left: r.left, rightGap: doc.clientWidth - r.right, bottomGap: vh - r.bottom, lastBottom: last,
    tabs: [...el.querySelectorAll("button")].map((b) => b.getBoundingClientRect().width),
    gutterHit: hit && hit.closest(".nx-bottom-nav, .nx-bottom-fade") ? "the dock" : null }, scrollable };
}
