// One cold load of a built page in headless Chromium, and its layout shifts. Shared by cls.mjs (the probe) and
// clsGate.mjs (CI). Pixel 5 or a given size, 4× CPU, Slow 4G; board data comes from `answer(url)`, everything else is
// aborted, and the price socket is stubbed (open, pinging, no ticks).
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { DATA_HOSTS, clsOf, contentFor, isDesktop } from "./clsRules.mjs";
import { TRADE_MODE_KEY } from "../../../app/lib/tradeMode.mjs";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const LATENCY_MS = 562.5, BYTES_PER_MS = 180;

/** answer(url) → { status, type, body } or throws (= that request fails). `now` = the clock the page starts at. */
export async function measure({ base, route, size, simple = false, answer, fresh = false, down = false, minWait = 0, now = null, linger = 0, shot = null }) {
  const browser = await chromium.launch();
  try {
    const [width, height] = (size || "").split("x").map(Number);
    const device = !size ? devices["Pixel 5"] : isDesktop(size) ? { viewport: { width, height } } : { ...devices["Pixel 5"], viewport: { width, height } };
    const ctx = await browser.newContext({ ...device, serviceWorkers: "block", timezoneId: "UTC", locale: "en-US" });
    await ctx.addInitScript(({ isFresh, startAt, modeKey }) => {
      // Recorded data ages: the page's clock starts when the data was read and runs on from there (timers untouched).
      if (startAt) {
        const Real = Date, shift = startAt - Real.now();
        window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } };
      }
      if (modeKey) try { localStorage.setItem(modeKey, "simple"); } catch { /* blocked */ }
      if (!isFresh) try { localStorage.setItem("ntl_onboarded", "true"); localStorage.setItem("orderly_service_disclaimer_accepted", "true"); } catch { /* blocked */ }
      const name = (n) => { if (!n) return "?"; const e = n.nodeType === 1 ? n : n.parentElement; if (!e) return "?"; const c = typeof e.className === "string" ? e.className.trim().split(/\s+/).slice(0, 3).join(".") : ""; return `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}${c ? "." + c : ""} "${(e.textContent || "").trim().slice(0, 32)}"`; };
      const box = (r) => [r.x, r.y, r.width, r.height].map(Math.round).join(",");
      window.__shifts = [];
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__shifts.push({ at: e.startTime, value: e.value, hadRecentInput: e.hadRecentInput, src: (e.sources || []).map((s) => `${name(s.node)} [${box(s.previousRect)}] -> [${box(s.currentRect)}]`) }); }).observe({ type: "layout-shift", buffered: true });
    }, { isFresh: fresh, startAt: now, modeKey: simple ? TRADE_MODE_KEY : null });
    await ctx.route("**/*", async (r) => {
      const q = r.request(), u = new URL(q.url());
      if (u.origin === new URL(base).origin || u.protocol === "data:" || u.protocol === "blob:") return r.continue();
      if (down || q.method() !== "GET" || !DATA_HOSTS.has(u.hostname)) return r.abort("internetdisconnected");
      try {
        const rec = await answer(q.url());
        // A fulfilled request skips Chrome's own throttle: wait what Slow 4G would (~5:1 gzip).
        await new Promise((ok) => setTimeout(ok, Math.max(minWait, LATENCY_MS + rec.body.length / 5 / BYTES_PER_MS)));
        await r.fulfill({ status: rec.status, body: rec.body, headers: { "content-type": rec.type, "access-control-allow-origin": "*" } });
      } catch { await r.abort("failed").catch(() => {}); }
    });
    await ctx.routeWebSocket(/.*/, (ws) => { const iv = setInterval(() => { try { ws.send(JSON.stringify({ event: "ping", ts: Date.now() })); } catch { clearInterval(iv); } }, 5000); ws.onClose(() => clearInterval(iv)); });
    const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: LATENCY_MS, downloadThroughput: 180000, uploadThroughput: 84375 });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.goto(base + route, { waitUntil: "load", timeout: 120000 });
    await page.waitForFunction(() => !document.querySelector("#root .nx-loading, #root .nx-boot") && document.querySelector("#root")?.childElementCount, null, { timeout: 90000 }).catch(() => {});
    if (!down) for (const sel of contentFor(route, size, simple)) await page.waitForSelector(sel, { state: "attached", timeout: 60000 }).catch(() => { throw new Error(`${sel} never drew: a page that isn't there can't be measured`); });
    // Settled = no shift for 6 s after the route is drawn (capped: a page that never settles still reports).
    const drawn = Date.now();
    for (let last = -1, same = 0; same < 6 && Date.now() - drawn < 30000;) { await page.waitForTimeout(1000); const n = await page.evaluate(() => window.__shifts.length); same = n === last ? same + 1 : 0; last = n; }
    if (linger) await page.waitForTimeout(linger);
    const shifts = await page.evaluate(() => window.__shifts);
    if (!(await page.evaluate(() => (document.querySelector("#root")?.innerText || "").length > 200))) throw new Error("the page is blank");
    if (shot) { fs.mkdirSync(path.dirname(shot), { recursive: true }); await page.screenshot({ path: shot }); }
    return { cls: clsOf(shifts), shifts };
  } finally { await browser.close(); }
}

/** The biggest jumps of one load, with what moved from where to where. */
export const shiftLines = (shifts, min = 0.005) => shifts.filter((s) => !s.hadRecentInput && s.value >= min)
  .flatMap((s) => [`  ${(s.at / 1000).toFixed(1)}s  ${s.value.toFixed(3)}`, ...s.src.slice(0, 5).map((x) => `      ${x}`)]);
