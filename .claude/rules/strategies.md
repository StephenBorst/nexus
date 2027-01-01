---
paths:
  - "app/lib/{readPipeline,readFingerprints,overlapPairs,readCoins,readExit,strategyNames}.*"
  - "workers/nexus-lab-api/{explorerReads,relativeReversal,basisRelativeFade,rangeZFade,readFingerprint}.*"
  - "workers/nexus-lab-api/explorerDrafts*.mjs"
  - "app/lib/{openTesting,unreadMarkets}.*"
  - "workers/nexus-lab-api/{unreadMarkets,batch6Reads,forecastHist}.*"
---

# Strategies: the registry, switches and overlap

Named below but no longer in the code (history only): `pipelineHistory.mjs`.

- **Two hand-set switches per read** in `app/lib/readPipeline.mjs`, each its own reviewed PR: `status` (`running` / `stopped`) and `live`
  (false for all; both pinned by `openTesting.test.mjs`). **`isLive` is the ONE gate** on the paid feed, the house caller, live-plan
  signing and every "Live now" claim; fails closed, no number opens it, and it arms no order (`GRADED_EXIT_LIVE_LIFT` stays
  empty). **Stopping one = `status: "stopped"`, nothing else** (2026-12-24, tested): the brain opens nothing new for it (`registeredReadRefusal`), the
  hourly setup job takes its house + wide runs off `agent:users` once flat, "Run on paper" stops offering it. Keep its house id: that is its record on /proof.
- **xs_regime_momo is STOPPED** (borst 2026-12-24, 0 trades): Orderly delisted WLD on 2026-12-23 and it needs all 11 coins or never fires. No 10-coin
  replacement. Every other 11-coin strategy skips WLD and trades the rest (`relative_reversal` needs 8 of 11); WLD stays in their stored configs
  and in coin_flip's frozen list on purpose: a changed config or rule is a new record. A read built on a coin group adds its line to `READ_GROUP_MIN`.
