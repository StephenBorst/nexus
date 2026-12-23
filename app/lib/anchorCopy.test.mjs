// On-chain anchoring is OFF (ONCHAIN_ANCHOR_LIVE="false" in nexus-ledger-anchor + lab-api wrangler.toml; borst
// 2026-11-26 "keep it off, $0"). While it is off, no public copy may say the record is anchored on-chain: the ledger
// is hash-chained and recomputable, and that is what we say. The /proof footer no longer links the switched-off
// Arbitrum anchor contract or its frozen Sep 12, 2026 tx. Turning anchoring back on = its own PR that flips both flags
// and can then restore the words and link.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const flag = (p) => (read(p).match(/^ONCHAIN_ANCHOR_LIVE\s*=\s*"([^"]*)"/m) || [])[1];

test("anchoring off ⇒ no public copy claims the record is anchored on-chain", () => {
  const off = flag("workers/nexus-ledger-anchor/wrangler.toml") !== "true" && flag("workers/nexus-lab-api/wrangler.toml") !== "true";
  if (!off) return;
  const files = [
    "public/llms.txt", "workers/nexus-lab-api/ogCards.mjs", "app/pages/lab/SharePoster.tsx", "app/pages/lab/AgentView.tsx",
    "marketing/VOICE.md", "marketing/play-store/listing.md", "marketing/solana-dapp-store/listing.md", "marketing/distribution-kit.md",
  ];
  for (const f of files) assert.doesNotMatch(read(f), /anchored on[- ]?(arbitrum|chain)|on-?chain-anchored/, f);
  const proof = read("app/pages/proof/index.tsx");
  assert.doesNotMatch(proof, /Verify on Arbitrum/, "no Arbitrum link to an anchor that posts nothing");
  assert.doesNotMatch(proof, /On-chain record|onChain\?\.verified/, "the /proof footer omits the switched-off Arbitrum anchor link while anchoring is off");
});

// Registering a call on Arbitrum is a wallet step that not every published call takes (a failed one still publishes),
// so no copy says every call is stamped on-chain. What holds for all of them: our server's clock, frozen levels, the grade.
test("the Lab's welcome and llms.txt never say a published call is stamped on-chain, and llms.txt says strategies", () => {
  for (const f of ["app/pages/lab/Onboarding.tsx", "public/llms.txt"]) assert.doesNotMatch(read(f), /time-?stamped on-?chain/i, f);
  assert.doesNotMatch(read("public/llms.txt"), /\bbots\b/i);
});

test("the call page says a call is graded from public price, never on-chain", () => {
  const page = read("app/pages/thesis/index.tsx");
  assert.match(page, /from public price<\/b>/);
  assert.doesNotMatch(page, /on-?chain vs|graded on-?chain/i);
});

test("no marketing text says calls are stamped, graded, anchored or written on-chain, and ours are strategies, not bots", () => {
  const files = readdirSync(new URL("../../marketing/", import.meta.url), { recursive: true }).filter((f) => /\.(md|html)$/.test(f)).map((f) => `marketing/${f}`);
  assert.ok(files.length > 10);
  for (const f of files) {
    const t = read(f).replace(/\s+(>\s+)?/g, " ");
    assert.doesNotMatch(t, /(time-?)?stamped\W+on-?chain|(anchored|anchors it|committed|registered|published?( it)?)\W+(on-?chain|to arbitrum|on arbitrum)|on-?chain[- ](anchor|graded|grading|track record)|grades?( the result| every close)? on-?chain|record on-?chain|receipts? on-?chain|proof is on-?chain|graded · anchored/i, f);
    assert.doesNotMatch(t, /30\+ (trading )?bots|every bot shows|paper bots/i, f);
  }
});
