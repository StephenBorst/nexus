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

## Results

**None of the six passed. All six are dropped, and no shadow run is proposed.** Today's exit stays.

### Is the replay the real thing?

Yes, closely. We replayed 431 real paper trades from their own entry minute: **426 of 431** closed for the same reason, typically 0.02R apart. On average the replay
says +0.012R and the real records say +0.022R (both before costs). On random made-up prices, the same code passed nothing either.

### The six ideas, on unseen trades

3,345 trades over 36 days (2,531 different entries; strategies often take the same one). Each number is the difference from today's exit on the same trades, after costs. The
setting was chosen before each window opened.

| Idea | Per trade, R | 99.2% range | Per trade, bps | The 3 windows, R | 8 other coins, R | Result |
|---|---|---|---|---|---|---|
| Target resting at Orderly | +0.007 | −0.007 to +0.024 | +2.4 | 0.00 · +0.01 · +0.01 | +0.001 | Dropped (2 of 8 failed) |
| Stop to break-even (after fees) | +0.013 | −0.031 to +0.061 | +3.4 | +0.01 · 0.00 · +0.04 | +0.017 | Dropped (1 of 8 failed) |
| Orderly's own trailing stop | +0.031 | −0.078 to +0.153 | +10.0 | −0.02 · +0.14 · −0.05 | +0.062 | Dropped (3 of 8 failed) |
| Half off early | −0.024 | −0.087 to +0.032 | −10.2 | −0.08 · +0.02 · −0.01 | 0.000 | Dropped (7 of 8 failed) |
| Close a trade going nowhere | −0.012 | −0.064 to +0.048 | −4.0 | −0.07 · +0.04 · −0.01 | +0.017 | Dropped (6 of 8 failed) |
| Close when the strategy signals the other way | −0.002 | −0.017 to +0.016 | +0.3 | −0.02 · +0.02 · −0.01 | −0.001 | Dropped (7 of 8 failed) |

### Why each one was dropped

- **Target resting at Orderly.** The only gain that has a reason behind it: a limit order pays no fee. It's too small to tell from zero (+2.4 bps), and it hangs on getting filled the
  moment the price touches us. Ask for 3 bps through instead of 1 and it is +0.3 bps; at 5 bps it is −0.2. Orderly's own hourly bars reached our level on only 1,254 of 1,477 of
  those fills. The version that closes at market gained nothing. Same answer as `post-only-maker-2026-12-25.md`.
- **Stop to break-even at +1R.** The closest call, and it's a trap. On the unseen weeks alone it gained +0.033R, with a 95% range just above zero. In the four weeks before, it **lost**
  0.029R. Nobody could have picked it in advance, and over the whole period it is +0.009R (95% range −0.016 to +0.032), so about nothing.
- **Orderly's trailing stop.** Lives on a few big runs: +0.136R in one window, a loss in the other two. Drawdown got deeper, 140R against 96R. The best setting (1R behind once +1R is
  reached) is +0.041R over the whole period, but its range runs from −0.030 to +0.109.
- **Half off early.** Wins more often (52% against 45%) and makes less. It lost 0.024R a trade, and on 9 of 11 coins.
- **Close a trade going nowhere.** Lost at 4, 8 and 12 hours. The trades it closes did slightly better when left alone.
- **Close on the opposite signal.** Touches 1 trade in 10 and changes nothing (−0.002R).

### Every setting

R per trade against today's exit. "Before" = the first four weeks, "Unseen" = the three test windows. The setting columns describe the unseen trades.

