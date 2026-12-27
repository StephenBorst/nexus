# Do size, hold time and DCA help, and which strategies earn their place?

Offline study, 2026-12-27. No order was sent. No agent, paper record, screen or strategy changes because of this page.

The rules below were committed before a single result was computed. Results are added under them, never the other way round.

## The question

1. The Agent tab has three more knobs nobody measured: vol-target size, max hold time, and DCA (safety orders). Does any of them beat what our strategies do today?
2. We run 34 strategies on paper (32 have a closed trade on /proof). Which ones have a real edge, which are copies of each other, and which only lose?

It's the third part of `exit-benchmarks-2026-12-27.md` and `entry-filters-2026-12-27.md`: the same trades, the same costs, the same bar.

## Part 1: the knobs

Five ideas, 14 settings, all fixed up front. Where the app switches a setting on by itself, that one is judged. Otherwise the setting is chosen in advance for each test window, on trades already closed.

| Idea | What changes | Settings |
|---|---|---|
| Vol-target size | The trade is made bigger in calm markets and smaller in wild ones, by the agent's own rule (0.4× to 2×) | target 0.25% · 0.35% · 0.5% |
| Hold for hours | The time limit, today 7 days | 4h (the app's default) · 8h · 12h (the app's presets) |
| Hold for days | | 24h · 48h · 96h |
| Hold for longer | | 240h · 336h (the most the app allows) |
| DCA / safety orders | A small first order, bigger ones added as the price goes against it, target off the blended price, stop only once every order is in | **3 orders, first at 1.5%, as the app switches it on** · 1 order at 1.5% · 3 orders, first at 2.5% |

- **The size targets are small on purpose.** The knob divides its target by a number the agent measures: how much the last 24 hours of 15-minute prices moved. We counted that number first (no results): it's 0.37% in the middle and under
  0.8% for 95% of signals. So a target of 1% already doubles 78% of trades, and 2% doubles 98% of them. The app's form goes up to 8%. Only targets near 0.35% size up and down at all.
- **Sizes are compared on the same money.** Trading bigger always makes a winning list win more. So a size rule is scaled until it trades the same dollars in all as today. What is left is the timing. "In bps" is per dollar traded, "in R" per dollar at risk.
- **Can DCA be replayed? Yes.** The engine looks once a minute, and so do 1-minute bars. The ladder is walked in the engine's own order and checked against the engine's own functions. Two limits: slippage uses tonight's
  books, and our strategies' fixed exit refuses DCA in the app today, so this is the same signals with a ladder, not something a user can switch on for them.
- **A ladder's 1R is its own planned loss:** every order in, then the stop. Its bps are on the same dollars traded in all as today.
- **A longer hold needs 14 more days of prices**, so it's judged on entries before 2026-12-13 only. The last window is shorter there.
- `oi_flush_snap` has its own 24-hour limit. It can be cut shorter, never made longer.

### The bar

All nine, or the knob doesn't earn its place. Flat counts as a fail. These are the entry study's nine lines, at the same 99.5%. One had to change: line 8 compared with skipping trades by lot, and a knob skips none.

1. Better per trade, after costs, in R **and** in bps.
2. The whole 99.5% range is above zero.
3. Still better at double fees and slippage.
4. Better in at least 2 of the 3 test windows.
5. Better on more than half the strategies and more than half the coins (20+ trades each).
6. Every setting of the idea is better, not just one.
7. More R in total, for agents that hold one trade at a time as ours do.
8. No deeper drawdown.
9. Better on the 8 other coins too.

**Keep** = all nine. **Cut** = anything else. **Cut, harmful** = its whole 95% range is below zero. A cut here is a recommendation. Taking a knob off the screen is its own PR, and saved agents keep what they have.

## Part 2: the strategies

Every strategy gets the same four questions. The words were fixed first.

- **Real edge:** 30+ trades *after its rules were fixed*, a profit after costs, a range that stays above zero even with 34 strategies tried (99.85%), and better than a random entry on the same coin and side.
- **Clone of another:** their daily results move together (correlation 0.7 or more) **and** at least half of its trades are the other one's too: same coin, same side, within 4 hours.
- **Persistent drag:** it lost overall, did worse than a random entry on the same coin and side, and lost in at least 3 of the 4 stretches (the first four weeks and the three test windows, 5+ trades each).
- **Unproven:** everything else.

**"After its rules were fixed" matters.** Most strategies were written during these weeks, so trades from before a strategy's own start date can't prove it. Both numbers are printed.

**A random entry** = every hour of the same stretch, same coin, same side, same exit, same costs. It takes out the falling market, which paid any short.

**Correlation** is measured on daily results, open trades marked at midnight UTC, over all 64 days of entries and the week after, from the day both had started (20+ days, 10+ trades each).

### Is a shorter list better?

Three ways to shorten the list, each with three settings; the middle one is judged. Each decides at the start of a test window from trades already closed, then is scored on that window only.

| List | Rule | Settings |
|---|---|---|
| Drop look-alikes | When two strategies move together this much, keep the older one. Results are never looked at. | 0.5 · **0.6** · 0.7 |
| Drop losers | Drop a strategy that has lost money so far, once it has this many trades | 10 · **20** · 30 |
| Lean core | Drop losers, then keep the best of any that move together | 0.5 · **0.6** · 0.7, at 20 trades |

A list skips trades, so it's judged by the same nine lines, with three words changed: line 5 asks the coins only (a list keeps or drops a whole strategy), line 7 is R per agent, and line 8 compares with as many strategies picked by lot on the
same money. The "lean core as of today" is the third rule on everything we have. It is worth what the third test says it is worth.

### The luck check

/proof says how well our best strategy would look by luck alone. We work that out three ways on these trades: with every strategy on its own days (as /proof's line does), with all of them on the same days (which keeps copies together), and with the shorter
lists.

One thing is ruled out before we start: **taking losers off the count would make the luck check dishonest.** Every strategy we ever tried is a try. A shorter list can mean fewer tries from the day it is chosen, never backwards.

## How it is measured

- **Trades:** the same 3,345 unseen trades as the other two studies. Every signal of the 34 running strategies on the 11 main coins, 2026-10-17 to 2026-12-19, entered 2 minutes after the signal, one open trade per strategy and coin, walked on 1-minute OKX bars with today's exit.
- **Costs:** 2.5 bps taker fee on each side, slippage per coin from Orderly's real books at $5,000, and the funding we recorded. Stress: fees and slippage doubled. Each DCA order pays its own way in and out.
- **Unseen data:** three windows, 2026-11-14 to 11-25, 11-26 to 12-07, 12-08 to 12-19. The four weeks before only choose.
- **Second unseen set:** the 8 coins no strategy was picked on.
- **Range:** whole 3-day blocks redrawn 10,000 times.

**What was already known when this was written.** These are the same weeks as the other two studies. All 3,345 trades together made +0.063R each and fell 96R at the deepest. The entry study's page prints each strategy's average over them, so the
audit's plain averages were not fresh; correlations, random entries, results since the rules were fixed, and every number in part 1 were not looked at. How many trades each test has was counted first.
