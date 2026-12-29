// Pure strategy logic for the agent brain. Extracted so tests cover the REAL
// deployed code (index.js imports this). Given raw per-symbol market deltas and
// a user's strategy config, derive that user's signal.
//
// Customization: signalMode lets users choose how funding + OI-divergence combine.
//   CONFLUENCE (default, validated) — both funding + OI rules must AGREE. Strictest.
//   FUNDING_ONLY                    — fade funding extremes only.
//   OI_ONLY                         — OI-divergence only.
//   BASIS_FADE                      — fade an extreme spot-perp basis (EXPERIMENTAL, paper).
//                                     basisConfirm:"CVD" | "SMART" | "LIQ" = only when that same-hour read agrees.
//                                     basisAnchor:"MEAN" = the two-sided read (STAGED, off; plain or CVD only).
//   LEVEL_RECLAIM                   — the registered level_reclaim read (app/lib/levelReclaim.mjs), STAGED
//                                     and OFF: only behind worker var LEVEL_RECLAIM_LIVE, PAPER configs only.
//   OI_DIV_4H                       — the registered oi_div_reversal_4h read (app/lib/oiDivReversal.mjs):
//                                     only behind worker var OI_DIV_4H_LIVE, PAPER configs only.
//   REGISTERED_READ                 — any registered read named by config.read, the scoreboard's own generator
//                                     (nexus-lab-api/registeredReadLive.mjs): behind REGISTERED_READ_PAPER, PAPER only.
//   MOMENTUM                        — trade WITH a tick price move > priceChangeThreshold (trend-follow).
//   MEAN_REVERSION                  — FADE a tick price move > priceChangeThreshold (buy dip / sell rip).
// Thresholds (per user): fundingThreshold (%), oiChangeThreshold (% min OI move to count).
// Guardrails (loss cap, max trades, kill switch, order-only keys) live in exec and
// are NOT tunable here — users tune the STRATEGY, never the seatbelts.

import { hourBucket } from "../../app/lib/basisStack.mjs";
import { levelReclaimRefusal } from "../../app/lib/levelReclaim.mjs";
import { oiDiv4hRefusal } from "../../app/lib/oiDivReversal.mjs";
import { registeredReadRefusal } from "../nexus-lab-api/registeredReadLive.mjs";
import { registrationFor, registeredMs } from "../../app/lib/readPipeline.mjs";

// Market-wide regime from a full futures snapshot (all symbols). Pure + testable.
// Mirrors the frontend MarketRegime: breadth (50%) + BTC trend (40%) + funding
// crowding (10%) → 0-100 score → RISK_ON / NEUTRAL / RISK_OFF. Used ONLY to gate
// new entries for users who opt into respectRegime (it never flips direction).
//
// Breadth = the share of markets that rose, among those that TRADED (fixed 2026-12-27). Orderly's 24h open and close are the first and
// last trade of the day, so a market nobody traded reads open = close. 58 of 137 were like that and each counted as "not up", which pulled
// the score toward RISK_OFF on every read. No trades, or no 24h open or close, now means left out. Nothing traded at all = no label (null),
// and with no label the filter lets every trade through, as it does when Orderly can't be read.
const usable = (m) => parseFloat(m?.["24h_open"]) > 0 && parseFloat(m?.["24h_close"]) > 0;
const untraded = (m) => [m?.["24h_volume"], m?.["24h_amount"]].some((v) => v != null && v !== "" && Number(v) === 0);
export function computeRegime(rows) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const chg = (m) => {
    const o = parseFloat(m["24h_open"]); const c = parseFloat(m["24h_close"]);
    if (!o || !c) return 0;
    const p = ((c - o) / o) * 100;
    return Math.abs(p) > 50 ? 0 : p; // guard bad ticks
  };
  const changes = rows.filter((m) => usable(m) && !untraded(m)).map(chg);
  if (!changes.length) return null;
  const up = changes.filter((c) => c > 0).length;
  const breadth = (up / changes.length) * 100;
  const btc = rows.find((m) => m.symbol === "PERP_BTC_USDC");
  const btcChg = btc ? chg(btc) : 0;
  const fundings = rows.map((m) => parseFloat(m.last_funding_rate)).filter((f) => !isNaN(f));
  const fundPos = fundings.filter((f) => f > 0).length;
  const fundSkew = fundings.length ? (fundPos / fundings.length) * 100 : 50;
  const btcScore = Math.max(0, Math.min(100, 50 + btcChg * 6));
  const fundScore = 100 - Math.abs(fundSkew - 50) * 2;
  const score = Math.round(breadth * 0.5 + btcScore * 0.4 + fundScore * 0.1);
  const label = score >= 60 ? "RISK_ON" : score >= 42 ? "NEUTRAL" : "RISK_OFF";
  return { score, label };
}

