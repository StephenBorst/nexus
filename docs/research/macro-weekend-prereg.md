# calendar_windows · macro print window and weekend hours (DRAFT, not signed)

Drafted 2026-12-13. Two candidate market filters for the agent: skip entries near a scheduled US macro print, and skip
entries in weekend hours. CLAUDE.md is plain about them: market filters (macro window, weekends, …) are NOT circuit
breakers; "a breaker rule is a read, graded first". So before either gets a switch, it is graded the way the stress-hour
study (`stress-hours-prereg.md`) and the trend gate (`trend-gate-prereg.md`) grade their conditioners.

**Signature: PENDING.** Until borst signs, the code runs with `signature: "pending"`: counts accrue on the board, and
any population that would be judged is held (`HELD_UNSIGNED`): no test runs and no verdict exists. On signing, the
start moves to the next 00:00 UTC after the signature (proposed: 2026-12-15T00:00:00Z) and the limit to six months after
it (proposed: 2027-06-15T00:00:00Z), in the signing PR, which also re-pins this page.

Everything above "Results" is fixed (sha256-pinned in `workers/nexus-lab-api/calendarStudy.test.mjs`, which also checks
that the numbers here are `CALENDAR_STUDY` in the code). A changed rule is a new registration under a new name.

## What it is, and what it is not

- **It is a conditioner study, not a read and not a filter.** It labels events. It fires nothing, changes no read, and
  no worker that trades imports it (test-pinned). The agent has no macro or weekend switch, and this study adds none.
- **The questions:** do the registered reads grade worse on events that land (A) in a macro print window, or (B) in
  weekend hours, than on events outside them?
- **What a verdict can license:** for an arm judged `WORSE_IN_WINDOW`, one reviewed PR proposing an opt-in agent switch
  that skips new entries in that window. Or nothing.
- **What it can never license:** trading only inside a window, inverting a read, or switching anything on by itself.

## Code

- **The labels + numbers:** `workers/nexus-lab-api/calendarWindows.mjs` (`CALENDAR_STUDY`, `inWeekend`,
  `inMacroWindow`, `macroLabel`).
- **The release log:** `workers/nexus-lab-api/macroLog.mjs`, on lab-api's */5 cron, LAB_STORE `study:macro:log:v1`.
- **The judge:** `workers/nexus-lab-api/calendarGrading.mjs` (pure).
- **Served:** `calendarStudy` on `GET /intel/axis-backtest` (`calendarStudy.mjs`), shown on `/proof/studies`.

## Arm A · macro_window

- **The window:** from 15 minutes before to 30 minutes after a HIGH-impact US release, both ends included. This is the
  Lab regime's Macro rule exactly (`REGIME_RULES` in `app/lib/regimeLine.mjs`: `macroBeforeMin`, `macroAfterMin`,
  `macroImpact`), read from that one place, never copied. The regime line says ACTIVE in the same minutes.
- **The releases:** every row `GET /intel/calendar` lists as `kind: "MACRO"` with impact `High` (the regime's own
  source: FRED / BLS / BEA release dates, the Fed's FOMC page, ForexFactory's impact and fallback). In practice CPI, PPI,
  the jobs report, FOMC, GDP, PCE and retail sales; whatever the calendar marks High counts, and nothing is typed in by
  hand. No second calendar and no date table.
- **The log:** the calendar keeps a release only 6 hours after it is out. The */5 job folds each read into a log: every
  high-impact release that is out (`at` ≤ now, still listed), once; and the span that read covered (from 6h − 10 min
  before the read to the read). A read whose macro calendar is unread (`unread` names "macro") adds nothing.
- **The label:** IN when a logged release sits in [t − 30 min, t + 15 min]; OUT when none does and the log covered that
  whole span; UNLABELLED when it didn't (before the log started, or a stretch the calendar wasn't read). UNLABELLED is
  never counted as either side.
- **Pooled:** each 45-minute window holds one hourly decision close, so a single read sees one or two events in a window
  a month. The arm is ONE population: the 13 reads' out-of-sample events together, in time order.

## Arm B · weekend_hours

- **The window:** from Friday 21:00 UTC (included) to Sunday 21:00 UTC (excluded), by the clock: the US cash close to
  the futures reopen. No holiday table, no daylight-saving shift.
- **The label:** IN inside it, OUT outside it. Every event has one.
- **Per read:** weekends are about 29% of the week's hours, so each read is judged on its own, as the stress study.

## The population

- **The reads:** the trend gate's 13, word for word: rsi_reset_deep, level_reclaim, oi_div_reversal, session_momentum,
  confluence_follow, oi_div_reversal_4h, oi_coil_break, session_fade, level_reclaim_tight, spot_absorb, btc_lead_lag,
  funding_basis_split, smart_consensus_2x. Their events are already built once a scoreboard rebuild for the stress and
  trend studies; this study builds none of its own.
- **Events and R:** each read's main-card events from the scoreboard's own generator, with the scoreboard's own R on the
  frozen contract (1.2× H4 ATR-14 stop, 1.5R, 168h). An event whose 168h isn't recorded yet is pending, never a 0.
- **Out-of-sample:** an event counts only at or after BOTH the study start and the read's own registration.
- **Main card only.** The holdout line isn't labelled: its coins are graded separately and never pooled, and a filter
  would apply to the agent's main coins.

## The test

- **Statistic:** d = mean R OUT − mean R IN. "IN below OUT" = d > 0.
- **When:** a population is judged at its first time-ordered prefix with 30 IN and 30 OUT resolved events, once that
  30/30 event + 168h has passed (every R in it resolved); before then it is RIPENING. A population waits while any event
  before its cutoff has no R yet.
- **The null, macro:** a time shift. Each event's time moves back k whole hours round the circle [study start, judging
  time) and reads the logged releases there; 1,000 shifts k, each at least 7 days from 0 both ways round the circle
  (mulberry32, seed 20261213). A shifted time the log didn't cover leaves that event out of that shift only.
- **The null, weekend:** the 48-hour block moves forward k whole hours round the week, k in [24, 144] (at least a day from
  the real weekend both ways); 1,000 phases (mulberry32, seed 20261214). So the question is "worse than any 48-hour block
  of the week", not "worse than nothing".
- **p:** the share of shifts whose |d| is at least the real |d| (two-sided, no +1). A shift that leaves a side empty is
  left out of the share; none valid = REFUSED.
- **Significance:** macro is one pooled test at alpha 0.05. Weekend is a family of 13 (Holm at 0.05): p ≤ 0.05/13 is
  significant whatever the others do, p > 0.05 is not, in between the read waits for the family.
- **At the limit:** a population short of 30/30 with 20 or more on BOTH sides is judged as it stands; fewer = NOT_ENOUGH.

## Verdicts

- `WORSE_IN_WINDOW`: significant, d > 0, and mean R IN < 0. The only verdict that licenses anything (above).
- `LOWER_STILL_POSITIVE`: significant, d > 0, mean R IN ≥ 0. Licenses nothing.
- `BETTER_IN_WINDOW`: significant, d < 0. Licenses nothing (never "trade only in the window").
- `NO_DIFFERENCE`: not significant.
- `NOT_ENOUGH`: under 20 on a side at the limit.

A verdict is final once given and recorded under Results in its own PR.

## Sign-off

Pending. borst signs in a session ("sign the calendar windows study"); the signing PR sets `signature: "signed"`, the
start and limit dates, records the line here and re-pins the hash.

## Results

(none)
