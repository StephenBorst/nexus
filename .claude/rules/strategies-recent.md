---
paths:
  - "app/lib/{readPipeline,slowTrend,slowTrendCloses,readCoins,readExit}.*"
  - "workers/nexus-lab-api/explorerReads.*"
  - "workers/nexus-lab-api/{btcLeadLagShort,oiCoilBreakOkx,oiCoilBreakV2,oiFlushSnap,quietReclaim,quietRunner,slowTrend,xsRegimeMomo}.*"
  - "app/lib/tradeLegs.*"
---

# Strategies: batches 13 to 15, the quiet and slow sets, and later variants

- **Batch 13 · oi_coil_break_okx: REGISTERED, paper only** (candidate C; signed by borst in session 2026-12-22, counts from
  2026-12-23T00:00Z; `docs/research/batch13-oi-coil-break-okx-prereg.md` + `paper-judgment-house-run-oi-coil-break-okx.md`,
  both pinned above Results by `workers/nexus-lab-api/oiCoilBreakOkx.test.mjs`; body in explorerReads.mjs, moved unchanged):
  oi_coil_break_v2's own body and settings with OKX's open interest in place of Orderly's: in COINS (dollars rise with the
  price), at the bar's END (`t` + 1h), and only rows recorded within 2h of the bar closing (`late: true`, the
  recorder's mark below; a refilled hour the brain never had must not be graded). **One family** (borst 2026-12-22): v1, v2
  and this read are ONE idea (`breakout`, `OVERLAP_PAIRS` with both): both passing = one idea passing, never two; no kill
  rule; NO further coil variant after it. 102 main-card events in 58 days (44 long), 46.1% on v2's coin + side within 24h.
  **Its series touches no other read** (`seriesFor(read)`, registeredReadLive.mjs): the brain, parity and the paid feed load
  `okxOiHist` only for it, so a failed OKX read never makes another read sit out. No usable OKX value for 14h
  (`OKX_OI_QUIET_MS`, longer than an event can outlive its last one) = it sits out and says so; never Orderly's OI instead.
  Fingerprinted on tape set 4 (`TAPES4_SHA256`: set 1 + a seeded OKX series). House run `0xea8d…92d4`, its own judgment page.
- **Batch 14 · xs_regime_momo: STOPPED 2026-12-24 (WLD delisted, see `strategies`); was registered, paper only** (borst's go 2026-12-23, no signature; counts from 2026-12-24T00:00Z;
  `docs/research/batch14-xs-regime-momo-prereg.md`, pinned above Results by `workers/nexus-lab-api/xsRegimeMomo.test.mjs`; body
  `xsRegimeMomo.mjs`): BTC's 4h trend UP → long one of the three strongest main-card coins vs BTC (72h, in its own volatility)
  on a 6h dip; DOWN → short one of the three weakest on a bounce; skipped when funding is crowded that way or unread; 24h
  cooldown. **One ranking, three users** (`ctx.xs`): axisbt (`XS_GENS`), the brain (`GROUP_READS`: all 11 coins loaded or it sits
  out) and parity. One missed candle on any of the 11 quiets it for 72h. **Overlap 73.1% with bb_rsi_momentum** (49.5% at
  chance; all 24 settings counted are over 50% with some read), so it is an `OVERLAP_PAIRS` pair in the same family.
  Fingerprinted on tape set 3. House run `0x07ea…e9e8`. Count: `powerCheck.mjs <dir> 60 --batch=14 --hurdle --overlap`.
- **Batch 15 · oi_flush_snap: REGISTERED, paper only, on its OWN exit** (borst's go 2026-12-23, no signature; counts from
  2026-12-24T00:00Z; `docs/research/batch15-oi-flush-snap-prereg.md`, pinned above Results by `workers/nexus-lab-api/oiFlushSnap.test.mjs`;
  body `oiFlushSnap.mjs`): a 4h drop ≥ 0.75 ATR with OKX's open interest (coins) in its own bottom 10%, then 2–8h later price takes
  back 38.2% with no new low and funding ≤ its median → LONG; mirror → SHORT; 24h cooldown. 78 main-card events in ~45 days.
  Overlap just over 50% with four reads (session_fade 53.8 vs 51.9 chance; session_momentum 51.3 vs 36.5). House run `0x84a9…9795`.
  **The snap exit** (`R_CONTRACT_SNAP`: stop 1.2× H4 ATR, target **0.75R**, **24h**; break-even ~57% wins): live only for REGISTERED_READ, refused live otherwise
  even with a lift. **Which exit a read trades lives in ONE place, `app/lib/readExit.mjs`** (`READ_EXITS`; everything else = the house
  contract): its R, its random pools (`poolsOf`, one more per exit in use), as-traded line, paper config, history ledger, shadow count
  and random check all read it. Never compare its R or win rate with a house-contract read's. Its scoreboard row carries `contract`.
- **quiet_reclaim** (borst 2026-12-23, paper only, the house flagship; rules `docs/research/quiet-reclaim.md`, pinned above Results by
  `workers/nexus-lab-api/quietReclaim.test.mjs`; counts from 2026-12-25T00:00Z): `level_reclaim_tight`'s own events and the house exit,
  both unchanged, on BTC, ETH and SOL only. **A strategy's own coin list lives in ONE place, `app/lib/readCoins.mjs`**: its generator
  fires on nothing else and its paper config watches only those. One bet with both parents (`OVERLAP_PAIRS`, bounce family). House run
  `0x3c38…7bb2`. Its checks (100 trades, −25R) are in that page for borst by hand: never a badge, a line on a screen or a job.
  On screens it is a strategy, Running or Stopped, with its raw record. The paper agent holds ONE position across the three coins.