// ATR as a % of price over the most recent `periods` completed candles ({o,h,l,c}
// ascending). This is the SAME formula the backtest's atrPctAt uses (TR = max of
// range / gap-up / gap-down, averaged, ÷ last close) — kept here so the live vol gate
// matches the validated sim exactly. Returns null when there isn't enough history.
export function atrPct(candles, periods = 14) {
  if (!Array.isArray(candles) || candles.length < 4) return null;
  const c = candles.slice(-(periods + 1)); // `periods` TRs need one extra bar for prevClose
  let trSum = 0, cnt = 0;
  for (let k = 1; k < c.length; k++) {
    const tr = Math.max(c[k].h - c[k].l, Math.abs(c[k].h - c[k - 1].c), Math.abs(c[k].l - c[k - 1].c));
    if (Number.isFinite(tr)) { trSum += tr; cnt++; }
  }
  const lastClose = c[c.length - 1].c;
  return cnt && lastClose > 0 ? (trSum / cnt / lastClose) * 100 : null;
}

// The two-sided basis read (basisAnchor "MEAN") projected onto the field names the BASIS_FADE
// branch reads. It carries ONLY the raw.basisDev* fields — so a MEAN config can never trade the
// zero-anchored basis_extreme verdict by accident (flag off ⇒ no dev fields ⇒ it sits out and
// says why). Only the graded combinations exist: plain (basis_dev) and CVD (basis_dev_x_cvd);
// SMART / LIQ on the two-sided read have no scoreboard row, so they sit out.
function twoSidedBasisView(raw, config) {
  if (config.basisConfirm === "SMART" || config.basisConfirm === "LIQ") {
    return { basisReason: `two-sided basis × ${config.basisConfirm} is not measured — sat out` };
  }
  if (raw.basisDevSide === undefined && raw.basisDevReason === undefined) {
    return { basisReason: "two-sided basis is staged (off) — sat out" };
  }
  return {
    basisSide: raw.basisDevSide, basisReason: raw.basisDevReason,
    basisCvdConfirmed: raw.basisDevCvdConfirmed, basisCvdSide: raw.basisDevCvdSide, basisCvdReason: raw.basisDevCvdReason,
  };
}

