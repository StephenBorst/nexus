// Brand copy guard (2026-12-23): strategies, not bots, in user-facing app copy;
// the boot screen is mark/name only (no status line); no Discord/Telegram channel
// is advertised (borst 2026-12-19). Images can't be read here: look at them when
// one changes. Run: node --test tools/brandCopy.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("runtime config: strategies, no Discord/Telegram URL", () => {
  const config = read("public/config.js");
  assert.doesNotMatch(config, /trading bots/);
  assert.match(config, /Perp and spot trading terminal with an open public paper Lab\. Raw trade records, no hype\./);
  assert.match(config, /"VITE_DISCORD_URL": ""/);
  assert.match(config, /"VITE_TELEGRAM_URL": ""/);
});

test("boot screen: mark and name only, no status line", () => {
  const html = read("index.html");
  assert.match(html, /nx-boot-mark">\/\/ NEXUS TRADING LABS</);
  assert.doesNotMatch(html, /nx-boot-sub/);
  assert.doesNotMatch(html, /Strategies on paper, in public<\/div>/);
});

test("main-view labels carry no courtroom disclaimer", async () => {
  const { FLOW_HEAD, FLOW_NOTE } = await import("../app/lib/flowMap.mjs");
  const { REGIME_NOTE } = await import("../app/lib/regimeLine.mjs");
  const { REGIME_CHIP } = await import("../app/lib/notGradedChip.mjs");
  const { STRIP_TITLE } = await import("../app/lib/marketStrip.mjs");
  for (const s of [FLOW_HEAD, FLOW_NOTE, REGIME_NOTE, REGIME_CHIP, STRIP_TITLE]) {
    assert.doesNotMatch(s, /not a (trade )?signal|not a verdict/i, s);
  }
});

test("section titles and headings carry no trailing period (titles rule, 2026-12-28)", async () => {
  const { XRAY_TITLE } = await import("../app/lib/xraySnapshot.mjs");
  assert.ok(!XRAY_TITLE.endsWith("."), XRAY_TITLE);
  const walk = (dir) => readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })
    .flatMap((e) => e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith(".tsx") ? [`${dir}/${e.name}`] : []);
  for (const f of walk("app")) {
    const src = read(f);
    // Literal heading text and header-component title props only: tooltip title="…" sentences keep their periods.
    assert.doesNotMatch(src, /<h[1-6][^>]*>[^<{]*\.<\/h[1-6]>/, `${f}: heading ends with a period`);
    assert.doesNotMatch(src, /<(?:SectionHeader|NexusPageHeader)[^>]*\stitle="[^"]*\."/, `${f}: section title ends with a period`);
  }
  assert.doesNotMatch(read("app/pages/token/Index.tsx"), /Trade any token\./);
  assert.doesNotMatch(read("app/pages/token/Layout.tsx"), /Trade any token\./);
});
