// The entry-filter study tests the app's own filters, sees nothing from the future, and is wired to nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { deriveSignal, atrPct, computeRegime } from "../../workers/nexus-agent-brain/logic.mjs";
import { MIN_DAY_USD } from "../../workers/nexus-agent-exec/entryQuality.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { FAMILIES } from "../../app/lib/engineFamilies.mjs";
import * as X from "./exitStudyRules.mjs";
import * as R from "./entryStudyRules.mjs";

const H = 3_600_000, near = (a, b, d = 1e-9) => assert.ok(Math.abs(a - b) < d, `${a} is not ${b}`);
const takes = (id) => R.allSettings().find((s) => s.id === id).takes;
const sig = (o) => ({ axis: "a", coin: "BTC", side: "LONG", t: 0, hour: 12, tape: 50, wallets: null, atr: 1, day: 1e6, ...o, base: { r: 0, bps: 0, min: 60, x2: { r: 0, bps: 0 }, ...o.base } });

test("the settings marked as the app's are the deployed filters, on 4,000 made-up signals", () => {
  const rnd = X.mulberry32(3), blocked = {};
  for (let k = 0; k < 4000; k++) {
    const side = rnd() < 0.5 ? "LONG" : "SHORT", hour = Math.floor(rnd() * 24), tape = rnd() < 0.05 ? null : Math.floor(rnd() * 101), atr = rnd() < 0.05 ? null : rnd() * 2;
    const long = Math.floor(rnd() * 9), short = Math.floor(rnd() * 9), wallets = Math.max(long, short) >= 2 ? { side: long >= short ? "LONG" : "SHORT", count: Math.max(long, short) } : null;
    const s = sig({ side, hour, tape, wallets, atr }), raw = { fundingRate: side === "LONG" ? -0.01 : 0.01, oiChange: 0, priceChange: 0, hourUtc: hour, atrPct: atr ?? undefined };
    const app = (config) => deriveSignal(raw, { signalMode: "FUNDING_ONLY", fundingThreshold: 0.0001, ...config }, tape == null ? null : { score: tape, label: R.tapeLabel(tape) }, wallets).direction !== "NONE";
    assert.equal(app({}), true);
    for (const [id, config] of [["tape: as in the app (60 / 42)", { respectRegime: true }], ["wallets: as in the app (3+ against)", { respectSmartMoney: true }], ["asia: 00–08 UTC, as in the app", { tradeSessions: ["EUROPE", "US"] }],
      ["europe: 08–15 UTC, as in the app", { tradeSessions: ["ASIA", "US"] }], ["us: 15–24 UTC, as in the app", { tradeSessions: ["ASIA", "EUROPE"] }], ["volMin: ATR 0.7% or more, the app’s hint", { minVolAtrPct: 0.7 }], ["volMax: ATR 1% or less", { maxVolAtrPct: 1 }]]) {
      const mine = takes(id)(s); assert.equal(mine, app(config), `${id} ${JSON.stringify({ side, hour, tape, wallets, atr })}`);
      if (!mine) blocked[id] = (blocked[id] || 0) + 1;
    }
  }
  assert.equal(Object.keys(blocked).length, 7); assert.ok(Object.values(blocked).every((n) => n > 200), JSON.stringify(blocked));
  assert.equal(takes("volume: $10,000 in 24h (today’s live rule)")(sig({ day: MIN_DAY_USD })), true); assert.equal(takes("volume: $10,000 in 24h (today’s live rule)")(sig({ day: MIN_DAY_USD - 1 })), false);
  for (const s of R.allSettings()) if (!["asia", "europe", "us"].includes(s.idea)) assert.equal(s.takes(sig({ tape: null, wallets: null, atr: null, day: null })), true, `${s.id}: a missing input never blocks`);
});

