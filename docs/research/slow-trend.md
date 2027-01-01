# Slow trend

Three paper strategies, one coin each: BTC (`slow_trend_btc`), ETH (`slow_trend_eth`) and SOL (`slow_trend_sol`). Asked for by
borst on 2027-01-01. They start flat, at zero trades, on `2027-01-04T00:00:00Z`: nothing is carried in from before.

Everything above Results is fixed. A changed rule is a new strategy with a new name and a record that starts at zero.

## The rule

Once a day, at 00:00 UTC, each coin gets three votes:

1. Is the last daily close above or below the close **28** days before it?
2. The same against **60** days before.
3. The same against **120** days before.

Two of three decide. More above = LONG, more below = SHORT. So there is nearly always a side.

- **Raw closes, no averages.** A day's close is the last price before 00:00 UTC: our own recorded 23:00 UTC hourly candle, or, up
  to 2026-12-31, a frozen list read once from Orderly's daily candles (`app/lib/slowTrendCloses.mjs`).
- **Closed days only.** A day is decided on closes already made. If a close is missing there is no vote: nothing opens, and an
  open trade keeps its stop and its clock.

## The exit

- **Stop:** 5× the 4h ATR-14 from the entry, measured on candles already closed. That distance is 1R. A stop wider than 20% = no
  trade that day.
- **The trend turns:** the vote at 00:00 UTC is the other side. The trade closes and the other side opens.
- **7 days:** the trade closes at 168 hours and, if the vote still says so, opens again at once with a fresh size and a fresh stop.
- **After a stop** that side waits until the vote has changed. It does not buy the same trend back.
- **No target.** A trade closed by the clock or by a turn counts at what it was really worth then.

There is no fixed payoff, so no single win rate breaks even.

## Costs

A 2.5 bps taker fee on each side and the recorded funding. A trend held for a month pays the fee about four times. Paper fills are
at the mark; what slippage would have cost is shown beside the record, as for every strategy.

## How it is measured

- The scoreboard checks the stop on every hourly candle's high and low, from the entry hour on. A candle that touches the stop is a
  stop, whatever it did next. One that opens past it closes at that open. This is how the nine years below were tested.
- The paper agent checks the stop every minute on the mark price, so a wick that only printed on the candle can stop one and not the
  other. Both records are shown as they are.
- The agent reads the new daily close a few minutes after 00:00 UTC, and waits 15 minutes after any close before it opens again. A
  weekly re-open lands at about 00:16 UTC. The 7 days are counted from 00:00 UTC each time, so the wait never adds up.
- **No other strategy's numbers change.** This is the only exit here that closes on a turn. Scoring a trade closed by the clock at its
  real result belongs to it alone; every other strategy's rows are worked out by the same code path as before
  (`workers/nexus-lab-api/slowTrend.test.mjs` compares the whole board with and without it).
- **It is never counted in an agreement between families.** It nearly always holds a side, so it would turn almost any trade into an
  "agreement" and change what the family-agreement strategy trades.

## What the past showed, before it started

This exact rule, worked out on 2027-01-01 with this exact code, after 7 bps of fees and slippage a round trip and the funding really
paid. 2018 and 2019 are the BTC and ETH spot markets with no funding (the perps didn't exist yet, and SOL didn't either); from 2020
it is the perps.

| | Trades | Wins | Average | 95% range | Deepest fall | Beat the same votes moved 20 to 400 days |
|---|---|---|---|---|---|---|
| 2018 and 2019 | 181 | 45% | +0.22R | +0.04 to +0.43 | 7R | 98% |
| 2020 and 2021 | 170 | 49% | +0.24R | −0.01 to +0.52 | 9R | 94% |
| 2022 to Dec 30, 2026 | 650 | 48% | +0.14R | +0.05 to +0.23 | 12R | 100% |
| All nine years | 1,001 | 48% | +0.17R | +0.09 to +0.26 | 12R | 100% |

At double the costs all nine years read +0.16R and a 13R fall. Every year made money: 2018 +18R, 2019 +22R, 2020 +23R, 2021 +15R,
2022 +22R, 2023 +24R, 2024 +9R, 2025 +15R, 2026 +24R.

| | Trades | Average | Deepest fall | 2022 to Dec 30, 2026 |
|---|---|---|---|---|
| BTC | 378 | +0.14R | 6R | +0.07R (−0.04 to +0.19) |
| ETH | 361 | +0.19R | 6R | +0.16R |
| SOL | 262 | +0.20R | 9R | +0.19R |

How the trades ended: 153 at the stop (−1.01R on average), 549 at 7 days (+0.67R), 299 when the trend turned (−0.13R). Longs made
+0.20R, shorts +0.14R. About 11 trades a month across the three.

What to hold against it:

- **The 7 days are not a detail.** With no time limit the same votes once fell 128R. The weekly fresh size and fresh stop is what keeps
  the falls small.
- **A few trades carry it.** Without the best 5% of trades it made +0.01R: nothing. Missing a week can cost the year.
- **BTC alone is not clear of zero since 2022.**
- **The three coins were known winners when it was tested.** The same rule on eight other coins made +0.05R with a 39R fall.
- **The three lookbacks were not picked out of a hat.** Other sets made +0.07R to +0.14R, all positive and all lower. Expect the
  future to look like those.
- More than half the trades lose. Ten losses in a row happened.

None of these trades is in the public record.

## Our own checks

For us, not for the screens. Nothing in the code reads them and no job acts on them.

- **At 100 closed trades across the three** (about 9 months at the past pace): are they above zero after fees and funding?
- **At −25R across the three since they started** (−$2,500 on Proof, where each trade risks $100), twice the deepest fall in nine years:
  borst stops them by hand (`status: "stopped"` in `app/lib/readPipeline.mjs`).

Paper and Dry run only. Real money on this exit is its own decision, made by borst in its own PR.

## Overlap

None of it is another strategy's signal. Week by week its result moved with `quiet_reclaim`'s at a correlation of +0.06. The three
coins move together, so the three strategies are close to one bet, counted in one family (momentum).

## Results

Fingerprints on the seeded BTC, ETH and SOL tapes of set 5 (`app/lib/readFingerprints.mjs`):

- `slow_trend_btc`: 45 events, sha256 `228b611bc5b712b7a606f8decdfe7fe424a368413cd78d21539b6e778ebe0fd8`
- `slow_trend_eth`: 20 events, sha256 `e0f6caaa038cec62bd559f84dcd8a1454902fc68e46f98c8142ef4b14fec1873`
- `slow_trend_sol`: 26 events, sha256 `7ff6629635445811f9cabe353e778522936ab429ff82ddb83dae3ceb39f5d3f6`

**Correction, 2027-01-01 (asked for by borst):** where the tables and text above said "to October 2026" they now say "to Dec 30,
2026". The tests always ran to that day; only the label was wrong, and no number changed. December 2026's funding was not in the archive yet,
so trades in that month count fees and slippage but no funding.
