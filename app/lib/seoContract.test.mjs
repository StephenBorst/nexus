// Unified SEO, link-preview, icon, manifest, and JSON-LD contract for nexus (trade.nexustradinglabs.com).
// Run: node --test app/lib/seoContract.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { routeMetaFor } from "./routeMeta.mjs";
import { ROOT_META, gateRoutePage } from "./seoGate.mjs";

const ROOT = new URL("../../", import.meta.url).pathname;
const read = (f) => readFileSync(`${ROOT}${f}`, "utf8");
const readBin = (f) => readFileSync(`${ROOT}${f}`);

const EXPECTED_DESC = "Perp and spot trading terminal with an open public paper Lab. Raw trade records, no hype.";
const EXPECTED_OG = "https://trade.nexustradinglabs.com/og-default-v4.png";
const EXPECTED_X = "https://x.com/nexustradinglab";

function pngSize(buf) {
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "valid PNG");
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test("index.html matches the unified brand SEO contract", () => {
  const html = read("index.html");
  assert.match(html, /<title>Nexus Trading Labs<\/title>/);
  assert.ok(html.includes(`<meta name="description" content="${EXPECTED_DESC}" />`));
  assert.ok(html.includes(`<meta property="og:description" content="${EXPECTED_DESC}" />`));
  assert.ok(html.includes(`<meta name="twitter:description" content="${EXPECTED_DESC}" />`));
  assert.ok(html.includes(`<meta property="og:site_name" content="Nexus Trading Labs" />`));
  assert.ok(html.includes(`<meta property="og:url" content="https://trade.nexustradinglabs.com/" />`));
  assert.ok(html.includes(`<link rel="canonical" href="https://trade.nexustradinglabs.com/" />`));
  assert.ok(html.includes(`<meta property="og:image" content="${EXPECTED_OG}" />`));
  assert.ok(html.includes(`<meta name="twitter:image" content="${EXPECTED_OG}" />`));
  assert.ok(html.includes(`<meta property="og:image:width" content="1200" />`));
  assert.ok(html.includes(`<meta property="og:image:height" content="630" />`));
  assert.ok(html.includes(`<meta property="og:image:alt" content="Nexus Trading Labs" />`));
  assert.ok(html.includes(`<meta name="twitter:image:alt" content="Nexus Trading Labs" />`));
  assert.equal((html.match(/property="og:site_name"/g) || []).length, 1);
  assert.ok(html.includes(`<meta name="twitter:card" content="summary_large_image" />`));
  assert.ok(html.includes(`<meta name="twitter:site" content="@nexustradinglab" />`));
  assert.ok(html.includes(`<meta name="theme-color" content="#050608" />`));
  assert.ok(html.includes(`<link rel="manifest" href="/manifest.webmanifest" />`));
  assert.doesNotMatch(html, /embed-mini\.png/i);
  assert.doesNotMatch(html, /discord\.gg|discord\.com|t\.me\//i);
});

test("JSON-LD in index.html includes Organization and WebApplication with sameAs linking X only", () => {
  const html = read("index.html");
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const org = blocks.find((b) => b["@type"] === "Organization");
  const app = blocks.find((b) => b["@type"] === "WebApplication");
  assert.ok(org, "Organization JSON-LD present");
  assert.ok(app, "WebApplication JSON-LD present");
  assert.equal(org.description, EXPECTED_DESC);
  assert.deepEqual(org.sameAs, [EXPECTED_X]);
  assert.equal(app.description, EXPECTED_DESC);
  assert.deepEqual(app.publisher.sameAs, [EXPECTED_X]);
});

test("edge route titles, root meta, og-default-v4.png, and dual manifests are consistent", async () => {
  assert.equal(ROOT_META.description, EXPECTED_DESC);
  assert.equal(ROOT_META.image, EXPECTED_OG);
  assert.equal(routeMetaFor("/perp/PERP_BTC_USDC").title, "Trade — Nexus Trading Labs");
  assert.equal(routeMetaFor("/proof").title, "Proof — Nexus Trading Labs");
  assert.equal(routeMetaFor("/lab").title, "Lab — Nexus Trading Labs");
  assert.equal(routeMetaFor("/token").title, "Spot — Nexus Trading Labs");
  assert.equal(routeMetaFor("/").title, "Nexus Trading Labs");
  assert.equal(routeMetaFor("/").url, "https://trade.nexustradinglabs.com/");
  assert.equal(routeMetaFor("/perp").title, "Perps — Nexus Trading Labs");
  assert.equal(routeMetaFor("/perp").url, "https://trade.nexustradinglabs.com/perp");
  assert.equal(routeMetaFor("/leaderboard").title, "Leaderboard — Nexus Trading Labs");
  assert.match(routeMetaFor("/lab").image, /\/og-lab-v4\.png$/);
  for (const r of ["/", "/proof", "/leaderboard", "/lab", "/perp", "/token"]) {
    const m = routeMetaFor(r);
    assert.ok(!m.title.endsWith("."), `${r} title has no trailing period`);
    assert.doesNotMatch(`${m.title} ${m.description}`, /\b(bot|bots|graded|CLEARED|PROVED)\b/i, r);
  }

  const html = read("index.html");
  const res = await gateRoutePage({ pathname: "/token", loadApp: async () => new Response(html, { headers: { "Content-Type": "text/html" } }) });
  const out = await res.text();
  assert.match(out, /<title>Spot — Nexus Trading Labs<\/title>/);
  assert.equal((out.match(/property="og:site_name"/g) || []).length, 1);
  assert.ok(out.includes(`<meta property="og:site_name" content="Nexus Trading Labs" />`));
  assert.ok(out.includes(`<meta name="twitter:site" content="@nexustradinglab" />`));
  assert.ok(out.includes(`<meta property="og:image" content="${EXPECTED_OG}" />`));
  assert.ok(out.includes(`<meta property="og:image:width" content="1200" />`));
  assert.ok(out.includes(`<meta property="og:image:height" content="630" />`));
  assert.ok(out.includes(`<meta property="og:image:alt" content="Spot" />`));
  assert.ok(out.includes(`<meta name="twitter:image:alt" content="Spot" />`));
  assert.equal((out.match(/twitter:image:alt/g) || []).length, 1, "one twitter:image:alt, the route one");
  const perpRes = await gateRoutePage({ pathname: "/perp", loadApp: async () => new Response(html, { headers: { "Content-Type": "text/html" } }) });
  const perpOut = await perpRes.text();
  assert.match(perpOut, /<title>Perps — Nexus Trading Labs<\/title>/);
  assert.ok(perpOut.includes(`<link rel="canonical" href="https://trade.nexustradinglabs.com/perp" />`));
  assert.ok(perpOut.includes(`<meta property="og:title" content="Perps — Nexus Trading Labs" />`));
  assert.ok(perpOut.includes(`<meta name="twitter:card" content="summary_large_image" />`));
  assert.ok(perpOut.includes(`<meta property="og:image" content="${EXPECTED_OG}" />`));

  assert.deepEqual(pngSize(readBin("public/og-default-v4.png")), [1200, 630]);
  assert.ok(existsSync(`${ROOT}public/manifest.webmanifest`));
  assert.equal(read("public/manifest.json"), read("public/manifest.webmanifest"));
  const manifest = JSON.parse(read("public/manifest.webmanifest"));
  assert.equal(manifest.description, EXPECTED_DESC);
  assert.equal(manifest.theme_color, "#050608");
  assert.equal(manifest.background_color, "#050608");
});

test("runtime config points at trade.nexustradinglabs.com with Obsidian theme-color", () => {
  const cfg = read("public/config.js");
  assert.ok(cfg.includes(`"VITE_SEO_SITE_URL": "https://trade.nexustradinglabs.com"`));
  assert.ok(cfg.includes(`"VITE_SEO_THEME_COLOR": "#050608"`));
  assert.ok(cfg.includes(`"VITE_SEO_SITE_DESCRIPTION": "${EXPECTED_DESC}"`));
  assert.ok(cfg.includes(`"VITE_APP_DESCRIPTION": "${EXPECTED_DESC}"`));
});

test("every twitter:image surface also carries twitter:image:alt (and og:image:alt)", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const files = [`${ROOT}index.html`];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === ".git") continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|mjs|js)$/.test(name) && !name.includes(".test.")) files.push(p);
    }
  };
  walk(`${ROOT}app`);
  walk(`${ROOT}workers`);
  walk(`${ROOT}functions`);
  let surfaces = 0;
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    if (!/twitter:image(?![\w:])/.test(src.replace(/twitter:image:alt/g, ""))) continue;
    surfaces += 1;
    assert.ok(src.includes("twitter:image:alt"), `${f}: twitter:image without twitter:image:alt`);
    assert.ok(src.includes("og:image:alt"), `${f}: twitter:image without og:image:alt`);
  }
  assert.ok(surfaces >= 8, `expected the known share surfaces, got ${surfaces}`);
});

test("favicon version parity: index.html and App.tsx link the same ?v=4 set (landing's version)", () => {
  const html = read("index.html");
  const app = read("app/App.tsx");
  for (const icon of ["/favicon.ico?v=4", "/favicon-48x48.png?v=4", "/favicon-192x192.png?v=4", "/favicon.svg?v=4", "/apple-touch-icon.png?v=4"]) {
    assert.ok(html.includes(`href="${icon}"`), `index.html ${icon}`);
    assert.ok(app.includes(`"${icon}"`), `App.tsx ${icon}`);
  }
  assert.ok(html.includes(`<meta name="twitter:image:alt" content="Nexus Trading Labs" />`));
});
