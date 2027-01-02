# Third pillar: top 3 against bottom 3, and stocks, indexes and gold

Offline study, 2027-01-02. Asked for by borst. No order was sent, and no agent, paper record, screen or strategy changes because of this page.

Everything above Results was committed before a single result was computed. Results are added under it, never the other way round.

## Part 1: strong coins against weak coins

Long the 3 strongest coins, short the 3 weakest, same dollars each side.

**The data.** Binance's public archive, daily bars and settled funding, dead coins included, to 2026-11-30 (the set of `edge-hunt-2027-01-01.md`).

**The coins on any day:** of the coins Orderly lists today, the 25 with the highest median dollar volume over the 30 days before, each with 60+ daily bars.
At least 12 coins or no trade. Today's list leans kind (it only holds survivors), so everything is run again on the 25 biggest of *all* Binance perps of
each day, the dead ones included.

**Three ways to rank**

| | Ranked by |
|---|---|
| A, plain | the coin's return over the lookback |
| B, per unit of risk | that return ÷ the coin's own daily swings over the same lookback |
| C, funding gate | as A, but a coin whose last 7 days of funding would cost that leg more than 30% a year is skipped and the next in line takes its place |

Lookbacks 7, 14, 30 days. Held 7 days ("weekly") or 3 days ("multi-day"). That is 18 settings. Every starting day runs its own share of the book,
so no number rests on a lucky rebalance day. Positions are set at the 00:00 UTC close they are computed on; the late test moves them a day.

**Costs per side:** 10 bps on alts (2.5 bps taker fee, 7.5 bps slippage), 3.5 bps on BTC, ETH and SOL. Funding as it was really paid. Stress: doubled.
Orderly's own books are read today, to see if 7.5 bps is fair at $5,000 a leg.

**Seen and unseen.** Seen: to the end of 2024. Unseen: 2025-01-01 to 2026-11-30. For each of A, B and C the lookback and hold with the best SR on the seen years is
picked, and only those **three** are judged on the unseen months. All 18 are printed. Beside it, a walk-forward: every quarter from 2022 the best of the 18 on all
days before it trades the next quarter.

**The unseen months are not fully unseen.** X1 of the edge hunt ran the same idea (fifths of 50 coins, 28 days) and made +4% a year there, and X2 showed that funding stopped
paying. We start out expecting a fail. A pass here would be worth less than a first look.

**What 23 months can show:** a true SR under about 1.2 can't be told from luck in them.

**The bar.** Worth a pre-registered paper test only if, on the unseen months:

1. Above zero after costs, chance of luck under **1.7%** (5% shared by three; 30-day blocks redrawn 10,000 times). Under 5% = a **lead**.
2. Above zero in 2025 and in 2026.
3. Above zero at double costs.
4. Above zero at the other two lookbacks.
5. Above zero a day late.
6. No coin made more than a quarter of it.
7. Above zero on all Binance perps, the dead ones included.
8. Moves with Slow Trend's votes on BTC, ETH and SOL at under 0.3 either way. Otherwise it isn't a third pillar.

Printed, not judged: the same with a BTC hedge, and with the "dual" rule (a long must itself be up, a short must itself be down).

## Part 2: NAS100, SPX500, NVDA, TSLA, GOOGL and gold

**The book logger's files aren't here.** `book-logs/` is kept out of git and sits on the computer that ran the logger. What is read in their place:

- **Weekend:** the same logger, run today (a Saturday), plus the saved audit of Sunday 2026-12-27.
- **Weekdays:** nobody else kept the books. Orderly's public tape (last 500 trades a market) is set against Binance's 1-minute price of the same market in the same minute:
  how much more buyers paid than sellers got. It is an estimate for the sizes people really traded, not a reading at $5,000.
- **Orderly's hourly candles** since 2026-07-19: how many hours have a trade in them, and how many dollars, weekdays against weekends.

**Cost limits** are the logger's own (`barBps`, in and out at $5,000 before fees): NAS100 7.6 · SPX500 4.3 · NVDA 24.4 · TSLA 12.5 · GOOGL 9.9 · gold 4.9.

**Slow Trend**, the full rule (28 / 60 / 120-day votes, stop at 5x the 4h ATR, 7 days, no buying back after a stop): gold on PAXG's hourly bars as far back as they go, and the
Binance perps of the five others since they were listed. Costs: 5 bps of fees plus the book cost read above. **Viable** = the average trade is above zero after costs and so is the low end of
its 95% range (trades redrawn by month). Fewer than 100 trades = no answer, whatever it says.

**The weekend gap.** For each weekend and market: how far the perp has moved from its last price at Friday's cash close (16:00 New York; 17:00 for gold and the two indexes) by Sunday 17:00
New York, an hour before futures open.

- **W1, judged:** if it moved 50 bps or more, bet on it coming back: in at Sunday 17:00, out Monday 10:00, half an hour after the cash open. Neighbours: 25 and 100 bps.
- **W2, judged:** the same bet from Monday 09:00 to 10:00, on the move since Friday ("cash-open convergence"). Same settings.
- Prices: Binance's hourly bars of the same markets. Costs: 5 bps of fees plus Orderly's weekend book cost for W1's way in.
- **Viable** = above zero after costs with a chance of luck under 2.5% (whole weekends redrawn, because the markets move together), above zero at both neighbours, and in both halves of the weekends.
  The other direction is a new idea, not a result.
- **Printed:** how far Orderly's own weekend price strays from Binance's and Hyperliquid's. If it doesn't stray by more than the cost, there is nothing of ours to converge.

## Results
