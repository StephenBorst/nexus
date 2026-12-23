# bb_rsi_momentum · post-mortem of its 30-trade paper FAIL

Written 2026-12-23, the day after the verdict was recorded. **Decision recorded 2026-12-22 (end of section 3).** Listed in `app/lib/postmortems.mjs`, which clears the owner digest's step once this page is merged.

A post-mortem changes no rule and no stage. The read keeps its stage, its record since registration and its paper
run, which keeps trading as data. Anything below that looks like a fix is a NEW read: its own dated page, graded from
zero, counted forward only.

## The verdict, as recorded

`pjudge:bb_rsi_momentum`, recorded 2026-12-22T21:47:36Z by the rules on
`docs/research/paper-judgment-house-runs.md` (signed 2026-11-20):

- 30 closed paper trades, 2026-11-20 01:21 → 2026-12-22 21:04 UTC, house run `0x9550…9258`.
- **FAIL: −3.8 bps a trade after fees and funding** (move +1.6, fees −5.0, funding −0.5: funding was paid, on average).
- 12 target · 18 stop · 0 time stop.
- Fills: 60 checked, 58 on the tape, 2 near, 0 off, 0 repriced. Funding: 0 missing. Parity: CLEAN (30 of 30 entries
  matched; 206 events missed, every one explained).

The mechanics held. The public verify script re-derives the same verdict from the judged prices.

**In short:** the run broke even before costs and lost by the costs. That sounds like a near miss. The wider record
says it isn't one: the rule does worse than entering at random.

## 1 · The gap question first

The method is the level-reclaim exit gap's (`level-reclaim-exit-gap.md`): put the graded record and the paper run side
by side on the same exit, then find where they part.

The served scoreboard (built 2026-12-23 05:54 UTC) shows the read's graded-exit line since registration (2026-11-17,
main coins, one position a market, 3 bps a side):

| | Trades | Hit rate | Average after fees |
|---|---|---|---|
| Graded exit, since registration | 157 | 40% | **−1.3 bps** |
| Paper run, the 30 judged | 30 | 40% | **−3.8 bps** (funding in) |

**There is no gap to explain.** Same hit rate, 2.5 bps apart. By side:

| Side | Graded exit since Nov 17 | Paper run (the 30) |
|---|---|---|
| LONG | 52 trades · 25% hit · −124.1 bps | 12 trades · 4 targets · −23.9 bps |
| SHORT | 105 trades · 48% hit · +59.6 bps | 18 trades · 8 targets · +9.5 bps |

Both lines agree on the shape: longs lose, shorts make a little. The paper run's sides sit closer together, on 12 and
18 trades.

## 2 · Then why

These are readings of the numbers above, not findings. None of them is graded.

- **It won about as often as a coin flip needs to.** On this exit a win made 487 bps and a loss cost 331, so
  break-even was 40.5% wins. The run won 40.0%.
- **Fees decided the sign, not the size of anything.** 5 bps is small beside a 331 bps stop. Single trades ranged from
  −872 to +948 bps, so the 30-trade average carries a standard error of about ±80 bps. −3.8 can't be told apart from
  zero, and neither could +3.8. One ETH short (+948) holds the average up: without it the other 29 average −36.7.
- **The record since registration is worse than random.** Every event, whether or not a position was already open:

  | Since Nov 17 | Events | The read | Random entry (median) | Random runs beaten |
  |---|---|---|---|---|
  | Main coins, both sides | 270 | −0.12R | +0.03R | **2.7%** |
  | Longs | 98 | −0.34R | −0.14R | 3.3% |
  | Shorts | 172 | 0.00R | +0.11R | 13.5% |
  | Holdout coins, both sides | 209 | −0.04R | +0.07R | **7.7%** |

  On the main coins both sides trail a random entry on the same side. The rule waits for a close outside the band with
  RSI already stretched, so it enters after the move. In this stretch that was a worse moment than a random one.
- **The shorts' small profit is the market's.** The recorded days since 2026-10-27 hold no UP day for BTC (44 DOWN, 13
  FLAT, on its 30-day return). A random short made money over the same window. These shorts made less.
- **The run got worse.** First 15 trades +134.1 bps, last 15 −141.8 bps.
- **The holdout loses more on the graded exit.** 127 trades, 38% hit, −48.4 bps. The read wears the `failing` label on
  both lines as served.
- **The wide stop loses less, and still loses.** Since 2026-12-13 the same 76 events average −52.6 bps on the 2.0× ATR
  stop against −77.6 on the house stop (paired +25 bps); wide beats 35.3% of random runs on its own contract. In the
  four earlier post-mortems the wide stop was the worse one. Part 1 decides nothing and has no bar; the read's own
  wide paper run is at 5 of 30.

**One autopsy check moved to shadow: BTC's volatility.** Trades entered with BTC's volatility in the top half of its own
30 days averaged +85.6 bps (20 trades), the bottom half −182.7 (10 trades). Read it with care:

- Reshuffled labels reach a gap that wide 10% of the time, and five checks were run on the same 30 trades. One gap like
  this can turn up by chance.
- The groups are small: the bottom half had 1 target in 10 trades.
- It overlaps with time. The better first half of the run holds 11 of the 20 high-volatility trades and 4 of the 10
  low ones.

The other four checks found nothing: funding side (reshuffles reach that gap 21.3% of the time, just over the 20% bar),
US hours 57.1%, side 84.1%, BTC's 4h trend 88.4%.

## 3 · What this licenses

Nothing goes live. Nothing changes on this read: rule, stage, paper run and record all stay as they are.

The options, each as its own registration if wanted:

- **Lower costs.** Not a fix. Free trading would have turned −3.8 into about +1 bp a trade, on a rule that trails
  random entries.
- **The inverse (fade the band break).** Not proposed. BELOW_RANDOM is never a licence to invert (CLAUDE.md, backtest
  section). An inverted rule is a new read, graded from zero.
- **A short-only version.** Not recommended. It would be a split fitted to the outcome, and its shorts trail random
  shorts on the main coins (13.5%) and the holdout (0.3%).
- **The high-volatility version.** Already handled: it counts forward in the shadow lane from 2026-12-23, closes at 60
  kept events or 2027-04-22, and freezes once. Nothing to build or decide until then.
- **Nothing.** Let the shadow candidate and the wide run finish.

**Recommendation: nothing.**

**Decision (borst, 2026-12-22): do nothing.** No rule flip, no short-only variant; let the vol-regime (high-volatility) shadow tracking run passively.

## Sources

- The verdict: `GET https://og.nexustradinglabs.com/signals/paper-judge/bb_rsi_momentum` (recorded, 30 trades). The
  half, side, win / loss and standard-error figures are computed from its 30 rows.
- The graded record: `GET https://og.nexustradinglabs.com/intel/axis-backtest`, axis `bb_rsi_momentum`,
  `oos.exitGraded` + `oos.sides` + `oos.random`, the same under `holdout`, `pipeline.reads` for the `failing` label and
  `regimeWindow.regime` for BTC's days, built 2026-12-23T05:54:02Z.
- The wide stop: `GET https://og.nexustradinglabs.com/signals/wide-stop/bb_rsi_momentum`.
- The autopsy: `GET https://og.nexustradinglabs.com/autopsy/bb_rsi_momentum`.
- Re-derive the verdict: `node paper-run.mjs bb_rsi_momentum` (`public/verify/paper-run.mjs`).
