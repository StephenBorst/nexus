---
paths:
  - "app/lib/paper*.mjs"
  - "app/lib/housePaper.*"
  - "workers/nexus-lab-api/paper*.mjs"
  - "workers/nexus-lab-api/housePaper*.mjs"
  - "workers/nexus-lab-api/parityEvents.*"
  - "app/components/WideStopSection.tsx"
  - "app/lib/{exitWideStop,familyCount,gradedExit,rContract,runLedger,yardstickBots,btcLeadLagPaper,gradedExitWide,verifyPaperRun,wideStop,wideStopView}.*"
  - "workers/nexus-agent-brain/yardstick.*"
  - "workers/nexus-lab-api/{runLedger,routes-widestop,wideStopPart1}.*"
---

# Paper records: ledger, parity, tape, yardsticks, the wide stop

- **The two yardstick bots** (rules `app/lib/yardstickBots.mjs`, ids `YARDSTICK_IDS`, tested `yardstickBots.test.mjs` +
  `workers/nexus-agent-brain/yardstick.test.mjs`): `coin_flip` (coin, side and hour from a fixed hash, so anyone can re-run it) and
  `family_agreement` (2+ different families on one coin + side; `OVERLAP_PAIRS` siblings count once, one count in
  `familyCount.mjs`). Same paper contract as every bot. PAPER only: not registered reads, no stage, first-30 verdict or CLEARED,
  and in no total, family or agreement. Their rule is part of the record: a change = a new bot with a new id.
- **Permanent trade ledger** (borst 2026-12-22, rules `app/lib/runLedger.mjs`, job `workers/nexus-lab-api/runLedger.mjs`,
  tested): every closed paper trade of every read's bot (own, claimed, house, wide), whole rows, in LAB_STORE
  `pledger:v1:{wallet}:{0000}` (500 a chunk, never trimmed; `pledger:manifest:v1` written last). lab-api at :44, before the :47
  judge, under NexusLock `runLedger`; reads exec's state, never writes it; rows that left the window unseen come back from exec's
  chain log (`arena:paper:log:*`, which carries the stop + target distances since this change). The paper run page, the
  counts and the judge read it only once a record is past 50 (`withFullRecord`; unread = the judge throws, the page shows
  the window). It also keeps people's own paper agents (`agent:users`, 200 a run),
  so `/paper-costs` (`paperCostsRead.mjs`) counts the whole record too. Repairs share 400 log reads a run; one that runs out
  waits whole for the next. Still on the last 50: parity.
