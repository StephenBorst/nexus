import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { luckView, weekResults, flipChance, btcAt, withoutBtc, timesText, LUCK_MIN_WEEKS, LUCK_LINE } from "./xrayLuck.mjs";
import { closedPositions } from "./hlPositions.mjs";

const DAY = 86_400_000, T0 = Date.UTC(2025, 0, 1);
/** A running total from results, `gap` days apart. */
const history = (usds, gap = 7) => { let v = 0; return [[T0, "0.0"], ...usds.map((u, i) => [T0 + (i + 1) * gap * DAY, String(v += u)])]; };
const flatBtc = Array.from({ length: 1200 }, (_, i) => ({ t: T0 + i * DAY, o: 100, c: 100 }));
const of = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const steady = of(40, (i) => (i % 5 === 4 ? -100 : 120));
const choppy = of(40, (i) => (i % 2 ? -100 : 112));

test("a result is one point to the next a week or more later", () => {
  const r = weekResults(history([10, -5, 20]));
  assert.deepEqual(r.rows.map((x) => x.usd), [10, -5, 20]);
  assert.deepEqual([r.count, r.weekly, r.total], [3, true, 25]);
});

test("points days apart fold into weeks, and the unfinished week is in the money but not in the count", () => {
  const pts = [[T0, "0"], ...of(17, (i) => [T0 + (i + 1) * DAY, String((i + 1) * 10)])];
  const r = weekResults(pts);
  assert.deepEqual(r.rows.map((x) => x.usd), [70, 70, 30]);
  assert.equal(r.count, 2);
  assert.equal(r.rows.reduce((s, x) => s + x.usd, 0), r.total);
  assert.match(luckView({ points: pts }).barsNote, /The last one isn’t finished yet/);
  assert.doesNotMatch(luckView({ points: history([5, 5]) }).barsNote, /finished/);
});

test("a two-week point is ONE result: 15 of them never reach the floor of 30, 30 do", () => {
  const make = (n) => luckView({ points: history(of(n, (i) => (i % 5 === 4 ? -100 : 120)), 14), btc: flatBtc });
  assert.equal(weekResults(history(of(15, () => 50), 14)).count, 15);
  for (const n of [15, LUCK_MIN_WEEKS - 1]) {
    assert.equal(make(n).title, "Too few weeks to tell");
    assert.match(make(n).line, new RegExp(`^${n} results so far, some covering two weeks\\. This needs 30\\.$`));
  }
  assert.equal(make(LUCK_MIN_WEEKS).state, "hard");
});

test("weeks the wallet sat out aren't bets", () => {
  const r = weekResults(history(of(60, (i) => (i % 2 ? 0 : 50))));
  assert.equal(r.count, 30);
  assert.equal(luckView({ points: history(of(58, (i) => (i % 2 ? 0 : 50))), btc: flatBtc }).state, "few");
});

test("30 separate open days are asked for only when the whole trade history is visible", () => {
  const p = { points: history(steady), btc: flatBtc };
  assert.equal(luckView({ ...p, openDays: 30 }).state, "hard");
  const few = luckView({ ...p, openDays: 1 });
  assert.equal(few.title, "Too few separate days to tell");
  assert.match(few.line, /only 1 day\. This needs 30/);
  const cut = luckView({ ...p, openDays: null });
  assert.equal(cut.state, "hard");
  assert.ok(cut.limits.some((l) => /newest trades/.test(l)), "and it says so");
  assert.ok(!luckView({ ...p, openDays: 30 }).limits.some((l) => /newest trades/.test(l)));
});

test("open days count a position still open, and one day once", () => {
  const fill = (coin, day, side, sz, start) => ({ coin, px: "10", sz: String(sz), side, time: T0 + day * DAY + sz, dir: side === "B" ? "Open Long" : "Close Long", closedPnl: "0", fee: "0", tid: `${coin}${day}${side}${sz}`, startPosition: String(start) });
  const r = closedPositions([fill("BTC", 0, "B", 1, 0), fill("ETH", 0, "B", 2, 0), fill("BTC", 1, "B", 3, 1), fill("BTC", 2, "A", 4, 4), fill("SOL", 5, "B", 1, 0)]);
  assert.equal(r.openDays, 2, "day 0 (two coins) + day 5 (still open); adding on day 1 opens nothing");
});

test("coin flips: the same answer every time, never zero, and right on a case done by hand", () => {
  assert.equal(flipChance(steady), flipChance(steady));
  assert.ok(flipChance(of(60, () => 1)) > 0);
  assert.ok(Math.abs(flipChance([1, 1, 1]) - 1 / 8) < 0.015, "three wins in a row is 1 in 8");
  assert.ok(Math.abs(flipChance([5, -5]) - 3 / 4) < 0.015, "0 or better: 3 of the 4 ways");
});

