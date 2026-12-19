// The X-loop + mobile polish pass (borst 2026-12-19): bottom clearance for the floating copilot button on the two X-loop views,
// the verified pill on /feed call cards, the bio reminder after a claim, and the claim-to-share funnel tag.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readingShell, readingShellClearLauncher, LAUNCHER_CLEAR_PHONE, LAUNCHER_CLEAR_DESKTOP } from "./pageShell.mjs";
import { BIO_CODE_REMINDER } from "./xHandle.mjs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const feed = src("../pages/feed/index.tsx");
const page = src("../pages/feed/XHandle.tsx");

test("launcher clearance: the shell keeps its rails and top, and the bottom clears the phone button / desktop orb", () => {
  assert.equal(readingShellClearLauncher(true, { top: 16 }).padding, "16px 16px calc(var(--nx-safe-bottom, 0px) + 140px)");
  assert.equal(readingShellClearLauncher(false, { top: 26 }).padding, "26px 24px calc(var(--nx-safe-bottom, 0px) + 96px)");
  for (const m of [true, false]) {
    const a = readingShellClearLauncher(m, { top: 8 });
    const b = readingShell(m, { top: 8 });
    assert.deepEqual({ ...a, padding: 0 }, { ...b, padding: 0 }, "same width, centering and box model");
  }
  // The numbers come from the launcher: a 44px button at 84px (phone), a 52px orb at 16px (desktop), plus a gap. If the launcher moves, this fails.
  const l = src("../components/NexusAssistant.tsx");
  assert.match(l, /\$\{84 \+ bannerH\}px/);
  assert.match(l, /width: 44, height: 44/);
  assert.match(l, /width: 52, height: 52/);
  assert.ok(LAUNCHER_CLEAR_PHONE >= 84 + 44 + 8 && LAUNCHER_CLEAR_DESKTOP >= 16 + 52 + 8);
});

test("only the two X-loop views take the clearance; the shared feed shell is unchanged for every other tab", () => {
  assert.match(feed, /view === "ranks" && ranksBoard === "x" \? readingShellClearLauncher\(isMobile, \{ top: 16 \}\) : readingShell\(isMobile, \{ top: 16, bottom: 16 \}\)/);
  assert.equal((feed.match(/readingShellClearLauncher\(/g) || []).length, 1);
  assert.match(page, /readingShellClearLauncher\(isMobile, \{ top: isMobile \? 18 : 26 \}\)/);
  assert.doesNotMatch(src("../components/orderlyProvider/deferredWallet.tsx"), /readingShellClearLauncher/);
});

test("/feed: the verified pill is its own component, drawn once from the server's sourceVerified flag with or without a post, in theme tokens only", () => {
  assert.match(feed, /verified=\{thesis\.sourceVerified === true\}/, "FromXLink keeps the flag only to word its tooltip");
  const from = feed.slice(feed.indexOf("function FromXLink"), feed.indexOf("/** The ✓ VERIFIED / ✓ VERIFIED AUTHOR pill"));
  assert.doesNotMatch(from, /VERIFIED/, "FromXLink draws no pill: it is only for calls that have a sourcePost");
  assert.doesNotMatch(from, /\{verified && \(/);
  const pill = feed.slice(feed.indexOf("function VerifiedPill"), feed.indexOf("type FeedThesis"));
  assert.match(pill, /flexShrink: 0/, "the pill never shrinks: the handle text gives way first at 360px");
  assert.match(pill, /C\.borderStrong/);
  assert.match(pill, /C\.text\.bright/);
  assert.match(pill, /✓\{compact \? " VERIFIED" : " VERIFIED AUTHOR"\}/);
  assert.doesNotMatch(pill, /#[0-9a-fA-F]{6}\b/, "theme tokens only");
  assert.doesNotMatch(pill, /· ✓ Verified author/, "the old inline text is gone, not doubled");
  // one render site, gated on the flag alone (not on sourcePost), so an imported call is not drawn twice
  assert.equal((feed.match(/<VerifiedPill/g) || []).length, 1);
  assert.match(feed, /\{thesis\.sourceVerified === true && \(\s*<VerifiedPill value=\{thesis\.sourcePost\} compact=\{isMobile\} \/>\s*\)\}/);
  assert.doesNotMatch(feed, /sourcePost &&[^\n]*VerifiedPill/);
  // after FromXLink in the header row: an imported call reads "· @handle ↗ ✓ VERIFIED", a native one "· ✓ VERIFIED"
  const row = feed.slice(feed.indexOf("<FromXLink value={thesis.sourcePost}"));
  assert.ok(row.indexOf("<VerifiedPill") > 0 && row.indexOf("<VerifiedPill") < row.indexOf("thesis.onChainId !== undefined"));
});

test("sourceVerified type comment states #815's contract: author wallet holds a verified handle, imported calls keep the post-handle match", () => {
  const line = feed.split("\n").find((l) => l.includes("sourceVerified?: boolean"));
  assert.ok(line);
  assert.match(line, /author wallet holds a verified X handle/);
  assert.match(line, /imported call/);
  assert.doesNotMatch(line, /posted by the wallet that verified the post’s @handle \(app/);
});

test("bio reminder: the exact line, only for the wallet that just verified, and not also baked into the claim message", () => {
  assert.equal(BIO_CODE_REMINDER, "You can remove the verification code from your X bio now.");
  assert.match(page, /\{mine && justVerified && \(\s*<div[^>]*>\{BIO_CODE_REMINDER\}<\/div>\s*\)\}/);
  assert.equal((page.match(/BIO_CODE_REMINDER\}/g) || []).length, 1);
  assert.doesNotMatch(page, /take the code out of your bio/);
});

test("claim-to-share funnel tag: only the post-claim card's share link reports claim_share_click", () => {
  assert.match(page, /import \{ trackFunnel \} from "@\/lib\/funnelClient\.mjs";/);
  assert.equal((page.match(/trackFunnel\("claim_share_click"\)/g) || []).length, 1);
  const prompt = page.slice(page.indexOf("function ClaimSharePrompt"), page.indexOf("function Tile"));
  assert.match(prompt, /<a href=\{p\.href\}[^>]*onClick=\{\(\) => \{ trackFunnel\("claim_share_click"\); \}\}>/);
  const shareOnX = page.slice(page.indexOf("function ShareOnX"), page.indexOf("function ClaimSharePrompt"));
  assert.doesNotMatch(shareOnX, /trackFunnel/, "the regular Share on X button is not tagged");
});
