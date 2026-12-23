// Every number on a read's card names its measure and its data (numberLabels.mjs, borst 2026-11-29).
// Run: node --test app/lib/numberLabels.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HIT_RATE_DEF, WIN_RATE_DEF } from "./numberLabels.mjs";

test("the two definitions: each says what it is, names the other only to say it isn't (2026-12-02)", () => {
  assert.match(WIN_RATE_DEF, /1\.5R target before its stop/);
  assert.match(HIT_RATE_DEF, /forward|moved the read’s way/);
  assert.match(HIT_RATE_DEF, /no stop, no target, no fees/);
  assert.match(WIN_RATE_DEF, /Never called a hit rate/);
  assert.match(HIT_RATE_DEF, /Never called a win rate/);
  // Outside that one closing sentence, neither definition uses the other's word.
  assert.doesNotMatch(WIN_RATE_DEF.replace(/Never called a hit rate\./, ""), /\bhit rate\b/i);
  assert.doesNotMatch(HIT_RATE_DEF.replace(/Never called a win rate\./, ""), /\bwin rate\b/i);
});

test("How we grade defines both, side by side, from the one source (2026-12-02)", () => {
  const how = readFileSync(new URL("../pages/proof/HowWeGrade.tsx", import.meta.url), "utf8");
  assert.match(how, /import \{ HIT_RATE_DEF, WIN_RATE_DEF \} from "@\/lib\/numberLabels\.mjs"/);
  assert.ok(how.includes("{WIN_RATE_DEF}") && how.includes("{HIT_RATE_DEF}"), "both definitions are printed");
  assert.ok(how.indexOf("{WIN_RATE_DEF}") < how.indexOf("{HIT_RATE_DEF}"), "win rate first: it is the one the table shows");
});

