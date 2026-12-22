# Cold phone first-load benchmark

Measures a cold mid-tier-phone load of the built app (`yarn build` → `build/client`): Playwright's Pixel 5, 4× CPU
slowdown, Slow 4G (Lighthouse mobile: 562.5 ms RTT, 1.44 Mbps down, 675 kbps up), cache off, median of N runs. Uses the
pre-installed Chromium + Playwright (never `playwright install`). Third-party hosts are aborted, so the numbers cover our
bundle only (a cloud session can't reach Orderly / og / Privy anyway).

```bash
# HTTP/1.1 (Chrome's 6-connections-per-host limit applies)
node tools/perf/phoneLoad/serve.mjs build/client 4173 &
# HTTP/2 over TLS, like Cloudflare Pages (needs a self-signed key.pem / cert.pem in CERT_DIR or the cwd)
openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 2 -subj "/CN=localhost"
node tools/perf/phoneLoad/serve-h2.mjs build/client 4443 &

NODE_PATH=$(npm root -g) node tools/perf/phoneLoad/trace.cjs https://localhost:4443 /,/lab,/proof 3
NODE_PATH=$(npm root -g) node tools/perf/phoneLoad/earlytap.cjs https://localhost:4443   # coin tap / Ask before overlays mount
```

Fields (ms from navigation start): `fcp` (the static boot screen), `lcp`, `appAt` (React replaced the boot screen, usually
with the wallet-connector spinner), `contentAt` (the ROUTE's own content: Orderly's order-entry button on Trade, the
Lab's tab row, `#proof-reads-table` on /proof). That is the number that matters. `jsBeforeContent` = JS bytes transferred
(gzip) before it. Phase 1 before/after: PR "Phone first load, Phase 1".

## Deferred wallet (Phase 2)

```bash
NODE_PATH=$(npm root -g) node tools/perf/phoneLoad/walletProbe.cjs https://localhost:4443 build/client
```

Cold loads of `/ /lab /proof /token` (wallet-stack chunks requested: 0 expected), a Connect tap on a cold Slow-4G load
(pill, swap, Privy's connect drawer; page errors + React warnings listed, screenshot `connect-drawer.png`), a failed
wallet download then the retry pill, and each boot signal (seeded returning-session keys, a `privy_oauth_*` return,
`VITE_LAZY_WALLET=false`) loading the stack at boot.

## Layout shift (CLS)

```bash
NODE_USE_ENV_PROXY=1 NODE_PATH=$(npm root -g) node tools/perf/phoneLoad/cls.mjs http://localhost:4173 \
  /perp/PERP_ETH_USDC,/proof --fixtures <dir>          # + --viewport 360x800 · --fresh · --down · --shots <dir>
```

Same phone and network, but with real public board data, recorded once into `--fixtures` and replayed, so before and after
see the same bytes; a page whose content never drew is an error, never a 0. Target ≤ 0.1. 2026-12-22, a returning visitor:
`/perp` 0.938 → 0.001, `/proof` 0.172 → 0.000 (desktop 1440 px: `/proof` 0.447 → 0.002).

### The CI gate

`clsGate.mjs` runs on every PR (workflow "Viewport 360", on the build that job already made; about two minutes). `/perp` and `/lab`
(phone, 820×1180 tablet, 1440×900 desktop) and `/proof` (phone, desktop) must stay under **0.05** (`clsRules.mjs`). Two loads that agree decide it; a third runs
only when they don't. A page that never drew, or a request that isn't in the recording, fails: neither is ever a 0.

```bash
yarn build && NODE_PATH=$(npm root -g) node tools/perf/phoneLoad/clsGate.mjs
```

It never touches the network: replies come from `clsFixtures.json.gz` (public GETs, no wallet), with the page's clock set
to when they were read.

- **A number over 0.05, with what moved under it:** the page jumps. Hold the space while it loads (`app/lib/labReserve.mjs`). Re-recording
  won't fix it.
- **"not in clsFixtures.json.gz":** the page reads a new or renamed endpoint. Re-record, run the gate, commit the file:

```bash
yarn build && NODE_USE_ENV_PROXY=1 NODE_PATH=$(npm root -g) node tools/perf/phoneLoad/clsGate.mjs --record
```

- **"… never drew":** a selector in `CONTENT` / `DESKTOP_CONTENT` (`clsRules.mjs`) was renamed, by us or by an Orderly SDK bump. Check the page really
  draws, then update it there.

If a read fails while recording, nothing is written. Never raise the budget to pass a PR.
