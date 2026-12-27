# Can a smarter exit beat the one we trade today?

Offline study, 2026-12-27. No order was sent. No agent, paper record, screen or strategy changes because of this page.

The rules below were committed before a single result was computed. Results are added under them, never the other way round.

## The question

Every strategy gets out the same way today: a stop at 1.2× the coin's 4h ATR (that distance is 1R), a target at 1.5R, closed after 7 days at the latest. Our engine
checks once a minute and closes at market. (`oi_flush_snap` has its own: target 0.75R, 24 hours.) We take the **same entries** and change only the way out.

## What is tested

Six ideas, 17 settings, all fixed up front. Strategies with a nearer target get proportionally nearer levels.

| Idea | Settings |
|---|---|
| Target resting at Orderly | a post-only limit order at the target · Orderly's take-profit trigger, which closes at market |
| Stop to break-even (after both fees) | at +0.75R · **+1R** · +1.25R |
| Orderly's own trailing stop | 1R behind from entry, target kept · same, no target · 1R behind once +1R is reached, no target · 0.5R behind once +1R is reached, no target |
| Half off early | half at +0.75R, rest at target · half at +1R, rest at target, stop to break-even · half at +1R, rest at 2.5R, stop to break-even · half at +1R, rest trails 1R behind up to 4R |
| Close a trade going nowhere | at 4h, 8h or 12h, only if it sits between −0.35R and +0.35R at that moment |
| Close when the strategy signals the other way | the same strategy, the same coin |

## How it is measured

- **Entries:** every signal of the 34 running strategies on the 11 main coins from 2026-10-17 to 2026-12-19, from the scoreboard's own code and our own recorded history.
  Entered 2 minutes after the signal, as our paper agents do. One open trade per strategy and coin. Later signals are left out: their 7 days aren't over.
- **Prices:** 1-minute bars of the same coin on OKX. Orderly only serves 1-minute bars for the last few days, and an hourly bar can't tell whether the high or the low
  came first, which is the whole question for a trailing stop.
- **Two kinds of exit, as they really work.** What our engine does is checked once a minute, at that minute's close. What rests at Orderly works inside the minute, at its
  own level. When a minute holds both a good and a bad price, the bad one comes first.
- **A resting limit order fills only when the price trades 1 bp through it.** Touching isn't filling.
- **Costs:** 2.5 bps taker fee on each side, slippage per coin from Orderly's real order books at $5,000, and the funding we recorded. A limit fill pays no fee and no
  slippage. Stress: fees and slippage doubled.
- **Unseen data:** the first four weeks (from 2026-10-17) are only for choosing a setting. Then three windows, 2026-11-14 to 11-25, 11-26 to 12-07 and 12-08 to 12-19: for each one the
  setting is chosen on trades already closed when it opens, then used on that window only. The number that decides is the sum of those three.
- **Second unseen set:** 8 coins no strategy was picked on (ZEC, NEAR, SUI, PUMP, ENA, ONDO, INJ, ZRO).
- **Range:** strategies often take the same trade, and one day's trades move together. So whole 3-day blocks are redrawn 10,000 times, not single trades. With six ideas
  tried, each one's range is 99.2%, not 95%, or one would look good by luck.

## The bar

All eight, or the idea is dropped. Flat counts as a fail.

1. Better than today's exit on unseen trades, after costs, in R **and** in bps.
2. The whole 99.2% range is above zero.
3. Still better at double fees and slippage.
4. Better in at least 2 of the 3 test windows.
5. Better on more than half the strategies with 20+ trades, and more than half the coins.
6. Every setting of the idea is better, not just one.
7. No deeper drawdown.
8. Better on the 8 other coins too.

Passing earns one thing: a shadow run beside the paper agents (its own PR), never a switch in the app.
