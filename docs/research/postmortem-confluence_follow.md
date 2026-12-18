# confluence_follow · post-mortem of its 30-trade paper FAIL

Written 2026-12-18, the day after the verdict was recorded. **Signed off by borst 2026-12-18** and listed in
`app/lib/postmortems.mjs`, which clears the owner digest's step.

A post-mortem changes no rule and no stage. The read keeps its stage, its record since registration and its paper
run, which keeps trading as data. Anything below that looks like a fix is a NEW read: its own dated page, graded from
zero, counted forward only.

## The verdict, as recorded

`pjudge:confluence_follow`, recorded 2026-12-17T23:47:29Z by the rules on
`docs/research/paper-judgment-house-runs.md` (signed 2026-11-20):

- 30 closed paper trades, 2026-11-20 02:02 → 2026-12-17 23:34 UTC, house run `0x3f32…7479`.
- **FAIL: −31.3 bps a trade after fees and funding** (move −23.4, fees −5.0, funding −2.9: funding was paid).
- 12 target · 17 stop · 1 time stop.
- Fills: 60 checked, 56 on the tape, 4 near, 0 off, 0 repriced. Funding: 0 missing. Parity: CLEAN (30 of 30 entries
  matched; 69 events missed, every one explained).

The mechanics held. The fills were real prices, funding was read for every hour, and the agent took what the grader
graded. The loss is the trades themselves.

## 1 · The gap question first

The method is the level-reclaim exit gap's (`level-reclaim-exit-gap.md`): put the graded record and the paper run side
by side on the same exit, then find where they part.

The served scoreboard on 2026-12-18 (built 02:53 UTC) shows the read's graded-exit line since registration
(2026-10-17, main coins, 3 bps a side):

| | Trades | Hit rate | Average after fees |
|---|---|---|---|
| Graded exit, since registration | 152 | 36% | **−12.5 bps** |
| Paper run, the 30 judged | 30 | 40% | **−31.3 bps** (funding in) |

The graded record already loses money. Paper lost 19 bps more. Split by side:

| Side | Graded exit since Oct 17 | Paper run (the 30) |
|---|---|---|
| LONG | 94 trades · 22% hit · −103.6 bps | 13 trades · 4 targets · −104.6 bps |
| SHORT | 58 trades · 57% hit · +135.2 bps | 17 trades · 8 targets · +24.8 bps |

- **The longs agree to the basis point.** Paper longs (−104.6, n 13) against graded longs (−103.6, n 94).
- **The paper run took more shorts than the record has.** 57% of the paper trades were short; the graded line is 38%
  short. On a read whose shorts carry the record, that mix should have helped.
- **The shorts came in far below their graded average.** +24.8 bps on 17 trades against +135.2 on 58. That is the
  whole gap: the side mix worked for paper, the shorts it took didn't pay like the record's.

So the gap is not in fills, fees, funding or parity. Paper's shorts were a weaker draw than the record's shorts, and
17 trades is a small draw.

What this page can't measure: the graded shorts limited to the paper window alone. The scoreboard serves the record
since registration, not per window, and recounting the events is a data change, not a post-mortem.

## 2 · Then why

These are readings of the numbers above, not findings. None of them is graded.

- **The read pays funding by construction.** It trades WITH the crowd that funding says is crowded, so it pays to hold.
  29 of the 30 paper trades paid funding (−2.9 bps a trade on average), and the autopsy's funding check has no
  "collecting" group at all (0 trades). The cost is small next to the move, but it never runs the other way.
- **Its longs lose more than random longs.** Since Oct 17 the read's longs average −0.44R; a random long on the same
  coins and window averaged −0.35R. They beat only 15.3% of 300 random runs. The shorts average +0.40R against +0.35R
  for a random short (65.5%). Pooled, the read beats 33% of random runs. This is the one read of the four whose longs
  didn't even beat a random long.
- **The holdout says the same.** 106 events on the 8 other coins, mean −0.07R, beating 6.5% of random runs. The read
  wears the `failing` label on BOTH lines as served (main card −0.11R on 206 events, holdout −0.07R on 106).
- **The trades got worse, not better.** First 15 paper trades −8.3 bps, last 15 −54.2 bps.
- **The autopsy found no split worth carrying forward.** The five fixed checks (`GET /autopsy/confluence_follow`,
  written 2026-12-17 23:51 UTC) had no shadow candidate. The widest gap was BTC's 4h trend: trades with the trend
  averaged −127 bps (15) and against it +64 bps (15), and reshuffled labels reach a gap that wide 26.7% of the time.
  Side: 48.2%. BTC volatility half: 92.4%. US hours: 64.6%. Funding: not testable (every trade paid).
- **The wide stop doesn't rescue it.** Since 2026-12-13 the same events graded on the 2.0× ATR stop average −270.1 bps
  against −82.1 on the house stop (11 events, paired −188 bps). Decides nothing (Part 1 has no bar); it does say the
  stop width isn't the problem.

## 3 · What this licenses

Nothing goes live. Nothing changes on this read: rule, stage, paper run and record all stay as they are.

The options, each as its own registration if wanted:

- **The inverse (fade the crowded side).** Not proposed. BELOW_RANDOM is never a licence to invert (CLAUDE.md,
  backtest section), and the longs here aren't even below random by the ladder (15.3%, NOT_DISTINGUISHABLE). An
  inverted rule is a new read, graded from zero.
- **A short-only confluence_follow.** Not recommended. The paper shorts made +24.8 bps, the graded shorts beat 65.5% of
  random shorts, under every side bar. It would be a split fitted to the outcome, the same reason funding_basis_split's
  short-only split was declined on 2026-12-11.
- **Nothing.** The read fails on both lines, its longs trail random longs, and it pays funding by design.

**Recommendation: nothing.**

**Decision (borst, 2026-12-18): do nothing.** Signed off in session on PR #738. The FAIL stands as it was judged; the
read, its record and its paper run carry on unchanged.

## Sources

- The verdict: `GET https://og.nexustradinglabs.com/signals/paper-judge/confluence_follow` (recorded, 30 trades).
- The graded record: `GET https://og.nexustradinglabs.com/intel/axis-backtest`, axis `confluence_follow`,
  `oos.exitGraded` + `oos.sides` + `oos.random.bySide`, and `pipeline.reads` for the `failing` label, built
  2026-12-18T02:53:46Z.
- The wide stop: `GET https://og.nexustradinglabs.com/signals/wide-stop/confluence_follow`.
- The autopsy: `GET https://og.nexustradinglabs.com/autopsy/confluence_follow`.
- Re-derive the verdict: `node paper-run.mjs confluence_follow` (`public/verify/paper-run.mjs`).
