# The two batch-6 house paper runs · their 30-trade judgment page, locked before any trade closed

Drafted 2026-12-03 at borst's request ("draft the short 30-trade judgment page naming both new house paper runs under
the same rules, and open a PR for me to review and sign off on before merging"). The signed house-runs page
(`paper-judgment-house-runs.md`, signed 2026-11-20) names 14 runs and is pinned above its Results, so it can't take two
more. This page covers the two runs added with batch 6 (registered 2026-11-30, counting from 2026-12-01):
`oi_trend_confirm` and `or_squeeze_break`. Rules 1 to 8 are the house-runs page's word for word; the only change is
rule 3's cut-off date, which is the day this page was written (the house-runs page used its own). **Signature:
pending.** borst's signature is recorded under Results, so the text above it never moves. The same rules go into
`app/lib/paperJudge.mjs` as one entry per read in this PR, after the signature; its test fails if this page and the code
state different numbers.

## Where the bar comes from

Unchanged from the house-runs page: the Paper gate in `pipeline-if-then.md` (signed 2026-10-23), "After 30 or more paper
trades with parity CLEAN and net positive after fees: a written live plan". This page adds nothing to that bar. It fixes
how each part is counted for these two runs, so the answer at trade 30 is computed, not argued. Sixteen house runs are
now judged side by side: with no edge at all, some will pass on luck. That is why a PASS licenses nothing by itself
(rule 8).

What was visible when this was written (2026-12-03, 20:17:52 UTC): both runs started at 2026-12-03T20:17:21Z, at the
house setup job's first run after the registration deployed (#508), on PAPER with signal mode REGISTERED_READ and
their own read. Neither had a trade, open or closed. The rules are level_reclaim's, written before either read existed.

## The runs

| Read | House id | Record start |
|---|---|---|
| oi_trend_confirm | `0xbec361b3d88aee432434a3e2022d9ab3b6863b9f` | 2026-12-03T20:17:21Z |
| or_squeeze_break | `0xfea78c613045d634aba00b4ea814457306b07643` | 2026-12-03T20:17:21Z |

Not covered: the 14 runs on `paper-judgment-house-runs.md`, level_reclaim and oi_div_reversal_4h (their own wallets and
signed pages), session_momentum (no run).

## The rules

1. **Wallet.** Each run's house id above: `"0x"` + the first 40 hex of sha256("nexus/house-paper/v1/" + `<read>`), so
   no key exists for it and it trades on paper only. Each trades `housePaperConfig("<read>")` (graded exit, 11 main
   coins, fixed $50 margin at 3×; signal mode REGISTERED_READ, the scoreboard's own rule for `<read>`). Each run is
   judged on its own; one run's verdict says nothing about another's.
2. **The trades judged.** The first 30 paper trades closed after the record start (the later of the wallet's
   `started_at` and its `paper_reset_at`), numbered by close time as `/proof/paper/<read>` numbers them.
   Trade 31 and later never count toward this verdict.
3. **A reset ends the run.** If the wallet's paper record is reset after this page was written (`paper_reset_at`
   later than 2026-12-03T00:00:00Z) the verdict is RESET: final, shown, and the run it replaced is not judged. A
   new run needs a new dated page.
4. **The money bar.** Each trade's net, in bps of its entry notional:
   `net = move − fees − funding`, where
   - move = the price move in the trade's direction, from its judged entry to its judged exit (rule 5);
   - fees = 2.5 bps taker on the entry notional plus 2.5 bps on the exit notional (the account's Gold-tier rate on
     the day of writing; frozen here, a later change of rate doesn't move this run);
   - funding = what the position paid while held, from the recorded hourly rates (`heldFundingBps`); collected
     funding counts as a negative cost. A trade whose funding can't be read is judged without it and counted.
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

### 2026-12-03 · signed

Signed by borst on 2026-12-03 ("signed"), in session, after reviewing the draft in PR #510. Neither run had closed a
trade when the page was locked (the state above). The text above Results is unchanged from the draft borst reviewed
(sha256 bbfc48e5d4fb59841a9ff29349256ed0bbaaa79e604c2af9ea715bac505df25b, pinned by `paperJudgeBatch6.test.mjs`). The two
code entries in `app/lib/paperJudge.mjs` (`HOUSE_JUDGED_RUNS_B6`) are added in the same PR with `signature: "signed"`,
so a PASS or FAIL at each run's trade 30 is final and recorded once.

### 2026-12-06 · borst's ruling: funding is never judged as missing

borst, in session on 2026-12-06: "If a trade's funding can't be read at the 30-trade verdict, the judge retries for up
to 6 hours before judging. Never judge on missing funding data." This replaces the money bar's sentence "A trade whose
funding can't be read is judged without it and counted", which stays above as it was signed. From this date: if any of
the judged trades' funding can't be read (the recorded series unread, or a hole in it over the trade's hours), there is
no verdict. It is PENDING and the hourly judge retries for 6 hours from the first run that found the run otherwise
ready. If it is still unread then, it is HELD: nothing is recorded and the owner digest lists it under "Needs you".
Funding that reads later is judged as usual. Nothing else in these rules changes. Code: `FUNDING_RETRY_MS` and
`judgePaperRun` in `app/lib/paperJudge.mjs`, the stored wait `pfundwait:{read}` in `workers/nexus-lab-api/paperJudge.mjs`.
