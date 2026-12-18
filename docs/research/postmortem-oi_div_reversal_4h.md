# oi_div_reversal_4h · post-mortem of its 30-trade paper FAIL

Written 2026-12-18, two days after the verdict was recorded. **Signed off by borst 2026-12-18** and listed in
`app/lib/postmortems.mjs`, which clears the owner digest's step.

A post-mortem changes no rule and no stage. The read keeps its stage, its record since registration, its promotion
lock and its paper run, which keeps trading as data. Anything below that looks like a fix is a NEW read: its own dated
page, graded from zero, counted forward only.

## The verdict, as recorded

`pjudge:oi_div_reversal_4h`, recorded 2026-12-16T09:47:24Z by the rules on
`docs/research/paper-judgment-oi-div-reversal-4h.md` (signed 2026-11-13):

- 30 closed paper trades, 2026-11-13 23:01 → 2026-12-16 09:18 UTC, the read's own paper wallet `0xd446…e2CD` (the
  hidden link, fresh 2026-11-13).
- **FAIL: −37.2 bps a trade after fees and funding** (move −32.9, fees −5.0, funding +0.7: funding was received).
- 11 target · 19 stop · 0 time stop.
- Fills: 60 checked, 59 on the tape, 1 near, 0 off, 0 repriced. Funding: 0 missing. Parity: CLEAN (30 of 30 entries
  matched; 96 events missed, every one explained).

The mechanics held. The fills were real prices, funding was read for every hour, and the agent took what the grader
graded. The loss is the trades themselves.

## 1 · The gap question first

The method is the level-reclaim exit gap's (`level-reclaim-exit-gap.md`): put the graded record and the paper run side
by side on the same exit, then find where they part.

The served scoreboard on 2026-12-18 (built 02:53 UTC) shows the read's graded-exit line since registration
(2026-10-28, main coins, 3 bps a side):

| | Trades | Hit rate | Average after fees |
|---|---|---|---|
| Graded exit, since registration | 175 | 41% | **−14.7 bps** |
| Paper run, the 30 judged | 30 | 37% | **−37.2 bps** (funding in) |

A 22 bps gap. Split by side:

| Side | Graded exit since Oct 28 | Paper run (the 30) |
|---|---|---|
| LONG | 98 trades · 35% hit · −38.6 bps | 15 trades · 4 targets · −84.3 bps |
| SHORT | 77 trades · 49% hit · +15.7 bps | 15 trades · 7 targets · +10.0 bps |

- **The side mix matched the record.** 50/50 on paper, 56/44 long/short graded.
- **The shorts agree** (+10.0 against +15.7).
- **The longs lost twice the graded longs** (−84.3 on 15 against −38.6 on 98). That is the gap, and 15 trades is a
  small draw.

So the gap is the paper longs, in a falling stretch (BTC's day counts on the served board since Oct 27: 39 DOWN, 13
FLAT, 0 UP). It is not in fills, fees, funding or parity.

What this page can't measure: the graded longs limited to the paper window alone. The scoreboard serves the record
since registration, not per window, and recounting the events is a data change, not a post-mortem.

## 2 · Then why

These are readings of the numbers above, not findings. None of them is graded.

- **Each side beats the wrong benchmark.** Since Oct 28 the read's longs average −0.10R against −0.35R for a random long
  (they beat 99.5% of 300 random runs); the shorts average +0.18R against +0.36R for a random short (they beat 4%,
  BELOW_RANDOM by the ladder). Pooled it beats 71.2%. The longs lose less than a coin flip in a falling market; the
  shorts make money, but half what a random short made. This is the shape the side rule
  (`PIPELINE_RULES.sideMinEvents` / `sidePct`, 2026-11-16) was written for.
- **The record's halves disagree.** That is why the served stage fell PAPER → REGISTERED on 2026-11-15 and the promotion
  lock holds (0 clean passes since). The holdout line is better (113 events, +0.12R, 79.3% of random runs, under its
  80% bar).
- **The run turned halfway.** First 15 paper trades −206.8 bps, last 15 +132.5 bps. The verdict judges all 30; the turn
  is a description, not a reason to re-judge.
- **The losers often ran first.** 10 of 18 stopped trades were up at least +0.5R before the stop, the most of the four
  judged runs; the targets went a median 0.05R against first. Description only: a break-even or trail is another exit
  contract, a new read.
- **The wide stop doesn't rescue it.** Since 2026-12-13 the same events on the 2.0× ATR stop average −341 bps against
  −94 on the house stop (6 events, paired −247). Too few to lean on; it doesn't point toward a wider stop.
- **The autopsy found no split worth carrying forward** (`GET /autopsy/oi_div_reversal_4h`, written 2026-12-16 09:51
  UTC). The widest gap was BTC's 4h trend: with it 12 trades −144 bps, against it 18 trades +34 bps; reshuffles reach
  that gap 33.5% of the time. Funding: 52.2% (2 trades unread). Side: 59.9%. BTC volatility half: 98.3%. US hours:
  97.7%.

## 3 · What this licenses

Nothing goes live. Nothing changes on this read: rule, stage, lock, paper run and record all stay as they are.

- **`oi_div_reversal_4h_long` already exists.** The one-sided long read (registered 2026-11-17, its own page) counts
  forward with its own house run (17 trades on 2026-12-18). It was found by reading outcomes and is judged on its own.
  Nothing here changes it, and its longs face the same tide.
- **A short-only split.** Not recommended. The shorts trail random shorts at 4%.
- **Nothing.**

**Recommendation: nothing.**

**Decision (borst, 2026-12-18): do nothing.** Signed off in session on PR #738. The FAIL stands as it was judged; the
read, its record and its paper run carry on unchanged.

## Sources

- The verdict: `GET https://og.nexustradinglabs.com/signals/paper-judge/oi_div_reversal_4h` (recorded, 30 trades).
- The graded record: `GET https://og.nexustradinglabs.com/intel/axis-backtest`, axis `oi_div_reversal_4h`,
  `oos.exitGraded` + `oos.sides` + `oos.random.bySide`, `pipeline.reads` and `regimeWindow.regime`, built
  2026-12-18T02:53:46Z.
- The lock: `app/lib/promotionLocks.mjs` (demoted 2026-11-15).
- The wide stop: `GET https://og.nexustradinglabs.com/signals/wide-stop/oi_div_reversal_4h`.
- The autopsy: `GET https://og.nexustradinglabs.com/autopsy/oi_div_reversal_4h`.
- The long-only read's house run: `GET https://og.nexustradinglabs.com/signals/paper-counts`.
- Re-derive the verdict: `node paper-run.mjs oi_div_reversal_4h` (`public/verify/paper-run.mjs`).
