// ── Server-side signal delivery — signals reach you when the app is CLOSED ────
// The proactive layer, off-device: an hourly cron computes the SAME signals the global
// ◆ SIGNALS bell shows (shared `buildSignals` from app/lib — one engine, zero drift) and
// DMs the single highest-conviction one to opted-in Telegram subscribers, throttled and
// deduped so it never spams. Opt-in via the bot `/signals on`. Requires TELEGRAM_TOKEN.
import { confluenceSignal, consensusBySymbol, classifyRegime, fundingStretched, readVerdict } from "./logic.mjs";
import { gatherStanceEntries } from "./grading.mjs";
import { buildSignals } from "../../app/lib/signals.mjs";
import { annualFundingPct } from "../../app/lib/funding.mjs";
import { orderlyGet, mapLimit, ORDERLY_CONCURRENCY, ORDERLY_GAP_MS } from "./orderlyGet.mjs";
import { fetchFourHourBars } from "../../app/lib/fourHourBars.mjs";
import { prevSnapshotUsable } from "../../app/lib/marketSnapshot.mjs";

const SIGNAL_SYMS = ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC", "PERP_ARB_USDC", "PERP_HYPE_USDC", "PERP_XRP_USDC", "PERP_DOGE_USDC"];

// Final EMA value over a close series (SMA-seeded). The levels traders actually watch —
// so a momentum signal can say "pulled back to the 4H EMA8 ($X), the retest of the trend"
// instead of just "it's trending". Null when there aren't enough candles.
function emaLast(vals, period) {
  if (!Array.isArray(vals) || vals.length < period) return null;
  const k = 2 / (period + 1);
  let ema = vals.slice(0, period).reduce((s, v) => s + v, 0) / period;
  for (let i = period; i < vals.length; i++) ema = vals[i] * k + ema * (1 - k);
  return ema;
}

// The MOMENTUM signal source. A trend read per core symbol, classified from 1h OHLC by
// the SAME classifyRegime that grades a caller's align edge — so "ride the trend" (a
// momentum setup) and "your align edge is WITH the trend" (the user's class) speak one
// language. Cached in KV so the /signals hot path only does a cheap read, not an OHLC
// fetch. Run on the hourly cron. Returns how many symbols were classified.
export async function snapshotTrendRegimes(env) {
  const KV = env.NEXUS_AGENT || env.LAB_STORE;
  const now = Math.floor(Date.now() / 1000);
  const from = now - 80 * 3600; // ~80 candles ≥ the 48-candle lookback
  let stored = 0;
  // Paced (≤ORDERLY_CONCURRENCY symbols in flight, 2 reads each): the old Promise.all put 14 Orderly
  // requests on the wire at once — over the 10 req/s per-IP public limit on its own.
  await mapLimit(SIGNAL_SYMS, ORDERLY_CONCURRENCY, async (sym) => {
    try {
      const d = await orderlyGet(`https://api-evm.orderly.org/tv/history?symbol=${sym}&resolution=60&from=${from}&to=${now}`);
      if (!d || d.s !== "ok" || !Array.isArray(d.t) || !d.t.length) return;
      const cd = { t: d.t, h: d.h, l: d.l, c: d.c };
      const reg = classifyRegime(cd, cd.t[cd.t.length - 1]);
      if (!reg) return;
      const bare = sym.replace("PERP_", "").replace("_USDC", "");
      // OI-confirmation: rising open interest in a trend = new money committing (real
      // conviction) vs flat/bleeding OI = a squeeze or exhaustion (fakeout risk). Compute
      // the ~hourly OI delta vs the PRIOR regime snapshot, using the brain's market:prev
      // OI reading (no extra fetch). Null on the first run until two snapshots accrue.
      // Only a fresh snapshot is "current" OI (marketSnapshot.mjs); a stale one gives no OI read.
      const prevMkt = JSON.parse((await KV.get(`market:prev:${sym}`)) || "null");
      const curOi = prevSnapshotUsable(prevMkt) ? (Number(prevMkt.oi) || null) : null;
      const priorReg = JSON.parse((await KV.get(`regime:${bare}`)) || "null");
      const oiChangePct = (priorReg?.oi && curOi) ? Number((((curOi - priorReg.oi) / priorReg.oi) * 100).toFixed(2)) : null;
      // 4H EMA8/EMA21 — the trend levels traders retest to. Orderly serves no 4H candles
      // (resolution 240 = "no_data"), so the bars are built from ~10 days of 1H (240 hourly →
      // 60 4H bars, ≥ the 84 hours EMA21 needs). One extra fetch per symbol, hourly. Rounded to
      // sensible precision for the price magnitude.
      let ema8 = null, ema21 = null;
      try {
        const { bars } = await fetchFourHourBars(sym, now - 240 * 3600, now, { getJson: (url) => orderlyGet(url) });
        if (bars.length >= 8) {
          const c4 = bars.map((b) => b.c);
          const r8 = emaLast(c4, 8), r21 = emaLast(c4, 21);
          const dp = c4[c4.length - 1] >= 1000 ? 0 : c4[c4.length - 1] >= 1 ? 2 : 5;
          ema8 = r8 != null ? Number(r8.toFixed(dp)) : null;
          ema21 = r21 != null ? Number(r21.toFixed(dp)) : null;
        }
      } catch { /* no levels this run */ }
      await KV.put(`regime:${bare}`, JSON.stringify({ trend: reg.trend, vol: reg.vol, movePct: reg.movePct, oi: curOi, oiChangePct, ema8, ema21, t: Date.now() }), { expirationTtl: 6 * 3600 });
      stored++;
    } catch { /* skip this symbol */ }
  });
  return stored;
}
const BROADCAST_KEY = "signals:broadcast";     // { id, ts } of the last DM'd signal
const MIN_BROADCAST_MS = 3 * 3600 * 1000;      // at most one push / 3h, however hot the tape

