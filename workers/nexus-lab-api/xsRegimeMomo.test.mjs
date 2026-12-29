// xs_regime_momo (batch 14), REGISTERED 2026-12-23, paper only (docs/research/batch14-xs-regime-momo-prereg.md). Synthetic
// tapes only. Run: node --test workers/nexus-lab-api/xsRegimeMomo.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { XS_REGIME_MOMO, XS_COINS, xsContext, xsRegimeMomoEvents } from "./xsRegimeMomo.mjs";
import { AXES, OVERLAP_PAIRS, buildReadEvents } from "./axisbt.mjs";
import { hourMap, trend4hByHour } from "./explorerReads.mjs";
import { BASKET_COINS } from "./relativeReversal.mjs";
import { registeredReadLive, registeredReadRefusal, coinsFor, seriesFor, READ_SERIES, BRAIN_READS } from "./registeredReadLive.mjs";
import { parityEvents } from "./parityEvents.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { READ_FINGERPRINTS } from "../../app/lib/readFingerprints.mjs";
import { familyOf } from "../../app/lib/engineFamilies.mjs";
import { consensusOf } from "../../app/lib/marketStory.mjs";
import { HOUSE_PAPER_IDS, housePaperConfig } from "../../app/lib/housePaper.mjs";
import { HOUSE_RUNS_OPEN, PAPER_JUDGMENTS } from "../../app/lib/paperJudge.mjs";

const AXIS = "xs_regime_momo", H = 3600_000, T0 = Date.UTC(2026, 9, 1), N = 1300;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const PAGE = readFileSync(new URL("../../docs/research/batch14-xs-regime-momo-prereg.md", import.meta.url), "utf8");
function rng(seed) { let x = seed; return () => (x = (x * 16807) % 2147483647) / 2147483647; }
// One market move shared by every coin (it turns every ~200 hours, so BTC trends both ways) plus each coin's own.
const MARKET = (() => { const r = rng(5); let d = 0; return Array.from({ length: N }, (_, i) => { if (i % 200 === 0) d = (i / 200) % 2 ? -0.0012 : 0.0012; return d + (r() - 0.5) * 0.008; }); })();
function coinSet(coin, seed, hole = () => false) {
  const r = rng(seed), candleHist = [], oiHist = []; let c = 100, own = 0;
  for (let i = 0; i < N; i++) {
    if (i % 90 === 0) own = (r() - 0.5) * 0.002;
    const o = c; c *= Math.exp(MARKET[i] + own + (r() - 0.5) * 0.012);
    if (!hole(i)) candleHist.push({ t: T0 + i * H, o, h: Math.max(o, c) * 1.002, l: Math.min(o, c) * 0.998, c, v: 1 });
    oiHist.push({ t: T0 + i * H + 120_000, price: o, oi: 1000, funding: (r() - 0.5) * 0.0004 });
  }
  return { coin, candleHist, oiHist };
}
const mainSets = (seed, holes = {}) => BASKET_COINS.map((c, i) => coinSet(c, seed + i * 17, holes[c]));
const MAIN = mainSets(101, { XRP: (i) => i === 700, BTC: (i) => i === 1000 });
const HOLD = ["ZEC", "SUI"].map((c, i) => coinSet(c, 900 + i));
const run = (sets, main = sets) => Object.fromEntries(sets.map((cs) => [cs.coin, xsRegimeMomoEvents(cs, null, xsContext(main))]));
const byCoin = (evs, sets) => Object.fromEntries(sets.map((cs) => [cs.coin, evs.filter((e) => e.coin === cs.coin).map(({ t, side }) => ({ t, side }))]));
const flat = (o) => Object.values(o).flat();

