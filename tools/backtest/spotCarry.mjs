#!/usr/bin/env node
// ── Spot-perp carry replay (docs/research/spot-perp-carry-2026-12-25.md) ─────────────────────────────────────────────
// Read-only research: hold the coin, short the same amount of its Orderly perp, collect funding. No keys, no orders, and
// nothing in the app or a worker imports it.
//
//   NODE_USE_ENV_PROXY=1 node tools/backtest/spotCarry.mjs --fetch <dir>   # Orderly's public funding + bars → <dir>
//   node tools/backtest/spotCarry.mjs --run <dir>                          # the study's tables
//
// Orderly keeps ~4,000 hourly bars; before those the replay reads daily bars. A later fetch covers a later year, so its
// numbers will differ from the study's.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const HURDLE = 0.043;
const TAKER = 2.5e-4, DAY = 86400, COINS = ["BTC", "ETH", "XAU", "NVDA"];
// hs = half spread, measured 2026-12-25. rt = spot round trip: 1Click quotes the same day; NVDA's is an assumption.
// op = one on-chain step in $, w = one Orderly withdrawal in $ (Ethereum steps priced at Orderly's own ~$5 withdrawal fee).
export const COSTS = {
  BTC: { hs: 0.01e-4, rt: 103e-4, op: 5, w: 5, mmr: 0.006 },
  ETH: { hs: 0.03e-4, rt: 61e-4, op: 0.1, w: 0.1, mmr: 0.006 },
  XAU: { hs: 0.81e-4, rt: 69e-4, op: 5, w: 1, mmr: 0.025 },
  NVDA: { hs: 0.36e-4, rt: 60e-4, op: 0.1, w: 1, mmr: 0.025 },
};
/** Orderly's collateral weight for ETH and WBTC: 0.8, less on size. */
export const weight = (usd) => Math.min(0.8, 1.2 / (1 + 7e-6 * Math.pow(usd, 0.8)));

/** Funding payments, each with the price at it and the highest price since the one before. */
export function stepsOf({ funding, hourly, daily }) {
  const cut = Math.floor(hourly[0][0] / DAY) * DAY + DAY, bars = daily.filter((b) => b[0] < cut).map((b) => [...b, DAY]);
  const from = bars.length ? bars[bars.length - 1][0] + DAY : 0;
  bars.push(...hourly.filter((b) => b[0] >= from).map((b) => [...b, 3600]));           // [t, open, high, close, seconds]
  const out = [];
  let k = 0, prev = 0;
  for (const [ms, r] of funding) {
    const t = Math.round(ms / 1000);
    while (k < bars.length - 1 && bars[k + 1][0] <= t) k++;
    const b = bars[k];
    if (t < b[0]) continue;
    const p = b[1] + (b[3] - b[1]) * Math.min(1, (t - b[0]) / b[4]);
    let hi = p;
    if (prev) for (let j = k; j >= 0 && bars[j][0] + bars[j][4] > prev; j--) if (bars[j][0] < t) hi = Math.max(hi, bars[j][2]);
    out.push({ t, r, p, hi });
    prev = t;
  }
  return out;
}

const finish = (eq, K, S, i0, i1, c, ev) => {
  const d = (S[i1].t - S[i0].t) / DAY;
  // `err`: the hedge must cancel price exactly, so what's left is funding less costs
  return { net: ((eq / K - 1) * 365) / d, gross: ((c.fund / K) * 365) / d, err: eq - (K + c.fund - c.swap - c.perp - c.gas - c.conv), c, ev };
};

/**
 * The coin IS the collateral on Orderly. A losing short is charged to the USDC balance at once: any account may settle it.
 * `rule` null = never touched. { buyBack, sellAt }: at each funding payment, once USDC is under −sellAt, sell enough coin to
 * bring it to 0; once USDC is over buyBack × the coin's value, spend it all on coin. The short always moves by the same amount.
 */
