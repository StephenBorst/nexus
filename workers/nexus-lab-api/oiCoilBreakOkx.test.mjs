// oi_coil_break_okx (batch 13), REGISTERED, counted from 2026-12-23 (docs/research/batch13-oi-coil-break-okx-prereg.md + its
// house-run judgment page, signed by borst 2026-12-22): oi_coil_break_v2's rule on OKX's open interest. Synthetic tapes only.
// Run: node --test workers/nexus-lab-api/oiCoilBreakOkx.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { DRAFT_READS_13 } from "./explorerDrafts13.mjs";
import { oiCoilBreakV2Events, OI_COIL_V2, OI_COIL_OKX, OKX_OI_LATE_MS, OKX_OI_READS, okxOiByHour, oiCoilBreakOkxEvents } from "./explorerReads.mjs";
import { OKX_OI_RUN_MINUTE, OKX_OI_LATE_MS as RECORDER_LATE_MS, okxOiKey, okxOiRows, runOkxOi } from "./okxOi.mjs";
import { AXES, OVERLAP_PAIRS, withoutHoldoutFlow, priceByHour } from "./axisbt.mjs";
import { registeredReadLive, READ_SERIES, seriesFor, OKX_OI_QUIET_MS, BRAIN_READS } from "./registeredReadLive.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { ARCHIVE_KEYS } from "./histArchive.mjs";
import { familyOf } from "../../app/lib/engineFamilies.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { HOUSE_PAPER_IDS } from "../../app/lib/housePaper.mjs";
import { PAPER_JUDGMENTS } from "../../app/lib/paperJudge.mjs";

const H = 3600_000, T0 = Date.UTC(2026, 6, 1), AXIS = "oi_coil_break_okx";
const doc = (p) => readFileSync(new URL(`../../docs/research/${p}`, import.meta.url), "utf8");
const PAGE = doc("batch13-oi-coil-break-okx-prereg.md"), JUDGE = doc("paper-judgment-house-run-oi-coil-break-okx.md");
const sha = (s) => createHash("sha256").update(s).digest("hex");

// Calm and busy stretches; Orderly's open interest and OKX's drift on their own. OKX's row for the hour ending at i has t = i − 1h.
function tape(seed, n = 1400) {
  let s = seed >>> 0;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  let p = 100, oi = 1000, okx = 50000;
  const oiHist = [], candleHist = [], okxOiHist = [];
  for (let i = 0; i < n; i++) {
    const o = p;
    p *= 1 + (rnd() - 0.5) * 0.02 * (i % 300 < 60 ? 0.3 : 1.5); oi *= 1 + (rnd() - 0.5) * 0.03; okx *= 1 + (rnd() - 0.5) * 0.03;
    candleHist.push({ t: T0 + i * H, o, h: Math.max(o, p) * (1 + rnd() * 0.006), l: Math.min(o, p) * (1 - rnd() * 0.006), c: p, v: 1 });
    oiHist.push({ t: T0 + i * H + 120000, price: p, oi, funding: 0 });
    okxOiHist.push({ t: T0 + (i - 1) * H, coin: okx, usd: Math.round(okx * p) });
  }
  return { coin: "ETH", oiHist, candleHist, okxOiHist };
}
const run = (cs) => oiCoilBreakOkxEvents(cs, null, {});
const key = (e) => `${e.t}|${e.side}`;

test("registered as signed: scoreboard, brain (paper), house run and its own judgment page", () => {
  assert.deepEqual([...DRAFT_READS_13], []);
  assert.equal(AXES.find((a) => a.name === AXIS)?.gen, oiCoilBreakOkxEvents);
  assert.deepEqual({ ...REGISTERED_READS.find((r) => r.axis === AXIS) }, { axis: AXIS, side: "BOTH", registeredAt: "2026-12-23T00:00:00Z",
    doc: "docs/research/batch13-oi-coil-break-okx-prereg.md", holdout: true, gradedExit: true, paperWallet: null, status: "running", live: false });
  assert.ok(BRAIN_READS.includes(AXIS));
  const j = PAPER_JUDGMENTS[AXIS];
  assert.equal(HOUSE_PAPER_IDS[AXIS], "0x" + sha(`nexus/house-paper/v1/${AXIS}`).slice(0, 40));
  assert.deepEqual([j.wallet, j.doc, j.signedAt, j.signature], [HOUSE_PAPER_IDS[AXIS], "docs/research/paper-judgment-house-run-oi-coil-break-okx.md", "2026-12-22T00:00:00Z", "signed"]);
  assert.match(PAGE, /^\*\*SIGNED\.\*\* Signed by borst in session on 2026-12-22/m);
  const fp = READ_FINGERPRINTS[AXIS];
  for (const d of [PAGE, JUDGE]) {
    const results = d.slice(d.indexOf("## Results"));
    assert.ok(results.includes(fp.sha256) && results.includes(`${fp.events} events`));
  }
  assert.match(JUDGE.slice(JUDGE.indexOf("## Results")), /Signed by borst on 2026-12-22/);
});

