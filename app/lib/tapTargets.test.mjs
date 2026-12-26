// Small touch rules from borst's phone (2026-11-21): a trader's avatar or name opens their profile wherever a call or a
// rank row shows them, and a scrolling chip row keeps room between its chips and its scrollbar on a phone.
// Run: node --test app/lib/tapTargets.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

test("feed card + ranks row: avatar and name open the profile, without expanding the row", () => {
  const f = src("../pages/feed/index.tsx");
  const link = f.slice(f.indexOf("function ProfileLink"), f.indexOf("function Avatar"));
  assert.match(link, /\/feed\/trader\/\$\{wallet\}/);
  assert.match(link, /e\.stopPropagation\(\)/, "a tap on the name never also toggles the rank row");
  assert.match(link, /<a href=\{to\}/, "a real link: long-press and new tab work");
  assert.ok((f.match(/<ProfileLink wallet=\{thesis\.wallet\}/g) || []).length === 2, "feed card: avatar + name");
  assert.ok((f.match(/<ProfileLink wallet=\{trader\.wallet\}/g) || []).length === 2, "ranks row: avatar + name");
  assert.match(f, /thesis\.agent\s*\?\s*<Avatar/, "an agent row has no profile to open");
  const t = src("../pages/thesis/index.tsx");
  assert.match(t, /aria-label=\{`Open \$\{traderName\}’s profile`\}[\s\S]{0,300}<Avatar/, "the call page's avatar opens the profile too");
});

test("scrolling chip rows keep a gap above their scrollbar on a phone", () => {
  const theme = src("../config/theme.ts");
  assert.match(theme, /export const CHIP_SCROLL_GAP = (\d+);/);
  assert.ok(Number(theme.match(/CHIP_SCROLL_GAP = (\d+)/)[1]) >= 8);
  assert.match(src("../pages/lab/TheWire.tsx"), /paddingBottom: isMobile \? CHIP_SCROLL_GAP : 2/, "../pages/lab/TheWire.tsx");
  assert.match(src("../pages/lab/NewsWire.tsx"), /className="nx-chip-rail"/, "../pages/lab/NewsWire.tsx");
});

test("feed card pill + Follow are 32px tall on a phone (2026-12-06)", () => {
  const f = src("../pages/feed/index.tsx");
  assert.ok((f.match(/height: isMobile \? 32 : 26/g) || []).length >= 2);
});

test("the phone launcher is a draggable floating button, hidden on Trade and an open Spot token, with no scroll-hide (2026-12-07)", () => {
  const f = src("../components/NexusAssistant.tsx");
  assert.match(f, /launcherPlacement\(\{ pathname: location\.pathname, isMobile, phonePage \}\)/);
  assert.match(f, /if \(placement === "hidden"\) return null;/);
  // A real button, not the old edge tab: the 12px tab read as a sliver on the Lab at 540px, mostly
  // off-screen and untappable. 44px round, inset 12px from the edge by default, draggable like the
  // desktop orb (borst 2026-12-07: he dragged it on his phone before the edge tab took the drag away).
  assert.match(f, /anchor \? \{ left: anchor\.x, top: anchor\.y \} : asTab \? \{ right: "calc\(var\(--nx-safe-right, 0px\) \+ 12px\)", bottom: `calc\(\$\{12 \+ bannerH\}px \+ var\(--nx-nav-offset, var\(--nx-safe-bottom, 0px\)\)\)` \}/, "a saved drag position wins on phone too; the default clears the bottom nav AND the announcements banner");
  assert.match(f, /const bannerH = useBannerHeight\(\);/, "the launcher reads the live banner height");
  assert.match(f, /window\.innerHeight - h - \(isMobile \? bannerH : 0\)/, "a dragged or clamped anchor stays above the banner on phones");
  const css = src("../styles/index.css");
  assert.match(css, /\.nx-ask \{[^}]*height: 36px;/, "the shared Ask pill");
  assert.match(css, /html \.nx-ask-float::after \{ min-height: 44px; \}/, "a 44px tap area on a phone");
  assert.equal((f.match(/onPointerDown=\{onLauncherDown\}/g) || []).length, 1, "one button for phone and desktop, and it drags");
  assert.doesNotMatch(f, /width: 12, height: 44/, "the 12px edge tab is gone");
  assert.doesNotMatch(f, /useHideOnScrollDown/);
  assert.doesNotMatch(f, /right: -14/);
});

