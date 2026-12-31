// ═══════════════════════════════════════════════════════════
// nexus-agent-brain — Multi-User Signal Engine
// Cron: every 5 minutes
// KV binding: NEXUS_AGENT
//
// Reads agent:users → collects every watched symbol → evaluates the
// proven funding + OI-divergence confluence signal ONCE per symbol →
// writes agent:signal:{address} for each active user.
//
// Signal logic ported from the validated single-user bot (Handoff 012):
//   Rule 1 (funding extreme, mean-revert): rate > +thr → SHORT, < -thr → LONG
//   Rule 2 (OI divergence):
//     price↑ + OI↓ → SHORT      price↓ + OI↑ → LONG    (fade weakening)
//     price↑ + OI↑ → LONG       price↓ + OI↓ → SHORT   (follow strong)
//   Entry: BOTH rules must agree (confluence). Single signal = no trade.
// ═══════════════════════════════════════════════════════════

import { orderlyGet } from "../nexus-lab-api/orderlyGet.mjs";
import { periodsFromInfo } from "../../app/lib/funding.mjs";
import { deriveSignal, computeRegime, atrPct, oiSnapshotDue, signalSourceT, prevSnapshotUsable, candleFetchDue, quietReason, countsAsUnread, heldBack } from "./logic.mjs";
import { basisFadeFromHistory, basisDeviationFromHistory } from "../../app/lib/basisFade.mjs";
import { basisCvdConfirm, basisSmartConfirm, basisLiqConfirm } from "../../app/lib/basisStack.mjs";
import { FLOW_MAP_PERPS, HOLDOUT_PERPS } from "../../app/lib/recordedUniverse.mjs";
import { levelReclaimLive, levelReclaimRefusal } from "../../app/lib/levelReclaim.mjs";
import { oiDiv4hLive, oiDiv4hRefusal } from "../../app/lib/oiDivReversal.mjs";
import { engineOpenTrades, usesYardstick, yardstickSignal } from "../../app/lib/yardstickBots.mjs";
import { OVERLAP_PAIRS } from "../../app/lib/overlapPairs.mjs";
import { REGISTERED_READS } from "../../app/lib/readPipeline.mjs";
import { registeredReadLive, registeredReadRefusal, coinsFor, GROUP_READS, READ_SERIES, seriesFor, REGISTERED_READ_MODE } from "../nexus-lab-api/registeredReadLive.mjs";
import { historyReader } from "../nexus-lab-api/histArchive.mjs";
import { BASKET_COINS } from "../nexus-lab-api/relativeReversal.mjs";
import { BASIS_GROUP_COINS, BASIS_GROUP_READS } from "../nexus-lab-api/basisRelativeFade.mjs";
import { parseLiveLift, liveLifted, LIVE_LIFT_VAR } from "../../app/lib/liveLift.mjs";

// The markets we ALWAYS record oi:hist for. ⚠️ Keep this in step with
// VALIDATE_UNIVERSE in nexus-lab-api/strategies.mjs — a symbol the walk-forward asks
// about but the brain never records can NEVER mature, which is exactly how 3 of the 6
// validate markets sat permanently at 0 days of coverage.
const OI_CORE_SYMBOLS = [
  "PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC",
  "PERP_BNB_USDC", "PERP_XRP_USDC", "PERP_LINK_USDC",
];

const ORDERLY_API = "https://api-evm.orderly.org";

// The scorecard universe — the coins /intel/axis-backtest grades. We log + backfill candle:hist
// for ALL of them (market data, every tick, zero active agents needed) so D0_candle can grade
// across the board the moment the backfill seeds them, not just BTC/ETH/SOL. Keep in sync with
// the COINS list in nexus-lab-api /intel/axis-backtest.
const HARNESS_SYMBOLS = ["PERP_BTC_USDC", "PERP_ETH_USDC", "PERP_SOL_USDC", "PERP_XRP_USDC", "PERP_DOGE_USDC", "PERP_BNB_USDC", "PERP_ARB_USDC", "PERP_AVAX_USDC", "PERP_LINK_USDC", "PERP_HYPE_USDC", "PERP_SUI_USDC", "PERP_WLD_USDC"];

// Orderly sits behind Cloudflare bot-management, which intermittently serves an HTML
// 403 challenge to header-light Worker fetches — which would starve the brain of the
// market data it needs to emit signals. Realistic browser headers clear it; a bounded
// retry rides out a transient one. One implementation with lab-api (orderlyGet.mjs, tested): a JSON 429 and an HTML challenge are
// retried with backoff + jitter and logged `[orderly] RATE LIMITED`; the final failure THROWS.
// Before, a JSON 429 came back as data: callers crashed on `data.data.…` (tick lost, unlogged) or
// fell back to defaults. Other JSON error bodies still come back as data, as they did.
const orderlyPublicGet = (url) => orderlyGet(url, { httpErrors: "return" });

