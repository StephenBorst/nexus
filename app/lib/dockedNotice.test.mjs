// Portfolio's skin, the docked announcements row and the My wallet card. Run: node --test app/lib/dockedNotice.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const sdk = (p) => readFileSync(new URL(`../../node_modules/@orderly.network/${p}/dist/index.mjs`, import.meta.url), "utf8");
const rules = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "").split("}").map((r) => r.split("{").slice(-2)[0].trim()).filter((s) => s && !s.startsWith("@"));

test("both stylesheets are scoped: no rule can reach the trade page or the Lab", () => {
  for (const [file, scope] of [["styles/dockedNotice.css", "html.nx-notice-docked"], ["styles/portfolio.css", "html.nx-ptf"]]) {
    for (const sel of rules(src(file))) {
      // Every top-level part of a selector list starts with the scope (commas inside :is() are not list commas).
      let depth = 0, part = "";
      const parts = [];
      for (const ch of sel) {
        if ("([".includes(ch)) depth++;
        if (")]".includes(ch)) depth--;
        if (ch === "," && !depth) { parts.push(part); part = ""; } else part += ch;
      }
      parts.push(part);
      for (const p of parts) assert.ok(p.trim().startsWith(scope), `${file}: ${p.trim()}`);
    }
  }
});

test("these pages dock the notice (never the trade page), and only the portfolio layout wears its skin", () => {
  const users = readdirSync(new URL("../pages", import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory())
    .filter((d) => { try { return /useDockedNotice\(\);/.test(src(`pages/${d.name}/Layout.tsx`)); } catch { return false; } }).map((d) => d.name).sort();
  assert.deepEqual(users, ["intel", "leaderboard", "markets", "messages", "ops", "points", "portfolio", "rewards", "token", "vaults"]);
  assert.match(src("pages/portfolio/Layout.tsx"), /classList\.add\("nx-ptf"\)[\s\S]*classList\.remove\("nx-ptf"\)/);
});

test("the notice is folded once, by Orderly's own arrow, and reserves nothing while it sits in the page", () => {
  const hook = src("hooks/useBannerHeight.ts");
  assert.match(hook, /if \(!btn \|\| folded\.has\(btn\)\) return;\s*folded\.add\(btn\);/);
  assert.match(hook, /if \(docked\(\)\) return 0;/);
  assert.match(hook, /if \(current && docked\(\)\) foldOnce\(current\);/);
});

test("Orderly still draws what the notice styles name (an SDK bump that renames one fails here)", () => {
  const ui = sdk("ui-notification"), scaffold = sdk("ui-scaffold");
  for (const c of ["header", "header-title", "header-category", "divider", "content", "content-viewport", "content-body", "content-btn", "content-title", "content-time", "content-message",
    "contentCard-time", "contentCard-message", "footer", "pagination", "pagination-count", "previous-btn", "next-btn", "expand-btn", "close-all-btn", "close-all-label", "sourceBadge"]) {
    assert.ok(ui.includes(`oui-notification-${c}`), c);
  }
  assert.match(ui, /gridTemplateRows: expanded \? "1fr" : "0fr"/);
  // Close waits for a transition: the card fades when Orderly sets this transform.
  assert.match(scaffold, /"transitionend",\s*animationendHandler/);
  assert.match(scaffold, /style\.transform = "translateY\(120%\)"/);
  assert.match(src("styles/dockedNotice.css"), /div\[style\*="120%"\]:has\(> \.oui-notification\) \{ opacity: 0; \}/);
});

test("the My wallet card keeps its copy and disconnect controls, and its class names", () => {
  const w = sdk("wallet-connector-privy"), css = src("styles/index.css");
  for (const seam of ["oui-relative oui-h-[110px] oui-overflow-hidden oui-rounded-2xl", "oui-text-secondary/80 hover:oui-text-secondary", "/connect/wallet-card-bg.png", "oui-rounded-[8px] oui-bg-base-10", "oui-border-[2px]"]) assert.ok(w.includes(seam), seam);
  const block = css.slice(css.indexOf("/* My wallet, the same drawer"), css.indexOf("/* ═══ Obsidian / mercury surfaces"));
  assert.ok(block.length > 500);
  assert.equal(block.match(/display: none/g).length, 1, "only the picture is hidden");
  assert.match(block, /\[style\*="wallet-card-bg"\] \{ display: none; \}/);
});
