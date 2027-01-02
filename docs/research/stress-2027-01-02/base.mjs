// The check on the test itself: the deployed quiet filter agrees, and the two pages' tables come back.
import { loadAll, COINS, qrEvents, qrRun, stRun, net, daily, slice, sharpe, maxDD, inWin, ci, mean, f2, pct, WIN, H } from "./lib.mjs";
import { levelReclaimTightEvents } from "../../../workers/nexus-lab-api/explorerReads.mjs";
const D = loadAll(), Y = (a, b) => [Date.parse(`${a}-01-01`), Date.parse(`${b}-01-01`)];
for (const c of COINS) { const a = qrEvents(D[c]), b = levelReclaimTightEvents({ coin: c, candleHist: D[c].rows }, null, null); console.log(c, "signals", a.length, "deployed", b.length, "same", JSON.stringify(a) === JSON.stringify(b)); }
const line = (n, tr, w) => { const x = inWin(tr, w); if (!x.length) return; const v = x.map((t) => net(t)), dy = slice(daily(D, x), w), q = ci(x); let s = [...v].sort((a, b) => b - a), k = Math.ceil(v.length * .05);
  console.log(n.padEnd(20), String(x.length).padStart(5), "win", pct(v.filter((r) => r > 0).length / v.length), "avg", f2(mean(v)), `(${f2(q[0])} to ${f2(q[1])})`, "closed-trade DD", maxDD([...x].sort((a, b) => a.exitT - b.exitT).map((t) => net(t))).toFixed(1), "daily DD", maxDD(dy).toFixed(1), "Sharpe", sharpe(dy).toFixed(2), "without best 5%", f2(mean(s.slice(k)))); };
for (const [nm, f] of [["QR", (c) => qrRun(D[c], qrEvents(D[c]))], ["ST", (c) => stRun(D[c])]]) {
  const per = Object.fromEntries(COINS.map((c) => [c, f(c)])), all = COINS.flatMap((c) => per[c]).sort((a, b) => a.t - b.t);
  for (const [l, w] of [["2017-2019", Y(2017, 2020)], ["2020-2021", Y(2020, 2022)], ["2022-2026", Y(2022, 2027)], ["before 2022", WIN.before], ["all", WIN.all]]) line(`${nm} ${l}`, all, w);
  for (const c of COINS) for (const [l, w] of [["20-21", Y(2020, 2022)], ["22-26", Y(2022, 2027)], ["all", WIN.all]]) line(`${nm} ${c} ${l}`, per[c], w);
  console.log(nm, "by year", Array.from({ length: 10 }, (_, i) => { const x = inWin(all, Y(2017 + i, 2018 + i)); return `${2017 + i} ${f2(x.reduce((s, t) => s + net(t), 0))} (${x.length})`; }).join(" · "));
  const why = {}; for (const t of all) { const k = (why[t.why] ||= []); k.push(net(t)); } console.log(nm, "ends", Object.entries(why).map(([k, v]) => `${k} ${v.length} ${f2(mean(v))}`).join(" · "), "| long", f2(mean(all.filter((t) => t.side === "LONG").map((t) => net(t)))), "short", f2(mean(all.filter((t) => t.side === "SHORT").map((t) => net(t)))), "| median stop", pct(all.map((t) => t.sl).sort((a, b) => a - b)[all.length >> 1] * 1), "hold h", mean(all.map((t) => (t.exitT - t.t) / H)).toFixed(0));
}