export default {
  async scheduled(event, env) {
    let completed = false; // the heartbeat is stamped only for a run that got through (no fatal error)
    const periodsOf = fundingPeriodsOnce(); // one read per run, made only when a row is due
    try {
      // Core OI history is MARKET DATA, not a per-user artifact — record it every
      // tick BEFORE any early return, so the CONFLUENCE backtest series keeps
      // maturing even when zero agents are active (the "no active users" returns
      // below used to strand it → history only grew while someone was trading).
      // Idempotent within a tick: recordOiSnapshot's 55-min gate no-ops the repeat
      // call for watchlist symbols further down.
      await recordOiForSymbols(OI_CORE_SYMBOLS, env, periodsOf);
      // The holdout coins (app/lib/recordedUniverse.mjs): hourly price + OI and candles so the
      // scoreboard's separate holdout line can grade the basis read on them. RECORDING ONLY — no
      // signal path reads these lists; nothing trades them unless a user picks one in the Lab.
      await recordOiForSymbols(HOLDOUT_PERPS, env, periodsOf);
      // The rest of the scorecard universe (2026-10-16). The scoreboard prices every graded event off
      // oi:hist, and only the six core markets were recorded unconditionally: DOGE/AVAX/HYPE/ARB/WLD/SUI
      // had history only while someone watchlisted them (ARB stopped Sept 20, WLD Oct 13, SUI began
      // Oct 4), so events there went ungraded. RECORDING ONLY — same rows, nothing reads them to trade.
      await recordOiForSymbols(HARNESS_SYMBOLS.filter((s) => !OI_CORE_SYMBOLS.includes(s)), env, periodsOf);
      // Gold, NVDA, NAS100 and SPX500, for the Flow map alone (recordedUniverse.mjs). Last, so a slow read never delays a graded coin's row.
      await recordOiForSymbols(FLOW_MAP_PERPS, env, periodsOf);
      // Real OHLC+volume candles (from Orderly's own tv/history) — the SAME market-
      // data-not-per-user rationale as OI above, so it matures with zero active
      // agents. Unlocks true VWAP/ATR + rs_rank quartiles for the harness and the
      // futures-volume-rotation read. Hourly-gated + one-shot backfilled to ~90d, so the
      // whole SCORECARD universe (the coins /intel/axis-backtest grades) has depth NOW.
      await recordCandlesForSymbols([...HARNESS_SYMBOLS, ...HOLDOUT_PERPS.filter((s) => !HARNESS_SYMBOLS.includes(s))], env);

      const usersRaw = await env.NEXUS_AGENT.get("agent:users");
      if (!usersRaw) { console.log("[brain] no active users"); completed = true; return; }
      const users = JSON.parse(usersRaw);
      if (users.length === 0) { console.log("[brain] no active users"); completed = true; return; }

      console.log(`[brain] processing ${users.length} active user(s)`);

      // Load each active user's config up front.
      const userConfigs = {};
      const positions = {}; // every agent's position now, by wallet: what the family-agreement bot counts (yardstickBots.mjs)
      const symbolSet = new Set(); // every symbol any active user watches
      const oiSymbols = new Set(OI_CORE_SYMBOLS); // core + all watchlists
      for (const address of users) {
        const configRaw = await env.NEXUS_AGENT.get(`agent:config:${address}`);
        const stateRaw = await env.NEXUS_AGENT.get(`agent:state:${address}`);
        if (!configRaw || !stateRaw) continue;
        const config = JSON.parse(configRaw);
        const state = JSON.parse(stateRaw);
        positions[address.toLowerCase()] = state.current_position || null;
        for (const sym of config.symbols || []) oiSymbols.add(sym); // record OI regardless of position
        if (!state.active || state.current_position) continue;
        userConfigs[address] = { config, state };
        for (const sym of config.symbols || []) symbolSet.add(sym);
      }

      // Accumulate OI + candle history independent of the (flat-only) signal path.
      await recordOiForSymbols(oiSymbols, env, periodsOf);
      await recordCandlesForSymbols(oiSymbols, env);

      // Evaluate each unique symbol exactly once this cycle → RAW market deltas.
      // Strategy interpretation (mode/thresholds) is applied PER USER below, so a
      // symbol is still fetched once but each user gets their own signal from it.
      // Only compute the funding percentile if some active user opted into the filter.
      const needFundingPct = Object.values(userConfigs).some(({ config }) => (config.fundingPercentileMin ?? 0) > 0);
      // Only fetch candles for ATR when some active user opted into the volatility gate.
      const needVol = Object.values(userConfigs).some(({ config }) => (config.minVolAtrPct ?? 0) > 0 || (config.maxVolAtrPct ?? 0) > 0);
      // Only read basis:hist when somebody is actually trading BASIS_FADE — one KV get
      // per symbol, and zero cost for every other agent.
      const needBasis = Object.values(userConfigs).some(({ config }) => config.signalMode === "BASIS_FADE");
      // The basis×CVD stack gate reads cvd:hist + oi:hist too — only when someone opted in.
      const needBasisCvd = Object.values(userConfigs).some(({ config }) => config.signalMode === "BASIS_FADE" && config.basisConfirm === "CVD");
      const needBasisSmart = Object.values(userConfigs).some(({ config }) => config.signalMode === "BASIS_FADE" && config.basisConfirm === "SMART");
      const needBasisLiq = Object.values(userConfigs).some(({ config }) => config.signalMode === "BASIS_FADE" && config.basisConfirm === "LIQ");
      // STAGED (off): the two-sided basis read (basisAnchor "MEAN" → basis_dev / basis_dev_x_cvd).
      // Computed ONLY when the worker var BASIS_TWO_SIDED_LIVE = "true" (commented out in
      // wrangler.toml). Off ⇒ a MEAN config gets no basisDev* fields and sits out with the reason.
      const twoSidedLive = env.BASIS_TWO_SIDED_LIVE === "true";
      const needBasisDev = twoSidedLive && Object.values(userConfigs).some(({ config }) => config.signalMode === "BASIS_FADE" && config.basisAnchor === "MEAN");
      const needBasisDevCvd = needBasisDev && Object.values(userConfigs).some(({ config }) => config.signalMode === "BASIS_FADE" && config.basisAnchor === "MEAN" && config.basisConfirm === "CVD");
      // STAGED (off): the level_reclaim read (pipeline-if-then.md, Edge). Computed ONLY when the
      // worker var LEVEL_RECLAIM_LIVE = "true" (commented out in wrangler.toml) AND a PAPER config
      // trades it. Off ⇒ a LEVEL_RECLAIM config gets no levelReclaim* fields and sits out.
      const levelLive = env.LEVEL_RECLAIM_LIVE === "true";
      // The one-wallet live lift (app/lib/liveLift.mjs, build #3 of the live plan): EMPTY in wrangler.toml = disarmed,
      // so every non-PAPER level_reclaim config is still refused.
      const lifts = parseLiveLift(env[LIVE_LIFT_VAR]);
      const liftOf = (address, config) => liveLifted(config, address, lifts);
      const needLevel = levelLive && Object.entries(userConfigs).some(([address, { config }]) => config.signalMode === "LEVEL_RECLAIM" && !levelReclaimRefusal(config, { liveLift: liftOf(address, config) }));
      // The oi_div_reversal_4h read (on paper since 2026-11-13): computed ONLY when worker var OI_DIV_4H_LIVE = "true"
      // AND a PAPER config trades it. Off ⇒ an OI_DIV_4H config gets no oiDiv4h* fields and sits out.
      const oiDivLive = env.OI_DIV_4H_LIVE === "true";
      const needOiDiv4h = oiDivLive && Object.values(userConfigs).some(({ config }) => config.signalMode === "OI_DIV_4H" && !oiDiv4hRefusal(config));
      const rawBySymbol = {};
      for (const symbol of symbolSet) {
        try {
          rawBySymbol[symbol] = await evaluateSymbol(symbol, env, needFundingPct, needVol, needBasis, needBasisCvd, needBasisSmart, needBasisLiq, { dev: needBasisDev, devCvd: needBasisDevCvd }, needLevel, needOiDiv4h);
        } catch (e) {
          console.error(`[brain] ${symbol} eval error:`, e.message);
        }
      }

      // ── Any registered read, on paper (house paper runs, borst 2026-11-17) ─────────────────────────
      // Computed ONLY when worker var REGISTERED_READ_PAPER = "true" AND a PAPER config names the read
      // (registeredReadRefusal). Each read runs ONCE a tick on the series this tick already appended, for every
      // watched coin + BTC (its context) + the 11 main-card coins when a read needs the group (relative_reversal, xs_regime_momo,
      // `coinsFor`), through the scoreboard's own generator. Off ⇒ no raw.registeredReads ⇒ those configs sit out and
      // say so.
      const readsInUse = env.REGISTERED_READ_PAPER === "true"
        ? [...new Set(Object.values(userConfigs).filter(({ config }) => config.signalMode === REGISTERED_READ_MODE && !registeredReadRefusal(config)).map(({ config }) => config.read))]
        : [];
      if (readsInUse.length) {
        const t0 = Date.now();
        const bareOf = (sym) => String(sym).replace(/^PERP_/, "").replace(/_USDC$/, "");
        const coins = coinsFor(readsInUse, [...symbolSet].map(bareOf));
        // Archive + window, the scoreboard's own history (histArchive.mjs): a cooldown chain (smart_consensus_2x) still
        // depends on where its series starts months later, so a shorter window here would trade other hours than the grade.
        const readHistory = historyReader(env.NEXUS_AGENT);
        const sets = [];
        for (const coin of coins) {
          const cs = { coin };
          for (const k of new Set(readsInUse.flatMap(seriesFor))) {
            try { cs[k] = await readHistory(READ_SERIES[k](coin)); }
            catch (e) { console.error(`[brain] ${coin} ${k} read failed:`, e.message); cs[k] = null; }
          }
          sets.push(cs);
        }
        for (const read of readsInUse) {
          // a coin whose series couldn't be read sits out with the reason (never run on a partial set); only the series THIS
          // read needs count, so a failed OKX read touches no other read
          const unreadCoins = new Set(sets.filter((cs) => seriesFor(read).some((k) => cs[k] === null)).map((cs) => cs.coin));
          const readable = sets.filter((cs) => !unreadCoins.has(cs.coin));
          // a group read needs all 11 coins' history read this tick, or it sits out (never a median of fewer)
          const basketUnread = BASKET_COINS.filter((c) => unreadCoins.has(c));
          // the basis group (basis_relative_fade) the same way: all nine basis coins read this tick, or it sits out
          const basisUnread = BASIS_GROUP_COINS.filter((c) => unreadCoins.has(c));
          let byCoin = {};
          try { byCoin = registeredReadLive(read, readable); }
          catch (e) { console.error(`[brain] ${read} failed:`, e.message); }
          for (const symbol of symbolSet) {
            if (!rawBySymbol[symbol]) continue;
            const coin = bareOf(symbol);
            const v = unreadCoins.has(coin) || (coin !== "BTC" && unreadCoins.has("BTC") && read === "btc_lead_lag")
              ? { side: null, t: null, reason: "history read failed" }
              : GROUP_READS.includes(read) && basketUnread.length
              ? { side: null, t: null, reason: `11-coin basket history read failed (${basketUnread.join(", ")})` }
              : BASIS_GROUP_READS.includes(read) && basisUnread.length
              ? { side: null, t: null, reason: `9-coin basis history read failed (${basisUnread.join(", ")})` }
              : byCoin[coin] || { side: null, t: null, reason: `${read} not computed` };
            rawBySymbol[symbol].registeredReads = { ...(rawBySymbol[symbol].registeredReads || {}), [read]: v };
          }
        }
        console.log(`[brain] registered reads ${readsInUse.join(",")} on ${sets.length} coins in ${Date.now() - t0} ms`);
      }

      // Market-wide regime — computed once per tick, only if someone opted in.
      // Gates entries that fight a strong tape for users with respectRegime on.
      let regime = null;
      if (Object.values(userConfigs).some(({ config }) => config.respectRegime)) {
        try {
          const j = await orderlyPublicGet(`${ORDERLY_API}/v1/public/futures`);
          regime = computeRegime(j?.data?.rows || []);
          console.log(`[brain] regime: ${regime ? `${regime.label} (${regime.score})` : "n/a"}`);
        } catch (e) { console.error("[brain] regime fetch error:", e.message); }
      }

      // Smart-money consensus — one KV read per tick, only if someone opted in.
      // Written by lab-api's Smart Money board build (shared NEXUS_AGENT namespace);
      // absent/stale → the gate no-ops (fail-safe). Keyed by bare coin.
      let smartConsensus = null;
      if (Object.values(userConfigs).some(({ config }) => config.respectSmartMoney)) {
        try { const c = await env.NEXUS_AGENT.get("sm:consensus"); smartConsensus = c ? JSON.parse(c) : null; }
        catch (e) { console.error("[brain] consensus fetch error:", e.message); }
      }

      // Assign the best qualifying signal to each user from their watchlist,
      // honoring THEIR strategy config (signalMode + thresholds).
      const engineOpen = engineOpenTrades(positions, REGISTERED_READS);
      for (const [address, { config }] of Object.entries(userConfigs)) {
        try {
          // The coin flip and the family-agreement bot (open observatory step 3): no market read of their own.
          if (usesYardstick(config)) {
            const now = Date.now();
            const y = yardstickSignal({ address, config, open: engineOpen, pairs: OVERLAP_PAIRS, now });
            const raw = rawBySymbol[y.symbol];
            await env.NEXUS_AGENT.put(`agent:signal:${address}`, JSON.stringify({ ...y, funding: raw?.fundingRate ?? 0, oi: raw?.oi ?? 0, price: raw?.price ?? 0, timestamp: now, user: address }));
            console.log(`[brain] ${address.slice(0, 10)} → ${y.symbol || "none"} ${y.direction} (${y.reason})`);
            continue;
          }
          let best = { symbol: null, direction: "NONE", funding: 0, oi: 0, confidence: 0, price: 0, reason: "no signal" };
          const quiet = []; // each market's sit-out reason, for the no-signal summary (logic.mjs quietReason)
          const held = []; // trades its rule asked for and one of its own filters held back (the skip log)
          let unread = 0;
          for (const sym of config.symbols || []) {
            const raw = rawBySymbol[sym];
            if (!raw) { if (countsAsUnread(sym)) unread++; continue; }
            const coin = sym.replace("PERP_", "").replace("_USDC", "");
            const cons = (config.respectSmartMoney && smartConsensus) ? smartConsensus[coin] : null;
            const sig = deriveSignal(raw, config, config.respectRegime ? regime : null, cons, { liveLift: liftOf(address, config) });
            if (sig.direction === "NONE") quiet.push(sig.reason);
            if (sig.gate) held.push({ symbol: sym, gate: sig.gate });
            if (sig.direction !== "NONE" && sig.confidence > best.confidence) {
              best = { symbol: sym, direction: sig.direction, funding: raw.fundingRate, oi: raw.oi, price: raw.price, confidence: sig.confidence, reason: sig.reason, sourceT: signalSourceT(raw, config) };
            }
          }
          if (!best.symbol) best.reason = quietReason(quiet, unread);
          const signalData = { ...best, timestamp: Date.now(), user: address, ...(held.length ? { skipped: heldBack(held) } : {}) };
          // The brain ONLY owns agent:signal. It must never write agent:state —
          // that key is single-writer-owned by the exec Worker (risk counters,
          // daily reset, position). Writing state here previously raced with the
          // exec's 1-min cycle and clobbered trades_today / daily resets. The UI's
          // "last signal" is now sourced from agent:signal (merged by lab-api).
          await env.NEXUS_AGENT.put(`agent:signal:${address}`, JSON.stringify(signalData));
          console.log(`[brain] ${address.slice(0, 10)} → ${best.symbol || "none"} ${best.direction} conf=${best.confidence}% (${best.reason})`);
        } catch (e) {
          console.error(`[brain] assign error for ${address.slice(0, 10)}:`, e.message);
        }
      }
      completed = true;
    } catch (e) {
      console.error("[brain] fatal error:", e.message);
    } finally {
      // Liveness heartbeat — stamps every COMPLETED run regardless of whether any signals were
      // emitted (e.g. all active users hold open positions, so the brain correctly emits nothing).
      // A run that died on a fatal error doesn't stamp, so the ops monitor's "brain down" alert sees a
      // brain that crashes every tick (it used to stamp in `finally` regardless).
      if (completed) { try { await env.NEXUS_AGENT.put("ops:brain:heartbeat", String(Date.now())); } catch { /* best-effort heartbeat */ } }
    }
  },
};