// The current funding + OI-divergence + confluence reads, classified by the SAME rules
// as the autonomous agent (confluenceSignal). Shared by the /signals route and delivery
// so the public API and the push can never disagree.
export async function computeSignalRows(env) {
  const KV = env.NEXUS_AGENT || env.LAB_STORE;
  // Market data in ONE request via the orderly-proxy (the SAME path the Briefing/tape use and
  // that works — cached, so the Worker makes zero direct Orderly calls), then look up each
  // symbol below. The old 7 parallel per-symbol api-evm fetches got rate-limited from the
  // Worker's IP → every row null → "no rows this tick" on The Board. Proxy-first, with a
  // per-symbol api-evm fallback so a proxy blip can never zero the whole board.
  const bySym = {};
  try {
    const all = await orderlyGet("https://orderly-proxy.stephenpatrick24.workers.dev", { tries: 1 });
    for (const m of (all?.data?.rows ?? [])) if (m?.symbol) bySym[m.symbol] = m;
  } catch { /* fall through to per-symbol below */ }
  // The per-symbol fallback is paced: it only runs when the proxy failed — i.e. exactly when we may
  // already be rate-limited, so a 7-wide burst would make it worse. No gap when the proxy covered
  // every symbol (no Orderly call is made, so pacing would only add latency to /signals).
  const needFetch = SIGNAL_SYMS.some((sym) => !bySym[sym]?.mark_price);
  const rows = await mapLimit(SIGNAL_SYMS, needFetch ? ORDERLY_CONCURRENCY : SIGNAL_SYMS.length, async (sym) => {
    try {
      let d = bySym[sym];
      if (!d || !d.mark_price) d = (await orderlyGet(`https://api-evm.orderly.org/v1/public/futures/${sym}`))?.data;
      if (!d || !d.mark_price) return null;
      const mark = Number(d.mark_price), funding = Number(d.last_funding_rate) || 0, oi = Number(d.open_interest) || 0;
      // The delta is "since the brain's last cycle" only when that snapshot is fresh (≤ 12 min,
      // marketSnapshot.mjs); a stale one would sell a days-old move as a 5-minute read.
      const stored = JSON.parse((await KV.get(`market:prev:${sym}`)) || "null");
      const prev = prevSnapshotUsable(stored) ? stored : null;
      const priceChange = prev?.price ? (mark - prev.price) / prev.price : 0;
      const oiChange = prev?.oi ? (oi - prev.oi) / prev.oi : 0;
      const sig = confluenceSignal({ fundingRate: funding, priceChange, oiChange, hasPrev: !!prev });
      const bare = sym.replace("PERP_", "").replace("_USDC", "");
      const reg = JSON.parse((await KV.get(`regime:${bare}`)) || "null"); // cached trend read
      // ── THE ONE VERDICT (Grok): the SAME funding-fade read the ticket + share card use,
      // computed once here so The Board speaks their language. The fade side = the funding
      // sign; FADE only when funding is STRETCHED vs its own p25–p75 range (pierce test on
      // oi:hist), else WATCH. Funding annualized (×1095) to match the ticket's %/yr.
      const histRaw = await KV.get(`oi:hist:${sym}`);
      const fs = histRaw ? (JSON.parse(histRaw) || []).map((h) => Number(h.funding)).filter(Number.isFinite) : [];
      const stretched = fundingStretched(fs);
      const fadeDir = funding > 0 ? "SHORT" : funding < 0 ? "LONG" : "NONE";
      const fundingAnnualPct = Number((annualFundingPct(funding) ?? 0).toFixed(2));
      const verdict = readVerdict(fadeDir, stretched, fundingAnnualPct); // FADE only if pierce AND |annual| ≥ floor
      return {
        symbol: bare,
        mark_price: mark, funding_rate_8h: funding, open_interest: oi,
        funding_annual_pct: fundingAnnualPct,
        fade_dir: fadeDir, verdict, stretched,
        price_change_pct: Number((priceChange * 100).toFixed(3)),
        oi_change_pct: Number((oiChange * 100).toFixed(3)),
        delta_fresh: !!prev, // false = no fresh baseline: the two deltas above are 0, not "no move"
        funding_signal: sig.fundingSignal, oi_signal: sig.oiSignal, confluence: sig.confluence,
        trend: reg?.trend ?? null, trend_move_pct: reg?.movePct ?? null, trend_oi_pct: reg?.oiChangePct ?? null,
        ema8_4h: reg?.ema8 ?? null, ema21_4h: reg?.ema21 ?? null,
      };
    } catch { return null; }
  }, { gapMs: needFetch ? ORDERLY_GAP_MS : 0 });
  return rows.filter(Boolean).sort(
    (a, b) => (b.confluence !== "NONE") - (a.confluence !== "NONE") || Math.abs(b.funding_rate_8h) - Math.abs(a.funding_rate_8h)
  );
}

