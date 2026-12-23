// Brand copy guard (2026-12-23): strategies, not bots, in user-facing app copy;
// the boot screen is mark/name only (no status line); no Discord/Telegram channel
// is advertised (borst 2026-12-19). Images can't be read here: look at them when
// one changes. Run: node --test tools/brandCopy.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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