// The page's words, straight: every window recomputed from scratch.
function byDefinition(sets, main) {
  const closes = (cs) => new Map(cs.candleHist.map((c) => [c.t / H, c.c]));
  const btc = closes(main.find((c) => c.coin === "BTC")), ten = main.filter((c) => c.coin !== "BTC").map(closes);
  const trend = trend4hByHour(hourMap(main.find((c) => c.coin === "BTC").candleHist));
  const sd = (m, h) => {
    const rs = [];
    for (let k = h - 71; k <= h; k++) { if (!m.has(k) || !m.has(k - 1)) return null; rs.push(Math.log(m.get(k) / m.get(k - 1))); }
    const a = rs.reduce((x, y) => x + y) / 72; return Math.sqrt(rs.reduce((x, y) => x + (y - a) ** 2, 0) / 72);
  };
  const strength = (m, h) => { const s = sd(m, h); return s == null || !btc.has(h) || !btc.has(h - 72) ? null : (Math.log(m.get(h) / m.get(h - 72)) - Math.log(btc.get(h) / btc.get(h - 72))) / (s * Math.sqrt(72)); };
  const ranked = new Map([...btc.keys()].map((h) => [h, ten.map((m) => strength(m, h))]));
  return Object.fromEntries(sets.map((cs) => {
    const m = closes(cs), f = new Map(cs.oiHist.map((r) => [Math.floor(r.t / H), r.funding])), ev = []; let last = -Infinity;
    if (cs.coin !== "BTC") for (const h of [...m.keys()].sort((a, b) => a - b)) {
      const s = strength(m, h), g = ranked.get(h), up = trend.get(h) === "UP";
      if (h - last < 24 || !trend.get(h) || s == null || !g || g.includes(null)) continue;
      const better = g.filter((x) => (up ? x > s : x < s)).length, six = Math.log(m.get(h) / m.get(h - 6)) / (sd(m, h) * Math.sqrt(6));
      if (better >= 3 || !(up ? six <= -0.75 : six >= 0.75) || !f.has(h)) continue;
      const prior = []; for (let k = h - 720; k < h; k++) if (f.has(k)) prior.push(f.get(k));
      const rank = prior.reduce((a, x) => a + (x < f.get(h) ? 1 : x === f.get(h) ? 0.5 : 0), 0) / prior.length;
      if (prior.length < 360 || (up ? rank >= 0.8 : rank <= 1 - 0.8)) continue;
      ev.push({ t: (h + 1) * H, side: up ? "LONG" : "SHORT" }); last = h;
    }
    return [cs.coin, ev];
  }));
}

test("stopped by the owner 2026-12-24 (WLD delisted): the registration, house id and record stay, the brain opens nothing", () => {
  assert.equal(AXES.find((a) => a.name === AXIS)?.gen, xsRegimeMomoEvents);
  assert.deepEqual({ ...REGISTERED_READS.find((r) => r.axis === AXIS) }, { axis: AXIS, side: "BOTH", registeredAt: "2026-12-24T00:00:00Z",
    doc: "docs/research/batch14-xs-regime-momo-prereg.md", holdout: true, gradedExit: true, paperWallet: null, status: "stopped", live: false });
  assert.ok(BRAIN_READS.includes(AXIS) && HOUSE_RUNS_OPEN.includes(AXIS));
  assert.equal(HOUSE_PAPER_IDS[AXIS], "0x" + sha(`nexus/house-paper/v1/${AXIS}`).slice(0, 40));
  assert.equal(PAPER_JUDGMENTS[AXIS].wallet, HOUSE_PAPER_IDS[AXIS]);
  const cfg = housePaperConfig(AXIS);
  assert.equal(registeredReadRefusal(cfg), "xs_regime_momo is stopped");
  for (const mode of ["AUTONOMOUS", "ASSISTED"]) assert.equal(registeredReadRefusal({ ...cfg, mode }), "xs_regime_momo is stopped");
});

test("the fast body fires exactly what the page's words say, holes and holdout included, on both sides", () => {
  let longs = 0, shorts = 0;
  for (const main of [MAIN, mainSets(4001), mainSets(77, { WLD: (i) => i % 311 === 0 })]) {
    const got = run([...main, ...HOLD], main);
    assert.deepEqual(got, byDefinition([...main, ...HOLD], main));
    assert.deepEqual(got.BTC, [], "BTC is the yardstick, never traded");
    longs += flat(got).filter((e) => e.side === "LONG").length; shorts += flat(got).filter((e) => e.side === "SHORT").length;
  }
  assert.ok(longs >= 20 && shorts >= 20, `${longs} / ${shorts}`);
});

