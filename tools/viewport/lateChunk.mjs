#!/usr/bin/env node
// The freeze test (2026-12-22). Loads the BUILT app with a connected wallet and holds back the page's own lazy chunk for
// 2 s, as a slow phone does. A route FAILS if the page stops answering, never draws, or the wallet is asked again and
// again (the wallet tree being rebuilt while the chunk is awaited).
//
//   yarn build
//   NODE_PATH=$(npm root -g) node tools/viewport/lateChunk.mjs [--dir build/client] [/lab …]
//
// The bug: the only Suspense boundary sat ABOVE the wallet providers, so a late chunk threw the whole uncommitted tree away.
// wagmi reconnects while it renders, which scheduled the next render at once, and the chunk never got a turn to load.
// The mock wallet answers instantly on purpose: that is the worst case, and it froze every route, every run.
// Offline like viewport360.mjs: every request that isn't the local build is aborted.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { VIEWPORT, isLocal } from "./viewportRules.mjs";

// route → the page source whose chunk is held back (its own chunk, not the layout's).
export const LATE_ROUTES = {
  "/portfolio/setting": "app/pages/portfolio/Setting.tsx",
  "/lab": "app/pages/lab/index.tsx",
  "/proof": "app/pages/proof/index.tsx",
  "/perp/PERP_ETH_USDC": "app/pages/perp/SimpleView.tsx",
  "/feed": "app/pages/feed/index.tsx",
};
export const HOLD_MS = 2000;
export const STUCK_MS = 5000;        // no answer from the page for this long = frozen
export const MAX_WALLET_CALLS = 30;  // measured: 3–6 with the fix, ~90 and up without it

/** The built file that holds `src` (bundle-graph.json, written by the build), or null. */
export function chunkOf(graph, src) {
  const hit = Object.entries(graph?.chunks || {}).find(([, c]) => (c.src || []).includes(src));
  return hit ? `/${hit[0]}` : null;
}

/** One route's verdict: plain lines, none = pass. A run that proved nothing (chunk not held, no wallet) fails too. */
export function lateVerdict({ held, frozen, drawn, walletCalls }) {
  const out = [];
  if (!held) out.push("the page chunk was never requested, so nothing was tested");
  if (frozen) return [...out, `the page stopped answering for ${STUCK_MS / 1000}s (frozen)`];
  if (!drawn) out.push("the page never drew");
  if (!walletCalls) out.push("the mock wallet was never asked, so no connected wallet was tested");
  else if (walletCalls > MAX_WALLET_CALLS) out.push(`the wallet was asked ${walletCalls} times (limit ${MAX_WALLET_CALLS}): its providers are being rebuilt`);
  return out;
}

// Runs in the page before any script: a returning MetaMask session, answering instantly.
function connectedWallet() {
  const addr = "0x8f3C1e0C2f7b1b2a4D5e6F7a8B9c0D1e2F3a4b5C";
  const set = (k, v) => localStorage.setItem(k, v);
  set("orderly:connectorKey", '"EVM"');
  set("orderly:wallet-info", JSON.stringify({ label: "MetaMask" }));
  set("wagmi.recentConnectorId", '"io.metamask"');
  set("orderly_mainnet_address", addr);
  window.__walletCalls = 0;
  const provider = {
    isMetaMask: true, on() { return this; }, addListener() { return this; }, removeListener() { return this; }, off() { return this; },
    async request({ method }) {
      window.__walletCalls++;
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [addr];
      if (method === "eth_chainId") return "0xa4b1";
      if (method === "net_version") return "42161";
      if (method === "eth_getBalance") return "0x0";
      return null;
    },
  };
  window.ethereum = provider;
  const detail = Object.freeze({ info: { uuid: "350670db-19fa-4704-a166-e52e178b59d2", name: "MetaMask", icon: "data:image/svg+xml,<svg/>", rdns: "io.metamask" }, provider });
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
}

const within = (p, ms, late) => Promise.race([p, new Promise((r) => setTimeout(() => r(late), ms))]);

async function checkRoute(chromium, origin, route, file) {
  const browser = await chromium.launch(); // its own browser: a frozen page can hang close()
  const ctx = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  let held = false;
  await ctx.addInitScript(connectedWallet);
  await ctx.routeWebSocket(/.*/, () => {});
  await ctx.route("**/*", async (r) => {
    const url = r.request().url();
    if (!isLocal(url, origin)) return r.abort("internetdisconnected");
    if (new URL(url).pathname === file) { held = true; await new Promise((z) => setTimeout(z, HOLD_MS)); }
    return r.continue().catch(() => {});
  });
  const page = await ctx.newPage();
  await page.goto(origin + route, { waitUntil: "commit" });
  const read = () => page.evaluate(() => {
    const root = document.getElementById("root");
    return { calls: window.__walletCalls || 0, drawn: !!root && !root.querySelector(".nx-boot, .nx-loading") && root.childElementCount > 0 };
  }).catch(() => ({ calls: 0, drawn: false }));
  let frozen = false, last = { calls: 0, drawn: false }, drawnAt = 0;
  const end = Date.now() + 20000;
  while (Date.now() < end) {
    const got = await within(read(), STUCK_MS, "stuck");
    if (got === "stuck") { frozen = true; break; }
    last = got;
    if (held && got.drawn) drawnAt ||= Date.now(); else drawnAt = 0;
    if (drawnAt && Date.now() - drawnAt > 1500) break; // drawn and still answering
    await new Promise((r) => setTimeout(r, 150));
  }
  await within(browser.close().catch(() => {}), 3000);
  return { problems: lateVerdict({ held, frozen, drawn: last.drawn, walletCalls: last.calls }), walletCalls: last.calls };
}

async function main() {
  const argv = process.argv.slice(2);
  const i = argv.indexOf("--dir");
  const dir = path.resolve(i >= 0 ? argv.splice(i, 2)[1] : "build/client");
  const routes = argv.length ? argv : Object.keys(LATE_ROUTES);
  const graph = JSON.parse(fs.readFileSync(path.join(dir, "..", "bundle-graph.json"), "utf8"));
  const { chromium } = createRequire(import.meta.url)("playwright");
  const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
  const server = http.createServer((req, res) => {
    let f = path.join(dir, decodeURIComponent(req.url.split("?")[0]));
    if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dir, "index.html");
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream", "cache-control": "no-store" });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let failed = 0;
  for (const route of routes) {
    const file = chunkOf(graph, LATE_ROUTES[route]);
    const r = file ? await checkRoute(chromium, origin, route, file) : { problems: [`no chunk in the build holds ${LATE_ROUTES[route]}`] };
    if (r.problems.length) failed++;
    console.log(`${r.problems.length ? "FAIL" : "PASS"} ${route}${r.problems.length ? "" : `  (wallet asked ${r.walletCalls} times)`}`);
    for (const p of r.problems) console.log(`     - ${p}`);
  }
  console.log(`${routes.length - failed} of ${routes.length} routes survive a page chunk ${HOLD_MS / 1000}s late with a connected wallet.`);
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