- **Unread-market alert** (borst 2026-12-24, rules `app/lib/unreadMarkets.mjs`, runner lab-api `unreadMarkets.mjs`, inside the owner's hourly job): a market a
  running strategy trades with no new `oi:hist` / `candle:hist` row for 12h = one Telegram alert naming who can't trade without it, and whether Orderly
  delisted it; again if it gets worse, and when it is back. A failed check is said, never "fine". It stops nothing by itself.
- The wire field `cleared: true` stays on the paid feed + the pulse headline: deployed readers check that name. It means live.
- **Registered strategies** (`docs/research/read-pipeline.md`, `app/lib/readPipeline.mjs`). Registrations are frozen by fingerprint
  (`app/lib/readFingerprints.mjs`, events on seeded tapes, `workers/nexus-lab-api/readFingerprint.mjs`; test-pinned),
  not by a signature; signing stays for the badge bar. Only out-of-sample events (after `registeredAt`) count; back-graded history never does. A changed rule
  = a new name + a new dated registration. Stage triggers = `docs/research/pipeline-if-then.md`, applied one PR per
  trigger from the SERVED stage. Registered reads: rsi_reset_deep, level_reclaim, oi_div_reversal, session_momentum,
  confluence_follow (from 2026-10-17); oi_div_reversal_4h and oi_coil_break (from 2026-10-28, their own prereg pages); batch 3
  (borst's go 2026-11-06, own prereg pages): `session_fade` (session_momentum's event traded the other way, a NEW read) and
  `level_reclaim_tight` (level_reclaim only when its H4 ATR ranks ≤ its own 30-day median) from 2026-11-08, `spot_absorb`
  (perp-led 4h move, spot the other way, OI flat → follow spot) from 2026-11-20; batch 4 (borst 2026-11-07):
  `btc_lead_lag` (BTC 1h move ≥ its own 30-day p90, an alt that moved < 0.75 of it follows BTC) from 2026-11-08, the
  first read on another coin's tape: the holdout line gets the main card's BTC set as CONTEXT only (`ctxSets` in
  axisbt `buildEvents`, never graded) and `funding_basis_split` (funding ≥ its 30-day p80 while the basis sits ≤ its
  30-day median → SHORT, mirror → LONG; 9 main coins, ARB/WLD have no basis) from 2026-11-08; lens read A
  (`docs/research/lens-reads-prereg.md`, signed by borst in session 2026-11-14): `smart_consensus_2x` (sm:hist row, lead
  ≥ 2, > the other, ≥ `CONSENSUS_RATIO` 2× it → follow; 24h) from 2026-11-15, the drawer's smart lens at its exact rule
  (the drawer prints its own oos count, `fadeGrade.mjs exactLine`); B forecast_divergence waits for 14 days of
  `forecast:hist:{COIN}` v2 rows (`forecastHist.mjs`, hourly from 2026-11-14, recording only, the deepest 6 price-target
  markets a coin + every market with a lean, ≤ 15000 rows; read-only `GET /intel/forecast-history/:coin`; axisbt/explorerReads
  must not read it, test-pinned). **v2 rows (borst 2026-12-18)** also keep what the board computed that hour (`kind`,
  `historyPct`, `gapPts`, `lean`, `divergent`, `v: 2`): v1 rows can't rebuild the crowd-vs-history rule (no question, and
  its 365-day base rate needs Orderly daily bars we don't record). B's count, `--hurdle` and its template page wait for
  14 days of v2 rows. Registered
  bodies live in `explorerReads.mjs`; unregistered drafts in `explorerDraftsB.mjs` (batch 2, `explorer-drafts-b.md`; tests
  fail if a draft is graded or axisbt imports it) and `explorerDrafts4.mjs` (batch 4, `explorer-drafts-4.md`: settled, A + D
  registered, B funding_settle_snap + C level_reclaim_weekly DROPPED; generators get axisbt's `ctx.btcCandles`;
  `powerCheck.mjs --batch=4`) and batch 5 = the two Bankr scanners, `scanner-reads-prereg.md`, **SIGNED by borst 2026-11-16 ("sign both"),
  registered from 2026-11-17T00:00Z**, bodies in `explorerReads.mjs` (`explorerDrafts5.mjs` now empty): `shelf_breakdown_short` (24h shelf untouched 12h, 1h close under it, 1h vol ≥ 1.5× 20-bar avg,
  07–21 UTC Mon–Fri, 4h trend DOWN, short-only; ~6 main-card events a month) and `bb_rsi_momentum` (1h close outside
  BB 20/2, RSI-14 > 60 / < 40, with the 4h trend vs EMA-20, no 3h-range burst > 2× the prior 24h; ~4 a day);
  `powerCheck.mjs --batch=5`; +57 ms a scoreboard pass on 19 coins, so watch `[scoreboard] rebuilt in N ms`; the breakout
  read never fires on the shared lookahead tape, so it has its own no-lookahead test; their calls post from the dedicated
  engine wallet `0xbce4…f432`, in `ENGINE_CALLER_ADDRESSES` since 2026-11-16; its key is held outside this repo).
  **Rule check** (borst 2026-11-16, `docs/research/scanner-rule-check.md`, rules `app/lib/ruleCheck.mjs`, route
  `GET /engines/rule-check/:wallet` routes-rulecheck.mjs, 10-min cache): for a wallet in `RULE_CHECKS` (test-pinned to
  engine wallets + registered reads), the scoreboard's own generators on its coins' `candle:hist` vs its public calls:
  POSTED (same coin + side, bar open → close + 2h, one call per setup) / SKIPPED / PENDING / OFF-RULE; unread tape =
  named, never a skip. Measurement only; /proof prints the line on the engine row. Never loosen the match to close a gap.
  **One-sided reads** (`one-sided-reads-prereg.md`, SIGNED by borst 2026-11-16, from 2026-11-17T00:00Z): `session_fade_short`
  and `oi_div_reversal_4h_long` = the parent's exact event on one side (found by reading outcomes, so counted forward only;
  overlap pairs with their parents). The registry runs each parent once per input series and shares it (`sharedRun`,
  explorerReads.mjs; session_momentum + session_fade too); each shared body names its rule in `.source`.
  `GET /agent/basis-history/:coin` = read-only basis:hist. A new registration also adds its read to `pipeline-stages.json`.