test("the tape score: first and last trade of the last 24 closed hours, only what was listed", () => {
  const t = Array.from({ length: 60 }, (_, i) => i * H), rise = t.map((_, i) => 100 + i);
  const mk = (a, x = {}) => ({ t, o: rise, c: rise.map((v) => v + 0.5), a: t.map(a), funding: [[0, 0.0001], [40 * H, -0.0001]], ...x }), score = (m, h) => R.tapeSeries(m)(h * H + 1);
  const up = mk(() => 5), quiet = mk(() => 0), once = mk((_, i) => (i === 20 ? 5 : 0)), late = { t: t.slice(50), o: rise.slice(50), c: rise.slice(50), a: t.slice(50).map(() => 1), funding: [] };
  assert.equal(score({ PERP_BTC_USDC: up }, 30), 90, "every market up (50) + BTC up over 8% (40) + funding all one way (0)");
  assert.equal(score({ PERP_BTC_USDC: up, PERP_X_USDC: quiet }, 30), 65, "a market nobody traded isn't up, whatever its quoted price does");
  const app = (m) => R.tapeSeries(m, computeRegime)(30 * H + 1); // the page's addendum: the app's own code since #1067, on the same rows
  assert.equal(app({ PERP_BTC_USDC: up }), 90); assert.equal(app({ PERP_BTC_USDC: up, PERP_X_USDC: quiet }), 90, "a market nobody traded is left out"); assert.equal(app({ PERP_BTC_USDC: up, PERP_X_USDC: once }), 65, "one that traded once and ended flat counts");
  assert.equal(score({ PERP_BTC_USDC: up, PERP_X_USDC: once }, 30), 65, "one trade in the day: first = last");
  assert.equal(score({ PERP_BTC_USDC: up, PERP_NEW_USDC: late }, 30), 90, "not listed yet: not counted");
  const future = { ...up, c: up.c.map((c, i) => (i >= 30 ? 85 : c)) }; assert.equal(score({ PERP_BTC_USDC: future }, 30), 90, "the hour still running is not read"); assert.equal(score({ PERP_BTC_USDC: future }, 31), 0);
});

test("wallets, ATR and volume: the last word before the entry, never one after it", () => {
  const hist = [{ t: 0, side: "LONG", long: 4, short: 1 }, { t: H, side: "SHORT", long: 1, short: 6 }];
  assert.deepEqual(R.walletsAt(hist, H - 1), { side: "LONG", count: 4 }); assert.deepEqual(R.walletsAt(hist, H), { side: "SHORT", count: 6 }); assert.equal(R.walletsAt(hist, 2 * H + 1), null, "gone after an hour"); assert.equal(R.walletsAt(hist, -1), null);
  const n = 40, rnd = X.mulberry32(5), t = Array.from({ length: n }, (_, i) => i * H), o = t.map(() => 100 + rnd()), bars = { t, o, h: o.map((x) => x + rnd()), l: o.map((x) => x - rnd()), c: o.map((x) => x + rnd() - 0.5), a: t.map(() => 10), at: new Map(t.map((x, i) => [x, i])) };
  const row = (i) => ({ o: bars.o[i], h: bars.h[i], l: bars.l[i], c: bars.c[i] }), f = { h: 1.01, l: 0.99, c: 1.005 }, i = 30;
  near(R.atrAt(bars, i * H + 2 * 6e4, f), atrPct([...Array.from({ length: 24 }, (_, k) => row(i - 24 + k)), { o: o[i], h: o[i] * 1.01, l: o[i] * 0.99, c: o[i] * 1.005 }]));
  assert.equal(R.dayAt(bars, i * H + 5), 240); assert.equal(R.dayAt(bars, 23 * H), null); assert.equal(R.atrAt(bars, 5 * H, f), null);
  const later = { ...bars, a: bars.a.map((x, k) => (k >= i ? 1e9 : x)), h: bars.h.map((x, k) => (k >= i ? 1e9 : x)) }; assert.equal(R.dayAt(later, i * H + 5), 240); near(R.atrAt(later, i * H, f), R.atrAt(bars, i * H, f));
});

test("a skipped signal frees the place for the next one; an agent holds one trade in all, not one a coin", () => {
  const s = [sig({ t: 0, hour: 3 }), sig({ t: 30 * 6e4, hour: 9 }), sig({ t: 40 * 6e4, coin: "ETH" }), sig({ t: 60 * 6e4 })];
  assert.deepEqual(R.taken(s).map((x) => s.indexOf(x)), [0, 2, 3]); assert.deepEqual(R.taken(s, undefined, "agent").map((x) => s.indexOf(x)), [0, 3]);
  assert.deepEqual(R.taken(s, takes("asia: 00–08 UTC, as in the app")).map((x) => s.indexOf(x)), [1, 2]);
});

