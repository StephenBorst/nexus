// Early taps: fire a coin tap + an Ask BEFORE the deferred overlays mount; both must open.
const { chromium, devices } = require('playwright');
(async () => { const base = process.argv[2];
for (const which of ["market", "ask", "open"]) {
const b = await chromium.launch(); const ctx = await b.newContext({ ...devices["Pixel 5"], ignoreHTTPSErrors: true });
await ctx.addInitScript(() => { try { localStorage.setItem("ntl_onboarded", "true"); localStorage.setItem("orderly_service_disclaimer_accepted", "true"); localStorage.setItem("nexus_ai_seen", "1"); } catch {} });
const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 }); await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 562.5, downloadThroughput: 180000, uploadThroughput: 84375 });
await page.route("**/*", (r) => new URL(r.request().url()).origin === new URL(base).origin ? r.continue() : r.abort());
await page.goto(base + "/proof", { waitUntil: "commit" });
await page.waitForSelector("#proof-reads-table", { timeout: 120000 });
const before = await page.evaluate(() => ({ drawerChunk: performance.getEntriesByType("resource").some(r => /MarketDrawer-/.test(r.name)), copilotChunk: performance.getEntriesByType("resource").some(r => /NexusAssistant-/.test(r.name)) }));
await page.evaluate((which) => {
  if (which === "market") { window.__nxPendingMarket = "ETH"; window.__nxPendingRead = null; window.dispatchEvent(new CustomEvent("nexus:market", { detail: { coin: "ETH", read: null } })); }
  if (which === "ask") window.dispatchEvent(new CustomEvent("nexus:assistant-ask", { detail: { prompt: "early tap test" } }));
  if (which === "open") window.dispatchEvent(new CustomEvent("nexus:assistant-open"));
}, which);
const t0 = Date.now();
const sel = which === "market" ? 'section[aria-label="ETH market"]' : 'button[aria-label="New chat"]';
const ok = await page.waitForSelector(sel, { timeout: 60000 }).then(() => true).catch(() => false);
const askShown = which === "ask" ? await page.evaluate(() => document.body.innerText.includes("early tap test")) : null;
console.log(JSON.stringify({ which, overlaysMountedBeforeTap: before, opened: ok, msAfterTap: Date.now() - t0, promptInPanel: askShown }));
await b.close(); } })();
