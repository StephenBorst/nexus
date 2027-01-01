---
paths:
  - "workers/nexus-agent-brain/**"
  - "workers/nexus-agent-exec/logic*.mjs"
  - "workers/nexus-lab-api/registeredReadLive.*"
  - "app/lib/{gradedExit,rContract,liveLift,riskSizing,defaultAgent,housePaper,levelReclaim,oiDivReversal}.*"
  - "app/utils/agentPrefill.ts"
  - "app/lib/{pipelineRecords,pipelineRecordsWrite,rsiReset}.*"
  - "workers/nexus-lab-api/{pipelineRecords,routes-paperclaim,routes-paperrun}.*"
---

# Agent modes, exit contracts and sizing

Named below but no longer in the code (history only): `routes-judgesign.mjs`.

- **Modes** (`deriveSignal`, brain `logic.mjs`): CONFLUENCE, FUNDING_ONLY, OI_ONLY, BASIS_FADE (free); MOMENTUM,
  MEAN_REVERSION (PRO). **LEVEL_RECLAIM = ON for PAPER only** (built off 2026-11-04; on 2026-11-05 when level_reclaim
  was served TRADEABLE): the registered read via the SHARED rule `app/lib/levelReclaim.mjs` (the grader's
  `levelReclaimEvents` moved there unchanged; explorerReads re-exports it), computed by the brain behind worker var
  `LEVEL_RECLAIM_LIVE = "true"` (brain wrangler.toml) and only for PAPER configs (`levelReclaimRefusal`); fires in the
  hour after an event, `sourceT` = the event time. **Loaded only by the hidden link `/lab?tab=agent&deploy=level-reclaim-paper`**
  (borst: a FRESH wallet, owner-only) with `LEVEL_RECLAIM_PAPER_CONFIG` (graded exit, 11 main-card coins, no filters, wide
  caps). No mode button, no Strategy Library preset, no /proof Load until its wallet has 30 paper trades with parity
  CLEAN, judged after fees (`/paper-costs`), tested. (Superseded for paper by the open shelf, 2026-11-22: anyone can
  load the read on paper through REGISTERED_READ; the LEVEL_RECLAIM mode itself stays on the hidden link.) Parity: `levelReclaim.test.mjs` (hour by hour), `/agent/:a/parity`. **OI_DIV_4H = ON for PAPER only**
  (2026-11-13, oi_div_reversal_4h served TRADEABLE that day, #299): same pattern. Shared rule `app/lib/oiDivReversal.mjs`
  (the grader's `oiDivReversalEvents` + `oiDivReversal4hEvents` moved there unchanged; explorerReads re-exports them),
  computed by the brain on `oi:hist` behind `OI_DIV_4H_LIVE = "true"`, PAPER only (`oiDiv4hRefusal`, no live lift);
  fires in the hour after its row, `sourceT` = the row time. Hidden link `/lab?tab=agent&deploy=oi-div-4h-paper`
  (`OI_DIV_4H_PAPER_CONFIG`, a FRESH wallet); its paper wallet is recorded on the registration (`paperWallet`, readPipeline.mjs),
  which moves the served stage → PAPER. Parity: `oiDivReversal.test.mjs`. **REGISTERED_READ = ON for Paper, Dry run, Assisted and Live** (live since 2026-12-29; house paper runs step 2, borst
  2026-11-17; brain var `REGISTERED_READ_PAPER = "true"` since 2026-11-19): `signalMode:"REGISTERED_READ"` + `config.read` =
  any registered read (`BRAIN_READS` = `BRAIN_GENS`: explorerReads `EXPLORER_GENS` + rsi_reset_deep, whose rule moved
  unchanged to `app/lib/rsiReset.mjs` on 2026-11-19 and runs through `rsiResetDeepAtStamp`: its loop ends one row short,
  so the brain probes one copy row to see each event at its own row, pinned equal to the generator's later output by
  `rsiReset.test.mjs`). `workers/nexus-lab-api/registeredReadLive.mjs` runs the scoreboard's OWN
  generator, called as axisbt `buildEvents` calls it (OI price spine, `priceByHour(oiHist)`, BTC's candles as context), on
  the series the brain loads once a tick (all seven `READ_SERIES`, watched coins + BTC), each read once; fires in the hour
  after an event, `sourceT` = the event time. `registeredReadRefusal`: no invert, no unknown read, no stopped read, in any live mode.
  Parity read by read, hour by hour: `registeredReadLive.test.mjs`. ~0.35–0.5 s brain CPU a tick with all 16 in use (19 Nov,
  public series). **House paper runs** (borst 2026-11-17, step 2; lab-api var `HOUSE_PAPER_RUNS = "true"` since 2026-11-20): one KEYLESS
  paper record per registered read (`app/lib/housePaper.mjs`): id = "0x" + sha256("nexus/house-paper/v1/" + read)[0:40]
  (`HOUSE_PAPER_IDS`, recomputed by test; no one holds a key, so no owner signature or trading key exists). One per
  registered read but `HOUSE_PAPER_SKIP` (level_reclaim + oi_div_reversal_4h, which have their own wallets; **all 32 reads run
  on paper since 2026-12-22**, no signed page needed: "Open Observatory" in `proof`); a new registration adds its read in the same PR (test-pinned). Config = `LEVEL_RECLAIM_PAPER_CONFIG` field
  for field with `signalMode:"REGISTERED_READ"` + `read`. Setup job `housePaperSetup.mjs` (hourly): writes config, a fresh
  state (`started_at`) and the agent:users entry ONCE; a stored config that differs is reported, never rewritten. The
  agent routes 403 `house_paper_readonly` on every non-GET for a house id (before any owner check); exec refuses any
  non-PAPER entry for one. House runs move NO stage (they are not a read's `paperWallet`). **Judged** by ONE page,
  `docs/research/paper-judgment-house-runs.md` (SIGNED by borst 2026-11-20, pinned above Results): rules 2-7 are
  oi_div_reversal_4h's word for word, rule 8 ties a PASS to the read's own served stage (CLEARED only once also served
  TRADEABLE/PAPER with no lock); `HOUSE_JUDGMENTS` in paperJudge.mjs (wallet = the house id, reset cut-off 2026-11-20).
  `parityEvents` loads all `READ_SERIES` + BTC context for a REGISTERED_READ config (it used to load only the two older
  reads' series, so house parity would have read DRIFT); the tape checker covers the house ids; `usePaperJudgments`
  reads their verdicts for the CLEARED badge. **On /proof** (2026-11-20): `paperRun` falls back to the read's house
  id (own wallet, then claim, then house; `house: true`), so `/proof/paper/:axis` + its link card work for every run;
  `GET /signals/paper-counts` (routes-paperrun.mjs, 60 s KV cache `paper:counts:v3`, + `wins` and `exits` {target, stop, time, other} 2026-12-04; exits null when the
  50-row window cut older rows) = every read's run as a COUNT
  (wallet, house, count, target, open; unread, never 0); each board row prints `paperCountLine` ("Paper run: 3 of 30
  trades · 1 open →"), never an R, sum or dollar figure. **Paper-wallet registration (borst 2026-11-14, `app/lib/paperClaim.mjs`,
  `routes-paperclaim.mjs`):** no more hand-made PR per wallet. On `/ops/revenue` (Paper wallets box) the owner pastes a
  fresh wallet and signs `paperClaimMessage` (5 min; Safe owner / `OPS_WALLETS`). `POST /pipeline/paper-wallet` binds it
  only if the read is SERVED TRADEABLE (stored scoreboard, unread = 503), has a `PAPER_SETUPS` entry (brain mode + preset;
  a new read's brain wiring stays its own reviewed PR), no wallet yet (code or claim), the wallet isn't another read's,
  config = the preset (`paperConfigMismatch`; tp/slPercent ignored, the graded exit sets its own) and the record is fresh
  (`freshnessRefusal`: started_at, 0 trades, no open position, never reset). NexusLock `paperClaims`; first wins, never
  overwritten. Stored in LAB_STORE `pipeline:paperwallets:v1`; the scoreboard build fills `paperWallet` on its rows
  (`readsWithClaims`, code wins) → PAPER at the next build; paper run page, pulse and tape checker read it too.
  `GET /pipeline/paper-wallets` (public). **One-tap paper (borst 2026-12-04):** `PAPER_SETUPS` covers EVERY read with a
  house run (generic entries = `readPaperConfig(read)`, the house config exactly, link `deploy=read-paper-<read>`,
  `setupForDeploy`) + the three hand-made ones; a test pins each to `BRAIN_READS` and
  `registeredReadRefusal`. Every setup link and the Shelf's Clone to Paper load AND start the agent on paper in one tap
  (AgentView `startPaper`, `AgentPrefill.start`): one signature (`requireOwner`), PAPER only, never inverted, never
  over an open position (then it only loads). A visitor's run is their own: it moves no stage and is never judged. **Its judgment page (`app/lib/paperJudgePage.mjs`, `routes-judgesign.mjs`):** for a claimed
  read with no `PAPER_JUDGMENTS` entry, `GET /pipeline/judgment/:axis` renders the page from the claim (`RULES_TEMPLATE` =
  oi_div_reversal_4h's signed rules, test-pinned byte for byte) + its sha256; the owner signs `judgmentSignMessage` over
  that hash in the same /ops box (`POST …/sign`: page as served, Safe owner / OPS, < 30 trades, once, NexusLock
  `judgeSigs`, LAB_STORE `pipeline:judgsigs:v1`). The judge reads only the code entry: the watcher writes page,
  `signedResultsLine` and `judgmentEntry` into the repo. **Into git (step 5 of the daily watcher, `tools/pipeline/records.mjs`,
  rules `app/lib/pipelineRecordsWrite.mjs`):** copies claims + signed pages into the machine-written
  `app/lib/pipelineRecords.mjs` (`PAPER_WALLET_RECORDS`, `JUDGMENT_RECORDS`; never edit by hand, a test diffs it against
  the writer), `docs/research/paper-judgment-<read>.md` and `public/sitemap.xml`. It recovers every signature and
  re-renders every page itself; a mismatch is an issue, never a write; a page in git is never rewritten (the signed
  line is appended once). `readPipeline.mjs` (`CODED_READS`) and `paperJudge.mjs` (`CODED_JUDGMENTS`) merge the records;
  hand-written entries win. `pipelineRecords.test.mjs` re-checks every recorded signature. ~0.4 s brain CPU per tick for
  the 11 coins while that wallet is flat (full-history re-run, the same as the grader). Thresholds and risk params are read live each cycle. **An empty `config.symbols` = the brain
  evaluates nothing** (no "all" default).
- **Graded-exit contract** (`exitContract:"R_CONTRACT"`, `app/lib/gradedExit.mjs`): stop 1.2× H4 ATR-14, target 1.5×,
  168h. `gradedExitRefusal` refuses live configs other than REGISTERED_READ, and extra exit parts (exec at the top of
  `enterPosition`; lab-api 409 `graded_exit_refused`). **One-wallet live lift, BUILT DISARMED** (`app/lib/liveLift.mjs`,
  2026-11-08, build #3 of the live plan): worker var `GRADED_EXIT_LIVE_LIFT` ("0xWALLET@LEVEL_RECLAIM") is EMPTY in
  lab-api, exec and brain wrangler.toml (`liveLift.test.mjs` fails otherwise); a listed wallet is lifted only for the
  plan's exact config (`livePlanRefusal` / `LIVE_PLAN_LIMITS`: fixed-risk ≤ $10, 3×, margin ≤ $300, ≤ $30/day, ≤ 4/day,
  168h, main coins, no invert/ungraded gate). It passes `{ liveLift }` to `gradedExitRefusal`, `riskSizingRefusal` and
  `levelReclaimRefusal` (brain `deriveSignal` 5th arg); the Lab never decides it. A lifted wallet opens only the brain's
  read on a plan coin (`liftedSignalRefusal`, exec, before any read): no webhook, directive (its own size) or autocopy
  entry; autocopy on the config un-lifts it (2026-11-08). Arming = borst in person, its own PR.
- **Webhook (PRO):** `POST /agent/hook/:token` → `agent:webhook_signal:{addr}` (600s). **Strategy library:**
  `/agent/:a/strategies` + `/publish`; public board ranks by the author's GRADED record, never backtest.
- **Operator fields (PRO · same ARCHITECT/100M gate as momentum/mean-rev/DCA; all opt-in, default-OFF):**
  `config.maxPortfolioDeltaUsd` — exec sums signed notional across the account's live positions before any entry
  (`portfolioDeltaCheck`, exec `logic.mjs`) and REJECTS one that grows net directional exposure past the cap (a
  reducing trade always passes; LIVE reads `/v1/positions`, PAPER its own book; fail-OPEN only on a null read).
  `config.callbackUrl` (https) + `config.webhookSecret` (≥16c) → exec POSTs an HMAC-SHA256-signed body
  (`X-Nexus-Signature: sha256=…` + `X-Nexus-Event`) on ENTRY/DCA_ADD/PARTIAL_TP/CLOSE (CLOSE carries reason+pnl),
  within-tick + 1 retry, best-effort (`fireCallback`/`buildCallbackPayload`, exec; never blocks the trade lifecycle).
  Shape + PRO gate = `validateOperatorConfig` (lab-api `logic.mjs`) on all 3 config-write paths → 400 bad shape /
  402 `pro_operator_locked`. Surfaced in AgentView's OPERATOR card + the Bankr skill (`nexus-trading-labs/SKILL.md`).
- **Whole-strategy loads reset the experimental filters** (`EXPERIMENTAL_FILTERS_OFF` in `app/utils/agentPrefill.ts`,
  incl. `basisConfirm` and `exitContract`): presets, sweep rows, scoreboard Load, Proof Deploy, trader COPY, saved/copied
  strategies (`deployToAgent(..., { replaceFilters: true })`, applied by the receiver). Partial hand-offs keep filters.
- **Defaults** (borst 2027-01-01, `app/lib/defaultAgent.mjs`, tested): a new agent starts on **Quiet reclaim on paper**, its public run's exact config. Saved agents load
  whole and never change. `PLAIN_CONFIG` (types.ts) = the old default, unchanged: it fills what a style, preset, sweep row, saved / copied strategy or hand-off leaves out.
  Anything that picks another strategy goes through `stepOff` first, or it inherits a 168h house exit, three coins and a $1,000 day. The Basis × CVD preset wears
  "WEAK DATA FEED": `cvd:hist` is the last 100 trades once an hour.
- **Fixed-risk sizing** (`config.riskPerTradeUsd`, `app/lib/riskSizing.mjs`): notional = risk ÷ the trade's own graded
  stop %, so P&L ÷ risk = R. Graded exit + PAPER only, never with `volTargetPct` or DCA (`riskSizingRefusal`: exec
  before any read; lab-api 409 `risk_sizing_refused` on all 4 config paths). `capitalPerTrade` = the margin ceiling.
  exec reads the graded stop BEFORE sizing and stamps `sizing:"RISK"`, `risk_usd` (actual, after snap/cap) on the
  position + paper row (never the Supabase row). Replays book `tradeNotional` per trade (incl. the random baseline).
  Lab: the "FIXED RISK / TRADE" field shows under the graded-exit toggle; whole-strategy loads clear it.
This replaces the earlier paper-only notes for REGISTERED_READ (graded, snap and fork exits) and BASIS_FADE. Still paper-only: OI_DIV_4H, LEVEL_RECLAIM, the wide stop, fixed-risk sizing. Exec also refuses a stopped, inverted or unknown read live.
- Going live, the flat $1,000 daily loss default becomes min($1,000, 20% of free balance) in the go-live box (`scaledDailyLoss`), editable there. A direct API call keeps the limit it sends.
