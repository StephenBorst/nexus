---
paths:
  - "app/**/*.tsx"
  - "app/config/theme.ts"
  - "app/styles/**"
  - "marketing/**"
  - "docs/brand.md"
  - "app/components/ErrorBoundary.tsx"
  - "app/lib/{briefingHero,errorScreen,secondaryPages,sideWords,surfaceLadder,tapTargets}.*"
---

# UI: words, colour, type, mobile

Named below but no longer in the code (history only): `OnboardingModal.jsx`.

Read `docs/brand.md` and `marketing/VOICE.md` before any brand-facing work.

- **Words** (borst 2026-12-23, `tools/check-copy.mjs`, in CI + `yarn test`; wins over every older line here that quotes "graded" copy): on screens, cards,
  API notes and in the assistant, a call **settles** from public price ("closed calls", "result"), a read is **measured** ("not measured"), the exit is the
  **house exit**, a wallet has a **record**. No grade, verdict, judged, trustless, bots, CLEARED, TRADEABLE. Code names, wire fields and enums
  (`gradeCall`, `gradedOutcome`, `"GRADED"`, `fade_grade`) are unchanged. What must keep an old word (signed text, live-money refusals, the
  judgment records) is listed in that file with an exact count: it only shrinks. Some code reads copy back (`briefingHero.mjs`): grep before rewording.
- **Crash screen** (`app/components/ErrorBoundary.tsx`, the routes' `errorElement`, pinned by `app/lib/errorScreen.test.mjs`):
  "This page hit an error." + "A screen error moves no money", Reload / Go home / Copy error details, the stack folded,
  every line wrapping; the stale-chunk self-heal ("Updating Nexus…") is unchanged.
- **Mobile:** inline styles, so no media queries. Fixed-pixel `gridTemplateColumns` are the recurring clip: stack on
  mobile, or scroll dense rows (`overflowX:auto` + `minWidth`), or `flexShrink:0` columns. `useIsMobile()` is per
  component (a missing call white-screens the tab). Calendar cells use a fixed height.
- **The secondary pages on the ladder** (borst 2026-12-31, tested `secondaryPages.test.mjs`): X-Ray, Arena, Spot, Messages, Leaderboard and Vaults take their surfaces from the "secondary pages" block at the end of `app/styles/index.css` (never a sheet several lazy pages import: that is an empty chunk the bundle budget can't read), scoped to
  a class their own layout sets (`useRouteClass`), never a rule that can match Trade, the Lab or Feed. Small labels there and on /proof are fog `#a1a1aa`. Vaults' words are ours in all 17 languages
  (`public/locales/extend`): no yield, no "earn". Messages lights its own mail icon.
- **One market-count claim** (borst 2026-12-16, `tools/marketCount.test.mjs`): the hardcoded "140+ markets" lives in the store listings, `marketing/`, `public/llms.txt` and `OnboardingModal.jsx`, all pinned to `MARKET_COUNT_CLAIM`; the landing repo pins the same string in its own `tests/marketCount.test.mjs` (tests never touch the network). A bump = both repos in one sitting. The landing's `#stat-mkts` stays live from Orderly.
- **Tap targets** (borst 2026-11-21, `app/lib/tapTargets.test.mjs`): a trader's avatar AND name open their profile
  (`/feed/trader/:w`) on feed cards, Ranks rows (without toggling the row) and the call page (`ProfileLink` in
  feed/index.tsx: a real `<a>`, stopPropagation). A phone's horizontally scrolling chip row keeps `CHIP_SCROLL_GAP` (10)
  between chips and scrollbar (theme.ts; the Wire + news rows).
- **Lab + Feed surfaces = one ladder** (borst 2026-12-25, `SURFACE` in theme.ts, tested `surfaceLadder.test.mjs`): canvas `#050608` (app-wide since 2026-12-29,
  the landing's own; the TradingView panes and Orderly's own panels stay true neutral) = the page and every table
  and card on it (hairline, no fill) · recessed `#121417` = strips, wells, inputs · raised `#181b20` = sheets, pop-ups. Their files import `L as C`.
- A coin with no logo wears its first letter (`CoinLogo.tsx`), same box, so nothing moves.
- Black surfaces, bone type, **bone `#ededf0` is the accent mark** (card top rule, active nav/tab, PREDICTIVE chip).
  Don't re-open the accent. **Green/red = money, price and a trade's side.** Amber `SIGNAL.watch` = caution; `C.warn` = danger.
  A new colour gets a named job in theme.ts or isn't used. Not neon green.
- **Long = green, short = red, everywhere, no grey sides** (borst 2026-12-28; wins over every older line here that says sides are in ink; `docs/brand.md` rule 5,
  tested `sideWords.test.mjs`). `sideColor()` (theme.ts) or `<SideWords>` for a finished sentence, never a typed hex. Every side word: both sides of a picker (the pick = the bright
  pill), both counts and the share-link cards. Who pays the funding ("longs pay", "paying to stay long") is in ink everywhere (borst 2026-12-29, skipped in `sideParts`); the snapshot bar's "24 longs / 4 shorts" keep their colours. Only the WORD is coloured, never the button or card. A button that names a side is dark: green / red fail on bone.
  The colour follows the side NAMED: a green "Crowd over-long" beside a red "FADE SHORT" is right, don't "fix" it. Not sides: YES / NO, a news headline, what a person typed (notes,
  takes, comments), Ask Nexus's prose. Flow's two exit quadrants wear one colour, dot and whole name (`FlowWords`: amber / silver, 2026-12-29). /perp and /spot have their own (`MarketStripBar`, `LabPulseChip`, `PositionRiskLine` untouched).
- Ink ladder: bone → fog `#a1a1aa` → muted `#71717a` → faint `#52525b`; never text in a border tone.
- Type: IBM Plex Mono, Manrope. Atmosphere = silk light (gradients only, transform/opacity motion,
  reduced-motion still, text off the hairline).
- **No slogan** (borst 2026-12-22): the old three-part one is gone from code, metadata, store text and images, and nothing
  replaced it; `tools/noSlogan.test.mjs` fails if it returns. Say what the thing does: "30+ trading strategies, on paper, in public."
- Voice: a terminal that speaks. Short end-stopped lines, fact → rule → action, numbers over adjectives, no hype, no
  emoji in brand copy. Verifiability stated calmly, once. Never "proven" unless the scoreboard says so.