// Fetch one symbol's market data and compute RAW deltas vs last cycle.
// No strategy interpretation here — deriveSignal() applies each user's mode +
// thresholds. `market:prev:{symbol}` is stored so price/OI deltas are real.
async function evaluateSymbol(symbol, env, computeFundingPct = false, computeVol = false, computeBasis = false, computeBasisCvd = false, computeBasisSmart = false, computeBasisLiq = false, twoSided = { dev: false, devCvd: false }, computeLevel = false, computeOiDiv4h = false) {
  const json = await orderlyPublicGet(`${ORDERLY_API}/v1/public/futures/${symbol}`);
  const d = json.data;

  const markPrice = parseFloat(d.mark_price);
  const fundingRate = parseFloat(d.last_funding_rate) || 0;
  const openInterest = parseFloat(d.open_interest) || 0;

  // Recent ATR% for the opt-in volatility gate — one extra fetch, ONLY when a user
  // needs it (mirrors the fundingPct gating). Uses the SAME atrPct formula as the
  // backtest so the live gate matches the validated sim. Undefined on any failure →
  // the gate fail-opens (matches every other opt-in gate).
  let atrPctVal;
  if (computeVol) {
    try {
      const now = Math.floor(Date.now() / 1000);
      const th = await orderlyPublicGet(`${ORDERLY_API}/tv/history?symbol=${symbol}&resolution=60&from=${now - 24 * 3600}&to=${now}`);
      if (th && th.s === "ok" && Array.isArray(th.t) && th.t.length >= 5) {
        const candles = th.t.map((t, i) => ({ o: +th.o[i], h: +th.h[i], l: +th.l[i], c: +th.c[i] }));
        const a = atrPct(candles);
        if (Number.isFinite(a)) atrPctVal = a;
      }
    } catch { /* leave undefined → vol gate stays off for this tick */ }
  }

  // Funding percentile vs Orderly's history — only when a user's config needs it
  // (the fundingPercentileMin filter). Skipped otherwise to avoid extra fetches.
  let fundingPct;
  if (computeFundingPct) {
    try {
      const rates = [];
      for (let page = 1; page <= 2; page++) {
        const fd = await orderlyPublicGet(`${ORDERLY_API}/v1/public/funding_rate_history?symbol=${symbol}&page=${page}&size=100`);
        const rows = fd?.data?.rows || [];
        rates.push(...rows.map((x) => Number(x.funding_rate)).filter(Number.isFinite));
        if (rows.length < 100) break;
      }
      if (rates.length) {
        let atOrBelow = 0;
        for (const v of rates) if (v <= fundingRate) atOrBelow++;
        fundingPct = Math.round((atOrBelow / rates.length) * 100);
      }
    } catch { /* leave undefined → gate stays off for this tick */ }
  }

  // Prior snapshot for this symbol (set last cycle).
  const prevRaw = await env.NEXUS_AGENT.get(`market:prev:${symbol}`);
  const stored = prevRaw ? JSON.parse(prevRaw) : null;
  // A snapshot from more than ~2 cycles ago isn't "last cycle": no delta this tick (logic.mjs).
  const prev = prevSnapshotUsable(stored) ? stored : null;
  const priceChange = prev && prev.price ? (markPrice - prev.price) / prev.price : 0;
  const oiChange = prev && prev.oi ? (openInterest - prev.oi) / prev.oi : 0;

  // Update the snapshot for next cycle.
  await env.NEXUS_AGENT.put(`market:prev:${symbol}`, JSON.stringify({
    price: markPrice, oi: openInterest, timestamp: Date.now(),
  }));

  // ── Spot-perp BASIS (opt-in) ──────────────────────────────────────────────
  // lab-api's hourly flow cron records {t, basisPct} into basis:hist:{BARE} in THIS
  // same KV namespace, so the read is one KV get — no extra external fetch, no new
  // subrequest pressure on the 5-min tick. The verdict comes from the SHARED rule the
  // scoreboard grades with; if the series is thin or stale it returns null and
  // BASIS_FADE simply doesn't fire (never a silent fallback to funding/OI).
  let basis = null;
  let basisDev = null; // STAGED two-sided read — only when twoSided.dev (flag on + a MEAN config)
  if (computeBasis) {
    try {
      const bare = symbol.replace(/^PERP_/, "").replace(/_USDC$/, "");
      const raw = await env.NEXUS_AGENT.get(`basis:hist:${bare}`);
      const hist = raw ? JSON.parse(raw) : [];
      basis = basisFadeFromHistory(hist);
      if (twoSided.dev) basisDev = basisDeviationFromHistory(hist); // same KV read, no extra get
    } catch (e) {
      console.error(`[brain] ${symbol} basis read failed:`, e.message);
    }
  }

  // Two-sided × CVD (STAGED): the SAME shared CVD gate, joined on the two-sided read's hour/side
  // = the intersection axisbt's basis_dev_x_cvd grades. Failure ⇒ unconfirmed, never a pass.
  let basisDevCvd = null;
  if (twoSided.devCvd && basisDev && (basisDev.side === "LONG" || basisDev.side === "SHORT")) {
    try {
      const bare = symbol.replace(/^PERP_/, "").replace(/_USDC$/, "");
      const [cRaw, oRaw] = await Promise.all([
        env.NEXUS_AGENT.get(`cvd:hist:${bare}`),
        env.NEXUS_AGENT.get(`oi:hist:${symbol}`),
      ]);
      basisDevCvd = basisCvdConfirm({ basisT: basisDev.t, side: basisDev.side, cvdHist: cRaw ? JSON.parse(cRaw) : [], oiHist: oRaw ? JSON.parse(oRaw) : [] });
    } catch (e) {
      console.error(`[brain] ${symbol} two-sided basis×cvd read failed:`, e.message);
      basisDevCvd = { confirmed: false, cvdSide: null, reason: "CVD read failed" };
    }
  }

  // ── Basis × CVD stack (opt-in conditioner) ─────────────────────────────────
  // Only when the base read actually fired: is the CVD read in the SAME hour on the
  // SAME side? Shared rule (app/lib/basisStack.mjs) = the exact intersection axisbt's
  // basis_x_cvd grades. Two KV gets (cvd:hist from lab-api's flow cron, oi:hist that
  // this brain records) — no external fetch. Any failure ⇒ unconfirmed, never a pass.
  let basisCvd = null;
  if (computeBasisCvd && basis && (basis.side === "LONG" || basis.side === "SHORT")) {
    try {
      const bare = symbol.replace(/^PERP_/, "").replace(/_USDC$/, "");
      const [cRaw, oRaw] = await Promise.all([
        env.NEXUS_AGENT.get(`cvd:hist:${bare}`),
        env.NEXUS_AGENT.get(`oi:hist:${symbol}`),
      ]);
      basisCvd = basisCvdConfirm({ basisT: basis.t, side: basis.side, cvdHist: cRaw ? JSON.parse(cRaw) : [], oiHist: oRaw ? JSON.parse(oRaw) : [] });
    } catch (e) {
      console.error(`[brain] ${symbol} basis×cvd read failed:`, e.message);
      basisCvd = { confirmed: false, cvdSide: null, reason: "CVD read failed" };
    }
  }

  // ── Basis × smart money (opt-in conditioner) ───────────────────────────────
  // Same pattern: is lab-api's hourly smart-money lean (sm:hist, same KV) on the SAME
  // side in the SAME hour? = the intersection axisbt's basis_x_smart grades.
  let basisSmart = null;
  if (computeBasisSmart && basis && (basis.side === "LONG" || basis.side === "SHORT")) {
    try {
      const bare = symbol.replace(/^PERP_/, "").replace(/_USDC$/, "");
      const sRaw = await env.NEXUS_AGENT.get(`sm:hist:${bare}`);
      basisSmart = basisSmartConfirm({ basisT: basis.t, side: basis.side, smHist: sRaw ? JSON.parse(sRaw) : [] });
    } catch (e) {
      console.error(`[brain] ${symbol} basis×smart read failed:`, e.message);
      basisSmart = { confirmed: false, smartSide: null, reason: "smart-money read failed" };
    }
  }

  // ── Basis × liquidation flush (opt-in conditioner) ─────────────────────────
  // Same pattern: did a liquidation cascade in the SAME hour revert to the SAME side?
  // liq:hist is lab-api's hourly OKX snapshot (same KV) = axisbt's basis_x_liqflush.
  let basisLiq = null;
  if (computeBasisLiq && basis && (basis.side === "LONG" || basis.side === "SHORT")) {
    try {
      const bare = symbol.replace(/^PERP_/, "").replace(/_USDC$/, "");
      const lRaw = await env.NEXUS_AGENT.get(`liq:hist:${bare}`);
      basisLiq = basisLiqConfirm({ basisT: basis.t, side: basis.side, liqHist: lRaw ? JSON.parse(lRaw) : [] });
    } catch (e) {
      console.error(`[brain] ${symbol} basis×liq read failed:`, e.message);
      basisLiq = { confirmed: false, liqSide: null, reason: "liquidation read failed" };
    }
  }

  // ── level_reclaim (STAGED, off) ─────────────────────────────────────────────
  // The candle:hist this tick just appended (recordCandlesForSymbols runs first), read through the
  // SHARED rule the scoreboard grades with (app/lib/levelReclaim.mjs). A failed read sits out.
  let level = null;
  if (computeLevel) {
    try {
      const raw = await env.NEXUS_AGENT.get(`candle:hist:${symbol}`);
      level = levelReclaimLive(raw ? JSON.parse(raw) : []);
    } catch (e) {
      console.error(`[brain] ${symbol} level_reclaim read failed:`, e.message);
      level = { side: null, t: null, reason: "candle read failed" };
    }
  }

  // ── oi_div_reversal_4h (paper) ───────────────────────────────────────────────
  // The oi:hist this tick already appended (recordOiForSymbols runs first), read through the SHARED rule
  // the scoreboard grades with (app/lib/oiDivReversal.mjs). A failed read sits out.
  let oiDiv = null;
  if (computeOiDiv4h) {
    try {
      const raw = await env.NEXUS_AGENT.get(`oi:hist:${symbol}`);
      oiDiv = oiDiv4hLive(raw ? JSON.parse(raw) : []);
    } catch (e) {
      console.error(`[brain] ${symbol} oi_div_reversal_4h read failed:`, e.message);
      oiDiv = { side: null, t: null, reason: "OI history read failed" };
    }
  }

  return {
    symbol, price: markPrice, oi: openInterest, fundingRate, priceChange, oiChange, hasPrev: !!prev, fundingPct,
    ...(oiDiv ? { oiDiv4hSide: oiDiv.side, oiDiv4hReason: oiDiv.reason, oiDiv4hT: oiDiv.t } : {}),
    ...(level ? { levelReclaimSide: level.side, levelReclaimReason: level.reason, levelReclaimT: level.t } : {}),
    ...(basis ? { basisSide: basis.side, basisPct: basis.basisPct, basisThr: basis.thr, basisReason: basis.reason, basisT: basis.t } : {}),
    ...(basisCvd ? { basisCvdConfirmed: basisCvd.confirmed, basisCvdSide: basisCvd.cvdSide, basisCvdReason: basisCvd.reason } : {}),
    ...(basisSmart ? { basisSmartConfirmed: basisSmart.confirmed, basisSmartSide: basisSmart.smartSide, basisSmartReason: basisSmart.reason } : {}),
    ...(basisLiq ? { basisLiqConfirmed: basisLiq.confirmed, basisLiqSide: basisLiq.liqSide, basisLiqReason: basisLiq.reason } : {}),
    ...(basisDev ? { basisDevSide: basisDev.side, basisDevPct: basisDev.basisPct, basisDevThr: basisDev.thr, basisDevReason: basisDev.reason, basisDevT: basisDev.t } : {}),
    ...(basisDevCvd ? { basisDevCvdConfirmed: basisDevCvd.confirmed, basisDevCvdSide: basisDevCvd.cvdSide, basisDevCvdReason: basisDevCvd.reason } : {}),
    // Regime-conditioning inputs for the opt-in session/vol gates in deriveSignal.
    hourUtc: new Date().getUTCHours(),
    ...(atrPctVal !== undefined ? { atrPct: atrPctVal } : {}),
  };
}