// Cron: build signals, pick the single highest-conviction push-worthy one (a fade where
// signal+crowd agree, or a real signal-vs-callers divergence), and DM opted-in chats —
// only when it's genuinely NEW and outside the throttle. Best-effort + fail-soft.
// What the hourly Telegram push may send (2026-11-14, borst: "grade our in-house signals"): only a REGISTERED read
// acting on its paper wallet (signals.mjs kind READ), with its served stage line. It used to push the top funding
// fade / momentum row as "Nexus signal": rules nothing grades (the plain fade grades NOISE, worse than random).
// Same rule as the house caller: back on only for a read that clears. Pure.
/** The newest READ row (by its own time; ties keep list order). A row sent once is "unchanged" after (deliverSignals),
 *  so a week-long "cleared the bar" row goes out once and the next paper event takes over (clear-day rehearsal). */
export function pushPick(list, last = null) {
  let best = null, verdict = null;
  const sentAt = Number(last?.ts) || 0;
  for (const s of list || []) {
    if (!s || s.kind !== "READ") continue;
    if (!best || (Number(s.ts) || 0) > (Number(best.ts) || 0)) best = s;
    // A verdict (a clear, or a run judged: FAIL-day drill 2026-12-05) recorded since the last push goes out first, so a
    // paper open in the same hour can't bury it. Once pushed, it is older than the last push and waits like any row.
    if ((s.cleared || s.judged) && (Number(s.ts) || 0) > sentAt && (!verdict || (Number(s.ts) || 0) > (Number(verdict.ts) || 0))) verdict = s;
  }
  return verdict || best;
}
export function pushText(top) {
  const link = top.path ? `https://trade.nexustradinglabs.com${top.path}` : `https://trade.nexustradinglabs.com/lab?tab=${top.tab}`;
  return `◆ <b>Nexus · ${top.cleared ? "a read cleared the bar" : top.judged ? "a paper run finished its first 30 trades" : "a registered read acted"}</b>\n${top.title}\n${top.detail}\n${top.graded ? `<i>${top.graded}</i>\n` : ""}\n<a href="${link}">See the run →</a>\n<i>Paper trades, graded in public. Not advice. Send /signals off to stop.</i>`;
}

