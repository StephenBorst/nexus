# Open testing: raw records, no stages (borst, 2026-12-23)

Decided and approved by borst on 2026-12-23. This page supersedes `badge-bar-v2.md`, `pipeline-bars-freeze.md` and every stage rule in `read-pipeline.md` and `pipeline-if-then.md`. Those pages stay as written, for the record.

1. **Retired for good:** the stage ladder, promotion locks, failing labels, the 30-trade verdicts and the CLEARED badge. Don't rebuild them under another name.
2. **What replaces them:** every strategy trades on paper in public, and its whole record is the display: trades, win rate beside the rate it needed, net, drawdown, how long it has run, and the plain share of random entries it beat.
3. **Two switches, both set by hand** in `app/lib/readPipeline.mjs`, one reviewed PR each: `status: running | stopped` and `live: true | false`. At this date all 34 are `running` and `live: false`.
4. **`live` is the only gate** on the paid feed, the house caller and signing a live plan. Off means refused. No number switches it on, and it arms no order: arming stays its own PR, by borst, in person.
5. **Unchanged:** registrations and their dates, rule fingerprints, signed pages, the trade ledger, and every live-money guard (daily loss cap, kill switch, live pause, arming).
6. **Kept as history:** `pipeline-stages.json` is the final snapshot, never updated again. The five recorded verdicts (all FAIL) stay in storage, unread; their post-mortems and autopsies stay public.
