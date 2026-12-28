// Brand / header unification (borst 2026-12-21): sans display headlines on standalone /proof and /feed, the same top-level chrome on
// every top-level page (Arena and X-Ray included), and a neutral "Sign to sync". Source pins: they fail if the pass is undone.
// Run: node --test app/lib/brandHeaderUnification.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Read a source file relative to app/.
 * @param {string} rel path under app/, e.g. "pages/proof/FeaturedLead.tsx"
 * @returns {string} the file's source text
 */
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

/**
 * Count regex matches in a source string.
 * @param {string} s source text
 * @param {RegExp} re a global pattern
 * @returns {number} the number of matches
 */
const count = (s, re) => (s.match(re) || []).length;

test("proof: the standalone headline is sans (the shared UI face), 600 weight, no SERIF import", () => {
  const src = read("pages/proof/index.tsx");
  assert.doesNotMatch(src, /SERIF/);
  assert.match(src, /<h1 style=\{\{ margin: 0, fontFamily: UI, fontSize: "clamp\(22px, 3vw, 32px\)", fontWeight: 600, color: BRIGHT/);
  assert.doesNotMatch(src, />\s*The proof\s*</, "no eyebrow over it: the first card sits higher (borst 2026-12-24)");
});

test("feed: no hero, no rule sentence, no watch-only banner: the first call sits above the fold (borst 2026-12-25)", () => {
  const src = read("pages/feed/index.tsx");
  assert.doesNotMatch(src, /<SectionHeader|feedHead|Every call\.|The tape marks it|WatchOnlyBanner/);
  assert.match(src, /<SortPill label="[^"]+" options=\{SORTS\}/, "the sort is one pill, in the tab row");
  assert.match(src, /className="nx-feed-search"/, "the search sits beside Filters");
  assert.doesNotMatch(src, /SERIF/);
});

test("section headers: sans always (Manrope), the eyebrow stays fog, no serif path", () => {
  const comp = read("pages/lab/components.tsx");
  assert.match(comp, /fontFamily: "var\(--nx-font-ui\)"/);
  assert.doesNotMatch(comp, /SERIF|Libre Baskerville/);
  assert.match(comp, /textTransform: "uppercase", color: C\.text\.fog, marginBottom: 6 \}\}>\{eyebrow\}/);
  for (const f of ["pages/arena/index.tsx", "pages/analyze/index.tsx", "pages/feed/index.tsx"]) {
    assert.equal(count(read(f), /<SectionHeader[^>]*\beditorial\b/g), 0, `${f} has no editorial section header`);
  }
});

test("top-level chrome: Arena, X-Ray, Lab, Proof and Feed all mount the same Scaffold nav (Menu drawer + wallet connect come from the shared config)", () => {
  for (const [f, menu] of [["arena", "/arena"], ["analyze", "/analyze"], ["proof", "/proof"], ["feed", "/feed"], ["lab", "/lab"]]) {
    const src = read(`pages/${f}/Layout.tsx`);
    assert.match(src, /<Scaffold/, `${f} mounts the Scaffold`);
    assert.match(src, /\.\.\.config\.scaffold\.mainNavProps,/, `${f} spreads the shared main nav`);
    assert.match(src, new RegExp(`initialMenu: "${menu}"`), `${f} marks its own menu item`);
    assert.match(src, /bottomNavProps=\{config\.scaffold\.bottomNavProps\}/, `${f} keeps the bottom nav`);
    assert.doesNotMatch(src, /mainNavProps=\{\{\s*\.\.\.config\.scaffold\.mainNavProps,[^}]*(customRender|hide)/, `${f} does not strip the nav`);
  }
  const cfg = read("utils/config.tsx");
  assert.match(cfg, /phoneDrawer: \{ menus: flatMenus/, "the dock's Menu drawer gets the shared menus");
  assert.match(cfg, /\{components\.walletConnect\}/, "wallet connect is in the shared nav");
});

test("top-level pages carry no back chevron; only nested drill-downs do", () => {
  for (const f of ["pages/arena/index.tsx", "pages/analyze/index.tsx", "pages/proof/index.tsx", "pages/feed/index.tsx"]) {
    assert.doesNotMatch(read(f), /← Back|← Feed|ChevronLeft/, `${f} is top level`);
  }
});

test("Sign to sync: a neutral outlined pill on existing tokens, not amber, not silver; the 36 / 28 px heights are unchanged", () => {
  const src = read("pages/lab/LabHeader.tsx");
  const btn = src.slice(src.indexOf("if (!authOk)"), src.indexOf("const label = syncing"));
  assert.match(btn, /Sign to sync/);
  assert.match(btn, /color: C\.text\.fog, background: "transparent", border: `1px solid \$\{C\.borderStrong\}`/);
  assert.match(btn, /height: isMobile \? 36 : 28/);
  assert.doesNotMatch(btn, /SIGNAL|LINE\.|nx-pill-silver/);
  assert.doesNotMatch(src, /SIGNAL|LINE\b/, "LabHeader no longer needs the amber tokens");
  assert.equal(count(src, /nx-pill-silver/g), count(read("pages/lab/LabHeader.tsx"), /nx-pill-silver/g));
});

test("semantic verdict colours stay: /proof still reads SIGNAL / yellow / red tokens from the theme", () => {
  const theme = read("config/theme.ts");
  assert.match(theme, /watch: "#e0a458"/);
  assert.match(theme, /watchBg: "#1c1710"/);
  assert.ok(count(read("components/MarketStory.tsx") + read("pages/proof/CarrySleeve.tsx"), /SIGNAL\.|C\.neg|C\.pos/g) > 0);
});

test("the pass adds no colour literals: LabHeader keeps only the two rgba it already had on main", () => {
  assert.equal(count(read("pages/lab/LabHeader.tsx"), /#[0-9a-fA-F]{3,8}\b/g), 0, "no hex in LabHeader");
  assert.equal(count(read("pages/lab/LabHeader.tsx"), /rgba?\(/g), 2, "the two pre-existing rgba (a hairline and a shadow) are the only ones");
});