// Snapshot hourly OI for a set of symbols, INDEPENDENT of the signal path (which
// only evaluates symbols for flat users). Orderly has no OI-history endpoint, so
// this accumulates our OWN series → CONFLUENCE becomes backtestable in a few weeks.
// Best-effort; never throws into the caller.
//
// Each row also carries `fp`, the market's funding period in hours at that moment (borst 2026-12-23): paper funding
// costs read it (app/lib/funding.mjs). One all-markets read per run that has a row due, about one an hour. If it fails
// the row is written without `fp`, as before: a price is never lost to it.
function fundingPeriodsOnce() {
  let read = null;
  return () => (read ??= orderlyPublicGet(`${ORDERLY_API}/v1/public/info`).then((d) => periodsFromInfo(d?.data?.rows))
    .catch((e) => { console.error("[brain] funding periods unread:", e.message); return {}; }));
}
async function recordOiForSymbols(symbols, env, periodsOf) {
  for (const symbol of symbols) {
    try {
      // Skip the network call entirely when this hour's point is already recorded —
      // the append was gated, the fetch wasn't, so most ticks paid for a discarded read.
      let hist = null;
      try { const raw = await env.NEXUS_AGENT.get(`oi:hist:${symbol}`); hist = raw ? JSON.parse(raw) : []; } catch { hist = null; }
      if (hist && !oiSnapshotDue(hist)) continue;
      const d = (await orderlyPublicGet(`${ORDERLY_API}/v1/public/futures/${symbol}`)).data;
      await recordOiSnapshot(symbol, env, {
        price: parseFloat(d.mark_price), oi: parseFloat(d.open_interest) || 0, funding: parseFloat(d.last_funding_rate) || 0,
        fp: (await periodsOf())[symbol],
      });
    } catch (e) { console.error(`[brain] oi snapshot ${symbol}:`, e.message); }
  }
}