export function deriveSignal(raw, config = {}, regime = null, smartConsensus = null, { liveLift = false } = {}) {
  const fundingRate = raw.fundingRate || 0;
  const priceChange = raw.priceChange || 0;
  const oiChange = raw.oiChange || 0;
  const hasPrev = !!raw.hasPrev;

  const fundingThreshold = (config.fundingThreshold ?? 0.01) / 100;     // % → decimal
  const oiChangeThreshold = (config.oiChangeThreshold ?? 0) / 100;       // % → decimal
  const priceChangeThreshold = (config.priceChangeThreshold ?? 0.5) / 100; // % → decimal
  const mode = config.signalMode || "CONFLUENCE";

  // Rule 1 — funding extreme (fade the crowd).
  const fundingSignal =
    fundingRate >= fundingThreshold ? "SHORT" :
    fundingRate <= -fundingThreshold ? "LONG" : "NONE";

  // Rule 2 — OI divergence (needs a prior snapshot + a minimum OI move).
  let oiSignal = "NONE";
  if (hasPrev && Math.abs(oiChange) >= oiChangeThreshold && oiChange !== 0) {
    if (priceChange > 0 && oiChange < 0) oiSignal = "SHORT";       // price up, OI down → fade
    else if (priceChange < 0 && oiChange > 0) oiSignal = "LONG";   // price down, OI up → fade
    else if (priceChange > 0 && oiChange > 0) oiSignal = "LONG";   // strong up → follow
    else if (priceChange < 0 && oiChange < 0) oiSignal = "SHORT";  // strong down → follow
  }

  let direction = "NONE";
  let confidence = 0;
  let why = "no signal";

  switch (mode) {
    case "FUNDING_ONLY":
      if (fundingSignal !== "NONE") { direction = fundingSignal; confidence = 65; why = "funding-only"; }
      break;
    case "OI_ONLY":
      if (oiSignal !== "NONE") { direction = oiSignal; confidence = 65; why = "oi-only"; }
      break;
    case "MOMENTUM":
      if (hasPrev && Math.abs(priceChange) >= priceChangeThreshold) {
        direction = priceChange > 0 ? "LONG" : "SHORT"; confidence = 60; why = "momentum";
      }
      break;
    case "MEAN_REVERSION":
      if (hasPrev && Math.abs(priceChange) >= priceChangeThreshold) {
        direction = priceChange > 0 ? "SHORT" : "LONG"; confidence = 60; why = "mean-reversion";
      }
      break;
    case "BASIS_FADE": {
      // Fade an extreme spot-perp basis — the scoreboard's PREDICTIVE read, traded.
      // raw.basisSide is the verdict of the SHARED rule (app/lib/basisFade.mjs) that
      // axisbt grades with; nothing is re-derived here, so the traded signal cannot
      // drift from the graded one. Absent/stale basis ⇒ no signal, never a fallback
      // to funding or OI.
      // basisAnchor "MEAN" (STAGED, off) = the two-sided read (basis_dev / basis_dev_x_cvd):
      // its own raw.basisDev* fields, never the zero-anchored ones — see twoSidedBasisView.
      const b = config.basisAnchor === "MEAN" ? twoSidedBasisView(raw, config) : raw;
      if (b.basisSide === "LONG" || b.basisSide === "SHORT") {
        if (config.basisConfirm === "CVD") {
          // The basis×CVD STACK (opt-in): take the fade only when aggressor flow in the SAME
          // hour diverges the SAME way — the intersection the scoreboard grades as basis_x_cvd
          // (rule in app/lib/basisStack.mjs). Absent/failed CVD read ⇒ sit out, never a pass.
          if (b.basisCvdConfirmed === true && b.basisCvdSide === b.basisSide) {
            direction = b.basisSide; confidence = 78; why = "basis-extreme fade · CVD confirms";
          } else {
            why = `basis extreme, ${b.basisCvdReason || "CVD not read"} — sat out`;
          }
        } else if (config.basisConfirm === "SMART") {
          // The basis×SMART-MONEY stack: take the fade only when the same-hour smart-money
          // lean agrees — the scoreboard's basis_x_smart (rule in app/lib/basisStack.mjs).
          if (b.basisSmartConfirmed === true && b.basisSmartSide === b.basisSide) {
            direction = b.basisSide; confidence = 78; why = "basis-extreme fade · smart money agrees";
          } else {
            why = `basis extreme, ${b.basisSmartReason || "smart money not read"} — sat out`;
          }
        } else if (config.basisConfirm === "LIQ") {
          // The basis×LIQUIDATION-FLUSH stack: take the fade only when a same-hour cascade
          // reverts to the same side — the scoreboard's basis_x_liqflush (app/lib/basisStack.mjs).
          if (b.basisLiqConfirmed === true && b.basisLiqSide === b.basisSide) {
            direction = b.basisSide; confidence = 78; why = "basis-extreme fade · liq flush confirms";
          } else {
            why = `basis extreme, ${b.basisLiqReason || "liquidations not read"} — sat out`;
          }
        } else {
          direction = b.basisSide; confidence = 70; why = "basis-extreme fade";
        }
      } else if (typeof b.basisReason === "string" && b.basisReason) {
        // Surface WHY it sat out ("accruing (12/48h)" / "basis stale (5h)" / "basis not
        // extreme") instead of a bare "no signal" — this is the read the operator needs
        // on day one to tell "not wired" apart from "wired and correctly quiet".
        why = b.basisReason;
      }
      if (config.basisAnchor === "MEAN" && direction !== "NONE") why = why.replace("basis-extreme fade", "two-sided basis fade");
      break;
    }
    case "LEVEL_RECLAIM": {
      // The registered level_reclaim read, traded (STAGED, off: pipeline-if-then.md, Edge). The
      // verdict is the SHARED rule the scoreboard grades with (app/lib/levelReclaim.mjs), computed
      // by the brain only behind LEVEL_RECLAIM_LIVE; nothing is re-derived here. Flag off ⇒ no
      // raw.levelReclaim* fields ⇒ it sits out and says so. PAPER only, like the graded exit.
      const refused = levelReclaimRefusal(config, { liveLift });
      if (refused) { why = `${refused} — sat out`; break; }
      if (raw.levelReclaimSide === "LONG" || raw.levelReclaimSide === "SHORT") {
        direction = raw.levelReclaimSide; confidence = 70; why = `level reclaim · ${raw.levelReclaimReason}`;
      } else {
        why = typeof raw.levelReclaimReason === "string" && raw.levelReclaimReason
          ? `${raw.levelReclaimReason} — sat out`
          : "level_reclaim is staged (off) — sat out";
      }
      break;
    }
    case "OI_DIV_4H": {
      // The registered oi_div_reversal_4h read, traded on paper (on paper since 2026-11-13). The result
      // is the SHARED rule the scoreboard grades with (app/lib/oiDivReversal.mjs), computed by the brain only
      // behind OI_DIV_4H_LIVE; nothing is re-derived here. No raw.oiDiv4h* fields ⇒ it sits out and says so.
      const refused = oiDiv4hRefusal(config);
      if (refused) { why = `${refused} — sat out`; break; }
      if (raw.oiDiv4hSide === "LONG" || raw.oiDiv4hSide === "SHORT") {
        direction = raw.oiDiv4hSide; confidence = 70; why = `oi div reversal 4h · ${raw.oiDiv4hReason}`;
      } else {
        why = typeof raw.oiDiv4hReason === "string" && raw.oiDiv4hReason
          ? `${raw.oiDiv4hReason} — sat out`
          : "oi_div_reversal_4h is off — sat out";
      }
      break;
    }
    case "REGISTERED_READ": {
      // Any registered read, traded on paper (house paper runs, borst 2026-11-17). The verdict is the scoreboard's own
      // generator for config.read (registeredReadLive.mjs), computed by the brain only behind REGISTERED_READ_PAPER;
      // nothing is re-derived here. No raw.registeredReads entry ⇒ it sits out and says so. PAPER only, no live lift.
      const refused = registeredReadRefusal(config);
      if (refused) { why = `${refused} — sat out`; break; }
      const r = raw.registeredReads?.[config.read];
      // Signed start (borst 2026-12-22): no paper entry on an event stamped before the read's
      // registeredAt, even if the hour is still live when the start passes.
      const reg = registrationFor(config.read);
      if (r && (r.side === "LONG" || r.side === "SHORT") && (!reg || !(Number(r.t) >= registeredMs(reg)))) {
        why = `${config.read} counts from ${reg?.registeredAt || "its signed start"} — sat out`;
      } else if (r && (r.side === "LONG" || r.side === "SHORT")) {
        direction = r.side; confidence = 70; why = r.reason;
      } else {
        why = r && typeof r.reason === "string" && r.reason ? `${r.reason} — sat out` : `${config.read} is not computed — sat out`;
      }
      break;
    }
    case "EXTERNAL":
      // Arena / bring-your-own-brain — the house brain stays silent for this agent;
      // entries come ONLY from its own webhook intents. Explicit case so it can
      // never fall through to the CONFLUENCE default and fire house signals.
      break;
    case "YARDSTICK":
      // The coin flip and the family-agreement bot (app/lib/yardstickBots.mjs): index.js gives them their signal and never
      // asks here. Explicit, so the mode on anyone else's agent can't fall through to the CONFLUENCE default.
      why = "this mode belongs to the two yardstick strategies — sat out";
      break;
    case "CONFLUENCE":
    default:
      if (fundingSignal !== "NONE" && fundingSignal === oiSignal) { direction = fundingSignal; confidence = 80; why = "confluence"; }
      break;
  }

  // A filter below that holds back a trade the rule asked for also says so in data (`gate`): the skip log's words are made from
  // it (app/lib/skipLog.mjs), never from the reason text.
  const gated = (by, reason, n = {}) => ({ direction: "NONE", confidence: 0, reason, gate: { by, direction, n } });

  // Opt-in funding-PERCENTILE filter — fade the crowd only when funding is genuinely
  // EXTREME vs its own history (context beats a fixed threshold). Applies only to
  // funding-driven fades (FUNDING_ONLY / CONFLUENCE); raw.fundingPct is 0-100 (the
  // brain supplies it). Off when fundingPercentileMin is 0/unset or pct is absent —
  // so existing agents are unchanged.
  if (direction !== "NONE" && (config.fundingPercentileMin ?? 0) > 0 &&
      (mode === "FUNDING_ONLY" || mode === "CONFLUENCE") && fundingSignal !== "NONE" &&
      Number.isFinite(raw.fundingPct)) {
    const min = config.fundingPercentileMin;
    const extreme = direction === "SHORT" ? raw.fundingPct >= min : raw.fundingPct <= (100 - min);
    if (!extreme) {
      return gated("funding_calm", `funding not extreme (${raw.fundingPct}th pct, need ${direction === "SHORT" ? `≥${min}` : `≤${100 - min}`})`);
    }
  }

  // Opt-in regime filter — skip NEW entries that fight a STRONG tape. It never
  // flips direction or touches open positions; it only suppresses a fresh entry.
  if (direction !== "NONE" && config.respectRegime && regime && regime.label !== "NEUTRAL") {
    const fightsTape =
      (regime.label === "RISK_OFF" && direction === "LONG") ||
      (regime.label === "RISK_ON" && direction === "SHORT");
    if (fightsTape) {
      return gated("regime", `regime-gated (${regime.label} vs ${direction})`, { label: regime.label });
    }
  }

  // Opt-in smart-money filter — skip a NEW entry that fights a STRONG consensus of
  // top on-chain traders on this symbol. Fail-safe: no consensus data → no gating.
  // (Smart money is often early AND often wrong — this is a guardrail, not a signal.)
  if (direction !== "NONE" && config.respectSmartMoney && smartConsensus && smartConsensus.count >= 3
      && smartConsensus.side !== direction) {
    return gated("smart_money", `smart-money-gated (${smartConsensus.count} traders ${smartConsensus.side})`, { count: smartConsensus.count, side: smartConsensus.side });
  }

  // ── Opt-in REGIME CONDITIONING (backtest-validated: the edge is in WHEN a signal
  //    fires, not the signal). Both default OFF, so existing agents are unchanged. The
  //    caller (brain live + backtest) supplies raw.hourUtc + raw.atrPct so the SAME gate
  //    runs in sim and in prod — no drift. ──
  // SESSION: only enter during selected UTC sessions (ASIA <8h · EUROPE 8-15h · US 15-24h).
  // Backtest finding: Asia is where funding fades bleed; excluding it lifts win rate.
  if (direction !== "NONE" && Array.isArray(config.tradeSessions) && config.tradeSessions.length && Number.isFinite(raw.hourUtc)) {
    const sess = raw.hourUtc < 8 ? "ASIA" : raw.hourUtc < 15 ? "EUROPE" : "US";
    if (!config.tradeSessions.includes(sess)) {
      return gated("session", `session-gated (${sess} not in [${config.tradeSessions.join(",")}])`, { now: sess, allowed: config.tradeSessions });
    }
  }
  // VOLATILITY: only enter when recent ATR% is in [minVolAtrPct, maxVolAtrPct]. Finding:
  // fades (invert-confluence) want HIGH vol (a min); mean-reversion wants CALM (a max).
  if (direction !== "NONE" && Number.isFinite(raw.atrPct)) {
    if ((config.minVolAtrPct ?? 0) > 0 && raw.atrPct < config.minVolAtrPct) {
      return gated("vol_low", `vol-gated (atr ${raw.atrPct.toFixed(2)}% < min ${config.minVolAtrPct}%)`, { atr: Number(raw.atrPct.toFixed(2)), need: config.minVolAtrPct });
    }
    if ((config.maxVolAtrPct ?? 0) > 0 && raw.atrPct > config.maxVolAtrPct) {
      return gated("vol_high", `vol-gated (atr ${raw.atrPct.toFixed(2)}% > max ${config.maxVolAtrPct}%)`, { atr: Number(raw.atrPct.toFixed(2)), need: config.maxVolAtrPct });
    }
  }

  // ── INVERT (fade your own signal) ──────────────────────────────────────────
  // If a signal is SYSTEMATICALLY wrong (net-negative in the direction it fires),
  // then the edge is the OPPOSITE trade — short when it says long. This flips the
  // final direction so the whole pipeline (feed, exec, and crucially the BACKTEST)
  // reflects the faded call, letting you PROVE whether inverting is actually +EV for
  // a given config rather than guessing. No-op on NONE. Off by default.
  if (config.invertSignal && (direction === "LONG" || direction === "SHORT")) {
    direction = direction === "LONG" ? "SHORT" : "LONG";
  }

  const reason = direction === "NONE"
    ? why
    : `${config.invertSignal ? "↺ inverted · " : ""}${why} funding=${fundingRate.toFixed(6)} oiΔ=${(oiChange * 100).toFixed(3)}% priceΔ=${(priceChange * 100).toFixed(3)}%`;

  return { direction, confidence, reason };
}

