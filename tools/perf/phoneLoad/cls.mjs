#!/usr/bin/env node
// Layout shift (CLS) on a cold phone load of the BUILT app, with real board data. Read-only; no wallet, no key.
//
//   node tools/perf/phoneLoad/serve.mjs build/client 4173 &
//   NODE_USE_ENV_PROXY=1 NODE_PATH=$(npm root -g) node tools/perf/phoneLoad/cls.mjs http://localhost:4173 \
//     /perp/PERP_ETH_USDC,/proof --fixtures <dir> [--runs 3] [--jobs 2] [--viewport 360x800] [--fresh] [--down] [--shots <dir>]
//
// Pixel 5, 4× CPU, Slow 4G. Public GETs to the hosts in DATA_HOSTS are read once, kept in --fixtures, and replayed
// after that with a Slow 4G wait (a fulfilled request skips Chrome's own throttle), so before and after see the same
// bytes at the same time. Everything else is aborted. The price socket is stubbed: open, pinging, no ticks.
// --fresh = a first visit (onboarding + disclaimer up); --down = every board unread; --min-wait <ms> = slower boards.
// Score = web-vitals CLS: the worst session window (≤ 1 s between shifts, ≤ 5 s long), shifts after input left out.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const DATA_HOSTS = new Set(["og.nexustradinglabs.com", "api-evm.orderly.org"]);
const CONTENT = { "/perp": "#order-entry-submit-button, .oui-orderEntry", "/proof": "#proof-reads-table", "/lab": "[role=tablist]" };
const LATENCY_MS = 562.5, BYTES_PER_MS = 180;
const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv.splice(i, 2)[1] : null; };
const has = (n) => { const i = argv.indexOf(n); if (i >= 0) argv.splice(i, 1); return i >= 0; };
const fixtures = opt("--fixtures"), runs = +(opt("--runs") || 3), jobs = +(opt("--jobs") || 2), shots = opt("--shots"), size = opt("--viewport"), minWait = +(opt("--min-wait") || 0);
const fresh = has("--fresh"), down = has("--down");
const [base, list = "/perp/PERP_ETH_USDC,/proof"] = argv;
if (!base || !fixtures) { console.error("usage: cls.mjs <base> <routes> --fixtures <dir>"); process.exit(2); }
fs.mkdirSync(fixtures, { recursive: true });

// Time parameters change every load: they are not part of a recording's name.
const keyOf = (u) => { const x = new URL(u); for (const k of ["from", "to", "t", "_t", "v", "have"]) x.searchParams.delete(k); return createHash("sha1").update(x.href).digest("hex").slice(0, 16); };
const reading = new Map();
async function recorded(url) {
  const f = path.join(fixtures, keyOf(url) + ".json");
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  if (!reading.has(f)) reading.set(f, (async () => {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    const rec = { url, status: r.status, type: r.headers.get("content-type") || "application/json", body: await r.text() };
    if (r.ok) fs.writeFileSync(f, JSON.stringify(rec));
    return rec;
  })());
  return reading.get(f);
}

