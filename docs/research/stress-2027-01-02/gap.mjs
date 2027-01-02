// Why one year can differ from quiet-runner.md: the same signals under small, defensible changes of bookkeeping.
import { loadAll, COINS, qrEvents, qrTrade, net, inWin, mean, f2, H, M5, T0, openAt } from "./lib.mjs";
import { h4Atr14FracAt } from "../../../app/lib/atr.mjs";
const D = loadAll();
const yr = (tr) => [2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026].map((y) => { const x = inWin(tr, [Date.parse(`${y}-01-01`), Date.parse(`${y + 1}-01-01`)]); return f2(x.reduce((s, t) => s + net(t), 0)).padStart(7); }).join(" ");
const run = (nm, { wait = 0, atr = null, mult = 1.2, late = 0, skip = () => false } = {}) => { const all = [];
  for (const c of COINS) { const d = atr ? { ...D[c], atr: (h) => atr(D[c], h) } : D[c]; let busy = -1; for (const e of qrEvents(D[c])) { if (e.t < busy + wait || skip(c, e)) continue; const x = qrTrade(d, e.t, e.side, mult, late); if (!x) continue; busy = x.exitT; all.push(x); } }
  const p = inWin(all, [Date.parse("2022-01-01"), Date.parse("2027-01-01")]); console.log(nm.padEnd(44), yr(all), "| 22-26", p.length, f2(mean(p.map((t) => net(t))))); return all; };
console.log("doc".padEnd(44), "     +9      -9      +6      +2      -8     +40     +44     +20     +17     +22 | 22-26 636 +0.22");
const a = run("this test");
run("ATR with the hour in progress (the scoreboard)", { atr: (d, h) => h4Atr14FracAt(d.bars, h + 1) });
run("back in an hour after a close", { wait: H }); run("busy until the signal's next hour + 1ms", { wait: 1 });
run("stop 1.19x", { mult: 1.19 }); run("stop 1.21x", { mult: 1.21 }); run("stop 1.25x", { mult: 1.25 }); run("5 minutes late", { late: M5 }); run("10 minutes late", { late: 2 * M5 });
run("SOL perps only", { skip: (c, e) => c === "SOL" && e.t < Date.parse("2020-10-14") });
const y = inWin(a, [Date.parse("2026-01-01"), Date.parse("2027-01-01")]); for (const c of COINS) { const q = y.filter((t) => t.coin === c); console.log("2026", c, q.length, f2(q.reduce((s, t) => s + net(t), 0))); }
console.log("2026 by month", Array.from({ length: 12 }, (_, m) => f2(y.filter((t) => new Date(t.t).getUTCMonth() === m).reduce((s, t) => s + net(t), 0))).join(" "));
// near misses: trades whose result turns on the last 2% of a level's distance
let near = 0; for (const t of a) { let bestFav = 0, worst = 0; const s = t.side === "LONG" ? 1 : -1, d = D[t.coin]; const i0 = (t.t - T0) / M5, i1 = (t.exitT - T0) / M5; for (let i = i0; i <= i1; i++) { bestFav = Math.max(bestFav, s * ((s > 0 ? d.a[i * 4 + 1] : d.a[i * 4 + 2]) / t.E - 1) / t.sl); } if (t.why === "SL" && bestFav > 1.9) near++; } console.log("full losers that had been within 0.1R of the 2R target:", near);
