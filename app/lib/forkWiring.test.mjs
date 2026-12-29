// Where the fork touches the screens (borst 2026-12-26). The rules are tested in forkConfig.test.mjs, routes-fork.test.mjs and
// nexus-agent-exec/forkRun.test.mjs; this file pins what a screen edit could quietly undo.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const table = read("app/pages/proof/ReadTable.tsx"), run = read("app/pages/proof/PaperRun.tsx"), sheet = read("app/components/ForkSheet.tsx");
const link = read("app/utils/forkAgent.ts"), agent = read("app/pages/lab/AgentView.tsx"), lab = read("app/pages/lab/index.tsx");
const card = read("app/components/ForkCard.tsx"), prefill = read("app/utils/agentPrefill.ts");

test("the sheet and the card are downloaded only when they're used", () => {
  for (const src of [table, run]) {
    assert.match(src, /lazy\(\(\) => import\("@\/components\/ForkSheet"\)\)/);
    assert.doesNotMatch(src, /from "@\/components\/ForkSheet"/);
  }
  assert.match(agent, /lazy\(\(\) => import\("@\/components\/ForkCard"\)\)/);
  assert.match(lab, /lazy\(\(\) => import\("\.\/ForkLink"\)\)/);
  assert.match(lab, /searchParams\.has\("fork"\) && <Suspense/);
});

test("the sheet opens filled in, with the exit numbers folded", () => {
  assert.match(sheet, /initial \?\? \(defaultPicks\(read\)/);
  assert.match(sheet, /<details/);
  assert.doesNotMatch(sheet, /<details[^>]*\bopen\b/);
});

test("nothing changed = the original's own paper link; a fork starts by itself only after this device's own tap", () => {
  assert.match(link, /if \(!built\.changed && \(picks\.mode \?\? "PAPER"\) === "PAPER" && canRunOnPaper\(read\)\) return openPaperLink\(read, navigate\)/);
  assert.match(link, /sessionStorage\.getItem\(TAPPED\) === forkHref\(link\.read, link\.picks\)/);
  assert.match(link, /start: tapped && !real/);
  assert.match(sheet, /AUTONOMOUS: \{ sub: "Real money/);
  assert.match(sheet, /ASSISTED: \{ sub: "Real money/);
});

test("a tap never takes over a live agent or an open trade", () => {
  const start = agent.slice(agent.indexOf("async function startPaper("), agent.indexOf("async function startPaper(") + 1600);
  assert.match(start, /!placesNoOrders\(cfg\.mode\) \|\| cfg\.invertSignal\) return/);
  const saves = start.indexOf("activateAgent(cfg)");
  assert.ok(start.indexOf("if (live)") > 0 && start.indexOf("if (openPosition)") > 0 && saves > 0);
  assert.ok(start.indexOf("if (live)") < saves && start.indexOf("if (openPosition)") < saves);
  assert.match(agent, /data\.state\?\.active === true && !!data\.config && !placesNoOrders\(data\.config\.mode\)/);
});

test("the form can't keep the label on a different strategy, and any other strategy loaded clears it", () => {
  assert.match(agent, /setConfigRaw\(\(prev\) => keepFork\(/);
  assert.equal((agent.match(/setConfigRaw\(/g) || []).length, 1, "every edit goes through keepFork");
  assert.match(prefill, /EXPERIMENTAL_FILTERS_OFF[\s\S]{0,1200}fork: undefined/);
  assert.match(prefill, /EXPERIMENTAL_FILTERS_OFF[\s\S]{0,1200}forkExit: undefined/);
});

test("the card names the original and prints the server's numbers as they come", () => {
  assert.match(card, /Forked from/);
  assert.doesNotMatch(card, /toFixed|Math\./);
  assert.doesNotMatch(card, /\b(beats|better|worse|winner|edge)\b/i);
});

test("/proof offers Paper, Assisted, Live; drafts and running forks keep Paper and Dry run", () => {
  assert.ok(sheet.includes('initial ? m.id === "PAPER" || m.id === DRY_RUN : m.id !== DRY_RUN'));
  assert.ok(sheet.includes("runOptions.map("));
  for (const src of [table, run]) assert.doesNotMatch(src, /<ForkSheet[^>]*initial=/);
});
