# The wide stop · one exit change, pre-registered before any trade on it

Drafted 2026-12-11 at borst's request: "Widen the stop from 1.2× 4h ATR to 2.0× 4h ATR. Keep the 1.5R target and 168h
time stop identical so it's a clean single-variable test against the house contract on the same events. Every
registered read, counted forward from a fixed date, no pre-selecting leads. Same random-entry bar (beat 90% of 300
random entries over 30 paper trades), judged alongside the current contract."

**Signature: pending.** borst's signature is recorded under Results, so the text above it never moves. Nothing on this
page is built yet; the build steps are listed at the end, each its own PR, none of them before the signature.

Everything above "Results" is fixed. A change to any number here is a new page under a new name.

## Why this test exists

The house contract (`app/lib/rContract.mjs`: stop 1.2× the coin's H4 ATR-14, target 1.5× the stop, 168h) is the one
exit every read is graded and paper-traded on. It was chosen on 2026-10-15 for Basis × CVD and never tested against
another stop multiple. One paper run has been judged on it so far (funding_basis_split, FAIL, 2026-12-11), with 21 of
its 30 trades closed at the stop. The level reclaim exit gap (`level-reclaim-exit-gap.md`) split trades by how wide
their 1.2× stop was in percent: narrow stops (quiet coins) did well, wide ones (volatile coins) lost. That was a
split by the coin's volatility, not a test of the multiple, and it points the other way from this test. Nobody has
tested whether a wider multiple, with the same target in R and the same hold, changes the outcome on the same events.

This page changes one number, the stop multiple, and holds everything else: the reads, their rules, the target in R,
the time stop, the fills, the fees, the coins.

What was visible when this was written: no event, paper trade or replay had been graded on a 2.0× stop. No outcome on
it was looked at.

## The contract

| | House contract (now) | Wide contract (this test) |
|---|---|---|
| Stop | 1.2× H4 ATR-14 | **2.0× H4 ATR-14** |
| Target | 1.5× the stop (1.5R) | 1.5× the stop (1.5R) |
| Time stop | 168h | 168h |
| Ruler | `h4Atr14Frac`, the last 80 hourly bars | the same |
| Sanity bound | no trade when the stop is over 20% | the same |
| Fills | `stepExit`: each exit at its own level, a gap at the open, the time stop at its bar's open | the same |

Name: **`R_CONTRACT_WIDE`**. In R, the payoff is the same: a target is +1.5R, a stop −1R. In price, the wide stop and
target sit 1.67× further from the entry, so a trade risks 1.67× as much at the same notional.

## The reads

Every read registered at signing, 27, with no read left out and none added later (a read registered after the
signature needs its own page):

rsi_reset_deep, level_reclaim, oi_div_reversal, session_momentum, confluence_follow, oi_div_reversal_4h,
oi_coil_break, session_fade, level_reclaim_tight, spot_absorb, btc_lead_lag, funding_basis_split, smart_consensus_2x,
shelf_breakdown_short, bb_rsi_momentum, session_fade_short, oi_div_reversal_4h_long, oi_trend_confirm,
or_squeeze_break, btc_lead_lag_short, spot_lead_basis, spot_buys_crowded_perp, session_momentum_down_extreme,
session_fade_up_normal, disbelief_squeeze_long, liquidation_flush_absorb, sfp_oi_trap.

Each read's rule is its registered rule, unchanged (frozen by fingerprint, `app/lib/readFingerprints.mjs`). Main-card
coins only; the holdout is not part of this test.

## Part 1 · The same events, both contracts (counted from 2026-12-13T00:00:00Z)

The clean single-variable test. Paper runs on two contracts can't take the same events: a wider stop holds trades
longer, so one position at a time skips different events. This part grades the SAME events twice.

1. **Events.** Each read's main-card events from **2026-12-13T00:00:00Z**, or from its own registration if later.
   Events before that date never count here, whatever the history shows.
2. **Each event graded twice**, by the scoreboard's own as-traded walker (`stepExit`, the graded-exit line): once on
   the house contract, once on the wide one. Fees 2.5 bps taker each side on both. An event whose 168h window isn't
   recorded yet is pending on both, never scored as 0.
3. **Per read, per contract:** events, mean R, mean net bps after fees, and the share of 300 random entries on the
   same coins, sides and window, graded on that SAME contract, that its mean beats. The paired line: the mean of
   (wide − house) per event, in bps and in R, with n.
4. **This part decides nothing.** It is served and shown so each paper verdict below sits beside the same-events
   answer. It has no bar and licenses nothing. A difference found here is not an edge.

## Part 2 · The paper runs (the bar)

One keyless paper run per read on the wide contract. Rules 2 to 7 are `paper-judgment-house-runs.md`'s word for word,
with the contract named in rule 1 and the reset date in rule 3. Rule 8 adds the random check borst named.

1. **Wallet.** Each run's id: `"0x"` + the first 40 hex of sha256("nexus/house-paper-wide/v1/" + `<read>`), so no key
   exists for it and it trades on paper only. Each trades `housePaperConfig("<read>")` with the exit contract set to
   `R_CONTRACT_WIDE` and nothing else changed (11 main coins, fixed $50 margin at 3×, signal mode REGISTERED_READ, the
   scoreboard's own rule for `<read>`). Each run is judged on its own; one run's verdict says nothing about another's.
2. **The trades judged.** The first 30 paper trades closed after the record start (the later of the wallet's
   `started_at` and its `paper_reset_at`), numbered by close time as `/proof/paper/<read>` numbers them.
   Trade 31 and later never count toward this verdict.
3. **A reset ends the run.** If the wallet's paper record is reset after this page was signed (`paper_reset_at`
   later than the signature's date) the verdict is RESET: final, shown, and the run it replaced is not judged. A
   new run needs a new dated page.
4. **The money bar.** Each trade's net, in bps of its entry notional:
   `net = move − fees − funding`, where
   - move = the price move in the trade's direction, from its judged entry to its judged exit (rule 5);
   - fees = 2.5 bps taker on the entry notional plus 2.5 bps on the exit notional (frozen here);
   - funding = what the position paid while held, from the recorded hourly rates (`heldFundingBps`); collected
     funding counts as a negative cost. Funding is never judged as missing (borst's ruling of 2026-12-06 on the house
     runs' page applies here from the start: unread funding waits, then holds).
   The 30 trades weigh the same (the wallet trades a fixed notional). **Mean net above 0 bps = PASS. Mean net at or
   below 0 = FAIL.** No slippage is charged: paper fills at the mark.
5. **Judged prices come from the public tape** (`paper-tape.md`, the stored check of each fill):
   - ON_TAPE or NEAR (within 10 bps of what traded): the paper price.
   - OFF (more than 10 bps outside what traded in that minute): the worse of the paper price and the nearest price
     that traded in the checked bar. A buy is judged at no less than the bar's low, a sell at no more than its high.
   - NO_DATA or NO_TRADES: the paper price, and the count is printed with the verdict.
   - Not checked yet (PENDING): the verdict waits.
6. **Parity.** `paperParity` over the run's entries, from the record start to the 30th trade's entry (plus parity's
   10-minute clock slack and its 3h pre-start pairing, 2026-12-11). Each of the 30 entries must pair with a graded
   event, and every graded event the wallet was free to take before then must have an entry. CLEAN = the verdict is
   given. DRIFT or UNVERIFIABLE = HELD until explained; an explanation is a change to the parity rule in its own PR,
   never an edit here.
7. **Final once.** PASS, FAIL or RESET is recorded once with the 30 trades as judged, under its own key (not the
   house contract's `pjudge:<read>`), never rewritten, served beside the house contract's verdict, and appended under
   Results in its own PR.
8. **The random check (the badge bar, `badge-bar-v2.md`, on this contract).** A PASS is compared with 300 random
   entries on the same coins and sides, entered uniformly over the run's own window (record start → 30th exit), each
   exited on the WIDE contract with the same fills and fees, no funding on either side. The 30 trades must beat at
   least **90%** of the 300; fewer than 250 usable replays = UNREAD, and it waits. Computed once with the PASS and
   stored with it.
9. **What a verdict licenses.** Nothing automatic.
   - A PASS that beats 90% of the random entries: the read met the paper gate and the badge bar on the wide contract.
     It is CLEARED on the wide contract only when the read is also served Tradeable or Paper with no promotion lock,
     the same as every read today. Making the wide contract the read's house contract, its headline or a live plan is
     its own reviewed PR, borst's.
   - A PASS that doesn't beat 90%, or a FAIL: nothing changes. The read keeps its stage and its house-contract run.
   - With 27 runs judged side by side and no edge at all, some will pass on luck. That is why one PASS moves nothing.

## Judged alongside the current contract

Each read's wide verdict is shown beside its house-contract verdict (its own wallet or house run) and its Part 1
line. They are three different measurements:
- the two paper runs started on different days and took different events;
- the house runs' 30-trade windows are mostly over before the wide runs start;
- Part 1 is the only same-events comparison.

Nothing here combines them into one score, and neither contract is called better on this page. session_momentum has
no house-contract run (it was retired before house runs existed), so its wide run has nothing beside it.

## The runs

| Read | Wide house id |
|---|---|
| rsi_reset_deep | `0x2edf06be6d1fce09d3ebd8762a1379c67febc445` |
| level_reclaim | `0xea4a3e90cef97531c66334ec6da354085b0e1bed` |
| oi_div_reversal | `0xf383fb0b432c03df4dfdba4aef42ff804476c396` |
| session_momentum | `0xeac35440368f62ee9bbb1444be115945d250fe02` |
| confluence_follow | `0x4ae4ba1df91d121a0ccca95f1770164ded06e18e` |
| oi_div_reversal_4h | `0x410d2886203186a78e61d1b46362b490c8989d9d` |
| oi_coil_break | `0x03382c9d3def8be2dece60187b468b52c5a3deeb` |
| session_fade | `0x827c815edd676d7bb2a7a164aafd27d7e5286b63` |
| level_reclaim_tight | `0x84c578df123131e6bda45944c547a9f68e3eba40` |
| spot_absorb | `0x09a5d47b49295152d13268ec2ec7f1a788c30a6a` |
| btc_lead_lag | `0x8cb9c870de7b6291e330334c39ac28a89b29f806` |
| funding_basis_split | `0x3dba3e690ddd77dc4af77dcc60bca5215ec5b45a` |
| smart_consensus_2x | `0x04eec7e9e71625ca94365b1b7a29855459e08d14` |
| shelf_breakdown_short | `0x62ad73e5e8af10197ed1293a606bf1546c2ef710` |
| bb_rsi_momentum | `0x72fc0ad381606156e3115507234888184a1dc12b` |
| session_fade_short | `0x812f95dbe812993d6a139e194174367fee2aec5d` |
| oi_div_reversal_4h_long | `0x870ed5538e505b14cec51e0cec4a9fca4a1c9bc9` |
| oi_trend_confirm | `0xa47934c5a711bdf4040dec93b94d5cf2415c2575` |
| or_squeeze_break | `0x0efbfebf3f628d9d76a2c644d4d52b9a3bd5d4e7` |
| btc_lead_lag_short | `0xe7f0cc16b229432595049751bfca999adadc8513` |
| spot_lead_basis | `0x1c21560d4167bdcaeae91cd3cec42bbec1f4a1a1` |
| spot_buys_crowded_perp | `0xb8ae11e0759b606f9a291e723cca6c2206804dcb` |
| session_momentum_down_extreme | `0xae27eb492377d725a0115971f99bd0f2429209b9` |
| session_fade_up_normal | `0x1d6c9e3f7ee56046410f3c880996ff56e376d952` |
| disbelief_squeeze_long | `0xbe1f8a9eda97d0f70b15bd9055b2902577543ae0` |
| liquidation_flush_absorb | `0xa177f82d000c31ece72f538d06357ad2a47d254a` |
| sfp_oi_trap | `0x41e0759db4c3802a1e775fe18bde32c3f8b9de3e` |

## Build, after the signature (each its own PR, none arms anything)

1. The contract: `R_CONTRACT_WIDE` beside `R_CONTRACT` (2.0 / 1.5 / 168, pinned to this page by test), paper only,
   refused live exactly as the graded exit is (`gradedExitRefusal`); exec, the replay walker and the random replays
   read it.
2. Part 1 on the scoreboard: each read's events from 2026-12-13 graded on both contracts, served (cache key bump),
   timed on the public series against the CPU budget.
3. The wide runs: keyless ids, the hourly setup job, read-only routes (`house_paper_readonly`), tape and parity
   coverage, and the judge's entries + the random check on this contract.
4. On /proof: each read's wide verdict beside its house verdict and its Part 1 line.

## Results

### 2026-12-11 · signed

Signed by borst on 2026-12-11, in session, after reviewing the draft in PR #673: "sign #673. Keeping $50 margin at 3× is
fine—since it's judged against 300 random entries on the exact same 2.0× stop, it stays a clean single-variable test."
The text above Results is unchanged from the draft borst reviewed (sha256
c4fa7d34176fdf87f5a093b62db288364f05661791442d2a1756d531a56065a4, pinned by `app/lib/exitWideStop.test.mjs`), including
the "Signature: pending." line, which this entry answers. Signed before 2026-12-13T00:00:00Z, so Part 1's start date
stands as written. 27 reads registered at signing, all 27 named above. Nothing is built yet: the four build steps
follow, each its own PR, none arming anything.

### 2026-12-26 · how rule 3's share is shown

`/proof` compares every strategy with random in separate bets since 2026-12-26 (borst; `app/lib/separateBets.mjs`). Part 1's two lines
follow: the same events and the same random entries on each contract, moved in time together, no percentage under 30 separate bets.
The share this page signed (300 runs, each event redrawn on its own) is still worked out and served as `random.beatPct`; it is no longer
printed. Nothing else about Part 1 or Part 2 changed.
