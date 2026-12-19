import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Narrow source scan (follow-up to #812): the client lines that print the worker's { error, hint } for a person go
// through apiErrorText, so a bare internal_error never reaches the screen. Only the wired files; the Simulate wargame
// path (simOutcome.mjs / simOutcome.test.mjs) is deliberately not in this list.
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const WIRED = [
  "../components/NexusPro.tsx",
  "../pages/lab/SimCreditsBadge.tsx",
  "../pages/lab/Simulate.tsx",
  "../pages/lab/AgentView.tsx",
];
const RAW = [
  /setSubMsg\(d\.error \|\|/,
  /setMsg\(d\?\.error \|\|/,
  /setBuyMsg\(d\?\.error \|\|/,
  /new Error\(data\.hint \|\| data\.error \|\| "(Sweep|Validation|Backtest) failed"\)/,
];

test("each wired file imports the helper and uses it", () => {
  for (const f of WIRED) {
    const src = read(f);
    assert.match(src, /import \{ apiErrorText \} from "@\/lib\/apiError\.mjs";/, f);
    assert.match(src, /apiErrorText\(/, f);
  }
});

test("no wired file prints a raw d.error / data.error for these routes any more", () => {
  for (const f of WIRED) for (const re of RAW) assert.doesNotMatch(read(f), re, f + " " + re);
});

test("the exact wiring: verify routes go error-first, the Pro backtest routes hint-first", () => {
  assert.match(read("../components/NexusPro.tsx"), /setSubMsg\(apiErrorText\(d, "Verification failed\."\)\)/);
  assert.match(read("../pages/lab/SimCreditsBadge.tsx"), /setMsg\(apiErrorText\(d, "verification failed"\)\)/);
  assert.match(read("../pages/lab/Simulate.tsx"), /setBuyMsg\(apiErrorText\(d, "verification failed"\)\)/);
  const av = read("../pages/lab/AgentView.tsx");
  for (const w of ["Backtest", "Sweep", "Validation"]) {
    assert.match(av, new RegExp("new Error\\(apiErrorText\\(data, \"" + w + " failed\", \\{ hintFirst: true \\}\\)\\)"));
  }
});

test("the wargame path in Simulate.tsx is untouched", () => {
  const src = read("../pages/lab/Simulate.tsx");
  assert.match(src, /setDone\(\{ error: notQueuedText\(d\?\.error\) \}\)/);
  assert.match(src, /finish\(\{ error: runFailedText\(x\.error\) \}\)/);
});
