# btc_lead_lag on paper · the 30-trade judgment, locked before trade 1

Drafted 2026-11-27 by the pipeline when `0x1f74e1ec61427c9ba3f95d7f406a195b7fbdeeeb` was registered as btc_lead_lag's paper wallet
(`app/lib/paperClaim.mjs`), as a copy of the level_reclaim page (`paper-judgment-level-reclaim.md`, signed by borst
2026-11-13). Only the read, its wallet, its config and its record are changed; every rule is that page's rule. The
owner signs the sha256 of this text above Results with the owner wallet; the signature is recorded under Results, so
the text above it never moves. The same rules are in code in `app/lib/paperJudge.mjs` (`PAPER_JUDGMENTS`,
`judgePaperRun`).

## Where the bar comes from

The Paper gate was written before this wallet existed (`pipeline-if-then.md`, signed 2026-10-23): "After 30 or more
paper trades with parity CLEAN and net positive after fees: a written live plan". This page adds nothing to that bar.
It fixes how each part of it is counted, so the answer at trade 30 is computed, not argued.

What was visible when this was written: nothing. The wallet started at 2026-11-27T21:02:47Z and had 0 trades. The
rules are level_reclaim's, written before this read had a paper wallet.

## The rules

1. **Wallet.** `0x1f74e1ec61427c9ba3f95d7f406a195b7fbdeeeb`, the btc_lead_lag paper wallet, trading
   `BTC_LEAD_LAG_PAPER_CONFIG` (graded exit, 11 main coins, fixed $50 margin at 3×).
2. **The trades judged.** The first 30 paper trades closed after the record start (the later of the wallet's
   `started_at` and its `paper_reset_at`), numbered by close time as `/proof/paper/btc_lead_lag` numbers them.
   Trade 31 and later never count toward this verdict.
3. **A reset ends the run.** If the wallet's paper record is reset after this page was written (`paper_reset_at`
   later than 2026-11-27T23:05:07Z) the verdict is RESET: final, shown, and the run it replaced is not judged. A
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
7. **Final once.** PASS, FAIL or RESET is recorded once in `pjudge:btc_lead_lag` (LAB_STORE) with the 30
   trades as judged, and never rewritten. Served at `GET /signals/paper-judge/btc_lead_lag` and on the paper
   run page. The verdict is then appended under Results in its own PR.
8. **What a verdict licenses.** Nothing automatic.
   - PASS: a written live plan may be drafted and signed (its own dated page and PR; none exists for this read). The
     house rules (`live-money-review.md`) still bind: the $10 mechanics test first; arming and size are borst's, in
     person.
   - FAIL: the read stays Tradeable on the scoreboard and nothing goes live. The gap between graded and traded is the
     next question, written down before it is looked at.

## Results

### 2026-11-27 · signed

Signed with the owner's wallet `0x53ce7f1b24bab64a3e4a38e177cae55a47dd9d33` at 2026-11-27T23:05:55.858Z, with 0 closed trades on the paper wallet.
The signature covers the sha256 of the text above Results, `65c8738b78b8ba0712562426217f6a10e91a8cbef0ca9940b4adf1908d359ebc`, in the message
`judgmentSignMessage` (`app/lib/paperJudgePage.mjs`) builds; anyone can recover the signer from it:

`0x64d0a6c702fc2c89bdf527788c5acd1e609ffe8a7bfe456b3b40b21b7f7dd69c16eaf66dd4d981fd546b255271264b881b1a47e1b6474ba4179d981f8924fed41b` (timestamp 1795820754360).

### 2026-12-06 · borst's ruling: funding is never judged as missing

borst, in session on 2026-12-06: "If a trade's funding can't be read at the 30-trade verdict, the judge retries for up
to 6 hours before judging. Never judge on missing funding data." This replaces the money bar's sentence "A trade whose
funding can't be read is judged without it and counted", which stays above as it was signed. From this date: if any of
the judged trades' funding can't be read (the recorded series unread, or a hole in it over the trade's hours), there is
no verdict. It is PENDING and the hourly judge retries for 6 hours from the first run that found the run otherwise
ready. If it is still unread then, it is HELD: nothing is recorded and the owner digest lists it under "Needs you".
Funding that reads later is judged as usual. Nothing else in these rules changes. Code: `FUNDING_RETRY_MS` and
`judgePaperRun` in `app/lib/paperJudge.mjs`, the stored wait `pfundwait:{read}` in `workers/nexus-lab-api/paperJudge.mjs`.
