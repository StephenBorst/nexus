---
paths:
  - "app/pages/lab/Agent*.tsx"
  - "app/pages/lab/{DryRunMode,ForkLink,TradeTaps,ProLockNote,KillConfirm}.tsx"
  - "app/components/Fork*.tsx"
  - "app/lib/{agent,fork}*.mjs"
  - "app/components/AgentDraftCard.tsx"
  - "app/hooks/useExecutionGap.ts"
  - "app/config/strategyPresets.ts"
  - "app/lib/{dryRun,executionGap,paperGraduation,proLock,skipLog,strategyShelf,tradeTaps,basisAgent,dryRunMount}.*"
  - "workers/nexus-agent-exec/{dryRun,forkRun,liveExecution}.*"
  - "workers/nexus-lab-api/{agentSwitch,routes-gap,dryRunGate}.*"
---

# The Agent tab: screens, fork, dry run, taps

- **"What your agent is doing"** (top of the Agent tab, 2026-11-14, rules `app/lib/agentStory.mjs`): status + mode,
  markets watched (empty = evaluates nothing), the position or why it sits out (`quietLine`, stale > 20 min says so),
  the last close in words (`EXIT_WORDS`), today vs `maxTradesPerDay` / `maxDailyLossUsdc` ("Capped" when either hits). The "day" is a ROLLING 24h from
  `state.last_reset` (exec `shouldResetDaily`), not midnight: `dayWindowText` says when it started / resets, the DAILY P&L
  tile prints "since HH:MM · rolling 24h", and a last close from before the window says it isn't counted (2026-12-04).
  The status card, standing card, guardrail bars and current-position card wear theme tokens only
  (`agentStatusTokens.test.mjs`): the day's P&L green / red only when it moved ($0.00 ink, sign printed), AUTONOMOUS in
  SIGNAL.watch, a missed criterion muted, the position card's border neutral (never by side). The DAILY P&L caption is
  ALWAYS said (`dayWindowCaption`): "since 09:14 · rolling 24h"; every inactive agent = "paused · the day counts while it
  runs", + " · last day began Dec 2, 09:14" only when known (exec resets the day only while the agent runs).
  Display only. Regime filters are labelled "not graded"; no inverted-read pitch.
- **Before a wallet connects** (borst 2026-11-21, rules `app/lib/agentShowcase.mjs`, UI `AgentShowcase.tsx`): live proof
  leads, the six feature cards fold under "What it does". Every registered read's own paper agent from
  `/signals/paper-counts`, named as the board names it, as its trade count ("38 trades"; no n of 30, no track, since
  2026-12-23), "TRADE OPEN" flags, each row
  → `/proof/paper/:axis`; live entries open / paused from `GET /ops/halt`; live agents publishing from `/agents/live`.
  Counts and states only, never an R, sum or dollar figure; unread says unread (test-pinned).
- **PRO-locked clicks + the shelf's words** (borst 2026-11-22): a PRO preset / strategy button clicked without PRO shows
  `ProLockNote.tsx` right under what was clicked (words `app/lib/proLock.mjs`: what it is, "wasn't loaded", hold
  100M $NEXUS or $20/mo USDC / $15 in $NEXUS, "See PRO ↓" → `#nexus-pro`; "Checking…" while the tier loads, never
  "not PRO"). Every read row on the shelf links its public paper run (`paperCountLine`). Tests `proLock.test.mjs`.
