# `oi_coil_break_v2` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-12 UTC (about 19:55 MST on Dec 11). Drafted 2026-12-12 at borst's
request ("go with Option 3 only… register a clean, causal `oi_coil_break_v2` counted forward from 0 trades under the
exact same rules"). It is `oi_coil_break`'s rule with one change: when two coils break, the break that comes first wins
the 24h cooldown. **Out-of-sample events start at 2026-12-13T00:00:00Z**, the next 00:00 UTC after the registration PR
merges. The registration PR wired it and its house run (below).

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

`oi_coil_break` (`oi-coil-break-prereg.md`, registered 2026-10-27) says "One event per coil … Cooldown 24h per coin".
Its code walks the coil hours in order and gives the cooldown to the first COIL, not the first BREAK. A coil can wait up
to 12 hours for its break. When an earlier coil is still waiting and a later coil breaks first, the two orderings
disagree:

- **Live**, the brain holds only the hours up to now. The earlier coil hasn't broken, so it claims nothing, and the
  later coil's break fires. The house paper run trades it.
- **On the scoreboard**, the grader re-runs on every recorded hour. It sees the earlier coil break an hour or more
  later, gives that coil the cooldown, and the event the brain already traded is gone.

So the events up to any hour change once later hours are recorded. That is a rule that can't be traded as graded.
Found 2026-12-12 on the `oi_coil_break` house run's parity (DRIFT, two trades with no graded event): AVAX LONG fired
live at 2026-11-30 23:00, the grader moved it to 2026-12-01 00:00; DOGE LONG fired live at 2026-12-06 10:00 (and again
at 11:00 and 12:00), the grader kept only 13:00. Replaying the public series hour by hour since 2026-10-28 on the 12
main-card coins: the live rule fired 146 events, the grader keeps 132; the grader never adds one, it only drops them.

`oi_coil_break` is not edited. Its house run keeps trading as data and its parity stays DRIFT, so its 30-trade verdict
reads HELD, the parity guard doing its job (borst 2026-12-12: no parity exception). This read is the rule as it was
meant, made causal, counted from zero.

**What was computed, said once.** To check the defect didn't flatter v1's grade, the diagnosis graded the 9 dropped v1
events that had closed on the frozen contract: +0.11R average, against +0.09R for the 119 kept (all in-sample history,
on v1, deciding nothing). No return, hit rate or R of THIS rule was computed. Its settings are v1's, unchanged; the one
change is forced by the rule being untradeable as graded, not chosen from outcomes.

## Shared terms

- **Code.** The rule is `oiCoilBreakV2Events` in `workers/nexus-lab-api/explorerReads.mjs` (settings `OI_COIL_V2`
  = `OI_COIL`, the same frozen object). `oiCoilBreakV2.test.mjs` proves it prefix-stable hour by hour and shows v1
  isn't on the same hand-built tape.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit
  line (fees in), counted from registration.
- **Two-sided.** LONG or SHORT, each side against its own random entries (the frozen side rule).
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges. v1's recorded history
  is not this read's and counts nowhere here.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main
  card, as v1 is.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`). Nothing here loosens any.
- **Brain + house run.** It joins `REGISTERED_READ` (paper only) and gets a keyless house paper run, judged by its own
  page (`paper-judgment-house-run-oi-coil-break-v2.md`), signed with this one. No preset, live mode or wallet.

## The rule

Every setting is `oi_coil_break`'s, word for word:
- **Coil,** decided on the `oi:hist` row at hour h: OI rose at least **3%** over the prior 24h, and |24h return| ranks
  at or below the **30th** percentile of |24h return| over the prior 30 days (mid-rank; needs at least 15 days).
- **Break:** within 12h after the coil hour, the first hourly candle that closes above the high of the 24 candles
  ending at the coil hour goes LONG; one that closes below their low goes SHORT. Stamped at that candle's close. All
  24 range candles must exist. Each coil has at most one break, its first.
- **The one change: one event per 24h, decided in the order the breaks happen.** The breaks are taken in time order
  (two at the same candle: the earlier coil). A break counts when its coil formed at least 24h after the last COUNTED
  break (v1's own cooldown measure, coil hour minus the last break's hour). A break is therefore decided only by the
  breaks before it: the events up to any hour are the same whether or not later hours exist.

## Evidence · count-only power check · 2026-12-12

Public series read 2026-12-12 (`/agent/oi-history`, `/agent/candle-history`; candles through 2026-12-12T00:00Z).
Counts only. "Live" = the rule run at :10 past every hour on only the rows and closed candles recorded by then.

| Window | v1 graded | v2 graded | Same events as v1 | v2 live vs graded |
|---|---|---|---|---|
| Main card, 12 coins, since 2026-10-28 | 132 | 132 | 120 | 0 apart |
| Holdout, 8 coins, since 2026-10-28 | 95 | 95 | 85 | 0 apart |
| Main card, 11 coins (SUI is holdout), 60 days from 2026-10-12 | 156 | 156 (63 long / 93 short) | 142 | 0 apart |
| Holdout, 60 days from 2026-10-12 | 98 | 98 (41 long / 57 short) | 88 | 0 apart |

- It clears the bar as v1 does (about 100 events in 60 days on the main card): 156.
- The same number of events as v1 in every window; about one in ten moves to the break that came first.
- v2 grades what the brain traded in both cases that started this: AVAX LONG 2026-11-30 23:00, DOGE LONG 2026-12-06
  10:00.
- Every other registered read was replayed the same way (20 cuts over the last 10 days, then funding_basis_split at
  :25 past): live and graded agree for all of them. funding_basis_split differed only when cut at :02–:15, before
  its basis row lands at :17.

## Overlap

v2 is v1's bet: 120 of 132 main-card events are the same event. `["oi_coil_break", "oi_coil_break_v2"]` goes in
`OVERLAP_PAIRS`, and v2 inherits v1's three pairs (oi_trend_confirm, or_squeeze_break, disbelief_squeeze_long), the
same events within a day of the same reads. Each is judged on its own; neither verdict counts twice.

## Cost

v1's generator plus one sort of its candidates (a few dozen a coin). No new series. Measured 2026-12-12 on the public
series, 19 coins, warm: v2 ~115 ms a pass against v1's ~70 ms (v2 checks every coil hour, since the cooldown is applied
after the breaks are known). The whole scoreboard on the same series (`tools/perf/scoreboardCpu.mjs`, 3 runs): median
3.4 s, live estimate 10–12 s against the 30 s limit.

## Sign-off

Decisions for borst:
1. **Sign the rule as drafted** (v1's settings, cooldown in break order), or drop it?
2. **Holdout line:** include (95 events since 2026-10-28, every holdout coin fires), as v1 has?
3. **House run:** wired in the registration PR, judged by its own page (drafted beside this one, sign both), so the
   run counts from 0 trades the moment the PR merges?
4. **Counted start:** the next 00:00 UTC after the PR merges.

## Results

(Append below. Never edit above this line.)

Registered 2026-12-12 by PR #680 on branch claude/charming-babbage-sixkgr. Counted start: 2026-12-13T00:00:00Z (the
next 00:00 UTC after the registration PR merges). Signed by borst in session on 2026-12-12 UTC ("Signed"): all four
decisions as drafted: the rule (v1's settings, cooldown in break order), the holdout line included, the house run wired
in this PR and judged by its own page (signed with this one), and the next-midnight-UTC start. v1 stays untouched, no
parity exception. Fingerprint: 82 events, sha256 6febf1ef2cdc5dde9c6317fa5a118582360243d1877788743535433a60378897.