test("both pages are pinned above Results: a signed rule is never edited", () => {
  const above = (d) => sha(d.slice(0, d.indexOf("## Results")));
  assert.equal(above(PAGE), "f7a8a446f6598cc88a2d06c9ac154b8af120fe676201f26a44d1b95fd89c03b9");
  assert.equal(above(JUDGE), "7bdd434e0fea04fc6fca6ffc48900d7b64ba6ad09dee06468bb56e7f5d14874d");
});

test("one idea with v1 and v2: the same family, and paired with both so no pass counts twice", () => {
  for (const sib of ["oi_coil_break", "oi_coil_break_v2"]) {
    assert.equal(familyOf(AXIS), familyOf(sib));
    assert.ok(OVERLAP_PAIRS.some((p) => p.includes(AXIS) && p.includes(sib)), sib);
  }
  assert.equal(familyOf(AXIS), "breakout");
  assert.deepEqual(OVERLAP_PAIRS.filter((p) => p.includes(AXIS)).map((p) => p.find((x) => x !== AXIS)).sort(),
    ["disbelief_squeeze_long", "oi_coil_break", "oi_coil_break_v2", "oi_trend_confirm", "or_squeeze_break"]);
});

test("one series, every reader: brain, scoreboard, parity and archive load okxoi:hist; SUI stays out of the main card", () => {
  assert.equal(READ_SERIES.okxOiHist("BTC"), okxOiKey("BTC"));
  assert.ok(ARCHIVE_KEYS.includes(okxOiKey("BTC")));
  const src = readFileSync(new URL("./index.js", import.meta.url), "utf8");
  assert.match(src, /readHistory\(`okxoi:hist:\$\{coin\}`\)/);
  assert.match(src, /coinSets\.push\(\{ coin, [^}]*okxOiHist \}\)/);
  const [sui, btc] = withoutHoldoutFlow([{ coin: "SUI", okxOiHist: [1] }, { coin: "BTC", okxOiHist: [1] }], (c) => c === "SUI");
  assert.deepEqual([sui.okxOiHist, btc.okxOiHist], [[], [1]]);
});

test("one variable: v2's own frozen settings and body, fed OKX's open interest", () => {
  assert.equal(OI_COIL_OKX, OI_COIL_V2);
  for (const seed of [1, 7, 11]) {
    const cs = tape(seed);
    // the same numbers on both venues = exactly v2's events
    const same = { ...cs, okxOiHist: cs.oiHist.map((r, i) => ({ t: T0 + (i - 1) * H, coin: r.oi, usd: 1 })) };
    assert.deepEqual(run(same), oiCoilBreakV2Events(cs));
    assert.ok(run(same).length >= 5);
    // Orderly's open interest is never read, only its price
    assert.deepEqual(run({ ...cs, oiHist: cs.oiHist.map((r) => ({ ...r, oi: 1 })) }), run(cs));
    // neither is the dollar figure
    assert.deepEqual(run({ ...cs, okxOiHist: cs.okxOiHist.map((r) => ({ ...r, usd: 1 })) }), run(cs));
  }
  assert.deepEqual(run({ ...tape(1), okxOiHist: [] }), []);
  assert.deepEqual(run({ ...tape(1), okxOiHist: undefined }), []);
});

test("a value belongs to the END of its bar; late, zero and malformed rows are missing, never 0", () => {
  const t = T0 + 5 * H, m = okxOiByHour([{ t, coin: 9 }, { t: t + H, coin: 8, late: true }, { t: t + 2 * H, coin: 0 }, null, { coin: 3 }]);
  assert.deepEqual([...m], [[t / H + 1, 9]]);
  const [row] = okxOiRows([[String(t), "1", "7.5", "900"]], t + 2 * H); // the recorder's own row shape
  assert.deepEqual([...okxOiByHour([row])], [[t / H + 1, 7.5]]);
});

