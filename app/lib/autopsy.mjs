// ── The autopsy of a judged paper run (borst 2026-12-10; rules docs/research/autopsy-rules.md, SIGNED 2026-12-10) ───
// A 30-trade verdict says pass or fail; this says what the 30 trades looked like, by a FIXED set of checks written in
// plain words by template. A pattern it finds is a question, never a result: it becomes a shadow candidate counted
// forward only (autopsy-rules.md §3–4). Pure: the recorded verdict + each trade's context in, a finished autopsy out.
// Nothing here reads the network, sorts by what looks good, or names a check that isn't in AUTOPSY_SPLITS.

/** The page's numbers, one copy (pinned to the page by autopsy.test.mjs). */
export const AUTOPSY_RULES = Object.freeze({
  version: 1,
  doc: "docs/research/autopsy-rules.md",
  minBucket: 8,          // §3.1 both groups hold at least 8 trades
  gapMinBps: 100,        // §3.2 the gap between the groups' averages is at least 100 bps
  keptAboveBps: 0,       // §3.3 the kept group averaged above 0 bps after costs
  maxShufflePct: 20,     // §3.4 a gap that wide showed up in under 20% of the reshuffles (borst 2026-12-10)
  maxCandidates: 3,      // §3 at most 3, widest gap first
  shuffles: 2000,        // §2.5
  seed: 20261210,        // §2.5 mulberry32
  ranFirstR: 0.5,        // §2.3 stopped trades up at least +0.5R first
  usHours: Object.freeze([13, 21]), // §2.4 13:00–20:59 UTC
  volCutPct: 50,         // §2.4 top half vs bottom half of BTC's 30-day 4h volatility rank
  shadow: Object.freeze({ keptEventsMax: 60, maxDays: 120 }), // §4.4
});

// Signed by borst in session 2026-12-10 (autopsy-rules.md Sign-off). "pending" = the hourly job records nothing
// (test-pinned to the page's Sign-off). The page's text above Results is pinned by its sha256 below.
export const AUTOPSY_SIGNATURE = "signed";
export const AUTOPSY_RULES_SHA256 = "3b39c33260ed9ce1bfbb566c7fa6fa12960c7db79cba08648518a0df18a5a69e";

export const AUTOPSY_NOTE = "A description of 30 trades, not a result. Patterns here are tested forward, in shadow.";
export const SHADOW_LINE = "Counted forward only. Not live, not traded, not graded.";

