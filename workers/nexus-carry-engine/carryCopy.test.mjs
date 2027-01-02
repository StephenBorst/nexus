// stepPaper shares the unchanged history with the state it was given instead of deep-copying it (2027-01-02, ownCopy).
// Two proofs that no number moved: a replay whose every state is pinned to what the deep copy gave, and the same replay on
// inputs that are frozen solid, so a write on anything shared throws.
// node --test workers/nexus-carry-engine/carryCopy.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { SECTORS } from "./carryBasket.mjs";
import { freshState, stepPaper, summarize } from "./carryPaper.mjs";
import { BOOKS, bookConfig } from "./carryBooks.mjs";

const H = 3600_000, T0 = Date.parse("2026-12-25T19:00:31Z"), COINS = Object.values(SECTORS).flat();
const dice = (seed) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const freeze = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(freeze); } return o; };

/** 50 days by the hour for one book: coins delisted, coins that vanish and come back, a sector that drops out (resizes). Calls `see` on every step. */
function replay(step, book, see) {
  const rnd = dice(17), mark = {}, rate = {}, hidden = new Map();
  for (const c of COINS) { mark[c] = 1 + rnd() * 100; rate[c] = (rnd() - 0.5) / 500; }
  let s = freshState(bookConfig(book, { capital: 1000, perSide: 1, makerFeeBps: 1.5, minFundingSpread: 0 }));
  for (let h = 0; h < 50 * 24; h++) {
    for (const c of COINS) { mark[c] *= 1 + (rnd() - 0.5) / 50; rate[c] += (rnd() - 0.5) / 4000; }
    const now = T0 + h * H + Math.round((rnd() - 0.2) * 40_000), pick = rnd(), legs = s.book.legs;
    // every 4 days one held coin goes: for good on some, for 5 hours on the others
    if (h % 96 === 50 && legs.length) hidden.set(legs[Math.floor(pick * legs.length)].symbol, h % 192 === 50 ? Infinity : h + 5);
    for (const [c, until] of hidden) if (h >= until) hidden.delete(c);
    const sectorOut = h > 600 && h < 700 ? new Set(SECTORS[Object.keys(SECTORS)[0]]) : new Set();
    const on = (o, out) => Object.fromEntries(Object.entries(o).filter(([c]) => !hidden.has(c) && !out.has(c)));
    const snap = { funding: on(rate, sectorOut), mark: on(mark, new Set()), delisted: [...hidden].filter(([, u]) => u === Infinity).map(([c]) => c) };
    const r = step(s, snap, now);
    see?.(r, s, h);
    s = r.state;
  }
  return s;
}

// sha256 over the JSON of every { state, tick }, worked out with the deep copy (main at 58242f1). A rule or a number in the
// stepper changed on purpose = a new record (EPOCH, carryBooks.mjs) and new pins. Never new pins alone.
const PINNED = {
  current: "ccfa1b0dc4bb3d138dad9e0d7f6e8632d14c94d81a751a2ab0f7746ab9b55bf4",
  "low-turnover": "509cf546a070e8349ec9c9bc7ea188b1452eb3dba18a34532b7bfdc452464a57",
};

test("1,200 hourly steps of each book: every state and tick is, byte for byte, what the deep copy gave", () => {
  for (const book of BOOKS) {
    const sum = createHash("sha256"), actions = new Set();
    const s = replay(stepPaper, book, (r) => { sum.update(JSON.stringify(r)); for (const f of r.tick.fills) actions.add(f.action); });
    assert.equal(sum.digest("hex"), PINNED[book.id], book.id);
    // the replay reaches every branch that writes, or the pin would prove little
    assert.deepEqual([...actions].sort(), ["CLOSE", "OPEN", "RESIZE"]);
    assert.ok(s.delisted.length > 3 && s.closedDays.length > 45 && s.closedDays.some((d) => d.delisted), `${s.delisted.length} delisted, ${s.closedDays.length} days`);
    assert.equal(s.equityCurve.length, 400, "the curve is trimmed");
  }
});

test("the state given is never written on: frozen solid at every step, the replay is the same", () => {
  for (const book of BOOKS) {
    const plain = replay(stepPaper, book);
    const frozen = replay((s, snap, now) => stepPaper(freeze(s), freeze(snap), now), book);
    assert.deepEqual(frozen, plain);
    assert.deepEqual(summarize(frozen), summarize(plain));
  }
});

test("history is shared, what a step changes is not, and a step never deep-copies again", () => {
  let last;
  replay((s, snap, now) => (last = { s, out: stepPaper(s, snap, now) }).out, BOOKS[0]);
  const { s, out: { state } } = last;
  assert.equal(state.closedDays[0], s.closedDays[0]); assert.equal(state.equityCurve[0], s.equityCurve[1]);
  assert.notEqual(state.book.legs[0], s.book.legs[0]); assert.notEqual(state.equityCurve, s.equityCurve);
  assert.doesNotMatch(readFileSync(new URL("./carryPaper.mjs", import.meta.url), "utf8"), /structuredClone|JSON\.parse/);
});
