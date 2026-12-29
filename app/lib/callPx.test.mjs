// Run: node --test app/lib/callPx.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { callPx } from "./callPx.mjs";

const read = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

test("a sub-cent price is never $0.00", () => {
  assert.equal(callPx(0.003469), "0.003469"); // PUMP
  assert.equal(callPx(0.00001234), "0.00001234");
  for (let v = 0.0099; v > 1e-8; v /= 3) assert.ok(Number(callPx(v)) > 0, `${v} reads ${callPx(v)}`);
});

test("bigger prices keep the look they had", () => {
  assert.equal(callPx(64100), "64,100.00");
  assert.equal(callPx(2.4167), "2.42");
  assert.equal(callPx(0.4321), "0.4321");
  assert.equal(callPx(0), "0.00");
  assert.equal(callPx(undefined), "0.00");
});

test("no call card, call page or share text rounds a level to cents by hand", () => {
  for (const f of ["app/pages/feed/index.tsx", "app/pages/thesis/index.tsx", "app/pages/trader/index.tsx"]) {
    const src = read(f);
    assert.match(src, /import \{ callPx[^}]*\} from "@\/lib\/callPx\.mjs"/, f);
    assert.doesNotMatch(src, /(entryPrice|stopLoss|takeProfit[12])\.toFixed\(/, f);
  }
});

test("a Feed card's Trade shows without a wallet", () => {
  const feed = read("app/pages/feed/index.tsx"), bar = read("app/components/SocialBar.tsx");
  assert.match(feed, /const tradable = eff === "ACTIVE" && !thesis\.gradedOutcome && thesis\.fillState !== "EXPIRED";/);
  assert.match(feed, /onTrade=\{tradable \? \(\) => navigate\(callTradeHref\(/);
  assert.match(bar, /\{onTrade && <Action icon="trade"/, "gated on the call alone, never on walletAddress");
});
