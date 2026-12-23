// Renders the five store phone screenshots (1080×1920) from the REAL app: each one is a live capture of our own page under a
// short headline. Nothing on the screens is drawn by hand, so no image can show a result the app doesn't.
//   NODE_USE_ENV_PROXY=1 NODE_PATH=$(npm root -g) node marketing/play-store/phone-set.cjs https://trade.nexustradinglabs.com <out dir> [more dirs]
// Reads public GETs only; no wallet. Re-run it after a visible change, look at every image, then upload.
const { chromium } = require("playwright");
const fs = require("node:fs"), path = require("node:path");
const [base, ...outs] = process.argv.slice(2);
if (!base || !outs.length) { console.error("usage: phone-set.cjs <app url> <out dir> [more dirs]"); process.exit(2); }
const ROOT = path.join(__dirname, "../..");
const DATA = new Set(["og.nexustradinglabs.com", "api-evm.orderly.org", new URL(base).hostname]);

const SHOTS = [
  { file: "phone-1-trade", route: "/perp/PERP_ETH_USDC", head: "Perps, spot and the Lab in your pocket.", sub: "Your keys stay in your wallet." },
  // One of our own caller's graded LOSSES: no other trader's name in a store image, and the words match the picture.
  { file: "phone-2-calls", route: "/feed/thesis/0x3b2cd0961aec641fb9c821661d173eedf1bcfbe4/EMBERV3SOL_1797872400", head: "Every call graded in public.", sub: "Paste an X call or publish your own. Losses stay up.",
    prep: (p) => p.evaluate(() => { const n = [...document.querySelectorAll("*")].find((x) => !x.childElementCount && x.textContent.trim() === "Ember"); scrollTo(0, n.getBoundingClientRect().top + scrollY - 90); }) },
  { file: "phone-3-proof", route: "/proof", head: "30+ strategies on paper, in public.", sub: "Wins, losses and drawdown. The losing ones stay up.",
    // Sorted by trades, never by profit: the image must not be a pick of winners.
    prep: async (p) => { await p.locator("#proof-reads-table select").selectOption({ label: "Trades" }); await p.evaluate(() => { const s = document.querySelector("#proof-reads-table select"); scrollTo(0, s.getBoundingClientRect().bottom + scrollY - 60); }); } },
  { file: "phone-4-agent", route: "/lab?tab=agent", head: "Your rules. Hard limits.", sub: "Paper first. Daily loss cap. Kill switch. Live only when you say so." },
  { file: "phone-5-spot", route: "/token", head: "Spot swaps, Solana and EVM.", sub: "Your wallet signs every trade." },
];

const frame = (s, png) => `<!doctype html><meta charset="utf-8"><style>
${fonts}
*{box-sizing:border-box}html,body{margin:0;width:1080px;height:1920px;overflow:hidden;background:#0a0a0b;font-family:Manrope}
.light{position:absolute;inset:0;background:radial-gradient(60% 26% at 82% 4%,rgba(237,237,240,.13),transparent 70%),radial-gradient(70% 30% at 8% 62%,rgba(237,237,240,.07),transparent 70%)}
.brand{position:absolute;top:84px;left:84px;display:flex;align-items:center;gap:20px;color:#ededf0;font:700 34px/1 Manrope}
.brand img{height:54px}
h1{position:absolute;top:190px;left:84px;right:84px;margin:0;font:700 84px/1.06 Manrope;letter-spacing:-.03em;color:#ededf0;text-wrap:balance}
p{position:absolute;top:400px;left:84px;right:84px;margin:0;font:500 38px/1.35 Manrope;color:#a1a1aa;text-wrap:balance}
.phone{position:absolute;top:560px;left:130px;width:820px;height:1460px;border:10px solid #27272a;border-radius:76px 76px 0 0;overflow:hidden;background:#0a0a0b;box-shadow:0 0 120px rgba(237,237,240,.08)}
.phone img{display:block;width:100%}</style>
<div class="light"></div><div class="brand"><img src="data:image/png;base64,${mark}">Nexus Trading Labs</div>
<h1>${s.head}</h1><p>${s.sub}</p><div class="phone"><img src="data:image/png;base64,${png}"></div>`;
const b64 = (f) => fs.readFileSync(path.join(ROOT, f)).toString("base64");
const mark = b64("public/logo-mark.png");
const fonts = [["Medium", 500], ["SemiBold", 600], ["Bold", 700]].map(([f, w]) => `@font-face{font-family:Manrope;font-weight:${w};src:url(data:font/woff2;base64,${b64(`public/fonts/Manrope/Manrope-${f}.woff2`)})}`).join("");

(async () => {
  const browser = await chromium.launch();
  try {
    await Promise.all(SHOTS.map(async (s) => {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: "block", locale: "en-US" });
      await ctx.addInitScript(() => { localStorage.setItem("ntl_onboarded", "true"); localStorage.setItem("orderly_service_disclaimer_accepted", "true"); });
      await ctx.route("**/*", async (r) => {
        const q = r.request(), u = new URL(q.url());
        if (/^(data|blob):/.test(u.protocol) || u.hostname === "localhost") return r.continue();
        if (q.method() !== "GET" || !DATA.has(u.hostname)) return r.abort();
        try {
          const x = await fetch(u.href, { signal: AbortSignal.timeout(25000) });
          await r.fulfill({ status: x.status, contentType: x.headers.get("content-type") || "application/json", headers: { "access-control-allow-origin": "*" }, body: Buffer.from(await x.arrayBuffer()) });
        } catch { await r.abort().catch(() => {}); }
      });
      await ctx.routeWebSocket(/.*/, () => {});
      const page = await ctx.newPage();
      await page.goto(base + s.route, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => !document.querySelector("#root .nx-loading,#root .nx-boot") && (document.querySelector("#root")?.innerText.length || 0) > 200, null, { timeout: 60000 });
      await page.waitForTimeout(8000);
      if (s.prep) { await s.prep(page); await page.waitForTimeout(800); }
      const shot = (await page.screenshot()).toString("base64");
      await ctx.close();
      const out = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
      await out.setContent(frame(s, shot)); await out.evaluate(() => document.fonts.ready);
      for (const dir of outs) await out.screenshot({ path: path.join(dir, `${s.file}.png`) });
      await out.close();
      console.log(`${s.file}.png`);
    }));
  } finally { await browser.close(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
