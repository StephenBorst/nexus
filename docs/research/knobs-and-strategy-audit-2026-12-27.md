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

## Results

**Nothing passed. All three knobs should go or stay as they are, no strategy has a proven edge yet, and no shorter list beat running them all.** The most useful finding is one we didn't go looking for: the profit in these weeks
belongs to strategies that were written after seeing them.

3,345 unseen trades over 36 days. Today's way of trading made +0.063R a trade after costs, +211R in total, and fell 96R at its deepest.

### Part 1: keep or cut

| Knob | Trades | R per trade, today → with it | Difference | 99.5% range | Total R | Deepest drawdown | Agents, one trade at a time | 8 other coins, R | The bar | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| Vol-target size | 3,345 | +0.076 → +0.056 | −0.021 | −0.047 to +0.002 | +255R → +187R | 115R → 77R | +56.9R → +29.7R | −0.028 | 8 of 9 failed | **Cut, harmful** |
| Hold for hours (4 to 12h) | 3,345 | +0.063 → +0.021 | −0.042 | −0.160 to +0.086 | +211R → +70R | 96R → 83R | +28.8R → −30.7R | −0.036 | 7 of 9 failed | **Cut** |
| Hold for days (1 to 4 days) | 3,345 | +0.063 → +0.052 | −0.011 | −0.038 to +0.003 | +211R → +175R | 96R → 100R | +28.8R → +35.6R | −0.002 | 8 of 9 failed | **Cut** |
| Hold for longer (10 or 14 days) | 2,716 | +0.101 → +0.091 | −0.010 | −0.039 to +0.000 | +273R → +247R | 96R → 96R | +67.6R → +64.8R | −0.002 | 8 of 9 failed | **Cut** |
| DCA / safety orders | 3,345 | +0.063 → −0.003 | −0.066 | −0.266 to +0.162 | +211R → −11R | 96R → 142R | +28.8R → +12.0R | −0.067 | 8 of 9 failed | **Cut** |

Vol-target size starts from +0.076R because it's compared with equal-sized trades, where a wide stop risks more money. "Hold for longer" has fewer trades because the last ones aren't 14 days old yet.

Lines of the bar each one failed:

- **Vol-target size:** 1, 2, 3, 4, 5, 6, 7, 9
- **Hold for hours (4 to 12h):** 1, 2, 3, 5, 6, 7, 9
- **Hold for days (1 to 4 days):** 1, 2, 3, 4, 5, 6, 8, 9
- **Hold for longer (10 or 14 days):** 1, 2, 3, 4, 5, 6, 7, 9
- **DCA / safety orders:** 1, 2, 3, 5, 6, 7, 8, 9

What each one means for the app:

| In the app | Earns its place? | Why |
|---|---|---|
| Vol-target size | No, and the number in the form is misleading | On the same money it earned a quarter less (+255R → +187R) and fell a third less (115R → 77R), so it buys calm and pays for it. All three targets lost, in the four weeks before too. Set to 1% or more, which is most of what the form offers, it's just a "trade twice as big" switch: at 1%, 66% of trades hit the 2× cap, trades were 1.8× bigger on average and the drawdown grew from 115R to 157R. |
| Max hold time | Keep the field, leave it at 7 days | Closing after 4 hours turned +211R into −24R and gave up the winners that need a day or more. 24 hours came closest to today (+0.004R) and was worse in the four weeks before (−0.040R). Longer than 7 days changes 3 trades in 100. |
| DCA / safety orders | No | It wins far more often (45% → 68%) and earns nothing: +211R → −11R, with a drawdown of 142R instead of 96R. A win pays +0.49R instead of +1.46R, a loss still costs 1.07R. |

**Why DCA feels good and isn't:**

| Orders filled | Trades | With the ladder, R | The same trade today, R |
|---|---|---|---|
| Only the first | 982 | +0.18 | +1.50 |
| Two | 635 | +0.45 | +0.71 |
| Three | 476 | +0.82 | −0.80 |
| All four | 1,252 | −0.69 | −1.06 |

The best trades go straight to target, and the ladder has 12% of its money in them. The worst ones get all of it. It does rescue trades that dip and come back, just not enough of them.

**The falling market is in these numbers.** Short holds and DCA both helped longs (+0.12R at 8 hours, +0.08R) and hurt shorts (−0.15R, −0.19R), because shorts were the trades worth holding. In a rising market that could swap round. It isn't a reason
to keep them: on longs, both still lost money.

### Part 2: is there a real edge?

