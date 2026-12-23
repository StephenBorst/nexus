# `oi_flush_snap` · pre-registration

**PAPER ONLY.** Started on borst's go, 2026-12-23. A paper strategy needs no signature (`open-observatory.md`): this page is
the frozen rule, written before any result. **Out-of-sample events start at 2026-12-24T00:00:00Z**, the next 00:00 UTC after
the registration PR merges. If it merges later, the start moves with it, in that PR.
Batch 15, one read, drafted from the signed template (`docs/research/prereg-template.md`).
Counted with `powerCheck.mjs --batch=15 --hurdle --overlap`. No return, hit rate or R of this rule has been computed on any data.

Everything above "Results" is fixed once merged. A changed rule, or a changed exit, is a new registration under a new name.

## Why this read exists

**When traders are forced out in a hurry, does price snap back once the forcing stops?**
A forced seller sells at any price. The sign of it is price falling hard while open interest falls with it: positions are being
closed, not opened. When that ends, nobody is left selling for that reason. This read waits for the end instead of guessing it.

`liquidation_flush_absorb` asks a near question with our recorded liquidation prints and has lost so far (−0.31R a trade over 37
events at the time of drafting). Three things differ here, all decided before counting:

- **The evidence.** OKX's open interest in coins, a far bigger book than ours, instead of recorded liquidation prints.
- **The entry.** Price must first take back 38.2% of the flush without making a new low.
- **The exit.** A quick target and a one-day limit, below.

This is a guess from the mechanics. The cousin's record is a reason for doubt, and it is said here so nobody finds it later.

## Shared terms

- **Code.** `oiFlushSnapEvents` in `workers/nexus-lab-api/oiFlushSnap.mjs`. Fingerprinted at registration.
- **Out of sample only.** Events count from the start above. Nothing before it ever counts.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO, never pooled into the main card.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random
  entries. They feed the money gate only. Nothing here loosens any of them.
- **Brain + house run.** Paper only, via `REGISTERED_READ`. The first 30 trades use the arithmetic in `open-observatory.md`.

## The rule

Inputs, all the coin's own: hourly candles (`candle:hist`), OKX's open interest in **coins** (`okxoi:hist`), recorded funding
(`oi:hist`). Everything is read at the top of an hour: price is the close of the bar that just ended, open interest is its bar
that just ended. For a LONG (a SHORT is the exact mirror):

- **Flush.** Over **4 hours** price fell by at least **0.75** of the coin's 4h ATR-14, and OKX's open interest fell too.
- **Forced.** That 4-hour change in open interest ranks at or below the **10th percentile** of the coin's own changes over the
  prior **720 hours** (30 days, at least **360** readings, mid-rank).
- **Turn.** From **2 to 8 hours** after the flush, the first hourly close that has taken back at least **38.2%** of the way from
  the flush's lowest wick to where price stood before it. A new low before that close cancels it: the flush wasn't over.
- **Funding reset.** At that close, funding ranks at or below the middle (**50th percentile**) of its own prior 30 days (same
  minimums): the side that was forced out is no longer paying up to be long. If that check fails at the first turn, the flush is
  dropped, not retried.
- **Side.** Selling flush → **LONG**. Buying flush (price up hard, open interest down hard) → **SHORT**.
- **Stamped** at the turn's close. **Cooldown 24h** per coin, in the order the turns happen.

Two hours is the earliest turn because an OKX reading counts as in time up to two hours after its bar closed
(`OKX_OI_LATE_MS`). Later ones are treated as missing. So the live strategy always had what the grader uses. With no usable OKX
reading for 14 hours it sits out and says so. It never falls back to Orderly's open interest.

## The contract: its own exit

This is the first read that does not trade the house contract. The exit is part of the rule and is fixed here.

| | House contract | This read (`R_CONTRACT_SNAP`) |
|---|---|---|
| Stop | 1.2× H4 ATR-14 | 1.2× H4 ATR-14 |
| Target | 1.5R | **0.75R** |
| Time stop | 168h | **24h** |
| Win rate to break even, before costs | 40% | **57%** |

- **A higher win rate is built in, and is not a result.** A closer target is hit more often by anything, random entries included.
  Its win rate means nothing without the 57% beside it.
- **Compared like for like.** Its random entries, its as-traded line, its paper run and its 30-trade random check all use this
  same exit. Its R is not comparable with another read's R.