test("Orderly announcements banner: live height pads phone content and lifts the launcher (2026-12-09)", () => {
  const probe = src("../components/BannerHeightProbe.tsx");
  assert.match(probe, /useBannerHeight\(\)/);
  const hook = src("../hooks/useBannerHeight.ts");
  assert.match(hook, /\.oui-notification-previous-btn/, "finds the card through its controls");
  assert.match(hook, /closest\("div\.oui-fixed"\)/, "the card is Orderly's fixed bottom popover");
  assert.match(hook, /dataset\.state !== "open"/, "a closed card measures 0");
  assert.match(hook, /attributeFilter: \["data-state", "class", "style"\]/, "a data-state flip re-measures, so closing resets the height to 0");
  assert.match(hook, /\+ BANNER_CLEARANCE/, "clearance is the card height plus its 8px bottom gap + 8px buffer, so nothing kisses its top border");
  assert.match(hook, /--nx-banner-height/);
  const app = src("../App.tsx");
  assert.match(app, /<BannerHeightProbe \/>/, "mounted once in the app shell, every page");
  const css = src("../styles/index.css");
  assert.match(css, /--nx-banner-height: 0px;/);
  assert.match(css, /\.oui-scaffold-root \{\s*padding-bottom: calc\(var\(--nx-banner-height, 0px\) \+ var\(--nx-nav-reserve, 0px\)\) !important;/, "phone content scrolls clear of the banner");
  assert.match(css, /\.oui-notification-previous-btn,\s*\.oui-notification-next-btn/, "Prev/Next circles get the 40px floor");
  assert.match(css, /\.oui-notification-close-all-btn \{ min-height: 40px/, "Close-all gets the 40px floor");
  assert.match(css, /svg\.oui-absolute\.oui-start-6\.oui-text-base-contrast-54/, "scaffold back chevron gets the 40px floor");
});

test("copilot dot and panel share one anchor position (2026-12-09)", () => {
  const f = src("../components/NexusAssistant.tsx");
  // One persisted position, not two: the old keys are only read once, as a migration.
  assert.match(f, /const ANCHOR_KEY = "nexus_ai_anchor";/);
  assert.doesNotMatch(f, /const PANEL_POS_KEY/);
  assert.doesNotMatch(f, /localStorage\.setItem\("nexus_ai_pos"/);
  assert.doesNotMatch(f, /localStorage\.setItem\("nexus_ai_panel_pos"/);
  assert.match(f, /read\(ANCHOR_KEY\) \?\? read\("nexus_ai_panel_pos"\) \?\? read\("nexus_ai_pos"\)/, "migration: panel position wins if set, else the dot's");
  // The panel opens anchored to the dot: it grows up-left, its bottom-right corner on the dot.
  assert.match(f, /a\.x \+ DOT - PANEL_W/);
  assert.match(f, /a\.y \+ DOT - PANEL_H/);
  // Dragging the panel writes the anchor back: the dot lands on the panel's bottom-right corner.
  assert.match(f, /saveAnchor\(anchorFromPanel\(/);
  assert.match(f, /p\.x \+ PANEL_W - DOT/);
  assert.match(f, /p\.y \+ PANEL_H - DOT/);
});

test("/proof bottom clears the floating launcher (2026-12-22 sweep: it covered table values)", () => {
  const f = src("../pages/proof/index.tsx");
  assert.match(f, /readingShellClearLauncher\(isMobile, \{ top: isMobile \? 14 : 24 \}\)/);
});

test("coin names and the order book's Settings button have a finger-sized hit area on a phone, without a bigger box (2026-12-22)", () => {
  const css = src("../styles/index.css");
  assert.match(src("../components/CoinLink.tsx"), /className="nx-hit"/);
  const at = css.indexOf(".nx-hit::after"), rule = css.slice(at, css.indexOf("}", at));
  assert.match(rule, /\.oui-orderBook button\[aria-label="Settings"\]::after/);
  assert.match(rule, /position: absolute[\s\S]*min-width: 40px[\s\S]*min-height: 36px/);
  assert.match(css.slice(css.lastIndexOf("@media", at), at), /max-width: 767px/, "phones only");
});

test("the Trade market strip fades at its right edge on a phone, and its last fact can scroll clear of the fade (2026-12-22)", () => {
  const css = src("../styles/index.css"), bar = src("../components/MarketStripBar.tsx");
  const fade = css.match(/\.nx-fade-edge \{[^}]*#000 calc\(100% - (\d+)px\)/)?.[1];
  assert.equal(css.match(/\.nx-fade-end \{ flex: 0 0 (\d+)px; \}/)?.[1], fade);
  assert.match(bar, /isMobile \? "nx-noscrollbar nx-fade-edge" : undefined/);
  assert.match(bar, /isMobile \? \[<span key="end" aria-hidden="true" className="nx-fade-end" \/>\] : \[\]/);
});

test("Orderly's chart arrow and checkboxes on Trade have a finger-sized hit area, sized to touch no neighbour (2026-12-22)", () => {
  const css = src("../styles/index.css");
  const at = css.indexOf(".nx-hit::after"), rule = css.slice(at, css.indexOf("}", at));
  assert.match(rule, /\.oui-trading-topTab button\.oui-px-5::after/, "the arrow shares the 40x36 area");
  const box = css.indexOf('.nx-trade-hold button[role="checkbox"]::after'), b = css.slice(box, css.indexOf("}", box));
  assert.match(b, /left: calc\(50% - 2px\)[\s\S]*width: 24px; height: 30px/, "8 px free on the left, rows 31 px apart");
  assert.match(css.slice(css.lastIndexOf("@media", box), box), /max-width: 767px/, "phones only");
  // An SDK bump that renames the arrow's class would drop its area without a sound.
  const sdk = src("../../node_modules/@orderly.network/trading/dist/index.mjs");
  assert.match(sdk, /cn\("oui-trading-topTab"[\s\S]{0,600}?"button", \{ className: "oui-px-5", onClick: props\.toggleContentVisible/);
});
