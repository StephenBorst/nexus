# `xs_regime_momo` · pre-registration

**PAPER ONLY.** Started on borst's go, 2026-12-23. A paper strategy needs no signature (`open-observatory.md`): this page is
the frozen rule, written before any result. **Out-of-sample events start at 2026-12-24T00:00:00Z**, the next 00:00 UTC after
the registration PR merges. If it merges later, the start moves with it, in that PR.
Batch 14, one read, drafted from the signed template (`docs/research/prereg-template.md`).
Counted with `powerCheck.mjs --batch=14 --hurdle --overlap`. No return, hit rate or R of this rule has been computed on any data.

Everything above "Results" is fixed once merged. A changed rule is a new registration under a new name.

## Why this read exists

**When BTC leans one way, are the coins already ahead of it (or behind it) the ones to trade, if you wait for a pullback?**
Most running strategies look at one coin at a time. This one ranks the coins against each other and lets BTC's 4h trend pick
the direction: the strongest coins on a dip when BTC is up, the weakest coins on a bounce when BTC is down.

`trend_pullback_reclaim` (batch 7, dropped before registration) wanted a pullback where the coin's trend and BTC's agree. It
never ranked the coins.
`relative_reversal` ranks a coin against the same group and bets the other way, at the extremes.

It was drafted in a mostly falling market: 60 of the 93 events counted below are shorts.

## Shared terms

- **Code.** `xsRegimeMomoEvents` in `workers/nexus-lab-api/xsRegimeMomo.mjs`. Fingerprinted at registration.
- **Grading.** The frozen R contract: stop 1.2× H4 ATR-14, target 1.5× the stop, 168h. Plus the as-traded graded-exit
  line (fees in), counted from registration.
- **Out of sample only.** Events count from the start above. Nothing before it ever counts.
- **Holdout.** Graded separately on ZEC NEAR SUI PUMP ENA ONDO INJ ZRO, never pooled into the main card. A holdout coin is
  held against the main card's ranking and never joins it.
- **Bars.** The frozen bars (`docs/research/pipeline-bars-freeze.md`, `PIPELINE_RULES`), each side against its own random
  entries. They feed the money gate only. Nothing here loosens any of them.
- **Brain + house run.** Paper only, via `REGISTERED_READ`. The first 30 trades use the arithmetic in `open-observatory.md`.

## The rule

Inputs: hourly closes (`candle:hist`) of the 11 main-card coins, and the coin's own recorded funding (`oi:hist`). At the close
of each hour:

- **Direction.** BTC's last complete 4h close against the EMA-20 of its complete 4h closes, the same rule the trend study
  uses. Above = **UP**, below = **DOWN**. Neither yet = nothing fires.
- **Strength.** The coin's move over the last **72 hours** minus BTC's (log moves), divided by the coin's own normal 72-hour
  move: the standard deviation of its last 72 hourly moves × √72. BTC is the yardstick and is never traded.
- **Ranked.** The other ten coins are ranked. UP takes the **three strongest**, DOWN the **three weakest**. A holdout coin
  qualifies when it is at least as strong as the third strongest (or as weak as the third weakest).
- **Pullback.** The coin's last **6 hours** went against that direction by at least **0.75** of its normal six-hour move (the
  same hourly deviation × √6). UP needs a dip, DOWN a bounce.
- **Funding check.** Its funding is ranked in its own prior **720 hours** (30 days, at least **360** readings, mid-rank). No
  LONG at or above its **80th percentile**, no SHORT at or below its **20th**: that side is already crowded. Unread = skip.
- **Side.** UP → **LONG**. DOWN → **SHORT**. **Stamped** at the close of the hour. **Cooldown 24h** per coin.

If any of the 11 coins is missing a close inside its 72-hour window, that hour has no ranking and nothing fires. One missed
hour on one coin therefore quiets the whole strategy for three days. 1,294 of the last 1,440 hours could be ranked.

## The contract

The frozen outright contract every read uses: 1.2× H4 ATR-14 stop, 1.5R target, 168h time stop. One leg, no hedge: it does
not short the weak coins against the strong ones, so it still carries the market's own move. In a falling tape it is mostly
short, in a rising one mostly long. A market that keeps crossing its 4h average flips it back and forth, and that is its
worst weather.

## Overlap

Same coin and side within 24h of the other read's event, last 60 days, main card. Chance = the same count with the other
read's events moved 3 days either way. The closest first by overlap, then every other read above 40%:

