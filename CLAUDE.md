# Nexus Trading Labs: project memory

What every session needs. Everything about one area lives in `.claude/rules/<area>.md` and loads by itself when you open
a file it covers. **Working without opening files (a plan, a question, a review)? Read the matching rules file first**: the
index is at the bottom. A code comment that says "CLAUDE.md, <section>" means the rules files now.

**Keep this file under 200 lines.** A new rule goes in its area's rules file, dated and short. Dated history goes at the end of
`docs/history.md` (search it before re-deriving anything), never here.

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

## Commands
```sh
corepack yarn install --immutable     # Yarn 4. Never `npm install` at the root (a root package-lock.json breaks CI)
for d in nexus-lab-api nexus-agent-exec nexus-carry-engine; do (cd workers/$d && npm ci); done   # worker deps, npm here
yarn test                             # every *.test.mjs, about 2 min. `node tools/run-tests.mjs --slowest 20` shows the slow files
node --test app/lib/readTable.test.mjs   # one file while you work
yarn tsc --noEmit                     # keep at 0 errors
yarn lint:check && yarn check:palette && yarn check:ui && yarn check:ink && yarn check:copy   # the other PR checks
yarn build                            # ~3 min, ~7 GB; then `node tools/perf/bundleBudget.mjs`
yarn build && NODE_PATH=$(npm root -g) node tools/viewport/viewport360.mjs   # the 360px gate, offline
```
CI (`.github/workflows/pr-checks.yml`, `viewport-360.yml`) runs all of these. Merging to main deploys the app and the workers.

## Map
- `app/` React + Vite + TypeScript, Orderly SDK. `app/pages/<route>`, `app/components`, `app/hooks`.
- `app/lib/*.mjs` pure rules, each with its `.test.mjs`. The workers import these same files, so a change here changes both.
- `workers/nexus-lab-api` the API (`og.nexustradinglabs.com`) and most cron jobs · `nexus-agent-brain` signals ·
  `nexus-agent-exec` places and closes orders · `nexus-carry-engine` paper carry · `nexus-ledger-anchor` ops monitor.
- `functions/` Cloudflare Pages Functions (page meta, share previews) · `tools/` checks, backtests, one-off jobs ·
  `bankr-x402/`, `nexus-trading-labs/` what Bankr hosts (the published skill).
- `docs/research/` signed strategy pages and studies · `docs/runbooks/` how-tos for borst · `docs/brand.md` the look.
- Storage: KV `NEXUS_AGENT` (agents, recorded series) and `LAB_STORE` (Lab data) · Supabase `agent_trades` · Durable Object `NexusLock`.

## Which rule wins
1. borst in this session, then the newest date. 2. Open testing (2026-12-23) beats every older line about stages, `failing`
labels, promotion locks, the 30-trade judge, verdicts, CLEARED and the badge bar: all retired, don't rebuild them under another
name. 3. `/proof` strategies may run Assisted and Live since 2026-12-29; older "paper only" lines about REGISTERED_READ and
Basis fade are out of date. Still no live: OI_DIV_4H, LEVEL_RECLAIM, the wide stop, fixed-risk sizing, `quiet_runner_*`,
`slow_trend_*`. 4. If a rule and the code disagree, trust the code and fix the rule.

## Never, without borst saying so in this session
- **Arm live money** (a hook blocks it: borst flips the switch himself on GitHub). `live` / `status` in `app/lib/readPipeline.mjs`, `GRADED_EXIT_LIVE_LIFT`, `CARRY_LIVE`, `TWAP_OPEN`: each is his
  own reviewed PR.
- **Rewrite the record.** Text above `## Results` on a signed page, `docs/research/pipeline-stages.json`, `app/lib/pipelineRecords.mjs`,
  fingerprints, `registeredAt`, house ids, ledger rows. A changed rule = a new strategy with a new name and date. Append, never edit.
- **Merge red or pending CI**, a PR that isn't yours, a `Pipeline watch:` PR, or anything that arms live money.
- **Put a wallet key, signature or token** in a URL, a log, a routine, a scheduled task, `appkv` or git.
- **Loosen a test, a guard or a bar to get green.** No skips, no shorter history, no smaller seeds, no higher budget.

