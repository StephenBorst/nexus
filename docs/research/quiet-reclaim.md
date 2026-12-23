# Quiet reclaim

A paper strategy on BTC, ETH and SOL. Code name `quiet_reclaim`. Asked for by borst on 2026-12-23. Its signals count
from `2026-12-25T00:00:00Z`; its paper trades start at zero with the first hourly setup run after it ships.

Everything above Results is fixed. A changed rule is a new strategy with a new name and a record that starts at zero.

## The rule

The same rule and settings as `level_reclaim_tight`, on three coins.

1. **Coins:** BTC, ETH and SOL. Nothing else.
2. **The break:** price trades past yesterday's high or low (UTC day) by at least 0.4× the coin's 4h ATR-14. Only the day's
   first break of each level counts.
3. **The reclaim:** an hourly bar closes back inside within 6 hours, the breaking bar included.
4. **Quiet only:** the coin's 4h ATR-14, as a share of price, is at or below its own 30-day median.
5. **Side:** a low taken back is a LONG. A high taken back is a SHORT. Entry is at that hourly close.

## The exit

The house exit, unchanged: stop 1.2× the 4h ATR-14, target 1.5R, closed at 168 hours if neither is hit.

It holds one position at a time across the three coins, like every strategy here, so a signal that comes while it is in a
trade is skipped.

## Costs

A 2.5 bps taker fee on each side and the recorded funding. Paper fills are at the mark, with no slippage.

## What the past showed, before it started

Worked out on 2026-12-23 from exchange hourly candles, September 2021 to 12 September 2026, one position at a time. The costs
were 2.5 bps a side, 1.5 bps a side of assumed slippage and an assumed 0.01% per 8 hours of funding on longs.

| | |
|---|---|
| Trades | 557, about 9 a month |
| Win rate | 45%, with 42% needed to break even |
| Average per trade | +0.08R (95% range −0.03R to +0.18R) |
| Deepest fall from its own high | 34R |

Three things to hold against it:

- The range includes zero. This is a small lean, not a sure thing.
- The same rule on nine other coins (XRP, DOGE, BNB, AVAX, LINK, NEAR, ARB, HYPE, SUI) lost 0.18R a trade over December 2024
  to September 2026 (one position per coin; 0.17R one at a time).
- The three coins were kept after this history had been looked at. Only trades from its start date are new evidence.

None of these trades is in its public record.

## Our own checks

For us, not for the screens. Nothing in the code reads them and no job acts on them.

- **At 100 closed trades** (about 11 months at the past pace): is it above zero after fees and funding, and did its signals
  beat at least 90% of random entries on the same coins and side? A rule with no edge ends above zero about half the time, so
  the second question matters more.
- **At −25R since it started** (−$2,500 on Proof, where each trade risks $100): borst stops it by hand (`status: "stopped"`
  in `app/lib/readPipeline.mjs`).

Paper only. Real money stays its own decision, made by borst in its own PR.

## Overlap

Every one of its signals is also a `level_reclaim_tight` and a `level_reclaim` signal. The three are one bet and count as one
family (bounce), never as separate agreement.

## Results

Fingerprint on tape set 1: 25 events, sha256 `29fdc802c9496a27b8c3f912a5bcdad538f295e7ff8f1c81103a4525867dcb00`
(`app/lib/readFingerprints.mjs`).
