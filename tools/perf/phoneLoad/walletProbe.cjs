// Phase 2 (deferred wallet) checks on a built app, served by serve.mjs / serve-h2.mjs:
//   node walletProbe.cjs <origin> <build dir>
// 1. cold logged-out load of / /lab /proof /token: which wallet-stack chunks were requested (none expected);
// 2. Connect tap on a cold Slow-4G load: the pill shows, the swap happens, the pill clears, Privy's connect
//    drawer opens; page errors + React warnings listed;
// 3. a failed wallet download: the retry pill, then a tap that loads and opens the drawer;
// 4. returning-session keys, a privy_oauth_* return and VITE_LAZY_WALLET=false each load the stack at boot.
// "Wallet-stack chunks" = every JS file statically reachable from the privyConnector chunk that the entry
// doesn't already load (computed from the build itself).
const fs = require("fs"), path = require("path");
const { chromium, devices } = require("playwright");
const origin = process.argv[2], dir = process.argv[3];

// Edges: static imports/exports, and dynamic import("./x.js") (Vite keeps the literal).
const STATIC = /(?:import|export)\s*(?:[^"'()]*?from\s*)?["']\.\/([\w.-]+\.js)["']/g;
const DYNAMIC = /import\(\s*["']\.\/([\w.-]+\.js)["']\s*\)/g;
const src = (f) => fs.readFileSync(path.join(dir, "assets", f), "utf8");
function graph(start, { dynamic = false, stop = new Set() } = {}) {
  const seen = new Set(), stack = [...start];
  while (stack.length) {
    const f = stack.pop(); if (seen.has(f) || stop.has(f)) continue; seen.add(f);
    const s = src(f);
    for (const m of s.matchAll(STATIC)) stack.push(m[1]);
    if (dynamic) for (const m of s.matchAll(DYNAMIC)) stack.push(m[1]);
  }
  return seen;
}
const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
const entry = [...html.matchAll(/\/assets\/([\w.-]+\.js)/g)].map((m) => m[1]);
const files = fs.readdirSync(path.join(dir, "assets")).filter((f) => f.endsWith(".js"));
const privyChunk = files.find((f) => src(f).includes("VITE_PRIVY_APP_ID not set"));
// Everything the app can reach (every route, every lazy panel) WITHOUT going through the privy chunk:
// a chunk the wallet stack shares with a route (viem, Orderly's own modules) is not a wallet chunk.
const appSet = graph(entry, { dynamic: true, stop: new Set([privyChunk]) });
const WALLET = new Set([...graph([privyChunk], { dynamic: true })].filter((f) => !appSet.has(f)));
const WALLET_STATIC = new Set([...graph([privyChunk])].filter((f) => !appSet.has(f)));
const gz = (f) => require("zlib").gzipSync(fs.readFileSync(path.join(dir, "assets", f)), { level: 9 }).length;
const kb = (set) => Math.round([...set].reduce((a, f) => a + gz(f), 0) / 1024);
console.log(JSON.stringify({ walletChunks: WALLET.size, walletGzipKB: kb(WALLET), loadedOnTap: WALLET_STATIC.size, loadedOnTapGzipKB: kb(WALLET_STATIC), privyChunk }));

async function open(url, { throttle = false, seed = null, blockWallet = false, configPatch = null } = {}) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices["Pixel 5"], ignoreHTTPSErrors: true });
  if (seed) await ctx.addInitScript((s) => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, seed);
  const page = await ctx.newPage();
  const log = { wallet: [], errors: [], warnings: [] };
  page.on("pageerror", (e) => { const t = String(e.message || e); if (!/Failed to fetch/.test(t)) log.errors.push(t.slice(0, 200)); });
  page.on("console", (m) => {
    const t = m.text();
    // Third-party hosts are blocked in this harness (Orderly's socket, Amplitude, Privy's API): not app errors.
    if (m.type() === "error" && !/Failed to load resource|net::ERR|ERR_FAILED|status of|WebSocket|Amplitude|Failed to fetch/.test(t)) log.errors.push(t.slice(0, 200));
    if (/^Warning:|flushSync|Cannot update a component|Invalid hook|unmounted component|act\(/.test(t)) log.warnings.push(t.slice(0, 200));
  });
  const state = { block: blockWallet };
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== new URL(origin).origin) return r.abort();
    const f = u.pathname.split("/").pop();
    if (WALLET.has(f) || f === privyChunk) {
      log.wallet.push({ f, at: Date.now() });
      if (state.block) return r.abort();
    }
    if (configPatch && u.pathname === "/config.js") {
      const res = await r.fetch(); return r.fulfill({ response: res, body: configPatch(await res.text()) });
    }
    return r.continue();
  });
  if (throttle) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 562.5, downloadThroughput: 180000, uploadThroughput: 84375 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  }
  const t0 = Date.now();
  await page.goto(url, { waitUntil: "load", timeout: 180000 });
  return { browser, page, log, t0, state };
}
const CONNECT = '[data-testid="oui-testid-nav-bar-connectWallet-btn"]';
const content = (page) => page.waitForFunction(() => !!(document.getElementById("order-entry-submit-button") || document.getElementById("proof-reads-table")
  || [...document.querySelectorAll("[role=tablist]")].some((t) => /\bRuns\b/.test(t.innerText || "")) || /Spot|Swap/.test(document.querySelector("main")?.innerText || "")) && !document.querySelector(".nx-loading"), null, { timeout: 180000 });