test("reading it: skipping by lot scores zero, a real difference shows, the setting is chosen on closed trades only", () => {
  const rnd = X.mulberry32(9), all = Array.from({ length: 1500 }, (_, i) => sig({ t: i * H, hour: i % 24, base: { r: rnd() * 2 - 1, min: 60 } })), lot = all.filter(() => rnd() < 0.6);
  const [lo, hi] = R.blockRangeOf(lot, all, (x) => x.base.r, 0.95, { draws: 1000 }); assert.ok(lo < 0 && hi > 0, `${lo} ${hi}`);
  assert.deepEqual(R.blockRangeOf(all, all, (x) => x.base.r, 0.95, { draws: 200 }), [0, 0]); assert.equal(R.blockRangeOf([], all, (x) => x.base.r), null);
  const good = all.filter((x) => x.base.r > -0.5), g = R.blockRangeOf(good, all, (x) => x.base.r, R.LEVEL, { draws: 1000 }); assert.ok(g[0] > 0.1);
  const lotted = R.luckyDrawdown(all, 700, { draws: 60 }); assert.ok(lotted > 0 && X.drawdown(good, (x) => x.base) < lotted); near(R.luckyDrawdown(all, all.length, { draws: 3 }), X.drawdown(all, (x) => x.base));
  const open = Date.parse(X.TESTS[0][0]), row = (r, back, min) => sig({ t: open - back, base: { r, min } }), past = Array.from({ length: 150 }, (_, i) => row(i % 2 ? 1 : -1, (i + 2) * H, 60)), trap = Array.from({ length: 150 }, () => row(9, H, 1440));
  const picks = R.chooser([...past, ...trap], new Map([["a", [...past.slice(0, 110), ...trap]], ["b", past.slice(0, 101)], ["c", past.filter((x) => x.base.r > 0)]]), ["a", "b", "c"]); // c: better, but 75 trades aren't enough to choose on
  assert.deepEqual([picks[0].id, picks[0].n], ["a", 110]);
  assert.equal(R.touched(all.slice(0, 30), all.slice(0, 26)), false); assert.equal(R.touched(all.slice(0, 30), all.slice(0, 25)), true); assert.equal(R.touched(all.slice(0, 19), all.slice(0, 9)), false);
});

test("the bar: all nine or it's cut; a flat result never passes", () => {
  const good = { dR: 0.05, dBps: 10, range: [0.01, 0.1], range95: [0.02, 0.09], stressR: 0.04, stressBps: 8, windows: [0.1, 0.1, -0.1], strategies: [20, 30], coins: [7, 11], settings: [0.1, 0.05, 0.02], agentR: 5, dd: 10, ddLuck: 12, otherCoins: 0.02 };
  assert.equal(R.judge(good).pass, true); assert.equal(R.judge(good).checks.length, 9);
  for (const bad of [{ dR: 0 }, { dBps: -1 }, { range: [-0.001, 0.1] }, { range: null }, { stressR: -0.01 }, { windows: [0.1, 0, -0.1] }, { strategies: [15, 30] }, { coins: [5, 11] }, { settings: [0.1, 0, 0.1] }, { agentR: 0 }, { dd: 13 }, { otherCoins: null }]) assert.equal(R.judge({ ...good, ...bad }).pass, false, JSON.stringify(bad));
  assert.equal(R.judge({ ...good, range95: [-0.2, -0.1] }).harmful, true); assert.equal(R.TESTED.length, 11); near(R.LEVEL, 1 - 0.05 / 11); assert.equal(R.allSettings().length, 24);
  for (const f of Object.values(R.IDEAS)) if (f.ships) assert.ok(f.settings[f.ships]);
});