test("no lookahead: cut every coin's tape at any hour and the events so far are the same", () => {
  const full = run([...MAIN, ...HOLD], MAIN);
  for (let n = 450; n < N; n += 85) {
    const cut = (cs) => ({ ...cs, candleHist: cs.candleHist.filter((c) => c.t < T0 + n * H), oiHist: cs.oiHist.filter((r) => r.t < T0 + n * H) });
    const main = MAIN.map(cut), got = run([...main, ...HOLD.map(cut)], main);
    for (const [c, ev] of Object.entries(got)) assert.deepEqual(ev, full[c].filter((e) => e.t <= T0 + n * H), `${c} at ${n}`);
  }
});

test("a holdout coin never moves the ranking, and with no ranking nothing fires", () => {
  assert.deepEqual([...xsContext([...HOLD, ...MAIN]).xs.lines], [...xsContext(MAIN).xs.lines]);
  assert.deepEqual([...XS_COINS], BASKET_COINS.filter((c) => c !== "BTC"));
  for (const ctx of [null, {}, xsContext([]), xsContext(MAIN.filter((c) => c.coin !== "ARB")), xsContext(MAIN.filter((c) => c.coin !== "BTC"))]) assert.deepEqual(xsRegimeMomoEvents(MAIN[1], null, ctx), []);
  const lines = xsContext(MAIN).xs.lines, at = T0 / H;
  for (const i of [700, 720, 772, 1000, 1072]) assert.equal(lines.has(at + i), false, `hour ${i}: a coin is missing a close in its window`);
  assert.ok(lines.has(at + 773) && lines.has(at + 1073), "back as soon as every window is whole");
});

test("funding it can't read = no trade; a crowded side = no trade", () => {
  const cs = MAIN[1], ctx = xsContext(MAIN), base = xsRegimeMomoEvents(cs, null, ctx);
  assert.ok(base.length > 3);
  assert.deepEqual(xsRegimeMomoEvents({ ...cs, oiHist: [] }, null, ctx), []);
  const e = base.find((x) => x.side === "LONG") || base[0], push = e.side === "LONG" ? 1 : -1;
  const crowded = { ...cs, oiHist: cs.oiHist.map((r) => (Math.floor(r.t / H) === e.t / H - 1 ? { ...r, funding: push } : r)) };
  assert.ok(!xsRegimeMomoEvents(crowded, null, ctx).some((x) => x.t === e.t));
});

test("one rule everywhere: the scoreboard, the parity check and the brain, hour by hour, fire the same events", async () => {
  const all = [...MAIN, ...HOLD], ref = run(all, MAIN);
  assert.deepEqual(byCoin(buildReadEvents(MAIN, xsRegimeMomoEvents), MAIN), byCoin(flat(Object.entries(ref).map(([coin, ev]) => ev.map((e) => ({ ...e, coin })))), MAIN));
  assert.deepEqual(byCoin(buildReadEvents(HOLD, xsRegimeMomoEvents, MAIN), HOLD), byCoin(flat(Object.entries(ref).map(([coin, ev]) => ev.map((e) => ({ ...e, coin })))), HOLD));

  const kv = new Map(all.flatMap((cs) => [[READ_SERIES.candleHist(cs.coin), JSON.stringify(cs.candleHist)], [READ_SERIES.oiHist(cs.coin), JSON.stringify(cs.oiHist)]]));
  const kvOf = (fail) => ({ get: async (k) => { if (fail && k.includes(fail)) throw new Error("kv down"); return kv.get(k) ?? null; } });
  const cfg = { ...housePaperConfig(AXIS), symbols: ["PERP_ETH_USDC", "PERP_ZEC_USDC"] };
  assert.deepEqual(await parityEvents(kvOf(), cfg, AXIS), [...ref.ETH.map((e) => ({ coin: "ETH", ...e })), ...ref.ZEC.map((e) => ({ coin: "ZEC", ...e }))]);
  await assert.rejects(parityEvents(kvOf("candle:hist:PERP_LINK_"), cfg, AXIS), "a ranked coin unread = parity unread, never a DRIFT");

  let fired = 0;
  const hours = new Set(flat(ref).map((e) => e.t)); for (let i = 500; i < N; i += 60) hours.add(T0 + i * H);
  for (const t of hours) for (const min of [-1, 1, 30, 59]) {
    const now = t + min * 60_000, live = registeredReadLive(AXIS, all, now);
    for (const cs of all) {
      const want = ref[cs.coin].filter((e) => e.t <= now && now - e.t < H).at(-1) || null;
      assert.deepEqual(live[cs.coin].side ? { t: live[cs.coin].t, side: live[cs.coin].side } : null, want, `${cs.coin} at ${new Date(now).toISOString()}`);
      if (want) fired++;
    }
  }
  assert.ok(fired > 100, `${fired}`);
});

