---
paths:
  - "app/lib/{sealedReads,sealedFire,readHouseCall,ruleCheck}.*"
  - "workers/nexus-lab-api/{routes-sealed,readHouseCaller,houseBoard,routes-rulecheck}*.mjs"
---

# Sealed signals and house callers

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
  `enabled` on `/signals/house` and `/signals/catalyst-house`, never by a quiet run. While off, both answer `skipped` with no preview and read no market. `POST /signals/house` with
  `HOUSE_SIGNALS_ADMIN` still posts by hand regardless. Keep `HOUSE_CALLER_ADDRESS` set (the dedupe reads it). On again
  only for a read that clears.
  **CLEARED-read house caller** (borst 2026-11-27, `workers/nexus-lab-api/readHouseCaller.mjs`, rules `app/lib/readHouseCall.mjs`):
  **no read is wired since 2027-01-01** (`READ_HOUSE_READS` is empty; btc_lead_lag came off with the sold list). Built for a read posting from its OWN wallet `HOUSE_READ_CALLER_ADDRESS` (0x65eC…C0C8, wrangler.toml; key held by borst, never used
  here: calls are sealed server-side). With nothing wired the cron starts no run (`readHouseRunDue`). A wired read stays OFF until it is switched live: every run (minutes 8/23/38/58) re-reads the paid
  feed's gate (`soldReadGate`); refused = nothing read or posted. Graded contract (1.2× H4 ATR, 1.5R, 168h), one call per
  event, 24h per coin + side, ids `houseread-…` (callDedupe proof). Left out of pulse + weekly counts. Status `GET
  /signals/read-house` (never signals). house-1 (`0x76A2…B17B`) and HOUSE_CALLER_ADDRESS untouched.
