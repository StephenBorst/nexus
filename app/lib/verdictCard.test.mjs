// The paper verdict receipt (verdictCard.mjs): it says only what the stored judgment says, the average adds up, a
// PASS never claims CLEARED, an unread record claims nothing, and the X post always fits with its link.
import { test } from "node:test";
import assert from "node:assert/strict";
import { verdictCard, verdictShareText, verdictShareLink, judgedExits, fillsText, X_LIMIT, X_LINK_CHARS, VERDICT_CARD_PAGE } from "./verdictCard.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { BADGE_BAR } from "./badgeBar.mjs";

import { fixture } from "./verdictCard.fixture.mjs";

const NAME = "Funding and basis disagree: follow the basis";
const card = (j, name = NAME) => verdictCard(j, { read: "funding_basis_split", name });
const BANNED = /\b(proven|provably|edge|guaranteed|profit|loss(es)?|win(s|ner)?|blame|unlucky|should)\b/i;
const allText = (c) => JSON.stringify([c.name, c.cols, c.breakdown, c.lines]);

test("a FAIL: the record's numbers, how the 30 ended, the checks, and nothing goes live", () => {
  const j = fixture();
  const c = card(j);
  assert.equal(c.state, "recorded"); assert.equal(c.verdict, "FAIL");
  assert.equal(c.judgedOn, "Dec 11, 2026"); assert.equal(c.rulesOn, "Nov 20, 2026");
  assert.equal(c.cols[0].value, `−${Math.abs(j.meanNetBps).toFixed(1)} bps`);
  assert.equal(c.cols[1].value, "9 · 21 · 0"); assert.equal(c.cols[1].label, "HOW THE 30 ENDED");
  assert.equal(c.cols[2].value, "Parity clean"); assert.equal(c.cols[2].sub, "fills: 56 on tape · 4 near · 0 off");
  assert.deepEqual(c.lines, ["Nothing goes live. The run keeps trading as data.", "The misses stay up."]);
  assert.doesNotMatch(allText(c), BANNED);
});

test("the breakdown adds up: move − fees − funding = the average, each part signed as it hits the net", () => {
  for (const wins of [0, 9, 14, 30]) {
    const j = fixture({ wins, verdict: wins >= 14 ? "PASS" : "FAIL" });
    const m = card(j).breakdown.match(/move ([+−]?[\d.]+) · fees ([+−]?[\d.]+) · funding ([+−]?[\d.]+) = ([+−]?[\d.]+) bps$/);
    assert.ok(m, card(j).breakdown);
    const n = (s) => Number(s.replace("−", "-"));
    assert.ok(Math.abs(n(m[1]) + n(m[2]) + n(m[3]) - n(m[4])) <= 0.15, card(j).breakdown);
    assert.equal(n(m[4]), j.meanNetBps);
    assert.ok(n(m[2]) < 0, "fees always cost");
    assert.equal(m[3], "+0.7", "funding received adds to the net");
  }
});

test("a PASS states its random check as a number and never says CLEARED (that needs the board)", () => {
  const beat = card(fixture({ verdict: "PASS", wins: 20, randomCheck: { verdict: "BEAT", pctBeaten: 93.4, usable: 300 } }));
  assert.match(beat.lines[0], new RegExp(`beat 93% of ${BADGE_BAR.runs} random entries .* The badge bar is ${BADGE_BAR.beatPct}%\\.`));
  const unread = card(fixture({ verdict: "PASS", wins: 20, randomCheck: { verdict: "UNREAD", usable: 120 } }));
  assert.match(unread.lines[0], /unread \(120 of 300 replays usable\)/);
  for (const c of [beat, unread]) { assert.doesNotMatch(allText(c), /CLEARED/); assert.doesNotMatch(allText(c), BANNED); }
});

test("RESET, not judged yet and unread each say so and print no numbers", () => {
  const reset = card({ recorded: true, verdict: "RESET", target: 30, judgedAt: "2026-12-01T00:00:00Z" });
  assert.equal(reset.state, "recorded"); assert.deepEqual(reset.cols, []); assert.match(reset.lines.join(" "), /can’t be judged/);
  assert.equal(card({ recorded: false }).state, "none");
  assert.equal(card({ recorded: true, verdict: "HELD" }).state, "none", "HELD / PENDING are never recorded verdicts");
  assert.equal(card(null).state, "unread");
  assert.equal(verdictCard(null, { read: "funding_basis_split" }).name, "funding_basis_split", "no name = its id, never blank");
});

test("exits and fills read the record's own words", () => {
  assert.deepEqual(judgedExits([{ reason: "TP" }, { reason: "SL" }, { reason: "TIMEOUT" }, { reason: "TRAIL" }, null]), { target: 1, stop: 1, time: 1, other: 2 });
  assert.equal(fillsText({ total: 60, onTape: 50, near: 4, off: 1, unchecked: 5 }), "50 on tape · 4 near · 1 off · 5 with no bar to check");
  assert.equal(fillsText(null), null);
});

test("the X post fits with its link for every registered read's longest name, and keeps the verdict + verify line", () => {
  const longest = "x".repeat(Math.max(...REGISTERED_READS.map((r) => (r.label || r.axis).length), 60));
  for (const v of ["FAIL", "PASS", "RESET"]) {
    const j = v === "RESET" ? { recorded: true, verdict: "RESET", target: 30, judgedAt: "2026-12-01T00:00:00Z" } : fixture({ verdict: v, wins: v === "PASS" ? 20 : 9, randomCheck: { verdict: "BEAT", pctBeaten: 91, usable: 300 } });
    for (const name of [NAME, longest]) {
      const t = verdictShareText(card(j, name));
      assert.ok([...t].length + 1 + X_LINK_CHARS <= X_LIMIT, `${v} ${name.length}: ${[...t].length}`);
      assert.match(t, new RegExp(`^Paper verdict: ${v}\\.`));
      assert.match(t, /Re-derive it: node paper-run\.mjs funding_basis_split$/);
      assert.doesNotMatch(t, BANNED);
    }
  }
  assert.equal(verdictShareText(card({ recorded: false })), null);
  assert.equal(verdictShareText(card(null)), null);
  const fail = verdictShareText(card(fixture()));
  assert.match(fail, /−\d+\.\d bps a trade after fees and funding\. 9 target · 21 stop\./);
});

test("the share link is the card page, versioned by the day it was judged", () => {
  assert.equal(verdictShareLink("funding_basis_split", "2026-12-11T22:47:28.877Z"), `${VERDICT_CARD_PAGE}funding_basis_split?v=20261211224728`);
  assert.equal(verdictShareLink("a b", null), `${VERDICT_CARD_PAGE}a%20b`);
});
