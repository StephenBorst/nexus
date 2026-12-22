// The open board (openBoard.mjs + openBoardView.mjs + the story that builds it). Run: node --test app/lib/openBoard.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { marketStory, tradeUsd } from "./marketStory.mjs";
import { fundingByHour } from "./funding.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";
import { OVERLAP_PAIRS } from "./overlapPairs.mjs";
import * as V from "./openBoardView.mjs";

const NOW = Date.UTC(2026, 11, 22, 12), H = 3_600_000, SYM = "PERP_ETH_USDC";
const funding = { [SYM]: fundingByHour(Array.from({ length: 24 * 130 }, (_, i) => ({ t: NOW - i * H, price: 100, funding: 0.0001 })).reverse()) };
const row = (side, win, daysAgo, over = {}) => ({ symbol: SYM, direction: side, entry_price: 100, exit_price: (side === "LONG") === win ? 103 : 98, sl_percent: 2, opened_at: new Date(NOW - daysAgo * 24 * H - 4 * H).toISOString(), closed_at: new Date(NOW - daysAgo * 24 * H).toISOString(), ...over });
const mk = (bots, yardsticks = []) => marketStory({ bots: REGISTERED_READS.map((r) => ({ axis: r.axis, name: `Name ${r.axis}`, direction: r.side, rows: [], open: null, ...bots[r.axis] })), fundingBySymbol: funding, feeBps: 2.5, pairs: OVERLAP_PAIRS, btc4h: "UP", now: NOW, yardsticks });
const by = (s, axis) => s.board.rows.find((r) => r.axis === axis);
const money = (t) => Number(t.replace(/[+$,]/g, "").replace("−", "-"));

test("every engine has one row, and the rows add up to the family radar and the story", () => {
  const bots = Object.fromEntries(REGISTERED_READS.map((r, i) => [r.axis, { rows: [row("LONG", i % 3 !== 0, 1), row("SHORT", i % 2 === 0, 12), row("LONG", i % 4 === 0, 70)] }]));
  const s = mk(bots);
  assert.deepEqual(s.board.rows.map((r) => r.axis).sort(), REGISTERED_READS.map((r) => r.axis).sort());
  for (const k of ["d7", "d30"]) {
    const sum = (rows) => rows.reduce((a, r) => a + r.sort[k], 0);
    for (const f of s.families) assert.equal(Math.round(sum(s.board.rows.filter((r) => r.family === f.key))), money(f[k].usd), `${f.key} ${k}`);
    const w = s.windows.find((x) => x.key === k);
    assert.ok(Math.abs(sum(s.board.rows) - w.sides.reduce((a, x) => a + (money(x.usd) || 0), 0)) <= 1, `${k}: ${sum(s.board.rows)} vs ${w.sides.map((x) => x.usd)}`);
  }
  const r = by(s, "session_fade");
  assert.equal(r.closed, 3, "all time counts the 70-day-old trade the windows don't");
  assert.equal(r.sort.all, bots.session_fade.rows.reduce((a, t) => a + tradeUsd(t, { feeBps: 2.5, fmap: funding[SYM] }), 0));
});

test("the win rate never stands alone, and never appears on a handful of trades", () => {
  const few = by(mk({ level_reclaim: { rows: [1, 2, 3, 4].map((d) => row("LONG", true, d)) } }), "level_reclaim");
  assert.equal(few.rate, "too few to say");
  assert.equal(few.sort.win, null);
  const five = by(mk({ level_reclaim: { rows: [1, 2, 3, 4, 5].map((d) => row(d % 2 ? "LONG" : "SHORT", d < 4, d)) } }), "level_reclaim");
  assert.match(five.rate, /^60% won · needed \d+%$/);
  assert.equal(five.sides.length, 2);
  assert.match(five.sides[0], /^Longs: .\$\d+ over 3 trades, too few to say$/);
  assert.equal(by(mk({}), "level_reclaim").rate, "none closed yet");
});

test("unread is unread: no zero, no rank; a trade whose cost can't be read is left out and counted", () => {
  const s = mk({ session_fade: { unread: true }, level_reclaim: { rows: [row("LONG", true, 1), row("LONG", true, 2, { symbol: "PERP_XYZ_USDC" })] } });
  const u = by(s, "session_fade"), l = by(s, "level_reclaim");
  assert.deepEqual([u.unread, u.d7, u.all, u.closed, u.sort], [true, null, null, null, null]);
  assert.equal(l.closed, 1);
  assert.match(l.leftOut, /^1 trade left out: a cost couldn’t be read$/);
  assert.equal(V.sortBoard(s.board.rows).at(-1).axis, "session_fade");
});

