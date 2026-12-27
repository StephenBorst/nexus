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
