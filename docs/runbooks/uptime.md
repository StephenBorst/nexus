# Uptime and errors: what watches Nexus

## What runs by itself

| What | How often | Tells you |
|---|---|---|
| Ops monitor (`workers/nexus-ledger-anchor/monitor.mjs`) | every 10 minutes | Telegram alert when the brain, the order worker, lab-api's jobs, the owner alerts themselves, either carry book, the API or the app page is down. Repeats every 3 hours while it lasts, then says "back to normal". |
| Daily "Nexus ops" line | once a day | What was checked, what is off on purpose, what couldn't be read. **No line for a day = the monitor itself is down.** |
| Owner digest (`workers/nexus-lab-api/opsDigest.mjs`) | hourly alerts, digest daily from 15:00 UTC | Alert when a market a running strategy trades has not been read for 12 hours, or was delisted (once, and again when it is back). Alert when a background job or a data feed our strategies trade on stops (every 3 hours while it lasts, then "running again"), and when the OKX liquidation recorder is about to lose hours or lost some. Digest: late background jobs, yesterday's funnel, yesterday's crash screens. |
| `GET https://og.nexustradinglabs.com/health` | when asked | `200` = every job on time. `503` = something is late; the reply names it. |

## The one thing only you can set up (5 minutes, free)

Everything above runs inside Cloudflare. If Cloudflare, our domain or DNS goes down, it goes down too and nobody tells you.
An outside monitor closes that hole.

1. Open an account at an uptime service (UptimeRobot and Better Stack both have a free plan).
2. Add these three as HTTP monitors, checked every 5 minutes:
   - `https://trade.nexustradinglabs.com/lab`
   - `https://nexustradinglabs.com/`
   - `https://og.nexustradinglabs.com/health`
3. Send its alerts to your phone or email, **not only Telegram** (Telegram can be the thing that's down).

## When an alert arrives

1. Open `https://og.nexustradinglabs.com/health` on your phone. It names what is late.
2. Did a deploy just go out? GitHub → Actions. If the newest deploy lines up with the alert, revert that PR.
3. Cloudflare dashboard → Workers → the worker named in the alert → Logs.
4. **Order worker down and live agents running:** open positions aren't being managed. Each live one still has its
   backstop stop resting on Orderly (1.5× its stop distance), except DCA positions. Pause new live entries on `/ops/revenue`.
5. Status pages: cloudflarestatus.com and Orderly's own status page.

## Crash screens

**On since 2026-12-24**, after the privacy page named these counts. To switch it off, set `VITE_CRASH_COUNTS` in
`public/config.js` to `"false"` (and change the test that pins it).

When the app's crash screen shows, the browser sends which page, the error's type, and the file and line of our own code.
No message, URL, wallet or id is sent, and Do Not Track / Global Privacy Control turn it off (`app/lib/crashReport.mjs`).
The digest shows yesterday's total and the three most common. A crash right after a deploy usually means that deploy.
