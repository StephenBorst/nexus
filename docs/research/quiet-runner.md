# Quiet runner

Three paper strategies, one coin each: BTC (`quiet_runner_btc`), ETH (`quiet_runner_eth`) and SOL (`quiet_runner_sol`). Asked
for by borst on 2027-01-01. Their signals count from `2027-01-03T00:00:00Z`; each paper record starts at zero with the first
hourly setup run after they ship.

Everything above Results is fixed. A changed rule is a new strategy with a new name and a record that starts at zero.
`quiet_reclaim` itself, its exit and its record don't change.

## The rule

`quiet_reclaim`'s own signals, long and short, with no extra filter (`quiet-reclaim.md`):

1. **The break:** price trades past yesterday's high or low (UTC day) by at least 0.4× the coin's 4h ATR-14. Only the day's
   first break of each level counts.
2. **The reclaim:** an hourly bar closes back inside within 6 hours, the breaking bar included.
3. **Quiet only:** the coin's 4h ATR-14, as a share of price, is at or below its own 30-day median.
4. **Side:** a low taken back is a LONG. A high taken back is a SHORT. Entry is at that hourly close.

One coin each, so a trade on one never blocks a signal on another. Each holds one position at a time.

## The exit

- **Stop:** 1.2× the 4h ATR-14. That distance is 1R.
- **Half off at +2R.** The stop on the rest moves to break-even: the entry plus both taker fees.
- **The rest closes at +5R**, or at break-even, or at 168 hours.

A full loss is −1R. Half off and then break-even is +1R. Both targets is +3.5R. There is no single win rate that breaks even:
it depends on how often the second half runs.

A trade that closes in two parts is one trade in every count, with one R.

## Costs

A 2.5 bps taker fee on each side and the recorded funding; the half that closes early stops paying funding then. Paper fills
are at the mark, with no slippage.

## What the past showed, before it started

Worked out on 2027-01-01 from Binance candles: hourly for the signal, 5-minute for the exits, 7 bps of fees and slippage a
round trip. 2017 to 2019 is the spot market with no funding (the perps didn't exist yet); from 2020 it is the perps, with the
funding really paid. "Beat random" is the share of 200 tries with the same signals moved 15 to 45 days that did worse.

**2017 to 2021: it didn't work.**

| | Trades | Wins | Average | 95% range | Deepest fall | Beat random |
|---|---|---|---|---|---|---|
| Aug 2017 to Dec 2019, BTC and ETH | 166 | 34% | +0.04R | −0.24 to +0.32 | 25R | 33% |
| 2020 and 2021, all three | 186 | 34% | −0.03R | −0.24 to +0.19 | 29R | 37% |
| BTC, 2020 and 2021 | 72 | 32% | −0.19R | −0.47 to +0.10 | 21R | 17% |
| ETH, 2020 and 2021 | 71 | 38% | +0.08R | −0.24 to +0.47 | 13R | 60% |
| SOL, 2020 and 2021 | 43 | 33% | +0.04R | −0.42 to +0.55 | 6R | 52% |

Over those four and a half years it made nothing, fell 25R to 29R from its own high, and did no better than entering at random
times. By year, in total R: 2017 +9, 2018 −9, 2019 +6, 2020 +2, 2021 −8.

**2022 to Dec 30, 2026: it did.**

| | Trades | Wins | Average | 95% range | Deepest fall | Beat random |
|---|---|---|---|---|---|---|
| All three | 636 | 41% | +0.22R | +0.08 to +0.36 | 15R | 100% |
| BTC | 244 | 41% | +0.23R | 0.00 to +0.47 | 15R | 99% |
| ETH | 203 | 44% | +0.29R | +0.08 to +0.54 | 11R | 100% |
| SOL | 189 | 39% | +0.15R | −0.07 to +0.40 | 12R | 92% |

By year, in total R: 2022 +40, 2023 +44, 2024 +20, 2025 +17, 2026 +22. SOL lost 7R in 2026.

Four things to hold against it:

- **The good years are the years it was picked on.** The signal, the coins and this exit were all chosen after looking at them.
  2017 to 2019 is the only stretch nobody had looked at first, and it was flat.
- **A few trades carry it.** Without the best 5% of trades, September 2021 to Dec 30, 2026 averaged +0.04R.
- **About 6 in 10 trades lose.** Ten losses in a row happened twice.
- Nobody knows why it started working around 2022, so nobody knows when it would stop.

None of these trades is in the public record.

## Our own checks

For us, not for the screens. Nothing in the code reads them and no job acts on them.

- **At 100 closed trades across the three** (about 10 months at the past pace): are they above zero after fees and funding, and did
  their signals beat at least 90% of random entries on the same coins and sides?
- **At −25R on any one of them since it started** (−$2,500 on Proof, where each trade risks $100): borst stops it by hand
  (`status: "stopped"` in `app/lib/readPipeline.mjs`).

Paper and Dry run only. Real money on this exit is its own decision, made by borst in its own PR.

## Overlap

Every signal is also a `quiet_reclaim`, a `level_reclaim_tight` and a `level_reclaim` signal. They are one bet and count as one
family (bounce), never as separate agreement.

## Results

Fingerprints on the seeded BTC, ETH and SOL tapes of set 3 (`app/lib/readFingerprints.mjs`):

- `quiet_runner_btc`: 11 events, sha256 `cd5fe959de01707aae1c288734f21dd98a95e1f6656bd39f6b87e68dea5dadcb`
- `quiet_runner_eth`: 11 events, sha256 `bb3f26378c44b2f872ff5215436bf7b4e8423750b02ba7557ee7e29891f4d47e`
- `quiet_runner_sol`: 14 events, sha256 `94d3868664b40ee8bac62ac340ec51e43979327e8789ceec6b1cdc402faf9350`

**Correction, 2027-01-01 (asked for by borst):** where the tables and text above said "to October 2026" they now say "to Dec 30,
2026". The tests always ran to that day; only the label was wrong, and no number changed. December 2026's funding was not in the archive yet,
so trades in that month count fees and slippage but no funding.

**Correction, 2027-01-02 (asked for by borst):** the history above sized each stop with a 4h ATR that included the candle of the
entry hour, which had not finished yet. Measured again on finished candles only, 2022 to Dec 31, 2026 averages **+0.19R** a trade
(639 trades), not +0.22R (636), and 2026 made **+7R**, not +22R. That candle explains most of 2026's gap, not all of it: with it put
back, the new run makes +19R for the year. The tables above stay as they were published. The rule, the exit and the paper record
don't change. The running agent never looked ahead: it only sees candles up to the moment it trades.