**Not one strategy meets the four conditions. That means unproven, not useless.** Most have too few trades since their rules were fixed, and 36 days hold few separate bets.

**The profit is mostly hindsight.** Same weeks, same coins, same costs, split by one question: were the strategy's rules already fixed when the trade opened?

| Trades of the unseen weeks | Trades | R per trade | 95% range | Total R | Better than a random entry by |
|---|---|---|---|---|---|
| Rules already fixed | 2,130 (29 strategies) | −0.007 | −0.095 to +0.078 | −16R | +0.040 (−0.051 to +0.129) |
| Rules written later | 1,215 (22 strategies) | +0.187 | +0.028 to +0.322 | +227R | +0.216 (+0.079 to +0.337) |

A strategy written on December 9 was written by someone who had seen November. Its November trades look great because that's how it was found. **Trades nobody could have fitted made about zero after costs.** /proof doesn't have this problem: it only counts from each strategy's own start.

The top line of the table below shows it best. "NY open drive, BTC down" made +72R in 55 trades. Those trades sit on 7 days, all of them before its rules were fixed. Since then it hasn't fired once.

### Every strategy

"Against random" = R per trade above a random entry on the same coin and side. "Since fixed" = only trades after its own start date. "/proof" = its real paper record on 2026-12-27, for $100 risked a trade; it's one agent holding one trade at a time, so
it has far fewer trades. "Core" = on today's lean list (below).