test("the real recorder: a refused hour refilled more than 2 hours late is marked, and this read never sees it", async () => {
  assert.equal(RECORDER_LATE_MS, OKX_OI_LATE_MS, "one limit, two files");
  const m = {}, env = { NEXUS_AGENT: { get: async (k) => m[k] ?? null, put: async (k, v) => { m[k] = v; } } };
  const start = T0 + 100 * H + OKX_OI_RUN_MINUTE * 60000;
  const hourly = (i, refused) => runOkxOi(env, { now: start + i * H, lock: (_k, fn) => fn(), coins: ["BTC"], sleep: async () => {}, random: () => 0,
    fetchImpl: async (url) => {
      const end = Number(new URL(url).searchParams.get("end")), data = [];
      for (let t = Math.min(end, T0 + (101 + i) * H) - H; data.length < 100; t -= H) data.push([String(t), "1", "7.5", "900"]);
      return { status: 200, headers: { get: () => null }, text: async () => JSON.stringify(refused ? { code: "50011", msg: "busy" } : { code: "0", data }) };
    } });
  await hourly(0);
  for (let i = 1; i <= 5; i++) await hourly(i, true);
  await hourly(6);                                     // +1 to +4 come more than 2 hours late, +5 and +6 in time
  const rows = JSON.parse(m[okxOiKey("BTC")]), seen = okxOiByHour(rows);
  const at = (i) => T0 / H + 100 + i;                  // the hour the bar recorded by run i closes
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((i) => !!rows.find((r) => r.t / H + 1 === at(i)).late), [false, true, true, true, true, false, false]);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((i) => seen.has(at(i))), [true, false, false, false, false, true, true]);
});

// The brain at :10 past each hour holds: prices up to now, CLOSED candles, and the OKX rows the :11 recorder had fetched.
// A row usually comes on the first run; some are refused once (second run), some for longer (stamped `late`).
test("live = graded, hour by hour, with OKX refusing calls: nothing fires on a row the brain didn't have", () => {
  let fired = 0, lateMattered = 0;
  for (const seed of [1, 7, 11]) {
    const cs = tape(seed);
    const got = new Map(cs.okxOiHist.map((r, i) => [r.t, r.t + H + OKX_OI_RUN_MINUTE * 60000 + (i % 7 === 3 ? H : i % 11 === 9 ? 5 * H : 0)]));
    const rows = cs.okxOiHist.map((r) => ({ ...r, ...(got.get(r.t) > r.t + H + OKX_OI_LATE_MS ? { late: true } : {}) }));
    const full = { ...cs, okxOiHist: rows }, live = [];
    for (let now = T0 + 400 * H + 10 * 60000; now <= T0 + 1400 * H + 10 * 60000; now += H) {
      const seen = { ...cs, oiHist: cs.oiHist.filter((r) => r.t <= now), candleHist: cs.candleHist.filter((c) => c.t + H <= now), okxOiHist: rows.filter((r) => got.get(r.t) <= now) };
      for (const e of run(seen)) if (e.t > now - H && e.t <= now) live.push(key(e));
    }
    const graded = run(full).filter((e) => e.t > T0 + 400 * H).map(key);
    assert.deepEqual(live, graded, `seed ${seed}`);
    fired += graded.length;
    if (run(cs).map(key).join() !== run(full).map(key).join()) lateMattered++;
  }
  assert.ok(fired >= 20, `${fired}`);
  assert.ok(lateMattered >= 1, "the late rows change something on these tapes, or this test proves nothing");
});

// The same walk through the brain's own entry point, with a 20-hour OKX outage refilled late: it fires exactly what the
// scoreboard grades, names the stopped series, and never falls back to Orderly's open interest.
test("the brain: registeredReadLive fires the graded events through an OKX outage, and says when OKX stopped", () => {
  const cs = { ...tape(7), cvdHist: [], smHist: [], basisHist: [], liqHist: [], spotCvdHist: [] };
  const gap = (t) => t >= T0 + 700 * H && t < T0 + 720 * H;
  const got = new Map(cs.okxOiHist.map((r) => [r.t, gap(r.t) ? T0 + 721 * H + OKX_OI_RUN_MINUTE * 60000 : r.t + H + OKX_OI_RUN_MINUTE * 60000]));
  const rows = cs.okxOiHist.map((r) => ({ ...r, ...(got.get(r.t) > r.t + H + OKX_OI_LATE_MS ? { late: true } : {}) }));
  const live = [], said = new Set();
  for (let now = T0 + 400 * H + 10 * 60000; now <= T0 + 1399 * H + 10 * 60000; now += H) {
    const v = registeredReadLive(AXIS, [{ ...cs, okxOiHist: rows.filter((r) => got.get(r.t) <= now) }], now).ETH;
    if (v.side) live.push(`${v.t}|${v.side}`);
    if (/stopped/.test(v.reason)) said.add(Math.floor((now - T0) / H));
  }
  const graded = run({ ...cs, okxOiHist: rows }).filter((e) => e.t > T0 + 400 * H && e.t <= T0 + 1399 * H).map(key);
  assert.ok(graded.length >= 5);
  assert.deepEqual(live, graded);
  assert.ok(said.size >= 3 && [...said].every((h) => h > 700 && h < 740), [...said].join());
  assert.deepEqual([...OKX_OI_READS], [AXIS, "oi_flush_snap"]);
  assert.equal(OKX_OI_QUIET_MS, (OI_COIL_OKX.breakWithinH + 2) * H, "the longest an event can outlive its last OKX value");
  const none = registeredReadLive(AXIS, [{ ...cs, okxOiHist: [] }], T0 + 1399 * H).ETH;
  assert.deepEqual([none.side, none.reason], [null, "no OKX open interest recorded"]);
});

