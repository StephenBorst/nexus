import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { launcherPlacement } from "./launcherRules.mjs";
import { LAUNCHER_CLEAR_DESKTOP, LAUNCHER_CLEAR_PHONE } from "./pageShell.mjs";
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
test("Proof pages clear floating launcher, launcher preserved", () => {
  assert.match(read("pages/proof/index.tsx"), /readingShellClearLauncher\(isMobile, \{ top: isMobile \? 14 : 24 \}\)/);
  assert.match(read("pages/proof/PaperRun.tsx"), /LAUNCHER_CLEAR_PHONE/);
  assert.match(read("pages/proof/PaperRun.tsx"), /LAUNCHER_CLEAR_DESKTOP/);
  assert.ok(LAUNCHER_CLEAR_PHONE >= 12 + 44 + 8);
  assert.ok(LAUNCHER_CLEAR_DESKTOP >= 16 + 52 + 8);
  assert.equal(launcherPlacement({ pathname: "/proof", isMobile: true }), "hidden");
  assert.equal(launcherPlacement({ pathname: "/proof/paper/x", isMobile: true }), "tab");
  assert.equal(launcherPlacement({ pathname: "/proof/paper/x", isMobile: false }), "orb");
});
