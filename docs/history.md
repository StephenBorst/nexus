# Nexus Trading Labs — History

This is CLAUDE.md exactly as it stood on 2026-10-26, before it was slimmed to the current rules. Only its title line
changed. It keeps the dated record: how each rule came about, live reads and their numbers, tx hashes, cache versions,
retired designs (Fabric, the Oct-15 prep, Rep Score…) and the bugs behind the guards.

- **CLAUDE.md + `.claude/rules/` = the rules in force** (split by area on 2027-01-01). If this file and they disagree, they win.
- Search here before re-deriving something ("why is X like this?", "what did the Sept 25 read say?").
- New history goes at the end of this file under a dated heading, not into CLAUDE.md or the rules files.

---

## CLAUDE.md as of 2026-10-26

## What this is
An **Orderly Network white-label perp DEX** (`dex-creator-template`) heavily customized into
**Nexus Trading Labs**. The base DEX (markets, swap, vaults, portfolio, leaderboard, points,
rewards) comes from the Orderly SDK — that's the commodity layer. The **product / differentiation**
is everything built on top:

- **The Lab** (`app/pages/lab/index.tsx`) — the flagship. Tabs (7): Market Intel, Nexus Thesis Engine,
  Agent, Copy Trades, Trade Log, Holders Room, Analytics. Header brand: `// THE LAB`.
- **Nexus Thesis Engine** — position sizing, R:R, funding cost, live P&L, on-chain thesis registry.
- **Agent** — autonomous funding-edge trading bot. Modes: PAPER (simulated, default), ASSISTED
  (signals only), AUTONOMOUS (real orders). Guardrails: daily-loss cap, max trades/day, kill switch,
  order-only keys (cannot withdraw).
- **Social** — Feed, Trader profiles, Copy Trades, XMTP wallet-to-wallet DMs (`app/pages/messages`).
- **Messages** — global top-right envelope icon w/ live unread badge (`app/components/MessagesNavButton.tsx`),
  real-time via XMTP `streamAllMessages`. Deep-linked from Feed/Trader as `/messages?dm=0x…`.

## ✅ Revenue + AI + Treasury (LIVE — 2026-06-06; full detail in memory `revenue-ai-treasury-2026-06-06`)
- **Money map:** broker fees → `borst.eth` (Orderly-registered, don't churn) · subs/AI revenue → EOA
  `0x06cD9c281E6ab09906B46a10e059F2770EfdE49A` (`SUBSCRIPTION_RECEIVER`) · **treasury Safe**
  `0x4Fe2c01bbeFaFFa35706C994646a3F8493B1C733` (1/1, Arbitrum+Base, signer `0x53Ce…9D33`). Sweep the
  receivers → the Safe on a cadence. Safe is set as `NEXUS_TREASURY_ADDRESS` → public treasury banner live.
- **⚠️ x402 data revenue (LIVE 2026-06-15) → 3rd sweep source.** Three Bankr x402 cloud endpoints sell Nexus
  data priced in **$NEXUS** on Base (`x402.bankr.bot/<deployerWallet>/<name>`): `nexus-signals` (50k $NEXUS/req,
  the funding+OI read via `/signals`; ⚠️ scoreboard grades it NOISE → since 2026-09-25 every response carries the
  LIVE `grade` from `/intel/axis-backtest` and the listing says "not a proven edge"; swap to graded basis reads after
  Oct-15; handler changes go live only via `bankr x402 deploy nexus-signals` — ✅ redeployed + verified live by borst
  2026-09-25 (v5)), `nexus-callers` (10k, `/theses/leaderboard`), `nexus-agents-live`
  (10k, `/agents/live`). Bankr hosts + wraps payment; we just supply handler+config (`bankr-x402/`). **Payout =
  the DEPLOYER wallet** (currently the Bankr wallet `0xd9f7…b449`), **95% after Bankr's 5% fee**, accrues as the
  $NEXUS ERC-20 (no withdraw step). To route to treasury: **sweep `0xd9f7…b449` → the Safe on the same cadence**
  (do NOT redeploy from the Safe — a multisig can't be the Bankr deployer; or ask Bankr support to migrate
  `payTo`). Narrative: treasury accumulates $NEXUS from EARNED, recurring revenue (stronger than "buy the lows");
  agents needing $NEXUS to pay = token demand from usage (internal analysis ONLY — never public copy; see buyback policy §4). x402 challenge verified live (402 + correct amounts).
- **PRO payment rail LIVE** (`PAYMENTS_LIVE=true`): `POST /sub/verify {txHash,chain}` verifies ONE tx receipt
  → grants 30d PRO to the tx's `from` (spoof-proof, replay-guarded). USDC/Arbitrum $20 · $NEXUS/Base $15
  (DexScreener-priced, 12% tolerance, fails closed). `walletIsPro` reads `sub:{addr}`. Logic+tests in lab-api `logic.mjs`.
- **Hosted AI inference LIVE** (PRO benefit): `POST /ai/chat` = authed (wallet-signed) PRO-gated proxy to Anthropic
  with our key + prompt caching + **per-MODEL daily cap**. PRO user PICKS the tier (UI ⚙): **Haiku 4.5
  100/day · Sonnet 4.6 40/day (default) · Opus 4.8 20/day** — stronger model = lower cap (spend scales with
  cost). `resolveHostedModel`/`hostedCaps` in lab-api `logic.mjs` whitelist the requested id (unknown/injected
  → default Sonnet tier) + return its cap; usage counter is keyed PER MODEL (`ai:usage:{addr}:{model}:{date}`).
  Tiers mirrored client-side in `config/assistant.ts` (`HOSTED_TIERS`). Env-tunable caps `HOSTED_CAP_HAIKU/
  SONNET/OPUS` + default tier `HOSTED_AI_DEFAULT_MODEL` (legacy `HOSTED_AI_MODEL` honored as default source);
  needs `ANTHROPIC_API_KEY` secret (set). Free users keep BYOK. The counter is read + bumped under a NexusLock lease
  (`LOCK_KEYS.aiUsage`, 2026-10-26; two calls at once used to both pass the last slot): busy → 409, lock down → 503 (nothing sent).
  **+ Three newer tiers (2026-09-30, borst: half caps to start):** Sonnet 5.5 **30** · Opus 5.5 **12** · Fable 5.1 **5**
  (gateway ids `claude-sonnet-5.5` / `claude-opus-5.5` / `claude-fable-5.1`, confirmed on Bankr's /v1/models;
  env `HOSTED_CAP_SONNET55/OPUS55/FABLE`, `BANKR_MODEL_SONNET55/OPUS55/FABLE`). Price-matched caps would be 60/25/10;
  halved because these models ALWAYS think and thinking bills as output. Default tier unchanged (Sonnet 4.6).
  ⚠️ Thinking tiers need three things, all in place: `shapeHostedBody` (logic.mjs) sets effort `low` + a 4096 ceiling
  (1024 left no room to answer) and drops `thinking`/`temperature`/forced `tool_choice` (400s on these models); the
  client reads text by block TYPE (a turn can start with a thinking block) and the tool loop sends thinking blocks
  back UNCHANGED with their signature — `app/lib/anthropicTurn.mjs` (`createStreamAssembler`, tested; the old stream
  reader rewrote every non-tool block as an empty text block, which these models reject); refusals and max_tokens
  cut-offs show a plain line. BYOK users on 5.x models get the same fixes. `logic.test.mjs` fails if `HOSTED_TIERS` and
  `hostedCaps` disagree.
- **⚠️ Hosted-AI SPEND PATH = Bankr LLM Gateway (LIVE 2026-06-14), not direct Anthropic.** `/ai/chat` upstream is
  pluggable via `resolveAiUpstream`/`bankrGatewayModel` in `logic.mjs`: with worker var `AI_GATEWAY=bankr` (set in
  wrangler.toml `[vars]`) + secret `BANKR_LLM_KEY` (set), it proxies to `https://llm.bankr.bot/v1/messages`
  (Anthropic-compatible, header `x-api-key`) instead of Anthropic — funded by Bankr's **$100k inference grant**
  ($1112 credited; "$100k Inference Program"). Gateway uses dot-notation ids (`claude-opus-4.8`/`-sonnet-4.6`/
  `-haiku-4.5`, verified via `GET /v1/models`, caching supported) vs our hyphen ids — `bankrGatewayModel` maps
  each tier (env-overridable `BANKR_MODEL_HAIKU/SONNET/OPUS`). Per-model daily caps + cache_control breakpoints
  still apply. Falls back to direct Anthropic if `BANKR_LLM_KEY` is absent. Manage credits/usage at bankr.bot/llm
  (Bankr wallet `0xd9f7…b449`). Revert = remove the `AI_GATEWAY` var. Verified live: credit balance ticked down on
  a real PRO call.
- **Owner revenue page `/ops/revenue` (2026-10-11, not in the nav, noindex).** `POST /ops/revenue {address, labAuth,
  refresh?}` (`routes-revenue.mjs` + `revenue.mjs`, tested) reads the subs receiver, the Bankr x402 wallet, borst.eth,
  the treasury Safe (USDC/ETH/WETH/$NEXUS on Arbitrum + Base) and borst.eth's NEAR Intents fee balance
  (`mt_batch_balance_of` on intents.near), priced from Orderly marks + DexScreener $NEXUS. It moves nothing. Answers only
  a wallet that signed the Lab message AND is a Safe owner (`getOwners()` on Arbitrum, cached 1h) or listed in worker var
  `OPS_WALLETS` (comma-separated); 401 unsigned, 403 otherwise. Read cached 5 min (`ops:rev:latest`); one snapshot a day
  (`ops:rev:snap:YYYY-MM-DD`, 400d, written by the 12h cron or the first view) → "7d / 30d change" (a sweep = a drop in
  its wallet, a rise in the Safe). An unreadable holding shows "unread", never 0, and an all-unread read stores no
  snapshot. Flash + Orderly broker fees aren't readable onchain → linked under "Not read here".
- **`/analyze`** public Hyperliquid wallet x-ray (HL public API → Lab AnalyticsView; in nav). **Strategy presets**
  (`config/strategyPresets.ts`) load in PAPER/ASSISTED/AUTONOMOUS (no longer force PAPER). **Agent regime filter**
  `respectRegime` (opt-in; brain `computeRegime` gates trend-fighting entries). Bankr skill updated for both.

## Stack
- React + Vite + react-router-dom, TypeScript. Orderly SDK (`@orderly.network/*`), `@xmtp/browser-sdk` v7, wagmi.
- Nav config + global chrome: `app/utils/config.tsx` (top-nav order is hardcoded by href in `NAV_HREF_ORDER`).
- Lab storage (theses/notes): `app/hooks/useLabStorage.ts` (Cloudflare KV via nexus-lab-api).
- XMTP: `app/hooks/useXMTP.ts` (env: `production`). Unread tracking: `app/utils/xmtpUnread.ts`.

## ⚠️ DEPLOYMENT — read before touching CI/CD
- **⚠️ REPO TOPOLOGY (single source of truth = `StephenBorst/nexus-4421`).** Fork chain:
  `OrderlyNetworkDexCreator/dex-creator-template` (upstream template) → `OrderlyNetworkDexCreator/nexus-4421`
  (Orderly DEX Creator's managed fork → deploys to **GitHub Pages**, NOT prod; we don't control it — it's in
  Orderly's org) → **`StephenBorst/nexus-4421`** (OUR repo → Cloudflare → `trade.nexustradinglabs.com`, all
  custom product work). **The `dex.orderly.network/en/dex/config` UI writes to the Orderly FORK, not prod** —
  so changes made there (broker name, theme, menus, PnL posters, etc.) DO NOT reach the live site. **Rule: make
  ALL config + code changes in `StephenBorst` (edit `public/config.js` directly); do NOT use the Orderly config
  UI** (or if you must, mirror the change into `public/config.js`). The two have diverged far past meaningful
  merge — don't try to sync repos; just keep prod authoritative. (2026-06-15 reconcile: pulled 4 drifted config
  values fork→prod — APP/SEO description, theme `#000000`, menus incl. Campaigns.)
- **Live app** = Cloudflare **Pages** project **`nexus-trading-lab`** → domains `trade.nexustradinglabs.com`
  + `nexus-trading-lab.pages.dev`. **It has NO Git connection** — deployed ONLY by the custom GitHub
  Action `.github/workflows/deploy.yml` (wrangler direct-upload). Do NOT expect Git auto-builds here.
- `deploy.yml` (on push to main) builds the app, `wrangler pages deploy build/client`, AND deploys the
  **nexus-lab-api** worker. Install step retries 3x to survive registry flakes.
- **Redundant builds:** the "pages build and deployment" runs in the repo's GitHub Actions are **GitHub
  Pages** (GitHub's own built-in workflow), NOT Cloudflare. There is NO Cloudflare zombie project —
  `nexus-trading-lab` has no Git connection and is the only app Pages project. Fix = repo **Settings →
  Pages → Source: None** to stop them. Zero impact on Cloudflare/prod/code. (Cloudflare account apps:
  nexus-lab-api, nexus-trading-lab, nexus-agent-exec, nexus-agent-brain, nexus-carry-engine,
  nexus-landing, nexus-lab-alerts, orderly-proxy — all legit, none Git-connected to nexus-4421.)
- A "Build & Deploy" Action run failing fast (~21s) is almost always a transient `yarn install` flake,
  not a real break — the next push's superset deploy covers it.
- **Manual redeploy (2026-10-11):** deploy.yml also has `workflow_dispatch` → Actions → "Build & Deploy to Cloudflare
  Pages" → Run workflow (branch main). Added after Actions went silent: from Oct 4 to Oct 11 NO run started on this
  repo (the #79 merge deploy, PR checks on #80 and #81). That time it was recorded as Actions disabled on the repo;
  borst re-enabled it 2026-10-11 and main deployed green (`ad309f8`, manual run). It may have been the account flag below.
- **⚠️ Actions blocked at the ACCOUNT level (2026-10-17 → 10-22).** Between 06:03 and 19:29 UTC on Oct 17 runs stopped:
  #133 got no GitHub Actions check suite at all (only Vercel/Pages/Cloudflare/Claude, stuck "queued"), the run history
  of deploy.yml + pr-checks.yml read empty (old run ids 404'd), and repo Settings still said "Allow all". The tell:
  a `workflow_dispatch` returned **"Actions has been disabled for this user."** Cause = GitHub's abuse-detection systems
  flagged the StephenBorst account for manual review as possibly conflicting with the Terms of Service; GitHub never
  named the activity (borst asked; no answer). Support (ticket) cleared it 2026-10-22; first manual run green on
  `68d54d4`, push deploys green after. While blocked nothing deploys from GitHub (nexus-landing too, same account) and
  live Workers/crons keep running; worker secrets (`wrangler secret put`) still work. **If runs stop again:** trigger a `workflow_dispatch` FIRST — that error string means
  the account, not the repo (Settings won't show it; email + support.github.com do). Repo Settings → Actions → General
  only for any other message. While that message stands, hold merges (nothing ships, no checks run). After merging, check that a run started (cloud sessions can't read Actions settings: the
  proxy 403s that path). A commit that never got a check suite gets none later: it rides the next real change or is
  merged on borst's word — never an empty commit or a close/reopen.

## Cloudflare Workers (deploy with `npx wrangler deploy` in each dir; needs CF auth)
- **nexus-lab-api** (`workers/nexus-lab-api`) → `og.nexustradinglabs.com`. This is the `AGENT_API`
  (`https://og.nexustradinglabs.com`) the frontend calls. Serves `/agent/:address` (config/state/trades/
  pending), lab KV storage. Returns the full `state` object wholesale (so extra state fields ride along).
- **nexus-agent-exec** (`workers/nexus-agent-exec`) → cron every 1 min. Executes/monitors agent positions.
  PAPER mode simulates fills (no key, no real order) and records to `state.paper_trades` (separate from
  the live Supabase `agent_trades` table). KV namespace `NEXUS_AGENT` = c3c0582ec71c4d049d0795872f39f033.
- **nexus-agent-brain** → cron, generates funding/OI signals into `agent:signal:<addr>`.
- **nexus-carry-engine** (`workers/nexus-carry-engine`) → the sector-neutral **funding-carry basket**
  sleeve (long the most-negative-funding name, short the most-positive, WITHIN each sector, so sector
  co-movement cancels and the carry survives). Two crons: hourly = the PAPER record (funding accrual,
  MTM, 24h rebalance); `*/5` = the LIVE maker re-quote, a **no-op unless `CARRY_LIVE=true`**. KV binding
  `CARRY` = `b34f3af62cfe4bc2b5d03ce9c7b55868` (state at `carry:state`). 42 tests. Full detail + the
  arming runbook live in `workers/nexus-carry-engine/README.md` — read it before touching this.
  - **⚠️ It is reached on its `*.workers.dev` subdomain, NOT a custom domain** —
    `https://nexus-carry-engine.stephenpatrick24.workers.dev` (`CARRY_API` in BOTH
    `app/pages/proof/CarrySleeve.tsx` and `app/config/assistantTools.ts`). `wrangler.toml` configures
    NO routes. This does NOT contradict the AGENT_API note above: that gotcha is lab-api-specific (its
    workers.dev is unrouted, so the custom domain is mandatory THERE). Do not "fix" the carry URL to
    an og./custom domain — none is pointed at this worker, and you'd 404 two live surfaces.
  - **⚠️ The live money path is BUILT but deployed DISARMED, and arming is OWNER-ONLY.** Guardrails:
    `CARRY_LIVE!=="true"` ⇒ no-op · no key ⇒ no-op · KV `carry:kill` ⇒ no-op · `planIsBalanced` aborts
    a skewed (directional) book · per-order notional cap · order-only key (cannot withdraw). Orders are
    **POST_ONLY** by construction. `GET /carry/live/status` → `{armed,hasKey,killed,lastLive}`. Don't
    arm it, don't set `CARRY_LIVE`, don't add the key secrets — that's borst's call, per the runbook.
  - **The finding it rests on (RV-v4):** sector-neutral at `perSide=1` is carry-dominant (85% carry,
    OOS-positive) but **the blocker is FEES, not signal** — 24h taker ≈ breakeven, 24h maker ≈
    +$19/$1000/60d (~12%/yr). Maker execution is mandatory; on taker fees the sleeve is not deployable.
  - Read routes: `/carry/health`, `/carry/status`, `/carry/record` (the public track record).
    `POST /carry/tick|reset|kill|unkill` are ops, gated by the `x-carry-token` header (never a query
    string). `carryBasket.mjs` is shared with `tools/backtest/relvalue4.mjs`, so research == deployed.
- **nexus-lab-alerts** → alerts worker.
- **nexus-landing** → `landing.nexustradinglabs.com`, separate repo `StephenBorst/nexus-landing`.
  ⚠️ NOT a Pages project (the only Pages project is `nexus-trading-lab`) — it's a **Workers
  static-assets deploy**: `wrangler.jsonc` (`name: nexus-landing`, `assets.directory: "."`),
  deploy with **`npx wrangler deploy`** from the repo root (NOT `wrangler pages deploy`). **It HAS CI (verified
  2026-09-27):** `.github/workflows/deploy.yml` in nexus-landing runs `wrangler deploy` on every push to `main`
  (repo secrets `CF_API_TOKEN` / `CF_ACCOUNT_ID` are set; 24+ green runs) — so pushing main = deployed; no manual
  step. Cloud sessions can't fetch nexustradinglabs.com / landing.* (not on the env allowlist) — check the Action run.

## Agent paper mode details
- Frontend default mode = PAPER (new users start risk-free). PAPER needs no trading key. **Default STRATEGY (2026-09-25) =
  the Basis × CVD Stack preset** — `DEFAULT_CONFIG` in `app/pages/lab/types.ts` spreads `presetById("basis-cvd-stack")`
  over a `BASE_CONFIG`, so the default can't drift from the preset (was FUNDING_ONLY, a read /proof grades NOISE).
  ⚠️ `basisConfirm` is in `EXPERIMENTAL_FILTERS_OFF`: every WHOLE-strategy load (preset, sweep row, saved/copied
  strategy — `loadStrategy`/`copyStrategy` now reset filters too) clears it, so "Basis Extreme Fade" can't silently
  keep a leftover CVD confirm.
- Track records are kept strictly separate: LIVE (Supabase) vs PAPER (`state.paper_trades`, capped 50).
- **⚠️ The 50-cap is a WINDOW, not the record (fixed 2026-09-20).** exec pops past 50, so the card's
  TRADES stuck at 50 and "since" slid forward as rows fell off. Lifetime is now accrued ONCE at close
  into **`state.paper_agg`** (`{trades,wins,losses,grossWin,grossLoss,net,firstTradeAt,lastTradeAt}`) —
  it CANNOT be rebuilt from a truncated window, so the accrual must happen at write time. Pure math in
  **`app/lib/paperStats.mjs`** (`accruePaperAgg`/`paperSummary`/`paperBlotter`/`tradeNotional`/`holdHours`,
  tested) imported by BOTH exec (accrual) and the Lab (render) so they can't disagree. lab-api ships it
  free (GET returns `state` wholesale). AgentTrackRecord shows LIFETIME tiles + a "last N · rolling" line
  naming the window. `paper/reset` clears `paper_agg` too. Live money path untouched.
- **🧾 PAPER BLOTTER** (`PaperBlotter` in `AgentPanels.tsx`): per-trade symbol/side/notional/pnl/exit/hold +
  one-line breakdowns of how losses vs wins END, and avg win/loss at the CURRENT notional only (old fat
  notionals excluded — mixing sizes makes avg$ meaningless). `notional = entry_price × qty` and hold =
  `closed_at − opened_at`, both DERIVED, so the blotter works on rows recorded before it shipped.
  ⚠️ **Real exit vocabulary** (don't invent buckets): `SL · TIMEOUT · TRAIL · BE · TP · TP_PARTIAL ·
  KILLED · WEBHOOK_CLOSE`. **There is no "signal flip" exit** — WEBHOOK_CLOSE is the nearest analogue.
  `tp_level` is stamped on PAPER slice rows only (the live Supabase insert keeps its exact column set).
- **AFTER COSTS line (2026-10-26, display only):** paper P&L (`computePnl`) carries NO fee and NO funding. `GET
  /agent/:a/paper-costs` (public) re-reads the retained rows with a taker fee on entry + exit notional and the funding
  each position paid while held (`heldFundingBps` on `oi:hist`), via `app/lib/paperCosts.mjs` (tested); `PaperCostLine`
  prints gross · fees · funding → net under the paper record. Fee = worker var `PAPER_TAKER_FEE_BPS` (the account's
  rate), else 3 bps/side labelled "assumed". A row with no recorded rate is counted in `fundingMissing`, never read as
  free. Exec and the ledger are untouched.
- API endpoints: `POST /agent/:address/paper/reset` (clear paper ledger), `POST /agent/:address/test-signal`
  (DEV-only force a paper signal; hard-refuses unless mode===PAPER). Force button is gated to
  `import.meta.env.DEV`.

## Agent multi-user build (Session 013 — 2026-05-30/31)
Migrated the single-user bot → full multi-user, non-custodial, autonomous agent. All committed to `main`.
- **Architecture:** `nexus-agent-brain` (5-min cron) iterates `agent:users`, evaluates **funding + OI-divergence
  confluence** per symbol (BOTH rules must agree — ported from the validated single-user `.bak`; the first
  multi-user brain had a stubbed `oi>0` check that fired on funding alone — fixed). Stores `market:prev:{symbol}`
  for price/OI deltas; evaluates each symbol ONCE per tick (no per-user race). `nexus-agent-exec` (1-min cron)
  reads `agent:signal:{address}`, enters/monitors/closes per user. AgentView in `app/pages/lab/index.tsx`.
- **⚠️ KV namespace gotcha (cost us hours):** brain/exec use binding `NEXUS_AGENT` = `c3c0582ec71c4d049d0795872f39f033`.
  The lab-api agent routes MUST use the SAME namespace — lab-api binds it as `NEXUS_AGENT` (also has `LAB_STORE`
  =`12c4fcbc...` for lab data). Agent keys: `agent:users`, `agent:config:{addr}`, `agent:key:{addr}`,
  `agent:state:{addr}`, `agent:signal:{addr}`, `agent:pending:{addr}`.
- **⚠️ AGENT_API URL:** frontend hits lab-api via custom domain **`https://og.nexustradinglabs.com`** (the
  `*.workers.dev` subdomain is NOT routed → 404/CF-1042). Same base as all other app API calls.
- **Orderly signing (ground truth, Handoff 012):** use `@noble/ed25519 signAsync()` + `bs58` (NOT `crypto.subtle`,
  which can't sign Orderly ed25519 seeds). Signature = **base64URL** (`+`→`-`, `/`→`_`, strip `=`). `orderly-key`
  header = the DERIVED public key (`ed25519:` + bs58(getPublicKeyAsync)), NOT a slice of the secret. GET requests
  need `Content-Type: application/x-www-form-urlencoded`; POST = `application/json`. Must POST `/v1/client/leverage`
  before each order (defaults to 1x). Market data: `GET /v1/public/futures/{symbol}` (mark_price, last_funding_rate,
  open_interest); step size from `GET /v1/public/info/{symbol}` (`base_tick`, `base_min`, `min_notional`).
- **⚠️ Order qty MUST snap cleanly to base_tick:** `Math.floor(q/tick)*tick` produces float artifacts
  (e.g. `0.0034000000000000007`) → Orderly **-1104 "does not match step size"** (intermittent, price-dependent).
  Fix: `parseFloat((steps*baseTick).toFixed(decimals))` where `decimals = -log10(baseTick)`. Also guard base_min/min_notional.
- **-1101 "margin insufficient"** = capitalPerTrade margin too close to account balance. Keep a buffer
  (balance ≈ $52 couldn't run $50 margin; dropped to $30/trade).
- **Key security (#1, Phase 1a DONE):** trading keys encrypted at rest with **AES-256-GCM** (Web Crypto, zero-cost)
  under Worker secret `AGENT_ENC_KEY` (set on BOTH lab-api + exec, same value). KV stores `v1:<b64iv>:<b64ct>`;
  exec decrypts only at signing time. Legacy plaintext passes through (re-activate to migrate). Orderly keys
  CANNOT withdraw — blast radius is trading only. Phase 1b (dedicated short-lived scoped keys via `AddOrderlyKey`
  w/ `scope`+`expiration`, default 30d) = DEFERRED/optional; 1a agreed as legit stopping point.
- **⚠️ Agent mutation auth (DONE 2026-06-11 — Bankr PR #451 security review):** EVERY agent control op
  (`PUT /agent`, `PUT /agent/config`, `DELETE /agent`, `POST /agent/:a/kill`, `bankr/activate`+`bankr/mode`
  incl. PAPER, `pending/:id/deploy|dismiss`, `paper/reset`, `test-signal`) requires `walletSig` =
  `sign_message('nexus-trading-key-v1')` in the JSON body. lab-api `ownsAgent`/`requireOwner` ecrecover it
  (`recoverEthAddress`) and 401 unless it resolves to `:address`. ONLY `GET /agent/:a` is public. Was a real
  hole: previously zero auth → anyone knowing a wallet could `kill` (force-close positions) or rewrite config.
  Web AgentView signs once (viem, cached in `sessionStorage` key `nexus_agent_sig_{addr}`) + sends walletSig on
  all 7 mutation calls; the Bankr skill must too. Don't add a new agent mutation without the `requireOwner` gate.
  NEVER accept the sig via query string (replayable/leaks to logs) — body only.
- **Exec scaling (#2 DONE):** per-symbol promise-cached `getMarkPrice` (public price fetched once/tick, not per-user)
  + bounded-concurrency batches (`BATCH_SIZE=10`, `Promise.all`). Remaining ceiling = total subrequests/invocation
  (per-user authed position reconcile is irreducible); time-sharding/Queues is the next lever at hundreds of users.
- **Reconciliation / self-heal:** before monitoring, exec fetches live Orderly position; if exchange is flat
  (manual close) it clears the stale KV record + resumes — no ghost position, no bogus trade. Fail-safe: on a
  reconcile error it manages on cached data rather than wrongly clearing.
- **⚠️ SINGLE-WRITER state ownership (race fix):** `agent:state:{addr}` is written ONLY by exec (risk counters,
  daily reset, position). The brain writes ONLY `agent:signal:{addr}` — it must NEVER write agent:state (it used to,
  to stamp `last_signal`, which raced with exec every 5 min and clobbered trades_today/daily reset → cap undercount).
  lab-api GET merges `agent:signal` into the state response (read-only) so the UI still shows last_signal. **Kill** is
  a DEDICATED key `agent:kill:{addr}` (lab-api sets "1", exec consumes+deletes) so an emergency stop can't be lost to
  a state-write race; legacy `state.kill_requested` still honored. Deactivate stays safe via key deletion regardless
  of the active flag. Verified live: 10 real autonomous trades logged, +$ net, counters intact post-fix.
- **Onboarding (#3 DONE):** Config tab has how-it-works panel, live key-status indicator (detected/encrypted vs
  missing — must place ONE manual trade first to generate the Orderly key), and a security disclaimer on activate.
- **ASSISTED vs AUTONOMOUS:** ASSISTED writes a thesis to `agent:pending` (deduped per cooldown) surfaced in the
  Status tab for manual review — never executes. AUTONOMOUS enters/manages real orders within risk params.
- **Controls:** Flip ASSISTED = pause new entries (still manages open position). DEACTIVATE = stop + delete key
  but LEAVES position open/unmanaged. KILL = close position + delete key + deactivate (full stop, must re-activate).
  Rule: agent must be FLAT before you trade manually on the same account (positions net together; agent tracks KV).
- **Verified live:** TP/SL/TIMEOUT closes, signing, reconcile self-heal, encrypted-key round-trip, Supabase logging
  + History read (lab-api also needs `SUPABASE_URL`/`SUPABASE_ANON_KEY` secrets — was missing, caused empty History).
- **Deploy:** frontend → push `main` (CI → Cloudflare Pages). ⚠️ CI's deploy.yml now redeploys **nexus-lab-api,
  nexus-agent-exec, nexus-agent-brain, AND nexus-carry-engine** from committed source on every push to main — so
  COMMIT worker changes or CI overwrites manual deploys (secrets persist; wrangler deploy only pushes code; a
  var like `CARRY_LIVE` set ONLY in the dashboard is overwritten by the committed wrangler.toml — set it in the
  file). The other workers (nexus-ledger-anchor, nexus-lab-alerts) are still manual `npx wrangler deploy`
  per dir. Worker observability logs enabled in each wrangler.toml (`[observability.logs] enabled=true`).

## Bankr agent control (chat-deploy the agent — Phase A+B SHIPPED, 2026-06-02)
Bankr/Farcaster users can deploy/control the autonomous agent by chat. Two additive lab-api routes
(spec: `docs/bankr-agent-spec.md`; skill drop-in: `docs/bankr-skill-agent-module.md`):
- **`POST /agent/:address/bankr/activate`** `{mode, config?, walletSig?, confirm?}` — PAPER needs no key;
  ASSISTED/AUTONOMOUS derive the order-only key from `walletSig` (sign_message('nexus-trading-key-v1'),
  same auth as `/trade`) + the registered `accountId` (from `user:{addr}` in LAB_STORE), encrypt at rest,
  store `agent:key`. **AUTONOMOUS requires `confirm:"GO LIVE"`** (else 409). Clears stale `agent:kill` on activate.
- **`POST /agent/:address/bankr/mode`** `{mode, walletSig?, confirm?}` — flip mode; provisions the key on
  the first live flip; AUTONOMOUS gated by confirm.
- **Key derivation (ground truth):** `seed = SHA-256(walletSigBytes)` (32-byte ed25519 seed) → `bs58Encode(seed)`
  = the secret the exec's `bs58.decode`+noble signer expects. Helpers `bs58Encode` + `agentSecretFromWalletSig`
  in lab-api (verified round-trip with the `bs58` pkg). Auth = possession of a valid walletSig (only the wallet
  owner can produce it via Bankr) — NEVER address-only (would let anyone arm someone else's agent).
- Status/fund/kill reuse existing routes (`GET /agent/:addr`, `/deposit/prepare`, `DELETE`, `/kill`). Capital
  guardrail (avoid -1101): suggest `capitalPerTrade ≈ floor(freeCollateral*0.6)`.
- **✅ Bankr deposit flow LIVE-VERIFIED (2026-06-10):** ran a real end-to-end deposit through
  `/proxy/bankr-deposit` on a funded Bankr wallet → both Arbitrum txs confirmed `status:0x1` (approve
  `0xbcea3e25…721f18bc` to USDC; deposit `0x81033f70…d25eed1a2` to Orderly Vault `0x816f72…67e9`). The
  skill deposits ONLY to the **trading balance** (perp collateral, withdraw anytime, no lockup) — it
  CANNOT use **OmniVault** (`0x70fe7d65…`, Orderly's managed-fund product, 48h redemption window).
  ⚠️ Orderly Dev-Rel (Wuzhong) confirmed external brokers can't `allowBroker` into OmniVault "at this
  stage" — so the earlier OmniVault listing ask was a phantom requirement; the standard broker vault
  was always the right path and works out of the box. Don't re-chase OmniVault.

## Agent signal modes + config control surface (`brain/logic.mjs` `deriveSignal`)
- **`signalMode`** (user-picked): `CONFLUENCE` (default, conf 80 — funding extreme AND OI-divergence must agree),
  `FUNDING_ONLY` (65), `OI_ONLY` (65) = FREE; `MOMENTUM` (60, trade WITH a price move > threshold) and
  `MEAN_REVERSION` (60, FADE the move) = **PRO** (`PRO_AGENT_STRATEGIES` in `app/config/subscription.ts`).
- **Thresholds (per user):** `fundingThreshold` (%, def 0.01), `oiChangeThreshold` (%, def 0), `priceChangeThreshold`
  (%, def 0.5 — for momentum/mean-rev). Plus risk/exec: `symbols`, `leverage`, `capitalPerTrade`, `tpPercent`,
  `slPercent`, `maxHoldHours`, `maxTradesPerDay`, `maxDailyLossUsdc`. ALL user-set, read LIVE each cycle (changes
  apply to next signal + to managing an open position). Brain is per-symbol RAW deltas; `deriveSignal(raw,config)`
  applies each user's mode/thresholds.

## 3Commas-informed agent adaptations (SHIPPED 2026-06-30) — spec `docs/3commas-adaptations-spec.md`
Studied 3Commas; took only the mechanics that fit the funding-edge + trustless-grading identity. All on `main`,
pure-logic-first with `node:test`. Positioning: "3Commas automation without the trust problem."
- **Multi-TP scale-out + trailing stops (FREE):** `evaluateExit(pos,pnlPct,holdMs,config)` in exec `logic.mjs`
  supersedes `exitReason` — returns `FULL_CLOSE`/`PARTIAL_TP`/`TRAIL_UPDATE`/null (hard-stop priority SL→TIMEOUT→trail
  over TP). Config `takeProfits:[{pct,sizePct}]` + `trailingStopPct`. `partialClose()` sends reduce-only slices, logs
  per-slice `agent_trades` rows (`parent_id`/`exit_seq` cols — migrated). `normTakeProfits` keeps legacy single-TP
  behavior. Backtest finding: **trailing HURTS in chop, scale-out mildly helps.**
- **Signal webhook / TradingView (PRO):** per-user secret token in URL = auth (order-only scope, rotatable).
  `POST /agent/hook/:token {action:BUY|SELL|CLOSE,symbol,passphrase}` → `parseWebhookAlert` (lab-api logic.mjs) →
  writes `agent:webhook_signal:{addr}` (600s TTL); exec consumes it before the holding check (CLOSE flattens even
  while holding; OPEN bypasses cooldown, no stacking). Owner-authed PRO `/agent/:a/webhook/(enable|rotate|disable)`.
- **DCA / safety orders (PRO):** whole ladder fits inside `capitalPerTrade` (base = capitalPerTrade/Σvs^i), reuses the
  balance guardrail. `config.dcaEnabled`+`config.dca{maxSafetyOrders,safetyOrderStepPct,safetyOrderStepScale,
  safetyOrderVolumeScale}`. exec has a SEPARATE monitor path: P&L off blended `avg_entry`, TP off avg, `addSafetyOrder`
  averages in via `nextSafetyOrder`/`blendAvg`, slPercent stop only fires once the ladder is spent. Daily-loss cap +
  kill switch stay absolute. Server-enforced 402 `pro_dca_locked`.

## Strategy workbench (SHIPPED 2026-06-30/07-01) — full detail in memory `strategy-workbench-and-followups`
The moat-aligned answer to "let users build/validate strategies." Loop: pick STYLE → compose (Config tab) → Test →
Sweep → Save → Publish → Community board → COPY → activate → graded.
- **Backtest engine** `workers/nexus-lab-api/backtest.mjs` — imports the REAL deployed `deriveSignal` (brain) +
  `evaluateExit`/`computePnl` (exec) so results reflect live behavior (wrangler bundles the cross-dir imports; ONE
  engine, `tools/backtest` runner imports it too). `POST /agent/backtest` (single) + `/agent/backtest/sweep` (ranked
  ~27-config grid), both **PRO** (walletSig→ecrecover→walletIsPro). Config-tab BACKTEST card (Test/Sweep buttons).
- **⚠️ Data reality:** Orderly has price OHLC + funding-rate history but **NO OI history** → CONFLUENCE/OI_ONLY are
  NOT backtestable (flagged `untestable` to UI). Only MOMENTUM/MEAN_REVERSION/FUNDING_ONLY + exits are. First 60d
  sweep: EVERYTHING net-negative, least-bad = FUNDING_ONLY extreme threshold → drove selective house defaults
  (`DEFAULT_CONFIG` fundingThreshold 0.02, maxTradesPerDay 4). **Agent net-negative = the #1 real constraint.**
- **OI history logging:** brain records hourly `{t,price,oi,funding}` into `oi:hist:{symbol}` (core BTC/ETH/SOL +
  watchlists, independent of position state — bug fixed where it only ran for flat users). `GET /agent/oi-history/
  :symbol`. **✅ OI→BACKTEST WIRE SHIPPED (don't re-derive).** `backtest.mjs` `makeOiChangeAt` builds a NO-LOOKAHEAD
  fractional OI-delta from oi:hist; `runBacktest` feeds it into `deriveSignal` per bar; `backtestConfig`/`runSweep`/
  `walkForwardValidate` all take `oiHistBySymbol`. `strategies.mjs loadOiHistForBacktest` gates on coverage
  (`OI_BACKTEST_MIN_DAYS=14`, `OI_BACKTEST_MIN_SAMPLES=200`, min across the universe) → `oiMature`; index.js passes
  real OI in ONLY when mature, else CONFLUENCE/OI_ONLY are flagged `untestable` + the backtest routes surface
  `oiTested`/`oiCoverage`/`oiWindowDays` + honest notes, rendered by `AgentBacktestCard.tsx`. So CONFLUENCE lights up
  AUTOMATICALLY the moment the gate clears (brain caps oi:hist at 2200 pts ≈90d hourly). Tests: `backtest.test.mjs`
  proves the no-lookahead lookup + CONFLUENCE fires WITH recorded OI / abstains WITHOUT it (no fabricated divergence).
  To confirm live maturity: run a CONFLUENCE backtest in the Lab — the note reads either "tested over Nd of recorded
  OI" or "still maturing (Nd/14d, Ns/200)". **CONFLUENCE was NOT-yet-testable = STALE; it is wired + self-gating now.**
- **⚠️ OI maturity is PER-SYMBOL (fixed 2026-09-20 — the TEST-vs-VALIDATE split gate).** The gate used to be
  `min(days)/min(samples)` across every requested symbol. `/agent/backtest` asks about the CONFIG's symbols
  (BTC…), `/agent/validate` asks about a hardcoded 6-symbol `VALIDATE_UNIVERSE` incl. **BNB/XRP/LINK — which the
  brain only records when a user WATCHLISTS them** (it logs core BTC/ETH/SOL + watchlists). So one never-recorded
  symbol zeroed the min → same wallet, same session: TEST said "tested over 81d", VALIDATE said "still maturing
  (0/14d)". Now `loadOiHistForBacktest` returns `perSymbol[{symbol,days,samples,mature}]` + `matureSymbols` /
  `staleSymbols` / `oiHistMature` (only mature series reach the engine) / `matureMinDays` / `anyMature`; strict
  `oiMature` (ALL mature) is kept for back-compat. Callers RUN THE MATURE SUBSET and name the excluded markets
  instead of failing the whole run — `revalidateStrategy` had the identical bug (published CONFLUENCE strategies
  were pinned at `pending_oi` forever). **`MIN_VALIDATE_SYMBOLS=2`** — a walk-forward on ONE market would let
  `robustnessVerdict` hand out ROBUST off a single symbol, which is exactly what it exists to fail. Routes return
  `oiCoverage`/`excludedSymbols`/`strategyLabel`/`gatesSkipped`; `AgentBacktestCard` renders per-symbol coverage
  chips. Tests: `strategies.test.mjs` (incl. 2 regression tests pinning the split).
- **⚠️ A backtest CANNOT simulate `respectRegime` or `respectSmartMoney`.** `runBacktest` calls
  `deriveSignal(raw, config)` with NO regime/consensus args, and `deriveSignal` skips those gates when the arg is
  absent — so backtesting a regime-gated config silently tests the UN-gated version. **Session + volatility(ATR) +
  invert + funding-percentile ARE simulated** (runBacktest supplies `raw.hourUtc`/`raw.atrPct`). The shipped
  **"Regime-Gated Invert" preset uses vol+session, NOT `respectRegime`** — so it IS faithfully tested; its only
  unsimulated field is `maxSignalAgeSec` (a live latency guard). Surfaced via `backtestGateSupport()`.
- **Strategy NAMING:** `app/lib/strategyLabel.mjs` (shared by worker notes + the Lab card, so it can't drift) —
  a preset is a COMPOSITION, and labelling an INVERTED config "CONFLUENCE" described the opposite trade. invert+gates
  → "Regime-Gated Invert"; invert alone → "Inverted <mode>"; gates alone → "Gated <mode>". Tested.
- **Strategy library + sharing:** `/agent/:addr/strategies` CRUD (save/delete owner-authed, list public) + `/publish`
  toggle; `GET /agents/strategies/public?style=` ranks public strategies by the **author's GRADED record** (not
  backtest — keeps discovery on-moat), optional style filter. Config-tab STRATEGY LIBRARY + COMMUNITY STRATEGIES cards.
- **Trading STYLE** (`app/config/agentStyles.ts`): Day/Swing presets + `deriveStyle` (by maxHoldHours). Scalping
  (sub-minute) + position (buy-and-hold) intentionally ABSENT — don't fit a 1-min-cron funding-edge agent on hourly
  data. `maxHoldHours` UI cap lifted 48→336h for swing. Active strategy shown on AGENT STATUS + agent feed entries.
- **⏳ Multi-strategy concurrency (deferred):** the RIGHT path is one **Orderly sub-account per strategy** (NOT separate
  wallets = bad UX, NOT multi-position-one-account = perps net per symbol/account). Sequence AFTER a proven edge
  (concurrency multiplies edge). Bonus: sub-accounts → per-STRATEGY graded records → stronger marketplace ranking.

## ⭐ Signal engine — the AXIS SCOREBOARD (CURRENT, supersedes the funding-fade flagship)
The engine evolved past funding+OI confluence. The scoreboard **graded our own old flagship (funding fade) as
NOISE** (~46% hit, negative bps over 2.5k samples) — the edge migrated to **BASIS + a conditioner stack.**
- **The reads (orthogonal signal stack):** spot-perp **basis** (perp premium/discount — grades fade QUALITY;
  `flow.mjs` on OKX), **CVD** (aggressor flow), **liq-flush** (`liquidations.mjs`), **smart money**, **OI**,
  order-book imbalance, **RSI reset** (uptrend continuation), and **vol regime = contango/backwardation**
  (Deribit DVOL term structure, `deribit.mjs`/`flow.mjs` — backwardation favors fades, contango = trend). Each
  self-logs hourly (`basis:hist`/`cvd:hist`/`liq:hist`/`sm:hist`/`oi:hist`/`candle:hist`).
- ⚠️ **BASIS ≠ CONTANGO** (don't fuse them): basis = spot-vs-perp price = the fade *signal*; contango/backwardation
  = the options vol *regime* = a *conditioner* (when fades work), not a strategy.
- **The SIGNAL SCOREBOARD** = `GET /intel/axis-backtest` (worker `axisbt.mjs` `runScorecard`) → rendered by
  `app/pages/proof/index.tsx` (`SignalRow`/`Stat`), shown on **/proof** AND the Feed **SIGNALS** tab. **It grades
  our OWN reads the way we grade traders:** forward returns, no lookahead, pooled across ~12 core markets,
  first-half/second-half **walk-forward stability**. Horizons 4/12/24h.
  - **Tiers:** `PREDICTIVE` (enough samples AND positive AND stable) > `PROMISING` (positive, not stable) >
    `NOISE` (flat/neg) > `ACCRUING` (code `INSUFFICIENT` — not enough history yet). *"A read is not an edge until
    it's PREDICTIVE."* Row metrics: **horizon · hit rate · avg edge (bps, 100=1%) · samples · stable.**
- **⚠️ The stack method (the moat):** take a basis fade ONLY when a second, harder-to-arb read AGREES at the same
  hour (`basisXcvd`/`basisXsmart`/`basisXliq` in `axisbt.mjs`) — no-lookahead, keep only conditioners that lift
  stability. Rare intersections → small n → flagged INSUFFICIENT honestly.
- **Timeline (real):** **Sept 14 2026** = first maturation gate — funding-fade graded NOISE, `basis_extreme` the
  first PREDICTIVE axis (but thin/lumpy). **Oct 15 2026 15:00 UTC** = scheduled **Routine
  `trig_01E1U5mnh4qcNMqFDxQKzJcx` "Re-validate Nexus engine — basis + conditioner stack"** → confirm the basis
  stack holds on a real sample (basis:hist/cvd:hist are younger, so obs are still low: 22–203). ⚠️ The date is a
  ROUTINE, not a hardcoded string in the worker — don't grep code for it and conclude "no date."
- **✅ FIRST SCOREBOARD READ WIRED TO THE AGENT (2026-09-20): `BASIS_FADE`.** The gap was total — the brain had
  ZERO references to basis and `deriveSignal` had no such mode. Now: the rule lives ONCE in
  **`app/lib/basisFade.mjs`** (`basisExtremeSide` / `basisFadeFromHistory`, defaults window 168 · minWarmup 48 ·
  p90) and BOTH `axisbt.basisExtremeEvents` (grading) and the brain (trading) call it, so the traded signal cannot
  drift from the graded read. Brain reads `basis:hist:{BARE}` — lab-api's hourly `snapshotFlow` writes it into the
  SAME `NEXUS_AGENT` namespace, so it's ONE KV get, opt-in via `needBasis` (no cost to other agents). Stale >3h or
  under warmup ⇒ no signal, **never a fallback to funding/OI** (tested). Preset `basis-extreme-fade`
  (EXPERIMENTAL · PAPER, $50/5x, 12h hold, 3 trades/day, $10 daily stop). ⚠️ `POST /agent/backtest` REFUSES
  BASIS_FADE with an honest note — basis history is not in the replay, so it would return a silent "0 trades".
  **→ SUPERSEDED 2026-09-24: BASIS_FADE IS BACKTESTABLE (see "Basis replay" below).**
  ⚠️ **Bug the tests caught: `{ ...DEFAULTS, minWarmup, pct }` spreads `undefined` OVER the defaults when the caller
  omits opts → thr `undefined` → the signal NEVER fires. Coalesce per field.** ⚠️ PREDICTIVE grades the READ, not a
  strategy — exits/sizing/fees are unvalidated and it is NOT walk-forward robust. PAPER, second wallet, own record.
- **✅ BASIS × CVD STACK WIRED (2026-09-24): `BASIS_FADE` + `basisConfirm:"CVD"`.** Conditioner rules live ONCE in
  **`app/lib/basisStack.mjs`** (`hourBucket`/`priceByHour`/`classifyCvdDivergence`/`cvdSideForRow`/`basisCvdConfirm`) —
  axisbt's `cvdDivergenceEvents` and lab-api `flow.mjs` (re-export) use it, and the brain calls `basisCvdConfirm` with the
  basis obs hour (`basisFadeFromHistory` now returns `t`). Brain reads `cvd:hist:{BARE}` + `oi:hist:{PERP}` (same KV) only
  when someone opted in (`needBasisCvd`). Absent/failed CVD ⇒ sits out with the reason, never a pass. **Parity test**
  (`app/lib/basisStack.test.mjs`) proves live gate == scoreboard `basis_x_cvd` hour-by-hour on a synthetic tape. Preset
  `basis-cvd-stack` (PAPER). `AXIS_PRESET` (strategyPresets.ts) maps scoreboard axis → preset trading the EXACT rule
  (basis_extreme, basis_x_cvd only) — the /proof SignalRow shows "Load … in the agent →" (forces PAPER via
  `deployToAgent`); unmapped PREDICTIVE reads say "research read — not an agent mode yet".
- **✅ BASIS × SMART MONEY WIRED (2026-09-24): `basisConfirm:"SMART"`.** `basisSmartConfirm` + shared `smByHour` in
  basisStack.mjs (axisbt's smart_fade/basis_x_smart import it); brain reads `sm:hist:{BARE}` (lab-api's hourly
  smart-money cron, same KV) only when opted in (`needBasisSmart`). Agent config = 3-way CONFIRM selector (OFF / CVD /
  SMART MONEY) on BASIS FADE. **Deliberately NOT a preset and NOT in `AXIS_PRESET` yet** — gated on the Oct-15
  re-validation; if it holds, add a `basis-smart-stack` preset + `basis_x_smart` entry (2 lines).
- **✅ BASIS × LIQ-FLUSH WIRED (2026-09-25): `basisConfirm:"LIQ"`.** `classifyFlush` MOVED (unchanged) from lab-api
  `liquidations.mjs` (now re-exports it) into `app/lib/basisStack.mjs`, plus `liqFlushEventsFromHist` (axisbt's
  `liqFlushEvents` delegates to it) and `basisLiqConfirm` (classifies only the rows in the basis hour, each vs its own
  prior history, last-event-wins — same answer as the grader, cheap per bar). Brain reads `liq:hist:{BARE}` only when
  opted in (`needBasisLiq`); replay `makeBasisAt(...,{needLiq})`; loader `needLiq`; label "Basis × Liq-Flush Stack".
  Agent CONFIRM selector = OFF / CVD / SMART MONEY / LIQ FLUSH. **MANUAL only — no preset, not in `AXIS_PRESET`, not in
  the basis sweep grid** until Oct-15 rules. Parity tests: 3 seeds × with/without same-hour rewrites + coverage guard.
- **✅ BASIS REPLAY — BASIS_FADE is backtestable / sweepable / walk-forwardable (2026-09-24).** `backtest.mjs`
  `makeBasisAt(flow,{needCvd,needSmart})` evaluates the SAME shared rules the brain calls (`basisFadeFromHistory` →
  `basisCvdConfirm`/`basisSmartConfirm`) on each series' PREFIX `t <= barClose` (binary-search, memoized per bar) —
  no lookahead, no second implementation. `runBacktest(..., basisAt)` merges it into `raw` at the bar CLOSE (entry
  fills at `c.c`). `backtestConfig`/`walkForwardValidate` take `flowBySymbol`; `runBasisSweep` = confirm (none/CVD/
  SMART) × 4 exits × holds 4/12/24h, ranked by net with per-row `posSymbols` (breadth — prefer it over best-net).
  `strategies.mjs loadFlowHistForBacktest` reads basis/cvd/oi/sm hist, per-symbol maturity
  (`BASIS_BACKTEST_MIN_DAYS=14`, `…_MIN_SAMPLES=200`, binding = thinnest series the config needs), names excluded
  markets, returns `windowDays` → routes SIZE THE REPLAY to recorded coverage (empty pre-history would read as losing
  folds). Routes: `/agent/backtest`, `/agent/backtest/sweep`, `/agent/validate`, + publish-time `revalidateStrategy`
  (`pending_basis` badge). Labels: "Basis Extreme Fade" / "Basis × CVD Stack" / "Basis × Smart Stack". Tests:
  `backtest.basis.test.mjs` (poisoned-future no-lookahead, equals-the-brain, subset, stale, sweep, loader). Perf: full
  3-mkt×60d×36-variant sweep ≈1s CPU. ⚠️ `maxTradesPerDay` is NOT simulated by runBacktest (true for all modes).
- **📊 FIRST REAL BASIS RESULTS (2026-09-24, run in-browser by Ember, 33d of recorded history, fees on).** Sweep
  (BTC/ETH/SOL, 36 variants): Basis × CVD owns the top; best row +$47.78 · 76.9% win · **13 trades** · 3/3 mkts.
  Plain Basis Extreme also nets positive but needs 61–84 trades (churn + fee drag). Walk-forward (6 mkts × 4 folds)
  on a *gated* basis variant: **NOT ROBUST** — +$3.72, 3/6 markets green, 25% folds positive; SOL carries it,
  XRP/LINK zero positive folds. ⚠️ Read with the sample size: 9–13 trades over 33d is a THIN, in-sample result —
  the best sweep row is the overfit a sweep invites. Don't curate the market list to SOL (that's curve-fitting);
  let the window grow (Oct-15 re-validation ≈ 54d).
- **⚠️ Sweep-apply bug (FIXED 2026-09-24):** applying a sweep row merged onto the editor's experimental filters, so a
  saved config with INVERT still on tested the mirror image (+$12.04 → −$21.33). Sweep rows are graded WITHOUT
  filters → `applySweepConfig` resets `EXPERIMENTAL_FILTERS_OFF` (invert/regime/smart/session/vol/volScaled/
  breakeven; lives in `app/utils/agentPrefill.ts`) before applying the row. **Same rule for EVERY whole-strategy load
  (fixed 2026-09-25 after Ember hit it on a preset):** Quick-start presets, scoreboard "Load", Proof "Deploy", and
  trader COPY all replace the filter set; `deployToAgent(..., { replaceFilters: true })` sets a flag the RECEIVER
  applies (JSON drops `undefined`, so the sender can't clear fields). Partial hand-offs (Intel symbol, thesis) keep
  the user's filters. `strategyLabel` now names filtered/inverted basis runs ("Gated …"/"Inverted …")
  and the Backtest card prints **TESTED AS: <label>** (amber when inverted).
- **⚠️ Proof hero receipts rule:** every receipt on `FeaturedLead` must be true of the EXACT preset its Deploy button
  loads. Ember's first cut printed $ figures from a user-EDITED config next to the preset's button — replaced with
  preset-true receipts. **✅ Clean preset run (2026-09-25, Ember, TESTED AS "Basis × CVD Stack", no edits, 33d, fees
  in):** backtest +$22.62 · 78.6% · 14T (BTC 2T +$2.39 · ETH 8T +$10.32 · SOL 4T +$9.91); walk-forward (6 mkts × 4
  folds) **NOT ROBUST** — +$32.06, 4/6 mkts green, 42% folds (BTC 1/4 · ETH 3/4 · SOL 3/4 · BNB 0 trades · XRP 3/4
  +$11.86 · LINK 0/4 −$2.43). These are on the hero now, dated. The dirty run's "XRP fails" was config contamination.
  ⚠️ Fold consistency counts EMPTY folds as non-positive (BNB = 4 empty folds) — conservative by design; at 14 trades
  the verdict is sample-limited, not a clean fail. Don't loosen the math to make it pass; let history grow.
- **⚠️ HOLD-HORIZON MISMATCH (found 2026-09-25, Ember's catch) + the EXIT-MATCHED GRADE.** Both wired presets exit
  TP 2.5 / SL 2 / **maxHoldHours 12**. Sept-25 per-horizon grades for basis_x_cvd: **4h PREDICTIVE (+23.4bps n29) ·
  12h NOISE (−4.6bps, n32, NOT stable) · 24h PREDICTIVE (+168.3bps, 76%, n25)** — the presets time out in the one
  window the scoreboard grades NOISE (basis_extreme 12h = PROMISING, not stable). And the headline R PREDICTIVE is
  graded on the FROZEN R contract (1.2×ATR stop, 1.5R, 168h), NOT the preset exit. Non-monotonic at n≈30/bucket →
  may be noise, but it's a real live/graded mismatch. **Fix = measurement, not a preset edit:** the scorecard now
  carries a per-axis **`exit`** block for reads a preset trades — the read walked through the PRESET's own exit on
  the logged hourly candles via the backtest's **`stepExit`** (extracted from `runBacktest`, which now calls it — ONE
  exit path → exec `evaluateExit`), adverse-extreme-first, right-censored (no exit by end of data ⇒ left out), NET of
  3bps/side → `{verdict, samples, hitRate, netBps, stable, exits:{TP,SL,TIMEOUT}, avgHoldH}`. Informational — does NOT
  change the read's verdict. Contracts in **`app/lib/axisExits.mjs`** (`AXIS_EXITS`), pinned to strategyPresets.ts by
  `axisExits.test.mjs` (text-parsed; also asserts every `AXIS_PRESET` has a contract). Cache key `axisbt:v2`. /proof
  SignalRow now shows every horizon (not just best) + an "AS THE PRESET TRADES IT" line. **The live Basis × CVD Stack
  paper run stays 12h = the control group — don't edit it;** a 24h variant is a Lab test (Load → 24h → Test+Validate),
  decided at Oct-15. Tests: `workers/nexus-lab-api/axisbt.exit.test.mjs`.
  **First live exit read (Sept 25):** basis_x_cvd via preset exit = PROMISING +3.2bps net, 48%, n33, NOT stable, exits
  TP4/SL6/TIMEOUT23 · basis_extreme via preset exit = **NOISE −8.3bps net, n299**, TP50/SL66/TIMEOUT183. The 12h cap,
  not the TP, decides most trades — the mismatch bites.
  **+ `exit24h` (same day):** a 24h-hold copy of the preset exit (same TP/SL) graded BESIDE the 12h `exit`. Both now
  graded as the agent trades: `tradeableExitTrades` = ONE position per market (skip events while open), a SHARED
  entry window (entries ≥24h before each market's last candle, so neither variant sees trades the other can't), and
  an **`oos`** sub-block = trades entered after `EXIT_OOS_CUTOFF_MS` (2026-09-25 04:00 UTC) — 24h was PICKED from this
  data, so its in-sample grade flatters it; oos is the honest test. Cache `axisbt:v3`. Baseline (07:26 UTC):
  basis_x_cvd 12h PROMISING +11.9bps n28 not stable (TIMEOUT 19/28) vs **24h PREDICTIVE +57.8bps 63% n27 stable**
  (TP11/SL8/TIME8); basis_extreme 12h NOISE −10.0 n148 vs 24h PROMISING +6.4 n127 not stable. Decide at Oct-15 on oos.
  **24h Lab run (borst, Sept 25, only maxHoldHours 12→24):** backtest +$31.35 · 84.6% · 13T (vs 12h +$22.62/14T);
  walk-forward **NOT ROBUST** +$45.46, 4/6 mkts, 42% folds (vs 12h +$32.06) — better capture, same robustness, tiny
  n, in-sample. Routine compares Oct-15 reads against this datapoint (doesn't re-recommend the test).
  **Forward PAPER A/B (from Sept 25):** 12h control `0x9A30…cB28` vs 24h variant `0xa77c…a9a7`, identical config
  except maxHoldHours. Both ledgers RESET Sept 25 (old CONFLUENCE-era ledgers archived in `docs/paper-archive/`) —
  reset, not date-filter, because `paper_agg` is accrued at close and can't be split by date. Oct-15 routine reads
  both via public `GET /agent/:addr` (step 2c) with a guard if `firstTradeAt` predates the reset.
  **Third arm (Sept 25):** `0x325da3ed…95de` — PAPER Basis × CVD, 24h, meant for all 9 mature markets; reset 23:09:29Z.
  ⚠️ **An EMPTY `config.symbols` = the brain evaluates NOTHING** (it loops the listed symbols; there is no "all" default) —
  the arm was set up with `symbols: []`. ⚠️ All three paper wallets carried a leftover `takeProfits` scale-out
  [1%×75%, 2%×25%] that OVERRIDES `tpPercent` in exec (`normTakeProfits`) → they trade a different exit than the graded
  contract (single TP 2.5). The preset itself has no takeProfits.
  **✅ FIXED + CLEAN START = 2026-09-26T00:04:16Z (epoch 1790381056000) for ALL THREE** — borst removed the scale-out
  on all three, set the third arm to the nine, re-reset; verified live (0 trades each). The 12h wallet has NO
  `paper_reset_at` (the Lab hid RESET on an empty record — fixed: RESET now also shows when there's no start stamp), so
  parity/`since` must be passed explicitly. ⚠️ **The routine prompt is NOT read from the repo doc** — the trigger stores its
  own copy, and agents can't edit an http_api routine. After editing `docs/routines/revalidate-basis-2026-10-15.md`,
  borst must PASTE it into the routine (claude.ai/code/routines/trig_01E1U5mnh4qcNMqFDxQKzJcx). Until Sept 26 it ran a
  Sept-25-17:18 copy with no third arm / two-sided basis / drift notes. **Re-synced by borst 2026-09-26 05:27 UTC — routine prompt == the doc (verified char-for-char).**
  ⚠️ The 12h wallet also has `fundingPercentileMin:95` (leftover) — INERT on BASIS_FADE (brain applies it to
  FUNDING_ONLY/CONFLUENCE only), so the A/B still differs only in hold.
- **✅ LIVE-vs-GRADED PARITY (2026-09-25):** `app/lib/paperParity.mjs` (`paperParity`/`axisForConfig`/
  `entriesFromPaperTrades`/`unsimulatedFilters`, tested) + public **`GET /agent/:addr/parity?since=&until=`**. Pairs
  each paper entry (scale-out slices collapsed by `parent_id`) with the graded event it traded (same coin + side,
  entry 0–3h after the basis obs) and lists every graded event the agent was FREE to take but didn't. A miss is
  "explained" only if the agent had NO free moment in the event's ~1h action window (walk of [open, close+15m
  cooldown) intervals — one position at a time across ALL markets), or a daily cap (trailing 24h, "likely"), or
  another market won the brain's single per-wallet signal. Leftovers = DRIFT; regime/smart/session/vol filters →
  UNVERIFIABLE (not simulated by the grader). `fundingPercentileMin` + `maxSignalAgeSec` deliberately NOT counted
  (inert on BASIS_FADE / latency-only). `paper/reset` now stamps `state.paper_reset_at` → default window start.
  **⚠️ Parity counts the OPEN position (fixed 2026-09-26).** The ledger (`paper_trades`) holds CLOSED rows only, so the
  trade the agent was IN read as an "unexplained miss" → false DRIFT (Sept 26: LINK LONG graded 16:17 UTC, agent entered
  16:21 and was still holding). The route now passes `state.current_position` (paper) as an entry with `closedAt:null`
  (`open:true` in the report). Entries are keyed by (market, side, opened_at), so paper TP_PARTIAL slices — which carry NO
  `parent_id` — collapse with their position. Before calling DRIFT a brain problem, check the open position.
  **Daily caps are judged on the wallet's OWN day (fixed 2026-10-23).** The exec resets `daily_pnl` / `trades_today` 24h
  after `state.last_reset`; parity used the trailing 24h before each event, which pulled in a win from before the reset
  and flagged the 24h arm `0x325D…` DRIFT on Oct 22 (AVAX 08:17, BTC 09:17) when the $10 daily-loss stop had fired
  (−$10.07 since 18:31). The route now passes `lastReset`; days step back from it (~1 min/day drift, still "likely"); a
  cap that lifts inside the action window explains nothing. Replayed live: all three paper wallets CLEAN.
  **Full paper wallets:** graded-exit wallet (12h control until 2026-10-16) `0x9A3012988d60D61b34660BE06a321F7BF7bCcB28` · 24h arm
  `0xa77ca113f39405b50617c2cc9ba5d6e3ced4a9a7` · nine-market 24h `0x325Da3ed024f533764407524918a847bCb3f95DE`.
- **⏸ OCT-15 PREP — STAGED, ALL OFF (2026-09-27, PRs #46 + 2/2).** Nothing below trades or serves until a verdict:
  (1) `tools/oct15/holdDecision.mjs` = the pre-registered 12h-vs-24h rule (oos exit grades + paper A/B since the clean
  start; `RULES` thresholds). (2) lab-api `GET /signals/basis` = the future x402 source, 404 `not_live` until
  `BASIS_SIGNALS_LIVE` (commented in lab-api wrangler.toml); `bankr-x402/nexus-signals-basis.ts` + README runbook.
  (3) **Basis × Smart preset** `STAGED_BASIS_SMART` in strategyPresets.ts behind the code constant
  `OCT15_BASIS_SMART_LIVE = false` — ON joins the preset list + `AXIS_PRESET.basis_x_smart`; the flip ALSO needs a
  `basis_x_smart` AXIS_EXITS contract (axisExits.test.mjs fails otherwise). (4) **Two-sided basis wiring:** config
  `basisAnchor: "MEAN"` → the brain reads `basisDeviationFromHistory` (basisFade.mjs) into `raw.basisDev*` (+ the same
  CVD gate) ONLY when worker var `BASIS_TWO_SIDED_LIVE="true"` (commented in the BRAIN's wrangler.toml). deriveSignal's
  `twoSidedBasisView` means a MEAN config never trades the zero-anchored read — flag off ⇒ sits out "staged (off)";
  MEAN × SMART/LIQ ⇒ "not graded". Backtest replays MEAN faithfully (`makeBasisAt({twoSided})`); label "Two-Sided Basis
  (× CVD Stack)"; parity axis basis_dev / basis_dev_x_cvd. Parity test `app/lib/basisTwoSided.test.mjs` (3 seeds × same-hour
  rewrites, both sides must fire) + a guard that FAILS if the flag is set — turning it on means editing that guard in
  the same reviewed PR, and only after it grades PREDICTIVE with BOTH sides represented. No UI selector yet.
- **✅ OCT 15 RESULT = `docs/routines/oct15-results.md` (read + applied 2026-10-15).** The routine FAILED (usage limit,
  37s, no report); the checks were run by hand from the same public endpoints. **Nothing cleared.** Basis × CVD
  HOLDS (PREDICTIVE +0.19R n62 stable, LONG beats 97.3% of random) but both out-of-sample exit lines lost (12h −33.9
  bps n20 · 24h −30.2 n20) → **off the /proof lead** (`AXIS_PAUSED.basis_x_cvd`; FeaturedLead now reads "Graded in
  public. Nothing has cleared the bar yet."). Basis Extreme / Smart / Liq-Flush all decayed to NOISE. Hold =
  INSUFFICIENT (24h arm 4 paper trades) → keep 12h. All staged switches off, no live money, x402 + house unchanged.
  Paper parity CLEAN on all three wallets. The finding: the ENTRIES beat random; the preset's TP 2.5/SL 2 exits give it
  back. DEFAULT_CONFIG (new agents) still spreads the basis-cvd-stack preset — the page didn't touch it (borst's call).
  **Oct 16 (borst):** DEFAULT_CONFIG KEPT on Basis × CVD (PAPER), revisit after graded-exit oos numbers. Lab clean-preset
  check: per-market +$50.10 · 63.2% · 19T; as traded +$14.07 · 13T (14 signals missed); vs random 61.3% (luck);
  walk-forward NOT ROBUST (42% folds, as traded −$9.37). Recorded in oct15-results.md.
- **🧪 GRADED-EXIT VARIANT (borst go, 2026-10-15) = `docs/research/graded-exit-prereg.md` (bar fixed before the data).**
  Basis × CVD's entries beat random on the R contract, but the preset's TP 2.5/SL 2 exit lost out of sample. So the agent
  can now trade THE graded exit: config `exitContract: "R_CONTRACT"` → stop 1.2× H4 ATR-14 (`h4Atr14Frac`, the R grade's
  own ruler, 80h of 1H candles), target 1.5× the stop, 168h hold. ONE rule in **`app/lib/gradedExit.mjs`**, imported by
  exec (paper entries), the backtest (`exitLevelsAt`, shared by entryAt + the random baseline), axisbt and lab-api. No
  ATR / stop >20% ⇒ sit out, never the flat %. **⚠️ PAPER ONLY (borst's condition):** no 3% cap on this path, so
  `gradedExitRefusal` refuses every non-PAPER config; exec checks it at the top of `enterPosition` (before any price/key/
  order/state), lab-api 409s `graded_exit_refused` on PUT /agent, PUT /config, bankr/activate and a bankr/mode flip.
  It also refuses extra exit parts (takeProfits ladder, trail, breakeven, DCA, volScaledStops, hold ≠ 168). Lifting
  paper-only = its own reviewed PR. Lab: GRADED EXIT — PAPER ONLY toggle under Filters (sets the whole contract + PAPER);
  `exitContract` is in `EXPERIMENTAL_FILTERS_OFF` so other presets never inherit it; label "… · graded exit".
  **Scoreboard line `exitGraded`** (basis_x_cvd only, `GRADED_EXIT_AXES`; cache `axisbt:v9`): the same contract graded as
  the agent trades it — `stepExit`, 3 bps/side fees, a trade open at 168h closed at the market (the R grade credits 0R),
  its OWN 168h entry window (12h/24h lines unchanged), `oos` from **2026-10-16T00:00Z** (`GRADED_EXIT_OOS_CUTOFF_MS`,
  pinned to the doc by `gradedExit.test.mjs`). /proof shows it as "Graded exit, as traded". Bar: oos net > 0 over ≥30
  trades + read still PREDICTIVE + BEATS_RANDOM (LONG) = clears; ≤0 at ≥30 = retired. Fourth paper wallet (borst sets it
  up AFTER this ships): Basis × CVD Stack preset + GRADED EXIT on, nine mature markets. **= `0x9A3012988d60D61b34660BE06a321F7BF7bCcB28`,
  reset 2026-10-16T00:29:06Z — the former 12h CONTROL wallet** (its 12h ledger ended; the Oct-15 numbers are in
  oct15-results.md). Paper control for it = the nine-market 24h arm `0x325D…95DE` (same markets + entries, preset exit);
  the 12h preset exit is still graded on the scoreboard's `exit` line. Tests: `gradedExit.test.mjs`,
  `axisbt.graded.test.mjs` (incl. exec↔grader level parity on the same candles).
  **❌ RETIRED 2026-10-26 (borst): FAILS on the read.** basis_x_cvd graded PROMISING (below PREDICTIVE); the prereg's
  "falls below PREDICTIVE" = Fails at any point. Line at the time: oos 4 trades, +44.9 bps. Recorded under Results in
  graded-exit-prereg.md + `pipeline-stages.json`; `RETIRED_GRADED_EXITS` (proofCopy.mjs) labels it Retired on /proof and
  the shelf, final even if the read comes back. Wallet `0x9A30…cB28` keeps running as a record. Engine, the scoreboard
  line and the Lab's GRADED EXIT toggle unchanged. "Judged only at 30 trades" = a new dated page, never an edit.
  **Net of funding (borst, 2026-10-26; informational, the bar is unchanged).** The graded exit nets taker fees only, and
  its trades can stay open 168h. `exitGraded.funding` (cache `axisbt:v14`) = the same trades ALSO net of the funding
  each paid while open: `heldFundingBps` (`app/lib/funding.mjs`) spreads oi:hist's per-8h rate over the hours held
  (rate ÷ 8 per hour, carried ≤8h over gaps; positive = paid), a trade without full coverage is left out and counted in
  `missing` (never read as free). `{estimate, samples, missing, feesNetBps, netBps, hitRate, costBps, oos{…}}` (cache
  `axisbt:v15`). ⚠️ Compare `netBps` with `feesNetBps` (the fee-net on the SAME covered trades), never with the headline
  `netBps`: the first cut showed level_reclaim +89.6 headline vs +105 net of funding, a different set of trades, which read
  as funding ADDING money. First live read (Oct 26): average cost −1.5 to +4 bps per trade (most trades close well before
  168h and shorts collect), far below the 21 bps worst case. /proof shows it under
  "Graded exit, as traded" as "Net of funding too (est.)". Verdict, `netBps`, `oos` and everything readPipeline /
  pipelineWatch read are byte-identical with or without it (test). Making funding part of the bar = a new dated
  registration, borst's call. At +0.01%/8h a 168h long pays ~21 bps.
- **🌐 RECORDED UNIVERSE (2026-10-16, borst: widen it; list + liquidity filter to him first; record-and-grade ONLY).**
  The basis × CVD read was picked on 9 coins (`RECORDED_COINS` in `workers/nexus-lab-api/universe.mjs`, the list the
  hourly `snapshotFlow` reads). `GET /intel/universe` = read-only report: every Orderly perp OKX also lists as spot + USDT
  perp, ranked by its WEAKEST leg vs `UNIVERSE_RULES` (OKX spot ≥$5M, OKX perp ≥$20M, Orderly vol ≥$1M, Orderly OI ≥$0.5M,
  24h USD); names that differ between venues = `unmatched`, never guessed. It changes nothing. New coins join only after
  borst signs the list, as a HOLDOUT graded separately; no agent/wallet config changes (the graded-exit wallet stays on
  its 9).
  **Signed off 2026-10-16 → `docs/research/holdout-universe-prereg.md` (bar fixed before the data).** Floors revised
  (the first $1M/$500k Orderly floors failed 6 of our own 9): OKX spot ≥$5M · OKX perp ≥$20M · Orderly vol ≥$40k ·
  Orderly OI ≥$30k · Orderly mark within 2% of OKX perp (else `unmatched`). Holdout = **ZEC NEAR SUI PUMP ENA ONDO INJ
  ZRO**, ONE list in **`app/lib/recordedUniverse.mjs`** (`RECORDED_COINS` 9 + `HOLDOUT_COINS` 8; `FLOW_COINS` = both)
  read by snapshotFlow (basis/cvd), the brain (`HOLDOUT_PERPS` → oi:hist + candle:hist, recording only), the scoreboard
  and the feeds. **Never pooled:** `/intel/axis-backtest` main card runs `withoutHoldoutFlow` (SUI keeps its other reads,
  loses basis/cvd), the separate **`holdout`** block = `runHoldoutScorecard` on the eight for basis_x_cvd + basis_extreme
  (cache `axisbt:v10`); `/intel/evidence` (`evidence:v4`) and staged `/signals/basis` leave them out. No preset/default/
  wallet lists them (pinned by recordedUniverse.test.mjs). Bar: basis_x_cvd holdout PREDICTIVE + BEATS_RANDOM on its side
  at ≥30 events = holds; NOISE/BELOW_RANDOM/mean R ≤0 at ≥30 = fails; never moves the main verdict or a trade.
  `/intel/universe` v2 names `holdoutFailing` (under a floor or unmatched). Tests `axisbt.holdout.test.mjs` (incl. 17
  coins inside the flow budget), `recordedUniverse.test.mjs`, `universe.test.mjs`.
  **Second read 2026-10-16T05:06Z: all 8 pass** (borst merged #119 at 01:45 before it; third read at 13:15 UTC reports only).
- **🧪 READ PIPELINE (borst, 2026-10-16) = `docs/research/read-pipeline.md`, rules in `app/lib/readPipeline.mjs`.** Scoreboard
  first, wallets only for reads that pass. Stages, all on OUT-OF-SAMPLE events (after `registeredAt`): REGISTERED → LEAD
  (≥30 events, mean R > 0, halves agree) → EDGE (≥95% vs random on its side + HOLDOUT replication: ≥30 holdout events,
  mean R > 0, ≥80% vs random) → TRADEABLE (graded exit net > 0 over ≥30 trades) → PAPER (wallet; live = separate review);
  RETIRED at ≥100 events on either line with mean R ≤ 0 or BELOW_RANDOM, publicly. The scoreboard's back-graded history
  is IN-SAMPLE and never counts. A tweak = new registration (new name, new date). Scoreboard (`axisbt:v11`): each
  registered axis row carries `oos` (`registeredGrade`, same grader, events ≥ fromMs), the holdout line adds every
  registered read with `holdout:true`, `pipeline.reads[]` = `pipelineStage` + `next`, `overlap` = `readOverlap` counts
  (same coin + side within ±24h; no outcomes). Graded-exit cutoffs are PER READ (`GRADED_EXIT_CUTOFFS`: basis_x_cvd Oct 16,
  pipeline reads their registration). **Registered #1: rsi_reset_deep** (LONG, from 2026-10-17T00:00Z,
  `docs/research/rsi-reset-deep-prereg.md`; picked off the board → selection bias disclosed). **Ember's ten:** 5 are
  already graded (funding_fade, liq_flush, cvd mirror, rsi_reset_deep, basis mirror); the 5 new ones are DRAFTS in
  `docs/research/explorer-drafts.md`, NOT registered until borst defines them + a count-only power check. ⚠️ The
  brain's OI rule is not a pure reversal: it fades price/OI disagreeing and FOLLOWS them agreeing. Tests
  `readPipeline.test.mjs`, `axisbt.pipeline.test.mjs`.
  **Overlap read (live, Oct 16): basis_x_cvd × rsi_reset_deep = two bets** — 0 same-hour, 22%/15% same coin ±24h ≈ chance.
  **Explorers (Oct 16): borst FROZE all five definitions** → code `workers/nexus-lab-api/explorerReads.mjs` (NOT in AXES; a
  test fails if one is graded before registration) + COUNT-ONLY power check `tools/explorers/powerCheck.mjs` (reads the
  public `/agent/oi-history` + `/agent/candle-history`; counts only, a test pins its output fields). 60d counts (main 11):
  level_reclaim 108 ✓ · session_momentum 297 ✓ · confluence_follow 134 with a 24h cooldown ✓ (898 without — clustered) ·
  oi_div_reversal ~97 projected (borderline) · vol_breakout 33 ✗. Results + open choices in `explorer-drafts.md`; NONE
  registered until borst signs each count. ⚠️ Percentiles are MID-RANK (ties half) — a flat history isn't "compressed".
  ⚠️ **SUI is on the main card AND the holdout:** the main card's `oos` grade now runs with `oosExclude: isHoldoutCoin`
  (`excludedCoins` in the block, cache `axisbt:v12`) so no event counts on both lines. ⚠️ **oi:hist coverage:** the
  brain recorded only 6 coins unconditionally (ARB stopped Sep 20, WLD Oct 13, DOGE/BNB/LINK from late Sep, SUI Oct 4);
  since 2026-10-16 it records all 12 `HARNESS_SYMBOLS` (recording only) — the scoreboard prices every event off it.
  **✅ REGISTERED (borst, 2026-10-16) = `docs/research/explorers-prereg.md`, events from 2026-10-17T00:00Z:** level_reclaim ·
  oi_div_reversal (borderline ~97/60d; holdout can't fire before ~Nov 1, 30 holdout events ~late Nov) · session_momentum
  (same-window median) · confluence_follow (24h cooldown, frozen in `CONFLUENCE`). **vol_breakout DROPPED for v1** (33/60d).
  All four are side `"BOTH"` → judged on the POOLED random result (`pipelineStage` reads `random.pooled`). In `AXES` via
  `EXPLORER_READS` + `REGISTERED_READS` (holdout + graded exit); cache `axisbt:v13`; /proof rows with `oos` show a
  "Registered · counts from … · the grade above is in-sample" line (`RegisteredLine`). Scorecard CPU on real data
  ~1.0s → ~1.8s (cached 1h). A changed rule = a new name + a new registration.
  **Stage triggers = `docs/research/pipeline-if-then.md` (written 2026-10-23, before any read reached a stage; signed off
  by borst 2026-10-23).** What Lead / Edge / Tradeable / Paper / Retired each do to /proof, paper wallets, x402,
  the house caller and live money, plus the Basis × CVD graded-exit outcome. Apply it one PR per trigger, from the
  SERVED `pipeline.reads[].stage`; a changed trigger = a new dated page, never an edit.
  **Daily pipeline watcher (borst, 2026-10-26; prompt `docs/routines/pipeline-watch.md`).** A scheduled task (fresh
  session each day) runs `node tools/pipeline/watch.mjs --from <saved scorecard>` (rules `app/lib/pipelineWatch.mjs`,
  tested): it compares the served stages + the Basis × CVD graded-exit status (graded-exit-prereg.md bar:
  `gradedExitStatus`) with the recorded `docs/research/pipeline-stages.json`. A change = a different stage/status, never
  a count. No change ⇒ one line, nothing else. A change ⇒ a PR on `pipeline-watch/<date>` that updates the snapshot
  (`--write`) + the page's DISPLAY steps, with borst's steps listed; **watcher PRs are never merged by a session**.
  RETIRED and a FAILED graded exit are terminal in the snapshot (a served value leaving them = an issue, not a change).
  The task stores its own copy of the prompt: after editing the doc, update the task (`update_trigger`).
  **Strategy shelf (Agent → Config, `StrategyShelf.tsx`, rules `app/lib/strategyShelf.mjs`, tested):** every registered
  read + the Basis × CVD graded exit, by served stage, what it needs, a rough date at today's pace (counts only). Load
  is enabled only at PAPER AND when `SHELF_PRESETS` maps the read to a preset that trades its exact rule (empty today;
  a mapping is its own reviewed PR, after the Edge-stage parity test). **Live money = `docs/research/live-money-review.md`
  (DRAFT, unsigned, arms nothing).** ⚠️ Paper P&L (`computePnl`) subtracts NO fees and NO funding — "net positive after
  fees" at the Paper stage means the ledger re-read with the account's real taker fee + recorded funding.
- **⏸ OCT-15 IF/THEN = `docs/routines/oct15-if-then.md` (written 2026-10-04, BEFORE the read; signed off by borst 2026-10-04).** What
  each result triggers: the /proof lead (Clears / Holds / Fails, plus "both oos exit lines negative at ≥20 trades each →
  off the lead"), the staged switches, no live money on Oct 15, the x402 swap only for a read that CLEARS (PREDICTIVE +
  BEATS_RANDOM on its side + preset exit positive oos over ≥30 trades), house caller off until a read clears, copy words.
  The hold call stays with `tools/oct15/holdDecision.mjs`. Don't edit its thresholds after Oct 15: a change = a new page.
  **The Oct-15 routine applies this page itself (step 7 of `docs/routines/revalidate-basis-2026-10-15.md`, added
  2026-10-11)**. **Re-pasted by borst 2026-10-11 19:00 UTC; verified via `get_trigger`: the stored prompt has step 7 and
  the step-(6) house-caller check, next run 2026-10-15T15:00Z.** Any later edit to the doc needs another re-paste.
  **House caller OFF (§6) — for real since 2026-10-11 18:15 UTC, NOT Oct 4.** On Oct 4 the secret was believed
  deleted and the 03:17 run posted nothing, but that silence was the cold board (below), not the flag: the flag still
  read "true". Once the board warmed, it posted **9 house calls (Oct 9 15:17 → Oct 11 17:17: AVAX S ×3, HYPE L, MON S,
  NEAR L, LINK L, ETH L, S L) + 2 catalyst calls (Oct 9 15:17, BTC S + L)** while it was meant to be off. They're
  published, so they stay and are graded like any call. borst deleted `HOUSE_SIGNALS_ENABLED` (Delete & Deploy) on
  Oct 11 18:15; `/signals/house` + `/signals/catalyst-house` read `enabled:false` and nothing posted at 18:17. ⚠️ Check
  "off" by reading `enabled` on those routes, never by a quiet run. The block runs on the `:17` AND the `0 */12` crons
  (hence posts at 00:01/12:00); `POST /signals/house` with `HOUSE_SIGNALS_ADMIN` still posts by hand regardless of the
  flag. The same secret gates the Catalyst Read caller (`HOUSE_CATALYST_ADDRESS` 0x2484…), so both are off. Keep `HOUSE_CALLER_ADDRESS` set: the dedupe's house-id proof reads it. The silence is policy now, not a bug. Why it
  had ALREADY gone quiet (last call Oct 1 17:17 UTC): `generateHouseCalls` reads the board from the 10-min
  `intel:mispriced:v1` cache, which only visitors keep warm; cold, it falls back to a live all-markets futures fetch that
  fails inside the busy :17 cron, and that `{error}` is RETURNED, not thrown, so nothing was logged (`GET /signals/house`
  showed "no board available (cache cold + futures fetch failed)" on Oct 4). **Both fixed 2026-10-11 (still OFF):**
  `pickHouseBoard` (houseBoard.mjs, tested) uses the cached board only while ≤10 min old (a house call's ENTRY is its
  mark) and otherwise builds its own from a live fetch, retried once 20 s later in the cron (never in a request path);
  every scheduled run (house + catalyst) logs one line via `houseRunSummary` and stores it 7 days at
  `house:lastrun:<kind>`, shown as `lastRun` (+ `enabled`, `boardSource`) on `GET /signals/house` and
  `/signals/catalyst-house`. Switching back on is still only for a read that clears (if/then §6).
- **⚠️ basis:hist HAS HOLES (found 2026-10-10; collection fix = PR, borst decides before/after Oct 15).** Last 72 rows on
  Oct 10: BTC missing ~10% of hours, ETH ~27%, HYPE ~31% (gaps up to 7h); cvd:hist, written in the SAME pass, ~0%.
  Lifetime counts agree (ETH basis 902 vs cvd 1135, HYPE 784 vs 1077). Loss grows with the coin's place in
  `snapshotFlow`'s loop → OKX ticker rate limit hit by our own burst (2 ticker calls/coin, `okxJson` retried
  instantly inside OKX's 2s window, failures dropped unlogged). Effects: the brain sits out basis rows >3h stale, and
  every missing hour is a lost graded event. The fix (`okxGetAll` in okx.mjs + paced `snapshotFlow`, tests
  `okx.test.mjs` / `flow.snapshot.test.mjs`) changes how often a row lands, never what a row says; it logs
  `[flow] basis N/9 · cvd N/9 · retries R` every hour and `[flow] MISSED …` with reasons. Read history with the holes
  in mind: a pre-fix window has fewer basis hours than its calendar span.
- **/proof layout (2026-10-18, borst: less words, more show; shipped 2026-10-23 once Actions was back).** Order: the verdict (`FeaturedLead.tsx`: "Graded in public. Nothing has cleared the bar yet." + the bar in
  one line + the 4 dated receipts) → the signal board **by stage** (`stageGroups` in `app/lib/signalCard.mjs`, tested:
  registered pipeline reads first by stage, then reads graded on history, then reads worse than random / retired,
  kept visible) as compact rows; a tap opens the full card → graded calls (the all-calls record stays visible beside
  the best-by-R cards) + verified callers → agents / arena / desks / carry folded → the ledger line (hash, recompute,
  on-chain anchor). ⚠️ Don't rank the board by in-sample R: the top row reads as the winner. The in-sample label
  sits on the column header and each group's note; `RegisteredLine` now shows on every registered read (it used to
  render only for reads with preset exit grades).
  **Plain-words pass (borst, 2026-10-23: "too dense for normal users").** Headline "Nothing has proven itself yet.
  Here's the public record." + one sentence on the bar + "How we grade ↓". "Being tested now" = registered reads as
  name · "N events · needs 30" (`pipelineLine` in `app/lib/proofCopy.mjs`, tested); a read still REGISTERED at/past the
  count reads "N events · failing" with the grader's `next` as the reason (never "needs 30"); its old-data grade opens
  on tap. "Looked good on old data" + "Worse than random" are folds with a visible one-line note. Graded calls lead with
  the full record (`callsRecordLine`: "Most calls lose" only while hit < 50%). Callers line = `callersLine` ("1 caller
  qualifies for the board: 5+ graded calls and a positive record. Not tested against chance." — callers are never tested
  vs random). The method, the tide, the bar's stages (read from `pipeline.rules`) and the dated Oct 15 receipts live in
  `HowWeGrade.tsx` at the foot. ⚠️ The headline is a claim: change it in the same PR that a read clears the bar.
- **Basis Extreme Fade PAUSED (2026-09-25):** `AXIS_PAUSED` in strategyPresets.ts hides its /proof Load + shows why;
  AXIS_PRESET/AXIS_EXITS untouched so it's still graded. Revert = delete the line. Paper Blotter is now a Collapsible.
- **⚠️ Same-hour semantics (bug caught 2026-09-24):** the grader builds hour→side Maps by iterating the stored array
  and `.set()`-ing only rows WITH a side → **the LAST row in a rounded hour that has a side wins**; a later neutral row
  doesn't erase it. The first CVD gate used `.find` (FIRST row) — it diverged whenever a cron wrote twice in one
  rounded hour. `sideAtHour` in basisStack.mjs mirrors the grader exactly. Parity tests now run 3 seeds × with/without
  same-hour rewrites for BOTH gates + a coverage guard so parity can't pass vacuously.
- **✅ Cloud env now reaches `og.nexustradinglabs.com`** (borst allowlisted it 2026-09-25; verified HTTP 200 from a
  cloud container) — sessions/routines can read the scorecard directly. The Oct-15 routine was created via http_api so
  agents can't edit it; its prompt lives in `docs/routines/revalidate-basis-2026-10-15.md` (Sept-25 scorecard
  checkpoint + clean-preset baseline inside). **Sept-25 scorecard:** basis_extreme PREDICTIVE (R +0.13, n315, stable) ·
  basis_x_cvd PREDICTIVE (R +0.31, n35, stable) · basis_x_liqflush PREDICTIVE (R +0.11, n93, stable) · basis_x_smart
  **slipped to PROMISING** (R +0.14, n141, NOT stable) — confirms keeping SMART off the presets. Backtest/validate
  routes need a PRO walletSig → routines can't run them (never put a wallet key in a routine).
- **Scoreboard reads vs agent modes (updated 2026-09-25):** the agent trades CONFLUENCE/FUNDING/OI/MOMENTUM/
  MEAN_REVERSION + **BASIS_FADE** (with CVD/SMART/LIQ confirms); other reads (RSI, OB imbalance, basis_dev) are
  the research/proof layer. Findings feed house defaults + manual
  Thesis Engine use. ~~Wiring a PREDICTIVE read → a one-click agent strategy = roadmap~~ **→ DONE for basis (see above); CVD/RSI still research-only.**
- **Landing Proof section** (`nexus-landing` `#proof`) speaks to this in-cadence: "many reads, graded in public,
  most still noise, always sharpening" — NOT "one signal." Keep it that way.

## Structure × house fade — PRE-REGISTERED, report only (2026-09-30) · CLOSED 2026-10-01: NOT SHOWN
- The house caller (Nexus Signals `0xfc8c…`: funding fade at ≥12%/yr, entry = mark, SL 3% / TP 4% = 1.33R) = 163 graded
  calls, 39%, −0.09R. The registered question: do counter-cycle fades (against the weekly break-of-structure bias, or a
  LONG/SHORT entered within 1 ATR of an unbroken 4H swing level) earn a different mean R? Protocol + decision rule =
  **`docs/research/structure-house-fade-prereg.md`** (two-sided permutation, |gap| ≥ 0.40R, p ≤ 0.05, ≥30/group, kept
  group > 0R, same sign in both halves and with any one market left out). Its param block is pinned to the code by
  `tools/structure-study/prereg.test.mjs`; the 163 calls are frozen in `population-stage1.json` (sha256 pinned).
  Lib `app/lib/structure.mjs` (closed bars only, Orderly perp 4H, no EMA200/OB/FVG). Runner `tools/structure-study/run.mjs`
  via the Action **"Structure study (report only)"** (workflow_dispatch; cloud sessions can't reach Orderly). Run stage 1
  ONCE after the doc is on main; append the verdict under Results (never edit above it). Stage 2 (calls posted Sep 30 →
  Oct 14) only after a stage-1 pass, on/after Oct 28 (the runner refuses earlier). ⚠️ Nothing live reads it: no stamp,
  overlay, gate or worker change until the report exists. A sub-split that looks good = a NEW dated registration.
  **Run 1 (2026-09-30, Action run 36744854080) = VOID: it read 0 candles on all 23 markets.** ⚠️ **Orderly's
  `/tv/history` serves no 4H bars: resolution 240 answers `no_data` for every range** (TradeChart.tsx already said so).
  The runner asked for 240 and took each empty page as valid, so it printed INSUFFICIENT (0 of 163 classified). No call
  was classified, so nothing about the hypothesis was seen. **Amendment 1 (2026-10-01, under Results):** 4H bars are
  built from Orderly's 1H candles (`fourHourBars` in tape.mjs, UTC 00/04/…/20 windows, 20-day pages) and an empty tape
  is a failed market (VOID by rule). prereg.test.mjs pins the text above Results AND the registered parameter block by
  sha256; an amendment block (`<!-- prereg-params amendment-N … -->`) may change only `candles` (the runner refuses
  otherwise). **Run 2 (2026-10-01, Action run 36916585840) = NOT SHOWN — study CLOSED, stage 2 never runs.** 163/163
  classified, 23 markets clean: with-structure 84 · −0.17R vs counter-cycle 79 · +0.00R, gap 0.17R, p 0.36 (bar 0.40R /
  0.05); direction held in both halves + every leave-one-out but too small. Structure does NOT gate the house caller.
  ⚠️ The one positive diagnostic ("against weekly only" 42 · +0.22R) was found on this population — testing it = a NEW
  dated registration on post-Oct-1 calls, never a re-read of these 163. (Both other 240 callers are gone: the 4H
  EMA levels now build bars from 1H, and the MacroEvents chart was dead code, deleted 2026-10-12.)
- **The Read = inputs, not a verdict (2026-09-30).** `LiveRead.tsx` no longer counts reads, crowns the count ("STRONG
  READ", "◆ ALIGNED SETUP") or tints green: every input shows its number + the side it points to in plain ink; amber for
  caution, C.warn for danger, nothing endorses. Don't re-add a tally of ungraded reads. **Same rule in the Lab
  Briefing (2026-09-30, borst):** `briefing.ts` fusion insights no longer count reads ("N independent reads align"),
  crown them (◆), rank by the count (it could lift a trade idea to 102, above the 95 live-risk warning) or stay green
  over a caller disagreement. Fixed priority (92 your setup / 88 your class), −3 and caution only when graded callers
  disagree. The Briefing's "positive" tone is the bone mark (`C.brand`), not green (`NexusBriefing.tsx` TONE).
- **The Lab's FADE says it isn't graded (2026-10-04).** THE BOARD / Briefing / token page / Board + funding-ticket
  share cards / share meta used to say the FADE was "graded from the tape after". The rule (funding pierces its own
  p25–p75 band AND ≥ `FADE_FUNDING_FLOOR_PCT_YR` 10%/yr) has NO scoreboard grade; only a call made from it is graded.
  Now: "Not graded yet." + the closest graded relative's LIVE grade (`funding_fade`, ≈11%/yr, no band test) via
  `app/lib/fadeGrade.mjs` (`fadeFamilyGrade`/`fadeFamilyLine`, tested; display only) + `useFadeFamilyGrade` (one shared
  `/intel/axis-backtest` fetch per page, ~7 KB br). The house caller's ≥12%/yr fade is a third variant. Don't re-add
  "graded" wording to the FADE until the scoreboard grades the Board's exact rule (an engine change, after Oct 15).
  Same-day follow-up: the Board's per-row X text, the `/share/read/:coin` page title, the ◆ SIGNALS bell + Telegram push
  (`signals.mjs` FADE_ALIGN) and the Briefing's callers-agree line said "graded" or "the people with a track record
  agree" (every graded caller is net-negative) → now "a mechanical rule, not graded yet".

## Bankr SKILL + marketing assets (where things live)
- **Bankr skill** = `github.com/BankrBot/skills` → `nexus-trading-labs/SKILL.md` + `references/*.md` (markdown skill,
  YAML frontmatter `name: nexus` + trigger `description`). Published/maintained by Nexus. Update = edit SKILL.md/refs,
  PR to BankrBot/skills. Our fork = **`StephenBorst/skills`**, branch **`add-autonomous-agent`** (agent control +
  full config surface) — ✅ MERGED into `BankrBot/skills` (the agent-control module is live in the published
  Bankr skill). Local staging clone: `C:\Users\steph\bankr-skills-stage`.
- **`nexus-trading-labs/` in this repo = a byte-for-byte copy of BankrBot/skills' folder (re-synced 2026-10-15 from
  BankrBot main `55a5656`, after BankrBot/skills#777 merged: registration, keyless index, call status, review fixes).** It had drifted BEHIND upstream (no
  `agent.md`, no `catalog.json`, missing the copy-is-not-auto-trading + deposit-destination warnings), so a wholesale
  copy from here would have regressed the published skill. Rule: change the skill in BankrBot first (PR from the fork),
  then copy that folder back here; never copy this folder over theirs without diffing. (The older `bankr-skill/` copy, incl. its
  `app-scripts/` Bankr app snippets, was deleted 2026-10-12; recover from git history if ever needed.)
- **Repo source-of-truth copies:** `docs/SKILL.md` (full updated skill), `docs/bankr-skill-agent-module.md` (=
  `references/agent.md`), `docs/bankr-agent-spec.md` (build spec), `docs/skill-agent-additions.md` (apply guide).
- **Marketing:** `marketing/lab-article.md` (flagship X long-form article + 3 hook tweets + pull-quotes),
  `marketing/build-in-public-series.md` (7 daily founder posts grounded in shipped work). Voice = landing/brand
  register (cypherpunk-terminal, "verify don't trust"). $NEXUS framed cosmetic-only (Howey).
- **⚠️ Bankr "signer rejected it" = Bankr-side wallet signing failure, NOT our skill/code.** Even a plain native
  `sign hello` fails → it's the Bankr agent wallet (needs funding/init) or a Bankr outage, OR the API key lacks
  Wallet+Agent API / has an allowed-recipients restriction. Our endpoints never get hit if the sig fails. Don't
  reinstall the skill for this. Isolation test: ask Bankr to sign a trivial message; if that fails too → 100% Bankr.
- **Agent→public-feed bridge (exec):** `PUBLISH_AGENT_FEED=true` writes the bot's REAL autonomous entries/closes to
  `agent:feed:{addr}` (lab-api /feed merges them) so the agent has a live heartbeat (cold-start fix). PAPER trades
  excluded (`PUBLISH_PAPER_TO_FEED=false`) to keep the feed = "real calls only."
- **Landing fix (this session):** removed a hardcoded fabricated `TVL $18.3M` (no live source) → hero now 3 live
  stats (Volume/OI/Markets); standardized "93+"→"90+" markets. Deployed + pushed to `StephenBorst/nexus-landing`.

## Leaderboard integrity (cypherpunk hardening — tiers 1-3)
The public agents leaderboard ranks on a risk-adjusted score from live `agent_trades`
(Supabase). Trust hardening, all on `main`:
- **Tier 1 — write-path (✅ DONE + VERIFIED 2026-06-09):** exec logs with `SUPABASE_SERVICE_KEY`
  (secret SET on nexus-agent-exec; falls back to anon only if unset). RLS is ENABLED on `agent_trades`
  with a single `SELECT`-only policy for `anon`/`authenticated` — a pre-existing `allow all` (FOR ALL TO
  public) policy was the real hole and has been DROPPED. Verified with the public anon key: SELECT→200,
  INSERT→401 (`42501` RLS violation), DELETE→0 rows (count unchanged 68→68). `service_role` bypasses RLS,
  so exec writes are unaffected. ⚠️ Since anon writes are now blocked, `service_role` is the ONLY writer —
  if agent trades stop appearing in History/leaderboard, the `SUPABASE_SERVICE_KEY` secret is wrong; re-set
  it (canary: `supabase log failed` in exec logs). ⚠️ Lesson: in Supabase, `CREATE POLICY` does NOT enable
  RLS, and policies are OR'd — a leftover `allow all` silently negates restrictive ones. Verify, don't assume.
- **Tier 2 — exchange-auditable (✅ DONE + VERIFIED 2026-09-25):** every closed trade records Orderly
  `entry_order_id` + `close_order_id` so records are independently verifiable against the exchange. All six
  optional columns exist on `agent_trades` (`entry_order_id`, `close_order_id`, `source_leader` checked by borst
  in the dashboard; `parent_id`, `exit_seq`, `strategy` confirmed via the live `GET /agent/:addr` row shape).
  Live rows carry real order IDs since 2026-07-09; older rows are pre-migration nulls (can't be backfilled).
  `source_leader` (copy-loop grading) → `GET /agents/copy-record/:leader` + `/creator/earnings/:leader` are
  LIVE, no longer dormant. `logAgentTrade` (exec) keeps a core-row retry ONLY as resilience: if the full row is
  ever rejected, the trade still lands (P&L on the ledger) but WITHOUT order IDs → logged as `console.error`
  "auditable insert REJECTED". Seeing that line = investigate, not normal.
- **Tier 3 — verifiable ledger (DONE, live):** `GET /agents/ledger` → canonical records + SHA-256
  `ledgerHash` anyone can recompute (verified: Python recompute == server hash). Each read checkpoints
  an append-only prev-linked hash chain (`GET /agents/ledger/chain`). Frontend TOP AGENTS shows the hash
  + "verify ↗".
- **Tier 3+ — on-chain anchor (✅ DEPLOYED + LIVE, see below; original handoff kept as history):** `contracts/NexusLedgerAnchor.sol`
  (Arbitrum, append-only `anchor(bytes32 root, uint256 count)`, owner-only, emits `Anchored`). New worker
  `workers/nexus-ledger-anchor` (hourly cron, viem) reads /agents/ledger, dedupes vs on-chain `latestRoot`,
  and commits the root when changed; writes proof to KV `agent:ledger:onchain`. lab-api `/agents/ledger`
  merges that as `onChain {root,txHash,verified,explorer}`; frontend shows "⛓ ANCHORED ON-CHAIN ↗" when
  verified. ⚠️ HANDOFF: (1) deploy the contract on Arbitrum from a DEDICATED hot wallet (Remix), (2) fund
  that wallet w/ ~$2 ETH on Arbitrum, (3) set `LEDGER_ANCHOR_CONTRACT` var + `ANCHOR_PRIVATE_KEY` secret on
  nexus-ledger-anchor, (4) `npm i` + `npx wrangler deploy` the worker. Until then it no-ops safely.
- **✅ DEPLOYED + LIVE (Session 2026-06-02):** contract `0x57a698df84a44F3dA3dac3E08CA455a55A4eff84`
  (Arbitrum), signer = a dedicated fresh hot wallet (~$3 gas, key in `ANCHOR_PRIVATE_KEY` secret). Both
  the AGENT ledger (`0x1fa8…`) and human CALL ledger are anchored + `verified:true`.

## Human call leaderboard (trustless — same standard as agents)
- **⚠️ Lab records are OWNER-SIGNED (2026-09-27).** `PUT /lab/:addr`, `DELETE /lab/:addr/thesis/:id`, `PUT /profile/:addr`
  and the full read `POST /lab/:addr/read` need `labAuth {ts, sig, signer?}` in the BODY: the wallet's signature over
  `labSaveMessage` (`app/lib/labAuth.mjs`; EVM personal_sign or Solana ed25519, since Solana wallets own real Lab records),
  valid 24h, checked BEFORE any side effect (copy count, challenge fan-out, `caller:latest` autocopy stamp), never stored.
  `GET /lab/:addr` = the PUBLIC view (public, non-holders calls; no notes). These routes used to trust the URL. Client:
  `useLabAuth` (signs through the Orderly connector's provider, cached ≤23h per wallet, one prompt at a time, no auto
  re-prompt after a decline, Lab header "SIGN TO SYNC"); `useLabStorage` (open = full read with a cached sig, else the
  public view; the FIRST signed save folds in the server's full record via `labMerge.mjs`, so a public view can never
  overwrite private calls; this session's deletes are tombstoned); `appendToLab` (copy modals: full read or NOTHING is
  written). Not the 'nexus-trading-key-v1' sig (that seeds agent keys). A new writer of `lab:`/`profile:` MUST sign.
  **Social writes are owner-signed too (2026-10-16).** Comments (post/delete), reactions, takes (post/delete), the
  follow list (`PUT /follows/:w`) and the notification list (`PUT /notifications/:w/read`, `DELETE
  /notifications/:w/:id`) all took the acting wallet from the body or URL with NO proof. Now each needs the same
  `labAuth` in the body (`workers/nexus-lab-api/socialAuth.mjs provenWallet`, 401 `sign_to_save` + `reason`, checked
  before any write or notification); notifications + follows moved to `routes-social.mjs`. Reads stay public,
  except the notification list: **private since 2026-10-23 (borst)** — `POST /notifications/:w {labAuth}` returns it
  (owner only), `GET` answers 401 `sign_to_read` and returns nothing (a signature never goes in a URL). Comment/reaction notifications name the author
  the server FINDS (`verifiedAuthor`: a public, non-copy call in `lab:{authorWallet}`, or a take in
  `takes:{chain}:{ca}` via body `take`), and the market/side from that stored row, never from the body (a caller
  could aim "your BTC LONG call" at any wallet). Client: `sendSigned` (useLabAuth.ts, "explicit"; 401 clears the
  cached sig) in useComments / SocialBar (`take` prop on the token page) / Feed + trader follow (reverts on failure)
  / token takes. Tests `socialAuth.test.mjs` (real routes, viem + ed25519 sigs). ⚠️ Bankr agents that comment or
  react need the skill's labAuth guide (fork branch `nexus-lab-signature`).
  **Telegram link is owner-signed (2026-10-16, `routes-telegram.mjs`, tests `routes-telegram.test.mjs`).** The app opened
  the bot as `t.me/<bot>?start=<wallet>` and the bot linked any address it was sent, so anyone could send `/start
  0xSOMEONE` and take that wallet's agent alerts + notifications (the owner's chat silently stopped). Now `POST /tg/link
  {wallet, labAuth}` returns a one-time code (KV `tg:linkcode:{code}`, 10 min, deleted on use) and the deep link carries
  the code; `/start <address>` links nothing. UI = `app/pages/lab/TelegramLink.tsx` (Agent card + call-card ALERTS; two
  taps, because a link opened after an await is blocked on phones). Webhook secret header: derived from TELEGRAM_TOKEN
  (`webhookSecret`, no second secret); the hourly cron `secureTelegramWebhook` re-registers OUR existing webhook with it
  (only if Telegram's webhook URL == `TG_WEBHOOK_URL`, keeps allowed_updates/max_connections) and enforcement starts only
  after Telegram answers ok. `GET /tg/status` = `{secured, securedAt, lastCheck}` (no secrets) — check it after a deploy;
  `url_mismatch` means the webhook points elsewhere and nothing is enforced. Links made before the fix stay linked (can't
  tell a hijacked one from a real one); a user who stopped getting alerts re-links from the Agent tab.
  **The Lab sign message was reworded 2026-10-16** to name everything it covers ("sign in with this wallet … calls, notes,
  profile, comments, reactions, takes, follows, notifications, phone alerts and Telegram link … No funds move. No
  trades."). The old wording was accepted for signatures dated before 2026-10-18 and is
  GONE since 2026-10-23 (`labSaveMessageV1` deleted; a test pins that an old-wording signature fails). `labAuthScope.test.mjs` lists every worker file that accepts the
  signature and fails if a new one appears, or its use isn't named in the message. The skill's copy of the message (fork
  branch `nexus-lab-signature` = BankrBot/skills#790) must match it word for word (checked byte for byte 2026-10-23: match).
  #790 also retires Rep Score in the skill (rank from `/theses/leaderboard` + `meritRank`; empty board = "No verified
  callers yet."). Copy the skill folder back here only after it merges.
  **⚠️ Trading-account record `user:{addr}` (found 2026-10-16; split into two PRs 2026-10-17).** FIXED (this half,
  `routes-account.mjs`, tests `routes-account.test.mjs`): `/proxy/register-key` stored the record on `success || data`
  with the key from a top-level body field; now only on `success === true`, with the SIGNED `message.orderlyKey` (a
  different top-level `orderlyKey` → 400 before Orderly). Not an overwrite hole: Orderly checks the signature against
  `userAddress` ("address and signature do not match"), so it's hardening. `/positions` + `/balance` take `walletSig`
  from the POST body only: a signature in the URL → 400 `signature_in_url` (refused, not used), GET → 405 (nothing sent
  the old `?wallet=&sig=` form). **`GET /account-snapshot` RETIRED (borst, 2026-10-26; supersedes held PR #130).** It returned any registered
  wallet's positions + open orders with NO signature, signing with the order-only key's seed cached in `user:{addr}.seed`
  (sealed since 2026-10-23, but the hole was the route). Now 410 `gone` with a hint (routes-account.mjs; one log line per
  call `[account-snapshot] retired route called · ua=…`, no wallet: a hit = a caller we missed). NOTHING stores a seed:
  /order-history, /positions and bankr-register stopped (bankr-register also stores only on `success === true`). The
  hourly cron `scrubStoredSeeds` (seedVault.mjs) removes the stored ones (plain or sealed; 200 records a run, two full
  passes, a record changed between its two reads is skipped); `GET /ops/seed-scrub` = counts only. seedVault.mjs keeps
  only the AES helpers the agent keys use. A test fails if index.js writes or reads `seed` again or brings the route
  back. ⚠️ Bankr's Nexus Trade Tracker page read this route and can't sign, so its positions/orders panels show the 410
  until it moves to the plan below.
  **Tracker plan (borst, 2026-10-17):** positions panel → public `/smart/xray`, `nexus_trading` venue only; orders →
  refreshed ON DEMAND in chat (agent signs as today, calls `/positions` + `/order-history`, writes ONLY a field-by-field
  result snapshot to Bankr `appkv`). `appkv` is NOT private (owner admin-read, logs, postMessage), so no credential of
  any kind goes there: no walletSig, no Lab signature, no token. No stored Orderly key, no scheduled refresh. The opt-in
  says the tracker's owner (Nexus) and Bankr's logs can see the snapshot. `/order-history` now answers a refused Orderly
  read with 502 `orderly_error` (`orderHistoryResult`), never `{count: 0, orders: []}`, so a failed read can't become
  an empty book; a success carries `ok: true` + `fetchedAt`.
- A human thesis = a **call**. Outcomes are graded OBJECTIVELY from PUBLIC price (Orderly `GET /tv/history`,
  1h OHLC, first-touch TP1-vs-SL; same-candle = LOSS conservative) — NOT self-reported. So `actualPnl`/status
  the user types is ignored for ranking. **A WIN pays the call's GEOMETRIC R (`callR`, from entry/stop/TP1), never
  the stored `riskReward`** (the caller writes that field; paying it let a record claim any R), and a stop or target
  on the wrong side of entry = INVALID (2026-09-27; live impact that day: none, 0 of 366 public calls affected).
- **⚠️ Each call is graded on candles from the hour it was POSTED (fixed 2026-09-28).** The leaderboard used to read ONE
  fixed window per symbol ([now − 30d − 50h, now], one request), so calls older than ~32 days were graded on candles
  that started after them (131 of 369 public calls that day): an old WIN could read as a LOSS or drop out as pending.
  Now EVERY grader (leaderboard/`computeCallerStats`, the hourly cron, the permalink, the share card) reads ONE
  per-symbol KV store `tvhist:v2:{PERP_…}` (`workers/nexus-lab-api/gradeCandles.mjs`, tested): 20-day pages through
  `orderlyJson`, contiguous by construction (a failed page stops that symbol for the run — never a hole), tail re-fetched
  every 30 min, TTL 45d refreshed on write. Page budget per pass: cron 80 (the full cold backfill was 67), board read 24.
  A call whose window isn't loaded yet is LEFT OUT of that read, never graded on a partial window. Stamps written
  before the fix are re-derived once (`GRADE_V`, see the lock bullet below); the board re-grades every call from candles.
  **Live check after deploy (Sept 28):** every ranked hit rate fell (72→61%, 71→59%, 67→58%, 49→42%, 47→44%), the Bankr
  wallet dropped off. It landed only halfway to an estimate built from stamped outcomes because 5 calls posted in
  May/June were stamped in Jul/Aug on the old 60-day-capped window — the stamps were wrong, the new board is right.
  A `createdAt` that isn't a number or predates 2026 (`GRADE_FLOOR_MS`; the oldest real call is 2026-05-04) is never
  graded and never fetched, so one bad post time can't block its symbol or walk a store back years.
- **⚠️ PUBLISHED CALLS ARE PERMANENT (2026-09-28, borst: "once a call is published, it's published — like it's
  onchain").** The first save that makes a call public REGISTERS it in `callreg:{addr}` (written by the server only):
  the server's clock becomes `createdAt`/`publishedAt` (the client's time is kept as `clientCreatedAt`) and the call as
  saved becomes the FROZEN copy. Every writer of `lab:{addr}` goes through `labWrite.mjs prepareSeal → commit` (Lab
  save, Bankr `/proxy/thesis-register`, both house-call generators) → `callLock.mjs sealTheses` rebuilds each published
  call from the registry: levels/side/market/time/text can't change, a save that leaves it out gets it back, it can't
  go private or holders-only, `DELETE` → 409 `published_permanent`. `SERVER_FIELDS` (grade stamps, plan/regime,
  copyCount, publishedAt) never come from a client save, on ANY call. The owner may still append to the `updates`
  timeline (append-only; stored entries must come back unchanged; new ones re-checked by `lifecycle.appendUpdate` with
  the server clock as ceiling) and set `lossReason`. A published call's `status` = the server's grade (no self-marked
  HIT_TP / INVALIDATED). **`callowner:{id}`** = the first wallet to publish an id; another wallet can't publish it (the
  wallet-switch leak). **Legacy:** a wallet's first write after the lock bootstraps its registry from its STORED public
  calls, frozen as they are (`publishLegacy`, stored time kept; a legacy public+holders-only call keeps that).
  ⚠️ **The double-count is NOT fixed by this:** Sept 28 the feed had 414 public rows but only 241 distinct call ids —
  117 copies across 8 wallets (the Lab's local cache isn't per-wallet, so connecting wallet B pushed wallet A's calls
  into B). Those copies freeze per wallet; deciding which wallet owns each is the double-count fix's job (the registry
  is server-owned, so that fix CAN rewrite it). **`GRADE_V = 2`** (grading.mjs): the hourly pass re-derives, once, any
  stamp without it (old capped-window stamps, client-written ones; corrections aren't announced), removes stamps the
  call's own window doesn't support, derives status for every public call, and writes onto a FRESH read copying only
  `PASS_FIELDS` (a save mid-pass survives). Cards/permalink trust only a current stamp (`isCurrentStamp`), else grade
  live. Bankr thesis route writes only when the registry's registration event names the wallet (`registeredBy` —
  the event's trader is msg.sender, so smart-account wallets pass; the body's walletAddress alone proves nothing).
  ⚠️ **The registry's event is read by its LAYOUT, never a signature hash (`app/lib/registryEvent.mjs`, 2026-09-29).**
  The Lab ABI's `ThesisRegistered(uint256,address)` is NOT what the contract emits (source isn't in the repo): 0 of 94
  Lab registrations ever kept an `onChainId`, and the #56 check pinned to that hash refused EVERY Bankr registration
  and proved 0 of 17 copied calls. Now: a log FROM the registry with an indexed id (topics[1]) + an indexed address
  (topics[2]); proofs store the `event` hash they saw, so it can be pinned once known. Don't re-pin a guessed hash.
  **`GET /wallets/onchain` (Feed "⛓ N on-chain") = an INCREMENTAL KV index (2026-09-29, `onchainWallets.mjs`, tested).**
  It used to ask ONE getLogs for ~30M blocks through Alchemy, whose free tier caps getLogs at 10 blocks → always
  failed → empty stale cache → the Feed read "0 on-chain". Now: getLogs goes to the PUBLIC Arbitrum RPC (override
  `ARB_LOGS_RPC`; Alchemy stays for receipts), filtered by registry address + the layout above (NOT topic0
  `0x479428a8…` = the guessed hash), from the first block of 2026 (binary search on headers; pin with
  `THESIS_REGISTRY_FROM_BLOCK`), 500k-block chunks, ≤12 per request, halving on a range refusal (never on a rate
  limit). KV `onchain:wallets:v2` {wallets, startBlock, scannedTo, chunk, backfilledAt}; every request advances the
  backfill, then a 5-min TTL. The Feed shows the count ONLY when `backfilled:true` — a failed/partial scan hides it.
  Lab UI: published = static `PUBLIC · LOCKED` chip, no REMOVE / INVALIDATE / REOPEN; unpublished = PRIVATE ↔ ◆ HOLDERS
  toggle + `PUBLISH` (window.confirm first); `useLabStorage` applies the server's published copies after every save
  (`labMerge.withServerPublished`). Tests: `callLock` / `grading.lock` / `routes-lab` / `labMerge` (.test.mjs).
  **Live after deploy (Sept 29):** the first `GRADE_V=2` pass stamped all 328 public results; 3 of the 5 shared old calls
  flipped (ETH L May-13 LOSS→WIN, BTC L May-4 LOSS→WIN, BTC S May-4 WIN→LOSS); every ranked wallet's card W/L == board W/L.
- **⚠️ THE ENTRY MUST TRADE (2026-09-29, `gradeCall`, `GRADE_V = 3`).** A call whose entry is inside the price range of
  the hour it was posted into is filled at the post (the usual case: entry = the market; graded exactly as before). Any
  other entry is a RESTING order: graded from the first later hour whose range reaches it; in that fill hour a stop touch
  counts (price passes the entry to reach it) and a target touch doesn't (it may have come first); never filled =
  PENDING (`awaitingEntry`). Before: an entry typed away from the market was graded as if filled — Sept 29, 17 of 145
  checkable calls had an off-market entry, 11 in the caller's favour (a BTC LONG "entered" at 61,000 with BTC at
  63,600–63,800 was a 2R WIN). `/theses/advice` warns on a draft (`ENTRY_OFF_MARKET`, `entryVsMarket`).
  **Hindsight closed (2026-10-11):** the posting hour's range allowed up to an hour of hindsight on the entry (post at
  14:50, entry = 14:05's low, "filled"). Now the FIRST publish reads Orderly's live mark (`publishMark.mjs
  readPublishMark`, ≤5 markets per save, 2 tries, never blocks a publish) and the registry keeps it as server field
  `publishMark {px, at, src}` (a mark read >2 min from the publish isn't kept; no save can add, move or drop it).
  `gradeCall` fills a call at the post only if its entry is within `ENTRY_AT_MARK_PCT` (0.3%) of that mark; anything
  else takes the resting-order path above. Calls without a mark (all before Oct 11, or a failed read) keep the
  hour-range rule, so no stored grade moved and `GRADE_V` stays 3. The advisor warns on `!atMarket` (0.3% of the last
  price). The call-ledger hash does NOT include the mark (fixed field list; changing it breaks the anchored chain).
  Tests: `publishMark.test.mjs` + publish-mark cases in `logic.test.mjs` / `routes-lab.test.mjs` (fake reader). The scoreboard (`axisbt.mjs`) has its own grader — not touched (engine freeze).
  **The call page states it (2026-10-11):** "MARKET AT POST $X · Orderly mark, read by the server when this was published"
  + what the grader does with this entry (`app/lib/entryAtMark.mjs publishMarkLine`; `ENTRY_AT_MARK_PCT` lives there and
  logic.mjs imports it, so the page and the grader can't use different bands). Calls without a mark show nothing.
  **Live after deploy (Sept 29, 04:40 UTC): the caller board is EMPTY, correctly** — all 8 wallets with graded calls
  are net-negative once entries must trade (Nexus Signals 173 calls −0.12R · 0x9a30 29 −0.35R · 0xa77c 28 −0.33R ·
  0x2484 33 −0.29R · 82mm 14 −0.13R · 2e91 13 −0.26R · 0x325d 9 −0.58R · 0xd9f7 6 −1R). The ranked records rested on
  four shared manual limit longs (BTC 61k/62k/64,094, ZEC 452) that never filled — now PENDING — plus a BTC 64,500
  short that filled and stopped out. `/theses/leaderboard` returns empty arrays by design when nobody qualifies: an
  empty board is not an outage — check `/theses/process/:wallet` before debugging.
  **Cards show a position only once the entry trades (2026-10-11).** An unresolved call used to read as a live
  position everywhere: a LONG limit at $2,400 with ETH at $2,538 showed "+2.73R at target" with no trade behind it.
  The fill rule moved out of `gradeCall` into `entryFill` (logic.mjs, same answer, all old tests pass) and the hourly
  pass stamps server fields `fillState` ("WORKING" = entry not traded, "OPEN" = traded) + `filledAt` on every
  unresolved public call (`applyFillStamp`, grading.mjs; in PASS_FIELDS + SERVER_FIELDS, so no client save writes
  them); the permalink reads it live. Display: `app/lib/callLifecycle.mjs` (WORKING / OPEN / CLOSED / UNCHECKED;
  unstamped = OPEN only when the entry was within 0.3% of `publishMark`, else UNCHECKED, never a guess) +
  `app/components/AwaitingFill.tsx`. Feed card, call page and trader profile (cards + In flight list, whose R total
  now counts filled calls only) show "Awaiting fill at $X · mark N% above the entry", a dashed outline, no R and no
  P&L. Grading unchanged. The owner's Lab ThesisView does the same for PUBLISHED calls (2026-10-12: no P&L row, no
  "price tagged your TP1" notice until the entry trades); private calls are never stamped, so they keep the live P&L row.
  **Cards read R:R from the LEVELS (2026-10-11).** The stored `riskReward` is client-written and some clients wrote it
  to TP2 (a card showed 1:5.00 beside levels that make 1:2.60; the grader paid 2.60). Every card, share text, OG card
  and profile average now uses `callRR` (`app/lib/callMath.mjs`, pinned to lab-api `callR` by test); TP2 shows as
  RUNNER. Public calls carry no size, so the live row reads MOVE in R and % (`liveMove`), never "+$0.00". ⚠️ `/feed`
  also carries RESOLUTION rows (`resolution:true`, no levels): filter them before treating rows as calls (the trader
  profile didn't, and showed them as $0.00 calls stuck on "Checking fill").
  **Feed RANKS never ranks on KV data (borst + Ember, 2026-09-29).** `LeaderboardView` lists ONLY graded callers, in the
  grader's order (/theses/leaderboard), then EMERGING callers unranked ("—"); nobody else. It used to rank everyone in the
  feed, falling back to the Lab's own statuses (`buildLeaderboard`/`calcRepScore`) and the on-chain Rep Score (outcomes
  callers close themselves) under a "RANKED BY KV DATA" label. Now: "No verified callers yet." when nobody's graded, a
  load error when the board can't be read (never an empty board for a failed read). Don't add a fallback ranking.
  **No self-scored REP anywhere (2026-10-16).** The RANKS row's "REP" column and the profile's "REP 56" box were
  `calcRepScore` (hit rate + PLANNED R:R bonus) or the on-chain Rep Score (outcomes callers close themselves). Gone: the
  row shows the grader's merit chip + "PLANNED R:R" (from levels); the profile shows "RANK ▪ SIGNAL" from
  `/theses/process/:wallet` (`meritRank`), nothing when unranked. The copilot's `get_trader` reads the same grader record
  (no typed P&L, no self-marked statuses). **Rep Score code deleted (2026-10-16):** `fetchOnChainRepScore` + the
  `NexusRepScore` address/ABI (frontend), worker `calcRepScore` + `buildOgSvg`; legacy `/og/trader/:w(.png)` now 301s to
  `/og/identity`. ⚠️ The published Bankr skill (`nexus-trading-labs/references/feed-leaderboard.md`, a byte copy of
  BankrBot/skills) still tells agents to rank by `repScore`: fix it in BankrBot first (PR from StephenBorst/skills),
  then copy back.
  **Shared identity card (2026-10-16, borst: "no badge is better than a made-up one").** `/og/identity/:w(.png)` +
  `/share/identity/:w` + the profile's 𝕏 Share / ✦ Cast all read ONE model, `app/lib/identityCard.mjs`
  (`identityCardModel` / `identityShareText`, tested), on ONE loader
  (`workers/nexus-lab-api/identity.mjs loadIdentity` = the /theses/process record; a failed read = zero record, never
  invented). Rank chip ONLY when the grader gave a merit rank (no "BUILDING" placeholder); record always in parts
  ("N graded calls · W% hit · ±R avg"); under 5 calls = "TO QUALIFY: N graded calls to the caller board" (never "to
  Signal": Signal also needs net-positive R); third person ("their edge"). Share image URL versioned by the record
  (`identityCardVersion`, X caches by URL). The profile's share actions wait for /theses/process.
- **Split exit + LATE_ENTRY fix (2026-10-12, borst: engine A/B rivalry).** (1) **`exitPlan: "SPLIT_50"`** (declared
  at publish, frozen by callLock like the levels; a TP2 ALONE declares nothing, since Engine A and older calls carry TP2
  as a note): `gradeCall` closes half at TP1, half at TP2, BOTH on the original stop (breakeven-after-TP1 is a different
  strategy; don't mix). Total 0.5·R1 + 0.5·R2 or 0.5·R1 − 0.5; WIN when > 0; PENDING until the runner closes, with
  `tp1At`/`bankedR` (+ server stamp `tp1HitAt`). Declared split with TP2 not beyond TP1 = INVALID; `/proxy/thesis-register`
  400s `bad_split` BEFORE gas. Lab form: SPLIT EXIT checkbox under the levels (shown when TP2 is set). No GRADE_V bump (no
  stored call had the field). Engine B's 5 calls from Oct 12 00:54 UTC predate it → graded TP1-only, permanently.
  (2) **LATE_ENTRY only fires on a call graded as filled at the post** (`entryFill(...).atPost`) whose market had run
  >0.5R past the entry (mark = `publishMark.px` if present, else the posting hour's close). Resting orders are graded
  from their fill, so their R is obtainable: never flagged (`components.resting`). `PLAN_V = 2` (grading.mjs) re-derives
  plan stamps inside the 60-day horizon once (13 public calls carried LATE_ENTRY: 8 Engine A, 5 Nexus Signals). The
  draft advisor passes the latest close as the mark so it judges a draft the way a publish would.
  **`GET /verify/:wallet/:id` = the grader re-run (2026-10-12, `routes-verify.mjs`, tested).** The call page's "Re-grade
  from candles" button. It used to run its own first-touch check on CoinGecko candles that ignored the entry-must-trade
  rule (a never-filled limit read as a WIN) and answered for PRIVATE calls too. Now: public, non-holders, non-duplicate
  calls only (else 404); `gradeCall` on the same `tvhist:v2` candles every grader reads, ignoring the stamp; verdict
  MATCH / MISMATCH / UNSTAMPED / NO_DATA vs the stored stamp; `source` = the public Orderly /tv/history URL. The secret
  `COINGECKO_API_KEY` is no longer read anywhere.
  **Share card + permalink answer public calls only (2026-10-12).** `GET /og/thesis/:w/:id(.png)` (now
  `routes-ogthesis.mjs`, tested) rendered whatever id matched, so a private or holders-only call's levels + notes were one
  guessed id away; `/share/thesis` and `/thesis` checked `isPublic` alone. All three now use `isPublicCall` (routes-verify:
  public, not holders-only, not a `duplicateOf` copy) → 404 / bounce. No share button builds these URLs for an
  unpublished call.
- **Registration hardened + keyless index (2026-10-12, after an agent burned ~$0.15 gas and indexed nothing).**
  `routes-thesisreg.mjs` (I/O) + `thesisRegister.mjs` (rules, tested vs viem). `/proxy/thesis-register`: `checkRegistration`
  (side, symbol, levels via callR, 6-decimal scale error ≤0.1%, exitPlan/split, notes ≤1000 B) + an `eth_call` simulation
  from the wallet run BEFORE Bankr; KV `thesisreg:pending:{sha(wallet|calldata)}` (15 min) stops a second submit of the
  same call (a repeat returns the first txHash; 409 `in_flight` while the outcome is unknown; `retry:true` overrides only
  a submit Bankr explicitly refused). ⚠️ KV has no compare-and-set: an isolate-local `inflight` set serialises identical
  requests in ONE isolate (2026-10-13, after BankrBot/skills#777 review: two concurrent identical requests got two
  txHashes); since 2026-10-23 the submit also holds the call's lease in the `NexusLock` Durable Object (lock.mjs, 180 s,
  no wait), so a second identical request on ANY isolate gets 409 `in_flight`, and an unreachable lock = 503
  `lock_unavailable`, nothing sent. The skill still says "send one, wait for its answer"; Bankr fetch has a 45 s timeout and accepts `txHash`/`transactionHash`/`hash`; a
  slow receipt = 202 `{pending, txHash}`, never "nothing written". **`POST /theses/index {txHash, walletAddress}`** = no key:
  receipt status 0x1 + EXACTLY ONE registry event naming the wallet + exactly one decodable `registerThesis` in the tx
  input (nested smart-account calls work; one+one so a bundle can't hand a wallet another's levels) + block ≤6h old →
  the call is built FROM THE CALLDATA (`thesisFromRegistration`), id `reg-<txHash[2:18]>` (idempotent), `onChainId` kept.
  The split is declared ON-CHAIN as `#SPLIT_50` in the notes (the contract has no field; a body-only flag would let
  whoever indexes first choose the grading). Skill refs document both paths + every status. ✅ PUBLISHED: BankrBot/skills#777
  (fork branch `StephenBorst/skills:nexus-thesis-registration`) merged 2026-10-14 after review (example fix, "send one,
  wait" wording, mark freshness fields, one nine-arg ABI); this repo's copy re-synced from it 2026-10-15. **✅ LIVE-VERIFIED 2026-10-12 (Engine B,
  borst):** ETH SHORT via `/proxy/thesis-register` → 200, tx `0xbd180a17…8d113e`, onChainId 39, stored as
  `reg-bd180a17119ae795` with `exitPlan: SPLIT_50`, a `publishMark` (2416.55 vs entry 2416.7 → filled at the post),
  `fillState: OPEN`, and the row on `/theses/status/0x3b2cd0961aec641fb9c821661d173eedf1bcfbe4`. No fallback needed.
- **Call status + fill alerts (2026-10-12, the A/B's hands-off piece).** `GET /theses/status/:wallet` (no key,
  `routes-callstatus.mjs`, rows in `callStatus.mjs`, tested): the wallet's PUBLIC open calls (no private, holders-only
  or `duplicateOf` copies) newest first + last 10 graded. Per call: `state` from the grader's stamps (WORKING / OPEN /
  RUNNER = split with `tp1HitAt` / UNCHECKED, via `callLifecycle`), `plannedR`, and `live` = ONE all-markets Orderly
  futures read cached 20 s in the isolate (a failed refresh reuses it ≤2 min, `marksStale: true`; older = no marks;
  `markAt`/`markAgeSec` always given — a review caught a 5-min-old mark served as fresh): `levels.{entry,stop,tp1,tp2}.{pct,r}` from the mark, `moveR` (open),
  `crossedEntrySincePost` (WORKING, from `publishMark`). Two clocks, labelled: state = hourly grade, live = mark now.
  **Alerts:** the hourly pass (`gradePublicTheses`) collects `fillEvents(before, t)` — FILL = a resting order that
  traded AFTER the post (`filledAt > createdAt`; a fill at the post isn't news), TP1 = `tp1HitAt` newly set — and sends
  them after the write via `notifyFillEvent` (resolutions.mjs → `appendNotification`: in-app + phone push + generic
  Telegram; types `call_fill` / `call_tp1`, push topic `calls`). No public feed event. Up to an hour late by design.
- **Split guard + exit time (2026-10-22, from the Oct 19 A/B read).** (1) Engine B's `eng-b-21-sol-long` was published
  as SPLIT_50 with TP2 = TP1 through the Lab save (the form warns; the API didn't check) → INVALID forever, and status
  showed it OPEN. Now `sealTheses` refuses a first publish whose `splitPlan` is invalid ("a split exit needs TP2 beyond
  TP1": kept private, listed in `refused`); `/theses/index` answers 422 `publish_refused` + reason and writes nothing.
  Already-published bad calls stay frozen. `/theses/status` reads them as state `INVALID` + `invalidReason` (also levels
  on the wrong side of entry), no live block, `counts.invalid`. (2) `gradeCall` WIN/LOSS carry `exitAt` (sec, start of
  the hour the call — for a split, its last half — closed). The hourly pass stamps server field `exitedAt` (ms; in
  `SERVER_FIELDS` + `PASS_FIELDS`) and backfills calls graded before it ONCE (`stampExit`: only when the re-grade agrees
  with the stamp, else `null` = derived, unavailable). Status `graded.exitedAt`. Hold time = exitedAt − filledAt
  (hour precision) — for the engine A/B compare view, held until both engines have ≥20 graded calls in the window.
- **TP2 = TP1 split = one target (borst, 2026-10-23).** The split rule moved to ONE place, `app/lib/callMath.mjs`
  (`SPLIT_EXIT`, `splitPlan`, `callInvalidReason`); lab-api `logic.mjs` re-exports it (a test pins the identity). A
  SPLIT_50 whose TP2 IS its TP1 closes both halves at TP1, so `splitPlan` returns null and the call grades as the
  single-target call (test: identical grades on win / loss / same-candle / open tapes). TP2 short of TP1 = still INVALID
  and still refused at publish. Moved exactly 4 calls, all ungraded before (Engine B #21 SOL, #22 ZEC, #23 BTC, #24 ETH;
  checked old vs new rule on all 321 public calls: 0 of 295 stored grades touched); they re-grade on the next hourly
  pass (no stamp ⇒ graded every pass). Engine B's v2.1 template (TP2 = TP1 + SPLIT_50) is valid now. **Cards:**
  `callLifecycle` has state `INVALID` (from the levels, never from gradeCall's INVALID, which also means "no candles");
  `AwaitingFill` shows "NOT GRADED · <reason> · counts nowhere" + pill "Not graded" on the Feed card, call page, trader
  profile and the owner's Lab; the share card reads NOT GRADED. Live today: no public call is INVALID.
  **Publish refuses ungradeable levels (2026-10-23):** `sealTheses` also refuses a first publish whose levels are missing
  or on the wrong side of entry (`callInvalidReason`; reason "the levels can't be graded: …"), so the API and house paths
  match the Lab form. 0 of 321 live public calls were affected. **Split with a stopped runner** (`splitRunnerStopped`,
  callMath.mjs: grade ≈ 0.5·R1 − 0.5) reads "TP1 hit, runner stopped ±R" on the feed pill, "TP1 HIT · RUNNER STOPPED" on
  the call page, trader profile and Lab best/worst, and "GRADED · TP1 HIT, RUNNER STOPPED" on the share card, instead of a
  bare HIT TP / STOPPED OUT (live: Engine B #18–#20 at +0.25R, one at −0.04R). Display only, grades unchanged.
- **⚠️ ONE CALL, ONE WALLET — the double-count (2026-09-29).** Root cause fixed: the Lab's device copy is PER WALLET
  (`app/lib/labCache.mjs`: `lab_thesis_trades:{addr}` / `lab_note:{addr}:{day}`; the old shared keys = the guest copy).
  A wallet's first session takes the guest copy's PRIVATE drafts + notes once (published calls never: they come from
  their own wallet's record), then the guest copy is emptied (backup `lab_thesis_trades:guest-backup`). `useLabStorage`
  switches copies on a wallet change and never lands an async result in the wrong wallet's copy. Existing copies:
  `callDedupe.mjs resolveDuplicates` (hourly, after grading) settles a call copied into several wallets ONLY on proof of
  who made it, and only if that wallet holds a copy — (a) house ids `nexus-…`/`catalyst-…` → `HOUSE_CALLER_ADDRESS` /
  `HOUSE_CATALYST_ADDRESS` (0xfc8c… = Nexus Signals); (b) the copy's `onChainTxHash` → the ThesisRegistry's
  `ThesisRegistered` trader (msg.sender), matching `onChainId` (`thesisRegistrant`). Proofs cached in `callproof:{id}`.
  Every other copy gets server field `duplicateOf: <owner>` — NOTHING is deleted; the board, the hourly grader, the
  stance board, the feed, the challenge fan-out and `publicLabView` skip marked copies (the ledger doesn't: it proves
  which records exist). **LIVE since 2026-09-29 (borst: "flip it"):** worker var `CALL_DEDUPE_LIVE="true"` in lab-api
  wrangler.toml writes the marks each hourly pass; `GET /theses/duplicates` shows the plan and `marksWritten` (owner,
  evidence, per-wallet before/after). Comment the var out to go back to report-only (written marks stay).
  Sept 28 data: 35 copied calls / 114 copies; 18 house ids, 17 with an on-chain tx (16 also held by 0xfc8c), 1 held only
  by the two Solana wallets. **First live report (Sept 29):** 17 house ids proven (→ Nexus Signals; 34 copies to mark in
  0x9a30/0xa77c), 18 unresolved — the 17 on-chain ones hit the event-hash bug above; unresolved rows now say why
  (receipt unreadable / tx failed / no registry event / receipt budget). **After the #59 fix (05:17 UTC):** 33 of 35
  proven — 17 house → Nexus Signals, **14 on-chain → 0xa77c** (borst posted the manual calls from the 24h paper-arm
  wallet), 2 → 0x325d; 2 left alone (a SOL call with no tx held by 7 wallets; a ZEC call 0xa77c registered but no longer
  holds). 107 copies marked. Marking changes no ranking (nobody qualifies either way); it turns 4 wallets EMERGING
  (82mm 3 calls +0.67R · 2e91 2 +0.25R · 0x325d 3 −1R · 0x9a30 2 −1R). Tests: `labCache` / `callDedupe` /
  `registryEvent` (.test.mjs).
- `GET /theses/leaderboard`: ranks public-thesis authors by hit-rate + avg-R over ≥5 resolved calls
  (net-positive-R gate, sample-confidence shrink). `GET /theses/ledger`: canonical SHA-256 of the public
  call set (proof-of-call fields + createdAt), recomputable, prev-linked chain (`/theses/ledger/chain`),
  `onChain` proof merge. anchor worker `anchorOne()` anchors agents + theses each run (separate roots/events,
  KV-deduped). Frontend: **VERIFIED CALLERS** board atop Feed RANKS (`app/pages/feed/index.tsx`).
- ⚠️ Honest ceiling: the Orderly *trading API* (`/v1/position_history`, `/v1/positions`) is private-auth (own account
  only) — that's why we grade the CALL vs public price for the caller leaderboard. **BUT that is NOT the only Orderly
  data source** (corrected 2026-07-17): the **public dashboard indexer** `orderly-dashboard-query-service.orderly.network`
  exposes per-account rankings + positions + realized/unrealized PnL across the whole broker network with NO auth
  (`/ranking/realized_pnl`, `/ranking/positions`, `/trades`, `/get_account_volume_statistic`; limit max 200). Smart
  Money uses it as the PRIMARY source (see below). Don't repeat "Orderly per-address is fully private" — the trading
  API is; the settlement indexer isn't.

## Engagement layer — competitor-informed, on the trustless core (2026-06-15) ⭐
Studied FOMO (fomo.family) + Legend (app.legend.trade) — both win on live-positions feeds + clans/arena +
frictionless onboarding, but rank on SELF-REPORTED PnL. Built their engagement surfaces on our verifiable
grading (the moat they can't copy). 5 shipped this session (#3 Arena/Seasons deferred):
- **#1 LIVE NOW feed** — `GET /agents/live` aggregates currently-OPEN positions (agents from
  `agent:state.current_position` non-paper + opted-in humans), uPnL **recomputed from PUBLIC mark price**
  (never client-claimed). Frontend `app/pages/feed/LiveNow.tsx` (top of feed view, 25s poll, fail-soft).
  **Human opt-in (Phase 2):** `POST /live/publish {walletAddress, walletSig, positions, displayName?, pfpUrl?}`
  — can't read others' positions server-side (private key), so the CLIENT publishes a snapshot stored with a
  ~6-min TTL (`live:human:{addr}`, self-expiring = nothing retained). ecrecover-authed. Mini app has a 📡
  Broadcast toggle (publishes on each status refresh w/ Farcaster name/pfp; off = clears).
- **#2 Desks** (clans) — `app/pages/feed/Desks.tsx` in Feed RANKS. `/desks` create/join/leave (walletSig
  ecrecover, ONE desk per wallet via `desk:mem:{addr}`, `desk:rec:{id}`; auto-disband empty + owner transfer),
  `GET /desks` ranked board, `GET /desks/:id` detail. **Desk score = AGGREGATE of members' graded calls** via
  the shared `computeCallerStats(env)` (extracted from /theses/leaderboard so the two never drift).
- **#4 Real-time alerts** — `app/components/LiveAlerts.tsx` (GLOBAL, mounted in `App.tsx`). Polls /agents/live,
  diffs new opens (skips backlog on first load), bottom-left toasts + opt-in OS `Notification`. No push infra.
- **#5 Watch-only** — `app/pages/feed/WatchOnlyBanner.tsx` (disconnected visitors only). Frames the already-
  public surfaces as explore-before-connect. Dismissible.
- **#6 Merit ranks (identity ladder)** — `rankCaller(stats)` in lab-api `logic.mjs` (+tests). Earned from
  graded record, NOT bought (distinct from $NEXUS holder tiers): ▪ Signal (5+ calls, net+R) → ◆ Sharp (15+,
  ≥50%, ≥0.5R) → ✦ Apex (30+, ≥55%, ≥1R). Attached to /theses/leaderboard entries (`meritRank`) + green badge
  on VERIFIED CALLERS board.
- ⚠️ All of the above only POPULATE with real usage (open positions / 5+ graded calls / formed desks) — sparse
  at cold-start BY DESIGN (fail-soft renders nothing), not broken. KV keys live in LAB_STORE.

## $NEXUS token & holder perks (pure-meme + flywheel UI)
$NEXUS = pure community meme token on **Base** (`0x3D958634ab725B627919EF8F2Ed59227309fDba3`, 100B supply,
18 decimals). **Zero built-in utility / revenue share** — perks are cosmetic/access only; the framing is
baked into the code comments. Keep it that way (Howey). The real lawyer-gate is the first buyback (see the Sept-25 SEC FAQ note + `docs/treasury-buyback-policy.md`).
- **Tier hook** (`app/hooks/useNexusTier.ts`): reads $NEXUS balance on Base via viem with a CORS-friendly
  RPC `fallback()` (llamarpc/publicnode/drpc — the default `mainnet.base.org` 403s/CORS-blocks the browser,
  which silently hid badges). Module-cached, fail-soft. **Tiers (low→high): ▪ OPERATOR 50M / ◇ ARCHITECT 100M
  / ◆ ORACLE 250M** (`TIER_THRESHOLDS`). Non-hook `fetchNexusTier` + `fetchBurnStats` for list/widget use.
- **Badge** (`app/components/NexusTierBadge.tsx`): terminal-green chip, renders null for non-holders. On
  Trader profiles + Feed (trader rows + thesis cards).
- **Holders Room** (Lab tab, `app/components/HoldersRoom.tsx`): gated by connected wallet's tier. Thesis
  visibility is a **3-state cycle PRIVATE → PUBLIC → ◆ HOLDERS** (`holdersOnly` flag in ThesisTrade); holders-only
  theses are EXCLUDED from public `/feed` and shown only here. Server-gated endpoint **`GET /feed/holders?
  address=&ts=&sig=`** in lab-api: verifies an EIP-191 signed+timestamped challenge via **secp256k1 ecrecover
  (`@noble/curves`)** (recovered addr must match, ts fresh ≤10min) THEN on-chain balanceOf ≥ `OPERATOR_MIN`.
  ⚠️ **`OPERATOR_MIN` in lab-api MUST match the frontend OPERATOR threshold** (currently 50M) or badges/gate drift.
  Frontend caches the signature per-session (8min) to avoid re-prompting.
- **⚠️ STALE (2026-10-12): `NexusMarket` + `NexusTreasury` are deleted** — the strip was slimmed to `NexusBuyBar` on Aug 16
  and the treasury moved to `TreasuryInventory` on Sept 12; the bullet below is history.
- **Public flywheel strip** (Feed header + Lab header + landing): `NexusMarket` (live price/MC/vol/liq from
  GeckoTerminal, **client-side fetch** — GeckoTerminal/CoinGecko 403 datacenter IPs; carries the GT link-back) +
  `NexusTreasury` (USDC balance of the Safe on Arbitrum; LIVE — `NEXUS_TREASURY_ADDRESS` is set to the Safe) + `NexusBurnCounter` (on-chain $NEXUS at dead address as % of supply;
  honest at 0 until first burn). All fail-soft.
- **Landing** (`nexus-landing` repo, static `index.html`, auto-deploys on push to main via its own Action): has its own $NEXUS market
  strip (inline GeckoTerminal fetch). ⚠️ `.assetsignore` excludes `.git` (the assets dir is repo root — was
  publicly serving `.git/`). Announcement-tweet arc drafted: GeckoTerminal verified → Treasury Safe live → flywheel.

## Buy $NEXUS / swap (investigated in depth — don't re-derive)
- **v1 SHIPPED:** `BuyNexusButton` deeplinks to Uniswap on Base (`app.uniswap.org/swap?chain=base&inputCurrency=ETH&
  outputCurrency=<NEXUS>`), lives in `NexusMarket` so it shows on Feed + Lab + landing. This is the ONLY reliable
  $NEXUS buy path today (Uniswap natively handles the pool's hook + dynamic fee).
- **The pool (Uniswap v4 on Base):** poolId `0xdc5be7…2009`. PoolKey = currency0 **$NEXUS** / currency1 **WETH**
  (`0x4200…0006`), **dynamic fee** (`0x800000`), tickSpacing 200, **custom hook `0xbb7784a4d481184283ed89619a3e3ed143e1adc0`**
  (launchpad/Clanker-style). PoolManager `0x498581ff…2652b2b`, V4Quoter `0x0d5e0F97…532048D`. Only ~$63K liq.
- **Hook vetting (DONE, swap-friendly):** flags = beforeInitialize/add-liq/remove-liq + **beforeSwap/afterSwap**,
  **NO returnsDelta** (doesn't skim swaps). `V4Quoter.quoteExactInputSingle` returns clean numbers through it with
  empty `hookData` (verified: 0.01 WETH → ~25.2M NEXUS). So an **embedded in-app swap is GO-able + low-risk** (~1wk):
  Universal Router `V4_SWAP` w/ the full PoolKey, `zeroForOne:false` for WETH→NEXUS, `WRAP_ETH` for native ETH in.
- **⚠️ NO aggregator routes $NEXUS yet:** LiFi AND Fabric (`route.withfabric.xyz/v1/quote`, header `X-App-Id`) both
  return **"No route found"** for WETH→NEXUS while routing majors (WETH→USDC) fine. It's the **v4-hook indexing gap**,
  NOT pool-specific — they'll auto-route NEXUS once they index v4 hooks OR the pool deepens. So embedded $NEXUS swap =
  hand-build (vetted) OR wait. Real lever = **liquidity depth** (treasury buyback / LP seeding).
- **Spandex/Fabric:** ⚠️ **NO LONGER IN THE REPO (verified 2026-09-04, repo-wide grep).** The old
  `app/components/SpanDEX/*` + `useSpanDEX.ts` scaffold (cloned `github.com/withfabricxyz/spandex`, placeholder
  `api.fabric.com/quote`, never wired) is GONE — the only "fabric" hits left are the word "fabricated" in comments.
  Reviving Fabric is a FRESH build, not a restore. Fabric endpoint = `route.withfabric.xyz/v1/quote` (header
  `X-App-Id`); Fabric AND LiFi both return "No route found" for WETH→$NEXUS (Uniswap v4-hook indexing gap, not the
  pool) while routing majors fine — so an aggregator still can't buy $NEXUS; Uniswap deep-link (or the vetted
  hand-built v4 Universal Router call) remains the honest $NEXUS path.
- **⚠️ In-app spot = router + sign, NOT a Nexus book.** Orderly SDK ships ZERO spot (perp packages only; grep the
  hooks/types dist — no `spot` API). WooFi (`woofi-swap-widget-kit`, a standalone WooFi pkg, not `@orderly.network/*`)
  is the ONLY in-app fill, and only for majors it quotes. `/token` swap layer (SHIPPED, quote-only, no signing):
  Solana non-perp → real keyless **Jupiter** quote (`quote-api.jup.ag/v6/quote`, `swapQuote` in `app/pages/token/
  data.ts`) → "Swap via Jupiter" preview (deep-links to complete). EVM → named Uniswap deep-link (no keyless
  WooFi/0x quote to trust). Perp-listed names keep Long/Short on Nexus, never probed. No quote + no venue →
  disabled "No route", never a fake Buy. NEXT: in-app signing (approvals exact-amount, slippage cap, confirm step)
  as a SEPARATE reviewed pass — the highest-risk code in the app.
- **✅ Fabric EVM quote LIVE-VERIFIED (2026-09-04), contract PINNED.** Worker `GET /swap/quote` (nexus-lab-api)
  injects secret `FABRIC_APP_ID` (set) as header `X-App-Id` and calls `route.withfabric.xyz/v1/quote`. **Request =
  0x-style query:** `chainId`, `sellToken`, `buyToken`, `sellAmount` (our client sends neutral `chain`/`tokenIn`/
  `tokenOut`/`amount`; the worker maps to Fabric's names — client never learns the dialect). **Response (verified
  200):** quote out amount = `amountOut`; price impact = **`priceImpactBps` (BASIS POINTS**, 50 = 0.5% — worker
  normalizes `/100` to a percent so client `priceImpactPct` matches Jupiter). **Execution route (for signing):**
  `approval.{token,amount,spender}` (the ERC-20 approve — spend EXACT `approval.amount`, never infinite),
  `transaction.{to,data,value}` (the swap tx to sign), `minimumAmountOut` (the slippage floor). Worker returns the
  RAW body so these stay available. ⚠️ **Fabric has a curated TOKEN LIST — an unlisted token 404s** (e.g. PEPE
  404'd; WETH/USDC on Base work). That's fine: worker → ok:false → client falls back to the honest Uniswap
  deep-link. So "Swap via Fabric" shows for Fabric-listed EVM tokens; unlisted → Uniswap. SIGNING pass builds on
  the execution fields above (exact-amount approve → tx via the mini-app `eth_sendTransaction` pattern → confirm
  modal showing amount/minReceived/venue → /security-review before merge). Solana signing still deferred (no wallet wiring).
- **✅ In-app EVM/Fabric BUY signing — LIVE and tested (see "Settled"; the notes below are the build record).** `app/pages/token/swapExec.ts` = the ONE signing site: `planBuy()` fetches an EXECUTABLE Fabric quote
  (worker `/swap/quote` now forwards an optional `taker` + surfaces normalized `approval{token,amount,spender}`/`tx{to,data}`/
  `minOut` alongside `raw`), VALIDATES hard, then `executeBuy()` signs via `useWalletConnector().wallet.provider`
  (`eth_sendTransaction`). Guards (all pre-signature): approve token MUST === our hardcoded USDC (never Fabric's claimed
  token — we encode approve against OUR usdc addr), approve amount MUST === exact sellAmount (never infinite), tx.value
  MUST === 0 (else ETH-drain — and we force `0x0` on send anyway), wallet MUST be on the token's chain (ensureChain
  re-reads + aborts), swap receipt status 0x0 → surfaced as a revert (no fake "sent ✓"). ERC-20 calldata is hand-encoded
  (`0x095ea7b3` approve / `0xdd62ed3e` allowance) — **verified byte-for-byte against viem** (caught a double-`0x` bug in
  review). GATED + ADDITIVE: the button only appears for Fabric-quoted EVM tokens, side=BUY, wallet connected; the honest
  Uniswap deep-link never leaves (demoted to a secondary line). BUY-only (USDC→token); Solana + SELL stay deep-link.
  Confirm modal shows pay/receive-est/min-received/slippage/impact; nothing signs until "Confirm swap". ⚠️ First live
  test: confirm Fabric's `taker` param name (we send `taker`; if unhonored the takerless tx still binds recipient to
  msg.sender) and run a small real buy on a Fabric-listed token (e.g. WETH/BNKR on Base) before trusting.

## ✅ spanDEX replaces Fabric on /swap/quote (2026-09-29) — read before touching the EVM swap
- **Fabric shut down Sept 16 2026** (their own deprecation notice); `route.withfabric.xyz` 525s. The Fabric notes
  above are history. `/swap/quote` now runs `workers/nexus-lab-api/spotQuote.mjs` on **`@spandex/core` 0.11.1**
  (pinned, bundled in the worker, +6 KB gzip): `getRawQuotes` (no simulation, no RPC) over **Nordstern** (keyless,
  always) + **0x** only when secret `ZEROX_API_KEY` is set (header only, never the URL). **Key SET by borst 2026-09-29**
  (`wrangler secret put` from `workers/nexus-lab-api`).
- **⚠️ 0x goes through `SafeZeroX`, never the SDK's bare `zeroX()` (fixed 2026-09-29).** 0x answers "no liquidity" as
  HTTP **200** `{"liquidityAvailable":false,"zid":…}` with NO `route`; @spandex/core 0.11.1 (the latest) only handles
  non-200s, so it crashed on `quote.route.tokens` → `failures` read "Cannot read properties of undefined (reading
  'tokens')". `SafeZeroX` (extends the exported `ZeroXAggregator`) checks the body first → clean failure `"0x: no
  liquidity for this pair and size"` with 0x's reply as `detail`; Nordstern still quotes. (`QuoteError` isn't exported,
  so it throws a plain Error with `.details` — what the failures mapper reads.) Live after deploy: 1 and 20 USDC→WETH
  on Base both `ok`, no failures. Drop the wrapper only if a new SDK version checks `liquidityAvailable` itself.
- **Fee = native spanDEX options** `integratorFeeAddress` + `integratorSwapFeeBps` from `SPOT_FEE_RECIPIENT`/`SPOT_FEE_BPS`
  (cap 100). On the wire: Nordstern `convenienceFee=0.1` (PERCENT) + `convenienceFeeRecipient`; 0x `swapFeeBps` +
  `swapFeeRecipient`. `feeApplied` is true ONLY when the provider confirms it (0x: `fees.integratorFee`; Nordstern:
  its `convenienceFee` echo — just our percent repeated — AND our recipient INSIDE the swap calldata) — never assumed.
  **Live-verified 2026-09-29:** 20 USDC→WETH on Base, taker ≠ recipient → `0x34dF…B45c` embedded in Nordstern's
  calldata as its own field, minOut stated, router `0xC87D…fC3d`. **✅ Real swaps, fee
  landed both ways (borst, 2026-09-28 ~23:45 MDT, $1 each, USDC ⇄ FAIR `0x7D92…CB07` on Base):** BUY 1 USDC → 116,302.04
  FAIR (quote said 116,301.09), tx `0xce8d02c1…d9c72b` — fee to `0x34dF…B45c` = raw `115467122561623266638` = **115.467
  FAIR (18 decimals) = 9.93 bps** of the output (≈$0.001). SELL 117,716.30 FAIR → 0.997294 USDC, tx `0x2800c693…2b8ec7` —
  fee = **990 raw USDC = 9.92 bps**. ⚠️ The fee is taken ON-CHAIN by Nordstern's router from the OUTPUT token (FAIR on a
  buy, USDC on a sell); our code only sends the 0.1% setting and never computes an amount, so buy and sell can't differ.
  ⚠️ Read raw fee amounts with the token's own decimals: the first read of the buy put the decimal 3 places off
  ("115,467 FAIR ≈ $0.99") — BaseScan's 115.467 was right. Route cleared for real volume. First live call 422'd once (transient); failures now carry the provider's `detail`. A provider that 400s on the fee → one clean
  retry without it (`feeConfigured:true, feeApplied:false`).
- **Same response shape as Fabric's** so swapExec's guards are unchanged; the worker also drops any quote that spends
  ≠ the asked amount, approves a token we didn't choose, or carries native value. `router: "spanDEX"`, `provider`
  names who filled it. Preview (no taker) quotes for `0x…dEaD` and returns NO calldata. `priceImpact` is null (spanDEX
  doesn't state one; the client no longer prints Number(null)=0%). `minOut` = the provider's stated floor or null (we
  never compute one). Client gate: `EVM_SIGNABLE_ROUTERS` in swapExec.ts.
- Tests: `spotQuote.test.mjs` (fake fetch through the REAL SDK: fee on the wire, key in header, 0x no-liquidity reply, preview has no tx,
  fee refusal fallback, pick guards). Cloud sessions can't reach Nordstern/0x/spandex.sh — verify live via
  `og.nexustradinglabs.com/swap/quote?...&taker=`.

## ✅ Flash (Definitive) spot router — order types + open orders (2026-09-27; read before touching Flash)
- Flash = the THIRD EVM spot router on /token (beside Fabric + the Uniswap deep-link). Ticket
  `app/pages/token/FlashSpotButton.tsx` (tabs **MARKET · LIMIT · TWAP · STOP**; STOP = breakout `stop` on a buy,
  `stop-loss` on a sell), panel `FlashOrders.tsx` (the wallet's orders, cancel, approvals + revoke), browser helpers
  `flashApi.ts`. Worker proxy adds secret `FLASH_API_KEY`; routes whitelisted by **`flashUpstream`** (keyProxy.mjs,
  tested): `POST /flash/quote|order`, `GET /flash/orders?funderAddress=`, `GET /flash/orders/:uuid?funderAddress=`,
  `POST /flash/orders/:uuid/cancel` — nothing else (no batch cancel, no PATCH, no setup-transaction relay).
- **Every order type signs the SAME `FlashOrder`** {swapper, vault, recipient, fromToken, toToken, fromAmount, salt,
  deadline}, domain `DefinitiveFlashAllowance` v1, verifyingContract = `0x5d00000873b6bf41539e6f5365b0ff7d3c368f78`
  (pinned `FLASH_ALLOWANCE`). **The limit/trigger PRICE is NOT in the signature** — Definitive's engine enforces it
  off-chain (their docs say so; the ticket says so). The signature binds spend cap + recipient + deadline, so that's
  what the guards check. Deadline per type (`deadlineOk`): market ≤ now+1h · limit/stop GTC = exactly `2^48−1`
  (`GTC_DEADLINE`) · GTT = the `expireTime` we sent ±120s · TWAP ≤ start + duration + 60s buffer + 300s slack. Unknown
  type → refused. Ticket offers expiry 1D/7D/30D/GTC (default 7D) and TWAP 15M/1H/4H/24H.
- **Approvals (changed 2026-09-27):** one allowance to FLASH_ALLOWANCE is SHARED by every open order spending that token
  — the old "approve exactly this order" would starve resting orders. Now: quote with `forceMinimalAllowance:true`
  (Flash returns the cumulative amount, not unlimited — verified live) and cap it ourselves via `approvalPlan`:
  ≤ this order + `openSpend(open orders on that token)` (from `GET /flash/orders`, every page; unreadable → REFUSE),
  ≥ this order, 0-resets pass. We always send OUR `encodeApprove(FLASH_ALLOWANCE, amount)`. Flash REJECTS
  `forceMinimalAllowance` together with `attachedBracket` → there Flash's approve is unlimited and approvalPlan caps it.
- **🐛 Bracket bug FIXED (2026-09-27):** the SL/TP pair sells the BOUGHT token and needs ITS OWN approval, which Flash
  returns on `attachedBracket.evm.approveTx` — NOT in `setupTxs` (live-verified: setupTxs = the USDC approve only).
  The old ticket never sent it → the exits would fail the moment a leg fired (Flash: "the exit fails entirely… the
  protective order is cancelled"). Now sent, sized by approvalPlan. `checkFlashBracket` also caps the pair's signed max
  at 1.2× the quoted output (live headroom ≈5%) — it pulls from the WALLET, so a big max could sell tokens held before.
  Flash takes the pair only as BOTH legs (one leg → "Request validation failed", live-checked) → the ticket blocks a
  half-set pair, and refuses a "protected" buy if the quote doesn't echo the pair.
- **Cancel** = `personal_sign` of Flash's exact plaintext `Definitive Flash v1 — Cancel Order\nOrder: <id>` (em dash
  U+2014; `flashCancelMessage` + `utf8Hex`, tested) → gasless. A cancel leaves the approval in place; the panel's
  **REVOKE** (approve 0) is the on-chain off switch. Market orders are polled after submit (`GET /flash/orders/:id`
  → `{order, fills}`) so the card says Filled (with the fill's `transactionId` → explorer) / Not filled + reason —
  it used to print "Filled ✓" on submit.
- **Other guards (unchanged):** `ensureChain` first; order swapper AND recipient = wallet; the trade's tokens;
  `fromAmount ≤ typed size + 1 base unit`; any `permitTypedData` REFUSED; approval receipts must be 0x1. New: the
  ticket reads the wallet's `balanceOf(fromToken)` and refuses an order the wallet can't fund; a stop whose trigger
  is already crossed is blocked (Flash would cancel it with REASON_ORDER_TRIGGERED_ON_ENTRY).
- **Testing Flash without our key:** Flash's docs print a PUBLIC integrator key "safe for development" (in every
  order-type page's Prerequisites note) — quotes/list/cancel-404 work with it from a cloud session via curl. Fixture `app/lib/__fixtures__/flash-quotes.json` = real quotes for every type (funder = our subscription
  receiver, nothing signed). Never place an order with it. Rate limit: 5 req/s per endpoint per key (ours).
- **Our fee — ON (2026-09-30): `FLASH_FEE_BPS = "10"`** in lab-api wrangler.toml → `withFlashFee` (keyProxy.mjs,
  tested) adds `flashIntegratorFeeBps` to BOTH /quote and /order (Flash requires them identical), drops any
  browser-sent value. Cap 100 bps (Flash allows 1000). **Stack = Definitive 10 bps (a PROMO rate through Dec 2026,
  may change after) + our 10 = 20 bps, plus gas** — both inside the quote's `estimatedFeeNotional`, which the ticket
  already prints as "Fee". Payout = the Flash Portfolio of the Definitive account that owns the API key (withdraw:
  app.definitive.fi → Flash Portfolio → connect the vault's wallet → Withdraw); per-fill `integratorFeeAmount` /
  `feeTicker` on `GET /orders/:id` reconcile it; paid in the stable/major side of the trade, else the input token.
  **Live-checked 2026-09-30 (Flash's public dev key, quote only):** $20 USDC→WETH on Base, fee off vs 10 bps →
  output −9.4 bps, `estimatedFeeNotional` $0.049 → $0.071 (+10.9 bps). **Base builder code — ON:**
  `FLASH_ATTRIBUTION_CODE = "bc_lrqwbh7u"` (borst's base.dev code, set in wrangler.toml 2026-09-30) →
  `withFlashAttribution` puts `erc8021AttributionCode` on /order ONLY (Flash refuses it on /quote), drops browser
  values, omits a malformed code (Flash would reject the user's order; a valid-but-unregistered code only goes
  unattributed). ⏳ Verify on the next settled Flash tx: calldata ends in the ERC-8021 marker `0x8021…`, payload =
  "<definitive>,bc_lrqwbh7u".
  **✅ LIVE TEST (borst, 2026-09-30, fee ON):** market buy $5 USDC → **698,319.86 FAIR** on Base with SL/TP attached,
  filled, tx `0xab1a055d…4a0658b8d` (success, ~$0.02 gas). A stop order placed then cancelled: gasless cancel worked.
  The USDC approval asked for exactly 1 USDC, not unlimited. **The ticket's "Fee" read $0.034312 on $5 (~69 bps) — not
  a fee bug:** `estimatedFeeNotional` = percentage fees + GAS, and gas is a flat ~$0.02–0.03 per fill on Base. $5 ×
  20 bps = $0.010 (Definitive $0.005 + ours $0.005) + ~$0.024 gas = $0.034. Same split as the $20 dev-key quotes (fee
  off $0.049 = $0.02 Definitive + ~$0.029 gas). The percentage part is 20 bps at every size; gas adds ~49 bps at $5,
  ~2 bps at $100. Our cut on that fill ≈ **$0.005** (may show as $0.01 or $0.00 once rounded); not yet confirmed in the
  Flash Portfolio. ⚠️ UX edge seen: the stop order came back noting "the trigger was already crossed when it was
  placed" — the ticket's `pxIssue` guard checks against the PAGE's price (and skips when it has none), so a trigger
  close to the market can pass it and still be crossed on Flash's own price. **Fixed 2026-10-11:** stops are now
  checked against FLASH's price — a MARKET quote at the same size (`flashRefPrice` = the target leg's notional ÷ amount;
  a stop quote is priced AT the trigger, so it can't say where the market is) — on preview and again right before
  signing; crossed → blocked ("Nothing was sent"), within 0.5% (`TRIGGER_NEAR`) → warning. Unreadable market quote →
  the page-price check stands. `triggerCheck` in flashGuards.mjs, tests `flashTrigger.test.mjs` (live fixture).
- **Key proxies gated** (`workers/nexus-lab-api/keyProxy.mjs`, tested): `/flash/*` + `/swap/jup/*` accept only our
  origins (ALLOWED_ORIGINS + `*.nexus-trading-lab.pages.dev`, https) and a per-IP isolate-local budget (flash writes
  30/min, flash reads 40/min, jup 120/min) → 403 `origin_not_allowed` / 429. Only browser code calls them.

## ✅ Cross-chain · NEAR Intents 1Click (2026-09-27) — read before touching CrossChainCard
- `/token` landing card `app/pages/token/CrossChainCard.tsx`: USDC/ETH on Arbitrum · Base · Ethereum → any other
  pinned asset, incl. SOL / USDC on Solana and BTC. Flow = 1Click quote → user sends ONE plain transfer to the
  quote's `depositAddress` → solver delivers → status polled (`/v0/status`). Browser-direct (1Click CORS is `*`),
  quote via the worker with our partner JWT (falls back to direct). Measured 2026-10-11: keyed and keyless quotes are
  priced the same (see the partner-key bullet below).
- **The deposit address is the whole money path**, so `app/lib/nearIntents.mjs` (`checkQuote`, 18 tests on REAL
  signed quotes in `app/lib/__fixtures__/oneclick-quote-*.json`) gates it BEFORE any wallet prompt:
  (1) ed25519 signature vs the key PINNED from the official SDK (`ONE_CLICK_PUBKEY`), same canonical hash as the
  SDK's `verifyQuoteSignature` (json-stable-stringify → sha256 → base58); (2) **a valid signature is not enough** —
  anyone can get a quote signed for THEIR recipient, so the signed request must carry the user's recipient + refund
  address, the pinned assets, the exact amount, ≤100 bps slippage, ORIGIN_CHAIN/DESTINATION_CHAIN types, no memo;
  (3) deadline = the EARLIER of our request deadline (~10 min, the price window) and the address's life (~3 days).
  EVM addresses compare case-insensitively; Solana/BTC exactly (base58 is case-sensitive).
- The tx is built from the PINNED `XC_ASSETS` table (`buildDepositTx`), never the response: ERC-20 = `transfer()`
  on the pinned USDC contract, value 0, NO approval (nothing left behind); native = value send. Before signing:
  positive account-mismatch block (`eth_accounts`), `ensureChain`, balance pre-check, `chainId` in the tx params.
  In-flight transfers persist in `localStorage` `nx_xc_track_v1` and resume polling on return (24h).
- ⚠️ **BTC's pinned id is the CANONICAL `1cs_v1:btc:native:coin`**, not `nep141:btc.omft.near` — asking with the
  alias comes back signed as the canonical id and checkQuote (correctly) refuses the changed asset. Found live;
  pin what 1Click signs, never loosen the asset check. All 6 origins × {USDC.sol, BTC} verified PASS live 2026-09-27.
- EVM destinations always pay the connected wallet (no typed address); Solana/BTC take a typed, shape-checked one.
- Local testing: Node's fetch ignores HTTPS_PROXY here — run live checks with `NODE_USE_ENV_PROXY=1`.
- **Our fee — ON (2026-09-29): 10 bps asked → borst.eth `0x34df…b45c`** (`public/config.js` `VITE_XC_FEE_BPS` +
  `VITE_XC_FEE_RECIPIENT`, EVM address or NEAR account) → `xcAppFees` → `appFees` on the quote; empty ⇒ field omitted.
  **1Click KEEPS HALF** (ask 10 → echo lists 5 for us) and adds its own 20 bps regardless, so the user pays 10 and we
  earn **5 bps**. ⚠️ The fee does NOT arrive as an on-chain transfer to the wallet: it accrues as a NEAR Intents
  (intents.near) balance owned by that address, withdrawn by signing with its key — so the recipient must be an EOA
  (not the Safe), and "did it land" = that intents balance, not the wallet on Arbiscan/Basescan. `appFees` is NOT
  covered by the quote signature (tamper test) — checkQuote requires our entry, ≤ what we asked; the user's floor is
  the SIGNED minAmountOut. Fixture `oneclick-quote-fee.json`. Cap 100 bps. `nearIntents.test.mjs` pins the live
  config (a malformed recipient would silently send no fee). **Baseline live test (no fee, 2026-09-29):** 1.25 USDC
  Arbitrum → 1.247349 USDC Base (est. 1.247346), ~21 bps path cost, deposit `0xc40a0fbc…3faf063`, delivery
  `0xc43b443d…d21dfd08`. **✅ FEE VERIFIED LIVE (borst, 2026-09-29) — done, no more test transfers:** 2.52 USDC Base →
  2.511955 USDC Arbitrum, all-in **31.9 bps vs the 21 bps baseline = the 10 bps fee** (half, 5 bps, ours); quote guard
  held, delivered. Base deposit `0x42b9af30…6c968569`, Arb delivery `0xcf292eee…2a801d29`. The fee stands as configured.
  Claiming = borst connects borst.eth to the NEAR Intents app when volume makes it worth it (nothing to build).
- **Spot fee:** `SPOT_FEE_BPS = "10"` → `0x34dF…B45c` (borst.eth broker wallet), now via spanDEX (see below).
- **Partner key via the worker — BUILT, dark until secret `ONE_CLICK_JWT` is set on nexus-lab-api (2026-10-11).** Only
  the QUOTE goes through us: `POST /xc/quote` (`oneClickUpstream` in keyProxy.mjs = one fixed URL; origin gate + 60/min/IP;
  body ≤8 KB) adds `Authorization: Bearer <JWT>` and forwards verbatim; status + deposit-submit stay browser-direct.
  Client `fetchOneClickQuote` (nearIntents.mjs, tested) asks the worker first and falls back to 1Click direct on
  403/404/429/503/5xx/unreachable (= exactly today's behaviour, unauthenticated price); 1Click's own 4xx comes back
  through the worker un-retried. checkQuote still verifies 1Click's signature, so the hop adds no trust. To turn on:
  request the JWT (NEAR's form, linked in the one-click SDK README), then `npx wrangler secret put ONE_CLICK_JWT` from
  `workers/nexus-lab-api`. Our 10 bps `appFees` are unchanged by the key.
  **✅ LIVE 2026-10-11 (borst set `ONE_CLICK_JWT`).** Verified: `/xc/quote` returns a signed 1Click quote (201; was 503
  `xc_not_configured`), still 403 without our Origin, and 1Click ACCEPTS the key (a fake Bearer → 401 "Invalid token").
  ⚠️ **But the key changed no price.** $100 USDC Arb→Base dry quote, keyed vs keyless: identical amountOut (99.9784 bare;
  99.888409 with our 10 bps), and the `appFees` echo is still split 5 bps ours / 5 bps 1Click on both. So the "~20–25
  bps unauthenticated surcharge" above is NOT what we see: the keyless path costs ~2 bps at $100. The 21 bps baseline
  on 1.25 USDC was mostly the FIXED `withdrawFee` (0.0024 USDC ≈ 19 bps at that size). Keep the key (it identifies us as a
  partner); a better fee split or rate is NEAR's to grant on the account, not something the code can unlock.
- **Spot discovery pass (2026-10-12, borst's scope).** Rules in `app/lib/spotDiscovery.mjs` (tested): (1) **Recently
  viewed** = last 5 tokens opened in this browser, keyed chain + CA (perp-only majors by ticker), localStorage
  `nx_spot_viewed_v1`, no wallet needed; chips under the search bar reopen by ADDRESS. Separate from holdings.ts recents
  (bought tokens, which drive balance reads). (2) **Address search fix:** DexScreener `/tokens/<addr>` returns pairs where
  the address is base OR quote; `searchToken` now keeps the token's own pairs (`pairsForAddress`), so a pasted CA opens
  that token. (3) **"Not this one?"** under the search card = `didYouMean` (a different contract, real-market floors,
  ticker searches only). (4) **Majors row** (`SPOT_MAJORS`): Solana majors open by MINT (SOL/JUP/RAY/BONK/WIF), NEXUS by
  its Base CA, BTC/ETH/HYPE by ticker; above Movers with no wallet, below with one. (5) **Bridge prompt**: Solana buy
  ticket shows "Get USDC on Solana →" only when BOTH balances read and neither can pay (`needsSolanaFunds`); it opens the
  cross-chain card preset to USDC · Solana + the user's own address via router STATE (never the URL); `CrossChainCard`
  takes `initialTo` (non-origin assets only) / `initialRecipient` (still shape-checked + bound by checkQuote). (6) **Callers
  count**: `/theses/symbol` returns `callCount` (wallets on the coin via an open public call); the card shows "N public **Pool quality (same day):** `isRealMarket`
  moved into spotDiscovery.mjs (one rule for the ticker resolver + "Not this one?"): floors ($1k vol, $5k liq) AND not
  **padded** (liquidity ≥ 80% of market cap, the fake-LP shape) AND not **thin** (24h vol < 0.1% of liquidity). A ticker
  search skips such pools (perp-listed names fall through to the perp); a pasted address still opens the exact token,
  with one amber `poolCaution` line under the card. ⚠️ Not checked live on $NEXUS's own pool (sandbox can't reach
  GeckoTerminal). The token page's **Callers card no longer shows the merit-weighted "70% LONG" lean** (green/red):
  plain "N positioned", each row's side monochrome. The server still returns `lean`/`side`; nothing renders them here.
  calls open on X · see who", **no long/short split until the verified board has a net-positive caller** (borst).
- **One-system pass (2026-10-14, borst's scope).** Rules in `app/lib/spotDiscovery.mjs` (tested): **logos** only from
  DexScreener / GeckoTerminal / CoinGecko over https (`safeLogoUrl`; re-checked on every localStorage read), GeckoTerminal
  `tokenLogo` when DexScreener has none, else a first-letter monogram (`TokenLogo`); Recent chips carry the logo they were
  viewed with, and pinned majors reuse it by address (`majorLogo`). **Nexus Read brief** = `readBrief`: "Funding +X%/yr,
  longs pay · N public calls open · a mechanical rule, not graded." (count left out until the callers read lands, never
  shown as 0). **Callers card**: `callerRecordLine` = "N graded · W% · ±RR" or "ungraded" (win rate never alone); merit
  glyph monochrome; the hero count opens + scrolls to it. **"Nexus perp" badge** = a button → perp venue + ticket in view;
  the ticket header shows funding + the plain open-call count. **"Post a call on X →"** (badge row, empty callers card,
  perp-only card, takes empty state) = `callDraft`: Lab draft with the entry at the Orderly mark read at the tap (no side,
  no levels) → `/lab?tab=thesis`. **Recent-chip dot** (bone, not green) = `chipMarks`: an open public call on a LISTED coin
  (`/theses/status/:wallet`) or a buy of that exact token in this browser. **Empty states**: empty wallet → "Get USDC on
  Solana" (Solana-only wallet with nothing to pay) or "Run the agent on paper"; no callers / no takes → post a call.
  Copy fixed: positions aren't graded, calls are (perp ticket + perp-only card). **Header actions** on the call page and
  the trader profile share `TEXT_ACTION` / `TEXT_ACTION_BAR` (`app/components/ui/textAction.ts`): plain text, 44px tap.
- **Landing footer row (2026-09-30):** `Jupiter · spanDEX · Definitive Flash · WooFi · NEAR Protocol · XMTP · Quotient ·
  Arbitrum` ("NEAR Protocol" matches the announcement post; Fabric → spanDEX since Fabric shut down). The spot card names
  NEAR Intents for cross-chain. `llms.txt` is ONE file kept identical in `public/llms.txt` (app) and `nexus-landing/llms.txt`
  — edit both, or they drift (they had: the app said ~100 markets, the landing was missing 3 endpoints).

## 📱 Android app + phone alerts (2026-10-10; LIVE on Google Play 2026-10-20) — runbook `docs/android-app.md`
- **The app = the live site in a Trusted Web Activity** (Chrome full-screen, packaged by PWABuilder), Play Store
  under an **Organization** account (LLC; D-U-N-S needed; skips the 12-testers/14-days rule for new personal
  accounts). Package id `com.nexustradinglabs.nexus`. Android first; iOS after. Solana dApp Store = optional 2nd lane.
  Play's crypto policy (Oct 29 2025) licenses CUSTODIAL wallets + exchanges; non-custodial wallets are exempt. A perp
  front end is the grey zone: declare non-custodial; fallback = leave US/EU/UK out of the Play listing first.
- **Phone alerts = Web Push — LIVE (key set + test push landed on borst's Android phone, 2026-10-11).** On only when secret `VAPID_PRIVATE_JWK` (one P-256 JWK; public half
  derived, so they can't drift) is set on nexus-lab-api: `node ../../tools/push/vapid-keys.mjs | npx wrangler secret
  put VAPID_PRIVATE_JWK` from `workers/nexus-lab-api`. ⚠️ Make it ONCE: a new key breaks every subscribed device.
  `webpush.mjs` = RFC 8291 aes128gcm + RFC 8292 VAPID on Web Crypto (tests decrypt with an independent node:crypto
  implementation; also cross-checked with the `http_ece` lib). `push.mjs` = rules + KV (`push:sub:{id}`,
  `push:wallet:{addr}` ≤10 devices, `push:agentwatch`, `push:agentseen:{addr}`), endpoint ALLOWLIST (FCM, Mozilla,
  WNS, Apple — the client hands us a URL, so no allowlist = SSRF). `routes-push.mjs`: `GET /push/config`, `POST
  /push/subscribe|topics` (need `labAuth` — the device list is capped, so unsigned adds could evict your phone),
  `/push/unsubscribe` + `/push/test` (endpoint = proof; test ≤1/min).
  **"On" means the SERVER knows the device (fixed 2026-10-14).** The panel used to read "On for this device" whenever the
  phone held a subscription, so the Android app showed "On" while `/push/test` answered `not_subscribed` (the TWA shares
  Chrome's storage for the site, so it can find a subscription the server dropped after a `gone`). Now `POST /push/status
  {endpoint}` → `{subscribed}`; a device-only subscription is `stale` → re-registered quietly with the held Lab signature
  (`repairPush`, mode "cached", never prompts), else "Turn on" again. Every turn-on makes a FRESH subscription (old one
  unsubscribed on the server and the device first); a test answered 404/gone drops the local copy.
- **What pushes:** (1) graded calls — `appendNotification` (shared.mjs) now has a push leg (before the Telegram
  opt-out), so `notifyResolution` pushes; (2) agent opens/closes — **new `*/5` cron on lab-api that RETURNS before the
  hourly jobs** (several write the engine's history series; don't let them run every 5 min). `runAgentWatch` READS
  `agent:state` and writes only `push:agentseen:*` (engine freeze safe); first look = baseline (no replay); paper
  closes carry P&L + exit from the new `paper_trades` rows, live closes don't (P&L is in Supabase) and say so; the
  alert also lands in the bell as type `agent_trade` (url `/lab?tab=agent`), Telegram skipped (exec already sends
  its own). Topics: calls ON, agent ON, social OFF (comment/reaction/follow/copy/challenge).
- **Browser side:** `public/push-sw.js` (scope `/push/` = no pages, NO fetch handler, NO cache — the old caching SW
  crashed wallet webviews). `app/main.tsx` still unregisters every other SW on load but skips this scope. A tap
  posts `nexus-open` to an open window (`app/lib/pushTaps.ts listenForPushTaps`, history push + popstate) or opens
  one. UI = bell → PHONE ALERTS (`PushAlertsPanel.tsx`, `pushAlerts.ts`), hidden while `/push/config` says off.
  ⚠️ **The nav bell is `SignalsNavButton.tsx` (◆ SIGNALS, mounted in `app/utils/config.tsx`). `NotificationBell.tsx`
  is NOT mounted anywhere** — the panel first shipped there and never appeared (found live 2026-10-11, fixed: it now
  sits under the signals list, reads the wallet via `useAccount`, and says "Connect a wallet…" when none is connected).
  Before adding UI to a component, grep that it's mounted. The in-app notification list (`/notifications/:addr`) has
  no UI (NotificationBell + useNotifications deleted 2026-10-12); phone pushes don't depend on it.
- Manifest: `id:"/"`, colours `#0a0a0b` (was the off-brand `#0a0e0a`, also in index.html theme-color),
  `icon-maskable-512.png` (mark inside the 80% safe circle), `push-badge.png` (white-on-transparent status icon).
  ⚠️ **Edit `tools/manifest/manifest.mjs`, never `public/manifest.json`.** deploy.yml runs
  `scripts/generate-manifest.ts` before and after the build, so the JSON is rebuilt from that module on every deploy.
  Until 2026-10-11 the script held its own copy and production shipped no `id`, `#0a0e0a`, and the plain icon as
  maskable while the repo file looked right. `tools/manifest/manifest.test.mjs` fails a hand edit, a colour off the
  canvas, or an icon whose PNG isn't the size it claims.
- ✅ `public/.well-known/assetlinks.json` (2026-10-14): Play app-signing key `DD:F5:…:C7:62` + upload key `72:4C:…:02:4C`,
  package `com.nexustradinglabs.nexus`. **✅ LIVE on Google Play since 2026-10-20** (production v1.0.0, 100% rollout,
  listing public, org verified; nothing pending on the Play side). Regenerate only via
  `node tools/android/assetlinks.mjs <app-signing> <upload>`; `tools/android/assetlinks.test.mjs` checks the committed file.
  A wrong or missing entry doesn't break the app: it opens with Chrome's address bar instead of full-screen.
- ⏳ **Solana dApp Store (2026-10-23, borst: go).** Assets + copy in `marketing/solana-dapp-store/` (icon, 1200×600
  banner, 1200×1200 feature graphic from `graphic.html?w=&h=`, 4 screenshots, `listing.md`); runbook = docs/android-app.md
  step 6. The store takes an APK (not .aab), signed with a NEW key (never the Play key; every later dApp Store update uses
  it), published via NFTs from a Solana wallet (~0.2 SOL) at publish.solanamobile.com after KYC/KYB. Same package id.
  dApp Store key `26:8E:…:F8:45` added as the THIRD assetlinks fingerprint 2026-10-23 (both Play keys kept; the test pins all three).

## ✅ Portfolio replay — the backtest of what the AGENT does (2026-09-25)
- `backtestConfig` used to replay each market on its own; the agent holds ONE position across the watchlist, gets the
  brain's single best signal per tick (ties → first in `config.symbols`), and is gated by daily caps. Now
  `runPortfolioBacktest(markets, config)` walks all markets on one merged hourly timeline with the SHARED `entryAt`
  (extracted from runBacktest, which now calls it) + `stepExit` + the exec's own `dailyCapBlocked`/`shouldResetDaily`.
  Returns aggregate + perSymbol + `blocked {busy, otherMarket, dailyCap, cooldown}`. `backtestConfig` returns
  `portfolio`; Backtest card shows "AS THE AGENT TRADES IT" under the per-market tiles ("EACH MARKET ON ITS OWN").
  Tests (`backtest.portfolio.test.mjs`): one market + no caps == runBacktest trade-for-trade. `maxTradesPerDay` IS
  simulated in the portfolio replay. **Sweeps (`runSweep`/`runBasisSweep`) are RANKED by the portfolio net** (+ the
  user's daily caps via `agentCaps`; per-market sum kept as `indepNetUsd`/`indepTrades`, shown on hover) — ranking by
  the per-market sum rewarded overlap (long holds on several markets at once). **Walk-forward verdict stays PER-MARKET**
  (breadth × time — "does the edge exist on each market on its own" — unchanged + comparable with Sept-25 baselines) and
  now also returns `portfolio` {watchlist = the config's own symbols ∩ validate universe, netUsd, trades, folds,
  foldsPositive} via `portfolioFolds`.
  **📊 Portfolio baselines (Ember, Sept 25, 33d):** Basis × CVD 12h +$14.18 · 80% · 10T · PF 3.14 (old per-market
  +$22.62/14T: 9 signals while in a position, 1 lost to another market) · 24h +$14.36 · 77.8% · 9T · PF 3.39 (old
  +$31.35/13T). **12h vs 24h = a WASH in backtest** — the 24h "edge" was phantom overlap; the hold decision rests on the
  paper A/B + `oos` exit grades. /proof hero receipts updated to the portfolio numbers.
  **Portfolio-ranked basis sweep (Ember, Sept 25):** Basis × CVD = 5 of the top 8, green 2–3/3 mkts, across TP settings;
  top row Basis Extreme +$21.85 but 1/3 mkts (ignored); Smart best = 9th. ⚠️ All CVD rows share the SAME ~10 entries
  (only exits vary) → proves exit-robustness, NOT entry edge.
- **✅ RANDOM-ENTRY BASELINE (2026-09-25):** `randomEntryBaseline(markets, config, realTrades, {runs:300, seed:7})` in
  backtest.mjs — replays the real portfolio trades' markets + count + per-market long/short mix through the SAME exit
  path (`openPosition`/`stepExit`, vol-scaled levels honored, fees) at RANDOM entry bars (room left for the time exit;
  right-censored dropped), seeded mulberry32 → `{pctBeaten, realNetUsd, randomMedianUsd, randomP5Usd, randomP95Usd,
  verdict}`: BEATS_RANDOM ≥95 · LEANS_ABOVE ≥80 · BELOW_RANDOM ≤5 · NOT_DISTINGUISHABLE; <5 trades → TOO_FEW_TRADES. Attached as
  `portfolio.baseline` by `backtestConfig`; Backtest card prints "vs random entries: beat X% of 300 replays". Tests
  (`backtest.baseline.test.mjs`): foresight ≥95, worst timing ≤5, random entries mid-pack, reproducible, per-market.
  `tradesToSeparate(pct, n)` (≈ n·(z95/z)², Acklam `probit`) → `tradesNeeded`/`moreTradesNeeded` on every baseline
  (rough guide; null at/below random). **First readings (Sept 25, 3 mkts, 33d):** 12h control 86.7% (random median
  $0.33, ~22 trades needed) · 24h 79.3% (median $1.13, ~37) — neither decisive; longer hold = more drift in random.
- **✅ EVIDENCE ACROSS ALL RECORDED MARKETS (2026-09-25):** public **`GET /intel/evidence?axis=basis_x_cvd&hold=12|24`**
  (cached 1h `evidence:v1:{axis}:{hold}`) — `evidenceAcrossMarkets` replays the preset's EXACT config (built from
  `AXIS_EXITS`, which now also carries signalMode/basisConfirm/leverage/capitalPerTrade, all pinned to strategyPresets.ts
  by `axisExits.test.mjs`) on every one of the 12 scorecard coins with mature basis+CVD history, EACH ON ITS OWN (the
  entry question, not agent P&L), pools the trades, runs `randomEntryBaseline` on the pool. /proof basis_x_cvd row shows
  "ACROSS N RECORDED MARKETS …" (EvidenceLine). ⚠️ Markets move together → pooled ≠ independent (stated in UI + API).
  The Oct-15 routine reads it (step 2e) — no wallet signature needed. Candles come from recorded `candle:hist` (KV, ~95d) — a burst
  of 36 Orderly tv/history calls tripped a Cloudflare challenge (HTML → JSON parse fail); Orderly is only a per-market
  fallback, failures are excluded + named. **First reading (Sept 25, 9 mature mkts, 33d):** 12h +$8.13 · 30T · 53% ·
  PF 1.15 · vs random 75.7% (median −$13.37) · ~138 more trades · 24h +$52.27 · 29T · 62% · PF 1.80 · 6/7 green ·
  vs random **89.3% LEANS_ABOVE** (median +$0.46) · ~22 more trades. HYPE the consistent loser (8T, 25%) — don't curate.
  The hold ranking FLIPS vs the 3-market read → noise still dominates the hold question.
  **Per-market `diag` (2026-09-25, `marketDiag`, cache `evidence:v2`):** exits by reason, longs/shorts, avg hold,
  median hourly range, `stopInRanges` (SL % ÷ typical hourly range). **HYPE check result: the data is CLEAN** (no
  zeros/stale repeats, jumps like XRP) — HYPE loses on EXITS: 6/8 SL at 24h, its 2% stop sits only ~2.0 typical
  hourly ranges away (tightest in the set; LINK 2.07 also red) vs ETH 3.3× / BTC 4.4×. Exit sizing, not bad data →
  keep it in; `volScaledStops` is the existing lever (a Lab test, not a preset edit).
  **⚠️ BIGGER FINDING — BASIS_FADE IS LONG-ONLY IN PRACTICE.** Every trade in both holds (30/30) is LONG, and every
  recorded basis row checked (72h × BTC/ETH/SOL/XRP/HYPE) is NEGATIVE: the OKX USDT perp sits at a persistent
  ~−0.05% discount to spot. `basisExtremeSide` thresholds |basis| vs its own trailing p90 and takes the SIGN from
  zero — so an "extreme" is always the deepest discount → always LONG. The "premium → SHORT" half of the rule never
  fires. So the graded basis reads = "buy when the discount is widest" (timing among longs beats random longs
  89.3% — the baseline preserves the long mix, so that part stands), NOT a two-sided fade. Untested in a sustained
  downtrend. Candidate fix = measure the extreme vs the trailing MEAN (demeaned basis) so both sides can fire —
  a RULE change, so it must be graded as a NEW axis beside the current one (parity), never swapped in silently.
  **✅ BUILT (2026-09-25): two-sided basis, graded only.** `basisDeviationSide` in `app/lib/basisFade.mjs` (extreme =
  |basis − trailing MEAN| > trailing p90 of those deviations; wider-than-usual discount → LONG, narrower → SHORT; same
  168/48/p90, strictly-prior trail, `DEV_EPS` float floor — a flat series' mean is off by ~1e-17 and the test caught it
  "detecting" an extreme in rounding noise). Scoreboard axes **`basis_dev`** + **`basis_dev_x_cvd`** (axisbt
  `basisDevEvents`/`basisDevXcvdEvents`), cache `axisbt:v4`. NOT in `AXIS_PRESET`, no preset, the brain doesn't trade
  it — /proof shows it as a research read. Tests: `axisbt.basisdev.test.mjs` (old axis long-only vs new both sides on a
  persistent-discount tape, poisoned-future no-lookahead, registered) + basisFade.test.mjs. Promote only if it grades
  PREDICTIVE with BOTH sides represented — then it needs its own brain wiring + parity test like basis_x_cvd.
  **First read (Sept 25):** basis_dev_x_cvd PREDICTIVE (R +0.27 n32 stable; 4h PREDICTIVE; unlike basis_x_cvd its 12h
  is PROMISING, not NOISE) · basis_dev PROMISING (R +0.05 n288, not stable). Last-72h side check: two-sided 10L/11S vs
  old 20L/0S — shorts are real. Same 33d, in-sample-adjacent → Oct-15 decides.
  **+ Per-side splits + shadow exit (2026-09-25, cache `axisbt:v5`).** Every scoreboard axis now carries `sides`
  {LONG/SHORT: events + R}, every horizon a `bySide` {samples, hitRate, meanBps}, every exit grade a `bySide`
  (net bps) — so a one-sided read can't hide in a pooled number (/proof shows "longs N · +xR · shorts N"). **`SHADOW_EXITS`**
  (axisbt) grades `basis_dev_x_cvd` with the Basis × CVD Stack's exits (TP 2.5/SL 2, 12h + 24h, oos) for a like-for-like
  compare — flagged `presetExit:false` + `shadowOf`, /proof labels it "WITH THE BASIS × CVD STACK'S EXITS · no preset
  trades this". ⚠️ Deliberately NOT in `AXIS_EXITS`: `/intel/evidence` turns AXIS_EXITS into a LIVE replay config, and a
  shadow there would replay the OLD (zero-anchored) rule under the new axis's name. Tests in axisbt.basisdev.test.mjs +
  axisbt.exit.test.mjs.
  **First per-side read (Sept 25):** basis_dev_x_cvd longs R +0.50 n18 vs **shorts R −0.04 n14**; basis_dev longs +0.19
  n139 vs **shorts −0.07 n149**. The short side shows no edge on this window — the pooled PREDICTIVE is long-carried.
  **✅ DRIFT BASELINE (2026-09-25, cache `axisbt:v6`):** every horizon now carries `drift {baseBps, excessBps,
  excessHitRate, excessStable, bySide{LONG,SHORT:{baseBps,excessBps,samples}}}` — `coinDrift(pmap,h)` = the coin's average
  h-hour move over EVERY recorded hour; a long's baseline = +drift, a short's = −drift; excess = the read's move minus it.
  /proof shows "above drift 4h … 12h … 24h (L · S)". Informational — verdicts unchanged. ⚠️ Bug the test caught: pmap
  keys are ALREADY hour buckets and `hourBucket(hourBucket(t))` = 0, so passing keys back through `forwardReturn`
  silently emptied the baseline (and "excess ≈ 0" passed vacuously) — coinDrift reads the map directly; the test now
  asserts the baseline covers every graded event. bps horizons only (no R drift).
  **First drift read (Sept 25):** window drifted up (avg long +6/+14/+23bps at 4/12/24h). Above drift: basis_extreme
  24h **+67.0 stable** (n259) · basis_x_cvd 24h **+144.7 stable** (n25) but **12h −20.5** (the preset's hold) · basis_dev
  24h **+58.8 stable** (n230), its shorts +25.3 at 24h (flat raw only because the market rose) · basis_dev_x_cvd 4h
  +24.9 / 12h +17.8 stable (small n) · rsi_reset_held 24h −18.1 (was drift) · funding/liq/cvd negative (noise).
  **✅ RANDOM-ENTRY BASELINE per read + side (2026-09-25, cache `axisbt:v7`)** — the R-side complement to the bps
  drift above (built in parallel; BOTH ship). Every axis carries `random {metric:"R", runs:300, seed:7, window,
  pooled, bySide{LONG,SHORT}}`: each R-graded event re-entered at a random hour — same market, same side, same frozen
  R contract — 300 seeded replays → `pctBeaten` → **BEATS_RANDOM ≥95 / LEANS_ABOVE ≥80 / NOT_DISTINGUISHABLE /
  BELOW_RANDOM ≤5 / TOO_FEW (<5)**, plus `realMeanR`/`randomMedianR`/`excessR`/`moreTradesNeeded`. How it differs from `drift`, and why
  both exist: (1) it grades **R — the metric every verdict uses**, not bps; (2) it's **WINDOW-MATCHED** — random hours
  come only from [first, last] hour the read fired, whereas coinDrift averages the coin's WHOLE recorded history. A
  basis×CVD read can only fire while cvd:hist exists; a whole-history control compares it with a different regime
  (a mutation test proves it: remove window-matching and a rally-only read falsely BEATS_RANDOM); (3) it's a
  **significance test**, not a mean — it says whether the excess is distinguishable from luck at this n.
  Scorecard-level **`tide`** = what a random long / short earned in R over every recorded market-hour (population, no
  sampling) — /proof "THE TIDE" box. ⚠️ Named `tide`, NOT `drift`: `drift` already means the per-horizon bps measure;
  one word, one meaning. ⚠️ ONE verdict ladder: `baselineVerdict` + `mulberry32` + `tradesToSeparate` are EXPORTED
  from backtest.mjs and imported by axisbt — the Lab backtest and the scoreboard can't disagree on "BEATS_RANDOM".
  Cost: a random entry's R depends only on (market, side, hour), so `buildRandomPools` grades the universe ONCE per
  scorecard (~0.5s at 12 mkts × 2.2k h) and every replay is a lookup (+1–39ms/axis); R is now graded once per event
  (it was graded twice). The copilot's `get_signal_scoreboard` gets `vs_random` per side + `tide`, and its prompt no
  longer calls PREDICTIVE "a real, stable edge" — an edge = BEATS_RANDOM on its side. Informational: no verdict
  changes. Tests: `axisbt.random.test.mjs` (drift-alone → NOT_DISTINGUISHABLE, trough-timing → BEATS_RANDOM,
  peak-timing → BELOW_RANDOM, window-matched, side-preserved, seeded, measurement-only).
  **✅ BELOW_RANDOM rung (2026-09-25, cache `axisbt:v8` / `evidence:v3`)** — the ladder was one-sided: a result that
  lost to ≥95% of random replays read NOT_DISTINGUISHABLE, i.e. the opposite of what the data said (the live
  funding fade beat 0.3% of replays on BOTH sides and was labelled "not distinguishable"). `baselineVerdict` is now
  symmetric — **≤5% beaten ⇒ BELOW_RANDOM** (reliably WORSE than random entries on the same markets/sides/exits). ONE
  function, so it reaches the Lab backtest (AgentBacktestCard, red), the /proof evidence line and the scoreboard's
  per-side baseline (red) together. The Lab test "worst timing loses to nearly every random replay" used to ASSERT
  NOT_DISTINGUISHABLE — it pinned the mislabel against its own title; now asserts BELOW_RANDOM. Mutation-checked: drop
  the rung and 3 tests fail across both surfaces. ⚠️ **BELOW_RANDOM is NOT a licence to invert.** "Fading the fade" is
  a DIFFERENT rule and must be graded as its own read first (the copilot prompt forbids suggesting it; Regime-Gated
  Invert — the last invert idea — came back NOT ROBUST).
  **First BELOW_RANDOM read (Sept 25, 23:42 UTC, live `axisbt:v8`):** 10 side-rows flipped NOT_DISTINGUISHABLE →
  BELOW_RANDOM, each reliably worse than random entries in its own window: **funding_fade on BOTH sides** (L n693
  −0.02R vs random +0.08R, 1.3% · S n2385 −0.26R vs −0.18R, 0%) — the old flagship's timing is worse than random entry
  timing, not merely flat · **smart_fade** both sides (1.2% / 1%) · **smart_follow SHORT** (n916, −0.16R vs −0.09R,
  3.8%) — the ONE row hiding under a PROMISING board verdict (its long side is ~random, 66%) · the whole
  **rs_value_pullback** family on longs (proxy 4.8%; candle / candle_rsi / rotation 0%, −0.33 to −0.39R vs +0.08R).
  The other 9 rows were already NOISE on the board, so the rung sharpens "no edge" into "reliably worse than random";
  it overturns no verdict. Tide on the same read: random long +0.08R / short −0.10R (10 mkts, Jul 1 → Sep 26) — the
  window rose, which is why random shorts lose everywhere.
  **Same read, top end (the random baseline's first read — not recorded until now):** only **rsi_reset_deep**
  BEATS_RANDOM (L n143, +0.24R vs +0.05R, 97%). The basis family LEANS_ABOVE and none clears 95%: basis_extreme 92.3%
  (n328) · basis_dev 91.5% (n139) · basis_dev_x_cvd 90.5% (n18) · **basis_x_cvd 82.2% (n37, ~81 more events to
  separate)** — the live preset's read. **1 of 5 PREDICTIVE reads beats random** — PREDICTIVE ≠ an edge. One window,
  rising, in-sample; Oct-15 re-reads it. ⚠️ Not a licence to invert any BELOW row.
- **Search: no Soft 404s (2026-10-25, Search Console flagged 2 URLs on Oct 19).** Every SPA path served a 200 shell,
  so (1) a call permalink that doesn't exist now answers a real **404 + `X-Robots-Tag: noindex`** from the Pages Function
  `functions/feed/thesis/[wallet]/[id].js` (rules + tests `app/lib/seoGate.mjs`): it asks lab-api `HEAD /thesis/:w/:id`
  (same isPublicCall, no live grade) and FAILS OPEN on anything but a 404 (timeout 2.5s, 5xx, 405, network). Only that
  path runs a Function (generated `_routes.json` = `/feed/thesis/*`), and `public/_headers` doesn't apply to Function
  responses (it sets its own no-cache). ⚠️ `wrangler pages deploy` compiles `./functions` from the repo ROOT. (2) App
  routes carry `X-Robots-Tag: noindex` via `public/_headers` (perp, portfolio, markets, leaderboard, rewards, vaults,
  points, swap, messages, ops); content routes stay indexable (test pins both lists). Crawlable on purpose: no robots
  Disallow, or Google couldn't read the header. (3) The ErrorBoundary self-heal reload's `?_v=` URL gets a noindex meta +
  the param dropped (inline script in index.html). `public/robots.txt` exists now (was the SPA fallback). deploy.yml
  "Check live search signals" (after lab-api deploys) prints the live 404/200/noindex answers. (4) **Unknown paths
  404 too (2026-10-25):** the build writes `404.html` = a copy of index.html (`notFoundPage()` in vite.config.ts), which
  Pages serves WITH a 404 for anything unmatched — that also turns off Pages' SPA fallback, so every router path is
  200-rewritten in `public/_redirects` (+ a trailing-slash twin). ⚠️ The target must be `/`, never `/index.html`
  (Pages 308s that to `/`, sending every route home — caught in `wrangler pages dev`). A NEW ROUTE in app/main.tsx needs
  its two lines in `_redirects`; `app/lib/appRoutes.test.mjs` fails CI otherwise (a missed one still renders for people,
  404.html being the app, but answers 404). Missing files (`/x.js`) 404 now too. Verify locally:
  `npx wrangler@3 pages dev <dir>` (NODE_USE_ENV_PROXY=1) with index/404/_redirects/_headers + the functions dir.
  (5) **Each call page carries its own title/description/grade in the HTML (2026-10-26).** The Function asks lab-api
  `GET /thesis/:w/:id/meta` (`routes-callmeta.mjs`: public calls only, built from the STORED call, grade only from a
  current stamp, no candle reads) and writes `callPageMeta` (`app/lib/callPageMeta.mjs`, tested) into the head
  (title, description, canonical, og/twitter, article:published_time) + a `<noscript>` summary via `injectCallMeta`.
  Not-yet-graded calls say where they stand (awaiting fill / open / fill not checked / not graded + why), never a
  stale grade. A reply without `meta` or any failure serves the plain page. deploy.yml checks the live title.
- Page titles: `app/components/PageMeta.tsx` mounted per custom route in main.tsx (Lab/Analyze/Arena/Proof/Feed/
  Intel/Messages); catch-all `path:'*'` → `app/pages/notfound` (branded 404, noindex, inside the app shell).

## Wallet X-Ray — windows, copy gate, live positions (2026-09-25)
**2026-12-26, the count (borst's go, PR 1 of the "Is it luck?" plan).** The X-Ray counted every closing FILL as a trade, so the 20-trade
minimum measured order slicing, not a record. On 64 real wallets read that day: one showed 4,762 trades and had closed 7 positions; 28
cleared the copy lock's 30-day bar on fills, 14 do on closed positions. One of the 14 is new: its perps were up a little and its spot sales
had been dragging them down; spot fills aren't positions and no longer count. Hyperliquid's public list skips fills for some wallets
(1,343 breaks on one), so the page says when the count can be off. A maker rebate is still taken as a cost here, as before, while the
watched record (`hlRecord.mjs`) takes it as income: left alone, not part of this change. Everything below that says "trades" is older.
`/analyze` (`app/pages/analyze/index.tsx` + `XrayPanels.tsx`); ALL rules in **`app/lib/xrayGrade.mjs`** (tested).
- **Time windows 24H/7D/30D/ALL**, each graded by the SAME code on fills filtered by close time (AnalyticsView gets
  the windowed trades). **Minimums 5/10/20/20 closed trades** — below that the window reads **ACCRUING** (no PF/win%,
  no AnalyticsView). Default 30D; falls back to ALL only if 30D is accruing and ALL isn't. Truncated HL tapes flag
  every window the held slice doesn't reach back to. **Edge decay row** = PF ALL → 30D → 7D.
- **Orderly can't be windowed per trade** (indexer = per-market totals) → windows read off the WATCHED record:
  `/smart/xray/history` now also returns `series` (daily `{t,realized}`, additive); a window only reads if a snapshot
  exists at/before its start, else "watched Nd, not enough to cover".
- **Copy gate (`edgeGate`) — EVERY ⚡ COPY on the page goes through it** (hero CTA, positions panel, Orderly per-market
  rows; they were ungated before). Pass = graded 30D HL window net>0 AND PF>1, OR watched record ≥20 graded days net>0.
  Veto = ANY graded evidence negative. Locked state lists the reasons. ◆ draft-thesis stays open (planning, not copying).
  Gate reads 30D regardless of the tab shown. No 0–100 score — the grade is its parts.
- **Open positions:** HL `clearinghouseState` (leverage, entry, uPnL, venue-reported `liquidationPx`; mark =
  positionValue/|szi|). Orderly rows = indexer side/entry/uPnL + public futures mark; **leverage + liq = "—", never
  estimated** (not public). HL copy only if `hlCoinToOrderly(coin)` is a listed `PERP_*_USDC` (futures list = listed set).
- **⚠️ HL positions span EVERY perp dex (fixed 2026-09-25, Ember/Flood).** Equities (NVDA/AMD/MSFT/INTC…) live on
  builder-deployed HIP-3 dexes (`xyz:`, `flx:`…); `clearinghouseState` WITHOUT `dex` returns ONLY the main dex → the
  panel showed BTC and missed the stocks. `fetchHLPositions` lists `perpDexs` and reads each (`{dex}`), tags the row
  "Hyperliquid · xyz", shows ISO, and NAMES any dex it couldn't read ("list may be incomplete").
- **⚠️ HL serves only a wallet's 10,000 MOST RECENT fills — no public endpoint pages further back.** Full history
  = HL's S3 node-fills archive (all wallets, global crawl) — not per-wallet on-demand. `app/lib/hlTape.mjs`
  (`mergeFills`/`tapeStatus`, tested): every slice is MERGED + tid-deduped, never swapped (the old code threw away
  the 10k it paged for the newest ~2k whenever a busy wallet traded mid-read). Partial ⇔ we hold the 10k cap; labels
  say "N most recent fills (all Hyperliquid serves) · complete from <date>", and the analytics line flags partial
  ONLY on windows that reach past it (the old label printed CLOSED-TRADE count as "fills" → Ember's "~300 fills").
- **✅ FORWARD FILL COLLECTION (2026-09-25).** lab-api **`GET /xray/hltape?address=`** (`routes-hltape.mjs`, tested):
  first view SEEDS KV `xray:hltape:{addr}` (LAB_STORE) with everything HL serves; later views + the 12h cron
  (`sweepHlTapes`, ≤30 WATCHED wallets from `sm:wl:*`) sync forward from the newest stored fill (startTime inclusive)
  + `userFills`, merged via `syncTape` in `hlTape.mjs`. The tape GROWS PAST HL's 10k (cap `TAPE_STORE_CAP=50k`, compact
  rows). **Gap rule:** the forward page must return our newest stored fill; no overlap ⇒ >10k fills happened between
  syncs ⇒ `completeFrom` moves forward (disclosed, never papered over). A failed first page never writes/never claims a
  gap. Throttles: ≤1 HL sync/wallet/min (cached reads free), 20 syncs/min/IP (over → stored tape served `stale`, or 429).
  Page reads via `fetchHLTape` (falls back to direct HL if the worker is down); labels "N fills collected · complete
  from X · tape collected since Y". `completeFrom:null` = complete from the wallet's first fill.

- **✅ SHARE (2026-09-25).** `↗ SHARE` on the verdict card shares **`og.nexustradinglabs.com/share/xray/:address`**
  (NOT the SPA URL — its meta is JS-injected, crawlers never run it); mobile = `navigator.share`, else clipboard.
  Worker `routes-xrayshare.mjs`: `/share/xray/:a` = real OG/Twitter meta + forwards to `/analyze?address=`;
  `/og/xray/:a.png?v=` = 1200×630 card (resvg, same mono font). **ONE grade, every surface:** card content =
  `app/lib/xrayCard.mjs` (`xrayCard`) graded with `xrayGrade.mjs` on the STORED tape via `fillsToClosedTrades` —
  the SAME function the page now imports. Card rules: always **30D in parts** (net/trades/win%/PF) + lifetime
  context; **ACCRUING** below 20 trades (no PF/win%); Orderly-only → **watched record**; dated ("Sep 25 · 14:00
  UTC"); partial tape disclosed; NO copy/trade prompt. Image URL versioned by `cardVersion` (newest fill + counts)
  so a re-share after new fills gets a fresh image (X caches by URL); versioned PNGs edge-cached 24h. Unseeded
  wallet → seeds via `syncHlTape` under a 10/min/IP budget, else honest "no record" card.

- **✅ COPILOT = SAME GRADE (2026-09-25).** The AI copilot's `xray_wallet` tool no longer computes its own lifetime
  win rate from a raw HL read. It reads the STORED tape (`fetchHLTape`) and returns `xraySummary` (xrayGrade.mjs —
  the page's exact composition: per-window grades with ACCRUING, headline window, decay row, partial windows, copy
  gate) + `copy_gate {pass, evidence, locked_reasons}` + `share_link`. Its note tells the model: lead with the
  headline window, never quote win rate/PF on an ACCRUING window, never suggest copying when the gate is locked.

## Nexus PRO — subscriptions / revenue (freemium model)
The business-model layer. **PRO is a SOFTWARE subscription** (ordinary commerce, real USDC revenue) — NOT a
token-value scheme. $NEXUS only adds **consumptive use** (pay-in-$NEXUS discount) + **access** (hold-to-unlock).
⚠️ NO revenue-share / yield / dividends to holders — that's the security-maker line; do NOT add.
- **Built + LIVE (frontend):** `config/subscription.ts` (single source of truth — prices, benefits, `PAYMENTS_LIVE`
  flag, `PRO_AGENT_STRATEGIES`), `useSubscription` hook (resolves PRO via holder-unlock today OR paid record later;
  fail-soft → FREE), `NexusPro` card (active-state for PRO / upsell for free; shown in Lab under the market strip).
- **Tune (locked, all in subscription.ts):** `$20/mo` USDC · `25%` off paying in $NEXUS (→ `$15`) · hold **ARCHITECT (100M)**
  → PRO free (dollar cost of unlock rises with token price — cheap now to drive buying, real commitment later).
- **First gate LIVE + SERVER-ENFORCED:** advanced agent strategies (**MOMENTUM + MEAN_REVERSION**) are PRO; core
  modes (CONFLUENCE/FUNDING/OI + BASIS_FADE) stay free. UI gates it (`isProStrategy` + `useSubscription` in AgentView) AND lab-api
  now ENFORCES it server-side: every config-write site (`PUT /agent/:addr`, `PUT /agent/:addr/config`, `POST
  /agent/:addr/bankr/activate`) rejects a PRO `signalMode` from a non-PRO wallet with **402 `pro_strategy_locked`**.
  PRO resolved by `walletIsPro(address, env)`: paid `sub:{addr}` (future) OR holder-unlock = $NEXUS `balanceOf` ≥
  ARCHITECT (100M) on Base via `eth_call` (reuses the `/feed/holders` RPC pattern; fails CLOSED if RPC unreachable).
  Gate only fires for PRO strategies — free modes skip the RPC. So the paywall is real on web AND Bankr chat now.
- **✅ PAYMENT RAIL — LIVE (see "Revenue + AI + Treasury" at the top; the design notes below are kept as history):**
  - Insight: NO indexer/processor needed. A sub payment = an ERC-20 transfer to the treasury. Worker verifies via ONE
    `eth_getTransactionReceipt` (read the `Transfer` log). **Grant PRO to the tx's `from` address** → spoofing
    impossible, no signature dance.
  - Worker `POST /sub/verify {txHash,chain}`: verify success + correct token (USDC/$NEXUS) + `to`===treasury +
    amount≥price + **txHash not already redeemed** (replay guard) → write `sub:{from}`={expiresAt:now+30d, extend if
    active} + mark hash used. `GET /sub/:address`→{expiresAt,active} (already read by useSubscription; flip PAYMENTS_LIVE).
  - Phases: **3a** USDC/Arbitrum (core, ~80%) → **3c** server-side enforcement (brain checks sub before PRO strategy;
    makes gates real) → **3b** pay-in-$NEXUS/Base (live USD→$NEXUS quote w/ tolerance band; drives token demand).
  - Effort ~3–4 days, ~$0 infra (public RPC + existing KV). No recurring billing (crypto = manual 30-day renewal).
  - Legal: USDC-for-software = plain commerce (not Howey); pay-in-$NEXUS = consumptive use. Low-stakes vs the buyback;
    one-line mention to the lawyer during the treasury chat.
- **✅ The Safe is LIVE** (`0x4Fe2…C733`) — treasury banner (`NEXUS_TREASURY_ADDRESS`) + PRO revenue (`SUBSCRIPTION_RECEIVER`)
  are both wired. Buys follow `docs/treasury-buyback-policy.md` (discretionary, hold-not-burn).

## Q Signals — Quotient x402 v2 lens (LIVE + ON-CHAIN VERIFIED 2026-09-19) ⭐ the client-pays x402 pattern
Prediction-market **fair-value** intel in Lab → Market Intel (`app/pages/lab/QSignals.tsx`, a Collapsible lens).
Quotient prices a model fair value for liquid prediction markets (Polymarket/Kalshi/Limitless) + flags convergence vs
the live venue — a prompt to stake a GRADED thesis, never an oracle, never advice. **Verified live: real Base USDC
settlement tx `0xcbd2a8228985db73b26883207c520b23cb86ea28ae7c80879308ef2d97b34b36`.**
- **Two gates:** (1) ACCESS = Nexus **PRO** (`useSubscription` → hold ARCHITECT 100M $NEXUS or sub); non-PRO see a locked
  card (client-side gate only — the micro-payment is the real barrier). (2) DATA COST = **the USER'S wallet pays per pull
  via x402** (~$0.01 USDC on Base, real on-chain settlement). Nexus spends NO credits, no markup. ("They pay, not us.")
- **⚠️⚠️ THE MONEY PATH IS CLIENT-DIRECT — the worker CANNOT reach Quotient.** Quotient's gateway
  (`quotient-api-gateway.onrender.com`) **403s Cloudflare-Worker / datacenter IPs** (same block the codebase dodges for
  rss2json). So a server relay is impossible; the BROWSER (residential IP) calls Quotient directly. Do NOT rebuild a
  worker relay. (The old `GET /intel/quotient/challenge` + `POST /intel/quotient` worker routes + `QUOTIENT_API_KEY` are
  DEAD/vestigial — the worker 403s. `logic.mjs quotientSignals` stays only as the tested source of truth.)
- **⚠️ Quotient runs x402 VERSION 2, a NON-STANDARD flavor the npm `x402`/`x402-fetch` lib does NOT speak** (the lib
  sends `X-PAYMENT` + `network:"base"` and REJECTS CAIP — it will NOT work here). The real wire (hand-rolled in
  `app/pages/lab/qpay.ts`, `loadQuotientDirect`):
  1. GET (keyless) → **402**; the challenge is in the base64 **`payment-required` RESPONSE HEADER** (CORS-exposed), NOT
     the body. Decode → `{ x402Version:2, resource, accepts:[…], extensions }`.
  2. `accepts[0]` = `{scheme:"exact", network:"eip155:8453" (CAIP-2, NOT "base"), amount:"10000" (field is `amount`, not
     `maxAmountRequired`), asset:"0x8335…2913" (bare), payTo:"0xC3d0…97cB" (bare), maxTimeoutSeconds:300,
     extra:{name:"USD Coin",version:"2"}}`.
  3. Sign EIP-3009 `TransferWithAuthorization` via `eth_signTypedData_v4` (OFF-CHAIN, gasless, no tx, no chain switch).
     Domain HARDCODED: name "USD Coin" / version "2" / chainId 8453 / verifyingContract = BASE_USDC. message.to =
     QUOTIENT_PAYTO, value = amount.
  4. Retry with the payment in the **`PAYMENT-SIGNATURE` request header (NOT `X-PAYMENT` — X-PAYMENT is silently ignored
     → the facilitator re-issues "Payment required")**. Payload = base64 of the NESTED v2 shape:
     `{x402Version:2, resource:<echo>, accepted:<chosen accept VERBATIM — network stays eip155:8453>, payload:{signature,
     authorization:{from,to,value,validAfter,validBefore,nonce}}, extensions:<echo or {}>}`. **UTF-8-safe base64**
     (`resource.description` has em-dashes → plain `btoa` throws; use `TextEncoder`).
  5. 200 → `{signals:[…]}` → shape client-side. The paid 200 also carries a base64 **`payment-response` RESPONSE
     HEADER** = the facilitator's on-chain settlement proof `{success, transaction (Base tx hash), network, payer}`;
     `loadQuotientDirect` decodes it → `settlement:{tx,network}` and the lens shows a calm **"settled 0x…↗" Basescan
     link** next to the cards (null on an already-served 200 that never charged). Cached in `nx_qsignals_cache`.
- **Guards (risk posture, all pre-signature):** match network ∈ base/eip155:8453/8453, asset CONTAINS BASE_USDC, scheme
  "exact", payTo CONTAINS QUOTIENT_PAYTO; CAP amount ≤ `X402_MAX_UNITS=50000` ($0.05). Sign against canonical
  BASE_USDC/QUOTIENT_PAYTO/chainId-8453 (a hostile 402 can authorize at most a nickel to our pinned payTo).
- **Client shaper `app/pages/lab/qshape.ts`** = faithful port of the TESTED `workers/nexus-lab-api/logic.mjs`
  `quotientSignals` + `quotientPerpMap` (worker can't relay → shape in the browser; logic.mjs stays source of truth,
  246 tests). **NO auto-poll**: explicit "Load signals · $0.01" + 15-min localStorage cache (`nx_qsignals_cache`).
  Empty-after-paid shows a calm "none cleared the bar" (board-presence, not signals.length, decides "loaded").
  `min_conviction` valid range **1..3** (Quotient schema max = 3, NOT 5); client requests 1 (most signals).
- **"Perp signals from Q" (`quotientPerpMap`, tested):** the crypto price-target slice of Q's feed ("Will BTC reach
  $150k…") maps to a LONG/SHORT stance on `PERP_<coin>_USDC`; election/event markets stay read-only. Lens shows a perp
  badge + **⚡ Trade** (→ /perp/SYM) + **◆ Stake thesis** (prefills the Thesis Engine draft) + a PERPS/ALL filter. Also:
  copilot tool `q_signals` (reads the cached pull, no new charge) + a Feed discovery card (links to the lens).
- **Source of truth:** `qSignals` ∈ `PRO_FEATURES` (`app/config/subscription.ts`) → NexusPro card + landing `#pro`;
  Quotient in the landing partners row. **⚠️ The Quotient gateway is egress-blocked from cloud/worker/datacenter IPs →
  the pay flow can ONLY be exercised in a real browser (residential) wallet.** (`og.nexustradinglabs.com` IS reachable
  from cloud sessions since 2026-09-25.)
  Launch post: `marketing/q-signals-launch.md`.

## MiroShark sims — the SERVER-pays x402 path (LIVE; hardened 2026-09-27)
The mirror image of Q Signals: here OUR hot wallet pays. `POST /wargame {run:true, walletSig}` spends one user sim
credit and pays `x402.miroshark.xyz/run` $1 Base USDC from secret `MIROSHARK_PAYER_KEY` (live: `MIROSHARK_ENABLED`
+ key set). Users buy credits via `POST /sim/credits/verify` (same receiver + rail as PRO). Client = `Simulate.tsx`.
- **The key signs ONLY what `payGuards.mjs` allows:** Base USDC, "exact", to MiroShark's published receiver
  `0x6cab…b24f` (override `MIROSHARK_PAYTO`), for ≤ the credit price (`SIM_CREDIT_USD`; override `MIROSHARK_MAX_USD`).
  It used to sign whatever the 402 asked (a hostile challenge could take the whole wallet). If MiroShark raises the
  price or rotates the receiver, runs fail closed ("refused to pay MiroShark: …", the new value named) and the credit
  comes back. Check `x402.miroshark.xyz/.well-known/x402` before overriding. ⚠️ Don't delete the pin to "fix" a run.
- **One payment tx buys ONE product:** both redeem routes check `sub:redeemed:` AND `sim:redeemed:` (a $20 PRO tx
  used to also buy 20 sim credits), claim before granting, roll back if the grant fails.
- **Credit + daily cap are taken BEFORE paying, returned unless the run queues.** KV has no compare-and-set, so these
  read-modify-writes hold a lease in the **`NexusLock` Durable Object** (2026-10-23, `workers/nexus-lab-api/lock.mjs`,
  binding `NEXUS_LOCK`, SQLite-backed, migration `v1-nexus-lock`): one key per payment tx (`redeem:` — the whole
  check-claim-grant, so PRO and sim credits racing on one tx still grant once), per wallet's credits (`simcredits:` —
  take, refund AND the post-purchase grant), per day's cap (`simcap:`). Lease 30 s (expires on its own), wait ≤3 s, then
  busy (409 on redeem) / unreachable (503) — both stop before any money moves. No binding = the old unlocked path.
  Tests `lock.test.mjs` run each race unlocked (both win) and locked (one wins); checked once in `wrangler dev --local`.
  `MIROSHARK_DAILY_CAP` (20) stays as the backstop.
- A paid run survives the card (`app/lib/simRuns.mjs`: per wallet + scenario, 24h, resume on reopen).
- `x402.miroshark.xyz` is egress-blocked from cloud sessions; read its PUBLIC docs through our own
  `GET /wargame/status?url=` (GET, miroshark hosts only).
- **Orderly challenge pages (same day):** Orderly's edge answers Worker reads with HTML in bursts (~1 min; the
  Funding Edges board went empty twice on Sept 27). Backtest reads go through `orderlyJson` (backtest.mjs: retry,
  readable error, never skip a page); `/intel/mispriced` serves the freshest board it holds ≤2h old as `stale:true`
  (`staleBoardFallback`, logic.mjs) and the Lab prints "delayed, as of HH:MM UTC". The 2h copy has its OWN key
  `intel:mispriced:lastgood`, read only by that fallback. ⚠️ Don't extend `intel:mispriced:v1` (10 min) instead: it also
  feeds house calls (entry = the board's mark), per-coin cards and the positioning stat, none of which label staleness.
  Sept 27: ~30 min of refusals, so 10 min wasn't enough. Whether Orderly blocks Workers on `/v1/public/futures` is with
  Wuzhong (borst asking); the `orderly-proxy` worker failing too points to network-level blocking.

## ⚠️ Orderly serves NO 4H candles — build them from 1H (2026-10-01)
- `/tv/history` resolution 240 answers `{"s":"no_data"}` for every range (supported: 1, 5, 15, 30, 60, D). Anything
  that wants 4H fetches resolution 60 in 20-day pages and builds bars on the UTC 00/04/08/12/16/20 windows with
  **`app/lib/fourHourBars.mjs`** (`fetchFourHourBars`, injected `getJson`; a failed page fails the read, no holes).
  Users: lab-api `snapshotTrendRegimes` (4H EMA8/EMA21 → `regime:{coin}` → `/signals` `ema8_4h` → the MOMENTUM
  "4H EMA8" note; null forever until this fix) and the structure study's `tape.mjs` (imports it since 2026-10-01).
  Neither feeds the engine or the Oct-15 routine. Fake for tests: `app/lib/__fixtures__/fakeTvHistory.mjs` (240 →
  no_data, 60 → hourly). (The Lab macro-proxy chart that also used it was dead code: the Macro surface was removed
  Aug 23; deleted 2026-10-12.)

## ⚠️ Orderly public rate limit — 10 req/s PER IP (Orderly support, 2026-09-28)
- Public endpoints (`/v1/public/futures`, `/tv/history`, `/v1/public/funding_rate_history`, `/v1/public/info`…) allow
  10 req/s per IP. Workers leave from Cloudflare's SHARED egress IPs, so our bursts stack with other tenants'.
- **lab-api rule (`workers/nexus-lab-api/orderlyGet.mjs`, tested):** fan-outs use `mapLimit` (≤3 in flight, starts
  ≥250ms apart ⇒ ≤8 req/s at 2 reads/item), never a bare `Promise.all`; reads use `orderlyGet` (429 + HTML challenge
  retried with exponential backoff + jitter, Retry-After honoured ≤4s, logged `[orderly] RATE LIMITED` / `non-JSON`,
  final failure throws an `OrderlyError` with `kind`). Converted 2026-09-29: `/intel/mispriced` flagged fan-out (was
  2×flagged at once), `snapshotTrendRegimes` (was 14 at once, hourly), `computeSignalRows` fallback (7 at once, and it
  only runs when the proxy already failed), `fetchAllFutures`. `/intel/mispriced` now says WHY it is empty:
  `error: "futures unavailable (proxy: …; direct: rate_limited 429)"` — curl it before guessing.
- **Audit, engine side:** brain + exec `orderlyPublicGet` retry
  ONLY an HTML 403; a JSON 429 is returned as data → the caller throws a TypeError on `data.data.…` and the tick is
  lost, unlogged. **✅ Fix MERGED 2026-10-15 (#83, deployed green):** brain + exec `orderlyPublicGet` =
  lab-api's `orderlyGet(url, { httpErrors: "return" })` (one implementation; 429 + challenge retried with backoff,
  logged, then THROWN; other JSON error bodies still returned as data). It also closes an exec gap: a 429 on
  `/v1/public/info` in `enterPosition` fell back to the default step size and no min-notional; now the entry aborts. Rates: brain is sequential (fine); exec runs 10 users per `Promise.all` batch — mark price is
  deduped per symbol, but per-user `/v1/public/info` + `tv/history` (volTarget / volScaledStops) can reach ~10 at
  once as users grow; private calls are limited per account, not per IP. carry = 1 all-markets read / 5 min;
  lab-alerts = 1 / min — fine. `gradeCandles` + backtest `orderlyJson` are sequential (fine).

## Tokenomics direction — Bankr-informed pivot (2026-06-08) ⭐ CURRENT
The Safe is **LIVE** (`0x4Fe2…C733`, 1/1 Arbitrum+Base) and the PRO USDC payment rail is **wired**
(`/sub/verify` + `NexusPro` subscribe flow). After pitching $HYPE-style mechanics to the Bankr team, **Danny B
(Bankr) reshaped the token strategy — adopt this, it's both more holder-aligned AND legally cooler:**
- **❌ DROP automated buyback + burn.** Automated buybacks reward short-term traders, not holders; burning at this
  stage signals "we don't believe it goes higher." Also: an automated/marketed fee→buyback→burn machine is the
  CLOSEST thing to a Howey investment-contract — exactly the lawyer-gate we wanted to avoid.
- **✅ DISCRETIONARY "buy the lows" accumulation into the treasury.** The multisig opportunistically buys $NEXUS when
  cheap and **HOLDS** (conviction, war chest). Just a company accumulating an asset → far more defensible + what
  aligned holders actually want. Less to build too (no cron worker).
- **✅ Don't FULLY token-gate features** — keep a strong free tier so user-growth numbers stay real (needed for
  narrative/partnerships). PRO = additive premium (we only gate the 2 advanced agent strategies; core stays free).
- **✅ Points → Seasons** (Danny loved it; wants the structure — see `docs/nexus-seasons.md`). The treasury stack
  (from buying lows) FUNDS retroactive Season drops to top **verifiable** contributors. Quality-weighted via our
  trustless grading (reward being RIGHT, not loud) = built-in anti-wash-farming. Hold $NEXUS = points multiplier
  (aligned, not pay-to-win). Retroactive + merit-based + from a treasury = clean.
- **⚖️ SEC staff FAQ (Sept 25, 2026) — updates the legal half of the drop above.** CorpFin FAQ on crypto assets
  (builds on the March 2026 interpretation): a buyback of a NON-security token on an ALREADY-FUNCTIONAL network is not,
  by itself, a promise of managerial effort under Howey — UNLESS it's presented as yield/returns. Staff guidance only
  (not law, not Commission-approved, reversible). So "buyback = automatic Howey" is STALE — don't repeat it. What still
  holds: NO revenue share/yield/dividends (the carve-out), NO automated/marketed fee→buyback→burn (legal carve-out +
  Danny's market argument, which the FAQ doesn't touch). $NEXUS nuance: it's a meme token, not the network's token —
  its best argument is CONSUMPTIVE use (x402 payment unit, PRO discount, hold-to-unlock). **Draft policy for counsel:
  `docs/treasury-buyback-policy.md`** (discretionary, revenue-funded, hold-not-burn, disclosed onchain after the fact,
  say/never-say list). **Buys ARE already happening** (discretionary, since the June pivot; 10.93B $NEXUS ≈10.93% of supply held as of Sept 25) — the policy writes that practice down; counsel confirms via §7, and buys pause only if counsel says so. `marketing/lab-article.md`'s old
  "fees → treasury → buyback → burn" line was rewritten (Sept 25) to "the treasury holds what it earns".
- **Narrative pivot:** burn counter → **treasury-accumulation counter** ("treasury holds X $NEXUS" = conviction,
  not "X burned" = scarcity). Transparency pillar makes the stacking a feature.
- **Relationship:** Bankr connecting borst to their devs (facu & edit) + dev-console access → path to deeper
  integration + a Farcaster mini-app distribution play.

## Farcaster Mini App (distribution play — 2026-06-08) ⭐ CURRENT
The cold-start/distribution weapon: a slim Nexus surface native to Warpcast, where Bankr's users are.
- **LIVE:** `/mini` route (`app/pages/mini/index.tsx`) — STANDALONE, OUTSIDE `<App>`/OrderlyProvider (frames must
  stay light). Manifest at `public/.well-known/farcaster.json` is **SIGNED** (accountAssociation, FID 389456,
  domain trade.nexustradinglabs.com verified) → Warpcast recognizes it as an official Mini App. Uses
  `@farcaster/miniapp-sdk` v0.3: `isInMiniApp`, `context` (identity, free), `actions.ready`, `wallet.getEthereum
  Provider` (connect CONFIRMED working in Warpcast preview).
- **v1 (zero-auth, shipped):** identity + LIVE CALLS feed (read-only `/feed`) + Buy $NEXUS (`actions.swapToken`
  → `actions.viewToken` fallback, 100% native, no Uniswap redirect) + share-to-cast (`actions.composeCast` —
  the viral loop: each thesis embeds `/feed/thesis/:wallet/:id`).
- **⚠️ Native swap can't route $NEXUS (same v4-hook gap):** Warpcast's swap uses an aggregator; aggregators
  don't route the v4 NEXUS pool (see swap section). So the native sheet may show "no route" until liquidity
  deepens / aggregators index v4. UX is native now; actual fill depends on routing. Real fix = depth.
- **⚠️ Frame wallet is FRESH/separate** from the user's main wallet (no Orderly acct, no funds, no $NEXUS). Can
  read verified wallets from `context.user.verifications`. Shapes the build order (zero-auth first).
- **✅ TRADING PHASE — BUILT + LIVE-VERIFIED in-frame (2026-06-11; full real-money loop works).** Flow:
  connect → ENABLE (registers Orderly acct + order-key, no funds move) → DEPOSIT (real Arbitrum USDC txs) →
  TRADE (`POST /trade {symbol, side, notional, leverage, walletSig, walletAddress}`, auth =
  `sign_message('nexus-trading-key-v1')`, places MARKET via Orderly `/v1/order`). The frame wallet signs once;
  `ensureSig()` caches the sig per session so reads don't re-prompt. **Account read-back** (`POST /positions`
  → free_collateral + total_collateral_value + rows; `POST /balance` = `/v1/client/holding`) renders collateral
  + open positions with live uPnL + a real per-position **CLOSE** (`POST /close-position {symbol, walletSig,
  walletAddress}`). Verified live: $10 BTC short filled, position shown, closed; HYPE closed.
- **⚠️ /trade money-path gotchas (all bit us, all fixed — don't regress):** (1) **min_notional + base_tick
  live on `/v1/public/info/{symbol}`, NOT `/v1/public/futures/`** (futures returns null for both → silently
  defaulted minNotional to 1 → sub-min orders slipped through). (2) **/trade MUST check `orderResult.success`** —
  Orderly returns `{success:false, code, message}` on reject; the old code wrapped it as `ok:true` → trades
  "placed" with no position. (3) **Floor-snapping qty to base_tick can dip the VALUE under min_notional** (e.g.
  $10 HYPE → 0.17 → $9.95 → "order value should be ≥ 10"); ceil up one step to clear it. (4) **Orderly position
  rows have NO flat `unrealized_pnl` field** — compute uPnL = `(mark - entry) * signed_qty` (NaN-safe). HYPE/most
  perps min_notional = $10, so with a small balance use leverage so margin fits (e.g. $10 @ 2x = $5 margin).
- **⚠️ Frame wallet ≠ Bankr/main wallet:** the mini frame wallet is its OWN Orderly account, separate from the
  Bankr wallet used by the skill `/proxy/bankr-deposit`. Funds/positions deposited via one are invisible to the
  other — a common "where are my funds?" confusion. Each account is keyed by its own address.
- **⚠️ This repo is YARN 4** — use `yarn add`, NEVER `npm install` (npm writes a conflicting root
  `package-lock.json` + desyncs `yarn.lock` → CI `yarn install` fails → deploy skipped). Bit us once on the
  miniapp-sdk add.

### ✅ PUBLISHED + INSTALLABLE (2026-06-15) — full money loop + the manifest gotchas that blocked publishing
- **Money loop COMPLETE:** added **in-frame WITHDRAWAL** (deposit/trade/close already shipped). Frame EOA signs
  the Orderly `Withdraw` EIP-712 CLIENT-side (non-custodial); two lab-api routes: `POST /withdraw/prepare`
  (derives ed25519 from walletSig, gets withdraw_nonce, returns typedData; `settle:true` settles PnL first +
  recomputes safe amount from free_collateral) + `POST /withdraw/submit` (relays `{message,signature}` to
  `/v1/withdraw_request`; returns `needsSettle` on Orderly **code 78** → client re-signs with settle:true).
  Receiver is server-guarded to == caller's wallet. Ported from `/proxy/bankr-withdraw` (which signs server-side
  via Bankr). Withdraw `verifyingContract` = `0x6F7a338F2aA472838dEFD3283eB360d4Dff5D203` **passed in the POST body**.
- **⚠️ Orderly OFF-CHAIN EIP-712 verifyingContract = the all-C sentinel `0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC`**
  for **registration/AddOrderlyKey** (Orderly reconstructs the hash with THIS + ecrecovers). The miniapp had copied
  the wrong `0x6F7a338F…` from the Bankr path → **"address and signature do not match"** on every enable/trade.
  Fixed. (The Bankr/withdraw flows use `0x6F7a338F…` but ONLY because they pass `verifyingContract` in the body.)
  Match the web ENABLE flow / Orderly docs: registration→all-C; withdraw→0x6F7a338F-in-body.
- **Trading slickness pass:** live price + 24h change + **funding** header + **candlestick chart** (dependency-free
  SVG from public `GET /tv/history` OHLC) + 24h vol / OI / funding-countdown — all public client fetches, 25s poll,
  fail-soft. **ALL ~106 markets** via a search picker (full list from `/v1/public/info`; popular quick-chips +
  search) replacing the hardcoded 6. **Per-asset max leverage = 1/base_imr** (BTC 100x, small-caps 20x) drives
  slider max + dynamic preset chips + clamps on symbol switch. **Accuracy line:** position-size estimate + est.
  liquidation price (mark ± maint-margin). **Progressive disclosure** (Fund/Withdraw behind a ⚙ MANAGE FUNDS
  toggle). **Copy-trade loop:** ⚡ TRADE on a feed call prefills the panel (symbol+direction, highlights the side).
  **Share PnL to cast** (↗ on each open position → composeCast w/ entry→mark + uPnL, embeds /mini).
- **⚠️ PUBLISHING/MANIFEST — the gotchas that blocked "Add" (all fixed; see memory `farcaster-miniapp-publish-gotchas`):**
  (1) A Mini App is public the moment its **signed manifest** is valid — no app-store approval. (2) You CANNOT open
  it by visiting the URL in a browser — only in-frame (cast embed Launch button / dev tool / search). (3) Manifest
  `iconUrl` **must be 1024×1024 PNG, no alpha** — a `.webp` or 512px fails validation → can't add. (4) Top-level key
  must be **`miniapp`** (current spec); `frame` is legacy alias — include both. (5) **Field length limits are
  enforced and reject the WHOLE manifest** — `subtitle` ≤30 (a 34-char value gave `addMiniApp()` "Invalid domain
  manifest"), name ≤32, description ≤170. (6) For casts to render a **Launch button**, add `fc:miniapp` (+`fc:frame`
  alias) embed meta to `index.html` (crawler reads STATIC html, so per-route JS-injected tags don't count). (7)
  Diagnostic that cracked it: **surface the `addMiniApp()` error** instead of swallowing it. (8) `accountAssociation`
  verified: sig recovers to FID 389456's on-chain custody (IdRegistry `custodyOf` on Optimism). Manifest served as
  `application/json`, no BOM.
- **PnL share posters:** custom posters live in `public/pnl/poster_bg_{1..4}.png` (+ `.webp`), gated by
  `VITE_USE_CUSTOM_PNL_POSTERS=true` / `VITE_CUSTOM_PNL_POSTER_COUNT`. ⚠️ Orderly overlays its OWN text (title, %,
  stats, **QR bottom-left**) on the **LEFT** — so the poster bg must keep the **left dark/empty** and put branding
  on the RIGHT, else it doubles/garbles (bit us). Built one from the real brand banner (`nexustradinglabs.com/preview.png`).

### Trading page (perp) customization
- **Collapsible order book** (`app/pages/perp/Symbol.tsx`): desktop ⊟/⊞ toggle hides the order book via
  `<TradingPage disableFeatures={["orderBook"]}>` → chart reflows wider; persisted (`nexus_ob_collapsed`).
  ⚠️ `TradingFeatures` enum is NOT exported — pass the string literal, typed via the prop's own type; and **`key`
  the TradingPage** on the toggle so the SDK re-applies disableFeatures (it reads them at mount).
- **⚠️ `<MarketsHomePage>` / `<TradingPage>` are black-box SDK widgets** — only the props they expose are
  customizable (`disableFeatures`/`overrideFeatures` on TradingPage; `comparisonProps`/`onSymbolChange` on Markets).
  The markets overview "New listings/gainers/losers" cards render a FIXED preview (no scroll prop) — making them
  scrollable needs a rebuild from granular widgets (`NewListingListWidget`, `MarketsListWidget`, etc.), not a tweak.

## Testing (money-path + trust-path)
- **✅ CI ENFORCES TESTS (2026-09-25).** `yarn test` = `node tools/run-tests.mjs` runs EVERY `*.test.mjs` under
  app/ tools/ workers/ (47 files, 874 tests at add-time). Runs on every PR (`pr-checks.yml` job "Tests + typecheck",
  + `tsc --noEmit`) AND gates the prod deploy (`deploy.yml` "Test" step before Build — red test = nothing ships).
  Worker tests need their deps: `npm ci` in workers/nexus-lab-api, nexus-agent-exec, nexus-carry-engine. A new test
  file is picked up automatically. **Lint RATCHET (2026-09-25):** `node tools/check-lint.mjs` (`yarn lint:check`, runs in
  the PR "Tests + typecheck" job, never blocks deploy) — legacy style/a11y debt baselined PER RULE in
  `tools/lint-baseline.json` (323 at add-time: a11y click handlers, `any`, apostrophes, unused vars); a PR fails only
  if a rule's count GROWS. `no-undef` + `react-hooks/rules-of-hooks` are pinned at 0 (crash class). The 43 old
  hits were 39 lint-config false alarms (worker/Bankr-script globals, fixed in `.eslintrc.cjs`) + 3 REAL
  hooks-after-early-return crashes (NexusTreasury on RPC failure, LiveRead on coin change) — fixed. Fix old
  errors freely, then `node tools/check-lint.mjs --update` (only lowers). Use ’ not ' in JSX copy.
  **✅ Lint at 0 (2026-09-26, PRs #41–#43):** the baseline is `{}` — ANY new lint error fails the PR check. Clickable
  divs use `role` + `tabIndex` + `pressKey()` and modals use `useEscapeKey()` (`app/utils/a11y.ts`); caught errors →
  `errText(e)` (lab/helpers.ts). No `no-explicit-any` suppressions remain in app/ (the last six were typed
  2026-09-26): backtest/sweep/validate responses live in `app/pages/lab/backtestTypes.ts`, saved/community strategies
  in `agentTypes.ts` — rename a worker field and tsc now flags the card that reads it.
- Pure logic is extracted into `logic.mjs` next to each worker's `index.js` (which imports it, so
  tests cover the REAL deployed code, not a copy). Tests = zero-dep `node:test`. The per-file counts below are
  historical.
- **nexus-agent-exec/logic.mjs** (12 tests): `snapQty` (-1104 step-size float-artifact guard +
  base_min/min_notional), `shouldResetDaily`, `dailyCapBlocked` (never blocks a win), `computePnl`
  (long/short), `exitReason` (TP→SL→timeout priority).
- **nexus-lab-api/logic.mjs** (9 tests): `gradeCall` — trustless first-touch TP-vs-SL grading
  (same-candle=loss, short inversion, pre-call candles ignored). Ledger hashing left inline (anchored
  on-chain — don't risk it).
- **nexus-carry-engine** (42 tests) does NOT follow the one-`logic.mjs` convention — it is split by
  concern (`carryBasket` / `carryPaper` / `carryLive` / `carryExec` / `carryLiveExec` `.test.mjs`), so
  `node --test workers/nexus-carry-engine/logic.test.mjs` finds nothing. Glob the dir instead.
- **⚠️ Tests never touch the real network.** CI's runners CAN reach Orderly; cloud sessions can't. A test that asserts
  "Orderly is unreachable" passes here and fails on CI (bit us 2026-09-28). Inject `fetchJson` or fake `globalThis.fetch`.
- **Whole suite = `node tools/run-tests.mjs`** (what CI runs; skips node_modules by design). Don't hand-roll a
  `find … -name '*.test.mjs'`: without excluding node_modules it picks up third-party test files vendored in
  `workers/nexus-lab-api/node_modules` (@metamask/safe-event-emitter, thread-stream) that fail on a missing `tap`
  dep — 3 red results that are NOT our code. Bit us once.
- **Monitoring (DONE):** `nexus-ledger-anchor` runs an hourly `runMonitor` (after `runAnchor`) → Telegram
  ops alerts for ⛽ anchor-signer gas low (<0.0004 ETH), ⚓ ledger drifted from on-chain anchor >6h,
  🧠 brain down (via `ops:brain:heartbeat` KV the brain stamps every run; >15min = down). 3h per-issue
  debounce + daily ✅ heartbeat. Secrets: `TELEGRAM_TOKEN` (same bot as lab-alerts) + `OPS_TELEGRAM_CHAT_ID`
  var (6927717434). Test: `GET /monitor-now`. Verified live → `{"issues":[]}`.
- **Refactor (LAB DONE):** `app/pages/lab/index.tsx` split 3775 → **190-line orchestrator** + modules:
  `styles.ts`, `helpers.ts`, `types.ts` (+ all view/agent types + DEFAULT_CONFIG), `useIsMobile.ts`,
  `components.tsx` (EmptyState/PnlChart), `AnalyticsView.tsx`, `TradeLog.tsx` (Calendar+TradeLog),
  `ThesisView.tsx` (+ThesisAnalyticsView), `AgentView.tsx` (+AGENT_API/key readers), `CopiesView.tsx`,
  `MarketIntel.tsx` (+NewsTab), `Onboarding.tsx` (LabWelcome+OnboardingChecklist). tsc clean + `vite build`
  verified green. Pattern: extract → import → tsc → small commit.
- **Refactor (worker — OPTIONAL/deferred):** `nexus-lab-api` (3.2k) is still one big fetch handler, but its
  risky logic (gradeCall) is already extracted to logic.mjs + tested, and it's uniform route blocks (lower
  maintainability pain than the Lab was). Split routes/agent|theses|feed only if it starts hurting.

## ⚡ Mobile load — minified + vendor split + real long cache (2026-09-27)
- **Prod shipped UNMINIFIED until 2026-09-27** (`vite build --no-minify` in deploy.yml since May, an OOM stopgap that
  didn't matter: minified peaks at the same ~7.3 GB). Entry was 7.5 MB raw / 1.48 MB gz; minified = 3.6 MB / 1.04 MB.
  ⚠️ Local `yarn build` was ALWAYS minified, so any "measured locally" size before that date flattered prod.
- **`vendorChunk()` in vite.config.ts:** every node_modules module STATICALLY reachable from the entry → ONE `vendor`
  chunk (+ Rollup's `\0` helpers so vendor never imports app code). Lazy-only packages stay lazy — never a catch-all
  node_modules rule (it would drag WooFi/XMTP into first load). Verified: a one-string app change keeps the vendor
  filename; entry is ~70 KB. Lazy chunks that mix app + lib code still re-hash (e.g. WooFi's 9 MB widget) — only
  fetched when used.
- **public/_headers `/assets/*` needs `! Cache-Control`.** Cloudflare applies EVERY matching rule and JOINS a repeated
  header with commas (docs + `asset-server/handler.ts`): without the detach, assets shipped `no-cache, public,
  max-age=31536000, immutable` and browsers obeyed no-cache. deploy.yml's "Check live cache headers" step prints the
  live values after each deploy (cloud sessions can't reach the site; read the Action log).
- **Measured (Pixel 7 profile: 150 ms, 1.6 Mbps, 4× CPU, /lab, 2 runs):** first visit 11.1 s (old) → 9.9 s; return visit
  after a deploy 10.4 s / 1.9 MB (minified, unsplit) → **3.9 s / 374 KB**. The split costs ~1 s on a cold first visit
  vs minified-unsplit (8.9 s) — accepted: deploys land several times a day, so most return visits are post-deploy.
- Smoke: 10 routes render the same on the new build as the old (same text length per route); the only page error in
  both is the sandbox blocking Orderly's API. ⚠️ In cloud sessions don't `pkill` servers: it kills your own shell.
- **First-load trims (2026-10-11, `firstLoadTrims()` in vite.config.ts): vendor 3.63 → 3.00 MB raw, 1,071 → 881 KB gz
  (−18%).** Everything in the vendor chunk is reached through Orderly's SDK (hooks/ui/react-app pull the Solana adapter,
  amplitude, ethers…), so the only levers were two libraries it over-ships: (1) Node `crypto` — the three first-load
  importers (lz-solana-sdk-v2, spl-type-length-value, brorand) only use `createHash("sha256")` / `randomBytes`, yet the
  polyfill pulled all of crypto-browserify (elliptic, asn1, diffie-hellman, public-encrypt…). They now get
  `app/lib/nodeCryptoLite.mjs` (tested byte-for-byte vs node:crypto; anything but sha256 throws); every other importer
  (lazy wallet chunks) keeps the full polyfill. (2) lodash — Orderly hooks import only `debounce` (wallet-connector
  `merge`) from CJS lodash, which can't tree-shake; those two importers resolve to `lodash-es` (now a declared dep).
  Both are importer ALLOWLISTS; `tools/firstLoadTrims.test.mjs` fails CI if an SDK upgrade starts using more. Smoke:
  10 routes at 390px render identical text on old vs new build; the only page error in both is the sandbox's blocked
  Orderly fetch. Measure with a temporary `generateBundle` plugin (per-package `renderedLength` per chunk) — a build
  takes ~3 min and ~7 GB.
- **Amplitude click-capture stand-in (2026-10-23): vendor 2.97 MB → 2.96 MB raw, 881 → 868 KB gz.** Amplitude's
  browser client imports `@amplitude/plugin-autocapture-browser` up front but builds it only when `config.autocapture`
  asks for element interactions; Orderly never sets it, so it never ran. The TOP-LEVEL client's import resolves to
  `app/lib/amplitudeAutocaptureOff.mjs` (no-op). WooFi's lazy widget nests a newer Amplitude that imports MORE from that
  plugin: the matcher (`AUTOCAPTURE_IMPORTER`, tools/amplitudeOptOut.mjs) skips nested node_modules — the first try
  didn't and the build failed. Guards in `tools/firstLoadTrims.test.mjs`. What's left in vendor is Orderly's SDK tree
  (ethers 687 KB, hooks 575, LayerZero Solana SDK 516, ui 371, @solana/web3.js 328, rendered sizes); no more free trims.
- **Amplitude opt-out (2026-10-11; Orderly/Wuzhong hadn't answered since Oct 3).** Orderly's hooks start Amplitude with
  no `defaultTracking`, which in analytics-browser 2.x means page views, sessions, form interactions, file downloads and
  attribution for every visitor; the SDK exposes no switch. `amplitudeOptOut()` in vite.config.ts (build only) rewrites
  that one call via `tools/amplitudeOptOut.mjs` to `defaultTracking:false` + `trackingOptions.ipAddress:false`. Still sent:
  Orderly's named events and its identify (wallet address as user id), which feed Orderly's broker stats. If the SDK's
  init call changes, the build FAILS (and `tools/amplitudeOptOut.test.mjs` fails in CI) rather than shipping full
  tracking. Verified in a real build: the vendor chunk carries `defaultTracking:!1`. Dev server (prebundled deps) is unpatched.
- **Dead-code sweep (2026-10-12):** 16 files nothing imported were deleted (NexusMarket, NexusTreasury,
  NexusTreasuryStack, NexusBrokerStats, CommentsPanel, MiniPriceChart, NotificationBell, useNotifications,
  useIpRestriction — region blocking is the SDK's `restrictedInfo` —, useWatchlistSync, useMarketPulse, MacroView,
  MacroEvents, MacroCallers, macroProxy + test). Before building on a component, grep that something imports it.
- **Phone sweep (2026-10-04, 20 routes at 390px):** no page scrolls sideways, nothing spills. First load = ONE vendor
  chunk, 3.5 MB raw / 1.05 MB gz before the first screen (the open mobile item; defer wallet/SDK pieces = days of work).
  **Feed pages its calls (`FEED_PAGE` = 20 + "Show 20 more · N left")** — it rendered all 329 at once (97,000 px).
  **The ◆ orb steps aside on phones** while scrolling down (`app/hooks/useHideOnScrollDown.ts`, capture-phase so the
  Lab's inner `.oui-scaffold-root` scroller counts) and returns on scroll up / near the top.

## Conventions
- **⚠️ BROWSER-FIRST TRIAGE — rule out borst's browser BEFORE touching code (bit us TWICE; 2nd = 2026-09-25).**
  borst browses in **Brave**. Brave Shields (tracker/ad/fingerprint blocking) silently breaks third-party
  embeds, previews and fetches IN HIS BROWSER ONLY — e.g. the X composer's link preview showed "no card" while
  the server chain was fine (Cloudflare logs: Twitterbot fetched the share page AND the PNG, 17 events / 0
  errors, even on a never-shared wallet). A whole logging PR (#30) + a diagnosis round went into a non-bug.
  **Before any "X/embed/preview/widget/wallet-popup/fetch doesn't work" investigation:** (1) ask borst to retry
  with Shields DOWN for the site (lion icon → off) or in a clean Chrome/incognito window; (2) check the SERVER
  side from logs/curl (crawler hit? 200?) — if the server served it, it's the client. Only then open a PR.
- **⚠️ After creating new files, `git add` them + verify `git status` is clean BEFORE trusting a build.**
  A local `vite build`/`tsc` passes with untracked files (they exist in the working tree), but CI builds
  from a clean checkout and fails to resolve them (Build step → Pages deploy skipped). The CI result is the
  only one that counts. (Bit us once: `components.tsx` was created in the refactor but never committed →
  6 red deploys until `git add`ed.) To get CI step status without admin: `GET api.github.com/repos/<repo>/
  actions/runs` then `/jobs` (public, unauthenticated; logs need admin though).
- **Mobile/responsive:** the app uses inline styles, so CSS media queries can't override them. Pattern:
  stat-card grids use `repeat(auto-fit, minmax(NNpx,1fr))` (fluid, desktop unchanged since auto-fit never
  exceeds item count); dense row tables get `overflowX:auto` + `minWidth`; layout-level changes use the
  `useIsMobile()` hook (768px). Lab/Feed/Messages done; Intel partial; SDK pages are Orderly-managed.
- **⚠️ Restyling an Orderly SDK layout region (e.g. portfolio side-nav):** the scaffold widgets accept
  `classNames={{ leftSidebar | content | topNavbar | card: "your-class" }}` → that class lands on the region's
  wrapper div (`@orderly.network/ui-scaffold` does `className: cn(classNames?.leftSidebar)`). Pass a custom class
  there, then target it in `app/styles/index.css` with `!important` + a descendant `*` to beat the oui- utility
  classes. Did this for the portfolio side-nav (`.nexus-portfolio-side`) which was chopping labels mid-word
  ("Overvi/ew") — fix = `word-break:keep-all` + `overflow-wrap:normal` (break only at spaces) + desktop nowrap.
  ⚠️ /portfolio needs a CONNECTED WALLET to render the rail, so it can't be visually verified in preview unauthed.
- **⚠️ Mobile overflow playbook (Session 2026-06-02 sweep — the recurring bug class):** fixed-PIXEL
  `gridTemplateColumns` (e.g. `"180px 1fr repeat(4,90px) 28px"`, `"280px 1fr"`, `"1fr 54px 40px 54px"`)
  are THE recurring mobile-clip culprit — they overflow/clip off the right edge on phones. Fixes by case:
  (1) two-column "chart + panel" blocks (e.g. TRADING SCORE radar+composite) → `gridTemplateColumns: isMobile
  ? "1fr" : "<desktop>"` to STACK; (2) cards holding sub-tables (best/worst markets) → make the CARD grid
  single-col on mobile so the inner table gets full width; (3) genuinely dense rows that can't shrink (trade
  log day rows, agent history/leaderboard) → wrap in `overflowX:auto` + put `minWidth:<sumpx>` on the row so
  it SCROLLS instead of clipping; (4) flex rows with `flex:1`/`minWidth:0` children that collide → set
  `flexShrink:0` on every column + a fixed identity width (feed VERIFIED CALLERS rows); (5) badges/labels in a
  `nowrap`+`overflow:hidden` line get clipped → move them to their own wrap-capable line. Fractional (`1fr`/
  `0.6fr`) grids are SAFE (they shrink). ⚠️ **`useIsMobile()` is per-COMPONENT** — each refactored module
  (`ThesisView` vs `ThesisAnalyticsView`, `CalendarView` vs `TradeLogAllView`) needs its OWN
  `const isMobile = useIsMobile()` call; referencing `isMobile` without it = `ReferenceError` that white-screens
  the whole tab (bit us twice). Feed reuses the Lab hook: `import { useIsMobile } from "@/pages/lab/useIsMobile"`.
- **Calendar cells:** use a FIXED `height` (not `minHeight`) so data-days don't grow taller than empty days
  ("weekdays huge, weekends small"); 60px mobile / 80px desktop + condensed content + `overflow:hidden`.
- **Lab tab row desktop — no stray scrollbar (2026-10-12):** tabs used to hang 1px below the row (`marginBottom −1`) so
  the active underline sat on the header border; with `overflowX: auto` CSS also makes `overflowY` auto, and that 1px
  drew a vertical scroller at the row's right edge (measured: scrollHeight 41 in a 40px box). Now the ROW carries
  `marginBottom: −1` + `overflowY: hidden` + hidden bar; tabs have no negative margin. Same look, nothing to scroll.
- **Lab tab row mobile:** tabs are equal-width `flex:1` with `short` labels; Holders short = `ROOM` (was a
  cryptic `◆`); the sync/operational status dot is hidden on mobile to reclaim space. Feed nav mirrors this
  (equal `flex:1` tabs, glyphs+divider dropped, "N theses" count hidden on mobile — no awkward gap).
- Aesthetic: **see "## Brand & voice" below** — canonical system is `app/config/theme.ts`. Bone/white `#ededf0` is the ONE accent; green `#3ecf8e` is DEMOTED to profit-data only. **NOT neon `#00ff88`** (that was a wrong note that misled a build). Ownable brand — don't "SaaS-ify".
- Commit trailer: `Co-Authored-By: Claude <model> <noreply@anthropic.com>` + the `Claude-Session: <url>` line —
  name the model that ACTUALLY did the work, using the exact lines the harness's attribution reminder supplies
  (recent commits: Opus 5, Opus 5.5). ⚠️ Don't hard-code a model name here: this line said "Opus 4.8" long after
  sessions had moved on, and because a CLAUDE.md rule OUTRANKS the harness reminder, a stale name here makes every
  session misattribute its own commits. Commit/push when asked.
- **⭐ MERGE GREEN PRs YOURSELF (borst, 2026-10-13).** A session merges its OWN PR on `StephenBorst/nexus` once CI is
  green on the current head and it's mergeable — no waiting for borst's word. Still HOLD and tell borst when: CI is red
  or pending · a merge conflict · an unanswered review thread · a failing Claude Approvals check (where it runs) · the PR
  isn't yours or is on another repo (BankrBot/skills, nexus-landing) · it touches the engine during a freeze (see
  "⛔ ENGINE FREEZE") · it's a `Pipeline watch:` PR (always borst's) · it arms live money (`CARRY_LIVE`, carry/agent key secrets, any live-trading switch). After a
  merge, check the deploy run started on main (see "Manual redeploy").
- Env is **Windows PowerShell** — no `&&` chaining; use `;`. `gh` CLI is NOT installed.
- `tsc --noEmit` baseline is now **0 errors** (cleaned up 2026-08-24 — the old walletConnector
  `EvmInitialProps` mismatch fixed via a `walletConfig` appMetadata.name fallback; useNav
  `RouteOption` now imported from `@orderly.network/types`). Keep it at 0 — any error you see is
  yours to fix, not pre-existing noise.

## Brand & voice — design source of truth ⭐ (read BEFORE any brand-facing asset: landing, decks, videos, share cards, motion, marketing)
- **2026-11-23 (borst): thesis + Arena share cards restyled to the hero look.** Before: mono data cards (JetBrains Mono only, a
  panel frame on Arena, notes cut mid-word at 46/90 chars, every price `toFixed(2)` so a $0.02 coin printed entry = stop = TP).
  Font approach picked: bundle the app's Libre Baskerville into lab-api (no runtime fetch, can't drift from the site).
  Rules now in CLAUDE.md § Brand + voice.
Canonical system = **`app/config/theme.ts`** (`C` tokens), mirrored 1:1 by the landing (`nexus-landing/index.html` `:root`). Pull colors from these — never invent.
- **⭐ THE RULE (2026-09-28, borst via Ember) = `docs/brand.md` — read it first.** Black surfaces · bone type · **bone
  `#ededf0` (`C.brand`, landing `--brand`; same value as `C.accent`) is the ACCENT MARK** (every share card's 3px top
  rule, the active top-nav + Lab tab, the PnL poster hairline, the PREDICTIVE chip; never body text). **FINAL (borst,
  2026-09-29):** amber (the mark until PR #64; it reads as caution) and blue `#60a5fa` (PR #64, live for a
  day, then reverted; PR #65 "amber = danger only / one blue" CLOSED unmerged) were both dropped — the mark is white. Don't re-open the accent.
  Token names `C.brand` / `SIGNAL.watch` stayed (Lab header + scoreboard use them); `SIGNAL.watch` = soft amber
  `#e0a458` (caution / experimental / "watch this", was named `SIGNAL.caution`). Amber = caution only (`C.warn`
  `#fbbf24` warnings/danger). `#6cb6ff` = the teaching blue (Coachmark, Telegram), its own job, not the brand.
  `ogCards.test.mjs` checks each card's 3px top rule IS `BRAND.brand` (bone is also the type colour, so a
  "card contains bone" check would be vacuous) and that the mark is never C.warn · **green/red = money + price ONLY** (P&L,
  WIN/LOSS + its R, W/L tally, expectancy, price moves, Buy/Sell sides) — a LONG label, a TP/stop level, a count, a
  rate, a score, ACTIVE, a live dot are monochrome. Share cards read colours from `app/lib/brand.mjs` (pinned to
  theme.ts) and live in `workers/nexus-lab-api/ogCards.mjs`; `ogCards.test.mjs` renders every card and fails any
  off-brand colour, a missing bone top rule, or green/red on a card with no money. Link previews + the PnL poster are
  renders of `tools/brand/previews.html` — edit it, re-render, and bump the `?v=` on the og:image URL (X caches by URL).
  Warnings keep `C.warn`. This supersedes "bone is the ONE accent" below.
- **Palette (Linear-discipline monochrome):** canvas `#0a0a0b` · surface `#141416` · borders `#232327`/`#33333a` · text bone `#f4f4f5` / fog `#a1a1aa` / muted `#71717a` / faint `#52525b`. **THE accent = bone/white `#ededf0`** (CTAs, headlines, interaction). **Green `#3ecf8e` = DATA role — profit/up/live ONLY, never the brand color.** neg `#f7525f`, warn `#fbbf24`. Elevation = hairline border + surface tier, NOT heavy shadow; ONE rationed accent; 4px spacing scale.
  - ⚠️ **NOT neon green.** "near-black + acid-green pop" is the exact AI-cliché to AVOID. It's bone-on-near-black, green rationed to data.
  - **Signal colours (2026-09-25) — each means ONE thing, never decoration.** Beyond bone + data colours, a few
    colours earned a job and live NAMED in `theme.ts`: `SIGNAL.watch` soft amber `#e0a458` (caution/experimental/
    "watch this"; named `SIGNAL.caution` before 2026-09-29 — softer than `C.warn`, which stays for real danger) · `SIGNAL.follow` gold `#f5c451` (someone you follow)
    · `SIGNAL.heat` orange `#f7931a` (🔥 engagement, never price) · `SIGNAL.posSoft` (moderate conviction) ·
    `SIGNAL.posMuted`/`negMuted` (DEMOTED context P&L under a graded headline) · `SIGNAL.sim.*` purple family
    (SIMULATED, not real money — Sim Composer) · `LINE.pos/neg/warn` agree/oppose/caution hairlines ·
    `C.text.disabled`. **New colour = name its one job in theme.ts, or use an existing token.**
  - **Palette guard:** `node tools/check-palette.mjs` (allows everything in theme.ts; ratchet baseline
    `tools/palette-baseline.json` — shrink, never grow). Runs on every PR via `.github/workflows/pr-checks.yml`
    (never blocks the deploy). It drifted to ~25 strays Sept 19–24 because nothing ran it.
  - **Text-contrast guard (2026-10-16):** `node tools/check-ink.mjs` (PR job "Text contrast") fails any TEXT set to a
    border tone (`#33333a` / `#232327`, ~1.5:1 on the canvas). Ink ladder: bone → fog `#a1a1aa` → muted `#71717a`
    (hints, empty states, timestamps) → faint `#52525b` (decorative glyphs). The parked mini app is allowlisted.
- **⭐ WRITTEN VOICE = `marketing/VOICE.md`** (borst's brief, Sept 25 2026) — read it before writing ANY post, QT, article
  or launch copy as @nexustradinglab. A terminal that speaks: short end-stopped lines, fact → rule → action, numbers over
  adjectives, no hype words/emoji, no em-dash brochure clauses, default closer = nothing. Rewrites return 1 primary + 1
  tighter alt. @borstxbt (founder) is a separate, personal voice — the brand account never copies it.
  **Applied app-wide + landing (Sept 25 2026):** meta/SEO, PRO card + `PRO_FEATURES`, onboarding + connect modal, Lab
  hero ("Plan it. Run it. Prove it."), Proof, Feed, Agent, Thesis Engine, Intel, Arena, X-Ray, token/spot, mini app,
  share texts (X/Farcaster: fact → rule, no emoji). Brand labels carry NO pictographic emoji (glyphs ◆ ◇ ▪ ✓ ✕ ⛓ ⚡ →
  are fine); the top-nav bell is a line SVG matching the envelope. User SOCIAL REACTIONS (🔥💎📉 in SocialBar/
  CommentsPanel) are left as-is — they're stored data, not brand copy. "Welcome to The Lab" is retired (the brief bans
  "Welcome to"). LiveRead's "PROVEN-EDGE SETUP" is now "ALIGNED SETUP" — the scoreboard hasn't graded it PREDICTIVE;
  never label a read "proven" unless the scoreboard does.
- **Type:** IBM Plex Mono (labels/terminal) + Manrope (sans — headlines/CTAs) + Libre Baskerville (serif — editorial accent). Landing loads all three.
- **Atmosphere = SILK LIGHT (2026-09-27, from borst's banners — replaces any grid/checkered backdrop).** One diagonal
  ribbon of bone light on near-black: wide sheen + tapered core + short hairline edge (−16/−17°), a faint lower ribbon,
  two corner glows, fine grain (inline SVG feTurbulence). Lives in the app boot screen (`index.html` `.nx-atmos`) and
  the landing hero (`nexus-landing/index.html`, same layers + a `.nx-silk` wrapper). Rules: **gradients only, no
  `filter: blur`** (cheap on phones); **only transform/opacity animate** (compositor, keeps moving while JS parses),
  30–40s drift, `prefers-reduced-motion` = still; **text never sits on the crisp hairline** — on phones the landing
  lifts the ribbon into the headline zone and hides `.nx-edge`. Demo artwork uses the same layers (artifact
  `5LakNs1gp54Gnj2QNVY5Th`). Calm, never flashy: no neon, no fast motion.
- **Voice / cadence (match the landing):** calm, declarative, confident, short sentences. Identity lines — **"an onchain trading terminal" · "Plan it. Run it. Prove it." · "From idea to an onchain call."** Agent: "hand an agent your rules · paper first, live when you say so · order-only keys + kill switch · 24/7." Intel: "funding edge intelligence · where the smart money is actually positioned · the edge the desk trades on."
  - ⚠️ **Verifiability is stated CALMLY, once, as fact** ("graded from public price · the ledger's on Arbitrum · open the contract and look") — NEVER a "can't fake" war-cry. Blockchain-can't-fake is table stakes; the onchain terminal (The Lab) OWNS verifiability inherently, so don't lead with it or preach it. It's a quiet supporting fact, not the thesis.
  - ⚠️ No filler ("in plain English", "the leaderboard you can't fake"). Say the thing, in the landing's register.
- **"Video demos"** = self-playing / animated **design artifacts** (branded HTML you screen-record), the same medium as the Claude Design "video demo" projects — there is NO rendered-MP4 export from Claude. Build these on the palette + voice above. Current demo motion kit: artifact `KuNRnRrDJ3Q9GDLwBP3Eai` (V2, on-brand: bone/near-black, green whisper).

## // NEXUS AI — floating AI copilot (Session 2026-06-05, on main)
Terminal-wide floating ◆ assistant; flagship "make-you-a-better-trader" feature. **BYOK, client-side
only** (user's Anthropic/OpenAI key in localStorage; browser calls provider REST directly via `fetch`,
no SDK — key never hits a Nexus server). Files: `app/components/NexusAssistant.tsx` (mounted in
`App.tsx` inside `<OrderlyProvider>`), `app/config/assistant.ts` (`runChat`/`runChatStream`+`readSSE`,
`SYSTEM_PROMPT` w/ advice-line guardrail, `listModels`, per-provider `LS_MODEL(p)`/`LS_KEY(p)`),
`app/config/assistantTools.ts` (31 tools, `ToolCtx`). **Streaming** (SSE) keeps the full bounded
tool-loop (max 5) for both providers; non-streaming `runChat` is the fallback. **Models fetched live
from the key's `/v1/models`** (stale `*-latest` ids 404 — `loadModel()` migrates them + rejects
cross-provider ids; Anthropic browser calls need header `anthropic-dangerous-direct-browser-access`).
**31 tools** (SYSTEM_PROMPT steers when to use them): read (market/explain_move, regime, open
positions, my performance, edge/operator profile, call advice, agent status/directive, get_trader,
top agents, verified callers, smart money, mispriced board, forecasts, arena, contested/contrarians,
xray_wallet, DeFi/macro/indicators) + action/no-execution (open_symbol/trader/xray/leaderboard/
mispriced/autocopy, draft_thesis/directive → localStorage `nexus_thesis_draft` + `/lab?tab=thesis`;
Lab reads `?tab=`, ThesisView consumes draft).
Persists chat (`nexus_ai_chat`), markdown render (incl. tables), discovery nudge (`nexus_ai_seen`),
local personal-insight teaser. ⚠️ Thesis form symbol = BARE ticker ("BTC"), not PERP_. **Hosted
inference is LIVE** as a PRO benefit (`POST /ai/chat`, see "Revenue + AI + Treasury"); free users keep BYOK.

## Agent ops + feed liveness (Session 2026-06-05, on main)
- ⚠️ **"Agents down" is usually a false alarm.** Before declaring an exec outage, check Cloudflare dash →
  Workers → nexus-agent-exec → Triggers → **View events** (per-minute Success log). Agents sit idle BY
  DESIGN when the brain emits `direction:NONE` (no funding+OI confluence). **CF "CPU time" ≠ wall time**
  (awaiting I/O is free) so ~2ms ticks are normal early-returns, not crashes.
- exec now stamps `ops:exec:heartbeat` every tick + has `GET /health` ({ok,users,lastTickAgeSec}); the
  hourly `nexus-ledger-anchor` monitor alerts "⚙️ Exec down" if >10min stale. Fixed a daily-reset
  persistence bug (state only saved on a trade → stale trades_today). 2 agent wallets: `0x325da3…95de`,
  `0x9a3012…cb28` (AUTONOMOUS, BTC).
- **Feed cold-start liveness** (`app/pages/feed/index.tsx` + lab-api `/theses/leaderboard`): emerging
  callers tier (1-4 graded calls + `callsToQualify`), FeedPulse strip, AgentTrackRecord social-proof
  card, ContributePrompt (feed<12), and **outbound 𝕏/Farcaster share** on theses (Lab ThesisView +
  thesis detail page) → links unfurl via existing `/og/thesis/:wallet/:id(.png)` cards. The
  create→distribute→recruit loop = the real fix for thin supply (rest is go-to-market).

## ⚠️ Settled — do NOT re-raise as "next moves" (borst, 2026-09-24)
- **Farcaster mini app (`/mini`) is PARKED (borst, 2026-09-25).** Don't work on it, audit it or pitch it until borst
  says so. Last change: its one-tap PAPER deploy loads the Basis × CVD Stack (same as the /proof lead).
- **Cold-start / feed liveness** is behind us — don't pitch it as the #1 risk or a next move.
- **In-app EVM buy/sell is LIVE and tested** — on spanDEX since Fabric shut down (Sept 16); borst's $1 buy + sell
  (Sept 28) filled and the 10 bps fee landed both ways. Don't pitch "run a small live test" again.
- Current focus = **the engine and its signals** (basis stack, scoreboard → one-click strategies, mobile polish).
- **✅ ENGINE FREEZE LIFTED 2026-10-15** (page applied, see "OCT 15 RESULT"); first engine PR = #83 (brain/exec 429). History: **⛔ ENGINE FREEZE until the Oct 15 2026 re-validation (borst + Ember, 2026-09-28).** The worker/agent engine is
  hands-off until the Oct 15 re-validation — no changes there, that's a scheduled experiment in progress. Engine =
  `nexus-agent-brain`, `nexus-agent-exec`, `nexus-carry-engine`, the shared signal/exit rules in `app/lib/` (basisFade,
  basisStack, axisExits, paperStats, paperParity, strategyLabel), and lab-api's grading/replay code (`axisbt.mjs`,
  `backtest.mjs`, `strategies.mjs`, the agent routes + `/intel/axis-backtest` + `/intel/evidence`), plus the presets and
  paper-wallet configs. Changing any of it mid-window changes what the Oct-15 routine measures. NOT frozen: lab-api's
  non-engine routes (swap/Flash/NEAR proxies, fees, share cards), the frontend outside the agent/strategy surfaces,
  the landing. A real engine bug (e.g. a crash) = tell borst first, don't patch it on your own.
  **Scope = the signal/scoreboard engine** (the grading + replay code the Oct 15 routine measures). The **human caller
  leaderboard grading stays OPEN** — `gradeCall`/`computeCallerStats`, `/theses/leaderboard`, call grading windows, the
  wallet-switch double-count fix — another session is shipping those now. Pull main before touching them.

## Strategic framing (for partner/Orderly convos)
The DEX is a commodity (anyone can clone the Orderly template). The moat is the Lab + social graph:
plan→automate→grade retention loop, autonomous agent driving net-new volume into Orderly's book, and
network effects from the social layer. Positioning: "The trading terminal that makes you a better trader."
- **Biggest risk = the engine has no proven edge yet** — the file's own "#1 real constraint" (Strategy
  workbench). Every grade says so: the scoreboard graded the old flagship (funding fade) NOISE; the first 60d
  sweep was net-negative across the board; Regime-Gated Invert's walk-forward VALIDATE came back NOT ROBUST
  (4 markets, Sept 2026); `basis_extreme` is the first PREDICTIVE read but thin, and PREDICTIVE grades a READ,
  not a strategy. The carry sleeve is the one +EV structure — paper-only, maker-dependent, fill quality
  unproven. Honest grading is the moat, so this is survivable; the failure mode is copy shipping ahead of the
  grade ("proven", "validated lead" — both already walked back once). Next gate: the Oct 15 2026 basis-stack
  re-validation Routine. Cold-start is SETTLED (see "⚠️ Settled" above) — don't re-raise it.
- **CEO pass (2026-09-25, borst + Ember agreed):** (1) hardening first — tests gate CI + prod deploy (done);
  (2) the paid x402 `nexus-signals` feed sells the funding+OI read the scoreboard grades NOISE → label it honestly
  NOW, swap to graded basis reads AFTER Oct-15 (a 30-trade grade is too thin to sell); (3) new agents default to the
  Basis × CVD Stack in PAPER (presets + the 12h/24h A/B untouched) — DONE, x402 label DONE + live (Bankr v5 redeployed,
  verified by borst 2026-09-25). All three CEO-pass items closed. Vision: the only trading terminal that grades
  itself in public — every read, agent and caller carries a verdict you can check.

---

## 2026-10-26 · Trading signature exposed in the Trade Tracker's app storage

- Bankr's runtime review of BankrBot/skills#794 found a legacy `/apps/nexus-trade-tracker/data/nexusauthsig.json`
  holding `0xd9f7…b449`'s `nexus-trading-key-v1` signature (borst's Bankr wallet, the tracker instance owner). Owner-mode
  record storage in Bankr apps is write-isolated, not read-isolated, so any signed-in tracker viewer could have read it.
- borst deleted the file the same day. Deleting doesn't revoke it: the message is fixed, so the signature is the same on
  every signing and never expires. Anyone holding a copy can derive the order-only Orderly key, which can trade the
  account and control its agent, but can't withdraw (withdrawals pay only the wallet and need its own fresh EIP-712
  signature).
- Response: the wallet goes on `REVOKED_TRADING_WALLETS` and `revokedTrading.mjs` refuses its trading signature in front
  of every lab-api route; withdrawals and balance reads stay open. The key still works directly against Orderly, so
  borst withdraws the account's collateral to the wallet. Engine A publishing is unaffected (it uses the Lab signature).
- Lifting the wallet waits for a new signing message. The flag-gated `AUTH_V2` challenge (logic.mjs) adds a per-request
  signature on top of the static one but still derives the Orderly key from the static message, so it doesn't replace it.
- BankrBot/skills#794 stays in draft until Bankr confirms a design that keeps private data out of shared app storage.
- Orderly key removal verified 2026-10-26 from Orderly's own Python connector (`orderly-evm-connector` 0.2.9,
  `rest/_account.py`): `POST /v1/client/remove_orderly_key {orderly_key}`, signed with the normal Orderly key headers (any
  active key on the account); public `GET /v1/get_orderly_key?account_id=&orderly_key=`. The docs site is blocked from
  cloud sessions. Not confirmed: whether a key may remove itself (the route passes Orderly's refusal through if not).
  Built as `POST /proxy/bankr-remove-key`; run once after the withdrawal.


## 2026-11-03 · Auth v2 step 3c: withdrawals on the stored key, and the v1-registration switch

- Asked first: can a `read,trading` key withdraw? Orderly's docs site is blocked from cloud sessions. Its own SDK answers
  it: `@orderly.network/core` 3.4.0 sets `DEFAUL_ORDERLY_KEY_SCOPE = "read,trading"`, and the web withdraw every Orderly
  DEX runs signs `/v1/withdraw_request` with that key plus the wallet's EIP-712 `Withdraw`. So "can't withdraw" means
  "can't withdraw ALONE": the wallet's own signature is the gate, and the receiver is the wallet.
- `/proxy/bankr-withdraw` picks v2 by the RECORD (a Bankr call carries no session): a wallet with `v2key:{addr}` uses it,
  any other wallet keeps v1. This is 0xd9f7…b449's way out: `AUTH_V2_KEYS="true"` → `/v2/key/bankr-register` →
  `/proxy/bankr-withdraw`, all open to a revoked wallet (the v1 `/proxy/bankr-register` stays shut to it).
- `/proxy/bankr-register` was NOT pointed at v2 under `AUTH_V2_KEYS`: the Bankr skill still trades with `walletSig`, which
  needs the v1 key. It moves under its own switch, `AUTH_V1_REGISTER_OFF`, flipped when the skill PR (step 4) merges.

## 2026-11-06 · The kill switch didn't close live positions

Found while reading the agent for auth v2 step 3b. Three faults, any one enough:
- `POST /agent/:a/kill` deleted `agent:key:{addr}` and dropped the wallet from `agent:users`. Exec only reads wallets on
  that list, so it never saw the kill flag.
- Even if it had, the key that places the reduce-only close was already gone (`closePosition`'s "no key" branch clears
  the record without closing).
- Exec's kill branch called `closePosition(..., config, ...)` above `const config`: a ReferenceError on every tick with
  an open position.

Result: KILL on a live position left it open on Orderly with nothing managing it (no exchange-side stop exists; exec
manages TP/SL), while the Lab said "Position closed." Fixed by `killSwitch.mjs` (close first, then stop + delete the
key; retry an unconfirmed close for 10 ticks, then stop and alert) and `routes-kill.mjs` (flag only, key and list kept,
wallet re-added). Wallets killed before the fix keep the stale flag; pressing KILL again now reaches exec.

## 2026-11-06 · Daily caps froze the day's last trade

`processUser` ran `dailyCapBlocked` before the position monitor. `trades_today` is bumped at entry, so the trade that
reached `maxTradesPerDay` (default 4) made every later tick return before `monitorPosition`: no SL, TP, trail or
timeout until the 24h reset (`shouldResetDaily`), on live and paper agents alike. A webhook CLOSE was also ignored once
capped. The cap now sits after the monitor and ghost adoption, so it gates new entries only (its own docstring always
said "block opening a new trade"). Paper rows closed before this fix may include a capped day's last trade held past its
stop or timeout and closed late; nothing re-writes them.

Found with a new guard (`tools/useBeforeDefine.test.mjs`): every shipped .js/.mjs is scanned for a const/let read before
its declaration runs, the class of bug that broke the kill switch. tsc already refuses it in .ts/.tsx.

## 2026-11-06 · An Orderly error read as "flat"

exec's monitor read `posRes?.data?.position_qty ?? 0`. `orderlyRequest` returns Orderly's JSON for errors too
(`{success:false, code, message}`), so a rate limit, an expired v2 key or a removed key read as qty 0: after the 2-minute
grace the monitor cleared the LIVE position's record ("manual close?"), leaving it open with no stop. Ghost adoption read
the same way and found nothing. The delta cap's `/v1/positions` read turned an error into an empty book (an entry passed
the cap). Now only `success:true` counts (`exchangePositionQty` / `exchangePositionRows`); an error is unreadable, so the
monitor manages on cached data and the cap fails open only on a real null, as documented.

## 2026-11-06 · Live agent trades were booked at the mark, not the fill

exec booked a live entry at the mark it read before sending the market order, and a live exit at a mark re-read after the
close (partial TPs and DCA adds the same way). The public live record (Supabase `agent_trades` → `/agents/leaderboard`,
anchored ledger) therefore never showed slippage. Now each live market order's `average_executed_price` (GET
`/v1/order/{id}`, FILLED or PARTIAL_FILLED) is what's booked, with the mark only as a tagged fallback (`entry_fill`).
Rows written before this are mark-priced; nothing rewrites them. Fees are still not in the row's P&L (Supabase columns
are fixed: an unknown column makes the auditable insert fall back to the core row without order ids).

## 2026-11-08 · Backstop audit: a lost stop id, and KILL deleting the key first

Orderly keeps one untriggered `POSITIONAL_TP_SL` per user per market per side (algo-order samples). Two holes in the
#268 backstop followed from that:
- A place that errored after Orderly took it (a timeout) left a stop resting with no id in state. Every retry was then
  refused, the owner was told "no exchange backstop" after 5 tries, and that stop was never cancelled at close (a stale
  position stop closes the owner's next position on that market). Same for a position TP/SL the owner set themselves.
  Now a refused place lists the market's working position TP/SL (`restingBackstop`, matched as the SDK's
  `findPositionTPSLFromOrders` does) and adopts it when its stop trigger is exactly ours; any other one is recorded
  `foreign`: no second order, never cancelled by exec, and the owner is told it's their stop that's resting.
- KILL deleted the key right after the close, so a backstop whose cancel had failed (queued in
  `state.backstop_cleanup`, normally swept before the next entry) could never be cancelled. runKill now retries the
  queue with the key first (`io.sweep`, two passes) and Telegrams the markets still carrying one.
- The DEACTIVATE copy said "NO stop" while a backstop rests; the Lab prompt and lab-api's reply now share
  `agentControls.mjs` and name the stop that stays (or NO stop when none is known), plus any stale one.

Not verifiable from here: whether Orderly cancels a position TP/SL on its own once the position is flat. The code
assumes it doesn't (the safe side). The $10 mechanics test can answer it: close by hand, then list algo orders.

## 2026-11-08 · The live lift checked the config, not the trade

`liveLifted` holds the CONFIG to the live plan, but exec opens four kinds of entry: the brain's read, a webhook intent,
an owner directive and an autocopy pick. On a lifted wallet the last three would have gone through: a directive brings
its own leverage and capital and skips fixed-risk sizing (a $5,000, 20× trade on the $10-risk plan wallet), and
webhook / copy signals name any market. Disarmed, so nothing happened. Now `liftedSignalRefusal` (liveLift.mjs) lets a
lifted entry through only as the brain's own signal (no `source`, no `directive`) on one of the config's plan coins,
checked in exec right after the lift is decided; `livePlanRefusal` also refuses `autocopy.enabled`.

Not built, on purpose (house rules: a breaker is a read, graded first; and borst runs the stop rules): the −5R/7d brake
and the −10R / equity < 90% kill are manual today. Someone has to watch for them on the first tranche.

## 2026-11-09 · Solana swap: instructions that grant control without moving a balance

The Solana signer's simulate guard compares balances (SOL drop, input spent, output received). An instruction that
moves nothing but hands over control passed it: an SPL `Approve` of the wallet's USDC account to a delegate,
`SetAuthority` on a token account, a System `Assign` of the wallet. The program allowlist let Token / Token-2022 /
System / ATA through at the top level, so a compromised Jupiter reply (or proxy) could have attached one to a normal
swap and taken the whole balance later; the EVM side is capped at the trade amount by its exact approve, Solana had no
cap. Now `instructionShapeRefusal` (jupBuild.mjs) allows only the shapes real /build replies use (ATA create paid by
and owned by the wallet; System Transfer wallet → its own wSOL account; SyncNative on it; CloseAccount of it back to
the wallet; Memo) and refuses the rest. A second gap found while fixing it: the transaction was compiled with the
lookup-table contents the reply CLAIMED while the chain resolves the real ones, so a non-signer account (a close
destination) could resolve elsewhere on-chain. `altClaimRefusal` now checks each claimed table against the chain
(index for index, a prefix since tables only grow; unreadable = not signing). Live dry run of the bundled signer
(USDC → JUP with our fee, SOL → JUP with wrap/unwrap) reached the wallet's sign step on both; nothing signed.

## 2026-11-09 · Brain: a days-old price delta, a candle gate that never skipped, a heartbeat that lied

- `market:prev:{symbol}` (the snapshot MOMENTUM / MEAN_REVERSION / OI_ONLY / CONFLUENCE measure their move from) had no
  age limit; its timestamp was stored and never read. A market is only evaluated while a flat active agent watches it,
  so the first tick after a quiet stretch read a multi-day move as one 5-minute cycle. After a close the 15-min
  cooldown absorbed it; a freshly activated agent has no cooldown, so it could enter (live, on AUTONOMOUS) on it. Now a
  snapshot older than 12 min (`prevSnapshotUsable`, brain logic.mjs) gives no delta that tick. lab-api's /signals and
  agents routes read the same key for display and still see the old age (not changed here).
- The candle recorder's hourly gate compared `now - last.t` with 55 min, but `last.t` is the START of the last closed
  bar, always ≥ 60 min old: every 5-min tick re-fetched tv/history for ~19 markets and dropped the duplicate (~230
  wasted Orderly calls an hour on the shared 10 req/s budget). `candleFetchDue` fetches only when the last closed bar
  isn't stored.
- The brain stamped `ops:brain:heartbeat` in `finally`, so a run that died on a fatal error still read as alive to the
  monitor. It now stamps only a completed run (the no-active-users exits included).

## 2026-11-09 · Carry engine ops routes failed open

`authed()` was `!need || header === need`: with the secret `CARRY_ADMIN_TOKEN` unset, every POST ops route was open to
anyone: `/carry/reset` (wipes the public paper record /proof shows), `/carry/tick` (forces rebalances at any time),
`/carry/unkill`. The live path itself stayed safe (`runLive` checks `CARRY_LIVE`, the kill flag and the key on its own).
Now `carryAdminOk` (carryAuth.mjs) needs a configured token of ≥ 16 chars and an exact match; no token = 401. Nothing
automated calls these routes (the crons don't go through `authed`). Whether the secret was ever set isn't readable from a
cloud session: `npx wrangler secret list` in `workers/nexus-carry-engine`.

## 2026-11-12 · /signals sold the same stale delta

The brain fix of 2026-11-09 (a `market:prev` snapshot older than 12 min gives no delta) left lab-api's two readers of
the key unchecked: `computeSignalRows` (the `/signals` rows, the x402 `nexus-signals` product, the Board and the
Briefing's "Open interest is surging" line at ≥ 3%) and `snapshotTrendRegimes` (which took that snapshot's OI as
"current"). The rule moved to `app/lib/marketSnapshot.mjs` (the brain re-exports it) and both readers use it: a stale
baseline gives 0 deltas and `delta_fresh:false` on the row (additive field), and no regime OI. The same date: borst
confirmed `CARRY_ADMIN_TOKEN` is set as a production secret on nexus-carry-engine, so the 2026-11-09 fail-open never
exposed the routes in production; the fix makes a missing secret lock them instead.

## 2026-11-12 · EVM swap: the approve target is pinned

The EVM signer approved the exact input amount to whatever spender the provider named and called whatever `tx.to` it
named; a hostile or compromised provider could take one trade's input. Now a quote counts only when spender == tx.to ==
a router read live for that chain (`app/lib/spotRouters.mjs`, used by the worker's `pickSpotQuote`, so the next best
pinned quote wins, and by `swapExec.ts` at plan time and right before the approve). Addresses from live /swap/quote
reads (taker 0xd9f7…b449, borst + a session): Nordstern Ethereum `0xa929…4dd1`, Base `0xC87D…fC3d`, Arbitrum
`0x57f9…491c`, Optimism `0xa575…2C4a`, Polygon `0x99bA…EC23`; 0x AllowanceHolder `0x0000000000001fF3684f28c67538d4D072C22734`
on Ethereum, Base, Arbitrum, Polygon (not seen live on Optimism: 0x refused that probe). Robinhood Chain (4663) has no
router read yet, so it has no in-app route until one is. The same probes settled "is the 0x key set?": yes; 0x answered
dust sizes Nordstern 422'd, and loses on price at normal sizes.

## 2026-11-12 · Instant settlement: calls graded on 1-minute bars

Calls sat WORKING / ACTIVE for up to an hour after price traded their level: the only grader was the hourly pass
on 1-hour candles (`17 * * * *`). A Bankr-drafted brief proposed a Node service grading on Orderly websocket mark
ticks with heaps and per-exit anchoring. Kept the goal, not the design: a mark tick can't be re-checked by anyone
else and isn't a trade, there is no Node server or SQL (Workers + KV), per-exit anchoring only burns gas, and the
agents (exec, 1-min cron) were already fast. Shipped instead (borst's go: cutoff + archive, phases 1 + 2):
the same `gradeCall` on public 1-minute bars for calls from 2026-11-13T00:00Z, an archive of those bars with no
expiry so `/verify` keeps working after Orderly ages them out, a 1-minute cron that only re-grades calls whose
levels traded, and a "· CONFIRMING" hint on cards from the browser's live mark (display only). Phase 3, a
Durable Object on Orderly's websocket as a faster trigger, is held. Rule: `docs/research/minute-grading.md`.

## 2026-11-13 · Paper fills checked against the public tape

Live agent rows were checkable against the exchange by order id; paper rows were prices our own exec wrote
down, provable only as unedited (the hash-chained paper log), not as real. borst picked this over follower
alerts: "proof and trust come before growth hooks." Each paper entry and exit is now checked by lab-api, an
independent reader, against Orderly's public 1-minute bar for its minute, and the bar is kept with its
source. Paper exits were deliberately left as mark-price market exits (no wick fills). Rule:
`docs/research/paper-tape.md`.

## 2026-11-13 · level_reclaim's 30-trade judgment, locked at trade 6

The Paper gate ("30 trades, parity CLEAN, net positive after fees", pipeline-if-then.md) had no code: at trade 30
someone would pull the numbers by hand and choose how to count fees, off-tape fills and missing data after seeing
them. borst: "lock the pass/fail rules with tests before trade 30." Signed page
`docs/research/paper-judgment-level-reclaim.md`, rules in `app/lib/paperJudge.mjs`. His two calls that day: an
OFF fill is judged at the worse of its price and the nearest traded price (a fake price can only hurt), and a
NO_DATA fill (7 of the first 12, from before the tape check) counts at its paper price and is named in the line.
Two choices made in the build, written on the page: the first 30 trades exactly (no picking a good moment), and the
parity window ends at the 30th ENTRY (+10 min), since an event while trade 30 is held is its own and a window ending
at its close could read the next trade's entry as DRIFT. The verdict is decided on the unrounded mean.

## 2026-11-13 · The $10 live test gets a preflight

Before the house rules' step 0 (one ~$10 live entry: the backstop shows, KILL clears it), readiness was a feeling:
check the pause by hand, remember the lift is disarmed, look for the backstop on Orderly. borst asked for a read-only
page that confirms the safety stop, the pause switch and the one-wallet permission. `/ops/preflight` reads
`GET /agent/:a/preflight` and prints each point as PASS / FAIL / WAIT / INFO. Choice made in the build: the backstop line
shows what exec recorded, never a key-signed read of the owner's account from a public route, so the test still says
"see it on Orderly". The lift is a FAIL only for a live graded-exit config (it would refuse every entry); the $10 test
doesn't need it. Same PR: live fills (`state.live_slip`) now go through the public 1-minute tape check, kept apart
from paper.

## 2026-11-14 · Phone pass on the money screens

Playwright at 360 and 412 px against the dev server (DexScreener answered from fixtures, og relayed with the app's
origin, Orderly answered empty; the cloud container reaches neither). The Spot page, its ticket (amount typed, live
spanDEX preview), Sell tab, Flash ticket, the Solana ticket, a 19-letter ticker, the Cross-chain card and the Lab's
Thesis + Agent tabs: nothing pushed the page sideways. Found and fixed:
- Long tickers overflowed the pinned Buy/Sell bar and the venue/Flash buttons ("Sell SUPERLONGTICKERNAM"). Now
  `tickerLabel` caps them at 10 characters, the sticky buttons ellipsize.
- The two swap confirm dialogs and the Cross-chain review were centred on a non-scrolling backdrop: taller than a
  short phone (or with the keyboard up), their Confirm button could be unreachable. Now the backdrop scrolls.
- The ◆ orb hid on scroll-down but sat on the field being typed in (the keyboard lifts fixed elements). It now steps
  aside while a text field has focus.
- A pasted contract address in "No verified market for …" ran off the screen; it wraps.
- Swap refusals were raw 10 px red mono ("… — refused. Use the deep-link."). They now read as protection with the venue
  link as a button (`swapNotice` sorts every signer message: guard / unavailable / reverted / cancelled / input; a test
  reads every message the signers can throw so a new one can't go unsorted).
Not a bug: the Solana ticket's "◎ Solana signer · live check" readout is DEV-only (`import.meta.env.DEV`). Wallet-only
screens (confirm modals, agent controls) were checked from the code: no fixed-pixel grid without a phone layout.

## 2026-11-14 · Copy that claimed more than the code measured

A sweep of user-visible claim lines against what the code computes (`app/lib/copyClaims.test.mjs` pins the fixes):
- Mispriced board: the reversion chip said "◆ Fade has paid here" in the bone accent. `edgeQuality` measures how often a
  funding stretch REVERTED (a coin-flip test), not a fade's P&L after fees, and the bone ◆ is the scoreboard's
  PREDICTIVE mark. Now "Reverted N% of past stretches · beats a coin flip" in fog. Its explainer said "the edge is to bet
  the other way"; now "the fade bets the other way. It's a mechanical rule, not graded yet." Labels "Funding edge" →
  "Funding stretch"; the Lab section "Funding edges … which fades PAID vs TRAP" → "Funding stretches … reverted vs kept
  stretching".
- Briefing: "You have a proven record" (fired at 10 trades, 50% win), "Your edge is on the long side" / "in the
  Asia session" (a win-rate split) → "A positive record…", "You've done better on/in…", plus "A win rate isn't an edge:
  check net R before leaning on it."
- CLAUDE.md said DEACTIVATE leaves "no stop/TP"; a live single-entry position keeps its exchange backstop.
Left as is: a trader's own "YOUR EDGE" analytics (their graded record, not a claim about our reads). /proof copy is the
engine lane's.

## 2026-11-15 · Messages: setup messages as bubbles, the oldest message as the preview

The thread listed every XMTP message, including the DM's own setup ("group updated") and read receipts, as bubbles
reading "[unsupported content]", and dropped replies the same way. The inbox preview asked for one message in the SDK's
default ascending order, so it showed the oldest (usually that setup message). A `/messages?dm=` link opened `openDM`
on whatever the URL held and swallowed any failure: a bad address, your own wallet or a wallet not on XMTP opened
nothing and said nothing (the typed box already offered an invite). The nav badge re-synced and read the full history
of up to 20 threads on every incoming message. Now: application messages only, newest-first previews, threads by last
activity, the link checked like the box (invite or a plain line), one `syncAll` for the badge, 16px compose field,
readable sizes, and the header's back steps out of an open thread on a phone.

## 2026-11-15 · Trader profile: agent rows counted as calls, tiles from a different record

The profile read the whole /feed and kept the rows for its wallet. /feed also carries a wallet's AGENT trades
(`agent:feed:{addr}`, named "Nexus Agent"), so a wallet whose agent had traded counted them as public calls (0xa77c…a9a7:
12 agent rows beside 15 calls) and could take "Nexus Agent" as its name. The WIN RATE / AVG R tiles were computed from
those rows while the share card and the rank read the grader's record. A "BEST R:R" tile showed the most ambitious
planned target as if it were a result, and the live agent card was titled "graded record" with "$-12.5" style dollars.
`/agents/standing/:addr` put the raw path segment into a Supabase `ilike` filter: "%" matched every wallet and summed
their trades into one record. The identity row clipped the name to ~14 px on a 360 px phone.

## 2026-11-15 · Intel page: a tallied score, made-up liquidations and confidence numbers

/intel (also the Lab's Market Intel tab, untouched since 2026-09-30) weighted Fear & Greed, BTC dominance, market-cap
change and top-10 funding into one score → BULLISH / BEARISH with "the wind is behind longs"; printed "CONF 72%" per
market (72 + funding × 40); showed "LIQUIDATIONS 24H" dollar figures made up from OI × an invented daily liquidation rate
split 75/25 by a label; called an OKX account ratio above 1.35 a "LONG FLUSH"; described the share of markets with
positive funding as "% of OI"; and showed Orderly's `unsettled_pnl` as a position's P&L under "tighten stops" advice
driven by the score. The Lab's tape strip on Thesis/Agent did the same tally (RISK-ON score + "momentum presets
favored"). Rewritten to inputs with sources and stated thresholds; the made-up card deleted. /intel and /arena were not
on the public-route list, so a shared or searched link met the connect-wallet wall.

## 2026-11-15 · Crash screen and Quick Trade's leverage step

The routes' error screen was the template's developer dump ("Unexpected Application Error!", the stack, a
"Developer Information" box, the full URL unbroken: it scrolled sideways at 360 px). Rewritten for a person: what
happened, that a screen error moves no money, Reload / Go home / Copy error details, details folded. The Lab's Quick
Trade swallowed a failed leverage change ("keep going at current lev"), so a ticket set to 2× could fill on a 20×
account while its liquidation estimate showed 2×; it now stops and says nothing was placed.

## 2026-11-15 · Hosted copilot: the current lineup, a spend lock, one slot per question

Tiers were Haiku 4.5 100 · Sonnet 4.6 40 (default) · Opus 4.8 20 · Sonnet 5.5 30 · Opus 5.5 12 · Fable 5.1 5, each
older one dearer than its current replacement (Haiku 4.5 $1/$5 vs Haiku 5.5 $0.10/$0.50; Sonnet 4.6 $3/$15 vs Sonnet 5.5
$2/$10; Opus 4.8 $5/$25 vs Opus 5.5 $4/$20; Fable 5.1 $10/$50 vs Fable 5.2 $8/$40). borst chose the current lineup:
Haiku 5.5 100 · Sonnet 5.5 40 (default) · Opus 5.5 12 · Fable 5.2 5. The proxy forwarded the client's body whole apart
from model, max_tokens and (on 5.x) effort, so a PRO caller could add server tools (web search, code execution), fast
mode or any other billable field to our key, and input size had no ceiling. Each tool round took a cap slot, so a
question with three tool rounds used four ("40/day" ≈ 10 questions); borst: count questions. Hosted refusals reached
the copilot as raw JSON.

## 2026-11-15 · Copilot client: wallet sign-in, history, caching, stream errors

Hosted sign-in read `window.ethereum` only, so the Android app (a TWA) and WalletConnect users saw "No wallet found"
with a wallet connected; it now signs with the connected wallet's provider. Every question resent the whole chat, so a
long session grew the bill turn by turn (and would hit the new 200 KB hosted cap); now the last 20 messages. BYOK
requests had no prompt caching, so each tool round re-billed the tools + system at full price on the user's key. A
stream that failed after it started (an `error` event, e.g. overloaded) read "(empty response)". `sendChat`, a fourth
request path nothing called, was deleted. Bankr's model list confirmed the haiku-5.5 / fable-5.2 ids (borst).

## 2026-11-21 · /proof reads half, visual-first (one board, lead cards, gates as data)

- Before: the same read statuses showed three times (the engine overview's "Read by read" table, the "Every read, best
  first" board, the paper cards), all text. After: status strip → lead cards → the per-side chart → paper wallets → one
  board (Still testing behind a tap) → the words, the market and the week folded. Same numbers, same sources.
- Why mean R never shows alone: btc_lead_lag was a LEAD at +0.19R that beat 0% of random (a random entry made +0.50R on
  the same coins and hours). A coloured +0.19R on its own reads as a winner.
- Why tracks, not progress bars: beat-% moves both ways and three of four leads had 2–4 bars left; a fill from 22% to
  50% reads as "44% of the way to cleared". `pipelineStage` now serves `gates` (the `next` bars as data; `axisbt:v31`).
- The overview's read-by-read table left (pipeline-if-then.md "Engine overview" says the panel MAY carry one); each
  read's new-data sides moved under its own board row, so no number left the page. The board rows are unchanged.

## 2026-11-21 · /intel (and the Lab's Market Intel tab), visual-first

- Same pass as /proof: the tape card, "Derivatives intelligence", "Funding vs its own history" and "Long / short
  positioning" (three places the majors showed up) became one strip + one card per major. Funding is never printed without
  its percentile vs its own history beside it (82nd of 167 days for BTC that day). Markets past a line became cards with the
  line as a tick on a fixed track; the table got the OI ÷ volume dot and the flag as a badge. How-to-read, dominance, mcap,
  also active, movers and the source notes moved under "More". Same numbers and sources, nothing summed.
- Colour = state: past a line / an extreme in `SIGNAL.watch`, everything else ink. The old page coloured funding and the
  24h movers green/red; those are inputs, not outcomes, so they went to ink. Green/red stays on the viewer's own P&L.

## Smart Money visual pass + copy gate + snapshot sweep (2026-11-21)
borst: "go" on the third visual-first pass (after /proof #416 and /intel #417).
- Found: the ⚡ copy on Smart Money opened the agent hand-off without `edgeGate`, the gate every X-Ray copy goes
  through. It now shows the gate in the dialog and refuses a locked copy (the first live check locked a wallet −$39K
  over 99 days watched).
- Found: the copy dialog (and the poster / trader detail) opened off-screen. `.nx-fade-in` on the Lab tab keeps a
  transform, so `position: fixed` resolved against the 2,700 px tab. Moved into `document.body` with a portal.
- Found: 0 of 40 board wallets scored live; the 21 with a record had 3 snapshots across 44.5 days, where the 12h sweep
  should store ~1 a day. Two causes fixed: 48 indexer reads fired at once (paced to one wallet a second) and partial
  reads stored as full ones (refused, retried once). HL wallets never snapshot (Orderly-only aggregate): open.
- Layout: strip by stage, wallets by stage then graded days, the score as a dot between its 40 / 65 bars with its
  facts, building records folded only while some wallet is scored. Same numbers, no new score.

## Hyperliquid watched record (2026-11-21)
borst: "do the Hyperliquid snapshots first". The Smart Money board's 10 Hyperliquid wallets never built a record: the
daily snapshot summed Orderly brokers only, so an HL wallet read 0 markets and was skipped. HL has no lifetime
realized figure and serves only the newest 10k fills, so the record sums closed P&L net of fees on our forward-collected
fill tape from the record's first day (no back-fill: a watched record counts from when we started watching, like
Orderly's). A tape that isn't freshly synced, or has a gap since the anchor, is never stored.

## /proof in plain words + house-1 sealed (2026-11-21)
- borst: "I honestly dont understand the leads and Every read vs a random entry sections at all ... make it like that"
  (the paper wallet cards and the board's number tiles). The R rulers (dot vs ring), the gate tracks and the two-panel
  side chart were replaced by word chips (the random-baseline ladder in words), number tiles and a plain checklist. Same
  numbers, same sources; the average is still never shown without a random trade's beside it.
- borst: "just seal the ... sealed house signal (house-1) for me now. no one cares". The X post was waived by a ruling
  recorded under sealed-reads.md Results (the text above stays as signed); the fingerprint's GitHub merge (PR #397,
  2026-11-20) is the outside date. house-1 counts from 2026-11-22T00:00:00Z.


---

## Trimmed from CLAUDE.md, 2026-12-06

Moved out of CLAUDE.md in the trim PR (docs: trim CLAUDE.md history into docs/history.md). Nothing here is a live
rule: CLAUDE.md keeps the rule each block came from, with a pointer here where a whole block moved. Each block names
the section it came from.

### Deployment — the #524/#525 deploy-queue incident (2026-12-04)

Two merges 2 s apart used to deploy side by side and the OLDER run finished last, rolling Pages + every worker back
(#524 over #525). The rule that stays in CLAUDE.md: deploys queue in commit order (`concurrency: deploy-production`,
cancel-in-progress false).

### Signal engine — scoreboard timing, 2026-11-13

2026-11-13 timing on the public series (19 coins, local node, per pass): level_reclaim_tight 328 → 45 ms (`h4AtrAtHour`,
a dense hour array + per-hour cache), oi_div_reversal / _4h 221 / 215 → ~75 / ~50 ms (cheap tests before the 30-day
window; the brain's live gate shares it), all reads ~975 → ~400 ms; 581 live events identical. Kept references in
explorerReads.test.mjs + oiDivReversal.test.mjs. Next slowest: funding_basis_split ~100, oi_coil_break ~75.

### Signal engine — batch-6 CPU, 2026-12-01

CPU measured that day: cold build ~3.4 s locally on the public series, flat over time (capped series); live ≈ 3–3.6×
local ≈ 10–12 s; the two reads add ~0.1 s locally (within noise). The limit that stays in CLAUDE.md: 30 s CPU
(no `limits`, raising it = billing).

### Engagement surfaces — Engine A stop (mid-October 2026)

`0xd9f7…b449` was "Engine A": its Bankr automation ran out of executions, the original instructions are unrecoverable;
Bankr's memory spec for it was Ember's. Since 2026-11-08 it is "Apex Tape", discretionary manual calls.

### Engagement surfaces — volume-surge first live runs (2026-12-04)

First live runs (2026-12-04): NVDA's own p99 RVOL = 54.7×; XAU / XAG / NAS100 / SPX500 drew no line (52–62% of their
15m bars at zero volume, per `diag`).

### Calls — on-chain → Lab watchdog incident notes (2026-11-16/17)

- 2026-11-16: the public RPC 429'd 6 runs in a row from the shared Worker IP (why `makeLogsRpc` backs off 0.5/1.5/4 s
  then tries the next endpoint).
- 2026-11-17: drpc's "ranges over 10000 blocks are not supported on free plan" read as a refusal, so the cap could be
  lost behind another endpoint's error and the scanner never halved (why a range cap is read BEFORE the refusal words).
- 2026-11-17 (evening, blind again after the token URL went in): the token URL was set yet never used, and a final
  failure used to name only the last endpoint's reply (drpc always took the blame) — now it names EVERY endpoint's
  reply (`e.tried`).

### Engagement surfaces — desktop terminal (superseded 2026-12-06)

- **Desktop terminal: SUPERSEDED by the Lab's three modes below (2026-12-06; MarketDock.tsx deleted, no coin dock on first
  paint, every coin tap opens the drawer; `setMarketDock` stays in marketDrawerEvent.mjs, nothing calls it).** Was: on a
  Lab home ≥ 1280 px wide (`wide = !useIsMobile(1280)`), the Wire (sticky, left 300 px) · the market table + its deep board
  (centre) · `MarketDock.tsx` (sticky, right 380 px). The dock IS the drawer's body (`MarketPanel`, exported from
  `MarketDrawer.tsx`, `modal` = the overlay; docked = no close button); it opens on the first watched coin, else BTC, and
  while it is mounted `setMarketDock` (app/lib/marketDrawerEvent.mjs, tested) routes every `openMarket()` tap into it
  instead of the overlay. Narrower screens = the same pieces stacked; coins open the drawer. The panel prints the read's
  age ("Read 40s ago", `builtAt`).

### Signal engine — timeline "Finding your way", superseded version (2026-11-29)

  **Finding your way** (borst 2026-11-29): filters (stage moves / locks / failing / signed pages, `TIMELINE_FILTERS`), a
  jump-by-month bar (shown when the view spans 2+ months), and a receipt on EVERY row (`receiptsFor`): a date-filtered
  GitHub commits link first (watcher rows: `pipeline-stages.json` over `RECEIPT_DAYS` 2 days; signed judgment / rule
  pages: that page, the day before → the day after, `PAGE_RECEIPT_DAYS` 3; registrations: "Committed by <day>", the
  page's commits up to the end of the day counting began), then the page + its history. Measured on the full history:
  every one of the 82 links lands on a commit (pipelineTimeline.test.mjs checks it on a full clone; CI clones shallow).

## 2026-12-22 · OKX basis recorder: coverage

- basis:hist coverage by week (17 coins, oldest first): ~97, 97, 95, 92, 91, 89, 86, 73%. The step down is 2026-12-15 (88 → 75 → 70%).
- Production answers `okx spot: Too Many Requests` on `/market/tickers` too, so our egress is throttled, not blocked.
- List vs per-coin basis, fired at the same moment, 112 pairs: mean absolute gap 0.0037 points; per-coin vs itself 0.3 s later
  0.0034. The hour-to-hour move of the series is 0.009 (BTC) to 0.051 (AVAX).
- The 2026-10-11 fix (4 tries in ~10 s) retried inside the same throttled moment; the retries are now minutes apart.

## 2026-12-22 · Open Observatory, step 1
borst: "paper stays wide open, zero per-read signing or promotion bureaucracy, and real money/claims stay gated"
(`docs/research/open-observatory.md`).
- **Read live that day:** 28 paper runs, 449 closed trades, the longest at 36. In all 28, the rows held = the lifetime count
  = exec's log sequence, so the ledger's first run can backfill every trade.
- **The "50-trade cap", corrected:** exec already logged every close to a permanent hash-chained log, so no trade was about to
  be erased. The real gaps: that log left out the stop distance (so no R could be worked out from it), and the pages, the
  counts and the judge read only the last 50 (a run held past 50 trades would have been recorded LOST).
- **Two bots started:** session_momentum and basis_relative_fade, the only two registered reads with no paper run.

## 2026-12-22 · OKX open interest recorder
- Checked live: OKX's rubik open-interest history answers with all 19 scoreboard coins, 1,440 hourly bars deep, newest first,
  `end` exclusive; the newest bar keeps moving until it closes. The Worker reaches OKX's rubik routes (`/proxy/ls` calls one
  in production), but only ~26 of 72 burst calls were answered, so the recorder paces itself and refills from history.
- The recorder's own code filled 60 days for 19 coins with no hole in 6 runs, from a cloud session (not the Worker).
- Count only, no outcome read: `oi_coil_break_v2`'s exact rule over the last 58 days on OKX open interest fires 100 times on the
  11 main coins (44 long / 56 short, halves 39 / 61, holdout 82, ~38 one-at-a-time trades) against 157 on Orderly's own.
  47% of the OKX events have an Orderly-data event on the same coin and side within 24h (29% by chance).

## 2026-12-22 · The scoreboard rebuild: its own cron, and one pass over the liquidation history
The owner alert read "The scoreboard rebuild took 25 s; Cloudflare stops it at 30 s of CPU", hours after a digest said
"Late: scoreboard rebuild (last ran 5h ago)".
- **What the 25 s was:** clock time (`Date.now()` around the reads, the build and the writes), not CPU. A Worker can't read
  its own CPU, and its clock only moves on I/O. The build now reads every series before grading, so the alert can say how
  much was reading and how much was grading.
- **Which limit applied:** the rebuild was a branch of the `* * * * *` cron. Cloudflare allows a cron that runs more often
  than hourly 30 s of CPU, and an hourly one 15 min. It now has its own trigger, `53 * * * *`.
- **The stall was before #880:** the digest (Dec 21, 15:49 UTC) puts the last scheduled success near 10:53 UTC; #880 merged
  Dec 22, 03:16 UTC. No deploy ran 09:00–14:30 UTC. The served board that day was built at 14:18:38 UTC, off the :53 schedule,
  right after the :17 hourly jobs that read it (`rebuildBehind`; that cron has 15 min of CPU). The same build failing at :53
  and passing there points at the CPU limit, not memory. Inferred: the Worker's own logs weren't readable from the session.
- **Why it was slow:** `liqFlushEventsFromHist` called `classifyFlush` per row, which filtered and sorted every earlier row,
  for three reads. Cost grew with the square of the history. The CPU benchmark left that series empty, so it never showed.
  Now a running median: same events (pinned against the old body on 60 seeded tapes). Local CPU, real public series with
  stand-ins for the private ones: 12.7 s → 4.2 s today, 49 s → about 10 s on twice the history, output hash identical.
- **Not done: storing settled grades.** Grading an event is ~6% of the build, and the settled-events check compares each
  build's events with the last build's. If both came from a store it would compare the store with itself.

## 2026-12-22 · Bundle baselines lowered to today's sizes
- **Why:** #889 and #890 shrank `/lab`, but its cap was still 1,132,193 bytes gzip against 1,069,807 used: 61 KB of room.
- **What:** the four baselines are today's `main`, and the room above them went from 1.5% to 0.6% (6 to 8 KB). New caps, gzip:
  `/lab` 1,076,226 · `/proof` 1,074,755 · `/intel` 1,031,787 · `/perp` 1,389,401.
- **Found:** building the same source twice gave two results, `/perp` 1,921 bytes apart. The larger one is the baseline.

## 2026-12-22 · Candidate C drafted: oi_coil_break_okx
- **Recorder, live at 08:11 UTC:** 18,357 rows for 19 coins, no gap inside any series, every coin on the newest closed hour, no
  stored hour changed. All 18,281 rows a direct pull from OKX also held were identical. The 60-day backfill was still
  filling, newest first (227 to 527 hours left a coin).
- **What the draft found:** the recorder refills refused hours, so a graded history can hold a value the brain never had. The
  draft reads such a row as missing (`late`); the recorder's mark comes with the registration PR.
- **Counts only:** 99 main-card events in 58 days (43 long / 56 short, halves 38 / 61, 83 distinct hours), holdout 83. Earlier the
  same day the count was 100: that window ended an hour differently. 46.5% overlap with `oi_coil_break_v2` (29.8% by
  chance), 47.4% / 45.9% by half.
- **Scoreboard cron:** the first run on its own schedule built the board at 08:53:58 UTC.

## 2026-12-22 · OKX recorder marks late hours; candidate C's rulings
- **Why:** candidate C ignores an hour of OKX open interest that came more than 2 hours after its bar closed. borst asked for
  the mark before signing, to measure how often that happens live.
- **What:** `late: true` on the row, plus `lateSince` and each coin's `arrivals` on `GET /intel/okx-oi`. `stillMissing` counts
  hours past the limit that have not come at all, so an outage shows before it is refilled. The 60-day backfill was still
  running when this was written and is never called late.
- **Rulings (borst, on the unsigned page):** no overlap kill rule; `oi_coil_break_v2` and `oi_coil_break_okx` both passing is one
  idea passing; no coil variant after this one. #895 merged the draft unsigned at 09:14 UTC.
- **Corrected:** #895 gave candidate C's registration as +162 bytes on `/lab` and +1,930 on `/perp`. Two builds of one unchanged
  source differ by that much. Compared like with like the trial added 20 and 9 bytes.

## 2026-12-22 · The slogan retired (borst)

"Plan it. Run it. Prove it." is gone from the app, page descriptions, manifest, share cards, store listings and brand images, with no
replacement tagline. /proof's no-claim headline went from "Nothing has proven itself yet." to "No bot has cleared for real money
yet.": the same computed claim, same rule. The sentence in the signed pipeline-if-then.md is left as signed.
Brand images: the tagline was painted out of the Grok renders; four with light streaks behind the text were rebuilt on the
kit's own backgrounds. The live Play and Solana store pages change only when the new text and graphics are uploaded by hand.

## 2026-12-22 · Open Observatory step 2: the market story and the family radar
- **Why:** borst: show what the market is paying, not which gate each read is stuck at. The top of `/proof` and `/lab` said
  "0 cleared · 4 leads · 22 still testing · 4 judged FAIL".
- **What:** `GET /signals/story` from the permanent ledger, dollars per $100 risked after fees and funding, 7 days beside 30.
  Six families hold the 30 reads, each read in one.
- **First numbers (about 15:22 UTC):** this week longs -$205 (69 trades), shorts -$1,175 (52); 30 days longs -$4,407 (206),
  shorts +$4,502 (198). At 10:10 UTC the same day the week read longs +$438, shorts -$1,754: one morning moved it.
- **Agreement that day:** none. XRP, HYPE, AVAX and BNB each had two bots on one side, all siblings.
- **Layout-shift recording:** one reply added (`/signals/story`, built by the deployed rules from the public record at the recording's
  own time), nothing else changed, because the route wasn't live yet. A `--record` after deploy replaces it.
- **OKX open interest at 15:20 UTC:** `missing` 0 on all 19 coins.

## /lab joins the layout gate; the story's totals named (borst, 2026-12-22)
- After #908 went live the gate's recording was re-read from the real API (`--record`), `/signals/story` included, and `/lab` joined
  it on a phone, a tablet and a desktop. On that data before the fixes: phone 0.036 (one load 0.062), desktop 0.028 (0.049 on the
  earlier data), 1024 px 0.42, `/proof` phone 0.019. After: 0.001, 0.001, 0.003, 0.003.
- The status bar was not the main cause: the tape strip arriving late moved everything 24 px, and between 768 and 1280 px nothing
  held the Hero Table's room.
- "Per $100 risked" over the numbers read as an average trade. They are sums (that day: 121 closed trades in 7 days, 404 in 30; the six
  families add up to longs + shorts), so every screen now says "Total across all bots, $100 risked per trade".

## 2026-12-22 · Open Observatory step 3: the open board, a coin flip and an agreement bot (borst)

/proof led with a table of stages (Lead, Still testing, locks) and the Lab's main table had a "Highest stage" column. Both now
lead with one board of every engine in dollars, read from the permanent ledger. Deleted: SignalBoard, LeadCards, ReadTable,
readTable.mjs, paperProgress.mjs, trendCheck.mjs. Stage bars, locks, CLEARED and the live-money gate did not change; they moved
into a fold on each row and stay on each run's page. The signed board layout in pipeline-if-then.md is left as signed;
open-observatory.md is the later page and wins.

- The Agent tab's after-fees line stopped at the last 50 trades. It now reads the ledger, which also keeps people's own agents.
- The coin flip and family agreement started at 0 trades. One coin flip is one noisy random path, not the random average.
- The layout-shift fixture's `/signals/story` reply was composed from the public records (the live route had no `board` yet).
- /proof's first load went from 1,043 KB to about 1,008 KB gzip.

## 2026-12-23 · Lab clean-up (borst: "no new view; clean first, let trades accrue")

What left the screen, because it repeated something, was out of date or steered a trade on an ungraded read:
- The paper-bot story over Flow and every tool (about 170 px on a phone). It stays on Runs and Proof; tools keep the regime line.
- "Agree: ..." in the status bar: the agreement card under it says the same.
- The Thesis tape strip: the header tape and the market table already carry it.
- "Pick a play on the board": one tap drafted a fade, side included, from a rule that isn't graded. The recipe card went with it.
- "Call posted on-chain." became "Call posted.": it also showed when the on-chain registration had failed.
- The Agent tab before a wallet connects: "38 of 30", a 30-dot track and id-style names became the board's names and a trade count.

Deleted code that nothing on screen used: marketTape.mjs, MarketTape.tsx, usePaperCounts.ts, and the old board, Shelf and lead-card
helpers in signalCard, proofLayout, numberLabels, proofCopy, strategyShelf, wirePipeline and marketTable, with their tests.
Stage bars, locks, CLEARED, the live-money gate, every grade and every bot are unchanged.

## 2026-12-22 · One-row Lab, simple /proof (borst: "clean as possible, minimalism but intelligence"; #922)

The story block took the top of the Lab before any tool. It left, with the status bar and the family strip, and the two tab rows
became one. /proof went back to the read table that step 3 (#919) had replaced with the open board; #926 had deleted the helpers
that table uses, so `proofCopy`, `numberLabels`, `signalCard`, `proofLayout` and their tests came back with it.

- Found while finishing it: alert links open `/lab?tab=intel&market=ETH`. With Runs folded into Proof, a phone would have been
  sent to /proof and lost the coin. Those links now stay on Boards.
- "Your open risk" sat on Runs, which phones no longer have. It moved to the top of Boards.
- The feed's Q Signals card pointed at Runs; it opens the Q Signals board.

## 2026-12-23 · The Bracket Ticket's liquidation check never ran (found in the /perp redesign audit; PR 0 of that plan)

The confirm step was built to refuse a stop that sits past liquidation. It asked the SDK's order form for the estimate, and that
form prices a market order from the best ask / bid it hears on a page-wide event with no market name on it.

- On /lab nothing streams an order book, so the estimate was always empty: the step said "Orderly gave no liquidation estimate"
  and let the order through. The note under After fees (2026-12-20) never showed for the same reason.
- On /perp a ticket opened on another coin was priced with the page coin's ask / bid.
- The form's formula also carries a short's size as a negative number, so the new position's margin and the fee are added to the
  collateral. On ETH a short's liquidation read more than 1% of price too far away.
- Found by reading the SDK's code. Not seen on a funded account; no order is known to have been hurt by it.

Now: `bracketLiqEst.mjs`. An unread estimate blocks (it used to pass). The advice "Lower the leverage" left the block's words:
on cross margin, leverage doesn't move the liquidation price; size and collateral do.

## 2026-12-23 · Trade gets Simple | Pro (PR 1 of the /perp redesign: Pro still the default)
borst approved the plan the same day: Simple as the default in the end, Pro (Orderly's full page) one tap away. This step ships the
switch, Simple's header, our own candle chart and read-only positions. The ticket, one-tap Close and open orders are the next PR.

- First load of /perp at writing: Pro 1,348 KB gzip, Simple 1,003 KB. TradingView's own files (about 930 KB more, outside the budget)
  load in Pro only.
- The strips above the chart (LAB / PAPER, the read line, the risk line) moved from Layout.tsx into ProView.tsx. Pro gained one 44px
  row on a phone, for the switch; on a desktop it shares the "← Markets" row.
- Found while building: the newest candle was first carried between reads with /futures' `24h_close`. That number lags: BTC read
  47,000 there while Orderly's own bar and mark were at 47,215, so the chart drew a drop that never happened. Taken out before
  shipping; the candles are Orderly's bars as sent.
- Seen, not changed: at 1440px Pro's order entry column runs about 40px past the right edge with no wallet and no live data (1224 to
  1480), the same before and after this change.

## 2026-12-23 · Simple gets its ticket (PR 2 of the /perp redesign: Pro still the default)
The ticket, one-tap Close, open orders with one-tap Cancel. borst had fixed the two-tap confirm, value sizing, the 1% cap and the silver
button in the plan. Built and driven end to end against a fake Orderly in a browser (random throwaway key, every private call answered
locally); no real order was placed in testing. What that run caught, all fixed before the PR:

- The result line sat under the button, where the phone's bottom bar covers it: "may still have gone through" was invisible.
- The Take profit / Stop loss boxes ran off a 360px screen.
- A funded account could read "No collateral free" while Orderly's total was still being worked out (it starts at 0).
- A phone linked by QR code (account status −1) read as "trading not enabled". The positions list from PR 1 had the same fault.
- The bottom bar hides while a box has focus and came back one frame after it lost it, before the tap that took the focus had become
  a click: a button sitting where the bar returns lost its tap to the bar. App-wide, on every form. `TAP_DONE_MS` 300 now waits it out.
- A 502 / 504 on a placed order read as "refused, nothing placed". The Bracket Ticket shared that rule and got the same fix.

## 2026-12-23 · Simple is what Trade opens on (PR 3 of the /perp redesign, the last one)
borst passed the ticket on his phone with real money (open with TP / SL, Close, a limit and Cancel, airplane mode) and approved: the leverage
pill staying local until an order, Close with no slippage cap, isolated coins going to Pro, and the ticket's 11 KB.

- A device that never picked opens on Simple; one that picked Pro with the switch keeps Pro. Being sent to Pro for one job isn't a pick.
- Desktop from 1024px: chart and ticket side by side as two panels, positions under the chart. Phones and tablets keep one column.
- First load of /perp: 1,349 → 1,014 KB gzip. The budget's `/perp` line is Simple's now, Pro's has its own (`/perp pro`).
- Found while making it the default: a card could warn "No stop resting" with no way to set one in Simple (now "Set a stop in Pro →");
  the Bracket Ticket's alarms sent people to "the Trade page" for a stop only Pro can place (now "in Pro"); Pro copied the coin
  once at mount, so a hand-off or a link to another coin while Pro was open could keep the old one; Pro opened mid-page after a switch.
- Seen, not changed (older than this redesign): Pro's columns don't fit under about 1,500px. With the market list open its order column is cut
  by 40px at 1440, 48px at 1366 and 134px at 1280.

## 2026-12-23 · Pro's order column fits on a laptop
Orderly's desktop page (SDK 3.5.0) demanded 1,434px whatever its columns needed, and 1,500px with the market list open (from 1,440px it opens).
Our wrapper clips sideways, so the order form's right side was simply missing: 134px at 1280, 48 at 1366, 40 at 1440, 10 at 1470. With the form
moved to the left, the market list was cut instead. No gate saw it, because the page itself never scrolled sideways.
A yarn patch rather than CSS: the layout's own maths (saved column drags included) follows from the two numbers, where CSS would have had to
override five inline widths. The chart gives up the room: 610px wide at 1280 (764 before, partly to push the form out), 480 at 1440 (540).

## 2026-12-23 · Your trade on Simple's chart (first polish round after the /perp redesign)

borst: "lets continue to polish the trade section". About 20 states of the page were looked at; what came out of it:
- The chart draws your entry, liquidation, resting orders with their TP / SL, and the levels in the ticket while you type them.
- **A false warning, found by drawing the lines:** a stop placed from Simple covers the whole position but carries a size, and the shared risk
  rule read any sized stop as "a stop on part of the position only" (Simple's cards, the Lab's risk panel, Pro's risk line, Ask Nexus). A stop as
  big as the position now counts as its stop. Orderly's SDK hands over only the newest such order, so with more than one the page says to check.
- An empty account met a greyed "No collateral free at 5×": the button is now "Deposit USDC to trade" (a phone linked by QR has no wallet to
  deposit from, so it says that). With positions using the collateral the old words stay, with the reason.
- A size over the maximum printed a liquidation price above the market. It prints none now, and "needs $X margin" instead of "uses".
- A tapped candle's numbers covered the candles being read: the box is narrower and sits on the other side.
- /perp/PERP_NOPE_USDC said "Couldn't read the candles. Trying again." forever, and was remembered as the last market. It says the coin isn't
  listed, with a Pick a market button; /perp/PERP_NATGAS_USDC goes to its real market.
- TradingView's oversized price labels in our 2x screenshots are the test browser's (emulated 2x gives its canvases 1x pixels), not the page's.

## 2026-12-23 · Funding and typed leverage in Simple

borst: funding as "one quiet line on the ticket and position card, like 'Funding: you pay about $0.40 a day'. Raw number, no extra panel", and "let me
type in whatever leverage I want, and show what leverage is available on that asset … If I type over max, clamp it with a plain note."
- Read live that day: 80 markets pay funding every 8h, 55 every 4h, 3 hourly. Max leverage: 10× on 103 markets, 20× on 26, 50× on 3, 100× on 4, 5× on 2.
- The rate comes from the 5 s public read. Orderly's SDK reads its own once a page load and blanks it after a payout; the card used to turn that
- The dot stays in the leverage box: stripping it as typed would turn 7.5 into 75.
- Caught by running the order: with the box clamped while typing, 250 → 100, then 25 read as 10025 and 100× was sent. It clamps on leaving the box.
- The box needed a row, which put the main button under a phone's bottom bar, so Market / Limit moved up beside Long / Short.

## 2026-12-23 · Trade polish, round 3

Looked at: a fill, a refusal, four positions at once, a tiny-priced coin, the market list, tablet, landscape, 1024 to 1920px. Changed:
- A coin Orderly returned no leverage for showed "—" and held the button at "Enter your leverage". It starts at 1×, Pro's own fallback, and the
  order sends that 1×. A leverage list that couldn't be read still asks.
- A position card broke a long price in two ("$0.003974" / "4"). Numbers never wrap now.
- "The loss is open until liquidation" was printed beside a liquidation of "—". With no liquidation price it reads "so nothing limits the loss".
- The main button jumped when the result replaced the estimate: that place is always two lines tall.
- The Lab's risk panel and Pro's risk line now use the 5 s funding rate Simple uses. They read Orderly's once-a-page-load rate, and a blanked one as 0.

## 2026-12-23 · Simple: a stop on an open position, and breakeven

borst: "build the stop box next … we should add breakeven". Before, every unprotected card warned and sent you to Pro.
- Read from Orderly's SDK 3.5.0: one POSITIONAL_TP_SL rests per position; an edit is `PUT /v1/algo/order {order_id, child_orders: [{order_id, trigger_price}]}`;
  a leg that isn't there can't be added by an edit, so a position take profit made alone in Pro sends you back to Pro for its stop.
- Edited in place, never cancel + place: that would leave the position with no stop between the two calls.
- Breakeven counts the taker fee in and out. At the entry price a stop still loses both (about 0.1% of size at 5 bps).
- Found on the way: a stop leg switched off keeps its trigger price, and the risk desk read that price as a resting stop. Fixed for the Lab too.
- Run against a fake Orderly account only: set, breakeven over an existing stop with a TP, wrong side, refused, lost reply, TP only, isolated short.

## 2026-12-23 · Simple: % exits, Free, Mid, and a preview before a wallet

borst: "highest-leverage quick & simple speed upgrades". Four things, one PR.
- A % chip first wrote its price once. The price then moved on while the chip still read "−2%", so a tapped exit follows the price like the size
  chips do, and freezes when the order is armed (else each tick would have cancelled the confirm step).
- Limit already opened on the mark, but only the first time: Market and back showed the old price. The button read the mark, so calling it "Mid"
  would have been untrue; it now listens to Orderly's public best bid and ask while Limit is open. With none it still says Mark.
- TP / SL dollars were before fees; now after the fee in and the taker fee out. $250 of ETH, 3,000 → 3,300 at 5 bps: +$24.99 → +$24.73.
- The preview's liquidation is for an account holding only that margin: more USDC in a real cross account moves it further away.
- Run against a fake Orderly account only (its bid and ask are made up too).

## 2026-12-23 · Simple: 5m candles and a tidier ticket

borst's list: 5m candles, leverage pills like the size pills, the size's words under its box, no lone "Funding —", no Positions block without a
wallet, the side's colour on the confirm button.
- "max 100×" went under the word Leverage inside the box: the only place it fits beside four bordered pills at 360px.
- The first version gave each row 44px of real height and pushed "Connect wallet" under the bottom bar on a 360×800 phone. The tap areas are now
  invisible overflow instead, and the boxes are 2px shorter there.
- brand.md rule 5: the confirm step's words now carry green / red as well as naming the order.

## 2026-12-23 · Trade: 19 KB lighter, and the reminder works on a QR-linked phone

- Simple's first load went from 1,020.0 to 1,001.1 KB gzip and Pro's from 1,350.5 to 1,330.9: the 168h time-stop reminder pulled in the whole Bracket
  Ticket for every visitor. It now loads once an account is connected. The baseline was lowered to match.
- Found by running it on a phone linked by QR (account status −1): the reminder said "Your Orderly positions couldn’t be read" and offered no close, and
  /portfolio's calendar asked such a phone to connect. Both tested `status >= 5`; both now use `tradingOn`.

## 2026-12-23 · Simple: a take profit on an open position

borst: "Set / Move Take Profit", mirroring the stop box, with one question first: what does Orderly do when a stop is already resting?
- Read from Orderly's SDK 3.5.0 (its docs site is blocked from cloud sessions; a search quoted "Maximum 1 untriggered POSITIONAL_TP_SL order per user per
  symbol per side"): an edit can't add a missing leg ("Cannot add a missing TP/SL child while editing"), and sized TP_SL orders rest beside the position
  one: Pro lists both, each with its own Add button. So the second exit goes in beside the first and nothing resting is touched.
- That also ended the bounce to Pro for a stop on a position that only had a take profit.
- Why a take profit is sized when nothing rests: the position slot closes whatever is left, however the position grew, and a stop needs that more.
- Why it takes the slot when the stop is sized (what the ticket's own SL becomes): the SDK gives a position row only its newest sized order, so a second
  sized one would have made the card say "no stop" over a stop that was there.
- Run against a fake Orderly account only (one position order a position, no leg added by an edit): add, move and remove with no stop, a position stop,
  a sized stop, both in one order; a stop on a take profit; short; refused; lost reply; unread.

## 2026-12-24 · Auto Agent: three live-order bugs fixed (naked stop, double entry, part fills)

borst: "fix the 3 critical Auto Agent execution bugs … in one focused PR". What the code did before, each confirmed by running the old worker against a
stand-in Orderly (it failed 24 of the first 28 `liveExecution.test.mjs` cases):
- **Stop:** a refused backstop "never undoes the entry". One try a tick, five ticks, then a Telegram; the position stayed open with nothing on Orderly. DCA
  positions never got one, by design. Now: confirmed by reading it back, or closed at market in the same tick.
- **Double entry:** the entry POST carried no id and no timeout, and a failed position read counted as "flat", so a lost reply or a stale KV copy opened a second one.
  An id alone would not have fixed it: Orderly's docs (read through search, the site is blocked here) say it must be unique among OPEN orders only.
- **Part fills:** the full size asked for was booked whatever executed (a market order's unfilled rest is cancelled by Orderly). Same flaw in DCA adds, partial targets, closes.
- Found on the way: KILL over an entry a dead tick never saved would have deleted the key with the position open; it now finds that entry first, and waits
  for a tick that is mid-order.
- Chosen: the target stays exec's own (reduce-only, filled size), not a resting order. A resting target fills outside exec, so the trade would close without reaching
  the ledger. Not touched: TWAP slices (own schedule, same lost-reply and part-fill weakness), the leverage reply (still unread).
- Not tested against the real Orderly: only the stand-in. The $10 mechanics test in live-money-review.md is that check.

## 2026-12-24 · Auto Agent follow-ups: forced closes saved, stop re-check, auto-pause, TWAP gate

borst: "one small PR": `NO_STOP` always saves · the stop re-checked every few minutes · pause after 2 forced closes in a day · TWAP off for live agents.
- **The schema can't be read from here** (no credentials, the host isn't reachable, no migration in the repo). What the public ledger shows: 158 rows, reasons TP, SL,
  TIMEOUT, TP_PARTIAL only. TP_PARTIAL came later with a migration that added two columns and nothing on `reason`, so it is probably plain text. Not proof, so
  the code no longer depends on it. The three refusals it handles (a check list, an enum, a short column) and the SQL were run on a real Postgres 16.
- Found on the way: a refused row was retried with the SAME word, so it was lost; and any database outage lost the row for good. Hence the queue.
- **1 request a second** on `POST /v1/algo/order` (borst; the current docs page says so through search, an older page says 10): the entry's own quick retries were
  faster than that and now keep 1.1 s apart.
- A stop leg switched off keeps its price at Orderly: the read-back counted it as a stop. It doesn't now.
- Chosen: an unreadable stop list never closes a position (it says nothing about the stop, and exec's own stop still runs). Skipped, borst: a resting target.

## 2026-12-24 · Simple: Orderly's own trailing stop on an open position

borst: "Native Orderly TRAILING_STOP Simple Trade. Set/move/remove, percent/distance, preview, 360px". It was queued right after the take profit (#976).
- Read from Orderly's SDK 3.5.0 (its docs site is blocked from cloud sessions; a search confirmed the order type): created as `TRAILING_STOP` + `MARKET` with
  `callback_rate` ("0.02") or `callback_value` ("30.00"), 0.1% to 5%, edited with the same fields. Pro never turns percent into dollars by an edit, so Simple
  doesn't try: remove it, then set it in the other unit.
- Why it is sized to the position: Orderly has no "whole position" trailing order. Adding to the position leaves the added part uncovered: said when it is set, and
  the next move re-sizes it.
- Why "no stop" had to change on every screen: the SDK's position row carries only TP / SL orders, so a trailed position read "No stop resting" on Simple, the Lab's risk
  panel, Pro's risk line, Ask Nexus and the Bracket Ticket's book.
- Why the open-orders row and the chart take the live mark: Orderly's list keeps the high it had when it was read, so after a new high the row said $1,543.50 under a
  card saying $1,566.65 (seen in the 360px run).
- Run in a browser against a fake Orderly account only (360×800 and 820×1180): set, move, remove, dollars beside a fixed stop, refused, lost reply, short. No real order was sent.

## 2026-12-24 · WLD's delisting: xs_regime_momo stopped, and an alert for the next one
- Orderly's last WLD hour was 2026-12-23 08:00 UTC. Read live the next day: WLD is the only one of the 19 recorded coins it no longer lists.
- xs_regime_momo ranks ten coins against BTC or nothing, so it could never fire again; it was registered to count from Dec 24, so it stopped at 0 trades.
- The audit cut WLD's rows out of seeded tapes for all 35 strategies: only xs_regime_momo stopped firing. relative_reversal takes the median of what
  is left and needs 8 of 11 coins. basis_relative_fade's nine coins never included WLD. The rest go coin by coin. Kept as a test (registeredReadLive.test.mjs).
- Left alone on purpose: WLD in the shared 11-coin paper config (every stored config would read as changed), in coin_flip's frozen list (about 1 pick in 11
  can't be entered) and in the carry basket's AI sector (it builds from what Orderly lists).
- No strategy had been stopped before, and `status: "stopped"` alone would not have ended one: the hourly setup job would have put it back on the run list.

## 2026-12-24 · Carry engine: delisted markets, 4h funding; OKX open interest joins on the close

borst: "one focused PR (unmerged for review)" after a read-only audit of the carry record, the funding series and the OKX series.
- **Delisted:** the paper leg fell back to its entry price when its market left the feed, which erased its P&L. Equity went 1,017.03 → 1,026.25 at 09:00 UTC
  on 2026-12-23, the hour after WLD's delisting: the biggest hourly move in the 400 points kept. Both AI legs open now were opened at that day's
  12:00 rebalance. The old book isn't stored, so WLD as the cause is an inference; the bug itself is reproduced in a test.
- **Periods:** 14 of the 40 markets the engine ranked that day fund every 4h. All were read as 8h, for ranking and for pay.
- **Found on the way:** when a sector drops out, the other legs are resized, and they kept their old entry price at the new size, which rescales open P&L.
- Chosen: closing a delisted leg leaves its sector one-sided until the next 24h re-rank, as it would for real. No early re-rank: that is a strategy change.
- Not changed: the stored record, the cadence, the sectors, `CARRY_LIVE`, `relvalue4.mjs` (it has the 8h flaw too, so its ~12% a year needs a re-run).
- **OKX:** nothing read the series wrongly. The guard is for the next file: `okxOiAsOf` + a test that fails on a reader that joins on the bar's open.

## 2026-12-24 · Security tail: forced closes read back, daily limits need a signature, the monitor's two links locked

borst: "Supabase NO_STOP persistence, fresh wallet sig to raise daily limits, lock /anchor-now & /monitor-now."
- **NO_STOP:** the row was already saved whatever the table says (tradeLog.mjs), as `SL` with the real word in `strategy`, but no reader looked there, so a
  forced close would have shown as an ordinary stop. `app/lib/tradeReason.mjs` now writes and reads it. No live row has been booked since 2026-07-12, so none
  was ever shown wrong. Whether the table refuses the word isn't known from here: `docs/runbooks/agent-trades-reason.sql` step 1 answers it.
- **Daily limits:** a 24h session alone could raise a live agent's daily loss or trade limit; only size and leverage asked for the fresh signature.
- **Found on the way:** `paper/reset` zeroed the day's loss and trade count on ANY agent, so a session could also wipe a live agent's day. Now PAPER only.
- **Links:** both already asked for a token (#988). Now: 16+ characters, compared in full, tested, and the worker's preview links are off (`workers_dev` already was).
- **Left open, on purpose:** the old walletSig path takes no confirmation (the Bankr skill), and restarting a STOPPED live agent with unchanged settings
  asks for the session + GO LIVE, not a fresh signature. Both are borst's call.

## 2026-12-24 · Restarting a stopped live agent needs a fresh signature

borst: "yes, restarting a stopped live agent needs a fresh signature too". Before: a stopped agent keeps its AUTONOMOUS
config, and `configChallengeNeeded` compared the new config with the STORED one, so switching it back on with the same
settings needed only the 24h session + GO LIVE. Now `PUT /agent` and `bankr/activate` compare with `runningConfig`
(`agentAuth.mjs`): the config of an agent that is switched on, null when it is stopped, unread or corrupt, so a restart
is arming. A running agent saved again unchanged, PAPER and ASSISTED still never ask. Live directives always asked. The
Lab needed no change: `sendAgentLive` already signs one confirmation when the server asks. The old walletSig path still
has no such step until the Bankr skill moves.

## 2026-12-24 · Carry paper record: a cost on every fill, and the backtest's return no longer quoted
- borst: start the record fresh on honest costs. Each paper fill now pays 1.5 bps (0 maker fee + 1.5 assumed slippage); it used to earn a 0.1 bps rebate.
- The audit re-priced the old record (128 days, $1,000 book): $30.07 net at zero cost, $12.82 at 1.5 bps a fill.
- 1.5 bps is an assumption. Nothing real has been filled, so there is nothing to measure it against yet.
- Removed from the carry files, the relvalue5 header and Ask Nexus: "~12%/yr", "Sharpe ~0.9", "validated", "the one +EV structure". RV-v4 reads every rate as 8h.
- Tests added: 2h funding, and a market stepped 8h, 4h, 2h, 1h while held. The conversion never had a list of periods; nothing to fix there.
- Not touched: the live path (it never reads the cost), `CARRY_LIVE`, the book, the 24h cadence, `relvalue4.mjs`, every other strategy.

## 2026-12-25 · The luck line on /proof, and the spot-perp carry study
- borst: a terse line on /proof worked out from the live strategies ("not a hardcoded string"), and the study committed. The ETH paper book: hold.
- **Luck line:** first live reading: 32 strategies, typical best by chance about +$1,100, ours +$1,002. The formula matched 20,000 played-out runs and a resampling of the real trades.
- **Funding kinks, killed first:** 90 days, all 137 Orderly markets, 51,188 payments: 70 reached 0.5%, none in the 41 markets with a real order book. BTC, ETH and SOL are capped under it.
- **Study:** a first 90-day look had BTC at 9.2% a year; the full year is 4.6% before costs. The managed ETH figure was reported to borst as a pass before the
  check that showed funding per dollar held is the same with or without the rule (9.9% / 10.0%).

## 2026-12-25 · Who holds Orderly's open interest: an hourly recorder
- borst: record wallet concentration (top 1 and top 3 a side) beside Orderly's market-maker-free open interest, compact, permanent, on a fixed UTC clock, with an alert if it stops.
- Why: one wallet held 62% of every BTC long that morning, and one coin's traders-only longs ran 39 to 1 against its shorts. Our recorded open interest can't tell a crowd from one trader. Orderly serves no past for either.
- Dry run on the live API: 18 of 18 listed coins (WLD is delisted), 4,000 positions in one call, 190 ms of CPU, about 135 bytes a coin an hour (roughly 1 MB a year a coin).
- Orderly took 2.5 s for the position list, and 15 s an hour later: the first 10 s timeout would have failed most runs. api.orderly.org also gave our Worker one 403.
- Broker credit, checked the same day, nothing changed: Orderly's public volume for `nexus_trading` stops on 2026-08-31 because the last fill it credits is from that day. Our 24h-arm
  wallet's own fills match its broker figure to the dollar on 19 Aug ($26,977) and 31 Aug ($125). Not checked: a real order from the Simple ticket.

## 2026-12-25 · The `demo` broker fallback is gone
- When `public/config.js` didn't load, the template fell back to Orderly's test broker, `demo`, in two places. An account made in that moment would have belonged to `demo` for good.
  Now it falls back to `nexus_trading`. Two of our own wallets have empty `demo` accounts; whether this made them isn't known. No sign it cost any volume.
- The recorder's first live run (16:02 UTC) stored all 18 listed coins in both series. WLD is named as unlisted, which doesn't hold back a complete hour.

## 2026-12-25 · Slippage beside the paper record
- borst: "add shadow book-slippage P&L as a second column on paper fills without touching existing forward records". Paper fills at Orderly's mark price and pays a fee, nothing for the gap.
- The books of that evening on 500 of our closed trades: $1,013 in all, about $2 a trade at $100 risked. BTC and ETH cost almost nothing; ARB 9 bps and LINK 6 to 9 bps a leg. A guess for old
  trades (today's book on yesterday's fill), so it is written here and never shown: the column starts at zero trades and grows.
- Trades at $100 risked run from $1,113 to $7,117; every coin's book held $58K or more a side.

## 2026-12-26 · Vs random counts separate bets, and our in-house signal is an engine
- Found answering "where are we on the edge": the random check drew every signal its own hour, but the NY-open fade fires on up to 11 coins at once. Its 298 signals are 44 separate days.
  Moved in time as one piece it beats 86% of tries, not the 100% /proof printed. Level reclaim 96% → 85%, BTC lead-lag 96% → 87%, session momentum (its mirror) 1% → 15%.
- borst: keep the clusters, show the count in plain words, never headline a percentage on a handful ("like 98% from 6 hours"). 30 separate days = what the signed studies ask of a group. On
  the day it was built 13 strategies had 30, 20 had some signals but fewer, 2 had none. At 20 days one more would show: the quiet level reclaim, 97% on 21 days on the main coins, a coin toss on the fresh ones.
- On 200 made-up strategies with no edge, coins moving as one, the old way put 31% of them at 95% or better; this one 6%.
- Checked against the live board: all 35 strategies' signals and old scores reproduced on the public series; no measurable build time.
- The people count: every call in it (1 open, 6 settled that week) was house-1's. Without them people are 0 open, 0 settled, the last one 21 days back, so a quiet people count is now left
  out. Weekly cards already stored keep their numbers: they are never rewritten.
- **Everywhere else, the same day** (borst: "so nothing in the app contradicts /proof"): the bell, the Wire, the Telegram row, Ask Nexus, the weekly card, the In shadow cards and the wider-stop
  section inside a /proof row moved to the same count. Found on the way: the bell's fade line said the plain funding fade "beats random entries" (100% of runs, 5,043 signals); counted
  properly it is 83% over 90 separate bets. Smart-money follow went from 1% to 18%. Counting longs and shorts apart on every row costs no measurable build time.
- **In-house signal, quiet limit 48h → 5 days:** its public calls from Nov 23 to Dec 25 hold 4 gaps past 48h (54, 84, 93, 101h), none a fault. Not switched off: a dead poster must still be heard.

## 2026-12-26 · The Read panel docks on a wide desktop
- borst, on /perp at desktop width: tapping "Read ETH" covered the ticket under a scrim, so reading and trading
  could not happen at once. At 1280px and wider the panel now docks: no scrim, no overlay lock, and the page
  makes room for its 440px (`html:has(.nx-read-docked) #nx-main`), so chart and ticket reflow beside it and stay
  live. Below 1280px nothing changes: phone bottom sheet, tablet modal panel, Escape and the close x as before.
- Same night, borst on the desktop trade view: the ticket card ended well above the chart card's bottom edge.
  From 1024px the ticket is now never shorter than the chart card (candles clamp + 78px of timeframe row, stats
  and padding), with its facts/button cluster anchored to the bottom, so the two cards line up. A tall ticket
  (TP/SL open) still extends below without stretching the chart.

## Trimmed from CLAUDE.md, 2027-01-01: the retired stage, badge and verdict system

Moved here word for word when CLAUDE.md was split into `.claude/rules/`. The code these describe is gone (borst 2026-12-23, `docs/research/open-testing-2026-12-23.md`):
the stages, promotion locks, failing labels, badge bar, 30-trade judge and verdicts, the daily stage watcher, the timeline, the old /proof layout and the trade setup bar.
Nothing here is in force.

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
- **Each side on its own** (borst 2026-11-16, pipeline-if-then.md, `PIPELINE_RULES.sideMinEvents` 20 / `sidePct` 50): a
  two-sided read reaches EDGE only if each side with ≥ 20 oos main-card events also beats ≥ 50% of its own random replays;
  `next` names the trailing side. Added after the engine review found level_reclaim / oi_div_reversal_4h reached PAPER on
  their longs while their shorts trailed random shorts (13% / 24%). No served stage moved.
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
- **Desktop terminal:** superseded by the Lab's three modes above; the old dock design is in docs/history.md.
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
- **Read pipeline** (`docs/research/read-pipeline.md`, `app/lib/readPipeline.mjs`): REGISTERED → LEAD → EDGE → TRADEABLE →
  PAPER. **Nothing retires** (borst 2026-11-20, pipeline-if-then.md "Reads no longer retire"): the 100-event check
  (`failEvents`) is a `failing` label on the served row, set each build, never final; a failing read can't pass LEAD
  and never wears CLEARED. Archive = by hand only (`ARCHIVED_READS`, empty). **Stage bars FROZEN** (borst signed in session 2026-11-28,
  `docs/research/pipeline-bars-freeze.md`, text above Results sha256-pinned by `app/lib/pipelineBarsFreeze.test.mjs`, which
  also pins `PIPELINE_RULES`, `PAPER_MIN_TRADES`, `BADGE_BAR` runs / beatPct / minUsable / feeBps and `LOCK_RULE`): a
  changed bar = a new dated page signed on its own + the test pointed at it, never an edit.
  **Badge bar v2** (`docs/research/badge-bar-v2.md`, SIGNED by borst in session
  2026-11-20 at 90%, pinned above Results by `app/lib/badgeBar.test.mjs`; BUILT 2026-11-20): a recorded paper
  PASS earns CLEARED only if its 30 trades beat ≥ 90% of 300 matched random entries (same coin, side, window, graded
  exit, fees; stored once at judgment); live-plan signing needs CLEARED under it. Rules `app/lib/badgeBar.mjs` (`BADGE_BAR`
  numbers pinned to the page by `badgeBarRules.test.mjs`, `randomVerdict`, `beatsRandom`, `badgeLine`); replays
  `workers/nexus-lab-api/badgeReplays.mjs` (`randomEntryCheck`: mulberry32 20261120, entry hour uniform over record start →
  30th exit, the backtest's own `exitLevelsAt`/`openPosition`/`stepExit` on `candle:hist`, 2.5 bps each side, no funding on
  either side; judged side = `exactPriceNetBps` = move − fees; ≤ 10 redraws, < 250 usable = UNREAD; ~130 ms). The hourly
  judge stores it as `randomCheck` inside `pjudge:{axis}` with a PASS only, once. The judge's KV reads are strict (2026-12-17, #719): an unreadable `pjudge` / `pfundwait` skips that read for the hour (never re-judged over); an unreadable candle tape HOLDS the PASS (never stored UNREAD), noted in LAB_STORE `pbadgewait:{axis}` (house runs only) and listed + alerted once by the owner digest after two held runs (`badgeHoldItems`). `isCleared` (signalCard.mjs) requires
  it; `planSignRefusal` refuses `not_cleared`; the digest lists no live steps; the paper page + board row print
  `badgeLine` ("Didn't beat random entries on the same coins and side (N% of 300)").
- (from "New-wallet setup, cold-phone audit fixes", 2026-12-19) (3) `AccountSetupBar.tsx` tops the
  Trade page (rules `app/lib/accountSetupBar.mjs`): a connected wallet that can't trade gets its state in words + ONE
  step from Orderly's status: Create account (NotSignedIn) → Enable trading (SignedIn / DisabledTrading) → Deposit
  (EnableTrading AND USDC holding READ as 0; unread never counts). Opens Orderly's dialogs by registered id.

Headings of the old file, for the code comments that cite them: What this is · Open testing · Money map + revenue · Hosted AI · Stack · Deployment · Cloudflare Workers · Agent · Backtest + replay · Signal engine — the scoreboard · Calls · Signatures + auth · Locks · Leaderboard integrity · Engagement surfaces · Phone alerts + Android · Spot, swap, cross-chain · x402 patterns · Orderly data limits · Wallet X-Ray · Token + tokenomics · Farcaster mini app — PARKED · Perp page · Session & CI Polling · Testing + checks · Build + mobile load · Conventions · Brand + voice · Funnel instrumentation · Monitoring, backups, crash counts, support links · Settled — don't re-raise · /proof strategies are open for Assisted and Live.

## 2027-01-01 · CLAUDE.md split into rules files, and a faster test run

- CLAUDE.md had grown to 3,407 lines (177,766 tokens, read at the start of every session). It is 145 lines now; the rest moved word for
  word into 35 files under `.claude/rules/`, each loading only when a file it covers is opened. What described deleted code is the section above.
- Removed: `docs/SKILL.md` (an older copy of `nexus-trading-labs/SKILL.md`), `docs/skill-agent-additions.md` (applied), `docs/x402-nexus-plan.md` (shipped another way).
- Tests: the waits in the exec harnesses were `setTimeout(f, 0)`, which Node rounds up to 1 ms (36 s of sleep in `liveExecution.test.mjs` alone): now
  `tools/testkit/noWaits.mjs`. With the retry jitter seeded, old and new send the same 48,436 requests byte for byte. `settlementReliability` and
  `storageReliability` keep their real waits: the first tests KV's one-write-a-second rule on the real clock.

### 2027-01-01 · CI: docs-only merges, cached installs, two guard hooks
- borst asked for it after #1205: no deploy for docs-only merges, the 360px job skipped on them, cached installs, a 200-line test on CLAUDE.md, and the live-money and merge guards as Claude Code hooks that fail closed.
- Why `node_modules` is cached and not Yarn's download folder: in three deploy logs the fetch step took 16 to 20 s and linking plus building the packages took the rest of a 63 to 130 s install.
- Why the 360px skip is a job condition: borst is turning on required checks for `main`, and a workflow that is filtered out never reports, so the PR would wait on it for ever.
- Why the deploy still installs fresh: a restored `node_modules` isn't checked against yarn.lock, and the deploy is what ships.
- Held until after the paper launches settle (Tuesday 2027-01-05, borst): the carry engine's `structuredClone` of its whole state each step (`carryPaper.mjs`), and `yarn check:workers` (38 old errors, not in CI).
- Same PR, a test bug #1205 brought in: `noWaits` made a KILL's 40 lock tries (one a second, `takeOver`) take no time, so on a busy CPU it gave up before the other tick finished, and "KILL while another tick is placing an entry"
  failed 1 run in 15. That wait now takes a real 5 ms in the test (`poll`): 0 failures in 105 runs under the same load. The worker was never at fault.
- Also: both style baselines are empty (the 22 buttons were the removed `/mini` page's, the one colour was unused), and the five store screenshots have one copy, in `marketing/play-store/`.
