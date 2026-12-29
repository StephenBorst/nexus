import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const css = read("../styles/index.css");
const view = read("../pages/lab/AgentView.tsx");
const lib = read("../pages/lab/AgentStrategyLibrary.tsx");

test("the connect hero's dismiss is remembered", () => {
  assert.match(view, /localStorage\.getItem\("nexus_agent_hero_dismissed"\)/);
  assert.match(view, /localStorage\.setItem\("nexus_agent_hero_dismissed", "1"\)/);
});

test("dismiss and the bigger rows are desktop only", () => {
  const at = css.indexOf(".nx-agent-hero-x { display: none; }");
  assert.ok(at > 0);
  const after = css.slice(at + ".nx-agent-hero-x { display: none; }".length).trim();
  assert.ok(after.startsWith("@media (min-width: 1024px)"));
  for (const c of ['[data-agent-hero="gone"]', ".nx-show-row", ".nx-show-title"]) assert.ok(css.indexOf(c) > at, c);
});

test("connected header dismisses and flagship rows are desktop only", () => {
  assert.match(view, /nexus_agent_header_dismissed/);
  assert.match(view, /data-agent-head/);
  assert.match(view, /nx-mode-btn/);
  assert.match(lib, /nx-strat-row/);
  const at = css.indexOf(".nx-agent-head-x { display: none; }");
  assert.ok(at > 0);
  for (const c of ['[data-agent-head="gone"]', ".nx-strat-row", ".nx-mode-grid", ".nx-preset-btn", ".nx-mkt-tabs { padding-inline: 18px"]) assert.ok(css.indexOf(c) > at, c);
});
