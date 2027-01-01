# Nexus × Bankr x402 — paid data APIs, priced in $NEXUS

Nexus's **unfakeable** trading data, sold pay-per-call to agents/apps via Bankr's
x402 cloud — priced in **$NEXUS**. Bankr hosts the endpoint + the entire payment
layer (402 → wallet signs → verify → settle); we just supply the handler + config.

**Why this matters:** gives $NEXUS its first **consumptive utility** (pay-to-use,
Howey-safe — demand from usage, not speculation) and is the deepest "build on
Bankr" integration. We sell the one thing no competitor can: data settled against
public price + anchored on-chain, raw record in public.

## Endpoints (tiered — premium = the alpha)

| Service | Data | Price | Why |
|---|---|---|---|
| `nexus-callers` | Verified-caller leaderboard (settled record, anchored) | 10,000 $NEXUS | Provably-real track records |
| `nexus-agents-live` | LIVE NOW open positions, uPnL from public price | 10,000 $NEXUS | Real-time, verifiable |
| `nexus-signals` | Funding + OI-divergence reads, with the scoreboard's live record attached | 50,000 $NEXUS | Board data, raw record in public; each response carries the read's live record |

Prices are in TOKEN units, not USD (Bankr resolves symbol/decimals from the
`tokenAddress` at deploy). ~$0.005 / $0.025 at current $NEXUS price — **tune them.**
$NEXUS = `0x3D958634ab725B627919EF8F2Ed59227309fDba3` (Base).

## Files
- `bankr.x402.json` — all three services (custom-token config).
- `nexus-callers.ts` · `nexus-agents-live.ts` · `nexus-signals.ts` — handlers.
  Each is a plain `Request → Response` that, after Bankr settles payment, fetches
  the corresponding `og.nexustradinglabs.com` endpoint and returns it.

## ⚠️ Honest label on `nexus-signals` (2026-09-25)
The record on 2026-09-25: our own scoreboard (`/intel/axis-backtest`, shown on /proof) scored the funding-fade
read this feed serves as NOISE in the raw record (n≈3,076, 31% hit, −0.21R). Those numbers are that day's, not today's: the record
moves, so the handler reads it live on every call and attaches it to the response (`grade`). Today's record is on
/proof. The listing no longer calls it "the edge". Plan: swap the feed to the settled-record
basis reads after the Oct-15 re-validation. **Redeploy to make it live:** `bankr x402 deploy nexus-signals`
(Bankr hosts the handler; pushing to GitHub does not update it).

## Live gate (built 2026-11-27, on the hand-set switch since 2026-12-23; no read is on the sold list since 2027-01-01)
`SOLD_READS` is empty: btc_lead_lag was losing on paper after costs, so it came off, and the feed is funding-fade with its live
record. The copy deployed at Bankr may still ask for btc_lead_lag; lab-api answers 404 `not_sold`, so it serves funding-fade too
and needs no redeploy to be safe. For a read on the list, `nexus-signals.ts` first asks lab-api `GET /signals/read/<read>` (`workers/nexus-lab-api/routes-readsignals.mjs`,
rules `app/lib/soldRead.mjs`). That route answers 403 `not_live` (no signals) unless the registry says `live: true` for the
read (`app/lib/readPipeline.mjs`, set by hand in a reviewed PR; false for every read, test-pinned). The handler serves
the read only on a 200 marked `cleared: true` (the field name the deployed handler checks; it means live) with its
record; anything else serves the funding-fade feed with its live record. The gate is re-read on every call.

Deploy: after the PR merges, `bankr x402 deploy nexus-signals` from the deployer wallet (a separate step). Check: pay
one call and see `read: "funding_fade"` with its live record from the scoreboard (nothing is on the sold list). The basis swap below stays
staged; don't run it.

## Oct-15 basis swap (STAGED — do not run before the verdict)
`nexus-signals-basis.ts` is the basis × CVD version of `nexus-signals`, pre-built. It is **not** in
`bankr.x402.json`, so nothing ships it today, and its data route (`GET /signals/basis`) answers 404
until the lab-api flag is set. Run the swap only if the Oct-15 re-validation holds basis × CVD:

1. lab-api: uncomment `BASIS_SIGNALS_LIVE = "true"` in `workers/nexus-lab-api/wrangler.toml`, merge
   (CI deploys). Check `curl https://og.nexustradinglabs.com/signals/basis` returns 12 rows.
2. Replace `nexus-signals.ts` with `nexus-signals-basis.ts` (same service name, so buyers' URL
   doesn't change) and update the `nexus-signals` description in `bankr.x402.json` to the basis read,
   keeping "Raw public record on /proof; each response carries the live record."
3. `bankr x402 deploy nexus-signals` from the deployer wallet, then pay one call and check the
   response carries `grade.axis: "basis_x_cvd"`.

If the read does NOT hold on Oct-15: leave all three untouched. The live feed keeps its live grade.

## Deploy — two paths

**A) CLI (uses these files):**
```bash
npm i -g @bankr/cli
bankr login
bankr x402 deploy nexus-callers
bankr x402 deploy nexus-signals
bankr x402 deploy nexus-agents-live
```
→ live at `https://x402.bankr.bot/<your-wallet>/<service>`. Settlement books to the
wallet in the URL — **point it at the treasury Safe** (`0x4Fe2…C733`).

**B) Chat-deploy (Bankr writes the handler):**
> "Deploy an x402 endpoint `nexus-signals` that fetches
> `https://og.nexustradinglabs.com/signals` and returns the JSON, priced at
> 50000 $NEXUS (`0x3D958634ab725B627919EF8F2Ed59227309fDba3`) per request on Base."

## Backing endpoints (live on lab-api)
- `GET /theses/leaderboard` — verified callers + merit ranks + `meritRank`.
- `GET /agents/live` — open positions, uPnL from public mark.
- `GET /signals` — funding + OI-divergence + confluence, **same `confluenceSignal()`
  engine as the autonomous agent** (tested in `workers/nexus-lab-api/logic.test.mjs`).

## Notes
- **Fees:** free tier 1,000 req/mo (0%), Pro 5%. Pilot fits free.
- **Free web vs paid API:** the web surfaces stay free for humans; x402 is the
  machine-consumable, pay-per-call rail for agents (and where you can later gate
  real-time/depth as the premium tier).
- **Handler signature** follows the docs' "plain Request → Response (+ ctx)" model;
  chat-deploy (B) sidesteps any CLI shape mismatch — keep these `.ts` as the spec.
