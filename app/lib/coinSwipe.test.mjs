// Swiping between coins in the coin sheet. Run: node --test app/lib/coinSwipe.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EDGE_PX, neighbours, orderOfLines, swipeAxis, swipeFollows, swipeTurns } from "./coinSwipe.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const sheet = strip(read("../pages/lab/CrowdSheet.tsx")), wired = strip(read("../pages/lab/CoinSheet.tsx"));
const table = strip(read("../pages/lab/MarketTable.tsx")), markets = strip(read("../pages/markets/Index.tsx"));

test("one gesture is one thing: undecided for 10px, then sideways only when it is clearly sideways", () => {
  assert.equal(swipeAxis(6, 4), null);
  assert.equal(swipeAxis(-14, 3), "x");
  assert.equal(swipeAxis(3, 14), "y");
  assert.equal(swipeAxis(14, 12), "y", "a slant is a pull down");
  assert.equal(swipeAxis(15, -14), "y");
});

test("the phone's own back swipe keeps the screen's edges", () => {
  const at = (startX) => swipeAxis(40, 0, { startX, width: 360 });
  assert.deepEqual([at(EDGE_PX - 1), at(EDGE_PX), at(200), at(360 - EDGE_PX + 1)], ["none", "x", "x", "none"]);
  assert.equal(swipeAxis(0, 40, { startX: 2, width: 360 }), "y", "a pull down works from the edge");
});

test("left = the next coin, right = the one before; a small slow nudge springs back", () => {
  assert.equal(swipeTurns(-80, 900), 1);
  assert.equal(swipeTurns(80, 900), -1);
  assert.equal(swipeTurns(-40, 50), 1, "a flick");
  assert.equal(swipeTurns(-40, 600), 0);
  assert.equal(swipeTurns(-12, 5), 0);
  assert.equal(swipeTurns(0, 0), 0);
  assert.ok(Math.abs(swipeFollows(-100, false)) < Math.abs(swipeFollows(-100, true)), "the end of the list resists");
});

test("the coins either side: the list as it stood, those that left it skipped, no wrap-around", () => {
  const list = ["BTC", "ETH", "SOL"];
  assert.deepEqual(neighbours(list, "ETH"), { prev: "BTC", next: "SOL" });
  assert.deepEqual(neighbours(list, "BTC"), { prev: null, next: "ETH" });
  assert.deepEqual(neighbours(list, "SOL"), { prev: "ETH", next: null });
  assert.deepEqual(neighbours(list, "BTC", (k) => k !== "ETH"), { prev: null, next: "SOL" });
  assert.deepEqual(neighbours(list, "ETH", () => false), { prev: null, next: null });
  assert.deepEqual(neighbours(list, "DOGE"), { prev: null, next: null }, "opened from a link, not in the list");
  assert.deepEqual(neighbours(null, "BTC"), { prev: null, next: null });
});

test("/markets: the order is the rows on screen, whatever Orderly sorted by; a row we can't open is skipped", () => {
  const rows = [{ coin: "BTC" }, { coin: "ETH" }, { coin: "1000BONK" }, { coin: "TRUMP" }];
  const key = (r) => `PERP_${r.coin}_USDC`;
  const lines = ["ETH\n100x\n4.56M", "ZHONGJI mythos", " BTC 100x $50,497", "TRUMP 10x", "TRUMP mythos 5x", "1000BONK 20x", ""];
  assert.deepEqual(orderOfLines(lines, rows, key), ["PERP_ETH_USDC", "PERP_BTC_USDC", "PERP_TRUMP_USDC", "PERP_1000BONK_USDC"]);
  assert.deepEqual(orderOfLines(null, null, key), []);
});

test("only the sheet's top swipes: nothing that scrolls or draws a chart listens", () => {
  assert.equal((sheet.match(/\{\.\.\.drag\}/g) || []).length, 1);
  assert.match(sheet, /\{\.\.\.drag\}[^>]*touchAction: "none"/);
  assert.equal((sheet.match(/onPointerMove/g) || []).length, 1);
  assert.match(sheet, /swipeAxis\(dx, dy,/);
  assert.match(sheet, /way < 0 \? prev : way > 0 \? next : null/, "0 springs back: it used to turn to the next coin");
  assert.match(sheet, /overscrollBehavior: "contain"/);
  assert.match(sheet, /onClickCapture/, "a swipe that starts on Trade never presses it");
});

test("the cue names the coin either side and is a button; ← and → do the same on a keyboard", () => {
  assert.match(sheet, /aria-label=\{`Previous coin: \$\{prev\.label\}`\}/);
  assert.match(sheet, /aria-label=\{`Next coin: \$\{next\.label\}`\}/);
  assert.match(sheet, /ArrowLeft/);
  assert.match(sheet, /ArrowRight/);
});

test("the sheet stays put while the coin changes, and both lists hand it their own order", () => {
  assert.doesNotMatch(table + markets, /<CoinSheet key=/, "a remount drops the scroll lock and slides the sheet in again");
  for (const src of [table, markets]) assert.match(src, /<CoinSheet [^\n]*turn=\{/);
  assert.match(wired, /useMemo\([^\n]*readWatch\(\)\.seen[^\n]*\[read\.coin\]/, "the baseline follows the coin");
  assert.match(sheet, /if \(shownKey !== r\.key\)/, "the last coin's Long / Short and star never carry over");
});