| Strategy | Unseen trades | R per trade | Total R | Drawdown, R | Against random | Since fixed: trades | R per trade | Against random | /proof, trades | Word | Core |
|---|---|---|---|---|---|---|---|---|---|---|---|
| NY open drive, BTC down | 55 on 7 days | +1.31 | +72.1 | 4 | +1.28 | 0 | — | — | — | Unproven | yes |
| Spot leads perp | 154 on 36 days | +0.29 | +44.6 | 11 | +0.27 | 41 | −0.02 | −0.01 | −$185 / 16 | Unproven | yes |
| NY open fade, BTC up | 58 on 9 days | +0.74 | +42.6 | 6 | +0.78 | 17 | +0.88 | +0.80 | +$503 / 5 | Unproven | yes |
| Smart money 2x | 206 on 34 days | +0.20 | +40.9 | 21 | +0.06 | 195 | +0.14 | +0.01 | +$814 / 32 | Unproven | yes |
| BTC lead-lag short | 127 on 25 days | +0.31 | +39.6 | 16 | +0.14 | 31 | −0.20 | −0.11 | −$298 / 10 | Clone of BTC lead-lag | yes |
| BTC lead-lag | 169 on 30 days | +0.16 | +26.5 | 27 | +0.13 | 201 | +0.12 | +0.08 | −$592 / 25 | Unproven |  |
| Range fade | 105 on 22 days | +0.25 | +26.2 | 15 | +0.33 | 0 | — | — | −$130 / 1 | Unproven | yes |
| OI coil break v2 | 86 on 30 days | +0.24 | +20.2 | 14 | +0.26 | 19 | +0.16 | +0.17 | −$80 / 11 | Unproven | yes |
| OI coil break | 86 on 30 days | +0.22 | +19.3 | 14 | +0.25 | 121 | +0.14 | +0.12 | +$1,149 / 23 | Clone of OI coil break v2 |  |
| NY open fade short | 98 on 13 days | +0.18 | +18.0 | 15 | −0.01 | 87 | +0.10 | −0.06 | +$445 / 13 | Unproven | yes |
| Level reclaim tight | 33 on 11 days | +0.32 | +10.5 | 5 | +0.48 | 41 | +0.22 | +0.45 | +$750 / 15 | Unproven | yes |
| Funding vs basis | 140 on 35 days | +0.07 | +9.4 | 10 | +0.20 | 159 | +0.04 | +0.17 | −$1,227 / 41 | Unproven | yes |
| Quiet reclaim | 9 on 5 days | +0.98 | +8.9 | 1 | +1.10 | 0 | — | — | — | Unproven | yes |
| BB + RSI momentum | 191 on 35 days | +0.04 | +7.6 | 38 | −0.03 | 175 | −0.06 | −0.11 | −$38 / 30 | Unproven |  |
| NY open drive | 173 on 30 days | +0.04 | +6.5 | 41 | +0.06 | 277 | −0.10 | −0.09 | −$205 / 2 | Drag |  |
| NY open fade | 172 on 31 days | +0.02 | +3.6 | 33 | +0.09 | 193 | −0.02 | +0.06 | +$51 / 27 | Unproven | yes |
| Spot vs crowded perp | 122 on 36 days | +0.03 | +3.1 | 15 | +0.14 | 37 | −0.26 | −0.16 | −$543 / 15 | Unproven | yes |
| Failed sweep trap | 86 on 30 days | +0.02 | +2.0 | 10 | +0.07 | 18 | +0.21 | +0.18 | −$23 / 10 | Unproven | yes |
| OI trend confirm | 89 on 27 days | +0.02 | +1.9 | 20 | −0.01 | 46 | +0.04 | +0.07 | +$107 / 13 | Unproven | yes |
| OI flush snap | 57 on 26 days | +0.02 | +1.4 | 8 | +0.13 | 0 | — | — | +$121 / 3 | Unproven |  |
| Shelf breakdown | 6 on 6 days | +0.21 | +1.3 | 1 | −0.04 | 6 | +0.21 | −0.04 | +$480 / 3 | Unproven | yes |
| Disbelief squeeze | 66 on 22 days | −0.05 | −3.0 | 12 | +0.24 | 14 | −0.51 | −0.34 | +$18 / 12 | Unproven |  |
| OI divergence 24h | 72 on 20 days | −0.06 | −4.2 | 18 | +0.06 | 123 | −0.06 | +0.09 | +$374 / 21 | Unproven |  |
| Liquidation flush | 89 on 32 days | −0.06 | −5.0 | 15 | +0.08 | 25 | −0.27 | −0.09 | −$76 / 13 | Unproven |  |
| Level reclaim | 88 on 26 days | −0.11 | −9.6 | 24 | +0.11 | 169 | +0.01 | +0.23 | −$321 / 34 | Unproven |  |
| Relative reversal | 88 on 28 days | −0.14 | −12.0 | 21 | −0.09 | 4 | +0.19 | −0.02 | −$154 / 4 | Drag |  |
| OI coil break OKX | 58 on 32 days | −0.21 | −12.1 | 17 | −0.20 | 0 | — | — | +$157 / 1 | Drag |  |
| OI divergence 4h long | 63 on 15 days | −0.22 | −13.8 | 24 | +0.12 | 54 | −0.07 | +0.26 | +$180 / 20 | Clone of OI divergence 4h |  |
| Spot absorb | 110 on 36 days | −0.15 | −16.3 | 24 | −0.02 | 98 | −0.14 | −0.03 | −$488 / 29 | Unproven |  |
| RSI reset | 55 on 20 days | −0.30 | −16.6 | 26 | −0.01 | 81 | −0.37 | −0.03 | −$193 / 15 | Drag |  |
| Opening range break | 73 on 19 days | −0.25 | −18.3 | 25 | −0.20 | 51 | −0.25 | −0.16 | +$60 / 11 | Unproven |  |
| Confluence follow | 106 on 33 days | −0.22 | −23.1 | 28 | −0.09 | 172 | −0.19 | −0.04 | +$377 / 39 | Drag |  |
| OI divergence 4h | 112 on 25 days | −0.24 | −26.8 | 33 | −0.15 | 183 | +0.00 | +0.08 | −$530 / 37 | Unproven |  |
| Relative basis fade | 143 on 35 days | −0.24 | −34.2 | 38 | −0.17 | 6 | −0.19 | −0.28 | −$8 / 5 | Drag |  |

### Clones

561 pairs. The middle pair doesn't move together at all (correlation 0.01), so most of the list is not bloat. Three pairs are clones by the rule fixed above:

| Strategy | Moves with | Correlation | Shared trades |  |
|---|---|---|---|---|
| OI coil break | OI coil break v2 | 0.99 | 99% (3% by chance) | **Clone** |
| BTC lead-lag short | BTC lead-lag | 0.72 | 90% (9% by chance) | **Clone** |
| OI divergence 4h long | OI divergence 4h | 0.71 | 98% (6% by chance) | **Clone** |

Five more fall short on correlation but take 78% to 100% of their trades from a parent, because they were built as "the parent, only when…": Level reclaim tight and Quiet reclaim (Level reclaim), NY open fade, BTC up and NY open fade short (NY open
fade), and NY open drive, BTC down (NY open drive). OI trend confirm and BB + RSI momentum move together (0.83) on different trades: they're the same bet on trend.

**All 34 together are worth about 10 separate strategies.** Taking the look-alikes out leaves 25 strategies worth 11: nothing is lost by it, and nothing is earned by it either.

