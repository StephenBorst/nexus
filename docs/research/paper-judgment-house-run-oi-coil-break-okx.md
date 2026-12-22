# oi_coil_break_okx's house paper run · its 30-trade judgment page, locked before any trade closed

**DRAFT · unsigned.** Drafted 2026-12-22 at borst's request, beside the read's own page
(`docs/research/batch13-oi-coil-break-okx-prereg.md`, also unsigned). Sign both together: the registration PR wires the
house run, so it opens no trade before this page is signed. Rules 1 to 8 are the signed oi_coil_break_v2 page's
(`paper-judgment-house-run-oi-coil-break-v2.md`) word for word, with one change: rule 3's cut-off date is the day this page
was written. **Signature: pending.** borst's signature is recorded under Results, so the text above it never moves. Its test
fails if this page and the code state different numbers.

## Where the bar comes from

Unchanged from the house-runs page: the Paper gate in `pipeline-if-then.md` (signed 2026-10-23), "After 30 or more paper
trades with parity CLEAN and net positive after fees: a written live plan". This page adds nothing to that bar. It fixes
how each part is counted for this run, so the answer at trade 30 is computed, not argued. Many house runs are judged side
by side: with no edge at all, some will pass on luck. That is why a PASS licenses nothing by itself (rule 8). This read is
`oi_coil_break_v2`'s rule on another venue's open interest. About half its events are v2's bet too, so the two sit side by
side in `OVERLAP_PAIRS` and neither verdict counts twice. If both pass, one idea passed.

What was visible when this was written (2026-12-22): the read is drafted, not registered; its house run does not exist
(no config, no state, no trade). `oi_coil_break_v2`'s own numbers were public. The drafted rule is frozen by its events on
the draft test's three seeded tapes: 33 events,
sha256 `af84215347c0279f61d6a9ba16f254b9d0352c0bcaa834c13ad874e3d6ed19ff`. Its official fingerprint is recorded by the
registration PR, under Results. Its record start is the house setup job's first run after that PR deploys, stamped as
`started_at`, and is appended under Results. The rules are level_reclaim's, written before this read existed.

## The run

| Read | House id | Record start |
|---|---|---|
| oi_coil_break_okx | `0xea8d1106e8409081a5484bfb093f017dfbcd92d4` | set by the house setup job's first run after the registration PR (recorded under Results) |

The brain uses an hour of OKX's open interest only if it was recorded within 2 hours of that hour's bar closing, and the
grader reads the same marks (the registration page's rule). An OKX series that can't be read is a sit-out with its reason,
never a trade on Orderly's open interest instead. Rule 6's parity reads the same series.

Not covered: every other house run (each has its own signed page or none), oi_coil_break's and oi_coil_break_v2's
included, and the wide-stop runs (`exit-wide-stop-prereg.md`, which name the 27 reads registered at its signing and can't
grow).

## The rules

1. **Wallet.** Each run's house id above: `"0x"` + the first 40 hex of sha256("nexus/house-paper/v1/" + `<read>`), so
   no key exists for it and it trades on paper only. Each trades `housePaperConfig("<read>")` (graded exit, 11 main
   coins, fixed $50 margin at 3×; signal mode REGISTERED_READ, the scoreboard's own rule for `<read>`). Each run is
   judged on its own; one run's verdict says nothing about another's.
2. **The trades judged.** The first 30 paper trades closed after the record start (the later of the wallet's
   `started_at` and its `paper_reset_at`), numbered by close time as `/proof/paper/<read>` numbers them.
   Trade 31 and later never count toward this verdict.
3. **A reset ends the run.** If the wallet's paper record is reset after this page was written (`paper_reset_at`
   later than 2026-12-22T00:00:00Z) the verdict is RESET: final, shown, and the run it replaced is not judged. A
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

Signed by borst on 2026-12-22, in session, with the registration page, which asks for the two to be signed together ("Go ahead
with both, paper-only … Sign oi_coil_break_okx now"). No trade had been opened: the house run is wired by the PR that records
this signature, and it starts at 0 trades at the house setup job's first hourly run after that PR deploys. The record start it
stamps is appended here in its own PR. The read's official fingerprint is 68 events, sha256
`022215559a5b9f927f6d3e07e73e8c47f06e93a62cba9c6dbb71a8773c094630`. Its own out-of-sample events count from
2026-12-23T00:00:00Z.
