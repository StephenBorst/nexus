// The wide stop on /proof: words + wiring (wideStopView.mjs, WideStopSection.tsx). Run: node --test app/lib/wideStopView.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { wideRunLine, part1Lines, wideView, fmtR, fmtBps, WIDE_APART_LINE } from "./wideStopView.mjs";
import { WIDE_PART1_LINE } from "./wideStop.mjs";

const part1 = (over = {}) => ({
  axis: "btc_lead_lag", since: "2026-12-13T00:00:00.000Z", fired: 18, scored: 14, pending: 3, leftOut: { noLevels: 1, gap: 0 },
  house: { n: 14, meanR: -0.12, meanNetBps: -8.4, exits: { TP: 4, SL: 8, TIMEOUT: 2 }, random: { runs: 300, beatPct: 41, minEvents: 5 } },
  wide: { n: 14, meanR: 0.05, meanNetBps: 3.1, exits: { TP: 5, SL: 5, TIMEOUT: 4 }, random: { runs: 300, beatPct: 56.5, minEvents: 5 } },
  paired: { n: 14, meanDiffBps: 11.5, meanDiffR: 0.17 }, ...over,
});
const reply = (over = {}) => ({ ok: true, read: "btc_lead_lag", part1: part1(), run: { verdict: "ACCRUING", count: 4, target: 30, recorded: false }, ...over });

test("the run: a count before 30, the judge's own words after, unread said as unread", () => {
  assert.equal(wideRunLine(reply()), "Wide-stop paper run: 4 of 30 trades. Judged at 30, by the house runs' rules.");
  assert.match(wideRunLine(reply({ run: { verdict: "UNREAD" } })), /not started yet/);
  assert.equal(wideRunLine(reply({ run: null, runError: "unread" })), "Wide-stop paper run: unread right now.");
  assert.equal(wideRunLine(null), "Wide-stop paper run: unread.");
  const fail = reply({ run: { verdict: "FAIL", recorded: true, line: "Failed at 30 trades: -12.3 bps a trade after fees and funding, parity clean." } });
  assert.equal(wideRunLine(fail), "Wide-stop paper run, judged: Failed at 30 trades: -12.3 bps a trade after fees and funding, parity clean.");
  const pass = reply({ run: { verdict: "PASS", recorded: true, line: "Passed at 30 trades: +4 bps …", badgeLine: "Beat 92% of 300 random entries …" } });
  assert.equal(wideView(pass).badge, "Beat 92% of 300 random entries …");
  assert.equal(wideView(reply()).badge, null);
});

test("Part 1: the same events on both stops, side by side, then the paired line, then rule 4", () => {
  assert.deepEqual(part1Lines(reply()), [
    "Same events, both stops, since Dec 13: 14 events (3 still inside their 168 hours, 1 left out (no levels or a hole in the candles)).",
    "House stop (1.2×): average −0.12R · −8.4 bps after fees · beat 41% of 300 random entries on its own stop.",
    "Wide stop (2.0×): average +0.05R · +3.1 bps after fees · beat 56.5% of 300 random entries on its own stop.",
    "Per event, wide minus house: +11.5 bps · +0.17R (n 14).",
    WIDE_PART1_LINE,
  ]);
  const few = reply({ part1: part1({ scored: 3, house: { ...part1().house, n: 3, random: { runs: 0, beatPct: null, minEvents: 5 } } }) });
  assert.match(part1Lines(few)[1], /under 5 events: not set beside random entries yet/);
});

test("Part 1 before anything finished, before the board has it, and unread: said, never a zero", () => {
  const none = part1Lines(reply({ part1: part1({ scored: 0, pending: 2, leftOut: { noLevels: 0, gap: 0 } }) }));
  assert.deepEqual(none, ["Same events, both stops, since Dec 13: none finished yet (2 still inside their 168 hours).", WIDE_PART1_LINE]);
  assert.match(part1Lines(reply({ part1: null, part1Error: "not_built_yet" }))[0], /not on the scoreboard yet/);
  assert.match(part1Lines(reply({ part1: null, part1Error: "scoreboard_unread" }))[0], /unread right now/);
  assert.match(part1Lines(null)[0], /unread/);
  assert.equal(fmtR(null), "—");
  assert.equal(fmtBps(undefined), "—");
  assert.equal(fmtR(0), "0.00R");
});

test("no comparative word: numbers side by side, nothing called better, no edge, no verdict on a contract", () => {
  const cases = [reply(), reply({ part1: part1({ paired: { n: 14, meanDiffBps: -20, meanDiffR: -0.3 } }) }), reply({ part1: null, part1Error: "x" }),
    reply({ run: { verdict: "PASS", recorded: true, line: "Passed at 30 trades.", badgeLine: null } })];
  for (const c of cases) {
    const v = wideView(c);
    // the only "edge" allowed is rule 4's denial, and "beat" only bound to its number
    assert.equal(v.part1.at(-1), WIDE_PART1_LINE);
    const words = [v.title, v.intro, v.run, v.badge, ...v.part1.slice(0, -1), v.apart].filter(Boolean).join(" ")
      .replace(/beat \d+(\.\d+)?% of/g, "");
    assert.doesNotMatch(words, /\b(better|worse|beats?|outperform\w*|stronger|weaker|wins?|winner|edge|proven|superior|improve\w*)\b/i, words);
  }
  assert.match(WIDE_APART_LINE, /Nothing here combines them/);
});

test("the section formats nothing, reads through the feed, wears ink only, and sits beside the house verdict", () => {
  const src = readFileSync(new URL("../components/WideStopSection.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(src, /toFixed|Math\.|toLocale/);
  assert.doesNotMatch(src, /\bfetch\(|sharedJson|setInterval/);
  assert.match(src, /useFeed</);
  assert.doesNotMatch(src, /C\.(up|down|money|warn)|SIGNAL\.|#[0-9a-f]{6}/i);
  const page = readFileSync(new URL("../pages/proof/PaperRun.tsx", import.meta.url), "utf8");
  assert.match(page, /\{WIDE_STOP_READS\.includes\(axis\) && <WideStopSection read=\{axis\} \/>\}/);
  assert.ok(page.indexOf("<VerdictShare") < page.indexOf("<WideStopSection"), "after the house verdict");
  const table = readFileSync(new URL("../components/OpenBoardDetail.tsx", import.meta.url), "utf8");
  assert.match(table, /\{WIDE_STOP_READS\.includes\(r\.axis\) && <WideStopSection read=\{r\.axis\} compact \/>\}/);
});
