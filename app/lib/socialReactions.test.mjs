// Social reactions: the picker and chips show words + line marks, never emoji, while the
// stored keys stay exactly the set the lab-api allowlists (existing counts keep working).
// Run: node --test app/lib/socialReactions.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LIKE_REACTION, REACTION_PICKER, LEGACY_REACTIONS, reactionLabel } from "./socialReactions.mjs";

const read = (p) => readFileSync(new URL(p, new URL("../../", import.meta.url)), "utf8");
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

test("the picker is six short words, no emoji, each with its stored key", () => {
  assert.deepEqual(REACTION_PICKER.map((r) => r.label), ["Moon", "Up", "Down", "Hold", "Called", "Rekt"]);
  for (const r of [...REACTION_PICKER, ...LEGACY_REACTIONS]) {
    assert.doesNotMatch(r.label, EMOJI, r.label);
    assert.ok(r.label.length <= 6, `${r.label} wraps at 360px`);
    assert.equal(reactionLabel(r.key), r.label);
  }
  assert.equal(reactionLabel(LIKE_REACTION), "Like");
  // Legacy counts still get a word; an unknown key never renders raw.
  assert.deepEqual(LEGACY_REACTIONS.map((r) => r.label), ["Hit", "Miss"]);
  assert.equal(reactionLabel("anything-else"), "React");
});

test("the stored keys are exactly the lab-api allowlist, unchanged", () => {
  const routes = read("workers/nexus-lab-api/routes-feed.mjs");
  const allowed = routes.match(/ALLOWED_EMOJIS = \[([^\]]+)\]/)[1]
    .split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean);
  const keys = [LIKE_REACTION, ...REACTION_PICKER.map((r) => r.key), ...LEGACY_REACTIONS.map((r) => r.key)];
  assert.deepEqual([...keys].sort(), [...allowed].sort());
});

test("SocialBar renders labels and marks, with no emoji of its own", () => {
  const src = read("app/components/SocialBar.tsx");
  assert.doesNotMatch(src, EMOJI, "no emoji literal in SocialBar");
  assert.doesNotMatch(src, /PALETTE|palette/, "the emoji palette is gone, name and all");
  assert.match(src, /REACTION_PICKER\.map/);
  assert.match(src, /reactionLabel\(/);
  assert.match(src, /<ReactionMark label=/);
});
