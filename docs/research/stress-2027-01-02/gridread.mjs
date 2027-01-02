// Reads the map: plateau or peak, both stretches, does a setting's rank carry over, and the map against moved signals.
import fs from "node:fs";
import { DIR, f2, pct } from "./lib.mjs";
const g = JSON.parse(fs.readFileSync(`${DIR}/grid.json`)), o = g.cells, N = 3584, ours = ((3 * 8 + 3) * 7 + 3) * 8 + 3, nul = [0, 1, 2, 3].flatMap((k) => JSON.parse(fs.readFileSync(`${DIR}/null_${k}.json`)));
const avg = (k, ws) => { let n = 0, s = 0; for (const w of ws) { n += o[k * 6 + w * 2]; s += o[k * 6 + w * 2 + 1]; } return s / n; }, cnt = (k, ws) => ws.reduce((s, w) => s + o[k * 6 + w * 2], 0);
const un = (k) => [(k / 448) | 0, ((k / 56) | 0) % 8, ((k / 8) | 0) % 7, k % 8], med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1], all = Array.from({ length: N }, (_, k) => k), u = un(ours);
const nb = all.filter((k) => k !== ours && un(k).every((x, i) => Math.abs(x - u[i]) <= 1)), rk = (a) => { const i = a.map((v, j) => [v, j]).sort((x, y) => x[0] - y[0]), r = []; i.forEach(([, j], n) => (r[j] = n)); return r; };
const corr = (a, b) => { const ma = a.reduce((s, x) => s + x, 0) / a.length, mb = b.reduce((s, x) => s + x, 0) / b.length; let p = 0, q = 0, r = 0; a.forEach((x, i) => { p += (x - ma) * (b[i] - mb); q += (x - ma) ** 2; r += (b[i] - mb) ** 2; }); return p / Math.sqrt(q * r); };
console.log("ours", un(ours).map((x, i) => [g.SW, g.RH, g.MR, g.ST][i][x]).join("/"), "neighbours", nb.length);
for (const [l, ws] of [["before 2022", [0]], ["2022-2026", [1, 2]], ["all", [0, 1, 2]]]) { const v = all.map((k) => avg(k, ws)), q = nb.map((k) => v[k]), b = v.indexOf(Math.max(...v));
  console.log(`${l}: ours ${f2(v[ours])} n ${cnt(ours, ws)} | better than ${pct(v.filter((x) => x < v[ours]).length / N)} of the map | neighbours median ${f2(med(q))} worst ${f2(Math.min(...q))} best ${f2(Math.max(...q))} above zero ${pct(q.filter((x) => x > 0).length / q.length)} | map median ${f2(med(v))} worst ${f2(Math.min(...v))} above zero ${pct(v.filter((x) => x > 0).length / N)} | best ${f2(v[b])} at ${un(b).map((x, i) => [g.SW, g.RH, g.MR, g.ST][i][x]).join("/")} (n ${cnt(b, ws)})`); }
const rr = (a, b) => corr(rk(all.map((k) => avg(k, a))), rk(all.map((k) => avg(k, b)))).toFixed(2);
console.log("rank carries over: before 2022 -> 2022-26", rr([0], [1, 2]), "| 2022 to mid-24 -> mid-24 on", rr([1], [2]), "| before -> 22 to mid-24", rr([0], [1]), "| before -> mid-24 on", rr([0], [2]));
const top = all.sort((a, b) => avg(b, [0]) - avg(a, [0])).slice(0, 179), tv = top.map((k) => avg(k, [1, 2])); console.log("top 5% before 2022 made after:", f2(tv.reduce((s, x) => s + x, 0) / tv.length)); all.sort((a, b) => a - b);
console.log("ours by stretch", [[0], [1], [2]].map((w) => f2(avg(ours, w))).join(" "), "| share of a neighbour's trades that are ours, median", pct(med(nb.map((k) => g.share[k]))), "whole map", pct(med(g.share)));
const axes = ["sweepAtr", "reclaimH", "maxRank", "stop"], vals = [g.SW, g.RH, g.MR, g.ST];
for (let a = 0; a < 4; a++) { const row = (ws, one) => vals[a].map((_, i) => { const ks = all.filter((k) => { const x = un(k); return x[a] === i && (!one || x.every((y, j) => j === a || y === u[j])); }); return f2(ks.reduce((s, k) => s + avg(k, ws), 0) / ks.length); }).join(" ");
  console.log(axes[a].padEnd(9), vals[a].join("  ")); for (const [l, ws] of [["before", [0]], ["22-26", [1, 2]]]) console.log(`   ${l.padEnd(7)} only this moved: ${row(ws, true)}\n           map average:     ${row(ws, false)}`); }
const hm = (ai, bi, ws) => { for (let i = 0; i < vals[ai].length; i++) console.log("  " + String(vals[ai][i]).padEnd(5) + vals[bi].map((_, j) => { const x = [...u]; x[ai] = i; x[bi] = j; return f2(avg(((x[0] * 8 + x[1]) * 7 + x[2]) * 8 + x[3], ws)); }).join(" ")); };
for (const [a, b] of [[0, 1], [2, 3]]) for (const [l, ws] of [["before 2022", [0]], ["2022-2026", [1, 2]]]) { console.log(`${axes[a]} (down) x ${axes[b]} (across ${vals[b].join(" ")}), ${l}`); hm(a, b, ws); }
const beat = (i, v) => pct(nul.filter((x) => x[i] < v).length / nul.length); const R = g.real;
console.log("against", nul.length, "moved copies:"); [["ours before", 0], ["map avg before", 1], ["map best before", 2], ["ours 22-26", 3], ["map avg 22-26", 4], ["map best 22-26", 5]].forEach(([l, i]) => { const s = nul.map((x) => x[i]).sort((a, b) => a - b); console.log(`  ${l}: ${f2(R[i])} beats ${beat(i, R[i])}; moved copies median ${f2(s[100])}, 95th ${f2(s[190])}`); });
