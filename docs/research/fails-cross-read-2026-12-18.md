# The four paper FAILs, read together

Written 2026-12-18. **Signed off by borst 2026-12-18.** A synthesis of four post-mortems, not a study: nothing here was
pre-registered, nothing is graded, and nothing changes a rule, a stage, a bar or a paper run. A pattern found here is
an idea for a NEW read, registered on its own dated page and counted forward from zero.

The four:

| Read | Judged | Wallet | Average after fees + funding | Target · stop · time | Post-mortem |
|---|---|---|---|---|---|
| funding_basis_split | 2026-12-11 | house `0xbe07…e0c0` | −62.6 bps | 9 · 21 · 0 | `postmortem-funding_basis_split.md` |
| level_reclaim | 2026-12-14 | own `0x95e2…7622` | −68.3 bps | 10 · 20 · 0 | `postmortem-level_reclaim.md` |
| oi_div_reversal_4h | 2026-12-16 | own `0xd446…e2CD` | −37.2 bps | 11 · 19 · 0 | `postmortem-oi_div_reversal_4h.md` |
| confluence_follow | 2026-12-17 | house `0x3f32…7479` | −31.3 bps | 12 · 17 · 1 | `postmortem-confluence_follow.md` |

Together: 120 closed trades, −49.8 bps on average, 42 targets, 77 stops, 1 time stop. Every number below comes from
the four recorded verdicts (`/signals/paper-judge/:read`), their autopsies (`/autopsy/:read`) and the scoreboard built
2026-12-18T02:53:46Z (`/intel/axis-backtest`).

**Read this before the tables.** The four runs overlap in time (Nov 5 → Dec 17) and trade the same 11 main coins, so
the 120 trades are not 120 independent draws. Only 5 pairs of trades (10 trades) were the same coin, same side, opened
within 6 hours of each other, so they aren't mostly the same trades either. But they share one market, and that market
is the first finding.

## 1 · The one thing all four share: the market

- BTC's day counts on the served board since 2026-10-27: **39 DOWN, 13 FLAT, 0 UP.**
- The tide (a random entry on the main coins since 2026-09-09, frozen contract): **random long −0.26R, random short
  +0.28R.**
- 96 of the 120 trades (80%) were entered with BTC's volatility in the top half of its own 30 days.

All four runs were judged inside one falling, volatile stretch. None was judged in a rising market, because there
wasn't one.

## 2 · The common denominators

### Side: the longs lost in all four

| Read | Paper longs | Paper shorts | Graded longs vs random longs | Graded shorts vs random shorts |
|---|---|---|---|---|
| funding_basis_split | 23 · −72.8 bps | 7 · −29.1 bps | −0.18R vs −0.34R (96.8%) | +0.60R vs +0.37R (95.2%) |
| level_reclaim | 24 · −87.2 bps | 6 · +7.2 bps | −0.05R vs −0.31R (99.7%) | +0.27R vs +0.31R (41.5%) |
| oi_div_reversal_4h | 15 · −84.3 bps | 15 · +10.0 bps | −0.10R vs −0.35R (99.5%) | +0.18R vs +0.36R (4%) |
| confluence_follow | 13 · −104.6 bps | 17 · +24.8 bps | −0.44R vs −0.35R (15.3%) | +0.40R vs +0.35R (65.5%) |
| **Pooled** | **75 · −85.2 bps** | **45 · +9.1 bps** | | |

