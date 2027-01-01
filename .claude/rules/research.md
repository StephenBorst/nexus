---
paths:
  - "docs/research/**"
  - "tools/backtest/**"
  - "tools/explorers/**"
  - "tools/structure-study/**"
  - "workers/nexus-lab-api/backtest*.mjs"
  - "workers/nexus-lab-api/{stress,trend,calendar}*.mjs"
  - "app/lib/{proofCopy,regimeWindow,strategyLabel,preregTemplate,studiesView}.*"
---

# Research: signed pages, studies, backtests

Testing an idea on the OKX liquidation recorder? `docs/research/okx-liquidation-rules.md` comes first.

- **Pre-registered studies are append-only:** a doc's text above Results is pinned (sha256 tests); verdicts are appended;
  a new idea found on a closed population is a new dated registration (e.g. structure × house fade: CLOSED, not shown).
- **Pre-registration template** (2026-12-18, `docs/research/prereg-template.md`, SIGNED by borst 2026-12-18): a NEW read's
  page also states what each side is expected to EARN after fees + funding and its count-only cost hurdle, not only what
  it beats; `app/lib/preregTemplate.test.mjs` fails on a new `*-prereg.md` without it (the 41 older pages stay as signed).
- **Spot-perp carry, studied and parked** (borst 2026-12-25, `docs/research/spot-perp-carry-2026-12-25.md`, `tools/backtest/spotCarry.mjs`): against 4.3% for lending USDC,
  BTC, gold and NVDA are rejected. ETH as Orderly collateral made 6.7% left alone, 10.1% managed, in-sample, and the managing only held a bigger position. The ETH paper book is on hold.
  Funding "kinks" (0.5%+) never happened in 90 days in a market with a real book: don't re-pitch.
- **Post-only entries / exits, tested and closed** (borst 2026-12-25, `docs/research/post-only-maker-2026-12-25.md`): −2.5 to −8.6 bps a round trip against taking on BTC / ETH / SOL,
  +1.8 at the very best. No engine PR, no shadow logger. Reopen only if execution goes sub-second, on that page's bar (95% range above zero, neighbouring setups agree).
- **Smarter exits, tested and dropped** (borst 2026-12-27, `docs/research/exit-benchmarks-2026-12-27.md`, `tools/backtest/exitStudy.mjs`, tested): six ideas (target resting at Orderly, break-even
  stop, Orderly's trailing stop, half off early, closing a flat trade, closing on the opposite signal), 17 settings, against today's exit on the same 3,345 unseen trades after costs. None passed the
  bar; no shadow run, no switch in the app. Break-even at +1R gained on the unseen weeks and lost on the ones before: don't re-pitch it from half the data. Look again after about nine more weeks of
  signals, same file, same settings, same bar.
- **Trend gate (SIGNED by borst 2026-11-16, counts from 2026-11-17T00:00Z, limit 2027-05-17, `docs/research/trend-gate-prereg.md`
  pinned above Results; label + `TREND_GATE_STUDY` in `workers/nexus-lab-api/trendGate.mjs`; count
  `tools/explorers/trendGateCount.mjs`):** borst's "BTC under its 4h EMA-20 blocks longs", graded first like the stress
  study: the 13 reads registered at signing (4 named exclusions), each event labelled WITH / AGAINST BTC's 4h trend,
  time-shift null, Holm, 30/30; only AGAINST_WORSE licenses one reviewed block PR. **Judge built 2026-11-17**
  (`trendGrading.mjs`, pure, modelled on `stressGrading.mjs`: own seed `TREND_GATE_SEED` 20261116 golden-pinned; a shift moves
  BTC's whole trend series round the study circle, side + R fixed; judging time = 30/30 cutoff + 168h or the limit; interim
  Holm p ≤ α/13 in, > α out, else PENDING_HOLM; OOS = after the study start AND the read's own `registeredAt`; holdout d/p
  display only). borst's ruling 2026-11-17 (under the page's Results): at the limit, ≥ 20 on BOTH sides = judged as it
  stands (as stress R2). Run read-only: `node tools/explorers/trendGateJudge.mjs <dir> [at]`. **Served live as
  `trendGate` on `/intel/axis-backtest`** (2026-11-17, `trendStudy.mjs`, cache key v30): the stress study and this one
  share ONE build of their reads' events (`studyEventsFor`, the union of both lists; holdout with BTC as context only,
  checked identical for the 7 stress reads), timed at ~+100 ms a rebuild on the public series (judge ~3 ms). Only the
  judge, its wiring and index.js import the label (test-pinned); brain/exec import none. The daily watcher watches it
  like the stress study (2026-11-17, `TREND_TRIGGERS`, snapshot `trend`). Count at drafting: level_reclaim 115 of 121 events AGAINST in 60 days.