- **quiet_runner_btc / _eth / _sol** (borst 2027-01-01; rules + the honest 2017 to 2026 history `docs/research/quiet-runner.md`, pinned above Results by `workers/nexus-lab-api/quietRunner.test.mjs`; counts from
  2027-01-03T00:00Z): `quiet_reclaim`'s own signals, both sides, no filter, one coin and one paper run each, on the **runner exit** (`R_CONTRACT_RUNNER`: the house stop and 168h; half off at 2R, the stop then to
  break-even, the rest at 5R). `quiet_reclaim` itself is untouched. One bet with it and its parents (`OVERLAP_PAIRS`). **Paper and Dry run only** (`gradedExitRefusal`); live = its own PR.
  - exec builds the ladder with `forkPlanAt` and books **one trade as one row**: `exit_price` = the average, `legs` = each real close (`app/lib/tradeLegs.mjs`, tested on the deployed exec in `runnerExit.test.mjs`).
    Anything that prices, checks or funds a paper row reads the parts through `rowLegs`, never the average. People's own scale-outs still write one row a part.
  - Its scoreboard R is −1, 0, +1 (half, then break-even or out of time) or +3.5 (`walkRunner`, axisbt.mjs); a half winner whose rest is open is pending. Never compare its win rate with a house-contract read's.
- **slow_trend_btc / _eth / _sol** (borst 2027-01-01; rules + nine years of history `docs/research/slow-trend.md`, pinned above Results by `workers/nexus-lab-api/slowTrend.test.mjs`; counts from
  2027-01-04T00:00Z, flat before): the daily majority of 28 / 60 / 120 days on RAW 00:00 UTC closes (no averages; our 23:00 candle, a frozen list up to 2026-12-31), stop 5× H4 ATR, no target, out when the vote
  turns or after 7 days, then open again while it holds; after a stop that side waits for the vote to change. **Paper and Dry run only**; live = its own PR. One copy of the rule: `app/lib/slowTrend.mjs`.
  - **The trend exit** (`R_CONTRACT_TREND`, `turn: true`, `rMultiple: null`) is the ONLY one scored at what a clock-closed trade is really worth. Every other exit still scores a time stop as 0: changing that
    moves every record on /proof (the ISOLATION tests compare the whole board with and without it). `rMultiple` can be null: a reader that prints a target or a break-even rate asks first.
  - **Never counted in family agreement** (`NEVER_AGREES`, engineFamilies.mjs): it nearly always holds a side and would change what `family_agreement` trades.
  - exec reads the vote itself, once a day from `candle:hist` (`trendTurned`, exit reason `TURN`), counts the 7 days from the signal's own time (`hold_from`) and keeps the wait in `state.trend_stop`
    (`trendExit.test.mjs`, the deployed exec). No vote read = it stays in; the stop and the clock still run. The scoreboard checks the stop on hourly highs and lows, the agent every minute on the mark.
- **btc_lead_lag_short** (borst signed in session 2026-12-06, ~00:34 MST; `docs/research/btc-lead-lag-short-prereg.md`, pinned
  above Results by `workers/nexus-lab-api/btcLeadLagShort.test.mjs`; **counts from 2026-12-07T00:00Z**): btc_lead_lag's exact
  event when BTC's impulse was DOWN, short only, judged against random SHORTS. Body `btcLeadLagShortEvents` (explorerReads),
  run through ONE shared run with its parent (`sharedRun(btcLeadLagEvents, "candleHist", "btcCandles")`: keyed by the coin's
  candles AND the BTC context, so another BTC series never gets a cached run); the parent's registry line calls the same
  run, its events unchanged (its pinned fingerprint is identical). No house run yet: `HOUSE_PAPER_SKIP` names it ("its own
  PR after its own signed judgment page", borst 2026-12-06; that PR removes the line). Scoreboard CPU unchanged (2.98 s
  median locally vs 3.37 s on main, noise).
- **oi_coil_break_v2** (SIGNED by borst in session 2026-12-12 UTC, counts from 2026-12-13T00:00Z, pinned above Results by its test; `docs/research/oi-coil-break-v2-prereg.md`,
  test `workers/nexus-lab-api/oiCoilBreakV2.test.mjs`): oi_coil_break's settings (`OI_COIL_V2` = `OI_COIL`) with the 24h
  cooldown applied in BREAK order. v1 hands the cooldown to the earlier COIL, so a coil still waiting to break erases an
  event a later coil already fired once later hours are recorded: the brain trades it, the grader drops it (found on v1's
  house-run parity: AVAX 11-30 23:00, DOGE 12-06 10:00; 146 live vs 132 graded since 10-28, the grader only drops). v2 is
  prefix-stable (live = graded hour by hour, test-pinned on seeded tapes; 0 apart on the public series). v1 is untouched:
  no parity exception (borst: its verdict reads HELD honestly). v2 sits with v1 in `OVERLAP_PAIRS` (+ v1's three pairs),
  house run `0x600b…b95f` judged by `paper-judgment-house-run-oi-coil-break-v2.md` (the sfp page's rules, rule 3 cut-off
  2026-12-12), both pages signed together (#680). Every other read was replayed the same way: none drift.
