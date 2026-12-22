# `range_z_fade` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-22 ("Go ahead and sign and register `range_z_fade` for paper only").
**Out-of-sample events start at 2026-12-23T00:00:00Z**, the next 00:00 UTC after the registration PR merges. The
registration PR wired it and its house paper run (Results). Paper only.
Batch 12 (2026-12-22), one read, drafted from the signed template (`docs/research/prereg-template.md`).
Counted with `powerCheck.mjs --batch=12 --hurdle --overlap`. No return, hit rate or R of this rule has been computed on any data.

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

Every registered read either follows a move or fades one after a trigger: open interest, a broken level, the New York
open, BTC. None asks the plainest range question: **a coin has gone nowhere for three days and has now stretched away from
its own average. Does it come back?** The strategy audit of 2026-12-22 listed quiet, sideways ranges as untested ground.

This is the second draft of that idea. An earlier rule fired about 36 times in 60 days, too few to grade, and was dropped on
that count. No outcome of either draft was looked at. In the same count-only scan, two other drafts were dropped: a
Nasdaq-leads-crypto rule (over half of the hourly Nasdaq bars are empty) and a market-wide spot-flow rule (19 distinct moments).

It was drafted in a falling market. BTC's 30-day return has not been in an "up" day since 2026-10-27. The rule is symmetric
and its events split 51 / 49, but a fade meets very different odds in a trend, and this page can't promise how it does in one.

## Shared terms

- **Code.** The generator `rangeZFadeEvents` in `workers/nexus-lab-api/explorerDrafts12.mjs`. It moves UNCHANGED into the
  registry on registration.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit
  line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main card.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random
  entries. Nothing here loosens any of them.
- **Brain + house run.** Paper only, via `REGISTERED_READ`. The house run needs its own signed judgment page.

## The rule

One input: the coin's own hourly closes (`candle:hist`). At each closed hour, with all 73 closes from 72 hours ago to now
recorded (a hole in the window means no reading):

- **Going nowhere.** Efficiency = the size of the net move over 72 hours ÷ the sum of the 72 hourly moves (sizes). 0 is
  pure chop, 1 is a straight line. It is ranked against the coin's own efficiency over the prior **720 hours** (30 days),
  mid-rank, with **at least 300** readings before anything fires. It must be at or below the **40th percentile**.
- **Stretched.** z = (this close − the average of the last 72 closes) ÷ their standard deviation. Its size must be at least
  **1.75**.
- **Side.** z above zero → **SHORT**. z below zero → **LONG**.
- **Stamped** at the close of that hour. **Cooldown 24h** per coin.

## The contract

The frozen outright contract every read uses: 1.2× H4 ATR-14 stop, 1.5R target, 168h time stop. One leg, no hedge. In a
falling tape the longs take the fall, and in a rising one the shorts take the rise. The stage bars compare each side with
random entries on that same side. The 30-trade paper verdict doesn't subtract the market's move.

## Overlap

Same coin and side within 24h of the other read's event, last 60 days, main card. Chance = the same count with the other
read's events moved 3 days either way.

| Read | Overlap | Chance |
|---|---|---|
| `level_reclaim` | **40.1%** | 20.7% |
| `sfp_oi_trap` | 31.7% | 16.8% |
| `level_reclaim_tight` | 23.4% | 9.3% |
| `oi_div_reversal` | 24.0% | 13.8% |
| `session_fade` | 50.9% | 41.6% |

`level_reclaim` is the closest relative: both buy a dip that didn't follow through. The two halves of the window disagree:
**57.6%** of the first 30 days' 59 events overlap it, and 30.6% of the second 30 days' 108.

### The kill rule

**If more than 50% of its main-card events have a `level_reclaim` event on the same coin and side within 24h, this read is
that read's bet again and it is dropped.** Exactly 50% is not over. It is checked three times:

1. **At drafting** (60 days to 2026-12-22): 40.1%. It stands.
2. **On the day it is signed**, on 60 fresh days, with the command above. Over 50% = not registered, and this page is
   marked KILLED.
3. **Once on new data**, at its first 50 main-card events after registration. Over 50% = borst archives it by hand. Its
   record stays public.

The halves are printed each time and never decide.

**`OVERLAP_PAIRS` on registration:** `level_reclaim` × `range_z_fade`.

## Count-only power check · 2026-12-22

Data: the public series read 2026-12-22. The bar, as every batch: about **100 events in 60 days** on the main card.

| | Events (60d) | Longs | First 30 days | Second 30 days |
|---|---|---|---|---|
| **Main card (11 coins)** | **167** | **86 (51%)** | 59 (59% long) | 108 (47% long) |
| Holdout (8 coins) | 108 | | | |

- Per coin: BTC 13 · ETH 12 · SOL 16 · XRP 17 · DOGE 19 · BNB 14 · ARB 16 · AVAX 19 · LINK 15 · HYPE 14 · WLD 12. 166 of
  the 167 land on an hour the grader can grade.
- **Clustered:** the 167 events fall in 113 distinct hours, so the coins often stretch together. They are not 167
  independent bets.
- **Pace on paper:** one position at a time gives roughly 31 trades in 60 days, assuming about 22 hours a trade, so a
  30-trade verdict in about two months.

## Expected after fees, each side

These are stated expectations from the rule's mechanics, written before any return is computed. They license nothing, change
no bar and are never a gate.

The cost every trade pays: 2.5 bps taker on entry + 2.5 bps on exit (5 bps round trip), plus the funding paid while held
(`net = move − fees − funding`).

- **Long:** expected to earn more than +10 bps a trade after fees and funding, because in a market with no direction a
  close 1.75 deviations under its three-day average is more often a temporary push than the start of a move. Funding at
  entry, by construction: either. In a falling tape: a range that breaks down is exactly where this side loses, so it
  should beat random longs and may still lose money.
