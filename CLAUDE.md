# Nexus Trading Labs — Project Memory

The current rules. Dated history (how each rule came about, live reads, old numbers, retired designs) lives in
**`docs/history.md`**, a full copy of this file as it stood on 2026-10-26, same headings. Search it before
re-deriving anything; add new history there, not here.

## What this is
An **Orderly Network white-label perp DEX** (`dex-creator-template`) customized into **Nexus Trading Labs**. The base
DEX (markets, swap, vaults, portfolio, leaderboard, points, rewards) is the Orderly SDK, the commodity layer. The
product is what sits on top:
- **The Lab** (`app/pages/lab/index.tsx`, header `// THE LAB`): Market Intel, Nexus Thesis Engine, Agent, Copy Trades,
  Trade Log, Holders Room, Analytics.
- **Thesis Engine**: sizing, R:R, funding cost, live P&L, on-chain thesis registry. A published thesis = a graded call.
- **Agent**: PAPER (default, simulated) · ASSISTED (signals only) · AUTONOMOUS (real orders). Guardrails: daily-loss
  cap, max trades/day, kill switch, order-only keys (cannot withdraw).
- **Social**: Feed, trader profiles, copy trades, XMTP DMs (`app/pages/messages`, envelope `MessagesNavButton.tsx`,
  deep link `/messages?dm=0x…`).
- **/proof**: the public record of every strategy we run, on paper, wins and losses.

## Open testing (borst 2026-12-23) — wins over every older line in this file about reads
Page: `docs/research/open-testing-2026-12-23.md` (supersedes badge-bar-v2, pipeline-bars-freeze, the stage rules).
- **Retired for good, don't rebuild under another name:** stages (REGISTERED → PAPER), `failing` labels, promotion locks, the
  30-trade judge + verdicts, the badge bar / CLEARED, the daily stage watcher, new autopsies. Where a line below names one of
  these, or a file of theirs (`pipelineWatch`, `promotionLock(s)`, `badgeBar`, `paperVerdicts`, `pipelineHistory`, worker `paperJudge` /
  `badgeReplays`, Graveyard, Timeline, LeadCards, HowWeGrade, VerdictShare, SignalBoard), it is history: the code is gone.
- **Instead:** every strategy runs on paper in public and shows its whole record (trades, win rate beside the rate it needed, net,
  drawdown, days, % of random entries beaten). /proof = header → `ReadTable` → Runs (folded) → In shadow → reference folds → calls (rows from `/signals/story`'s `board`,
  `readTable.mjs`; the page works nothing out).
- **/proof's cards** (borst 2026-12-24, `heroStats` in `readTable.mjs`, tested): win rate (over the rate it needed) · expectancy in R (over the
  realized R:R, average win ÷ average loss) · net (over drawdown), then Copy, nothing else (borst 2027-01-01): trades · running, vs random and after slippage are in the opened
  row. One exception (`cardSortLine`): a reader who sorts the cards by Trades or Vs random sees that one stat as a quiet line. All after fees + funding, from the
  served board row; a one-sided record prints no R:R. "Win rate" sorts by the printed rate. /proof has one intro (its header); the table's own
  title shows only in the Lab's tab (`titled`).
- **Vs random counts separate bets** (borst 2026-12-26, `app/lib/separateBets.mjs`, tested): signals that fired together stay together. A strategy's whole set of
  signals is moved to every other time in the days it traded, same coins and sides; the number = the share of those tries it beat. One UTC day = one separate bet, however many
  coins; the count prints beside every percentage, and under `MIN_SEPARATE_BETS` 30 there is no percentage at all ("Too few"). Main-card new-data line only: `numbers.bets` {days, pct}.
  /proof's column, card line, note and the row's detail (`readBlock.recordLine`) all read `vsRandom()`, and so does EVERY other place that compares with random (borst 2026-12-26):
  the bell / Wire / Telegram row, the fade + lens line (`fadeGrade.mjs`, tier said in plain words), Ask Nexus (`vs_random` = the finished sentence), the weekly card, the In shadow cards and
  the wider-stop section. Longs and shorts apart = `bets.bySide` (`separateBetsBySide`). The older every-signal share is still served and stored where a signed page asks for it
  (`beatsRandomPct`, `random.*`, `beatPct`) and no screen file may read it (test-pinned). A week stored before `WEEKLY_V` 3 keeps its file; its old share isn't printed and the card says so.
- **The luck line** (borst 2026-12-25, `app/lib/luckLine.mjs`, tested; method `docs/research/luck-line.md`): one sentence over /proof's table: what the best of our
  strategies would show if all of them only broke even, beside what our best shows, and how often luck does that well. Worked out exactly (no simulation) from each
  strategy's own trade count, average win and average loss inside `/signals/story` (`luck`); never a typed number, never in the browser. It gates nothing.
- **Spot-perp carry, studied and parked** (borst 2026-12-25, `docs/research/spot-perp-carry-2026-12-25.md`, `tools/backtest/spotCarry.mjs`): against 4.3% for lending USDC,
  BTC, gold and NVDA are rejected. ETH as Orderly collateral made 6.7% left alone, 10.1% managed, in-sample, and the managing only held a bigger position. The ETH paper book is on hold.
  Funding "kinks" (0.5%+) never happened in 90 days in a market with a real book: don't re-pitch.
- **Post-only entries / exits, tested and closed** (borst 2026-12-25, `docs/research/post-only-maker-2026-12-25.md`): −2.5 to −8.6 bps a round trip against taking on BTC / ETH / SOL,
  +1.8 at the very best. No engine PR, no shadow logger. Reopen only if execution goes sub-second, on that page's bar (95% range above zero, neighbouring setups agree).
- **Smarter exits, tested and dropped** (borst 2026-12-27, `docs/research/exit-benchmarks-2026-12-27.md`, `tools/backtest/exitStudy.mjs`, tested): six ideas (target resting at Orderly, break-even
  stop, Orderly's trailing stop, half off early, closing a flat trade, closing on the opposite signal), 17 settings, against today's exit on the same 3,345 unseen trades after costs. None passed the
  bar; no shadow run, no switch in the app. Break-even at +1R gained on the unseen weeks and lost on the ones before: don't re-pitch it from half the data. Look again after about nine more weeks of
  signals, same file, same settings, same bar.
- **Every market is the ONE coin list** (borst 2026-12-25; wins over every older line here about the Crowd board, Crowd fee, Crowd vs top wallets,
  the market table's columns, tags, Gap, range bar, ☆ on a row and per-row Call / Bracket):
  - **One row, every width** (`MarketTable.tsx`, layout in CSS `.nx-mkt-*`, the Snapshot board's look, borst 2027-01-01): title + "updated" line, one toolbar, then ONE hairline card with no fill at every width
    (`.nx-page` rails from 1024px); uppercase mono column names; one full-width hairline a row and **no cell draws its own** (a divider stepped), every row the same height, the whole row one button.
    Coin (icon + ticker + ONE quiet pill: Divergent, else "4 news"; under it price, 24h) | Fee per 8h (a 4h / 1h tag; 12%+ a year = a faint tint of the PAYING side's colour behind the number, the
    sentence on hover; **nothing added to the row**; OI/Vol · 24h vol under every fee on a phone) | Top wallets S · L over a 2px split bar (no lean dot). Under 1080px, where Paper trades (the default sort) has no column, a non-zero count rides line 2 as "3 paper". 768px+ adds OI/Vol + 24h vol; 1080px+ a row is one line
    and adds Price, 24h %, Paper trades (a count badge) + Open bets. Never a button, a star or a grey strip in a row.
  - **Filters** (`marketFilters.mjs`, tested; compact pills `.nx-mkt-tab` on one row with the sort, a zero count muted): All · Watchlist · Smart wallets (2× rule) · High fee (12%/yr) · Divergent · High OI/Vol, live counts; an unread
    source = "—" and a line, never 0. `SortPill` + the column names sort.
  - **Divergent = a fee of 12%+ a year paid by one side while the top wallets (2× rule) sit on the other** (`crowdBoard.mjs`, tested): +0.01% per 8h is
    Orderly's base rate, never a crowd. The strict bar stays even when it keeps nothing. "Same side" is said in the sheet only.
  - **Coins listed only under a venue name** (SAMSUNG = `PERP_SAMSUNG_USDC_mythos`) are in it: `venue` on `/intel/table`, the same $30k floor, `symbol` =
    the real market. Kept OUT of `rows`, so the Hero Table and the Flow Map don't change. No Call and no Bracket on them (neither can use one yet).
  - **A tap opens the coin's sheet** (`CrowdSheet.tsx`, tested `crowdSheet.test.mjs`, loaded then): Trade · Bracket · Call + ☆ (the ONLY star), Summary (the range
    the coin's own last 30 days would make ordinary, never a target; the fee, its schedule and its percentile among the coin's own last 100 charges; open
    interest by venue; news) | Board (`FundingRead embedded`), and a link to the full coin panel. Closes by ×, Esc, outside or a pull down.
  - **Switching a board never moves the page** (borst 2026-12-29): no scroll call in `DeepBoard` / `BoardPills`; a screen is held under the pills and the
    Suspense sits inside it, so a short or loading board can't pull the page up. The pill row scrolls sideways only.
  - **Boards row** (borst 2026-12-31, `BOARD_PILL_ORDER`, tested): Every market · Snapshot · Macro · News; all four fit 360px without swiping.
  - **Macro = Calendar + What could move prices + Prediction bets in one board** (borst 2026-12-31; rules `macroBoard.mjs`, UI `MacroBoard.tsx`, tested; wins over older lines here that name those three, `EventsCalendar.tsx` or
    `CatalystBoard.tsx`): one list by day, an event on both feeds once, events past 45 days under Later; then the price bets (ending within 24h = folded; 0.3% or less, or 99.7% or more = left out and counted); then one line to
    Q Signals. **It never names a side:** the catalyst mapping's LONG / SHORT is an unmeasured rule, so it is dropped and `Trade BTC →` opens the ticket with none picked. `?lens=calendar` / `catalysts` / `forecast` land here;
    `?lens=qsignals` still opens Q Signals, and its Close goes back to Macro.
  - **The Lab's header row sticks from 1024px** (`.nx-lab-head`, `--nx-lab-stick`); phones and tablets get no second bar. Anything sticky inside the Lab adds that variable to its `top`.
  - The Crowd pill is gone. `?lens=crowd` / `funding` / `positioning` land here, biggest fee first (`feeFirst`); `&play=COIN` opens its sheet once.
  - **/markets wears the same row and opens the same sheet** (Orderly's own table, so the row is CSS only, `.nx-markets-shell`): our canvas, hairlines, mono
    numbers, star hidden. A tap opens `CoinSheet.tsx` (the one wiring of the sheet, both lists); a market with no row of ours (`marketRows.mjs`: table unread, or
    a venue's second copy of a coin) goes straight to Trade. Its ★ tab IS the Watchlist (`watchedSymbols`), in place of Orderly's favorites, which still fill
    Pro's own market menus. No floating ◆ there on a phone or tablet; one sits on the tab row. Orderly's header is held in CSS (it moved the list 222px, CLS 0.11).
    An SDK bump that renames a seam fails `marketRowsFullWidth.test.mjs`.
  - **The last sort and chip are kept on the device** (`nx_market_sort_v1`, `nx_market_chip_v1`; a link's own order wins), read before the first draw. A kept
    chip's list can be two rows (it moved the page 0.108), so the table holds a screen's height until the next tap. /markets keeps its last tab too
    (`nx_markets_tab_v1`): the SDK can only start on All, so it is handed that one tab first and the rest before the paint (`Mounted`, seams test-pinned).
  - **The next coin inside the sheet** (rules `coinSwipe.mjs`, tested): swipe the sheet's TOP sideways, `‹ HYPE` / `BNB ›` beside the grab bar, or ← →. Only
    the top listens (never the part that scrolls or a chart); the first 10px lock the gesture sideways or down; a phone's 24px edges stay its own back swipe.
    Order = the list as it stood when the sheet opened (/markets: the rows on screen), no wrap-around. The sheet never remounts, so its view stays.
  - **Market snapshot:** funding = one split bar, "25 longs / 5 shorts" (`breadthSplit`), no marks per market.
  - **Paper toasts:** two at most, the strategy's shared short name (`strategyNames.mjs`, same as the coin drawer), swipe either way or ×.
- **Two hand-set switches per read** in `app/lib/readPipeline.mjs`, each its own reviewed PR: `status` (`running` / `stopped`) and `live`
  (false for all; both pinned by `openTesting.test.mjs`). **`isLive` is the ONE gate** on the paid feed, the house caller, live-plan
  signing and every "Live now" claim; fails closed, no number opens it, and it arms no order (`GRADED_EXIT_LIVE_LIFT` stays
  empty). **Stopping one = `status: "stopped"`, nothing else** (2026-12-24, tested): the brain opens nothing new for it (`registeredReadRefusal`), the
  hourly setup job takes its house + wide runs off `agent:users` once flat, "Run on paper" stops offering it. Keep its house id: that is its record on /proof.
- **xs_regime_momo is STOPPED** (borst 2026-12-24, 0 trades): Orderly delisted WLD on 2026-12-23 and it needs all 11 coins or never fires. No 10-coin
  replacement. Every other 11-coin strategy skips WLD and trades the rest (`relative_reversal` needs 8 of 11); WLD stays in their stored configs
  and in coin_flip's frozen list on purpose: a changed config or rule is a new record. A read built on a coin group adds its line to `READ_GROUP_MIN`.
- **Unread-market alert** (borst 2026-12-24, rules `app/lib/unreadMarkets.mjs`, runner lab-api `unreadMarkets.mjs`, inside the owner's hourly job): a market a
  running strategy trades with no new `oi:hist` / `candle:hist` row for 12h = one Telegram alert naming who can't trade without it, and whether Orderly
  delisted it; again if it gets worse, and when it is back. A failed check is said, never "fine". It stops nothing by itself.
- The wire field `cleared: true` stays on the paid feed + the pulse headline: deployed readers check that name. It means live.
- **Words** (borst 2026-12-23, `tools/check-copy.mjs`, in CI + `yarn test`; wins over every older line here that quotes "graded" copy): on screens, cards,
  API notes and in the assistant, a call **settles** from public price ("closed calls", "result"), a read is **measured** ("not measured"), the exit is the
  **house exit**, a wallet has a **record**. No grade, verdict, judged, trustless, bots, CLEARED, TRADEABLE. Code names, wire fields and enums
  (`gradeCall`, `gradedOutcome`, `"GRADED"`, `fade_grade`) are unchanged. What must keep an old word (signed text, live-money refusals, the
  judgment records) is listed in that file with an exact count: it only shrinks. Some code reads copy back (`briefingHero.mjs`): grep before rewording.
- **Frozen history** (`signedPages.test.mjs`): `pipeline-stages.json` (a new read is NOT added), the signed pages. KV `pjudge:*` is
  dormant, nothing reads it. `app/lib/paperJudge.mjs` is only the table of signed judgment pages `records.mjs` needs.
- The daily job is records-only (`docs/routines/pipeline-watch.md`: `records.mjs` + broken-plumbing alerts). The study judges
  (stress, trend, calendar) still serve on `/proof/studies`; nothing records their verdicts into git by itself.
- Unchanged: `registeredAt`, fingerprints, prereg pages, the trade ledger, parity, tape checks, every live-money guard.

## Money map + revenue
- Broker fees → `borst.eth` `0x34dF…B45c` (Orderly-registered, don't churn). Subs/AI revenue → EOA
  `0x06cD9c281E6ab09906B46a10e059F2770EfdE49A` (`SUBSCRIPTION_RECEIVER`). **Treasury Safe**
  `0x4Fe2c01bbeFaFFa35706C994646a3F8493B1C733` (1/1, Arbitrum + Base, signer `0x53Ce…9D33`, = `NEXUS_TREASURY_ADDRESS`).
  Sweep the receivers → the Safe on a cadence.
- **x402 data (Bankr-hosted, priced in $NEXUS on Base):** `nexus-signals` (50k/req, `/signals`; the read's grade is live, read from `/intel/axis-backtest` on every call
  and carried as `grade` in every response; the listing and README state no grade as current (it moves; a static
  "NOISE" tripped Bankr's check 2026-11-27, test-pinned) and say "not a proven edge";
  **no strategy is on the sold list** (borst 2027-01-01: btc_lead_lag was losing on paper after costs and came off): `SOLD_READS` is empty in `app/lib/soldRead.mjs` + the handler, so `GET /signals/read/:axis` answers 404 `not_sold` and the feed is funding-fade with its live grade. Putting one on = its own PR in both, and it still sells nothing until `live: true`), `nexus-callers` (10k, `/theses/leaderboard`), `nexus-agents-live` (10k,
  `/agents/live`). Handler + config in `bankr-x402/`; changes go live only via `bankr x402 deploy <name>`. Payout = the
  DEPLOYER wallet (Bankr wallet `0xd9f7…b449`, 95% after Bankr's 5%) → sweep it to the Safe (a multisig can't be the
  deployer). Token-demand framing is internal analysis only, never public copy.
- **PRO** (`PAYMENTS_LIVE=true`): `POST /sub/verify {txHash,chain}` verifies one receipt and grants 30d PRO to the tx's
  `from` (spoof-proof, replay-guarded). USDC/Arbitrum $20 · $NEXUS/Base $15 (DexScreener-priced, 12% tolerance, fails
  closed). `walletIsPro` = paid `sub:{addr}` OR $NEXUS ≥ ARCHITECT (100M) on Base (fails closed). Config single source:
  `app/config/subscription.ts` (`PRO_FEATURES`, `PRO_AGENT_STRATEGIES`). PRO is a software subscription: NO revenue
  share / yield / dividends to holders, ever.
- **Server-enforced PRO gates:** MOMENTUM + MEAN_REVERSION agent modes (402 `pro_strategy_locked` on PUT /agent, PUT
  /config, bankr/activate), DCA (402 `pro_dca_locked`), operator delta-cap + callbacks (402 `pro_operator_locked`),
  webhooks, backtest/sweep/validate, hosted AI. Core modes stay free.
- **Owner revenue page `/ops/revenue`** (noindex, not in nav): `POST /ops/revenue {address, labAuth, refresh?}`
  (`routes-revenue.mjs` + `revenue.mjs`). Reads receivers, the Bankr wallet, borst.eth, the Safe and the NEAR Intents
  fee balance; moves nothing. Only a Lab-signed Safe owner or a wallet in `OPS_WALLETS`. Unreadable holding = "unread",
  never 0; a holding the parallel burst lost gets ONE retry on its own (`readRevenue`, 2026-11-14), and the digest names
  each still-unread one ("Unread: Bankr wallet $NEXUS on Base"). Flash + Orderly broker fees aren't on-chain readable.

## Hosted AI (`POST /ai/chat`, PRO)
- Wallet-signed, PRO-gated proxy with our key, prompt caching (`hostedCacheBreakpoints`: the proxy drops the client's
  marks and sets two, the stable prompt block + the question's last turn; the client sends the system as [prompt, live
  context], `systemBlocks` in anthropicTurn.mjs) and a **per-MODEL daily cap of QUESTIONS**
  (`ai:usage:{addr}:{model}:{date}`). Tiers (borst 2026-11-15, the current model of each family): Haiku 5.5 100 ·
  Sonnet 5.5 40 (default) · Opus 5.5 12 · Fable 5.2 5; the 4.x tiers and Fable 5.1 are retired (a stored old id falls
  back to the default). `resolveHostedModel`/`hostedCaps` (lab-api `logic.mjs`) whitelist the id; client mirror
  `HOSTED_TIERS` in `config/assistant.ts` (`logic.test.mjs` + `app/lib/hostedCopilot.test.mjs` fail if they disagree).
  Env per family: `HOSTED_CAP_HAIKU|SONNET|OPUS|FABLE`, `HOSTED_AI_DEFAULT_MODEL`.
- **One slot per question** (`takeHostedSlot`): the client sends `_q` (random, one per question); its first request takes
  the slot, its tool rounds ride on it (≤ `HOSTED_QUESTION_ROUNDS` 5 within 15 min, `ai:q:{addr}:{q}`, else 429
  `question_rounds`). No `_q` = one slot per request (the old rule).
- **What reaches our key** (`shapeHostedBody`, 2026-11-15): only model (whitelisted), max_tokens (server ceiling),
  system, messages, CUSTOM tools (name / description / input_schema; server tools such as web search / code execution
  dropped), tool_choice auto/none, stream, effort "low". Everything else (speed, fallbacks, mcp_servers, container, …)
  is dropped. Bodies over `HOSTED_BODY_MAX_BYTES` (200 KB) → 413 `too_long` before parsing. The copilot shows the
  proxy's `hint` (`errText`).
- The counter is read + bumped under a NexusLock lease (`LOCK_KEYS.aiUsage`): busy → 409, lock down → 503, nothing sent.
- **Spend path = Bankr LLM Gateway** (`AI_GATEWAY=bankr` in wrangler.toml + secret `BANKR_LLM_KEY`) →
  `https://llm.bankr.bot/v1/messages`, dot-notation ids mapped by `bankrGatewayModel` (`BANKR_MODEL_HAIKU|SONNET|OPUS|FABLE`;
  all four ids confirmed on Bankr's model list by borst, haiku-5.5 + fable-5.2 on 2026-11-15). Falls back to
  direct Anthropic (`ANTHROPIC_API_KEY`) if the key is absent. Revert = remove `AI_GATEWAY`. Credits at bankr.bot/llm.
- **Thinking tiers (all four):** `shapeHostedBody` sets effort `low` + a 4096 ceiling (`isThinkingModel` includes Haiku 5.5); the client reads text by block TYPE and sends thinking blocks back unchanged with their
  signature (`app/lib/anthropicTurn.mjs`, `createStreamAssembler`). BYOK users get the same handling.
- **Copilot** (`NexusAssistant.tsx`, `config/assistant.ts`, `config/assistantTools.ts`): BYOK keys stay in the browser.
  Hosted sign-in signs with the connected wallet's provider (`useLabWallet`, so WalletConnect / the Android app work;
  EVM only). Each question sends the last `HISTORY_MAX_MESSAGES` 20 (`trimHistory`); BYOK requests carry top-level
  `cache_control` (prompt caching on the user's key); a stream `error` event surfaces as a line (`streamErrorText`),
  never "(empty response)". Rules in `app/lib/anthropicTurn.mjs`.
  **Lab panels in chat (2026-11-15, `app/lib/copilotLab.mjs`):** `get_funding_venues` (/intel/funding-venues), `get_calendar`
  (/intel/calendar, UTC) and `get_book_risk`'s `desk` (the risk desk's `riskDesk()` from `useRiskDesk`, in the browser) are shaped
  by the panels' own rules; unread sources stay named. `get_watchlist` (2026-11-16) reads the Watching list (`readWatch`) +
  /intel/markets through `watchRow`, read only: chat never moves the "since your last look" baseline.
  `get_my_calls` (2026-11-16) reads `/theses/status/:wallet` through `callsForCopilot`: the grader's state in words, levels,
  live distance in R ("not a grade"), recent results with TIME / TRAIL / BE exits named.
  `get_signal_scoreboard` (2026-11-16, `scoreboardForCopilot`) adds the `tide` and each REGISTERED read's served stage + its
  new-data split per side vs a random entry on that side; the prompt's THE TIDE rule: judge a side against its random
  entry, never zero, and say both numbers.
  **Words (2026-11-16, `app/lib/copilotWords.test.mjs`):** every model-facing string is checked sentence by sentence: no
  "proven"/"provably"/"+EV"/"funding-edge"/"guaranteed", and "edge" only beside a denial, the grade, or the user's own record.
  **Grounded in the live terminal (borst 2026-12-05, Lab upgrade Phase 3; shapers `app/lib/copilotLive.mjs`, starters
  `app/lib/copilotStarters.mjs`, tested `copilotLive.test.mjs`):** new tools `get_regime` (/intel/regime: the line, each
  label with its rule + numbers + as_of, the next high-impact release, tag counts; zero tags = "no tagged sample yet"),
  `get_paper_run` (one read's own run: rule in words + rule page, served stage, record since registration, n of 30, open
  trade, last closes each with its own R, the regime at entry when tagged; no read = every run as a count; a read named
  by id or words from its label via `resolveRead`, ambiguous = asks) and `get_forecast_divergence` (crowd YES vs the
  coin's own history, widest gaps first). `get_agent_status` now hands over `agentForCopilot` (picked fields only:
  status, strategy, markets, position or why it sits out, guardrails vs caps + the rolling day window; never the raw
  config / state, so no secret, key or signature reaches a prompt, test-pinned). Every shaper prints markets by
  `coinLabel`, says unread vs empty apart and carries `as_of`. The system prompt's GROUNDING rule: every number from a
  tool or the context with when it was read, unread said, no targets / predicted direction / advice, no edge unless
  CLEARED, paper run and record named apart. Failed sources are unread, never cached, never "n/a". A history that can't be read is null. The context block carries the live regime line (`regimeContextLine`, one
  shared request, ≤ 1.5 s). Starters fit the screen AND the Lab tab (`startersFor(pathname, search)`). Tools run in the
  browser, so BYOK and hosted PRO read the same data through the same shapers. BYOK's fallback model list = the current
  family (opus / sonnet / haiku 5.5, fable 5.2; a key's own list replaces it once read).
  **Token readout:** each answer shows "N in (X% from cache) · M out" (`usageLine`, anthropicTurn.mjs; Anthropic paths only).
  Bounded tool loop (max 5), models listed live from the key, thesis drafts via localStorage `nexus_thesis_draft` →
  `/lab?tab=thesis` (bare ticker, not `PERP_`). Its prompt must not call PREDICTIVE an edge or suggest inverting a read.
  **Grades (2026-11-14, pinned by `app/lib/assistantGrades.test.mjs`):** `get_market_read` = the drawer's
  `/intel/market/:coin` (each lens + its grade line), the default for "read X for me". No tool hands the model a
  conviction verdict over ungraded inputs (`get_read` lists inputs with / against a side; `get_conviction` counts them
  and carries the plain fade's own grade from `/intel/fade-grade`); the prompt's GRADES rule forbids summing inputs.

## Stack
- React + Vite + react-router-dom, TypeScript. Orderly SDK (`@orderly.network/*`), `@xmtp/browser-sdk` v7, wagmi.
- Nav + global chrome: `app/utils/config.tsx` (top-nav order by href in `NAV_HREF_ORDER`). Lab storage:
  `app/hooks/useLabStorage.ts` (KV via lab-api). XMTP: `app/hooks/useXMTP.ts` (production), unread `app/utils/xmtpUnread.ts`.
- **Yarn 4**: `yarn add`, never `npm install` at the root (a root `package-lock.json` breaks CI install). Workers use npm.
  `.yarn/cache` is not tracked (2026-12-22: 1,973 unused zips, 1.18 GB, removed): Yarn 4 keeps its cache in the user folder.
  Only `.yarn/patches` belongs in git.

## Deployment
- **Repos:** prod = `StephenBorst/nexus` (fork of Orderly's `nexus-4421`, which deploys only to GitHub Pages). The
  `dex.orderly.network` config UI writes to Orderly's fork, NOT prod: make every config change in `public/config.js`.
  Don't sync the two repos.
- **Broker id** (borst 2026-12-25, `app/lib/brokerId.mjs`, tested): Orderly ties an account to one broker for good when it's created. `getBrokerId()` is the
  one place the app decides it: `public/config.js`, else `nexus_trading`. Never `demo` (Orderly's test broker) outside a local dev server.
- **Live app** = Cloudflare Pages project `nexus-trading-lab` (`trade.nexustradinglabs.com`, `nexus-trading-lab.pages.dev`),
  NO Git connection: deployed only by `.github/workflows/deploy.yml` (push to main, or `workflow_dispatch` "Build &
  Deploy to Cloudflare Pages"). deploy.yml runs tests, builds, `wrangler pages deploy build/client`, and redeploys
  **nexus-agent-exec, nexus-lab-api, nexus-agent-brain, nexus-carry-engine** from committed source: commit worker
  changes (a var set only in the dashboard is overwritten by wrangler.toml; secrets persist). nexus-ledger-anchor
  ships with it too.
- `wrangler pages deploy` compiles `./functions` from the repo root (the call-permalink Function).
- **PR previews** (borst 2026-12-18; guardrails pinned by `tools/prPreview.test.mjs`): pr-checks.yml's "Preview deploy"
  job takes the Bundle budget job's build (same command as deploy.yml, an artifact kept 1 day) and runs `wrangler pages
  deploy --branch=pr-<n>` → `https://pr-<n>.nexus-trading-lab.pages.dev` + ONE sticky PR comment (marker
  `<!-- nexus-pr-preview -->`) edited on each push. Same-repo PRs only (forks get no preview and no token); never
  `--branch=main`, never a worker; nothing from the PR's title / branch reaches a shell; a failed preview never fails
  the PR. Token `CF_PAGES_PREVIEW_TOKEN` (Pages-only, if set) else `CF_API_TOKEN`. A new push cancels the PR's older
  checks run (`pr-checks-<n>`). `pr-preview-cleanup.yml` deletes the PR's PREVIEW deployments on close. A preview is
  the production backend and mainnet: real money. lab-api's CORS answers `https://*.nexus-trading-lab.pages.dev`
  (`originAllowed`, shared.mjs; the key proxies use the same rule); before this, any pages.dev page got the prod
  origin back and every board read failed. Branch URLs 404'd before because nothing ever deployed a non-main branch.
- "pages build and deployment" runs = GitHub's own Pages workflow, not Cloudflare (Settings → Pages → Source: None stops them).
- A deploy run failing in ~21s is almost always a `yarn install` flake.
- **Build memory** (2026-12-25, `tools/buildMemory.test.mjs`): the build needs ~5.9 GB of heap at its peak (rendering chunks), so every workflow and `yarn build` allow 8192. "Reached heap limit" = that
  limit, not the runner (16 GB + swap).
- **Deploys queue in commit order** (2026-12-04, `concurrency: deploy-production`, cancel-in-progress false;
  `tools/deployConcurrency.test.mjs`): a queued run waits; GitHub keeps only the newest pending one.
- **If Actions runs stop:** trigger a `workflow_dispatch` first. "Actions has been disabled for this user." = an
  account-level flag (GitHub support, not repo settings; Oct 17–22 2026). Any other message → repo Settings → Actions.
  While runs are blocked, hold merges. After a merge, check a run started (cloud sessions can't read Actions settings).
  A commit that never got a check suite rides the next real change; never an empty commit or a close/reopen.
- **nexus-landing** (`StephenBorst/nexus-landing`, `landing.nexustradinglabs.com`) = a Workers static-assets deploy
  (`wrangler.jsonc`, `npx wrangler deploy` from the root, never `pages deploy`); its own deploy.yml ships every push to
  main. `.assetsignore` must keep excluding `.git`. `llms.txt` is ONE file kept identical in `public/llms.txt` and the
  landing: edit both.
- Cloud sessions reach `og.nexustradinglabs.com`; they can't reach the app/landing domains, Orderly, Quotient, MiroShark,
  Nordstern/0x or GeckoTerminal. Read deploy results in the Action log.

## Cloudflare Workers
- **nexus-lab-api** (`workers/nexus-lab-api`) → `og.nexustradinglabs.com` = `AGENT_API`. Crons: `17 * * * *` hourly jobs, `53 * * * *` the scoreboard rebuild alone,
  `0 */12`, and `* * * * *` = the minute grader + (every 5th minute) agent push alerts; it returns before the hourly jobs. Its `*.workers.dev` is NOT
  routed (404/1042): always use the custom domain. `GET /agent/:a` returns `state` wholesale.
  **Edge cache + CORS** (2026-12-22, `edgeFetch.mjs` + `edgeJsonCache.mjs`, tested): one stored copy answers every origin, so
  it carries no caller's header: a route's own `*` is kept, anything else is worked out per request + `Vary: Origin` (the
  landing and the app share a browser cache). Reads the landing draws (`/calls/pulse`, `/signals/story`) answer `*`;
  `story.bots` {total, open, unread} is the bot count: never hardcode it.
- **nexus-agent-exec**: 1-min cron, enters/monitors/closes. Stamps `ops:exec:heartbeat`; `GET /health`.
  **Two passes a minute** (borst 2026-12-26, Tier 1 PR F; `passes.mjs`, tested on the deployed worker in `passes.test.mjs`): `* * * * *` = live agents, then TWAP; `*/2` + `1-59/2` = the paper bots on
  their own run, own limits and price cache. The live run handles every wallet that isn't SURELY paper (`needsLivePass`: a real position, unsaved trade or stop to cancel keeps a paper config there; unread = live). The
  paper pass is claimed from NexusLock (`agentPaperPass`, never released): the paper schedule WAITS for a taken claim, then holds it 55 s; the live run never waits, takes it only when free 10 s in, after its
  own work, for 45 s (a new cron takes up to 15 min to start, and a paper record must not lose minutes). **Cloudflare starts each schedule at its own second of the minute** (about :40 for the live one): never let
  one run be turned away by another's claim, or it stays out for good (2026-12-26: 71 min, no pass missed). Lock down = the paper schedule still runs, the live run doesn't take over. Stamps, on /health and in the ops monitor: `paper` = the pass was done, by either run; `paper_schedule` = by its own schedule. A test of paper on the worker uses a paper cron.
- **nexus-agent-brain**: 5-min cron, writes `agent:signal:{addr}` and the hourly history series. Its price/OI delta is
  measured from `market:prev:{symbol}` only when that snapshot is ≤ 12 min old (`prevSnapshotUsable`, shared rule
  `app/lib/marketSnapshot.mjs`; lab-api's `/signals` rows and trend-regime OI use it too, rows carry `delta_fresh`);
  candles are fetched only when the last closed bar is missing (`candleFetchDue`); the heartbeat stamps completed runs only.
  When no market fires, `agent:signal.reason` carries the grouped sit-out reasons (`quietReason`, brain `logic.mjs`, 2026-11-13:
  "no signal · 11 of 11 markets: …", plus markets unread that tick), so "switched off" and "nothing qualified" differ.
  Shown (2026-11-14, `app/lib/quietLine.mjs`): the agent card's scanning box (AgentView, `last_signal`) and the paper run
  page while flat (`quiet` on `GET /signals/paper-run/:axis`), with the check's age; > 20 min old = "the brain may be down".
- **nexus-carry-engine**: sector-neutral funding-carry basket. Hourly = PAPER record; `*/5` = LIVE maker re-quote, a
  no-op unless `CARRY_LIVE=true`. KV `CARRY` = `b34f3af62cfe4bc2b5d03ce9c7b55868`. Reached on
  `https://nexus-carry-engine.stephenpatrick24.workers.dev` (`CARRY_API` in `app/pages/proof/CarrySleeve.tsx` and
  `app/config/assistantTools.ts`); no custom domain exists, don't "fix" it. **Live path is built, deployed DISARMED,
  owner-only:** don't set `CARRY_LIVE` or add key secrets. Guardrails: no key / `carry:kill` / unbalanced plan ⇒ no-op,
  per-order cap, POST_ONLY. Maker execution is mandatory (taker fees ≈ breakeven). Ops routes need header
  `x-carry-token` = secret `CARRY_ADMIN_TOKEN` (≥16 chars), FAIL CLOSED: no secret = 401 for everyone (`carryAuth.mjs`;
  it used to let everyone in, 2026-11-09). `carryBasket.mjs` is shared with `tools/backtest/relvalue4.mjs`. Read `README.md` before touching it.
  Its tests are split by concern; glob the dir.
  **Funding is per 8 hours everywhere past `snapshotFromFutures`** (2026-12-24): each market's rate is converted there by its OWN period
  (`/v1/public/info`, unknown = priced but not ranked, never 8h). **A market that leaves Orderly** keeps the last price seen (`markPx`), earns
  nothing while gone, and is closed at that price once exec's two witnesses hold for 10 min (`carryDelisted.test.mjs`): never mark a leg at its entry.
  **Paper record restarted 2026-12-24** (borst): a stored state from another `EPOCH` (index.js) is copied once to `carry:archive:{EPOCH}` (`GET /carry/archive`)
  before a new one starts; the old one is also in `docs/paper-archive/`. **No return figure for this sleeve, anywhere**: the backtest read every rate as 8h.
  **Two paper books since `EPOCH` 2026-12-25** (borst, `carryBooks.mjs`, frozen in `docs/research/carry-low-turnover.md`, tested `carryBooks.test.mjs`): `current` + `low-turnover`
  (a held coin is replaced only when another's funding is ≥ 2 bps per 8h better). Same coins, cost, snapshot, first tick and clock (01:00 UTC; "24h since the last" drifted). Each
  fails alone and has its own ops alert; an unreadable state stops a book, never restarts it. Permanent daily rows: `GET /carry/days?book=`; every fill records Orderly's real bid / ask,
  24h volume and open interest (`carryQuotes.mjs`, public socket, null when unread). Judged after 60 days on funding − costs; price P&L is noise at this size. /proof still shows `current` only.
  **A paper fill costs 1.5 bps** (borst 2026-12-24, `PAPER_COST_BPS` = `CARRY_MAKER_BPS`: 0 maker fee + 1.5 assumed slippage; it used to earn 0.1). Change it
  only with a record reset. Never quote RV-v4's backtest return anywhere: it reads every rate as 8h and hasn't been re-run.
- **nexus-ledger-anchor**: hourly anchor + `runMonitor` (Telegram ops alerts: signer gas, ledger drift >6h, brain down
  >15 min via `ops:brain:heartbeat`, exec down >10 min, lab-api scheduler down >15 min via `ops:labapi:beat:m1`).
  `GET /monitor-now` + `/anchor-now` need header `x-anchor-token` = secret `ANCHOR_TRIGGER_TOKEN` (16+ characters, fail closed, `manualTrigger.mjs`); the worker
  has no public address (`workers_dev` + `preview_urls` false, no route; test-pinned).
- **lab-api job heartbeats** (2026-11-16, `workers/nexus-lab-api/jobBeats.mjs`): the minute grader (every 5th minute), on-chain
  watchdog, paper tape check, paper judge, scoreboard rebuild and (2026-12-13) the macro release log each stamp `ops:labapi:beat:{job}` (NEXUS_AGENT, one key per
  job) after a run that finished; the daily digest's "Background jobs" line names any late one (`jobsLine`, own limits); a job marked `alert` (the macro log) also alerts hourly.
- **nexus-lab-alerts: RETIRED** (borst 2026-12-06): its every-minute cron was deleted in the Cloudflare dashboard
  (~00:25 MST, "No cron triggers configured"); the worker stays deployed but idle, and its source left this repo (recover
  it from git history, the commit before its removal PR). It wrote `lab:{addr}` outside the seal, graded on the mark,
  linked unproven wallets on `/start` and read up to 1000 lab records a minute. Don't re-add its trigger. Other legit CF
  apps: nexus-landing, orderly-proxy.
- **Owner digest + alerts (lab-api, borst 2026-11-14, rules `app/lib/opsDigest.mjs`, runner `opsDigest.mjs`):** hourly at :49
  on the minute cron (after the :47 judge). READS the stored scoreboard, each paper wallet's state/config/signal, tape,
  recorded judgment, parity (`parityEvents` + `paperParity`, as `/agent/:a/parity`), claims + judgment signatures, and
  once a day the receivers (`readRevenue`). Sends to `OPS_TELEGRAM_CHAT_ID` (lab-api wrangler.toml, the ops monitor's
  chat) via `TELEGRAM_TOKEN`: an ALERT when something changed that needs the owner (stage move, parity DRIFT /
  UNVERIFIABLE or clean again, verdict recorded, a new register / wire / sign item); the DIGEST once a day from 15:00 UTC
  (needs you · paper runs in R with tape, open trade or quiet reason, parity · stages · receivers not swept, tokens only).
  **Engine heartbeat** (borst 2026-11-16, rules `app/lib/engineBeat.mjs`): each engine row's last call from the pulse
  (`lastPostedAt`); no call in `ENGINE_QUIET_H` 48h = QUIET (never-posted = not started, never quiet; the in-house signal's own limit is 5 days, `QUIET_H`: its normal lulls reach 101h). The digest's "Engine
  callers" section lists each + the rule-checked wallets' line (once a day); an ALERT the run one goes quiet and when it
  posts again (`engineAlerts`, state `quietEngines`; no burst on the first run); /proof prints "quiet: no call in 48h+".
  The first run sends "digest is on". Writes only `ops:digest:state:v1` + `ops:digest:sent:{day}`; a failed send keeps
  the old state so the alert retries next run. Moves, signs and trades nothing.
  **After a verdict** (`verdictSteps`): a PASS lists the ordered path under "Needs you", marked done / next: sign the live
  plan → fund a NEW dedicated wallet → arm it (borst's own PR into `GRADED_EXIT_LIVE_LIFT`) → the $10 mechanics test
  (`/ops/preflight?wallet=`) → the written compare after 10 live trades. Plan signed + the lifted wallet are read live
  (`readPlanSigs`, `parseLiveLift`); FAIL = "Nothing goes live" + the gap question; RESET = a new dated rules page.
- **Live plan signing (borst 2026-11-14, `app/lib/livePlanSign.mjs`, `routes-plansign.mjs`):** the judgment's rule 8
  ("PASS: a written live plan may be signed") done with the owner wallet on `/ops/revenue` (Live plans box). Signs the
  sha256 of the plan page's text above `## Sign-off`, served from the GENERATED `app/lib/livePlanText.mjs` (after
  editing a plan page run `node tools/pipeline/livePlans.mjs --write`; `livePlanSign.test.mjs` fails otherwise). Refused
  until the read's `pjudge:{axis}` verdict is PASS (`not_licensed`), on another hash (`page_changed`) or twice; Safe
  owner / `OPS_WALLETS`, 5 min, NexusLock `planSigs`, LAB_STORE `pipeline:plansigs:v1`. The watcher's step 5
  (`nextPlanRecords`) appends the signed line under Sign-off once, after re-checking hash + signer. A plan is listed in
  `LIVE_PLANS`. Also refused unless the read is SERVED TRADEABLE / PAPER (`read_demoted`; unread board = 503) with no
  promotion lock (`promotion_locked`, Backwards moves under the watcher). **Signing ARMS NOTHING:** `GRADED_EXIT_LIVE_LIFT` stays empty (test-pinned); arming is borst's own PR.
- **Silent-error sweep (borst 2026-12-06):** a failure is never data. (1) Polymarket: forecasts, events and the
  catalyst board read gamma through `polymarketGamma.mjs readGamma` (a page counts only on 2xx + a list; failed pages
  counted): a failed read used to become an empty board cached 15 min ("no forecasts"). Now forecasts serve the last
  good board (`intel:forecasts:lastgood:v1`, 24h, `stale:true`) else `error` + `unread:["polymarket"]`; events /
  catalysts throw when every page failed and name missing pages in `unread` (not cached); the calendar marks
  `markets` unread; Ask Nexus says unread / stale. (2) Recorded series: the scoreboard build and parity events read
  through `strictRead.mjs readSeriesStrict` (absent = [], a failed get retried once then THROWN, corrupt = thrown):
  a KV hiccup used to drop a coin's series from the served board (stages could move) and read parity as DRIFT. A
  failed build keeps the last good board; `/agent/:a/parity` answers 503 `events_unread`; the judge records nothing
  for that read this run and carries on (`runPaperJudge` per read). **Funding is never judged as missing** (borst's
  ruling 2026-12-06, appended under Results on every paper-judgment page; the signed "judged without it and counted"
  stays above as signed): any judged trade with unread funding (series unread, or a hole over its hours) = PENDING,
  retried hourly for `FUNDING_RETRY_MS` 6h from the first otherwise-ready run (stored once in LAB_STORE
  `pfundwait:{read}`, its own prefix so `recordedVerdicts` never reads it); still unread = HELD (`heldFor:
  "funding_missing"`, nothing recorded, the owner digest's "Needs you" + one alert via `fundingHoldItems`); funding that
  reads later is judged as usual. Test fixtures carry a recorded 0% funding series.
  (3) Read-modify-write maps (sweep 2, 2026-12-06): `arena:operators`, paper claims, judgment + live-plan signatures,
  the sealed fire + dry logs and the regime month docs are read through `strictRead.mjs readJsonStrict` /
  `readSeriesStrict` (absent = empty; a failed get retried once then THROWN; corrupt = thrown). Each used to read a
  failure as `{}` / `[]` and write `{...that, new}` back: one KV hiccup on /ops replaced every stored signature or claim,
  wiped every (permanent) operator group, or let a duplicate sealed call post. Now 503 (`store_unread`,
  `operators_unread`, `log_unread`, `claims_unread`), nothing written; the scoreboard build fails on unread claims (the
  last good board serves: a claimed read can't drop to TRADEABLE and earn a false promotion lock); the regime job stamps
  nothing that run; paper counts / paper run / gap say unread instead of showing the house run as a claimed read's run.
- **Owner-only job links** (borst 2026-12-22, `workers/nexus-lab-api/opsTriggers.mjs`, tested): `GET /signals/deliver-now`
  (dry run too), `GET /theses/grade-now` and `/smart/refresh` need header `x-admin-token` = secret `FUNNEL_ADMIN_TOKEN`
  (fail closed, asked before any route). The cron calls the jobs directly and never goes through them. A new "run it now"
  link goes in `OPS_TRIGGERS`.
- **KV list() returns ≤ 1000 keys a page:** every `lab:*` reader in lab-api (grader passes, /feed, leaderboard, theses
  boards, call dedupe, the Holders Room) goes through `workers/nexus-lab-api/kvList.mjs listAllKeys` (2026-11-27;
  `kvList.test.mjs` fails on a single-page `list({ prefix: "lab:" })`).
- KV: brain/exec/lab-api agent routes share `NEXUS_AGENT` = `c3c0582ec71c4d049d0795872f39f033`; lab data = `LAB_STORE`.
  Agent keys: `agent:users|config|key|state|signal|pending|kill:{addr}`.
- **Recorded history is kept** (retention fix, borst 2026-12-22; `workers/nexus-lab-api/histArchive.mjs` + `historyLedger.mjs`,
  tested): the `*:hist:*` writers keep a rolling 2,200-row window (~91 days); lab-api at :35 (work every 6h, NexusLock
  `histArchive`) copies every series the scoreboard loads into quarter chunks `histarc:{hotKey}:{2026Q4}` that nothing
  trims (`histarc:manifest:v1` last). **Anything that grades, judges or trades a registered read reads through
  `historyReader(kv)`** (scoreboard, parityEvents, paperJudge, autopsy, rule check, the brain's registered reads: one
  history, or a cooldown chain drifts between brain and grader = false DRIFT); a missing / short chunk or a hole THROWS.
  "Last ~90 days" readers (percentiles, backtests, public routes) stay on the window. A coin or series added to the
  scoreboard joins `ARCHIVE_KEYS`. The build also re-checks every read's settled events against the last build (LAB_STORE
  `history:ledger:v1`, served as `history`, cache v42); a change = one owner alert. **Rebuild cost** (2026-12-22): the hourly
  run has its OWN cron = 15 min of CPU (on the minute cron it had 30 s, the likely cause of the Dec 21 stall); since 2026-12-24 nothing
  else builds it. The liquidation reads re-sorted the whole history per row (over half the build);
  now one pass (`growingMedian`, basisStack.mjs), so cost grows in line with history, not its square. The owner alert at
  5 min (`SLOW_BUILD_MS`) is clock time split into reading / grading, not CPU. **Never store settled grades to skip work:** the tripwire works
  because each build re-derives them from the rows, and grading is only ~6% of the build. Never cut history.
- Observability logs on in every wrangler.toml. "Agents down" is usually idle by design (`direction:NONE`): check the
  exec Triggers → View events before declaring an outage; ~2 ms CPU ticks are normal.

## Agent
- **Ownership:** `agent:state:{addr}` is written ONLY by exec. The brain writes ONLY `agent:signal:{addr}`. Kill = a
  dedicated `agent:kill:{addr}` (lab-api sets, exec consumes). lab-api GET merges the signal into the state response.
- **Every mutation** (`PUT /agent`, `PUT /agent/config`, `DELETE`, `kill`, `bankr/activate|mode`, `pending/:id/*`,
  `paper/reset`, `test-signal`, webhook enable/rotate/disable) needs `walletSig` = sign_message('nexus-trading-key-v1')
  in the JSON BODY, checked by `requireOwner`. Never via query string. Only `GET /agent/:a` (+ read routes) is public.
  A new mutation without `requireOwner` is a bug.
- **Keys:** AES-256-GCM at rest under `AGENT_ENC_KEY` (same value on lab-api + exec), `v1:<iv>:<ct>`. Bankr path:
  `seed = SHA-256(walletSigBytes)` → `bs58Encode(seed)`; never address-only. AUTONOMOUS needs `confirm:"GO LIVE"`.
- **Orderly signing:** `@noble/ed25519 signAsync` + `bs58` (not `crypto.subtle`), base64url signature, `orderly-key` =
  `ed25519:` + bs58(derived pubkey). GET = `application/x-www-form-urlencoded`, POST = JSON. POST `/v1/client/leverage`
  before each order. Step size/min notional from `/v1/public/info/{symbol}` (not `/futures`). `/trade` must check
  `orderResult.success`. Off-chain EIP-712: registration/AddOrderlyKey verifyingContract = the all-C sentinel
  `0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC`; withdraw passes `0x6F7a338F2aA472838dEFD3283eB360d4Dff5D203` in the body.
- **Qty:** snap with `parseFloat((steps*baseTick).toFixed(decimals))` (plain floor×tick → -1104); ceil one step if the
  value dips under min_notional; guard base_min. -1101 = margin too close to balance (keep a buffer;
  `capitalPerTrade ≈ floor(freeCollateral*0.6)`). Orderly position rows have no uPnL field: compute it.
- **Live-entry pause (owner, platform-wide):** `ops:halt:live` in `NEXUS_AGENT`, switched on `/ops/revenue`
  (`POST /ops/halt`, `routes-halt.mjs`; its own 5-min EVM signature from a Safe owner / `OPS_WALLETS`, replay-guarded
  by `ops:halt:log`; public `GET /ops/halt`). exec reads it once per tick (`app/lib/liveHalt.mjs`; unreadable = halted)
  and skips every non-PAPER entry right before `enterPosition`. Exits, kill, DCA ladders, PAPER and parity untouched;
  closes nothing. No auto thresholds: a breaker rule is a read, graded first.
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
- **Logged-out Holders Room** (2026-11-21; Quick Trade's guest panel left with Quick Trade, 2026-12-11, `app/components/GuestPanel.tsx`, `app/lib/guestPanels.test.mjs`):
  what the tab does + the next step instead of one line. Holders tiers read `TIER_THRESHOLDS` (Operator = the room,
  Architect = + PRO while held, Oracle = the badge, no extra access); "no yield, no revenue share" stays.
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
- **What a read still needs** (borst 2026-11-28, pipeline item #2; rules `app/lib/readChecklist.mjs`, tested), shown
  inside the read block below. No new source: the next stage's served `gates` (/intel/axis-backtest, numbers
  now vs bar, the checklist's own number-only titles) → the later stages' bars from `PIPELINE_RULES` ("checked at that
  stage") → the CLEARED stretch (30 closed paper trades from the judgment's count or /signals/paper-counts; after-fees
  average > 0 from `/signals/paper-judge/:axis`; ≥ `BADGE_BAR.beatPct`% of 300 random entries under it) + the failing
  label / a promotion lock. CLEARED (`isCleared`) is the only passed state; rows are ✓ ○ … ? in ink; a row that can't be
  measured says "needs N more closed trades". No comparative words (test-pinned) but ONE: the random check's title IS
  its bar in plain words ("beat 95% of random trades", "longs: beat 50% of random longs", "beat 90% of 300 random runs
  across the 30 paper trades"), its line the number now ("now 37%"); borst 2026-12-04, "same gate, just readable". The
  phrase is always bound to its number; the tests strip exactly "beat|did better than N% of" before the ban. The Shelf fetches a judgment only at
  30+ trades or Tradeable / Paper.
- **The read block** (borst 2026-11-28, "the congruency block"; rules `app/lib/readBlock.mjs`, UI + hook
  `app/components/ReadBlock.tsx`, tested `readBlock.test.mjs`): ONE component, ONE hook (`useReadBlock`) for a registered
  read's live stage + what it still needs + your run vs its own run. Compact on each Shelf card (head, next 2 open rows,
  "Show all", your run as counts + line; the card's chip = the block's stage word), full on `/proof/paper/:axis` (the page
  hands in its own count + judgment) and on the Agent tab (`showNone`: a strategy that isn't a registered read says "Not a
  registered read: no stage, no bars."). Stage = the SERVED pipeline row, never the watcher's snapshot; group =
  `boardGroupOf` (signalCard.mjs, the rule `boardGroups` sorts by), so CLEARED / lock / failing match the board. Your-run
  half hidden with no wallet. Output is plain data (`readBlock` → `blockView`). The old `ExecutionGapCard.tsx` and
  `ReadChecklist.tsx` are deleted (test-pinned). **The one-liner** (`blockLine`, 2026-11-29): the block in one plain
  sentence at its top, both sizes, a pure function of its rows: stage (+ "failing the 100-event check" / "locked after
  falling back a stage" from their own rows) → "Next: <first unmet row's title> (<its line>)" → "N requirements left
  before CLEARED"; CLEARED reads back its recorded numbers. No comparative words (test-pinned).
  **Congruency** (borst 2026-11-29, `app/lib/congruency.test.mjs`): ONE set of stage names (`STAGE_NAME`, `stageWordOf`,
  `hasFailingLabel` in readPipeline.mjs; no other copy, test-pinned) for /proof's board line + lead chips, the Shelf, the
  block, the graveyard and the timeline. "Failing" = the served 100-event label ONLY: a Registered read past 30 events
  without it says "N events · Still testing. Hasn't passed its first bar. Needs …" (pipeline-if-then.md "What we say",
  Nov 29 note). The Shelf lists reads in /proof's order (`boardReadOrder`, signalCard.mjs, with the board's paper verdicts
  + locks). The test runs one board + 300 seeded boards through every surface; any disagreement on stage, group,
  failing or order fails it.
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
- **Paper → live arming** (borst 2026-12-19, PR 2 "Paper-to-Live Hardening"; rules `app/lib/liveArming.mjs`, box
  `app/pages/lab/LiveArmingConfirm.tsx`, tests `liveArming.test.mjs`, `agentRequest.test.mjs`,
  `workers/nexus-lab-api/liveArmingRoutes.test.mjs`): going live opens ONE confirm step (daily loss limit, trades a day,
  margin × leverage, markets, how to KILL, no withdrawals) after one read of `/agent/:a/preflight` (pending kill, live
  pause, order worker; unread = blocked). PUT /agent + PUT /agent/config store an AUTONOMOUS config only with
  `confirm:"GO LIVE"` + `armingStamp` of exactly that config (`needsLiveConfirm`: paper → live, a stopped agent, or a
  live limit change; a live save with the same numbers needs none) and valid caps (`capsRefusal`); a pending kill 409s
  ANY activation (it used to delete the kill flag); Bankr activate / mode run the same check. exec gates entries with
  `entryCapBlocked` (a live config with a missing / invalid cap = held, `limits_invalid`; `dailyCapBlocked` compared
  against undefined and never blocked; the backtest still calls `dailyCapBlocked`). Agent requests go through
  `agentRequest` (20 s, no answer = "may have gone through", re-read); KILL has its own busy flag. After arming,
  `firstOrderLine` says whether the first live order is waiting / held / filled.
- **One wallet per Agent tab** (borst 2026-12-21; rules `app/lib/agentWalletScope.mjs`, tested): `AgentView` = `AgentPanel` keyed
  by the normalized Orderly address, so a switch or disconnect starts from zero; every agent read carries a wallet scope
  (`live()` asked before anything is applied or a hand-off consumed). The go-live box shows AND sends one frozen
  `goLiveSnapshot` (never the form behind it); `snapshotRefusal` compares its wallet with Orderly's address and the signing
  wallet's on open, on each render, on confirm and right before each request (they differ on an unsupported chain).
- **Agent signing on phones** (borst 2026-12-19, PR 3; rules `app/lib/agentSig.mjs`, tested `agentSig.test.mjs`):
  `getAgentSig(address, wallet)` signs 'nexus-trading-key-v1' through the CONNECTED wallet (`useLabWallet()`, as
  `signLabAuth` does), so WalletConnect / embedded wallets can Activate and KILL; the injected extension is only the
  fallback when no provider is passed. It used to read `window.ethereum` only ("No wallet found" on every phone over
  WalletConnect). Plain lines: connect / switch / EVM-only (a Solana account) / declined / no answer after 120 s (the
  button frees). Every call site passes the wallet and none touches `window.ethereum` (Arena keeps one address
  fallback), test-pinned. Server unchanged. The fixed message is still a forever-credential: moving agent actions to
  the auth v2 session is PR 4.
- **Agent on the 24h trading session** (borst 2026-12-20, auth v2 PR 4a; rules `app/lib/agentSession.mjs`, wrappers
  `agentAuthed` / `getAgentSession` / `endAllAgentSessions` in `app/pages/lab/agentKeys.ts`, tested `agentSession.test.mjs`):
  the Lab signs ONE trading session (tradingSession.mjs, 24h) per wallet a day, kept in localStorage
  (`nx_trading_session_v1:{addr}`, reused until 10 min before expiry) and sends it as `session` (NEVER beside walletSig:
  `pick_one_auth`) for paper activate, paper / assisted config saves, autocopy, deactivate, KILL, paper directives +
  cancel, strategies, webhook, paper reset, test signal, pending, TWAP cancel. A 401 `session_required` clears it and
  re-signs ONCE; 400 `v2_keys_off` stops with `SESSIONS_OFF_LINE` (4c, below).
  Settings
  (`/portfolio/setting`, `TradingSessionsCard.tsx`) shows this device's session + "End all trading sessions" (a fresh
  session → `POST /v2/session/end-all`, stored only once taken).
- **Old signature off (auth v2 PR 4c, borst 2026-12-23;** rules `v1Retire.mjs` + `revokedTrading.mjs`, tested
  `v1Retire4c.test.mjs`**):** the Lab never signs, sends or caches 'nexus-trading-key-v1' (pinned, `agentSig.test.mjs`;
  `signAgentMessage` has no default text). The block (`v1RetiredRefusal`) FAILS CLOSED: an unread `v1off:{addr}` (one
  retry) = 503 `v1_state_unread` for any v1 signature; sessions never wait on it. It and the leaked-wallet list also check
  the wallet a body NAMES (the trading routes hash the bytes without recovering, so a stray character got past) and the
  block reads `sig` on /balance + /positions. `v1KeyInUse`: any unread record, or a live agent on the old key even when
  flat, blocks a retire. Lab retire = `POST /v2/key/retire-old` (session + `key.retire-old` confirmation, Settings "Old
  signature", permanent): the old key's public half is on record (`user:{addr}`), so it is removed at Orderly (signed by the
  trading key), confirmed, then flagged; the old message is never signed again. Registering a trading key does it by itself
  ONLY when no `user:` record exists (one with a record may trade through Bankr chat, which stops working once off). The
  server still takes walletSig from every other wallet (the Bankr skill). KILL + DEACTIVATE (`isStopRequest`) take a valid
  session even with `AUTH_V2_KEYS` off, and so does TWAP cancel (borst 2026-12-23); starting a TWAP does not.
- **Trading key in Settings** (borst 2026-12-20, auth v2 PR 4b-2; rules `app/lib/tradingKey.mjs`, wrapper
  `app/pages/lab/tradingKeyClient.ts`, row `app/components/TradingKeyRow.tsx` loaded LAZILY by `TradingSessionsCard`,
  tested `tradingKey.test.mjs`): the card's "Trading key" row reads `GET /v2/key/:wallet` + the agent's `maxHoldHours`
  and offers Register / Rotate / Remove. Register = the 24h session → `/v2/key/begin` → `wallet_switchEthereumChain` to
  Arbitrum (0xa4b1; 4902 adds it; eth_chainId read back, a wallet that stayed put is refused) → `eth_signTypedData_v4` on
  the server's AddOrderlyKey → THEN `/auth/challenge` `key.register` (it lives 120 s) → `/v2/key/complete`. Remove = the
  session + `key.remove`, asked twice on screen; `agent_position_open` / `twap_active` worded. Expiry warning from
  max(3 days, max hold + 1 day) before expiry, printing BOTH dates in UTC ("New entries pause …, key expires …"); hold
  unread = says so, no pause date. A Solana wallet gets `SOLANA_LINE`, no button. Signs only via the connected provider
  (`injected: null`; no `window.ethereum`, test-pinned); asks only key.register / key.remove / key.retire-old; KILL stays on the session
  with no confirmation (pinned).
- **Going live on the session + trading key** (borst 2026-12-20, auth v2 PR 4b-3; rules `sendAgentLive` in
  `app/lib/agentSession.mjs`, wrapper `app/pages/lab/agentLive.ts` loaded ON DEMAND, key step `keyStepView` in
  tradingKey.mjs; tests `agentSession.test.mjs`, `agentSig.test.mjs`, `tradingKey.test.mjs`): ASSISTED / AUTONOMOUS
  activation, AUTONOMOUS config saves (Agent tab + the feed's autocopy) and live directives send `{session}`; a 401
  `challenge_required` gets ONE confirmation (`confirmAction`, actions `CONFIRM_ACTIONS` = key.register / key.remove / key.retire-old /
  agent.activate / agent.config / agent.mode, never KILL) sent beside the same session; a refused session re-signs once;
  `v2_keys_off` = a plain line, nothing live (4c removed the walletSig + browser key path). 409 `key_required` / `key_expired` opens the trading-key step: inside the go-live box (`LiveArmingConfirm`,
  now lazy) for AUTONOMOUS, the same box with `keyOnly` for ASSISTED; "Go live" stays off until the key reads active.
  The browser's Orderly key is no longer sent on the session path (the agent stores a pointer to `v2key`). TWAP start,
  backtest / sweep / validate, Simulate, Arena register and the creator claim ride the session (`agentAuthed`, live=false,
  `walletAddress` in the body); the Smart Money watchlist syncs only with a session already on this device
  (`readStoredSession`, never a prompt). agentKeys deletes any leftover `nexus_agent_sig_*`. **Key Remove** (lab-api
  `keyInUse.mjs`) also refuses 409 `agent_live` while an agent pointing at the key is on in a live mode, even flat, and
  `key_use_unread` when a record can't be read (it used to read a failed get as "free").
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
- **Kill order** (`nexus-agent-exec/killSwitch.mjs`, lab-api `routes-kill.mjs`): the route only sets
  `agent:kill:{addr}` (and puts the wallet back on `agent:users`); it never deletes the key or the list entry. Exec closes
  WITH the key, then stops + deletes it. **An unconfirmed close is tried every tick for good** (2026-12-26; it used to give up after 10 and delete the key): flag + key stay, owner + ops are told at try 10,
  then hourly. Only with NO key stored does it stop at once, record kept, both told.
- **No key, no close** (2026-12-26): a live close that can't be sent is never booked (`tradingKeyOf`). An open trade whose key is missing keeps its record; owner + ops are told after 2 minutes, then hourly.
- **exec deploys before lab-api** (deploy.yml, test-pinned): lab-api writes requests only exec acts on.
- **Tick order** (`processUser`, pinned by `nexus-agent-exec/tickOrder.test.mjs`): kill → active/config → webhook CLOSE →
  manage the open position → finish a DEACTIVATE → adopt a ghost → daily caps → entries. **Daily caps gate entries only** (fixed 2026-11-06:
  the cap check used to run first, so the day's last allowed trade went unmanaged until the 24h reset).
- **Circuit breakers** (borst 2026-12-13, PR 1 of the guardrails plan; rules `app/lib/agentGuardrails.mjs`, tested; UI
  `app/pages/lab/AgentBreakers.tsx` = the Agent tab's "Circuit breakers" fold): two OPT-IN risk breakers on a user's
  agent, every field optional, unset/0 = off, so a saved config behaves as before. `maxDailyLossR` = no new entries once
  the rolling day's closes reach −N R (exec's day from `last_reset`, NEVER UTC midnight; needs `riskPerTradeUsd`, the only
  sizing with a known R); `maxConsecutiveLosses` + `cooldownHours` = no new entries for H hours after N losing closes in
  a row (loss = whole-position P&L < 0; then the count restarts). lab-api checks bounds on the 3 body config paths (400
  `guardrail_invalid`); exec counts at every booked close (`guardAfterClose`: `daily_r`, `loss_streak`, `cooldown_*`,
  zero extra KV reads) and gates next to the daily caps (`evaluateAgentGuardrails`, entries only, every intent; pinned
  by tickOrder.test.mjs). Why it held = `state.last_skip` (`holdUpdate`: written once per hold, never per tick), said on
  "What your agent is doing" (`holdLine`, the same verdict) + blueprint line 4. Parity replays the same counters
  (`pauseWindows` + the pause exec recorded, `recordedPause`): misses read `LOSS_STREAK` / `DAILY_LOSS_R`, never DRIFT.
  House runs set none (test-pinned). They read closed trades only, never the market: **market filters (macro window,
  BTC trend, vol, funding exhaustion, weekends) are NOT breakers**; each is a read, graded by its own pre-registered
  study before any switch ships (PR 2), and brain/exec still import no regime (regime.test.mjs).
- **Reconcile:** exec reads the live position first; exchange flat ⇒ clear the stale record. On a read error it manages
  on cached data, never clears. An Orderly ERROR answer (`success:false`: rate limit, expired/removed key) is a read error,
  never "flat" (`exchangePositionQty` / `exchangePositionRows`, exec `logic.mjs`; fixed 2026-11-06).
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
  on paper since 2026-12-22**, no signed page needed: "Open Observatory" below); a new registration adds its read in the same PR (test-pinned). Config = `LEVEL_RECLAIM_PAPER_CONFIG` field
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
- **Exits** (`evaluateExit`, exec `logic.mjs`): SL → TIMEOUT → trail before TP; `takeProfits` ladder OVERRIDES
  `tpPercent` (`normTakeProfits`); DCA has its own monitor path. Exit vocabulary: `SL · TIMEOUT · TRAIL · BE · TP ·
  TP_PARTIAL · KILLED · WEBHOOK_CLOSE · NO_STOP · OUTSIDE · LIQUIDATED` (no "signal flip").
  **`DELISTED`** (borst 2026-12-22, `nexus-agent-exec/delisted.mjs`, tested on the deployed worker): a PAPER position in a
  market Orderly delisted closes at the last mark read, after 10 unbroken minutes of BOTH a strict 2xx `success:true` with no
  `data` on `/v1/public/futures/{symbol}` AND its absence from a whole `/v1/public/info` list. Any other answer (429, 5xx,
  timeout, challenge, short list) restarts the count. LIVE positions are never touched by it. The judge counts the trade as one
  of the 30 at that price; its exit tape check is NO_DATA (final after 3 days).
- **Live orders** (borst 2026-12-24; `nexus-agent-exec/liveOrder.mjs`, `backstop.mjs`, tested on the deployed worker against a failing
  Orderly in `liveExecution.test.mjs`). A new live order goes through `sendOrder`, never a bare POST (test-pinned; TWAP slices are the
  one exception left):
  - **No stop, no position.** Right after a live fill exec rests a reduce-only Orderly position stop (`POSITIONAL_TP_SL`, STOP_LOSS child,
    CLOSE_POSITION, mark trigger) at 1.5× the stop distance beyond the entry, and READS IT BACK. Not confirmed in 5 tries / 20 s = the
    position is closed at market in the same tick (`protectOrClose`, exit reason `NO_STOP`), kept in `state.live_incidents`, sent to the
    owner and the ops chat; an unconfirmed close is retried every tick (`pos.close_progress`). Adopted and DCA positions too: a DCA stop
    sits past the whole ladder (`dcaStopPct`). exec's own stop still closes first; targets stay exec's, not resting orders.
  - **One order a signal.** `client_order_id` = a hash of agent + strategy + market + side + the signal's own time. Orderly refuses a repeated
    id only while the first order is OPEN, so an entry also needs: the wallet lock, the id lock (`holdLease`, lab-api's NexusLock; FAILS
    CLOSED), state re-read under the lock, and Orderly read as flat with nothing resting (`entryBlock`; unread = no entry). A lost reply is
    looked up, never re-sent. `agent:entry:{addr}` is written before the POST so the next tick (or KILL) can finish it (`recoverEntry`).
  - **Booked = executed.** Size and price are Orderly's; a market order's unfilled part is cancelled. Exits are sized to
    what is open, reduce-only, and a close in several orders is booked once.
  - A stop the owner set holds Orderly's one slot per market + side: recorded `foreign`, never cancelled. A failed cancel queues in
    `state.backstop_cleanup` and blocks the next live entry there; KILL sweeps the queue before deleting the key.
  - **The stop is looked for again every 3 minutes** (borst 2026-12-24, `recheckStop`, `stopStillThere`): gone, or its leg switched off = put
    back or the position is closed (`NO_STOP`); an owner who moved it keeps it; it fired = one tick to read flat; an unread list is never
    "gone" (asked every tick, said once at 15 min). Stop placements keep 1.1 s apart: Orderly takes ONE `POST /v1/algo/order` a second.
  - **2 forced closes (`NO_STOP`) in 24h = the agent switches itself off**, once flat (`app/lib/autoPause.mjs`: `state.forced_closes`,
    `state.auto_pause`). Only its owner turns it on again; the count stays, so a third inside the day pauses it at once.
  - **TWAP is closed for everyone** (`TWAP_OPEN` false, `app/lib/twapGate.mjs`, borst 2026-12-26) until its slices use `sendOrder`; a running one is stopped by exec. Once open again it is
    still never beside a live agent: refused both ways round by lab-api, asked by exec before every slice (unread = no slice). An agent that is off never blocks one.
  - **A closed live trade is never lost** (`tradeLog.mjs`): a `reason` the table refuses is saved as `SL` with the real one in `strategy`, and every
    reader puts it back (`restoreReason`, `app/lib/tradeReason.mjs`; `/agents/ledger` serves the stored word, its hash covers it); a row
    the database didn't take waits in `state.unsaved_trades` and is sent again after asking whether it landed. A wallet stays on
    `agent:users` until it is saved. Optional SQL:
    `docs/runbooks/agent-trades-reason.sql`.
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
- **The wide stop** (borst signed 2026-12-11, #673; `docs/research/exit-wide-stop-prereg.md`, pinned above Results by
  `app/lib/exitWideStop.test.mjs`): `R_CONTRACT_WIDE` (rContract.mjs) = stop 2.0× H4 ATR-14, the same 1.5R and 168h, ONE
  variable. `exitContract:"R_CONTRACT_WIDE"`; `gradedContractOf(config)` (gradedExit.mjs, own keys only) is the one lookup
  exec, the replay walker (`exitLevelsAt`, so the random replays too) and axisbt `gradeEventExit` read. Live only for REGISTERED_READ, else paper, with NO
  lift: `gradedExitRefusal` refuses it live even with `liveLift`, `livePlanRefusal` takes `R_CONTRACT` exactly
  (`gradedExitWide.test.mjs`). The page's facts (start, fee, the 27 reads) live once in `app/lib/wideStop.mjs`.
  **Part 1 (build 2, `workers/nexus-lab-api/wideStopPart1.mjs`, served as `wideStop`, cache `axisbt:v36`):** each read's
  main-coin events from 2026-12-13 (or its registration) graded on BOTH stops by `gradeEventExit`, 2.5 bps each side; an
  event counts only when both closed it (pending / no levels / a hole in the window are counted apart, never 0); per
  contract n, mean R + mean net bps after fees, % of 300 random entries beaten (mean net bps, entries graded on that SAME
  contract, built per market from the start, only closed ones); paired mean(wide − house). No verdict word, decides
  nothing (`WIDE_PART1_LINE`). CPU grows with the days counted: ~0.6 s local at 102 days (`tools/perf/scoreboardCpu.mjs`,
  `WIDE_FROM_MS`). **The 27 wide runs (build 3):** `HOUSE_PAPER_WIDE_IDS` (housePaper.mjs, tag `nexus/house-paper-wide/v1/`,
  every read at signing incl. level_reclaim / oi_div_reversal_4h / session_momentum), config `housePaperWideConfig(read)` =
  `readPaperConfig(read)` + `exitContract:"R_CONTRACT_WIDE"`, nothing else; set up by the same hourly job
  (`ensureHousePaper`, `HOUSE_PAPER_RUNS`); `isHousePaper` covers both sets (403 `house_paper_readonly`, exec refuses
  non-PAPER); the tape checker covers them. Judged by `WIDE_JUDGMENTS` (paperJudge.mjs, the house runs' numbers, reset
  cut-off 2026-12-11, kept OUT of `judgmentsFor`/`PAPER_JUDGMENTS`) via `runPaperJudge(env, { wide: true })` at :47:
  recorded once in LAB_STORE `pjudgewide:<read>` (funding wait `pfundwaitwide:`), a PASS's random check replays the WIDE
  config; `GET /signals/paper-judge-wide/:read`. **On /proof (build 4):** `GET /signals/wide-stop/:read`
  (`routes-widestop.mjs`: the read's Part 1 row from the stored board + its wide run slim, each half unread on its own) →
  `WideStopSection.tsx` (words `app/lib/wideStopView.mjs`, ink, formats nothing, `useFeed` 5 min) under the house verdict
  on `/proof/paper/:axis` and compact in each /proof table row's detail (the row has it too). Numbers side by side, no comparative word (test-pinned), rule 4's line, "Nothing here combines them".
  Nothing else reads the wide runs (no Wire / bell / digest / headline / CLEARED).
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
  402 `pro_operator_locked`. Surfaced in AgentView's OPERATOR card + the Bankr skill (`docs/SKILL.md`).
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
- **Whole-strategy loads reset the experimental filters** (`EXPERIMENTAL_FILTERS_OFF` in `app/utils/agentPrefill.ts`,
  incl. `basisConfirm` and `exitContract`): presets, sweep rows, scoreboard Load, Proof Deploy, trader COPY, saved/copied
  strategies (`deployToAgent(..., { replaceFilters: true })`, applied by the receiver). Partial hand-offs keep filters.
- **Defaults** (borst 2027-01-01, `app/lib/defaultAgent.mjs`, tested): a new agent starts on **Quiet reclaim on paper**, its public run's exact config. Saved agents load
  whole and never change. `PLAIN_CONFIG` (types.ts) = the old default, unchanged: it fills what a style, preset, sweep row, saved / copied strategy or hand-off leaves out.
  Anything that picks another strategy goes through `stepOff` first, or it inherits a 168h house exit, three coins and a $1,000 day. The Basis × CVD preset wears
  "WEAK DATA FEED": `cvd:hist` is the last 100 trades once an hour.
- **Open Observatory** (borst 2026-12-22, `docs/research/open-observatory.md`, pinned to the code by
  `app/lib/openObservatory.test.mjs`): paper is wide open. Every read runs, nothing is stopped for losing, and starting a bot
  needs no signed registration, judgment page, promotion or overlap test (overlap = a family label). Still required of each
  bot: frozen rule + fingerprint + start time, no lookahead, real fees + funding, tape-checked fills, the whole record,
  break-even beside every win rate, a coin flip on the board. **One gate, unchanged: real orders, paid data and claims** (stage
  bars, badge bar, locks and CLEARED feed only that). Each bot's first 30 trades are still computed once, as data; the four
  recorded FAILs stay public. A new bot = its line in that page's table + `HOUSE_RUNS_OPEN` (paperJudge.mjs) + its house id.
  Where an older line here asks for a signed page before a PAPER run, this one wins.
- **The open board** (open observatory step 3, borst 2026-12-22; wins over every older line here about /proof's read table, lead
  cards, stage pills, the Hero Table's stage column and the boot layer's coins). Rows `app/lib/openBoard.mjs`, words + sorting
  `app/lib/openBoardView.mjs`, UI `app/components/OpenBoard.tsx` + lazy `OpenBoardDetail.tsx`; served as `board` on `/signals/story`.
  One row per engine: this week / 30 days / all time in dollars ($100 risked a trade, after fees + funding), "42% won · needed
  40%" (never one without the other), trades, what it holds. Rows add up to the families and the story (test-pinned).
  **No stage, lock, LEAD / TESTING word on a row or header**; the money gate (`ReadBlock`, unchanged) sits folded under "What
  real money would take". The recorded first 30s stay as plain data (`First30.tsx`), fails included. Order on /proof: story →
  families → board → first 30 → Research notes (folded). On /lab: status bar → `FamilyStrip` → `RunsBoard` (By engine; By coin =
  the Hero Table, `style` in place of stage) beside the Wire. An agreement card opens `/perp/PERP_X_USDC` and never picks a side.
- **The two yardstick bots** (rules `app/lib/yardstickBots.mjs`, ids `YARDSTICK_IDS`, tested `yardstickBots.test.mjs` +
  `workers/nexus-agent-brain/yardstick.test.mjs`): `coin_flip` (coin, side and hour from a fixed hash, so anyone can re-run it) and
  `family_agreement` (2+ different families on one coin + side; `OVERLAP_PAIRS` siblings count once, one count in
  `familyCount.mjs`). Same paper contract as every bot. PAPER only: not registered reads, no stage, first-30 verdict or CLEARED,
  and in no total, family or agreement. Their rule is part of the record: a change = a new bot with a new id.
- **Permanent trade ledger** (borst 2026-12-22, rules `app/lib/runLedger.mjs`, job `workers/nexus-lab-api/runLedger.mjs`,
  tested): every closed paper trade of every read's bot (own, claimed, house, wide), whole rows, in LAB_STORE
  `pledger:v1:{wallet}:{0000}` (500 a chunk, never trimmed; `pledger:manifest:v1` written last). lab-api at :44, before the :47
  judge, under NexusLock `runLedger`; reads exec's state, never writes it; rows that left the window unseen come back from exec's
  chain log (`arena:paper:log:*`, which carries the stop + target distances since this change). The paper run page, the
  counts and the judge read it only once a record is past 50 (`withFullRecord`; unread = the judge throws, the page shows
  the window). It also keeps people's own paper agents (`agent:users`, 200 a run),
  so `/paper-costs` (`paperCostsRead.mjs`) counts the whole record too. Repairs share 400 log reads a run; one that runs out
  waits whole for the next. Still on the last 50: parity.
- **Market story + engine families** (open observatory step 2, 2026-12-22; rules `app/lib/marketStory.mjs`, families
  `app/lib/engineFamilies.mjs`, tested `marketStory.test.mjs` + `routes-story.test.mjs`): `GET /signals/story`
  (`routes-story.mjs`, cache `signals:story:v1`, served stale-while-revalidate at 3 min) reads every bot's whole record
  (`withFullRecord`) and serves finished strings: longs and shorts, 7d beside 30d, in dollars, **a TOTAL across all bots with $100 risked per trade** (words `app/lib/storyWords.mjs`; never
  "per $100", which reads as an average) = 100 × (move −
  fees − recorded funding) ÷ the trade's own stop, summed over every bot's closed trades; BTC 4h from the stored regime.
  Break-even = average loss ÷ (average win + average loss) on the same trades, always beside the win rate. A trade whose
  stop or funding can't be read is left out and counted; an unread bot is named; > 2 unread = served, never stored.
  On /proof: the headline (`FeaturedLead`, the computed claim one line under it) + `FamilyRadar.tsx` (six families, one
  row each); on /lab: the status bar; both boot layers draw it. It REPLACED the stage counts line, the four header tiles and "Closest
  to 30-trade verdict" (the read table's Status pills carry the counts; the Wire still serves `pipeline`). Aggregate
  dollars are allowed here (borst 2026-12-22); one run's own page still prints no running dollar P&L.
  **Families don't overlap:** a new read's PR adds it to exactly one (test-pinned; a seventh family also moves `RADAR_ROWS`).
  **Agreement** (`independentFamilies`): 2+ distinct families open on one coin and side, never two reads that are an
  `OVERLAP_PAIRS` pair. A fact, never a signal; its own paper bot = step 3. Heights are held in labReserve.mjs.
- **Lab clean-up** (borst 2026-12-23, "simplify and clean up the lab"; no new views or bots): each fact has one home. The story
  bar shows on Runs and Proof only; Flow and every tool get the slim bar (`LabStatusBar slim`: the regime alone,
  `SLIM_BAR_MIN_H`, test-pinned). Agreement prints in its card only, not in the bar. The Thesis Engine opens on Quick Call: the
  "Pick a play" door (a one-tap draft of the ungraded fade, side included) and the recipe card are gone. The hidden
  `?deploy=` links run through ONE effect (`setupForDeploy`). Code only tests imported was deleted, so a name an older line here
  gives for the old board, Shelf, lead cards or tape strip may no longer exist: grep before relying on it.
- **One-row Lab, simple /proof** (borst 2026-12-22, #922; wins over every older line here about the Lab's Runs / Proof / Tools modes,
  its status bar or family strip, and /proof's open-board layout): the Lab has ONE tab row, Boards (home) · Flow · Smart · Call ·
  Auto, More = Copy · Log · Stats · Holders (`app/lib/labModes.mjs`), and no story block. `LabStatusBar`, `FamilyStrip` and
  `First30` are deleted. Runs folded into Proof: old `?tab=intel|runs|home|shelf` links land there (a phone goes to /proof), where a
  "Runs" fold holds `RunsBoard` + the Wire. **A Runs link that names a coin (`&market=` / `&play=`: price + market alerts) stays in
  the Lab on Boards**, or a phone drops the coin (test-pinned). Your open risk (`RiskDeskPanel`) tops Boards; nothing without a
  position. Call's log opens on ACTIVE. **/proof** = story → Runs (folded) → families → the read table (`ReadTable`) → In shadow →
  "Behind the table" (leads, vs random, paper wallets, `SignalBoard`). The open board (`OpenBoard`) lives in `RunsBoard` only.
  Screens say "measured"; stage bars, locks, CLEARED and the live-money gate are unchanged.
- **Paper record:** `state.paper_trades` keeps the last 50 rows (a window); the lifetime record is `state.paper_agg`,
  accrued once at close (`app/lib/paperStats.mjs`, shared by exec and the Lab). LIVE (Supabase) and PAPER never mix.
  `paper/reset` clears both and stamps `paper_reset_at`. **Paper P&L (`computePnl`) has NO fees and NO funding;**
  `GET /agent/:a/paper-costs` re-reads the retained rows with a taker fee on both legs + recorded funding
  (`app/lib/paperCosts.mjs`; fee = worker var `PAPER_TAKER_FEE_BPS` = 2.5, the account's rate (Gold tier); unset = 3 bps/side labelled "assumed"; a row with no
  recorded rate is counted missing, never free), shown as AFTER COSTS (`PaperCostLine`). Display only.
  **Funding by the market's own period** (borst 2026-12-23, `fundingByHour(rows, symbol)`, funding.mjs, tested): each `oi:hist` row the brain
  writes carries `fp`, the funding period in force (hours), so a later change by Orderly never reprices an old trade. Rows from before
  the stamp read `RECORDED_PERIODS` (from Orderly's settlement times; frozen, never add to it); an unknown period = funding unread, never 8h.
- **Parity** (`GET /agent/:a/parity`, `app/lib/paperParity.mjs`): pairs paper entries with the graded events, explains
  misses (busy incl. the OPEN position, daily caps on the wallet's own day via `lastReset`, another market won).
  Leftovers = DRIFT. The window starts where the record began (`parityWindowStart`: the later of `started_at`,
  stamped when activation creates the state, and `paper_reset_at`; a full 50-row ledger starts at its oldest row). An entry may pair with a same-market same-side event up to 3h BEFORE the window start (`PARITY_PRESTART_MS`, measurement change 2026-12-11: the house runs' first ticks at 01:21 took 01:00 events and read DRIFT); such an event is never counted or listed as a miss. A second entry on one read opened before exec's one-entry-per-read fix went live
  (`ONE_ENTRY_PER_READ_LIVE_MS`, 2026-10-30T17:14:41Z) is listed as explained (`PRE_FIX_REENTRY`); after it = DRIFT.
  Before calling DRIFT a brain bug, check the open position. **Known DRIFT cause (2026-10-29,
  `docs/research/price-spine-drift-2026-10-29.md`):** `priceByHour` rounds `oi:hist` rows to the nearest hour and the
  LAST row wins, so a row written minutes after the agent acted can rewrite that hour's price for the grader (Oct 28
  ETH LONG on all three wallets). Fixed 2026-10-30: the FIRST row in an hour wins, and the brain writes one `oi:hist`
  row per hour at the top of the hour (`oiSnapshotDue`, minute < 30). Both logged under "Measurement changes" in
  `docs/research/read-pipeline.md`.
- **One entry per read:** basis signals carry `sourceT` (the basis row's time, brain `signalSourceT`); exec takes a given
  symbol + side + `sourceT` once (`brainSignalKey`/`alreadyTradedSignal`, state `last_signal_key`). The 15-min cooldown
  counts from the exit as well as the entry (`closePosition` stamps `last_trade_time`).
- **Paper wallets:** graded-exit wallet `0x9A3012988d60D61b34660BE06a321F7BF7bCcB28` · 24h arm
  `0xa77ca113f39405b50617c2cc9ba5d6e3ced4a9a7` · nine-market 24h `0x325Da3ed024f533764407524918a847bCb3f95DE` · level_reclaim paper (fresh,
  2026-11-05, the hidden link) `0x95e26E980e300C34360933b849457F42c6Bd7622` · oi_div_reversal_4h paper (fresh, 2026-11-13
  19:35 UTC, the hidden link) `0xd446acE5934a0A337A9ee5F0D8ad37FdF8a1e2CD`.
  **btc_lead_lag** (borst 2026-11-27, option (a)): preset `BTC_LEAD_LAG_PAPER_CONFIG` (`app/lib/btcLeadLagPaper.mjs`) = its
  house run's config exactly (REGISTERED_READ, test-pinned to `housePaperConfig`), hidden link
  `/lab?tab=agent&deploy=btc-lead-lag-paper`, a `PAPER_SETUPS` entry; wallet `0x1F74…eEB` to be claimed on /ops. **The
  judgment follows the read's own wallet** (`judgmentsFor(claims)`, paperJudge.mjs): a read with a code or claimed wallet
  drops its house run's entry, so its claim drafts its own page; the house run keeps trading as data, unjudged and not
  shown as the run. The hourly judge reads the claims first and records nothing if they can't be read.
- **Paper tape check** (borst 2026-11-13, `docs/research/paper-tape.md`): every paper fill (entry + exit) is checked
  against Orderly's public 1-minute bar for its minute or the one before (`app/lib/paperTape.mjs`: ON_TAPE / NEAR ≤
  `TAPE_TOL_BPS` 10 / OFF / NO_TRADES / NO_DATA / AVERAGED for a DCA blended entry, `entry_avg` on paper rows / PENDING).
  Checker = lab-api `paperTape.mjs`, hourly at :41 on the minute cron: READS agent state, writes only `ptape:{wallet}` in
  LAB_STORE (the bar + its public source per fill, final). Served at `GET /agent/:a/tape`, on `/proof/paper/:axis`
  (Tape column + line, `paperRun(axis, state, tape)`) and Arena rows (`tape`, summed per operator). Paper exits stay
  market exits at the mark (no wick fills). **A bar is not a trade** (2026-12-25): Orderly's bars move in minutes with zero volume, so screens say "inside the range" / "the bars reached the level", never "traded". **Trigger check:** an SL/TP row with
  its level (`sl_percent` / `tp_percent`, exec stamps both, record only, pinned) also gets TRADED or MARK_ONLY (the exit
  fired on the mark, no bar reached the level). A fill > 3 days old Orderly refused on 3 runs = NO_DATA + reason.
  **Audit links + verify script** (borst 2026-11-26, the moat list): each tape mark on `/proof/paper/:axis` links the exact
  public Orderly request its check read (`entrySource` / `exitSource` on `paperRun` rows, + `slPct` / `tpPct`).
  `public/verify/paper-run.mjs` (served at `/verify/paper-run.mjs`, no deps, public reads only, fetches bars ONLY from
  `api-evm.orderly.org/tv/history`) re-judges every fill on Orderly's own bars (else on the bar the check kept, named),
  re-derives R, and checks a house wallet = its sha256 id. Its rule copies are pinned equal to paperTape / paperRun /
  housePaper by `verifyPaperRun.test.mjs`: change a rule there = change the script too.
- **Paper verdict receipt** (borst 2026-12-11, FAIL day #2; rules `app/lib/verdictCard.mjs`, route
  `workers/nexus-lab-api/routes-verdictshare.mjs`, buttons `app/components/VerdictShare.tsx`, tested): `GET /og/verdict/:read(.png)`
  + `GET /share/verdict/:read` (→ `/proof/paper/:read`) draw a RECORDED verdict from `pjudge:{read}` only (strict read:
  absent = "not judged yet", failed = UNREAD, claims nothing; registered reads only, else 404): the board's name, the
  verdict, the average after fees + funding with its parts (move · fees · funding, each signed as it hits the net), target
  / stop / time counts, parity + fill checks, judged / rules-signed dates. Ink only; a PASS states its random check as a
  number and never says CLEARED. The X post (`verdictShareText`) always fits 280 with the link. On the paper run's
  verdict block + the autopsy page, a tap only. The verify script (step 6, `checkVerdict`) re-derives the verdict from
  the judged prices + fees, ties each judged row to the run's own, takes funding as recorded (said).
- **30-trade paper judgment** (borst 2026-11-13, `docs/research/paper-judgment-level-reclaim.md`, signed; text above
  Results sha256-pinned): `app/lib/paperJudge.mjs` (`PAPER_JUDGMENTS`, `judgePaperRun`) judges the FIRST 30 closed trades
  from the record start: per trade net bps = move − 2.5 bps taker each side (frozen) − funding paid; mean (unrounded) > 0
  = PASS, ≤ 0 = FAIL. Prices from the tape: OFF = the worse of the paper price and the bar's nearest traded edge;
  NO_DATA/NO_TRADES = paper price, counted; PENDING waits. Parity (`paperParity`) over record start → 30th ENTRY + 10 min,
  read once settled: DRIFT/UNVERIFIABLE = HELD. A paper reset after signing = RESET (final). lab-api `paperJudge.mjs`
  hourly at :47 records PASS/FAIL/RESET ONCE in LAB_STORE `pjudge:{axis}` (the 30 trades as judged), never rewritten;
  `GET /signals/paper-judge/:axis`; the paper run page's verdict block. Licenses nothing automatic. **oi_div_reversal_4h** has the same rules
  (`paper-judgment-oi-div-reversal-4h.md`, drafted 2026-11-13 at 0 trades, a word-for-word copy, test-checked) with
  signed by borst 2026-11-13 (recorded under its Results; `signature: "signed"`). A new page starts `"pending"`: no PASS/FAIL
  is final until it is signed. Events for parity come
  from `parityEvents.mjs` (one copy with `GET /agent/:a/parity`).
- **FAIL-day drill** (borst 2026-12-05, `workers/nexus-lab-api/failDay.test.mjs`, words `app/lib/paperVerdicts.mjs`): the
  clear-day drill's twin. A recorded verdict (PASS / FAIL / RESET) is SAID everywhere, whatever the read's stage: before,
  a FAIL on a demoted read (level_reclaim, Registered + locked) or a house run (funding_basis_split) reached only the paper
  page + graveyard. `GET /signals/paper-verdicts` (paperJudge.mjs `recordedVerdicts`: every `pjudge:*`, slim, `unread`
  named; 503 if the store won't list) is the ONE source for the Wire, the bell, the watcher, `usePaperJudgments` (one
  request) and Ask Nexus (`get_paper_run` → `judgment`). Bell / Wire: a `read-judged-<axis>` row for 7 days
  (`VERDICT_NEWS_MS`), even on a failing read, dated by `judgedAt`; `pushPick(list, last)` sends a verdict recorded since
  the last push first ("a paper run was judged"). Watcher: snapshot `verdicts` (terminal, a changed record = an issue) +
  a record-only `verdict` change + timeline kind `judged` (filter "Verdicts", key still `cleared`). /proof table:
  `statusNote` leads "paper run judged FAIL". Owner digest: house-run verdicts too (`house: true`, verdict only); a FAIL's
  one step = the post-mortem `docs/research/postmortem-<read>.md`, done once listed in `app/lib/postmortems.mjs`; a
  verdict with every step done leaves "Needs you". Past its target a run reads "34 trades (the first 30 judged)"
  (`ofTarget`, paperRun.mjs), never "34 of 30". A FAIL ends nothing: stage, record and paper run carry on.
  **The four FAILs read together** (2026-12-18, `docs/research/fails-cross-read-2026-12-18.md`, beside the post-mortems of
  funding_basis_split, level_reclaim, oi_div_reversal_4h, confluence_follow): one falling market (0 UP days), longs lost
  in all four, the wide stop worse on all four, plumbing and costs clean. Synthesis only: nothing graded, nothing changed.
  **Pre-registration template** (2026-12-18, `docs/research/prereg-template.md`, SIGNED by borst 2026-12-18): a NEW read's
  page also states what each side is expected to EARN after fees + funding and its count-only cost hurdle, not only what
  it beats; `app/lib/preregTemplate.test.mjs` fails on a new `*-prereg.md` without it (the 41 older pages stay as signed).
- **Live fills on the tape + $10 preflight** (borst 2026-11-13): the tape checker also checks each exchange-confirmed live
  fill in `state.live_slip` (`liveLegs`, keys `l:{order_id}`, kind `live_<kind>`), counted APART from paper
  (`tapeView().live`, `liveTapeLine`). `GET /agent/:a/preflight` (`routes-preflight.mjs`, rule `app/lib/livePreflight.mjs`,
  public, read-only, never asks Orderly) = the house rules' step-0 test line by line: exec heartbeat, `ops:halt:live`, a
  pending kill, mode + key stored (yes/no), the lift (FAIL only for a live graded-exit config not listed / not the plan's;
  INFO otherwise), the backstop exec RECORDED (1.5× the stop, snapped away; see it on Orderly too), queued cancels, live
  fills on the tape, slippage. Page `/ops/preflight?wallet=` (noindex, not in the nav, re-reads every 15 s).
- lab-api needs `SUPABASE_URL` / `SUPABASE_ANON_KEY` for History reads.
- `test-signal` and the Force button are DEV/PAPER-only. Feed bridge: `PUBLISH_AGENT_FEED=true` (real trades only).
- Multi-strategy concurrency = one Orderly sub-account per strategy, after a proven edge (deferred).
- Bankr chat-deploy: `POST /agent/:a/bankr/activate|mode` (spec `docs/bankr-agent-spec.md`). Deposits go to the
  trading balance only; OmniVault is not available to external brokers, don't chase it.

## Backtest + replay (`workers/nexus-lab-api/backtest.mjs`)
- ONE engine: imports the deployed `deriveSignal` + `evaluateExit`/`computePnl`; `stepExit` and `entryAt` are shared by
  the per-market replay, the portfolio replay and the random baseline. `tools/backtest` imports it too.
- **Fills** (`stepExit`, measurement change 2026-10-31, `backtest.fill.test.mjs`): each exit fills at its own level
  (stop, target, trail, BE, TP slice); a bar that opens past it fills at the open (a gap); TIMEOUT closes at its bar's
  open. Never at the hour's extreme (the live exec closes at the market within a minute). Logged in `read-pipeline.md`.
- Routes (PRO, walletSig): `/agent/backtest`, `/agent/backtest/sweep`, `/agent/validate`; publish runs `revalidateStrategy`.
- **Data:** OI and flow (basis/cvd/sm/liq) come from our recorded hourly KV series, gated PER SYMBOL (≥14 days, ≥200
  samples; `loadOiHistForBacktest`, `loadFlowHistForBacktest`). Run the mature subset and name the excluded markets;
  `MIN_VALIDATE_SYMBOLS=2`. Replays are sized to recorded coverage.
- **Not simulated:** `respectRegime`, `respectSmartMoney`, `maxSignalAgeSec`, and `maxTradesPerDay` in the per-market
  replay (the portfolio replay does simulate caps). Surfaced via `backtestGateSupport()`.
- **Portfolio replay** (`runPortfolioBacktest`) = what the agent does (one position across the watchlist, the brain's
  single best signal, daily caps). Sweeps rank by portfolio net; walk-forward verdict stays per-market.
- **Random-entry baseline** (`randomEntryBaseline`, 300 seeded runs): BEATS_RANDOM ≥95 · LEANS_ABOVE ≥80 ·
  NOT_DISTINGUISHABLE · BELOW_RANDOM ≤5 · TOO_FEW <5. One ladder (`baselineVerdict`), exported and reused by axisbt.
  BELOW_RANDOM is never a licence to invert: an inverted rule is a new read, graded first.
- Labels from `app/lib/strategyLabel.mjs` (invert/gates named); the card prints TESTED AS.
- Don't curate the market list to the winners, and don't loosen fold math to make a verdict pass.

## Signal engine — the scoreboard
- **CPU budget:** the scoreboard's cold rebuild (hourly) runs each generator several times and sits near the Worker CPU
  limit (error 1102 seen 2026-11-08 right after batch 4). A new read's generator must slide its windows (O(n·window)),
  never re-scan from the start or redo per-coin work that doesn't depend on the coin; time it on the public series
  before registering. A faster body must fire identical events (kept-reference test, as for btc_lead_lag /
  funding_basis_split in explorerReads.test.mjs).
- **Built on a schedule, not in a request (2026-11-13, `scoreboardCache.mjs`):** its own hourly cron `SCOREBOARD_CRON` (:53; a branch of the
  minute cron until 2026-12-22) rebuilds the min-20 board via `buildAxisScorecard(env, min)` (index.js; the route's old body moved unchanged) and
  stores it for 2h + a 24h last-good copy. Check `[scoreboard] rebuilt in N ms` in the lab-api logs.
  **Crons only (borst 2026-12-24):** `serveScoreboard(kv, key)` takes no builder, so no request can start a rebuild (test-pinned): the
  served copy, else the last good one, else the last board of any cache version (`ANY_LAST_GOOD_KEY`, what a visitor sees right after a
  key bump), the last two marked `stale`; nothing stored = 503. `SCOREBOARD_CATCHUP_CRON` (:33, also hourly = 15 min of CPU) builds only if
  the :53 run was missed or the key changed (`catchupDue`). `?min=` is ignored: each new value used to start a full build in the request.
  After a key bump, routes that read the versioned key directly (pulse, wide stop, paid feed) wait for that first build, up to 40 min.
  **The build itself −69% CPU (8.3 → 2.6 s on the public series), output
  byte-identical:** per-build caches in axisbt.mjs ("One build, many passes": each coin's price/candle/funding maps, the
  BTC context, each read's events per coin, `atrPctH4At` per candle map + hour, the basis runs), and
  `basisExtremeSeries` (basisFade.mjs: the same nearest-rank threshold from a sliding sorted window, the decision rule
  shared with `basisExtremeSide`, pinned to the per-row loop in basisFade.test.mjs). `axisbt.memo.test.mjs` pins the
  whole scorecard equal with the caches on / off / warm (`_setBuildCaches`, tests only). No lookback or rule was cut: a
  faster body must fire identical events. Never shorten history to save CPU (that moves grades).
  **Order statistic, not a sort (2026-12-18, −18% local, 5.07 → 4.14 s median):** `basis_dev` re-sorted a week of
  deviations every hour (its trailing mean moves, so it can't slide like `basisExtremeSeries`); `basisDeviationSeries`
  (basisFade.mjs) picks the same nearest-rank value with `kthSmallest` (`app/lib/orderStat.mjs`), and explorerReads'
  `quantile` uses `quantileFloor`. Pinned equal to the per-row path / the old sort; the whole scoreboard output hashed
  identical before and after. The group contexts (basket, basis group) were already built ONCE per build and shared by
  the main card and the holdout line (`basketCtxOf` / `basisCtxOf` caches): no win there.
  **`h4Atr14Frac` in one pass (2026-12-18, ~4.7× a call, ~−7% scoreboard CPU, output hashed identical):** the ruler exec,
  the brain, the Lab and the grader size stops with. In-order input (every caller's) fills the 4h bars in one pass, the
  same float ops in the same order; anything else runs `h4Atr14FracReference`, the original body word for word.
  `atr.test.mjs` pins fast = reference with `Object.is` on 8000+ seeded tapes + every 81-hour window of a long one.
  **One window too (2026-12-19):** `h4Atr14FracAt(cbh, hour)` (atr.mjs) = the ruler at an hour of a recorded tape, for
  axisbt `atrPctH4At`, level_reclaim_tight and liquidation_flush_absorb; it reads a dense hour view kept per candle Map
  (WeakMap, rebuilt on a size change) through the same in-order body. explorerReads' private copy `h4AtrAtHour` /
  `denseHours` is RETIRED (kept verbatim only in explorerReads.test.mjs as a reference; the wave1 prereg page still names
  it, signed text, same measure). Scoreboard ~−5% local, output hashed identical.
- `GET /intel/axis-backtest` (`axisbt.mjs runScorecard`, cached; bump the `axisbt:vN` key when the payload changes) →
  /proof and the Feed SIGNALS tab. Forward returns, no lookahead, pooled across the recorded markets, half-vs-half
  stability, horizons 4/12/24h, R on a frozen contract (1.2×ATR stop, 1.5R, 168h).
  Tiers: PREDICTIVE > PROMISING > NOISE > ACCRUING (`INSUFFICIENT`). **PREDICTIVE grades a read, not a strategy, and is
  not an edge**: an edge = BEATS_RANDOM on its side.
- Each axis carries per-side splits, a bps `drift` baseline, a window-matched R `random` baseline, `exit` / `exit24h` /
  `exitGraded` lines for reads a preset trades (contracts in `app/lib/axisExits.mjs`, pinned to the presets by test),
  and `exitGraded.funding` (net of the funding paid while held, `heldFundingBps`; compare with its own `feesNetBps`,
  never the headline; informational, not part of the bar). `tide` = what a random long/short earned.
- **Reads:** basis (OKX spot-perp, `flow.mjs`), CVD, liq-flush, smart money, OI, book imbalance, RSI reset, vol regime
  (Deribit). Basis ≠ contango: basis is a signal, contango/backwardation is a conditioner. Recorded hourly as
  `basis:hist` / `cvd:hist` / `liq:hist` / `sm:hist` / `oi:hist` / `candle:hist` in `NEXUS_AGENT`.
  `spotcvd:hist` (spot-book CVD, same fold as `cvd:hist`, from 2026-11-05) is read ONLY by the registered `spot_absorb`
  (loaded into each scoreboard coin set as `spotCvdHist`; emptied for holdout coins on the main card like basis/CVD).
- **One rule, two users:** traded and graded rules live once in `app/lib/` (`basisFade.mjs`, `basisStack.mjs`,
  `gradedExit.mjs`, `funding.mjs`) and both the brain and the grader import them. Parity tests prove live gate ==
  graded read hour by hour. Same-hour semantics: the LAST row in an hour with a side wins (`sideAtHour`); the price
  spine (`priceByHour`) keeps the FIRST row in an hour. Coalesce
  option defaults per field (a spread of `undefined` over defaults silently disabled a signal once).
- **Basis-fade wiring:** `BASIS_FADE` + `basisConfirm` (OFF / CVD / SMART / LIQ). The brain reads the flow series only
  when a user opted in; stale (>3h) or under warmup ⇒ no signal, never a fallback to funding/OI. Zero-anchored basis is
  long-only in practice (OKX perp sits at a discount); the two-sided `basisAnchor:"MEAN"` path is staged behind brain
  var `BASIS_TWO_SIDED_LIVE` with a test that fails if it's set. Turning it on = a reviewed PR, only after it grades
  PREDICTIVE with both sides.
- **Presets ↔ scoreboard:** `AXIS_PRESET` maps an axis to the preset that trades its exact rule; `AXIS_PAUSED` hides a
  Load with the reason (basis_extreme, basis_x_cvd). Staged and off: `OCT15_BASIS_SMART_LIVE`, `BASIS_SIGNALS_LIVE`
  (`/signals/basis`). Every receipt on the /proof lead must be true of the exact preset its button loads.
- **Recorded universe** (`app/lib/recordedUniverse.mjs`): `RECORDED_COINS` (9) + `HOLDOUT_COINS` (8, ZEC NEAR SUI PUMP ENA
  ONDO INJ ZRO). The holdout is graded separately, never pooled into the main card, `/intel/evidence` or
  `/signals/basis`, and no preset/default/wallet lists it. `GET /intel/universe` = read-only liquidity report.
- **Read pipeline** (`docs/research/read-pipeline.md`, `app/lib/readPipeline.mjs`): REGISTERED → LEAD → EDGE → TRADEABLE →
  PAPER. **Nothing retires** (borst 2026-11-20, pipeline-if-then.md "Reads no longer retire"): the 100-event check
  (`failEvents`) is a `failing` label on the served row, set each build, never final; a failing read can't pass LEAD
  and never wears CLEARED. Archive = by hand only (`ARCHIVED_READS`, empty). **Stage bars FROZEN** (borst signed in session 2026-11-28,
  `docs/research/pipeline-bars-freeze.md`, text above Results sha256-pinned by `app/lib/pipelineBarsFreeze.test.mjs`, which
  also pins `PIPELINE_RULES`, `PAPER_MIN_TRADES`, `BADGE_BAR` runs / beatPct / minUsable / feeBps and `LOCK_RULE`): a
  changed bar = a new dated page signed on its own + the test pointed at it, never an edit. Registrations are frozen by fingerprint
  (`app/lib/readFingerprints.mjs`, events on seeded tapes, `workers/nexus-lab-api/readFingerprint.mjs`; test-pinned),
  not by a signature; signing stays for the badge bar. **Badge bar v2** (`docs/research/badge-bar-v2.md`, SIGNED by borst in session
  2026-11-20 at 90%, pinned above Results by `app/lib/badgeBar.test.mjs`; BUILT 2026-11-20): a recorded paper
  PASS earns CLEARED only if its 30 trades beat ≥ 90% of 300 matched random entries (same coin, side, window, graded
  exit, fees; stored once at judgment); live-plan signing needs CLEARED under it. Rules `app/lib/badgeBar.mjs` (`BADGE_BAR`
  numbers pinned to the page by `badgeBarRules.test.mjs`, `randomVerdict`, `beatsRandom`, `badgeLine`); replays
  `workers/nexus-lab-api/badgeReplays.mjs` (`randomEntryCheck`: mulberry32 20261120, entry hour uniform over record start →
  30th exit, the backtest's own `exitLevelsAt`/`openPosition`/`stepExit` on `candle:hist`, 2.5 bps each side, no funding on
  either side; judged side = `exactPriceNetBps` = move − fees; ≤ 10 redraws, < 250 usable = UNREAD; ~130 ms). The hourly
  judge stores it as `randomCheck` inside `pjudge:{axis}` with a PASS only, once. The judge's KV reads are strict (2026-12-17, #719): an unreadable `pjudge` / `pfundwait` skips that read for the hour (never re-judged over); an unreadable candle tape HOLDS the PASS (never stored UNREAD), noted in LAB_STORE `pbadgewait:{axis}` (house runs only) and listed + alerted once by the owner digest after two held runs (`badgeHoldItems`). `isCleared` (signalCard.mjs) requires
  it; `planSignRefusal` refuses `not_cleared`; the digest lists no live steps; the paper page + board row print
  `badgeLine` ("Didn't beat random entries on the same coins and side (N% of 300)"). Only out-of-sample events (after `registeredAt`) count; back-graded history never does. A changed rule
  = a new name + a new dated registration. Stage triggers = `docs/research/pipeline-if-then.md`, applied one PR per
  trigger from the SERVED stage. Registered reads: rsi_reset_deep, level_reclaim, oi_div_reversal, session_momentum,
  confluence_follow (from 2026-10-17); oi_div_reversal_4h and oi_coil_break (from 2026-10-28, their own prereg pages); batch 3
  (borst's go 2026-11-06, own prereg pages): `session_fade` (session_momentum's event traded the other way, a NEW read) and
  `level_reclaim_tight` (level_reclaim only when its H4 ATR ranks ≤ its own 30-day median) from 2026-11-08, `spot_absorb`
  (perp-led 4h move, spot the other way, OI flat → follow spot) from 2026-11-20; batch 4 (borst 2026-11-07):
  `btc_lead_lag` (BTC 1h move ≥ its own 30-day p90, an alt that moved < 0.75 of it follows BTC) from 2026-11-08, the
  first read on another coin's tape: the holdout line gets the main card's BTC set as CONTEXT only (`ctxSets` in
  axisbt `buildEvents`, never graded) and `funding_basis_split` (funding ≥ its 30-day p80 while the basis sits ≤ its
  30-day median → SHORT, mirror → LONG; 9 main coins, ARB/WLD have no basis) from 2026-11-08; lens read A
  (`docs/research/lens-reads-prereg.md`, signed by borst in session 2026-11-14): `smart_consensus_2x` (sm:hist row, lead
  ≥ 2, > the other, ≥ `CONSENSUS_RATIO` 2× it → follow; 24h) from 2026-11-15, the drawer's smart lens at its exact rule
  (the drawer prints its own oos count, `fadeGrade.mjs exactLine`); B forecast_divergence waits for 14 days of
  `forecast:hist:{COIN}` v2 rows (`forecastHist.mjs`, hourly from 2026-11-14, recording only, the deepest 6 price-target
  markets a coin + every market with a lean, ≤ 15000 rows; read-only `GET /intel/forecast-history/:coin`; axisbt/explorerReads
  must not read it, test-pinned). **v2 rows (borst 2026-12-18)** also keep what the board computed that hour (`kind`,
  `historyPct`, `gapPts`, `lean`, `divergent`, `v: 2`): v1 rows can't rebuild the crowd-vs-history rule (no question, and
  its 365-day base rate needs Orderly daily bars we don't record). B's count, `--hurdle` and its template page wait for
  14 days of v2 rows. Registered
  bodies live in `explorerReads.mjs`; unregistered drafts in `explorerDraftsB.mjs` (batch 2, `explorer-drafts-b.md`; tests
  fail if a draft is graded or axisbt imports it) and `explorerDrafts4.mjs` (batch 4, `explorer-drafts-4.md`: settled, A + D
  registered, B funding_settle_snap + C level_reclaim_weekly DROPPED; generators get axisbt's `ctx.btcCandles`;
  `powerCheck.mjs --batch=4`) and batch 5 = the two Bankr scanners, `scanner-reads-prereg.md`, **SIGNED by borst 2026-11-16 ("sign both"),
  registered from 2026-11-17T00:00Z**, bodies in `explorerReads.mjs` (`explorerDrafts5.mjs` now empty): `shelf_breakdown_short` (24h shelf untouched 12h, 1h close under it, 1h vol ≥ 1.5× 20-bar avg,
  07–21 UTC Mon–Fri, 4h trend DOWN, short-only; ~6 main-card events a month) and `bb_rsi_momentum` (1h close outside
  BB 20/2, RSI-14 > 60 / < 40, with the 4h trend vs EMA-20, no 3h-range burst > 2× the prior 24h; ~4 a day);
  `powerCheck.mjs --batch=5`; +57 ms a scoreboard pass on 19 coins, so watch `[scoreboard] rebuilt in N ms`; the breakout
  read never fires on the shared lookahead tape, so it has its own no-lookahead test; their calls post from the dedicated
  engine wallet `0xbce4…f432`, in `ENGINE_CALLER_ADDRESSES` since 2026-11-16; its key is held outside this repo).
  **Rule check** (borst 2026-11-16, `docs/research/scanner-rule-check.md`, rules `app/lib/ruleCheck.mjs`, route
  `GET /engines/rule-check/:wallet` routes-rulecheck.mjs, 10-min cache): for a wallet in `RULE_CHECKS` (test-pinned to
  engine wallets + registered reads), the scoreboard's own generators on its coins' `candle:hist` vs its public calls:
  POSTED (same coin + side, bar open → close + 2h, one call per setup) / SKIPPED / PENDING / OFF-RULE; unread tape =
  named, never a skip. Measurement only; /proof prints the line on the engine row. Never loosen the match to close a gap.
  **One-sided reads** (`one-sided-reads-prereg.md`, SIGNED by borst 2026-11-16, from 2026-11-17T00:00Z): `session_fade_short`
  and `oi_div_reversal_4h_long` = the parent's exact event on one side (found by reading outcomes, so counted forward only;
  overlap pairs with their parents). The registry runs each parent once per input series and shares it (`sharedRun`,
  explorerReads.mjs; session_momentum + session_fade too); each shared body names its rule in `.source`.
  `GET /agent/basis-history/:coin` = read-only basis:hist. A new registration also adds its read to `pipeline-stages.json`.
- **Batch 6** (borst 2026-11-30, `docs/research/explorer-drafts-6.md`, one `batch6-*-prereg.md` page a read): SETTLED.
  **Registered from 2026-12-01T00:00Z** (signed in session, "Register the two signed reads"; the rule bodies were public on
  main from 2026-11-30 at the counted settings): `oi_trend_confirm` (24h move ≥ its own 30-day p80, OI +3% over the same
  24h, funding ≤ p70 for a move up / ≥ p30 down → follow; 24h cooldown) and `or_squeeze_break` (UTC 00–04 opening range
  width ≤ its own 30-day p30, the first close outside it 04:00–19:59 → follow; one a day). Both in `OVERLAP_PAIRS`
  beside oi_coil_break, house paper runs, fingerprints, pages pinned (`batch6Reads.test.mjs`). The signed house-runs
  judgment page names 14 runs (`HOUSE_JUDGED_RUNS`, paperJudge.mjs) and can't grow, so their two house runs (started
  2026-12-03T20:17:21Z) have their own page, `paper-judgment-house-runs-batch6.md` (SIGNED by borst 2026-12-03, pinned
  above Results by `paperJudgeBatch6.test.mjs`): the same rules word for word, rule 3's cut-off 2026-12-03
  (`HOUSE_JUDGED_RUNS_B6`). A later house run needs its own signed page the same way. Killed: eth_lead_lag, alt_solo_spike_fade,
  volume_climax_fade, funding_flip (pages kept, "KILLED"). `explorerDrafts6.mjs` is empty. The scoreboard's hourly cron has 15 min of CPU (no `limits` set). A registration adds its read
  to pipeline-stages.json AND its `first` event to the generated pipelineHistory.mjs through `timelineEvents` /
  `appendHistory` / `historyModule` (the timeline replays to the snapshot, test-pinned).
- **Batch 10 · relative_reversal: REGISTERED** (signed by borst in session 2026-12-18, "Signed as written"; counts from
  2026-12-19T00:00Z; `docs/research/batch10-relative-reversal-prereg.md` pinned above Results by
  `workers/nexus-lab-api/relativeReversal.test.mjs`; body `relativeReversal.mjs`, `explorerDrafts10.mjs` now empty): a coin's
  24h move minus the 11 main-card coins' median 24h move (`basketContext`, `BASKET_COINS`), ranked in its own prior 30 days:
  ≤ p3 → LONG, ≥ p97 → SHORT, 24h cooldown; traded OUTRIGHT on the frozen contract (the page's beta caveat). **One basket,
  three users:** axisbt `buildEvents` builds it from the graded + context sets (main-card coins only, first of each wins)
  and hands it ONLY to a basket read (`BASKET_GENS`; every other read gets BTC's context object as before); the holdout
  line's `ctxSets` = the main card's 11 (index.js), so a holdout coin is measured against them and never joins; the brain
  loads the 11 for this read whatever the run watches (`coinsFor`), sits out if any is unread / missing ("all 11 or
  none"), and builds the median with `asOf`: an hour counts only once FINAL (every coin with its row 24h earlier has this
  hour's row, or h + `OI_ROW_FINAL_MS` 30 min, the brain's oi:hist write window), so it never fires on a 10-coin median the
  scoreboard won't grade (the test shows the naive way does); parity (`parityEvents`) reads the same 11. Fingerprinted on
  tape set 3 (`TAPES3_SHA256`: set 1 + the basket). `OVERLAP_PAIRS` × oi_div_reversal, × oi_div_reversal_4h only (borst:
  btc_lead_lag / session_momentum unpaired). **House run WIRED** (borst signed its own judgment page 2026-12-18, "Signed as
  written", recorded under Results): `docs/research/paper-judgment-house-run-relative-reversal.md` (the oi_coil_break_v2
  page's rules word for word, rule 3's cut-off 2026-12-18; pinned by `app/lib/paperJudgeRelativeReversal.test.mjs`), house
  id `0xc1fa…2282` in `HOUSE_PAPER_IDS`, its `PAPER_JUDGMENTS` entry (`HOUSE_JUDGMENT_DOC_RELATIVE_REVERSAL`), skip line
  gone. Starts at 0 trades at the first hourly setup job after deploy; the stamped record start is appended in its own PR.
- **Batch 11 · basis_relative_fade: REGISTERED** (signed by borst 2026-12-18, PR #764, no overlap pair (not with
  funding_basis_split); counts from 2026-12-19T00:00Z; `docs/research/batch11-basis-relative-fade-prereg.md` pinned above
  Results by `workers/nexus-lab-api/basisRelativeFade.test.mjs`; body `basisRelativeFade.mjs`, moved unchanged from
  `explorerDrafts11.mjs`, which keeps only the two skipped drafts): a coin's OKX basis minus the median basis of the NINE
  main-card coins that carry one (`BASIS_GROUP_COINS` = RECORDED_COINS, ≥ 7 of them; ARB / WLD have no basis and can't join
  without a new registration), ranked in its own prior 30 days, ≤ p3 → LONG, ≥ p97 → SHORT, 24h cooldown, traded outright.
  Same three users as relative_reversal's basket: axisbt (`BASIS_GENS`, `basisCtxOf`, main card + the holdout line's
  ctxSets), the brain (`coinsFor` loads the nine, "all 9 or none", reason "9-coin basis group not loaded / history read
  failed") and parity. **The brain reads a basis hour only once CLOSED** (`BASIS_ROW_FINAL_MS`, h + 30 min, for the group
  AND the coin): a basis hour takes its LAST row, so unlike oi:hist (first row wins) an early read could change; entries
  land ~:30 instead of ~:20. Fingerprinted on tape set 3 (+ `basisGroup` in its ctx, tapes unchanged). +~0.3 s local
  scoreboard CPU. House run on since 2026-12-22 (Open Observatory).
- **Batch 12 · range_z_fade: REGISTERED, paper only** (signed by borst in session 2026-12-22, counts from 2026-12-23T00:00Z;
  `docs/research/batch12-range-z-fade-prereg.md`, pinned above Results by `workers/nexus-lab-api/rangeZFade.test.mjs`; body
  `rangeZFade.mjs`): a coin flat for 72h (efficiency rank ≤ 0.40 of its own 30 days) and stretched |z| ≥ 1.75 from its 72h
  mean → fade it; 24h cooldown; candles only. 168 main-card events in 60 days (86 long). **One bet with level_reclaim**: both
  in the `bounce` family and an `OVERLAP_PAIRS` pair. House run `0x78d6…7a9e`, first 30 by the open-observatory table.
  **Kill rule** (`KILL_OVERLAP`, cap 50% since #888): share of its events on `level_reclaim`'s coin + side within 24h. 40.1% at
  drafting, 42.3% on the signing day (chance 20.5%; halves 57.6 / 33.9). **Still due once: at its first 50 new main-card
  events, > 50% = borst archives it by hand.** borst's one-day 40% pause was a misreading of the 40.1%, lifted. Count:
  `powerCheck.mjs <dir> <days> --batch=12 --hurdle --overlap` (`--overlap` works for any draft batch).
- **Batch 13 · oi_coil_break_okx: REGISTERED, paper only** (candidate C; signed by borst in session 2026-12-22, counts from
  2026-12-23T00:00Z; `docs/research/batch13-oi-coil-break-okx-prereg.md` + `paper-judgment-house-run-oi-coil-break-okx.md`,
  both pinned above Results by `workers/nexus-lab-api/oiCoilBreakOkx.test.mjs`; body in explorerReads.mjs, moved unchanged):
  oi_coil_break_v2's own body and settings with OKX's open interest in place of Orderly's: in COINS (dollars rise with the
  price), at the bar's END (`t` + 1h), and only rows recorded within 2h of the bar closing (`late: true`, the
  recorder's mark below; a refilled hour the brain never had must not be graded). **One family** (borst 2026-12-22): v1, v2
  and this read are ONE idea (`breakout`, `OVERLAP_PAIRS` with both): both passing = one idea passing, never two; no kill
  rule; NO further coil variant after it. 102 main-card events in 58 days (44 long), 46.1% on v2's coin + side within 24h.
  **Its series touches no other read** (`seriesFor(read)`, registeredReadLive.mjs): the brain, parity and the paid feed load
  `okxOiHist` only for it, so a failed OKX read never makes another read sit out. No usable OKX value for 14h
  (`OKX_OI_QUIET_MS`, longer than an event can outlive its last one) = it sits out and says so; never Orderly's OI instead.
  Fingerprinted on tape set 4 (`TAPES4_SHA256`: set 1 + a seeded OKX series). House run `0xea8d…92d4`, its own judgment page.
- **Batch 14 · xs_regime_momo: STOPPED 2026-12-24 (WLD delisted, top of this file); was registered, paper only** (borst's go 2026-12-23, no signature; counts from 2026-12-24T00:00Z;
  `docs/research/batch14-xs-regime-momo-prereg.md`, pinned above Results by `workers/nexus-lab-api/xsRegimeMomo.test.mjs`; body
  `xsRegimeMomo.mjs`): BTC's 4h trend UP → long one of the three strongest main-card coins vs BTC (72h, in its own volatility)
  on a 6h dip; DOWN → short one of the three weakest on a bounce; skipped when funding is crowded that way or unread; 24h
  cooldown. **One ranking, three users** (`ctx.xs`): axisbt (`XS_GENS`), the brain (`GROUP_READS`: all 11 coins loaded or it sits
  out) and parity. One missed candle on any of the 11 quiets it for 72h. **Overlap 73.1% with bb_rsi_momentum** (49.5% at
  chance; all 24 settings counted are over 50% with some read), so it is an `OVERLAP_PAIRS` pair in the same family.
  Fingerprinted on tape set 3. House run `0x07ea…e9e8`. Count: `powerCheck.mjs <dir> 60 --batch=14 --hurdle --overlap`.
- **Batch 15 · oi_flush_snap: REGISTERED, paper only, on its OWN exit** (borst's go 2026-12-23, no signature; counts from
  2026-12-24T00:00Z; `docs/research/batch15-oi-flush-snap-prereg.md`, pinned above Results by `workers/nexus-lab-api/oiFlushSnap.test.mjs`;
  body `oiFlushSnap.mjs`): a 4h drop ≥ 0.75 ATR with OKX's open interest (coins) in its own bottom 10%, then 2–8h later price takes
  back 38.2% with no new low and funding ≤ its median → LONG; mirror → SHORT; 24h cooldown. 78 main-card events in ~45 days.
  Overlap just over 50% with four reads (session_fade 53.8 vs 51.9 chance; session_momentum 51.3 vs 36.5). House run `0x84a9…9795`.
  **The snap exit** (`R_CONTRACT_SNAP`: stop 1.2× H4 ATR, target **0.75R**, **24h**; break-even ~57% wins): live only for REGISTERED_READ, refused live otherwise
  even with a lift. **Which exit a read trades lives in ONE place, `app/lib/readExit.mjs`** (`READ_EXITS`; everything else = the house
  contract): its R, its random pools (`poolsOf`, one more per exit in use), as-traded line, paper config, history ledger, shadow count
  and random check all read it. Never compare its R or win rate with a house-contract read's. Its scoreboard row carries `contract`.
- **quiet_reclaim** (borst 2026-12-23, paper only, the house flagship; rules `docs/research/quiet-reclaim.md`, pinned above Results by
  `workers/nexus-lab-api/quietReclaim.test.mjs`; counts from 2026-12-25T00:00Z): `level_reclaim_tight`'s own events and the house exit,
  both unchanged, on BTC, ETH and SOL only. **A strategy's own coin list lives in ONE place, `app/lib/readCoins.mjs`**: its generator
  fires on nothing else and its paper config watches only those. One bet with both parents (`OVERLAP_PAIRS`, bounce family). House run
  `0x3c38…7bb2`. Its checks (100 trades, −25R) are in that page for borst by hand: never a badge, a line on a screen or a job.
  On screens it is a strategy, Running or Stopped, with its raw record. The paper agent holds ONE position across the three coins.
- **quiet_runner_btc / _eth / _sol** (borst 2027-01-01; rules + the honest 2017 to 2026 history `docs/research/quiet-runner.md`, pinned above Results by `workers/nexus-lab-api/quietRunner.test.mjs`; counts from
  2027-01-03T00:00Z): `quiet_reclaim`'s own signals, both sides, no filter, one coin and one paper run each, on the **runner exit** (`R_CONTRACT_RUNNER`: the house stop and 168h; half off at 2R, the stop then to
  break-even, the rest at 5R). `quiet_reclaim` itself is untouched. One bet with it and its parents (`OVERLAP_PAIRS`). **Paper and Dry run only** (`gradedExitRefusal`); live = its own PR.
  - exec builds the ladder with `forkPlanAt` and books **one trade as one row**: `exit_price` = the average, `legs` = each real close (`app/lib/tradeLegs.mjs`, tested on the deployed exec in `runnerExit.test.mjs`).
    Anything that prices, checks or funds a paper row reads the parts through `rowLegs`, never the average. People's own scale-outs still write one row a part.
  - Its scoreboard R is −1, 0, +1 (half, then break-even or out of time) or +3.5 (`walkRunner`, axisbt.mjs); a half winner whose rest is open is pending. Never compare its win rate with a house-contract read's.
- **slow_trend_btc / _eth / _sol** (borst 2027-01-01; rules + nine years of history `docs/research/slow-trend.md`, pinned above Results by `workers/nexus-lab-api/slowTrend.test.mjs`; counts from
  2027-01-04T00:00Z, flat before): the daily majority of 28 / 60 / 120 days on RAW 00:00 UTC closes (no averages; our 23:00 candle, a frozen list up to 2026-12-31), stop 5× H4 ATR, no target, out when the vote
  turns or after 7 days, then open again while it holds; after a stop that side waits for the vote to change. **Paper and Dry run only**; live = its own PR. One copy of the rule: `app/lib/slowTrend.mjs`.
  - **The trend exit** (`R_CONTRACT_TREND`, `turn: true`, `rMultiple: null`) is the ONLY one scored at what a clock-closed trade is really worth. Every other exit still scores a time stop as 0: changing that
    moves every record on /proof (the ISOLATION tests compare the whole board with and without it). `rMultiple` can be null: a reader that prints a target or a break-even rate asks first.
  - **Never counted in family agreement** (`NEVER_AGREES`, engineFamilies.mjs): it nearly always holds a side and would change what `family_agreement` trades.
  - exec reads the vote itself, once a day from `candle:hist` (`trendTurned`, exit reason `TURN`), counts the 7 days from the signal's own time (`hold_from`) and keeps the wait in `state.trend_stop`
    (`trendExit.test.mjs`, the deployed exec). No vote read = it stays in; the stop and the clock still run. The scoreboard checks the stop on hourly highs and lows, the agent every minute on the mark.
- **btc_lead_lag_short** (borst signed in session 2026-12-06, ~00:34 MST; `docs/research/btc-lead-lag-short-prereg.md`, pinned
  above Results by `workers/nexus-lab-api/btcLeadLagShort.test.mjs`; **counts from 2026-12-07T00:00Z**): btc_lead_lag's exact
  event when BTC's impulse was DOWN, short only, judged against random SHORTS. Body `btcLeadLagShortEvents` (explorerReads),
  run through ONE shared run with its parent (`sharedRun(btcLeadLagEvents, "candleHist", "btcCandles")`: keyed by the coin's
  candles AND the BTC context, so another BTC series never gets a cached run); the parent's registry line calls the same
  run, its events unchanged (its pinned fingerprint is identical). No house run yet: `HOUSE_PAPER_SKIP` names it ("its own
  PR after its own signed judgment page", borst 2026-12-06; that PR removes the line). Scoreboard CPU unchanged (2.98 s
  median locally vs 3.37 s on main, noise).
- **oi_coil_break_v2** (SIGNED by borst in session 2026-12-12 UTC, counts from 2026-12-13T00:00Z, pinned above Results by its test; `docs/research/oi-coil-break-v2-prereg.md`,
  test `workers/nexus-lab-api/oiCoilBreakV2.test.mjs`): oi_coil_break's settings (`OI_COIL_V2` = `OI_COIL`) with the 24h
  cooldown applied in BREAK order. v1 hands the cooldown to the earlier COIL, so a coil still waiting to break erases an
  event a later coil already fired once later hours are recorded: the brain trades it, the grader drops it (found on v1's
  house-run parity: AVAX 11-30 23:00, DOGE 12-06 10:00; 146 live vs 132 graded since 10-28, the grader only drops). v2 is
  prefix-stable (live = graded hour by hour, test-pinned on seeded tapes; 0 apart on the public series). v1 is untouched:
  no parity exception (borst: its verdict reads HELD honestly). v2 sits with v1 in `OVERLAP_PAIRS` (+ v1's three pairs),
  house run `0x600b…b95f` judged by `paper-judgment-house-run-oi-coil-break-v2.md` (the sfp page's rules, rule 3 cut-off
  2026-12-12), both pages signed together (#680). Every other read was replayed the same way: none drift.
- **Trend gate (SIGNED by borst 2026-11-16, counts from 2026-11-17T00:00Z, limit 2027-05-17, `docs/research/trend-gate-prereg.md`
  pinned above Results; label + `TREND_GATE_STUDY` in `workers/nexus-lab-api/trendGate.mjs`; count
  `tools/explorers/trendGateCount.mjs`):** borst's "BTC under its 4h EMA-20 blocks longs", graded first like the stress
  study: the 13 reads registered at signing (4 named exclusions), each event labelled WITH / AGAINST BTC's 4h trend,
  time-shift null, Holm, 30/30; only AGAINST_WORSE licenses one reviewed block PR. **Judge built 2026-11-17**
  (`trendGrading.mjs`, pure, modelled on `stressGrading.mjs`: own seed `TREND_GATE_SEED` 20261116 golden-pinned; a shift moves
  BTC's whole trend series round the study circle, side + R fixed; judging time = 30/30 cutoff + 168h or the limit; interim
  Holm p ≤ α/13 in, > α out, else PENDING_HOLM; OOS = after the study start AND the read's own `registeredAt`; holdout d/p
  display only). borst's ruling 2026-11-17 (under the page's Results): at the limit, ≥ 20 on BOTH sides = judged as it
  stands (as stress R2). Run read-only: `node tools/explorers/trendGateJudge.mjs <dir> [at]`. **Served live as
  `trendGate` on `/intel/axis-backtest`** (2026-11-17, `trendStudy.mjs`, cache key v30): the stress study and this one
  share ONE build of their reads' events (`studyEventsFor`, the union of both lists; holdout with BTC as context only,
  checked identical for the 7 stress reads), timed at ~+100 ms a rebuild on the public series (judge ~3 ms). Only the
  judge, its wiring and index.js import the label (test-pinned); brain/exec import none. The daily watcher watches it
  like the stress study (2026-11-17, `TREND_TRIGGERS`, snapshot `trend`). Count at drafting: level_reclaim 115 of 121 events AGAINST in 60 days.
- **Calendar windows (SIGNED by borst 2026-12-13, counts from 2026-12-14T00:00Z, limit 2027-06-14,
  `docs/research/macro-weekend-prereg.md` pinned above Results by `calendarStudy.test.mjs`):** the two candidate agent
  filters, graded first. `macro_window` = the regime's Macro rule exactly (`REGIME_RULES`: 15 min before → 30 min after a
  High-impact US release on /intel/calendar), the trend gate's 13 reads POOLED, one test; `weekend_hours` = Fri 21:00 →
  Sun 21:00 UTC, per read, Holm. d = mean R out − in, time-shift null (macro round the study span, weekend round the
  week, 24–144h), 30/30 + 168h, 20/20 at the limit. Labels + numbers `calendarWindows.mjs`, judge `calendarGrading.mjs`,
  served as `calendarStudy` on /intel/axis-backtest (`calendarStudy.mjs`, cache v39). Releases kept by the */5
  `macroLog.mjs` (LAB_STORE `study:macro:log:v1`, live 2026-12-13): /intel/calendar forgets a release after 6h; hours no
  read covered = UNLABELLED, never "outside". Only WORSE_IN_WINDOW licenses one reviewed PR proposing an opt-in switch;
  neither window is a filter today and brain / exec / AgentView / guardrails import none of it (test-pinned). Shown on
  `/proof/studies` (`Studies.tsx`, words `app/lib/studiesView.mjs`) beside the stress + trend studies; mean R and p only
  once a population is judged. **The daily watcher watches it** (2026-12-13, `diffStudy` like stress / trend;
  `CALENDAR_TRIGGERS`, snapshot `calendarMacro` = ONE pooled entry `macro_window`, `calendarWeekend` per read): a verdict
  turning final is the record-only change, terminal once recorded; on /proof/timeline the macro row names no read (scope
  "13 study reads, pooled"). Release-log health from the same payload (`macroLog.gaps` / `uncoveredHours`, cache v39;
  `calendarIssues`): a log read > 5h50m before the build, or a gap never covered (said once, the run after it closed) =
  an ISSUE, never a change. The */5 job stamps `ops:labapi:beat:macrolog` after a run that READ the macro calendar;
  late > 90 min = an hourly owner alert (`jobAlerts`, `alert: true` in JOBS) and again when it recovers.
- **Stablecoin supply (`stable:hist`, `workers/nexus-lab-api/stableHist.mjs`, borst 2026-11-16):** DefiLlama's USD-pegged
  total, one row a day from 2021, read at most every 6h on the hourly cron; a broken or shorter reply is never stored.
  RECORDING ONLY (test-pinned: only index.js reads it); read-only `GET /intel/stablecoin-history`. Cloud sessions can't
  reach stablecoins.llama.fi; check the first live read through that route.
- **OKX basis recorder (`basis:hist:{COIN}`, `workers/nexus-lab-api/basisRecorder.mjs`, borst 2026-12-22):** two all-coin
  calls (`/market/tickers` SPOT + SWAP) retried at :17 / :21 / :25 on the minute cron, then per-coin pairs for what's
  missing; one row per coin per hour bucket, none after h + 28:30 (the brain acts at h + 30). **Never backfill a closed
  hour** (it would move ~25% of funding_basis_split's settled events; read-pipeline.md). Job `basis` is stamped only while
  every coin has ≥ 22 of its last 24 hours; 3h without = an owner alert. `GET /intel/basis-coverage`. `snapshotFlow` (:17)
  records CVD + spot CVD only.
- **OKX open interest (`okxoi:hist:{COIN}`, `workers/nexus-lab-api/okxOi.mjs`, borst 2026-12-22, for candidate C):** hourly
  {t, coin, usd} on OKX's USDT perps for the scoreboard's 19 coins, lab-api at :11, never trimmed (archived all the
  same: `ARCHIVE_KEYS` is every `READ_SERIES`). OKX answers our Worker but refuses many calls in a burst, so each run asks its 60-day history for the
  newest hour MISSING (`missingHours`): refused hours refill themselves. Closed bars only; `t` = the bar's OPEN, known at
  t + 1h: a read stamps there. A stored hour is never rewritten (`changed` counts differences). A row recorded
  > 2h after its bar closed (`OKX_OI_LATE_MS`) is stored `late: true`, for good, judged only for bars closing from `lateSince`
  (the rule's first run; the backfill and older rows carry no mark). Read by ONE
  registered read, oi_coil_break_okx (test-pinned); anything else joins it with `okxOiAsOf` / `okxOiKnownAt` (`app/lib/okxOiTime.mjs`; its
  test fails on a new file that reads the series without them); `GET /intel/okx-oi` = rows / missing / error + `arrivals` {inTime, late, stillMissing} per coin, `/intel/okx-oi/:coin` = the rows. Our `oi:hist`
  stays Orderly's: the existing OI reads never move to this series; a read on it is a new registration.
- **OKX taker flow (`okxtaker:*`, `workers/nexus-lab-api/okxTaker.mjs`, borst 2027-01-01):** RECORDING ONLY (test-pinned: no strategy, bot, grader, archive job or
  screen names it; a strategy on it is a new registration). OKX's own hourly buy / sell taker volume in coins, `okxtaker:perp:{COIN}:{2027Q1}` (the USDT perp) and
  `okxtaker:spot:…` (EVERY OKX spot pair of the coin added up, 2 to 21% more than the USDT pair alone), 19 coins, never trimmed. `t` = the bar's open, known at t + 1h; `late` as
  okxOi.mjs. lab-api at :28, newest missing hour first, so refused hours and the first backfill (60 days perp, 30 spot, all OKX keeps) fill themselves. **Never run it
  earlier:** OKX's spot answers moved for 11 minutes after an hour closed (up to 45% on a side), so an hour is taken 25 minutes after it closes; a side at 0 is an unfinished answer, never stored. `GET /intel/okx-taker[/:coin]?days=`. A future read uses `readOkxTaker`.
  **Why:** `cvd:hist` / `spotcvd:hist` are the last 100 trades once an hour and agree with this series' direction 51 to 52% of the time. They stay as they are: the
  strategies on them keep their records, and moving one to this series is a new strategy.
- **OKX liquidations, whole (`okxliq:*`, `workers/nexus-lab-api/okxLiq.mjs`, borst 2027-01-01):** RECORDING ONLY (test-pinned: no strategy, bot, grader, archive job or screen names it; a strategy on it is a
  new registration). Forced closes on the 19 coins' USDT perps by the hour: coins, dollars and orders, longs and shorts apart, `okxliq:{COIN}:{2027Q1}`, never trimmed, no backfill. `t` = the hour's open, known at t + 1h; `late` as okxOi.mjs.
  lab-api at :31; :36 and :42 only finish what is owed.
  - **OKX's page of 100 is not the newest 100:** it shows only one or two orders per hidden bucket, so one trader's cascade mostly vanishes. Plain paging saw 60% of the dollars in BTC's busiest hour. The recorder asks again from just under
    each order, about one call an order. Never turn it back into pages.
  - Capped: 600 calls and 90 s a run, 10 calls a second, 3 refusals in a row stop it. An hour too big for one run is stored only once whole; its running total waits in `okxliq:state:v1`.
  - OKX keeps 24 hours and dropped this endpoint from its docs in 2023: job `okxliq` alerts after 6h. If it goes, `liq:hist` goes too. `GET /intel/okx-liq[/:coin]?days=`. A future read uses `readOkxLiq`.
  - `liq:hist` (newest 100 once an hour, `liquidation_flush_absorb` trades on it) stays exactly as it is.
- **Global positioning (`gpos:*`, `workers/nexus-lab-api/globalPositioning.mjs`, borst 2026-12-24):** RECORDING ONLY (test-pinned: no
  read, bot, grader or archive names it; a strategy on it is a new registration). Hyperliquid's open interest (coins), mark, hourly
  funding, premium and 24h volume for the 19 recorded coins from ONE call (`metaAndAssetCtxs`), `gpos:hl:{COIN}:{2026Q4}`, never
  trimmed, `t` = when we had the answer. lab-api at :03, with :07 and :37 filling only what is missing. Hyperliquid serves no past open
  interest: a missed hour is gone, never filled in. A failed read stores no row; the last reading is served with `ageMin` + `stale` (> 2h).
  **OKX never stands in for Hyperliquid** (two venues' open interest differ; a splice would read as a flush): its own series sits beside
  it, `okxoi:hist` (okxOi.mjs, not recorded twice) + settled funding for BTC / ETH / SOL (`gpos:okxfund:{COIN}`, ~92 days, heals itself).
  `GET /intel/global-positioning` = each coin's last reading; `/:coin?days=30` (≤ 90) = the series. A future read uses `readHlPositioning`.
  **Its settled funding + premium** (`gpos:hlfund:{COIN}:{2026Q4}`, `hlFundingHistory.mjs`, tested): 90 days back for the 19 coins, then kept
  current. A trickle: :14 / :32 / :56, ≤ 5 pages (500 rows each) a run, one at a time 2.5 s apart (225 of the 1,200 weight a minute), so one coin a
  run, all in ~6½ h; then each coin once a day. A failed page ends the run, never a burst of retries. Its own lease. `readHlFunding` for a future read.
- **Who holds Orderly's open interest (`orpos:*`, `workers/nexus-lab-api/orderlyCrowd.mjs`, borst 2026-12-25):** RECORDING ONLY (test-pinned like gpos). Two
  series an hour for the 19 coins, quarter chunks, never trimmed: `orpos:pos` = every open position (dollars and wallets per side, the share held by the
  biggest wallet and the biggest three; one wallet = its address across all builders; no address stored) and `orpos:tr` = Orderly's open interest without its
  market makers, in coins. lab-api at :02; :09 and :39 only fill what is missing. No past is served: a missed hour is gone. A partial position list = no row.
  Positions = ONE Public Info call (its own request pool; 2.5 to 15 s; api-evm then api.orderly.org, which sometimes 403s our Workers). Job `orpos` is stamped only when
  both series are in; 3h without = an owner alert. `GET /intel/orderly-positioning[/:coin]?days=`. A future read uses `readOrderlyCrowd`.
- **Slippage beside the paper record** (borst 2026-12-25; rules `app/lib/bookCost.mjs`, jobs `workers/nexus-lab-api/paperBooks.mjs`, tested): /proof's "After slippage" column = the
  same closed trades again, less what each leg would have lost walking Orderly's real book at $100 of risk. **A second number, never in the record:** no row, total, win rate,
  expectancy or luck line changes (test-pinned). Only trades opened since `pbook:state:v1`'s `since`; an older trade is never given a later book. lab-api keeps every book once a minute
  (`pbook:snap:{minute}`, 9 days, one public socket) and at :46 works out each closed trade ONCE from the book of each leg's own minute (nearest within 3), into `pbook:fills:{2026Q4}`.
  No book = the trade is left out and counted, never a free fill. Job `pbooks`, alert after 60 min. `GET /signals/book-costs[/:strategy]` = the raw costs. Each strategy's fill is priced
  on its own: several taking one coin in the same minute would cost more together.
- **Each side on its own** (borst 2026-11-16, pipeline-if-then.md, `PIPELINE_RULES.sideMinEvents` 20 / `sidePct` 50): a
  two-sided read reaches EDGE only if each side with ≥ 20 oos main-card events also beats ≥ 50% of its own random replays;
  `next` names the trailing side. Added after the engine review found level_reclaim / oi_div_reversal_4h reached PAPER on
  their longs while their shorts trailed random shorts (13% / 24%). No served stage moved.
- **Retired:** the Basis × CVD graded exit (2026-10-26, `RETIRED_GRADED_EXITS` in proofCopy.mjs), final.
- **Regime window** (`docs/research/graded-exit-regime-prereg.md`, signed 2026-10-26; counts from 2026-10-27T00:00Z,
  limit 2027-04-27): the same read + graded exit, judged once by the watcher via `judgeRegimeWindow`
  (`app/lib/regimeWindow.mjs`, numbers pinned to the page). The scoreboard serves `axes[basis_x_cvd].regimeWindow` (main
  + holdout) and the BTC day counts (`regimeWindow.regime`, Orderly daily candles). `REGIME_RESULT` is set once by the
  judging watcher PR and is final.
- **Stress-hour study** (`docs/research/stress-hours-prereg.md`, signed 2026-10-30; counts from 2026-10-31T00:00Z,
  limit 2027-04-30): a conditioner, not a read. Stress hour = ≥5 of the 9 main coins OI −2%/4h AND the board's median
  4h move ≥ its 30-day p90 (`workers/nexus-lab-api/stressHours.mjs`, pinned). Grades the seven reads registered at
  signing STRESS vs CALM (time-shift null, Holm, 30/30). WORSE_IN_STRESS licenses one reviewed per-read pause PR,
  nothing automatic. Brain/exec never import it. Judge = `stressGrading.mjs` (pure, R in from axisbt `gradeEventR`):
  judging time = 30/30 cutoff + 168h (or the limit), so any re-run gives the same p; shifts ≥7d both ways
  (mulberry32, golden-pinned); empty-side shifts left out (`validShifts`); interim Holm: p ≤ α/7 in, p > α out, else
  PENDING_HOLM. borst's rulings (2026-11-04, under the page's Results): significantly lower but STRESS mean R ≥ 0 =
  `LOWER_STILL_POSITIVE` ("lower in stress, still positive", licenses nothing; `licensesPause` only on WORSE); ≥20
  STRESS but <30 CALM at the limit = judged as it stands. Served live as `stressStudy` on `/intel/axis-backtest`
  (`stressStudy.mjs`, 2026-11-04): events + R from axisbt `eventsWithR` (the builder `scoreEvents` uses; a no-touch
  event is pending until its 168h window is recorded, never a 0). Recording a verdict under Results = its own PR.
- **Pre-registered studies are append-only:** a doc's text above Results is pinned (sha256 tests); verdicts are appended;
  a new idea found on a closed population is a new dated registration (e.g. structure × house fade: CLOSED, not shown).
- **level_reclaim exit gap** (`docs/research/level-reclaim-exit-gap.md`, signed 2026-10-31): the read grades +R while its
  graded exit loses; `tools/explorers/exitBridge.mjs` bridges the two on the same trades (read-only, reconciles with the
  served `netBps`). The first pull found the as-traded walker filling exits at the hour's extreme (S3b −23.9 bps); fixed
  2026-10-31 as a measurement change (below), S3b now 0. At 30 trades (2026-11-03) the cause is H2, stop-width
  weighting: narrow stops +0.50R/+63 bps, wide −0.06R/−60 bps. Recommendation on the page: keep the bps money bar.
- **Daily pipeline watcher** (prompt `docs/routines/pipeline-watch.md`, `tools/pipeline/watch.mjs`,
  `app/lib/pipelineWatch.mjs`): compares served stages with `docs/research/pipeline-stages.json`; a change opens a PR on
  `pipeline-watch/<date>`. It also watches `stressStudy` and `trendGate` (one helper, `diffStudy`): a read's verdict turning FINAL is the change
  (`STRESS_TRIGGERS` / `TREND_TRIGGERS`; record a dated line under that page's Results; WORSE's pause PR and
  AGAINST_WORSE's block PR stay borst's), a recorded final verdict is terminal.
  **The watcher merges its own `Pipeline watch:` PR** (borst's go, 2026-11-02) only when checks are green, it is mergeable, the change is display/record only, no parity DRIFT and nothing arms live money; any other session leaves watcher PRs alone. A scheduled task stores its own copy of the
  prompt: after editing the doc, update the task (`update_trigger`).
  **Backwards moves** (borst 2026-11-15, pipeline-if-then.md, rules `app/lib/promotionLock.mjs`): a served stage below the
  recorded one = the watcher records a promotion lock in the snapshot (`locks`) + the generated `app/lib/promotionLocks.mjs`
  (never edit by hand; a test diffs it). Paper keeps running; plan signing + the digest's after-PASS steps refuse while
  locked. Clears after 2 clean DAILY watcher reads at the lost stage or higher, ≥ 7 days apart, + ≥ 15 new oos events since
  the demotion; a failing read resets, a second demotion restarts. Each lock change is its own record-only watcher PR.
  level_reclaim + oi_div_reversal_4h locked 2026-11-15 (PAPER → REGISTERED, halves disagree).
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
- **Fixed-risk sizing** (`config.riskPerTradeUsd`, `app/lib/riskSizing.mjs`): notional = risk ÷ the trade's own graded
  stop %, so P&L ÷ risk = R. Graded exit + PAPER only, never with `volTargetPct` or DCA (`riskSizingRefusal`: exec
  before any read; lab-api 409 `risk_sizing_refused` on all 4 config paths). `capitalPerTrade` = the margin ceiling.
  exec reads the graded stop BEFORE sizing and stamps `sizing:"RISK"`, `risk_usd` (actual, after snap/cap) on the
  position + paper row (never the Supabase row). Replays book `tradeNotional` per trade (incl. the random baseline).
  Lab: the "FIXED RISK / TRADE" field shows under the graded-exit toggle; whole-strategy loads clear it.
- **Overlap pairs** (`OVERLAP_PAIRS`, axisbt.mjs → the scoreboard's `overlap` block): basis_x_cvd×rsi_reset_deep,
  level_reclaim×{level_reclaim_tight, session_fade, spot_absorb}, session_fade×oi_div_reversal_4h,
  confluence_follow×funding_basis_split, smart_follow×smart_consensus_2x, oi_div_reversal×oi_div_reversal_4h (one rule, two windows),
  oi_coil_break×{oi_trend_confirm, or_squeeze_break} (batch 6), btc_lead_lag×btc_lead_lag_short,
  oi_coil_break_okx×{oi_coil_break, oi_coil_break_v2, oi_trend_confirm, or_squeeze_break, disbelief_squeeze_long} (batch 13),
  level_reclaim×range_z_fade (batch 12), bb_rsi_momentum×xs_regime_momo (batch 14),
  oi_flush_snap×{session_momentum, level_reclaim, liquidation_flush_absorb} (batch 15). A filtered read and its
  parent are one bet, never stacked as two.
- `/intel/evidence?axis=&hold=` replays a preset across every mature market (pooled ≠ independent; say so).
- basis:hist had holes from our own OKX burst until the paced `snapshotFlow` fix: read older windows with that in mind.
- **One home per read** (borst 2026-12-11, PR A of the Lab synthesis audit; tests `smartLayout`, `conviction`,
  `thesisRead`, `coinRegime`): stretched funding lives on the Crowd fee board (+ per coin in the coin panel; the table
  column stays); Smart Money's scan (`ConvictionScanner.tsx`) is DELETED, a link (`/lab?lens=funding`) under its More
  fold (`conviction.mjs` stays: the copilot's get_conviction). Smart Money's consensus card = ONE line "WHERE TRACKED
  TRADERS AGREE" (the 2× rule unchanged, each coin a `CoinLink` into its panel, no second Ask / Share / Draft / ⚡ per
  coin) + a link to Crowd vs top wallets (`/lab?lens=positioning`). Market snapshot lost its INTEL / NEWS toggle (News
  is its own pill). "graded on-chain" is gone from Smart Money's copy dialog (anchoring is off).
- **Intel page + tape strip (2026-11-15, rules `app/lib/intelTape.mjs`, tested):** /intel (also the
  Lab's Market Intel tab) shows each input with its source: Fear & Greed, BTC dominance, total mcap 24h, funding breadth;
  markets past a STATED line (funding > +0.08% / < −0.03% per 8h, OI > 1.5× / 0.9× 24h volume on > $100k) ordered by how
  far past; positions with computed uPnL (never `unsettled_pnl`) + funding paid/received. No regime score, no "CONF %", no
  liquidation estimates, no LONG FLUSH labels on an account ratio, no advice. **Visual-first** (borst 2026-11-21, same
  rules as /proof; rules in intelTape.mjs, pieces `app/pages/intel/IntelVisuals.tsx`): a strip (Fear/Greed dot · funding
  breadth one mark per market · "past a line" count, uncapped; "Public inputs. Nothing graded here."; sticky on desktop
  only) → markets past a line as cards (number, the line as a tick on a 0 → 3×-line track, × the line; tap = the drawer)
  → the majors (funding NEVER without its percentile vs its own history, ticks 15th / 85th, a STRETCHED badge; the OKX
  account bar kept) → your positions → the table (funding coloured only past its line, OI ÷ vol as a dot on 0 → 3× with
  both lines as ticks, the flag as a badge) → "More" (how to read, dominance + mcap, also active, movers, lines, sources).
  Colour = state only (`SIGNAL.watch` past a line / extreme, ink otherwise); green/red only on your own P&L. Marks are
  dots and ticks, never a filling bar (test-pinned). The Thesis tape strip left 2026-12-23. /intel and /arena skip the connect-wallet wall
  (`PUBLIC_ROUTES`, App.tsx).
- **The Read / Briefing / FADE:** show inputs, never a tally or crown of ungraded reads; the Board's FADE is "a
  mechanical rule, not graded yet" with the nearest graded relative's live grade (`app/lib/fadeGrade.mjs`).
  **The Board (`DecisionBoard.tsx`, Lab pass 2026-11-28, rules `app/lib/boardWords.mjs`, tested):** the other reads
  (callers / smart money / catalysts / forecasts) are listed in words (`otherReadsLine`), never counted: no "N of 4
  agree", no Confluence sort or highlight, no count in the default order (FADE → WATCH → rest, by funding stretch), no
  "reads confirm this" line in a drafted call, no RISK-ON / RISK-OFF tag; your record on the play's side is a count from
  5 trades (`sideRecordLine`); sides (your call / position marks) wear their colour.
  **The Briefing (`briefing.ts` + `NexusBriefing.tsx`, Lab pass 2026-11-28; pinned by `copyClaims.test.mjs`):** facts, not
  advice. No RISK-ON / RISK-OFF score (`computeTape`, a 50/40/10 blend, replaced by `computeBreadth`: "N of M markets up
  · BTC ±x%"); the old "fusion" ("Your setup", "where your edge lives", "Not your side · sit it out", the momentum
  "room to run") is ONE line: the stretched fade (server FADE over the floor) + "not graded yet" + the fade family's
  grade + the callers' lean + your record on that side from 5 trades; personal reads keep their numbers and drop the
  coaching ("press the edge", "that's tilt", "trade when you're sharp"); no "graded on-chain" for live agents; the
  record line says realized P&L as Orderly reports it (not "graded"); the flagged-setups coaching loop + coaching.mjs are
  deleted; the group label reads "Facts, not advice".
  **Deep boards (Lab pass 2026-11-28, pinned by `app/lib/deepBoards.test.mjs` + `boardWords.test.mjs`):** Positioning
  shows funding + wallets agreeing as "SAME WAY" (ids unchanged), never confluence / conviction / better odds; the funding
  board's ungraded FADE drops the scoreboard's ◆; Catalysts = "World events and the markets they touch", the event →
  market mapping a fixed rule, not graded, not "a trade you can take", grid fits a phone; Q Signals' conviction tier,
  "NEW" and model gap in ink (Quotient's labels, not money). Sides wear their colour
  (2026-12-28). Never call
  a read "proven" or "graded" unless the scoreboard grades that exact rule.
- **/proof layout:** verdict (the headline is a claim COMPUTED from the served stage, `proofHeadline` in proofCopy.mjs, since
  2026-11-05: "No bot has cleared for real money yet." until a read is CLEARED (since 2026-11-17; before: served TRADEABLE/PAPER with
  positive exit net), then the read, trades and date; unread/stale board = no claim, never "proven"; `PROOF_BAR_LINE` whole) → status strip → lead cards → every read vs random
  (chart) → paper wallets → the board → folds (words, the market, the week) → calls + callers → agents/arena/desks/carry →
  ledger. **Reads half, visual-first** (borst 2026-11-21, rules `app/lib/proofLayout.mjs`): the strip (Cleared · Leads ·
  Still testing, sticky on desktop only) and the lead cards take the board's own groups (`useBoardGroups`, SignalBoard.tsx;
  nothing else calls `boardGroups`). A card never prints mean R without the random entry's beside it (pooled + per side,
  dot vs ring). Bars are tracks (dot = now, tick = bar) drawn from the served `pipeline.reads[].gates` (the `next` bars as
  data, `axisbt:v31`), never filling progress bars. Paper = a count of 30 only where a run exists, else "No paper run yet".
  **Plain words** (borst 2026-11-21, "way too complicated for a normie"; rules in proofLayout.mjs): a lead card = one
  word chip + "Beat random trades N% of the time." (`randomWord` / `beatSentence`, the backtest's own baselineVerdict
  cutoffs 95 / 80 / 5, < 5 trades = too few; chips bone / ink / amber, never green-red) → four tiles (new trades · beat
  random · its average · random average, the last two always side by side) → "To move up" = a checklist, one plain
  sentence per served gate with its number now (`gateLine`; holdout = "fresh coins") → paper count → sides on a tap.
  "Every read vs random trades" (`SideChart`) = one card per read, each side a word chip + trades + %, best first
  (`vsRandomCards`), 6 then "Show all"; no ruler, no tracks (test-pinned).
  One read table: the overview's left; each read's new-data sides open under its board row; Still testing is on a tap.
  **The board** (borst 2026-11-17, pipeline-if-then.md § "Board layout and the CLEARED badge"; `boardGroups` +
  `isCleared` in signalCard.mjs): "Every read, best first" = **Cleared** (served TRADEABLE/PAPER + no promotion lock +
  a RECORDED 30-trade paper PASS, read from `/signals/paper-judge/:axis`; empty = "Nothing has cleared yet.") → **Leads**
  (LEAD/EDGE/TRADEABLE/PAPER, not cleared) → **Still testing** (REGISTERED) → folds "Looked good on old data", "Worse
  than random" → **Archived** last (a failing read sits last in its own group; the board prints `NO_RETIRE_LINE` and
  `BADGE_RECHECK_LINE`). Inside the first three: furthest stage, then `numbers.beatsRandomPct` (NEW data, main
  coins; shown on the row as "beat N% of random"), then events; never in-sample. The badge word is CLEARED, never
  "proven"; only a CLEARED read may be marketed or promoted. A user's tweak is a new read, CLEARED only via its own signed
  registration. **The headline claims only a CLEARED read** (2026-11-17): `proofHeadline(sc, now, { judgments, locks })`
  runs `isCleared`; /proof's header + board read the verdicts via `usePaperJudgments` (sharedJson), the pulse reads
  LAB_STORE `pjudge:{axis}` + `PROMOTION_LOCKS` (`buildPulse(..., { locks })` for tests). Every place that shows the
  pulse's `signals` (landing, share card, boot snapshot, header) already gates on `headline.cleared`.
  Plain-words copy in `app/lib/proofCopy.mjs`; method in `HowWeGrade.tsx`.
  **Honesty pass (borst 2026-11-28, pinned by `app/lib/proofHonesty.test.mjs`):** every bar /proof states comes from ONE
  source: the served gates / `pipeline.rules` (else `PIPELINE_RULES`), `PAPER_MIN_TRADES` and `BADGE_BAR`
  (`paperGateLine`, HowWeGrade's ladder now ends at Cleared + the side rule). "beat N%" = a share of random runs, never "of the time". Board tracks = a dot + ticks at `RANDOM_CUTOFFS`, ink. No
  composite score on caller / agent / desk rows (callerScore / agentScore are orderings): `ORDER_LINES` says the order.
  The carry sleeve is paper, ungraded, claims nothing (no "edge", no "proven"). The tide (what a random long / short earned) sits
  in the folded "The market these reads ran in" (`MarketStats`) since 2026-11-21.
  Registered/Lead rows themselves stay as pipeline-if-then.md "What we say" fixes them.
- **Autopsy + shadow candidates** (borst 2026-12-10, `docs/research/autopsy-rules.md`, SIGNED in session 2026-12-10, pinned
  above Results by `app/lib/autopsy.test.mjs`; engine
  `app/lib/autopsy.mjs`, job + routes `workers/nexus-lab-api/autopsyJob.mjs`): after a recorded PASS / FAIL, five fixed
  checks on the 30 judged trades (BTC 4h trend, side, BTC vol half, funding side, US hours), template words + a reshuffle
  line; a check clearing 8 a group / 100 bps gap / kept group > 0 / reshuffles reach that gap < 20% of the time becomes a
  shadow candidate counted FORWARD only. Job at
  :51 writes `autopsy:{read}` once + `shadow:candidates:v1` (only grows); strict reads, a failed read retried 6h then
  named unread. `AUTOPSY_SIGNATURE` "signed" (a "pending" page = nothing written, test-pinned). Public `GET /autopsy/:read`,
  `GET /shadow/candidates`. A candidate never trades, never moves a stage; a read from it needs its own registration.
  **Forward counter** (A3, 2026-12-10, `workers/nexus-lab-api/shadowCount.mjs`, tested): the scoreboard build serves
  `shadow` (cache `axisbt:v35`): each candidate from its `startsAt` on the parent's main-coin events (`eventsWithR`, frozen
  contract), kept vs removed by the SAME check (`AUTOPSY_SPLITS`, context `autopsyJob.contextAt`, one copy), per group
  events / average R / % of the scorecard's own random runs beaten (pools via `runScorecard` `onPools`, no second
  grading pass), no verdict words. Closes at the 60th kept event or start + 120 days; once every event in the window
  finished its 168h it is frozen ONCE in LAB_STORE `shadow:final:{id}` (NexusLock `shadowFinal`) and served from there.
  An unread list = `error`, an unread frozen record = that candidate `final_unread` (never recounted); never fails the board.
  **On /proof + the autopsy page** (A4, 2026-12-10, rules `app/lib/shadowLane.mjs`, tested `shadowLane.test.mjs`): the
  "In shadow" lane (`ShadowLane.tsx`, under the read table, `#in-shadow`) = one card per candidate from the scoreboard's
  `shadow` block: plain name, "Found in the autopsy of <read>" → its autopsy, start date, kept vs left out side by side
  (events · average R · beat random runs, "too few" under 5), `SHADOW_LINE` word for word; loading / unread / empty each
  say so. `/proof/paper/:axis/autopsy` (`Autopsy.tsx`) renders `GET /autopsy/:read` as cards (how they ended, the money,
  the path, the five checks, what moved to shadow); 404 = "No autopsy yet", 503 = unread. The paper run's verdict block
  links it on PASS / FAIL. Components format nothing (no Math / toFixed, test-pinned); no snake_case or verdict word.
- **Clear-day fire drill** (borst 2026-11-30, `workers/nexus-lab-api/clearDay.test.mjs`): a made-up CLEARED board (btc_lead_lag
  given a recorded PASS that beat random, beside another PAPER read) runs through every surface's real code: /proof
  headline + status + table, Lab bar, pulse, share text + card, /proof boot snapshot, paid feed gate, house caller dry run,
  bell / Wire / Telegram push rows, owner alert. Clear = every one flips and names ONLY the cleared read by its public
  name; FAIL, PASS that didn't beat random, PASS with an unread check, a locked PASS, a PASS on a failing read and no
  verdict flip none. Rules it found: the pulse's `signals` lists every TRADEABLE/PAPER read, so every reader takes
  `clearedSignals(pulse)` (signalProgress.mjs: only `headline.axes`; landing index.html does the same); the headline
  says "A read cleared the bar: <name>." and counts "graded-exit trades" (the table's Trades column counts events); the
  bell / Wire add a `read-cleared-<axis>` row for 7 days (`CLEARED_NEWS_MS`) and prefix the read's rows "CLEARED · ";
  `pushPick` sends the NEWEST read row (the 7-day row used to block every later push); the owner's PASS alert says
  CLEARED only when `isCleared` would (`passNext`: no lock, not failing, stage TRADEABLE/PAPER, beat random).
- **Numbers name their measure and their data** (borst 2026-11-29, rules `app/lib/numberLabels.mjs`, tested): a read's
  card used to headline "77% hit rate" and print "61% win" on its exit line, both on ALL history (mostly before
  registration), with the new-data numbers in grey fine print; both got quoted as live. Now every percentage's visible
  label says what it measures + which data ("hit rate · forward move, 12h · all history, n150", "win rate · graded exit,
  fees in · new data since Nov 17, n14"). The detail card leads with "New data · since <reg day>" (the served `oos.r`
  win rate / mean R / vs random + `exitGraded.oos`), then "Old data · all history" (the takeaway, hit rate, horizons,
  sides). The graded exit line puts all history and new data side by side at the same size. Summary rows stay new data
  only ("beat N% of random runs · new data"); no all-history hit rate in a row (test-pinned). The scoreboard serves no
  new-data forward-move hit rate; computing one would be a data change, not this. Display only.
- **/proof's first view = the read table** (borst 2026-11-29, rules `app/lib/readTable.mjs`, UI `app/pages/proof/ReadTable.tsx`,
  tested `readTable.test.mjs` + `congruency.test.mjs`): right under the headline, one row per registered read: Read ·
  Win rate (primary) · Trades · Avg R · Status. ONE set of numbers, the read's record SINCE REGISTRATION (`oos.r`
  hitRate / `numbers.events` / `numbers.meanR`), the set its stage is computed on; the history it was picked on is never
  a column (inside the row's detail only, "not counted"). < 5 trades = "—". The note states the payoff once (win 1.5R,
  loss 1R, ~40% break-even). Status = the shared stage word + secondary "locked after falling back · beat N% of random";
  the random entry's R rides on Avg R's tooltip. Order = `boardReadOrder` (failing last), headers re-sort, never ranked by
  win rate by default. (Off the page since 2026-12-22, "Market story".) The status line "0 cleared · 2 leads · 15 still testing" (`statusLine(statusCounts(...))`) replaced
  ProofStatus. **Recorded FAILs counted** (borst 2026-12-12): `statusCounts(groups, judgments)` takes a read whose recorded
  verdict is FAIL out of its group into `failed`, and the line adds " · 1 judged FAIL" only when there is one, so the
  numbers sum to every registered read (0 · 6 · 20 · 1 = 27). Counting only: the row stays where the board puts it;
  /proof and the Lab pass the same verdicts (`pipelineStatus`), and the call without verdicts is unchanged. **Two samples, named apart** (borst 2026-12-04: +63.36R / 198 signals beside "11 of 30" read as one
  number): the record carries its sample on the row (`recordSample`: "198 signals since Nov 8") and the paper run its own
  line (`paperCountLine`: "Paper run (separate, judged at 30): 11 of 30 · 4 target · 7 stop", counts only, no R total
  before 30). The same label on the Shelf link and the Wire / bell READ rows
  (`readStageLine`: "… · paper run (separate, judged at 30): 10 of 30 · record since Nov 8: 198 signals, …").
  Tap a row = the compact read block, each side on its own, the picked-on line, paper + timeline links. The
  lead cards, vs-random chart, paper wallets and the full board sit in the "Behind the table" fold; words, the timeline,
  the graveyard and the verify script are links under the table.
- **The timeline** (borst 2026-11-29, `/proof/timeline`, rules `app/lib/pipelineTimeline.mjs`, page `Timeline.tsx`,
  tested): every dated change to every registered read, newest first, `?read=<axis>` for one (each paper page links its
  own). Stored = the GENERATED `app/lib/pipelineHistory.mjs` (`PIPELINE_HISTORY`, never edit by hand): backfilled once
  from the git history of `pipeline-stages.json` (`tools/pipeline/timeline.mjs --backfill`, needs a full clone) and
  appended by `watch.mjs --write` with every snapshot it writes (`timelineEvents(old, new)`: stage moves, first
  sightings, locks / clean passes / unlocks, failing on / off, the graded-exit status, final study verdicts; dated by the
  board build the watcher read, or the lock / label's own date). Merged on the page with what code already dates:
  registrations, own paper wallets (`PAPER_WALLET_RECORDS`), own judgment pages signed, the signed rule pages
  (`RULE_EVENTS`). The history replays to the snapshot's stages and holds today's locks + failing labels (test-pinned);
  no request, no grade, no comparative words.
  **Finding your way** (borst 2026-11-29): `?kind=` filters (`TIMELINE_FILTERS`: Everything · Stage moves · Locks ·
  Failing · Signed pages; each kind in one at most), a month jump (`groupRows`, anchors `m-YYYY-MM`, shown when the view
  spans 2+ months), and a receipt on EVERY row (`receiptsFor`): watcher-recorded rows + own paper wallets link GitHub's
  date-filtered commits on their record file over `RECEIPT_DAYS` 2 UTC days from the event's day (exact ISO since/until);
  signed judgment / rule pages link that page, the day before → the day after (`PAGE_RECEIPT_DAYS` 3); registrations link
  "Committed by <day>", the page's commits up to the end of the day counting began; then the page + its history. A test
  checks each commit window holds a real commit (full clone only; CI clones shallow and skips it); measured on the full
  history, every one of the 82 links lands on a commit. Read-only, no new source.
  **Verify the rules were applied to the published numbers** (borst 2026-11-29, `public/verify/pipeline.mjs`, served at
  `/verify/pipeline.mjs`, offered on the timeline page; tests `app/lib/verifyPipeline.test.mjs`): no deps, public reads
  only (`/intel/axis-backtest` + raw GitHub: the freeze page, `pipelineHistory.mjs`, `promotionLocks.mjs`, the two .mjs
  parsed as JSON, never run). (1) the freeze page's sha256 above Results = the pinned hash, the page states each bar, the
  board serves the same bars; (2) re-runs its COPY of `pipelineStage` on each read's published oos rows (main + holdout)
  and compares stage / next / gates / numbers / failing; (3) replays the timeline's locks against the lock rule (a fall
  since 2026-11-15 opens one, passes at the lost stage ≥ 7 days apart, an unlock after 2 passes + 15 events, open locks =
  the locks file). It says it does NOT recount the events (our own hourly recordings aren't published). Its copies
  (bars, lock rule, ranks, names, hash, `stageOf` ≡ `pipelineStage` on 600 seeded rows) are test-pinned: change a rule
  there = change the script too. The timeline records `lock_reset` and the served `events` on a pass / reset / unlock
  for this check.
  **CLEARED on the record** (borst 2026-12-04): the watcher also reads each clearable read's recorded verdict
  (`/signals/paper-judge/:axis`, `slimJudgment`; `--judgments <file>` offline; run with `NODE_USE_ENV_PROXY=1`) and runs
  the board's own `isCleared` on the stage, label and the locks it records → snapshot `cleared` {since, judgedAt,
  randomPct, trades}; a read turning CLEARED or losing it = a record-only `cleared` change (`CLEARED_TRIGGERS`) + a timeline
  `cleared` / `cleared_off` row (the reason from `notClearedWhy`, signalCard.mjs; filter "Cleared"). An unread verdict keeps
  the record and is an issue. The verify script's check 4 (`checkCleared`, copy `CLEAR` test-pinned to BADGE_BAR /
  isCleared) replays each entry against that day's record + the recorded verdict (PASS, BEAT ≥ 90% of ≥ 250, judged first).
- **Weekly engine review** (borst 2026-11-16, `tools/review/engineReview.mjs`, tested): reads the public API only and writes
  one page (the tide, each registered read's sides vs a random entry on that side, paper wallets, engine callers); every
  sentence follows a stated rule (`sideWords`), plus an optional plain-text "This week" note. The scheduled task "Weekly
  engine review" (Mondays 10:37 Denver) runs it, writes the note and republishes borst's private review page in place.
- **Weekly scorecard on /proof** (borst 2026-11-16, signed section in pipeline-if-then.md; rules `app/lib/weeklyScorecard.mjs`,
  job + route `workers/nexus-lab-api/weeklyScorecard.mjs`, panel `WeeklyScorecard.tsx` under the board): hourly at :29 the
  worker builds the last complete week (Mon 00:00 UTC →) once from what it stores, under NexusLock `proofWeekly`, into
  LAB_STORE `proof:weekly:{week}` + `proof:weekly:index` (sha256 each); never rewritten. `GET /proof/weekly` (index +
  latest), `GET /proof/weekly/:week` = the stored bytes (`X-Content-SHA256`). New-data per-side vs random per registered
  read, stage moves, paper as COUNTS only, calls people/engines apart with MAE/MFE medians (calls only); no regime split
  until the trend-gate judge. No scheduled task or key writes it.
- **Engine overview on /proof** (borst 2026-11-17, signed section in pipeline-if-then.md "Engine overview"; rules
  `app/lib/engineOverview.mjs`, panel `EngineOverview.tsx` above the board): live from the scoreboard /proof already loads
  + the public paper routes. The market (random long/short R, BTC 30-day return, regime day counts), a side-by-side chart
  per side (each read's new-data mean R vs a random entry, % of replays beaten; main coins or the holdout, tap a row for
  its line), the read-by-read table (cards on a phone; one sentence per read by `sideWords`), paper wallets as cards
  (n of 30, each trade's outcome, tape line; no R sums, no dollars). The weekly review imports the same `sideWords`.
- **Sealed reads** (borst 2026-11-20, `docs/research/sealed-reads.md`, SIGNED in session, pinned above Results by
  `app/lib/sealedReads.test.mjs`): the in-house signal. Its rule lives in the PRIVATE repo `StephenBorst/nexus-house-signal`
  (never copy rule text, code or numbers into this public repo, a PR, an issue or a public page before its reveal); only its
  fingerprint is public (`sealFingerprint`, `app/lib/sealedReads.mjs`: sha256 over rule / code / params, each preceded by
  `name\nbyteLength\n`), committed here + posted by borst on X; counts from the next 00:00 UTC after both. On-chain
  anchoring stays OFF (borst "no", 2026-11-20). Each fire = a public call from the house wallet within 5 min, graded like
  any call on the frozen contract (1.2× H4 ATR stop, 1.5R, 168h); live only in the app. Same bar as every read
  (`PIPELINE_RULES`), then its first 30 calls after TRADEABLE judged by the paper-judgment rules; CLEARED → the headline.
  Until then a "House signal · testing" panel tops /proof. Revealed at CLEARED or borst's date; a hash mismatch voids it.
  **On record** (`SEALED_READS`): `house-1` ("House signal", fingerprint `b71e0dfd…0c6e`, posting wallet `0x76A2…B17B`,
  borst holds its key; committed 2026-11-20, PR #397). **X post WAIVED for house-1** (borst 2026-11-21, ruling under the
  page's Results; `xPostWaivedAt`): the GitHub merge is the outside date. **Poster live 2026-11-22T19:23:28Z** (borst's
  second ruling, same Results; `posterLiveAt`, the private worker's first deploy): no sealed read counts before its poster
  runs, so the start = next 00:00 UTC after the latest of commit / outside date / poster → **house-1 counts from
  2026-11-23T00:00:00Z** (`sealedCountsFrom`; no `posterLiveAt` = not started). A later sealed read still needs its X
  post unless borst rules again. The poster = private worker `nexus-house-signal` (cron minutes 1–4, `MODE` dry | live in
  its wrangler.toml, deployed by hand from its Actions tab). **Dry runs are logged** (`sealed:dry:{name}`, last 50,
  signature-checked, never a fire or a call; `dryRuns` on `GET /sealed/:name`).
  **Fires → calls** (`POST /sealed/fire`, `routes-sealed.mjs`, rules `app/lib/sealedFire.mjs`): the private worker sends
  `{name, coin, side, fireAt}` signed by the read's OWN wallet (`sealedFireMessage`); lab-api builds the call in public
  (entry = Orderly mark, stop/target from `gradedExitLevels` on Orderly's last 81 hourly bars, `timeStopH` 168) and seals it
  into that wallet's Lab record via prepareSeal → commit. Refused: not started (unless `dryRun`), off-the-hour time,
  duplicate, same coin + side inside 24h; > 5 min late = a MISSED row, no call. NexusLock `sealedFire`. Log LAB_STORE
  `sealed:log:{name}`, public at `GET /sealed/:name` (posted / missed / every fire).
- **House caller is OFF** (`HOUSE_SIGNALS_ENABLED` deleted; gates the Catalyst caller too). Check "off" by reading
  `enabled` on `/signals/house` and `/signals/catalyst-house`, never by a quiet run. `POST /signals/house` with
  `HOUSE_SIGNALS_ADMIN` still posts by hand regardless. Keep `HOUSE_CALLER_ADDRESS` set (the dedupe reads it). On again
  only for a read that clears.
  **CLEARED-read house caller** (borst 2026-11-27, `workers/nexus-lab-api/readHouseCaller.mjs`, rules `app/lib/readHouseCall.mjs`):
  **no read is wired since 2027-01-01** (`READ_HOUSE_READS` is empty; btc_lead_lag came off with the sold list). Built for a read posting from its OWN wallet `HOUSE_READ_CALLER_ADDRESS` (0x65eC…C0C8, wrangler.toml; key held by borst, never used
  here: calls are sealed server-side). A wired read stays OFF until it is switched live: every run (minutes 8/23/38/58) re-reads the paid
  feed's gate (`soldReadGate`); refused = nothing read or posted. Graded contract (1.2× H4 ATR, 1.5R, 168h), one call per
  event, 24h per coin + side, ids `houseread-…` (callDedupe proof). Left out of pulse + weekly counts. Status `GET
  /signals/read-house` (never signals). house-1 (`0x76A2…B17B`) and HOUSE_CALLER_ADDRESS untouched.

## Calls (human + house) — graded from public price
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
- **Import from X** (borst 2026-12-18, MVP; rules `app/lib/xCallImport.mjs`, dialog `app/components/XImportDialog.tsx`,
  read route `GET /x/post/:id` `routes-xpost.mjs`, tested `xCallImport.test.mjs` + `xImport.test.mjs` + `routes-xpost.test.mjs`):
  "Import from X" on /feed takes a post link (read server-side from api.fxtwitter.com, origin-gated, 20/min/IP, good reads
  cached 10 min; a failure asks for the text) or pasted text, pre-fills coin / side / entry / stop / target (never
  invents one: missing = named; both sides = no side; no target = 1.5R, said; extra targets = the first, said), the trader
  checks every field, and it publishes through `appendToLab` like a Thesis Engine call (`startedFrom: "x-post"`, notes
  empty). **The grade starts at the Nexus post** (server clock + live mark), never the post's time (which is shown, from
  the snowflake id): grading the tweet's time would let anyone import only winners. Nexus can't verify authorship: the
  link is the source, the call is the importer's. `sourcePost` = the canonical `https://x.com/<handle>/status/<id>` only
  (`cleanSourcePost` in labWrite `withCleanSource`; /feed spreads the call), frozen at publish; cards + the call page show
  "From X · @handle ↗". Nothing goes on-chain (anchoring is off): never call it "onchain".
- **Share sheet → Import from X** (borst 2026-12-19; rules `app/lib/shareImport.mjs`, tested `shareImport.test.mjs`): the
  manifest's `share_target` (GET `/feed`, params share_title / share_text / share_url) puts Nexus in the Android share
  sheet. On /feed mount the first valid X status link in share_url → `import` (our own short form, `/feed?import=<link>`)
  → share_text → share_title (Android often puts the link inside the text, with `?s=46&t=…`) opens Import from X with it
  and reads the post once (`XImportDialog initialLink`); nothing posts. Every share param leaves the URL via
  replaceState (a refresh never re-opens it); `?board=` / `?x=` are untouched. No valid link = nothing opens. The Play app
  is a TWA: it shows in the share sheet only after a re-packaged release (`docs/android-app.md`).
- **X handle records + verified authorship** (borst 2026-12-18; rules `app/lib/xHandle.mjs`, routes `routes-xhandle.mjs`,
  page `/feed/x/:handle` `app/pages/feed/XHandle.tsx`, also `/feed?x=@handle`; tests `xHandle.test.mjs` + `routes-xhandle.test.mjs`):
  `GET /x/handle/:handle` = every public imported call naming that handle (any wallet; one row per post, the FIRST Nexus
  post of it), counts, win rate, net R (sum of each closed call's own R), "Community-imported · unverified" unless bound.
  Index from one `lab:*` scan, Cache API 5 min. **Claim:** code = "nexus-" + 10 hex of sha256(wallet|handle|issuedAt),
  24h, in the account's bio or a post FROM it posted after issue; the wallet signs `xClaimMessage` (its own message, not
  the Lab or trading signature; EVM only); `POST /x/claim` reads X via fxtwitter server-side, 6/min/IP + 10/10min/handle,
  X down = 502 "try again", nothing written. Bindings LAB_STORE `xhandles:v1` (strict read, NexusLock `xHandles`; a later
  valid claim by another wallet moves the handle, logged). "Verified author" = the call's wallet IS the bound wallet,
  worked out on read (/feed sets `sourceVerified`; `withCleanSource` drops any stored / client copy). Grading untouched.
- **X link cards** (borst 2026-12-19, rules `app/lib/xHandleMeta.mjs`, tested `xHandleMeta.test.mjs`): `functions/feed/x/[handle].js`
  (`gateXHandlePage`) writes the handle's record into the head from `GET /x/handle/:handle` (edge 60 s, 2.5 s): verified = "@h ·
  Verified on Nexus" + the VERIFIED WALLET'S OWN slice (never the community record); unverified = "Community-imported" + "Unverified:"
  in the description; bindings unread = neither claimed; nothing imported / any failure = "@h on Nexus" + no numbers, always 200.
  `/feed?board=x` gets the board's static card (`gateFeedPage`). **The picture** (borst 2026-12-19): `GET /og/xhandle/:handle(.png)`
  (`routes-xhandlecard.mjs`, view `app/lib/xHandleCard.mjs` `xHandleView`, the ONE split both the words and the picture read):
  mono (cards stay mono), Net R the only green/red; records unread = a plain card that says so, never "no calls". og:image points
  there only when the shown slice has calls (`xHandleImageUrl`, `?v=` = state + numbers: a current `v` cached 1 day, else 60 s).
  **Share on 𝕏** (borst 2026-12-19, `xHandleShareText` / `xHandleShareLink` / `xHandleTweetHref` in xHandleCard.mjs, tested
  `xHandleShare.test.mjs`): beside "Share card" on /feed/x/:handle, X's composer with the post + the PAGE link carrying the card's
  `?v=` (X keeps a card per URL, so a moved record unfurls fresh; the page + Function ignore it). Same split; an unverified post
  names the account with NO "@" (a stranger's share never pings it); offered only when the unfurl has a picture; ≤ 280 with the link.
  **After a claim** (borst 2026-12-19, `claimSharePrompt` in xHandleCard.mjs, tested): the page waits for a re-read AFTER the claim
  (`claimedAt` / `loadedTick`), then: verified for THIS wallet with calls = "𝕏 Share your verified record" (the same post + link);
  verified with no own call = "Import your first call"; the re-read not showing it yet = "Check again". Never judged on the claim reply.
  `/feed?board=x` gets the board's static card (`gateFeedPage`). Image = the site card (no per-handle PNG yet).
- **Verified badge + share tip in Import from X** (borst 2026-12-19; rules `lookupVerified` / `importBadge` / `verifiedOf` /
  `SHARE_TIP` in `app/lib/xHandle.mjs`, route `GET /x/verified/:handle` routes-xhandle.mjs = the binding alone, one KV read,
  no lab:* scan, 503 `verified_unread` when unread; tested): once a link parses, the dialog shows "Post by @handle" and asks
  who holds it, `VERIFY_LOOKUP_MS` 2.5 s max, aborted after; slow / failed / unclaimed = no badge, nothing blocked (fail
  open). "Verified author" ONLY when the connected wallet IS the bound wallet (its one meaning); anyone else importing a
  claimed handle's post sees "Verified on Nexus" + that their import posts as a community import. Display only: grading
  and `sourceVerified` (worked out on read) untouched. With no link yet (and not opened from the share sheet) one line
  says the post can be shared to Nexus from Android's Share menu.
- **Post-claim nudge + posted record line** (borst 2026-12-19; rules `claimNudgeLabel` / `postedRecordLine` in
  `app/lib/xHandle.mjs`, tested): right after a successful claim on /feed/x/:handle the claim box shows one button that
  opens Import from X ("Import your first X post" only when the verified wallet has 0 calls; "another" after; unread =
  "an"). Above it, when the refreshed record shows the wallet already imported from the handle, `earlierImportsLine`:
  "Your 3 earlier imports from @handle now count as verified." (true on read, nothing rewritten; 0 / unread = no line). The dialog's posted state reads the SAME `/x/verified` lookup as the badge: bound wallet = "Counts on @handle’s
  verified record."; another wallet / unclaimed = "Community import: it counts on your record…"; unread = no line
  (never guessed); + "See @handle’s record". Display only: `sourceVerified` is still worked out on read.
- **Verified X authors board** (borst 2026-12-18; rules `verifiedLeaderboard` / `xBoardRowView` in `app/lib/xHandle.mjs`,
  route `GET /x/leaderboard` routes-xhandle.mjs, UI `app/pages/feed/XAuthorsBoard.tsx` = Ranks → "Verified X", beside
  "Callers", never merged): CLAIMED handles only, each on its verified wallet's OWN slice (`handleRecord(...).author`, the
  exact numbers /feed/x/:handle prints; community imports never rank). Ranks from `X_RANK_MIN_CLOSED` 5 closed calls (the
  callers board's floor); below it = "Needs N more closed calls to rank.", unranked. Order Net R → more closed → win rate
  → handle; losses included (no net-positive filter). Same 5-min cached index as /x/handle (`cachedImportIndex`, one
  key); unread bindings / records = 503, never an empty board. A row opens /feed/x/:handle.
  **Its link card** (borst 2026-12-19; view `app/lib/xBoardCard.mjs`, route `GET /og/xboard(.png)` `routes-xboardcard.mjs`, tests
  `routes-xboardcard.test.mjs`): the top 5 ranked by the board's own words (#, @handle, closed, win %, Net R green / red),
  footer "Verified X handles only · Graded from Nexus post time". `/feed?board=x`'s gate (`gateFeedPage`) reads
  `/x/leaderboard` (2.5 s, edge 60 s) and points og / twitter:image at `/og/xboard.png?v=<fnv1a of what's printed>` only
  while ≥ 1 author ranks; empty / error / slow = the site card, words unchanged, never a 500. Cache as /og/xhandle:
  current `v` 1 day, else 60 s; unread = a plain card, PNG failure = SVG.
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
- **Stale reads** (2026-11-21, `app/lib/staleReads.test.mjs`): the call page, the trader profile and the sim status poll
  guard every write after a fetch (`live` / `stop`), so tapping from one call / trader / run to the next before the
  first read lands never shows the first one's data on the second's page.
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
- **Trader profile** (`/feed/trader/:wallet`, rules `app/lib/profileRecord.mjs`, 2026-11-15): calls = the wallet's own
  published rows from /feed (`profileCalls`: no agent rows, which carry "Nexus Agent", no resolution rows); the WIN RATE /
  AVG R tiles read the grader's record (`/theses/process`, one shared request) like the share card and rank
  (`recordTiles`); no "BEST R:R"; the agent card = LIVE trades booked at the fill, not a graded record.
  `/agents/standing/:addr` takes a 0x address only (it feeds a Supabase `ilike`; "%" summed every wallet).
- **Risk in R** (borst 2026-11-16, rules `app/lib/recordRisk.mjs`, tested): from the grader's record (`computeCallerStats`
  `a.resolved`, ordered by CLOSE time `closeAt`): profit factor (null = no loss yet, never infinite), max drawdown of the
  running R total, worst losing run, expectancy + 95% range (mean ± 1.96·sd/√n). Shown only from `RISK_MIN_CALLS` 20
  graded calls (else "N so far, M to go"); a range that includes zero says "not yet distinguishable from break-even". No
  Sharpe (calls aren't evenly spaced returns). Served as `risk` on `/theses/process/:w` and `/theses/leaderboard` rows;
  `RiskRecordCard.tsx` on trader profiles + Lab Analytics (`WalletRiskCard`), `riskBrief` on /proof caller rows.
- **Trade on a Feed card** (borst 2026-12-29, `callTradeHref`, tested): every open call, wallet connected or not, opens /perp with its coin + side; the caller's levels never ride. Prices on a
  call go through `callPx` (`app/lib/callPx.mjs`), never `toFixed(2)`: PUMP read "$0.00".
- **Feed's top** (borst 2026-12-25): no hero, rule sentence or watch-only banner. Row 1 = Feed | Ranks · sort pill · Import; row 2 = search · Filters. On a
  phone or tablet the floating ◆ is off on `/feed` itself (it sat on the cards) and a ◆ sits in the controls (`launcherRules.mjs`); pages under /feed keep it.
- **The Feed draws its newest 20 at once** (borst 2026-12-31, `app/lib/feedFirst.mjs`, tested): `GET /feed?page=first` = those 20, each caller's WHOLE record, the total; served from a stored
  copy rebuilt behind the visitor (30 s). This device keeps the last one (`nx_feed_first_v1`). `/feed` itself is always read fresh and loads behind it. Only the plain newest-first list may be drawn from
  the first page: a search, filter, sort or Ranks waits for the whole feed. A failed read is said, with Retry. Like / comment counts are asked for the calls on screen only (the server answers 200 at most).
- **Feed honesty pass** (borst 2026-11-28, pinned by `app/lib/feedHonesty.test.mjs`): Contested = who holds each side +
  each side's own graded record (no weighted split bar, no "% split", no "◆ LONGS have the record here · edge");
  Contrarians = average R against the crowd's lean + the gap vs their with-crowd calls (no "edge"); trader cards show
  "Against the crowd +XR · N", "Bigger calls +XR vs smaller" and the best market-state slice WITH its average and count
  (no Fader / Calibrated badges, no "Plan N" 0–100 score); no desk score or profile BOARD SCORE (`ORDER_LINES`); the
  sort is "Most copied" (was "Trending"); low leverage in ink (sides and takes wear their colour since 2026-12-28).
- **Ranks:** only graded callers, in the grader's order, then emerging unranked. No self-scored REP anywhere; Rep Score
  code is deleted. Merit ranks (`rankCaller`): Signal / Sharp / Apex. Identity card = `app/lib/identityCard.mjs` on
  `loadIdentity`; no badge unless the grader gave one.
- **Copy Trades tab** (`CopiesView.tsx`, borst 2026-11-26, rules `app/lib/copyMatch.mjs`, tested): a copy is PRIVATE and
  the grader grades only public calls, so a copy never gets its own grade (the tab used to say "3 open" forever). Each
  copy reads its ORIGINAL from /feed (`findOriginal`: the `copiedFromId` both copy modals save since 2026-11-26, else the
  caller's public call with the same coin / side / entry / stop posted before the copy) and shows the grader's outcome in
  words (`originalState`), what you changed from the caller's plan (`planDrift` / `driftLine`: "the original's grade is
  the caller's plan, not yours"), how late you copied and whether its entry had already traded (`copyTiming`), and per
  caller "Their originals: …" (`originalsLine`) + the grader's risk lines from `/theses/process/:w` (`riskLines`).
- **Trading Log tab** (`TradeLog.tsx`, borst 2026-11-26, rules `app/lib/tradeLog.mjs`, tested): the account's closed
  Orderly positions (`/v1/position_history?limit=500`, realized P&L as Orderly reports it) by local day. One win rule
  everywhere (P&L > 0; $0 = flat, in neither filter); the calendar card = the MONTH on screen (`monthStats`; it used to
  print all-time P&L beside the month's days); TODAY works; prices via `fmtPrice` (4 sig figs under $1, never "$0.00");
  search = coin, "2026-11-05" / "nov 5" / "11/5", or a month; the day view = net, best / worst trade, net per coin, hold
  time; `coverageLine` names Orderly's 500 cap. Direction in its side's colour, no decorative dots, no filling bar.
  **One summary, three views** (borst 2026-12-18): the list view's bar, the calendar's month and /portfolio read ONE rule,
  `daySummary` / `listSummary` / `dayAmount` in `app/lib/pnlCalendar.mjs` (P&L, win %, days, green / red / flat; a $0 day or
  total = flat "$0.00", never green; a row with no close time counts nowhere); `monthStats` is gone. Parity on 400 seeded
  trade sets in `pnlCalendar.test.mjs`.
- **Analytics tab** (`AnalyticsView.tsx`, borst 2026-11-26, rules `app/lib/analyticsRules.mjs`, tested): rows sorted
  oldest → newest once (`chronological`; the curve + bars plotted Orderly's own order under an "oldest → newest"
  label); every dollar signed (`perfRows`: avg loss / worst trade used to print "$13.70"); NO Sharpe / Sortino (uneven
  dollar trades; YOUR RECORD carries expectancy / PF / payoff / drawdown); best hours = hours with ≥ `SLICE_MIN_TRADES`
  trades by net $ (`peakHours`; one lucky trade used to top it), the strip in ink by count; weekdays vs weekends with
  "—" for none (`weekSplit`); win rates in ink; ONE strengths / leaks list (WHERE THE MONEY GOES; the edge card's own
  3-trade list is gone); the 500 cap named (`coverageLine`). The deep fold's PERFORMANCE ANALYSIS card is gone (dupes).
- **Public only:** share cards, permalinks and `/verify` answer `isPublicCall` (public, not holders-only, not a
  copy) → else 404. The call page's HTML meta comes from `GET /thesis/:w/:id/meta` (stored call, current stamps only).
- Orderly's trading API is private per account; the public dashboard indexer
  (`orderly-dashboard-query-service.orderly.network`) is not (Smart Money uses it).

## Signatures + auth
- **Lab signature** (`labSaveMessage`, `app/lib/labAuth.mjs`; EVM or Solana; valid 24h; body only, never stored, never
  in a URL) is required for: Lab writes + full read (`PUT /lab`, `DELETE /lab/.../thesis`, `PUT /profile`, `POST
  /lab/:a/read`), comments, reactions, takes, follows, notifications (read = `POST /notifications/:w`; GET 401),
  push subscribe/topics, the Telegram link, `/ops/revenue`, desks (create / join / leave, `routes-desks.mjs`, since
  2026-11-28). `socialAuth.mjs provenWallet`; client `useLabAuth` / `sendSigned`. `labAuthScope.test.mjs` fails if a new
  file accepts it or a use isn't named in the message. The Bankr skill's copy of the message must match word for word.
  **Message v2 (2026-11-28):** the text now ends "…phone alerts, Telegram link and desk membership." The worker also
  accepts the frozen older text (`labSaveMessageV1`) everywhere it named the use (`legacyOk`, default true), so day-old
  signatures and the Bankr skill's copy keep working; desks refuse it (`legacyOk: false`, reason `resign`). The browser
  caches a signature with its text version (`m`, `LAB_AUTH_MESSAGE_VERSION`) and never reuses an older one. Update the
  Bankr skill's copy in BankrBot before ever dropping `labSaveMessageV1`.
- **Desks never take the trading signature** (2026-11-28, `routes-desks.mjs`, tests `routes-desks.test.mjs` +
  `app/lib/desksAuth.test.mjs`): they used to verify `walletSig` = 'nexus-trading-key-v1' (the key seed), signed through an
  injected wallet and cached in sessionStorage. Now the Lab signature only; a body carrying `walletSig` is refused (400
  `trading_signature_refused`, never read); every mutation under NexusLock `LOCK_KEYS.desks`; leave refuses a non-member.
- Notification text names the author the server FINDS (`verifiedAuthor`) and the stored market/side, never the body's.
- **Trading signature** 'nexus-trading-key-v1' seeds agent keys: body only (`/positions`, `/balance` refuse it in a URL).
  Nothing stores a seed (`scrubStoredSeeds` removes old ones; a test fails if index.js writes `seed`).
  `/account-snapshot` is retired (410). `/proxy/register-key` stores only on `success === true` with the SIGNED key.
  It is a fixed message, so a wallet's signature never changes or expires: a leaked copy can't be rotated by
  re-signing. **Revoked wallets** = worker var `REVOKED_TRADING_WALLETS` (addresses, never the signature):
  `revokedTrading.mjs` refuses their signature in front of every route (403 `trading_signature_revoked`), and the
  Bankr register/deposit flows by `walletAddress`; withdrawals and `/balance` + `/positions` stay open. It doesn't stop
  the derived key at Orderly directly: withdraw, then `POST /proxy/bankr-remove-key {walletAddress, bankrApiKey}`
  (`routes-removekey.mjs`: Bankr signs as the owner, refuses `withdraw_first` while funds or positions remain, removes
  the key at Orderly signed by itself, confirms with the public key lookup; never returns the signature).
  Listed: `0xd9f7…b449` (until a new signing message is live).
- **Auth v2** (`docs/auth-v2-spec.md`, signed off 2026-10-27): random Orderly keys registered via `AddOrderlyKey` (30 days,
  one per wallet) + a 24h trading session that derives nothing. Built step by step; step 1 = `app/lib/tradingSession.mjs`
  (one message builder for client and worker) + `routes-session.mjs` (`checkTradingSession`; `POST /v2/session/end-all`
  ends every session issued before the caller's, the stamp `auth:sessions-after:{addr}` only moves forward). No live
  route accepts a session yet. **`AUTH_V2_KEYS = "true"` in lab-api wrangler.toml since 2026-11-06 (borst):
  additive, v1 walletSig unchanged; test on 0xd9f7…b449's way back before the skill moves.** Step 2 (built 2026-10-31): `v2Keys.mjs` +
  `routes-key.mjs`: random 32-byte keys, AddOrderlyKey `read,trading`, 30 days, sealed in `v2key:{addr}` (NOT
  `agent:key`); `/v2/key/begin|complete|remove` (session; complete/remove also need the challenge, always on) and
  `/v2/key/bankr-register`; rotation removes the old key signed by the new one; NexusLock `LOCK_KEYS.v2Key`. Nothing
  reads the stored key until step 3. #14 is closed into the spec (challenge = §C; `/trade` + kill session-only).
  Step 3a (built 2026-10-31, same flag): the 10 trading routes accept `{walletAddress, session}` and sign with the stored
  key (`tradingSigner.mjs v2Signer`: 409 `key_required` / `key_expired`); v1 `walletSig` branch unchanged beside it;
  `/trade` dropped its per-trade challenge. Step 3c (built 2026-11-03, same flag, `withdrawV2.mjs`): `/proxy/bankr-withdraw`
  uses the stored key for a wallet WITH a `v2key` record (Bankr signs only the Withdraw, which must recover to the
  wallet); `/withdraw/prepare|submit` take a session, submit always needs the `withdraw` challenge bound to the signed
  units. A `read,trading` key can drive a withdrawal the wallet signs (Orderly's SDK registers that scope) but can't
  withdraw alone. Second switch `AUTH_V1_REGISTER_OFF="true"` (`v1Registration.mjs`, unset): `/proxy/bankr-register` →
  the v2 Bankr registration, `/derive-key` + `/proxy/register-key` → 410, `/register-orderly-key` → the v2 page
  (`GET /v2/session/new` mints the unsigned session). Flip it when the Bankr skill moves (step 4), not before: the skill
  trades with walletSig. Step 3b (built 2026-11-06, same flag, `agentAuth.mjs` + exec `agentKey.mjs`): agent + TWAP
  mutations take a session too; going live with one stores a POINTER `{v:2, ref:"v2key"}` in `agent:key` / `twap:key`
  (never the secret) once `v2key:{addr}` is active; exec follows it to the current key (a missing key throws, so closes
  retry), opens nothing whose max hold ends after `expiresAt`, alerts daily from 3 days out; kill has no challenge.
  Session path, always on: arming AUTONOMOUS or raising capital/leverage needs the §C challenge (`configChallengeNeeded`,
  `sessionChallenge`); `/v2/key/remove` refuses under a live agent position or active TWAP (`keyInUse.mjs`).
  Next = step 4, the Bankr skill PR.
  **PR 4b-1 (borst 2026-12-20, `sessionCaller.mjs` `sessionOrV1Caller`, tested `sessionCaller.test.mjs`):** the identity-only
  routes that took walletSig alone (`/wargame`, `/agent/backtest`, `/agent/backtest/sweep`, `/agent/validate`, `/arena/register`,
  `POST /smart/watchlist`, `/creator/claim`) also take `{walletAddress, session}` (AUTH_V2_KEYS); walletSig unchanged beside it.
  KILL is pinned as owner proof only, never the confirmation challenge. 4b-2 (Settings key row) and 4b-3 (screens + going live) and 4c (the old signature off) are built; next = the Bankr skill.
- **Settle PnL** (`workers/nexus-lab-api/settlePnl.mjs`, read from Orderly's SDK 2026-11-06): GET `/v1/settle_nonce` (key-signed)
  → the WALLET signs EIP-712 `SettlePnl {brokerId, chainId, settleNonce, timestamp}` on the on-chain domain (`0x6F7a…D203`)
  → POST `/v1/settle_pnl {signature, message+chainType "EVM", userAddress, verifyingContract}`. An empty `{}` settles nothing
  (every path did that until 2026-11-06). Bankr withdraws settle via Bankr's signature (`runSettle`; a failed settle =
  502 `settle_failed`, nothing re-sent). `/settle-pnl`: `bankrApiKey` = one call; else prepare (typed data) → submit
  `{message, signature}`. Orderly's -1117 ("no PNL to settle") = nothing to settle, not a failure (`nothingToSettle`:
  runSettle stage `nothing`, /settle-pnl 200 `nothingToSettle:true`, the withdraw retry carries on; 2026-11-09, live on
  0xd9f7…b449). The code-78 retry sizes from `/v1/positions` `free_collateral`, never the holding; `withdrawnAmount`
  = what Orderly accepted (0 on a refusal).
- **Telegram:** `POST /tg/link {wallet, labAuth}` → one-time code; `/start <address>` links nothing. Webhook secret
  derived from `TELEGRAM_TOKEN`; check `GET /tg/status` after a deploy.
- **Holders gate:** `POST /feed/holders {address, ts, sig}` (since 2026-11-27; GET = 405, the signature used to ride in
  the URL) = signed challenge (`holdersRoomMessage`, one copy in `app/lib/holdersRoom.mjs`, shared.mjs re-exports it) +
  on-chain `balanceOf ≥ OPERATOR_MIN`; `OPERATOR_MIN` must match the frontend OPERATOR tier (50M). No Base RPC answer =
  503 `balance_unread`, never "not a holder". `lab:*` paged to the end (`kvList.mjs listAllKeys`), the built feed kept
  60 s (`feed:holders:v1`). The room (`HoldersRoom.tsx`, rules holdersRoom.mjs, tested) signs with the CONNECTED
  wallet's provider (`useLabWallet`), an unread balance says so (never "LOCKED"), the lock names your balance + what's
  left, and each row shows levels, the note and "The author marks it: …. Not graded." (holders calls are private, so
  the grader never grades them); R:R in ink.
- **appkv (Bankr) is not private:** no credential of any kind goes there. Tracker plan = `docs/bankr-tracker-spec.md`
  (positions from public `/smart/xray`; orders refreshed on demand in chat). `/order-history` answers a refused Orderly
  read with 502 `orderly_error`, never an empty book.
- Never put a wallet key or signature in a routine or a scheduled task.

- **A live agent's daily limits** (borst 2026-12-24, `configChallengeNeeded`, tested): on the session path, raising `maxDailyLossUsdc`, `maxTradesPerDay` or
  `maxDailyLossR` (or switching that one off) needs the fresh confirmation signature, like size and leverage; lowering never does. **Restarting
  a stopped live agent needs it too, settings unchanged** (`runningConfig`: a route that switches an agent on compares with what is RUNNING, null when
  stopped or unread, never with the stored config). `paper/reset` zeroes the
  day's counts only for a PAPER agent (`paperReset.mjs`): nothing else in lab-api may touch a running day. The old walletSig path has no such
  step (the Bankr skill still uses it): it closes when the skill moves.
- **Which entries an agent may open** (borst 2026-12-26, Tier 1 PR A; rules `app/lib/agentEntryRules.mjs`, tested on the deployed exec in `liveExecution.test.mjs` 1f). House paper
  runs skip every line of this (`isHousePaper`): their records are frozen. (1) **A waiting direct order holds everything else**: no strategy, webhook or copy entry. Ended unfilled
  (expired / cancelled / refused / not filled) or closed on Orderly = the agent switches off, unless `resumeSignals`; `DELETE directive` marks it CANCELLED for exec, never deletes an armed
  one. `state.activated_at` (stamped by all three ways on) = an older order never switches it off again. (2) **Only `config.symbols`, for every source**; an empty list = none, except a paper `EXTERNAL`
  agent (Arena). (3) **Direct orders** stay inside the agent's own margin + leverage, stop 0.25 to 5%. (4) `capsRefusal` also holds a live agent's leverage (1 to 20), stop and hold to the
  Agent tab's own ranges (test-pinned). (5) **OI_DIV_4H never trades live** (`PAPER_ONLY_MODES`; Basis fade and REGISTERED_READ are open to Assisted and Live since 2026-12-29): no route stores it live, exec opens nothing for it; stepping down to ASSISTED always works. (6) **TWAP is
  closed for everyone** (`TWAP_OPEN` false, twapGate.mjs) until its slices go through `sendOrder`: exec stops a running one. lab-api refuses first, exec asks again: exec's check is the one that counts.
- **Trades from chat** (borst 2026-12-26, steps 3A + 3B + 3C; run `workers/nexus-lab-api/tradeRun.mjs`, routes `routes-trade.mjs`, tested on a failing stand-in Orderly in
  `routes-trade.test.mjs`): `POST /trade` + `/close-position` + `/cancel` + `/order-status` + `/set-sl-tp` + `/trail-stop`. Stop + target go INSIDE the entry (one BRACKET, body pinned to
  Simple's), then the stop is read back over ~6 s; not there = what THIS trade added is closed, reduce-only (409 `closed_no_stop`); a close nobody confirmed = 502
  `check_positions`, never ok. **One trade, once:** the id = wallet + market + side + dollars (or the caller's `clientOrderId`), a lease held 10 min, Orderly's lists searched
  first, and that question comes before margin / stop checks (a retry must never read "nothing was placed"). Leverage is set for the ONE market (without `symbol` Orderly
  changes every market on the account), over its max = lowered and said, refused = no trade. No stop = still placed, with "No stop set". A close is sized from the position.
  **Limit orders** (3B, `limitRun.mjs`): `orderType:"LIMIT"` + `price` (snapped a buy down, a sell up, and said). Stop + target sit inside the order and are judged against the LIMIT price; while it waits they are
  "attached", never "on". An order that doesn't show its stop is cancelled. Part filled at once with no stop seen = the rest cancelled, that part closed. Nobody watches a waiting order: `/order-status` says loudly when a
  fill has no stop to be seen. `/cancel` takes a waiting entry only, never a stop or a position, and says done only when Orderly reads it done. An identical limit still waiting is never placed twice.
  A stop still inside a waiting order is never counted as on, and closing a position leaves it. An unread stop list is "not known", never "no stop".
  **An open position's stops** (3C, `exitRun.mjs`): `/set-sl-tp` sets or MOVES (edit in place, a missing one added beside; this path cancels nothing, so a failed move leaves the old stop). EVERY stop on
  that position goes to the new price, and one must cover all of it. Wrong side of the mark or past liquidation = refused. `stopLoss:"breakeven"` = both taker fees at the market's own rate
  (`marketFees`), refused until the price is past it, and never loosens a better stop. `/trail-stop` `percent` | `distance` = Orderly's `TRAILING_STOP` by Simple's own `runStop`.
  `/close-position` `percent` | `quantity`: reduce only, once per ten minutes (a new `clientOrderId` = again); a misspelled part field is refused, never "close all". Afterwards sized exits + the
  trail are cut to what's left (never a waiting order's), and one Orderly dropped is put back. A full close cancels sized exits + the trail. Chat can never take a stop off.
- **Every live loss counts, and no live trade risks more than the day has left** (borst 2026-12-26, Tier 1 PR B; tested on the deployed exec, `liveExecution.test.mjs` 1g + 1h). LIVE only: no
  paper record's size or count changed. (1) **A close the agent didn't make** (Orderly's stop, its owner by hand, a liquidation; `nexus-agent-exec/outsideClose.mjs`) is read from Orderly's `/v1/trades`, then
  `/v1/position_history`, and booked like any other: daily P&L, losing streak, `agent_trades` (reason `SL` when a resting stop fired, `OUTSIDE`, `LIQUIDATED`), callback. Part closed by hand = its own row.
  Until it can be read the record stays (`position.gone`) and nothing opens; after 10 min the loss counts at the worst price known, never a gain, never on the public record. (2) **Before any live
  order** (`dailyBudget.mjs`): loss at its own stop + 3 bps each way must fit in `maxDailyLossUsdc` + the day's P&L; too big = made smaller (`position.cut`, a DCA ladder whole), too small to
  place = `last_skip` `daily_budget`, and a direct order ends. It bounds the loss at the STOP, not a gap past it; the day's P&L itself is price only, no fees. (3) **One close, one row:** `logAgentTrade` asks the
  record for the closing order's id before it writes; `state.last_entry_cid` keeps an old entry note from being booked twice.
- **Entry safety** (borst 2026-12-26, Tier 1 PR D; LIVE only, no paper record changed; tested on the deployed exec, `liveExecution.test.mjs` 1j). (1) **One bad price closes nothing**
  (`nexus-agent-exec/priceCheck.mjs`): an exit on price needs Orderly's public price AND the price it gives our own position to agree; a jump over 5% is read twice; apart = no price exit, and on the
  third minute our own position's price decides. A real crash both agree on still exits the same minute. The time limit, KILL and the resting stop never wait. (2) **Before every live order that adds**
  (entry, DCA order; `entryQuality.mjs`, unread = no order): price near its index (3%) and its order book (1%), $10,000+ traded in 24h, the position ≤ 5% of that, spread ≤ 30 bps, the
  size fits the book both ways within 30 bps, and a 0.5% `slippage` cap on the order. **An exit never carries a cap.** (3) Leverage above the market's own max is lowered and said; Orderly refusing it =
  no order (the reply used to be ignored). (4) The stop resting on Orderly must sit within 90% of the way to liquidation (Orderly's formula, pinned to `bracketLiqEst`). (5) Delisted = no live entry, owner +
  ops told. A held entry is kept once an hour as `last_skip` `by:SYMBOL`; a waiting direct order's owner is told. No whale rule: that would be a read of its own.
- **Security pass** (borst 2026-12-24, tested `unsignedRequests`, `agentCallback`, `requestBody`, `securityHeaders`): lab-api has NO Orderly account of its
  own and never reads one: a trading request with no session or walletSig = 401. A push-callback secret + URL never
  leave the server: reads say `callbackSet: true`, a save that sends the mark back keeps them, `callbackUrl: ""` turns them off (`agentCallback.mjs`; every new
  reply that carries a config or a strategy goes through it). A directive or a chat activation waits for a pending kill in ANY mode. An unreadable `v2key`
  record = 503 `key_unread`, never "no key" (`readKeyRecord`). Every proxy that carries one of our keys goes through `keyProxyGate` (our own pages + a per-IP
  budget). Bodies are capped before the signature gates read them (1 MB; Lab record 10 MB, chart 2 MB). Security headers go on in `edgeFetch.mjs`, once.

## Locks (KV has no compare-and-set)
- `NexusLock` Durable Object (`lock.mjs`, binding `NEXUS_LOCK`, migration `v1-nexus-lock`). `withLock` /
  `lockFor`; busy → `LockBusy`, unreachable → `LockError` (paid paths stop before money moves). Keys in `LOCK_KEYS`:
  payment-tx redeem, sim credits, sim daily cap, thesis registration, arena operators, hosted-AI counter.
- A new read-modify-write on money or a capped budget takes a lease. Tests run each race unlocked (both win) and
  locked (one wins) in `lock.test.mjs`.

## Leaderboard integrity
- Supabase `agent_trades`: RLS on, SELECT-only for anon; exec writes with `SUPABASE_SERVICE_KEY` (the only writer: if
  trades stop appearing, that secret is wrong; canary `supabase log failed`). `CREATE POLICY` doesn't enable RLS and
  policies are OR'd: verify, don't assume.
- Rows carry Orderly `entry_order_id` / `close_order_id`; "auditable insert REJECTED" in exec logs = investigate.
- **Live rows book the exchange's fill, not the mark** (since 2026-11-06): after each live market order (entry, DCA add, partial TP, close) exec books the size Orderly EXECUTED at its `average_executed_price` (`sendOrder`), else the mark. The position carries `entry_fill`
  ("exchange" | "mark" | "paper"). Rows before this date are mark-priced (no slippage shown). Paper is unchanged.
- **Live slippage** (borst 2026-11-13, `app/lib/slippage.mjs`): at each live market order (entry, DCA add, partial,
  close) exec records the exchange fill vs the mark it decided on, bps signed so + = paid worse, in `state.live_slip`
  (last 100; only `source:"exchange"` fills, a mark fallback is unknown, never 0). `GET /agent/:a/slippage` + the
  Lab's LIVE EXECUTION line. Record only, nothing trades on it; paper has none by construction.
- `GET /agents/ledger` + chain (hash-chained in lab-api). **On-chain anchoring is OFF** (`ONCHAIN_ANCHOR_LIVE = "false"` in
  nexus-ledger-anchor + lab-api wrangler.toml; borst 2026-11-26 "keep it off, $0"): `NexusLedgerAnchor`
  `0x57a698df84a44F3dA3dac3E08CA455a55A4eff84` (dedicated signer, `ANCHOR_PRIVATE_KEY`) is deployed but posts nothing;
  never say "anchored on Arbitrum" in copy. The call-ledger hash has a fixed field list: changing it breaks the chain.

## Engagement surfaces
- `/agents/live` (uPnL from public marks; humans opt in via signed `POST /live/publish`, ~6-min TTL), Desks (score =
  members' graded calls via `computeCallerStats`), `LiveAlerts`. Sparse at cold start by design.
- **Lab pulse** (`GET /calls/pulse`, `routes-pulse.mjs`, rule `app/lib/callPulse.mjs`, 5-min KV cache, CORS `*`):
  open calls (entry traded) + graded in 7 days + the last grade + the /proof headline read from the scoreboard's
  own cache (`axisbtCacheKey`). **People and our engine callers counted APART, never blended** (borst 2026-11-05):
  top-level = people, `engines` = the wallets in worker var `ENGINE_CALLER_ADDRESSES` ("Ember", "Ember M", the Bankr scanners' `0xbce4…f432`, our sealed in-house signal `0x76A2…B17B` since 2026-12-26: a sealed read's wallet is always an engine, test-pinned); both house callers (`HOUSE_CALLER_ADDRESS`, `HOUSE_CATALYST_ADDRESS`) left out; no copies. Rows carry the
  caller's display name (`caller`) + `engine`; a week with no people (`showPeople`) leaves the people part out of the strip, the share post, the card and /proof's first paint; `engineRecords` = each engine's all-time graded record (graded, wins, net R; since 2026-11-16 EVERY engine wallet with
  a Lab record gets a row, + `posted` and `lastPostedAt`, pulse v6)
  → /proof's "Our engine callers" fold (losses included, "not a signal service"). Each engine row carries a plain
  line of what it trades (`ENGINE_NOTES` in proofCopy.mjs, keys pinned to `ENGINE_CALLER_ADDRESSES`). Public names (borst
  2026-11-06): `0x3b2c…bfe4` = "Ember", `0x493d…c086` = "Ember M" (Ember's breakout track). `0xd9f7…b449` was "Engine A"
  (STOPPED mid-October 2026; the A/B comparison is CLOSED as not runnable, engine-ab-prereg.md Results 2026-11-07). Since 2026-11-08 it is "Apex Tape", discretionary manual calls (borst 2026-11-07): worker var
  `PERSON_FROM_ADDRESSES` (`addr@ISO`) counts it as a PERSON only for calls with server `publishedAt` ≥ that date; its
  older bot calls count nowhere (`parsePersonFrom`, callPulse.mjs). No engine row for it on /proof. A
  name lives in the wallet's own profile (PUT /profile, its Lab signature), never set by us. Each row shows "last graded Nd
  ago" (`lastAt`), so a quiet engine reads as quiet. A new engine wallet goes in that var, or it counts as a person. Feeds the Trade/Spot strip
  (`LabPulseChip.tsx`, → /proof), the Wire's call rows and the landing hero's record panel. Lab home has NO Calls panel
  (removed borst 2026-11-21: home = Wire → table → risk → Watching → briefing → board). A quiet week shows the last grade's age, never a fake number.
  **Paper run page** (`/proof/paper/:axis`, 2026-11-12, borst: "no running dollar pnl"): `GET /signals/paper-run/:axis`
  (`routes-paperrun.mjs`, rule `app/lib/paperRun.mjs`) = the read's paper wallet as n of 30, TP/SL/time-stop counts and
  each trade's R; NEVER a dollar figure, size, or a sum/average of R until the 30-trade judgment (`paperJudge.mjs`, bps after fees).
  R = move ÷ `sl_percent` (exec stamps it on paper rows from 2026-11-12, record only), else by the contract (TP +1.5,
  SL −1, labelled). Link card from `functions/proof/paper/[axis].js` (live count; no paper wallet = real 404).
  That Function also swaps index.html's boot screen for a static copy of the run (`paperRunSnapshotHtml` + `withSnapshot`,
  pinned to the boot markup by test; React replaces it on mount) and reads lab-api through a 60 s edge cache. The open
  trade is a table row (number, entry, tape; "Open", R "—" until it closes).
  `signals` (pulse v5, `app/lib/signalProgress.mjs`) = reads served TRADEABLE/PAPER with positive exit net + the paper
  wallet's lifetime trade COUNT vs `PAPER_MIN_TRADES` 30 (`paperWallet` on the registration, `readPipeline.mjs`; no state =
  null "unread", never 0; never a paper P&L). The last good {headline, signals} sits in `calls:pulse:board:v1` ≤6h, so a cold
  scoreboard cache no longer blanks the landing. /proof's FeaturedLead prints the same line under the headline.
  **Caller pipeline:** /proof's "𝕏 Share this week's record" posts `recordShareText` (`app/lib/recordShare.mjs`: pulse counts,
  people and engines apart, the cleared read's paper count; unreadable pulse = no link). The post links
  `og.nexustradinglabs.com/share/record?v=<day-hash>` (`recordShareLink`), which unfurls into the 1200×630 card
  `/og/record.png` (`routes-recordshare.mjs`, `recordCard`; counts only, no green/red; an unreadable pulse = an honest
  "counts unavailable" card that claims nothing about the signals) and forwards people to /proof.
- **Market drawer (borst 2026-11-14):** every lens on one coin in one panel. `openMarket("ETH")`
  (`app/lib/marketDrawerEvent.mjs`) from anywhere; `CoinLink` turns a coin name into that tap (Board, Smart Money,
  Forecasts); `MarketDrawer.tsx` is mounted once in App. One request: `GET /intel/market/:coin` (`routes-market.mjs`)
  composes /intel/mispriced, /signals, /smart/consensus, /theses/consensus, /intel/forecasts/:coin,
  /intel/catalysts-board, /calls/pulse and /intel/axis-backtest through the worker's OWN handler in-process (the default
  export is the named `worker` object), 60 s cache, a failing board = that lens unread. Rules `app/lib/marketRead.mjs`:
  inputs only, no tally; each lens prints its nearest graded relative's live grade or "not graded"
  (`fadeGrade.mjs lensGradeLine`). **Market alerts** (`app/lib/marketAlerts.mjs`, runner lab-api `marketWatch.mjs` on
  the */5 cron): "Alert me on ETH" in the drawer; push switch `markets` (OFF by default) + ≤10 coins on the device
  record; fires only on a CHANGE (funding stretched, 2× consensus formed/flipped, forecast ±15 pts, or an UNUSUAL MOVE),
  first look = baseline; tap opens `/lab?tab=intel&market=ETH`. **Unusual move** (borst 2026-11-23, rules
  `app/lib/unusualMove.mjs`, tested): the coin's 4-hour move past its OWN 10th / 90th percentile of 4-hour moves over 90
  days (Orderly hourly bars, overlapping windows, ≥ 500 samples, lines kept 6h per coin in LAB_STORE `move:lines:v1:{COIN}`;
  the move now from the last hourly bars each run, paced). Measured, never the ProjectionBand's bell-curve 25–75% box
  (crossed half the time by construction). Once per side per coin per 4h (`moveDue`, stored as `um` in
  `push:marketseen:v1`); unread bars = no alert. Message says how rare in words + "A move, not a signal." **Speed:** `sharedJson` (`app/lib/sharedJson.mjs`) shares one
  request per URL for 30 s; the FADE line reads `GET /intel/fade-grade` (not the 200 KB scoreboard). Lens reads to
  grade exactly: `docs/research/lens-reads-prereg.md` (A `smart_consensus_2x` signed 2026-11-14, counts from 2026-11-15; B unsigned).
  **Drawer → call** (`app/lib/marketCallDraft.mjs`): "Post a call" asks Long / Short IN the drawer (it never picks one),
  hands off via `nexus_thesis_draft` with `sideChosen` (the WATCH gate keeps the trader's pick) + `build` (the Thesis
  Engine builds at the 1.2× ATR stop on arrival, `pendingDraft`), levels of the last coin cleared, no machine note.
  **Watching** (`app/lib/watchlist.mjs`, store `watchStore.ts` key `nx_watchlist_v1`, panel `WatchlistPanel.tsx` above
  the briefing on Lab home): ☆ Watch in the drawer (this device, no wallet/push, ≤10); one request `GET /intel/markets?coins=`
  (routes-market.mjs `handleMarkets`: mispriced + smart + forecasts read once, `marketSnapshot` per coin, 60 s cache);
  each row = price, 24h, the move since the last look + the alerts' changes (`marketTransitions`); first look = baseline;
  tapping a row opens the drawer and marks it seen.
- **Forecast Divergence = the crowd vs the coin's own history (borst 2026-11-23, rules `app/lib/forecastOdds.mjs`,
  tested):** each price-target market on `/intel/forecasts` (cache key `intel:forecasts:v2`) carries `history` = how often
  the coin itself made that move in the time left, from each start day of its last year (Orderly DAILY bars,
  `forecastBars.mjs`, one read per coin, cached 6h; "reach / hit / dip to" = a touch, "above / below" = a close; overlapping
  windows, ≥ 60, a base rate, not a fair value) + `crowdGapPts` = YES − that rate. `forecastLean` is set ONLY past
  `GAP_PTS` 10 (the direction the crowd is more sure of than history); `divergence` = that lean against funding's, near
  money. The OLD FOLD is gone (YES < 50% on an up strike read as "leans DOWN", so "12% BTC climbs 14% this week" was
  called bearish). No bars / no end date = no lean, never the fold. One rule for every reader: the tab, the drawer's
  forecast lens (`forecastRead`), the table's forecast column, DecisionBoard, the share card. The tab
  (`ForecastDivergence.tsx`): `OddsTrack` (crowd dot vs history ring on 0–100%), `forecastChip` (amber only for crowd vs
  funding), the plain read, Long / Short via `handOffCall` source `forecast-divergence` (it used to pick the crowd's side
  and write the note), ProjectionBand `showLean={false}`; leans in their direction's colour, odds in ink. **Lens read B
  (`forecast_divergence`, lens-reads-prereg.md, unsigned) was drafted on the old fold:** register it on THIS rule under
  its own new page, not that text.
- **Funding across venues (2026-11-15, rules `app/lib/crossFunding.mjs`, route `GET /intel/funding-venues[/:coin]`
  `routes-venues.mjs`, 5-min cache `intel:venues:v1`):** the same coin's funding on Orderly (from /intel/mispriced,
  in-process), Hyperliquid (one `metaAndAssetCtxs` POST, hourly rate) and OKX (`funding-rate` per coin, paced, recorded
  universe only), each annualized from its own period; gap = Orderly − the others' average. A dead venue = named in
  `unread`, its column null, never 0. Lab home lens "Venues" (`FundingVenues.tsx`) + the drawer's "Funding elsewhere"
  lens (MARKET_SOURCES `venues`). An input, "Not graded" (`UNGRADED_LENSES`); copy never says arbitrage/free/edge.
- **News wire (borst 2026-11-20, "our news section is buried"; rules `app/lib/newsWire.mjs`, route `GET /intel/news[?coin=]`
  `routes-news.mjs`):** lab-api reads 7 feeds itself (CoinDesk, Cointelegraph, Decrypt, The Block, CNBC, MarketWatch,
  the Fed's press releases; Blockworks, Yahoo + DL News dropped 2026-11-20 after failing live; no third-party relay sees the reader) at most every 5 min, keeps a rolling 48h wire
  in LAB_STORE `intel:news:v1` (a feed that fails keeps its stories until they age out and is named in `unread`, its
  source row carries `err`, e.g. "http 403"), one story once (id or title), ≤15 a feed. Each story is tagged with the coins it names
  (`newsCoins`: tickers in capitals as their own word, names any case; index + commodity perps SPX500 / NAS100 / XAU / CL by
  name only ("digital gold" never counts); ambiguous tickers like LINK/NEAR/OP/DOT/HYPE only
  with "$" or by name). Re-stamped clusters (4+ at one second) and future times = undated (sink below). Only http(s)
  links are served. `NewsWire.tsx` = the "All headlines" board (opened from the Wire)
  and Market Intel's NEWS tab; a coin tag opens the drawer. Headlines, never a direction or a tally. Cloud sessions
  can't reach the feeds: check `unread` on the live route after a change.
  A feed that refuses us (429 / 403) is asked again after 1h, 2h, then every 6h (`NEWS_REFUSED_WAIT_MS`), never every 5 min.
- **The Wire (borst 2026-11-20, terminal step 2; rules `app/lib/wire.mjs`, route `GET /intel/wire` `routes-wire.mjs`, 60 s
  cache `intel:wire:v1`):** FIRST on Lab home (`TheWire.tsx`): what changed in the last day, from every board, on one
  clock. In-process reads: the news wire, the bell (`/intel/bell`), EVERY registered read's paper run (house runs
  included, `readRows`), tracked wallets' moves ≥ $10k (`/smart/events`), graded calls (`/calls/pulse`, people and engines
  named apart) + "Coming up" from `/intel/calendar` (next 12h). Standing conditions (funding past its line, the trend row)
  are dated when FIRST seen (`intel:wire:seen:v1`), so they don't sit on top forever. Each row keeps its own source and
  grade line (headline / call / wallet lines say what they are not); filter chips; no tally, no direction. A board
  that fails is named in `unread`.
  **Served stale-while-revalidate** (2026-11-21, `workers/nexus-lab-api/swrCache.mjs` `swrServe`, also the bell and the
  table): a copy < 60 s is served as is; an older one at once, refreshed after the response (`ctx.waitUntil`, one at a
  time via `…:refreshing`); kept 1h; a request builds only with nothing stored; the table never stores an empty build.
  **Drawn at once on the device** (`app/lib/lastCopy.mjs`, `nx_wire_last_v1` / `nx_table_last_v1`): the last board read,
  ≤ 6h old, drawn on mount with its own `builtAt` age, replaced by the live read; a failed refresh says "Couldn’t
  refresh: this is the copy from N ago".
  **Your calls on the Wire** (borst 2026-11-21, `myCallRows` / `withMine`): with a wallet connected, TheWire.tsx reads
  its own `GET /theses/status/:wallet` in the browser (the shared route never carries a wallet, test-pinned) and merges
  "Your call" rows (kind MINE): a resting entry that traded later (a fill at the post isn't news, as `fillEvents`),
  TP1 on a split, the grade (WIN/LOSS in R, TIME/TRAIL/BE named), each at the grader's own stamp, last 24h. The public
  row for your own graded call is dropped; a "Mine" chip shows only with a wallet; unread = "your calls" in `unread`.
  Also +0.5R reached (`halfRAt`) and orders that expired unfilled ("not a win, not a loss"): the status reply carries
  `halfRAt` on each row and an `expired` list (callStatus.mjs / routes-callstatus.mjs, 2026-11-21). **New since your last
  look** (`wireSeenSplit`, key `nx_wire_seen_v1`): the time this device last opened the Wire, read once on mount and moved
  to now after the Wire loads; "N new since your last look" + a SEEN BEFORE rule; first visit = no split.
  **Ask Nexus reads the Wire** (`get_wire`, `wireForCopilot` in copilotLab.mjs): the same rows via `withMine`, filters
  + a coin, each row's source and grade line, the next 12h, `unread`; it READS the Wire's baseline, never sets it (test-pinned).
  **The Wire is the Lab's home** (borst 2026-11-29, "simplify /proof and make the Lab Wire the home"; display only, rules
  `app/lib/wirePipeline.mjs`, tested): (1) `LabPipelineBar.tsx` tops Lab home with the line /proof prints ("0 cleared ·
  2 leads · 15 still testing"), served as `pipeline` on `/intel/wire` (v2, cache `intel:wire:v2`) through /proof's own
  `boardGroups` + `statusCounts` + `statusLine`, the recorded paper verdicts (`slimJudgment` / `judgmentAxes`, ONE copy,
  usePaperJudgments imports them) and `PROMOTION_LOCKS`; unread says so; on a phone the whole bar is the link. (2) The
  Wire opens on "Reads, paper & calls" (`WIRE_DEFAULT_FILTER`, READ + CALL + MINE); All / News / Wallets stay one tap
  away; the choice is kept on the device (`nx_wire_filter_v1`). (3) The Wire's open-paper-runs card (`runs`,
  `paperPeeks` / `peekLine`) is GONE (borst 2026-12-10, cache `intel:wire:v7`; v8 since 2026-12-11 adds the SURGE rows): open runs live only on the Hero Table;
  the Wire keeps its quiet-state last paper events (`paperRecent`). (4) The market tape sits under the Lab header, 24 px, dismissible (×,
  `nx_lab_tape_hidden_v1`, "Show the market tape" in the footer brings it back). No stage, grade or rule moves.
  **One system** (borst 2026-12-04, the Wire design pass; layout + type only, tokens exported from TheWire.tsx and worn by
  LabPipelineBar): one 12px inset (`WIRE_INSET`) down the bar and the section, one 44px time gutter (`WIRE_GUTTER`, mono
  12), one card (`wireCard`, `CardHead` = label + count, `CardFoot` = its actions: the paper label and "See the full
  record →" don't fit one line at 360 px or in the 300 px column), sizes 17 lead (the summary) / 15 row title / 13 / 12 /
  10 only, the same rows on every screen (detail on a phone too; source · grade last), one `Marker` for "N new since…"
  and ALREADY SEEN, a skeleton in the final shapes, 44px chips + actions. No word, number, link or filter moved.
  **Fit + agreement** (borst 2026-12-04): the summary counts the CURRENT FILTER's rows (`wireSummary(rows, …)`, same
  since-last-look basis as the "N new · last look 6h ago" marker), so the lead always matches the stream. Text renders
  through `Fit` (`fitUnits`, wire.mjs: a number stays with its label and short unit, "·" with what it follows, pieces
  ≤ 26 chars) + `text-wrap: pretty`: no value alone on a line. NEWS detail = the outlet's summary (`newsDetail`, ≤ 140
  chars at a word); CALL detail = its levels, how it closed, held time (`callDetail`, from fields callPulse.mjs now
  copies onto graded rows: entry / stop / tp1 / exitReason / filledAt = `postFillAt`: the post time ONLY when the
  entry was at the publishMark, the grader's own at-the-post rule; a later fill or no mark = no held line); none known = no detail. The provenance lines
  (CALL_LINE, HEADLINE_LINE) stay. "Show all N" only when rows are hidden (`collapsedCount`).
  **Paper on one coin** (borst 2026-11-29, "move it up"; rules `coinRuns` / `coinView` / `coinStripLine` / `coinHeadline` /
  `coinEntryLine` in wirePipeline.mjs, tested; UI `app/components/CoinPaperRuns.tsx`): the Wire (v3, cache
  `intel:wire:v3`) serves `coins` = per coin, every read holding a paper trade on it now OR that closed one on it in the
  last 24h (`RECENT_CLOSE_MS`), each with ITS LAST TRADE ON THIS COIN (never the read's last trade elsewhere). Token page:
  `CoinPaperStrip` = one line right under the price header ("PAPER · 3 reads trading ARB now · 1 more closed one here in
  the last 24h →"; none = no strip), a tap scrolls to the card (`#coin-paper-runs`, it stays where it is: desktop side
  column, phone outside the Lab fold, the perp-only major card under "Post a call"). The card: those reads, else "No
  active read on X." and nothing more; no `coins` = unread. **The coin panel is the decision surface** (drawer + dock,
  borst 2026-11-29, order test-pinned): price → `CoinPaperStrip quiet` (the quiet line shows here) → ONE action row
  Trade · Post a call · ☆ Watch (`postCallLabel`, coinCrowd.mjs: "Post the first call" only when `/theses/symbol/:coin`
  READ 0 open calls) → the side picker (ink) → the paper card (`hideQuiet`, own id) → the lenses → callers → news →
  alerts → "Ask Nexus about X →". Strip + actions sit outside the scroll; no bottom bar. **Trade page + paper history** (borst 2026-11-30, one display PR): `TradePaperStrip` (CoinPaperRuns.tsx; **2026-12-06 `TradePaperSegment`, folded INTO the LAB bar as its last segment via `LabPulseChip paper=`, one bar on Trade, test-pinned**; on a phone that bar is ONE fixed 26 px line since 2026-12-22, never wrapping: the record scrolls sideways, PAPER is its count, `coinStripShort`) = the strip's
  line on the Trade page right under the market read line (`MarketStripBar`, pages/perp/ProView.tsx), only when a read
  holds or just closed a paper trade on the coin; a tap opens the coin panel. In the panel, under the card,
  `CoinPaperHistory` = "Paper history on SOL · 20 closed trades across 9 reads", folded: every read's closed paper trades
  on the coin, newest `COIN_HISTORY_MAX` 12, each with its own R, never summed (`coinHistory` / `coinHistoryTitle` /
  `historyRowLine` in wirePipeline.mjs, served as `coinHistory` on the Wire v4, cache `intel:wire:v4`; unread = null).
  **"PAPER OPEN" chips: REMOVED** (borst 2026-12-06, Lab synthesis pass): open paper runs have ONE home, the Hero Table. **Quiet state** (`paperRecent`, `lastPaperEvents` / `paperEventLine`): under
  "Nothing new since your last look" (or an empty filter) the Wire shows LAST PAPER EVENTS, the newest 3 paper opens /
  closes across every read, any age. Counts and one trade's R each; no side tally, no sum, no grade.
- **Coin drawer polish** (borst 2026-12-24; wins over older lines here on the panel's buttons, history and words): Trade · Post call ·
  Watch + the Bracket ticket button are one pill (`nx-pill-silver`, "first call" is gone). PAPER HISTORY = ONE fold ("76 closed · 19
  strategies"): closed, won / lost, net R, then By strategy (default, best net R first) | Trades. Every R is AFTER taker fees + funding, priced by /proof's
  own `tradeUsd` on its own records (`paperHistory.mjs`): net R over all coins = /proof's All time ÷ $100 (test-pinned). Its own route
  `GET /intel/paper-history/:coin` (one stored build for every coin, 3 min), read while a coin panel is open; never put it on the Wire.
  PAPER RUNS prints the same after-costs R for its last trade, or none. Green / red on an R only. Vol is said only when not NORMAL. Short names =
  `app/lib/strategyNames.mjs` (a new registration adds its line, test-pinned). On screen: strategies, never "reads". **One name map app-wide** (2026-12-24): the
  toasts, `readTitle` (Autopsy, Studies, the weekly card, the share card) and the panel all read it; never build a name from an id.
- **Open interest by venue** (borst 2026-12-24; rules `app/lib/oiVenues.mjs`, route `GET /intel/oi-venues/:coin` `routes-oivenues.mjs`, UI
  `OiVenues.tsx`, tested): Orderly, Hyperliquid and OKX side by side in the coin panel for the 19 recorded coins, never added up. The 24h
  change is in COINS and is "—" until a reading a day back exists; a last reading > 2h old shows its age and no change. Display only.
- **Lab polish PR 1 (borst 2026-12-04):** tabs read Intel · Smart Money · Thesis Engine (ids unchanged; header "Nexus
  Thesis Engine"). **One price:** the tape (`NexusTicker`), the market table and the coin panel read ONE live feed
  (`useLiveRows`, useLivePrices.ts: Orderly futures every 5 s, our orderly-proxy only when Orderly fails); rules
  `liveMark` / `liveChange24h` in `app/lib/livePrice.mjs` (tested); the table / panel fall back to their own build's copy.
  The tape re-picks its 18 markets once a minute, prices move live. Coin logos (`CoinLogo.tsx`, Orderly's public logos,
  hidden on error) in the table's Coin column and the panel header. Dark thin scrollbars everywhere (index.css, grayscale
  only). The Wire's news = `wireNewsKeep` (wire.mjs): crypto feeds + the Fed always, CNBC / MarketWatch only CRYPTO / DEFI
  / MACRO or a named market; the full headlines board stays unfiltered. Lab home's briefing + board sit under one "More"
  fold (`nx_lab_more_open`).
- **Lab polish PR 2 (borst 2026-12-04):** the table: the intro line lives in "What the columns mean" (`TABLE_INTRO`);
  Prediction bets + News leave the column row (`INLINE_COLUMNS`, `tableColumns`) and ride a row as small tags only where
  non-zero (`rowBadges`); Top wallets carry a lean dot on a short track (`leanPoint`, `LeanMark`: short left, long
  right, in the side's colour since 2026-12-28); the coin cell a 24h range dot from the live feed's `24h_low` / `24h_high` (`rangePoint`,
  `RangeMark`); funding / OI-vs-volume past their stated line sit in a soft amber pill (`SIGNAL.watchBg` + `LINE.watch`),
  funding adds the Intel tape's "stretched long / short" (`fundingWord`). The venue gap has no stated line, so no tint.
  No "Crowded" / "Spot-Led" cues (ungraded; test-pinned). The Wire: four chips (`WIRE_CHIPS`: Reads & calls · Markets ·
  News · All; Markets carries wallet moves; the finer filters stay for get_wire), nothing new = one small "● Live" line
  (`quietNow`, `nx-pulse`, still under reduced motion) instead of the lead + marker; the paper card and Latest paper trades
  stay; state-change rows carry a quiet hairline rule, news rows none; a macro release within the hour has a brighter
  time. **Run this on paper** (`runReadOnPaper` / `canRunOnPaper`, agentPrefill.ts): on `/proof/paper/:axis` and each
  row of the Wire's paper card, the Shelf's exact config loaded + started in one tap (one signature); a visitor's own
  run, never judged.
- **Mobile polish 5 (borst 2026-12-05, pinned by `app/lib/mobilePolish5.test.mjs`):** ONE ticker label
  (`coinLabel`, `app/lib/ticker.mjs`): a Mythos market's key `NATGAS_USDC_MYTHOS` prints "NATGAS" on Crowd fee, Crowd vs
  smart money, every `CoinLink`, the agent's scanning line and the copy dialog; DISPLAY ONLY, the key stays the key and a
  read uses the row's own `symbol` (`perpSymbolOf`; the Crowd fee board's Trade link + chart used to build a dead
  `PERP_NATGAS_USDC_MYTHOS_USDC`). Smart Money + its trader sheet: sides in a neutral pill (`SIDE_PILL`), the
  word in its side's colour. The ✦ Meet Nexus teaser: never on a phone by the viewport OR the physical screen (`teaserAllowed` /
  `isPhoneScreen`, `app/lib/teaser.mjs`: "Desktop site" mode reports a desktop viewport), once per device
  (`nexus_ai_teased`, ≤ 12 s). The Thesis Engine's form + output stack on the same rule (`stackCols`). The agent tab names a
  read with no paper agent ("18 of 19 registered reads run their own paper agent (Session momentum has none)",
  `paperRows(...).missing`). Exchanges folds an unread venue's column (`venueColumns`, crossFunding.mjs) and names it above.
  **Follow-up (borst's phone check, 2026-12-05, `app/lib/mythosLinks.test.mjs`):** Trade links resolve against the listed
  markets (`resolvePerpSymbol`: the plain PERP_X_USDC when listed, else the ONE listed market with that label): the coin
  panel's Trade and the palette's "Trade NATGAS" open `PERP_NATGAS_USDC_mythos`; `tradePath` passes a full symbol
  through. The Crowd fee board lists a row by its own symbol and shows Spot only for a plain pair (`hasSpotPair`). The
  missing read is named as the board names it (`readLabels`) and the line also sits under the Strategy Shelf's intro.
- **⌘K command line (2026-11-20, rules `app/lib/terminalCommand.mjs`, `CommandPalette.tsx`):** a coin ("eth", "$ETH",
  "spx500") → its drawer (every lens + "News on ETH", `NewsWire compact`) or Trade; a 0x address → its X-Ray; "news" /
  "wire". A coin the news wire knows leads; any other ticker-shaped word comes after the menu's own matches.
- **Market table (borst 2026-11-20, terminal step 4; rules `app/lib/marketTable.mjs`, route `GET /intel/table`
  `routes-table.mjs`, 60 s cache `intel:table:v2`, UI `MarketTable.tsx` "Every market"):** Lab home order = the Wire → the
  table → YOUR OPEN RISK. One row per Orderly perp with ≥ $30k OI (`TABLE_MIN_OI_USD`, ≤ 40, thinner ones counted), from
  ONE all-markets read (`fetchAllFutures`) + in-process venues / smart consensus / forecasts / news / every read's paper
  run (`readPaperRuns`, shared with the Wire). Columns: funding 8h, OI ÷ 24h vol, venue gap, smart (the 2× rule),
  forecasts leaning against funding, news 24h, reads holding a paper trade, OI. Default order = ENGINE-FIRST (borst
  2026-11-29, `DEFAULT_SORT` reads desc): coins a read holds a paper trade on first (most reads first), every other
  market after by OI, nothing hidden; `paperOpenRows` is the strict set (no chip on screen). Any header sorts
  (funding and gap by size, nulls last). A cell past the Intel tape's stated line is marked (`SIGNAL.watch`); no
  combined score (test-pinned). A failed source = its column "unread", never 0. A row opens the coin's drawer.
  **Your coins first** (borst 2026-11-20, `yourCoinsFirst`): coins on the device watchlist (`nx_watchlist_v1`, the drawer's
  ☆ or the ☆ on a row, ≤ `WATCH_MAX`) stay on top under "YOUR COINS" whatever the sort, sorted among themselves by the same
  column; the rest sort underneath. A watched market under the OI floor still pins from `others` (marked "thin"); one
  Orderly doesn't list is named, never invented. No new data. The footer names the sources + the build's age.
  **Table → call** (2026-11-21): "Call" on each row asks Long / Short right under it (the table never picks a side), then
  `handOffCall` (`app/lib/callHandoff.ts`, the ONE hand-off the drawer uses too) writes the `marketCallDraft` (source
  `market-table`) and opens the Thesis Engine, which builds levels from live price; the trader posts.
  **Activity dots** (2026-11-21, `yourMarks` / `openCallCoins`): on WATCHED rows only, ● = the connected wallet's open
  public call on that coin (`GET /theses/status/:wallet`, the Spot chips' source), ○ = its open Orderly position (SDK
  `usePositionStream`, in the browser). Facts about you, never the market; no wallet / unread = no dot.
  **Since your look** (2026-11-21, `sinceLook` / `sinceLookCell`): a watched row prints "−2.07% since your look 45m ago",
  the table's price vs the Watching panel's baseline (`seen[COIN].price` / `.at`, this device). READ only: the panel's tap
  moves the baseline, the table never does (test-pinned: no markSeen / writeWatch in MarketTable.tsx). No baseline = no line.
- **Flow Map (borst 2026-12-11, rules `app/lib/flowMap.mjs`, route `GET /intel/flow` `routes-flow.mjs`, 60 s cache
  `intel:flow:v1`, UI `app/pages/lab/FlowMap.tsx` under the Hero Table on Runs, tested `flowMap.test.mjs` +
  `routes-flow.test.mjs`):** every market on `/intel/table` placed by its 4h price change (across) vs its 4h
  open-interest change (up), both from `oi:hist` (first row in an hour wins, the rows at h and h − 4). $0: no new source.
  Quadrants New longs / Short covering / New shorts / Long liquidation, + "Flat (4h)" · "Price or OI didn’t move" for a coin
  with an exact 0 on either axis (`ON_AXIS`, borst 2026-12-11); "A description, not a signal." printed every time
  (`FLOW_NOTE`), no verdict words (test-pinned). Layers: a trail (the same 4h change 1, 2, 3 h earlier), a funding ring
  from the table's column (amber only past the Intel tape's lines, dashed when shorts pay), the regime as the backdrop
  (vol shades, macro ACTIVE dashes the edge), a diamond where a read holds an open paper trade. **OI ≤ 0 = unread** (the
  brain stores an unread OI as 0); a failed get, a newest row > 2h old or no row 4h back = the coin LISTED with why, never
  drawn at zero; no recording = "No open-interest history recorded for N markets"; funding unread = no ring + listed.
  Axes = ± a nice cap ≥ the 90th-percentile move (an outlier sits on the edge, hollow, labelled). The server finishes
  every string and places every point on [-1, 1]; the page does pixel layout only (labels placed so no two overlap; a
  name with no room stays in the quadrant list). White at an opacity for every mark.
  **Recorded for Flow alone** (borst 2026-12-31, `FLOW_MAP_PERPS`, recordedUniverse.mjs, tested): XAU, NVDA, NAS100, SPX500, hourly price + open interest in `oi:hist`, whoever watches
  them. No strategy, grade or candles; no oil. TSLA / GOOGL join only if Flow lists them ($30k floor). A missed hour is never filled in.
  **Its own tab + polish (borst 2026-12-11):** Lab modes Runs · Flow · Proof · Tools (`?tab=flow` / `?mode=flow`); one line
  over the plot (`FLOW_HEAD` "4h price vs. OI · A description, not a signal."); quadrant names in bands OUTSIDE the plot
  box; a trail only for the TAPPED coin (one tap selects: trail + its `detail` line + "Open X →"; tapping again clears);
  smaller marks; the 2×2 of tappable pills laid out like the plot's corners (`grid`, + `flat`); `Legend ▾` (FLOW_SUB,
  marks, `scale`, the regime backdrop) and the not-drawn fold (`missing.label` "Not drawn (N) · funding unread (M)", every
  reason inside) start closed; an unread SOURCE stays outside every fold.
  **Tap sheet** (borst 2026-12-31, `TapSheet` in FlowMap.tsx, tested; wins over older lines here on the pinned coin's buttons): a tapped coin shows its move, its funding, then **Long X | Short X, drawn alike, never one picked or lit**.
  `flowTradeHref` takes the side from the button only; quadrant, trap and stretched fee name where the ticket came from, nothing more. Then Open · Bracket · "On paper" + the strategies holding it. The sheet sits under the plot and sticks above
  the phone's bottom bar until that is on screen (Orderly's wrapper goes `overflow: clip` while it is up, or nothing sticks). Window chips print 1H · 4H · 24H. No "net flow": buy and sell pressure isn't recorded.
  **OKX beside ours on a tap** (borst 2027-01-01, `okxLine`, tested): one line, OKX's open-interest change over the same window, for the 19 coins `okxoi:hist` records. **Both venues are counted in COINS, never dollars**
  (Orderly's `open_interest` is coins): dollars rise with the price, so a dollar change plots price twice. It moves no dot, quadrant or axis; missing, unread and not recorded are said, never 0. Flow's words never name a
  direction or say what the two venues together mean: the four quadrants carried no directional edge in the multi-year study borst brought (43 to 53% continuation).
  Flow waits 14 s for the market table (a first build after a quiet hour takes ~9); at 8 s that visitor got "0 of 0 markets".
- **Runs pills + tight cards (borst 2026-12-11, "abstract the 43-market scroll"; `heroViews` in heroTable.mjs, tested):**
  `hero.views` = Active (a read holds or closed in 24h a paper trade on the coin) · Leads (those rows whose read is Lead or
  Cleared on the board, `boardGroupOf`) · All N, each as row INDEXES into `hero.rows` in the served order + its own empty
  line (unread runs / stages said as unread, never "nothing"); `defaultView` = Active when it has rows, else All. The
  page picks `view.idx.map(...)` and never sorts or filters (test-pinned). A card is the tap target (no Inspect button),
  `Bracket` a right-aligned pill; a phone card = coin · read name + Bracket, the read line, then `cardLine` (stage ·
  `paperShort`, the paper cell minus what the read line already says; none on a quiet coin), all finished server-side.
- **Proof tab (borst 2026-12-11, replaced the Shelf tab; `app/lib/proofTab.test.mjs`, `labModes.test.mjs`):** the Lab's third
  mode renders `/proof`'s OWN page (`ProofPage embedded`, lazy-loaded from `pages/proof`), not a copy: one table, one
  order, `Paper →` on each row (`/lab?tab=agent&paper=<read>`, the same one-tap paper run the Shelf's Clone made).
  **Trend check on each row** (borst 2026-12-11, PR B; rules `app/lib/trendCheck.mjs`, tested `handoffFacts.test.mjs`): the
  row's detail prints the signed trend study's own answer (`trendCheckLine` from the board's `trendGate`: "Trend check: no
  difference with vs against BTC’s 4h trend (judged Dec 10)." / "collecting · 4 with / 68 against …" / unread; nothing for a
  read outside the study). **Dimming is built and switched off** (`regimeFit`): a row dims only when ITS study verdict is
  AGAINST_WORSE AND the read is one-sided AND BTC's 4h trend now (`/intel/regime`, not stale) is against that side. No
  regime dimming without that graded verdict; never a sort or a filter.
  `embedded` leaves out only what the Lab already says above it: the headline + share row (`FeaturedLead`) and the
  table's own status line (the Lab's status bar prints "0 cleared · 3 leads · …"); the embedded page adds no second
  sheen. /proof stays the public URL whole (link cards, boot snapshot, sitemap untouched). Old `?tab=shelf` / `?mode=shelf`
  links land on the Proof tab (`ALIAS`). The status bar's "Full record →" switches to the Proof tab (a real link to
  `/lab?tab=proof` too) and is gone while the tab is open. **Direction pills** (All · Long · Short · Both,
  `DIRECTION_FILTERS` / `filterByDirection` / `readDirection` in readTable.mjs, one copy the Shelf reads too) sit in the
  table's toolbar on /proof and in the Lab: they only drop rows, the board's / the sort's order stays; "Both" is its own
  pill so a two-sided read never hides. The Shelf block is gone from the Agent tab too (cleanup PR, borst 2026-12-11): one link to Proof stays, and Proof's `Paper →` is
  the one-tap paper start. `StrategyShelf.tsx` is deleted (cleanup PR, borst 2026-12-11); its rules stay in `app/lib/strategyShelf.mjs` because `agentPrefill.ts` (Proof's `Paper →`) still calls `shelfConfig`.
- **Hero Table payload (borst 2026-12-06, Lab synthesis pass PR 1; rules `app/lib/heroTable.mjs`, tested
  `heroTable.test.mjs`):** `/intel/table` v2 adds `hero` + `inspect` beside the v1 fields. `hero` = 5 columns (Asset /
  Engine · Read · Stage · Paper · Action), every cell a finished string, rows in order: one row per READ × COIN while a
  read holds a paper trade there (board order via `boardReadOrder`, then newest open), then closes in the last 24h, then
  quiet coins by OI. Stage = `stageWordOf` + `isCleared` (verdicts from `/signals/paper-verdicts`, `PROMOTION_LOCKS`),
  "—" on a quiet coin, "unread" with no scoreboard. Paper = "Open · last close here +1.50R" (an open trade has no R; the
  R is the last CLOSED trade's own on that coin, never a sum). Read = facts in the Intel tape's words (`coinFlags`:
  funding "stretched long", open bets past the line); `HERO_BANNED` (crowded / edge / proven / buy / sell / should)
  test-pinned. Tone `watch` only past a stated line. `inspect[COIN]` = `raw` (label/value pairs, unread named), `runs`
  (stage, `coinEntryLine`, the rule blurb), `fills` (newest 12, each its own R, `excursionLine`, tape words), `contract`.
  An empty paper-run reply = unread, never "no trades". The browser does no sorting or math on it.
- **The Lab's modes (borst 2026-12-06, Lab synthesis pass PR 2; Flow added 2026-12-11 as its own tab; rules `app/lib/labModes.mjs`, tests
  `labModes.test.mjs` + `paperToasts.test.mjs`):** Runs · Flow · Proof · Tools (Proof replaced Shelf 2026-12-11, below), one tab row (`LabTabs`), the tab ids unchanged so
  every link lands (`tabFromParams`: `?tab=` (mispriced / gaps → smart) → `?mode=` → `?lens=` = Tools · Market boards →
  `?paper=` = the Auto trader → Runs). **Runs** = the live Wire (never folded; no open-runs card since 2026-12-10, so the
  open runs aren't said twice) + the **Hero Table** (`HeroTable.tsx`, a dumb renderer of `/intel/table`
  `hero`: no sort / filter / Math, test-pinned; "Show all" only reveals served rows) on `TERMINAL_COLUMNS` (two columns,
  the Wire on a sticky left rail; stacked on a phone, the Hero Table first (borst 2026-12-10), then the Wire), then risk, Watching and the More fold.
  **Desktop fit** (borst 2026-12-11, PR C, `app/lib/labDesktopFit.test.mjs`; measured at 1440 / 1280 / 1024 / 800 / 360, no
  sideways scroll on any tab): the mode tabs ride the title's row (`LabTitleBar tabs`, desktop only; a phone keeps title →
  numbers → tabs), a connected account's six numbers sit in their own strip under the header, the rail is
  `clamp(272px, 23vw, 336px)` so the Wire's four chips fit one row (desktop pills 6px 10px, gap 6), Hero Table rows pad
  8 px, the engine name is one line (ellipsis + title) and the action column is `auto`. 1440×900 shows 11 rows (was 7). A row tap =
  `openMarket(coin, axis)`: the drawer (440 px + scrim, a bottom sheet on a phone) pins that read first (`pinnedRead`,
  `takePendingRead`). The drawer adds `InspectorSections.tsx` under the paper card: Raw numbers (`inspect[COIN].raw`) →
  PRO presets (non-PRO = `ProLockNote`, PRO = `deployToAgent` on PAPER) → **Advanced, collapsed by default** (each read's
  rule + the graded exit read-only, "frozen by fingerprint"; tuning = the agent's own sizing / caps, a link) → Recent
  paper fills (each its own R, MAE/MFE, tape). **Proof** (was Shelf) = /proof's own page, see "Proof tab" below. **Tools** = Smart Money · Thesis Engine · Auto trader (Quick Trade retired 2026-12-11, PR C: old `?tab=quicktrade` links land on Runs),
  More = Market boards (every deep board + the raw market table) · Copy Trades · Holders · Trading Log · Analytics. The
  status bar (`LabStatusBar`) = the regime + the strategies' line ("0 cleared · 1 lead · 15 still testing", the Wire's
  `pipeline`); LabPipelineBar.tsx and PaperCoinChips.tsx are deleted. The raw table lost its column pills and its "Paper
  open" chip. **Paper toasts** (`PaperToasts.tsx`, rules `paperToasts.mjs`): a new paper open / close from the Wire's
  `paperRecent` (first read = baseline, ≤ 3, 6 s, a tap opens the drawer on that read). The Thesis Engine's grading band
  stays (borst). No grade, verdict, exit or data moved.
- **Live Spine: ONE client feed (borst 2026-12-10 phase 1, 2026-12-11 S2; $0, no new infra; rules `app/lib/labFeed.mjs`,
  hook `app/hooks/useLabFeed.ts`, sources `app/lib/feedSources.mjs`, tests `labFeed.test.mjs` + `labFeedWiring.test.mjs`):**
  every public board the Lab and /proof show is read with `useFeed(url, {everyMs, copyKey, valid, stamp})`: one request +
  one timer per URL per page (the shortest interval asked), NOTHING fetched in a hidden tab, every watched URL refreshed
  at once on visibilitychange / `resume` / `pageshow` / `online` / the app's resume reconnect (`wakeLabFeed`). A saved copy
  (lastCopy.mjs) draws at once, marked "saved copy from N ago"; a failed read never replaces data. `FeedAgeLine.tsx` says
  the age: "updated 2m ago", "… · couldn’t refresh, retrying" (the last read failed), "… · couldn’t refresh" after 3
  intervals (amber), and an unread board says so in words, never "none yet" / 0. ONE url + copy key + check per board in
  feedSources (Wire `nx_wire_last_v1`; table `nx_table_last_v1`, shared by the Hero Table, raw table and Inspector;
  scoreboard `nx_proof_board_last_v1`, aged by its own `asOf` via `stamp`). On it: the Wire, Hero Table, status bar,
  regime line, paper toasts, the coin paper card + history, the drawer's Inspector, the raw market table, /proof (its
  eight boards every 5 min, `PROOF_EVERY_MS`), the graveyard, the carry sleeve, `usePaperJudgments`. A
  moved file has no `sharedJson`, `setInterval` or lastCopy call of its own (test-pinned).
  **`chase`** (borst 2026-12-29, Flow only): the worker serves an up-to-1h-old copy while it rebuilds (`swrServe`), so a reply over two intervals old is asked for again after 8 s, then 20 s.
  **S3: `GET /lab/snapshot`** (borst 2026-12-11; rules `app/lib/labSnapshot.mjs`, route `workers/nexus-lab-api/routes-labsnapshot.mjs`,
  hook `app/hooks/useLabSnapshot.ts`, tests `labSnapshot.test.mjs` + `routes-labsnapshot.test.mjs`): the Strategy Shelf,
  every read block and the logged-out agent preview read ONE request, every 2 min (`SNAPSHOT_EVERY_MS`). Parts, read
  in-process through the worker's own handlers: `board` (/intel/axis-backtest slimmed by `slimBoard`, 382 → 32 KB, Shelf
  rows / names / read blocks identical, test-pinned), `counts`, `halt`, `live` (a count), `judge.<read>` (for each read
  `judgmentNeeded` names). Each part has a sha256 etag; the client sends `?have=name:etag,…` (a query param, no CORS
  preflight); an unchanged part = `{unchanged}`, all unchanged = a bodiless 304. A source that fails / times out (8 s) /
  answers off-shape = `{unread, reason}`, never empty or dropped; the client keeps that part's last data, marked
  (`partStale`, said on screen). Per-request `asOf` stamps are left out of parts so etags hold. Good reads are shared via
  Cloudflare's free per-location Cache API (board/counts/live 60 s, halt 30 s, judgments 5 min; a slow judgment fills it
  after the request gave up); a failed read is never cached. `/agents/live` now names `unread: ["humans"]` when the
  opted-in list won't read (it used to drop them silently). The feed speaks it via `watch(url, {request, merge})`.
- **Callers on the coin (borst 2026-11-20, rules `app/lib/coinCrowd.mjs`, `app/components/CoinCrowd.tsx`):** every coin
  panel (drawer + dock) shows "Callers on X · N positioned · M open calls · K takes this week": `GET /theses/symbol/:coin`
  (the Spot strip's route: open positions + active public calls, each caller's graded record via `callerRecordLine`, rows
  → `/feed/trader/:w`) and `GET /takes/hot` filtered to takes whose `sym` names the coin (UNGRADED, labelled). A plain
  count, never a crowd side (test-pinned: no lean / long-short counts); an unread source says "unread", never 0.
- **Desktop terminal:** superseded by the Lab's three modes above; the old dock design is in docs/history.md.
- **No lens strip (borst 2026-11-20, "fold the old lens strip into the table and the coin drawer"):** Lab home's chip
  strip is gone. `app/lib/intelLenses.mjs` is now the BOARD registry (ids kept so `/lab?lens=<id>` still opens one): each
  board has a `home` (`wire` = All headlines, The week ahead, World events; `table` = Funding / Venues / Positioning /
  Forecasts, each also behind its column's "Full board →", + Q Signals and the Market tape) and opens under the table
  (`DeepBoard.tsx`, one at a time, Close). Per coin, every one is already a lens in the drawer. Test-pinned: no
  `<IntelLenses`, every board rendered, every opener at its home.
- **Risk desk (2026-11-15, rules `app/lib/riskDesk.mjs`, read `app/hooks/useRiskDesk.ts`):** the connected account's
  open positions from the SDK (position stream, collateral, est. funding, each market's `funding_period`), in the
  browser only (test-pinned: no fetch). Per position: liquidation % away (≤5 = warn, ≤10 = watch), what the resting
  full stop loses (a stop past liquidation never fires = warn, and counts as uncapped), funding $/day. The book: exposure
  ×, net, at your stops % of account, same-side bunching. Lab home "YOUR OPEN RISK" (`RiskDeskPanel.tsx`, pure
  `RiskDeskView`) + the Trade line under the market read (`PositionRiskLine.tsx`). Facts, never advice or a grade.
- **Bracket Ticket after-fees line (borst 2026-12-20; `app/lib/bracketNetRR.mjs`, tested `bracketNetRR.test.mjs`):** a read-only
  row under Size: reward to risk before and after a round-trip taker fee, and a quiet note (in ink: this component is pinned ink-only, no amber) when the fees at the stop are
  25%+ of the stop distance ("Fees eat ~28% of your stop distance."). Pure math on the levels already shown; it feeds nothing
  in `ready`, `button`, `plan` or the freshness gate. The rate is the connected account's own taker rate on that market (bps; `accountTakerBps` in
  `bracketNetRR.mjs`), worded "At your X bps taker rate". Not connected, loading, missing or invalid, it falls back to `ASSUMED_TAKER_BPS`
  (paperCosts.mjs, 3 bps a side) and says "Estimate". A failed or missing read is never a 0 fee, and the rate never reaches `ready`,
  `button`, `plan` or the stale-source gate. Entry, stop and target all fill at market on Orderly, so all three legs take the
  taker rate; slippage and funding are not in it. Descriptive only: no verdict on the trade.
- **Bracket Ticket (borst 2026-12-11, proposal #4; rules `app/lib/bracketTicket.mjs`, tested; PR 1 of 4 = rules only):**
  one tap from a Hero Table row / the coin drawer to a live trade on the HOUSE CONTRACT (1.2× 4h ATR-14 stop via the ONE
  ruler `gradedExitLevelsFromHourly`, 1.5R target, 168h time stop), levels snapped AWAY from the entry, size = dollar risk
  ÷ stop distance snapped DOWN (cap `RISK_PER_TRADE_MAX_USD`; a market minimum / margin over 95% of free collateral =
  a refusal naming the smallest risk that works), the book after by `riskDesk`'s own math (`bookImpact`). Submit stays
  off until every source reads (`TICKET_SOURCES`: ATR, mark, market rules, free collateral, positions; each unread one
  named, `unreadLine`); blocked on a venue market (the grader reads plain PERP_X_USDC) or a position already open in that
  market (Orderly keeps one position TP/SL per market). A read is NAMED only when CLEARED (`ticketFrame`); otherwise
  "House contract" + the read's stage as an unnamed fact. Orderly bodies (`ticketOrders`): a MARKET entry tagged
  `nexus_bracket` + ONE reduce-only POSITIONAL_TP_SL (TP + SL children, CLOSE_POSITION, mark trigger; the SL child is
  exec's `backstopOrder` field for field, test-pinned). The call (`ticketCall`): the traded levels, `timeStopH: 168`,
  `startedFrom: "bracket-ticket"` (in `CALL_SOURCES`). Orderly has no time-stop order: `timeStopLine` says so.
  **PR 2, on screen (borst 2026-12-11; words `app/lib/bracketView.mjs`, reads `app/hooks/useBracketTicket.ts`, UI
  `app/components/BracketTicket.tsx`, tested `bracketView.test.mjs`):** a Hero Table row's "Bracket" (`openBracket(coin,
  axis)`, marketDrawerEvent.mjs: parks the coin, opens the panel, `takePendingTicket`) or the coin panel's own button opens
  the ticket first in the panel's scroll. Reads: hourly bars (`/tv/history`, 120h, t in SECONDS for the ruler), the
  market's rules (`/v1/public/info/{symbol}`, max leverage = 1 ÷ base_imr), the mark of exactly that symbol from the live
  feed, the account from the SDK (a balance counts only once trading is enabled AND holdings loaded: the SDK reports 0
  before that; positions once the stream loaded). Loading = "Reading …", failed = `unreadLine`. Side picked by the trader
  (never by the ticket), risk $10 default + chips, leverage 3× default (chips ≤ the market's max). The place button is
  ALWAYS disabled ("Place bracket · not live yet", test-pinned) and nothing in the ticket or its hook posts. Ink only, the
  component formats nothing (test-pinned).
  **PR 3, live (borst 2026-12-11, after his phone check; run + words `app/lib/bracketExec.mjs`, hands
  `app/hooks/useBracketExec.ts`, tested `bracketExec.test.mjs`):** Place → a confirm step (the run in words, Orderly's
  liquidation estimate for the exact order (`bracketLiqEst.mjs`, below); a stop past it, or an unread estimate, blocks) that lapses after 30 s → `runBracket`:
  the Lab signature FIRST (declined = nothing placed) → this market's leverage when it differs (refused = nothing placed)
  → PR 1's MARKET entry via `useMutation("/v1/order")`, `success === true` checked (an HTTP refusal = nothing placed; NO
  answer = "may have reached Orderly", never "nothing placed") → the fill read back from `GET /v1/orders` (FILLED +
  average price; cancelled with nothing executed = nothing open) → PR 1's ONE position stop/target (2 tries) → read back
  from `GET /v1/algo/orders` (our STOP_LOSS trigger exactly; a refused place found resting = placed) → the call via
  `appendToLab` on a CONFIRMED fill only (entry = the fill). **Entry filled + stop/target not placed = UNPROTECTED**: an
  alert box (`role="alert"`, 2 px bone border, never a quiet line) naming market, side, size, fill price and Orderly's
  refusal + a one-tap reduce-only market close of exactly the fill (`closeOrder`); a fill already past a level gets no
  bracket and no call, said; a run that throws = "CHECK YOUR X POSITION NOW". Submit is on only when all five sources
  read AND are fresh (`staleSources`: mark ≤ 20 s, ATR ≤ 15 min with the newest bar ≤ 3h, rules ≤ 2h, balance +
  positions only while Orderly's websocket is connected), one run per opening (`submitLock`, a ref; "Start a new ticket"
  is a tap), Close disabled + beforeunload while in flight, and a run finished after the ticket closed is kept per market
  for the page's life (an alarm also pops `window.alert`). Ink only; the component formats nothing (test-pinned).
  **PR 4, the 168h reminder** (borst 2026-12-11; rules + words `app/lib/timeStopReminder.mjs`, UI
  `app/components/TimeStopReminder.tsx` under the Lab's status bar + under the Trade page's risk line, tested
  `timeStopReminder.test.mjs`): Orderly has no time-based close, so from `APPROACH_H` 24h before the grader's time stop
  (bar 0 = posting hour, or the fill hour for a resting entry; due = hour 168's close) a call whose `startedFrom` is
  `bracket-ticket` (now on `/theses/status` rows, callStatus.mjs) AND an open Orderly position that is that call's (plain
  PERP_X_USDC, same side, average open within `MATCH_PCT` 0.5% of the entry) shows coin, side, hours since opening, the
  UTC due time, a two-tap reduce-only market close of exactly the open size (`closeOrder`) and a Trade link; "Hide for 12
  hours" per device (`nx_timestop_hidden_v1`). No match = silence (closed, flipped, another position: never a guess);
  positions unread (not trading-enabled, websocket down) = one plain line per near call, never a reminder; calls unread =
  a line only when a position is open. A graded row counts only with exitReason TIME. Elapsed hours round DOWN. Ink only.
  **Macro countdown line** (borst 2026-12-11, proposal #5; rules `app/lib/ticketMacro.mjs`, tested `ticketMacro.test.mjs`): inside the
  ticket, ONE line while a scheduled HIGH-impact US release is ≤ 30 min away ("US CPI in 18m · scheduled high-impact release";
  minutes round DOWN, "under 1m" last), nothing otherwise (no placeholder, no height; hidden once the ticket has started). It reads
  the regime snapshot's `nextMacro` through the Lab's ONE regime feed (`useRegime`, GET /intel/regime), so it names the same
  release the status bar's Macro label does; unread / none / already out = nothing. A scheduled fact only: no volatility call,
  direction, liquidation or flow, and it gates nothing (the view is identical with or without it, test-pinned).
  **One tap from the Wire and the Flow map** (borst 2026-12-12; rules `app/lib/bracketHandoff.mjs`, tested `bracketHandoff.test.mjs`):
  a Wire row about ONE plain market now (a read's paper trade, a stretched funding, a trend row, a wallet move, a volume
  surge: `BRACKET_WIRE_KINDS`) carries "Bracket <COIN>" on its kind line (no added height), and the Flow map's selected coin
  carries it beside "Open <COIN> →". Both call `openBracket(coin, read)`, the Hero Table's handoff: the coin panel opens with the
  ticket open, a READ row pins its read (named on the ticket only when CLEARED), and NO side is ever passed (the ticket asks).
  News, graded calls, macro prints, your own calls and venue-suffixed markets offer nothing.
  **The Lab's one order path** (borst 2026-12-11, PR C): Quick Trade is retired and the Thesis Engine's "Trade it" opens
  this ticket (`bracketReady`, quickCall.mjs); nothing else in the Lab posts to `/v1/order`.
- **Events calendar (2026-11-15, rules `app/lib/eventsCalendar.mjs`, route `GET /intel/calendar` `routes-events.mjs`; NOT
  `/intel/events`, the older Polymarket corner):**
  US macro releases (ForexFactory's public weekly JSON, this + next week, USD High/Medium; read at most hourly
  `intel:events:macro:v1`; it answers 429 to busy Cloudflare egress, so a refusal backs off an hour
  (`intel:events:macro:fail:v1`) and a 7-day last-good copy serves with `macroStale` + `macroAt`; `macroError` names the cause) + the Catalysts board's dated Polymarket markets
  (≤45 days, "market closes then", odds, coins). A failed source = `unread`, never an empty week. Lab home lens
  "Calendar" (`EventsCalendar.tsx`), 24h times in the viewer's zone. Scheduled facts, no direction. Nothing typed by hand.
  **Official sources first** (borst 2026-12-04, rules `app/lib/officialCalendar.mjs`, tested): FRED `releases/dates` =
  the DATES of our releases (`OFFICIAL_RELEASES`: id + the release_name it must carry, else skipped; time = the
  publisher's standing ET time, DST by rule); BLS v2 (key in the body, shares `macro:bls:day:*`) / BEA (T10101 GDP,
  T20804 core PCE) / FRED DFEDTARU (on FF's "Federal Funds Rate" row) = the official "previous". FOMC DATES never come
  from FRED (its "FOMC Press Release" is dated EVERY day: live 2026-12-04 put an FOMC on every day): they come from the
  Fed's own calendar page (borst 2026-12-04, keyless, `fomcMeetingDates` / `fomcRows`, source `fed`, cache
  `intel:events:fed:v1`): "Federal Funds Rate" at 14:00 ET on each scheduled meeting's last day (unscheduled / notation
  votes skipped), merged with FF's twin; a page that isn't a schedule (current year missing, 0 or > 10 a year, two < 14
  days apart, cells that don't pair) = unread `fed` and FF's row stays. FF alone never makes the week read: with FRED
  and FF both down it's `macro`. UoM sentiment stays unmapped (FRED lags it a month). A release dated
  more often than `maxDates` in the window is dropped whole. The resolver withdraws a recorded release the calendar
  stops listing inside its 6h window (`withdrawn`). Each its own `intel:events:{fred|bls|bea}:v1` (1h, 7-day
  last-good, 1h backoff `…:fail:v1`), named in `unread` when it fails. ForexFactory = fallback + forecasts: an FF row
  with a keyed twin (same title rule, ≤ 12h) is merged into it (FF title / impact / forecast, official time + previous),
  never doubled; the rest pass through. Keys from env only (`FRED_API_KEY`, `BLS_API_KEY`, `BEA_API_KEY`; unset = that
  source unused): never logged, every stored / served error `redact`ed BEFORE it is cut (a cut key slips past). `sources`
  adds fred / bls / bea when in use; row + top-level shape unchanged (test-pinned).
- **Actuals on the Lab Calendar** (borst 2026-12-23, rules macroPrints.mjs + eventsCalendar.mjs, tested): a covered release
  (`coveredTitle`: the 7 BLS prints, Federal Funds Rate, Core PCE m/m, GDP q/q, GDP Price Index q/q, Unemployment Claims) says "actual pending" from its minute, then
  the figure (ink, never green / red); any other title never pends. The Fed rate never pends or polls either
  (FRED posts it the next morning, after the row's 6h): its slot shows only a recorded figure; the Wire resolves it as before. `/intel/calendar` joins `macro:release:{at}` per request,
  outside its 5-min board cache; an unreadable record = "actual unread". The page re-reads every 60 s only while a row waits.
  Core PCE + ADVANCE GDP come from BEA (`macro:bea:obs:v1`, 5 min, never a copy read before the release; never the calendar's
  `intel:events:bea:v1`). **Claims = FRED ICSA**, the last Saturday before the release. **Prelim / Final GDP (and the GDP Price Index, GDPCTPI) come only from FRED's GDPC1 vintages** (`gdpVintageActual`: the quarter's value
  must first appear on the release day or within 2 days): their quarter is already in BEA's table, so presence proves nothing.
- **Macro prints, released (borst 2026-12-04, PR 1 of 2; rules `app/lib/macroPrints.mjs`, resolver
  `workers/nexus-lab-api/macroResolve.mjs`, tested):** a US release stays 18h after its time (`RELEASED_WINDOW_MS`) as
  "RELEASED · LAST 18 HOURS" on the Lab Wire + one MACRO row a minute in the stream (id `macro-<at>`, updates in place;
  Markets + All chips), served as `released` on `/intel/wire` (v5, cache `intel:wire:v5`). Simultaneous releases = one
  record. */5 cron: each release the calendar shows as out is stored ONCE in LAB_STORE `macro:release:{at}` (index
  `macro:released:index`, NexusLock `macroResolve`); blanks fill, filled fields never rewrite: the actual from the
  PUBLISHER (`MACRO_SERIES`: NFP, unemployment, AHE m/m, CPI / core m/m + y/y on BLS, one batched request a run,
  `macro:bls:day:{day}` cap 400 with secret `BLS_API_KEY` (v2), 20 keyless (v1)), only when the series holds the month
  before the release month, else "actual not read yet" + the publisher's link (never a guess; tried 48h); BTC's move
  over the 15 min after from Orderly 1-minute bars (tried 6h, no cause claimed). Vs forecast in ink: "above / below /
  in line with forecast". Paper as counts only (entries in the 30 min around, trades open at the release). Ask Nexus
  gets `released_18h`. **The brief (PR 2, borst 2026-12-04):** one per cluster (same-minute prints = one record, one
  row), 2–3 sentences from a deterministic TEMPLATE (`briefText`, no model call): each print vs forecast in the neutral
  words (previous in brackets), items not read named with their forecast, "Prior month revised: X now A (was B)" only
  when the publisher's prior month differs from the calendar's previous, BTC's measured 15-min move. No cause, no
  direction, no rule (banned-word test). The resolver stores it on the record (`brief` {text, v, by:"template", key, at})
  once the actuals + the BTC move are in (`briefReady`: BTC read or past 6h; mapped actuals read or past
  `BRIEF_ACTUAL_WAIT_MS` 2h) and rewrites it only when its inputs' `briefKey` changes; the Wire serves it as `summary`
  (v6, cache `intel:wire:v6`; now v7) and never builds one per request; the stream row's detail becomes the brief in place.
  Paper line: "Paper entries in the 30 min around release: X · open paper trades: Y".
  **The Lab card, each fact once** (borst 2026-12-11, "readable in 3 seconds at 360 px"; `releaseCard` in macroPrints.mjs,
  tested): per release a header `US CPI · In line` (`releaseName` + `releaseTone`: In line / Above / Below / Mixed vs
  forecast / No forecast / Not read yet, + "N not read"; strictly actual vs forecast, never hot / cool) with the age
  right-aligned, ONE table Metric · Actual · Est · Prev (tabular figures, ↑ / ↓ beside an actual off its forecast, an
  unread actual "not read", an unlisted figure "—"), then `BTC 15m after: …` and `1 paper entry around release · 17 open
  · BLS ↗`. The stored brief is NOT drawn in the card (it stays the stream row's detail + Ask Nexus's `brief`).
- **Volume surges, ON THE WIRE (graduated borst 2026-12-11; shadowed from 2026-12-04, Wire evolution step 1; rules `app/lib/volumeSurge.mjs`, runner + route
  `workers/nexus-lab-api/surgeWatch.mjs`, tested):** fixed groups Metals (XAU, XAG) · US equity (NVDA, NAS100, SPX500) ·
  Crypto majors (BTC, ETH, SOL), each checked against Orderly's live market list (one it doesn't list = named in
  `missing`, never read). On the */5 cron: the last CLOSED 15-minute bar's RVOL = volume ÷ the median of the same UTC
  slot over 20 days (≥ 10 days with volume); a market FIRES when RVOL ≥ its own 99th-percentile RVOL over the same 20 days
  (in-sample, stated) AND |close − prev close| ≥ 1.5× its ATR-14. Baselines kept 6h in LAB_STORE `surge:lines:v2:{COIN}`,
  ≤ 2 rebuilt a run (5 reads each), each with `diag` (`surgeLinesDiag`: bars read, % zero-volume, usable / zero-median /
  short slots, RVOLs): a missing line is explained by its counts on the route.
  **One track** (`TRACK_15M` = BTC / ETH / SOL, `SURGE_TRACK_IO` in surgeWatch.mjs). **NVDA DROPPED 2026-12-11** (`SURGE_NVDA_DROPPED`, route `retired.nvda15m`): ~25% of its 15m bars carry no volume (line 92×) and 2 of the shadow week's 3 events were NVDA; an old NVDA event in the log is never a Wire row. The 1h track (XAU / XAG /
  NAS100 / SPX500, option B 2026-12-04) is RETIRED (borst 2026-12-11): 0 events in its week, 20–39% of its hourly bars
  at zero volume, so its line sat at 966× to 8,352× normal. The route (v3) says so in `retired.oneHour`
  (`SURGE_1H_RETIRED`); its `surge:1h:*` keys age out. One event per group, id `surge-<group>-<YYYYMMDD-HHMM>` of the first bar, later firing
  bars within 30 min update it in place (biggest RVOL per member kept); a macro release within 30 min = "within 30m of
  08:30 ET macro release (<title>)", frozen on the event. Template `surgeView`: "VOLUME SURGE · XAG-PERP & XAU-PERP —
  +2.8% · 6.4x normal 15m volume", one line a market, stamped `SURGE_LINE` "A measured surge, not a read."; no verdict
  words (test-pinned). **Shadow week read 2026-12-11:** 3 events, max 2 a UTC day (≤ 3 target held), 2 of 3 NVDA. `surge:state:v1` (8 days kept; start
  `surge:shadow:start:v1`) + read-only `GET /intel/surge/shadow` stay. **Wire rows** (`surgeWireRows`, volumeSurge.mjs; composed in
  routes-wire.mjs, cache `intel:wire:v8`, kind `SURGE` "Volume" in Markets + All, test-pinned `surgeWire.test.mjs`): plain words, NO
  direction (the size of the move is printed without a sign; "Price moved 1.7% in that bar, 2.3x the average size of the 14 bars before
  it."), `SURGE_WIRE_LINE` "A measured surge, not a read." + the 20-day basis; the paper clause ("N of our paper reads hold a SOL trade
  now") only for a single market with ≥ 1 open (unread / 0 = omitted, never "0"); a market link by coin. **Capped at 3 rows a UTC day**
  (`SURGE_WIRE_MAX_PER_DAY` = the shadow target, the EARLIEST kept so rows never vanish; a day over it says "N more volume surges on
  <day> (UTC) held back" on its last shown row). The surge log read is strict (`readJsonStrict`): an unreadable log = "volume surges" in
  the Wire's `unread`, never an empty list. **Still out of the bell, push, Telegram and /proof** until the rule is pre-registered
  (test-pinned: only routes-wire.mjs, wire.mjs and the surge files name the log).
- **Market regime, tagged forward (borst 2026-12-05, Phase 1; rules + words `app/lib/regimeLine.mjs`, job + route
  `workers/nexus-lab-api/regime.mjs`, tested):** three labels from public data, each a fixed rule. Trend = BTC's last
  complete UTC 4h close vs the EMA-20 of complete 4h closes, UP / DOWN (`trend4hByHour`, the trend gate's own rule; NO
  CHOP: a third state is a new rule, its own page). Vol = BTC's 4h ATR-14 (mean of 14 true ranges between complete 4h
  bars, ÷ close) ranked in its own last 180 bars (30 days, ≥ 120 to read): ≤ 20th LOW, ≥ 95th EXTREME, else NORMAL (rule v2, borst 2026-12-05;
  v1 = 90th; a 90-day lookback was tested on the live tape and fired MORE, so the cutoff moved; stamps carry `rv`).
  Macro = ACTIVE from 15 min before to 30 min after a HIGH-impact US release on `/intel/calendar`, else CLEAR. Read at
  the hourly bar that closed at or before t (trendLabel's rule), from `candle:hist:PERP_BTC_USDC`. */5 cron: snapshot
  LAB_STORE `intel:regime:v1` (line + rules; > 20 min old = `stale`), then stamps every registered read's NEW paper
  entries + live signal (`agent:signal` of its run wallet, at `sourceT`) with the regime AT THE ITEM'S OWN TIME into
  `regime:stamps:v1:{YYYY-MM}` (month of the item's time), once each, under NexusLock `regimeStamps`. Forward-only: the
  first run sets `regime:stamps:start:v1` and nothing older is stamped; an item waits ≤ 3h for its bar / the calendar,
  then is stamped with the unread part null. Reads exec's state, writes nothing of exec's, no frozen / signed record or
  /proof hash. `GET /intel/regime` (+ this month's counts) and `?month=YYYY-MM` (that month's stamps in full). Lab:
  `RegimeLine.tsx` under the header on every tab, ink only + "NOT GRADED". Brain / exec never import it (test-pinned).
  **No /proof breakdown until the ledger holds a meaningful sample** (borst); a split by regime is a study, graded first.
- **One-tap hand-offs (borst 2026-12-05, Lab upgrade Phase 2; rules `app/lib/callLink.mjs`, tested `callLink.test.mjs`):**
  every board that starts a call opens ONE link, `/lab?tab=thesis&call=<market>&side=…[&pick=1]&src=<source>&<facts>`
  (`callHref` / `parseCallLink`; `handOffCall` in callHandoff.ts writes it), so reload + back land on the same draft.
  `call` = the EXACT listed key (`PERP_NATGAS_USDC_mythos` keeps its suffix + case; boards resolve server keys with
  `resolvePerpSymbol` first), the form shows the bare coin. `pick=1` = the trader tapped the side on the board (drawer,
  table, Forecast Divergence's pickers): it commits and the bracket builds on arrival. A board's lean (Smart Money
  consensus + live feed, Crowd vs smart money) is a SUGGESTION: silver text, outlined in dashed fog, committed only by the
  trader's tap, which builds at 1.2× H4 ATR (`atrOnArrival` sets the stop knob). The source's numbers ride as `FACT_KEYS`
  facts and show as "STARTED FROM" by a fixed template (`startedFromLine`, no verdict words, test-pinned); they reach the
  note only on "Add to note" (our words never land in a permanent call by themselves). Smart Money's old "◆ plan" wrote a
  sentence into the note with flat 3% / 6% levels and Positioning's "Draft a call" wrote one too: both gone.
  **What-you-saw facts + Proof + the Bracket link** (borst 2026-12-11, PR B; tests `app/lib/handoffFacts.test.mjs`): Every
  market (`f8` funding %/8h, `ov` OI ÷ volume), the coin panel (`fy` funding %/yr) and Proof carry the regime at the tap
  (`regimeFacts`: `bt` / `vl` / `mc` from `/intel/regime`, nothing when stale or unread) as "STARTED FROM" facts only; both
  screens re-read every live number on arrival. **Proof is a source** (`proof`): a /proof row whose read holds an open
  paper trade (`openCoin` / `openSide` on `/signals/paper-counts`, cache `paper:counts:v4`) offers "Call X" (the read's
  side OUTLINED, never `pick=1`) and "Bracket X"; its line never names the read ("a read at Still testing holds a paper
  SHORT on SOL … A stage, not a result."), no read id rides a call link. **Bracket link** `/lab?bracket=<market>&side=…
  [&pick=1]&src=…[&read=…]` (`bracketHref` / `parseBracketLink`): the Lab opens the panel with the ticket once per link;
  a side reaches the ticket only with pick=1 (`openBracket(…, side)` + `takePendingTicketSide`, `initialSide`); an open
  ticket is never remounted by a later link; the ticket names a read only when CLEARED (`ticketFrame`), no number rides.
  **`startedFrom`** = the source id on the call record: the client sends it, lab-api keeps only a `CALL_SOURCES` id
  (`withCleanSource` in labWrite.mjs prepareSeal) and the first publish freezes it with the call (callLock.mjs). For a
  later graded split of people's own records by where they started; nothing reads it yet.
  **Venue-suffixed markets can't be posted as calls:** the grader reads plain `PERP_<COIN>_USDC` only. The Thesis Engine's
  market list is plain markets only (it used to list `PERP_NATGAS_USDC_mythos` as "NATGAS" and post a call on the
  nonexistent `PERP_NATGAS_USDC`, never graded); a venue-only coin (or a linked one, `postable:false`, even before the
  list loads) says "trades only as a venue market … can't be posted yet". Grading them is its own server PR.
  **Run this on paper = ONE link** `/lab?tab=agent&paper=<read>` (`paperHref`, `openPaperLink` in agentPrefill.ts): the
  Wire's paper card, `/proof/paper/:axis` and /proof's read table rows open it; the Lab runs `runReadOnPaper` once a
  wallet is connected and until then keeps the param + a note ("Connect a wallet to run … on paper"). Every registered
  read can run on paper as the visitor's own run (the Shelf's rule); the run PAGE link needs the read's own run
  (`paper || paperRun(axis, null)`), so NY open drive (session_momentum) shows no dead link.
- **Trade page read (2026-11-14, `MarketStripBar.tsx` under the LAB strip in `pages/perp/ProView.tsx`, rules
  `app/lib/marketStrip.mjs`):** the coin on screen in one line (funding, smart money, tape) from the drawer's answer
  (`/intel/market/:coin` now carries `facts`, numbers for the same inputs; cache key `intel:market:v2:`); ☆ watches it,
  "Read ETH →" opens the drawer where the grades are. Inputs only, never a side or a grade on the strip.
- **The Thesis Read = ONE request** (borst 2026-12-11, PR A; rules `app/lib/thesisRead.mjs`, tested): `LiveRead.tsx` reads
  `GET /intel/market/:coin?with=read` (routes-market.mjs adds `READ_SOURCES`: smart board, beta, liqmap, flow,
  liquidations, positioning, persistence, in-process; own cache key `intel:market:v2:{COIN}:read`; the drawer's answer
  without `with` is unchanged). It used to fire ~10 requests. A board that failed is named (`readUnreadLine`: "Couldn’t
  read: liquidation map."), the whole request failing says so, never "nothing on it". Only the advice POST (levels) and
  Deribit (blocks the worker) stay in the browser. **"Regime" = only the Lab bar's market regime:** the grader's per-coin
  label (`classifyRegime`, 48 hourly bars) prints as the coin's own window (`app/lib/coinRegime.mjs`: "ETH’s own last 48h:
  trending down, volatile (−3.2%).") in the Read's grading preview and the Advisor, never "ETH is in a downtrend".
- **Quick Call (Thesis Engine, 2026-11-14, `app/lib/quickCall.mjs`):** a call posts on its levels alone (`callReady` =
  coin + committed side + `callInvalidReason` clean, the reason shown in plain words); account size is optional; an unsized
  call saves size 0. **A real trade = the Bracket Ticket** (borst 2026-12-11, PR C): "Trade it · Bracket X" opens the ticket
  on the coin with the committed side (`bracketReady`: coin, side, a plain listed market; a venue market is refused). The
  ticket trades the HOUSE CONTRACT at market, not the call's levels (the line under the button says so), and posts its own
  call on a confirmed fill. The Thesis Engine places no order of its own (no `/v1/order`, test-pinned); custom-level
  orders live on the Trade page. Order: coin → side → levels (2×2 on a phone) → stop/target
  knobs → the Read as one foldable line (`LiveRead foldable`, `nx_read_open`; folded on a phone, still reads for the
  WATCH gate) → optional size → Post. The Sim folds to one line.
  **Starting points + facts before Post** (borst 2026-11-21, rules `app/lib/callStart.mjs`, UI `CallStarts.tsx`): with no
  coin, chips from your watchlist, markets past the Intel tape's funding lines (by how far past) and coins with an open
  public call (people / engines counted apart); a chip fills the SYMBOL only, never a side (test-pinned). Above Post,
  "Before you post · facts, not advice": stop vs the live H4 ATR (< 1× = inside one ordinary 4h bar, > 4× = wide),
  filled at the post or resting (the grader's `ENTRY_AT_MARK_PCT` vs the mark the build read), the stop as % of margin
  at the sized leverage (≥ 80% flagged), and the trader's own graded record on the coin.
  **The fill band, live** (borst 2026-11-29, rules `postBand` / `postBandLine` / `postButtonLabel` / `SERVER_MARK_LINE` in
  entryAtMark.mjs, tested): above Post, "Fills at the post if entry is $0.3091–$0.3109 · mark $0.31 live" from Orderly's
  mark (`useLivePrices`, 5 s, the source publishMark reads; else the build's mark); the button says "Post call · fills
  now" inside the band, "Post call · rests at $X" outside; one line under it: "Server decides the fill using its own
  mark at the moment you post." Entry still defaults to the mark. Never "graded" vs "regular": both are graded.
  **No side until the trader picks one** (borst 2026-11-21, `app/lib/thesisSide.test.mjs`): `dirArmed` starts false; a
  side is committed only by a tap (Quick Call or Fine-tune, both via `pickSide`) or a `sideChosen` draft. A draft that
  only suggests a side (board fade, copilot, pasted thesis) shows it outlined (`suggestedDir`); the WATCH gate only
  un-arms; a new coin clears the pick. The Read waits for a side.
  **Hardening (2026-11-21):** a Quick Call build is dropped if the coin changed while the mark was in flight (it used to
  write the old coin's price onto the new call). (Its own live order, and the "entry resting with no stop" line, left with
  PR C: the Bracket Ticket's UNPROTECTED alarm covers that case.)
- **Position → call (Trade, 2026-11-05):** `PositionCallButton.tsx` sits at the right end of the Trade strip, only when the
  wallet holds a position in the market on screen; one tap opens the Thesis Engine with a draft (`app/lib/positionCall.mjs`):
  side from the position, ENTRY = the mark at the tap (never the average open price: a call starts when posted), stop/target
  = the position's TP/SL only when on the right side of the mark (else dropped, the note says so). No size/P&L in the draft.
  The trader publishes; nothing auto-posts. No position but a resting limit ENTRY (LIMIT/POST_ONLY, not reduce-only,
  newest) → "Post your ETH limit buy as a call" (`orderCallDraft`): entry = the order's EXACT price (never rounded), counted
  once price trades there like the order; the note says a published call is permanent (cancelling the order won't cancel it).
- **After publish (2026-11-06):** the Thesis Engine shows "Your BTC long is live." + "𝕏 Share your call" (same links as the
  card's 𝕏 SHARE: `callShareLinks` in `app/lib/callShare.mjs`, the call's OG page) until "Not now".
- **Follow → new-call alert (2026-11-06, `followAlerts.mjs`):** after a save commits, each call it published for the first
  time (`sealed.newlyPublished`; public, not holders-only, not a copy; ≤3 per save) notifies the author's followers (scan of
  `follows:*`, ≤200 per call) as `followed_call` ("kai posted a call: ETH SHORT", links the AUTHOR's call via
  `thesisWallet`). Both publish paths (`PUT /lab`, `/theses/index`). Phone push only behind its own topic `following`
  ("New calls from callers you follow"), OFF by default (`DEFAULT_TOPICS`). Telegram links use `thesisWallet` too.
- **Folds (2026-11-05):** Lab home's Briefing (`nexus_briefing_collapsed`, folded unless the viewer chose "0") and Board
  (`nx_board_open`) start folded. Spot's Cross-chain card is folded (`nx_xc_open`) but opens itself for a bridge prompt
  (`xcPreset`) or a transfer still moving (`hasTransferInFlight`: tracking only runs while the card is mounted).
  Header "Total value" reads "Orderly balance" (`common.totalValue` in `public/locales/extend/en.json`; also the SDK's
  trade/portfolio asset panels, same number).

## Phone alerts + Android
- **Android** = the live site in a Trusted Web Activity, `com.nexustradinglabs.nexus`, live on Google Play. Runbook
  `docs/android-app.md`. `public/.well-known/assetlinks.json` (3 fingerprints: Play signing, upload, dApp Store, on BOTH packages:
  Play `com.nexustradinglabs.nexus` + dApp Store `com.nexustradinglabs.trade.twa`) —
  regenerate only via `tools/android/assetlinks.mjs`. Solana dApp Store listing in `marketing/solana-dapp-store/`.
- **Manifest:** edit `tools/manifest/manifest.mjs`, never `public/manifest.json` (regenerated on every deploy).
- **Web Push** (`webpush.mjs`, `push.mjs`, `routes-push.mjs`): on when secret `VAPID_PRIVATE_JWK` is set (make it ONCE:
  a new key breaks every device). Endpoint allowlist (SSRF). Subscribe/topics need `labAuth`. "On" = the server knows
  the device (`POST /push/status`). Pushes: graded calls, fills/TP1, agent opens/closes (lab-api `*/5` cron, which must
  RETURN before the hourly jobs). Service worker `public/push-sw.js`, scope `/push/`, no fetch handler, no cache.
- **XMTP device limit:** every browser/app that turned on messaging is an XMTP installation, capped per wallet. At the
  cap `Client.create` throws "…already registered N/M installations…"; `useXMTP` catches it (`app/lib/xmtpLimit.mjs`) and
  the Messages page offers REMOVE OLD DEVICES: one signature, `Client.revokeInstallations` without a client, keeps the 3
  newest, then enables here.
- **Price alerts you set** (borst 2026-11-23: "all three, a switch each" + "Share button"; rules `app/lib/priceAlerts.mjs`,
  tested): a level on a coin, set in the coin panel (`PriceAlertsBox.tsx`, drawer + dock), ≤ `PRICE_ALERTS_MAX` 20 armed a
  wallet, 0.1–50% from the mark the SERVER reads (`alertBars.mjs readMark`); `dir` = above/below from that mark. Routes
  `POST /alerts/price/:wallet[/add|/remove|/channels]` (`routes-pricealerts.mjs`): Lab-signed, the LIST is private too
  (levels say where positions are); list key `palert:{w}` written only there under NexusLock `palert:{w}`; index
  `palert:index` under `palert:index` (full = drops wallets with nothing armed). Runner `priceWatch.mjs` on the */5 cron:
  Orderly's 1-MINUTE bars since its cursor (−2 min, ≤ 6h back) per coin once (mapLimit), so a wick counts; the minute
  the alert was set never counts; fires once (`crossedIn`), stamps `palert:fired:{w}` (runner-only key) BEFORE notifying;
  a coin whose bars didn't load keeps the cursor (re-read next run). Delivery = notification type `price_alert`: the
  panel's list always (the fired row with its minute + price), the phone behind push topic `prices` (ON by default:
  setting an alert is the opt-in) AND the alert's own `channels.phone` (`appendNotification` opts `push:false`), Telegram
  behind `channels.telegram`. **Share** = a button on a fired row (X intent + copy link), never automatic:
  `GET /share/alert?c=&l=&d=&t=` + `/og/alert(.png)` (`routes-alertshare.mjs`) re-read Orderly's 1-minute bars at `t`
  and draw "moved above $X" ONLY if a bar there did (`verifyCross`; an edited link = "didn't move … then", NOT
  VERIFIED); 15-minute closes 18h before → 6h after, the level as a dashed line, the minute as a ring; bone, no
  green/red; a verified check is kept in KV (`palert:share:*`). Facts only: no direction, no advice. The fired alert
  also lands in the bell's **Yours** tab (below).
- **Wallet move alerts** (2026-11-14, `workers/nexus-lab-api/walletWatch.mjs`, */5 cron): a starred Smart Money wallet
  (`sm:wl:{caller}`, index `sm:wl:index` kept by the watchlist POST) opening/closing an Orderly position (`sm:ord:events`,
  the board's hourly diff) → a `wallet_move` note to each watcher with the wallet's X-Ray tier (`recordWords`); bell
  always, phone under push topic `wallets` (OFF by default), ≤5 a run each; cursor `sm:follow:cursor:v1`, first run =
  baseline. Hyperliquid wallets: board only.
- **Messages read chat only** (2026-11-15, rules `app/lib/xmtpMessages.mjs`, tested): the hook lists application
  messages (`kind` Application), threads by last activity, previews = the NEWEST message (`lastMessage`, descending);
  the page renders text / a reply's text / the sender's fallback and skips the rest (no "[unsupported content]"). A
  `?dm=` link goes through `dmTarget` + `canMessage` (bad address / your own / not on XMTP = a line or the invite,
  never silent); `re=` via `draftFromLink`. The nav badge = one `syncAll` + each thread's newest inbound message.
- The nav bell is `SignalsNavButton.tsx`. Before adding UI to a component, grep that something mounts it.
  **Yours tab (borst 2026-11-23, rules `app/lib/inbox.mjs`, tested):** the wallet's own `notif:{w}` list (price alerts,
  calls graded / filled / TP1 / +0.5R / expired, agent trades, follows, copies, market + wallet alerts), which NO screen
  read before (`NotificationBell.tsx` was never mounted). Read with `POST /notifications/:w` + the Lab signature, ONLY by
  itself while that signature is already held (`cachedLabAuth`; the bell never prompts), else "Show my alerts" signs
  once; polled 2 min. Badge = unseen signals + unread yours; the bell opens on Yours when something of yours is unread;
  opening the tab marks rows read (`PUT …/read`). Labels = push.mjs TITLES word for word (test-pinned); a tap stays
  in the app (`inboxHref`: the row's own "/" path or its call under the AUTHOR's wallet); a fired price alert carries
  Share on 𝕏 / Copy link (`inboxShare`, the verified card).
  **The bell, graded (v2, borst 2026-11-14, rules `app/lib/signals.mjs`, route `GET /intel/bell` routes-bell.mjs, 60 s
  cache):** every row carries `graded`: READ rows (a registered read with a paper wallet opened a paper trade, or closed
  one in the last 24h; served stage, n of 30, out-of-sample events / mean R / beats-random %) lead; funding rows carry the
  plain fade's live grade as the nearest relative; MOMENTUM = facts + "Not graded"; TIER = from the wallet's X-Ray record.
  No advice copy ("room to run", "lower-risk entry"), no tally, no money-green. **The hourly Telegram push sends ONLY a
  READ row** (`pushPick` / `pushText`, signal-delivery.mjs; reason `no_registered_read_acted` otherwise), never an
  ungraded fade or momentum row.

## Spot, swap, cross-chain
- **Orderly SDK has no spot.** In-app spot = routers + the user's signature.
- **$NEXUS** (Base `0x3D958634ab725B627919EF8F2Ed59227309fDba3`, Uniswap v4 pool with a vetted hook): no aggregator
  routes it; the honest buy path is the Uniswap deep link (`BuyNexusButton`). Liquidity depth is the real lever.
- **EVM swap = spanDEX** (`spotQuote.mjs`, `@spandex/core` 0.11.1 pinned): Nordstern always + 0x via `SafeZeroX` when
  `ZEROX_API_KEY` is set (key in a header). Fee `SPOT_FEE_BPS=10` → borst.eth, `feeApplied` only when the provider
  confirms it. The worker drops any quote that spends ≠ the asked amount, approves another token, or carries native
  value, and any whose approve target ≠ swap target ≠ a router read live for that chain (`app/lib/spotRouters.mjs`
  `pinnedRouter`: Nordstern on 1/8453/42161/10/137, 0x AllowanceHolder on 1/8453/42161/137; Robinhood 4663 none yet =
  deep link only; a provider moving its router = "no in-app route" until added). Signing lives ONLY in
  `app/pages/token/swapExec.ts` (exact-amount approve against OUR USDC, value 0, chain check, the same router pin at
  plan time and again right before the approve, receipt status). `ZEROX_API_KEY` IS set (2026-11-12: 0x answered dust
  quotes Nordstern refused); 0x simply loses on price at normal sizes. Fabric is dead (shut down 2026-09-16). Previews (no wallet) quote for `PREVIEW_SWAPPER`
  `0x…10000`: 0x refuses any taker ≤ `0x…ffff` (the old `0x…dEaD` kept 0x out of every preview until 2026-10-31).
- **Flash (Definitive)**: ticket `FlashSpotButton.tsx`, orders `FlashOrders.tsx`, proxy routes whitelisted by
  `flashUpstream`. Every order signs the same `FlashOrder` (the trigger price is NOT signed). Guards: deadline per
  type, swapper = recipient = wallet, spend ≤ size + 1 unit, no permits, approvals capped by `approvalPlan` (open
  orders share one allowance), bracket approval sent and capped, balance check, stop triggers checked against FLASH's
  price. Fee `FLASH_FEE_BPS=10` on /quote and /order; builder code `FLASH_ATTRIBUTION_CODE` on /order only.
  **Check a settled order (read-only):** `GET /flash/settlement[/<orderId>]?funderAddress=0x…` (no id = the wallet's
  newest filled order; `routes-flashcheck.mjs`, rules `app/lib/flashSettlement.mjs`, ERC-8021 parse checked against ox).
  `fee` = our bps asked on the order AND paid per fill (`integratorFeeNotional` ÷ `notional`, ±1.5 bps or 1¢);
  `code` = our builder code at the END of each settlement tx's calldata (Base RPC). PASS / FAIL / PENDING / UNREAD /
  NOT_BASE; an unreadable tx is never a PASS.
- **Flash on Solana — guard core only, NOT wired to any screen (2026-10-28):** `app/lib/flashSvm.mjs` (tested on a real
  quote fixture). A Solana order = an SPL Approve to Flash's delegate (`FLASH_SVM_DELEGATE` pinned from a real quote) +
  an Ed25519 signature over `DFS|m=<mint>|t=<total>|h=<hash>`; the hash binds the user's OUTPUT account and needs OUR
  Definitive Solana trading group id (ask Definitive with our org id). No group = refuse (fail closed). Flash's default
  Solana approval is UNLIMITED (u64 max): request `forceMinimalAllowance`; prebuilt `setupTxs` / `sponsoredDelegateTx`
  are never signed. The ticket gets built once the group id is in and the first real quote's hash matches.
- **NEAR Intents 1Click** (`CrossChainCard.tsx`, `app/lib/nearIntents.mjs checkQuote`): verify the signature against
  the pinned key AND the signed request (our recipient/refund, pinned assets incl. canonical BTC
  `1cs_v1:btc:native:coin`, exact amount, ≤100 bps, no memo, deadline). Build the deposit tx from `XC_ASSETS`, never the
  response. Fee 10 bps asked (5 bps ours) → borst.eth's intents.near balance (recipient must be an EOA). Quotes go via
  `POST /xc/quote` with `ONE_CLICK_JWT`, falling back to direct. **`quoteRequest.deadline` is NOT signed** (the SDK hash
  merges request + quote and `quote.deadline` overwrites it): the card passes the deadline it asked for
  (`intent.deadline`) and the guard uses that, never the reply's copy. Refusal sweep: `nearIntents.attack.test.mjs`
  (every signed field tampered/injected/removed, real signed quotes for someone else's swap, unsigned fields).
- **1Click settlement, proven on-chain** (since 2026-11-05): `GET /xc/settlement?depositAddress=` (`routes-xcsettle.mjs`,
  read-only, own per-IP budget) takes the signed quote 1Click's status echoes (re-verified, same deposit address), reads
  each listed tx from its own chain (EVM Transfer logs of the PINNED token / native value to the signed recipient,
  Solana token-balance deltas by owner+mint, BTC outputs) and judges vs the SIGNED `minAmountOut` (refund: sent −
  signed `refundFee`), never the status's amounts (`app/lib/nearSettlement.mjs`). Only DELIVERED / REFUNDED are
  settled; UNREAD / UNPROVEN / CONFIRMING are never green. The card shows green "Delivered · confirmed on <chain>"
  only on DELIVERED to the recipient it sent the quote for (`settlementLine`). **Native coin paid inside a contract
  call** (2026-11-05): `debug_traceTransaction` callTracer (only CALL/SELFDESTRUCT value, nothing under a reverted
  frame) else a balance diff across the block, only if no other tx in that block touches the address; else UNPROVEN.
  The row's `method` says which (direct / trace / balance); the proof is memoised in LAB_STORE `xc:credit:*` (7 days)
  by tx + block HASH (`kvMemo`). **Finality:** Ethereum `finalized`; Base/Arbitrum `safe` (falls back to `finalized`;
  no tag known = not final). The card re-checks ~30 min (15 s × 8, then 60 s) and re-opens itself while a check is
  open (`hasTransferInFlight`); INCOMPLETE_DEPOSIT keeps polling (it refunds by the deadline). "Copy receipt"
  (`settlementReceipt` / `receiptWanted`) appears on SHORT / mismatch / UNPROVEN / FAILED / INCOMPLETE / timed out.
- **1Click FROM Solana** (2026-11-05): SOL / USDC on Solana are send options when a Solana signer is connected (the Spot
  page's `solProvider`). The ONE signer is `app/pages/token/xcSolSend.ts`; rules in `app/lib/solDeposit.mjs` (tested, with
  web3.js as referee). SOL = one System transfer; USDC = ATA create-idempotent for the deposit address (1Click's Solana
  deposit addresses are fresh owners) + one TransferChecked. Only System / SPL Token / ATA programs, v0, no lookup tables,
  payer = wallet. Simulated on the exact bytes via `/sol/rpc`: deposit side gains the amount, USDC drops ≤ the amount, SOL
  drops ≤ amount (SOL) + 0.01 SOL. After signing the bytes must still decode to ours (`checkSignedDeposit`: only a capped
  compute-budget price may be added); we send them. Refunds go to the Solana wallet. Solana→Solana is refused (a swap).
  An EVM destination with no EVM wallet = a typed address, strict EIP-55. Mainnet dry run (no signing) passed 2026-11-05.
- **Fund my trading account** (card chip, or `navigate("/token", { state: { xcFund: true } })`): USDC to the trading
  account's own wallet (EVM account → USDC Arbitrum; Solana account → USDC Solana). Once the delivery is DELIVERED to
  that wallet (`depositHandoff`), "Deposit to your trading account" opens Orderly's dialog by its registered id
  `DepositAndWithdrawWithDialogId` (`@orderly.network/ui` modal; `/portfolio` if it isn't registered).
  **"Other chains" tab inside Orderly's own Deposit / Withdraw window** (2026-11-05): an Orderly plugin
  (`app/components/orderlyProvider/xcDepositPlugin.tsx`, registered via `OrderlyAppProvider plugins={XC_PLUGINS}`)
  intercepts the SDK's injectable `Transfer.DepositAndWithdraw` and adds one `extraTabs` entry (`withFundTab`,
  `app/lib/xcFundTab.mjs`, tested: once, keeps others). The tab moves nothing: it closes the window and opens the card in
  fund mode (`/token` + `{ xcFund: true }`). Same tab in the mobile sheet. SDK upgrade: re-check that target name.
- **Card polish** (2026-11-05, rules in `app/lib/xcCardKit.mjs`, tested): live "You'll receive ≈" from a signed DRY quote
  ~0.6 s after typing (`checkPreview`: signature, dry, same assets + amount; never a deposit address; Review still runs
  checkQuote); balance of the sent asset read on ITS chain (EVM public RPCs, Solana `/sol/rpc`) + Max (`maxSendable`:
  tokens whole, native keeps `GAS_RESERVE`), over-balance blocks Review; 1Click's errors in plain words
  (`quoteErrorText`, "try at least N" is base units of the asset SENT); progress timeline (`xcSteps`, last step = the
  on-chain proof); Recent transfers on this device (`nx_xc_history_v1`, `pushHistory`, 5 max, receipts).
- **Solana swap (Jupiter) — the ONE signer is `app/pages/token/solSwapExec.ts`**, BUY (SOL or USDC → token) and SELL
  (token → USDC), Jupiter `/build` via our `/swap/jup/*` proxy, RPC via our `/sol/rpc`. Pre-sign, on the exact bytes it signs
  (re-fetched fresh right before signing): quote bound to our mints + amount; slippage ≤ 300 bps and the quote's
  minimum respects it (`checkMinOut`); fee payer = the wallet; top-level programs allowlisted; every instruction outside
  Jupiter's program has a swap's shape (`instructionShapeRefusal`, jupBuild.mjs: ATA create for the wallet, wrap/sync/
  close its own wSOL account; Approve / SetAuthority / Assign / any transfer out refused: the balance-only simulation
  can't see them); the reply's lookup tables match the chain (`altClaimRefusal`, read via `/sol/rpc`); simulation must
  succeed and, from simulated balances, SOL drop ≤ SOL input + 0.02 SOL, input-token accounts drop ≤ the typed amount
  (`checkSpend`, summed across all the wallet's accounts for that mint), the wallet's OWN output accounts gain ≥ the
  minimum (`checkReceive`; first-buy account derived under the mint's own program, classic SPL or Token-2022). Every
  read fails CLOSED (2026-10-27; the receive check used to fail open and USDC/sell spends weren't checked). Pure checks
  in `app/lib/solSwapGuards.mjs` (tested). The result screen shows ✓ only on an on-chain confirmation (`swapOutcome`);
  a timeout reads "Submitted, not confirmed yet · check Solscan". Dry-run any change on a real swap without signing:
  quote + swap for a public wallet, `simulateTransaction`, run the checks.
- **Our fee on Solana swaps** (`workers/nexus-lab-api/jupFee.mjs`, tested): Jupiter v1 `platformFeeBps` on /quote +
  our `feeAccount` on /swap, set by the worker only (browser values dropped). Jupiter takes no cut on v1 (V2 /order
  would keep 20% with a 50 bps floor; V2 enterprise needs a deal). Fee mint: USDC if either side is USDC, else wSOL.
  `JUP_FEE_BPS` (10) + `JUP_FEE_ACCOUNT_USDC` / `_WSOL` (token-account addresses) in wrangler.toml; an account must be
  an initialized token account of the right mint (RPC, cached 10 min) or that fee is off. `GET /swap/jup/fee-status`.
  Price reads pass `nofee=1`. Client refuses a quote with `platformFee.feeBps` > 100 and shows a "Nexus fee" row.
  Fee wallet `6uB2ugTM4m7P1BpEG6pLAc2B327nb75JUqVE6svoMRWT` (borst), USDC account `Fqqax7…wagKr` (never close it). wSOL
  account = the wallet's ATA `5vG1TD…FK38` (set 2026-11-14 for SOL buys; ON once it exists on-chain, see
  fee-status `on.solBuys`; collect by transfer, closing it turns the SOL-buy fee off). **LIVE since 2026-10-29** (`JUP_FEE_LIVE="true"`, borst, after a passing dry run).
  Set it to anything else = STAGED: only quotes tagged `feetest=1` carry the fee (use that for dry runs of a change).
- **Jupiter Swap API V2 `/build` (since 2026-10-31; v1 "Metis" is unmaintained).** `GET /swap/jup/build` (proxy,
  `jupBuildParams`: whitelisted params, our `platformFeeBps` + `feeAccount` set server-side, payer/destination/tip/
  version never forwarded) returns the quote + RAW instructions + the worker's `nexus {feeBps, feeAccount}` echo. The
  signer checks the response first (`app/lib/jupBuild.mjs checkBuild`, tested on real replies: mints/amount/ExactIn/
  slippage/min out, only the wallet signs, no tip, v0, compute-budget price only and clamped, our fee ≤ 100 bps with
  our account IN the swap instruction), then assembles the v0 tx itself (`compileBuild`: wallet pays, limit from a
  measuring simulation × 1.2, ≤ 1232 bytes) and runs the simulate guards on the exact bytes. Price reads (SOL/USD,
  the no-wallet preview) use `/build` with `PRICE_TAKER` (an empty key) + `nofee=1`. The v1 `/swap/jup/quote|swap`
  routes still exist but nothing in the app calls them. Real-code dry run: bundle solSwapExec.ts with esbuild and
  give `executeSolBuy` a provider whose `signTransaction` throws.
- **Spot ledger** (`workers/nexus-lab-api/spotLedger.mjs`, tested; since 2026-10-28) → the "Spot" box on `/ops/revenue`
  (`spot` in its reply, last 30 days). Counts only what's proven: Flash = the proxy logs each accepted order id
  (`spot:flash:{id}`, with the funder only until booked) and the hourly job books final orders from Flash (one trade +
  fills' notional + our `integratorFeeNotional`, on the last fill's day); spanDEX / Jupiter / NEAR = the app calls
  `POST /spot/fill {route, id, chainId?}` (`app/lib/spotReport.ts`, fire-and-forget) after a confirmed trade and the
  worker books it only if the receipt is 0x1 / the signature is confirmed / NEAR: `settleDeposit` finds the signed
  minimum on-chain at the recipient (DELIVERED or CONFIRMING; the card reports once the check shows it); WooFi = widget OPENS
  (the widget reports no fills). Each id once (`spot:fill:{route}:{id}`), day totals `spot:day:{YYYY-MM-DD}` under a
  NexusLock lease. No wallet address is stored.
- **Best price (EVM USDC buys):** `GET /spot/best?chain=&tokenOut=&amount=` (`routes-spotbest.mjs`, rule
  `app/lib/spotBest.mjs`) quotes spanDEX (preview, our fee on) and a Flash market quote (our key + fee, no funder) and
  compares each router's own "you receive". Flash prices its gas in; for spanDEX the worker takes off an estimate
  (live `eth_gasPrice` × `SWAP_GAS_UNITS` 200k + the OP-stack L1 fee upper bound on Base/Optimism, in ETH at Orderly's
  ETH mark, converted at the quote's own rate), so both are "after gas". Approval gas isn't counted (both need one).
  Any unreadable part (or Polygon, POL unpriced) = no estimate and the line says "Flash incl. gas". Under 5 bps =
  "about the same". Cached 20 s, origin-gated. **Routing (2026-11-14):** the line also picks the router the main BUY
  opens (`routeFor`, same file, tested): Flash only when both quoted THIS ticket (result keyed to chain+token+amount)
  and Flash nets ≥ SAME_BPS more after gas (or spanDEX gas eats its output); a tie or anything missing stays spanDEX.
  Flash opens its own ticket on a market order (`FlashSpotButton openNonce`), which quotes again; "or buy via spanDEX"
  stays one tap. The pick signs nothing. Both routers carry our 10 bps, so it never weighs our revenue.
- **Phone layout of the money screens** (2026-11-14, pinned by `app/lib/mobileMoney.test.mjs`): swap errors render through
  `SwapNotice.tsx` (rules `app/lib/swapNotice.mjs`): a guard refusal reads "Stopped before your wallet signed. Nothing
  moved." + the precise reason + the venue link as a button; no route → the venue link; reverted / cancelled / input
  keep their own line. Tickers in money buttons go through `tickerLabel` (> 10 chars = 9 + "…"). Confirm dialogs
  (EVM + Solana swap, Cross-chain review) scroll: backdrop `overflowY:auto`, dialog `margin:auto`, never a centred
  clip. The ◆ orb steps aside while a text field has focus (`useTypingFocus`, `app/lib/typingTarget.mjs`). Phone pass
  harness: Playwright at 360/412 px against `vite`, DexScreener fixtures, og relayed with the app's origin.
- **Key proxies** (`keyProxy.mjs`): `/flash/*`, `/swap/jup/*`, `/xc/quote` accept only our origins + per-IP budgets.
- **Discovery** rules in `app/lib/spotDiscovery.mjs` (recent views, address search, real-market floors incl. padded/thin
  pools, safe logo hosts, read brief, callers line). No long/short split on callers until the board has a net-positive caller.
  Recent views follow other tabs (2026-11-22): the Spot page re-reads `nx_spot_viewed_v1` on another tab's `storage` write
  (`viewedChanged`) and when it comes back into view; a coin opened from the Lab in another tab used to need a reload.
  **Solana buy dots** (2026-12-18): a confirmed Solana buy now lights its Recent chip's buy dot like an EVM buy
  (`recordSolBuy` / `readSolBuys` in spotDiscovery.mjs, store `nexus_spot_sol_buys_<wallet>`, base58 kept exactly; written only
  after `executeSolBuy` confirms). EVM recents in holdings.ts stay EVM-only (they feed the balanceOf probe).
- Local live checks: Node's fetch ignores HTTPS_PROXY here; use `NODE_USE_ENV_PROXY=1`.

## x402 patterns
- **Q Signals (client pays, `app/pages/lab/qpay.ts`):** Quotient 403s datacenter IPs, so the browser calls it directly;
  never build a worker relay. x402 v2 wire: challenge in the `payment-required` header, EIP-3009 typed data, retry with
  `PAYMENT-SIGNATURE` (not `X-PAYMENT`), UTF-8-safe base64. Guards pinned to Base USDC + Quotient's payTo, cap $0.05.
  PRO-gated, explicit load, 15-min cache. Shaper `qshape.ts` mirrors lab-api `quotientSignals`.
  Every failed pull says whether money moved (`app/lib/qpayNote.mjs`): before the signature or a 402 = nothing paid;
  signed then lost = may still settle.
- **MiroShark sims (server pays, `payGuards.mjs`; the card names the credit's fate, `app/lib/simOutcome.mjs`):** our hot wallet signs ONLY Base USDC "exact" to MiroShark's pinned
  receiver for ≤ the credit price; anything else fails closed and refunds. One payment tx buys one product. Credit + cap
  are taken under the lock before paying. Don't delete the pin to "fix" a run.

## Orderly data limits
- **One coin's price + funding = `quotes` on `/intel/mispriced`** (borst 2026-12-23, rules `app/lib/marketQuotes.mjs`, reads
  `workers/nexus-lab-api/marketFunding.mjs`, tested): every listed market, never the board's `markets` (a ranked list with a $50k OI floor: 47 of 61
  coins read "Unread" through it). Annualized from the market's OWN funding period (8 / 4 / 1 h), null when the period is unread. The coin panel, strip,
  Watching list, market alerts, Ask Nexus and the Read use it. A stretch = outside its own p25–p75 AND ≥ 12%/yr; an unread range is said, never
  "within" and never "not stretched". The board itself (Crowd fee) still annualizes every market at 8 h.
- **10 req/s per IP** on public endpoints (shared Cloudflare egress). Fan-outs use `mapLimit` (≤3 in flight, ≥250 ms
  apart); reads use `orderlyGet` (retries 429 + HTML challenge with backoff, logs, throws `OrderlyError`). Brain and exec
  use the same helper. Never a bare `Promise.all` over markets.
- **No 4H candles** (`/tv/history` 240 = `no_data`): build them from 1H with `app/lib/fourHourBars.mjs`.
- **Funding periods differ** (borst 2026-12-23): most markets charge every 8h, HYPE and ~58 more every 4h or 1h. The Crowd fee board,
  `/signals` and the market table (so the Hero Table's flags and the Flow Map too; a "4h" / "1h" tag says it) scale each rate by its OWN period (`eightHourRate`, funding.mjs; `fundingPeriods`, marketFunding.mjs) before the 12%/yr line; an unknown
  period = left out / null, never 8h.
- Challenge bursts: `/intel/mispriced` serves its last good board ≤2h old as `stale:true` from its own key
  (`intel:mispriced:lastgood`); don't lengthen `intel:mispriced:v1` (house calls use it as the entry).

## Wallet X-Ray (`/analyze`, rules in `app/lib/xrayGrade.mjs`)
- **Counted in closed positions** (borst 2026-12-26, `app/lib/hlPositions.mjs`, tested): one coin from flat back to flat (or flipped) = 1,
  however many pieces it closed in. It used to count every closing fill (one wallet: 4,762 "trades" = 7 positions). The page, compare,
  share card and Ask Nexus read one `xraySummary`. Each fill's own size before it (`startPosition`, the tape's 10th value) decides, never the
  order of fills in a millisecond; older rows get it from one re-read on a view. A close with no known size is left out and counted
  (`countNote`), never guessed. Money booked on a position still open is said apart and can only lock a copy. Spot fills don't count. Say
  "closed positions", never "trades" (`unit="position"` on the shared analytics; the Lab keeps "trades").
- **"Is it luck?"** (borst 2026-12-26, `app/lib/xrayLuck.mjs`, tested; `LuckCard.tsx` only draws it): one trading week = one bet. A week's result = the change in
  Hyperliquid's own `perpAllTime.pnlHistory` (open trades, fees, funding in; deposits and withdrawals out), never the change in account value. Points come a week or two apart: a
  result is ONE point to the next 6.5+ days on, so a two-week one counts once. Floor `LUCK_MIN_WEEKS` 30 results, + `LUCK_MIN_OPEN_DAYS` 30 separate days opened on when the whole
  tape is visible (cut short or unread = not asked, said). Coin flips of the same sizes (fixed seed), again with Bitcoin's move taken out, the WEAKER shown; ≤ 1 in 100 = "Hard to call
  luck". The unfinished week is in the money, not in the count. Bitcoin's prices unread = "Couldn't check", never a pass. Orderly has no weekly history = "Too few weeks to tell".
  It feeds nothing: the copy lock, the windows, the share card and Ask Nexus don't read it.
- Windows 24H/7D/30D/ALL with minimums 5/10/20/20 closed positions (else ACCRUING). Every COPY goes through `edgeGate` (30D net > 0 and
  PF > 1, or a ≥20-day watched record; any negative graded evidence vetoes). Never estimate Orderly leverage/liq.
  **A partial 30D is not a 30-day record** (2026-11-21): when the HL tape reaches back < 30 days (`hl30CoveredDays`,
  passed by the page, the compare and `xraySummary`), a positive 30D isn't evidence (a 17k-trade bot cleared the gate on
  5 days); a negative one still vetoes.
- **The page (borst 2026-11-21):** the box takes a 0x address or an ENS name (`app/lib/xrayInput.mjs parseWalletInput`;
  resolved on mainnet in the browser, `app/pages/analyze/ens.ts`, viem loaded on demand, public RPCs); the page always
  grades the RESOLVED address and prints "name → 0x…"; links carry `?address=` (+ `name=`); `?name=` alone resolves
  first (⌘K "vitalik.eth" → X-Ray). Empty page (`XrayExtras.tsx XrayHome`): recent X-rays on this device
  (`nx_xray_recent_v1`, ≤ 8), starred wallets, the Smart Money board via `sortWallets`, what an X-Ray reads. Compare
  (`?vs=`, `XrayCompare`, rules `app/lib/xrayCompare.mjs`): the same windows, watched record, lifetime (context only),
  open count and copy gate side by side; no winner, unread never 0. Each run has an id: a slower earlier read never
  writes over a later wallet; back/forward follow the URL; a malformed `?address=` says so.
- **Big records** (`app/lib/chartThin.mjs`): PnlChart thins to ≤ 800 points (each stretch's low + high kept), PnlBars
  sums consecutive trades into ≤ 400 bars labelled by trade range; min/max via `extent`, never a spread. 17k bars froze
  the tab. Grades and totals still use every trade.
- Hyperliquid: read every perp dex (`perpDexs`), and HL serves only the latest 10k fills, so we collect forward
  (`GET /xray/hltape`, `hlTape.mjs`; gaps disclosed via `completeFrom`). Share card + copilot use the same grade.
- **Smart Money, visual-first** (borst 2026-11-21, rules `app/lib/smartLayout.mjs`, tested): a strip (wallets by venue,
  one mark per wallet coloured by STAGE in ink, `STRIP_LINE`) → THE WALLETS sorted by stage, then graded days watched
  (`sortWallets`), never by the score alone → shovel line → "where tracked traders agree" (one line) → feed → "More"
  (TIER CHANGES + a link to the Crowd fee board). The Consistency Score (`xrayTrack`) is never shown alone: a dot on a 0–100 rail with the 40 / 65 bars as
  ticks + the facts it's made of (`recordFacts`) + `SCORE_LINE` ("not a graded edge"). Building records fold behind a
  tap only while some wallet is scored (`walletLists`; none scored = the building list is the board + `NONE_SCORED_LINE`).
  **The ⚡ copy goes through `edgeGate`** like /analyze (it bypassed it before 2026-11-21): the dialog shows Clears /
  Locked + "Open its X-Ray →", the button is disabled and the click gated. The overlays render into `document.body`
  (`createPortal`): the Lab tab's `.nx-fade-in` wrapper keeps a transform, which pinned fixed overlays to the tab.
- **A failed wallet read is never "flat"** (borst 2026-12-22, `workers/nexus-lab-api/smartBoardReads.mjs`, tested): the board
  build (cron + `/smart/board`, one `buildBoard`) reads each source fresh (one retry), else carries its last good reading ≤
  `CARRY_MAX_MS` 3h (`carriedFrom`, LAB_STORE `sm:board:lastgood:v1`, never renewing its own age), else names it in `unread`:
  then NO `sm:consensus` / `sm:hist` row that hour, and the board is cached 60 s. An empty Orderly ranking or an HL reply
  without a position list = a failed read. Only a freshly read ranking feeds the OPEN/CLOSE diff (`sm:ord:events`, the wallet
  alerts). An unreadable `sm:watch` never swaps in the static seed. Rows carry `carried: n` when any wallet was.
- **Tracked Record sweep** (`sweepTrackedXray`, 12h cron; fixed 2026-11-21, `xraySnapshot.test.mjs`): one wallet at a
  time, starts ≥ 1 s apart (the 6-wide batches fired 48 indexer reads at once; live records had 3 snapshots in 44 days);
  a PARTIAL read (any broker unread) is never stored (it understated realized and booked the gap as P&L), retried once
  after 2 s; the log line counts `partial`.
  **Its heartbeat** (borst 2026-12-22, `workers/nexus-lab-api/xraySweepHealth.mjs`, tested): job `xraysweep` is stamped only
  when at most half the wallets failed on each venue (late past 26h = an owner alert); 5 wallets in a row with every venue
  unread = the sweep stops. `xray:sweep:last` keeps the counts + each wallet failing in a row; 4 in a row = named in the
  digest's "Needs you". An unread wallet never reads as "no markets".
- **Market makers don't vote** (borst 2027-01-01, rules `app/lib/smartMakers.mjs`, records `workers/nexus-lab-api/smartMakers.mjs`, tested): a tracked wallet in `MAKER_MIN_MARKETS` 15+ markets at once stays on the
  board, tagged, and isn't counted where a screen, alert, card, Ask Nexus or a new call's `publishLens` says where the top wallets lean. Orderly counts come from the hourly full position list (`onPositions`,
  orderlyCrowd.mjs; the ranking shows only a wallet's top few). **Two lists, never mixed (test-pinned):** `sm:consensus` + `sm:hist:{COIN}` still count EVERY wallet, for the strategies, their grades and the agents' own
  filter; `sm:consensus:counted:v1` is the screens' and is what `GET /smart/consensus` serves. Makers unread (> 24h) = 503 / "unread", never the unfiltered count. A changed rule = a new `MAKER_RULE`, or every alert fires.
- **Flat is not negative, days are not dollars** (borst 2026-12-22): a scored record at $0 is stage `FLAT` (same sort
  rank as net negative). The facts line names green · red · flat graded days, and `gapNet` (realized booked between
  reads too far apart to grade) on its own: a wallet once read "0 of 9 days green" beside +$469K. /proof's header tiles
  were `statusTiles` until 2026-12-22 (Cleared · Leads · Still testing · Judged FAIL, never overlapping; locks are a note; unread = "—").
- **A tier needs watched profit** (borst 2026-12-22): `xrayTrack` gives a tier only when `netRealized` > 0 AND
  `netWatched` (the graded windows' sum) > 0; money booked between reads too far apart to grade counts toward neither.
  No dollar minimum. The watched path of `edgeGate` needs both too; the 30-day fill record stays its own unlock. Positive
  total with nothing net on watched days = stage `GAPS` ("No tier: gains between reads"). The card shows Watched days ·
  Between reads · Since first read (`moneyRows`). Stored tiers carry the rule stamp `w1:`: an older one that doesn't rise
  is re-seeded with no event. A future tier-rule change bumps the stamp.
- **Hyperliquid watched record** (borst 2026-11-21, rules `app/lib/hlRecord.mjs`, tests `hlRecord.test.mjs` +
  `xraySnapshot.test.mjs`): the same sweep syncs each board HL wallet's fill tape (+ any watched wallet we hold a tape
  for; ≤ 30, ≥ 6 s apart) and stores `xray:hlhist:{addr}`: realized = closed P&L net of fees on the tape since the
  record's FIRST row (its `anchor`; fills before it never count, forward only). Never stored: no tape, a tape not synced
  in the last 5 min, or one complete only from after the anchor (`refused`). Graded by the same `xrayTrack`.
  `/smart/xray/tracked` and `/smart/xray/history` use the Orderly record once it has 2 rows, else the HL one (`venue`);
  tier events keep one tier per record (`xray:tier:hl:{addr}`).

## Token + tokenomics
- $NEXUS = a meme token with cosmetic/access perks only (tiers OPERATOR 50M / ARCHITECT 100M / ORACLE 250M,
  `useNexusTier.ts`). Holders-only theses stay out of `/feed`.
- Treasury: discretionary buys, held not burned, disclosed after the fact (`docs/treasury-buyback-policy.md`). No
  automated or marketed fee→buyback→burn, no revenue share/yield. Keep a strong free tier. Seasons plan in
  `docs/nexus-seasons.md`.

## Farcaster mini app — PARKED
`/mini` is parked (borst): don't work on it, audit it or pitch it until he says so. History has its gotchas (manifest
limits, EIP-712 verifyingContract: registration = the all-C sentinel, withdraw = `0x6F7a…D203` in the body).

## Perp page (SDK widgets)
- **SDK = 3.5.0** (all `@orderly.network/*` aligned; `trading-points` stays 2.0.2). Since 3.3 every SDK feature is ON
  unless explicitly false: **Orderly Predict is OFF** via `features={ORDERLY_FEATURES}` (`app/lib/orderlyFeatures.mjs`,
  test-pinned). Orderly sunset Predict 2026-12-25: 3.5.0 hard-codes `useFeatureEnabled("prediction")` false (the flag is
  @deprecated, kept; the test fails if a later SDK drops the hard-code). `@orderly.network/prediction` is still a
  transitive dep. We never built a Predict screen; `/predict` + `/prediction` 301 to `/perp` (`_redirects`, the only
  permanent redirects, pinned by appRoutes.test.mjs). **Skipped (borst, 2026-11-06): don't pitch or build it.** Read then: BTC 5-min binary rounds, ~1.5% taker
  fee (builder keeps user rate − tier base), US block is the front end's job, settlement can be recorded by hand, likely
  conflicts with Google Play's binary-options rule (our Android app is the live site). After any SDK bump re-check the
  `Transfer.DepositAndWithdraw` injectable (Other chains tab), the build's amplitude/trim guards, and `features` defaults.
- **A market with no trade in 24h never prints $0.00** (borst 2026-12-31, `app/lib/quietMarkets.mjs`, tested): Orderly sends open 0 / close 0 for it, and the SDK printed that. It shows its mark and "--" for
  the change, stays in the full list and in search, and is left out of the New listings card. Two yarn patches (`hooks`, `markets-core`) call the global main.tsx installs; an SDK bump must re-make them.
- **Simple | Pro** (borst 2026-12-23, the /perp redesign; tests `tradeMode`, `candleChart`, `simpleTrade`, `simpleTicket`, `openOrders`): the
  device's pick is `nx_trade_mode_v1`, **Simple is what a device opens on until it taps Pro on the switch** (`setTradeMode(…, false)` = sent
  there for one job, never remembered). `Symbol.tsx` picks `ProView` (Orderly's page
  + the LAB / read / risk strips, which left Layout.tsx) or `SimpleView`; each is its own chunk (`pages/perp/views.ts`, one loader for
  lazy() and the boot preload), so Simple never downloads Orderly's trading page: nothing under Simple may import
  `@orderly.network/trading`, `ui-*` (but `ui-connector`, the connect button) or `markets` (test-pinned). The time-stop reminder brings the whole Bracket Ticket with it, so both views load it through `TimeStopSlot`, only once an account is
  connected. "Can this account trade" = `tradingOn` (simpleTrade.mjs), never `status >= 5`: a QR-linked phone is −1. In every gate `/perp` = Simple and
  `/perp pro` = Pro: the bundle budget, the CLS targets, viewport360 (`checkSimplePhone`, `checkSimpleDesktop`).
  Simple = one header row (coin, mark, 24h, switch) · 1m / 5m / 15m / 1h / 4h / 1D / 1W (opens on 15m) · our SVG candles · ticket · positions · open orders · `Read ETH →`. Nothing
  is stacked above the chart. **From 1024px** (`.nx-simple` grid, index.css): chart and ticket are two panels side by side, positions under the chart,
  the ticket stays in view while they scroll; the window alone sets the chart's height, so nothing the ticket does moves it. Below 1024px, one column.
  TradingView's footer credit is hidden there (`nx-tv-credit`): these candles are ours. **What only Pro can do:**
  opening isolated margin, TWAP, share cards. Copy that sends people to one of those says "in Pro".
  **The ticket** (rules `app/lib/simpleTicket.mjs`; `useSimpleOrders.ts` is the only file that sends): Market | Limit, size = the
  position's VALUE, 25 / 50 / 75 / Max from Orderly's own max-size maths at the leverage picked, one TP / SL row, est. liquidation + fee.
  Two taps place (one if Pro's "Order confirmation" is off; the slippage cap is Pro's setting too, 1% default). The second tap sends
  exactly the order the button names and lapses after 8 s or on any change. Any unread or stale source = no order (`waitingFor`). Leverage
  changes nothing until an order is placed. Cross margin only: an isolated market goes to Pro. TP / SL rides inside the entry as one
  Orderly BRACKET, never a second call. **A lost reply is looked up by our own `client_order_id`, never re-sent and never called "nothing
  placed"**; a 5xx is a lost reply (`orderReply.mjs`, shared with the Bracket Ticket). The result prints ABOVE the button (under it, the
  phone's bottom bar covers it). Close = 1 tap, whole position, market, reduce only, no slippage cap, as Pro. Cancel = 1 tap; an exit is
  named "TP / SL", never as an entry. Account status −1 (a phone linked by QR) can trade (`tradingOn`).
  **A stop on an open position** (borst 2026-12-23; card rules `app/lib/simpleStop.mjs`, box + run `simpleStopRun.mjs`, `StopBox.tsx` loaded on the first
  tap, tested `simpleStop.test.mjs`): each position card has Set a stop / Move stop and, when it can rest right now and beats the stop there, Breakeven.
  **Breakeven = the price that pays back BOTH taker fees, never the entry** (slippage and funding aren't in it). Right before sending, what rests at Orderly is
  read again: a stop that covers the position is EDITED in place (`PUT /v1/algo/order`, its take profit untouched), else ONE position stop is placed; unread =
  nothing sent. "Set" is said only once Orderly's list shows it there. A stop with a limit price, or one that fired = Pro.
  A leg that was switched off keeps its price at Orderly and is NOT an exit (`restingExit`, riskDesk.mjs). No automatic breakeven: Orderly has none, and a tab can't promise one.
  **A take profit on an open position** (borst 2026-12-23; same files, same box: `StopBox exit="tp"`, `profitCard`, `profitBox`, `runRemove`, tested
  `simpleProfit.test.mjs`): Take profit / Move TP, chips +2 / 5 / 10% of the PRICE from your ENTRY (one already passed is off), Remove = 1 tap. **Orderly keeps
  ONE position TP / SL a position, and an edit can't add a leg that isn't there.** So an exit with no leg to move goes in as an order of its own BESIDE what
  rests: a take profit sized (`TP_SL`, the position slot stays free for a stop; but the position slot when the stop is itself sized, since the SDK hands the card
  only the newest sized order), a stop sized when a take profit holds the slot. No take profit action cancels, edits or replaces a stop (1,500 seeded boards).
  Remove cancels the order only when nothing else is armed in it, else switches that one leg off. A sized exit doesn't grow with the position: said when set.
  Not known from here: whether Orderly drops a sized exit by itself once the position is closed.
  **A trailing stop on an open position** (borst 2026-12-24; Orderly's own `TRAILING_STOP`, so it works with the page closed; read in `app/lib/trailStop.mjs`,
  box + run in the same `simpleStop.mjs` / `simpleStopRun.mjs` / `StopBox exit="trail"`, tested `trailStop.test.mjs`): Trail / Move trail, a distance in % (0.1 to 5,
  Orderly's limits) or $, chips 1 / 2 / 3 / 5%, the price it starts at + the P&L there after fees, that level dotted on the chart. It starts at once (no start
  price: Pro has that), closes the whole position at market on the mark, reduce only. A move EDITS the one resting (`PUT`, re-sized if it no longer covers the
  position); an edit can't switch % ↔ $, so the unit is locked until it's removed. A move that would sit past the price now = blocked ("Too tight right now"). It never
  touches a fixed stop: both rest, whichever is hit first closes. **A trailing stop that covers the position IS a stop on every screen** (`positionRisk(row, { orders })`, orders from
  `useTrailingStops`; without them a trailed position reads "no stop"). Its level = the better of Orderly's `extreme_price` and the live mark: pass the mark wherever it is printed.
  Not known from here: whether an edit keeps the recorded high / low, and whether Orderly drops it once the position is closed.
  **Leverage is typed or tapped** (borst 2026-12-23, `leverageBox`): whole numbers, 1 to the market's own max (1 ÷ `base_imr`; 10× on most), printed
  beside the box. Over it = set to the max, said (the box keeps the typed text until it loses focus:
  clamped while typing, a 25 typed after a 100 became 10025 and sent 100×); a fraction rounds down, said; blank = no order, never the account's behind an empty box.
  A coin Orderly has no leverage for starts at 1× (as Pro), and the order sets it.
  **Ticket layout** (borst 2026-12-23): every control in the ticket + the candle sizes has a 44px tap area on a phone (`::after`, no added height: the main
  button must stay above the bottom bar at 360×800). Above the button (2026-12-25): `facts` = Avail · Margin · Est. liq · Fee, each once,
  shown at all times with an account (dashes before a size, so the button stays put) and in the preview only once there is a size; under them `note` = a day of funding, or what the order closes. No wallet = no Positions block. "Confirm Long / Short" wears the side's colour.
  **A link that names no side opens with neither picked** (borst 2027-01-01, `simpleTicket` with `side: null`, tested): Boards, Macro, the coin panel, Q Signals, /intel: any `src=` or
  `view=simple` link without `side=` (`openingSide`, quickTicket.mjs). No order, no exits, no chart lines until Long or Short is tapped. Long is picked only on a plain visit and from
  /markets, whose Trade names it. A board's filter never picks a side (`boardTradeHref`).
  **Quick trade** (borst 2026-12-23): TP +2 / 5 / 10% and SL −1 / 2 / 5% chips = a move of the PRICE from the entry, never of the margin. A tapped one
  follows the price until the order is armed, then stays (`armed`); typing takes over. The $ beside each = after the fee in and the taker fee out.
  Limit opens on today's mark every time; its button is **Mid** only while a live `<symbol>@bbo` pair is in (`useBestPrices`, `midPrice`: never
  rounded across the spread), else it says **Mark**. Avail = the SDK's free collateral, only once the balance is read. **No wallet = a preview**
  (`preview`): 2×, `ASSUMED_TAKER_BPS`, an account holding only this trade's margin, said under the button; it never has a plan, so nothing can be sent.
  **Funding** (`app/lib/fundingLine.mjs`, tested) = one line on the ticket and the position card, "Funding: you pay about $0.40 a day": the rate from
  the 5 s `/futures` rows (the SDK's store is read once a page load), the period the market's own (8, 4 or 1 h). Unread = "Funding —".
  **The line under the chart** (borst 2026-12-25, `marketStats`): 24h vol · OI · funding per 8h, the Lab boards' unit whatever the market's own schedule, + the time to its next payment.
  **Full screen** = our own layer (`.nx-chart-full`; an iPhone has no full screen for part of a page), closed by its × or Esc, everything behind it hidden. The volume bars are a
  muted up / down backdrop put on in candleChart.mjs: `fourHourBars.mjs` is shared with the graders and stays prices only. Unread volume = "—", never 0.
  The Lab's risk panel and Pro's risk line read the same rows (`useRiskDesk(useLiveRows())`).
  **Moving the chart** (borst 2026-12-30; `candleEngine.ts`, `chartView.mjs`, tested; `useCandles.ts`): TradingView Lightweight Charts v5 draws it and owns the gestures, in its own chunk (never
  import `lightweight-charts` anywhere else, or /perp's first load pays for it). Its corner logo is the licence's link to TradingView: keep it. Up / down over the plot scrolls the page until the
  price axis is set by hand; then it moves the candles and Auto (or two taps on the axis) gives the page back. **The library ignores a finger on the price axis while `vertTouchDrag` is off**, so the
  engine turns it on as a touch lands there. Axis = `touch-action: none` always, in CSS. A held finger reads candles, two fingers zoom, two taps reset, → returns to live. Mouse: drag, double click,
  Ctrl / ⌘ + wheel (plain wheel in full screen). O / H / L / C / Vol is one line over the plot. 500 candles first, 900 more a page near the left edge.
  **The candles are Orderly's bars exactly as sent**, re-read every 15 s; the dashed line is the live mark. Never carry the newest bar
  with `/futures` `24h_close`: it lags (47,000 vs a 47,215 bar) and draws a move that never happened. Hours = the viewer's zone, 4h and
  daily = UTC days. **Your levels are drawn on them** (borst 2026-12-23, `app/lib/chartLines.mjs`, tested): entry, liquidation (amber), resting orders
  and their TP / SL, and the ticket's own limit / TP / SL while typed (dotted). Labels sit left on their line; one that would flatten the candles
  (`LINE_STRETCH` 1.8) waits at the edge with an arrow. Only levels that already exist on the page, never a suggested one. Nothing to trade with =
  the button is Deposit; a size over the max prints no liquidation price; an unlisted link goes to the coin's real market or says so.
  **A sized TP / SL covering the whole position IS its stop** (`positionRisk`, riskDesk.mjs, every screen): Simple's own exits carry a size, and read
  as "part of the position" before; more than one resting = "several", never "no stop". The coin's name is never the part of the header that gets cut ("-PERP" goes first). Sides in ink; green / red = price
  moves and P&L. Unread, reading, not enabled and flat are four different lines, never "no positions".
- **An account has two fee sets** (borst 2026-12-26, `app/lib/marketFees.mjs`, tested): crypto (`futures_*_fee_rate`) and RWA (`rwa_*_fee_rate`), both bps on `/v1/client/info`.
  `marketFees(info, symbol, useRwaSymbolsInfoStore())` is the ONE place a rate is picked (Simple's ticket, position cards + Breakeven, the Bracket Ticket): RWA = the market is on Orderly's own
  `/v1/public/rwa/info`, never a list of ours; no RWA rate = the crypto one; list unread = the higher of the two. No other app file may read those fields (test-pinned).
- **Perps | Spot in the Trade tab** (borst 2026-12-24, `app/lib/tradeDesk.mjs`, `TradeDeskSwitch.tsx`, tested): the phone dock's Trade tab holds both
  desks and opens straight on the device's own pick ("Perps first" / "Spot first", `nx_trade_desk_v1`, set only by its button; switching desks never
  changes it). `/token` lights the Trade tab. The switch sits top right and adds NO row to Trade: on a phone Simple | Pro moved beside the candle
  sizes, because a row put the order button under the dock at 360×800 (viewport360 now fails on that). Nothing is drawn from 1024px.
  **Phone and tablet Simple is its own layout** (borst 2026-12-28, back to e807e54 after #1088 to #1096): one header row, no "Perps first" row or LAB strip on
  top, the fold = screen minus the dock. #1088's fuller ticket (order preview, account rows, taller chart) is from 1024px only (`useWide` in SimpleTicket.tsx).
  On a visible height under ~767px the chart shrinks
  (269 down to 220px) so the line under the main button stays above the dock (viewport360 checks 720 to 800). Don't line it up with Spot's card by stacking phone overrides.
  **Spot under 1024px** (borst 2026-12-28): one top row in Simple's header place and height (title left, `Perps | Spot` right, the pill at the same
  coordinates on both desks), no LAB strip, "Perps first" under the swap card, the card's edges on the header row's 12px, the shared dock fade. **On a phone the card
  ends 10px above the dock, exactly where Simple's ticket does** (`.nx-spot-first`, a `min-height` around holdings + card, so holdings use up its spare room and a taller
  form just grows): the controls take the spare height up to a cap, then auto margins split the rest evenly. Markets starts at the fold. No spacer. A coin with no spot pool keeps its short card. A new row in the
  card joins that set, or one gap opens up. Tablets and desktop: as tall as its content. Gate: viewport360 `checkSpotPhone`.
- **Pro on a laptop** (borst 2026-12-23, `.yarn/patches/@orderly.network-trading-*`, two numbers in Orderly's desktop layout): its 1,440px page floor
  is gone and the chart may narrow to 440px (was 540), so the order form fits from 1280px, with a scrollbar and with dragged columns; 1,500px and up
  is unchanged. An SDK bump must re-make the patch: viewport360 fails if a column or a control in the form is cut at 1280 or 1440 (`checkProDesktop`).
- `TradingPage`/`MarketsHomePage` are black boxes: only their props. `disableFeatures={["orderBook"]}` (string literal;
  `key` the page on toggle). Restyle scaffold regions via `classNames={{…}}` + CSS with `!important`.
- **New-wallet setup, cold-phone audit fixes (2026-12-19):** (1) Orderly's connect dialog turns EVERY failed Create
  account / Enable trading into "Something went wrong" (ui-connector `paseErrorMsg` drops the reason).
  `AccountSetupErrors.tsx` (mounted in OrderlyProvider, rules `app/lib/accountSetupError.mjs`) wraps the account
  singleton's `createAccount` / `createOrderlyKey` once and toasts Orderly's OWN `res.message` (network failures named,
  wallet refusals left to the SDK), keeping the last one in `nx_last_setup_error_v1` (step, reason, connector, chain;
  no signature or key). (2) `connector.expired` ("Your previous access has expired", printed for brand-new wallets) and
  `connector.somethingWentWrong` are overridden in `public/locales/extend/en.json`. (3) `AccountSetupBar.tsx` tops the
  Trade page (rules `app/lib/accountSetupBar.mjs`): a connected wallet that can't trade gets its state in words + ONE
  step from Orderly's status: Create account (NotSignedIn) → Enable trading (SignedIn / DisabledTrading) → Deposit
  (EnableTrading AND USDC holding READ as 0; unread never counts). Opens Orderly's dialogs by registered id. (4) **Solana on a phone** (borst
  2026-12-25, rules `app/lib/solanaMobile.mjs`, tested; replaced the 2026-12-18 gate and its floating notice): inside Phantom's browser Phantom is the
  normal tile; in any other phone browser the tile reads "Open in Phantom" and opens THIS page there, straight from the tap. **Mobile Wallet Adapter is
  offered on PR previews only** (`isPreviewHost`) until it has connected and enabled trading on a real phone; the Solana library adds its own copy on Android
  when our list has none, so it is hidden by name too. `MwaPanel` + `mwaTrace.mjs` (previews only) name the step it stops on and ask for a new tap when the
  last one went stale (Android opens a wallet app only within seconds of a tap, for signing too); both go once that is settled. **The library's own boxes were dead under
  Orderly's open dialog** (it sets `pointer-events: none` on the body; `watchMwaBoxes`): anything drawn beside that dialog needs `takesTaps`. **Orderly's connector called a
  Solana connect cancelled when approval took over about half a second**: our patch waits for the wallet (`nxSolanaKey`).
  **Why a Solana wallet didn't connect** (`app/lib/solanaConnectError.mjs`, tested): Orderly said "Please switch to a wallet with Solana address." both for an account
  with none and for a wallet the page can't see; each has its own line now, naming the wallet. Phantom is found by its own registration, then `window.phantom.solana`, and
  the shared `window.solana` only when both are missing.
  `.yarn/patches/@orderly.network-wallet-connector-privy-*.patch` carries all four; an SDK bump must re-make it (test-pinned). (5) `/spot` → `/token` 301. (6) WooFi
  opens with `initialLineChartVisible: false` + a disconnected line ("0.0000 is a placeholder").
- PnL posters (`public/pnl/poster_bg_*.png`): keep the left side dark/empty (Orderly overlays text + QR there).
- **Neutral structure on the trade view** (borst 2026-12-11, rules `app/lib/chartTheme.mjs`, tested
  `chartTheme.test.mjs`): every STRUCTURAL colour on the perp page is a true neutral (R = G = B): Orderly's
  `--oui-color-base-*` / fill / gradient-secondary / gradient-neutral triplets in `app/styles/theme.css` (same luminance
  as before, the old `R R R+6` cast removed), the TradingView pane / grid / separator / scale text via `CHART_OVERRIDES`,
  the chart iframe's `--tv-color-*` variables in `public/tradingview/chart.css` (ONE block, pinned equal to `TV_CSS_VARS`;
  the old second block set a purple `#16141c`) and `chartBG` (`#0a0a0a`, also in public/config.js). Green / red ONLY for
  price action: candles, dimmed volume (`CHART_STUDIES_OVERRIDES`), in-chart buy / sell, P&L. config.tsx merges
  `CHART_COLOR_CONFIG` LAST so the SDK's slate defaults never return. `tools/check-palette.mjs` reads these four files too
  (`NEUTRAL_FILES`, no baseline: any tinted structural colour fails).

## Session & CI Polling
- After opening a PR, stop immediately. Do not subscribe to GitHub PR notifications, poll CI, wait on deploys, or
  schedule check-in / wakeup tasks unless explicitly asked. The user will check CI and merge.

## Testing + checks
- `node tools/run-tests.mjs` (= `yarn test`) runs every `*.test.mjs` under app/ tools/ workers/ and gates PRs and the
  deploy. Worker tests need `npm ci` in nexus-lab-api, nexus-agent-exec, nexus-carry-engine. Don't hand-roll a `find`
  (it picks up vendored node_modules tests).
- PR checks: `tsc --noEmit` (keep it at 0), lint (`tools/check-lint.mjs`, baseline 0: clickable divs use `role` +
  `tabIndex` + `pressKey()`, modals `useEscapeKey()`, caught errors `errText(e)`, ’ not ' in JSX copy), palette
  (`tools/check-palette.mjs`), text contrast (`tools/check-ink.mjs`), button style (`tools/check-ui.mjs`).
- Pure logic lives in `.mjs` modules the workers import, so tests cover deployed code. **Tests never touch the real
  network**: inject fetch.
- New app route = two lines in `public/_redirects` (`appRoutes.test.mjs`); unknown paths 404 via `404.html`; the call
  permalink Function fails open on anything but a 404.
- **Page meta** (2026-11-12): `app/lib/routeMeta.mjs` = ONE title/description per indexed route (/proof /lab /feed /arena
  /analyze /token /intel). `functions/<route>/index.js` writes it into the HTML head (`gateRoutePage`, seoGate.mjs, the call
  pages' `injectCallMeta`; fail open) for crawlers + X/Telegram previews; the tab title = the route's `<PageMeta route=… />` (main.tsx, Helmet).
  `public/sitemap.xml` is generated from it (test-pinned); robots.txt points at it. A new indexed route = all four.
  /proof's Function also swaps the boot screen for a static header from `GET /calls/pulse` (`gateProofPage` →
  `app/lib/proofSnapshot.mjs`, 60 s edge cache): the served headline (null = the no-claim default), paper COUNT, the bar
  line (`PROOF_BAR_LINE`, one copy with FeaturedLead), people and engines apart. Unreadable pulse = boot screen, fail open.
  /analyze's Function swaps it for the X-Ray frame (`gateAnalyzePage` → `app/lib/xraySnapshot.mjs`, no fetch): the header
  (`XRAY_TITLE` etc., one copy with the page) + for `?address=0x…` that wallet and an "Analyzing…" block over empty
  placeholders. It claims nothing about the wallet (no grade, no money); only a well-formed 0x address is echoed.
  **Share previews hardened (borst 2026-12-11, `app/lib/shareMeta.test.mjs`):** index.html carries ONE set of og / twitter tags and
  never says "anchored on Arbitrum" (anchoring is OFF); `/proof`'s card URL carries the UTC day (`dailyImage`, `?v=YYYY-MM-DD`: the
  record card shows that day's counts and X keeps a card by its URL), as does the paper run's. A read's autopsy has its own Function
  (`functions/proof/paper/[axis]/autopsy.js`, `gateAutopsyPage` / `autopsyMeta`): the page's own title, the recorded verdict as a fact
  + `AUTOPSY_NOTE` ("a description, not a result"), a real 404 + noindex with no autopsy yet, fail open. In route mode `PageMeta` adds only
  the tab title (the Function already wrote description + og; Helmet appends, so a second og:title would duplicate / conflict
  under /proof/paper/*). App.tsx's Helmet emits no og / twitter.
  **Link cards for the timeline and the graveyard** (borst 2026-12-12, `app/lib/proofLinkCards.test.mjs`): `/proof/timeline` and
  `/proof/graveyard` each carry their own title, description and the dated record card (`PROOF_SUBPAGES` in routeMeta.mjs, read
  by `routeMetaFor` and `gateRoutePage`; Functions `functions/proof/timeline.js` + `graveyard.js`; the pages' `PageMeta route=…` adds
  only the tab title). They are sub-pages of /proof, so they are NOT in `ROUTE_META` or the sitemap.
  **Words that name a retired concept** (2026-12-12 sweep): a verified on-chain record link reads "On-chain record" (never
  "Anchored on Arbitrum"; anchoring is OFF), the Agent tab's REGISTERED_READ blurb points to the Proof tab (no "Strategy Shelf"), the
  Pro data-API line says "public leaderboard", the copilot's agents tool says "hash-chained ledger (not anchored on-chain)".
- **lab-api route inventory** (borst 2026-12-06, before index.js is split one area per PR, read-only public routes first,
  money + auth last): `tools/routes/routeInventory.mjs` pins every route condition line (`parts[N] === "…"`) across the
  worker's source files in `tools/routes/routeInventory.json` and checks every exported `handle*` is called from another
  file (`routeInventory.test.mjs`). A pure move passes; a dropped or rewritten route fails until
  `node tools/routes/routeInventory.mjs --write` on purpose.
- **360px viewport gate** (borst 2026-12-18, locks in the #734–#756 mobile sweep; own workflow `.github/workflows/viewport-360.yml`,
  rules `tools/viewport/viewportRules.mjs`, tested): the BUILT app at 360×800 in headless Chromium on /lab /proof /intel
  /perp (Simple; `/perp pro` = the same page with Pro picked) /token (Spot; /spot is not a route) /portfolio /feed fails on `scrollWidth > clientWidth` (after load and scrolled
  to the bottom; the widest offenders are named), any `pageerror`, or any console error not in `BENIGN_CONSOLE`. OFFLINE:
  every non-local request + WebSocket is aborted, so the pages render their unread states and CI never depends on Orderly
  / og. Allowlist = abort noise + TradingView's ignored `unload` listener; a new entry needs a stated reason. Playwright is
  global (no lockfile change). Local: `yarn build && NODE_PATH=$(npm root -g) node tools/viewport/viewport360.mjs [routes] [--shots dir]`.
- **Late page chunk, connected wallet** (borst 2026-12-22, `tools/viewport/lateChunk.mjs`, a step of the 360px workflow): the
  page freeze seen on Settings was every route. A page's lazy chunk suspended past the wallet providers, so React rebuilt the
  uncommitted wallet tree in a loop (wagmi reconnects during render). `{props.children}` now has its own Suspense INSIDE
  `OrderlyAppProvider` (pinned by `app/lib/walletSuspense.test.mjs`); never move or drop it.
- `git add` new files and check `git status` before trusting a local build (CI builds a clean checkout).
- **Price-feed pill + watchdog** (borst 2026-12-11; watchdog 2026-12-19, rules `app/lib/priceFeedWatch.mjs`, hook
  `useAppResumeReconnect.ts`, tests `priceFeedWatch.test.mjs` + `pricePill.test.mjs`): Orderly's WS (net 3.5.0) emits only
  `status:change` and has no `getState` / `reconnect`; the old hook listened for `"message"`, so every resume read as
  stale and the pill fired on a healthy feed. Now ticks come from `ws.client.public`'s own `message` event (re-bound on
  `status:change`); every 2 s while visible, a socket silent past the server's 10 s ping (12 s) is closed with the SDK's
  code 3888 (it reopens + re-subscribes), a closed one reopened via `reconnectPublic` after 3 s, backoff 4 → 30 s. Hidden
  time never counts as quiet. The pill ("Live prices paused · tap to retry", the PRICE socket, never the wallet) shows
  only after 15 s quiet in view; after 10 s it folds into a quiet amber dot in the header (`PriceFeedDot.tsx`, left of
  the bell, `pausedView`) that stays until a price message arrives; a tap on either reconnects now + wakes the Lab feed.
  **Private socket too** (borst 2026-12-20): the same watchdog runs on `ws.client.private` (`reconnectPrivate`, own
  backoff; no pill for it). The Bracket Ticket trusts balance + positions only while `useWsStatus` is connected AND the
  private socket was heard within `ACCOUNT_FRESH_MS` 15 s (`accountFresh`, `feedTicks.privateAt`; never heard = stale,
  fail closed). The SDK runtime names are test-pinned against node_modules.
- **Crash screen** (`app/components/ErrorBoundary.tsx`, the routes' `errorElement`, pinned by `app/lib/errorScreen.test.mjs`):
  "This page hit an error." + "A screen error moves no money", Reload / Go home / Copy error details, the stack folded,
  every line wrapping; the stale-chunk self-heal ("Updating Nexus…") is unchanged.
- **Lab Quick Trade: RETIRED** (borst 2026-12-11, PR C): the Bracket Ticket is the Lab's ONE order path. QuickTrade.tsx,
  TradeChart.tsx and quickTradeRules.mjs are deleted (`quickTradeGuard.test.mjs` pins them gone); `MAX_BUFFER` 0.95 moved
  to bracketTicket.mjs. The rules it taught stay in the ticket: this market's leverage set first (a refusal stops the
  run), Orderly's own liquidation estimate, `success` read before saying "placed".

## Build + mobile load
- Minified build; `vendorChunk()` puts the entry's static node_modules graph in one `vendor` chunk (never a catch-all
  node_modules rule). `public/_headers` `/assets/*` needs `! Cache-Control`.
- `firstLoadTrims()` (vite.config.ts): sha256-only crypto shim, lodash-es for two importers, Amplitude autocapture
  stand-in (top-level client only). Importer allowlists, guarded by `tools/firstLoadTrims.test.mjs`. What's left is
  Orderly's SDK tree: no free trims remain.
- `amplitudeOptOut()` turns Orderly's Amplitude default tracking + IP off at build; the build fails if the SDK's init
  changes (`tools/amplitudeOptOut.test.mjs`).
- In cloud sessions don't `pkill` servers (it kills your shell). A build takes ~3 min and ~7 GB.
- **Phone first load, Phase 1** (borst 2026-12-16, benchmark `tools/perf/phoneLoad/`): every route waits behind the
  wallet connector (Privy, ~614 KB gzip) in `OrderlyProvider`'s Suspense. (1) The landing route's chunks start right after
  config.js, beside it: `ROUTE_LOADERS` in main.tsx = ONE `shareLoad` loader per lazy() route component AND the boot
  preload (`routeChunksFor`, `app/lib/routePreload.mjs`; a failed preload is dropped, lazy() retries fresh; test-pinned
  to main.tsx). (2) The copilot, coin drawer and LiveAlerts mount via `scheduleDeferredMount` (`app/lib/deferredMount.mjs`):
  after window `load` AND no `.nx-loading` spinner on screen AND idle (dynamic imports don't hold `load` back), cap 30 s,
  or at once on an intent event (`nexus:market` / `nexus:bracket` / `nexus:assistant-ask` / `-open`). An ask / open before
  the copilot mounts is parked (`catchAssistantIntents`) and replayed when it goes live (`assistantLive`); the drawer
  already takes a parked coin tap.
- **Phone first load, Phase 2: the wallet loads on demand** (borst 2026-12-16): Privy + wagmi + WalletConnect / AppKit +
  web3-onboard + the Solana adapters (~0.9 MB gzip) load on a logged-out visitor's first wallet action, not at boot.
  Who boots it as before = `walletAtBoot` (`app/lib/walletBoot.mjs`, tested + pinned to the installed SDKs): kill switch
  `VITE_LAZY_WALLET` in public/config.js not "true", unreadable storage, a returning session (`RETURNING_KEYS`: Orderly's
  stored address / wallet-info / link-device / oauth intent, Privy tokens, wagmi, Solana `walletName`, the MWA cache;
  `orderly:connectorKey` naming a connector; `wagmi.store` with a connection; a Privy cookie), a `privy_oauth_*` return,
  or a PHONE with an injected wallet (in-app wallet browsers). Decided once at OrderlyProvider's first render. Otherwise
  `DeferredPrivy` (`orderlyProvider/deferredWallet.tsx`) fills Orderly's `WalletConnectorContext` with a stand-in whose
  wallet reads `undefined`, NEVER null (Orderly's app provider disconnects a stored account on a null wallet, removing
  its address); `connect` / `setChain` download the real `privyConnector` (same component, same props), swapped in
  inside `flushSync` the microtask the modules evaluated (the Privy package registers its header account menu at load,
  which works only inside its provider). Everything under OrderlyProvider remounts once (URL + storage survive); the
  tap is replayed on the real header Connect button (`WalletIntentSlot`), else the real `connect()`. A pill says
  "Loading wallet…" / "Couldn’t load the wallet · tap to retry". `/token` reads Privy's Solana fields via
  `usePrivySolana` (`app/hooks/privySolana.ts`, filled inside the Privy provider): no app file outside the connectors
  may import the wallet stack (test-pinned). Probe: `tools/perf/phoneLoad/walletProbe.cjs`.

- **Phone first load, Phase 3a** (borst 2026-12-17, `app/lib/labTabSplit.test.mjs`): every non-default Lab tab (Thesis,
  Agent, Smart Money, Flow, Analytics, Trading log, Copies, Holders, every deep board + the raw table) is its own chunk
  (`app/pages/lab/labTabs.lazy.ts`, one `shareLoad` loader backs lazy() AND the prefetch), fetched one at a time once the
  page has loaded and gone idle (`scheduleDeferredMount`, skipped on Data Saver); Runs stays static. viem loads on the first
  $NEXUS balance read (`loadViem`, useNexusTier.ts). `THESIS_DRAFT_KEY` lives in `app/lib/thesisDraft.mjs` (assistantTools
  re-exports it). /lab route JS 622 → 266 KB gzip, /perp and "/" 594 → 531 KB; the rest of /perp's viem is the TWAP
  panel's signer (agentKeys → injectedWallet), left as is.
  **Lab parts** (borst 2026-12-22, `LAB_PART_LOADERS`): the graded-record strip, time-stop reminder, briefing + board fold, creator
  earnings, PRO card, ⌘K and paper toasts are their own chunks too, each in its own Suspense (never one that would blank the page).
- **Phone first load, Phase 3b: the /lab boot layer** (borst 2026-12-17, tests `app/lib/labBoot.test.mjs` +
  `workers/nexus-lab-api/routes-labboot.test.mjs`): `functions/lab` → `gateLabPage` (seoGate.mjs) reads `GET /lab/boot`
  (`routes-labboot.mjs`, rules `app/lib/labBoot.mjs`: the regime line + note, `/intel/wire`'s `pipeline.line`, the Runs
  Active view's count + top 6 coin groups, `builtAt`; ~1 KB; each part in-process via `readPart`, 2 s, Cache API 60 s;
  an unread part = null + named in `unread`, a stale regime left out) with the 2.5 s budget and draws it
  (`labBootSnapshot.mjs`) as a FIXED layer BEFORE `<div id="root">` (`bootLayer.mjs withBootLayer`): React never touches
  it (no hydration, no mismatch, no spinner flash), text only (no links / buttons, no green/red). Removed by
  `dismissBootLayer()` in a `useLayoutEffect` on the Lab's first commit, the crash screen's and the onboarding modal's;
  a CSS animation hides it after `BOOT_LAYER_CAP_S` 30 s whatever happens. Any failure = the page as before. /proof
  still swaps inside #root (proofSnapshot.mjs): moving it to the layer is its own PR.
- **Orderly's Solana wallet adapter loads when a Solana wallet connects** (borst 2026-12-25, `app/lib/solanaAdapterLazy.mjs`, `SOLANA_ADAPTER_IMPORTERS`,
  tested against the real adapter): it brought LayerZero, Anchor and Metaplex to every visitor; −168 KB gz on every route (/perp 1,007 → 839). The budget came down with
  it and leaves ~25 KB a route (`--write --room 20`). Orderly's own
  code still makes every signature, read and deposit; the stand-in only waits for it, and refuses if the wallet changed meanwhile. An SDK bump that adds a
  method fails its test.
- **Per-route bundle budget** (borst 2026-12-18, `tools/perf/bundleBudget.mjs`, tested; PR check "Bundle budget"): the build
  writes `build/bundle-graph.json` (`bundleGraphPlugin`, `tools/perf/bundleGraph.mjs`; beside build/client, never
  deployed); per route (/lab /proof /intel /perp and `/perp pro`, `ROUTES` = the lazy() layout + page in main.tsx, test-pinned) the JS a
  cold load downloads before drawing = entry + route chunks + their static imports, raw + gzip 9. Fails past
  `tools/perf/bundleBudget.json` + max(0.6%, 4 KB gz / 16 KB raw) (6 to 8 KB gz of room a route; 1.5% until 2026-12-22); intended growth = `--write` on purpose; `--breakdown
  /lab` = by package (estimate). At writing /lab 1,118 KB gz, Pro 1,375 (since 2026-12-23 /perp opens on Simple: 1,014); ~865 KB of every route is the shared vendor
  chunk (Orderly hooks/ui/scaffold, ethers, Solana + LayerZero via the default Solana adapter, Amplitude, markdown-it via
  ui-notification). No Trade-only widget (trading, order entry, positions, TradingView, prediction, transfer) reaches /lab.
  **jsqr trim** (same day, `app/lib/jsqrLazy.mjs`, `JSQR_LAZY_IMPORTERS`): ui-scaffold's link-device QR decoder loads on the
  scanner's first frame (null = "no code this frame", the loop retries; pinned in firstLoadTrims.test.mjs): −46 KB gz on
  every route.
  **markdown-it, lazy** (borst 2026-12-22, `.yarn/patches/@orderly.network-ui-notification-*`): Orderly's announcement parser
  loads with the first announcement: plain text at once, then the cards redraw (`useMarkdownParser`), −46 KB gz on every route. An
  SDK bump must re-make the patch (`tools/lazyAnnouncementParser.test.mjs`; live card `tools/viewport/announcement.mjs`, 360px workflow).
  **Chunk ties flip** (2026-12-20): Rollup files a module shared by many lazy chunks into one of them by a tie-break that
  moves with small graph changes (the same commit measured 1135 then 1129 KB on /lab). `wirePipeline.mjs` (on /lab's first
  load) imported proofLayout + readTable for the worker-only status line, so /proof's helpers sometimes rode in with it
  (+7 KB gz); `pipelineStatus` now lives in `app/lib/wireStatus.mjs` (test-pinned). A budget jump from an unrelated change:
  diff `routeFiles` of two `bundle-graph.json`s for moved `src`, then cut the import edge, never `--write`.
  **One source, two builds** (2026-12-22): `readPipeline.mjs` + `pipelineRecords.mjs` ride on /perp's first load in some builds
  and not in others (1,381,114 vs 1,379,193 gz, nothing changed). A baseline is the larger of the two; never report a size
  change under ~2 KB without comparing builds that landed the same way.
- **/lab layout shift** (borst 2026-12-17, `app/lib/labReserve.mjs`, tested): on a phone with an empty store /lab scored
  CLS 0.61 (Pixel 5, Slow 4G, recorded og data): the status bar returned null until a read landed, then appeared 114 px
  tall, and the Hero Table's one-line "Reading every market…" became a 1,361 px table that pushed the Wire out of view.
  The status bar now renders while reading ("Regime · reading…" / "reading…") and holds its loaded height in EVERY
  state, lines centred (`STATUS_BAR_MIN_H` 152 phone / 71 desktop; collapsing on unread jumped the page, CLS 0.73 with og
  down). The Hero Table's reading line holds `HERO_READING_MIN_H_MOBILE` 520 on a phone only while reading (its failure
  line stays compact). A board added above the Wire on a phone needs the same treatment.
  **Second pass** (borst 2026-12-22, all pinned by `labReserve.test.mjs`): the tape strip draws before its prices (it pushed the
  page down 24 px); the status bar's title column is a fixed 330 px (its numbers slid); under `LAB_WIDE_PX` 1280 the Hero Table
  holds one screen while reading (0.42 at 1024 px); a missing coin logo keeps its slot; Manrope is preloaded in index.html (late,
  it rewrapped text). Desktop 0.049 → 0.001, phone 0.036 → 0.001.
- **/perp + /proof layout shift** (borst 2026-12-22, rules labReserve.mjs + the `.nx-trade-hold` block in index.css, tested): the
  chart, order book and tab row hold their loaded height ONLY while Orderly's widgets are empty, so a chart the trader collapsed or
  dragged never leaves a gap; the chart's hold reads the SDK's own saved height. /proof's paper-run card and table hold while
  reading, never after a failure. Measure with `tools/perf/phoneLoad/cls.mjs` (target ≤ 0.1). A small control on a phone gets `nx-hit`
  (an invisible tap area, no layout change); Orderly's chart arrow gets 52×36 and Trade's
  checkboxes 24×30 the same way (the most that overlaps no neighbour); a sideways-scrolling strip gets `nx-fade-edge`.
  **CI gate** (borst 2026-12-22, `tools/perf/phoneLoad/clsGate.mjs`, rules `clsRules.mjs`, tested; a step of the 360px workflow): /perp,
  `/perp pro` and /lab phone + tablet (820×1180) + desktop, /proof phone + desktop, median CLS < 0.05, offline on `clsFixtures.json.gz`. A new endpoint on those pages = `--record`; a
  real jump = hold the space, never a higher budget.
  **Trade's LAB / PAPER strip on a phone** (2026-12-22, `LAB_STRIP_ROW_H` in labReserve.mjs, pinned by wirePipeline.test.mjs): two rows
  of exactly 26 px, LAB then PAPER (+ the call button), data or no data; a row never wraps. The PAPER row always says something
  (`coinStripShort`: reading / unread / "no active read on ETH"). #911's wrapping rows grew 26 to 52 px and scored up to 0.37.
  Orderly swaps its phone and desktop pages at 1024 px, not 768: a Trade hold for the phone page runs to 1023.98 px (tablets).

## Conventions
- **Browser-first triage:** borst uses Brave. Before investigating "an embed/preview/wallet popup/fetch doesn't work",
  have him retry with Shields down or in clean Chrome, and check the server side (logs/curl). If the server served it,
  it's the client.
- **Mobile:** inline styles, so no media queries. Fixed-pixel `gridTemplateColumns` are the recurring clip: stack on
  mobile, or scroll dense rows (`overflowX:auto` + `minWidth`), or `flexShrink:0` columns. `useIsMobile()` is per
  component (a missing call white-screens the tab). Calendar cells use a fixed height.
- **Phone nav shell** (borst 2026-12-22; rules `app/lib/bottomNavRules.mjs`, pins `bottomNavContract.test.mjs`, browser gate
  viewport360): wherever Orderly draws its phone header (`useScreen`, ≤ 1023.98px, `NAV_DOCK_QUERY`: phones AND tablets, never beside the desktop header) a floating capsule dock (12px sides, ≤ 480px centred, 10px + inset off the bottom, `--nx-glass*` = 0.90 obsidian + 12px
  blur + a lit rim), five equal tabs with every label shown; solid under reduce-transparency / no blur support. Anything fixed at
  the bottom reads `--nx-nav-offset`; page padding is the scaffold root's alone (`--nx-nav-reserve`). The header's glass sits on
  `::before`, NEVER on the header: backdrop-filter there re-anchors the bell's fixed panel. Language lives in the drawer. The dock and the
  ◆ orb hide while a box has focus and return `TAP_DONE_MS` 300 after it loses it, or they take the tap that caused the blur
  (`useTypingFocus`; viewport360 does the real tap). The bell
  shows a dot: bone = yours, graphite = signals (`bellTone`); counts stay in its panel and its aria-label. The network badge is a
  32px circle, 44px to tap (`.nx-nav-chain`). The dock's Menu tab is the only way into the drawer (no header hamburger). The ◆ orb is hidden
  on a tablet's Trade page as on a phone's. Trade's "← Markets" row is off under 768px in CSS.
- **Orderly's announcements card** (borst 2026-12-31, tested `dockedNotice.test.mjs`): **Trade draws none** (borst 2027-01-01, `nx-perp-route`): it covered the order form. The same rows are the bell's **Notices** tab
  (`app/lib/notices.mjs` + `NoticeList.tsx`, tested `notices.test.mjs`; the scaffold's own list, newest 5, seen per device). On every page that shows the card (`useDockedNotice`: Portfolio, Spot, Markets, Rewards, Points, Messages, Leaderboard, Vaults, Intel, Ops) it is one slim row in the page under
  the header, folded once by its own arrow, covering nothing; the Lab and the proof pages still hide it. Portfolio's skin = `portfolio.css`, loaded and scoped by its
  layout (`html.nx-ptf`), pop-ups included; its digits are Plex Mono by `unicode-range`. An SDK bump that renames a class fails the test.
- **The secondary pages on the ladder** (borst 2026-12-31, tested `secondaryPages.test.mjs`): X-Ray, Arena, Spot, Messages, Leaderboard and Vaults take their surfaces from the "secondary pages" block at the end of `app/styles/index.css` (never a sheet several lazy pages import: that is an empty chunk the bundle budget can't read), scoped to
  a class their own layout sets (`useRouteClass`), never a rule that can match Trade, the Lab or Feed. Small labels there and on /proof are fog `#a1a1aa`. Vaults' words are ours in all 17 languages
  (`public/locales/extend`): no yield, no "earn". Messages lights its own mail icon.
- **Phone chart scroll** (borst 2026-12-22): `PHONE_CHART_OFF` (chartTheme.mjs) turns off TradingView's vertical touch drag in the
  phone layout, so a thumb on the chart scrolls the page; the desktop wheel still zooms (borst). viewport360 does the real drag.
- **Commits** end with the attribution lines the harness reminder supplies (name the model that did the work; never
  hard-code one here). No model ids in commits, PRs or code.
- **Merge your own green PR** on `StephenBorst/nexus` and `StephenBorst/nexus-landing` (borst 2026-11-14) once CI is
  green on the head and it's mergeable. Hold and tell borst on: red/pending CI, a conflict, an unanswered review, a
  failing Claude Approvals check, a PR that isn't yours or is on another repo (BankrBot/skills), a `Pipeline watch:` PR
  you did not open as the watcher, or anything that arms live money. After a merge, check the deploy run started (the
  landing ships on push to main via its own deploy.yml).
- **Bankr skill:** published at `BankrBot/skills` → `nexus-trading-labs/`; our fork `StephenBorst/skills`. Change it in
  BankrBot first (PR from the fork), then copy the folder back here byte for byte; never copy this folder over theirs
  without diffing. "Signer rejected it" = Bankr's wallet, not our code (test with a trivial sign).
- borst's local env is Windows PowerShell (use `;`, no `&&`).
- Before building on a component, grep that something imports it.
- **One market-count claim** (borst 2026-12-16, `tools/marketCount.test.mjs`): the hardcoded "140+ markets" lives in the store listings, `marketing/`, `public/llms.txt` and `OnboardingModal.jsx`, all pinned to `MARKET_COUNT_CLAIM`; the landing repo pins the same string in its own `tests/marketCount.test.mjs` (tests never touch the network). A bump = both repos in one sitting. The landing's `#stat-mkts` stays live from Orderly.
- **Tap targets** (borst 2026-11-21, `app/lib/tapTargets.test.mjs`): a trader's avatar AND name open their profile
  (`/feed/trader/:w`) on feed cards, Ranks rows (without toggling the row) and the call page (`ProfileLink` in
  feed/index.tsx: a real `<a>`, stopPropagation). A phone's horizontally scrolling chip row keeps `CHIP_SCROLL_GAP` (10)
  between chips and scrollbar (theme.ts; the Wire + news rows).

## Brand + voice (read `docs/brand.md` and `marketing/VOICE.md` before any brand-facing work)
- Tokens in `app/config/theme.ts` (`C`), mirrored by the landing `:root`; share cards read `app/lib/brand.mjs`.
- **Ask Nexus has one trigger** (borst 2026-12-26): the "Ask ◆" pill, `AskNexusButton.tsx` / `.nx-ask` (Lab header, /markets, Feed, and the
  floating launcher). Where it shows is still `launcherRules.mjs`. On desktop Pro Trade it docks in Orderly's footer bar
  (`"foot"`, borst 2027-01-01): the order column runs to the bottom of the screen, so the corner button sat on the Fees row. Inline "Ask Nexus about X →" links are prompts, not the trigger.
- **Connect Wallet drawer** (2026-12-26, `connectDrawer.test.mjs`): wallets first, then a hairline, then email / Google / X, and "Connecting moves no funds." under the
  title until a wallet is connected. Its pictures are ours (`public/connect/`), never Orderly's server. All three live in the wallet-connector yarn patch; an SDK bump
  must re-make them. Orderly has no logo for coinbase / magic / exodus / frame / rabby (no connector of ours asks).
- **The two shell drawers** (`mercuryShell.test.mjs`): Menu = fixed head, scrolling links, pinned foot (`.nx-menu-*`). Connect Wallet is Orderly's own
  component, painted by CSS alone, named by its side + width classes; an SDK bump that renames a seam fails the test.
- **Lab + Feed surfaces = one ladder** (borst 2026-12-25, `SURFACE` in theme.ts, tested `surfaceLadder.test.mjs`): canvas `#050608` (app-wide since 2026-12-29,
  the landing's own; the TradingView panes and Orderly's own panels stay true neutral) = the page and every table
  and card on it (hairline, no fill) · recessed `#121417` = strips, wells, inputs · raised `#181b20` = sheets, pop-ups. Their files import `L as C`.
- A coin with no logo wears its first letter (`CoinLogo.tsx`), same box, so nothing moves.
- Black surfaces, bone type, **bone `#ededf0` is the accent mark** (card top rule, active nav/tab, PREDICTIVE chip).
  Don't re-open the accent. **Green/red = money, price and a trade's side.** Amber `SIGNAL.watch` = caution; `C.warn` = danger.
  A new colour gets a named job in theme.ts or isn't used. Not neon green.
- **Long = green, short = red, everywhere, no grey sides** (borst 2026-12-28; wins over every older line here that says sides are in ink; `docs/brand.md` rule 5,
  tested `sideWords.test.mjs`). `sideColor()` (theme.ts) or `<SideWords>` for a finished sentence, never a typed hex. Every side word: both sides of a picker (the pick = the bright
  pill), both counts and the share-link cards. Who pays the funding ("longs pay", "paying to stay long") is in ink everywhere (borst 2026-12-29, skipped in `sideParts`); the snapshot bar's "24 longs / 4 shorts" keep their colours. Only the WORD is coloured, never the button or card. A button that names a side is dark: green / red fail on bone.
  The colour follows the side NAMED: a green "Crowd over-long" beside a red "FADE SHORT" is right, don't "fix" it. Not sides: YES / NO, a news headline, what a person typed (notes,
  takes, comments), Ask Nexus's prose. Flow's two exit quadrants wear one colour, dot and whole name (`FlowWords`: amber / silver, 2026-12-29). /perp and /spot have their own (`MarketStripBar`, `LabPulseChip`, `PositionRiskLine` untouched).
- Ink ladder: bone → fog `#a1a1aa` → muted `#71717a` → faint `#52525b`; never text in a border tone.
- Type: IBM Plex Mono, Manrope. Atmosphere = silk light (gradients only, transform/opacity motion,
  reduced-motion still, text off the hairline).
- **No slogan** (borst 2026-12-22): the old three-part one is gone from code, metadata, store text and images, and nothing
  replaced it; `tools/noSlogan.test.mjs` fails if it returns. Say what the thing does: "30+ trading strategies, on paper, in public."
- Voice: a terminal that speaks. Short end-stopped lines, fact → rule → action, numbers over adjectives, no hype, no
  emoji in brand copy. Verifiability stated calmly, once. Never "proven" unless the scoreboard says so.
- Share previews render from `tools/brand/previews.html`; bump the image `?v=` after a change (X caches by URL).
- **Hero-look share cards** (borst 2026-11-23): the thesis card (`og/thesis/:wallet/:id.png`) and the Arena agent card
  (`/og/arena/:wallet.png`) match the brand hero (`public/embed-mini.png`, a Grok-owned render, 1200x630): the Nexus mark (`ogMark.mjs`, 60×72 PNG from
  `public/logo-mark.png`) + "NEXUS TRADING LABS", the silk streak as SVG gradients (bone/bright at an opacity only, no
  grain), a mono headline (IBM Plex Mono since #1122; og cards are mono-only since PR #593 — the serif headline and the lab-api Data module
  import of the `public/fonts/` file are gone), numbers in mono. Green/red only on the settled WIN/LOSS and the Arena net P&L. Notes = ≤ 2 lines broken between words,
  "…" when cut (`quoteLines`); levels under $1 print 4 significant figures (`cardPrice`). Same URLs, titles and
  descriptions; X keeps an already-shared card's old picture. Board, read, record and X-Ray cards stay mono
  (`ogCards.test.mjs` pins both).
  `ogCards.test.mjs` enforces card colours.

## Funnel instrumentation (2026-12-19)
- Five steps, first visit to first trade, each counted once per anonymous id: landing_cta_click, app_entry (/proof /lab /perp /token=spot),
  wallet_connected, orderly_key_enabled, first_order_submitted (perp | spot | agent_live). Rules, enums and rollup math: `app/lib/funnel.mjs`.
- Browser: `app/lib/funnelClient.mjs` (sendBeacon, fire-and-forget, honors DNT/GPC) + `app/components/FunnelTracker.tsx`. Perp orders ride the SDK's
  place_order_success event; spot is `reportSpotFill`; live-agent orders are reported by nexus-agent-exec (a hash of the wallet, never the address).
- lab-api: `POST /funnel/event` (own origins, bots dropped, 1 KB, per-IP budget), `GET /admin/funnel?days=14` (header x-admin-token = secret
  FUNNEL_ADMIN_TOKEN, fail closed). KV counters are sharded (8 keys, summed on read), approximate under concurrency; cohort rates can't pass 100%.
- Yesterday's funnel is a line in the daily owner digest. Landing clicks live in nexus-landing (`funnel.js`), a separate id space.

## Monitoring, backups, crash counts, support links (2026-12-24)
- Runbooks for borst: `docs/runbooks/uptime.md`, `docs/runbooks/backup-restore.md`.
- **Ops monitor** (`workers/nexus-ledger-anchor/monitor.mjs`, tested): its own */10 cron (the hourly cron only anchors). Each check is
  ok / bad / unread / off; "every check passed" is said only when all were READ. Alerts repeat every 3h, then "back to normal"; a stamp
  is written only once Telegram took the message. The carry heartbeat is read from the CARRY KV (read only there): Cloudflare refuses a
  workers.dev fetch between two workers of one account. It checks the app on pages.dev; our own domain needs an OUTSIDE monitor.
- **`GET /health`** (lab-api `routes-health.mjs`): 200 / 503, ages only, for that outside monitor; includes the ops monitor's own beat.
- **Crash screens** (`app/lib/crashReport.mjs`, `POST /crash`): page, kind, type, our file:line. Never a message, URL, wallet or id; off
  with DNT / GPC. **ON** since 2026-12-24 (`VITE_CRASH_COUNTS` "true" in public/config.js, test-pinned; the privacy page names it). Yesterday's
  count is a digest line. A new field here = the privacy page first.
- **Backups** (`tools/backup/kvBackup.mjs`, tested end to end on a stand-in API): run by hand, encrypted, never inside this public repo.
  Trading keys, one-time codes and in-flight orders are in `NEVER_COPY`: a new key family like that joins it. A new KV namespace joins
  `STORES` (test-pinned). Restore = dry run by default, missing keys only.
- **Funnel:** the SDK's `place_order_success` fires only from its own order form. A ticket of ours that posts `/v1/order` counts its own
  accepted order (`funnelWiring.test.mjs` lists them). An unread counter is said, never a quiet day.
- Support, privacy and terms links = `app/lib/siteLinks.mjs`. We have no Terms of Service of our own: borst + a lawyer, never drafted live.

## Settled — don't re-raise
- Cold start / feed liveness is behind us. In-app EVM buy/sell is live and tested. The mini app is parked. Orderly Predict
  is skipped (2026-11-06).
- Focus = the engine and its signals. The engine has no proven edge yet: that's the #1 risk, and the failure mode is
  copy shipping ahead of the grade.
- The Oct-15 engine freeze is over. Engine work happens when borst asks for it.
- Positioning: the trading terminal that grades itself in public. The DEX is the commodity; the Lab, the grading and
  the social graph are the moat.

- **Bracket Ticket liquidation note (borst 2026-12-20).** `app/lib/bracketLiqCheck.mjs`, pure: the liquidation estimate (`bracketLiqEst.mjs`, the confirm step’s source) against the ticket’s stop. One ink-only line under After fees, only when the stop is past the estimate or 90% or more of the way from entry to it; nothing otherwise, and nothing when the estimate is unread or on the wrong side of the entry. No leverage formula. It is never an input to `ready`, `button`, `plan` or the stale-source gate, and the confirm step’s hard block (`bracketExec.confirmLines`) is separate; `bracketLiqCheck.test.mjs` pins all of it.
- **Bracket Ticket liquidation estimate (borst 2026-12-23).** `app/lib/bracketLiqEst.mjs`, tested: Orderly’s open-position formula (`positions.liqPrice`, `@orderly.network/perp`, pinned to the version the SDK’s hooks use) on the account right after the fill, from the ticket’s OWN market only: its mark, its margin rules (`/v1/public/info`), your collateral, your other cross positions, the taker fee. One source for the note and the confirm step (`liqFor`, useBracketTicket). Price · none (covered to zero, doesn’t block) · UNREAD (named, BLOCKS the confirm step). **Never read `useOrderEntry`’s estimate in the ticket:** it is priced by a page-wide `orderbook:update` event that names no market (nothing emits it on /lab, so the block never fired; on /perp it is the page’s coin), and it reads too far away on shorts. Never mount `useOrderbookStream` there: it writes into the page’s own order form.

## /proof strategies are open for Assisted and Live (borst 2026-12-29)
This replaces the earlier paper-only notes for REGISTERED_READ (graded, snap and fork exits) and BASIS_FADE. Still paper-only: OI_DIV_4H, LEVEL_RECLAIM, the wide stop, fixed-risk sizing. Exec also refuses a stopped, inverted or unknown read live.

- Going live, the flat $1,000 daily loss default becomes min($1,000, 20% of free balance) in the go-live box (`scaledDailyLoss`), editable there. A direct API call keeps the limit it sends.
