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

Worked out on 2027-01-02. **Nothing passed. Nothing here is worth a pre-registered test.** The scripts aren't in the repo's tree; they are kept in its history
([`tools/research/third-pillar/`](https://github.com/StephenBorst/nexus/tree/7bd296845c0ada7b3528a3519f449fb6dfe0c846/tools/research/third-pillar)). "A year" is on the book's own size (half long, half short, no leverage), no compounding. SR = return ÷ its own swings, a year.

### Part 1: top 3 against bottom 3

71 of Orderly's coins are in the archive. The three picked on the seen years, then run once on 2025-01-01 to 2026-11-30:

| | A, plain | B, per unit of risk | C, funding gate |
|---|---|---|---|
| Picked | 30 days, held 3 | 14 days, held 7 | 14 days, held 7 |
| Seen years, net | +43%, SR 1.03 | +40%, SR 1.22 | +34%, SR 1.00 |
| **Unseen, before costs** (price · funding) | −7.0% · +2.5% | +38.9% · −0.5% | +31.7% · +0.8% |
| Fees and slippage | −7.5% | −6.5% | −6.3% |
| **Unseen, net a year** | **−12.0%** | **+32.0%** | **+26.3%** |
| SR · deepest fall | −0.33 · 66% | 1.18 · 32% | 0.89 · 25% |
| 95% range | −59 to +35 | −10 to +74 | −10 to +62 |
| Closed trades, one book | 437 to 454 | 376 to 403 | 367 to 382 |
| Average trade · wins | −57 bps · 46% | +95 bps · 48% | +59 bps · 49% |
| 1. Chance of luck (needs 1.7%; lead 5%) | 70%, **fail** | 7.1%, **fail** | 7.6%, **fail** |
| 2. 2025 · 2026 | −7 · −17, **fail** | +27 · +38, pass | +40 · +11, pass |
| 3. Double costs | −20%, **fail** | +26%, pass | +20%, pass |
| 4. Other two lookbacks | +3 · +28, pass | 7 days +23 · 30 days −12, **fail** | 7 days +5 · 30 days −9, **fail** |
| 5. A day late | −8%, **fail** | +31%, pass | +23%, pass |
| 6. Biggest coin's share | it lost money, **fail** | ZEC 31%, **fail** | ZEC 42%, **fail** |
| 7. All Binance perps | +86%, pass | +152%, pass (see below) | +97%, pass |
| 8. Moves with Slow Trend | 0.23, pass | 0.13, pass | 0.21, pass |
| **Verdict** | **Dropped** | **Dropped** | **Dropped** |

All 18 on the unseen months, net a year and SR:

| Lookback, held | A | B | C |
|---|---|---|---|
| 7 days, 7 | +16%, 0.59 | +23%, 0.93 | +5%, 0.19 |
| 14 days, 7 | +31%, 1.03 | +32%, 1.18 | +26%, 0.89 |
| 30 days, 7 | −11%, −0.31 | −12%, −0.39 | −9%, −0.26 |
| 7 days, 3 | +3%, 0.09 | +5%, 0.17 | −10%, −0.32 |
| 14 days, 3 | +28%, 0.84 | +31%, 1.06 | +21%, 0.65 |
| 30 days, 3 | −12%, −0.33 | −12%, −0.35 | −13%, −0.37 |

Walk-forward: +19% a year since 2022 (SR 0.65). It had settled on B 14 / 7 by 2025, so its unseen stretch is B's.

**December 2026**, looked at once, at the end, with its real funding: B **−14.2%** of the book in one month, 13 of 31 days up. C −9.5%. With December in, B reads +23.5% a year, SR 0.86,
15% chance of luck.

Looked at afterwards, trying to break B:

| | Net a year | SR |
|---|---|---|
| Each coin's own Orderly book at $5,000, read today (12.5 bps a side with the fee, in the middle) | +30% | 1.12 |
| Without ZEC | +23% | 0.90 |
| Without its three best coins | +18% | 0.69 |
| Top 20 coins · top 30 | +41% · +24% | 1.50 · 0.85 |
| 10 · 12 · 16 · 18 · 21 · 25-day lookback | +33 · +37 · +27 · +23 · +7 · −4% | 1.22 · 1.38 · 0.97 · 0.81 · 0.23 · −0.12 |
| BTC hedge · "dual" rule | +29% · +35% | 1.07 · 1.18 |
| Five a side, not three | +27% | 1.24 |
| The same signal with the coins' names shuffled, 60 times | | −0.17 on average, none reached 1.18 |

- **Costs don't kill it, and the signal isn't pure noise:** no shuffled version came close. What is missing is proof, and a lookback that doesn't matter. The return fades steadily from 12 days to 25 and is gone.
- **The +152% on all coins is not support.** EVAA, SIREN, LAB and PIPPIN made two thirds of it, in days of +100 to +270%. Orderly lists none of them.
- **The median trade loses** about half a percent. A few big ones pay for the rest, and the short side made most of it (+153 bps a trade against +30).
- **The coin list is today's.** Coins that ran (ZEC) are on it because they ran.
- **It is partly X6.** They move together at 0.32 (0.36 since 2022). X6 doesn't move with Slow Trend at all (−0.07).
- **A forward test couldn't settle it.** At SR 0.9 it takes more than three years of paper to tell it from luck.

### Part 2: stocks, indexes, gold

**Books.** The logger's own sums, in and out, before the 5 bps of fees. Weekend = today, Saturday, 04:58 to 05:07 UTC, 10 rounds: ten minutes, not a study.

| | Limit | Weekend $1,000 | **Weekend $5,000** | Weekend $10,000 | Weekday, small trades (estimate) |
|---|---|---|---|---|---|
| NAS100 | 7.6 | 12.8 | **12.8, over** | 12.8 | 0 to 1 |
| SPX500 | 4.3 | 18.5 | **18.5, over** | 18.5 | 0 to 1 |
| NVDA | 24.4 | 4.1 | **5.7, ok** | 7.3 | 0 to 1 |
| TSLA | 12.5 | 3.9 | **5.9, ok** | 6.2 | 0 to 1, rough |
| GOOGL | 9.9 | 0.4 | **4.4, ok** | 7.4 | can't be read |
| Gold | 4.9 | 1.7 | **5.1, on the line** | 6.9 | 1 to 2 |

No book ran out at $10,000. The weekday column comes from trades of about $60 to $530, so **it does not say what $5,000 costs on a weekday**. Only the real `book-logs/` can.

**Who is there.** Orderly's hourly candles, 2026-07-19 to 2027-01-02:

| | Dollars a day, weekday · weekend | US hours with a trade · weekend hours | 5% of a day, weekday · weekend |
|---|---|---|---|
| Gold | $142,638 · $13,598 | 87% · 44% | $7,100 · $680 |
| NAS100 | $66,358 · $5,271 | 60% · 18% | $3,300 · $260 |
| SPX500 | $49,118 · $5,839 | 58% · 21% | $2,500 · $290 |
| TSLA | $29,832 · $10,611 | 55% · 26% | $1,500 · $530 |
| NVDA | $27,212 · $25,306 | 61% · 39% | $1,400 · $1,300 |
| GOOGL | $15,103 · $4,937 | 43% · 26% | $760 · $250 |

The last column is the most the live agent's own entry check lets one position be (`DAY_SHARE`). **$5,000 passes only in gold, on weekdays.**

**Slow Trend: not viable on gold, no answer on the rest.**

| | Trades | Net average | 95% range |
|---|---|---|---|
| Gold, PAXG spot, Dec 2020 to Nov 2026 | 279 | +0.03R | −0.05 to +0.12 |
| Gold perp | 28 | +0.06R | −0.29 to +0.37 |
| Nasdaq (QQQ perp) | 17 | −0.13R | −0.40 to +0.15 |
| S&P 500 (SPY perp) | 16 | −0.18R | −0.46 to 0.00 |
| NVDA | 20 | +0.08R | −0.17 to +0.56 |
| TSLA | 27 | −0.01R | −0.71 to +0.73 |
| GOOGL | 25 | −0.05R | −0.32 to +0.44 |

- Gold at double costs is −0.01R. The PAXG row is spot, so it pays no funding. Gold longs on Orderly paid about 14% a year (`spot-perp-carry-2026-12-25.md`), up to 0.09R on a full week. That takes
  most of what its longs made (+0.12R; its shorts lost 0.09R).
- The other perps are months old and the votes need 120 days first. Under 100 trades = no answer. That needs the long daily price files.

**The weekend gap: dropped.** Binance's perps, 55 weekends since 2025-12-12 (38 to 55 a market), 259 in all. In the middle a market moved 21 to 67 bps over the weekend.

| | 25 bps | **50 bps, judged** | 100 bps |
|---|---|---|---|
| W1, Sunday 17:00 to Monday 10:00 | −15 bps, 154 trades | **−16 bps, 91 trades on 42 weekends** (−131 to +85) | −98 bps, 31 trades |
| W2, Monday 09:00 to 10:00 | −29 bps, 209 trades | **−28 bps, 166 trades on 55 weekends** (−51 to −6) | −36 bps, 93 trades |

Both lose **before** costs (−11 and −16 bps), so cheaper books wouldn't save them. Weekend moves leaned towards carrying on, not coming back (+0.3). That is a new idea, not a result.

**Orderly against Hyperliquid on weekends.** The usual stray is 3 to 6 bps, less than the cost. NAS100 and SPX500 do jump further: 25+ bps on 11 of 22 and 11 of 23 weekends. By the next trade most
of it was gone, and half of those hours traded under about $850 on NAS100. Taking Orderly's side with Hyperliquid as the hedge came to −22 and −1 bps after costs; the other four, +3 to +16 bps on 1 to 7 weekends each.

Where the plan and the data didn't meet: Binance has no perp on the two indexes themselves, so QQQ and SPY stand in. The weekday tape check leans on a one-minute reference price, which is too rough for GOOGL.
W2 was charged Orderly's weekend book cost, which is too much for a Monday; it loses without any. December was added to the weekend test.
