// The desktop / tablet launcher steps above Orderly's announcement card. Run: node --test app/lib/launcherBanner.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const hook = src("hooks/useBannerHeight.ts");
const orb = src("components/NexusAssistant.tsx");

test("the reach is the card's top edge, unmoved by its open animation, and 0 with no card", () => {
  assert.match(hook, /if \(!el \|\| !measure\(el\)\) return 0;/);
  assert.match(hook, /getComputedStyle\(el\)\.bottom\) \|\| 0\) \+ el\.offsetHeight\) \+ 8/);
  assert.match(hook, /export function useBannerReach\(\)/);
});

test("the default orb and a dragged one both clear it; the phone button keeps its own rule", () => {
  assert.match(orb, /\.\.\.\(!anchor && !asTab && !asFoot && bannerReach \? \{ bottom: `max\(calc\(var\(--nx-nav-offset, var\(--nx-safe-bottom, 0px\)\) \+ 16px\), \$\{bannerReach\}px\)`/);
  assert.match(orb, /\.\.\.\(anchor && !asTab && bannerReach \? \{ top: `max\(0px, min\(\$\{anchor\.y\}px, calc\(100dvh - \$\{bannerReach \+ LAUNCHER_H\}px\)\)\)` \}/);
  assert.match(orb, /bottom: `calc\(\$\{12 \+ bannerH\}px \+ var\(--nx-nav-offset/);
});