const drawerOpen = (page) => page.waitForFunction(() => [...document.querySelectorAll("[role=dialog]")].some((d) => /wallet|EVM|Solana|email|log in/i.test(d.innerText || "")), null, { timeout: 60000 });

(async () => {
  // 1. cold loads
  for (const p of ["/", "/lab", "/proof", "/token"]) {
    const { browser, page, log } = await open(origin + p);
    await content(page).catch(() => {});
    await page.waitForTimeout(8000);
    const btn = await page.$(CONNECT);
    console.log(JSON.stringify({ check: "cold", path: p, walletChunks: log.wallet.length, names: log.wallet.map((w) => w.f), connectButton: !!btn, errors: log.errors }));
    await browser.close();
  }
  // 2. Connect tap, cold Slow 4G + 4x CPU
  {
    const { browser, page, log, state } = await open(origin + "/proof", { throttle: true });
    await content(page);
    const tap = Date.now();
    await page.click(CONNECT);
    const pill = await page.waitForFunction(() => /Loading wallet/.test(document.body.innerText), null, { timeout: 5000 }).then(() => Date.now() - tap).catch(() => -1);
    await drawerOpen(page);
    const opened = Date.now() - tap;
    const pillGone = await page.evaluate(() => !/Loading wallet/.test(document.body.innerText));
    await page.screenshot({ path: "connect-drawer.png" });
    console.log(JSON.stringify({ check: "tap", pillShownMs: pill, drawerOpenMs: opened, pillGone, walletChunksAfterTap: log.wallet.length, errors: log.errors, warnings: log.warnings, block: state.block }));
    await browser.close();
  }
  // 3. failed download, then retry
  {
    const { browser, page, log, state } = await open(origin + "/proof", { blockWallet: true });
    await content(page);
    await page.click(CONNECT);
    const failed = await page.waitForFunction(() => /load the wallet · tap to retry/.test(document.body.innerText), null, { timeout: 15000 }).then(() => true).catch(() => false);
    state.block = false;
    await page.click("text=tap to retry");
    const opened = await drawerOpen(page).then(() => true).catch(() => false);
    console.log(JSON.stringify({ check: "retry", failedPill: failed, drawerOpened: opened, errors: log.errors, warnings: log.warnings }));
    await browser.close();
  }
  // 4. boot signals
  const cases = [
    ["orderly address", { orderly_mainnet_address: "0x1111111111111111111111111111111111111111" }],
    ["orderly connectorKey", { "orderly:connectorKey": '"EVM"' }],
    ["privy token", { "privy:token": '"t"' }],
    ["wagmi", { "wagmi.store": JSON.stringify({ state: { connections: { __type: "Map", value: [["u", {}]] }, current: "u" } }) }],
    ["solana walletName", { walletName: '"Phantom"' }],
    ["MWA cache", { SolanaMobileWalletAdapterDefaultAuthorizationCache: '{"a":1}' }],
  ];
  const boot = async (label, url, opts) => {
    const { browser, page, log, t0 } = await open(url, opts);
    await content(page).catch(() => {});
    const firstWallet = log.wallet[0] ? log.wallet[0].at - t0 : null;
    console.log(JSON.stringify({ check: "boot", case: label, walletChunks: log.wallet.length, firstWalletMs: firstWallet, errors: log.errors.length }));
    await browser.close();
  };
  for (const [label, seed] of cases) await boot(label, origin + "/proof", { seed });
  await boot("privy_oauth_ return", origin + "/proof?privy_oauth_code=x&privy_oauth_state=y", {});
  await boot("VITE_LAZY_WALLET=false", origin + "/proof", { configPatch: (s) => s.replace('"VITE_LAZY_WALLET": "true"', '"VITE_LAZY_WALLET": "false"') });
  await boot("control: cold, no seed", origin + "/proof", {});
})();
