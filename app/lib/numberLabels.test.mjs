// Every number on a read's card names its measure and its data (numberLabels.mjs, borst 2026-11-29).
// Run: node --test app/lib/numberLabels.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dataWords, hitRateLabel, winRateLabel, meanRLabel, beatRandomLabel, netLabel, newDataFigures, oldDataNote, rowShareLabel, sinceDay, HIT_RATE_DEF, WIN_RATE_DEF } from "./numberLabels.mjs";

// session_fade_short as served on 2026-11-29 (/intel/axis-backtest), the case that got quoted.
const SFS = {
  name: "session_fade_short",
  best: { h: 12, hitRate: 77, samples: 150 },
  exitGraded: { hitRate: 61, samples: 132, netBps: 40, oos: { since: "2026-11-17T00:00:00.000Z", samples: 14, hitRate: 14, netBps: -297.4 } },
  oos: {
    since: "2026-11-17T00:00:00.000Z",
    r: { samples: 26, hitRate: 50, meanR: 0.25 },
    random: { pooled: { verdict: "BEATS_RANDOM", runs: 300, pctBeaten: 100 } },
  },
};

test("the two labels borst asked for, word for word", () => {
  assert.equal(hitRateLabel(12, 150), "hit rate · forward move, 12h · all history, n150");
  assert.equal(winRateLabel("graded", "all", 132), "win rate · graded exit, fees in · all history, n132");
});

test("every label names its data: all history, or new data since the registration day", () => {
  assert.equal(dataWords("all"), "all history");
  assert.equal(dataWords("new", "2026-11-17T00:00:00.000Z"), "new data since Nov 17");
  assert.equal(dataWords("new"), "new data");
  assert.equal(winRateLabel("graded", "new", 14, "2026-11-17T00:00:00.000Z"), "win rate · graded exit, fees in · new data since Nov 17, n14");
  assert.equal(winRateLabel("r", "new", 26, "2026-11-17T00:00:00.000Z"), "win rate · 1.5R target before stop · new data since Nov 17, n26");
  assert.equal(winRateLabel(24, "all", 1500), "win rate · 24h exit, fees in · all history, n1,500");
  assert.equal(meanRLabel("new", 26, "2026-11-17T00:00:00.000Z"), "mean R · new data since Nov 17, n26");
  assert.equal(beatRandomLabel("new", 300, "2026-11-17T00:00:00.000Z"), "beat random · share of 300 random runs · new data since Nov 17");
  assert.equal(netLabel("graded", "all"), "net bps · graded exit, fees in · all history");
  assert.equal(sinceDay("2026-11-17T00:00:00.000Z"), "Nov 17");
  // A hit rate is never called a win rate, and the other way round.
  assert.doesNotMatch(hitRateLabel(4, 10), /win/);
  assert.doesNotMatch(winRateLabel("graded", "all", 10), /hit/);
});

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

test("the new-data block: served numbers only, in order, nothing invented", () => {
  const nb = newDataFigures(SFS);
  assert.equal(nb.since, SFS.oos.since);
  assert.deepEqual(nb.figures.map((f) => [f.key, f.value]), [
    ["win_r", "50%"], ["mean_r", 0.25], ["random", "100%"], ["win_graded", "14%"], ["net_graded", -297.4],
  ]);
  for (const f of nb.figures) assert.match(f.label, /new data since Nov 17/, f.key);
  // Not registered = no block (all its numbers are all history).
  assert.equal(newDataFigures({ ...SFS, oos: null }), null);
  // Registered, nothing since: an empty block, never zeros.
  const none = newDataFigures({ name: "x", oos: { since: "2026-11-17T00:00:00Z", r: { samples: 0 } } });
  assert.equal(none.empty, true);
  assert.deepEqual(none.figures, []);
  // Too few for the random test: that figure is left out, the rest stay.
  const thin = newDataFigures({ ...SFS, oos: { ...SFS.oos, random: { pooled: { verdict: "TOO_FEW" } } } });
  assert.ok(!thin.figures.some((f) => f.key === "random"));
});

test("old-data note and the summary row's share", () => {
  assert.equal(oldDataNote(SFS), "Every recorded event, mostly from before it was registered on Nov 17. None of it counts toward passing.");
  assert.match(oldDataNote({ name: "x" }), /isn’t registered|isn't registered/);
  assert.equal(rowShareLabel(99.6), "beat 100% of random runs · new data");
  assert.equal(rowShareLabel(null), null);
  assert.equal(rowShareLabel(NaN), null);
});

// The board itself: no bare "% win" / "hit rate" left, the new data block comes before the old, the summary rows
// carry no all-history hit rate, and the labels come from numberLabels.mjs.
const BOARD = readFileSync(new URL("../pages/proof/SignalBoard.tsx", import.meta.url), "utf8");

test("the board prints no bare win or hit rate", () => {
  assert.doesNotMatch(BOARD, /%\s*win\b/, "a bare '% win' is back");
  assert.doesNotMatch(BOARD, /l="hit rate"/, "a bare 'hit rate' stat is back");
  for (const fn of ["hitRateLabel(", "winRateLabel(", "newDataFigures(", "oldDataNote(", "rowShareLabel("]) assert.ok(BOARD.includes(fn), fn);
});

test("How we grade defines both, side by side, from the one source (2026-12-02)", () => {
  const how = readFileSync(new URL("../pages/proof/HowWeGrade.tsx", import.meta.url), "utf8");
  assert.match(how, /import \{ HIT_RATE_DEF, WIN_RATE_DEF \} from "@\/lib\/numberLabels\.mjs"/);
  assert.ok(how.includes("{WIN_RATE_DEF}") && how.includes("{HIT_RATE_DEF}"), "both definitions are printed");
  assert.ok(how.indexOf("{WIN_RATE_DEF}") < how.indexOf("{HIT_RATE_DEF}"), "win rate first: it is the one the table shows");
});

test("the detail card leads with new data, then old data", () => {
  const card = BOARD.slice(BOARD.indexOf("function SignalCard("), BOARD.indexOf("function StageRow("));
  const fresh = card.indexOf("New data · since"), old = card.indexOf("Old data · all history");
  assert.ok(fresh > 0 && old > fresh, "new-data block must come first");
  // The all-history takeaway and hit rate live under the Old data heading.
  assert.ok(card.indexOf("{tk.text}") > old);
  assert.ok(card.indexOf("hitRateLabel(") > old);
});

test("summary rows stay new data only: no forward-move hit rate in a row", () => {
  const row = BOARD.slice(BOARD.indexOf("function TestRow("), BOARD.indexOf("// The detailed rows inside a fold"));
  const button = row.slice(0, row.indexOf("</button>"));
  assert.doesNotMatch(button, /hitRate|best\.|horizons/, "an all-history number reached the summary row");
  assert.ok(button.includes("{share}"));
});