/**
 * The trades one agent's own filters held back this tick, one line a filter: the first coin, and how many more it held. It rides in
 * the `agent:signal` write that happens anyway; exec, the one writer of the agent's record, keeps it (nexus-agent-exec keepSkip).
 * @param {{ symbol: string, gate: { by: string, direction: string, n: object } }[]} held
 */
export function heldBack(held) {
  const byFilter = new Map();
  for (const { symbol, gate } of held) {
    const e = byFilter.get(gate.by);
    if (e) e.n.more = (e.n.more || 0) + 1;
    else byFilter.set(gate.by, { by: gate.by, symbol, direction: gate.direction, n: { ...gate.n } });
  }
  return [...byFilter.values()];
}

// ── Hourly OI snapshot cadence ───────────────────────────────────────────────
// oi:hist is an HOURLY series but the brain ticks every ~5 min, so this gate runs before
// the fetch. One row per hour, written on the first tick after the top of the hour (minute
// < 30, so the row's nearest-hour bucket IS that hour) and only if that bucket has no row.
// Until 2026-10-30 the gate was "≥55 min since the last row": the write minute drifted,
// about once a day two rows landed in one bucket and the next bucket had none, and the brain
// could decide before its hour had a price (docs/research/price-spine-drift-2026-10-29.md).
// Now the hour's price is written at ~:00–:05, before the basis/CVD reads land at ~:17, so
// every decision in an hour already has that hour's price. A brain back from an outage after
// :30 waits for the next hour rather than writing a row that rounds into the wrong bucket.
export function oiSnapshotDue(hist, now = Date.now()) {
  if (new Date(now).getUTCMinutes() >= 30) return false;          // only the first half-hour
  const rows = Array.isArray(hist) ? hist : [];
  const last = rows[rows.length - 1];
  if (!last || !Number.isFinite(Number(last.t))) return true;   // nothing recorded yet
  return hourBucket(now) > hourBucket(Number(last.t));
}