// Append an hourly {t, price, oi, funding, fp?} point to oi:hist:{symbol}. The brain
// runs every ~5 min; `oiSnapshotDue` allows one row per hour bucket. Capped to ~90 days.
async function recordOiSnapshot(symbol, env, { price, oi, funding, fp }) {
  try {
    const key = `oi:hist:${symbol}`;
    const raw = await env.NEXUS_AGENT.get(key);
    const hist = raw ? JSON.parse(raw) : [];
    const now = Date.now();
    if (!oiSnapshotDue(hist, now)) return; // one row per hour bucket (logic.mjs)
    hist.push({ t: now, price, oi, funding, ...(fp > 0 ? { fp } : {}) });
    if (hist.length > 2200) hist.splice(0, hist.length - 2200); // ~90d hourly
    await env.NEXUS_AGENT.put(key, JSON.stringify(hist));
  } catch (e) {
    console.error(`[brain] oi-history ${symbol} failed:`, e.message);
  }
}

// Snapshot the last CLOSED hourly OHLC+volume candle for a set of symbols into our
// OWN series candle:hist:{symbol} = [{t,o,h,l,c,v}]. Sourced from Orderly's tv/history
// (real exchange OHLC + base volume), gated to one fetch per symbol per hour so it
// costs a subrequest only when a new candle is actually due. Best-effort; never throws.
async function recordCandlesForSymbols(symbols, env) {
  const now = Date.now();
  for (const symbol of symbols) {
    try {
      const key = `candle:hist:${symbol}`;
      const raw = await env.NEXUS_AGENT.get(key);
      const hist = raw ? JSON.parse(raw) : [];
      const last = hist[hist.length - 1];

      // ── One-shot BACKFILL (Grok: ship candle depth) ────────────────────────────────
      // A thin series (first run, or a newly-tracked symbol) is SEEDED straight from
      // tv/history's real hourly history (~90d, ~2160 bars) so the harness has depth NOW
      // instead of accruing one bar/hour until mid-Sept. tv/history serves the full range
      // (verified: 90d→2160). After seeding, the hourly-append path below maintains it.
      // Idempotent: only fires while the series is thin (< ~a week of bars), so it costs one
      // big fetch per symbol exactly once, then never again.
      if (hist.length < 200) {
        const nowSec0 = Math.floor(now / 1000);
        const bf = await orderlyPublicGet(`${ORDERLY_API}/tv/history?symbol=${symbol}&resolution=60&from=${nowSec0 - 90 * 86400}&to=${nowSec0}`);
        if (bf && bf.s === "ok" && Array.isArray(bf.t) && bf.t.length) {
          const byT = new Map();
          for (let i = 0; i < bf.t.length; i++) {
            const cc = { t: Number(bf.t[i]) * 1000, o: +bf.o[i], h: +bf.h[i], l: +bf.l[i], c: +bf.c[i], v: Array.isArray(bf.v) ? +bf.v[i] : 0 };
            if ([cc.o, cc.h, cc.l, cc.c].every(Number.isFinite)) byT.set(cc.t, cc);
          }
          for (const cc of hist) byT.set(cc.t, cc); // keep anything already stored (a newer bar)
          const merged = [...byT.values()].sort((a, b) => a.t - b.t);
          if (merged.length > 2200) merged.splice(0, merged.length - 2200); // ~90d cap
          await env.NEXUS_AGENT.put(key, JSON.stringify(merged));
          console.log(`[brain] candle-history ${symbol} BACKFILLED ${merged.length} bars`);
          continue; // seeded this tick; the append path resumes next hour
        }
      }

      if (last && !candleFetchDue(last, now)) continue; // the last closed bar is stored: skip the fetch

      const nowSec = Math.floor(now / 1000);
      const th = await orderlyPublicGet(`${ORDERLY_API}/tv/history?symbol=${symbol}&resolution=60&from=${nowSec - 3 * 3600}&to=${nowSec}`);
      if (!th || th.s !== "ok" || !Array.isArray(th.t) || th.t.length === 0) continue;

      // Prefer the last CLOSED candle (bucket start ≤ the current hour boundary) so we
      // never persist a still-forming bar; fall back to the most recent if all are open.
      const hourStartSec = Math.floor(nowSec / 3600) * 3600;
      let idx = th.t.length - 1;
      while (idx > 0 && Number(th.t[idx]) >= hourStartSec) idx--;
      const c = {
        t: Number(th.t[idx]) * 1000,
        o: +th.o[idx], h: +th.h[idx], l: +th.l[idx], c: +th.c[idx],
        v: Array.isArray(th.v) ? +th.v[idx] : 0,
      };
      if (![c.o, c.h, c.l, c.c].every(Number.isFinite)) continue;
      // De-dup: if we already have this bucket (t), skip; the 55-min gate makes this rare.
      if (last && last.t === c.t) continue;
      hist.push(c);
      if (hist.length > 2200) hist.splice(0, hist.length - 2200); // ~90d hourly
      await env.NEXUS_AGENT.put(key, JSON.stringify(hist));
    } catch (e) {
      console.error(`[brain] candle-history ${symbol} failed:`, e.message);
    }
  }
}