test("parity reads the same OKX series; one that can't be read is unread, never a DRIFT", async () => {
  const cs = tape(11), cfg = { mode: "PAPER", signalMode: "REGISTERED_READ", read: AXIS, symbols: ["PERP_ETH_USDC"] };
  const store = { "oi:hist:PERP_ETH_USDC": cs.oiHist, "candle:hist:PERP_ETH_USDC": cs.candleHist, [okxOiKey("ETH")]: cs.okxOiHist };
  const kv = (bad) => ({ get: async (k) => { if (k === bad) throw new Error("kv down"); return store[k] ? JSON.stringify(store[k]) : null; } });
  const ev = await parityEvents(kv(), cfg, AXIS);
  assert.deepEqual(ev.map((e) => `${e.t}|${e.side}`), oiCoilBreakOkxEvents(cs, priceByHour(cs.oiHist), {}).map(key));
  assert.ok(ev.length >= 5);
  await assert.rejects(parityEvents(kv(okxOiKey("ETH")), cfg, AXIS));
  // and it is nobody else's problem: every other read is loaded without it, in the brain and in parity
  assert.ok((await parityEvents(kv(okxOiKey("ETH")), { ...cfg, read: "oi_coil_break_v2" }, "oi_coil_break_v2")).length >= 5);
  assert.ok(seriesFor(AXIS).includes("okxOiHist") && !seriesFor("btc_lead_lag").includes("okxOiHist"));
  const brain = readFileSync(new URL("../nexus-agent-brain/index.js", import.meta.url), "utf8");
  assert.match(brain, /for \(const read of readsInUse\) \{[\s\S]{0,300}seriesFor\(read\)\.some\(\(k\) => cs\[k\] === null\)/);
});

test("the numbers on the page are the numbers in the code", () => {
  assert.deepEqual({ ...OI_COIL_OKX }, { windowH: 24, lookbackH: 720, flatPct: 0.3, oiBuild: 0.03, breakWithinH: 12, cooldownH: 24, minHistory: 360 });
  assert.equal(OKX_OI_LATE_MS, 2 * H);
  for (const s of ["**3%**", "**30th**", "24 candles", "within 12h", "at least 24h after", "at least 15 days", "within **2 hours**", "t + 1h"]) assert.ok(PAGE.includes(s), s);
});

test("the judgment page: oi_coil_break_v2's signed rules word for word, only rule 3's date moved; the right house id", () => {
  const rulesOf = (d) => d.slice(d.indexOf("## The rules"), d.indexOf("## Results"));
  const v2 = rulesOf(doc("paper-judgment-house-run-oi-coil-break-v2.md"));
  const want = v2.replace("later than 2026-12-12T00:00:00Z", "later than 2026-12-22T00:00:00Z");
  assert.notEqual(want, v2);
  assert.equal(rulesOf(JUDGE), want);
  const rows = [...JUDGE.matchAll(/^\| ([a-z0-9_]+) \| `(0x[0-9a-f]{40})` \|/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(rows, [[AXIS, "0x" + sha(`nexus/house-paper/v1/${AXIS}`).slice(0, 40)]]);
});

test("the drafted rule is frozen: its events on the seeded tapes, as both pages state them", () => {
  const ev = [1, 7, 11].map((seed) => run(tape(seed)).map(key)), hash = sha(JSON.stringify(ev)), n = ev.flat().length;
  const said = new RegExp(`${n} events,\\s+sha256\\s+\`${hash}\``);
  assert.match(PAGE, said, `${n} events, sha256 ${hash}`);
  assert.match(JUDGE, said);
});
