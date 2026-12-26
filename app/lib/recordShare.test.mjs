import test from "node:test";
import assert from "node:assert/strict";
import { recordShareText, recordShareHref } from "./recordShare.mjs";

const NOW = Date.parse("2026-11-05T20:00:00Z");
const H = 3600e3;

test("people and engines on their own lines; a week with no people leaves their line out", () => {
  const t = recordShareText({ ok: true, open: 0, gradedWeek: 0, last: { at: NOW - 63 * 24 * H }, engines: { open: 2, gradedWeek: 10, last: null } }, NOW);
  assert.equal(t, "The record · Nov 5.\n\nOur engines: 2 open · 10 settled this week.\n\nEvery call settled from public price. Losses stay up.");
  const busy = recordShareText({ ok: true, open: 1, gradedWeek: 0, last: { at: NOW - 63 * 24 * H }, engines: { open: 2, gradedWeek: 10, last: null } }, NOW);
  assert.match(busy, /\n\nPeople: 1 open · last settled 63d ago\.\nOur engines: 2 open/);
});

test("a live read prints its paper COUNT only; no money number leaves", () => {
  const t = recordShareText({
    ok: true, open: 1, gradedWeek: 2, last: null, engines: { open: 0, gradedWeek: 0, last: null },
    headline: { cleared: true, axes: ["level_reclaim"] }, signals: [{ axis: "level_reclaim", trades: 42, netBps: 25.2, paper: { trades: 3 } }],
  }, NOW);
  assert.match(t, /Live now: Level reclaim\. On paper: 3 closed trades\./);
  assert.ok(!/25\.2|bps|\$|proven/i.test(t));
});

test("unread paper count: the read line without a count; no headline claim = no read line", () => {
  const base = { ok: true, open: 0, gradedWeek: 0, last: null, signals: [{ axis: "level_reclaim", trades: 42, paper: { trades: null } }] };
  assert.match(recordShareText({ ...base, headline: { cleared: true, axes: ["level_reclaim"] } }, NOW), /Live now: Level reclaim\.\n/);
  assert.ok(!/Live now/.test(recordShareText({ ...base, headline: null }, NOW)));
});

test("an unreadable pulse makes no post", () => {
  assert.equal(recordShareText(null), null);
  assert.equal(recordShareText({ ok: false }), null);
  assert.equal(recordShareText({ ok: true }), null);
});

test("the X link carries the text and the /proof url", () => {
  const href = recordShareHref("a b");
  assert.ok(href.startsWith("https://x.com/intent/tweet?text=a%20b&url="));
  assert.ok(href.includes(encodeURIComponent("https://trade.nexustradinglabs.com/proof")));
});

test("record card: people and engines as columns, a live read's paper count; unreadable = honest card", async () => {
  const { recordCard, recordCardVersion, recordShareLink } = await import("./recordShare.mjs");
  const p = { ok: true, open: 2, gradedWeek: 0, last: { at: NOW - 63 * 24 * H }, engines: { open: 1, gradedWeek: 10, last: null },
    headline: { cleared: true, axes: ["level_reclaim"] }, signals: [{ axis: "level_reclaim", trades: 48, paper: { trades: 1 } }] };
  const c = recordCard(p, NOW);
  assert.equal(c.stamp, "Nov 5, 2026");
  assert.deepEqual(c.cols, [
    { label: "PEOPLE", value: "2 open", sub: "last settled 63d ago" },
    { label: "OUR ENGINES", value: "1 open", sub: "10 settled this week" },
  ]);
  assert.deepEqual(c.signal, { title: "Live now: Level reclaim", sub: "On paper: 1 closed trade." });
  assert.deepEqual(recordCard({ ...p, open: 0 }, NOW).cols, [{ label: "OUR ENGINES", value: "1 open", sub: "10 settled this week" }], "no people this week = our engines alone, under their own name");
  assert.deepEqual(recordCard({ ok: false }, NOW), { ok: false, stamp: "Nov 5, 2026", cols: [], signal: null });
  assert.equal(recordCard({ ...p, headline: null }, NOW).signal, null, "an unread board claims nothing");
  // the version moves with the numbers and the day, not with the clock inside a day
  const v = recordCardVersion(p, NOW);
  assert.equal(recordCardVersion(p, NOW + 60000), v);
  assert.notEqual(recordCardVersion({ ...p, open: 1 }, NOW), v);
  assert.notEqual(recordCardVersion(p, NOW + 24 * H), v);
  assert.ok(recordShareLink(p, NOW).startsWith("https://og.nexustradinglabs.com/share/record?v=2026-11-05-"));
});

// The post and the card name only a read the headline names, by its public name, never the list's first entry.
test("the post and the card name the read the headline names, never another one on the list", async () => {
  const { recordCard } = await import("./recordShare.mjs");
  const p = { ok: true, open: 0, gradedWeek: 0, last: null, engines: { open: 0, gradedWeek: 0, last: null },
    headline: { cleared: true, axes: ["btc_lead_lag"] },
    signals: [
      { axis: "oi_div_reversal_4h", name: "OI divergence, 4h", trades: 90, paper: { trades: 30 } },
      { axis: "btc_lead_lag", name: "BTC impulse, lagging alt follows", trades: 77, paper: { trades: 30 } },
    ] };
  const t = recordShareText(p, NOW);
  assert.match(t, /Live now: BTC impulse, lagging alt follows\./);
  assert.doesNotMatch(t, /OI divergence/);
  assert.equal(recordCard(p, NOW).signal.title, "Live now: BTC impulse, lagging alt follows");
  assert.doesNotMatch(recordShareText({ ...p, headline: { cleared: true } }, NOW), /Live now/, "a headline that names no read names none");
});
