# Do the agent's entry filters make better trades?

Offline study, 2026-12-27. No order was sent. No agent, paper record, screen or strategy changes because of this page.

The rules below were committed before a single result was computed. Results are added under them, never the other way round.

## The question

The Agent tab offers filters that skip some of a strategy's signals: Market Tape, Smart-money, trading sessions, a volatility range. None was ever measured on the strategies we
run. We keep each strategy and today's exit as they are, and change one thing: which signals are taken. It's the entry twin of `exit-benchmarks-2026-12-27.md`.

## What is tested

Eight ideas, 24 settings, all fixed up front. Where the app has a fixed setting, **that one is judged** and the other two only check that it isn't a lucky number.

| Idea | What it skips | Settings (judged one in bold) |
|---|---|---|
| Market Tape filter | longs in a RISK-OFF tape, shorts in a RISK-ON tape | **the app's own score lines, 60 / 42** · 65 / 37 · 70 / 32 |
| Smart-money filter | a trade that this many tracked wallets lean against | **3 or more, as in the app** · 5 · 8 |
| Skip Asia hours | entries in those hours (UTC) | **00–08, as in the app** · 00–07 · 00–09 |
| Skip Europe hours | | **08–15, as in the app** · 07–15 · 08–14 |
| Skip US hours | | **15–24, as in the app** · 14–24 · 16–24 |
| Only when it moves | a coin whose hourly ATR is under the line | 0.7% (the app's hint) · 1% · 1.3%, chosen in advance |
| Only when it's calm | a coin whose hourly ATR is over the line | 0.7% · 1% · 1.3%, chosen in advance |
| Only coins with enough traded | a coin with less traded on Orderly in 24h | $10,000 (today's live rule) · $100,000 · $1,000,000, chosen in advance |

The app's hints say "fades only in dislocation" and "the finding drops Asia", and that finding was about fades. So skipping Asia, minimum ATR and maximum ATR are judged a second time on the 16
strategies that bet against a move. That makes 11 tests.

**Not testable: spread and order-book depth.** Nobody recorded Orderly's order books before 2026-12-25 and Orderly serves no past ones, so what the book looked like at a past entry can't be known. Using
tonight's books for October's trades would be made-up data. What can be tested is the volume line above. The funding-percentile filter isn't here either: it only acts on
two older signal modes that none of our strategies use.

## How it is measured

- **Trades:** the same as the exit study. Every signal of the 34 running strategies on the 11 main coins, 2026-10-17 to 2026-12-19, entered 2 minutes after the signal, one open trade per strategy and coin, walked on
  1-minute OKX bars with today's exit. A skipped signal leaves the place free for the next one.
- **Costs:** 2.5 bps taker fee on each side, slippage per coin from Orderly's real books at $5,000, and the funding we recorded. Stress: fees and slippage doubled.
- **The filters see only what the app would have seen then.** The tape score comes from the app's own code on Orderly's hourly prices and settled funding of every market still listed. The wallets come from our
  hourly record, gone after an hour as in the app. ATR comes from Orderly's hourly bars, the forming one included. A missing input never blocks a trade, as in the app.
- **The number that decides** is the average of the trades a filter keeps, minus the average of all trades. Skipping trades by lot would score zero.
- **Unseen data:** the first four weeks only choose a setting where one has to be chosen (best gain with at least 100 trades kept). The answer comes from three later windows: 2026-11-14 to 11-25, 11-26 to 12-07, 12-08 to 12-19.
- **Second unseen set:** the 8 coins no strategy was picked on.
- **Range:** whole 3-day blocks are redrawn 10,000 times, kept and all trades together. With 11 tests, each range is 99.5%, not 95%.

**What was already known when this was written.** The exit study used these same weeks: all 3,345 unseen trades together made +0.063R each. How many trades each setting skips was counted
first, and the three ATR lines were moved up because of it (0.5% would have skipped 1 trade in 100). How any filter's trades *did* was not looked at. One earlier note
(`fails-cross-read-2026-12-18.md`) saw Asia hours do worst in 120 paper trades from these weeks, so the Asia test isn't fully fresh.

## The bar

All nine, or the filter doesn't earn its place. Flat counts as a fail.

1. The trades it keeps do better than all trades, after costs, in R **and** in bps.
2. The whole 99.5% range is above zero.
3. Still better at double fees and slippage.
4. Better in at least 2 of the 3 test windows.
5. Better on more than half the strategies and more than half the coins it touches (20+ trades, at least 5 skipped and 5 kept).
6. Every setting of the idea is better, not just one.
7. More R in total, for agents that hold one trade at a time as ours do. A filter that skips winners fails here even if its average looks nicer.
8. No deeper drawdown than skipping the same number of trades by lot. Fewer trades always means a smaller drawdown, so the plain number proves nothing.
9. Better on the 8 other coins too.

**Keep** = all nine. **Cut** = anything else. **Cut, harmful** = its whole 95% range is below zero. A cut here is a recommendation: taking a filter off the screen is its own PR, and saved agents keep what they have.

## Results

**One of the eight passed, narrowly, and the app's hint about it names the wrong strategies. The other seven should go.** Nothing here is ready to be switched on for anyone by default.

3,345 unseen trades over 36 days. Taking every signal made +0.063R a trade after costs, won 45%, and fell 96R at its deepest. Each filter is measured against that.

### Keep or cut

"R per trade" = the average of the kept trades minus the average of all trades. "Agents" = the 34 strategies each holding one trade at a time, total R with the filter minus without. "By lot" = the drawdown from
skipping the same number of trades at random.

| Filter | Trades kept | R per trade | 99.5% range | Bps per trade | Agents, in total | Deepest drawdown | 8 other coins, R | The bar | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| Market Tape filter | 2,218 of 3,345 | +0.021 | −0.266 to +0.324 | −0.1 | 766 → 555 trades, +29.3R | 249R (all 96R, by lot 70R) | −0.005 | 6 of 9 failed | **Cut** |
| Smart-money filter | 2,190 of 3,345 | +0.145 | −0.089 to +0.357 | +30.4 | 766 → 598 trades, +90.4R | 143R (all 96R, by lot 69R) | +0.093 | 2 of 9 failed | **Cut** |
| Skip Asia hours | 2,603 of 3,345 | +0.022 | −0.024 to +0.086 | +7.0 | 766 → 646 trades, −18.1R | 85R (all 96R, by lot 78R) | −0.023 | 4 of 9 failed | **Cut** |
| Skip Europe hours | 2,649 of 3,345 | −0.018 | −0.079 to +0.029 | −6.2 | 766 → 676 trades, −41.6R | 100R (all 96R, by lot 79R) | +0.016 | 8 of 9 failed | **Cut** |
| Skip US hours | 1,839 of 3,345 | −0.033 | −0.114 to +0.045 | −11.0 | 766 → 533 trades, −13.9R | 97R (all 96R, by lot 60R) | −0.047 | 9 of 9 failed | **Cut** |
| Only when it moves (minimum ATR) | 1,704 of 3,345 | +0.086 | +0.004 to +0.199 | +29.2 | 766 → 519 trades, +43.2R | 51R (all 96R, by lot 58R) | +0.043 | 0 of 9 failed | **Keep** |
| Only when it’s calm (maximum ATR) | 2,293 of 3,345 | −0.065 | −0.134 to +0.004 | −22.1 | 766 → 575 trades, −52.2R | 120R (all 96R, by lot 71R) | −0.133 | 9 of 9 failed | **Cut, harmful** |
| Only coins with enough traded on Orderly | 1,850 of 3,345 | −0.001 | −0.087 to +0.096 | −2.1 | 766 → 640 trades, +46.7R | 83R (all 96R, by lot 61R) | −0.066 | 7 of 9 failed | **Cut** |
| Skip Asia hours, fades only | 1,056 of 1,328 | +0.027 | −0.095 to +0.110 | +4.1 | 345 → 280 trades, −4.4R | 122R (all 117R, by lot 95R) | −0.033 | 4 of 9 failed | **Cut** |
| Only when it moves (minimum ATR), fades only | 1,165 of 1,328 | −0.015 | −0.087 to +0.051 | −5.7 | 345 → 325 trades, +11.0R | 104R (all 117R, by lot 104R) | +0.001 | 6 of 9 failed | **Cut** |
| Only when it’s calm (maximum ATR), fades only | 116 of 1,328 | +0.008 | −0.658 to +0.506 | +17.3 | 345 → 64 trades, −18.7R | 15R (all 117R, by lot 16R) | −0.586 | 6 of 9 failed | **Cut** |
| Spread and order-book depth | | | | | | | | | **Can't be tested yet** |

### What each one means for the app

| Filter in the app | Earns its place? | Why, in one line |
|---|---|---|
| Market Tape filter | No | Kept trades did as well as all trades in bps (−0.1), good for one window and bad for the last (+0.21, +0.04, −0.22R), and the drawdown was 2.6× deeper. |
| Smart-money filter | No | It looked best of all until we split longs from shorts: it was a "short only" switch in a falling market. |
| Sessions, and "the finding drops ASIA" | No, and the hint isn't backed up | Skipping Asia: +0.022R a trade, range across zero, −18R in total for agents, and worse on the 8 other coins. Skipping Europe or US hours was slightly worse, within noise. |
| Minimum ATR | Yes, just | The only pass. The hint "~0.7 = fades only in dislocation" doesn't hold: fades alone gained nothing (−0.015R). The help came from the other strategies. |
| Maximum ATR | No, it hurt | Calm markets were the worst place to trade: −0.065R a trade, worse on 10 of 11 coins. The mirror image of the line above, so not a second finding. |
| Minimum traded in 24h ($10,000, live only) | Not as a way to pick trades | At $10,000 it changed nothing (−0.006R). It stays what it is: a safety check that a live order can be filled. |

### The one that passed: minimum ATR

It kept 1,704 of 3,345 trades and they did +0.086R better. The settings it chose were 1% for the first window and 1.3% for the other two. All nine checks held. After the answer was in, we tried to break it:

- **It holds without its best days.** Leave out the single best day: +0.073R. The three best: +0.051R.
- **The four weeks before barely back it up.** There 0.7% gained +0.006R, 1% +0.028R, and 1.3% lost: −0.021R. Over the whole period all three gain (+0.016, +0.036, +0.059R), and all three 95% ranges include zero.
- **The pass is thin.** The range starts at +0.004R. Redrawing blocks of 1 or 5 days instead of 3 starts it at −0.005R and −0.002R. Fed the ATR of the wrong day, the same filter did as well in 4 of 58 tries.
- **It picks days, not coins.** Against other trades of the same day the gain is +0.003R. So it means "trade on wild days", and 36 days hold few separate wild spells.
- **It's all on the short side.** Shorts went from +0.29R to +0.45R, longs stayed at −0.21R. The market was falling.
- **It splits the strategies.** The 18 that aren't fades: +0.23R better (95% +0.09 to +0.37). The 16 fades: −0.11R (95% −0.25 to +0.02). That split was read after the fact for the first group, so it's a lead, not a result.

It keeps its place as an option, off by default, with the hint rewritten. It has not earned a default, a recommendation or a badge.

### The one that nearly passed: smart money

+0.145R a trade, better in all three windows, on 24 of 30 strategies, +90R in total. It failed on its range (−0.089 to +0.357) and its drawdown (143R against 96R). The reason is simple:

- The tracked wallets leaned short most of the time, so the filter cut longs from 1,555 to 332 and left the shorts alone (1,790 → 1,858, a few more because places were free). In these weeks longs averaged −0.20R and shorts +0.29R.
- Compare longs only with longs and shorts only with shorts, and the gain is −0.009R. The longs the wallets agreed with did worse than the other longs (−0.26R).
- Give the filter the wallets' lean from the wrong day and it did as well or better in 42 of 58 tries.

If the market turns up while those wallets stay short, the same switch skips the winners.

### Which lines of the bar each one failed

Numbers as in "The bar" above.

- **Market Tape filter:** 1, 2, 3, 6, 8, 9
- **Smart-money filter:** 2, 8
- **Skip Asia hours:** 2, 7, 8, 9
- **Skip Europe hours:** 1, 2, 3, 4, 5, 6, 7, 8
- **Skip US hours:** 1, 2, 3, 4, 5, 6, 7, 8, 9
- **Only when it’s calm (maximum ATR):** 1, 2, 3, 4, 5, 6, 7, 8, 9
- **Only coins with enough traded on Orderly:** 1, 2, 4, 5, 6, 8, 9
- **Skip Asia hours, fades only:** 2, 7, 8, 9
- **Only when it moves (minimum ATR), fades only:** 1, 2, 3, 4, 5, 6
- **Only when it’s calm (maximum ATR), fades only:** 2, 3, 4, 5, 7, 9

The Market Tape filter has the same problem as smart money: compared within the same side it is −0.052R. It also has a flaw of its own. Orderly's 24h numbers come from trades, and a market nobody traded counts as "not up": 58 of 137 on
the day we looked. That pulls the score down whatever prices do. Over the unseen weeks it said RISK-OFF 53% of the time and RISK-ON 15%.

### Spread and depth: what we can and can't say

Not testable yet, as the rules say. Two facts only:

- Tonight, a $5,000 order cost between 0 and 15 bps on all 18 coins still listed (6 readings). The live rule's 30 bps limit would have stopped none of them. On these coins it's a guard for bad moments, not a filter that picks trades.
- Since 2026-12-25 every closed paper trade gets the real cost of both its legs stored for good (`/signals/book-costs`). So this can be tested on our own trades from about late February 2027. The limits stay as they are: they protect live
  orders and nobody claimed they improve results.

### Every setting

"Before" = the first four weeks, "Unseen" = the three test windows. R per trade against taking every signal.

| Setting | Kept | Before | Unseen | Unseen, 95% range | Unseen, bps | Wins | Drawdown | Agents, in total |
|---|---|---|---|---|---|---|---|---|
| **Every signal** | 100% | | | | | 45% | 96R | |
| Market Tape filter: as in the app (60 / 42) | 66% | +0.072 | +0.021 | −0.179 to +0.227 | −0.1 | 45% | 249R | +29.3R |
| Market Tape filter: stronger tape only (65 / 37) | 71% | +0.096 | +0.002 | −0.173 to +0.183 | −5.2 | 45% | 229R | +17.2R |
| Market Tape filter: strongest tape only (70 / 32) | 77% | +0.053 | −0.010 | −0.137 to +0.120 | −7.9 | 44% | 234R | +5.5R |
| Smart-money filter: as in the app (3+ against) | 65% | +0.258 | +0.145 | −0.016 to +0.299 | +30.4 | 51% | 143R | +90.4R |
| Smart-money filter: 5+ against | 79% | +0.159 | +0.060 | −0.044 to +0.173 | +9.7 | 48% | 145R | +35.3R |
| Smart-money filter: 8+ against | 88% | +0.062 | +0.045 | +0.002 to +0.090 | +7.8 | 47% | 101R | +57.9R |
| Skip Asia hours: 00–08 UTC, as in the app | 78% | −0.010 | +0.022 | −0.012 to +0.066 | +7.0 | 46% | 85R | −18.1R |
| Skip Asia hours: 00–07 UTC | 80% | −0.021 | +0.014 | −0.017 to +0.050 | +5.6 | 46% | 94R | −22.2R |
| Skip Asia hours: 00–09 UTC | 75% | −0.007 | +0.021 | −0.020 to +0.071 | +7.4 | 46% | 79R | −29.7R |
| Skip Europe hours: 08–15 UTC, as in the app | 79% | −0.009 | −0.018 | −0.058 to +0.016 | −6.2 | 44% | 100R | −41.6R |
| Skip Europe hours: 07–15 UTC | 77% | +0.001 | −0.008 | −0.051 to +0.029 | −4.5 | 45% | 88R | −53.6R |
| Skip Europe hours: 08–14 UTC | 84% | −0.010 | −0.023 | −0.059 to +0.004 | −4.3 | 44% | 104R | −49.4R |
| Skip US hours: 15–24 UTC, as in the app | 55% | +0.003 | −0.033 | −0.091 to +0.023 | −11.0 | 44% | 97R | −13.9R |
| Skip US hours: 14–24 UTC | 50% | +0.005 | −0.027 | −0.098 to +0.040 | −15.1 | 44% | 115R | −13.8R |
| Skip US hours: 16–24 UTC | 76% | +0.013 | +0.030 | 0.000 to +0.060 | +11.1 | 46% | 73R | +16.1R |
| Only when it moves (minimum ATR): ATR 0.7% or more, the app’s hint | 92% | +0.006 | +0.020 | +0.003 to +0.041 | +5.5 | 46% | 78R | +15.5R |
| Only when it moves (minimum ATR): ATR 1% or more | 69% | +0.028 | +0.039 | +0.002 to +0.079 | +12.8 | 47% | 63R | +27.4R |
| Only when it moves (minimum ATR): ATR 1.3% or more | 40% | −0.021 | +0.082 | +0.015 to +0.167 | +29.8 | 49% | 48R | +47.4R |
| Only when it’s calm (maximum ATR): ATR 0.7% or less | 12% | −0.018 | −0.304 | −0.444 to −0.138 | −77.2 | 33% | 107R | −57.9R |
| Only when it’s calm (maximum ATR): ATR 1% or less | 41% | −0.018 | −0.110 | −0.174 to −0.035 | −32.9 | 40% | 117R | −67.1R |
| Only when it’s calm (maximum ATR): ATR 1.3% or less | 69% | +0.008 | −0.065 | −0.109 to −0.015 | −22.1 | 42% | 120R | −52.2R |
| Only coins with enough traded on Orderly: $10,000 in 24h (today’s live rule) | 96% | −0.003 | −0.006 | −0.019 to +0.007 | −1.9 | 45% | 92R | +16.1R |
| Only coins with enough traded on Orderly: $100,000 in 24h | 66% | −0.011 | +0.019 | −0.016 to +0.058 | +3.8 | 45% | 61R | +39.6R |
| Only coins with enough traded on Orderly: $1,000,000 in 24h | 31% | +0.015 | +0.023 | −0.050 to +0.096 | +8.5 | 45% | 48R | +10.8R |

### Strategy by strategy

Across 230 pairs of strategy and filter, 15 look better with 95% confidence and 5 look worse. Luck alone gives about 6 each way. Seven of the 15 are the smart-money filter, which is the falling market again.
So no single pair here is worth acting on.

R per trade of the kept trades against all of that strategy's trades. "—" = the filter skipped or kept fewer than 5.

| Strategy | Trades | Every signal, R | Tape | Smart money | Skip Asia | Skip Europe | Skip US | Min ATR | Max ATR | Volume |
|---|---|---|---|---|---|---|---|---|---|---|
| Smart money 2x | 206 | +0.20 | +0.03 | — | +0.08 | −0.06 | −0.05 | +0.07 | −0.08 | +0.16 |
| BB + RSI momentum | 191 | +0.04 | −0.01 | +0.10 | +0.06 | +0.12 | −0.21 | +0.34 | −0.16 | +0.03 |
| NY open drive | 173 | +0.04 | −0.12 | 0.00 | — | — | — | +0.30 | −0.28 | +0.01 |
| NY open fade | 172 | +0.02 | −0.23 | +0.19 | — | — | — | −0.25 | +0.35 | −0.11 |
| BTC lead-lag | 169 | +0.16 | +0.02 | +0.14 | +0.06 | −0.10 | 0.00 | +0.26 | −0.22 | −0.17 |
| Spot leads perp | 154 | +0.29 | +0.10 | 0.00 | −0.16 | −0.09 | +0.01 | +0.13 | −0.22 | −0.01 |
| Relative basis fade | 143 | −0.24 | +0.18 | +0.35 | +0.10 | −0.09 | +0.09 | +0.08 | +0.02 | −0.07 |
| Funding vs basis | 140 | +0.07 | −0.01 | +0.24 | +0.02 | +0.04 | −0.08 | −0.19 | +0.14 | +0.07 |
| BTC lead-lag short | 127 | +0.31 | −0.08 | +0.05 | +0.22 | +0.03 | −0.25 | +0.33 | −0.32 | −0.09 |
| Spot vs crowded perp | 122 | +0.03 | +0.07 | +0.22 | +0.08 | +0.05 | −0.04 | +0.16 | −0.02 | +0.02 |
| OI divergence 4h | 112 | −0.24 | −0.05 | +0.07 | −0.06 | 0.00 | +0.29 | −0.03 | +0.02 | +0.18 |
| Spot absorb | 110 | −0.15 | +0.24 | +0.27 | −0.03 | −0.10 | +0.08 | +0.07 | +0.03 | +0.05 |
| Confluence follow | 106 | −0.22 | +0.06 | +0.32 | +0.07 | −0.02 | −0.04 | +0.06 | −0.09 | −0.12 |
| Range fade | 105 | +0.25 | +0.54 | +0.31 | −0.17 | −0.07 | +0.27 | −0.21 | +0.01 | +0.39 |
| NY open fade short | 98 | +0.18 | −0.48 | — | — | — | — | −0.18 | +0.33 | −0.28 |
| Liquidation flush | 89 | −0.06 | −0.11 | +0.07 | +0.09 | −0.20 | +0.27 | +0.08 | −0.01 | +0.05 |
| OI trend confirm | 89 | +0.02 | — | +0.14 | −0.15 | +0.13 | −0.02 | +0.16 | −0.13 | −0.01 |
| Level reclaim | 88 | −0.11 | +0.13 | +0.15 | +0.13 | −0.18 | +0.05 | −0.23 | −0.01 | +0.04 |
| Relative reversal | 88 | −0.14 | +0.09 | +0.22 | +0.01 | +0.01 | +0.15 | −0.11 | +0.12 | −0.02 |
| Failed sweep trap | 86 | +0.02 | +0.40 | +0.11 | +0.06 | −0.03 | 0.00 | −0.01 | −0.08 | −0.06 |
| OI coil break | 86 | +0.22 | — | +0.01 | −0.07 | 0.00 | −0.17 | +0.22 | −0.22 | −0.14 |
| OI coil break v2 | 86 | +0.24 | — | 0.00 | −0.08 | −0.01 | −0.15 | +0.23 | −0.20 | −0.13 |
| Opening range break | 73 | −0.25 | +0.13 | −0.04 | −0.31 | +0.03 | — | +0.16 | — | +0.11 |
| OI divergence 24h | 72 | −0.06 | — | +0.50 | +0.03 | +0.14 | −0.25 | −0.13 | −0.09 | +0.13 |
| Disbelief squeeze | 66 | −0.05 | — | −0.33 | −0.03 | −0.11 | +0.01 | +0.15 | −0.18 | +0.03 |
| OI divergence 4h long | 63 | −0.22 | +0.02 | +0.05 | −0.13 | −0.16 | +0.62 | 0.00 | −0.23 | +0.24 |
| NY open fade, BTC up | 58 | +0.74 | −0.48 | +0.46 | — | — | — | +0.47 | −0.04 | −0.18 |
| OI coil break OKX | 58 | −0.21 | — | +0.09 | −0.09 | 0.00 | −0.02 | +0.29 | −0.10 | −0.05 |
| OI flush snap | 57 | +0.02 | −0.18 | +0.28 | +0.04 | −0.09 | +0.13 | +0.03 | +0.03 | +0.01 |
| NY open drive, BTC down | 55 | +1.31 | −0.01 | −0.37 | — | — | — | — | −0.73 | +0.01 |
| RSI reset | 55 | −0.30 | +0.08 | +0.54 | +0.02 | −0.04 | +0.05 | −0.17 | +0.02 | −0.37 |
| Level reclaim tight | 33 | +0.32 | +0.32 | +0.05 | +0.09 | −0.25 | 0.00 | −0.78 | +0.19 | +0.17 |

### Is the replay the real thing?

- **The trades:** the same replay as the exit study, which closed 426 of 431 real paper trades for the same reason as they really closed. It reproduces that study's 3,345 trades and +0.063R exactly.
- **The filters:** on 4,000 made-up signals the seven app settings here skip exactly what the agent's own code skips (tested).
- **The tape score:** rebuilt from hourly bars it reads 35 where the app's own code read 36 live, the same label (2026-12-27 03:33 UTC). With half-hour bars, which end closer to that minute, 37 against 36, and 125 of 136 markets agree on up or not. One day's check: it says the method is right, not that every past hour is exact.
- One slip in the runner (a wrong import) was fixed between the commit of the rules and the first result. No rule, setting or line of the bar changed.

### What this can't say

- **One market.** BTC fell 31% over the unseen weeks (2026-11-14 to 12-20) and all 11 coins were lower at the end. Longs lost, shorts won. Any filter that leans short looks good here. A rising stretch is the test this data can't give.
- **Small gains could hide.** The skip-hours filters would have needed about +0.05R to +0.08R a trade to clear the range, the tape about +0.3R.
- **These weeks aren't fresh.** Some strategies' rules were written during them, and the exit study read them too. The +0.063R isn't a claim about what the strategies earn.
- **Markets Orderly delisted** before today are missing from the tape score, except WLD.

### When to look again

After about nine more weeks, or sooner if the market has clearly turned up, with this same file, these same settings and this same bar. First question: does minimum ATR still pass when longs are paying?

### Run it again

```
node tools/backtest/exitStudyFetch.mjs <dir> series
node tools/backtest/exitStudyFetch.mjs <dir> minutes 2026-10-17 2026-12-27T02:00:00Z   # about 11 minutes, OKX's rate limit
node tools/backtest/exitStudyFetch.mjs <dir> books 6 200
node tools/backtest/entryStudyFetch.mjs <dir> tape 2026-10-15
node tools/backtest/entryStudy.mjs <dir> --json out.json --checks
```

Every number: `entry-filters-2026-12-27.json`. Our public history keeps about 90 days, so a later run needs its own dates.

## Addendum, 2026-12-27: the corrected Market Tape label

**It stays cut.** Everything above is unchanged and belongs to the old label. This is one more run, of one filter.

Why: the results above found that a market nobody traded counted as "not up". The app's label was corrected that day (#1067): untraded markets are left out. So the filter was run again on the corrected label, with the same
3,345 unseen trades, the same three settings, the same costs and windows, and the same nine lines of the bar. Nothing else was touched.

| Market Tape filter, 60 / 42 | Old label | Corrected label |
|---|---|---|
| Trades kept | 2,218 of 3,345 | 2,152 of 3,345 |
| R per trade against every signal | +0.021 | −0.001 |
| 99.5% range | −0.266 to +0.324 | −0.294 to +0.307 |
| Bps per trade | −0.1 | −4.2 |
| Double fees and slippage, R | +0.020 | −0.001 |
| The three test windows, R | +0.210, +0.044, −0.222 | +0.226, −0.017, −0.231 |
| Strategies better / coins better | 15 of 26 / 7 of 11 | 14 of 26 / 7 of 11 |
| Agents holding one trade at a time | 766 → 555 trades, +29.3R | 766 → 544 trades, +4.8R |
| Deepest drawdown (all 96R) | 249R, by lot 70R | 256R, by lot 68R |
| 8 other coins, R | −0.005 | +0.003 |
| The bar | 6 of 9 failed: 1, 2, 3, 6, 8, 9 | 6 of 9 failed: 1, 2, 3, 4, 6, 8 |
| Verdict | **Cut** | **Cut** |

The three settings on the corrected label:

| Setting | Kept | Before | Unseen | Unseen, 95% range | Unseen, bps | Wins | Drawdown | Agents, in total |
|---|---|---|---|---|---|---|---|---|
| As in the app (60 / 42) | 64% | +0.074 | −0.001 | −0.208 to +0.208 | −4.2 | 44% | 256R | +4.8R |
| Stronger tape only (65 / 37) | 71% | +0.003 | −0.032 | −0.185 to +0.125 | −14.5 | 43% | 248R | −4.7R |
| Strongest tape only (70 / 32) | 77% | +0.037 | +0.002 | −0.120 to +0.124 | −3.3 | 45% | 229R | −8.2R |

What the correction did:

- **The label moved in 146 of the 864 unseen hours**, always upward: 94 from NEUTRAL to RISK-ON, 52 from RISK-OFF to NEUTRAL. RISK-ON went from 15% of the time to 26%, RISK-OFF from 53% to 47%.
- **It decided 195 of the 3,345 trades differently:** 136 more skipped, 59 fewer. (Kept trades drop by less than that, because a skipped signal frees the place for a later one.)
- **It now skips more of the shorts, and shorts were what paid** in these falling weeks: +0.29R each, against −0.20R for longs. Compared within the same side, the filter is −0.054R (it was −0.052R).
- **Fed the label of the wrong day, it did as well or better in 41 of 58 tries** (it was 42). The day's own label adds nothing we can see.

The rebuilt score reads 43 where the app's corrected code reads 43 on Orderly's live numbers (2026-12-27 03:33 UTC).

What this can't say: it is a second look at the same trades, so a pass would have needed fresh ones to count. A cut doesn't. And it is still one falling market, where a rising one is the real test. Look again on the same date as
the rest, on this label.

The filter stays off the screen. Saved agents that use it keep it, on the corrected label.

```
node tools/backtest/entryStudy.mjs <dir> --corrected-tape --json out.json --checks
```

Every number: `entry-filters-2026-12-27-tape-corrected.json`.
