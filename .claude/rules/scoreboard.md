---
paths:
  - "workers/nexus-lab-api/axisbt*.mjs"
  - "workers/nexus-lab-api/{scoreboardCache,histArchive,historyLedger,basisSignals,flow}*.mjs"
  - "app/lib/{atr,basisFade,basisStack,orderStat}.*"
  - "app/lib/{axisExits,funding,gradedExit,recordedUniverse}.*"
---

# The scoreboard build, recorded history and funding reads

- **CPU budget:** the scoreboard's cold rebuild (hourly) runs each generator several times and sits near the Worker CPU
  limit (error 1102 seen 2026-11-08 right after batch 4). A new read's generator must slide its windows (O(n·window)),
  never re-scan from the start or redo per-coin work that doesn't depend on the coin; time it on the public series
  before registering. A faster body must fire identical events (kept-reference test, as for btc_lead_lag /
  funding_basis_split in explorerReads.test.mjs).
- **Built on a schedule, not in a request (2026-11-13, `scoreboardCache.mjs`):** its own hourly cron `SCOREBOARD_CRON` (:53; a branch of the
  minute cron until 2026-12-22) rebuilds the min-20 board via `buildAxisScorecard(env, min)` (index.js; the route's old body moved unchanged) and
  stores it for 2h + a 24h last-good copy. Check `[scoreboard] rebuilt in N ms` in the lab-api logs.
  **Crons only (borst 2026-12-24):** `serveScoreboard(kv, key)` takes no builder, so no request can start a rebuild (test-pinned): the
  served copy, else the last good one, else the last board of any cache version (`ANY_LAST_GOOD_KEY`, what a visitor sees right after a
  key bump), the last two marked `stale`; nothing stored = 503. `SCOREBOARD_CATCHUP_CRON` (:33, also hourly = 15 min of CPU) builds only if
  the :53 run was missed or the key changed (`catchupDue`). `?min=` is ignored: each new value used to start a full build in the request.
  After a key bump, routes that read the versioned key directly (pulse, wide stop, paid feed) wait for that first build, up to 40 min.
  **The build itself −69% CPU (8.3 → 2.6 s on the public series), output
  byte-identical:** per-build caches in axisbt.mjs ("One build, many passes": each coin's price/candle/funding maps, the
  BTC context, each read's events per coin, `atrPctH4At` per candle map + hour, the basis runs), and
  `basisExtremeSeries` (basisFade.mjs: the same nearest-rank threshold from a sliding sorted window, the decision rule
  shared with `basisExtremeSide`, pinned to the per-row loop in basisFade.test.mjs). `axisbt.memo.test.mjs` pins the
  whole scorecard equal with the caches on / off / warm (`_setBuildCaches`, tests only). No lookback or rule was cut: a
  faster body must fire identical events. Never shorten history to save CPU (that moves grades).
  **Order statistic, not a sort (2026-12-18, −18% local, 5.07 → 4.14 s median):** `basis_dev` re-sorted a week of
  deviations every hour (its trailing mean moves, so it can't slide like `basisExtremeSeries`); `basisDeviationSeries`
  (basisFade.mjs) picks the same nearest-rank value with `kthSmallest` (`app/lib/orderStat.mjs`), and explorerReads'
  `quantile` uses `quantileFloor`. Pinned equal to the per-row path / the old sort; the whole scoreboard output hashed
  identical before and after. The group contexts (basket, basis group) were already built ONCE per build and shared by
  the main card and the holdout line (`basketCtxOf` / `basisCtxOf` caches): no win there.
  **`h4Atr14Frac` in one pass (2026-12-18, ~4.7× a call, ~−7% scoreboard CPU, output hashed identical):** the ruler exec,
  the brain, the Lab and the grader size stops with. In-order input (every caller's) fills the 4h bars in one pass, the
  same float ops in the same order; anything else runs `h4Atr14FracReference`, the original body word for word.
  `atr.test.mjs` pins fast = reference with `Object.is` on 8000+ seeded tapes + every 81-hour window of a long one.
  **One window too (2026-12-19):** `h4Atr14FracAt(cbh, hour)` (atr.mjs) = the ruler at an hour of a recorded tape, for
  axisbt `atrPctH4At`, level_reclaim_tight and liquidation_flush_absorb; it reads a dense hour view kept per candle Map
  (WeakMap, rebuilt on a size change) through the same in-order body. explorerReads' private copy `h4AtrAtHour` /
  `denseHours` is RETIRED (kept verbatim only in explorerReads.test.mjs as a reference; the wave1 prereg page still names
  it, signed text, same measure). Scoreboard ~−5% local, output hashed identical.
- `GET /intel/axis-backtest` (`axisbt.mjs runScorecard`, cached; bump the `axisbt:vN` key when the payload changes) →
  /proof and the Feed SIGNALS tab. Forward returns, no lookahead, pooled across the recorded markets, half-vs-half
  stability, horizons 4/12/24h, R on a frozen contract (1.2×ATR stop, 1.5R, 168h).
  Tiers: PREDICTIVE > PROMISING > NOISE > ACCRUING (`INSUFFICIENT`). **PREDICTIVE grades a read, not a strategy, and is
  not an edge**: an edge = BEATS_RANDOM on its side.
- Each axis carries per-side splits, a bps `drift` baseline, a window-matched R `random` baseline, `exit` / `exit24h` /
  `exitGraded` lines for reads a preset trades (contracts in `app/lib/axisExits.mjs`, pinned to the presets by test),
  and `exitGraded.funding` (net of the funding paid while held, `heldFundingBps`; compare with its own `feesNetBps`,
  never the headline; informational, not part of the bar). `tide` = what a random long/short earned.
- **Reads:** basis (OKX spot-perp, `flow.mjs`), CVD, liq-flush, smart money, OI, book imbalance, RSI reset, vol regime
  (Deribit). Basis ≠ contango: basis is a signal, contango/backwardation is a conditioner. Recorded hourly as
  `basis:hist` / `cvd:hist` / `liq:hist` / `sm:hist` / `oi:hist` / `candle:hist` in `NEXUS_AGENT`.
  `spotcvd:hist` (spot-book CVD, same fold as `cvd:hist`, from 2026-11-05) is read ONLY by the registered `spot_absorb`
  (loaded into each scoreboard coin set as `spotCvdHist`; emptied for holdout coins on the main card like basis/CVD).
- **One rule, two users:** traded and graded rules live once in `app/lib/` (`basisFade.mjs`, `basisStack.mjs`,
  `gradedExit.mjs`, `funding.mjs`) and both the brain and the grader import them. Parity tests prove live gate ==
  graded read hour by hour. Same-hour semantics: the LAST row in an hour with a side wins (`sideAtHour`); the price
  spine (`priceByHour`) keeps the FIRST row in an hour. Coalesce
  option defaults per field (a spread of `undefined` over defaults silently disabled a signal once).
- **Basis-fade wiring:** `BASIS_FADE` + `basisConfirm` (OFF / CVD / SMART / LIQ). The brain reads the flow series only
  when a user opted in; stale (>3h) or under warmup ⇒ no signal, never a fallback to funding/OI. Zero-anchored basis is
  long-only in practice (OKX perp sits at a discount); the two-sided `basisAnchor:"MEAN"` path is staged behind brain
  var `BASIS_TWO_SIDED_LIVE` with a test that fails if it's set. Turning it on = a reviewed PR, only after it grades
  PREDICTIVE with both sides.
- **Presets ↔ scoreboard:** `AXIS_PRESET` maps an axis to the preset that trades its exact rule; `AXIS_PAUSED` hides a
  Load with the reason (basis_extreme, basis_x_cvd). Staged and off: `OCT15_BASIS_SMART_LIVE`, `BASIS_SIGNALS_LIVE`
  (`/signals/basis`). Every receipt on the /proof lead must be true of the exact preset its button loads.
- **Recorded universe** (`app/lib/recordedUniverse.mjs`): `RECORDED_COINS` (9) + `HOLDOUT_COINS` (8, ZEC NEAR SUI PUMP ENA
  ONDO INJ ZRO). The holdout is graded separately, never pooled into the main card, `/intel/evidence` or
  `/signals/basis`, and no preset/default/wallet lists it. `GET /intel/universe` = read-only liquidity report.
- `/intel/evidence?axis=&hold=` replays a preset across every mature market (pooled ≠ independent; say so).
- basis:hist had holes from our own OKX burst until the paced `snapshotFlow` fix: read older windows with that in mind.
- **Recorded history is kept** (retention fix, borst 2026-12-22; `workers/nexus-lab-api/histArchive.mjs` + `historyLedger.mjs`,
  tested): the `*:hist:*` writers keep a rolling 2,200-row window (~91 days); lab-api at :35 (work every 6h, NexusLock
  `histArchive`) copies every series the scoreboard loads into quarter chunks `histarc:{hotKey}:{2026Q4}` that nothing
  trims (`histarc:manifest:v1` last). **Anything that grades, judges or trades a registered read reads through
  `historyReader(kv)`** (scoreboard, parityEvents, paperJudge, autopsy, rule check, the brain's registered reads: one
  history, or a cooldown chain drifts between brain and grader = false DRIFT); a missing / short chunk or a hole THROWS.
  "Last ~90 days" readers (percentiles, backtests, public routes) stay on the window. A coin or series added to the
  scoreboard joins `ARCHIVE_KEYS`. The build also re-checks every read's settled events against the last build (LAB_STORE
  `history:ledger:v1`, served as `history`, cache v42); a change = one owner alert. **Rebuild cost** (2026-12-22): the hourly
  run has its OWN cron = 15 min of CPU (on the minute cron it had 30 s, the likely cause of the Dec 21 stall); since 2026-12-24 nothing
  else builds it. The liquidation reads re-sorted the whole history per row (over half the build);
  now one pass (`growingMedian`, basisStack.mjs), so cost grows in line with history, not its square. The owner alert at
  5 min (`SLOW_BUILD_MS`) is clock time split into reading / grading, not CPU. **Never store settled grades to skip work:** the tripwire works
  because each build re-derives them from the rows, and grading is only ~6% of the build. Never cut history.