test("the weaker of the two tests is the one shown", () => {
  // A wallet that only rode Bitcoin up: every week is Bitcoin's own move.
  const px = [100]; for (let i = 0; i < 40; i++) px.push(px[i] * (i % 5 === 4 ? 0.97 : 1.04));
  const btc = of(290, (i) => { const w = Math.min(39, Math.floor(i / 7)), a = px[w], b = px[w + 1], at = (d) => a + ((b - a) * d) / 7; return { t: T0 + i * DAY, o: at(i % 7), c: at((i % 7) + 1) }; });
  const rider = of(40, (i) => 10_000 * (px[i + 1] / px[i] - 1) + (i % 2 ? 40 : -40));
  assert.ok(flipChance(rider) <= LUCK_LINE, "on its own it looks like skill");
  const v = luckView({ points: history(rider), btc });
  assert.equal(v.state, "maybe");
  assert.match(v.line, /once Bitcoin’s own moves are taken out\.$/);
  // The other way round: taking Bitcoin out can only help it, so the plain number stands and no Bitcoin clause is printed.
  const plain = luckView({ points: history(choppy), btc: flatBtc });
  assert.equal(plain.state, "maybe");
  assert.doesNotMatch(plain.line, /Bitcoin/);
});

test("Bitcoin's price: read along the day, and never guessed past what we hold", () => {
  const d = [{ t: T0, o: 100, c: 110 }, { t: T0 + DAY, o: 110, c: 120 }];
  assert.equal(btcAt(d, T0 + DAY / 2), 105);
  assert.equal(btcAt(d, T0 + 1.2 * DAY), 120, "the last day's close is the price now");
  assert.equal(btcAt(d, T0 - 1), null);
  assert.equal(btcAt(d, T0 + 9 * DAY), null);
  assert.equal(btcAt([], T0), null);
  assert.equal(withoutBtc([{ from: T0 - DAY, to: T0 + DAY, usd: 5 }], d), null);
});

test("no profit, or a loss in the days since the last full week, is never called skill", () => {
  assert.equal(luckView({ points: history(steady.map((x) => -x)), btc: flatBtc }).title, "No profit to explain");
  const p = history(steady), last = p.at(-1);
  const blown = luckView({ points: [...p, [last[0] + 2 * DAY, String(Number(last[1]) - 50_000)]], btc: flatBtc });
  assert.equal(blown.title, "No profit to explain");
});

test("unread is said, never 'too few', and never a pass", () => {
  assert.equal(luckView({ points: undefined, btc: undefined }).state, "reading");
  assert.equal(luckView({ points: null, btc: flatBtc }).title, "Couldn’t check this one");
  assert.equal(luckView({ points: history(steady), btc: undefined }).state, "reading");
  const v = luckView({ points: history(steady), btc: null });
  assert.equal(v.state, "unread");
  assert.match(v.line, /Bitcoin/);
  assert.equal(luckView({ points: history([1, 2]), btc: undefined }).state, "few", "a short record needs no Bitcoin price");
});

test("an Orderly or Nexus wallet with no Hyperliquid weeks reads 'Too few weeks to tell'", () => {
  for (const points of [[], [[T0, "0.0"], [T0 + 9 * DAY, "0.0"]]]) {
    const v = luckView({ points, btc: undefined, onOrderly: true });
    assert.equal(v.title, "Too few weeks to tell");
    assert.match(v.line, /Orderly/);
    assert.deepEqual([v.bars.length, v.facts, v.basis], [0, "", ""]);
  }
  assert.ok(luckView({ points: history(steady), btc: flatBtc, onOrderly: true }).limits.some((l) => /Orderly trading isn’t in it/.test(l)));
});

test("the number never rounds onto the wrong side of the line", () => {
  assert.equal(timesText(0.0004), "1 time in 100 or less");
  assert.equal(timesText(0.01), "1 time in 100 or less");
  assert.equal(timesText(0.0101), "a little over 1 time in 100");
  assert.equal(timesText(0.044), "about 4 times in 100");
  assert.equal(timesText(1), "about 99 times in 100");
});

test("one huge week is said", () => {
  assert.match(luckView({ points: history([...choppy, 5000]), btc: flatBtc }).facts, /best week made 9\d% of the profit/);
  assert.match(luckView({ points: history([...choppy.map((x) => x - 10), 5000]), btc: flatBtc }).facts, /without its best week, no profit/);
});

test("plain words only, and the card works nothing out", () => {
  const all = [{ points: undefined }, { points: null }, { points: [] }, { points: history(steady), btc: flatBtc }, { points: history(choppy, 14), btc: flatBtc, onOrderly: true }, { points: history(steady), btc: null }]
    .map((x) => luckView({ btc: undefined, ...x }));
  for (const v of all) for (const s of [v.title, v.line, v.facts, v.basis, v.barsNote, ...v.limits]) {
    assert.doesNotMatch(s, /[a-z]_[a-z]|p-value|sign[- ]flip|significan|permutation|null hypothesis|confidence|beta|residual|sample|edge|proven|NaN|undefined|—/i, s);
  }
  const card = readFileSync(new URL("../pages/analyze/LuckCard.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(card, /toFixed|flipChance|weekResults|luckView\(/);
  assert.match(card, /<details/);
  assert.doesNotMatch(readFileSync(new URL("./xrayLuck.mjs", import.meta.url), "utf8"), /accountValueHistory/, "account value counts a deposit as a win");
});
