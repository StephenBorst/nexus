const { chromium, devices } = require('playwright');
(async () => {
// Cold mid-tier phone load: 4x CPU, Slow 4G (Lighthouse mobile: 562.5 ms RTT, 1.44 Mbps down, 675 kbps up).
// Third-party hosts are blocked (cloud sandbox can't reach Orderly/og), so numbers cover OUR bundle only.
const base = process.argv[2], paths = process.argv[3].split(","), runs = +(process.argv[4] || 3);
const out = [];
for (const p of paths) for (let i = 0; i < runs; i++) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices["Pixel 5"], ignoreHTTPSErrors: true });
  await ctx.addInitScript(() => {
    window.__lcp = 0; window.__appAt = 0; window.__realAt = 0; window.__contentAt = 0;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    const mo = new MutationObserver(() => { const r = document.getElementById("root"); if (r && !window.__appAt && !r.querySelector(".nx-boot") && r.childElementCount) { window.__appAt = performance.now(); } if (!window.__contentAt && (document.getElementById("order-entry-submit-button") || document.getElementById("proof-reads-table") || [...document.querySelectorAll("[role=tablist]")].some((t) => /\bRuns\b/.test(t.innerText || "")))) window.__contentAt = performance.now(); if (r && !window.__realAt && !r.querySelector(".nx-boot") && !document.querySelector(".nx-loading") && (r.innerText||"").length > 80) window.__realAt = performance.now(); });
    document.addEventListener("DOMContentLoaded", () => mo.observe(document.getElementById("root"), { childList: true, subtree: true }));
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 562.5, downloadThroughput: 180000, uploadThroughput: 84375 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const reqs = new Map(); // requestId -> {url, type, end, bytes}
  cdp.on("Network.responseReceived", (e) => reqs.set(e.requestId, { url: e.response.url, type: e.type, bytes: 0, end: 0 }));
  cdp.on("Network.loadingFinished", (e) => { const r = reqs.get(e.requestId); if (r) { r.bytes = e.encodedDataLength; r.end = e.timestamp; } });
  await page.route("**/*", (r) => { const u = new URL(r.request().url()); return u.origin === new URL(base).origin ? r.continue() : r.abort(); });
  const t0 = Date.now();
  await page.goto(base + p, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => window.__contentAt > 0, null, { timeout: 180000 }).catch(() => {});
  await page.waitForTimeout(4000);
  const m = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime || 0;
    const res = performance.getEntriesByType("resource");
    const jsBy = (t) => res.filter((r) => r.initiatorType === "script" || /\.js(\?|$)/.test(r.name)).filter((r) => r.responseEnd <= t).reduce((a, r) => a + r.transferSize, 0);
    return { fcp, lcp: window.__lcp, appAt: window.__appAt, realAt: window.__realAt, contentAt: window.__contentAt, load: nav.loadEventEnd, jsBeforeApp: jsBy(window.__appAt || 1e12), jsBeforeReal: jsBy(window.__realAt || 1e12), jsBeforeContent: jsBy(window.__contentAt || 1e12), jsTotal: jsBy(1e12), jsFiles: res.filter((r) => /\.js(\?|$)/.test(r.name)).length };
  });
  out.push({ path: p, run: i, ...m }); console.log(JSON.stringify(out.at(-1)));
  await browser.close();
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
for (const p of paths) { const r = out.filter((o) => o.path === p); console.log("MEDIAN", p, JSON.stringify(Object.fromEntries(["fcp","lcp","appAt","realAt","contentAt","load","jsBeforeApp","jsBeforeReal","jsBeforeContent","jsTotal","jsFiles"].map((k) => [k, Math.round(med(r.map((x) => x[k])))])))); }
})();
