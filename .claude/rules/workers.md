---
paths:
  - "workers/**"
  - "bankr-x402/**"
  - "app/lib/fourHourBars.*"
  - "workers/nexus-lab-api/{edgeJsonCache,kvList,lock,marketFunding,polymarketGamma,strictRead}.*"
---

# Every worker: storage, locks, failures, Orderly limits

- **nexus-lab-api** (`workers/nexus-lab-api`) → `og.nexustradinglabs.com` = `AGENT_API`. Crons: `17 * * * *` hourly jobs, `53 * * * *` the scoreboard rebuild alone,
  `0 */12`, and `* * * * *` = the minute grader + (every 5th minute) agent push alerts; it returns before the hourly jobs. Its `*.workers.dev` is NOT
  routed (404/1042): always use the custom domain. `GET /agent/:a` returns `state` wholesale.
  **Edge cache + CORS** (2026-12-22, `edgeFetch.mjs` + `edgeJsonCache.mjs`, tested): one stored copy answers every origin, so
  it carries no caller's header: a route's own `*` is kept, anything else is worked out per request + `Vary: Origin` (the
  landing and the app share a browser cache). Reads the landing draws (`/calls/pulse`, `/signals/story`) answer `*`;
  `story.bots` {total, open, unread} is the bot count: never hardcode it.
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
- **KV list() returns ≤ 1000 keys a page:** every `lab:*` reader in lab-api (grader passes, /feed, leaderboard, theses
  boards, call dedupe, the Holders Room) goes through `workers/nexus-lab-api/kvList.mjs listAllKeys` (2026-11-27;
  `kvList.test.mjs` fails on a single-page `list({ prefix: "lab:" })`).
- KV: brain/exec/lab-api agent routes share `NEXUS_AGENT` = `c3c0582ec71c4d049d0795872f39f033`; lab data = `LAB_STORE`.
  Agent keys: `agent:users|config|key|state|signal|pending|kill:{addr}`.
- `NexusLock` Durable Object (`lock.mjs`, binding `NEXUS_LOCK`, migration `v1-nexus-lock`). `withLock` /
  `lockFor`; busy → `LockBusy`, unreachable → `LockError` (paid paths stop before money moves). Keys in `LOCK_KEYS`:
  payment-tx redeem, sim credits, sim daily cap, thesis registration, arena operators, hosted-AI counter.
- A new read-modify-write on money or a capped budget takes a lease. Tests run each race unlocked (both win) and
  locked (one wins) in `lock.test.mjs`.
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
- **lab-api route inventory** (borst 2026-12-06, before index.js is split one area per PR, read-only public routes first,
  money + auth last): `tools/routes/routeInventory.mjs` pins every route condition line (`parts[N] === "…"`) across the
  worker's source files in `tools/routes/routeInventory.json` and checks every exported `handle*` is called from another
  file (`routeInventory.test.mjs`). A pure move passes; a dropped or rewritten route fails until
  `node tools/routes/routeInventory.mjs --write` on purpose.