// The time of the observation a signal came from, so exec can take each read once
// (2026-10-30). Basis reads carry their basis row's time: the brain re-sends the same row's
// signal every tick until the next row lands, and the grader counts that row once. A
// level_reclaim signal carries its event's time (the reclaim bar's close) for the same reason, and an
// oi_div_reversal_4h signal its event's oi:hist row time, and a REGISTERED_READ signal its read's event time.
// Other modes have no stable source row → null (exec keeps its plain cooldown for them).
export function signalSourceT(raw, config) {
  if (!raw) return null;
  let t = null;
  if (config?.signalMode === "BASIS_FADE") t = config.basisAnchor === "MEAN" ? raw.basisDevT : raw.basisT;
  else if (config?.signalMode === "LEVEL_RECLAIM") t = raw.levelReclaimT;
  else if (config?.signalMode === "OI_DIV_4H") t = raw.oiDiv4hT;
  else if (config?.signalMode === "REGISTERED_READ") t = raw.registeredReads?.[config.read]?.t;
  return t != null && Number.isFinite(Number(t)) && Number(t) > 0 ? Number(t) : null;
}

// ── The price/OI delta's own age (audit 2026-11-09) ──────────────────────────────────────────────
// MOMENTUM, MEAN_REVERSION, OI_ONLY and CONFLUENCE read the move since `market:prev:{symbol}`, the
// snapshot the brain left last time it evaluated that market. A market is only evaluated while a FLAT
// active agent watches it, so after a quiet stretch (every watcher holding a position, nobody active)
// that snapshot is hours or days old, and the first delta after it is a multi-day move read as one
// 5-minute cycle. On a freshly activated agent (no cooldown yet) that is an entry. A snapshot older
// than PREV_MAX_AGE_MS (2 cycles + slack) or without a time is not a previous cycle: no delta this
// tick (hasPrev false), and the fresh snapshot written now makes the next tick's delta real.
export { PREV_MAX_AGE_MS, prevSnapshotUsable } from "../../app/lib/marketSnapshot.mjs";