| Read | Overlap | Chance |
|---|---|---|
| `bb_rsi_momentum` | **73.1%** | 49.5% |
| `smart_consensus_2x` | 61.3% | 57.5% |
| `session_momentum` | 58.1% | 47.3% |
| `spot_lead_basis` | 51.6% | 54.3% |
| `session_fade` | 49.5% | 41.4% |
| `funding_basis_split` | 48.4% | 33.9% |
| `btc_lead_lag` | 46.2% | 45.2% |

**It is over the 50% line.** Batch 12's cap (over 50% with the closest relative = the same bet) would drop it. That cap is no
condition for paper (`open-observatory.md`), so whether it runs is borst's call at the merge, with this table in front of him.

What the number means here:

- `bb_rsi_momentum` fires 406 times in the same 60 days, so half of any same-side list lands near one by luck. 73.1% is still
  well above that. The two do share a view: the coin keeps going.
- They don't share an entry. None of the 93 events lands in the same hour as one of its events, and 17.2% within six hours.
  64.5% come 1 to 24 hours **after** one: it buys the breakout, this one waits for the pullback.
- It isn't the setting. 24 settings were counted (72 or 168 hours, the top 2 or 3, a 6 or 12-hour pullback of 0.75, 1 or 1.25).
  Every one is over 50% with at least one read.
- It isn't only this read. By the same measure, each of the 32 running strategies is over 50% with at least one other.

**`OVERLAP_PAIRS` on registration:** `bb_rsi_momentum` × `xs_regime_momo`. Both also sit in the `momentum` family, so when they
hold the same trade it is one family agreeing, never two.

## Count-only power check · 2026-12-23

Data: the public series read 2026-12-23 05:46 UTC. The bar, as every batch: about **100 events in 60 days** on the main card.

| | Events (60d) | Longs | First 30 days | Second 30 days |
|---|---|---|---|---|
| **Main card (11 coins)** | **93** | **33 (35%)** | 33 (6 long) | 60 (27 long) |
| Holdout (8 coins) | 67 | | | |

- **How the setting was picked:** by count alone. Of the 24, this one fires most often, closest to 100. No outcome of any of
  them was looked at.
- Per coin: BTC 0 (never) · ETH 9 · SOL 7 · XRP 11 · DOGE 11 · BNB 10 · ARB 6 · AVAX 9 · LINK 8 · HYPE 10 · WLD 12. All 93
  land on an hour the grader can grade.
- **Clustered:** the 93 events fall in 79 distinct hours.

## Expected after fees, each side

These are stated expectations from the rule's mechanics, written before any return is computed. They license nothing, change
no bar and are never a gate.

The cost every trade pays: 2.5 bps taker on entry + 2.5 bps on exit (5 bps round trip), plus the funding paid while held
(`net = move − fees − funding`).

- **Long:** expected to earn more than +10 bps a trade after fees and funding, because strength against BTC tends to last
  longer than one pullback. Funding at entry, by construction: either, but never in the coin's own top fifth. In a falling
  tape: it only trades while BTC is above its 4h average, so it should trade little and lose on failed bounces.
- **Short:** expected to earn more than +10 bps a trade after fees and funding, for the mirror reason. Funding at entry, by
  construction: either, but never in the coin's own bottom fifth. In a rising tape: it trades little and loses when a weak coin
  catches up.
- **Cost hurdle (count-only):**
  - **Longs:** median stop 267 bps over 33 events. Fees = 0.019 R a trade, break-even win rate 40.7%.
  - **Shorts:** median stop 272 bps over 60 events. Fees = 0.018 R a trade, break-even win rate 40.7%.
- **If a side beats random but ends ≤ 0 after fees:** it is said as "beat random entries, lost money after costs" and is
  not read as support for the side.

## Results

(Append below. Never edit above this line.)

Registered 2026-12-23 on branch claude/peaceful-gates-irma4g. Fingerprint: 70 events, sha256
`c5c27a9c33ecbdd1b42b1b11393d5ff3b052c301c0da47aabdebe288af6d3be6` (on tape set 3).

**Stopped 2026-12-24 (borst), at 0 trades.** Orderly delisted WLD on 2026-12-23 at 08:00 UTC. The rule ranks all ten coins
against BTC every hour, and an hour with one of them missing has no ranking, so it can never fire again. It was registered to
count from 2026-12-24T00:00Z, after the delisting, so it never had an event that counted. Nothing about the rule was changed, and
no 10-coin version replaces it. Its page, fingerprint and paper record stay as they are.