(Graded = each read's record since registration; % = share of 300 random runs on the same side beaten.)

- Paper longs lost in all four runs. Paper shorts made money in three and lost less in the fourth.
- Three of the four reads' longs beat ≥ 96% of random longs and still lost money. In this market, beating a random
  long means losing less than a coin flip.
- Only funding_basis_split's shorts beat 90%+ of random shorts (95.2%); level_reclaim's (41.5%) and
  oi_div_reversal_4h's (4%) trail them, confluence_follow's sit in between (65.5%). Where the shorts made money, most of it was the tide.
- On its own the pooled side gap is weak evidence: reshuffling the 120 results across sides reaches a gap as wide
  (94 bps) 25.8% of the time. The consistency (4 of 4 the same way) is the stronger part, and it is the tide's shape.

### Funding: paying it lost, but it is mostly the side again

- Pooled from the autopsies: entered paying funding 73 trades −109 bps, collecting 45 trades +45 bps.
- In this stretch longs mostly paid: level_reclaim 20 of 24 longs, confluence_follow 13 of 13. confluence_follow pays
  funding by construction (it trades with the crowded side): 29 of its 30 trades paid.
- Of the 20 autopsy checks (4 reads × 5), two cleared the autopsy's bar, both level_reclaim's: funding (reshuffles
  reach that gap 1.4% of the time) and US hours (18.1%). Both are in the shadow lane from 2026-12-15. The funding checks of the other three reach their gaps 42–52% of the
  time, or can't be tested (confluence_follow).

### BTC's 4h trend: trades WITH it did worse

- Pooled from the autopsies: with BTC's 4h trend 41 trades −144 bps, against it 79 trades −1 bps.
- Per read: funding_basis_split −140 vs −4, oi_div_reversal_4h −144 vs +34, confluence_follow −127 vs +64,
  level_reclaim 1 trade vs 29 (not readable). Reshuffles reach each read's gap 27–41% of the time.
- The autopsy groups don't say which side each "with" trade was on, so this can't be separated from the side split
  here. It runs opposite to a "trade with BTC's trend" filter; the signed trend-gate study (`trend-gate-prereg.md`)
  is where that question is judged, not here.

### Hours: Asia hours and the late-US hours were worst

| Entered (UTC) | 00–07 | 08–12 | 13–20 (US) | 21–23 |
|---|---|---|---|---|
| Pooled trades · average | 31 · −114 bps | 18 · +40 bps | 57 · −14 bps | 14 · −168 bps |

- 00–07 UTC lost in three of four (oi_div_reversal_4h +90 bps on 9 is the exception). 21–23 UTC lost in three of four
  (confluence_follow +19 bps on 2 is the exception; 2–5 trades each).
- Only level_reclaim's US-hours split cleared the autopsy's bar (18.1%), and it is in the shadow lane. The other three
  reads' session checks reach their gaps 65–98% of the time.

### Coins: BTC lost in all four

- BTC: 19 trades, −181 bps, a loss in every run (−67 to −425 bps). XRP 6 trades −185. The best were DOGE (5, +265) and
  BNB (8, +92).
- 11 coins across 120 trades is 5–19 trades a coin. Nothing here is a coin finding.

### Path and costs

- 26 of 75 stopped trades (35%) were up at least +0.5R before the stop (3 of 21 to 10 of 18 by read).
- Fees were about 5 bps a trade in every run; funding −2.9 to +0.7. The price move alone was negative in all four
  (−23 to −63 bps). Costs didn't turn winners into losers.
- Fills, funding reads and parity were clean in all four: 231 of 240 fills on the tape or near it, 2 off (judged at the
  worse price), 7 before the tape check existed; 0 funding missing; 120 of 120 entries matched to graded events.

## 3 · What this rules out

Each line is a thing NOT to do next, with the numbers that say why.

1. **Blaming the plumbing.** Parity, fills and funding were clean in all four. The agent took what the grader graded.
2. **Blaming costs.** The move alone lost in all four runs; fees and funding together were 4–8 bps of a 31–68 bps loss.
3. **A wider stop as the fix.** The wide-stop study since 2026-12-13 grades the same events on a 2.0× ATR stop: worse
   in bps on all four (paired: level_reclaim −96.5, confluence_follow −188, oi_div_reversal_4h −247,
   funding_basis_split −12.5). Part 1 decides nothing, but it does not point toward wider stops.
4. **Reading "beats random longs" as support in a falling market.** Three reads beat ≥ 96% of random longs and lost
   72–87 bps a long on paper. The side rule (each side ≥ 50% of its own random runs) is a floor, not a promise of
   money; a future pre-registration should say what the side is expected to EARN after fees, not only what it beats.
5. **Short-only splits of these parents.** Fitted to the outcome, and the shorts mostly trail random shorts
   (41.5%, 4%, 65.5%). borst declined funding_basis_split's short-only split on 2026-12-11 for this reason; the same
   holds for the other three.
6. **Inverting any of them.** BELOW_RANDOM is never a licence to invert, and only one side of one read
   (oi_div_reversal_4h's shorts) is below random at all.
7. **Treating four FAILs as four independent verdicts on the method.** They are four reads judged in ONE market with
   0 UP days. They say these reads didn't make money in a falling, volatile stretch. They say nothing yet about a
   rising or a flat one.

## 4 · What it suggests (each a new read, if anyone wants one; none is proposed here)

- **Long-side reads face the tide until the market turns.** Of the runs still counting, bb_rsi_momentum's paper run
  is 9 longs and 17 shorts (graded longs beat 1.7% of random longs), and smart_consensus_2x's is 24 shorts of 25.
  smart_consensus_2x's graded shorts beat 32.2% of random shorts. A PASS on a short-heavy run in this market could be
  the tide, and badge bar v2 (≥ 90% of 300 matched random entries, same coin and side) is the check that says so
  before CLEARED. Nothing needs to change for that: the bar already does it.
- **The shadow lane already holds the only two splits that cleared the autopsy's bar** (level_reclaim: funding
  collecting, US hours). They count forward, close themselves, and freeze once.
- **Hours and BTC's trend** showed wide gaps that reshuffles reach often. A read built on them would be a new
  registration, counted forward, and the trend question already has its own signed study.

## 5 · Sign-off

Nothing above changes the pipeline. The four reads, their records, their paper runs and their locks carry on.

**Signed off by borst 2026-12-18** (in session, on PR #738), together with the three new post-mortems: nothing
changes.