export async function deliverSignals(env, opts = {}) {
  const dryRun = !!opts.dryRun;
  const KV = env.NEXUS_AGENT || env.LAB_STORE;
  const last = JSON.parse((await KV.get(BROADCAST_KEY)) || "null") || { id: null, ts: 0 };
  const hasToken = !!env.TELEGRAM_TOKEN;

  const [signals, consensus, evRaw] = await Promise.all([
    computeSignalRows(env),
    (async () => { try { const { entries } = await gatherStanceEntries(env); return consensusBySymbol(entries); } catch { return null; } })(),
    KV.get("xray:events"),
  ]);
  // The bell's own composition (graded reads + their paper runs) when the worker hands it in; else no read rows.
  let built = null;
  if (typeof opts.bell === "function") { try { built = (await opts.bell())?.list ?? null; } catch { built = null; } }
  if (!built) built = buildSignals({ signals, consensus, xrayEvents: evRaw ? JSON.parse(evRaw) : [] });
  const top = pushPick(built, last);
  const subs = await KV.list({ prefix: "signals:sub:" });
  // Ops-visible diagnostic so `/signals/deliver-now` shows WHY it did or didn't fire.
  const diag = { hasToken, built: built.length, top: top ? { id: top.id, kind: top.kind, title: top.title } : null, subscribers: subs.keys.length, last, throttleMs: MIN_BROADCAST_MS };

  if (!hasToken) return { sent: 0, reason: "no_token", ...diag };
  if (!top) return { sent: 0, reason: "no_registered_read_acted", ...diag };
  if (top.id === last.id) return { sent: 0, reason: "unchanged", ...diag };
  if (Date.now() - (last.ts || 0) < MIN_BROADCAST_MS) return { sent: 0, reason: "throttled", wouldSend: top.id, ...diag };
  if (!subs.keys.length) { if (!dryRun) await KV.put(BROADCAST_KEY, JSON.stringify({ id: top.id, ts: Date.now() })); return { sent: 0, reason: "no_subscribers", wouldSend: top.id, ...diag }; }
  if (dryRun) return { sent: 0, reason: "dry_run", wouldSend: top.id, ...diag };

  const text = pushText(top);
  let sent = 0;
  for (const k of subs.keys) {
    const chatId = k.name.slice("signals:sub:".length);
    try {
      const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_TOKEN}/sendMessage`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
      });
      if (r.ok) sent++;
      else console.error(`[signals] send failed chat=${chatId} status=${r.status}`);
    } catch (e) { console.error(`[signals] send error chat=${chatId}: ${e.message}`); }
  }
  await KV.put(BROADCAST_KEY, JSON.stringify({ id: top.id, ts: Date.now() }));
  return { sent, id: top.id, ...diag };
}
