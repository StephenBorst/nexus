// /messages is exactly one screen, so the thread scrolls inside itself and the compose box is on screen. Run: node --test app/lib/messagesLayout.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const css = src("styles/index.css");
const page = src("pages/messages/index.tsx");

test("the page is one screen: less the top nav and footer, or under the dock cut less the dock and banner", () => {
  assert.match(css, /\n\.nx-msg-page \{\s*height: calc\(100dvh - var\(--nx-msg-top, 48px\) - var\(--nx-msg-footer, 0px\)\) !important;\s*min-height: 0 !important;/);
  assert.match(css, /@media \(max-width: 1023\.98px\) \{\s*\.nx-msg-page \{\s*height: calc\(100dvh - var\(--nx-msg-top, 44px\) - var\(--nx-nav-reserve, 0px\) - var\(--nx-banner-height, 0px\)\) !important;/);
  assert.match(css, /\.nx-msg-body \{\s*height: auto !important;\s*min-height: 0;/);
});

test("every state of the page wears it, and tells CSS where it starts", () => {
  assert.equal((page.match(/className="nx-msg-page" ref=\{pageRef\}/g) || []).length, 3);
  assert.equal((page.match(/style=\{S\.page\}/g) || []).length, 3);
  assert.match(page, /className="nx-msg-body"/);
  assert.match(page, /setProperty\("--nx-msg-top"/);
});

test("SEND stops short of the floating launcher", () => {
  assert.match(page, /className="nx-msg-compose"/);
  assert.match(css, /\n\.nx-msg-compose \{\s*padding-right: 100px !important;/);
  assert.match(css, /\n  \.nx-msg-compose \{\s*padding-right: 96px !important;/);
});
