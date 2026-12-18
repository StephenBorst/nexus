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
import { ROUTES, VIEWPORT, isLocal, routeVerdict } from "./viewportRules.mjs";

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
try {
  for (const route of routes) results.push(await checkRoute(route));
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
process.exit(failed ? 1 : 0);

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
