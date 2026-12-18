# trend_gate · a registered conditioner study (signed)

Drafted 2026-11-16 from borst's macro/micro note: "macro grants permission, micro times the trigger … when btc is under
its 4h 20 ema, macro hard-blocks longs." Before that gate gets power over a single entry, it is graded the way the
stress-hour study grades its conditioner (`stress-hours-prereg.md`).

**Signed by borst 2026-11-16 ("sign the trend gate", in a Claude session), as drafted. Out-of-sample from
2026-11-17T00:00:00Z. Limit 2027-05-17T00:00:00Z.**

Everything above "Results" is fixed (sha256-pinned in `workers/nexus-lab-api/trendGate.test.mjs`, which also checks that
the numbers here are `TREND_GATE_STUDY` in the code). A changed rule is a new registration under a new name.

## What it is, and what it is not

- **It is a conditioner, not a read.** It labels events. It never fires a trade, changes no read, and no worker that
  trades imports it.
- **The question:** does a registered read grade worse when it trades against BTC's 4h trend than with it?
- **What a verdict can license:** one reviewed PR proposing that read's live entries be blocked against BTC's 4h trend.
  Or nothing.
- **What it can never license:** trading only against the trend, inverting a read, or switching anything on by itself.

## Code

- **The label:** `workers/nexus-lab-api/trendGate.mjs` (`btcTrendByHour`, `trendLabel`). It reads only BTC's recorded
  hourly tape (`candle:hist:PERP_BTC_USDC`), through `trend4hByHour`, the same rule `bb_rsi_momentum` and
  `shelf_breakdown_short` use.
- **Count:** `node tools/explorers/trendGateCount.mjs <dir> [days]` (counts only).
- **The judging code** (the time-shift null below) is its own PR, built before any read reaches the bar. It imports this
  label unchanged, the same way `stressGrading.mjs` imports the stress rule.

## The label

- **BTC's 4h trend at an event:** the last COMPLETE UTC 4h BTC bar (00, 04 … 20; all four hours present) that closed at
  or before the event's decision close. Its close is compared with the EMA-20 of complete 4h closes (seeded with the
  first 20 closes' average): above = UP, below = DOWN.
- **WITH:** a LONG while BTC trends UP, or a SHORT while it trends DOWN.
- **AGAINST:** the other way round.
- **UNLABELLED:** fewer than 20 complete 4h BTC bars, an exact tie, or BTC's tape missing at that hour. Left out of the
  study, never counted as either side.
- **Only BTC's trend, one variant.** The event coin's own 4h trend is not registered here: two variants would be two
  tests and a free choice between them after the fact.

## The population

- **The thirteen reads registered when this was signed** (`TREND_GATE_STUDY.reads`): `rsi_reset_deep`, `level_reclaim`,
  `oi_div_reversal`, `session_momentum`, `confluence_follow`, `oi_div_reversal_4h`, `oi_coil_break`, `session_fade`,
  `level_reclaim_tight`, `spot_absorb`, `btc_lead_lag`, `funding_basis_split`, `smart_consensus_2x`. A read registered
  later is not in this study. Four registered reads are left out:
  - `bb_rsi_momentum` and `shelf_breakdown_short` already require their own coin's 4h trend in the rule, so their split
    is mostly mechanical;
  - `session_fade_short` and `oi_div_reversal_4h_long` are one side of a parent already in the study, so they would be
    counted twice.