export function onPlatform(S, coin, i0, i1, K, { rule = { buyBack: 0.15, sellAt: 7000 } } = {}) {
  const P = COSTS[coin], half = P.rt / 2, pf = TAKER + P.hs, g = 2 * P.op + P.w, start = K - 2 * P.op;
  const c = { swap: start * half, perp: 0, gas: 2 * P.op, conv: 0, fund: 0 }, ev = { forced: 0, buys: 0, sells: 0, turnover: 0, size: 0, maxLtv: 0, minUsdc: 0, liq: 0 }, log = [];
  let last = S[i0].p, q = (start * (1 - half)) / last, usdc = 0;
  const fee = (n) => { c.perp += n * pf; usdc -= n * pf; };
  const moved = (t, what, usd) => { ev.turnover += usd; log.push([new Date(t * 1000).toISOString().slice(0, 10), what, Math.round(usd), Math.round(last)]); };
  fee(q * last);
  const sell = (t, h, what) => { const usd = -usdc, sold = usd / (1 - h); q -= sold / last; usdc = 0; fee(sold); moved(t, what, sold); return sold * h; };
  for (let i = i0 + 1; i <= i1; i++) {
    const { t, p, hi, r } = S[i];
    const worst = usdc + q * (last - hi), value = q * hi * weight(q * hi), ltv = Math.max(0, -worst) / value;
    ev.maxLtv = Math.max(ev.maxLtv, ltv); ev.minUsdc = Math.min(ev.minUsdc, worst);
    if ((value + worst) / (q * hi) < P.mmr) ev.liq++;
    usdc += q * (last - p); last = p;
    const f = r * q * p; usdc += f; c.fund += f; ev.size += (q * p) / K / (i1 - i0);
    if (ltv >= 0.95 || worst <= -11000) { if (usdc < 0) c.conv += sell(t, 0.035, "forced"); ev.forced++; }
    else if (rule && usdc < -rule.sellAt) { c.gas += g; usdc -= g; c.swap += sell(t, half, "sell"); ev.sells++; }
    else if (rule && usdc > rule.buyBack * q * p && usdc > 100 + 20 * P.op) {
      const n = usdc - g, got = n * (1 - half); c.gas += g; c.swap += n * half; usdc = 0; q += got / p; fee(got); moved(t, "buy", got); ev.buys++;
    }
  }
  fee(q * last); c.swap += q * last * half; c.gas += P.op + P.w;
  return { ...finish(q * last * (1 - half) + usdc - P.op - P.w, K, S, i0, i1, c, ev), log };
}

/** The coin held elsewhere, with an idle USDC buffer on Orderly = `m` × its value. NVDA is only adjusted on weekdays, 16:00 UTC. */
export function offPlatform(S, coin, i0, i1, K, m) {
  const P = COSTS[coin], half = P.rt / 2, pf = TAKER + P.hs, start = K - 2 * P.op, n0 = start / (1 + m);
  const c = { swap: n0 * half, perp: 0, gas: 2 * P.op, conv: 0, fund: 0 }, ev = { moves: 0, liq: 0, minMargin: 9 };
  let last = S[i0].p, q = (n0 * (1 - half)) / last, u = start - n0;
  const fee = (n) => { c.perp += n * pf; u -= n * pf; };
  fee(q * last);
  for (let i = i0 + 1; i <= i1; i++) {
    const { p, hi, t, r } = S[i], margin = (u + q * (last - hi)) / (q * hi), at = new Date(t * 1000);
    ev.minMargin = Math.min(ev.minMargin, margin);
    if (margin < P.mmr) { const x = 0.012 * q * hi; c.conv += x; u -= x; ev.liq++; }
    u += q * (last - p); last = p;
    const f = r * q * p; u += f; c.fund += f;
    const open = coin === "NVDA" ? at.getUTCDay() >= 1 && at.getUTCDay() <= 5 && at.getUTCHours() === 16 : at.getUTCHours() === 0;
    const now = u / (q * p);
    if (!open || (now >= 0.6 * m && now <= 1.8 * m)) continue;
    c.gas += P.op + P.w; u -= P.op + P.w; ev.moves++;
    const x = (u + q * p) / (1 + m) - q * p, got = x < 0 ? -x : x * (1 - half);
    c.swap += Math.abs(x) * half; q += (x < 0 ? -got : got) / p; u -= x < 0 ? x * (1 - half) : x; fee(got);
  }
  fee(q * last); c.swap += q * last * half; c.gas += P.op + P.w;
  return finish(q * last * (1 - half) + u - P.op - P.w, K, S, i0, i1, c, ev);
}

/** f(from, to) for every hold of `days`, one starting each day. */
export function rolling(S, days, f) {
  const out = [];
  for (let i = 0, j = 0, next = 0; i < S.length; i++) {
    if (S[i].t < next) continue;
    next = S[i].t + DAY - 60;
    while (j < S.length && S[j].t < S[i].t + days * DAY) j++;
    if (j >= S.length) break;
    out.push(f(i, j));
  }
  return out;
}

