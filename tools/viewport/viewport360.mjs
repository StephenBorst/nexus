#!/usr/bin/env node
// 360px mobile viewport gate. Loads each route of the BUILT app (build/client) in headless Chromium at 360×800 and
// fails if the page scrolls sideways or the app throws / logs an error. Rules + the allowed noise: viewportRules.mjs.
//
//   yarn build                                         # or: yarn vite build
//   NODE_PATH=$(npm root -g) node tools/viewport/viewport360.mjs            # all routes + tab states
//   NODE_PATH=$(npm root -g) node tools/viewport/viewport360.mjs /lab /feed # some
//   … --dir build/client --shots <dir>                 # also save a screenshot per route
//
// Playwright is not a repo dependency (no lockfile churn): it resolves through NODE_PATH, the pre-installed global
// copy in cloud sessions, `npm i -g playwright` + `npx playwright install chromium` in CI (.github/workflows/viewport-360.yml).
// Offline by design: every request that isn't the local build is aborted (see viewportRules.mjs).
import { MAKER_RULE } from "../../app/lib/smartMakers.mjs";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { ROUTES, STATE_ROUTES, VIEWPORT, isLocal, isPro, pathOf, routeVerdict, barVerdict, headerVerdict, shellVerdict, deadGapFor, BAR_EXTRA_ROUTES, PRO_LAPTOPS, SCROLLBAR_PX, proDesktopVerdict } from "./viewportRules.mjs";

import { TRADE_MODE_KEY } from "../../app/lib/tradeMode.mjs";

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
  if (!argv.length) for (const route of STATE_ROUTES) results.push(await checkRoute(route));
  // Bottom nav: present and right at 360 (and with a forced 34px inset) on every route; then the 1024px switch, both sides of it.
  for (const route of [...routes, ...BAR_EXTRA_ROUTES.filter((r) => !routes.includes(r))]) barResults.push(await checkBar(route));
  barResults.push(await checkBarUnderDisclaimer("/lab"));
  barResults.push(await checkMenuDrawer("/lab"));
  for (const w of [VIEWPORT.width, 540]) barResults.push(await checkLabStrips("/lab", w));
  barResults.push(await checkTradePhone("/perp/PERP_ETH_USDC pro"));
  barResults.push(await checkSimplePhone("/perp/PERP_ETH_USDC"));
  barResults.push(await checkSimpleKeyboard("/perp/PERP_ETH_USDC"));
  for (const [w, h] of [[VIEWPORT.width, VIEWPORT.height], [540, 900], [1440, 900], [1502, 900], [1920, 1080]]) barResults.push(await checkSimpleChart("/perp/PERP_ETH_USDC", w, h));
  barResults.push(await checkSmartFold("/lab?tab=smart"));
  barResults.push(await checkSpotPhone("/token"));
  barResults.push(...await Promise.all([[1024, 768], [1280, 800], [1440, 900]].map(([w, h]) => checkSimpleDesktop("/perp/PERP_ETH_USDC", w, h))));
  barResults.push(...await Promise.all(PRO_LAPTOPS.map((w) => checkProDesktop("/perp/PERP_ETH_USDC pro", w, 900))));
  for (const w of [767, 768, 820, 1023, 1024, 1025]) barResults.push(...await Promise.all(["/perp", "/perp pro", "/proof"].map((route) => checkSwitch(w, route))));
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
  if (isPro(route)) await ctx.addInitScript(pickPro, TRADE_MODE_KEY);
  const page = await ctx.newPage();
  const pageErrors = [], consoleErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e && (e.stack || e.message) || String(e)));
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  await ctx.route("**/*", (r) => (isLocal(r.request().url(), origin) ? r.continue() : r.abort("internetdisconnected")));
  await ctx.routeWebSocket(/.*/, (ws) => ws.close());

  const samples = [], widths = [];
  let loadError = null, offenders = [];
  try {
    await page.goto(origin + pathOf(route), { waitUntil: "load", timeout: READY_MAX_MS });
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

// ── Phone bottom nav checks. Their own contexts, so the checks above see exactly what they always saw. The app shows the Service
// Disclaimer on a fresh browser, and the bar hides under a dialog by design, so these contexts mark the disclaimer accepted:
// the layout checks read the screen a returning visitor sees.
async function barContext(width, height, { accepted = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: width < 768, hasTouch: width < 768, serviceWorkers: "block" });
  await ctx.addInitScript((ok) => {
    try { if (ok) localStorage.setItem("orderly_service_disclaimer_accepted", "true"); } catch { /* storage blocked */ }
  }, accepted);
  await ctx.route("**/*", (r) => (isLocal(r.request().url(), origin) ? r.continue() : r.abort("internetdisconnected")));
  await ctx.routeWebSocket(/.*/, (ws) => ws.close());
  return ctx;
}

// Runs in the page, before the app: this device picked Pro on Trade.
function pickPro(key) { try { localStorage.setItem(key, "pro"); } catch { /* storage blocked */ } }