**The one plain duplicate is OI coil break.** v2 is v1 with a fix, and they share 99% of their trades. Yet v1 is our best record on /proof (+$1,149 over 23 trades) and v2 is slightly down (−$80 over 11). Since v2 started on
December 13 the two have done the same: 11 trades each, about −0.5R before fees. All of v1's lead comes from the 12 trades it had made by then. That is how much of a paper record can be the start date.

### Drags

Six meet the rule: NY open drive, Relative reversal, OI coil break OKX, RSI reset, Confluence follow and Relative basis fade.

**Don't stop them for it.** When we shift every strategy to exactly break even and redraw the days, the same rule still names 7 of 34 in the middle try (between 3 and 12 in most). Six is what luck gives. One of the six, Confluence follow, is +$377 on /proof. The weakest case is Relative
basis fade: worse in each window than the one before, and the lowest total.

### Shorter lists

Each list was chosen at the start of a window and scored on that window.

| List | Strategies kept, per window | Trades | R per trade, all → list | Difference | 99.5% range | The 3 windows | Deepest drawdown, same money | 8 other coins, R | The bar | Verdict |
|---|---|---|---|---|---|---|---|---|---|---|
| Drop look-alikes | 26 · 23 · 25 | 2,523 | +0.063 → +0.044 | −0.019 | −0.057 to +0.015 | +0.01 · −0.03 · −0.02 | 133R (by lot 115R) | −0.034 | 8 of 9 failed | **Cut** |
| Drop losers | 21 · 22 · 20 | 2,141 | +0.063 → +0.091 | +0.028 | −0.058 to +0.117 | −0.04 · +0.07 · +0.06 | 132R (by lot 120R) | −0.007 | 3 of 9 failed | **Cut** |
| Lean core | 17 · 15 · 16 | 1,426 | +0.063 → +0.123 | +0.060 | −0.075 to +0.242 | −0.06 · +0.11 · +0.15 | 92R (by lot 143R) | +0.031 | 1 of 9 failed | **Cut** |

Lines failed: Drop look-alikes 1, 2, 3, 4, 5, 6, 8, 9. Drop losers 2, 8, 9. Lean core 2.

**The lean core missed by one line, its range, and then it fell apart.** After the answer was in, we tried to break it:

- **Only strategies that already existed when each window opened** (11, 17, then 22 of them): the lean core did *worse* than all of them, −0.025R a trade, −0.23R in the first window, and failed all nine lines. So the gain above came from strategies
  written later. Choosing by past results picked last month's winners, and they gave it back.
- **Without its single best strategy** (NY open drive, BTC down): the gain drops from +0.060R to +0.037R and 4 lines fail.
- **By lot:** 8 of 100 random lists of the same size did as well.

### The lean core as of today, to be checked later

The same rule on everything we have keeps 16, worth about 7 separate strategies:

NY open drive, BTC down · NY open fade, BTC up · Quiet reclaim · NY open fade short · Level reclaim tight · Range fade · Smart money 2x · BTC lead-lag short · NY open fade · Spot leads perp · OI coil break v2 · OI trend confirm · Failed sweep trap ·
Funding vs basis · Spot vs crowded perp · Shelf breakdown

**This is a list to test, not one to trust.** The rule behind it just failed. It costs nothing to check: all 34 already run on paper. From trades opened after 2026-12-27, does this list do better than the other 18, by the same nine lines?

### The luck check on /proof

**Clones barely move it, and what they do counts against us, not for us.** On the 536 real paper trades (43 days, after fees):

| How the best-by-luck is worked out | Typical best by luck |
|---|---|
| /proof's own line | $1,150 |
| Every strategy on its own days | $1,090 |
| All strategies on the same days, so clones win and lose together | $930 to $1,140, depending on how many days are kept together |

Our best shows about $1,150. By any of these, luck does that well 29% to 51% of the time. Stopping clones or drags wouldn't change the line, and shouldn't: a strategy we stopped is still one we tried.

One thing to know if paper runs ever hold several coins at once: on this page's trades, where one signal can open 11 coins, /proof's formula would say $2,650 where redrawing whole days says $4,200. Trades of one day win and lose together. With one trade at a
time it's fine.

### Every setting

"Before" = the first four weeks, "Unseen" = the three test windows. R per trade against today.