- **Time stops.** The R record books a trade that touches neither level in 24 hours as 0R. The as-traded line and the paper run
  close it at the market. With one day to run, expect many of them.
- **The stop is not under the flush's low.** It is the same ATR stop as everywhere else, so the exit is the one new thing.
- **Paper only.** The code refuses this exit on any live agent, with no lift.

## Overlap

Same coin and side within 24h of the other read's event, last 60 days, main card. Chance = the same count with the other
read's events moved 3 days either way. The highest overlaps, then the ones furthest above chance:

| Read | Overlap | Chance |
|---|---|---|
| `session_fade` | **53.8%** | 51.9% |
| `spot_lead_basis` | **52.6%** | 49.4% |
| `session_momentum` | **51.3%** | 36.5% |
| `funding_basis_split` | **51.3%** | 42.9% |
| `bb_rsi_momentum` | 46.2% | 42.9% |
| `level_reclaim` | 38.5% | 25.0% |
| `range_z_fade` | 35.9% | 23.7% |
| `liquidation_flush_absorb` | 33.3% | 27.6% |

**Four are just over the 50% line.** Batch 12's cap (over 50% with the closest relative = the same bet) is no condition for paper
(`open-observatory.md`), so whether it runs is borst's call at the merge, with this table in front of him.

What the numbers mean:

- Three of the four fire so often that chance alone gives 43 to 52%. `session_momentum` is the real one: 15 points above chance.
- Its nearest relative by idea, `liquidation_flush_absorb`, is within six hours of 12 of the 78 events.
- It isn't the setting. 54 settings were counted (a 4, 6 or 12-hour flush; 0.75, 1 or 1.5 ATR; the lowest 5, 10 or 20%; 38.2 or
  50% taken back). Every one is over 50% with at least one read.

**`OVERLAP_PAIRS` on registration:** with `session_momentum`, `level_reclaim` and `liquidation_flush_absorb`. It sits in the
`washout` family.

## Count-only power check · 2026-12-23

Data: the public series read 2026-12-23 05:46 UTC. OKX's open interest starts on 2026-10-23 and the rule needs 15 days of it, so
the first event possible is in early November: about **45 days** of counting, not 60.

| | Events (~45d) | Longs | Up to Nov 23 | After |
|---|---|---|---|---|
| **Main card (11 coins)** | **78** | **48 (62%)** | 24 (20 long) | 54 (28 long) |
| Holdout (8 coins) | 55 | | | |

- That is about 100 in 60 days, the size every batch aims for.
- **How the setting was picked:** by count alone. Several of the 54 land near that size; this is the one with the shortest flush
  and the stricter 10% cut. No outcome of any of them was looked at.
- Per coin: BTC 7 · ETH 6 · SOL 11 · XRP 7 · DOGE 7 · BNB 4 · ARB 6 · AVAX 7 · LINK 7 · HYPE 7 · WLD 9. All 78 land on an hour the
  grader can grade.
- **Clustered:** the 78 events fall in 59 distinct hours. Coins flush together, so 78 events are fewer than 78 separate bets.

## Expected after fees, each side

These are stated expectations from the rule's mechanics, written before any return is computed. They license nothing, change
no bar and are never a gate.

The cost every trade pays: 2.5 bps taker on entry + 2.5 bps on exit (5 bps round trip), plus the funding paid while held
(`net = move − fees − funding`).

- **Long:** expected to earn more than +5 bps a trade after fees and funding, because the forced sellers are done. Funding at
  entry, by construction: in the lower half of its own month. In a falling tape: it catches bounces inside a decline, and loses
  when one flush leads to the next.
- **Short:** expected to earn about nothing, 0 to +5 bps a trade after fees and funding. Squeezes run further than they should
  and the drift that follows is weaker. In a rising tape: it loses.
- **Cost hurdle (count-only):**
  - **Longs:** median stop 301 bps over 48 events. Fees = 0.017 R a trade, break-even win rate 58.1%.
  - **Shorts:** median stop 319 bps over 30 events. Fees = 0.016 R a trade, break-even win rate 58.0%.
- **If a side beats random but ends ≤ 0 after fees:** it is said as "beat random entries, lost money after costs" and is
  not read as support for the side.

## Results

(Append below. Never edit above this line.)

Registered 2026-12-23 on branch claude/peaceful-gates-irma4g. Fingerprint: 31 events, sha256
`0902eefb660c1661ea1adb199191f2350c3e4f7862e29c84ad270e0693f50350` (on tape set 4).