test("the fades: every bounce and washout strategy that runs, the session fades, the basis fade", () => {
  // The study is closed: a strategy registered after it (quiet_runner_*, 2027-01-01) isn't in it.
  const running = REGISTERED_READS.filter((r) => r.status === "running" && Date.parse(r.registeredAt) < Date.parse("2026-12-27")).map((r) => r.axis), fam = (k) => FAMILIES.find((f) => f.key === k).reads;
  assert.deepEqual([...R.FADES].sort(), running.filter((a) => fam("bounce").includes(a) || fam("washout").includes(a) || a.startsWith("session_fade") || a === "basis_relative_fade").sort());
});

test("a data study only: nothing the site, the server or an agent runs imports it", () => {
  const walkDir = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === "node_modules" ? [] : e.isDirectory() ? walkDir(join(d, e.name)) : /\.(mjs|js|ts|tsx|jsx)$/.test(e.name) && !e.name.includes(".test.") ? [join(d, e.name)] : []));
  const root = new URL("../../", import.meta.url).pathname;
  assert.deepEqual(["app", "workers", "functions"].flatMap((d) => walkDir(join(root, d))).filter((f) => /entryStudy/.test(readFileSync(f, "utf8"))), []);
});

test("the page: its rules are the ones committed before any result, and its answer is the saved numbers'", () => {
  const at = (f) => readFileSync(new URL(`../../docs/research/entry-filters-2026-12-27.${f}`, import.meta.url), "utf8");
  const [rules, results] = at("md").split("\n## Addendum")[0].split("\n## Results"), saved = JSON.parse(at("json"));
  assert.equal(createHash("sha256").update(rules).digest("hex"), "f20053fc3c8620f1ea433357a4109deb6525bc1a946c4354cddea7573dc3ff7f");
  assert.deepEqual(Object.keys(saved.tests), R.TESTED.map((t) => t.id));
  for (const x of Object.values(saved.tests)) {
    const again = R.judge(x); // the bar, asked again of the saved numbers
    assert.deepEqual([again.pass, again.failed, again.harmful], [x.verdict.pass, x.verdict.failed, x.verdict.harmful], x.name);
    const row = results.split("\n").find((l) => l.startsWith(`| ${x.name} |`)); assert.ok(row?.includes(`${again.failed.length} of 9 failed`) && row.includes(again.pass ? "**Keep**" : "**Cut"), x.name);
  }
  assert.deepEqual(Object.entries(saved.tests).filter(([, x]) => x.verdict.pass).map(([k]) => k), ["volMin"]);
  assert.ok(!results.includes("TAPECHECK"));
});

test("the addendum: the original page and numbers untouched, the corrected label judged by the same bar on the same trades, and cut", () => {
  const at = (f) => readFileSync(new URL(`../../docs/research/entry-filters-2026-12-27${f}`, import.meta.url), "utf8"), sha = (x) => createHash("sha256").update(x).digest("hex");
  const [original, addendum] = at(".md").split("\n## Addendum");
  assert.equal(sha(original), "e0b3dbee060f77b58c228223a4ae7755f7456fa8e8d2694ec5bb22cdcc075c17"); assert.equal(sha(at(".json")), "3a1d750f5f99c2ce33d00908dceb3b8fcf68b649223f8cdfc690390d7ee05542");
  const old = JSON.parse(at(".json")), now = JSON.parse(at("-tape-corrected.json")), x = now.tests.tape, was = old.tests.tape;
  assert.deepEqual(Object.keys(now.tests), ["tape"]); assert.deepEqual(now.bases, old.bases, "the same trades"); assert.deepEqual(now.slip, old.slip); assert.deepEqual(x.bySetting.map((q) => q.name), was.bySetting.map((q) => q.name));
  const again = R.judge(x), lines = (v) => v.checks.flatMap(([, ok], i) => (ok ? [] : [i + 1])).join(", ");
  assert.equal(again.pass, false); assert.deepEqual(again.failed, x.verdict.failed);
  assert.ok(addendum.includes(`| 6 of 9 failed: ${lines(R.judge(was))} | 6 of 9 failed: ${lines(again)} |`)); assert.match(addendum, /\*\*It stays cut\.\*\*/);
  assert.ok(addendum.includes(`${was.kept.toLocaleString("en-US")} of 3,345 | ${x.kept.toLocaleString("en-US")} of 3,345`));
});
