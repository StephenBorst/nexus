# Android app — the runbook

The Android app is the live site (trade.nexustradinglabs.com) packaged for Google Play as a
Trusted Web Activity: Chrome runs the site full-screen, with no browser bar. Every deploy updates the
app; there is no second codebase. Phone alerts are Web Push (`workers/nexus-lab-api/push.mjs`).

## Status
- [x] Push alerts built, shipped dark (PR "Phone alerts…"). Off until step 1.
- [x] Manifest: brand background `#0a0a0b`, maskable icon (`public/icon-maskable-512.png`).
- [x] 1. Push key set (borst, 2026-10-11). Live-tested: Send test landed on borst's Android phone (Chrome).
- [x] 2. D-U-N-S number + Play Console organization account (borst, 2026-10-14). Package registered: `com.nexustradinglabs.nexus`.
- [x] 3. Android package from PWABuilder (borst, 2026-10-14). First .aab rolled out on internal testing.
- [x] 4. `public/.well-known/assetlinks.json` with both fingerprints (2026-10-14: app signing `DD:F5:…:C7:62`, upload `72:4C:…:02:4C`)
- [x] 5a. Privacy policy page `nexustradinglabs.com/privacy` (nexus-landing PR #14)
- [x] 5b. Store listing copy + graphics: `marketing/play-store/` (icon, feature graphic, 5 phone screenshots, listing.md)
- [x] 5c. Data safety form + store listing saved (borst, 2026-10-14).
- [x] 5d. **LIVE on Google Play (2026-10-20):** production v1.0.0 approved and published, rollout 100%, listing public, org verification complete. Nothing pending on the Play side.
- [ ] 6. Solana dApp Store (assets + copy ready: `marketing/solana-dapp-store/`; steps below)

## 1. Turn push on (5 minutes, once)
In VS Code's terminal (PowerShell), from the repo:

```
cd workers/nexus-lab-api
node ../../tools/push/vapid-keys.mjs | npx wrangler secret put VAPID_PRIVATE_JWK
```

The key goes straight from the script into Cloudflare. It is never shown and never pasted.
**Run it once.** A second run makes a new key, and every device already signed up stops getting
alerts until it switches them off and on.

Check: `https://og.nexustradinglabs.com/push/config` should read `"enabled":true`. Then, in the app:
bell → PHONE ALERTS → Turn on → Send test. The test should land on the device within seconds.

## 2. Google Play account (lead time: the D-U-N-S number)
- Get the LLC's D-U-N-S number (free from Dun & Bradstreet; Play Console links to the lookup). A new
  one can take a couple of weeks.
- Play Console → create an **Organization** account under the LLC ($25 once). Organization accounts
  skip the 12-testers-for-14-days rule that new personal accounts have.

## 3. Build the Android package (PWABuilder, ~15 minutes)
1. Go to pwabuilder.com, enter `https://trade.nexustradinglabs.com`, Package for stores → Android.
2. Options (change only these):
   - Package ID: `com.nexustradinglabs.nexus` (permanent: it can never change after the first upload)
   - App name: `Nexus Trading Labs` · Launcher name: `Nexus`
   - Theme / background / nav bar colour: `#0a0a0b`
   - **Notification delegation: ON** (this is what routes push alerts into the app)
   - Signing key: **Create new**
3. Download the zip. It holds the `.aab` (what Play wants), a `.keystore` file and a text file with
   its passwords.
4. **The keystore + passwords are like a seed phrase.** Lose them and you can't ship updates under the
   same listing. Store them in your password manager and an offline backup. Never commit them, never
   paste them in chat.
5. Play Console → your app → Testing → Internal testing → upload the `.aab`.
6. Play Console → Setup → App integrity → **App signing**: copy the **SHA-256 certificate
   fingerprint** of the *App signing key* (Google's). Also open PWABuilder's `assetlinks.json` from
   the zip and copy its fingerprint (your upload key). Send both to Claude. They're public numbers,
   not secrets.

### Share sheet (added 2026-12-19)
The web manifest now has a `share_target` (share a post from X → Nexus → Import from X). An installed PWA
picks it up by itself. **The Play app does not:** a TWA reads its share target from the Android package,
built once. To get it into the Play app: rebuild in PWABuilder with the SAME package ID and the SAME
signing key from your backup (PWABuilder → "Use existing key"), check that its Share target setting
shows `/feed` with share_title / share_text / share_url, bump the version code, and upload as an update.
Without the existing key, don't upload: a new key can't update the listing.

## 4. Prove the site and the app belong together
Claude adds `public/.well-known/assetlinks.json` with both fingerprints
(`node tools/android/assetlinks.mjs <app-signing SHA-256> <upload SHA-256>`; `tools/android/assetlinks.test.mjs`
then fails CI if the file is malformed or lists fewer than two). Until it's live, the app opens
with a browser bar on top; after, it's full-screen. Check:
`https://trade.nexustradinglabs.com/.well-known/assetlinks.json`.

## 5. Store listing
- **Financial features declaration:** non-custodial. The app connects the user's own wallet; trades
  settle on Orderly Network; Nexus never holds keys or funds.
- Copy follows `marketing/VOICE.md`. No "proven edge", no returns language.
- Graphics: 512×512 icon, 1024×500 feature graphic, phone screenshots.
- If a reviewer treats it as an exchange that needs a licence, the fallback is to leave the US, EU and
  UK out of the Play listing first. The website stays open everywhere either way.

## How push works (for whoever touches it next)
- `public/push-sw.js`: shows pushes, opens the app on tap. Scope `/push/` (no pages), no fetch
  handler, no cache. `app/main.tsx` deletes every other service worker on load; never let it delete
  this one, and never give this one a fetch handler (the old caching worker broke wallet browsers).
- Bell → PHONE ALERTS (`app/components/PushAlertsPanel.tsx`, `app/lib/pushAlerts.ts`). Turning on needs
  the Lab signature the app already holds for a day; a device belongs to the wallet that signed last.
- Server: `/push/config|subscribe|topics|unsubscribe|test` (`routes-push.mjs`). Graded calls push from
  `appendNotification` (shared.mjs). Agent opens/closes: a 5-minute cron (`runAgentWatch`) that READS
  `agent:state` and writes only `push:agentseen:*`. The first look at a wallet records a baseline.
- Topics: calls (on), agent (on), social (off: comments, follows, copies, challenges).

## 6. Solana dApp Store (Seeker / Saga)
Same app, second store, its OWN package id: `com.nexustradinglabs.trade.twa` (PWABuilder's default for the site; the APK was built with it). A different id means the Play and dApp Store builds install side by side, and each store only ever updates its own. The id is permanent once published. What's different from Play:

- **It takes an APK, not an .aab.** PWABuilder's zip has both; upload the `.apk`.
- **It needs its own signing key.** Solana Mobile's rule: the dApp Store APK must be signed with a new key, not the
  one used for Google Play. Every later dApp Store update must use this same new key.
- **Publishing is onchain.** The publisher, the app and each release are NFTs minted from a Solana wallet you connect
  to the Publisher Portal. Keep about **0.2 SOL** in that wallet for minting and file storage. The portal also asks
  for identity/business verification (KYC/KYB) when you set up the publisher profile.
- One side effect of the second key: a phone that already has the Play version can't install the dApp Store version
  over it (and the reverse). Each user keeps whichever they installed first.

Steps:
1. **New package, new key.** pwabuilder.com → `https://trade.nexustradinglabs.com` → Android → Options: same as step 3
   (package `com.nexustradinglabs.trade.twa`, name, launcher name, `#0a0a0b` colours, notification delegation ON),
   **Signing key: Create new**. Download the zip.
2. **Save the new keystore + passwords** next to the Play one, clearly labelled "dApp Store". It's a second seed
   phrase: lose it and you can't update the dApp Store listing.
3. **Send Claude the new key's SHA-256** (from the zip's `assetlinks.json`, or `keytool -list -v -keystore <file>`).
   Claude adds it as a third fingerprint: `node tools/android/assetlinks.mjs <Play app-signing> <Play upload> <dApp Store>`.
   Without it the dApp Store build opens with Chrome's address bar on top. Public number, not a secret.
   **Done 2026-10-23:** dApp Store key `26:8E:…:F8:45` added (three fingerprints; `assetlinks.test.mjs` pins all three).
   **2026-11-05:** assetlinks carries one statement per package (`com.nexustradinglabs.nexus` + `com.nexustradinglabs.trade.twa`),
   same three keys on each (`ANDROID_PACKAGES` in `tools/android/assetlinks.mjs`).
4. **Publisher Portal** (publish.solanamobile.com): connect the Solana wallet, finish KYC/KYB, create the publisher,
   then the app (mints the App NFT).
5. **Listing:** everything is in `marketing/solana-dapp-store/` (icon, 1200×600 banner, 1200×1200 feature graphic,
   `listing.md` copy, privacy URL), except the five phone screenshots: both stores use the ones in `marketing/play-store/`.
6. **Release:** upload the `.apk` (the portal reads the package name from it), mint the Release NFT, submit for review.
7. Updates later: bump `versionCode`/`versionName`, sign with the dApp Store key, submit a new release.


## Alerts missing or showing the browser's name or icon
That means notification delegation is not happening on that phone. The shipped Play bundle
(v1.0.0, version code 2, checked 2026-12-29 from Play Console's signed universal APK) already
contains `DelegationService`, the `TRUSTED_WEB_ACTIVITY_SERVICE` intent, the small-icon metadata,
`NotificationPermissionRequestActivity`, and `POST_NOTIFICATIONS`, so a rebuild is not the first
fix. The live assetlinks file also names the Play package and its signing fingerprint.

Verified on Stephen's S24 Ultra on 2026-12-30: Brave was the default browser and Brave
notifications were blocked, so the first test never posted. After allowing Brave notifications, the
test arrived but Android recorded it under Brave's package. Switching the default browser to Chrome,
closing and reopening the Play build, and turning alerts on in Chrome's profile made the next test
post under Nexus Trading Labs (`com.nexustradinglabs.nexus`). Delegation works with Chrome hosting
the TWA. Brave is listed as supporting delegation in Android Browser Helper's table, but on this
phone it posted the alert itself.

Check the phone in this order:
1. Open the Play Store build (`com.nexustradinglabs.nexus`) once. If the dApp Store build
   (`com.nexustradinglabs.trade.twa`) is also installed, both claim the same origin and Chrome keeps
   one delegation app for that origin, so the build opened most recently can win. For a clean test,
   use only the Play build or open it last.
2. Android Settings, Apps: allow notifications for Nexus and for the browser hosting the TWA. A
   blocked host browser can stop the alert posting at all. Do not turn Chrome's site notifications
   off as a test: that can block the origin instead of proving delegation.
3. Make sure the TWA provider browser supports notification delegation. Chrome is verified here.
   Samsung Internet and Edge do not support it in Android Browser Helper's support table. Treat
   Brave as unproven for Nexus identity until a test posts under the Nexus package.
4. After switching the default browser, close Nexus completely and reopen it. The old browser's
   session and push subscription do not migrate. Connect the wallet if the new profile asks, turn
   alerts on, then Send test. Close Nexus, tap the notification, and confirm it is attributed to
   Nexus and lands in the app.

Still browser-branded after that: download the signed universal APK from Play Console's bundle
explorer and inspect its manifest for `DelegationService` before rebuilding. If a future bundle is
missing it, rebuild in PWABuilder with Notification delegation ON, the SAME package ID and signing
key, and a higher version code.

Taps: on Android the alerts worker only focuses a window running as the installed app, else it opens the link.

## Phone bottom nav and insets (2026-12-21)

The site is the app: the TWA is just Chrome around it, and this repo is web-only (there is no Android project here; PWABuilder
packages it). The phone (under 768px) gets a docked bottom nav, `app/components/PhoneBottomNav.tsx`. Its background is the canvas
(#0a0a0b, same as the manifest theme_color), and it pads `--nx-safe-bottom` (the only reader of `env(safe-area-inset-bottom)`),
so the same colour fills behind a 3-button or gesture bar when the window is edge-to-edge. In a Chrome-hosted TWA the system bar
normally sits outside the web viewport (inset 0) and the bar docks right above it.

Check on a device, in both 3-button and gesture navigation: no gray strip under the bar, and the last row of every page clears it.
If the system nav bar shows a gray scrim, set its colour to #0a0a0b in the PWABuilder package settings (Android: navigation bar
colour / contrast enforced) and rebuild. WindowInsetsCompat.Type.systemBars() and API 35/36 targeting live in that package, not here.

The shared bottom-offset contract (`--nx-nav-row`, `--nx-nav-reserve`, `--nx-nav-offset`, `--nx-page-bottom`) is documented at the end of
`app/styles/index.css`.
