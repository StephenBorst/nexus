---
paths:
  - "docs/research/live-*.md"
  - "app/lib/live*.mjs"
  - "app/pages/ops/preflight.tsx"
  - "workers/nexus-lab-api/routes-{halt,plansign,preflight}*.mjs"
  - "tools/pipeline/livePlans.*"
  - "workers/nexus-lab-api/livePlanSign.*"
---

# Live money: pause, plans, preflight

- **Live-entry pause (owner, platform-wide):** `ops:halt:live` in `NEXUS_AGENT`, switched on `/ops/revenue`
  (`POST /ops/halt`, `routes-halt.mjs`; its own 5-min EVM signature from a Safe owner / `OPS_WALLETS`, replay-guarded
  by `ops:halt:log`; public `GET /ops/halt`). exec reads it once per tick (`app/lib/liveHalt.mjs`; unreadable = halted)
  and skips every non-PAPER entry right before `enterPosition`. Exits, kill, DCA ladders, PAPER and parity untouched;
  closes nothing. No auto thresholds: a breaker rule is a read, graded first.
- **Live plan signing (borst 2026-11-14, `app/lib/livePlanSign.mjs`, `routes-plansign.mjs`):** the judgment's rule 8
  ("PASS: a written live plan may be signed") done with the owner wallet on `/ops/revenue` (Live plans box). Signs the
  sha256 of the plan page's text above `## Sign-off`, served from the GENERATED `app/lib/livePlanText.mjs` (after
  editing a plan page run `node tools/pipeline/livePlans.mjs --write`; `livePlanSign.test.mjs` fails otherwise). Refused
  until the read's `pjudge:{axis}` verdict is PASS (`not_licensed`), on another hash (`page_changed`) or twice; Safe
  owner / `OPS_WALLETS`, 5 min, NexusLock `planSigs`, LAB_STORE `pipeline:plansigs:v1`. The watcher's step 5
  (`nextPlanRecords`) appends the signed line under Sign-off once, after re-checking hash + signer. A plan is listed in
  `LIVE_PLANS`. Also refused unless the read is SERVED TRADEABLE / PAPER (`read_demoted`; unread board = 503) with no
  promotion lock (`promotion_locked`, Backwards moves under the watcher). **Signing ARMS NOTHING:** `GRADED_EXIT_LIVE_LIFT` stays empty (test-pinned); arming is borst's own PR.
- **Live money** = `docs/research/live-money-review.md` (the checklist) + `docs/research/live-plan-level-reclaim.md` (the
  first concrete plan, DRAFT, unsigned, arms nothing; written 2026-11-07 before the paper gate): $1,000 dedicated wallet,
  fixed $10 risk a trade (1R) sized from the graded stop, 3×, $30/day, kill at −10R, 10-trade first tranche vs the paper
  wallet. Needs built first, each its own PR: `riskPerTradeUsd` sizing (BUILT 2026-11-07, PAPER only, below), an
  exchange-side backstop stop (BUILT 2026-11-07, #268), a one-wallet lift of `gradedExitRefusal` (BUILT DISARMED
  2026-11-08, `liveLift.mjs`). **House rules**
  (live-money-review.md, SIGNED by borst 2026-11-08; a change = a new dated section) bind every plan: a $10 mechanics test first (backstop shows, KILL clears it;
  plumbing, not edge), 1R = 1% of a dedicated account, 3R/day, −5R/7d pause, kill at −10R or equity < 90% of deposit,
  parity CLEAN, size ×2 at most after 30 live trades meeting the bar. Arming and size increases = borst, in person.
  **btc_lead_lag's plan** (`docs/research/live-plan-btc-lead-lag.md`, DRAFT, unsigned, written 2026-12-04 before its
  30-trade verdict, in `LIVE_PLANS`): the same house numbers ($1,000, $10 fixed risk, 3×, $300 margin ceiling, $30/day,
  4/day, −5R/7d brake, kill at −10R / equity < $900, 10-trade tranche; `liveLift.test.mjs` pins them). Its live lift is
  NOT built: `registeredReadRefusal` has no lift and `LIFTABLE_MODES` is LEVEL_RECLAIM only (test-pinned against the
  page); the build is one wallet + one read (`0xWALLET@REGISTERED_READ:btc_lead_lag`), disarmed, its own PR.
- **Live fills on the tape + $10 preflight** (borst 2026-11-13): the tape checker also checks each exchange-confirmed live
  fill in `state.live_slip` (`liveLegs`, keys `l:{order_id}`, kind `live_<kind>`), counted APART from paper
  (`tapeView().live`, `liveTapeLine`). `GET /agent/:a/preflight` (`routes-preflight.mjs`, rule `app/lib/livePreflight.mjs`,
  public, read-only, never asks Orderly) = the house rules' step-0 test line by line: exec heartbeat, `ops:halt:live`, a
  pending kill, mode + key stored (yes/no), the lift (FAIL only for a live graded-exit config not listed / not the plan's;
  INFO otherwise), the backstop exec RECORDED (1.5× the stop, snapped away; see it on Orderly too), queued cancels, live
  fills on the tape, slippage. Page `/ops/preflight?wallet=` (noindex, not in the nav, re-reads every 15 s).
