# The luck line on /proof

One sentence above the strategy table (borst, 2026-12-25):

> Luck check: 32 break-even strategies would still have a best one near +$1,100. Ours shows +$1,002. Luck does that well 68% of the time.

Run enough strategies and one of them looks good, even if none is. This says how good, beside our real best one.

## How it is worked out

`app/lib/luckLine.mjs`, inside `GET /signals/story`, from the same priced trades as the table: after fees and funding, $100 risked a trade. No number
is typed in, so it moves as strategies start, trade and stop.

1. **Who counts:** every registered strategy with at least one closed trade, stopped ones included. The two yardstick rows are left out. One that can't be read is left out and said.
2. **Its break-even game:** the strategy's own number of trades, own average win and own average loss, won at exactly the rate that nets to zero. That is the
   "needed" rate its row prints. Under 5 trades, or with no win or no loss yet, it uses its exit's own payoff (1.5R won against 1R lost, or 0.75R on the snap exit).
3. **The best of them:** the best total is at or below x only when every total is. Each total is a count of wins, so its odds are exact (binomial), and the
   odds for the best are the product of them. The printed figure is the middle value: as likely above as below, rounded to $50.
4. **How often:** the odds that luck alone does at least as well as our real best.

Nothing is simulated, so the same trades always give the same sentence.

## Checked on 2026-12-25

On the 32 strategies' public paper trades (after fees; this check left funding out):

| | Typical best | Luck does as well as +$1,002 |
|---|---|---|
| This formula | $1,122 | 68% |
| The same game played out 20,000 times | $1,122 | 68% |
| Resampling each strategy's real trades, shifted to average zero | $1,110 | 70% |

## What it leaves out

- **Some strategies take the same trades.** Treating them as separate gives luck more tries than it really has, so the typical best reads a little high. That is hard on us, not kind.
- **Every win counts as the average win.** Real wins vary. The resampling row above shows how little that moves it.
- **"Broke even" is after costs.** Entries picked at random would lose their fees, so they would do a little worse than this.
- **It is about the best one only.** It says nothing on whether any other strategy works, and it switches nothing on or off.
