// h4Atr14Frac's in-order fast path is bit-identical to the original body (h4Atr14FracReference), on seeded tapes
// shaped like every caller's input and on the odd input that must take the original path (2026-12-18).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { h4Atr14Frac, h4Atr14FracReference, h4Atr14FracAt, h4WindowAt } from "./atr.mjs";

const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
// the same answer, bit for bit (Object.is: null vs null, NaN never, -0 vs 0 told apart), or the same throw
const same = (input, msg) => {
  let a, b, ea, eb;
  try { a = h4Atr14Frac(input); } catch (e) { ea = e; }
  try { b = h4Atr14FracReference(input); } catch (e) { eb = e; }
  if (ea || eb) { assert.equal(ea?.constructor, eb?.constructor, msg); return; }
  assert.ok(Object.is(a, b), `${msg}: fast ${a} vs reference ${b}`);
  return a;
};
const tape = (r, n, { gaps = 0, bad = 0, ties = 0, startS = 1_700_000_000 + Math.floor(r() * 1e6) * 3600, msUnits = false, strings = false } = {}) => {
  const out = []; let t = startS - (startS % 3600) + Math.floor(r() * 4) * 3600; let px = 1 + r() * 60000;
  for (let i = 0; i < n; i++) {
    t += 3600 * (r() < gaps ? 1 + Math.floor(r() * 9) : 1);
    if (r() < ties && out.length) t -= 3600; // a repeated hour
    px *= 1 + (r() - 0.5) * 0.04;
    const h = px * (1 + r() * 0.02), l = px * (1 - r() * 0.02), c = l + (h - l) * r();
    const row = { t: strings ? String(t) : msUnits ? t : t, h, l, c };
    if (r() < bad) row[["h", "l", "c"][Math.floor(r() * 3)]] = [NaN, null, undefined, Infinity, "5"][Math.floor(r() * 5)];
    out.push(row);
  }
  return out;
};

test("in-order tapes (how every caller hands them in): fast = reference, bit for bit, 6000 seeded tapes", () => {
  const r = rng(20261218); let read = 0;
  for (let i = 0; i < 6000; i++) {
    const n = Math.floor(r() * 140);
    const v = same(tape(r, n, { gaps: r() * 0.3, bad: r() < 0.3 ? r() * 0.2 : 0, ties: r() < 0.2 ? 0.05 : 0, strings: r() < 0.1 }), `tape ${i}`);
    if (v != null) read++;
  }
  assert.ok(read > 3000, `most tapes long enough to read (${read})`);
});

test("the 81-hour window axisbt and the graded exit pass in: fast = reference on every hour of a long tape", () => {
  const r = rng(7); const long = tape(r, 3000, { gaps: 0.02, bad: 0.01 });
  for (let end = 0; end <= long.length; end++) same(long.slice(Math.max(0, end - 81), end), `end ${end}`);
});

test("input that isn't in time order takes the original path, and answers as before", () => {
  const r = rng(99);
  for (let i = 0; i < 2000; i++) {
    const t = tape(r, 20 + Math.floor(r() * 100), { gaps: 0.1, bad: 0.05 });
    const kind = i % 6;
    if (kind === 0) t.reverse();
    if (kind === 1) for (let k = t.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [t[k], t[j]] = [t[j], t[k]]; }
    if (kind === 2) t[Math.floor(r() * t.length)].t = [NaN, undefined, "x", Infinity, -Infinity][Math.floor(r() * 5)];
    if (kind === 3) t[Math.floor(r() * t.length)] = null; // the original throws on a null row (its sort reads .t): so does this
    if (kind === 4) { const k = 1 + Math.floor(r() * (t.length - 1)); [t[k - 1], t[k]] = [t[k], t[k - 1]]; } // one swap
    if (kind === 5) for (const row of t) row.t = row.t * 1000; // ms by mistake: still in order, still the same answer
    same(t, `odd ${i} kind ${kind}`);
  }
});

test("edges: short input, not an array, a bucket on hour 0, negative times", () => {
  for (const x of [null, undefined, {}, "abc", [], new Array(14).fill({ t: 0, h: 1, l: 1, c: 1 })]) same(x, String(x));
  const r = rng(3);
  same(tape(r, 90, { startS: 0 }), "from t = 0");
  same(tape(r, 90, { startS: -400 * 3600 }), "negative t across zero");
  // a tape that holds exactly 15 buckets, and one with 14
  const flat = (n) => Array.from({ length: n * 4 }, (_, i) => ({ t: i * 3600, h: 2 + (i % 3), l: 1, c: 1.5 }));
  assert.ok(same(flat(15), "15 buckets") > 0); assert.equal(same(flat(14), "14 buckets"), null);
});