async function openDrawn(page, route) {
  if (isPro(route)) await page.context().addInitScript(pickPro, TRADE_MODE_KEY);
  await page.goto(origin + pathOf(route), { waitUntil: "load", timeout: READY_MAX_MS });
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
// Lab Boards: the board pills and the market filter tabs are each ONE row that scrolls sideways; the page itself never does.
async function checkLabStrips(route, width) {
  const label = `lab strips one row ${route} @${width}`;
  const ctx = await barContext(width, VIEWPORT.height);
  const page = await ctx.newPage();
  const problems = [];
  try {
    await openDrawn(page, route);
    for (const sel of ['[role="group"][aria-label="Market boards"]', ".nx-mkt-tabs"]) {
      await page.locator(sel).waitFor({ state: "visible", timeout: 10000 });
      const m = await page.locator(sel).evaluate((row) => {
        const r = [...row.querySelectorAll("button")].map((b) => b.getBoundingClientRect());
        return { n: r.length, oneLine: Math.max(...r.map((b) => b.top)) < Math.min(...r.map((b) => b.bottom)),
          height: row.getBoundingClientRect().height, tallest: Math.max(...r.map((b) => b.height)), wrap: getComputedStyle(row).flexWrap,
          over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
      });
      if (!m.n || !m.oneLine || m.wrap !== "nowrap" || m.height > m.tallest + 8) problems.push(`${sel} is not one row (${JSON.stringify(m)})`);
      if (m.over > 0) problems.push(`the page scrolls sideways by ${m.over}px`);
    }
  } catch (e) {
    problems.push(`${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: label, ok: problems.length === 0, problems };
}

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
    const foot = await page.evaluate(() => {
      const row = document.querySelector(".nx-site-links"); if (!row) return null;
      const box = row.closest(".nx-menu-foot").getBoundingClientRect(), r = [...row.querySelectorAll("a")].map((a) => a.getBoundingClientRect());
      return { links: r.length, rows: new Set(r.map((b) => Math.round(b.top))).size, outside: r.some((b) => b.left < box.left - 1 || b.right > box.right + 1) };
    });
    if (!foot || foot.links !== 4 || foot.rows !== 1 || foot.outside) problems.push(`the drawer footer links are not one row: ${JSON.stringify(foot)}`);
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

// Trade on a phone: a thumb dragged up the chart scrolls the page (TradingView used to swallow it), the network badge is a circle
// with a 44px tap area that overlaps nothing, and the "← Markets" row is gone. Still offline: chartReply
// makes the candles up. They matter: with no data a "No data here" card covers the chart, and a drag on that card scrolls the
// page whatever the chart does.
async function checkTradePhone(route) {
  const label = `trade on a phone ${route}`;
  const ctx = await barContext(VIEWPORT.width, VIEWPORT.height);
  const page = await ctx.newPage();
  const problems = [];
  try {
    await ctx.route(/\/tv\/(config|symbol_info|history|kline_history)\b/, (r) => r.fulfill({ status: 200,
      body: JSON.stringify(chartReply(new URL(r.request().url()))), headers: { "content-type": "application/json", "access-control-allow-origin": "*" } }));
    await openDrawn(page, route);
    problems.push(...await page.evaluate(readBadge));
    if (await page.locator(".nx-perp-back").isVisible()) problems.push("the Markets row still shows");
    const frame = page.locator(".nx-trade-hold iframe").first();
    await frame.waitFor({ state: "visible", timeout: 20000 });
    const chart = await (await frame.elementHandle()).contentFrame();
    await chart.waitForSelector("canvas", { timeout: 20000 });
    await page.waitForTimeout(2500);
    const b = await frame.boundingBox();
    const cdp = await ctx.newCDPSession(page), x = b.x + b.width * 0.4, y = b.y + b.height * 0.35;
    if ((await page.evaluate(([a, c]) => document.elementFromPoint(a, c)?.tagName, [x, y])) !== "IFRAME") problems.push("something covers the chart, so the drag proves nothing");
    const under = await chart.evaluate(([a, c]) => document.elementFromPoint(a, c)?.tagName, [x - b.x, y - b.y]);
    if (under !== "CANVAS") problems.push(`the finger lands on ${under}, not the candles, so the drag proves nothing`);
    const from = await page.evaluate(() => window.scrollY);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - 10 * i }] }); await page.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(500);
    const moved = (await page.evaluate(() => window.scrollY)) - from;
    if (moved < 60) problems.push(`a 120px thumb drag up the chart scrolled the page ${Math.round(moved)}px: the chart traps it`);
    if (shots) await page.screenshot({ path: path.join(shots, "trade_phone_after_drag.png") });
  } catch (e) {
    problems.push(`${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: label, ok: problems.length === 0, problems };
}

// Spot on a phone (2026-12-28): the swap card ends where Simple's ticket does, just above the bottom bar, its edges on the header
// row's, Markets starts below the screen, and the end of the page clears the bar.
async function checkSpotPhone(route) {
  const ctx = await barContext(VIEWPORT.width, VIEWPORT.height);
  const page = await ctx.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(`the app threw: ${(e && e.message) || e}`));
  try {
    await openDrawn(page, route);
    await page.waitForSelector("#trade-ticket", { timeout: 20000 });
    for (const [w, h] of [[360, 745], [360, 800], [390, 844], [412, 915]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      const o = await page.evaluate(() => {
        const at = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
        const m = document.querySelector(".nx-spot-pref").nextElementSibling.getBoundingClientRect();
        return { card: at("#trade-ticket"), dock: at(".nx-bottom-nav"), title: at(".nx-spot-title"), pill: at(".nx-desk-switch"), markets: m.top };
      });
      const gap = o.dock.t - o.card.b;
      if (!(gap >= 8 && gap <= 16)) problems.push(`the swap card ends ${Math.round(gap)}px above the bottom bar at ${w}x${h} (8 to 16)`);
      if (Math.abs(o.card.l - o.title.l) > 1 || Math.abs(o.card.r - o.pill.r) > 1) problems.push(`the swap card's edges are off the header row's at ${w}x${h}`);
      if (o.markets < h - 1) problems.push(`Markets starts ${Math.round(h - o.markets)}px above the fold at ${w}x${h}`);
    }
    await page.setViewportSize(VIEWPORT);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(400);
    const under = await page.evaluate(() => {
      const last = Math.max(...[...document.querySelectorAll(".nx-spot-fold *")].filter((e) => !e.children.length).map((e) => e.getBoundingClientRect().bottom));
      return last - document.querySelector(".nx-bottom-nav").getBoundingClientRect().top;
    });
    if (under > 0) problems.push(`the end of the page stays ${Math.round(under)}px under the bottom bar`);
  } catch (e) {
    problems.push(`${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: `${route} (Spot, phone)`, ok: problems.length === 0, problems };
}

// Simple Trade (2026-12-23) on a phone: our own chart, nothing of Pro's on the page, the same thumb drag, and the switch both ways.
// A short screen, so the page is taller than it and there is something to scroll.
async function checkSimplePhone(route) {
  const ctx = await barContext(VIEWPORT.width, 480);
  const page = await ctx.newPage();
  const problems = [];
  page.on("pageerror", (e) => problems.push(`the app threw: ${(e && e.message) || e}`));
  try {
    await ctx.route(/\/tv\/history\b/, (r) => r.fulfill({ status: 200, body: JSON.stringify(chartReply(new URL(r.request().url()))),
      headers: { "content-type": "application/json", "access-control-allow-origin": "*" } }));
    await ctx.route(/\/v1\/public\/(info|futures)$/, (r) => r.fulfill({ status: 200, body: JSON.stringify(/info$/.test(r.request().url()) ? ethRules() : ethPrice()), headers: { "content-type": "application/json", "access-control-allow-origin": "*" } }));
    await openDrawn(page, "/markets");
    await page.waitForSelector('#oui-markets-list [role="tablist"] > button', { timeout: 20000 });
    const mk = await page.evaluate(() => ({ rows: new Set([...document.querySelectorAll('#oui-markets-list [role="tablist"] > button')].map((e) => Math.round(e.getBoundingClientRect().top))).size, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    if (mk.rows !== 1) problems.push(`the /markets category tabs take ${mk.rows} rows`);
    if (mk.over > 0) problems.push(`/markets scrolls sideways by ${mk.over}px`);
    await openDrawn(page, route);
    const tap = (name) => page.getByRole("group", { name: "Trade view" }).getByRole("button", { name }).tap();
    await page.waitForSelector(".nx-candles[data-shown]", { timeout: 20000 }); // Simple is what a new device opens on
    for (const [q, what] of [["iframe", "TradingView"], [".oui-orderBook", "the order book"], [".nx-trade-hold", "Pro's page"], [".nx-pro-top", "Pro's top row"]]) {
      if (await page.locator(`#root ${q}`).count()) problems.push(`${what} is still on the page in Simple`);
    }
    const gap = await page.evaluate(() => document.querySelector(".nx-ticket-sides").getBoundingClientRect().top - document.querySelector(".nx-simple-stats").getBoundingClientRect().bottom);
    if (gap > 12) problems.push(`${Math.round(gap)}px of dead space between the chart's stats and the ticket`);
    const head = await page.locator(".nx-simple-head").boundingBox(), chart = page.locator(".nx-candles"), b = await chart.boundingBox();
    if (!(b.height >= 220)) problems.push(`the chart is ${b.height}px tall (220 at least)`);
    // the line under the main button ends above the dock on every height down to 720 (a phone browser's own bars take the rest)
    for (const h of [720, 745, 760, 780, 800]) {
      await page.setViewportSize({ width: VIEWPORT.width, height: h });
      await page.waitForTimeout(200);
      const how = await page.locator(".nx-ticket-how").boundingBox(), top = (await page.locator(".nx-bottom-nav").boundingBox()).y;
      if (how.y + how.height > top) problems.push(`the line under the main button is cut ${Math.round(how.y + how.height - top)}px by the bottom bar at 360x${h}`);
    }
    // the chart takes the spare height, so the ticket ends just above the dock on tall phones too
    for (const [w, h] of [[360, 800], [412, 915], [540, 1170]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      const gap = await page.evaluate(() => document.querySelector(".nx-bottom-nav").getBoundingClientRect().top - document.querySelector(".nx-ticket-how").getBoundingClientRect().bottom);
      console.log(`simple ticket to dock at ${w}x${h}: ${Math.round(gap)}px`);
      if (!(gap >= 8 && gap <= 12)) problems.push(`the ticket ends ${Math.round(gap)}px above the bottom bar at ${w}x${h} (8 to 12)`);
    }
    // Perps | Spot sits in the header row (2026-12-24): a row of its own put the order button under the dock at 360x800.
    await page.setViewportSize(VIEWPORT);
    await page.waitForTimeout(300);
    const b800 = await chart.boundingBox();
    const first = await page.locator(".nx-ticket button.nx-ticket-auth, .nx-ticket button.nx-pill-silver").boundingBox(), dock = await page.locator(".nx-bottom-nav").boundingBox();
    if (first.y + first.height > dock.y) problems.push(`the order button ends ${Math.round(first.y + first.height - dock.y)}px under the bottom bar at 360x800`);
    // with a size in, margin + liquidation + fee + funding stand over the button (a connected account sees that block at all times)
    if (await page.locator(".nx-ticket-facts").count()) problems.push("the ticket prints margin and fee before there is a size or an account");
    const size = page.locator(".nx-ticket").getByLabel("Size (USD)", { exact: true }), button = page.locator(".nx-ticket button.nx-ticket-auth, .nx-ticket button.nx-pill-silver");
    await size.fill("1000");
    await size.blur();
    await page.waitForTimeout(700);
    if (!(await page.locator(".nx-ticket-facts").count())) problems.push("a typed size shows no margin, liquidation or fee");
    const sized = await button.boundingBox();
    if (sized.y + sized.height > dock.y) problems.push(`with a size typed the order button ends ${Math.round(sized.y + sized.height - dock.y)}px under the bottom bar at 360x800`);
    if (shots) await page.screenshot({ path: path.join(shots, "simple_phone_sized.png") });
    await size.fill("");
    const stats = await page.locator(".nx-simple-stats").evaluate((e) => e.scrollWidth - e.clientWidth), name = await page.locator(".nx-ticket-levname").boundingBox();
    if (stats > 0) problems.push(`the line under the chart is cut by ${stats}px`);
    if (name.height > 24) problems.push("Leverage and its max wrap onto two lines");
    // the full screen chart: covers the page, and closing it puts the page back
    await page.getByRole("button", { name: "Full screen chart" }).tap();
    await page.waitForTimeout(400);
    const big = await chart.boundingBox();
    if (!(big.height >= 600)) problems.push(`the full screen chart is ${big.height}px tall on an 800px screen`);
    if (!(await page.evaluate(() => [[180, 60], [180, 400], [180, 760]].every(([x, y]) => document.elementFromPoint(x, y)?.closest(".nx-chart-full"))))) problems.push("something shows over the full screen chart");
    if (shots) await page.screenshot({ path: path.join(shots, "simple_phone_full.png") });
    await page.getByRole("button", { name: "Close the full screen chart" }).tap();
    await page.waitForTimeout(400);
    const back = await chart.boundingBox();
    if (back.height !== b800.height || (await page.locator(".nx-chart-full").count())) problems.push("closing the full screen chart didn't put the page back");
    if (await page.getByRole("group", { name: "Perps or Spot" }).count() !== 1) problems.push("no Perps | Spot switch on Trade");
    await page.setViewportSize({ width: VIEWPORT.width, height: 480 });
    if (b.y - head.y > 90) problems.push(`the chart starts ${b.y - head.y}px under the header row: something is stacked above it`);
    const x = b.x + b.width * 0.4, y = b.y + b.height * 0.8;
    if (!(await page.evaluate(([a, c]) => !!document.elementFromPoint(a, c)?.closest(".nx-candles"), [x, y]))) problems.push("something covers the chart, so the drag proves nothing");
    const from = await page.evaluate(() => window.scrollY), cdp = await ctx.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 12; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - 10 * i }] }); await page.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(500);
    const moved = (await page.evaluate(() => window.scrollY)) - from;
    if (moved < 60) problems.push(`a 120px thumb drag up the Simple chart scrolled the page ${Math.round(moved)}px: the chart traps it`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (wide > 0) problems.push(`Simple scrolls ${wide}px sideways`);
    if (shots) await page.screenshot({ path: path.join(shots, "simple_phone_after_drag.png") });
    // the ticket at its fullest: a limit order with TP / SL. Boxes stay inside the page, and 16px text or iOS zooms on focus.
    const ticket = page.locator(".nx-ticket");
    await ticket.getByRole("button", { name: "Limit" }).tap();
    await ticket.getByRole("button", { name: "Add TP / SL" }).tap();
    const boxes = await ticket.evaluate((el) => [...el.querySelectorAll(".nx-ticket-field")].map((f) => ({ name: f.querySelector("label").textContent, right: f.getBoundingClientRect().right - el.getBoundingClientRect().right, font: parseFloat(getComputedStyle(f.querySelector("input")).fontSize) })));
    if (boxes.length !== 5) problems.push(`the ticket shows ${boxes.length} boxes, not leverage, price, size, take profit and stop loss`);
    for (const f of boxes) { if (f.right > 1) problems.push(`the ${f.name} box runs ${Math.round(f.right)}px past the ticket`); if (f.font < 16) problems.push(`the ${f.name} box is ${f.font}px text: iOS zooms the page on focus`); }
    const cta = await ticket.locator("button.nx-ticket-auth, button.nx-pill-silver").boundingBox();
    if (!(cta && cta.height >= 44 && cta.width >= 300)) problems.push(`the ticket's button is ${cta ? `${cta.width}x${cta.height}` : "missing"}`);
    if (shots) await page.screenshot({ path: path.join(shots, "simple_phone_ticket.png"), fullPage: true });
    // typing hides the bottom bar and a tap brings it back: the tap must still reach the button that was there (2026-12-23)
    await ticket.getByLabel("Size (USD)", { exact: true }).fill("25");
    // the keyboard, as the page sees it: the viewport gets 300px shorter
    const tall = page.viewportSize().height;
    await page.setViewportSize({ width: VIEWPORT.width, height: tall - 300 });
    await page.waitForTimeout(200);
    const at = await ticket.locator("button.nx-ticket-auth, button.nx-pill-silver").evaluate((b) => {
      window.scrollBy(0, b.getBoundingClientRect().bottom - (window.innerHeight - 24));
      document.addEventListener("click", (e) => { window.__tapHit = b.contains(e.target); e.stopImmediatePropagation(); e.preventDefault(); }, { capture: true, once: true });
      const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.waitForTimeout(400);
    if (!(await page.evaluate(() => document.documentElement.classList.contains("nx-bottom-nav-hidden")))) problems.push("the bottom bar is up while typing a size, so the tap check proves nothing");
    await page.touchscreen.tap(at.x, at.y);
    await page.waitForTimeout(600);
    if ((await page.evaluate(() => window.__tapHit)) !== true) problems.push("the bottom bar came back under the finger and took the tap meant for the ticket's button");
    await page.setViewportSize({ width: VIEWPORT.width, height: tall });
    await page.waitForTimeout(600);
    if (await page.evaluate(() => document.documentElement.classList.contains("nx-bottom-nav-hidden"))) problems.push("the bottom bar never came back after typing");
    await tap("Pro");
    await page.waitForSelector(".nx-trade-hold", { timeout: 20000 });
    if (await page.locator(".nx-simple").count()) problems.push("Simple is still on the page in Pro");
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".nx-trade-hold", { timeout: 20000 }); // remembered on this device
    await tap("Simple");
    await page.waitForSelector(".nx-simple", { timeout: 20000 });
  } catch (e) {
    problems.push(`${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: `Simple Trade on a phone ${route}`, ok: problems.length === 0, problems };
}

// The bar follows the keyboard, not focus (2026-12-31): a ticket staged from a board, TP / SL open, typed into, keyboard closed.
async function checkSimpleKeyboard(route) {
  const ctx = await barContext(VIEWPORT.width, 800);
  const page = await ctx.newPage();
  const problems = [];
  const bar = () => page.evaluate(() => {
    const nav = document.querySelector(".nx-bottom-nav");
    if (!nav || document.documentElement.classList.contains("nx-bottom-nav-hidden")) return "hidden";
    const r = nav.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (r.bottom > window.innerHeight + 1 || r.top < 0) return "outside the viewport";
    return nav.contains(hit) ? "shown" : "covered";
  });
  const expect = async (want, when) => { await page.waitForTimeout(600); const got = await bar(); if (got !== want) problems.push(`the bottom bar is ${got}, not ${want}, ${when}`); };
  try {
    await openDrawn(page, route + "?src=boards_all&side=long&tp=5&sl=2");
    const ticket = page.locator(".nx-ticket");
    await ticket.waitFor({ timeout: 20000 });
    if (!(await ticket.locator(".nx-ticket-exits").count())) await ticket.locator(".nx-ticket-fold").tap();
    for (const name of ["2×", "5×"]) { await ticket.getByRole("button", { name, exact: true }).tap(); await expect("shown", `after the ${name} preset`); }
    for (const label of ["Leverage", "Size (USD)", "Stop loss"]) {
      const field = ticket.getByLabel(label, { exact: true });
      await field.tap();
      await field.fill("3");
      await expect("shown", `with ${label} focused and no keyboard`);
      await page.setViewportSize({ width: VIEWPORT.width, height: 480 });
      await expect("hidden", `with the keyboard up on ${label}`);
      await page.setViewportSize({ width: VIEWPORT.width, height: 800 });
      await expect("shown", `after the keyboard closed on ${label}`);
      if (await field.evaluate((e) => e === document.activeElement)) problems.push(`${label} keeps the caret after the keyboard closed`);
      await field.tap();
      await ticket.getByRole("button", { name: /Take profit 5%/ }).tap();
      if (await field.evaluate((e) => e === document.activeElement)) problems.push(`${label} stays focused after a chip tap`);
      await expect("shown", `after a TP chip from ${label}`);
    }
  } catch (e) {
    problems.push(`${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: `the bottom bar through typing on Simple ${route}`, ok: problems.length === 0, problems };
}

// Simple's chart under a finger and a mouse (2026-12-30): a tap leaves nothing behind, a held finger reads and lets go on lift, sideways goes
// back in time and reads older candles, two taps / the arrow come back, and a typed TP / SL is a line on the chart.
async function checkSimpleChart(route, width, height) {
  const ctx = await barContext(width, height), page = await ctx.newPage(), problems = [], asked = [], touch = width < 768;
  page.on("pageerror", (e) => problems.push(`the app threw: ${(e && e.message) || e}`));
  try {
    const json = (body) => ({ status: 200, body: JSON.stringify(body), headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
    await ctx.route(/\/tv\/history\b/, (r) => { const u = new URL(r.request().url()); asked.push(Number(u.searchParams.get("to")) * 1000); return r.fulfill(json(chartReply(u))); });
    await ctx.route(/\/v1\/public\/(info|futures)$/, (r) => r.fulfill(json(/info$/.test(r.request().url()) ? ethRules() : ethPrice())));
    await openDrawn(page, route);
    await page.waitForSelector(".nx-candles[data-shown]", { timeout: 20000 });
    const box = await page.locator(".nx-candles").boundingBox(), x = box.x + box.width * 0.4, y = box.y + box.height * 0.5;
    const cross = () => page.locator(".nx-candles[data-reading]").count(), live = page.getByRole("button", { name: "Back to the live candle" });
    const row = await page.evaluate(() => {
      const b = [...document.querySelectorAll(".nx-simple-tfs button")].map((e) => e.getBoundingClientRect()), o = document.querySelector(".nx-ohlc"), s = document.querySelector(".nx-simple-head .nx-mode-switch:not(.nx-desk-switch)").getBoundingClientRect(), last = b[b.length - 1];
      return { n: b.length, tops: new Set(b.map((r) => Math.round(r.top))).size, cut: o.scrollWidth - o.clientWidth, text: o.textContent, hit: last.bottom > s.top && last.top < s.bottom && last.right > s.left ? last.right - s.left : 0 };
    });
    if (row.n !== 4 || row.tops !== 1) problems.push(`${row.n} candle size groups on ${row.tops} rows, not 4 on one`);
    if (row.hit > 0) problems.push(`the candle sizes run ${Math.round(row.hit)}px under Simple | Pro`);
    if (row.cut > 0 || !/O.*H.*L.*C.*Vol.*%/.test(row.text)) problems.push(`the O / H / L / C line is cut by ${row.cut}px or missing: ${row.text}`);
    const cdp = touch ? await ctx.newCDPSession(page) : null;
    const send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    const drag = async (dx) => {
      if (!touch) { await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y, { steps: 10 }); await page.mouse.up(); await page.mouse.move(2, 2); }
      else { await send("touchStart", [{ x, y }]); for (let i = 1; i <= 10; i++) { await send("touchMove", [{ x: x + (dx * i) / 10, y }]); await page.waitForTimeout(16); } await send("touchEnd", []); }
      await page.waitForTimeout(400);
    };
    if (touch) {
      await page.touchscreen.tap(x, y);
      await page.waitForTimeout(500);
      if (await cross()) problems.push("a tap left the crosshair on the chart");
      await send("touchStart", [{ x, y }]);
      await page.waitForTimeout(350);
      if (!(await cross())) problems.push("a held finger reads no candle");
      await send("touchMove", [{ x: x + 40, y: y + 30 }]);
      await send("touchEnd", []);
    } else { await page.mouse.move(x, y); await page.waitForTimeout(150); if (!(await cross())) problems.push("hover reads no candle"); await page.mouse.move(2, 2); }
    await page.waitForTimeout(200);
    if (await cross()) problems.push("the crosshair stayed after letting go");
    if (await live.count()) problems.push("the back-to-live arrow shows on the live edge");
    const candles = async () => Number(await page.locator(".nx-candles").getAttribute("data-shown"));
    await drag(120);
    if (!(await live.count())) problems.push("a sideways drag didn't go back in time");
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `simple_chart_back_${width}.png`) }); }
    if (touch) {
      const before = await candles();
      await send("touchStart", [{ x: x - 20, y }, { x: x + 20, y }]);
      for (let i = 1; i <= 8; i++) { await send("touchMove", [{ x: x - 20 - 5 * i, y }, { x: x + 20 + 5 * i, y }]); await page.waitForTimeout(16); }
      await send("touchEnd", []);
      await page.waitForTimeout(300);
      if (!((await candles()) < before * 0.7)) problems.push(`spreading two fingers didn't zoom in (${before} → ${await candles()})`);
      for (let i = 0; i < 2; i++) { await page.touchscreen.tap(x, y); await page.waitForTimeout(60); }
    } else await page.mouse.dblclick(x, y);
    await page.waitForTimeout(400);
    if (await live.count()) problems.push("two taps didn't put the chart back");
    // The price axis: a drag there is the chart's from the first touch and leaves Auto; up / down over the candles is the page's again after it.
    const y0 = () => page.evaluate(() => scrollY), auto = page.getByRole("button", { name: "Fit the price axis to the candles" });
    const touchAction = () => page.evaluate(() => { const r = document.querySelector(".nx-lwc tr"), of = (c) => [...c.querySelectorAll("canvas")].map((e) => getComputedStyle(e).touchAction).join(); return { axis: of(r.lastElementChild), plot: of(r.children[1]) }; });
    const stroke = async (px, py, dy) => {
      if (!touch) { await page.mouse.move(px, py); await page.mouse.down(); await page.mouse.move(px, py + dy, { steps: 10 }); await page.mouse.up(); await page.mouse.move(2, 2); }
      else { await send("touchStart", [{ x: px, y: py }]); for (let i = 1; i <= 10; i++) { await send("touchMove", [{ x: px, y: py + (dy * i) / 10 }]); await page.waitForTimeout(16); } await send("touchEnd", []); }
      await page.waitForTimeout(500);
    };
    const ax = box.x + box.width - 20, wide = page.viewportSize();
    const isAuto = await touchAction();
    if (isAuto.axis !== "none,none" || isAuto.plot !== "pan-y,pan-y") problems.push(`touch-action on auto-fit: ${JSON.stringify(isAuto)}`);
    if (await auto.count()) problems.push("Auto shows before the price axis was touched");
    const top = await y0();
    await stroke(ax, y, -60);
    if ((await y0()) !== top) problems.push("a drag on the price axis scrolled the page");
    if (!(await auto.count())) problems.push("a drag on the price axis didn't scale it");
    await page.setViewportSize({ width: wide.width, height: wide.height - 40 });
    await page.waitForTimeout(300);
    await page.setViewportSize(wide);
    await page.waitForTimeout(300);
    const byHand = await touchAction();
    if (byHand.axis !== "none,none" || byHand.plot !== "none,none") problems.push(`touch-action set by hand, after a resize: ${JSON.stringify(byHand)}`);
    await stroke(x, y, -50);
    if ((await y0()) !== top) problems.push("with the axis set by hand, a drag over the candles scrolled the page");
    await drag(120);
    const hits = await page.evaluate(() => { const r = [".nx-chart-live", ".nx-chart-auto", ".nx-chart-expand", ".nx-chart-clock"].map((q) => [q, document.querySelector(q)?.getBoundingClientRect()]).filter(([, b]) => b); return r.flatMap(([p, a], i) => r.slice(i + 1).filter(([, b]) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5).map(([q]) => `${p} over ${q}`)); });
    if (hits.length) problems.push(hits.join(", "));
    if (shots) await page.screenshot({ path: path.join(shots, `simple_chart_auto_${width}.png`) });
    await auto.click();
    await page.waitForTimeout(300);
    if (await auto.count()) problems.push("Auto didn't fit the axis again");
    if (!(await live.count())) problems.push("Auto also moved the chart back to live");
    await stroke(ax, y, 50);
    if (touch) { for (let i = 0; i < 2; i++) { await page.touchscreen.tap(ax, y); await page.waitForTimeout(60); } } else await page.mouse.dblclick(ax, y);
    await page.waitForTimeout(400);
    if (await auto.count()) problems.push("two taps on the price axis didn't fit it again");
    if (touch) {
      await stroke(x, y, -80);
      if (!((await y0()) > top)) problems.push("on auto-fit, a swipe over the candles didn't scroll the page");
      await page.evaluate(() => scrollTo(0, 0));
      await page.waitForTimeout(300);
    }
    await live.click();
    await page.waitForTimeout(300);
    for (let i = 0; i < 40 && !asked.some((to) => to < Date.now() - 86_400_000); i++) await drag(touch ? 200 : width * 0.3);
    await page.waitForTimeout(500);
    if (!asked.some((to) => to < Date.now() - 86_400_000)) problems.push("scrolling back never read older candles");
    await drag(touch ? 200 : width * 0.3);
    if (!(await candles())) problems.push("no candles drawn past the first read");
    await live.click();
    await page.waitForTimeout(300);
    if (await live.count()) problems.push("the arrow didn't go back to live");
    const ticket = page.locator(".nx-ticket");
    await ticket.getByRole("button", { name: "Add TP / SL" }).click();
    await ticket.getByLabel("Take profit", { exact: true }).fill("1512");
    await ticket.getByLabel("Stop loss", { exact: true }).fill("1490");
    await page.waitForTimeout(400);
    const words = await page.locator(".nx-candles").textContent();
    for (const w of ["TP 1,512", "SL 1,490"]) if (!words.includes(w)) problems.push(`typing it drew no "${w}" line on the chart`);
    if (shots) await page.screenshot({ path: path.join(shots, `simple_chart_levels_${width}.png`) });
    await page.getByRole("button", { name: "Full screen chart" }).click();
    await page.waitForTimeout(400);
    await drag(120);
    if (!(await page.locator(".nx-chart-full").count()) || !(await live.count())) problems.push("the full screen chart doesn't scroll back");
    if (shots) await page.screenshot({ path: path.join(shots, `simple_chart_full_${width}.png`) });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    if (await page.locator(".nx-chart-full").count()) problems.push("Esc didn't close the full screen chart");
  } catch (e) {
    problems.push(`${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: `Simple's chart, ${touch ? "touch" : "mouse"} ${width}×${height}`, ok: problems.length === 0, problems };
}

// Simple on a desktop: the ticket beside the chart, its button on the first screen, positions under the chart, and a ticket at its
// tallest (a limit with TP / SL) that doesn't move or stretch the chart.
async function checkSimpleDesktop(route, width, height) {
  const ctx = await barContext(width, height);
  const page = await ctx.newPage();
  const problems = [];
  try {
    await ctx.route(/\/tv\/history\b/, (r) => r.fulfill({ status: 200, body: JSON.stringify(chartReply(new URL(r.request().url()))),
      headers: { "content-type": "application/json", "access-control-allow-origin": "*" } }));
    await openDrawn(page, route);
    await page.waitForSelector(".nx-candles[data-shown]", { timeout: 20000 });
    const box = (q) => page.locator(q).first().boundingBox();
    const chart = await box(".nx-simple-chart"), ticket = await box(".nx-ticket"), book = await box(".nx-simple-book"), cta = await box(".nx-ticket button.nx-ticket-auth, .nx-ticket button.nx-pill-silver");
    if (ticket.x < chart.x + chart.width) problems.push("the ticket is not beside the chart");
    if (Math.abs(ticket.y - chart.y) > 1) problems.push(`the ticket starts ${ticket.y - chart.y}px off the chart's top`);
    if (ticket.x + ticket.width > width) problems.push("the ticket runs off the right edge");
    if (chart.width < width * 0.55) problems.push(`the chart is only ${chart.width}px wide`);
    if (book.y < chart.y + chart.height || book.x + book.width > ticket.x) problems.push("positions are not under the chart");
    if (cta.y + cta.height > height) problems.push("the ticket's button is below the first screen");
    const fold = await box(".nx-ticket-fold"), preview = await box(".nx-ticket-preview");
    if (!preview) problems.push("no order preview before a size");
    else if (preview.y - (fold.y + fold.height) > 12 || cta.y - (preview.y + preview.height) > 24) problems.push("there is an empty gap between Add TP / SL and the button");
    if (height >= 800 && Math.abs(ticket.y + ticket.height - (chart.y + chart.height)) > 2) problems.push(`collapsed, the ticket ends ${Math.round(ticket.y + ticket.height - chart.y - chart.height)}px off the chart's bottom`);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `simple_desktop_${width}_collapsed.png`) }); }
    await page.locator(".nx-ticket").getByRole("button", { name: "Limit" }).click();
    await page.locator(".nx-ticket").getByRole("button", { name: "Add TP / SL" }).click();
    await page.waitForTimeout(300);
    const after = await box(".nx-simple-chart");
    if (after.height !== chart.height || after.y !== chart.y) problems.push(`opening the ticket moved the chart (${chart.y}, ${chart.height}px → ${after.y}, ${after.height}px)`);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `simple_desktop_${width}.png`) }); }
  } catch (e) {
    problems.push(`${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: `Simple Trade on a desktop ${width}×${height}`, ok: problems.length === 0, problems };
}

// Pro on a laptop: every column and every control of the order form inside the window, with a scrollbar's width taken off it.
async function checkProDesktop(route, width, height) {
  const ctx = await barContext(width, height);
  const page = await ctx.newPage();
  const problems = [];
  try {
    await openDrawn(page, route);
    await page.waitForSelector(".oui-orderEntry button", { timeout: 20000 }).catch(() => {});
    await page.addStyleTag({ content: `.oui-scaffold-root { padding-right: ${SCROLLBAR_PX}px !important; }` });
    await page.waitForTimeout(500);
    const parts = await page.evaluate(() => {
      const out = [], add = (name, e) => { if (e) { const r = e.getBoundingClientRect(); out.push({ name, left: r.left, right: r.right }); } };
      const q = (s) => document.querySelector(s), form = q(".oui-orderEntry");
      add("markets list", q(".oui-trading-markets-container")); add("chart", q(".oui-trading-tradingview-container"));
      add("order book", q(".oui-trading-orderBook-container")); add("positions", q(".oui-trading-dataList-container")); add("order form", form);
      for (const c of form ? form.querySelectorAll("button, input") : []) {
        if (c.getClientRects().length) add(c.textContent.trim() || c.id || c.type, c);
      }
      return out;
    });
    problems.push(...proDesktopVerdict({ right: width - SCROLLBAR_PX, parts }));
    if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `pro_desktop_${width}.png`) }); }
  } catch (e) {
    problems.push(`${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: `Pro Trade on a laptop ${width}×${height}`, ok: problems.length === 0, problems };
}

// Orderly's TradingView feed, in its own reply shapes: one market, a candle every step up to now.
// One market's order rules, as Orderly lists them: without them the ticket works out no margin, and its tallest state is never seen.
function ethRules() { return { success: true, data: { rows: [{ symbol: "PERP_ETH_USDC", quote_min: 0, quote_max: 100000, quote_tick: 0.01, base_min: 0.0001, base_max: 1100, base_tick: 0.0001,
  min_notional: 10, price_range: 0.03, price_scope: 0.4, funding_period: 8, base_mmr: 0.006, base_imr: 0.01, imr_factor: 0.0000001724, liquidation_tier: 2 }] } }; }

function ethPrice() { return { success: true, data: { rows: [{ symbol: "PERP_ETH_USDC", mark_price: 1500, index_price: 1500, "24h_open": 1480, "24h_close": 1500, "24h_high": 1520, "24h_low": 1470,
  "24h_amount": 412_600_000, "24h_volume": 275_000, open_interest: 299_000, est_funding_rate: -0.000812, last_funding_rate: -0.0008, next_funding_time: Date.now() + 479 * 60_000 }] } }; }

function chartReply(url) {
  const q = url.searchParams;
  if (url.pathname.endsWith("/config")) return { supported_resolutions: ["1", "3", "5", "15", "30", "60", "240", "1D", "1W"], supports_group_request: true, supports_search: false };
  if (url.pathname.endsWith("/symbol_info")) {
    return { s: "ok", symbol: ["PERP_ETH_USDC"], currency: ["USDC"], description: ["ETH / USDC"], minmovement: [1], pointvalue: [0.01], pricescale: [100],
      timezone: ["Etc/UTC"], type: ["crypto"], "base-currency": ["ETH"], "exchange-listed": ["Orderly"], "exchange-traded": ["Orderly"],
      "has-intraday": [true], "has-daily": [true], "session-regular": ["24x7"] };
  }
  const res = q.get("resolution") || "15", step = /D/.test(res) ? 86400 : /W/.test(res) ? 604800 : Number(res) * 60;
  const to = Math.min(Number(q.get("to")), Date.now() / 1000), out = { s: "ok", o: [], c: [], h: [], l: [], v: [], a: [], t: [] };
  for (let t = Math.max(Math.ceil(Number(q.get("from")) / step) * step, to - 2000 * step); t <= to; t += step) {
    const i = Math.floor(t / step), o = 1500 + 20 * Math.sin(i / 9), c = 1500 + 20 * Math.sin((i + 1) / 9);
    out.t.push(Math.floor(i * step)); out.o.push(o); out.c.push(c); out.h.push(Math.max(o, c) + 3); out.l.push(Math.min(o, c) - 3); out.v.push(10); out.a.push(15000);
  }
  return out;
}

// Runs in the page.
function readBadge() {
  const btn = document.querySelector(".nx-nav-chain button"), out = [];
  if (!btn) return ["no network badge in the header"];
  const face = btn.firstElementChild, r = face.getBoundingClientRect(), t = getComputedStyle(btn, "::after");
  if (Math.abs(r.width - r.height) > 0.5 || parseFloat(getComputedStyle(face).borderTopLeftRadius) < r.width / 2) out.push("the network badge is not a circle");
  if ([...face.querySelectorAll(".oui-absolute")].some((e) => e.getBoundingClientRect().width > 0)) out.push("the network badge still shows its corner triangle");
  const w = parseFloat(t.width), h = parseFloat(t.height);
  if (w < 44 || h < 44) out.push(`the network badge's tap area is ${w}×${h}, expected 44×44`);
  const bell = document.querySelector(".nx-nav-bell svg"), gap = bell && r.left - bell.getBoundingClientRect().right;
  if (bell && !document.querySelector(".nx-nav-msg") && (gap < 8 || gap > 12)) out.push(`the bell sits ${gap}px from the network badge, expected 8 to 12`);
  const mid = r.left + r.width / 2;
  for (const o of btn.closest(".nx-nav-chain").parentElement.querySelectorAll("button")) {
    const q = o.getBoundingClientRect();
    if (o !== btn && q.width && q.left < mid + w / 2 - 0.5 && q.right > mid - w / 2 + 0.5) out.push(`the network badge's tap area overlaps "${o.getAttribute("aria-label") || o.textContent}"`);
  }
  return out;
}

// The dock and Orderly's header must switch together at 1024px. /perp has Orderly's own bottom bar to lose, /proof has the ◆ launcher.
async function checkSwitch(width, route) {
  const label = `one bar, one header at ${width}px ${route}`;
  const ctx = await barContext(width, 1180);
  const page = await ctx.newPage();
  const problems = [];
  try {
    await openDrawn(page, route);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(500);
    const a = await page.evaluate(readBar);
    problems.push(...barVerdict({ width, bar: a.bar, scrollable: a.scrollable, maxGap: deadGapFor(route, width) }));
    problems.push(...shellVerdict({ width, docked: !!a.bar, nav: await page.evaluate(readShell) }));
    const w = await measure(page);
    if (w.scrollWidth > w.clientWidth) problems.push(`scrolls sideways (${w.scrollWidth} > ${w.clientWidth})`);
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: path.join(shots, `switch${route.replace(/\W+/g, "_")}_${width}.png`) });
    }
  } catch (e) {
    problems.push(`did not load: ${(e && e.message) || e}`);
  }
  await ctx.close();
  return { route: label, ok: problems.length === 0, problems };
}