async function fetchAll(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const end = Date.now(), sec = Math.floor(end / 1000);
  let slot = 0;
  const get = async (url, ok) => {                                                       // ~7 a second: Orderly allows 10
    for (let i = 0; i < 4; i++) {
      const wait = Math.max(0, slot - Date.now()); slot = Math.max(slot, Date.now()) + 140;
      await new Promise((r) => setTimeout(r, wait));
      const j = await fetch(`https://api-evm.orderly.org${url}`, { signal: AbortSignal.timeout(12000) }).then((r) => r.json()).catch(() => null);
      if (j && ok(j)) return j;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
    throw new Error(`unread: ${url}`);
  };
  await Promise.all(COINS.map(async (coin) => {
    const sym = `PERP_${coin}_USDC`, funding = [];
    for (let page = 1; ; page++) {
      const { data } = await get(`/v1/public/funding_rate_history?symbol=${sym}&start_t=${end - 430 * DAY * 1000}&end_t=${end}&page=${page}&size=500`, (j) => j.success);
      funding.push(...data.rows.map((r) => [r.funding_rate_timestamp, Number(r.funding_rate)]));
      if (!data.rows.length || funding.length >= data.meta.total) break;
    }
    const bars = async (res, days) => { const j = await get(`/tv/history?symbol=${sym}&resolution=${res}&from=${sec - days * DAY}&to=${sec}`, (x) => x.s === "ok"); return j.t.map((t, i) => [t, +j.o[i], +j.h[i], +j.c[i]]); };
    const doc = { funding: funding.sort((a, b) => a[0] - b[0]), hourly: await bars(60, 160), daily: await bars("1D", 420) };
    fs.writeFileSync(path.join(dir, `${coin}.json`), JSON.stringify(doc));
    console.log(coin, doc.funding.length, "payments,", doc.hourly.length, "hourly and", doc.daily.length, "daily bars");
  }));
}

const pct = (x) => `${(x * 100).toFixed(1)}%`;
const at = (a, x) => [...a].sort((m, n) => m - n)[Math.min(a.length - 1, Math.floor(x * a.length))];

function report(dir) {
  const hurdle90 = ((Math.pow(1 + HURDLE, 90 / 365) - 1) * 365) / 90, K = 10_000, S = {};
  for (const coin of COINS) {
    const s = (S[coin] = stepsOf(JSON.parse(fs.readFileSync(path.join(dir, `${coin}.json`), "utf8"))));
    const days = (s[s.length - 1].t - s[0].t) / DAY;
    console.log(coin, `${days.toFixed(0)} days, funding before costs ${pct((s.reduce((x, y) => x + y.r, 0) / days) * 365)} a year`);
  }
  const line = (name, s, f) => {
    const all = f(0, s.length - 1), w = rolling(s, 90, f), n = w.map((x) => x.net);
    console.log(name.padEnd(26), `year ${pct(all.net)}`, `| 90-day holds: middle ${pct(at(n, 0.5))}, worst tenth ${pct(at(n, 0.1))}, over the hurdle ${pct(n.filter((x) => x > hurdle90).length / n.length)} of ${n.length}, liquidated in ${w.filter((x) => x.ev.liq).length}`);
    if (Math.abs(all.err) > 1e-6) throw new Error(`${name}: the books don't balance`);
    return all;
  };
  console.log(`\n$${K}, hurdle ${pct(HURDLE)}`);
  line("BTC, collateral", S.BTC, (a, b) => onPlatform(S.BTC, "BTC", a, b, K));
  const managed = line("ETH, managed", S.ETH, (a, b) => onPlatform(S.ETH, "ETH", a, b, K));
  const left = line("ETH, left alone", S.ETH, (a, b) => onPlatform(S.ETH, "ETH", a, b, K, { rule: null }));
  for (const m of [0.25, 0.4, 0.6]) for (const coin of ["XAU", "NVDA"]) line(`${coin}, ${m * 100}% buffer`, S[coin], (a, b) => offPlatform(S[coin], coin, a, b, K, m));

  const E = S.ETH, z = E.length - 1, net = (a, b, rule) => onPlatform(E, "ETH", a, b, K, { rule }).net, RULE = { buyBack: 0.15, sellAt: 7000 };
  const perDollar = (r) => pct(r.gross / r.ev.size);
  console.log(`\nETH rule: ${managed.ev.buys} buys, ${managed.ev.sells} sells, $${managed.ev.turnover.toFixed(0)} of ETH traded (the short moved with it), average position ${managed.ev.size.toFixed(2)}x against ${left.ev.size.toFixed(2)}x left alone`);
  console.log(`funding per dollar held: ${perDollar(managed)} managed, ${perDollar(left)} left alone`);
  managed.log.forEach((l) => console.log("  ", l.join(" ")));
  console.log("half by half, managed / left alone:", [[0, z >> 1], [z >> 1, z]].map(([a, b]) => `${pct(net(a, b, RULE))} / ${pct(net(a, b, null))}`).join("   "));
  const gain = rolling(E, 90, (a, b) => net(a, b, RULE) - net(a, b, null));
  console.log(`90-day holds where the rule did better: ${gain.filter((x) => x > 0).length} of ${gain.length}, middle gain ${pct(at(gain, 0.5))}`);
  console.log("other thresholds, year (columns: sell at $3k / 5k / 7k / 9k)");
  for (const buyBack of [0.05, 0.1, 0.15, 0.2, 0.3, 0.5]) console.log("  buy back at", pct(buyBack), [3000, 5000, 7000, 9000].map((sellAt) => pct(net(0, z, { buyBack, sellAt }))).join("  "));
  for (const size of [10_000, 25_000, 50_000, 100_000]) { const r = onPlatform(E, "ETH", 0, z, size), h = rolling(E, 90, (a, b) => onPlatform(E, "ETH", a, b, size, { rule: null }).ev.forced > 0); console.log(`  $${size}: managed ${pct(r.net)}, ${r.ev.forced} forced; left alone, forced in ${h.filter(Boolean).length} of ${h.length} holds`); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, dir] = process.argv.slice(2);
  if (!dir || !["--fetch", "--run"].includes(mode)) { console.error("Usage: spotCarry.mjs --fetch <dir> | --run <dir>"); process.exit(2); }
  if (mode === "--fetch") await fetchAll(dir); else report(dir);
}