- **Calendar windows (SIGNED by borst 2026-12-13, counts from 2026-12-14T00:00Z, limit 2027-06-14,
  `docs/research/macro-weekend-prereg.md` pinned above Results by `calendarStudy.test.mjs`):** the two candidate agent
  filters, graded first. `macro_window` = the regime's Macro rule exactly (`REGIME_RULES`: 15 min before → 30 min after a
  High-impact US release on /intel/calendar), the trend gate's 13 reads POOLED, one test; `weekend_hours` = Fri 21:00 →
  Sun 21:00 UTC, per read, Holm. d = mean R out − in, time-shift null (macro round the study span, weekend round the
  week, 24–144h), 30/30 + 168h, 20/20 at the limit. Labels + numbers `calendarWindows.mjs`, judge `calendarGrading.mjs`,
  served as `calendarStudy` on /intel/axis-backtest (`calendarStudy.mjs`, cache v39). Releases kept by the */5
  `macroLog.mjs` (LAB_STORE `study:macro:log:v1`, live 2026-12-13): /intel/calendar forgets a release after 6h; hours no
  read covered = UNLABELLED, never "outside". Only WORSE_IN_WINDOW licenses one reviewed PR proposing an opt-in switch;
  neither window is a filter today and brain / exec / AgentView / guardrails import none of it (test-pinned). Shown on
  `/proof/studies` (`Studies.tsx`, words `app/lib/studiesView.mjs`) beside the stress + trend studies; mean R and p only
  once a population is judged. **The daily watcher watches it** (2026-12-13, `diffStudy` like stress / trend;
  `CALENDAR_TRIGGERS`, snapshot `calendarMacro` = ONE pooled entry `macro_window`, `calendarWeekend` per read): a verdict
  turning final is the record-only change, terminal once recorded; on /proof/timeline the macro row names no read (scope
  "13 study reads, pooled"). Release-log health from the same payload (`macroLog.gaps` / `uncoveredHours`, cache v39;
  `calendarIssues`): a log read > 5h50m before the build, or a gap never covered (said once, the run after it closed) =
  an ISSUE, never a change. The */5 job stamps `ops:labapi:beat:macrolog` after a run that READ the macro calendar;
  late > 90 min = an hourly owner alert (`jobAlerts`, `alert: true` in JOBS) and again when it recovers.
- **Retired:** the Basis × CVD graded exit (2026-10-26, `RETIRED_GRADED_EXITS` in proofCopy.mjs), final.
- **Regime window** (`docs/research/graded-exit-regime-prereg.md`, signed 2026-10-26; counts from 2026-10-27T00:00Z,
  limit 2027-04-27): the same read + graded exit, judged once by the watcher via `judgeRegimeWindow`
  (`app/lib/regimeWindow.mjs`, numbers pinned to the page). The scoreboard serves `axes[basis_x_cvd].regimeWindow` (main
  + holdout) and the BTC day counts (`regimeWindow.regime`, Orderly daily candles). `REGIME_RESULT` is set once by the
  judging watcher PR and is final.
