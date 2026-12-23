import test from "node:test";
import assert from "node:assert/strict";
import { avatarInitials, avatarSigil, safeAvatarSrc } from "./proofAvatar.mjs";

test("safeAvatarSrc allows http(s) and same-origin relative URLs only", () => {
  assert.equal(safeAvatarSrc("https://i.imgur.com/aWw3Ojr.jpeg"), "https://i.imgur.com/aWw3Ojr.jpeg");
  assert.equal(safeAvatarSrc("  /logo-mark.png "), "/logo-mark.png");
  assert.equal(safeAvatarSrc("javascript:alert(1)"), null);
  assert.equal(safeAvatarSrc("//evil.example/a.png"), null);
  assert.equal(safeAvatarSrc(""), null);
  assert.equal(safeAvatarSrc(null), null);
});

test("avatarInitials derives crisp 1-2 char uppercase monograms", () => {
  assert.equal(avatarInitials("borstxbt-agent"), "BA");
  assert.equal(avatarInitials("Ember"), "E");
  assert.equal(avatarInitials("Ember M"), "EM");
  assert.equal(avatarInitials("nxtest-agent"), "NA");
  assert.equal(avatarInitials("Paper Pilot"), "PP");
  assert.equal(avatarInitials("dwpa-probe"), "DP");
  assert.equal(avatarInitials("ResearchProbe02"), "RP");
  assert.equal(avatarInitials("0x3b2cd0961aec641fb9c821661d173eedf1bcfbe4"), "3B");
  assert.equal(avatarInitials("", "0xd9f7b3273b504e1473c3faba6341299d0ec9b449"), "D9");
  assert.equal(avatarInitials("", ""), "◆");
});

test("avatarSigil is deterministic, case-insensitive, and strictly bounded", () => {
  const a1 = avatarSigil("0x3B2Cd0961aec641fb9c821661d173eedf1bcfbe4");
  const a2 = avatarSigil("0x3b2cd0961aec641fb9c821661d173eedf1bcfbe4");
  assert.deepEqual(a1, a2);
  const b = avatarSigil("borstxbt-agent");
  const c = avatarSigil("Paper Pilot");
  assert.ok(["orbit", "diamond", "facets", "crosshair"].includes(a1.motif));
  assert.ok(["orbit", "diamond", "facets", "crosshair"].includes(b.motif));
  assert.ok(a1.lightX >= 24 && a1.lightX <= 47);
  assert.ok(a1.lightY >= 16 && a1.lightY <= 35);
  assert.ok(a1.rimAlpha >= 0.18 && a1.rimAlpha <= 0.28);
  assert.ok(a1.highlightAlpha >= 0.10 && a1.highlightAlpha <= 0.16);
  // Distinct seeds produce distinct hashes.
  assert.notEqual(a1.hash, b.hash);
  assert.notEqual(b.hash, c.hash);
});

import { readFileSync } from "node:fs";

test("/proof wires ProofAvatar, hairline pills, Obsidian rows, and drops dead ANCHOR_EXPLORER fallback", () => {
  const proof = readFileSync(new URL("../pages/proof/index.tsx", import.meta.url), "utf8");
  const avatar = readFileSync(new URL("../pages/proof/ProofAvatar.tsx", import.meta.url), "utf8");
  // Every list section + ProofEdgeCard uses ProofAvatar (6 total); engine callers use variant="engine".
  assert.equal((proof.match(/<ProofAvatar\b/g) || []).length, 6);
  assert.match(proof, /<ProofAvatar variant="engine"/);
  // Hairline pills replace boxy inline tags.
  assert.match(proof, /className="nx-proof-pill nx-proof-pill-caps">ENGINE</);
  assert.match(proof, /className="nx-proof-pill">\{a\.builder\}</);
  assert.match(proof, /nx-proof-pill-live/);
  // Dead contract fallback and switched-off historical On-chain record link removed from /proof footer.
  assert.doesNotMatch(proof, /ANCHOR_EXPLORER/);
  assert.doesNotMatch(proof, /0x57a698df84a44F3dA3dac3E08CA455a55A4eff84/);
  assert.doesNotMatch(proof, /On-chain record|onChain\?\.verified/);
  // No FAINT ink in /proof (below 4.5:1 contrast on dark obsidian).
  assert.doesNotMatch(proof, /\bFAINT\b|#52525b/);
  // ProofAvatar handles image load failures, uses the white Nexus mark, and renders 32/36px circles.
  assert.match(avatar, /onError=\{\(\) => setFailed\(true\)\}/);
  assert.match(avatar, /\/logo-mark\.png/);
  assert.match(avatar, /isMobile \? 32 : 36/);
  assert.match(avatar, /className="nx-avatar-ring"/);
});
