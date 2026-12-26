import test from "node:test";
import assert from "node:assert/strict";
import { judgePrice, nearPrice, DOUBT_MS } from "./priceCheck.mjs";

const MIN = 60_000, now = 1e12;
const j = (p) => judgePrice({ last: 100, lastAt: now - MIN, now, ...p });

test("two answers that agree near the last price are used at once", () => {
  assert.deepEqual(j({ mark: 99, own: 99.2 }), { price: 99, look: false, doubt: null });
});
test("a jump both agree on is read twice, then used in the same tick", () => {
  assert.equal(j({ mark: 60, own: 60.1 }).look, true);
  assert.equal(j({ mark: 60, own: 60.1, again: true }).price, 60);
});
test("an old last price can't call anything calm", () => {
  assert.equal(j({ mark: 100, own: 100, lastAt: now - 10 * MIN }).look, true);
  assert.equal(j({ mark: 100, own: 100, lastAt: undefined }).look, true);
});
test("two that disagree decide nothing, until the third minute in a row: then our own position's price does", () => {
  let doubt = null;
  for (const [i, want] of [[0, null], [1, null], [2, 99], [3, 99]]) {
    const t = now + i * MIN, first = judgePrice({ mark: 50, own: 99, last: 100, lastAt: now, now: t, doubt });
    assert.equal(first.look, true);
    const r = judgePrice({ mark: 50, own: 99, last: 100, lastAt: now, now: t, doubt, again: true });
    assert.equal(r.price, want, `minute ${i}`); doubt = r.doubt;
  }
  assert.ok(DOUBT_MS < 2 * MIN, "a late cron tick doesn't add a minute");
  assert.equal(j({ mark: 99, own: 99, doubt }).doubt, null, "agreeing again clears it");
});
test("one answer alone: fine when calm; a jump has to be there again a minute later", () => {
  assert.equal(j({ mark: 98, own: null }).price, 98);
  assert.equal(j({ mark: null, own: 98 }).price, 98);
  const a = j({ mark: 50, own: NaN, again: true }); assert.equal(a.price, null); assert.deepEqual(a.doubt, { at: now, p: 50 });
  assert.equal(judgePrice({ mark: 51, own: null, last: 100, lastAt: now - MIN, now: now + MIN, doubt: a.doubt, again: true }).price, 51);
  assert.equal(judgePrice({ mark: 200, own: null, last: 100, lastAt: now - MIN, now: now + MIN, doubt: a.doubt, again: true }).price, null, "a different wild number starts over");
});
test("nothing usable = no price, never zero", () => {
  for (const v of [null, undefined, NaN, 0, -5, ""]) assert.equal(j({ mark: v, own: v }).price, null);
  assert.equal(nearPrice(0, 100), false); assert.equal(nearPrice(104, 100), true); assert.equal(nearPrice(50, 100), false);
});
test("2,000 seeded ticks: a price is only ever used when a second answer, the last price or a second minute backs it", () => {
  let s = 7; const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  for (let i = 0; i < 2000; i++) {
    const wild = () => 100 * (0.4 + r() * 1.4), mark = r() < 0.15 ? null : wild(), own = r() < 0.15 ? null : wild(), again = r() < 0.5;
    const out = j({ mark, own, again });
    if (out.price !== null) assert.ok(nearPrice(out.price, 100) || (mark && own && Math.abs(mark / own - 1) <= 0.015), JSON.stringify({ mark, own, out }));
  }
});
