# Post-only entries and exits on Orderly: do they beat paying the taker fee?

Read-only study, 2026-12-25, BTC / ETH / SOL. No orders were sent, nothing was built, and nothing here changes a strategy.

## Answer

**No. Closed: tested, didn't make it.** Resting a post-only order saves about 2.6 bps in fees each time it fills. Chasing the trades that ran away costs more than that.
Under the strict fill rule every "cancel and cross" setup lost 2.5 to 8.6 bps a round trip against simply taking. Under the most generous fill rule the best one gained
1.8. The bar was +3.

**Decision (borst, 2026-12-25):** no engine change and no shadow logger. See "When to reopen this".

## What was tested

- **Signals:** all 214 closed BTC / ETH / SOL paper trades, every strategy, 2026-11-13 to 2026-12-24 (BTC 84, ETH 66, SOL 64). Several strategies often take the same trade
  at the same minute: 183 distinct entries in 143 different hours, so the ranges below group trades by hour.
- **Setups, fixed before any result was computed:** a limit order at the best bid / ask, or 2 or 5 bps behind it; waiting 1, 5 or 15 minutes; then either *cross* (pay
  the taker fee at the market) or *cancel* (skip the trade). 18 setups in all.
- **Round trip** = the entry, plus the exit when the trade hit its target. Stops always pay the taker fee.
- **Fees** ([Orderly](https://orderly.network/docs/introduction/trade-on-orderly/trading-basics/trading-fees)), taker / maker: Public 3.0 / 0, Gold 2.5 / −0.1 bps.
  Whether our own users receive the Gold maker rebate was not checked.
- **Two fill rules:**
  - *Strict* (the rule that decides): filled only when a real Orderly trade printed strictly through our price.
  - *Best case*: also filled when the estimated opposite quote reached our price, trade or no trade. Added after the strict results, because Orderly is thin. It flatters
    us: a market maker's own post-only order would be refused there, not matched with ours.

## Strict vs best case (cancel and cross)

Bps a round trip against taking, Gold fees. Brackets = 95% range.

| Offset / wait | Entries filled, strict | Strict | Entries filled, best case | Best case |
|---|---|---|---|---|
| 0 bps / 1m | 52% | −4.0 [−6.9, −1.6] | 93% | +0.8 [−1.1, +2.3] |
| 0 / 5m | 77% | −7.1 [−11.1, −3.7] | 97% | 0.0 [−3.0, +2.4] |
| 0 / 15m | 86% | −6.7 [−11.8, −2.8] | 98% | +1.1 [−1.4, +3.1] |
| 2 / 1m | 41% | −3.7 [−6.6, −1.2] | 79% | +0.5 [−1.8, +2.4] |
| 2 / 5m | 68% | −8.6 [−14.0, −4.2] | 91% | +0.6 [−2.7, +3.4] |
| 2 / 15m | 80% | −8.2 [−14.3, −3.1] | 94% | **+1.8** [−1.1, +4.2] |
| 5 / 1m | 32% | −2.5 [−5.5, +0.1] | 61% | 0.0 [−2.8, +2.4] |
| 5 / 5m | 64% | −6.8 [−12.2, −2.2] | 81% | −0.5 [−4.7, +3.1] |
| 5 / 15m | 76% | −6.7 [−12.8, −1.3] | 90% | +0.6 [−4.5, +4.7] |

- **Public fees say the same:** −2.3 to −8.2 strict, +2.4 at best.
- **By market, strict:** no setup beat taking on two of the three markets.
- **Quiet and volatile halves, strict:** both lost in all nine setups, so this isn't a quiet-session effect.
- **The ceiling is low.** At the best bid / ask, a perfect fill saves the fee gap plus a spread that is almost nothing: about 3.7 to 4.1 bps a round trip at Gold with
  every order filled and nothing chased. A +3 bar asks for most of that.
- **Price estimate moved by 1 bp either way, or the spread tripled:** no strict "cross" setup turned positive.

## Adverse selection

Average move in the trade's own direction, in bps from the mid price at the signal. Order at the best bid / ask, 5 minute wait, strict fills. Filled trades are timed
from the fill, missed ones from the signal.

| | +1m | +5m | +15m | +1h | +4h |
|---|---|---|---|---|---|
| Filled (164) | −10 | −13 | −4 | +3 | +15 |
| Missed (50) | +15 | +28 | +29 | +57 | +61 |

We get filled when the price is coming at us, and miss the trades that leave. Part of the early gap is built in: a missed order is one the price moved away from.

- **Winners vs losers:** the gap is modest. Winners filled 75% and losers 78% at 0 bps / 5m; 81% and 89% at 0 bps / 15m.
- **Target exits:** posting when the engine closes lost 3.1 to 6.6 bps each. Resting the target from the entry lost about 20 bps a winner, because the engine checks once
  a minute and closes past the target (median 9 bps, mean 22, pulled up by a few fast moves).
- **No strategy at all:** at 250 random times a coin, both sides, the strict rule lost 0.2 to 4.2 bps an entry in every setup. The cost is the market's, not the signals'.

## The cancel-mode outlier

Skipping unfilled trades passed the original bar in one setup of nine: 5 bps / 5m, **+9.5 bps**, better on two of three markets, positive in both halves. It is luck:

- Its 95% range is −25 to +44. After allowing for 18 tries, p = 0.79.
- Without its 9 best trades out of 214, the entry gain goes from +2,196 bps in total to −2,288. Two of the 9 are the same BTC short, taken by two strategies.
- Its neighbours disagree: 5 / 1m lost 23.4, 5 / 15m lost 1.9, 2 / 5m lost 3.3.
- Under best-case fills it lost 10.3, and a different setup (2 / 1m) passed instead.

Skipping a trade gains or loses that whole trade, and one trade swings about ±418 bps here. Seeing a real 3 bps in cancel mode would take roughly 47,000 trades.

## The bar from now on

The original three, plus the two that would have stopped the outlier:

1. Better than taking on at least 2 of the 3 markets, under strict fills.
2. At least +3 bps a round trip, with total net dollars no lower.
3. Better in both the quiet and the volatile half.
4. **The 95% range of the round-trip gain sits entirely above zero** (trades grouped by hour).
5. **Neighbouring setups agree:** same mode, one step away in offset or wait, all positive too.

## When to reopen this

**Only if our execution goes sub-second.** The engine runs once a minute, so a resting order sits still while the market moves past it. Three quotes sampled from one Orderly
market maker lived 0.2 to 1.2 seconds. A new offset, wait, coin or strategy on the once-a-minute engine is the same test again. A reopened test starts with the bar above.

## Data and its limits

- **Trades:** Orderly's public market feed holds only the last 500 prints. The rest was rebuilt from the public per-wallet fill archive and checked against Orderly's own hourly
  volume: BTC 97.7%, ETH 96.2%, SOL 97.2% covered, and never more than Orderly reported.
- **Order book:** no public history exists. Past mid prices were estimated from OKX's one-second price plus the gap to Orderly's own prints in the 10 minutes before the signal,
  never after. Against 33 minutes of the live book the typical error was under 1 bp.
- **Which fill rule is right is the main unknown.** In those 33 minutes the strict rule filled 23% of one-minute BTC orders at the best bid / ask, the best-case rule 86%. The truth sits
  between them. Neither reached +3 on average, though the top of some best-case ranges does.
- **These markets are thin.** Half-spread at the time: BTC 0.01, ETH 0.03, SOL 0.40 bps. 58% of BTC minutes, 27% of ETH's and 52% of SOL's had no trade over the last 2.8 days.
- **Held fixed:** each trade's recorded exit, its funding, and no size effect. A few weeks is one sample.
- **Not kept in the repo:** the replay scripts and the rebuilt tape. The rules were written to a file before any result was computed (sha256 `369f8f51…fe451f`); they are the ones
  under "What was tested".

## Found on the way: a bar is not a trade

Orderly's 1-minute bars move in minutes when nobody traded: nearly every zero-volume minute above still had a high and a low, typically 6 to 7 bps apart. So "the bar reached
this price" doesn't prove "someone traded at this price". Of 213 BTC / ETH / SOL exits our check marks `TRADED`, real prints confirm 203. The words on /proof now say what the
bar shows (`docs/research/paper-tape.md`). No exit, record or check changed.
