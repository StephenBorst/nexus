// Messages, Leaderboard, Vaults, X-Ray, Arena, Spot and Proof on the shared surfaces (borst 2026-12-31).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const sheet = read("styles/index.css");
const css = sheet.slice(sheet.indexOf("/* == secondary pages: start == */"), sheet.indexOf("/* == secondary pages: end == */")).replace(/\/\*[\s\S]*?\*\//g, "");

test("every rule is scoped to these six pages, so Trade, the Lab and Feed never match one", () => {
  assert.ok(css.length > 3000, "the block is there");
  const PAGE = /html(?:\.|:is\()(?:\.?nx-(?:analyze|arena|spot|messages|leaderboard|vaults)-route[,\s)]*\.?)+/;
  for (const rule of css.matchAll(/([^{}]+)\{/g)) {
    const sel = rule[1].trim();
    if (!sel || sel.startsWith("@media")) continue;
    for (const part of sel.split(/,\s*(?=html)/)) assert.match(part, PAGE, part);
  }
  assert.doesNotMatch(css, /nx-(perp|trade|lab|feed|simple)-route/);
});

test("Messages lights itself, never Trade", () => {
  assert.match(read("pages/messages/Layout.tsx"), /initialMenu: "\/messages"/);
  assert.match(read("utils/config.tsx"), /\{ name: "Messages", href: "\/messages" \}\];/);
  assert.match(read("components/MessagesNavButton.tsx"), /aria-current=\{here \? "page" : undefined\}/);
  assert.match(read("pages/messages/index.tsx"), /"Enable messaging"/);
});

test("Vaults promises no yield, in any language", () => {
  const dir = new URL("../../public/locales/extend/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  assert.equal(files.length, 17);
  for (const f of files) {
    const j = JSON.parse(readFileSync(new URL(f, dir), "utf8"));
    for (const k of ["vaults.header.title", "vaults.header.description", "vaults.card.orderly.description"]) assert.ok(j[k], `${f}: ${k}`);
    assert.ok(j["vaults.header.description"].includes("{{brokerName}}"), f);
  }
  const en = JSON.parse(readFileSync(new URL("en.json", dir), "utf8"));
  for (const k of Object.keys(en).filter((x) => x.startsWith("vaults."))) assert.doesNotMatch(en[k], /yield|passive|earn|effortless/i);
});

test("labels on these pages use the readable grey, and no card wears a coloured edge", () => {
  for (const f of ["proof/index", "proof/PaperRun", "proof/ReadTable", "proof/Studies", "proof/Autopsy", "proof/ShadowLane", "proof/WeeklyScorecard", "proof/EngineOverview", "proof/CarrySleeve", "analyze/index", "analyze/XrayPanels", "analyze/XrayExtras"])
    assert.match(read(`pages/${f}.tsx`), /MUTED = FOG/, f);
  assert.doesNotMatch(read("pages/proof/index.tsx"), /borderLeft: `2px solid \$\{tone\}`/);
  assert.doesNotMatch(read("pages/analyze/index.tsx"), /borderLeft: `3px solid/);
});
