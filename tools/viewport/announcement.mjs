#!/usr/bin/env node
// An active Orderly announcement on the BUILT app, while its markdown parser is still downloading (2026-12-22).
// markdown-it loads with the first announcement instead of on every route (.yarn/patches, ui-notification). A card must
// say its words at once as plain text, then redraw formatted when the parser lands, with no tap and no reload.
//
//   yarn build
//   NODE_PATH=$(npm root -g) node tools/viewport/announcement.mjs [--dir build/client]
//
// Offline like viewport360.mjs: the announcement is a fixture, every other request off the local build is aborted.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { VIEWPORT, isLocal } from "./viewportRules.mjs";

const HOLD_MS = 4000;
// `*slowly*` is formatted only by the real parser; the plain stand-in keeps the stars, so the two states can be told apart.
const PLAIN = "Withdrawals run *slowly* today";
const FORMATTED = "Withdrawals run slowly today";

const i = process.argv.indexOf("--dir");
const dir = path.resolve(i >= 0 ? process.argv[i + 1] : "build/client");
const graph = JSON.parse(fs.readFileSync(path.join(dir, "..", "bundle-graph.json"), "utf8"));
const parserChunks = Object.entries(graph.chunks).filter(([, c]) => c.pkgs["markdown-it"]).map(([f]) => `/${f}`);

const now = Date.now();
const row = {
  announcement_id: 900001, message: "Test notice", url: null, i18n: {}, type: "ANNOUNCEMENT", category: "UPDATES", slug: "test-notice",
  is_official: true, updated_time: now, published_time: now, notification_card_end_time: now + 864e5,
  translations: { en: { title: "Test notice", content: "**Withdrawals** run *slowly* today\n\n<script>window.__pwned = 1" } },
};
const reply = { success: true, timestamp: now, data: { last_updated_time: now, meta: { total: 1, records_per_page: 20, current_page: 1 }, rows: [row] } };

const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = http.createServer((req, res) => {
  let f = path.join(dir, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dir, "index.html");
  res.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();

/** announce: serve the fixture · parser: "late" (held HOLD_MS) or "fail" (never arrives). Returns what the page did. */
async function run({ announce, parser }) {
  const ctx = await browser.newContext({ viewport: VIEWPORT, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  let asked = 0;
  const pageErrors = [];
  await ctx.routeWebSocket(/.*/, () => {});
  await ctx.route("**/*", async (r) => {
    const url = r.request().url();
    if (!isLocal(url, origin)) {
      if (announce && /\/v2\/public\/announcement(\/active)?(\?|$)/.test(url)) return r.fulfill({ json: reply, headers: { "access-control-allow-origin": "*" } });
      return r.abort("internetdisconnected");
    }
    if (parserChunks.includes(new URL(url).pathname)) {
      asked++;
      if (parser === "fail") return r.abort("failed");
      await new Promise((z) => setTimeout(z, HOLD_MS));
    }
    return r.continue().catch(() => {});
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => pageErrors.push(String(e?.message || e)));
  let loads = 0;
  page.on("load", () => { loads++; });
  await page.goto(`${origin}/lab`, { waitUntil: "load" });
  await page.waitForFunction(() => !document.querySelector("#root .nx-loading, #root .nx-boot"), null, { timeout: 30000 });
  // the smallest element that says the notice, whitespace folded
  const said = (needle, timeout) => page.waitForFunction((t) => [...document.querySelectorAll("#root *, body > div *")]
    .some((e) => e.offsetParent && e.textContent.replace(/\s+/g, " ").trim().startsWith(t) && e.textContent.length < 200), needle, { timeout }).then(() => true, () => false);
  const out = { plain: false, formatted: false };
  if (announce) {
    out.plain = await said(PLAIN, 15000);
    if (parser !== "fail") out.formatted = await said(FORMATTED, HOLD_MS + 6000);
    else await page.waitForTimeout(1500);
  } else await page.waitForTimeout(3000);
  out.scriptRan = await page.evaluate(() => window.__pwned === 1);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${announce ? parser : "none"}.png` });
  await ctx.close();
  return { ...out, asked, pageErrors, loads };
}

const checks = [];
const check = (name, ok, got) => { checks.push(ok); console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `  ${JSON.stringify(got)}`}`); };
try {
  check("the parser is its own file, off every page's first load", parserChunks.length === 1 && !Object.values(graph.chunks).some((c) => c.imports.includes(parserChunks[0].slice(1))), parserChunks);
  const [none, late, fail] = await Promise.all([run({ announce: false, parser: "late" }), run({ announce: true, parser: "late" }), run({ announce: true, parser: "fail" })]);
  check("no announcement: the parser is never downloaded", none.asked === 0, none);
  check("announcement, parser late: the card reads at once as plain text", late.plain && late.asked === 1, late);
  check("parser lands: the card redraws formatted by itself", late.formatted, late);
  check("parser never arrives: the card still reads, and the page doesn't reload", fail.plain && fail.asked >= 1 && fail.loads === 1, fail);
  check("markup in a notice never runs, and no page error", ![none, late, fail].some((r) => r.scriptRan || r.pageErrors.length), { none, late, fail });
} finally {
  await browser.close();
  server.close();
}
process.exit(checks.every(Boolean) ? 0 : 1);