test("all 11 coins or it sits out and says so; the brain loads them whatever is watched", () => {
  const live = registeredReadLive(AXIS, MAIN.filter((c) => c.coin !== "WLD"), T0 + 900 * H);
  for (const v of Object.values(live)) assert.deepEqual(v, { side: null, t: null, reason: "11-coin basket not loaded (WLD missing)" });
  assert.deepEqual(coinsFor([AXIS], ["ZEC"]).sort(), [...BASKET_COINS, "ZEC"].sort());
  assert.ok(!seriesFor(AXIS).includes("okxOiHist"));
  // a coin whose close lands late: no ranking and no event until it is in, then the same event the scoreboard grades
  const ref = run(MAIN), [coin, e] = Object.entries(ref).flatMap(([c, ev]) => ev.map((x) => [c, x]))[5], other = XS_COINS.find((c) => c !== coin);
  const late = MAIN.map((cs) => (cs.coin === other ? { ...cs, candleHist: cs.candleHist.filter((c) => c.t < e.t - H) } : cs));
  assert.equal(registeredReadLive(AXIS, late, e.t + 60_000)[coin].side, null);
  assert.equal(registeredReadLive(AXIS, MAIN, e.t + 20 * 60_000)[coin].t, e.t);
});

test("one bet with bb_rsi_momentum: same family and paired, so the two agreeing counts once", () => {
  assert.deepEqual([familyOf(AXIS), familyOf("bb_rsi_momentum")], ["momentum", "momentum"]);
  assert.deepEqual(OVERLAP_PAIRS.filter((p) => p.includes(AXIS)).map((p) => [...p]), [["bb_rsi_momentum", AXIS]]);
  const at = (axis) => ({ axis, family: familyOf(axis), coin: "SOL", side: "SHORT" });
  assert.deepEqual(consensusOf([at(AXIS), at("bb_rsi_momentum")], OVERLAP_PAIRS), []);
});

test("the page is pinned above Results, and its numbers are the code's", () => {
  const at = PAGE.indexOf("## Results"), fp = READ_FINGERPRINTS[AXIS];
  assert.equal(sha(PAGE.slice(0, at)), "4f4a92b5e1a01ef15189f034330287557d5cd963dbce44452d37c31680abec43");
  assert.deepEqual({ ...XS_REGIME_MOMO }, { windowH: 72, topN: 3, pullH: 6, pullSd: 0.75, fundLookbackH: 720, fundMinHistory: 360, fundCrowded: 0.8, cooldownH: 24 });
  for (const s of ["**72 hours**", "**three strongest**", "**three weakest**", "**6 hours**", "**0.75**", "**720 hours**", "**360**", "**80th percentile**", "**20th**", "**Cooldown 24h**", "**It is over the 50% line.**", "**73.1%**"]) assert.ok(PAGE.slice(0, at).includes(s), s);
  for (const s of [fp.sha256, `${fp.events} events`, "**Stopped 2026-12-24 (borst), at 0 trades.**"]) assert.ok(PAGE.slice(at).includes(s), s);
});