- **Short:** expected to earn more than +10 bps a trade after fees and funding, for the mirror reason. Funding at entry, by
  construction: either. In a rising tape: a range that breaks up is where this side loses, so it should beat random shorts
  and may still lose money.
- **Cost hurdle (count-only):**
  - **Longs:** median stop 259 bps over 86 events. Fees = 0.019 R a trade, break-even win rate 40.8%.
  - **Shorts:** median stop 255 bps over 81 events. Fees = 0.020 R a trade, break-even win rate 40.8%.
- **If a side beats random but ends ≤ 0 after fees:** it is said as "beat random entries, lost money after costs" and is
  not read as support for the side.

## Cost

- **Scoreboard CPU:** 18 ms a pass over 19 coins, local node. The registration PR times the whole board
  (`tools/perf/scoreboardCpu.mjs`).
- **`/lab` first load:** this draft adds **0 bytes** (no page imports it). A trial build with the registration and house-run
  entries added measured **+24 bytes** gzip: 1,161,852 → 1,161,876, under the unchanged cap of 1,163,721.

## What the registration PR must also do

- Re-run the overlap count on the day of signing and record it under Results.
- Move the generator out of the drafts file unchanged. Fingerprint, `pipeline-stages.json`, the timeline's first event, the
  `OVERLAP_PAIRS` line.
- Brain wiring through `REGISTERED_READ` with the hour-by-hour parity test. Its input is `candle:hist` only.
- The house run, once its own judgment page is signed.
- Pass the bundle budget with the cap unchanged.

## Sign-off

Signed by borst in session on 2026-12-22: "Go ahead and sign and register `range_z_fade` for paper only as a separate PR off
fresh `main` … My 40% hold was based on misreading the drafting-day measurement as the cap; since #888 always had a 50% cap
and recent 30-day overlap fell to 33.9% (42.3% overall), 42.3% passes. … Leave the 50-signal >50% overlap kill check …
untouched."

## Results

(Append below. Never edit above this line.)

Registered 2026-12-22 by the registration PR on branch claude/quirky-davinci-cv4pj5. Counted start: 2026-12-23T00:00:00Z
(the next 00:00 UTC after the registration PR merges; Dec 23 only if merged Dec 22 UTC). Fingerprint: 77 events, sha256
`0bec03f800da8cd91d62c7bf3df2cb78558e3f0400330fc3e142b86bd71ceaec` (on tape set 1). The generator moved
unchanged from `explorerDrafts12.mjs` into `workers/nexus-lab-api/rangeZFade.mjs`.

**The kill check on the signing day (check 2 of 3): it stands.** Public series read 2026-12-22 17:39 UTC, 60 days, main card.
Same coin and side as a `level_reclaim` event within 24h:

| Window | Events | Longs | Overlap |
|---|---|---|---|
| **All 60 days** | 168 | 86 | **42.3%** (71 of 168) |
| First 30 days | 59 | 35 | 57.6% |
| Last 30 days | 109 | 51 | 33.9% |
| Chance (`level_reclaim` moved 3 days either way) | | | 20.5% |

The rule decides on the 60-day number alone: 42.3% is not over 50%. The halves are printed and don't decide. The first half
on its own would have been over, and overlap at twice chance is real, which is why the two reads are grouped below.

**The cap is 50%, and always was.** This page has said 50% since it was first published (#888). The 40.1% in its overlap
table was the share measured on the drafting day, never a limit. Earlier on 2026-12-22 borst paused the signing at 40% ("If
it's 40% or higher, stop"), having read that measurement as the cap. He lifted the pause the same day, in the words under
Sign-off. No number in the rule or the kill rule moved.

**Check 3 is still ahead, unchanged:** once, at its first 50 main-card events after registration, over 50% = borst archives
it by hand. `open-observatory.md` lists this page's overlap rule among those it replaced for paper; borst kept this check when
he signed.

**Drafted in a falling market.** BTC's 30-day return has not been in an "up" day since 2026-10-27, so every count here comes
from one kind of market. `level_reclaim`'s own first 30 paper trades, in that market, were recorded as a FAIL (−68.3 bps a
trade after costs, 2026-12-14). A related fade can meet the same weather.

**Grouped with `level_reclaim`, so failed moves don't count twice.** Both sit in the `bounce` family
(`app/lib/engineFamilies.mjs`), and `OVERLAP_PAIRS` pairs them. When both hold the same coin and side, that is one family
agreeing. Both passing is not two independent passes.

**The rest of the signing-day count.** 168 main-card events, 86 long and 82 short, in 114 distinct hours; 167 on an hour the
grader can grade; 109 on the holdout. Per coin: BTC 13 · ETH 12 · SOL 16 · XRP 17 · DOGE 19 · BNB 14 · ARB 16 · AVAX 19 ·
LINK 15 · HYPE 14 · WLD 13. Median stop 259 bps long, 256 bps short; fees 0.019 R and 0.020 R; break-even win rate 40.8% on
each side. Other overlaps (chance): `sfp_oi_trap` 33.3% (17.0%), `level_reclaim_tight` 25.0% (9.2%), `oi_div_reversal` 23.8%
(13.7%), `session_fade` 50.6% (41.4%), `session_fade_up_normal` 22.6% (16.1%), `oi_div_reversal_4h` 29.8% (25.0%),
`session_fade_short` 23.8% (19.3%). No return, hit rate or R was computed.

**The house run** has no judgment page of its own: `open-observatory.md` (2026-12-22) fixed the first-30 arithmetic for every
such bot, and its table carries this one's house id.