- **Strategy Shelf: the screen is gone, the open-paper rule stays** (borst 2026-11-22, "everything runs on paper, only the CLEARED
  badge is gated"; the Shelf screen left in #660 / #661, its win-rate card, sort and filter code left in the 2026-12-12 cleanup;
  `app/lib/strategyShelf.mjs` exports only `shelfConfig`, test-pinned): any registered read loads into the agent ON PAPER whatever its stage (Testing, Lead, Failing), through Proof's
  `Paper →` (`paperHref`, `runReadOnPaper`). A registered read loads `readPaperConfig(read)` (housePaper.mjs; the house
  run's config exactly: REGISTERED_READ + `read`, graded exit, 11 main coins). Load forces `mode: "PAPER"`, `invertSignal: false` +
  `EXPERIMENTAL_FILTERS_OFF`, and refuses over a live position. Safe by construction: the brain refuses REGISTERED_READ
  off paper, lab-api 409s the graded exit live. A user's run moves no stage and is never a read's `paperWallet`. Brain
  cost is per READ (shared), not per wallet; a user adding coins beyond the 11 adds series reads. Win rate, sort and the
  Direction pills live once, on /proof's table (`readTable.mjs`: `winCell`, `sortRows`, `DIRECTION_FILTERS`, `readDirection`).
- **Execution gap** (borst 2026-11-26, the moat list; rules `app/lib/executionGap.mjs`, route `GET /agent/:a/gap`
  `routes-gap.mjs`, shown inside the read block below; hook `app/hooks/useExecutionGap.ts`): a PAPER agent on a registered read vs that read's own run
  (paper wallet, claim, else house id, as `paperRun` resolves it), from the later record start. Pairs = same coin + side
  opened within `PAIR_WINDOW_MIN` 10 min, nearest first; per pair the lag, entry / exit in bps (+ = yours worse) and both
  R's side by side (never summed); missed / extra; config fields that change entries named (sizing apart). Both paper at
  the mark: timing, caps and busy, "not slippage". Display only. **Numbers only** (borst 2026-11-28, "counts + pairs until
  30"): each run as n of 30 (`runs`, `lifetimeCount`), medians only from `GAP_MIN_MATCHED` 5 pairs, signed bps / minutes,
  no comparative words, no mean R / beat-random before a run's 30-trade verdict, `NO_STAGE_LINE` always (test-pinned).
  One read (`useExecutionGap`) is shared by the Agent tab and the Shelf; it renders only when the wallet's run IS that read
  and isn't the read's own wallet.
- **Paper record card** (Agent tab, borst 2026-11-27, rules `app/lib/paperGraduation.mjs`, `PaperRecordCard` in
  AgentPanels.tsx, tested): replaced READY TO GO LIVE?, which offered "Go autonomous" after 5 trades of fee-free paper
  P&L. Under 30 lifetime trades (`paper_agg`) = "n OF 30", nothing to switch; 30+ = judged on the after-costs re-read
  (`/paper-costs`, one shared request with `PaperCostLine`): ≤ 0 = says so, > 0 = "a reason to look closer, not proof" +
  one button, ASSISTED. It never offers AUTONOMOUS (the mode picker keeps its GO LIVE confirm). State, guardrail caps
  (ink → SIGNAL.watch → C.warn), exit reasons and stop levels in ink; green/red stays on P&L.
  **Share card** (borst 2026-12-20, `paperRecordShare` in the same file, `PaperRecordShareButton`, tested
  `paperRecordShare.test.mjs`): offered ONLY at LOOK_CLOSER (30+ trades, after-costs net > 0), null everywhere else. Shows
  lifetime closed trades, the after-costs net, max drawdown over the rows the Agent tab holds (the last 50, labelled, price
  move only) and the daily stop as a SETTING; never a breach count (none is recorded). Says paper fills at the mark with no
  slippage and nothing about live results; no "graduation" wording. Same canvas path + logo mark as the X handle card.
- **Exit map** (borst 2026-12-18, rules `app/lib/agentExitMap.mjs`, UI `app/pages/lab/AgentExitMap.tsx`, tested
  `agentExitMap.test.mjs`): the CURRENT POSITION card shows where the agent's open position closes: a dot on a stop →
  target track (entry + every target as ticks, an armed break-even / trail as a bold tick, a hollow dot past either end),
  then stop / target(s) in price + R, break-even + trail (waiting: where it arms; armed: where it sits), the time stop as
  a UTC clock time (opened_at + `config.maxHoldHours`, the live config exec reads), and on LIVE the exchange backstop as
  exec recorded it (resting / the owner's own / closing / not confirmed). One sentence of it rides "What your agent is
  doing" (`exits`). Levels = exec's own thresholds: the test walks 300 seeded positions across each printed level through
  the DEPLOYED `evaluateExit` / `computePnl` / `breakevenArmed` and pins `BACKSTOP_MULT` to
  backstop.mjs. DCA positions say they run on the blended average (nothing mapped). Display only, ink only; the component
  formats nothing (every string and mark position comes finished). The old "HELD FOR … / Nh max" line is gone (test-pinned).
- **Controls** (borst 2026-12-26, Tier 1 PR C; words + rules `app/lib/agentStop.mjs`, tested on the deployed exec, `liveExecution.test.mjs` 1i): ASSISTED = pause entries, still manages.
  **DEACTIVATE is a request, exec does it:** lab-api only writes `agent:stop:{addr}` (`agentSwitch.mjs handleAgentStop`), never the record or the key. From the next tick nothing new opens; an open trade
  (paper too) keeps its stop, targets, planned safety orders and time limit until it closes; then exec, under the wallet's lock, stops the agent and deletes the key. It never adopts a hand-opened
  position on the way out. `state.stopping` shows it; "Keep running" = activating again (`switchOn`, the one way on), which on live asks the go-live confirmation again. `switchOn` never writes over the
  record of a running agent that holds a trade. An agent off for a day leaves `agent:users` (`pruneOffAgents`). House runs: exec doesn't read the request. KILL = close now + stop + delete key, and wins.
  The agent must be flat before you trade manually on the same account.
- **Skip log** (borst 2026-12-26, Tier 2 #1; words `app/lib/skipLog.mjs`, tested): `state.skip_log`, the last 50 reasons an agent passed on a trade, newest first. Stored as a code + its numbers,
  written by exec alone (`skipNote` / `keepSkip`), the same reason on the same coin once an hour; `GET /agent/:a` serves finished sentences. A new way for exec or the brain to pass on a trade adds its code to
  `REASONS`: no stored code, UPPER_SNAKE or snake_case ever reaches a screen (test-pinned). The brain's filters ride in its own `agent:signal` write (`skipped`). House paper runs have none: no read, no write.
- **Dry run** (borst 2026-12-26, Tier 2 #2; `app/lib/dryRun.mjs`, `nexus-agent-exec/dryRun.mjs`, tested on the deployed exec in `dryRun.test.mjs`): mode `dry_run`, shown as "Dry run", never "Shadow". It walks the live
  path (limits, budget, real book, stop against liquidation) and stops before the first thing sent.
  - **The seal:** exec runs it on `sealed(env)`, where `keyIo` throws, so no trading key can be opened and no request signed, whatever the code above does. A new key read goes through `keyIo` (test-pinned).
  - Its trade is `{ paper: true, dry: true }`, so every "live" reader leaves it out; it is on no record (paper, live, feed, callbacks), only in the skip log ("Would have opened ETH long"). The real day's counts wait in
    `state.before_dry` and come back when it ends. It runs in the paper pass, needs no key and no GO LIVE, and ignores the live-entry pause.
  - What it can't match without a key: the wallet's balance and other positions. The liquidation check assumes the account holds only that trade's margin, and the screen says so.
  - **Every strategy is open in it** (borst 2026-12-27), as on Paper: every read, Basis fade, the house / wide / snap exits, forks, fixed-risk sizing. One question decides, `placesNoOrders(mode)`, asked by
    lab-api, the brain and exec alike; a new paper-only rule asks it too, never `mode === "PAPER"`. Live is refused in all three only for OI_DIV_4H; registered reads and Basis fade are open to Assisted and Live (2026-12-29). A stopped strategy opens nothing in either.
    The screen leaves a quiet line on such a pick (`paperAndDryOnly`, "Paper & Dry run only. Live not enabled yet."), never a block. Dry run to Assisted is a step up, so it is refused too.
  - On screen (borst 2026-12-27, `dryRunMount.test.mjs`): `DryRunMode` right under Paper / Assisted / Autonomous, `AgentSkipLog` right above LAST SIGNAL. A screen prints the mode with `modeLabel` from dryRun.mjs, never the one in
    strategyNames.mjs (it says "Paper" for a dry run) and never `config.mode`. /ops/preflight reads a dry run as not ready.
  - lab-api refuses one while a live trade or order is still under way (`dryRunGate.mjs`). Any reader that takes "not PAPER" for live asks `placesNoOrders`.
- **Fork a strategy** (borst 2026-12-26; rules `app/lib/forkExit.mjs` + `forkConfig.mjs` + `forkRecord.mjs`, tested, on the deployed exec in `nexus-agent-exec/forkRun.test.mjs`): "Fork" on every /proof row
  opens one sheet (`ForkSheet.tsx`, loaded on the tap) filled in with the original's own coins, size and exits; the six exit numbers stay folded. Nothing changed = the original's exact paper run, no fork.
  - **Paper, or live on a REGISTERED_READ** (`forkExitRefusal`, lab-api 409 `fork_exit_refused` on every route that stores a strategy, then exec). `config.fork {of, at}` + `config.forkExit {stopAtr, targetR, halfAtR, beAtR, trailR}`, all
    optional; house runs never carry them. Exits are in R: exec turns them into % ONCE at entry from the coin's own 4h ATR (no ATR = no trade) and stamps `exit_plan` on the position, so an edit never moves an open
    trade; the monitor reads `exitConfigOf(pos, config)`. `targetsFirst` = half comes off the minute its level trades, before the trail moves up. Break-even = the entry + both taker fees.
  - **Its own record:** the strategy's own trades carry `fork_of` + `fork_at` (never a direct order, webhook or copy). The SERVER sets `at` (`settledFork`): kept while coins and exits hold, new when they change, size never
    restarts it. `GET /agent/:a/fork` = your fork beside the original since that start, both at $100 risked, after fees + funding; a scaled-out trade is ONE trade. No winner is named. It never writes to either record.
  - The Agent tab's `ForkCard.tsx` = "Forked from X", what changed, the two records. Editing the form to another strategy or another exit ends the fork (`keepFork`). A fork link (`/lab?tab=agent&fork=…`) starts by itself
    only after the tap that made it, on this device; from anywhere else it loads and waits. A tap never takes over a live agent or an open trade.
- **Ask Nexus builds an agent** (borst 2026-12-27; reader `app/lib/agentSentence.mjs`, builder `app/lib/agentDraft.mjs`, card `AgentDraftCard.tsx`, tested `agentDraft.test.mjs`: 35 sentences + 2,000 made-up AI replies):
  a sentence becomes a filled-in fork sheet. **It only drafts:** Review & launch opens the sheet, and only the sheet's own button starts anything. No second form, no worker change.
  - Code reads the sentence itself, so it works with no key and no PRO. With an AI, the `draft_agent` tool's answer is only a hint: a size, number or coin the person never said is dropped, and their own words win.
  - Every draft is Paper or Dry run. "Live" becomes a Dry run + `PAPER_AND_DRY_NOTE`. It passes `picksProblem`, then the server's own refusals (`draftRefusal`), before it is shown.
  - What it can't do is always listed under "Left out", in fixed words from code (`OUT`; news windows wait for the calendar study, untested filters say so). What nobody said is under "You didn't say, so". A strategy or a phrase it doesn't
    know is said back, never guessed. A new strategy is readable by its short name at once; a nickname goes in `STRATEGIES`. The screens never print "bot"; people may type it.
  - The fork sheet on /proof has **Runs as Paper | Assisted | Live**; drafts and a running fork keep Paper | Dry run (borst 2026-12-29; `&as=dry_run|assisted|live` in the link, any other value = Paper; Assisted and Live only load the Agent tab, and the server gates are unchanged), and takes the two Basis fade presets (`app/lib/basisAgent.mjs`, pinned to `strategyPresets.ts`): coins and size only,
    their own exits, and a daily loss limit that grows with the size (`basisDayLimit`), or the day's budget would quietly shrink the trade.
- **Taps on the open trade** (borst 2026-12-26; rules `app/lib/tradeTaps.mjs`, buttons `TradeTaps.tsx` under the exit map, tested on the deployed exec, `liveExecution.test.mjs` 1k): Move to BE · Scale out half ·
  Finish then pause (= DEACTIVATE's own request, no second way to stop). `POST /agent/:a/tap {action, trade}` (session, no confirmation: both only take risk off) writes `agent:tap:{kind}:{addr}` and nothing exec
  owns; exec does it on its next check, answers in `pos.taps`, and tells the owner when it couldn't. An ask names one trade, runs out after 10 minutes, and is never done twice. House runs: exec never reads it.
  - Break-even = both taker fees paid back (live: the account's own rate; unread or paper: 3 bps a side), refused until the price is past it, never loosens a better stop. The stop resting on Orderly doesn't move.
  - Half = half of what is OPEN, at market, reduce only, booked as reason `HALF` (`isSlice` in tradeReason.mjs: part of a trade, never a whole one). Targets left take their share of the rest (`pos.ladder_qty`). Not on a DCA ladder.
  - A paper row its owner touched carries `by_hand`; a fork's record still counts it and says how many.
  - On a Dry run trade a tap changes the made-up trade only: nothing is sent, nothing goes on a record, and the log says "as you asked" (`dryRun.test.mjs`).
