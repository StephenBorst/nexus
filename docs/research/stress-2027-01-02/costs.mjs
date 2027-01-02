// Costs and late entries, both strategies.
import { loadAll, COINS, qrEvents, qrRun, stRun, net, daily, slice, sharpe, maxDD, inWin, ci, mean, f2, WIN, H, M5 } from "./lib.mjs";
const D = loadAll(), ev = Object.fromEntries(COINS.map((c) => [c, qrEvents(D[c])])), MID = { "mid-24 on": [Date.parse("2024-07-01"), WIN.picked[1]] };
const S = { QR: [["on time", (c) => qrRun(D[c], ev[c])], ["5 min late", (c) => qrRun(D[c], ev[c], 1.2, M5)], ["1 hour late", (c) => qrRun(D[c], ev[c], 1.2, H)]], ST: [["on time", (c) => stRun(D[c])], ["1 hour late", (c) => stRun(D[c], 1)], ["1 day late", (c) => stRun(D[c], 24)]] };
for (const s of ["QR", "ST"]) for (const [l, f] of S[s]) { const tr = COINS.flatMap(f).sort((a, b) => a.t - b.t);
  for (const [w, win] of [...Object.entries(WIN), ...Object.entries(MID)]) { const x = inWin(tr, win), out = [];
    for (const [k, fee, slip] of [["1x", 2.5, 1], ["slip 2x", 2.5, 2], ["slip 3x", 2.5, 3], ["all 2x", 5, 2], ["all 3x", 7.5, 3]]) { const dy = slice(daily(D, x, fee, slip), win), q = ci(x, (t) => net(t, fee, slip), 2000); out.push(`${k}: ${f2(mean(x.map((t) => net(t, fee, slip)))).padStart(5)}R (${f2(q[0])}..${f2(q[1])}, p ${q[2].toFixed(3)}) SR ${sharpe(dy).toFixed(2)} DD ${maxDD(dy).toFixed(1)}`); }
    const g = mean(x.map((t) => net(t, 2.5, 0))), tu = mean(x.map((t) => t.turn)) * 1e-4; console.log(`${s} ${l.padEnd(11)} ${w.padEnd(9)} n ${x.length} | ${out.join(" | ")} | zero at ${(g / tu).toFixed(1)} bps slippage a side | gross ${f2(mean(x.map((t) => t.gross)))} fees+slip ${f2(-tu * 3.5)} funding ${f2(-mean(x.map((t) => t.fund)))}`); } }