- **Out-of-sample events only:** after both the read's own registration and this study's start.
- **Main card** (`RECORDED_COINS`). The holdout coins are labelled the same way (with BTC's trend) and shown beside the
  main line, never pooled into it.
- **Outcome:** each event's own graded R as the scoreboard serves it (stop 1.2× H4 ATR-14, target 1.5×, 168h).

## The test

- **Statistic, per read:** mean R of WITH events minus mean R of AGAINST events.
- **Null:** shift BTC's whole trend series in time and relabel.
  - 1,000 shifts, at least 7 days each, wrapping inside the study span; seeded (mulberry32, as the stress judge).
  - Each event's side and R stay fixed; only the label moves.
  - This keeps trends lasting as long as they really do. A plain label shuffle would treat 30 events from one downtrend
    as 30 independent draws.
- **p-value:** two-sided, the share of shifts with a difference at least as far from 0 as the real one.
- **Many reads, one bar:** Holm correction at 0.05 across the reads judged.
- **When:**
  - Each read is judged once, the first time it has 30 WITH and 30 AGAINST out-of-sample events.
  - At the limit, a read with 20 or more events on its smaller side and 30 on the other is judged as it stands.
  - Fewer than 20 on either side at the limit = **NOT_ENOUGH**, with no verdict.

## Verdicts

- **AGAINST_WORSE:** significant after Holm, the AGAINST mean R below the WITH mean R, **and** the AGAINST mean R below 0.
  It licenses one reviewed PR proposing to block that read's live entries against BTC's 4h trend. Nothing switches on by
  itself.
- **LOWER_STILL_POSITIVE:** significantly lower against the trend, but its mean R is still ≥ 0. Licenses nothing (the
  stress study's ruling of 2026-11-04, carried over).
- **NO_DIFFERENCE:** not significant. No gate for that read.
- **WITH_WORSE:** significant the other way. Nothing changes. It is never a licence to trade only against the trend:
  that would be a new read, registered and graded first.
- **NOT_ENOUGH:** see above.

## Count-only check at drafting (2026-11-16, in-sample, decides nothing)

The last 60 days to 2026-11-16T07:00Z, main card, public `/agent/candle-history` + `/agent/oi-history`. BTC fell from
about 82k to about 64k in this window, so most hours were a BTC 4h downtrend.

| Read | Events | WITH | AGAINST |
|---|---|---|---|
| `level_reclaim` | 121 | 6 | 115 |
| `level_reclaim_tight` | 63 | 2 | 61 |
| `oi_div_reversal` | 75 | 17 | 58 |
| `oi_div_reversal_4h` | 147 | 67 | 80 |
| `session_momentum` | 194 | 88 | 106 |
| `session_fade` | 194 | 106 | 88 |
| `confluence_follow` | 145 | 56 | 89 |
| `oi_coil_break` | 89 | 51 | 38 |
| `btc_lead_lag` | 145 | 87 | 58 |

- **Not countable on the public series:** `rsi_reset_deep`, `spot_absorb` (starts 2026-11-20), `funding_basis_split`
  (basis) and `smart_consensus_2x` (smart-money rows). They are in the study; their counts arrive with the scoreboard.
- **What the count already says, before any grade:** `level_reclaim` traded against BTC's trend 95% of the time in a
  down market. That is the read whose longs graded well. A gate switched on by intuition would have turned most of it
  off. That is why this is a study first.
- **Expect some reads to finish without a verdict.** In a one-way market one side fills slowly: `level_reclaim` had 6
  WITH events in 60 days. A read can stay NOT_ENOUGH until the market turns.
- **These counts are in-sample.** Nothing here was graded, and none of it counts.

## Sign-off

- [x] **Signed by borst 2026-11-16** ("sign the trend gate", in a Claude session): the BTC-only label, the population (with
  its four exclusions), the 30/30 bar, the 6-month limit and the verdicts as written.

## Results

(Append below once signed. Never edit above this line after signing.)

### 2026-11-17 · ruling on a case the page doesn't name (borst, before any read reached it)

Not a result. The judge (`workers/nexus-lab-api/trendGrading.mjs`, built 2026-11-17) found one case the page leaves
open: at the limit, both sides with 20 to 29 events (the smaller side has 20 or more, the other fewer than 30). borst
ruled on 2026-11-17, the study's first day, when no read had a single out-of-sample event:

- **At the limit, a read with 20 or more events on BOTH sides is judged as it stands**, whether or not the larger
  side reached 30. The same as the stress study's ruling R2 of 2026-11-04. Fewer than 20 on either side stays
  NOT_ENOUGH.

Everything above Results is unchanged.

### 2026-12-04 · smart_consensus_2x: NO_DIFFERENCE (final)

smart_consensus_2x · **NO_DIFFERENCE** · d = +0.83R (WITH +0.33R − AGAINST −0.50R) · p = 0.221 · Holm threshold 0.05 ·
110 WITH / 54 AGAINST · judged at 2026-12-04T04:17:23.758Z (30/30 cutoff 2026-11-27T04:17:23.758Z + 168h). Recorded by
the daily pipeline watcher from `/intel/axis-backtest` (asOf 2026-12-04T13:53:37.514Z). No gate for this read; nothing
else changes. Holdout (display only): d +0.12R, p 0.833, 84 WITH / 42 AGAINST.

### 2026-12-05 · session_momentum: NO_DIFFERENCE (final)

session_momentum · **NO_DIFFERENCE** · d = −0.07R (WITH +0.18R − AGAINST +0.25R) · p = 1 · Holm threshold 0.05 ·
58 WITH / 59 AGAINST · judged at 2026-12-04T15:00:00.000Z (30/30 cutoff 2026-11-27T15:00:00.000Z + 168h). Recorded by
the daily pipeline watcher from `/intel/axis-backtest` (asOf 2026-12-05T13:53:40.340Z). No gate for this read; nothing
else changes. Holdout (display only): d +0.01R, p 1, 31 WITH / 44 AGAINST.

### 2026-12-05 · session_fade: NO_DIFFERENCE (final)

session_fade · **NO_DIFFERENCE** · d = −0.37R (WITH −0.25R − AGAINST +0.12R) · p = 0.593 · Holm threshold 0.025 ·
59 WITH / 58 AGAINST · judged at 2026-12-04T15:00:00.000Z (30/30 cutoff 2026-11-27T15:00:00.000Z + 168h). Recorded by
the daily pipeline watcher from `/intel/axis-backtest` (asOf 2026-12-05T13:53:40.340Z). No gate for this read; nothing
else changes. Holdout (display only): d −0.28R, p 0.643, 44 WITH / 31 AGAINST.

### 2026-12-05 · funding_basis_split: NO_DIFFERENCE (final)

funding_basis_split · **NO_DIFFERENCE** · d = +0.33R (WITH +0.17R − AGAINST −0.17R) · p = 0.479 · Holm threshold
0.0167 · 49 WITH / 51 AGAINST · judged at 2026-12-04T23:00:04.614Z (30/30 cutoff 2026-11-27T23:00:04.614Z + 168h).
Recorded by the daily pipeline watcher from `/intel/axis-backtest` (asOf 2026-12-05T13:53:40.340Z). No gate for this
read; nothing else changes. Holdout (display only): d +0.56R, p 0.103, 37 WITH / 45 AGAINST.

confluence_follow · **NO_DIFFERENCE** · d = +0.03R (WITH −0.17R − AGAINST −0.19R) · p = 0.973 · Holm threshold 0.025 ·
40 WITH / 43 AGAINST · judged at 2026-12-10T10:00:12.042Z. Recorded by the daily pipeline watcher from
`/intel/axis-backtest` (asOf 2026-12-11T14:15:32.767Z). No gate for this read; nothing else changes.

oi_div_reversal_4h · **NO_DIFFERENCE** · d = −0.55R (WITH −0.63R − AGAINST −0.08R) · p = 0.093 · Holm threshold
0.00833 · 46 WITH / 55 AGAINST · judged at 2026-12-10T10:00:04.585Z. Recorded by the daily pipeline watcher from
`/intel/axis-backtest` (asOf 2026-12-11T14:15:32.767Z). No gate for this read; nothing else changes.

### 2026-12-13 · spot_absorb: NO_DIFFERENCE (final)

spot_absorb · **NO_DIFFERENCE** · d = +0.52R (WITH +0.25R − AGAINST −0.27R) · p = 0.176 · Holm threshold 0.0083 ·
42 WITH / 59 AGAINST · judged at 2026-12-12T20:00:04.883Z (30/30 cutoff 2026-12-05T20:00:04.883Z + 168h). Recorded by the
daily pipeline watcher from `/intel/axis-backtest` (asOf 2026-12-13T13:53:49Z). No gate for this read; nothing else
changes. Holdout (display only): d −0.29R, p 0.279, 57 WITH / 56 AGAINST.

### 2026-12-18 · oi_coil_break: NO_DIFFERENCE (final)

oi_coil_break · **NO_DIFFERENCE** · d = +0.25R (WITH +0.16R − AGAINST −0.08R) · p = 0.626 · Holm threshold 0.01667 ·
58 WITH / 38 AGAINST · judged at 2026-12-17T09:00:00.000Z. Recorded by the daily pipeline watcher from
`/intel/axis-backtest` (asOf 2026-12-18T14:17:55.492Z). No gate for this read; nothing else changes.