const H = 3600000;
const DAY = 86400000;
const ms = (v) => { const n = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(n) ? n : null; };
const r1 = (x) => Math.round(x * 10) / 10;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const bps = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(Math.round(x))} bps`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The five checks (autopsy-rules.md §2.4), fixed. Each labels a trade with one of its two group keys, or null when
 * its context is unread. `only` = the words a candidate keeping that group carries ("<read>, only <only>").
 * ctx per trade: { trend: "UP"|"DOWN"|null, volPct: number|null, fundingRate: number|null, maeR, mfeR }.
 */
export const AUTOPSY_SPLITS = Object.freeze([
  {
    id: "btc_trend", title: "BTC's 4h trend",
    groups: { with: { label: "with it", only: "with BTC's 4h trend" },
              against: { label: "against it", only: "against BTC's 4h trend" } },
    label: (t, c) => (c?.trend !== "UP" && c?.trend !== "DOWN") ? null : ((t.side === "LONG") === (c.trend === "UP") ? "with" : "against"),
  },
  {
    id: "side", title: "Side",
    groups: { long: { label: "longs", only: "longs" }, short: { label: "shorts", only: "shorts" } },
    label: (t) => (t.side === "LONG" ? "long" : t.side === "SHORT" ? "short" : null),
  },
  {
    id: "btc_vol", title: "BTC volatility",
    groups: { high: { label: "top half of its 30 days", only: "when BTC's volatility is in the top half of its 30 days" },
              low: { label: "bottom half", only: "when BTC's volatility is in the bottom half of its 30 days" } },
    label: (_t, c) => (Number.isFinite(c?.volPct) ? (c.volPct > AUTOPSY_RULES.volCutPct ? "high" : "low") : null),
  },
  {
    id: "funding", title: "Funding",
    groups: { paying: { label: "entered paying funding", only: "on the side paying funding" },
              collecting: { label: "entered collecting funding", only: "on the side collecting funding" } },
    // a positive rate charges longs and pays shorts (funding.mjs heldFundingBps); exactly 0 = neither side pays
    label: (t, c) => {
      const r = Number(c?.fundingRate);
      if (c?.fundingRate == null || !Number.isFinite(r) || r === 0) return null;
      return (t.side === "LONG") === (r > 0) ? "paying" : "collecting";
    },
  },
  {
    id: "session", title: "Time of day",
    groups: { us: { label: "entered 13:00–20:59 UTC (US hours)", only: "entered in US hours (13:00–20:59 UTC)" },
              other: { label: "entered outside US hours", only: "entered outside US hours (13:00–20:59 UTC)" } },
    label: (t) => {
      const at = ms(t.openedAt);
      if (at == null) return null;
      const h = new Date(at).getUTCHours();
      return h >= AUTOPSY_RULES.usHours[0] && h < AUTOPSY_RULES.usHours[1] ? "us" : "other";
    },
  },
]);

// mulberry32, the scoreboard's seeded PRNG (backtest.mjs), copied so this module stays dependency-free (test-pinned equal)
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The share of random reshuffles (in %) whose gap is at least `gap` wide (autopsy-rules.md §2.5). */
export function shuffleShare(values, nA, gap, { shuffles = AUTOPSY_RULES.shuffles, seed = AUTOPSY_RULES.seed } = {}) {
  const n = values.length;
  if (!(nA > 0) || nA >= n || !Number.isFinite(gap)) return null;
  const rnd = mulberry32(seed), a = [...values];
  const total = a.reduce((s, x) => s + x, 0);
  let hits = 0;
  for (let k = 0; k < shuffles; k++) {
    // partial Fisher–Yates: the first nA slots are a uniform random group A
    for (let i = 0; i < nA; i++) { const j = i + Math.floor(rnd() * (n - i)); const tmp = a[i]; a[i] = a[j]; a[j] = tmp; }
    let sA = 0;
    for (let i = 0; i < nA; i++) sA += a[i];
    if (Math.abs(sA / nA - (total - sA) / (n - nA)) >= gap - 1e-9) hits++;
  }
  return Math.round((1000 * hits) / shuffles) / 10;
}

/** The after-cost result the verdict used for a trade (unrounded when stored). */
const netOf = (t) => (Number.isFinite(t?.exactNetBps) ? t.exactNetBps : Number(t?.netBps));

const EXIT_GROUP = { TP: "target", SL: "stop", TIMEOUT: "time" };

/**
 * One check over the 30 trades: both groups' counts + averages, unread count, the reshuffle share and whether it
 * qualifies as a candidate (§3).
 */
export function runSplit(split, trades, ctxOf, rules = AUTOPSY_RULES, splitIndex = 0) {
  const keys = Object.keys(split.groups);
  const buckets = Object.fromEntries(keys.map((k) => [k, []]));
  let unread = 0;
  for (const t of trades) {
    const k = split.label(t, ctxOf(t));
    const v = netOf(t);
    if (!k || !buckets[k] || !Number.isFinite(v)) { unread++; continue; }
    buckets[k].push(v);
  }
  const groups = keys.map((k) => ({ key: k, label: split.groups[k].label, trades: buckets[k].length,
    avgNetBps: buckets[k].length ? r1(mean(buckets[k])) : null }));
  const [A, B] = keys.map((k) => buckets[k]);
  const gapExact = A.length && B.length ? Math.abs(mean(A) - mean(B)) : null;
  const share = gapExact == null ? null
    : shuffleShare([...A, ...B], A.length, gapExact, { shuffles: rules.shuffles, seed: rules.seed + splitIndex });
  const hi = gapExact == null ? null : (mean(A) >= mean(B) ? 0 : 1);
  const kept = hi == null ? null : groups[hi];
  const qualifies = gapExact != null
    && A.length >= rules.minBucket && B.length >= rules.minBucket
    && gapExact >= rules.gapMinBps
    && mean(hi === 0 ? A : B) > rules.keptAboveBps
    && share != null && share < rules.maxShufflePct;
  const text = [
    `${split.title} · ${groups.map((g) => `${g.label}: ${plural(g.trades, "trade")}${g.avgNetBps == null ? "" : `, ${bps(g.avgNetBps)} average`}`).join(" · ")} (after costs).`,
    unread ? `${plural(unread, "trade")} unread for this check.` : null,
    share == null ? null : `A gap this wide showed up in ${share}% of ${rules.shuffles.toLocaleString("en-US")} random reshuffles of the same results.`,
  ].filter(Boolean).join(" ");
  return { id: split.id, title: split.title, groups, unread, gapBps: gapExact == null ? null : r1(gapExact),
    shuffleSharePct: share, qualifies, keep: qualifies ? kept.key : null, text };
}

/**
 * The autopsy.
 * @param {object} j a recorded verdict (pjudge:{read}): { axis, verdict: "PASS"|"FAIL", trades: [...], meanNetBps, judgedAt? }
 * @param {(t: object) => object|null} ctxOf the context of one judged trade (by its `n`), built by the worker
 * @param {{ name: string, recordedAt: number, rules?: object }} o name = the read's public name, never its id;
 *   recordedAt = when this autopsy is recorded (ms), which sets each candidate's forward start
 * @returns {object|null} null for anything but a final PASS / FAIL with its trades
 */
export function autopsy(j, ctxOf, { name, recordedAt, rules = AUTOPSY_RULES }) {
  if (!j || (j.verdict !== "PASS" && j.verdict !== "FAIL") || !Array.isArray(j.trades) || !j.trades.length) return null;
  if (!name || !Number.isFinite(recordedAt)) return null;
  const trades = j.trades;
  const n = trades.length;

  // 1. how the trades ended
  const exits = { target: 0, stop: 0, time: 0, other: 0 };
  for (const t of trades) exits[EXIT_GROUP[t.reason] || "other"]++;
  const holds = trades.map((t) => { const o = ms(t.openedAt), c = ms(t.closedAt); return o != null && c != null ? (c - o) / H : null; }).filter((x) => x != null);
  const holdH = median(holds);
  const exitText = `Of ${n} trades: ${exits.target} hit the target, ${exits.stop} hit the stop, ${exits.time} ran out of time`
    + `${exits.other ? `, ${exits.other} ended another way` : ""}.${holdH == null ? "" : ` Median hold ${Math.round(holdH)}h.`}`;

  // 2. where the money went
  const fin = (k) => trades.map((t) => Number(t[k])).filter(Number.isFinite);
  const move = mean(fin("moveBps")), fees = mean(fin("feesBps"));
  const fundingVals = trades.map((t) => t.fundingBps).filter((x) => x != null && Number.isFinite(Number(x))).map(Number);
  const funding = fundingVals.length === n ? mean(fundingVals) : null;
  const net = Number.isFinite(j.meanNetBps) ? j.meanNetBps : mean(trades.map(netOf).filter(Number.isFinite));
  const money = { moveBps: move == null ? null : r1(move), feesBps: fees == null ? null : r1(fees),
    fundingBps: funding == null ? null : r1(funding), netBps: net == null ? null : r1(net) };
  const moneyText = [
    money.moveBps == null ? null : `Price move ${bps(money.moveBps)} a trade`,
    money.feesBps == null ? null : `fees ${bps(-money.feesBps)}`,
    money.fundingBps == null ? "funding unread on some trades" : `funding ${bps(-money.fundingBps)}`,
    money.netBps == null ? null : `${bps(money.netBps)} after costs, the recorded run's number`,
  ].filter(Boolean).join(" · ") + ".";

  // 3. the path (excursions)
  const ctx = trades.map((t) => ctxOf(t) || null);
  const stopped = trades.map((t, i) => [t, ctx[i]]).filter(([t]) => t.reason === "SL");
  const stoppedRead = stopped.filter(([, c]) => Number.isFinite(c?.mfeR));
  const ranFirst = stoppedRead.filter(([, c]) => c.mfeR >= rules.ranFirstR).length;
  const targets = trades.map((t, i) => [t, ctx[i]]).filter(([t, c]) => t.reason === "TP" && Number.isFinite(c?.maeR));
  const targetMae = median(targets.map(([, c]) => c.maeR));
  const path = { stopped: stopped.length, stoppedRead: stoppedRead.length, ranFirst, targetsRead: targets.length,
    targetMedianMaeR: targetMae == null ? null : Math.round(targetMae * 100) / 100 };
  const pathText = [
    stopped.length ? `${ranFirst} of ${stoppedRead.length} stopped trades were up at least +${rules.ranFirstR}R before the stop`
      + (stoppedRead.length < stopped.length ? ` (${stopped.length - stoppedRead.length} unread)` : "") + "." : null,
    targets.length ? `Trades that hit the target went a median ${path.targetMedianMaeR.toFixed(2)}R against first.` : null,
  ].filter(Boolean).join(" ");

  // 4–5. the five checks, then the candidates (§3)
  const ctxByN = new Map(trades.map((t, i) => [t, ctx[i]]));
  const splits = AUTOPSY_SPLITS.map((s, i) => runSplit(s, trades, (t) => ctxByN.get(t), rules, i));
  const startsAt = Math.floor(recordedAt / DAY) * DAY + DAY; // the next 00:00 UTC (§4.1)
  const closesBy = startsAt + rules.shadow.maxDays * DAY;
  const candidates = splits.filter((s) => s.qualifies)
    .sort((a, b) => b.gapBps - a.gapBps || AUTOPSY_SPLITS.findIndex((x) => x.id === a.id) - AUTOPSY_SPLITS.findIndex((x) => x.id === b.id))
    .slice(0, rules.maxCandidates)
    .map((s) => {
      const split = AUTOPSY_SPLITS.find((x) => x.id === s.id);
      return {
        id: `${j.axis}:${s.id}:${s.keep}`, parent: j.axis, split: s.id, keep: s.keep,
        name: `${name}, only ${split.groups[s.keep].only}`,
        startsAt: new Date(startsAt).toISOString(), closesBy: new Date(closesBy).toISOString(),
        keptEventsMax: rules.shadow.keptEventsMax,
        line: SHADOW_LINE,
      };
    });

  return {
    v: rules.version, axis: j.axis, name, verdict: j.verdict, trades: n, judgedAt: j.judgedAt ?? null,
    recordedAt: new Date(recordedAt).toISOString(), doc: rules.doc,
    title: `${name}: the autopsy of its ${n}-trade paper run (${j.verdict})`,
    note: AUTOPSY_NOTE,
    exits: { ...exits, medianHoldH: holdH == null ? null : Math.round(holdH), text: exitText },
    money: { ...money, text: moneyText },
    path: { ...path, text: pathText || null },
    splits,
    looksLine: `${AUTOPSY_SPLITS.length} fixed checks were run on these ${n} trades, so one wide gap can appear by chance.`,
    candidates,
    candidatesLine: candidates.length
      ? `${plural(candidates.length, "pattern")} moved to shadow, counted from ${candidates[0].startsAt.slice(0, 10)}.`
      : "No check met the bar for a shadow test.",
  };
}

/** Every sentence an autopsy shows, in order: what the words tests read. */
export function autopsyText(a) {
  if (!a) return [];
  return [a.title, a.note, a.exits.text, a.money.text, a.path.text, ...a.splits.map((s) => s.text), a.looksLine,
    a.candidatesLine, ...a.candidates.flatMap((c) => [c.name, c.line])].filter(Boolean);
}