| Setting | Before | Unseen | Unseen, 95% range | Unseen, bps | Wins | Drawdown | Average hold | Trades changed |
|---|---|---|---|---|---|---|---|---|
| **Today's exit** | | | | | 45% | 96R | 28h | |
| Target resting at Orderly: limit order | +0.007 | +0.007 | −0.004 to +0.019 | +2.4 | 46% | 78R | 27h | 44% |
| Target resting at Orderly: take-profit trigger | +0.001 | −0.002 | −0.013 to +0.011 | −0.3 | 46% | 83R | 27h | 44% |
| Stop to break-even (after fees): at +0.75R | −0.013 | +0.033 | −0.006 to +0.071 | +9.2 | 37% | 80R | 21h | 24% |
| Stop to break-even (after fees): at +1R | −0.029 | +0.033 | +0.007 to +0.058 | +10.0 | 41% | 84R | 24h | 14% |
| Stop to break-even (after fees): at +1.25R | −0.023 | +0.011 | −0.002 to +0.025 | +2.8 | 43% | 82R | 26h | 6% |
| Orderly's own trailing stop: 1R behind from entry, target kept | −0.032 | +0.017 | −0.054 to +0.087 | +2.7 | 41% | 97R | 13h | 74% |
| Orderly's own trailing stop: 1R behind from entry, no target | −0.008 | +0.035 | −0.042 to +0.098 | +8.6 | 41% | 151R | 15h | 100% |
| Orderly's own trailing stop: 1R behind from +1R, no target | −0.015 | +0.075 | −0.011 to +0.156 | +24.8 | 54% | 149R | 25h | 55% |
| Orderly's own trailing stop: 0.5R behind from +1R, no target | 0.000 | +0.007 | −0.041 to +0.058 | +3.3 | 56% | 104R | 20h | 55% |
| Half off early: half at +0.75R, rest at target | −0.016 | −0.018 | −0.062 to +0.033 | −7.5 | 46% | 78R | 21h | 60% |
| Half off early: half at +1R, rest at target, stop to break-even | −0.032 | +0.008 | −0.028 to +0.051 | +1.3 | 54% | 67R | 22h | 54% |
| Half off early: half at +1R, rest at 2.5R, stop to break-even | −0.019 | +0.004 | −0.034 to +0.041 | −0.8 | 54% | 137R | 26h | 54% |
| Half off early: half at +1R, rest trails 1R behind to 4R | −0.020 | +0.038 | −0.007 to +0.079 | +11.5 | 55% | 116R | 22h | 55% |
| Close a trade going nowhere: after 4h | −0.044 | −0.021 | −0.074 to +0.042 | −11.6 | 46% | 57R | 11h | 51% |
| Close a trade going nowhere: after 8h | −0.037 | −0.012 | −0.050 to +0.034 | −5.8 | 46% | 75R | 15h | 37% |
| Close a trade going nowhere: after 12h | −0.045 | −0.003 | −0.043 to +0.040 | −0.6 | 46% | 85R | 18h | 27% |
| Close when the strategy signals the other way: on the opposite signal | −0.007 | −0.002 | −0.013 to +0.012 | +0.3 | 45% | 90R | 24h | 10% |

Look at "Before" against "Unseen": of the 11 settings that gained on the unseen weeks, only 1 had also gained before. A real improvement shows up in both.

### Strategy by strategy

Does a smarter exit suit some strategies and not others? We can't tell from this. Across 544 pairs of strategy and setting, 33 look better with 95% confidence and 35 look worse. A real
fit would lean one way.

R per trade against today's exit, unseen trades, the setting chosen in advance. Strategies with 20+ trades.

