// The luck line on /proof: the best of N break-even strategies, worked out from their own trades (luckLine.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { breakEvenGame, bestByLuck, luckLine, oftenText } from "./luckLine.mjs";
import { marketStory, usdText, STORY_MIN_TRADES, RISK_USD } from "./marketStory.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { OVERLAP_PAIRS } from "../../workers/nexus-lab-api/axisbt.mjs";

const O = { riskUsd: RISK_USD, minTrades: STORY_MIN_TRADES, usdText };
const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const trades = (wins, losses, win = 150, loss = 100) => [...Array(wins).fill(win), ...Array(losses).fill(-loss)];
const strat = (usds, rMultiple = 1.5) => ({ usds, rMultiple });

test("one fair coin, by hand: two $100 bets end up at −200, 0 or +200", () => {
  const g = [{ n: 2, win: 100, loss: 100 }];
  assert.ok(Math.abs(bestByLuck(g, 200).chance - 0.25) < 1e-12);
  assert.ok(Math.abs(bestByLuck(g, 0).chance - 0.75) < 1e-12);
  assert.ok(Math.abs(bestByLuck([...g, ...g], 200).chance - (1 - 0.75 ** 2)) < 1e-12, "two tries: 1 − (3/4)²");
  assert.ok(Math.abs(bestByLuck([...g, ...g, ...g], 200).typicalUsd - 200) <= 0.5, "three tries reach +200 more often than not");
});

test("the exact answer matches playing it out", () => {
  const rnd = rng(20261225), games = Array.from({ length: 30 }, (_, i) => ({ n: 1 + (i * 7) % 40, win: 120 + (i % 5) * 20, loss: 80 + (i % 4) * 15 }));
  const best = [];
  for (let r = 0; r < 6000; r++) best.push(Math.max(...games.map((g) => { const p = g.loss / (g.win + g.loss); let s = 0; for (let k = 0; k < g.n; k++) s += rnd() < p ? g.win : -g.loss; return s; })));
  best.sort((a, b) => a - b);
  const { typicalUsd } = bestByLuck(games, 0);
  assert.ok(Math.abs(typicalUsd - best[3000]) < 40, `${typicalUsd} against ${best[3000]}`);
  assert.ok(Math.abs(bestByLuck(games, 1500).chance - best.filter((b) => b >= 1500).length / 6000) < 0.025);
});

test("it moves with the record: more strategies or more trades raise the bar, and nothing is typed in", () => {
  const at = (n, k) => luckLine(Array.from({ length: n }, () => strat(trades(4 * k, 6 * k))), O).typicalUsd;
  assert.ok(at(10, 1) < at(30, 1) && at(30, 1) < at(100, 1), "more strategies");
  assert.ok(at(30, 1) < at(30, 4) && at(30, 4) < at(30, 40), "longer records");
  assert.ok(Math.abs(at(30, 40) / at(30, 10) - 2) < 0.15, "four times the trades, twice the luck");
  const src = readFileSync(new URL("./luckLine.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src.replace(/^\s*(\/\/|\*|\/\*).*$/gm, ""), /1,?100|Math\.random/);
});

test("each strategy plays its own payoff; too few trades, or no win or no loss, takes its exit's own", () => {
  assert.deepEqual(breakEvenGame([200, 100, -50, -70, -60], { ...O, rMultiple: 1.5 }), { n: 5, win: 150, loss: 60 });
  assert.deepEqual(breakEvenGame([200, -50], { ...O, rMultiple: 0.75 }), { n: 2, win: 75, loss: 100 }, "the snap exit pays 0.75R");
  assert.deepEqual(breakEvenGame(Array(6).fill(140), { ...O, rMultiple: 1.5 }), { n: 6, win: 150, loss: 100 });
});

test("a long record doesn't break the arithmetic", () => {
  const { typicalUsd, chance } = bestByLuck(Array.from({ length: 40 }, () => ({ n: 5000, win: 150, loss: 100 })), 20_000);
  const sd = Math.sqrt(5000 * 0.24) * 250;                       // middle of the best of 40 ≈ 2.1 standard deviations
  assert.ok(typicalUsd > 1.9 * sd && typicalUsd < 2.3 * sd, String(typicalUsd));
  assert.ok(chance > 0 && chance < 1);
});

test("the words: plain, short, never a flat never or always, and silent with nothing to compare", () => {
  const l = luckLine([strat(trades(6, 4)), strat(trades(4, 6)), strat([]), strat(trades(3, 7))], O);
  assert.match(l.line, /^Luck check: 3 break-even strategies would still have a best one near [+−]?\$[\d,]+\. Ours shows \+\$500\. Luck does that well \d+% of the time\.$/);
  assert.equal(l.typicalUsd % 50, 0);
  assert.ok(l.line.length < 150, "three lines at 360px");
  assert.doesNotMatch(l.line, /_|edge|proven|beat|!|—/);
  assert.equal(oftenText(0), "under 1% of the time");
  assert.equal(oftenText(1), "over 99% of the time");
  assert.equal(luckLine([strat(trades(6, 4))], O), null);
  assert.equal(luckLine([], O), null);
  assert.match(luckLine([strat(trades(6, 4)), strat(trades(4, 6))], { ...O, unread: 2 }).line, / 2 unread, left out\.$/);
});

test("in the served story: the same trades as the board, unread and yardstick rows left out", () => {
  const H = 3_600_000, NOW = Date.UTC(2026, 11, 25, 12), SYM = "PERP_ETH_USDC", ids = REGISTERED_READS.map((r) => r.axis);
  const row = (won, i) => ({ symbol: SYM, direction: "LONG", entry_price: 100, exit_price: won ? 103 : 98, sl_percent: 2, opened_at: NOW - (i + 6) * H, closed_at: NOW - (i + 1) * H });
  const rec = (w, l) => [...Array(w).fill(true), ...Array(l).fill(false)].map(row);
  const over = { [ids[0]]: { rows: rec(9, 6) }, [ids[1]]: { rows: rec(5, 8) }, [ids[2]]: { rows: rec(20, 0), unread: true } };
  const s = marketStory({ bots: ids.map((axis) => ({ axis, rows: [], open: null, ...over[axis] })), fundingBySymbol: { [SYM]: new Map(Array.from({ length: 200 }, (_, i) => [Math.round(NOW / H) - i, 0])) },
    feeBps: 2.5, pairs: OVERLAP_PAIRS, now: NOW, yardsticks: [{ axis: "coin_flip", rows: rec(30, 0) }] });
  const best = s.board.rows.filter((r) => r.sort?.all != null).sort((a, b) => b.sort.all - a.sort.all)[0];
  assert.equal(s.luck.strategies, 2);
  assert.ok(s.luck.line.includes(`Ours shows ${best.all.usd}.`), "the same number as the table's best row");
  assert.match(s.luck.line, / 1 unread, left out\.$/);
});

test("/proof draws the served line with the rows, and works nothing out", () => {
  const ui = readFileSync(new URL("../pages/proof/ReadTable.tsx", import.meta.url), "utf8");
  assert.match(ui, /\{base && story\?\.luck && <p /, "in the same draw as the table, so nothing moves");
  assert.match(ui, /\{story\.luck\.line\}/);
  assert.doesNotMatch(ui, /luckLine"/);
});
