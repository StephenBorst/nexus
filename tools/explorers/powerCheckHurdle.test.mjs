// The --hurdle option of powerCheck.mjs: the pre-registration template's count-only cost hurdle
// (docs/research/prereg-template.md, "Expected after fees, each side").
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { costHurdle, hurdleLine, stopBpsAt, powerCheck, ROUND_TRIP_FEE_BPS } from "./powerCheck.mjs";
import { candlesByHour, atrPctH4At } from "../../workers/nexus-lab-api/axisbt.mjs";
import { hourBucket } from "../../app/lib/basisStack.mjs";
import { BADGE_BAR } from "../../app/lib/badgeBar.mjs";
import { R_CONTRACT } from "../../app/lib/rContract.mjs";

const H = 3600000;
const T0 = Date.parse("2026-11-01T00:00:00Z");
// A deterministic tape: price wanders, each bar's range ~1%.
function tape(n = 400) {
  const c = [];
  let px = 100;
  for (let i = 0; i < n; i++) {
    px *= 1 + Math.sin(i * 0.37) * 0.004;
    c.push({ t: T0 + i * H, o: px, h: px * 1.005 + (i % 7) * 0.01, l: px * 0.995 - (i % 5) * 0.01, c: px, v: 100 });
  }
  return c;
}

test("fees are the judged trades' own 2.5 bps each side", () => {
  assert.equal(BADGE_BAR.feeBps, 2.5);
  assert.equal(ROUND_TRIP_FEE_BPS, 5);
});

test("costHurdle: median stop, fees in R, break-even win rate (1 + fees in R) ÷ 2.5", () => {
  const h = costHurdle([200, 100, 50, NaN, 0, -3]);
  assert.equal(h.n, 3);
  assert.equal(h.medianStopBps, 100);
  assert.equal(h.feesR, 0.05);
  assert.ok(Math.abs(h.breakEvenWin - 1.05 / 2.5) < 1e-12);
  assert.equal(costHurdle([100, 300]).medianStopBps, 200);
  assert.equal(costHurdle([]), null);
  assert.equal(costHurdle(null), null);
  assert.equal(R_CONTRACT.rMultiple, 1.5);
});

test("stopBpsAt = 1.2× the H4 ATR-14 that ends AT the event hour (no later bar moves it)", () => {
  const c = tape();
  const t = T0 + 300 * H;
  const want = atrPctH4At(candlesByHour(c), hourBucket(t)) * 1.2 * 1e4;
  assert.ok(want > 0);
  assert.equal(stopBpsAt(candlesByHour(c), t), want);
  // bars after the event change nothing (count-only: no price after an event is read)
  const later = c.map((x) => (x.t > t ? { ...x, h: x.h * 3, l: x.l / 3 } : x));
  assert.equal(stopBpsAt(candlesByHour(later), t), want);
  assert.equal(stopBpsAt(candlesByHour(c), T0 + 5 * H), null); // too little history = unread, never 0
});

test("powerCheck({ hurdle: true }) splits stops by side; off by default", () => {
  const c = tape();
  const set = { coin: "BTC", candleHist: c, oiHist: c.map((x) => ({ t: x.t, price: x.c, oi: 1 })) };
  const gen = () => [{ t: T0 + 300 * H, side: "LONG" }, { t: T0 + 320 * H, side: "SHORT" }, { t: T0 + 5 * H, side: "LONG" }];
  const now = T0 + 400 * H;
  const off = powerCheck([set], { days: 30, now, reads: { r: gen } });
  assert.equal(off.r.BTC.stopBps, undefined);
  const on = powerCheck([set], { days: 30, now, reads: { r: gen }, hurdle: true });
  assert.equal(on.r.BTC.events, 3);
  assert.deepEqual(on.r.BTC.stopBps.LONG, [stopBpsAt(candlesByHour(c), T0 + 300 * H)]);
  assert.deepEqual(on.r.BTC.stopBps.SHORT, [stopBpsAt(candlesByHour(c), T0 + 320 * H)]);
});

test("hurdleLine prints the template's numbers, and says unread with no stop", () => {
  assert.equal(hurdleLine("LONG", [100]),
    "long: cost hurdle · median stop 100 bps over 1 event · fees 0.050 R · break-even win rate 42.0% on the 1.5R contract (time exits ignored)");
  assert.equal(hurdleLine("SHORT", []), "short: no event with a readable stop (cost hurdle unread)");
});

test("the tool never computes a return: no forward price, hit rate or R in powerCheck.mjs", () => {
  const src = readFileSync(new URL("./powerCheck.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(src, /gradeEventR|hitRate|forwardReturn|meanR/);
});