- **Paper record:** `state.paper_trades` keeps the last 50 rows (a window); the lifetime record is `state.paper_agg`,
  accrued once at close (`app/lib/paperStats.mjs`, shared by exec and the Lab). LIVE (Supabase) and PAPER never mix.
  `paper/reset` clears both and stamps `paper_reset_at`. **Paper P&L (`computePnl`) has NO fees and NO funding;**
  `GET /agent/:a/paper-costs` re-reads the retained rows with a taker fee on both legs + recorded funding
  (`app/lib/paperCosts.mjs`; fee = worker var `PAPER_TAKER_FEE_BPS` = 2.5, the account's rate (Gold tier); unset = 3 bps/side labelled "assumed"; a row with no
  recorded rate is counted missing, never free), shown as AFTER COSTS (`PaperCostLine`). Display only.
  **Funding by the market's own period** (borst 2026-12-23, `fundingByHour(rows, symbol)`, funding.mjs, tested): each `oi:hist` row the brain
  writes carries `fp`, the funding period in force (hours), so a later change by Orderly never reprices an old trade. Rows from before
  the stamp read `RECORDED_PERIODS` (from Orderly's settlement times; frozen, never add to it); an unknown period = funding unread, never 8h.
- **Parity** (`GET /agent/:a/parity`, `app/lib/paperParity.mjs`): pairs paper entries with the graded events, explains
  misses (busy incl. the OPEN position, daily caps on the wallet's own day via `lastReset`, another market won).
  Leftovers = DRIFT. The window starts where the record began (`parityWindowStart`: the later of `started_at`,
  stamped when activation creates the state, and `paper_reset_at`; a full 50-row ledger starts at its oldest row). An entry may pair with a same-market same-side event up to 3h BEFORE the window start (`PARITY_PRESTART_MS`, measurement change 2026-12-11: the house runs' first ticks at 01:21 took 01:00 events and read DRIFT); such an event is never counted or listed as a miss. A second entry on one read opened before exec's one-entry-per-read fix went live
  (`ONE_ENTRY_PER_READ_LIVE_MS`, 2026-10-30T17:14:41Z) is listed as explained (`PRE_FIX_REENTRY`); after it = DRIFT.
  Before calling DRIFT a brain bug, check the open position. **Known DRIFT cause (2026-10-29,
  `docs/research/price-spine-drift-2026-10-29.md`):** `priceByHour` rounds `oi:hist` rows to the nearest hour and the
  LAST row wins, so a row written minutes after the agent acted can rewrite that hour's price for the grader (Oct 28
  ETH LONG on all three wallets). Fixed 2026-10-30: the FIRST row in an hour wins, and the brain writes one `oi:hist`
  row per hour at the top of the hour (`oiSnapshotDue`, minute < 30). Both logged under "Measurement changes" in
  `docs/research/read-pipeline.md`.
- **One entry per read:** basis signals carry `sourceT` (the basis row's time, brain `signalSourceT`); exec takes a given
  symbol + side + `sourceT` once (`brainSignalKey`/`alreadyTradedSignal`, state `last_signal_key`). The 15-min cooldown
  counts from the exit as well as the entry (`closePosition` stamps `last_trade_time`).
- **Paper wallets:** graded-exit wallet `0x9A3012988d60D61b34660BE06a321F7BF7bCcB28` · 24h arm
  `0xa77ca113f39405b50617c2cc9ba5d6e3ced4a9a7` · nine-market 24h `0x325Da3ed024f533764407524918a847bCb3f95DE` · level_reclaim paper (fresh,
  2026-11-05, the hidden link) `0x95e26E980e300C34360933b849457F42c6Bd7622` · oi_div_reversal_4h paper (fresh, 2026-11-13
  19:35 UTC, the hidden link) `0xd446acE5934a0A337A9ee5F0D8ad37FdF8a1e2CD`.
  **btc_lead_lag** (borst 2026-11-27, option (a)): preset `BTC_LEAD_LAG_PAPER_CONFIG` (`app/lib/btcLeadLagPaper.mjs`) = its
  house run's config exactly (REGISTERED_READ, test-pinned to `housePaperConfig`), hidden link
  `/lab?tab=agent&deploy=btc-lead-lag-paper`, a `PAPER_SETUPS` entry; wallet `0x1F74…eEB` to be claimed on /ops. **The
  judgment follows the read's own wallet** (`judgmentsFor(claims)`, paperJudge.mjs): a read with a code or claimed wallet
  drops its house run's entry, so its claim drafts its own page; the house run keeps trading as data, unjudged and not
  shown as the run. The hourly judge reads the claims first and records nothing if they can't be read.
- **Paper tape check** (borst 2026-11-13, `docs/research/paper-tape.md`): every paper fill (entry + exit) is checked
  against Orderly's public 1-minute bar for its minute or the one before (`app/lib/paperTape.mjs`: ON_TAPE / NEAR ≤
  `TAPE_TOL_BPS` 10 / OFF / NO_TRADES / NO_DATA / AVERAGED for a DCA blended entry, `entry_avg` on paper rows / PENDING).
  Checker = lab-api `paperTape.mjs`, hourly at :41 on the minute cron: READS agent state, writes only `ptape:{wallet}` in
  LAB_STORE (the bar + its public source per fill, final). Served at `GET /agent/:a/tape`, on `/proof/paper/:axis`
  (Tape column + line, `paperRun(axis, state, tape)`) and Arena rows (`tape`, summed per operator). Paper exits stay
  market exits at the mark (no wick fills). **A bar is not a trade** (2026-12-25): Orderly's bars move in minutes with zero volume, so screens say "inside the range" / "the bars reached the level", never "traded". **Trigger check:** an SL/TP row with
  its level (`sl_percent` / `tp_percent`, exec stamps both, record only, pinned) also gets TRADED or MARK_ONLY (the exit
  fired on the mark, no bar reached the level). A fill > 3 days old Orderly refused on 3 runs = NO_DATA + reason.
  **Audit links + verify script** (borst 2026-11-26, the moat list): each tape mark on `/proof/paper/:axis` links the exact
  public Orderly request its check read (`entrySource` / `exitSource` on `paperRun` rows, + `slPct` / `tpPct`).
  `public/verify/paper-run.mjs` (served at `/verify/paper-run.mjs`, no deps, public reads only, fetches bars ONLY from
  `api-evm.orderly.org/tv/history`) re-judges every fill on Orderly's own bars (else on the bar the check kept, named),
  re-derives R, and checks a house wallet = its sha256 id. Its rule copies are pinned equal to paperTape / paperRun /
  housePaper by `verifyPaperRun.test.mjs`: change a rule there = change the script too.
- **The wide stop** (borst signed 2026-12-11, #673; `docs/research/exit-wide-stop-prereg.md`, pinned above Results by
  `app/lib/exitWideStop.test.mjs`): `R_CONTRACT_WIDE` (rContract.mjs) = stop 2.0× H4 ATR-14, the same 1.5R and 168h, ONE
  variable. `exitContract:"R_CONTRACT_WIDE"`; `gradedContractOf(config)` (gradedExit.mjs, own keys only) is the one lookup
  exec, the replay walker (`exitLevelsAt`, so the random replays too) and axisbt `gradeEventExit` read. Live only for REGISTERED_READ, else paper, with NO
  lift: `gradedExitRefusal` refuses it live even with `liveLift`, `livePlanRefusal` takes `R_CONTRACT` exactly
  (`gradedExitWide.test.mjs`). The page's facts (start, fee, the 27 reads) live once in `app/lib/wideStop.mjs`.
  **Part 1 (build 2, `workers/nexus-lab-api/wideStopPart1.mjs`, served as `wideStop`, cache `axisbt:v36`):** each read's
  main-coin events from 2026-12-13 (or its registration) graded on BOTH stops by `gradeEventExit`, 2.5 bps each side; an
  event counts only when both closed it (pending / no levels / a hole in the window are counted apart, never 0); per
  contract n, mean R + mean net bps after fees, % of 300 random entries beaten (mean net bps, entries graded on that SAME
  contract, built per market from the start, only closed ones); paired mean(wide − house). No verdict word, decides
  nothing (`WIDE_PART1_LINE`). CPU grows with the days counted: ~0.6 s local at 102 days (`tools/perf/scoreboardCpu.mjs`,
  `WIDE_FROM_MS`). **The 27 wide runs (build 3):** `HOUSE_PAPER_WIDE_IDS` (housePaper.mjs, tag `nexus/house-paper-wide/v1/`,
  every read at signing incl. level_reclaim / oi_div_reversal_4h / session_momentum), config `housePaperWideConfig(read)` =
  `readPaperConfig(read)` + `exitContract:"R_CONTRACT_WIDE"`, nothing else; set up by the same hourly job
  (`ensureHousePaper`, `HOUSE_PAPER_RUNS`); `isHousePaper` covers both sets (403 `house_paper_readonly`, exec refuses
  non-PAPER); the tape checker covers them. Judged by `WIDE_JUDGMENTS` (paperJudge.mjs, the house runs' numbers, reset
  cut-off 2026-12-11, kept OUT of `judgmentsFor`/`PAPER_JUDGMENTS`) via `runPaperJudge(env, { wide: true })` at :47:
  recorded once in LAB_STORE `pjudgewide:<read>` (funding wait `pfundwaitwide:`), a PASS's random check replays the WIDE
  config; `GET /signals/paper-judge-wide/:read`. **On /proof (build 4):** `GET /signals/wide-stop/:read`
  (`routes-widestop.mjs`: the read's Part 1 row from the stored board + its wide run slim, each half unread on its own) →
  `WideStopSection.tsx` (words `app/lib/wideStopView.mjs`, ink, formats nothing, `useFeed` 5 min) under the house verdict
  on `/proof/paper/:axis` and compact in each /proof table row's detail (the row has it too). Numbers side by side, no comparative word (test-pinned), rule 4's line, "Nothing here combines them".
  Nothing else reads the wide runs (no Wire / bell / digest / headline / CLEARED).
