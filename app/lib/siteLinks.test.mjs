import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SITE_LINKS, SUPPORT_EMAIL, SUPPORT_X } from "./siteLinks.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("the app says where help and the privacy page are: phone menu, desktop footer, crash screen, PRO card", () => {
  assert.deepEqual(SITE_LINKS.map((l) => l.id), ["support", "privacy", "terms", "licenses"]);
  for (const l of SITE_LINKS) assert.match(l.href, /^(https:\/\/|mailto:|\/licenses\.html$)/, l.id);
  assert.match(read("../components/CustomLeftNav.tsx"), /<SiteLinks place="menu" \/>/);
  assert.match(read("../utils/config.tsx"), /<SiteLinks place="footer" \/>\s*<span className="nx-tv-credit/, "before the chart credit, which Simple hides with the divider in front of it");
  const crash = read("../components/ErrorBoundary.tsx");
  assert.match(crash, /mailto:\$\{SUPPORT_EMAIL\}/); assert.match(crash, /if \(!canSelfHeal\) reportCrash\(/, "counted only when the crash screen really shows");
  assert.match(read("../config/subscription.ts"), /key: "prioritySupport"[^\n]*\$\{SUPPORT_EMAIL\}/);
});

test("security.txt is valid (RFC 9116: a contact and an expiry) and names the same contacts", () => {
  const t = read("../../public/.well-known/security.txt");
  assert.ok(t.includes(`Contact: mailto:${SUPPORT_EMAIL}`) && t.includes(`Contact: ${SUPPORT_X}`));
  assert.equal(t.match(/^Expires: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/gm)?.length, 1);
});
