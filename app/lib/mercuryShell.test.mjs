// The Connect Wallet and Menu drawers in Obsidian Mercury. Run: node --test app/lib/mercuryShell.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const css = src("styles/index.css");
const sdk = readFileSync(new URL("../../node_modules/@orderly.network/wallet-connector-privy/dist/index.mjs", import.meta.url), "utf8");

test("the connect drawer's styles name classes Orderly still draws (an SDK bump that renames one fails here)", () => {
  // the drawer's side + width, the login buttons and wallet tiles, the close glyph and the PWA card
  for (const seam of ['oui-inset-y-0 oui-end-0 oui-w-[280px]', "oui-end-3", "oui-w-[300px]", "oui-cursor-pointer oui-items-center oui-justify-center oui-gap-1 oui-rounded-[6px]",
    "oui-cursor-pointer oui-items-center oui-justify-start oui-gap-1 oui-rounded-[6px]", "oui-size-5 oui-cursor-pointer", "oui-rounded-[8px] oui-px-3 oui-py-2", "oui-gradient-brand-end", "conic-gradient("]) {
    assert.ok(sdk.includes(seam), seam);
  }
  assert.match(css, /\.oui-sheet-content\.oui-end-0\[class~="oui-w-\[280px\]"\] \{\s*width: 320px !important;/);
});

test("the menu drawer is one screen: fixed head, scrolling links, pinned foot above the device inset", () => {
  const nav = src("components/CustomLeftNav.tsx");
  assert.match(nav, /nx-menu-head[\s\S]*nx-menu-scroll[\s\S]*nx-menu-foot[\s\S]*<LanguageRow \/>[\s\S]*<SiteLinks place="menu" \/>/);
  assert.match(css, /height: 100vh; height: 100dvh;/);
  assert.match(css, /\.nx-menu-scroll \{ flex: 1 1 0; min-height: 0; overflow-y: auto;/);
  assert.match(css, /\.nx-menu-foot \{[^}]*var\(--nx-safe-bottom, 0px\)/);
});
