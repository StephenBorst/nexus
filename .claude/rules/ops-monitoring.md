---
paths:
  - "workers/nexus-ledger-anchor/**"
  - "app/lib/{opsDigest,engineBeat,funnel,crash,siteLinks}*.mjs"
  - "tools/backup/**"
  - "docs/runbooks/**"
  - "workers/nexus-lab-api/{opsDigest,jobBeats,opsTriggers,funnel}*.mjs"
  - "app/components/FunnelTracker.tsx"
  - "workers/nexus-lab-api/routes-health.*"
---

# Ops: digest, monitor, heartbeats, funnel, backups

- **nexus-ledger-anchor**: hourly anchor + `runMonitor` (Telegram ops alerts: signer gas, ledger drift >6h, brain down
  >15 min via `ops:brain:heartbeat`, exec down >10 min, lab-api scheduler down >15 min via `ops:labapi:beat:m1`).
  `GET /monitor-now` + `/anchor-now` need header `x-anchor-token` = secret `ANCHOR_TRIGGER_TOKEN` (16+ characters, fail closed, `manualTrigger.mjs`); the worker
  has no public address (`workers_dev` + `preview_urls` false, no route; test-pinned).
- **lab-api job heartbeats** (2026-11-16, `workers/nexus-lab-api/jobBeats.mjs`): the minute grader (every 5th minute), on-chain
  watchdog, paper tape check, paper judge, scoreboard rebuild and (2026-12-13) the macro release log each stamp `ops:labapi:beat:{job}` (NEXUS_AGENT, one key per
  job) after a run that finished; the daily digest's "Background jobs" line names any late one (`jobsLine`, own limits); a job marked `alert` also alerts on the hourly run.
- **Alerts on alerts** (borst 2027-01-02, tested in `alertJobs.test.mjs`): `runOpsDigest` stamps `digest` LAST, and only when nothing is still owed to the owner (Telegram took it all). It can't report
  its own death: the ops monitor does (`BEATS` `digest`, 150 min). Unread claims cost a run its parity only; every unread source keeps its last known value in the state, never a blank.
  - Feeds strategies trade on, 180 min: `smart` (sm:hist), `liq` (liq:hist), `cvd` (cvd:hist AND spotcvd:hist). Each stamps itself only when more than half its coins got their hour (`mostFresh`); one coin
    missing is normal. OKX answering with nothing for most coins = no stamp. A coin that isn't on the smart board's list has no sm:hist row by design: never a failure.
  - A late job repeats every 3h (`REPEAT_MS` = the monitor's `REALERT_MS`), then "running again" once. State `lateJobs` = { id: when last said }; the old plain list loads as "said now". Never stamped = never late.
  - OKX liquidation hours (`liqGaps`, okxLiq.mjs): an alert when a coin's `lost` GROWS (a running total), a warning once a missing hour is 18h old (OKX keeps 24), each at most every 3h.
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
- **Owner-only job links** (borst 2026-12-22, `workers/nexus-lab-api/opsTriggers.mjs`, tested): `GET /signals/deliver-now`
  (dry run too), `GET /theses/grade-now` and `/smart/refresh` need header `x-admin-token` = secret `FUNNEL_ADMIN_TOKEN`
  (fail closed, asked before any route). The cron calls the jobs directly and never goes through them. A new "run it now"
  link goes in `OPS_TRIGGERS`.
- Observability logs on in every wrangler.toml. "Agents down" is usually idle by design (`direction:NONE`): check the
  exec Triggers → View events before declaring an outage; ~2 ms CPU ticks are normal.
- Five steps, first visit to first trade, each counted once per anonymous id: landing_cta_click, app_entry (/proof /lab /perp /token=spot),
  wallet_connected, orderly_key_enabled, first_order_submitted (perp | spot | agent_live). Rules, enums and rollup math: `app/lib/funnel.mjs`.
- Browser: `app/lib/funnelClient.mjs` (sendBeacon, fire-and-forget, honors DNT/GPC) + `app/components/FunnelTracker.tsx`. Perp orders ride the SDK's
  place_order_success event; spot is `reportSpotFill`; live-agent orders are reported by nexus-agent-exec (a hash of the wallet, never the address).
- lab-api: `POST /funnel/event` (own origins, bots dropped, 1 KB, per-IP budget), `GET /admin/funnel?days=14` (header x-admin-token = secret
  FUNNEL_ADMIN_TOKEN, fail closed). KV counters are sharded (8 keys, summed on read), approximate under concurrency; cohort rates can't pass 100%.
- Yesterday's funnel is a line in the daily owner digest. Landing clicks live in nexus-landing (`funnel.js`), a separate id space.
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
