// State/data mismatch fixes (borst 2026-12-21, #6-#8): Arena's badge says what it checks and links to Proof, a call with no leverage
// prints no leverage chunk anywhere, and the Verified X pill isn't offered while its board has no entries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { leverageText, leverageSuffix, leverageInline } from "./leverageText.mjs";
import { callShareText } from "./callShare.mjs";
import { showXBoardPill, xBoardEntryCount } from "./xBoardPromo.mjs";
import { BOARD_ELIGIBLE_LABEL, BOARD_ELIGIBLE_HREF, BOARD_ELIGIBLE_NOTE } from "./arenaEligibility.mjs";

/**
 * Read a source file relative to app/.
 * @param {string} rel path under app/
 * @returns {string} the file's source text
 */
const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

/**
 * Count regex matches in a source string.
 * @param {string} s source text
 * @param {RegExp} re a global pattern
 * @returns {number} the number of matches
 */
const count = (s, re) => (s.match(re) || []).length;

// ── #6 Arena badge ──
test("#6 Arena: the badge reads Board-eligible, links to Proof, and the word QUALIFIED is gone from the page", () => {
  const src = read("pages/arena/index.tsx");
  assert.equal(BOARD_ELIGIBLE_LABEL, "Board-eligible");
  assert.equal(BOARD_ELIGIBLE_HREF, "/proof");
  assert.match(BOARD_ELIGIBLE_NOTE, /a separate record/);
  assert.match(src, /qLine = BOARD_ELIGIBLE_LABEL;/);
  assert.match(src, /<a href=\{BOARD_ELIGIBLE_HREF\} title=\{BOARD_ELIGIBLE_NOTE\}/);
  assert.equal(count(src, /QUALIFIED/g), 0);
});

test("#6 Arena: the eligibility rule still comes from the server's qualify.eligible; the page adds no rule of its own", () => {
  const src = read("pages/arena/index.tsx");
  assert.match(src, /if \(s\.qualify\?\.eligible\)/);
  assert.equal(count(src, /fetch\(/g), 2, "no new read");
  assert.match(src, /e\.stopPropagation\(\)/, "the link never toggles the row");
});

// ── #7 leverage ──
test("#7 leverageText: prints only a finite leverage above zero", () => {
  assert.equal(leverageText(5), "5.0x");
  assert.equal(leverageText(2.25, 2), "2.25x");
  assert.equal(leverageText("3"), "3.0x");
  for (const v of [0, -1, null, undefined, NaN, "", "abc", Infinity]) assert.equal(leverageText(v), "", String(v));
  assert.equal(leverageSuffix(5), " · 5.0x");
  assert.equal(leverageSuffix(0), "");
  assert.equal(leverageInline(5), " 5.0x");
  assert.equal(leverageInline(0), "");
});

test("#7 share text: no leverage chunk, no 0.0x and no stray dash, when leverage is 0 or missing", () => {
  const plan = { direction: "LONG", entryPrice: 100, stopLoss: 95, takeProfit1: 110 };
  assert.ok(callShareText({ ...plan, leverage: 0 }, "ETH").startsWith("ETH LONG."));
  assert.ok(callShareText({ ...plan }, "ETH").startsWith("ETH LONG."));
  assert.ok(!/0\.0x|—x/.test(callShareText({ ...plan, leverage: 0 }, "ETH")));
  assert.ok(callShareText({ ...plan, leverage: 5 }, "ETH").startsWith("ETH LONG 5.0x."));
});

test("#7 the thesis header, the Lab card, the Feed card and every share text go through the one helper", () => {
  const thesis = read("pages/thesis/index.tsx");
  const lab = read("pages/lab/ThesisView.tsx");
  const feed = read("pages/feed/index.tsx");
  assert.match(thesis, /\$\{thesis\.direction\}`\} \/>\{leverageSuffix\(thesis\.leverage\)\}/, "thesis header");
  assert.match(thesis, /\$\{thesis\.direction\}\$\{leverageInline\(thesis\.leverage\)\}\./, "thesis share text");
  assert.match(lab, /\{t\.direction\}<\/span>\{leverageSuffix\(t\.leverage\)\}/, "Lab card");
  assert.match(feed, /\$\{thesis\.direction\}\$\{leverageInline\(thesis\.leverage\)\}\./, "Feed share text");
  for (const [name, s] of [["thesis", thesis], ["Lab card", lab], ["feed", feed]]) {
    assert.equal(count(s, /thesis\.leverage\.toFixed\(1\)\}x\./g), 0, `${name}: no raw leverage in share text`);
  }
  assert.equal(count(thesis, /thesis\.leverage\.toFixed\(1\)/g), 0, "thesis page prints none raw");
  assert.equal(count(lab, /nf\(t\.leverage, 1\)/g), 0, "Lab card prints none raw");
});

// ── #8 Verified X ──
test("#8 pill: hidden at zero entries, shown with entries, after a failed read, or on a direct ?board=x", () => {
  const empty = { ranked: [], unranked: [] };
  assert.equal(showXBoardPill({ board: null, err: null }, false), false, "waits for the read");
  assert.equal(showXBoardPill({ board: empty, err: null }, false), false, "zero entries");
  assert.equal(showXBoardPill({ board: { ranked: [], unranked: [{}] }, err: null }, false), true, "building entry");
  assert.equal(showXBoardPill({ board: { ranked: [{}], unranked: [] }, err: null }, false), true, "ranked entry");
  assert.equal(showXBoardPill({ board: null, err: "x" }, false), true, "an unread board isn't a known-empty one");
  assert.equal(showXBoardPill({ board: empty, err: null }, true), true, "direct link keeps the board reachable");
  assert.equal(xBoardEntryCount({ ranked: [{}, {}], unranked: [{}] }), 3);
  assert.equal(xBoardEntryCount(null), null);
});

test("#8 Feed owns the board read, gates the pill row on it, and the board prints its empty line", () => {
  const feed = read("pages/feed/index.tsx");
  const board = read("pages/feed/XAuthorsBoard.tsx");
  assert.match(feed, /useXBoardRead\(view === "ranks"\)/);
  assert.match(feed, /showXBoardPill\(xRead, openedOnXBoard\) && \(/);
  assert.match(feed, /<XAuthorsBoard read=\{xRead\} \/>/);
  assert.equal(count(board, /fetch\(/g), 1, "one read, in the hook");
  assert.match(board, /No verified X handles yet\./);
  assert.equal(count(board, /No verified X authors/g), 0);
});

test("scope: no new hex literal or ad-hoc rgba in the new helpers", () => {
  for (const f of ["lib/leverageText.mjs", "lib/xBoardPromo.mjs", "lib/arenaEligibility.mjs"]) {
    const s = read(f);
    assert.equal(count(s, /#[0-9a-fA-F]{6}\b/g), 0, f);
    assert.equal(count(s, /rgba?\(/g), 0, f);
  }
});
