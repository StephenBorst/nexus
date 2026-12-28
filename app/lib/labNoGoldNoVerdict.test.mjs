// The Lab's colour and verdict rules (borst 2026-12-28, Lab audit leftovers): no gold or bronze, no teaching blue or
// indigo, no hand-typed amber (tokens only: SIGNAL.watch for caution, C.warn for danger), and a walk-forward prints its
// own numbers, never a ROBUST / FRAGILE label.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const lab = new URL("../pages/lab/", import.meta.url);
const files = [
  ...readdirSync(lab).filter((f) => /\.tsx?$/.test(f)).map((f) => [f, new URL(f, lab)]),
  ["HoldersRoom.tsx", new URL("../components/HoldersRoom.tsx", import.meta.url)],
];
const src = (url) => readFileSync(url, "utf8");

test("no gold, bronze, teaching blue, indigo or typed amber in the Lab", () => {
  assert.ok(files.length > 30, "found the Lab's files");
  for (const [name, url] of files) {
    assert.deepEqual(src(url).match(/#(ffd700|cd7f32|6cb6ff|818cf8|fbbf24|2a1a00|4a3a00)/gi) || [], [], name);
  }
});

test("a walk-forward shows numbers, not a verdict word", () => {
  for (const name of ["AgentStrategyLibrary.tsx", "AgentBacktestCard.tsx"]) {
    const s = src(new URL(name, lab));
    assert.doesNotMatch(s, /ROBUST|FRAGILE|\.verdict === "ROBUST"/, name);
    assert.match(s, /foldConsistency/, `${name} still prints the fold number`);
    assert.match(s, /posSymbols\}\/\{/, `${name} still prints the market count`);
  }
});

// ── The follow-up (borst 2026-12-28): routine cautions, R:R, the follow star, INVALIDATED, void calls ──
const app = (p) => src(new URL(`../${p}`, import.meta.url));

test("C.warn is for live-money faults only: the risk desk and the agent's daily-loss bar", () => {
  const users = files.filter(([, url]) => /C\.warn/.test(src(url))).map(([name]) => name).sort();
  assert.deepEqual(users, ["AgentView.tsx", "RiskDeskPanel.tsx"]);
});

test("R:R is a plain number: no trade-quality words", () => {
  assert.doesNotMatch(app("pages/lab/ThesisView.tsx"), /good setup|unfavorable|"marginal"/);
});

test("no gold follow star anywhere", () => {
  assert.doesNotMatch(app("config/theme.ts"), /f5c451|follow:/);
  for (const f of ["components/LiveAlerts.tsx", "pages/trader/index.tsx"]) assert.doesNotMatch(app(f), /f5c451|SIGNAL\.follow/, f);
  assert.match(app("pages/trader/index.tsx"), /isFollowing \? "★ Following" : "☆ Follow"/);
});

test("INVALIDATED wears the Lab's neutral pill on every page", () => {
  const line = (f) => app(f).match(/INVALIDATED: \{ label: "INVALIDATED"[^}]*\}/)?.[0];
  const lab = line("pages/lab/styles.ts");
  assert.ok(lab);
  for (const f of ["pages/feed/index.tsx", "pages/thesis/index.tsx", "pages/trader/index.tsx"]) assert.equal(line(f), lab, f);
});
