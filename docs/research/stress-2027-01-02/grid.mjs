// The 3,584-setting map. node grid.mjs part k of n = its share of the 200 moved-signal draws; part 0 also does the map itself.
import fs from "node:fs";
import { loadAll, COINS, levelReclaimEvents, LEVEL, qrTrade, net, rng, H, T0, T1, CUT, DIR } from "./lib.mjs";
const [part, parts] = process.argv.slice(2).map(Number), D = loadAll(), MID = Date.parse("2024-07-01");
export const SW = [.25, .3, .35, .4, .45, .5, .55, .6], RH = [3, 4, 5, 6, 7, 8, 9, 10], MR = [.35, .4, .45, .5, .55, .6, .65], ST = [.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6];
const sets = {}; for (const c of COINS) { const ix = new Map(), ev = [], by = SW.map((sweepAtr) => RH.map((reclaimH) => levelReclaimEvents({ candleHist: D[c].rows }, null, null, { ...LEVEL, sweepAtr, reclaimH }).flatMap((e) => {
  const r = D[c].rank(e.t / H - 1); if (r === null || r > .65) return []; const k = e.t + e.side; if (!ix.has(k)) { ix.set(k, ev.length); ev.push({ ...e, r }); } return [ix.get(k)]; }))); sets[c] = { ev, by }; }
// off = hours every signal is moved (0 = the real ones). Fills acc[cell] = [n, sum] for before 2022, 2022 to mid-2024, mid-2024 on
function map(off, only = null, keep = null) {
  const out = new Float64Array(3584 * 6);
  for (const c of COINS) { const { ev, by } = sets[c], n = ev.length, ex = new Float64Array(n), v = new Float64Array(n), w = new Uint8Array(n), at = new Float64Array(n);
    for (let s = 0; s < 8; s++) { if (only && !only.includes(s)) continue;
      for (let i = 0; i < n; i++) { const t = ev[i].t + off * H; at[i] = t; const x = t > T0 + 720 * H && t < T1 ? qrTrade(D[c], t, ev[i].side, ST[s]) : null; ex[i] = x ? x.exitT : 0; v[i] = x ? net(x) : 0; w[i] = t < CUT ? 0 : t < MID ? 1 : 2; }
      for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) for (let m = 0; m < 7; m++) { const k = ((a * 8 + b) * 7 + m) * 8 + s; let busy = -1;
        for (const i of by[a][b]) { if (ev[i].r > MR[m] || at[i] < busy || !ex[i]) continue; busy = ex[i]; out[k * 6 + w[i] * 2]++; out[k * 6 + w[i] * 2 + 1] += v[i]; if (keep) (keep[k] ||= []).push(c + ev[i].t); } } } }
  return out;
}
const avgs = (o) => { const ours = ((3 * 8 + 3) * 7 + 3) * 8 + 3, f = (k, ws) => { let n = 0, s = 0; for (const w of ws) { n += o[k * 6 + w * 2]; s += o[k * 6 + w * 2 + 1]; } return n ? s / n : 0; };
  return [[0], [1, 2]].flatMap((ws) => { let s = 0, mx = -9; for (let k = 0; k < 3584; k++) { const x = f(k, ws); s += x; mx = Math.max(mx, x); } return [f(ours, ws), s / 3584, mx]; }); };
if (!part) { const keep = {}, o = map(0, null, keep); const ours = ((3 * 8 + 3) * 7 + 3) * 8 + 3, set = new Set(keep[ours]); const share = Array.from({ length: 3584 }, (_, k) => keep[k].filter((x) => set.has(x)).length / keep[k].length);
  fs.writeFileSync(`${DIR}/grid.json`, JSON.stringify({ SW, RH, MR, ST, cells: Array.from(o), share, real: avgs(o) })); console.log("map", avgs(o).map((x) => x.toFixed(3)).join(" ")); }
const res = []; for (let i = 0; i < 200; i++) { if (i % parts !== part) continue; const r = rng(1000 + i), h = Math.round((15 + 30 * r()) * 24) * (r() < .5 ? -1 : 1); res.push(avgs(map(h))); }
fs.writeFileSync(`${DIR}/null_${part}.json`, JSON.stringify(res)); console.log("draws", res.length);
