// One coin of Every market, opened in a sheet (borst 2026-12-25). Run: node --test app/lib/crowdSheet.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RANGE_NOTE, swipeCloses, swipeCoinStep } from "./crowdBoard.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const board = strip(read("../pages/lab/MarketTable.tsx")), wired = strip(read("../pages/lab/CoinSheet.tsx")), sheet = strip(read("../pages/lab/CrowdSheet.tsx")), markets = strip(read("../pages/markets/Index.tsx"));

test("a tap opens the sheet on a phone and on a desktop; a shared link opens its coin once", () => {
  assert.match(board, /aria-haspopup="dialog" aria-label=\{`Open \$\{r\.coin\}`\} onClick=\{\(\) => setOpen\(r\.coin\)\}/, "the row is the button, on every width");
  assert.match(board, /const play = coinLabel\(params\.get\("play"\)\)/);
  assert.match(board, /n\.delete\("play"\)/, "coming back to the tab doesn't open it again");
  assert.match(board, /lazy\(\(\) => import\("\.\/CoinSheet"\)\)/, "loaded on the first tap");
  assert.doesNotMatch(board, /useFeeHistory|FEES_URL/, "the table asks Orderly for no coin's history; the open sheet asks for one");
  assert.match(sheet, /useFeeHistory\(useMemo\(\(\) => \[r\.symbol\]/);
});

test("everything the Crowd board said is one tap away: the rate a year, the percentile, the range, the coin's own panel", () => {
  assert.match(sheet, /\{r\.paysText\}\{rank/);
  assert.match(sheet, /onClick=\{onOpen\}/);
  for (const part of ["<OiVenues coin={r.key} />", "<NewsWire coin={r.key}", "toggleWatchCoin(r.key)", "onClick={onBracket}"]) assert.ok(sheet.includes(part), part);
  assert.match(wired, /onOpen=\{\(\) => \{ close\(\); openMarket\(r\.key\); \}\}/);
});

test("a venue-only coin can't be posted as a call yet, so no Call or Bracket is offered on it", () => {
  assert.match(wired, /onCall=\{row\.symbol \? null : /);
  assert.match(wired, /offer = row\.symbol \? null : bracketOffer\(row\.coin\)/);
  assert.match(wired, /onBracket=\{offer \? /);
  assert.match(sheet, /\{onCall && <button/);
  assert.match(sheet, /\{onBracket && <button/);
});

test("the sheet: Trade and Call first, then Summary | Board; the range is a range, with no lean and no target", () => {
  const at = (s) => { const i = sheet.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at("onClick={onTrade}") < at('"summary", "board"') && at('"summary", "board"') < at("<ProjectionBand"));
  assert.match(sheet, /<ProjectionBand symbol=\{r\.symbol\} showLean=\{false\}/);
  assert.match(sheet, /per 8h/, "the header says Fee, so the sheet says per what");
  assert.match(sheet, /<FundingRead coin=\{full\} onBack=\{[^}]*\} embedded \/>/);
  assert.match(RANGE_NOTE, /isn’t a target or a direction/);
});

test("it never picks a side: a high fee is a suggestion, anything else asks", () => {
  assert.match(sheet, /r\.high \? onCall\(\) : setAsking/);
  assert.match(wired, /handOffCall\(r\.symbol, fade, navigate, "crowd-smart", \{ chosen: false, facts \}\)/);
});

test("no verdict words; green and red only on the price's own move", () => {
  assert.doesNotMatch(sheet, /confluence|conviction|\bedge\b|\bscore\b|better odds|smart money|proven/i);
  assert.deepEqual(sheet.match(/[^?:{]*\? C\.(pos|neg)/g).map((x) => x.trim()), ["change24hPct > 0 ? C.pos", "change24hPct < 0 ? C.neg"]);
  assert.doesNotMatch(sheet, /"#3ecf8e"|"#f7525f"/);
});

test("it closes by ×, Esc, a tap outside or a pull down; a small nudge doesn't close it", () => {
  assert.match(sheet, /useEscapeKey\(onClose\)/);
  assert.match(sheet, /useOverlayLock\(true\)/);
  assert.match(sheet, /role="presentation" onClick=\{onClose\}/);
  assert.match(sheet, /aria-label="Close"/);
  assert.equal(swipeCloses(120, 900), true, "far");
  assert.equal(swipeCloses(40, 60), true, "a flick");
  assert.equal(swipeCloses(40, 600), false, "a slow nudge springs back");
  assert.equal(swipeCloses(-200, 60), false, "up never closes");
  assert.equal(swipeCloses(10, 5), false);
});

test("swiping sideways steps to the next or previous coin without stealing vertical scroll", () => {
  assert.equal(swipeCoinStep(-90, 10, 400), 1, "left goes next");
  assert.equal(swipeCoinStep(90, 10, 400), -1, "right goes previous");
  assert.equal(swipeCoinStep(-36, 4, 60), 1, "quick left flick");
  assert.equal(swipeCoinStep(36, 4, 60), -1, "quick right flick");
  assert.equal(swipeCoinStep(-40, 5, 400), 0, "slow nudge stays");
  assert.equal(swipeCoinStep(-90, 120, 200), 0, "vertical scroll wins");
  assert.equal(swipeCoinStep(80, 70, 200), 0, "diagonal scroll stays");
  assert.match(wired, /onStep=\{onStep\}/);
  assert.match(sheet, /swipeCoinStep\(/);
  assert.match(board, /<CoinSheet row=\{picked\}[\s\S]*?onStep=/, "stays mounted across swipes");
  assert.match(markets, /<CoinSheet row=\{row\}[\s\S]*?onStep=/, "stays mounted across swipes on /markets");
});