- **Overlap pairs** (`OVERLAP_PAIRS`, axisbt.mjs → the scoreboard's `overlap` block): basis_x_cvd×rsi_reset_deep,
  level_reclaim×{level_reclaim_tight, session_fade, spot_absorb}, session_fade×oi_div_reversal_4h,
  confluence_follow×funding_basis_split, smart_follow×smart_consensus_2x, oi_div_reversal×oi_div_reversal_4h (one rule, two windows),
  oi_coil_break×{oi_trend_confirm, or_squeeze_break} (batch 6), btc_lead_lag×btc_lead_lag_short,
  oi_coil_break_okx×{oi_coil_break, oi_coil_break_v2, oi_trend_confirm, or_squeeze_break, disbelief_squeeze_long} (batch 13),
  level_reclaim×range_z_fade (batch 12), bb_rsi_momentum×xs_regime_momo (batch 14),
  oi_flush_snap×{session_momentum, level_reclaim, liquidation_flush_absorb} (batch 15). A filtered read and its
  parent are one bet, never stacked as two.
- **Batch 6** (borst 2026-11-30, `docs/research/explorer-drafts-6.md`, one `batch6-*-prereg.md` page a read): SETTLED.
  **Registered from 2026-12-01T00:00Z** (signed in session, "Register the two signed reads"; the rule bodies were public on
  main from 2026-11-30 at the counted settings): `oi_trend_confirm` (24h move ≥ its own 30-day p80, OI +3% over the same
  24h, funding ≤ p70 for a move up / ≥ p30 down → follow; 24h cooldown) and `or_squeeze_break` (UTC 00–04 opening range
  width ≤ its own 30-day p30, the first close outside it 04:00–19:59 → follow; one a day). Both in `OVERLAP_PAIRS`
  beside oi_coil_break, house paper runs, fingerprints, pages pinned (`batch6Reads.test.mjs`). The signed house-runs
  judgment page names 14 runs (`HOUSE_JUDGED_RUNS`, paperJudge.mjs) and can't grow, so their two house runs (started
  2026-12-03T20:17:21Z) have their own page, `paper-judgment-house-runs-batch6.md` (SIGNED by borst 2026-12-03, pinned
  above Results by `paperJudgeBatch6.test.mjs`): the same rules word for word, rule 3's cut-off 2026-12-03
  (`HOUSE_JUDGED_RUNS_B6`). A later house run needs its own signed page the same way. Killed: eth_lead_lag, alt_solo_spike_fade,
  volume_climax_fade, funding_flip (pages kept, "KILLED"). `explorerDrafts6.mjs` is empty. The scoreboard's hourly cron has 15 min of CPU (no `limits` set). A registration adds its read
  to pipeline-stages.json AND its `first` event to the generated pipelineHistory.mjs through `timelineEvents` /
  `appendHistory` / `historyModule` (the timeline replays to the snapshot, test-pinned).