async function load(browser, route, run) {
  const [width, height] = (size || "").split("x").map(Number);
  const device = !size ? devices["Pixel 5"] : width >= 768 ? { viewport: { width, height } } : { ...devices["Pixel 5"], viewport: { width, height } };
  const ctx = await browser.newContext({ ...device, serviceWorkers: "block" });
  await ctx.addInitScript((isFresh) => {
    if (!isFresh) try { localStorage.setItem("ntl_onboarded", "true"); localStorage.setItem("orderly_service_disclaimer_accepted", "true"); } catch { /* blocked */ }
    const name = (n) => { if (!n) return "?"; const e = n.nodeType === 1 ? n : n.parentElement; if (!e) return "?"; const c = typeof e.className === "string" ? e.className.trim().split(/\s+/).slice(0, 3).join(".") : ""; return `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}${c ? "." + c : ""} "${(e.textContent || "").trim().slice(0, 32)}"`; };
    const box = (r) => [r.x, r.y, r.width, r.height].map(Math.round).join(",");
    window.__shifts = [];
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__shifts.push({ at: e.startTime, value: e.value, src: (e.sources || []).map((s) => `${name(s.node)} [${box(s.previousRect)}] -> [${box(s.currentRect)}]`) }); }).observe({ type: "layout-shift", buffered: true });
  }, fresh);
  await ctx.route("**/*", async (r) => {
    const q = r.request(), u = new URL(q.url());
    if (u.origin === new URL(base).origin || u.protocol === "data:" || u.protocol === "blob:") return r.continue();
    if (down || q.method() !== "GET" || !DATA_HOSTS.has(u.hostname)) return r.abort("internetdisconnected");
    try {
      const rec = await recorded(q.url());
      await new Promise((ok) => setTimeout(ok, Math.max(minWait, LATENCY_MS + rec.body.length / 5 / BYTES_PER_MS))); // ~5:1 gzip
      await r.fulfill({ status: rec.status, body: rec.body, headers: { "content-type": rec.type, "access-control-allow-origin": "*" } });
    } catch { await r.abort("failed").catch(() => {}); }
  });
  await ctx.routeWebSocket(/.*/, (ws) => { const iv = setInterval(() => { try { ws.send(JSON.stringify({ event: "ping", ts: Date.now() })); } catch { clearInterval(iv); } }, 5000); ws.onClose(() => clearInterval(iv)); });
  const page = await ctx.newPage(), cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: LATENCY_MS, downloadThroughput: 180000, uploadThroughput: 84375 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.goto(base + route, { waitUntil: "load", timeout: 120000 });
  // Settled = no shift for 6 s after the route is drawn (capped: a page that never settles still reports).
  await page.waitForFunction(() => !document.querySelector("#root .nx-loading, #root .nx-boot") && document.querySelector("#root")?.childElementCount, null, { timeout: 90000 }).catch(() => {});
  // A blank or failed page never shifts, so it would score a perfect 0: the route's own content must be there.
  const content = CONTENT[Object.keys(CONTENT).find((k) => route.startsWith(k))];
  if (content && !down) await page.waitForSelector(content, { state: "attached", timeout: 60000 }).catch(() => { throw new Error(`${content} never drew (is the server on a stale build?)`); });
  const drawn = Date.now();
  for (let last = -1, same = 0; same < 6 && Date.now() - drawn < 30000;) { await page.waitForTimeout(1000); const n = await page.evaluate(() => window.__shifts.length); same = n === last ? same + 1 : 0; last = n; }
  const shifts = await page.evaluate(() => window.__shifts);
  if (!(await page.evaluate(() => (document.querySelector("#root")?.innerText || "").length > 200))) throw new Error("the page is blank");
  if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${route.replace(/\W+/g, "_")}-${run}.png`) }); }
  await ctx.close();
  let best = 0, sum = 0, start = 0, prev = -1e9;
  for (const s of shifts) { if (s.at - prev > 1000 || s.at - start > 5000) { sum = 0; start = s.at; } sum += s.value; prev = s.at; best = Math.max(best, sum); }
  return { route, run, cls: best, shifts };
}

const work = list.split(",").flatMap((route) => Array.from({ length: runs }, (_, run) => ({ route, run }))), out = [];
await Promise.all(Array.from({ length: jobs }, async () => {
  for (let w; (w = work.shift());) { const browser = await chromium.launch(); try { out.push(await load(browser, w.route, w.run)); } catch (e) { console.log(`ERROR ${w.route} run ${w.run}: ${e.message.split("\n")[0]}`); process.exitCode = 1; } finally { await browser.close(); } }
}));
for (const route of list.split(",")) {
  const rs = out.filter((o) => o.route === route).sort((a, b) => a.cls - b.cls);
  if (!rs.length) continue;
  const mid = rs[Math.floor(rs.length / 2)];
  console.log(`\n${route}  CLS median ${mid.cls.toFixed(3)}  (runs ${rs.map((r) => r.cls.toFixed(3)).join(" / ")})`);
  for (const s of mid.shifts.filter((x) => x.value >= 0.005)) { console.log(`  ${(s.at / 1000).toFixed(1)}s  ${s.value.toFixed(3)}`); for (const x of s.src.slice(0, 5)) console.log(`      ${x}`); }
}