// ── Is a new closed hourly candle due? ────────────────────────────────────────────────────────────
// `last.t` is the START of the last bar stored. The bar due is the last CLOSED one, which starts one
// hour before the current hour. Comparing `now - last.t` with 55 minutes (the old gate) was always
// true, because a closed bar's start is always ≥ 60 minutes old: every 5-minute tick re-fetched
// tv/history for every market and threw the duplicate away.
const HOUR_MS = 60 * 60 * 1000;
export function candleFetchDue(last, now = Date.now()) {
  const t = Number(last?.t);
  if (!Number.isFinite(t)) return true;
  const lastClosedStart = Math.floor(now / HOUR_MS) * HOUR_MS - HOUR_MS;
  return t < lastClosedStart;
}


// ── Why a wallet got no signal (2026-11-13) ───────────────────────────────────────────────────────────────
// When no market fires, the brain used to write the bare default "no signal", so "nothing qualified this hour" and
// "this read is switched off / couldn't read its data" looked the same on the wallet. Now the signal carries the
// sit-out reasons deriveSignal already returns, grouped and counted, plus the markets the brain couldn't evaluate
// this tick (a failed fetch). Display only: it changes no direction, confidence or market.
//   quietReason(["no extreme 4h move on falling OI this hour — sat out" ×11], 0)
//     → "no signal · 11 of 11 markets: no extreme 4h move on falling OI this hour"
export const QUIET_MAX_GROUPS = 3;
export function quietReason(reasons = [], unread = 0) {
  const clean = (r) => String(r || "no signal").replace(/\s+—\s+sat out$/, "").trim() || "no signal";
  const counts = new Map();
  for (const r of reasons) { const k = clean(r); counts.set(k, (counts.get(k) || 0) + 1); }
  const total = reasons.length + unread;
  if (!total) return "no signal · no markets evaluated";
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const parts = groups.slice(0, QUIET_MAX_GROUPS).map(([r, n]) => (groups.length === 1 && !unread ? `${n} of ${total} markets: ${r}` : `${r} (${n})`));
  if (groups.length > QUIET_MAX_GROUPS) parts.push(`+${groups.length - QUIET_MAX_GROUPS} other reasons`);
  if (unread) parts.push(`${unread} of ${total} markets unread this tick`);
  return ["no signal", ...parts].join(" · ");
}

// Markets Orderly has delisted that a registered rule's coin list still names. The list is part of the rule, so it stays
// (app/lib/readCoins.mjs); a delisted market with nothing to read is just not counted as "unread". WLD: 2026-12-23.
export const DELISTED_MARKETS = Object.freeze(["PERP_WLD_USDC"]);
/** Did this tick miss a market it should have read? */
export const countsAsUnread = (symbol) => !DELISTED_MARKETS.includes(symbol);