- **Batch 10 · relative_reversal: REGISTERED** (signed by borst in session 2026-12-18, "Signed as written"; counts from
  2026-12-19T00:00Z; `docs/research/batch10-relative-reversal-prereg.md` pinned above Results by
  `workers/nexus-lab-api/relativeReversal.test.mjs`; body `relativeReversal.mjs`, `explorerDrafts10.mjs` now empty): a coin's
  24h move minus the 11 main-card coins' median 24h move (`basketContext`, `BASKET_COINS`), ranked in its own prior 30 days:
  ≤ p3 → LONG, ≥ p97 → SHORT, 24h cooldown; traded OUTRIGHT on the frozen contract (the page's beta caveat). **One basket,
  three users:** axisbt `buildEvents` builds it from the graded + context sets (main-card coins only, first of each wins)
  and hands it ONLY to a basket read (`BASKET_GENS`; every other read gets BTC's context object as before); the holdout
  line's `ctxSets` = the main card's 11 (index.js), so a holdout coin is measured against them and never joins; the brain
  loads the 11 for this read whatever the run watches (`coinsFor`), sits out if any is unread / missing ("all 11 or
  none"), and builds the median with `asOf`: an hour counts only once FINAL (every coin with its row 24h earlier has this
  hour's row, or h + `OI_ROW_FINAL_MS` 30 min, the brain's oi:hist write window), so it never fires on a 10-coin median the
  scoreboard won't grade (the test shows the naive way does); parity (`parityEvents`) reads the same 11. Fingerprinted on
  tape set 3 (`TAPES3_SHA256`: set 1 + the basket). `OVERLAP_PAIRS` × oi_div_reversal, × oi_div_reversal_4h only (borst:
  btc_lead_lag / session_momentum unpaired). **House run WIRED** (borst signed its own judgment page 2026-12-18, "Signed as
  written", recorded under Results): `docs/research/paper-judgment-house-run-relative-reversal.md` (the oi_coil_break_v2
  page's rules word for word, rule 3's cut-off 2026-12-18; pinned by `app/lib/paperJudgeRelativeReversal.test.mjs`), house
  id `0xc1fa…2282` in `HOUSE_PAPER_IDS`, its `PAPER_JUDGMENTS` entry (`HOUSE_JUDGMENT_DOC_RELATIVE_REVERSAL`), skip line
  gone. Starts at 0 trades at the first hourly setup job after deploy; the stamped record start is appended in its own PR.
- **Batch 11 · basis_relative_fade: REGISTERED** (signed by borst 2026-12-18, PR #764, no overlap pair (not with
  funding_basis_split); counts from 2026-12-19T00:00Z; `docs/research/batch11-basis-relative-fade-prereg.md` pinned above
  Results by `workers/nexus-lab-api/basisRelativeFade.test.mjs`; body `basisRelativeFade.mjs`, moved unchanged from
  `explorerDrafts11.mjs`, which keeps only the two skipped drafts): a coin's OKX basis minus the median basis of the NINE
  main-card coins that carry one (`BASIS_GROUP_COINS` = RECORDED_COINS, ≥ 7 of them; ARB / WLD have no basis and can't join
  without a new registration), ranked in its own prior 30 days, ≤ p3 → LONG, ≥ p97 → SHORT, 24h cooldown, traded outright.
  Same three users as relative_reversal's basket: axisbt (`BASIS_GENS`, `basisCtxOf`, main card + the holdout line's
  ctxSets), the brain (`coinsFor` loads the nine, "all 9 or none", reason "9-coin basis group not loaded / history read
  failed") and parity. **The brain reads a basis hour only once CLOSED** (`BASIS_ROW_FINAL_MS`, h + 30 min, for the group
  AND the coin): a basis hour takes its LAST row, so unlike oi:hist (first row wins) an early read could change; entries
  land ~:30 instead of ~:20. Fingerprinted on tape set 3 (+ `basisGroup` in its ctx, tapes unchanged). +~0.3 s local
  scoreboard CPU. House run on since 2026-12-22 (Open Observatory).
- **Batch 12 · range_z_fade: REGISTERED, paper only** (signed by borst in session 2026-12-22, counts from 2026-12-23T00:00Z;
  `docs/research/batch12-range-z-fade-prereg.md`, pinned above Results by `workers/nexus-lab-api/rangeZFade.test.mjs`; body
  `rangeZFade.mjs`): a coin flat for 72h (efficiency rank ≤ 0.40 of its own 30 days) and stretched |z| ≥ 1.75 from its 72h
  mean → fade it; 24h cooldown; candles only. 168 main-card events in 60 days (86 long). **One bet with level_reclaim**: both
  in the `bounce` family and an `OVERLAP_PAIRS` pair. House run `0x78d6…7a9e`, first 30 by the open-observatory table.
  **Kill rule** (`KILL_OVERLAP`, cap 50% since #888): share of its events on `level_reclaim`'s coin + side within 24h. 40.1% at
  drafting, 42.3% on the signing day (chance 20.5%; halves 57.6 / 33.9). **Still due once: at its first 50 new main-card
  events, > 50% = borst archives it by hand.** borst's one-day 40% pause was a misreading of the 40.1%, lifted. Count:
  `powerCheck.mjs <dir> <days> --batch=12 --hurdle --overlap` (`--overlap` works for any draft batch).
