// Perps | Spot inside the Trade tab (tradeDesk.mjs, TradeDeskSwitch.tsx). Run: node --test app/lib/tradeDesk.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TRADE_DESKS, TRADE_DESK_KEY, DEFAULT_TRADE_DESK, SPOT_HREF, otherDesk, readTradeDesk, saveTradeDesk, tradeDeskOf } from "./tradeDesk.mjs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("Perps opens first until this device picks Spot; junk and blocked storage read as Perps", () => {
  assert.equal(DEFAULT_TRADE_DESK, "perps");
  for (const v of [null, undefined, "", "Spot", "{}", 1]) assert.equal(tradeDeskOf(v), "perps", String(v));
  const box = new Map(), store = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  assert.equal(readTradeDesk(store), "perps");
  saveTradeDesk("spot", store);
  assert.deepEqual([box.get(TRADE_DESK_KEY), readTradeDesk(store)], ["spot", "spot"]);
  saveTradeDesk("perps", store);
  assert.equal(readTradeDesk(store), "perps");
  const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(readTradeDesk(blocked), "perps");
  assert.doesNotThrow(() => saveTradeDesk("spot", blocked));
  assert.deepEqual([otherDesk("perps"), otherDesk("spot"), otherDesk("junk")], ["spot", "perps", "spot"]);
});

test("both desks carry the switch, each naming itself; the dock opens the saved one with no screen in between", () => {
  assert.deepEqual(TRADE_DESKS.map((d) => [d.label, d.first]), [["Perps", "Perps first"], ["Spot", "Spot first"]]);
  for (const v of ["SimpleView", "ProView"]) assert.match(src(`pages/perp/${v}.tsx`), /<TradeDeskSwitch desk="perps" \/>[\s\S]*<TradeDeskFirst|<TradeDeskFirst \/>\s*<TradeDeskSwitch desk="perps" \/>/, v);
  assert.match(src("pages/token/Layout.tsx"), /<TradeDeskFirst \/><TradeDeskSwitch desk="spot" \/>/);
  assert.match(src("components/PhoneBottomNav.tsx"), /navigate\(id === "trade" \? tradeHref\(getSymbol\(\), firstDesk\(\)\)/);
  assert.match(src("main.tsx"), new RegExp(`path: ["']${SPOT_HREF.slice(1)}["']`), "Spot's address is a route");
});

test("switching desks never rewrites what opens first; Simple | Pro stays with Perps", () => {
  const s = src("components/TradeDeskSwitch.tsx");
  assert.equal((s.match(/setFirstDesk\(/g) || []).length, 1, "only its own button");
  assert.match(s, /aria-pressed=\{on\}[^\n]*navigate\(tradeHref\(getSymbol\(\), d\.id\)\)/);
  assert.doesNotMatch(s + src("pages/token/Layout.tsx") + src("pages/token/Index.tsx"), /TradeModeSwitch/);
});

test("desktop merges Spot into Trade, highlights Trade on /perp and /token, honors firstDesk, and keeps Perps | Spot visible in Simple, Pro, and Spot", () => {
  const css = src("styles/index.css");
  assert.doesNotMatch(css, /@media \(min-width: 1024px\) \{ \.nx-desk-row, \.nx-desk-switch, \.nx-desk-first \{ display: none; \} \}/);
  assert.match(css, /\.nx-pro-top \.nx-mode-switch:not\(\.nx-desk-switch\) \{ margin-left: auto; \}/);
  assert.match(src("pages/perp/SimpleView.tsx"), /<TradeModeSwitch \/>\s*<TradeDeskSwitch desk="perps" \/>\s*<\/header>/, "in the header row, not over it");
  assert.doesNotMatch(src("pages/perp/Layout.tsx"), /TradeDesk/);

  const cfg = src("utils/config.tsx");
  assert.match(cfg, /const primaryDesktopMenus: SdkNavItem\[\] = \[[\s\S]*?activeHrefs: \["\/", "\/perp", "\/token"\][\s\S]*?\];/);
  const desktopBlock = cfg.slice(cfg.indexOf("const primaryDesktopMenus"), cfg.indexOf("const primaryMobileMenus"));
  assert.doesNotMatch(desktopBlock, /tokenMenu/, "no standalone Spot link in desktop top bar");
  assert.match(desktopBlock, /\.\.\.labMenu,\s*\{ name: "X-Ray", href: "\/analyze" \},\s*\.\.\.feedMenu/, "X-Ray sits between Lab and Feed on desktop");
  assert.match(cfg, /const analyzeMenu\s*=\s*\[\{ name: "X-Ray",\s*href: "\/analyze"\s*\}\];/, "drawer labels /analyze as X-Ray to match desktop");
  assert.match(cfg, /const moreDesktopChildren: SdkNavItem\[\] = moreChildren\.filter\(\(c\) => c\.href !== "\/analyze"\);/, "desktop More drops duplicate X-Ray");
  assert.match(cfg, /const flatMenus: SdkNavItem\[\] = \[\.\.\.primaryMobileMenus, \.\.\.moreChildren\];/, "mobile Menu keeps X-Ray intact");
  const mobileBlock = cfg.slice(cfg.indexOf("const primaryMobileMenus"), cfg.indexOf("const moreMenu"));
  assert.doesNotMatch(mobileBlock, /\.\.\.tokenMenu/, "no duplicate Spot entry in mobile Menu drawer");
  assert.match(cfg, /const mobileMenus: SdkNavItem\[\] = \[\.\.\.flatMenus, \.\.\.tokenMenu,/, "Scaffold internal mobile lookup keeps /token");

  const nav = src("hooks/useNav.ts");
  assert.match(nav, /tradeHref\(getSymbol\(\), firstDesk\(\)\)/, "clicking Trade honors Perps first / Spot first");
});

test("phone and tablet Spot: one top row, no LAB strip, the first-desk button under the swap card, which ends 10px above the dock", () => {
  const css = src("styles/index.css"), page = src("pages/token/Index.tsx");
  assert.match(css, /\.nx-desk-row\.nx-spot-top \{ height: 48px; \}/, "Simple's header height, so the pill doesn't move");
  assert.match(css, /\.nx-spot-top \.nx-desk-first, \.nx-spot-lab, \.nx-spot-head \{ display: none; \}/);
  const phone = css.slice(css.indexOf(".nx-spot-top .nx-mode-switch button { padding: 0 8px; }"), css.indexOf(".nx-spot-search {\n"));
  assert.match(phone, /\.nx-spot-first \{[^}]*min-height: calc\(100svh - 110px - var\(--nav-dock-h/, "a floor, never a fixed height: a taller form grows");
  assert.doesNotMatch(css.replace(phone, ""), /\.nx-spot-first/, "phones only: tablets and desktop keep the card as tall as its content");
  assert.match(page, /<div className="nx-spot-first">\s*\{holdingsStrip\}\s*<section id="trade-ticket"/, "holdings come out of the card's spare room");
  assert.match(page, /padding: `8px 12px /, "one padding string: the card's edges are the header row's 12px");
  assert.doesNotMatch(css, /nx-spot-fold\)[^{]*nx-bottom-fade/, "one dock fade for every page");
  assert.match(page, /<\/section>\s*<\/div>\s*<div className="nx-spot-pref"><TradeDeskFirst lead="Trade tab opens" \/><\/div>/);
});
