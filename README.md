# Nexus Trading Labs

**The trading terminal that makes you a better trader.**

A non-custodial perpetuals trading terminal built on [Orderly Network](https://orderly.network), customized far beyond a stock DEX into a full **plan → automate → prove** workflow. The order book is the commodity; the edge on top is the product.

🔗 **Live:** [trade.nexustradinglabs.com](https://trade.nexustradinglabs.com) · [landing](https://nexustradinglabs.com) · [𝕏 @nexustradinglab](https://x.com/nexustradinglab)

---

## What it is

Most apps just let you trade. Nexus turns every position into a process:

- **🧪 The Lab (`/lab`)** — the flagship cockpit. Market intel, the live Wire, a macro calendar, an on-chain thesis engine, an autonomous agent, copy trades, an analytics + trade journal, and a holders room, in one terminal.
- **📰 The Wire** — one stream of what changed: news, the bell (paper trades, funding, momentum), every strategy's paper run, tracked wallets' moves, graded calls and what is scheduled in the next 12 hours. Read-only, 60 s cache (`app/pages/lab/TheWire.tsx`, `app/lib/wire.mjs`, `workers/nexus-lab-api/routes-wire.mjs`).
- **🗓 Macro calendar** — US macro releases (CPI, jobs, FOMC, GDP) and dated world-event markets, each a dated fact from a named source, plus the prints once they are out (`app/pages/lab/EventsCalendar.tsx`, `app/lib/eventsCalendar.mjs`, `app/lib/macroPrints.mjs`, `app/lib/officialCalendar.mjs`).
- **◎ Thesis Engine** — size every trade like a desk (position sizing, R:R, funding cost, live P&L) and publish it as a timestamped, on-chain call.
- **⬡ Autonomous Agent** — a funding-edge trading bot that runs 24/7 within hard guardrails. Risk-free **PAPER** mode → **ASSISTED** signals → **AUTONOMOUS** execution. Order-only keys that **cannot withdraw**, daily-loss cap, max-trades/day, one-tap kill switch, keys encrypted at rest.
- **🗂 Strategy Shelf** — every registered strategy with its stage, rule, paper win rate and what it still needs, and a **Clone to Paper** button on each. It reads the live scoreboard (`/intel/axis-backtest`), so the list is whatever is registered right now: 20 registered reads on 2026-12-07 (4 Lead, 1 Paper, 15 Registered), 19 of them running their own public paper agent. Cloning never trades live. Code: `app/pages/lab/StrategyShelf.tsx`, `app/lib/strategyShelf.mjs`.
- **◆ // NEXUS AI** — a copilot wired into the live terminal (market regime, your positions, your track record, the leaderboards). Free with your own key (client-side, never touches our servers) or hosted for PRO with selectable model tiers.
- **⛓ Verifiable track records** — human "calls" are graded against **public price** (first-touch TP vs SL, on 1-minute bars where available), agent trades against settled exchange orders. Every call page has a *Verify outcome* button that re-grades it from scratch on public Orderly candles. The ledgers are hash-chained, so anyone can recompute the roots. A Merkle-root anchor on Arbitrum is **optional tamper-evidence**: hourly anchoring is not funded and is currently paused (`ONCHAIN_ANCHOR_LIVE = "false"`), and the hash-chained ledger works without it.
- **✅ /proof** — the public scoreboard: strategies move Registered → Lead → Edge → Tradeable → Paper, and only one marked CLEARED has passed its bar. It also carries the graveyard of retired reads, the timeline, per-strategy paper runs (`/proof/paper/:axis`), the weekly scorecard and the carry sleeve.
- **✉ Social** — a live feed of real on-chain calls, one-click copy trades, and encrypted wallet-to-wallet DMs (XMTP).
- **🏦 Transparent treasury** — a public multisig you can watch on-chain; fees accumulate into a held $NEXUS war chest that funds retroactive, merit-graded Seasons.

**Nexus PRO** is a plain software subscription (USDC, or $NEXUS at a discount, or unlocked by holding) — no yield, no revenue share. **$NEXUS** is a community token: cosmetic perks and access only. Nothing in the app is financial advice.

---

## Architecture

```
React + Vite + TypeScript (Cloudflare Pages + Pages Functions)
        │  Orderly SDK · wagmi · XMTP
        ▼
Cloudflare Workers (5)
  ├─ nexus-lab-api        lab storage, agent control, payments, hash-chained ledgers,
  │                       call grading (1-minute grader), scoreboard, wire, events
  ├─ nexus-agent-brain    funding + OI confluence signals (cron)
  ├─ nexus-agent-exec     non-custodial position execution + monitoring (cron)
  ├─ nexus-carry-engine   sector-neutral funding-carry sleeve (paper only; live executor ships disarmed)
  └─ nexus-ledger-anchor  ops monitoring + the optional Merkle-root anchor job (anchoring paused)
        │
        ▼  (optional, paused)
NexusLedgerAnchor.sol (Arbitrum) — append-only on-chain ledger anchor
```

- **Frontend:** React + react-router, TypeScript, [Orderly SDK](https://github.com/OrderlyNetwork/js-sdk), wagmi, `@xmtp/browser-sdk`. 34 routes (`public/_redirects` rewrites each to the app; `app/lib/appRoutes.test.mjs` keeps it in step with the router). Deployed to Cloudflare Pages via GitHub Actions (wrangler direct-upload), one deploy at a time in commit order.
- **Pages Functions:** `functions/` serves per-route page meta, and call permalinks (`/feed/thesis/:wallet/:id`) answer 404 when the call doesn't exist.
- **Backend:** five Cloudflare Workers (KV + one Durable Object for payment leases), with pure money/trust logic extracted into tested modules (`node:test`).
- **x402:** `bankr-x402/` holds the Bankr-hosted paid signal endpoints.
- **On-chain:** a Solidity ledger-anchor contract on Arbitrum (optional, see above); the agent signs Orderly orders with ed25519 order-only keys.
- **CI:** every PR runs palette drift, button style and text-contrast checks, then all tests + `tsc` + the lint ratchet. Merging to `main` runs the tests again and deploys Pages and all five workers.

**Scale (2026-12-07):** 3,746 tests as of the last full CI run (PR #575), over `app/`, `tools/` and `workers/`. `app/lib` alone is about 420 files (pure modules and their tests). Run `yarn test` for the current number.

---

## Spot swaps (Uniswap)

Perps settle on Orderly; **spot** trades through an honest routing tier that ends at Uniswap:

- **In-app fill** via a Uniswap-v4-aware router (Fabric) when a route quotes — 10 bps, exact-amount approve.
- **Honest Uniswap deep-link** when no aggregator quotes the pool — we name the venue and never fake a Buy (`noroute` = disabled).

Fallback code:

- Uniswap deep-link builder — [`app/pages/token/Index.tsx:94-104`](app/pages/token/Index.tsx#L94-L104)
- Route state (`quote` / `deeplink` / `noroute`) — [`app/pages/token/Index.tsx:673-709`](app/pages/token/Index.tsx#L673-L709), render [`:1684-1709`](app/pages/token/Index.tsx#L1684-L1709)
- $NEXUS is a **Uniswap v4** pool (indexers miss it → resolved from GeckoTerminal, bought via the same path) — [`app/pages/token/data.ts:161-187`](app/pages/token/data.ts#L161-L187), [`app/components/BuyNexusButton.tsx`](app/components/BuyNexusButton.tsx)

See [`FEEDBACK.md`](FEEDBACK.md) for integration notes, including the v4-hook indexing gap.

**Flash bracket on a LONG Draft.** A LONG frozen thesis can execute as a one-tap **spot** order on [Definitive Flash](https://www.definitive.fi/flash-api): a BUY with the thesis's own frozen bracket attached — **TP = 1.5R, SL = 1.2× H4 ATR** — through a confirm-modal, client-signed (non-custodial) `quote → sign → submit` flow. The `FLASH_API_KEY` stays on our worker proxy (`/flash/quote`, `/flash/order`); SHORT theses stay on the Orderly perp book. Code: [`app/pages/lab/FlashBracketButton.tsx`](app/pages/lab/FlashBracketButton.tsx).

---

## Development

```sh
yarn install      # ⚠️ Yarn 4 — never npm install
yarn dev          # frontend dev server
yarn test         # every *.test.mjs in app/, tools/ and workers/ (node tools/run-tests.mjs)
node --test workers/<worker>/logic.test.mjs   # one worker's money/trust-path tests
```

Worker tests import their worker's deps: run `npm ci` in `workers/nexus-lab-api`, `workers/nexus-agent-exec` and `workers/nexus-carry-engine` first.

Workers deploy with `npx wrangler deploy` in each worker directory (CI does it on every merge to `main`).

---

## Stack

`TypeScript` · `React` · `Vite` · `Orderly Network SDK` · `wagmi` / `viem` · `XMTP` · `Cloudflare Workers + KV + Durable Objects + Pages` · `Solidity` (Arbitrum) · `Supabase`

---

Built on [Orderly Network](https://orderly.network). © Nexus Trading Labs LLC.