// Runs in the page. "Feed" is a link only the desktop header prints; the launcher is the one fixed box at z-index 900.
function readShell() {
  const box = (e) => { const r = e && e.getBoundingClientRect(); return r && r.width && r.height ? r : null; };
  const head = document.querySelector(".oui-scaffold-topNavbar");
  const dock = box(document.querySelector(".nx-bottom-nav"));
  const orb = box([...document.querySelectorAll("div")].find((d) => { const s = getComputedStyle(d); return s.position === "fixed" && s.zIndex === "900"; }));
  return { deskHeader: !!head && [...head.querySelectorAll("a, button")].some((e) => e.textContent.trim() === "Feed" && box(e)),
    sdkBar: !!box(document.querySelector(".oui-scaffold-bottomNav")), burger: !!(head && box(head.querySelector('[aria-label="Open navigation menu"]'))),
    orbOnDock: !!(dock && orb && orb.left < dock.right && orb.right > dock.left && orb.top < dock.bottom && orb.bottom > dock.top) };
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

// Lab Smart on a phone: consensus on one row, no sideways scroll, the first wallet in the upper half and two above the bar.
async function checkSmartFold(route) {
  const ctx = await barContext(360, 800);
  const json = (body) => ({ status: 200, body: JSON.stringify(body), headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  const coins = ["ETH", "BTC", "HYPE", "SOL"];
  const traders = Array.from({ length: 8 }, (_, i) => ({ address: "0x1337" + String(i).padStart(36, "0"), source: "hl", pnl: 125000 - i * 1000, pnlLabel: "30d realized", roi: 0.4,
    positions: coins.map((coin) => ({ coin, sym: "PERP_" + coin + "_USDC", side: "LONG", szUsd: 50000, entry: 100, uPnl: 10, tradeable: true })) }));
  const tracked = Object.fromEntries(traders.map((t) => [t.address, { scored: true, tier: { tier: "POSITIVE" }, operatorScore: 55, gradedWindows: 8, winWindows: 5, netRealized: 1000, netWatched: 500, daysTracked: 9 }]));
  await ctx.route(/\/smart\/board/, (r) => r.fulfill(json({ traders, makerRule: MAKER_RULE })));
  await ctx.route(/\/smart\/events/, (r) => r.fulfill(json({ events: [] })));
  await ctx.route(/\/smart\/xray\/tracked/, (r) => r.fulfill(json({ tracked })));
  const problems = [];
  try {
    const page = await ctx.newPage();
    await openDrawn(page, route);
    const m = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".nx-sm-wallet")].map((e) => e.getBoundingClientRect());
      const strip = document.querySelector(".nx-sm-consensus");
      const bar = document.querySelector(".nx-bottom-nav");
      if (!bar) throw new Error("no bottom bar to measure against");
      return { rows: rows.map((r) => [Math.round(r.top), Math.round(r.bottom)]), bar: Math.round(bar.getBoundingClientRect().top),
        pills: strip ? new Set([...strip.querySelectorAll("button")].map((b) => Math.round(b.getBoundingClientRect().top))).size : 0,
        overflow: document.documentElement.scrollWidth - innerWidth };
    });
    console.log("smart fold " + JSON.stringify(m));
    if (m.pills !== 1) problems.push("consensus pills are on " + m.pills + " rows, not 1");
    if (m.overflow > 0) problems.push("the page scrolls sideways by " + m.overflow + "px");
    if (!m.rows.length || m.rows[0][0] > 400) problems.push("the first wallet does not start in the upper half: " + JSON.stringify(m.rows[0]));
    if (m.rows.filter((r) => r[1] <= m.bar).length < 2) problems.push("fewer than 2 full wallets above the bottom bar");
  } catch (e) { problems.push(String(e.message).split("\n")[0]); }
  await ctx.close();
  return { route: route + " first fold", ok: !problems.length, problems };
}
