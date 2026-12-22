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

test("the dock is a floating capsule: 12px in from the sides, 10px + the inset off the bottom, placed by `bottom`, never padding", () => {
  const bar = block(".nx-bottom-nav");
  assert.match(bar, /position: fixed/);
  assert.match(bar, /left: calc\(12px \+ var\(--nx-safe-left, 0px\)\)/);
  assert.match(bar, /right: calc\(12px \+ var\(--nx-safe-right, 0px\)\)/);
  assert.match(bar, /bottom: calc\(var\(--nx-nav-float\) \+ var\(--nx-safe-bottom, 0px\)\)/);
  assert.match(bar, /height: var\(--nx-nav-row\)/);
  assert.match(bar, /padding: 0 4px;/, "no inset in the padding: it thrashes layout on Android edge-to-edge");
  assert.match(bar, /border-radius: 9999px/);
  assert.match(bar, /z-index: 800/, "under our own sheets (1000+) and every wallet prompt (9999+)");
});

test("mercury glass: 0.90 obsidian, 12px blur, a lit rim, and solid where glass can't or shouldn't draw", () => {
  assert.match(css, /--nx-glass: rgba\(12, 13, 16, 0\.90\);/);
  assert.match(css, /--nx-glass-blur: blur\(12px\) saturate\(140%\);/);
  assert.match(css, /--nx-glass-rim: inset 0 1px 0 rgba\(255, 255, 255, 0\.32\), inset 0 -1px 0 rgba\(0, 0, 0, 0\.55\);/, "lit top edge, dark bottom edge");
  assert.match(css, /@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\) \{\s*:root \{ --nx-glass: rgb\(12, 13, 16\); \}/);
  assert.match(css, /@media \(prefers-reduced-transparency: reduce\) \{\s*:root \{ --nx-glass: rgb\(12, 13, 16\); --nx-glass-blur: none; \}/);
  const bar = block(".nx-bottom-nav");
  assert.match(bar, /background: var\(--nx-glass-light\), var\(--nx-glass\);/);
  assert.match(bar, /\n  backdrop-filter: var\(--nx-glass-blur\);/);
  assert.match(bar, /box-shadow: var\(--nx-glass-rim\), /);
});

test("the fade under the dock never catches a tap and sits under it", () => {
  const fade = block(".nx-bottom-fade");
  assert.match(fade, /pointer-events: none/);
  assert.match(fade, /z-index: 799/);
  assert.match(src("components/PhoneBottomNav.tsx"), /<div className="nx-bottom-fade" aria-hidden="true" \/>/);
});

test("the header's blur is on ::before, never on the header (it would re-anchor the bell's position:fixed panel); phones only", () => {
  const i = css.indexOf("  .oui-scaffold-topNavbar {");
  assert.ok(i > 0);
  const header = block("  .oui-scaffold-topNavbar");
  assert.match(header, /background: transparent !important;/);
  assert.match(header, /height: 44px !important;/, "capped at the 44px row: no safe-area-sized dead glass under the content");
  assert.match(header, /padding-top: 0 !important;/);
  assert.match(header, /padding-bottom: 0 !important;/);
  assert.match(css, /\.oui-scaffold-root \{ padding-top: 0 !important; \}/, "the SDK root's oui-pt-2 dead band above the header is gone");
  assert.ok(css.lastIndexOf("@media (max-width: 767px) {", i) > css.lastIndexOf("\n}\n", i), "inside a 767px block");
  const layer = block("  .oui-scaffold-topNavbar::before");
  assert.match(layer, /z-index: -1/);
  assert.match(layer, /pointer-events: none/);
  assert.match(layer, /\n    backdrop-filter: var\(--nx-glass-blur\);/);
  assert.equal((css.match(/\.oui-scaffold-topNavbar/g) || []).length, 3, "the rule, its layer, and the comment by the material");
  assert.match(src("components/SignalsNavButton.tsx"), /className="nx-fade-in" style=\{\{ position: "fixed"/, "the panel this protects");
});

test("five equal tabs, 48px targets, every label always shown, one stroke, no tab with a permanent fill", () => {
  assert.match(block(".nx-bottom-nav-row"), /repeat\(5, minmax\(0, 1fr\)\)/);
  const item = block(".nx-bn-item");
  assert.match(item, /min-height: 48px/);
  assert.match(item, /min-width: 48px/);
  assert.match(item, /font: 500 10\.5px/);
  assert.match(item, /color: #8e8e93/);
  assert.match(block('.nx-bn-item[data-active="true"]'), /color: var\(--nx-accent\)/);
  assert.match(css, /\.nx-bn-item\[data-active="true"\]::before \{ opacity: 1; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.nx-bn-item, \.nx-bn-item::before \{ transition: none; \}/);
  assert.doesNotMatch(css, /nx-bn-trade/, "the white Trade block is gone");
  const nav = src("components/PhoneBottomNav.tsx");
  assert.doesNotMatch(nav, /nx-bn-trade/);
  assert.match(nav, /const sw = 1\.7;/);
  assert.match(nav, /<span className="nx-bn-label">\{it\.label\}<\/span>/);
  assert.match(nav, /aria-label=\{it\.label\} aria-current=\{on \? "page" : undefined\} aria-haspopup=\{it\.id === "menu" \? "dialog" : undefined\}/);
});

test("the header on phones: language moved to the drawer, dots instead of counts, a capsule wallet button", () => {
  const cfg = src("utils/config.tsx");
  assert.match(cfg, /\{!isMobile && components\.languageSwitcher\}/);
  assert.match(cfg, /<span className="nx-nav-wallet">\{components\.walletConnect\}<\/span>/);
  const drawer = src("components/CustomLeftNav.tsx");
  assert.match(drawer, /<LanguageRow \/>/, "the picker still has a home wherever the header drops it");
  assert.match(drawer, /useLanguageSwitcherScript\(\{\}\)/);
  const bell = src("components/SignalsNavButton.tsx");
  assert.match(bell, /\{phone && tone && <span className="nx-nav-dot" data-tone=\{tone\} aria-hidden="true" \/>\}/);
  assert.match(bell, /\{!phone && badge > 0 && \(/, "desktop keeps the count");
  assert.match(bell, /aria-label=\{badge > 0 \? `Alerts and signals, \$\{badge\} new`/, "screen readers keep the count");
  assert.match(bell, /width: phone \? 44 : 32, height: phone \? 44 : 32/);
  assert.match(src("components/MessagesNavButton.tsx"), /\{phone && unread > 0 && <span className="nx-nav-dot"/);
});

test("the contract: one block of variables, desktop-neutral, the offset drops back when the bar hides", () => {
  assert.match(css, /--nx-nav-row: 56px;/);
  assert.match(css, /--nx-nav-float: 10px;/);
  assert.match(css, /--nx-nav-reserve: 0px;/);
  assert.match(css, /--nx-nav-offset: var\(--nx-safe-bottom, 0px\);/, "desktop: the offset is just the inset, exactly what the fixed things had before");
  assert.match(css, /--nx-nav-reserve: calc\(var\(--nx-nav-row\) \+ var\(--nx-nav-float\) \+ var\(--nx-safe-bottom, 0px\)\);/);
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

test("the network badge: a circle without the SDK's corner triangle, 44px to tap; the triangle's markup is still the SDK's", () => {
  assert.match(src("utils/config.tsx"), /<span className="nx-nav-chain">\{components\.chainMenu\}<\/span>/);
  assert.match(css, /\.nx-nav-chain button > div \{ border-radius: 9999px !important; \}/);
  assert.match(css, /\.nx-nav-chain button > div > \.oui-absolute:last-child \{ display: none; \}/);
  assert.match(css, /\.nx-nav-chain button::after \{ content: ""; position: absolute; inset: -6px; \}/, "32px + 6 each side = 44");
  const sdk = readFileSync(new URL("../../node_modules/@orderly.network/ui-scaffold/dist/index.mjs", import.meta.url), "utf8");
  const ui = sdk.slice(sdk.indexOf("var ChainMenuUiMobile"), sdk.indexOf("var ChainMenuWidget"));
  assert.match(ui, /oui-h-8 oui-w-8/);
  assert.match(ui, /className: "oui-absolute oui-end-0 oui-bottom-0"/);
});

test("Trade on phones: the Markets row is off in CSS only (never drawn, then removed); 768+ keeps it", () => {
  assert.match(css, /@media \(max-width: 767px\) \{ \.nx-perp-back \{ display: none; \} \}/);
  assert.match(src("pages/perp/Symbol.tsx"), /<div className="nx-perp-back"[^>]*>\s*<a href="\/markets"/);
});
