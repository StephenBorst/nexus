# `oi_coil_break_okx` · pre-registration

**SIGNED.** Signed by borst in session on 2026-12-22 ("Go ahead with both, paper-only … Sign oi_coil_break_okx now, and
confirm it stays mapped to the same family/idea slot as oi_coil_break_v2 so sibling counting stays clean").
**Out-of-sample events start at 2026-12-23T00:00:00Z**, the next 00:00 UTC after the registration PR merges. The
registration PR wired it and its house paper run (below). Paper only.
Batch 13 (2026-12-22), one read: "candidate C" of the strategy audit of 2026-12-22, drafted from the
signed template (`docs/research/prereg-template.md`) at borst's request. Counted with
`powerCheck.mjs <dir> 58 --batch=13 --hurdle --overlap`. No return, hit rate or R of this rule has been computed on any data.

Everything above "Results" is fixed once signed. A changed rule is a new registration under a new name.

## Why this read exists

`oi_coil_break_v2` says: positions build up while the price goes nowhere, then the price leaves its range, so follow it.
It reads the build-up from Orderly's own open interest. Orderly's book is small: about 220 BTC were open there on
2026-12-22, against about 31,000 BTC on OKX's USDT perp. On a small book a few traders can move open interest by 3%, and
that says little about the market.

This read changes **one thing**: whose open interest decides that positions built up. Same settings, same code, same
prices, same trade. If it does better than v2 from here, Orderly's open interest was the weak part. If both fail, the idea
is. It is a test of the data, not a new idea, and it is not a second independent bet (see Overlap).

What was known when it was drafted, said once. `oi_coil_break` and `oi_coil_break_v2` are public and graded on Orderly's
data (their numbers are on /proof), and this read was picked because that idea is on the board. OKX's numbers were counted
only. Of the four candidates in that audit, `range_z_fade` is drafted and unsigned, one waits for clean data, and one was
dropped. BTC's 30-day return has not been in an "up" day since 2026-10-27, so this was drafted in a falling market.

## Shared terms

- **Code.** The generator `oiCoilBreakOkxEvents` in `workers/nexus-lab-api/explorerDrafts13.mjs`. It hands
  `oiCoilBreakV2Events`, the registered body, the same price rows with OKX's open interest in them. It moves UNCHANGED
  into the registry on registration.
- **Frozen by its events.** On the draft test's three seeded tapes it fires 33 events,
  sha256 `af84215347c0279f61d6a9ba16f254b9d0352c0bcaa834c13ad874e3d6ed19ff`. The registration PR adds the official
  fingerprint and must leave this one unmoved.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit
  line (fees in), counted from registration.
- **Out of sample only.** Events count from the next 00:00 UTC after the registration PR merges.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO from registration, never pooled into the main card.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random
  entries. Nothing here loosens any of them.
- **Brain + house run.** Paper only, via `REGISTERED_READ`. The house run is judged by its own page
  (`paper-judgment-house-run-oi-coil-break-okx.md`), drafted beside this one. Sign both, so the run counts from 0 trades.

## The rule

Every setting is `oi_coil_break_v2`'s (`OI_COIL_OKX` = `OI_COIL_V2`, the same frozen object):

- **Coil,** decided at hour h: OKX open interest rose at least **3%** over the prior 24h, and |24h return| ranks at or
  below the **30th** percentile of |24h return| over the prior 30 days (mid-rank; needs at least 15 days). The return comes
  from the coin's own recorded Orderly price, as in v2.
- **Break:** within 12h after the coil hour, the first hourly candle that closes above the high of the 24 candles ending at
  the coil hour goes LONG; one that closes below their low goes SHORT. Stamped at that candle's close. All 24 range candles
  must exist. Each coil has at most one break, its first.
- **One event per 24h,** decided in the order the breaks happen: a break counts when its coil formed at least 24h after the
  last counted break.

What is new is only how OKX's number is read (`okxoi:hist:{COIN}`):

- **In coins, never dollars.** Open interest in dollars rises when the price does, with nobody opening a position.
- **At the end of its bar.** OKX stamps a bar at its open, `t`, and the value moves until it closes. It is used as the
  open interest of `t + 1h`, never earlier.
- **Only if we had it in time.** OKX refuses some of our calls, and the recorder fetches a refused hour later. An hour's
  value counts only if it was recorded within **2 hours** of its bar closing. The earliest a break can be stamped is 2 hours
  after its coil, so anything in hand by then was in hand for the trade. A later one is read as missing, by the brain and by
  the grader alike. Without this rule the scoreboard would grade trades the paper run could never have taken.

## The contract

The frozen outright contract every read uses: 1.2× H4 ATR-14 stop, 1.5R target, 168h time stop. One leg, no hedge. In a
falling tape the longs take the fall, and in a rising one the shorts take the rise. The stage bars compare each side with
random entries on that same side. The 30-trade paper verdict doesn't subtract the market's move.

## Overlap

Same coin and side within 24h of the other read's event, last 58 days, main card. Chance = the same count with the other
read's events moved 3 days either way.

| Read | Overlap | Chance |
|---|---|---|
| `oi_coil_break_v2` | **46.5%** | 29.8% |
| `oi_coil_break` | 46.5% | 29.8% |
| `disbelief_squeeze_long` | 27.3% | 12.6% |
| `oi_trend_confirm` | 33.3% | 19.7% |
| `or_squeeze_break` | 29.3% | 22.7% |
| `bb_rsi_momentum` | 67.7% | 50.5% |

- By half: 47.4% of the first 38 events overlap v2, and 45.9% of the last 61. Steady.
- So changing the data changes about half of the trades. The other half is v2's bet again, and that half is one bet.
- **No kill rule** (borst, 2026-12-22). Sharing trades with v2 is the design: the two are compared.
- **One family** (borst, 2026-12-22). `oi_coil_break`, `oi_coil_break_v2` and this read are one idea. If v2 and this read both
  pass, that is **one idea passing, never two**, and it is said that way wherever their results are shown together.
- **The last coil variant** (borst, 2026-12-22). No further version of the coil break is registered after this one.

**`OVERLAP_PAIRS` on registration:** `oi_coil_break_okx` × each of `oi_coil_break`, `oi_coil_break_v2`, `oi_trend_confirm`,
`or_squeeze_break`, `disbelief_squeeze_long`.

## Count-only power check · 2026-12-22

Data: the public series read 2026-12-22, and OKX's own open-interest history. OKX keeps 60 days and the rule needs a day
before its first coil, so the count covers **58 days**. The bar, as every batch: about **100 events in 60 days** on the main
card.

| | Events (58d) | Longs | First 29 days | Last 29 days |
|---|---|---|---|---|
| **Main card (11 coins)** | **99** | **43 (43%)** | 38 (39% long) | 61 (46% long) |
| Holdout (8 coins) | 83 | | | |

- 99 in 58 days is 102 in 60: it meets the bar with nothing to spare. v2's rule on Orderly's open interest fired 157 times
  over the same days.
- Per coin: BTC 5 · ETH 12 · SOL 6 · XRP 10 · DOGE 8 · BNB 9 · ARB 11 · AVAX 12 · LINK 9 · HYPE 7 · WLD 10. All 99 land on
  an hour the grader can grade.
- **Clustered:** the 99 events fall in 83 distinct hours.
- **Pace on paper:** one position at a time gives roughly 38 trades in 58 days, assuming about 22 hours a trade, so a
  30-trade verdict in about 45 days.
- **The recorder holds the same data.** On 2026-12-22 the live series held 18,357 rows for the 19 coins with no gap inside
  it. All 18,281 that a direct pull from OKX also held were identical.

## Expected after fees, each side

These are stated expectations from the rule's mechanics, written before any return is computed. They license nothing, change
no bar and are never a gate.

The cost every trade pays: 2.5 bps taker on entry + 2.5 bps on exit (5 bps round trip), plus the funding paid while held
(`net = move − fees − funding`).

- **Long:** expected to earn more than +10 bps a trade after fees and funding, because positions that built up in a flat
  market have to act when the price leaves the range, and the shorts among them buy. Funding at entry, by construction:
  either. In a falling tape: an upward break fails more often, so it should beat random longs and may still lose money.
- **Short:** expected to earn more than +10 bps a trade after fees and funding, for the mirror reason: trapped longs sell.
  Funding at entry, by construction: either. In a rising tape: a downward break fails more often, so it should beat random
  shorts and may still lose money.
- **Cost hurdle (count-only):**
  - **Longs:** median stop 260 bps over 43 events. Fees = 0.019 R a trade, break-even win rate 40.8%.
  - **Shorts:** median stop 270 bps over 56 events. Fees = 0.018 R a trade, break-even win rate 40.7%.
- **If a side beats random but ends ≤ 0 after fees:** it is said as "beat random entries, lost money after costs" and is
  not read as support for the side.

## Cost

- **Scoreboard CPU:** about 100 ms a pass over 19 coins, local node, the same as v2 (it runs v2's body). The registration PR
  times the whole board (`tools/perf/scoreboardCpu.mjs`). One new series a coin to load.
- **`/lab` first load:** this draft adds **0 bytes**: no built file contains any file it touches. A trial build with the
  registration and house-run entries added about **20 bytes** gzip to `/lab` (1,069,807 → 1,069,827) and 9 to `/perp`
  (1,381,114 → 1,381,123). Corrected 2026-12-22: this page first said +162 and +1,930. That was the build, not this read:
  the same source builds two ways, about 2 KB apart on `/perp`, and the first figures compared one way with the other. The
  registration PR checks both.

## What the registration PR must also do

- **Check the recorder's `late` mark began before the counted start.** `okxOi.mjs` marks a row `late: true` when it is recorded
  more than 2 hours after its bar closed (`OKX_OI_LATE_MS`), for bars closing from `lateSince` on (`/intel/okx-oi`). Older rows
  carry no mark, so the backfill must be complete too (`missing` 0) before the counted start: then every unmarked row was
  already in hand when the first live hour ran.
- Move the generator out of the drafts file unchanged. Fingerprint (a tape set with OKX's open interest),
  `pipeline-stages.json`, the timeline's first event, the `OVERLAP_PAIRS` lines.
- `okxOiHist` joins `READ_SERIES`: the brain, the scoreboard, parity and the paid-feed gate all load it. The recorder's own
  series is never trimmed and `ARCHIVE_KEYS` is built from `READ_SERIES`, so decide there: archive it too, or name it as the one
  series that needs no archive. The recorder's "recording only" test is replaced by one naming its readers.
- An OKX series that is unread or stale = the read sits out with its reason. It never falls back to Orderly's open interest.
- Brain wiring through `REGISTERED_READ` with the hour-by-hour parity test, refused calls included.
- The house run, on its signed judgment page.
- Re-run the count on the signing day and record it under Results. Pass the bundle budget with the cap unchanged.

## Sign-off

Decisions for borst:

1. **Sign the rule as drafted** (v2's settings, OKX's open interest in coins, the 2-hour rule), or drop it?
2. **No kill rule on the overlap with v2, one family with it, and no coil variant after this one**, as you ruled on 2026-12-22?
3. **House run** wired in the registration PR, judged by its own page (sign both)?

Signed by borst in session on 2026-12-22: "Go ahead with both, paper-only … Sign oi_coil_break_okx now, and confirm it stays
mapped to the same family/idea slot as oi_coil_break_v2 so sibling counting stays clean." The three decisions as drafted.

## Results

(Append below. Never edit above this line.)

Registered 2026-12-22 by the registration PR on branch claude/quirky-davinci-cv4pj5. Counted start: 2026-12-23T00:00:00Z
(the next 00:00 UTC after the registration PR merges; Dec 23 only if merged Dec 22 UTC). Fingerprint: 68 events, sha256
`022215559a5b9f927f6d3e07e73e8c47f06e93a62cba9c6dbb71a8773c094630` (on tape set 4: set 1's tapes with a seeded OKX
open-interest series). The draft test's hash is unmoved (33 events, the one stated above).

**The count on the signing day** (public series read 2026-12-22 17:39 UTC, 58 days): 102 main-card events (44 long), 40 in the
first half and 62 in the second, 83 on the holdout, all 102 on an hour the grader can grade. Overlap with
`oi_coil_break_v2` 46.1% (chance 29.9%). Median stop 263 bps long, 265 bps short; break-even win rate 40.8% on each side.

**The recorder.** Late rows are marked for bars closing from 2026-12-22T10:11:20Z on, before the counted start. All 19 coins
had 0 hours missing, and every hour since then had arrived in time.

**Choices the page left open.**
- `okxOiHist` joined `READ_SERIES`, so the brain, the scoreboard and parity read one series, and the history archive copies it
  like the others. Only this read loads it (`seriesFor`), so a failed OKX read never makes another read sit a coin out.
- "Stale" for the brain = no usable OKX value for 14 hours. That is longer than an event can outlive its last OKX value
  (12 hours to break, 1 to close, 1 live), so sitting out never skips an event the scoreboard grades.
- On the main card SUI (a holdout coin) gets no OKX series, as with its basis and CVD.

**One family, checked in code.** `familyOf` puts it in `breakout` with v1 and v2, and `OVERLAP_PAIRS` pairs it with both. Both
passing is one idea passing.