- **Stress-hour study** (`docs/research/stress-hours-prereg.md`, signed 2026-10-30; counts from 2026-10-31T00:00Z,
  limit 2027-04-30): a conditioner, not a read. Stress hour = ≥5 of the 9 main coins OI −2%/4h AND the board's median
  4h move ≥ its 30-day p90 (`workers/nexus-lab-api/stressHours.mjs`, pinned). Grades the seven reads registered at
  signing STRESS vs CALM (time-shift null, Holm, 30/30). WORSE_IN_STRESS licenses one reviewed per-read pause PR,
  nothing automatic. Brain/exec never import it. Judge = `stressGrading.mjs` (pure, R in from axisbt `gradeEventR`):
  judging time = 30/30 cutoff + 168h (or the limit), so any re-run gives the same p; shifts ≥7d both ways
  (mulberry32, golden-pinned); empty-side shifts left out (`validShifts`); interim Holm: p ≤ α/7 in, p > α out, else
  PENDING_HOLM. borst's rulings (2026-11-04, under the page's Results): significantly lower but STRESS mean R ≥ 0 =
  `LOWER_STILL_POSITIVE` ("lower in stress, still positive", licenses nothing; `licensesPause` only on WORSE); ≥20
  STRESS but <30 CALM at the limit = judged as it stands. Served live as `stressStudy` on `/intel/axis-backtest`
  (`stressStudy.mjs`, 2026-11-04): events + R from axisbt `eventsWithR` (the builder `scoreEvents` uses; a no-touch
  event is pending until its 168h window is recorded, never a 0). Recording a verdict under Results = its own PR.
- **level_reclaim exit gap** (`docs/research/level-reclaim-exit-gap.md`, signed 2026-10-31): the read grades +R while its
  graded exit loses; `tools/explorers/exitBridge.mjs` bridges the two on the same trades (read-only, reconciles with the
  served `netBps`). The first pull found the as-traded walker filling exits at the hour's extreme (S3b −23.9 bps); fixed
  2026-10-31 as a measurement change (below), S3b now 0. At 30 trades (2026-11-03) the cause is H2, stop-width
  weighting: narrow stops +0.50R/+63 bps, wide −0.06R/−60 bps. Recommendation on the page: keep the bps money bar.
- ONE engine: imports the deployed `deriveSignal` + `evaluateExit`/`computePnl`; `stepExit` and `entryAt` are shared by
  the per-market replay, the portfolio replay and the random baseline. `tools/backtest` imports it too.
- **Fills** (`stepExit`, measurement change 2026-10-31, `backtest.fill.test.mjs`): each exit fills at its own level
  (stop, target, trail, BE, TP slice); a bar that opens past it fills at the open (a gap); TIMEOUT closes at its bar's
  open. Never at the hour's extreme (the live exec closes at the market within a minute). Logged in `read-pipeline.md`.
- Routes (PRO, walletSig): `/agent/backtest`, `/agent/backtest/sweep`, `/agent/validate`; publish runs `revalidateStrategy`.
- **Data:** OI and flow (basis/cvd/sm/liq) come from our recorded hourly KV series, gated PER SYMBOL (≥14 days, ≥200
  samples; `loadOiHistForBacktest`, `loadFlowHistForBacktest`). Run the mature subset and name the excluded markets;
  `MIN_VALIDATE_SYMBOLS=2`. Replays are sized to recorded coverage.
- **Not simulated:** `respectRegime`, `respectSmartMoney`, `maxSignalAgeSec`, and `maxTradesPerDay` in the per-market
  replay (the portfolio replay does simulate caps). Surfaced via `backtestGateSupport()`.
- **Portfolio replay** (`runPortfolioBacktest`) = what the agent does (one position across the watchlist, the brain's
  single best signal, daily caps). Sweeps rank by portfolio net; walk-forward verdict stays per-market.
- **Random-entry baseline** (`randomEntryBaseline`, 300 seeded runs): BEATS_RANDOM ≥95 · LEANS_ABOVE ≥80 ·
  NOT_DISTINGUISHABLE · BELOW_RANDOM ≤5 · TOO_FEW <5. One ladder (`baselineVerdict`), exported and reused by axisbt.
  BELOW_RANDOM is never a licence to invert: an inverted rule is a new read, graded first.
- Labels from `app/lib/strategyLabel.mjs` (invert/gates named); the card prints TESTED AS.
- Don't curate the market list to the winners, and don't loosen fold math to make a verdict pass.