test("the coin flip and family agreement: rows of their own, in no total, family, agreement or bot count", () => {
  const yard = [{ axis: "coin_flip", rows: [row("LONG", true, 1)], open: { coin: SYM, side: "SHORT" }, since: NOW - 48 * H }, { axis: "family_agreement", unread: true }];
  const bots = { bb_rsi_momentum: { open: { coin: SYM, side: "SHORT" } } };
  const without = mk(bots), withY = mk(bots, yard);
  const { board: a, ...rest } = withY, { board: b, ...bare } = without;
  assert.deepEqual(rest, bare, "nothing else on the page moves");
  assert.deepEqual(a.rows, b.rows);
  const [flip, agree] = a.yardsticks;
  assert.deepEqual([flip.name, flip.closed, flip.open, flip.family, flip.since], ["Coin flip", 1, "ETH short", null, "Running since Dec 20"]);
  assert.match(flip.what, /noisy/);
  assert.equal(agree.unread, true);
});

test("sorting and filters: biggest first, nothing-to-rank last either way, ties by name; a filter never re-orders", () => {
  const s = mk({ level_reclaim: { rows: [row("LONG", true, 1)] }, session_fade: { rows: [row("LONG", false, 1)] }, spot_absorb: { rows: [row("LONG", true, 20)] } });
  const top = (k, d) => V.sortBoard(s.board.rows, k, d).map((r) => r.axis);
  assert.deepEqual(top("d7").slice(0, 2), ["level_reclaim", "session_fade"]);
  assert.deepEqual(top("d7", "asc").slice(0, 2), ["session_fade", "level_reclaim"]);
  const sorted = V.sortBoard(s.board.rows, "d30");
  for (const d of V.DIRECTIONS.filter((x) => x.id !== "all")) assert.deepEqual(V.filterBoard(sorted, { direction: d.id }), sorted.filter((r) => r.direction === d.id));
  assert.equal(V.filterBoard(sorted, { family: "bounce" }).length, s.families.find((f) => f.key === "bounce") ? sorted.filter((r) => r.family === "bounce").length : 0);
  assert.deepEqual(V.filterBoard(sorted), sorted);
});

test("first 30 trades: every recorded one, newest first, as an average in percent; nothing unrecorded", () => {
  const rows = V.first30Rows({ a: { recorded: true, verdict: "FAIL", meanNetBps: -3.8, judgedAt: "2026-12-22T01:00:00Z" }, b: { recorded: true, verdict: "PASS", meanNetBps: 41, judgedAt: "2026-12-10T01:00:00Z" }, c: { recorded: false, meanNetBps: 9 }, d: { recorded: true, verdict: "RESET" } });
  assert.deepEqual(rows, [{ axis: "a", avg: "−0.04%", tone: "neg", day: "Dec 22", recorded: "fail" }, { axis: "b", avg: "+0.41%", tone: "pos", day: "Dec 10", recorded: "pass" }]);
});

test("the board's words: no stage, no verdict, no slogan, no per-$100 label; the page works out no money", () => {
  const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*(\/\/|\{\/\*).*$/gm, "");
  const words = JSON.stringify([mk({ level_reclaim: { rows: [1, 2, 3, 4, 5].map((d) => row("LONG", true, d)) } }).board, V.BOARD_TITLE, V.BOARD_NOTE, V.BOARD_COLUMNS, V.YARDSTICK_NOTE, V.FIRST30_NOTE]);
  for (const t of [words, src("../components/OpenBoard.tsx"), src("../pages/proof/First30.tsx"), src("../pages/lab/FamilyStrip.tsx"), src("../components/Agreements.tsx")]) {
    assert.doesNotMatch(t, /\b(LEAD|REGISTERED|TESTING|TRADEABLE|CLEARED)\b|[Ss]till testing|\bproven\b|\bedge\b(?!")|prove it|per \$100|regimes?\b/, t.match(/.{30}(LEAD|REGISTERED|TESTING|TRADEABLE|CLEARED|proven|edge|regime).{20}/)?.[0]);
  }
  for (const f of ["OpenBoard", "OpenBoardDetail", "Agreements"]) assert.doesNotMatch(src(`../components/${f}.tsx`), /toFixed|Math\.|toLocale|openBoard\.mjs/);
  assert.match(src("../components/OpenBoardDetail.tsx"), /<summary[^>]*>What real money would take<\/summary>[\s\S]*<ReadBlock /, "the money gate is still one tap away");
  assert.match(src("../components/Agreements.tsx"), /to=\{`\/perp\/PERP_\$\{a\.coin\}_USDC`\}/);
});
