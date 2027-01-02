---
paths:
  - "workers/nexus-carry-engine/**"
  - "app/pages/proof/CarrySleeve.tsx"
  - "tools/backtest/relvalue*.mjs"
---

# The carry engine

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
  **`stepPaper` shares old history with the state it was given** (2027-01-02, `ownCopy` in `carryPaper.mjs`; a deep copy was 82% of a replay). Writing in place on anything new = copy it there first;
  `carryCopy.test.mjs` freezes the input and pins every state of a 50-day replay. New pins only with a new `EPOCH`.
  **A paper fill costs 1.5 bps** (borst 2026-12-24, `PAPER_COST_BPS` = `CARRY_MAKER_BPS`: 0 maker fee + 1.5 assumed slippage; it used to earn 0.1). Change it
  only with a record reset. Never quote RV-v4's backtest return anywhere: it reads every rate as 8h and hasn't been re-run.