| Setting | Before | Unseen | Unseen, 95% range | Unseen, bps | Wins | Total R | Drawdown | Agents, in total |
|---|---|---|---|---|---|---|---|---|
| Vol-target size: target 0.25% | −0.022 | −0.019 | −0.037 to −0.003 | −6.6 | 45% | +191R | 82R | −25.1R |
| Vol-target size: target 0.35% | −0.018 | −0.020 | −0.039 to −0.003 | −6.9 | 45% | +188R | 75R | −26.1R |
| Vol-target size: target 0.5% | −0.012 | −0.021 | −0.039 to −0.004 | −7.0 | 45% | +187R | 77R | −27.2R |
| Hold for hours (4 to 12h): 4h, the app’s default | −0.088 | −0.070 | −0.143 to +0.012 | −26.6 | 48% | −24R | 83R | −72.4R |
| Hold for hours (4 to 12h): 8h | −0.102 | −0.027 | −0.094 to +0.049 | −14.0 | 50% | +119R | 67R | −17.7R |
| Hold for hours (4 to 12h): 12h, the app’s presets | −0.086 | −0.010 | −0.076 to +0.067 | −7.9 | 50% | +176R | 78R | −40.2R |
| Hold for days (1 to 4 days): 24h | −0.040 | +0.004 | −0.049 to +0.061 | −2.8 | 48% | +223R | 76R | −4.0R |
| Hold for days (1 to 4 days): 48h | −0.021 | −0.004 | −0.032 to +0.021 | −2.5 | 46% | +198R | 93R | −15.6R |
| Hold for days (1 to 4 days): 96h | −0.010 | −0.011 | −0.028 to +0.001 | −3.5 | 45% | +175R | 100R | +6.8R |
| Hold for longer (10 or 14 days): 240h | −0.000 | −0.010 | −0.029 to +0.000 | −6.1 | 45% | +247R | 96R | −2.8R |
| Hold for longer (10 or 14 days): 336h, the app’s maximum | −0.000 | −0.002 | −0.011 to +0.003 | −0.9 | 46% | +268R | 96R | −8.2R |
| DCA / safety orders: 3 orders, first at 1.5%, as the app switches it on | −0.080 | −0.066 | −0.202 to +0.093 | −27.6 | 68% | −11R | 142R | −16.7R |
| DCA / safety orders: 1 order at 1.5% | −0.044 | −0.039 | −0.119 to +0.050 | −8.2 | 54% | +80R | 63R | −76.2R |
| DCA / safety orders: 3 orders, first at 2.5% | −0.105 | −0.071 | −0.184 to +0.058 | −28.3 | 75% | −27R | 143R | −28.0R |

### Is the replay the real thing?

- **The trades** are the other two studies' own: 3,345 of them, +0.063R, to the last digit. That replay closed 426 of 431 real paper trades for the same reason as they really closed.
- **The ladder** gives the same orders, prices and exits as the engine's own functions on 1,500 made-up trades (tested).
- **The size** comes from the engine's own function. The agent reads Orderly's 15-minute closes; we used OKX's.
- Two slips were fixed after the rules were committed: a check of the counts in a test, and a field name that only fills the /proof column. The extra checks (under "after" in the numbers file) were written once the answer was in. No rule, setting or line of the bar changed.

### What this can't say

- **One falling market.** BTC fell 31% over the unseen weeks. Shorts made +0.29R each, longs lost 0.20R.
- **It's the third look at the same trades.** A pass would have needed fresh ones to count. A cut doesn't.
- **The knobs were tested on our strategies' exit** (stop 1.2× ATR, target 1.5R). An agent with its own small targets might live better with a short hold.
- **"No edge" here means "not shown".** With about 10 separate bets and 36 days, only a large edge could have cleared a 99.85% range.

### When to look again

After about nine more weeks, with the same files, settings and bar. First two questions: does the lean list beat the other 18 on trades it has never seen, and do trades after the rules were fixed still make about zero?

### Run it again

```
node tools/backtest/exitStudyFetch.mjs <dir> series
node tools/backtest/exitStudyFetch.mjs <dir> minutes 2026-10-17 2026-12-27T02:00:00Z   # about 11 minutes, OKX's rate limit
node tools/backtest/exitStudyFetch.mjs <dir> books 6 200
node tools/backtest/exitStudyFetch.mjs <dir> papers
node tools/backtest/knobStudy.mjs <dir> --json out.json --checks
```

The /proof column needs `https://og.nexustradinglabs.com/signals/story` saved as `story.json` in the same folder. Every number: `knobs-and-strategy-audit-2026-12-27.json`.
