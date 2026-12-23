import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tideOf, btcRegime, sideWords } from "./engineOverview.mjs";

// The engine overview on /proof (borst 2026-11-17, pipeline-if-then.md "Engine overview").
const board = {
  tide: { from: "2026-08-07T16:00:00Z", to: "2026-11-16T07:00:00Z", markets: 12, LONG: { meanR: -0.18 }, SHORT: { meanR: 0.2 } },
  regimeWindow: { regime: { counts: { UP: 0, DOWN: 7, FLAT: 13 }, days: [{ day: "2026-10-27", retPct: -4.27, state: "FLAT" }, { day: "2026-11-15", retPct: -19.83, state: "DOWN" }] } },
};

test("the market: the tide, BTC's 30 days, the regime days; unread is null, never 0", () => {
  assert.deepEqual(tideOf(board), { long: -0.18, short: 0.2, from: board.tide.from, to: board.tide.to, markets: 12 });
  assert.deepEqual(btcRegime(board), { day: "2026-11-15", ret30: -19.83, state: "DOWN", counts: { UP: 0, DOWN: 7, FLAT: 13 }, since: "2026-10-27" });
  assert.equal(tideOf({ tide: { LONG: { meanR: null }, SHORT: { meanR: 0.2 } } }), null);
  assert.equal(btcRegime({}), null);
});

test("one side in a sentence, by rule: against its random entry, never against zero alone", () => {
  assert.equal(sideWords("LONG", { n: 48, meanR: -0.04, randomR: -0.51, pct: 100 }), "Longs beat random longs (100% of replays), and still lost money.");
  assert.equal(sideWords("SHORT", { n: 42, meanR: 0.52, randomR: 0.68, pct: 23.7 }), "Shorts made money but trailed random shorts (24%): the market did the work.");
  assert.equal(sideWords("SHORT", { n: 4, meanR: 1.5, pct: 90 }), "Shorts: 4 events, too few to compare.");
});

test("the panel claims nothing, and the weekly review shares the one sentence rule", () => {
  const ui = readFileSync(new URL("../pages/proof/EngineOverview.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(ui, /\bproven\b|has an edge|\+EV/i);
  assert.match(readFileSync(new URL("../pages/proof/index.tsx", import.meta.url), "utf8"), /<MarketStats scorecard=\{scorecard\} \/>/);
  const review = readFileSync(new URL("../../tools/review/engineReview.mjs", import.meta.url), "utf8");
  assert.match(review, /import \{[^}]*sideWords[^}]*\} from "\.\.\/\.\.\/app\/lib\/engineOverview\.mjs"/, "one copy of the sentence rule");
});