test("the reference body stays the original, word for word", () => {
  const src = readFileSync(new URL("./atr.mjs", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("export function h4Atr14FracReference"));
  for (const line of [
    "const sorted = [...hourly].sort((a, b) => Number(a.t) - Number(b.t));",
    "if (!c || ![c.h, c.l, c.c].every(Number.isFinite)) continue;",
    "else { cur.h = Math.max(cur.h, c.h); cur.l = Math.min(cur.l, c.l); cur.c = c.c; }",
    "const bars = [...buckets.keys()].sort((a, b) => a - b).map((k) => buckets.get(k));",
    "const seg = bars.slice(-15); // 15 bars → 14 true ranges",
    "trSum += Math.max(seg[i].h - seg[i].l, Math.abs(seg[i].h - seg[i - 1].c), Math.abs(seg[i].l - seg[i - 1].c));",
  ]) assert.ok(body.includes(line), line);
});

test("h4Atr14FracAt (a recorded tape's hour → candle map, t in ms) = h4Atr14Frac on the built window = the original body, every hour", () => {
  const r = rng(20261219);
  let read = 0, checked = 0;
  for (let k = 0; k < 40; k++) {
    const rows = tape(r, 300 + Math.floor(r() * 300), { gaps: r() * 0.2, bad: r() < 0.4 ? 0.05 : 0, ties: 0 });
    const cbh = new Map();
    for (const row of rows) cbh.set(Math.floor(row.t / 3600), { ...row, t: row.t * 1000 + (r() < 0.05 ? 17 * 60000 : 0) });
    if (k % 5 === 0) { const ks = [...cbh.keys()]; cbh.get(ks[Math.floor(r() * ks.length)]).t = [NaN, "x", undefined][k % 3]; } // a broken t: the built-window path
    if (k % 7 === 0) { const ks = [...cbh.keys()]; const i = 5 + Math.floor(r() * (ks.length - 10)); cbh.get(ks[i]).t = cbh.get(ks[i - 2]).t - 1; } // out of order
    const hs = [...cbh.keys()];
    for (let h = Math.min(...hs) - 3; h <= Math.max(...hs) + 3; h++) {
      for (const lb of [80, 40]) {
        const want = h4Atr14FracReference(h4WindowAt(cbh, h, lb));
        const got = h4Atr14FracAt(cbh, h, lb);
        assert.ok(Object.is(got, want), `map ${k} hour ${h} lookback ${lb}: ${got} vs ${want}`);
        assert.ok(Object.is(h4Atr14Frac(h4WindowAt(cbh, h, lb)), want));
        checked++; if (want != null) read++;
      }
    }
  }
  assert.ok(read > 5000 && read < checked, `values and nulls both compared (${read} of ${checked})`);
  assert.equal(h4Atr14FracAt(new Map(), 1000), null);
});

test("h4Atr14FracAt's hour view: a sparse or non-integer-key map uses the built window; a map that grows is re-read", () => {
  const r = rng(5);
  const rows = tape(r, 200, { gaps: 0.1 });
  const sparse = new Map(rows.map((row, i) => [Math.floor(row.t / 3600) + (i === 199 ? 1e7 : 0), { ...row, t: row.t * 1000 }])); // one far key
  const odd = new Map(rows.map((row) => [Math.floor(row.t / 3600) + 0.5, { ...row, t: row.t * 1000 }]));
  for (const m of [sparse, odd]) for (const h of [...m.keys()].slice(80, 120)) assert.ok(Object.is(h4Atr14FracAt(m, h), h4Atr14FracReference(h4WindowAt(m, h))));
  const grow = new Map(); const ks = [];
  for (const row of rows) { const k = Math.floor(row.t / 3600); grow.set(k, { ...row, t: row.t * 1000 }); ks.push(k); }
  const last = ks[ks.length - 1];
  const before = h4Atr14FracAt(grow, last + 4);
  grow.set(last + 1, { t: (last + 1) * 3600000, h: 1e6, l: 1, c: 2 }); // size changes: the view is rebuilt
  assert.ok(Object.is(h4Atr14FracAt(grow, last + 4), h4Atr14FracReference(h4WindowAt(grow, last + 4))));
  assert.notEqual(h4Atr14FracAt(grow, last + 4), before);
});
