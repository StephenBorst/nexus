// Arena vs the floating Nexus orb on desktop (borst 2026-12-21, 1920px / 1440px check): the orb covered Arena's last rows. Source pins:
// Arena's bottom padding clears the orb's height + bottom offset, the column can't reach the orb horizontally, and the launcher itself
// (placement, position, scroll-hide scope) is untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launcherPlacement } from "./launcherRules.mjs";
import { LAUNCHER_CLEAR_DESKTOP } from "./pageShell.mjs";

/**
 * Read a source file relative to app/.
 * @param {string} rel path under app/, e.g. "pages/arena/index.tsx"
 * @returns {string} the file's source text
 */
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

const arena = read("pages/arena/index.tsx");
const nexus = read("components/NexusAssistant.tsx");

// The orb's desktop geometry, read from NexusAssistant rather than restated, so this fails if either side drifts.
const orbRight = Number(nexus.match(/\{ right: "calc\(var\(--nx-safe-right, 0px\) \+ (\d+)px\)", bottom: "calc\(var\(--nx-nav-offset, var\(--nx-safe-bottom, 0px\)\) \+ (\d+)px\)" \}\)/)?.[1]);
const orbBottom = Number(nexus.match(/\{ right: "calc\(var\(--nx-safe-right, 0px\) \+ (\d+)px\)", bottom: "calc\(var\(--nx-nav-offset, var\(--nx-safe-bottom, 0px\)\) \+ (\d+)px\)" \}\)/)?.[2]);
const orbSize = Number(nexus.match(/width: (\d+), height: \d+, borderRadius: "50%",\n\s+background: "[^"]+", border: `1px solid \$\{GREEN\}`,\n\s+color: GREEN, fontFamily: "var\(--nx-font-ui\)", fontSize: 20/)?.[1]);

test("the desktop orb geometry is readable from source (16px right, 16px bottom, 52px)", () => {
  assert.equal(orbRight, 16);
  assert.equal(orbBottom, 16);
  assert.equal(orbSize, 52);
});

test("Arena's desktop bottom padding clears the orb's height + bottom offset, and includes the safe-area inset", () => {
  assert.match(arena, /import \{ LAUNCHER_CLEAR_DESKTOP \} from "@\/lib\/pageShell\.mjs";/);
  assert.match(arena, /padding: isMobile \? "20px 14px 72px" : `32px 24px calc\(var\(--nx-safe-bottom, 0px\) \+ \$\{LAUNCHER_CLEAR_DESKTOP\}px\)`/);
  assert.ok(LAUNCHER_CLEAR_DESKTOP >= orbBottom + orbSize + 8, "at least an 8px gap above the orb");
  assert.doesNotMatch(arena, /32px 24px 80px/, "the old fixed 80px is gone");
});

test("phone padding and the 980px centred column are unchanged", () => {
  assert.match(arena, /maxWidth: 980, margin: "0 auto"/);
  assert.match(arena, /"20px 14px 72px"/);
});

test("horizontally the column cannot reach the orb at 1440 or 1920 (gutter beats the orb's right offset + width)", () => {
  for (const vw of [1440, 1920]) {
    const gutter = (vw - 980) / 2;
    assert.ok(gutter > orbRight + orbSize, `${vw}px: ${gutter}px gutter vs ${orbRight + orbSize}px orb`);
  }
});

test("the launcher is not moved or hidden: /arena keeps its orb on desktop, phones keep the tab, scroll-hide stays phone-only", () => {
  assert.equal(launcherPlacement({ pathname: "/arena", isMobile: false }), "orb");
  assert.equal(launcherPlacement({ pathname: "/arena", isMobile: true }), "tab");
  assert.match(nexus, /const scrollHidden = useScrollDownHide\(isMobile && !open\);/);
  assert.match(nexus, /const orbHidden = typing \|\| scrollHidden;/);
});

test("the Arena row layout pins are untouched (two-line phone rows, display: contents on desktop)", () => {
  assert.match(arena, /\{ display: "contents" \};/);
  assert.match(arena, /minWidth: isMobile \? 0 : 760/);
});