## Gotchas that bite in every area
- **A failure is never data.** An unread source says "unread"; never 0, never "none", never an empty board cached as real.
- **KV has no compare-and-set.** A read-modify-write on money or a capped budget takes a `NexusLock` lease (`lock.mjs`).
- **KV `list()` returns 1000 keys a page:** use `listAllKeys` (`kvList.mjs`).
- **Orderly allows 10 requests a second per IP:** `mapLimit` + `orderlyGet`, never a bare `Promise.all` over markets. No 4h candles.
- **Funding periods differ by market** (8, 4 or 1 h): convert by the market's own, never assume 8.
- **Tests never touch the network** and cover the deployed code: inject fetch. In a test, swap real waits with
  `tools/testkit/noWaits.mjs` (not where the wait itself is what's tested).
- **One rule, one copy.** Brain, exec, grader and screens import the same `app/lib` file. Grep for it before writing another.
- **exec alone writes `agent:state`**; the brain only `agent:signal`; kill, stop and taps are requests exec carries out.
- **Don't-touch styling:** colours only from `app/config/theme.ts`; long = green, short = red; words pass `tools/check-copy.mjs`.
- **Some code reads screen copy back.** Grep before rewording.
- Local live checks: Node's fetch ignores HTTPS_PROXY here; use `NODE_USE_ENV_PROXY=1`.
- `git add` new files and check `git status` before trusting a local build (CI builds a clean checkout).
- Before building on a component, grep that something imports it.
- In cloud sessions don't `pkill` servers (it kills your shell). A build takes ~3 min and ~7 GB.

## Working with borst
- borst's local env is Windows PowerShell (use `;`, no `&&`).
- **Browser-first triage:** borst uses Brave. Before investigating "an embed/preview/wallet popup/fetch doesn't work",
  have him retry with Shields down or in clean Chrome, and check the server side (logs/curl). If the server served it,
  it's the client.
- **Commits** end with the attribution lines the harness reminder supplies (name the model that did the work; never
  hard-code one here). No model ids in commits, PRs or code.
- **Merge your own green PR** on `StephenBorst/nexus` and `StephenBorst/nexus-landing` (borst 2026-11-14) once CI is
  green on the head and it's mergeable. Hold and tell borst on: red/pending CI, a conflict, an unanswered review, a
  failing Claude Approvals check, a PR that isn't yours or is on another repo (BankrBot/skills), a `Pipeline watch:` PR
  you did not open as the watcher, or anything that arms live money. After a merge, check the deploy run started (a docs-only merge starts none; the
  landing ships on push to main via its own deploy.yml).
- **After opening a PR, stop** (the section below), unless borst asked you to watch it.

### Session and CI polling
- After opening a PR, stop immediately. Do not subscribe to GitHub PR notifications, poll CI, wait on deploys, or
  schedule check-in / wakeup tasks unless explicitly asked. The user will check CI and merge.

## Settled, don't re-raise
- Cold start / feed liveness is behind us. In-app EVM buy/sell is live and tested. The mini app is parked. Orderly Predict
  is skipped (2026-11-06).
- Focus = the engine and its signals. The engine has no proven edge yet: that's the #1 risk, and the failure mode is
  copy shipping ahead of the grade.
- The Oct-15 engine freeze is over. Engine work happens when borst asks for it.
- Positioning: the trading terminal that grades itself in public. The DEX is the commodity; the Lab, the grading and
  the social graph are the moat.
- **Farcaster mini app, PARKED.** `/mini` is parked (borst): don't work on it, audit it or pitch it until he says so. History has its gotchas (manifest
limits, EIP-712 verifyingContract: registration = the all-C sentinel, withdraw = `0x6F7a…D203` in the body).

## Rules index
| Working on | Read |
|---|---|
| `/proof`, paper run pages, the open board, studies, weekly card | `proof` |
| Registering, stopping or reading a strategy; overlap pairs | `strategies` |
| Batches 13 to 15, quiet_*, slow_trend_*, coil and lead-lag variants | `strategies-recent` |
| `axisbt`, the hourly rebuild, recorded history, basis reads | `scoreboard` |
| OKX, Hyperliquid and Orderly recorders (record only) | `recorders` |
| `docs/research`, studies, backtests, what was tested and closed | `research` |
| Paper ledger, parity, tape checks, yardsticks, wide stop | `paper-records` |
| exec, brain, kill, caps, live orders, entry safety | `agent-exec` |
| Agent modes, house exit contracts, fixed-risk sizing | `agent-modes` |
| The Agent tab, forks, dry run, skip log, taps | `agent-tab` |
| Any signature, session, trading key or owner check | `auth-sessions` |
| Live pause, live plans, the $10 preflight | `live-money` |
| The Bankr skill, paid data, trades from chat | `bankr-x402` |
| The assistant, hosted AI, its caps and tools | `ask-nexus` |
| Receivers, PRO gates, treasury, $NEXUS | `revenue-token` |
| Owner digest, alerts, heartbeats, funnel, crash counts, backups | `ops-monitoring` |
| Anything under `workers/`: caches, KV, locks, Orderly limits | `workers` |
| The carry sleeve | `carry-engine` |
| Workflows, deploys, previews, checks, landing repo | `deploy-ci` |
| First load, bundle budget, wallet on demand, layout shift | `load-performance` |
| Page titles, link previews, share cards | `page-meta-cards` |
| Publishing and grading calls, exit plans, ledgers | `calls` |
| Feed, X import, profiles, desks, Holders Room, copies | `feed-social` |
| Lab tabs and layout, the client feed, log, analytics | `lab-shell` |
| Every market, Flow map, snapshot, forecasts, `/intel`, `/markets` | `lab-boards` |
| The Wire, news, calendar, macro prints, regime, volume surges | `wire-macro` |
| Coin panel, pulse, bell, pushes, price and market alerts | `coin-panel-alerts` |
| Thesis Engine, Bracket Ticket, hand-off links, risk desk | `thesis-bracket` |
| `/perp` Simple and Pro, fees, wallet setup, price feed | `perp-trade` |
| `/token`: EVM and Solana swaps, Flash, cross-chain | `spot-swap` |
| `/analyze` and Smart Money | `xray-smart-money` |
| Sealed signals and house callers | `house-callers` |
| Any screen: words, colour, type, mobile layout | `ui-style` |
| Nav, dock, drawers, notices | `app-shell` |
| Android app, manifest, XMTP | `android-messages` |