| Strategy | Trades | Resting target | Break-even | Trailing stop | Half off | Going nowhere | Opposite signal |
|---|---|---|---|---|---|---|---|
| Smart money 2x | 206 | +0.01 | −0.06 | +0.05 | −0.02 | −0.07 | +0.01 |
| BB + RSI momentum | 191 | 0.00 | +0.07 | +0.13 | +0.05 | −0.04 | −0.02 |
| NY open drive | 173 | −0.02 | −0.03 | −0.01 | −0.07 | −0.15 | −0.05 |
| NY open fade | 172 | −0.01 | 0.00 | −0.02 | −0.06 | +0.12 | +0.06 |
| BTC lead-lag | 169 | +0.02 | −0.03 | −0.01 | −0.09 | −0.10 | +0.01 |
| Spot leads perp | 154 | −0.02 | −0.05 | +0.01 | −0.09 | −0.07 | −0.03 |
| Relative basis fade | 143 | −0.01 | +0.03 | +0.10 | +0.04 | +0.02 | +0.04 |
| Funding vs basis | 140 | −0.01 | 0.00 | +0.04 | 0.00 | −0.05 | −0.03 |
| BTC lead-lag short | 127 | +0.03 | −0.08 | −0.04 | −0.12 | −0.18 | 0.00 |
| Spot vs crowded perp | 122 | +0.05 | +0.03 | +0.03 | +0.01 | −0.06 | +0.01 |
| OI divergence 4h | 112 | +0.02 | +0.05 | −0.01 | +0.02 | +0.15 | 0.00 |
| Spot absorb | 110 | −0.01 | +0.04 | +0.02 | −0.02 | +0.09 | +0.02 |
| Confluence follow | 106 | +0.01 | +0.07 | +0.03 | +0.04 | +0.10 | 0.00 |
| Range fade | 105 | −0.01 | +0.03 | −0.06 | −0.08 | +0.05 | −0.02 |
| NY open fade short | 98 | −0.01 | −0.08 | −0.10 | −0.11 | +0.04 | 0.00 |
| OI trend confirm | 89 | −0.01 | +0.13 | +0.23 | +0.05 | +0.03 | +0.01 |
| Liquidation flush | 89 | −0.02 | +0.04 | +0.11 | +0.05 | +0.07 | +0.04 |
| Relative reversal | 88 | +0.07 | +0.05 | +0.13 | +0.03 | −0.02 | −0.01 |
| Level reclaim | 88 | +0.01 | +0.04 | +0.04 | −0.03 | +0.21 | 0.00 |
| OI coil break | 86 | +0.03 | +0.11 | +0.12 | +0.01 | −0.07 | −0.04 |
| OI coil break v2 | 86 | +0.03 | +0.09 | +0.12 | +0.03 | −0.06 | −0.04 |
| Failed sweep trap | 86 | −0.01 | −0.03 | +0.04 | +0.01 | +0.02 | −0.01 |
| Opening range break | 73 | +0.06 | +0.09 | +0.05 | +0.09 | +0.08 | +0.07 |
| OI divergence 24h | 72 | −0.02 | −0.02 | −0.09 | −0.07 | +0.10 | 0.00 |
| Disbelief squeeze | 66 | +0.02 | +0.06 | +0.12 | +0.05 | −0.17 | 0.00 |
| OI divergence 4h long | 63 | +0.03 | +0.06 | −0.02 | −0.01 | +0.16 | 0.00 |
| OI coil break OKX | 58 | +0.03 | +0.09 | +0.07 | +0.06 | +0.04 | −0.01 |
| NY open fade, BTC up | 58 | −0.01 | −0.08 | −0.21 | −0.20 | −0.11 | +0.07 |
| OI flush snap | 57 | +0.04 | +0.01 | −0.05 | 0.00 | 0.00 | 0.00 |
| RSI reset | 55 | +0.03 | +0.04 | +0.09 | 0.00 | +0.14 | 0.00 |
| NY open drive, BTC down | 55 | −0.06 | −0.09 | +0.02 | −0.25 | −0.39 | −0.19 |
| Level reclaim tight | 33 | +0.06 | +0.02 | −0.08 | −0.11 | −0.11 | −0.01 |

### What this can't say

- **Small gains could hide here.** Nine weeks is short. A break-even stop would have needed about +0.05R a trade to clear the bar, a trailing stop about +0.12R.
- **The strategies' own rules were partly written during these weeks.** That touches today's exit and the new ones alike, so it mostly cancels in the difference. It also means the
  +0.063R a trade that today's exit shows here is not a claim about what the strategies earn.
- **The prices are OKX's.** Orderly triggers on its own mark price, a blend of several exchanges, so a wick on OKX alone may not count there. Checking the trailing stop
  once a minute instead of on every wick gave about the same numbers.
- **Double costs only test the resting target.** Every other exit pays the same two market orders as today's, so doubling the fee cancels out.
- **Slippage is a snapshot:** 6 readings of each order book on a quiet Sunday night (UTC). WLD, delisted since, gets the dearest coin's.

### When to look again

After about nine more weeks of signals, with this same file, these same settings and this same bar. No setting may be added or re-tuned first. The two worth watching are the break-even stop at +1R
and the trailing stop from +1R. Anyone who wants them now can already run both on paper through a fork, on their own record.

### Run it again

```
node tools/backtest/exitStudyFetch.mjs <dir> series
node tools/backtest/exitStudyFetch.mjs <dir> minutes 2026-10-17 2026-12-27T02:00:00Z   # about 11 minutes, OKX's rate limit
node tools/backtest/exitStudyFetch.mjs <dir> papers
node tools/backtest/exitStudyFetch.mjs <dir> books 6 200
node tools/backtest/exitStudy.mjs <dir> --json out.json --checks
```

Every number: `exit-benchmarks-2026-12-27.json`. Our public history keeps about 90 days, so a later run needs its own dates.
