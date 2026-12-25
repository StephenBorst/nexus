// Slippage beside the paper record (bookCost.mjs). Run: node --test app/lib/bookCost.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { bookColumn, bookKey, compactBook, costUsd, crossBps, KEEP_USD, legSizes, minuteOf } from "./bookCost.mjs";
import { marketStory, tradeUsd, usdText } from "./marketStory.mjs";
import { fundingByHour } from "./funding.mjs";
import { REGISTERED_READS } from "./readPipeline.mjs";

const NOW = Date.UTC(2026, 11, 28, 12), H = 3_600_000, SYM = "PERP_ETH_USDC";
const row = (side, hoursAgo, over = {}) => ({ symbol: SYM, direction: side, entry_price: 100, exit_price: 103, sl_percent: 2, reason: "TP", opened_at: new Date(NOW - (hoursAgo + 4) * H).toISOString(), closed_at: new Date(NOW - hoursAgo * H).toISOString(), ...over });

test("a book is kept best price first, KEEP_USD a side; anything that isn't a two-sided book is no book", () => {
  const b = compactBook({ bids: [[99, 100], [99.5, 100], [98, 1e6]], asks: [[101, 100], [100.5, 300]] });
  assert.deepEqual(b, { b: [[99.5, 100], [99, 100], [98, 1e6]], a: [[100.5, 300]] }, "it stops at the level that reaches KEEP_USD");
  assert.ok(100.5 * 300 >= KEEP_USD);
  for (const d of [null, {}, { bids: [] }, { bids: [], asks: [[1, 1]] }, { bids: [[1, 1]], asks: [] }, { bids: [[2, 1]], asks: [[1, 1]] }, { bids: [[1, 0]], asks: [["x", 1]] }]) assert.equal(compactBook(d), null);
});

test("walking the book: half the gap for a small order, more for a bigger one, a minimum when the book runs out", () => {
  const book = { b: [[99, 10], [98, 100]], a: [[101, 10], [103, 10]] };
  assert.deepEqual(crossBps(book, true, 500), { bps: 100, thin: false });
  assert.deepEqual(crossBps(book, false, 500), { bps: 100, thin: false });
  assert.deepEqual(crossBps(book, true, 2000), { bps: 200, thin: false }, "10 at 101 and 10 at 103, against a middle of 100");
  assert.deepEqual(crossBps(book, true, 4000), { bps: 250, thin: true }, "the other 20 at the last price seen");
  for (const [b, usd] of [[null, 1], [{ b: [], a: [] }, 1], [book, 0], [book, NaN]]) assert.equal(crossBps(b, true, usd), null);
});

test("both legs at $100 of risk, buying in one way and out the other", () => {
  assert.deepEqual(legSizes(row("LONG", 1)), { entryUsd: 5000, exitUsd: 5150, buyIn: true });
  assert.equal(legSizes(row("SHORT", 1)).buyIn, false);
  assert.ok(Math.abs(costUsd(row("LONG", 1), 4, 10) - (5000 * 4 + 5150 * 10) / 1e4) < 1e-9);
  for (const [i, o] of [[4, undefined], [null, 4], [4, null], [NaN, 4], [-1, 4]]) assert.equal(costUsd(row("LONG", 1), i, o), null, "an unread leg is never free");
  assert.equal(legSizes({ ...row("LONG", 1), sl_percent: null }), null);
  assert.equal(minuteOf("2026-12-25T16:02:59Z"), minuteOf(Date.UTC(2026, 11, 25, 16, 2)));
});

const funding = { [SYM]: fundingByHour(Array.from({ length: 24 * 30 }, (_, i) => ({ t: NOW - i * H, price: 100, funding: 0 })).reverse(), SYM) };
const since = NOW - 48 * H, AX = "session_fade";
const mk = (rows, books) => marketStory({ bots: REGISTERED_READS.map((r) => ({ axis: r.axis, name: r.axis, rows: r.axis === AX ? rows : [], open: null })), fundingBySymbol: funding, feeBps: 2.5, pairs: [], now: NOW, books });
const strip = (o) => JSON.stringify(o, (k, v) => (k === "book" ? undefined : v));

test("the record is the same with and without it; the column holds only trades opened since the books began", () => {
  const rows = [row("LONG", 100), row("LONG", 10), row("SHORT", 5), row("LONG", 3), row("LONG", 0.2)];
  const k = (r) => bookKey(AX, r), byKey = new Map([[k(rows[1]), { in: 4, out: 10 }], [k(rows[2]), { in: 2, out: 2, thin: true }], [k(rows[3]), { none: "in" }]]);
  const plain = mk(rows), s = mk(rows, { since, byKey }), r = s.board.rows.find((x) => x.axis === AX);
  assert.equal(strip(s), strip(plain), "no published number moves");
  const usd = (x) => tradeUsd(x, { feeBps: 2.5, fmap: funding[SYM] }), booked = usd(rows[1]) + usd(rows[2]);
  const after = booked - costUsd(rows[1], 4, 10) - costUsd(rows[2], 2, 2);
  assert.ok(Math.abs(r.sort.book - after) < 1e-9);
  assert.deepEqual([r.book.value, r.book.under, r.book.n], [usdText(after), `was ${usdText(booked)}`, 2]);
  assert.equal(r.book.line, `After slippage: ${usdText(after)}, was ${usdText(booked)}, on 2 trades opened since Dec 26. 1 left out: no order book was read for it. 1 just closed, worked out within the hour. 1 met a book too thin for the size, so the real cost was higher.`);
  assert.match(s.book.line, /^Every strategy together, after slippage: /);
  assert.equal(s.book.raw, r.sort.book, "the total is its rows");
});

test("unread, starting and empty are three different things, and none of them is $0", () => {
  const cell = (books) => bookColumn([], books, { usdText, toneOf: () => "flat" });
  assert.equal(cell(undefined), null);
  assert.deepEqual([cell(null), cell({ since: null }), cell({ since })].map((c) => [c.value, c.under, c.n, c.raw]), [["—", "unread", 0, null], ["—", "starting", 0, null], ["—", "from Dec 26", 0, null]]);
});
