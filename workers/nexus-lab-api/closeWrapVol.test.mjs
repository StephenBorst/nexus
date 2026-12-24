// The vol word at a close (closeWrapVol.mjs) and the wraps' placement in the served payloads. Run: node --test workers/nexus-lab-api/closeWrapVol.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { volAtFrom, readVolAt, VOL_TAPE_KEY } from "./closeWrapVol.mjs";
import { regimeInputs, regimeAt } from "./regime.mjs";
import { composeWire } from "./routes-wire.mjs";
import { composeTable } from "./routes-table.mjs";
import { VOL_WORDS, VOL_UNREAD_SOURCE } from "../../app/lib/paperCloseWrap.mjs";

const H = 3600_000;
const T0 = Date.UTC(2026, 9, 1); // a UTC midnight: hour bars line up on 4h boundaries
const N = 800;
const TAPE_END = T0 + N * H;
// 800 hourly bars: quiet, then the last 40 hours wide, so the end of the tape is the top of its own 30-day range.
function tape(n = N) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const base = 100 + 5 * Math.sin(i / 37);
    const amp = i >= n - 40 ? 6 : 0.4 + 0.2 * Math.sin(i / 5);
    out.push({ t: T0 + i * H, o: base, h: base + amp, l: base - amp, c: base + 0.1 * Math.sin(i), v: 1000 });
  }
  return out;
}
const store = (m) => ({ get: async (k) => (k in m ? m[k] : null) });

test("volAt is the regime's own regimeAt vol state at the close's time; nothing is recomputed", () => {
  const c = tape();
  const volAt = volAtFrom(c);
  const inputs = regimeInputs(c);
  for (const t of [T0 + 300 * H + 5, T0 + 600 * H + 5, TAPE_END + 1]) {
    const want = regimeAt(t, inputs, null).vol.state;
    assert.equal(volAt(t), want ?? null, String(t));
    if (want != null) assert.ok(VOL_WORDS.includes(want));
  }
  assert.equal(volAt(TAPE_END + 1), "EXTREME", "the wide last 40 hours rank at the top of the window");
});

test("a close the tape doesn't cover has no vol: before the tape, before 120 bars, after its end", () => {
  const volAt = volAtFrom(tape());
  assert.equal(volAt(T0 - 10 * H), null);
  assert.equal(volAt(T0 + 60 * H), null, "fewer than 120 four-hour bars of history");
  assert.equal(volAt(TAPE_END + 10 * H), null, "after the newest recorded bar: never backfilled from the live regime");
});

test("an unread tape is null, never a guess", async () => {
  assert.equal(volAtFrom(null), null);
  assert.equal(volAtFrom([]), null);
  assert.equal(volAtFrom("x"), null);
  assert.equal(await readVolAt({ LAB_STORE: store({}) }), null);
  assert.equal(await readVolAt({ LAB_STORE: store({ [VOL_TAPE_KEY]: "{not json" }) }), null);
  assert.equal(await readVolAt({ LAB_STORE: { get: async () => { throw new Error("kv"); } } }), null);
  assert.equal(await readVolAt({}), null);
});

test("readVolAt reads the store regime.mjs reads (NEXUS_AGENT first, else LAB_STORE)", async () => {
  const raw = JSON.stringify(tape());
  const a = await readVolAt({ NEXUS_AGENT: store({ [VOL_TAPE_KEY]: raw }), LAB_STORE: store({}) });
  assert.equal(typeof a, "function");
  assert.equal(a(TAPE_END + 1), "EXTREME");
  const b = await readVolAt({ LAB_STORE: store({ [VOL_TAPE_KEY]: raw }) });
  assert.equal(b(TAPE_END + 1), "EXTREME");
});

// ---- served payloads ----
const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
const dispatch = (b) => async (p) => (p in b ? ok(b[p]) : new Response("x", { status: 404 }));
const kv = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => { m.set(k, v); } }; };
const NOW = TAPE_END + 2 * H;
const CLOSED = { openedAt: new Date(T0 + 786 * H).toISOString(), closedAt: new Date(T0 + 790 * H).toISOString(), reason: "SL", r: -1 };
const WRAP = "Stop −1.00R in 4h · vol EXTREME";

test("GET /intel/wire: coinHistory trades carry their hold and an unusual vol; no tape = vol unread, named", async () => {
  const sc = { axes: [{ name: "spot_absorb", label: "Spot absorbs a perp-led move" }], pipeline: { reads: [{ axis: "spot_absorb", stage: "REGISTERED", numbers: {} }] } };
  const boards = { "/intel/axis-backtest": sc, "/signals/paper-verdicts": { ok: true, verdicts: {} },
    "/signals/paper-run/spot_absorb": { ok: true, count: 1, target: 30, open: null, trades: [{ coin: "SOL", side: "SHORT", ...CLOSED }] } };
  const deps = { dispatch: dispatch(boards), news: async () => ({ items: [], sources: [] }), releases: async () => [], now: NOW };
  const w = await composeWire({ LAB_STORE: kv(), NEXUS_AGENT: store({ [VOL_TAPE_KEY]: JSON.stringify(tape()) }) }, deps);
  assert.deepEqual([w.coinHistory.SOL.trades[0].hold, w.coinHistory.SOL.trades[0].vol], ["4h", "EXTREME"]);
  assert.match(w.coinHistory.SOL.strategies[0].trades[0].line, /^short · stop · 4h · \w+ \d+ · vol\u00a0EXTREME$/);
  assert.equal(typeof w.coinHistoryShort, "number");
  assert.ok(w.coinHistoryShort > 0, "the strategies this fixture never served are counted as unread");
  assert.ok(!w.unread.includes(VOL_UNREAD_SOURCE));
  const blind = await composeWire({ LAB_STORE: kv() }, deps);
  assert.equal(blind.coinHistory.SOL.trades[0].vol, "unread");
  assert.ok(blind.unread.includes(VOL_UNREAD_SOURCE));
});

test("GET /intel/table: close fills in inspect carry their wrap; the hero rows don't", async () => {
  const axis = "oi_div_reversal_4h";
  const sc = { axes: [{ name: axis, label: "OI divergence reversal (4h)" }], pipeline: { reads: [{ axis, stage: "REGISTERED", numbers: {} }] } };
  const boards = { "/intel/axis-backtest": sc, "/signals/paper-verdicts": { ok: true, verdicts: {} },
    [`/signals/paper-run/${axis}`]: { ok: true, count: 1, target: 30, open: null, trades: [{ coin: "BTC", side: "SHORT", ...CLOSED }] } };
  const futures = async () => [{ symbol: "PERP_BTC_USDC", mark_price: 60_000, open_interest: 250, "24h_amount": 14_000_000, "24h_open": 64_000, last_funding_rate: 0.0001 }];
  const deps = { futures, dispatch: dispatch(boards), news: async () => ({ items: [] }), now: NOW };
  const t = await composeTable({ LAB_STORE: kv(), NEXUS_AGENT: store({ [VOL_TAPE_KEY]: JSON.stringify(tape()) }) }, deps);
  assert.equal(t.inspect.BTC.fills.find((f) => f.kind === "close").wrap, WRAP);
  assert.ok(t.hero.rows.every((r) => !("wrap" in r)));
  assert.ok(!t.unread.includes(VOL_UNREAD_SOURCE));
  const blind = await composeTable({ LAB_STORE: kv() }, deps);
  assert.equal(blind.inspect.BTC.fills.find((f) => f.kind === "close").wrap, "Stop −1.00R in 4h · vol unread");
  assert.ok(blind.unread.includes(VOL_UNREAD_SOURCE));
});
