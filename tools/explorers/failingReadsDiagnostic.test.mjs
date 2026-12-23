// The failing-reads diagnostic: a failing read that is positive in one slice is flagged, a thin slice is not,
// an unread slice reads "unread", and the vol bucket is exactly the regime helper's. No network: synthetic data.
// Run: node --test tools/explorers/failingReadsDiagnostic.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { regimeInputs, regimeAt } from "../../workers/nexus-lab-api/regime.mjs";
import { volAtFrom } from "../../workers/nexus-lab-api/closeWrapVol.mjs";
import { sliceEvents, labelFor, makeTrendAt, formatRead, candidateList, losing, MIN_SLICE_EVENTS } from "./failingReadsDiagnostic.mjs";

const H = 3600e3;
// Events are indexed by t = 0..n-1 so the injected label functions can key off t.
const mk = (n, r, from = 0) => Array.from({ length: n }, (_, i) => ({ t: from + i, r }));
const find = (res, trend, vol) => res.slices.find((s) => s.trend === trend && s.vol === vol);
const NORMAL = () => "NORMAL";

test("a slice needs 20 events; a read is losing at 100+ events and an average at or under zero", () => {
  assert.equal(MIN_SLICE_EVENTS, 20);
  const read = (events, meanR) => ({ numbers: { events, meanR } });
  assert.deepEqual([read(100, 0), read(400, -0.1), read(99, -1), read(400, 0.01), read(400, null), {}].map(losing), [true, true, false, false, false, false]);
});

test("a read failing overall but positive in one slice is flagged as a candidate", () => {
  const events = [...mk(30, 0.5, 0), ...mk(100, -0.3, 30)]; // t<30 UP, rest DOWN
  const trendAt = (t) => (t < 30 ? "UP" : "DOWN");
  const res = sliceEvents(events, { trendAt, volAt: NORMAL, failing: true });
  assert.ok(res.overall.meanR < 0, "overall is failing");
  const up = find(res, "UP", "NORMAL"), down = find(res, "DOWN", "NORMAL");
  assert.equal(up.status, "read");
  assert.equal(up.meanR, 0.5);
  assert.equal(up.winRate, 100);
  assert.equal(up.candidate, true);
  assert.equal(down.candidate, false);
  assert.match(candidateList([{ axis: "x_read", res }]).join("\n"), /x_read[\s\S]*UP x NORMAL/);
});

test("a positive slice on a read without the failing label is not a candidate", () => {
  const res = sliceEvents(mk(40, 0.5), { trendAt: () => "UP", volAt: NORMAL, failing: false });
  assert.equal(find(res, "UP", "NORMAL").candidate, false);
});

test("a thin slice is never flagged and reads unread, not 0", () => {
  const events = [...mk(MIN_SLICE_EVENTS - 1, 2, 0), ...mk(100, -0.3, 1000)];
  const trendAt = (t) => (t < 1000 ? "UP" : "DOWN");
  const res = sliceEvents(events, { trendAt, volAt: NORMAL, failing: true });
  const thin = find(res, "UP", "NORMAL");
  assert.equal(thin.n, MIN_SLICE_EVENTS - 1);
  assert.equal(thin.status, "unread");
  assert.equal(thin.candidate, false);
  assert.equal(thin.meanR, null);
  assert.equal(thin.winRate, null);
  assert.match(formatRead("x_read", res).join("\n"), /UP x NORMAL\s+19\s+unread\s+unread/);
});

test("a slice whose regime or vol is unread reads unread however many events it has", () => {
  const noVol = sliceEvents(mk(60, 0.5), { trendAt: () => "UP", volAt: () => null, failing: true });
  const s1 = find(noVol, "UP", "unread");
  assert.equal(s1.status, "unread");
  assert.equal(s1.candidate, false);
  assert.equal(s1.meanR, null);
  const noTrend = sliceEvents(mk(60, 0.5), { trendAt: () => null, volAt: NORMAL, failing: true });
  const s2 = find(noTrend, "unread", "NORMAL");
  assert.equal(s2.status, "unread");
  assert.equal(s2.candidate, false);
});

test("ungraded events (r null) are dropped, never counted as 0", () => {
  const events = [...mk(25, 0.4), { t: 99, r: null }];
  const res = sliceEvents(events, { trendAt: () => "UP", volAt: NORMAL, failing: true });
  assert.equal(res.ungraded, 1);
  assert.equal(res.overall.n, 25);
});

// ── vol bucket = the regime helper's, exactly ──────────────────────────────────────────────────
function btcTape(hours, t0) {
  let s = 7, px = 100;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const candles = [];
  for (let i = 0; i < hours; i++) {
    const amp = i < hours / 2 ? 0.004 : 0.02; // calm first half, wild second half
    const o = px;
    px = Math.max(1, px * (1 + (rnd() - 0.5) * amp));
    const h = Math.max(o, px) * (1 + rnd() * amp / 2), l = Math.min(o, px) * (1 - rnd() * amp / 2);
    candles.push({ t: t0 + i * H, o, h, l, c: px, v: 1000 });
  }
  return candles;
}

test("the vol bucket in a slice label is exactly regime.mjs's, and nothing past the tape is read", () => {
  const T0 = Date.UTC(2026, 8, 1), N = 2400;
  const candles = btcTape(N, T0);
  const inputs = regimeInputs(candles);
  const volAt = volAtFrom(candles), trendAt = makeTrendAt(candles);
  let read = 0;
  for (let k = 0; k < N + 10; k += 7) {
    const t = T0 + k * H + 30 * 60e3;
    const r = regimeAt(t, inputs, null);
    const lab = labelFor(t, trendAt, volAt);
    assert.equal(lab.vol, r.vol.state ?? "unread", `vol at +${k}h`);
    assert.equal(lab.trend, r.trend.state ?? "unread", `trend at +${k}h`);
    if (r.vol.state) { read++; assert.ok(["LOW", "NORMAL", "EXTREME"].includes(lab.vol)); }
  }
  assert.ok(read > 0, "some times have a read vol bucket");
  // before enough bars exist, and past the end of the recorded tape: unread, never a live or later regime
  assert.equal(labelFor(T0 + 10 * H, trendAt, volAt).vol, "unread");
  assert.equal(labelFor(T0 + (N + 5) * H, trendAt, volAt).vol, "unread");
  // an empty tape reads unread everywhere
  assert.equal(labelFor(T0 + 100 * H, makeTrendAt([]), volAtFrom([]) || (() => null)).vol, "unread");
});
