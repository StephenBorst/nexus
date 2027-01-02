---
paths:
  - "workers/nexus-lab-api/{grad,minute,call,publish,regWatch,labWrite,thesisRegister}*.mjs"
  - "workers/nexus-lab-api/routes-{theses,thesisreg,verify,callstatus,callmeta,lab}*.mjs"
  - "app/pages/thesis/**"
  - "app/lib/call*.mjs"
  - "app/components/AwaitingFill.tsx"
  - "app/components/RiskRecordCard.tsx"
  - "app/lib/{entryAtMark,excursion,labCache,minuteGrade,recordRisk,registryEvent,lensRecord}.*"
---

# Calls: grading, permanence, plans, ledgers

- A published thesis is a call, graded from Orderly 1h candles (`tvhist:v2:{PERP}`, `gradeCandles.mjs`, contiguous
  pages; a call whose window isn't loaded is left out, never graded on a partial window). First touch; same candle =
  LOSS. A WIN pays the GEOMETRIC R from the levels (`callR`), never the stored `riskReward`. Wrong-side levels = INVALID.
  `GRADE_FLOOR_MS`: no grading of times before 2026.
- **Minute grading** (borst 2026-11-12, `docs/research/minute-grading.md`): calls published from `MINUTE_GRADE_FROM_MS`
  (2026-11-13T00:00Z, `app/lib/minuteGrade.mjs`) are graded by the SAME `gradeCall` on 1-minute bars (`cd.step = 60`;
  the time stop stays counted in hours). Forward-only, no `GRADE_V` bump. Archive `m1:{PERP}:{day}` (`minuteCandles.mjs`,
  no expiry, public `GET /candles/1m/:symbol/:day`; today's chunk carries `contigFrom` so finished days aren't re-read
every minute); open index `open1m:{wallet}:{id}` (`minuteIndex.mjs`, written at
  publish in `labWrite commit`, re-built by the hourly pass); grader `minuteGrader.mjs` on lab-api's `* * * * *` cron
  (re-grades only calls whose levels traded in minutes that are NEW or CHANGED vs the archive, never-stamped calls, or a
  due time stop: a re-read unchanged minute never re-triggers, since KV reads can be ~60 s stale) + a `full` sweep after
  the hourly pass; one run at a time (`LOCK_KEYS.minuteGrade`); each fill/grade alert once (`claimOnce`, a NexusLock lease
  never released). Field ownership on a minute call: the minute grader writes
  `GRADE_FIELDS`, the hourly pass `PLAN_FIELDS` only (`writePassFields`). The board counts its sealed stamp; `/verify`
  re-runs it on the archive (`orderly_1m_regrade`). Never grade on the websocket mark: the cards' "· CONFIRMING" hint
  (`provisionalTouch`) is display only. Hourly suites that build calls from `Date.now()` pin
  `_pinMinuteGradeFrom(Infinity)` (tests only; a test fails if app/ or workers/ code calls it).
- **What the lenses showed at the post (2026-11-14, `workers/nexus-lab-api/publishLens.mjs`):** like `publishMark`, a
  call's FIRST publish pins `publishLens` on its registry entry (a `SERVER_FIELDS` member): the smart-money 2× rule
  (`sm:consensus`) and the funding stretch (`intel:mispriced:v1`, else its last-good copy), via `marketSnapshot`; KV
  reads only inside `prepareSeal`, never blocks a publish; a snapshot older than 2 min is refused. Stats' **YOUR CALLS
  VS THE LENSES** (`LensRecordCard`, rules `app/lib/lensRecord.mjs`) splits graded calls with / against each lens;
  averages only at `LENS_MIN` 5 a side. **+ the market regime** (borst 2026-12-11, PR B, `regimeAtPublish`): `publishLens.regime`
  = {trend, vol, macro, rv, builtAt} from LAB_STORE `intel:regime:v1` only when built ≤ `REGIME_STALE_MS` before the post
  (unread label = null, a stale snapshot = none); frozen like the rest; a regime-only snapshot isn't counted by
  `lensRecord`. Nothing reads it yet (a later split of the trader's own record by regime). The trader's own record, not a grade of the lens.
- **The entry must trade:** filled at the post only if the entry is within 0.3% (`ENTRY_AT_MARK_PCT`, in
  `app/lib/entryAtMark.mjs`) of the server's `publishMark`, else inside the posting hour's range (calls without a mark);
  otherwise a resting order graded from its fill hour; never filled = PENDING. **The publish settles the fill** (borst 2027-01-01, `postFill` in
  entryAtMark.mjs, callLock.mjs): a call at the market is stored at the WORSE of its typed entry, the mark and the last trade (`publishMark.last`), the typed
  price kept as `publishMark.stated`; a first target already at or past that price = refused (saved private, reason said). No price read = `markUnread`, a
  resting order. New publishes only: no stored call moves, no `GRADE_V` bump. A sealed read publishes on the one mark its levels were built from. Stamps: `fillState` WORKING/OPEN,
  `filledAt`, `tp1HitAt`, `exitedAt`.
- **Published calls are permanent:** the first public save registers the call in `callreg:{addr}` (server clock,
  frozen copy). Every writer of `lab:{addr}` goes through `labWrite.mjs prepareSeal → commit` → `callLock.mjs
  sealTheses`. `SERVER_FIELDS` never come from a client. Owners may only append `updates` and set `lossReason`.
  `callowner:{id}` = first publisher. Publish refuses ungradeable levels and invalid splits. `DELETE` → 409. The hourly
  pass writes onto a fresh read, copying only `PASS_FIELDS`. A grading change that moves stored stamps bumps `GRADE_V`
  (or `PLAN_V`) in grading.mjs so the pass re-derives them once.
- **A call holds only the fields on the list** (borst 2027-01-02, `workers/nexus-lab-api/callFields.mjs`, tested): `withCleanSource` (labWrite prepareSeal) drops every other field on the way in, and /feed,
  `/lab/:a`, `/thesis/:w/:id`, the Holders Room and `/profile/:a` cut stored rows to it on the way out. It replaced a list of three bad names.
  A record is `theses` + `notes` (day → text), nothing beside them. **A new call field is added to `CALL_FIELDS` first, or it is silently not saved** (the test reads `ThesisTrade` and `FeedThesis`).
  Never spread a stored call into an answer: `cleanCall` it. `callreg:` holds a second copy of every published call, so a field taken out of stored data comes out of both keys.
- **Split exit:** `exitPlan:"SPLIT_50"` (half TP1, half TP2, both on the original stop); TP2 = TP1 grades as one target;
  TP2 short of TP1 = INVALID. Rules in `app/lib/callMath.mjs` (`splitPlan`, `callInvalidReason`, `callRR`).
  LATE_ENTRY flags only calls filled at the post. A copy keeps the source's split (`copiedExitPlan`, both Lab copy
  modals): TP2 without `exitPlan` grades TP1-only, a different trade (+2R vs +0.5R on TP1-then-stop).
- **Declared time stop** (borst 2026-11-06, `docs/research/engine-ab-time-stop-note-2026-11-06.md`): `timeStopH: N` (whole
  hours 1–168) frozen at publish like the split, graded by the shared `gradeCall` for ANY caller (`callMath timeStopPlan`;
  no wallet logic): no TP/SL by bar N's close ⇒ settle at that close, R = move ÷ risk, R > 0 WIN else LOSS, `exitReason:
  "TIME"` (server field, carried by the pass). Bar 0 = posting hour (at post) / fill hour (resting); TP/SL first in every
  bar; window in TIME; settles only once a later bar exists. Read only on calls published from `TIME_STOP_FROM_MS`
  (2026-11-06); refused with a split; on-chain as `#TIMESTOP_<N>H`; copies keep it (`copiedTimeStop`). Engine B's
  main track declares 4h; Track M declares none. No `GRADE_V` bump.
- **Declared plans v2** (borst 2026-11-16, `callMath.mjs` `PLANS_V2_FROM_MS`, forward-only, no `GRADE_V` bump; tests
  `workers/nexus-lab-api/gradePlansV2.test.mjs`): `exitPlan:"SPLIT_50_BE"` = half at TP1, then the runner's stop moves to
  the entry and trails `TRAIL_R` 1R behind the best 1-minute close since TP1 (closes before the bar; never loosens; trail
  checked before TP2; fills at the trail), closing at the trail or an optional TP2: WIN 0.5·R1 + 0.5·runner R ≥ 0,
  `exitReason` TRAIL / BE (logic.mjs `beRunner`); the open runner stamps `trailStop`. `fillWithinH: N` (1–168) = an
  entry not traded by post + N h is EXPIRED, and a BREAKOUT entry (publishMark between stop and entry) whose stop trades
  first is EXPIRED `STOP_FIRST` (`entryFill`); a limit is never voided that way. EXPIRED = `fillState`/`status` "EXPIRED"
  + `expiredAt`/`expiredReason`, NOT a grade (no `gradedOutcome`, counted in no record), `isSettled` (grading.mjs) drops
  it from the minute index, the owner gets one `call_expired` note. Minute trigger: a due window (`meta.fw`) and an open
  runner (`meta.be` + `meta.h`, any new bar). On-chain tags `#SPLIT_50_BE` / `#FILL_<N>H`, matched EXACTLY (a substring
  match would read `#SPLIT_50_BE` as `#SPLIT_50`). BE refuses a time stop. Thesis Engine: EXIT PLAN + ORDER EXPIRES
  pickers in Fine-tune (`quickCall.mjs` `EXIT_MODES`, `FILL_WINDOWS` 4/12/24); copies keep both (`copiedFillWindow`).
- **+0.5R reached** (2026-11-16, `callMath halfRLevel`, `HALF_R_FROM_MS` 06:00Z that day, forward-only): an OPEN call whose
  bar after the fill trades entry ± 0.5 × its own risk gets `halfRAt` (server field, kept once set) and ONE `call_halfr`
  note ("ETH LONG is +0.5R (105) · still open: graded at TP1 … or the stop …"), push topic `calls`. Never for TP1 ≤ +0.5R,
  never after TP1. Display + alert only: no stop or grade moves. The minute index carries `hr` until it's reached.
- **MAE / MFE in R** (borst 2026-11-16, rules `app/lib/excursion.mjs`, tested): how far a trade went against / for it
  while open, in its own R. Calls: the grader stamps `maeR` / `mfeR` (GRADE_FIELDS + SERVER_FIELDS, `callExcursion` in
  grading.mjs) from the bars after the fill bar to the exit bar, the exit bar only up to the call's own levels (stop 1R,
  the target it closed at); minute precision on minute-graded calls; forward-only (settled calls aren't re-graded). The
  call page prints a PATH line. Paper: `paperRun(…, { candles })` gives each closed trade `maeR` / `mfeR` from candle:hist
  after its entry hour (`paperExcursion`, risk = `sl_percent`); the paper run page's "Against / for" column, per trade,
  never summed. Display only: no rule tightens on it; a tighter rule found here is a new registered read.
- **Cards** re-read an open call every 30 s on its own page (`callPollMs`, stops once graded). They read R:R from the levels (`callRR`), show a position only once the entry trades (`callLifecycle.mjs`,
  `AwaitingFill.tsx`), and show NOT GRADED for INVALID. `/feed` carries resolution rows: filter them before treating rows as calls.
- **One call, one wallet:** the Lab device cache is per wallet (`app/lib/labCache.mjs`); copies held by other wallets
  are marked `duplicateOf` (`callDedupe.mjs`, `CALL_DEDUPE_LIVE="true"`), only on proof (house id or the registry
  event's sender); nothing is deleted. Every board/feed/grader skips marked copies.
- **Registry event** is read by its layout (indexed id + address), never a guessed signature hash
  (`app/lib/registryEvent.mjs`). `GET /wallets/onchain` = incremental KV index over the public Arbitrum RPC; the Feed
  shows the count only when `backfilled:true`.
- **Registration:** `/proxy/thesis-register` checks levels/split/notes and simulates before Bankr, dedupes via
  `thesisreg:pending:*` + the NexusLock lease (409 `in_flight`, 503 `lock_unavailable`). `POST /theses/index {txHash,
  walletAddress}` (keyless) builds the call from calldata (`#SPLIT_50` declared on-chain in notes).
- **On-chain → Lab watchdog** (borst 2026-11-16, `workers/nexus-lab-api/regWatch.mjs`, lab-api */5 cron): reads new
  ThesisRegistry logs on the public Arbitrum RPC; a registration still missing from its wallet's Lab record 5 min after it's
  first seen is indexed through `indexRegistration` (the /theses/index path, same proof + seal) and the owner is Telegrammed
  (`sendOwner`); refused / too old / unconfirmed after 12 runs = one alert; blind for 6 runs = one alert. Failed sends are
  kept and retried. State LAB_STORE `onchain:regwatch:v1`. A call left out past `INDEX_MAX_AGE_MS` (6h) can never be indexed.
  Logs are read from secret `ARBITRUM_RPC_URL` or `ARB_LOGS_RPC` (either; /wallets/onchain reads both) first, then the public
  endpoints (`PUBLIC_LOGS_RPCS`); a 429 backs off 0.5/1.5/4 s then tries the next endpoint (`makeLogsRpc`). An endpoint that refuses (token / archive / key, 401/403:
  publicnode without its free Allnodes token refuses getLogs past ~10 blocks) or caps getLogs ≤ 2,000 blocks is skipped for
  the next (`isProviderRefusal`, `PROVIDER_MIN_SPAN`). A range cap is read BEFORE the refusal words; only 401/403 skips first. A range cap no longer stops the others, every endpoint is tried at that size before the scanner halves
  (`e.range`); any other odd reply moves on to the next endpoint; and a final failure names EVERY endpoint's reply (`e.tried`,
  the token's path/query scrubbed), not just the last one. The alert keeps 480 chars of it. When neither variable reaches the worker (unset, a dashboard TEXT variable a deploy wiped, or not an https:// URL),
  the failure starts with that line (`ownRpcNote`, never the value; quotes around a pasted URL are cut) and
  `/wallets/onchain` carries `ownRpc: "in use" | "not in use"`. nexus-ledger-anchor also reads `ARBITRUM_RPC_URL` (anchor txs + gas
  balance: latest state only, no archive). 10k blocks a call, halving on a range refusal; a run that
  made progress isn't counted blind. `/wallets/onchain` reads through the same `makeLogsRpc` (one 300 ms wait, it runs in a
  request). The daily digest prints the watchdog's line (`watchdogLine`: reading / blind + last read, calls indexed late in 7 days).
- **Reads:** `GET /theses/leaderboard` (≥5 graded, net-positive R; an empty board is correct when nobody qualifies:
  check `/theses/process/:wallet` before debugging), `/theses/status/:wallet`, `/verify/:wallet/:id` (the grader
  re-run), `/theses/ledger` (+ chain; on-chain anchoring off). Fill/TP1 alerts go out from the pass that stamps them (hourly, or the minute grader).
- **Risk in R** (borst 2026-11-16, rules `app/lib/recordRisk.mjs`, tested): from the grader's record (`computeCallerStats`
  `a.resolved`, ordered by CLOSE time `closeAt`): profit factor (null = no loss yet, never infinite), max drawdown of the
  running R total, worst losing run, expectancy + 95% range (mean ± 1.96·sd/√n). Shown only from `RISK_MIN_CALLS` 20
  graded calls (else "N so far, M to go"); a range that includes zero says "not yet distinguishable from break-even". No
  Sharpe (calls aren't evenly spaced returns). Served as `risk` on `/theses/process/:w` and `/theses/leaderboard` rows;
  `RiskRecordCard.tsx` on trader profiles + Lab Analytics (`WalletRiskCard`), `riskBrief` on /proof caller rows.
- **Public only:** share cards, permalinks and `/verify` answer `isPublicCall` (public, not holders-only, not a
  copy) → else 404. The call page's HTML meta comes from `GET /thesis/:w/:id/meta` (stored call, current stamps only).
- Supabase `agent_trades`: RLS on, SELECT-only for anon; exec writes with `SUPABASE_SERVICE_KEY` (the only writer: if
  trades stop appearing, that secret is wrong; canary `supabase log failed`). `CREATE POLICY` doesn't enable RLS and
  policies are OR'd: verify, don't assume.
- Rows carry Orderly `entry_order_id` / `close_order_id`; "auditable insert REJECTED" in exec logs = investigate.
- `GET /agents/ledger` + chain (hash-chained in lab-api). **On-chain anchoring is OFF** (`ONCHAIN_ANCHOR_LIVE = "false"` in
  nexus-ledger-anchor + lab-api wrangler.toml; borst 2026-11-26 "keep it off, $0"): `NexusLedgerAnchor`
  `0x57a698df84a44F3dA3dac3E08CA455a55A4eff84` (dedicated signer, `ANCHOR_PRIVATE_KEY`) is deployed but posts nothing;
  never say "anchored on Arbitrum" in copy. The call-ledger hash has a fixed field list: changing it breaks the chain.
