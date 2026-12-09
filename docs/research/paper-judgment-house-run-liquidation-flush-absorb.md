# liquidation_flush_absorb's house paper run · its 30-trade judgment page, locked before any trade closed

Drafted 2026-12-08 at borst's request. liquidation_flush_absorb
(`docs/research/wave1-liquidation-flush-absorb-prereg.md`, signed 2026-12-08, main-card-only: no holdout line, no
holdout coin has a liq:hist series) counts from 2026-12-09T00:00:00Z. Its house run is not wired yet: `HOUSE_PAPER_SKIP` names it ("house run pending: its own PR
after its own signed judgment page", borst 2026-12-08). This page comes first, so the rules are fixed before the run
opens a single trade. Rules 1 to 8 are the signed batch-6 page's (`paper-judgment-house-runs-batch6.md`) word for
word, with two changes: rule 3's cut-off date is the day this page was written, and rule 4's funding sentence states
borst's 2026-12-06 ruling (the batch-6 page carries that ruling under its Results). **Signature: pending.** borst's
signature is recorded under Results, so the text above it never moves. After the signature, one PR adds the code entry
to `app/lib/paperJudge.mjs` and wires the house run (it removes the `HOUSE_PAPER_SKIP` line); its test fails if this
page and the code state different numbers.

## Where the bar comes from

Unchanged from the house-runs page: the Paper gate in `pipeline-if-then.md` (signed 2026-10-23), "After 30 or more paper
trades with parity CLEAN and net positive after fees: a written live plan". This page adds nothing to that bar. It fixes
how each part is counted for this run, so the answer at trade 30 is computed, not argued. Twenty-three house runs will be
judged side by side: with no edge at all, some will pass on luck. That is why a PASS licenses nothing by itself
(rule 8). This read is a new bet, not a split: it sits beside `basis_x_liqflush` (59% main overlap) in
`OVERLAP_PAIRS` as a partial overlap, same coin and side within 24h. Each is judged on its own; neither verdict
counts twice. `session_momentum` overlaps 50% on main, but that read fires about 4 times a day, so most of that
is its base rate, not the same bet.

What was visible when this was written (2026-12-08): the read is registered and counts from 2026-12-09T00:00:00Z; its
house run does not exist yet (no config, no state, no trade). Its fingerprint is 8 events, sha256
`48f45eea4158c916945a998d8685fa42af4eeafa7556b0f4c9a3e4f48eeac452` (`app/lib/readFingerprints.mjs`, at 2026-12-08),
on tape set 2, which carries the seeded liq:hist series set 1 lacks.
Its record start is the house setup job's first run after the wiring PR deploys, stamped as `started_at`, and is
appended under Results in that PR. The rules are level_reclaim's, written before this read existed.

## The run

| Read | House id | Record start |
|---|---|---|
| liquidation_flush_absorb | `0xd4c02135875fa7db1ee46edf0b7ce3b53ec0b9e2` | set by the house setup job's first run after the wiring PR (recorded under Results) |

Not covered: the 14 runs on `paper-judgment-house-runs.md`, the two on `paper-judgment-house-runs-batch6.md`,
level_reclaim and oi_div_reversal_4h (their own wallets and signed pages), btc_lead_lag_short (its own wallet and signed
page), session_momentum (no run), spot_lead_basis and spot_buys_crowded_perp (their own pages),
session_momentum_down_extreme (its own page), session_fade_up_normal (its own page), and disbelief_squeeze_long (its own page).

## The rules

1. **Wallet.** Each run's house id above: `"0x"` + the first 40 hex of sha256("nexus/house-paper/v1/" + `<read>`), so
   no key exists for it and it trades on paper only. Each trades `housePaperConfig("<read>")` (graded exit, 11 main
   coins, fixed $50 margin at 3×; signal mode REGISTERED_READ, the scoreboard's own rule for `<read>`). Each run is
   judged on its own; one run's verdict says nothing about another's.
2. **The trades judged.** The first 30 paper trades closed after the record start (the later of the wallet's
   `started_at` and its `paper_reset_at`), numbered by close time as `/proof/paper/<read>` numbers them.
   Trade 31 and later never count toward this verdict.
3. **A reset ends the run.** If the wallet's paper record is reset after this page was written (`paper_reset_at`
   later than 2026-12-08T00:00:00Z) the verdict is RESET: final, shown, and the run it replaced is not judged. A
   new run needs a new dated page.
4. **The money bar.** Each trade's net, in bps of its entry notional:
   `net = move − fees − funding`, where
   - move = the price move in the trade's direction, from its judged entry to its judged exit (rule 5);
   - fees = 2.5 bps taker on the entry notional plus 2.5 bps on the exit notional (the account's Gold-tier rate on
     the day of writing; frozen here, a later change of rate doesn't move this run);
   - funding = what the position paid while held, from the recorded hourly rates (`heldFundingBps`); collected
     funding counts as a negative cost. If any judged trade's funding can't be read (the recorded series unread, or
     a hole over its hours), there is no verdict: it is PENDING and the hourly judge retries for 6 hours from the first
     run that found the run otherwise ready; still unread then = HELD, nothing recorded (borst's ruling 2026-12-06).
   The 30 trades weigh the same (the wallet trades a fixed notional). **Mean net above 0 bps = PASS. Mean net at or
   below 0 = FAIL.** No slippage is charged: paper fills at the mark, and live slippage is measured on its own
   (`GET /agent/:a/slippage`).
5. **Judged prices come from the public tape** (`paper-tape.md`, the stored check of each fill):
   - ON_TAPE or NEAR (within 10 bps of what traded): the paper price.
   - OFF (more than 10 bps outside what traded in that minute): the worse of the paper price and the nearest price
     that traded in the checked bar. A buy is judged at no less than the bar's low, a sell at no more than its high.
     A price that wasn't on the tape can only hurt the run, never help it.
   - NO_DATA or NO_TRADES (Orderly had no bar to check against): the paper price, and the count is printed with
     the verdict.
   - Not checked yet (PENDING): the verdict waits.
6. **Parity.** `paperParity` over the run's entries: from the record start to the 30th trade's entry (plus parity's
   10-minute clock slack). Each of the 30 entries must pair with a graded event, and every graded event the wallet
   was free to take before then must have an entry. Events while the 30th trade is held are its own (busy) and
   outside the run. Read once that window is settled (2 hours, parity's settle time) and the 30th trade has closed.
   CLEAN = the verdict is given. DRIFT or UNVERIFIABLE = HELD: no verdict until the drift is explained ("a DRIFT
   stops every step below until it's explained", pipeline-if-then.md). An explanation is a change to the parity
   rule in its own PR, never an edit here.
7. **Final once.** PASS, FAIL or RESET is recorded once in `pjudge:<read>` (LAB_STORE) with the 30
   trades as judged, and never rewritten. Served at `GET /signals/paper-judge/<read>` and on the paper
   run page. The verdict is then appended under Results in its own PR.
8. **What a verdict licenses.** Nothing automatic.
   - PASS: the run's paper gate is met. The read is CLEARED only when it is also served Tradeable or Paper with no
     promotion lock (`pipeline-if-then.md`, "Board layout and the CLEARED badge"); until then the PASS is shown and
     waits. Only then may a written live plan be drafted and signed (its own dated page and PR). The house rules
     (`live-money-review.md`) still bind: the $10 mechanics test first; arming and size are borst's, in person.
   - FAIL: the read keeps its served stage and nothing goes live. This run can't clear it; a new run needs a new dated
     page. The gap between graded and traded is the next question, written down before it is looked at.

## Results

(Append below. Never edit above this line.)

Signed by borst on 2026-12-08 ("signed"), in session, after reviewing the draft in PR #609. No trade had closed.

### 2026-12-08 · record start stamped

The house setup job's first run after the wiring PR (#612, merged 2026-12-08 ~20:28 MST) stamped the record start: `started_at` 2026-12-09T04:17:21.297Z (21:17:21 MST), read live from GET /signals/paper-run/liquidation_flush_absorb. The run counts from that start: the first 30 paper trades closed after it, 0 closed so far, no open position. The judge reads ACCRUING, 0 of 30.
