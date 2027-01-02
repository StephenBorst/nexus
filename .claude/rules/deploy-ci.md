---
paths:
  - ".github/**"
  - ".claude/settings.json"
  - ".claude/hooks/**"
  - "tools/ci/**"
  - "package.json"
  - ".yarnrc.yml"
  - ".yarn/**"
  - "workers/*/wrangler.toml"
  - "public/config.js"
  - "public/_headers"
  - "tools/*.mjs"
  - "tools/viewport/**"
  - "tools/routes/**"
  - "app/lib/brokerId.*"
---

# Deploys, CI and checks

Named below but no longer in the code (history only): `.test.mjs`.

- **Yarn 4**: `yarn add`, never `npm install` at the root (a root `package-lock.json` breaks CI install). Workers use npm.
  `.yarn/cache` is not tracked (2026-12-22: 1,973 unused zips, 1.18 GB, removed): Yarn 4 keeps its cache in the user folder.
  Only `.yarn/patches` belongs in git.
- **Repos:** prod = `StephenBorst/nexus` (fork of Orderly's `nexus-4421`, which deploys only to GitHub Pages). The
  `dex.orderly.network` config UI writes to Orderly's fork, NOT prod: make every config change in `public/config.js`.
  Don't sync the two repos.
- **Broker id** (borst 2026-12-25, `app/lib/brokerId.mjs`, tested): Orderly ties an account to one broker for good when it's created. `getBrokerId()` is the
  one place the app decides it: `public/config.js`, else `nexus_trading`. Never `demo` (Orderly's test broker) outside a local dev server.
- **Live app** = Cloudflare Pages project `nexus-trading-lab` (`trade.nexustradinglabs.com`, `nexus-trading-lab.pages.dev`),
  NO Git connection: deployed only by `.github/workflows/deploy.yml` (push to main, or `workflow_dispatch` "Build &
  Deploy to Cloudflare Pages"). deploy.yml runs tests, builds, `wrangler pages deploy build/client`, and redeploys
  **nexus-agent-exec, nexus-lab-api, nexus-agent-brain, nexus-carry-engine** from committed source: commit worker
  changes (a var set only in the dashboard is overwritten by wrangler.toml; secrets persist). nexus-ledger-anchor
  ships with it too.
- `wrangler pages deploy` compiles `./functions` from the repo root (the call-permalink Function).
- **PR previews** (borst 2026-12-18; guardrails pinned by `tools/prPreview.test.mjs`): pr-checks.yml's "Preview deploy"
  job takes the Bundle budget job's build (same command as deploy.yml, an artifact kept 1 day) and runs `wrangler pages
  deploy --branch=pr-<n>` → `https://pr-<n>.nexus-trading-lab.pages.dev` + ONE sticky PR comment (marker
  `<!-- nexus-pr-preview -->`) edited on each push. Same-repo PRs only (forks get no preview and no token); never
  `--branch=main`, never a worker; nothing from the PR's title / branch reaches a shell; a failed preview never fails
  the PR. Token `CF_PAGES_PREVIEW_TOKEN` (Pages-only, if set) else `CF_API_TOKEN`. A new push cancels the PR's older
  checks run (`pr-checks-<n>`). `pr-preview-cleanup.yml` deletes the PR's PREVIEW deployments on close. A preview is
  the production backend and mainnet: real money. lab-api's CORS answers `https://*.nexus-trading-lab.pages.dev`
  (`originAllowed`, shared.mjs; the key proxies use the same rule); before this, any pages.dev page got the prod
  origin back and every board read failed. Branch URLs 404'd before because nothing ever deployed a non-main branch.
- "pages build and deployment" runs = GitHub's own Pages workflow, not Cloudflare (Settings → Pages → Source: None stops them).
- A deploy run failing in ~21s is almost always a `yarn install` flake.
- **Build memory** (2026-12-25, `tools/buildMemory.test.mjs`): the build needs ~5.9 GB of heap at its peak (rendering chunks), so every workflow and `yarn build` allow 8192. "Reached heap limit" = that
  limit, not the runner (16 GB + swap).
- **Deploys queue in commit order** (2026-12-04, `concurrency: deploy-production`, cancel-in-progress false;
  `tools/deployConcurrency.test.mjs`): a queued run waits; GitHub keeps only the newest pending one.
- **Docs-only changes** (borst 2027-01-01, one list: `tools/ci/docsOnly.mjs`, tested): a merge that touches only `docs/`, `.claude/` or a root `*.md` starts NO deploy (`paths-ignore`), and its PR
  skips the 360px job. The skip is a job `if`, never a workflow-level filter: a skipped job passes a required check, a skipped workflow leaves it Pending for ever. To deploy anyway: `workflow_dispatch`.
- **Package cache** (2027-01-01, `.github/actions/yarn-install`): PR checks restore a finished `node_modules` keyed on yarn.lock, package.json, .yarnrc.yml, the patches and the Node version; any change = a full
  install. `dependency-cache.yml` saves the shared copy from main. **deploy.yml never uses it** (test-pinned): what ships is installed fresh and checked against yarn.lock.
- **Claude Code hooks** (borst 2027-01-01, `.claude/settings.json`, tested in `tools/claudeHooks.test.mjs`): `live-money-guard.mjs` blocks an edit, a command or a commit that turns a live switch on (off is always allowed);
  `merge-guard.mjs` blocks a merge unless every check is green. Both fail closed. Blocked on a live switch = stop and tell borst: he changes that line himself on GitHub. Never work around or edit a guard to get through.
- **If Actions runs stop:** trigger a `workflow_dispatch` first. "Actions has been disabled for this user." = an
  account-level flag (GitHub support, not repo settings; Oct 17–22 2026). Any other message → repo Settings → Actions.
  While runs are blocked, hold merges. After a merge, check a run started (cloud sessions can't read Actions settings).
  A commit that never got a check suite rides the next real change; never an empty commit or a close/reopen.
- **nexus-landing** (`StephenBorst/nexus-landing`, `landing.nexustradinglabs.com`) = a Workers static-assets deploy
  (`wrangler.jsonc`, `npx wrangler deploy` from the root, never `pages deploy`); its own deploy.yml ships every push to
  main. `.assetsignore` must keep excluding `.git`. `llms.txt` is ONE file kept identical in `public/llms.txt` and the
  landing: edit both.
- Cloud sessions reach `og.nexustradinglabs.com`; they can't reach the app/landing domains, Orderly, Quotient, MiroShark,
  Nordstern/0x or GeckoTerminal. Read deploy results in the Action log.
- `node tools/run-tests.mjs` (= `yarn test`) runs every `*.test.mjs` under app/ tools/ workers/ and gates PRs and the
  deploy. Worker tests need `npm ci` in nexus-lab-api, nexus-agent-exec, nexus-carry-engine. Don't hand-roll a `find`
  (it picks up vendored node_modules tests).
- PR checks: `tsc --noEmit` (keep it at 0), lint (`tools/check-lint.mjs`, baseline 0: clickable divs use `role` +
  `tabIndex` + `pressKey()`, modals `useEscapeKey()`, caught errors `errText(e)`, ’ not ' in JSX copy), palette
  (`tools/check-palette.mjs`, worker-rendered pages too), worker names (`yarn check:workers`, 0: shipped files as Workers, tests as Node), text contrast (`tools/check-ink.mjs`), button style (`tools/check-ui.mjs`).
- Pure logic lives in `.mjs` modules the workers import, so tests cover deployed code. **Tests never touch the real
  network**: inject fetch.
- **360px viewport gate** (borst 2026-12-18, locks in the #734–#756 mobile sweep; own workflow `.github/workflows/viewport-360.yml`,
  rules `tools/viewport/viewportRules.mjs`, tested): the BUILT app at 360×800 in headless Chromium on /lab /proof /intel
  /perp (Simple; `/perp pro` = the same page with Pro picked) /token (Spot; /spot is not a route) /portfolio /feed fails on `scrollWidth > clientWidth` (after load and scrolled
  to the bottom; the widest offenders are named), any `pageerror`, or any console error not in `BENIGN_CONSOLE`. OFFLINE:
  every non-local request + WebSocket is aborted, so the pages render their unread states and CI never depends on Orderly
  / og. Allowlist = abort noise + TradingView's ignored `unload` listener; a new entry needs a stated reason. Playwright is
  global (no lockfile change). Local: `yarn build && NODE_PATH=$(npm root -g) node tools/viewport/viewport360.mjs [routes] [--shots dir]`.
