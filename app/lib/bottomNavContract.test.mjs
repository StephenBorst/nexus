// Source pins for the phone bottom nav and the shared bottom-offset contract. Run: node --test app/lib/bottomNavContract.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_PERP_SYMBOL } from "./bottomNavRules.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const css = src("styles/index.css");
const block = (sel) => { const i = css.indexOf(sel + " {"); assert.ok(i >= 0, sel + " exists"); return css.slice(i, css.indexOf("}", i) + 1); };

test("the default perp symbol matches storage.ts, and /perp redirects to it", () => {
  assert.match(src("utils/storage.ts"), new RegExp(`DEFAULT_SYMBOL = "${DEFAULT_PERP_SYMBOL}"`));
  assert.match(src("pages/perp/Index.tsx"), /navigate\(redirectPath, \{ replace: true \}\)/);
});

test("the bar is opaque canvas with a hairline: no blur, no translucency, no shadow, no gradient", () => {
  const bar = block(".nx-bottom-nav");
  assert.match(bar, /position: fixed/);
  assert.match(bar, /background: var\(--nx-canvas\)/);
  assert.match(bar, /border-top: 1px solid var\(--nx-border\)/);
  assert.match(bar, /padding: 0 var\(--nx-safe-right, 0px\) var\(--nx-safe-bottom, 0px\) var\(--nx-safe-left, 0px\)/, "the canvas fills behind the inset");
  assert.match(bar, /z-index: 800/);
  for (const f of ["nx-bottom-nav", "nx-bottom-nav-row", "nx-bn-item", "nx-bn-glyph"]) assert.doesNotMatch(block("." + f), /rgba|blur|backdrop|box-shadow|gradient|opacity/, f);
  assert.doesNotMatch(src("components/PhoneBottomNav.tsx"), /rgba|blur|backdrop|boxShadow|gradient/);
});

test("targets: 48px minimum, 10.5px labels, white active / #8e8e93 inactive", () => {
  const item = block(".nx-bn-item");
  assert.match(item, /min-height: 48px/);
  assert.match(item, /min-width: 48px/);
  assert.match(item, /font: 500 10\.5px/);
  assert.match(item, /color: #8e8e93/);
  assert.match(block('.nx-bn-item[data-active="true"]'), /color: #ffffff/);
  assert.match(block(".nx-bn-trade .nx-bn-glyph"), /width: 44px/);
  assert.match(block(".nx-bn-trade .nx-bn-glyph"), /background: #ffffff/);
});

test("the contract: one block of variables, desktop-neutral, the offset drops back when the bar hides", () => {
  assert.match(css, /--nx-nav-row: 56px;/);
  assert.match(css, /--nx-nav-reserve: 0px;/);
  assert.match(css, /--nx-nav-offset: var\(--nx-safe-bottom, 0px\);/, "desktop: the offset is just the inset, exactly what the fixed things had before");
  assert.match(css, /--nx-nav-reserve: calc\(var\(--nx-nav-row\) \+ var\(--nx-safe-bottom, 0px\)\);/);
  assert.match(css, /html\.nx-bottom-nav-hidden \{ --nx-nav-offset: var\(--nx-safe-bottom, 0px\); \}/);
  // the variables that change on phones sit inside a max-width: 767px block
  const i = css.indexOf("--nx-nav-reserve: calc(");
  assert.ok(css.lastIndexOf("@media (max-width: 767px)", i) > css.lastIndexOf("}\n\n", i), "phone values live in the 767px block");
});

test("one owner of clearance: the scaffold root pads banner + reserve; the SDK bar is hidden on phones only", () => {
  assert.match(css, /\.oui-scaffold-root \{\s*padding-bottom: calc\(var\(--nx-banner-height, 0px\) \+ var\(--nx-nav-reserve, 0px\)\) !important;/);
  const phoneBlock = css.slice(css.indexOf("@media (max-width: 767px) {\n  /* Wallet-webview dead strip"));
  const hideAt = phoneBlock.indexOf(".oui-scaffold-bottomNav {");
  assert.ok(hideAt > 0 && hideAt < phoneBlock.indexOf("\n}\n"), "the SDK footer rule is inside the 767px block");
  assert.match(phoneBlock.slice(hideAt, hideAt + 80), /display: none !important/);
  // Outside the scaffold root (the portfolio layout) the container beside the SDK footer reserves the bar itself.
  assert.match(phoneBlock, /:not\(\.oui-scaffold-root\) > \.oui-scaffold-container:has\(\+ \.oui-scaffold-bottomNav\) \{\s*padding-bottom: calc\(12px \+ var\(--nx-nav-reserve, 0px\)\) !important;/);
  assert.equal((css.match(/\.oui-scaffold-bottomNav \{/g) || []).length, 1, "one rule hides the SDK footer");
});

test("--nx-safe-bottom is the only reader of env(safe-area-inset-bottom) in app code", () => {
  for (const f of ["components/MarketDrawer.tsx", "pages/token/Index.tsx", "components/orderlyProvider/privyConnector.tsx"]) {
    assert.doesNotMatch(src(f).replace(/\/\/.*$/gm, ""), /env\(safe-area-inset-bottom/, f);
  }
  assert.equal((css.match(/env\(safe-area-inset-bottom/g) || []).length, 2, "the :root alias and its comment");
});

test("fixed bottom things read the offset, so none sits under the bar", () => {
  for (const f of ["components/LiveAlerts.tsx", "pages/lab/PaperToasts.tsx", "pages/lab/SmartMoneyView.tsx", "pages/token/Index.tsx"]) assert.match(src(f), /--nx-nav-offset/, f);
  assert.match(src("components/NexusAssistant.tsx"), /bottom: `calc\(\$\{12 \+ bannerH\}px \+ var\(--nx-nav-offset, var\(--nx-safe-bottom, 0px\)\)\)`/);
  assert.match(src("hooks/useBannerHeight.ts"), /--nx-nav-offset/);
});

test("the shell: mounted once beside the Outlet; the header hamburger is hidden on phones only; no SDK bar swap in JS", () => {
  assert.match(src("App.tsx"), /<Outlet \/>\s*<Suspense fallback=\{null\}><PhoneBottomNav \/><\/Suspense>/);
  assert.match(src("App.tsx"), /const PhoneBottomNav = lazy\(\(\) => import\("@\/components\/PhoneBottomNav"\)\);/, "out of the entry chunk");
  assert.match(src("utils/config.tsx"), /className="nx-nav-tablet-only"/);
  assert.match(css, /@media \(max-width: 767px\) \{\s*\.nx-nav-tablet-only \{ display: none !important; \}/);
  assert.match(src("utils/config.tsx"), /bottomNavProps: \{\s*mainMenus: bottomNavMenus,/, "768+ keeps the SDK bar's menus untouched");
  assert.match(src("components/PhoneBottomNav.tsx"), /if \(!phone \|\| hidden\) return null;/, "no DOM at 768+");
});

test("the Lab: phone trims to Runs · Flow · Tools and sends the Proof tab to /proof; desktop keeps it", () => {
  const lab = src("pages/lab/index.tsx");
  assert.match(lab, /LAB_MODES\.filter\(\(m\) => !\(isMobile && m\.id === "proof"\)\)/);
  assert.match(lab, /isMobile && activeTab === "proof"\) return <Navigate to="\/proof" replace \/>/);
  assert.match(lab, /<ProofPage embedded \/>/, "desktop's embedded Proof tab stays");
  const bar = src("pages/lab/LabStatusBar.tsx");
  assert.match(bar, /to=\{isMobile \? "\/proof" : "\/lab\?tab=proof"\}/);
});
