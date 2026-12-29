# The Nexus brand — Smoky Obsidian Mercury

Named direction (borst, 2026-12-27): **Smoky Obsidian Mercury** — Sovereign Quantitative
Luxury. A deliberate, high-stakes aesthetic that feels like multi-billion-dollar proprietary
trading infrastructure or an institutional cryptographic vault. It rejects the traps of both
Web3 and traditional fintech, relying on heavy, physical, elemental mechanics.

1. **Dense Obsidian foundation (#000000 to #0A0D12).** Not just dark mode: light-absorbing
   volcanic glass, fine-pebbled micro-grain, matte carbon, brushed graphite. Bead-blasted
   anodized steel, machined slate, obsidian stone. Physical, tactile weight.
2. **Liquid Mercury kinetic energy.** Viscous metallic silver-white light ribbons and caustics
   flowing like liquid mercury or molten platinum. Never laser beams, never neon glow. Material
   luster and specular highlights, kinetic without feeling cheap or sci-fi.
3. **Micro-precision telemetry.** Hair-thin 0.5px coordinate ticks, corner bracket notches,
   monospace data lines, subtle horizontal dividers. The Quant DNA anchoring the fluid mercury
   with rigid mathematical structure.
4. **Uncompromising flat typography.** Pure flat white geometric neo-grotesque with wide-tracked
   institutional monospace. No gradient fills, no bevels, no drop shadows on letters.

Anti-crypto thesis: no neon blue/purple, no glowing cyber grids, no floating polygons, no space
horizons. That screams retail speculation. Smoky Obsidian Mercury signals sovereignty,
permanence, and capital gravity: silent high-performance machinery, not a speculative play.

Standing rules: master logo exact and untouched, never redrawn or sent through image
generation. Slogan retired, no replacement, dark canvas plus mark/name only. No gold, no grids,
no invented logos. Say "strategies," not "bot." AI Lab graphics show TESTING, never
CLEARED/PROVED. Litmus test for every surface: dense obsidian and liquid mercury, not retail
crypto.

## The rule every surface follows

Decided 2026-09-28 (borst, via Ember): the whole DEX wears the black landing brand. One rule
for the app, every share card and every link preview.

## The rule

1. **Surfaces are black.** Canvas `#050608`, surface `#141416`, panel `#0f0f11`, hairline
   borders `#232327` / `#33333a`. Nothing tinted (no green-black, no blue-black).
   The Lab and the Feed use one ladder of their own (borst 2026-12-25, `SURFACE` in theme.ts): canvas
   `#050608` for the page and every table and card on it, recessed `#121417` for strips, wells and
   inputs, raised `#181b20` for whatever floats over the page. No grey box round a table.
2. **Type is bone.** Headlines `#f4f4f5`; secondary `#a1a1aa`; labels `#71717a`; hints `#52525b`.
3. **Bone is the accent mark: `#ededf0`, `C.brand` in the app and `--brand` on the landing** (the
   same value as `C.accent`). It marks things: the 3px rule across the top of every share card and
   link preview, the active tab (top nav and Lab tabs), a section marker, the hairline on the PnL
   poster, a PREDICTIVE chip. Decided 2026-09-29 (borst), after amber (reads as caution) and
   blue (everyone's colour) were each tried for a day. Buttons are bone too; the mark is never body text.
4. **Amber means caution, never the brand.** `#fbbf24` (`C.warn`) only for a live-money fault (liquidation
   risk, a daily-loss cap nearly spent); every routine caution and error is soft amber `#e0a458` (`SIGNAL.watch`) for "watch this / experimental": a WATCH label, a weak
   base rate. There is no teaching blue and no indigo: a Coachmark wears bone and silver.
   No gold or bronze: a rank is a silver scale (bone → silver → fog), and the follow star is silver-white
   when followed, a muted outline when not.
5. **Green `#3ecf8e` and red `#f7525f` mean money, price, a trade's side, and live status, nothing else:**
   - **a side, everywhere (borst 2026-12-28; it reverses the old "a side is not money" greying):** long / buy / bull = green,
     short / sell / bear = red. Reference: Simple on /perp's selected pill. Code: `sideColor()` in `theme.ts`, `<SideWords>` for a
     finished sentence, never a typed hex (`app/lib/sideWords.test.mjs`). How it is worn:
     - **no grey sides anywhere:** every long / buy / bull word, label, pill and mark is green, every short / sell / bear one red,
       chosen or not, leaning or not;
     - **who pays the funding is not a side, so it is in ink everywhere** (borst 2026-12-29): "longs pay 12%/yr", "shorts pay longs",
       "paying to stay long". `sideParts` skips the whole phrase. The "24 longs / 4 shorts" labels under Market snapshot's bar keep
       their colours: they name its green and red halves;
     - only the word that names the side is coloured ("Copy **LONG** SOL"), never the button, the card or its border;
     - a picker: both sides in their colour. The pick is the bright pill and the heavier word; a side a board only suggests has a
       dashed rim (never amber);
     - the colour follows the side literally named. "Crowd over-long" is green on the same card as a red "FADE SHORT": they
       name opposite sides, and that is right;
     - green / red fail contrast on a bone fill (1.7:1 and 2.8:1), so a button that names a side is dark (`.nx-pill-silver`), never bone;
     - share-link cards too (`workers/nexus-lab-api/ogCards.mjs`, the same word rule);
     - **not a side, so neutral:** YES / NO, a price level, an outlet's own headline, what a person typed (notes, takes, comments) and
       Ask Nexus's prose. Flow's two exit quadrants wear one colour for the dot and the whole name (short covering amber,
       long liquidation silver; borst 2026-12-29). An "against" or conflict warning keeps its amber;
   - the footer Operational indicator stays green (borst 2026-12-27): status colour is information, monochrome made it unreadable;
   - realized or unrealized P&L, a WIN / LOSS result and its R, a W / L tally, expectancy;
   - a price move (24h %, up/down ticks);
   - the Buy / Long and Sell / Short sides on the trade page.
   - the final confirm that moves money (Confirm swap, Confirm & sign, Long / Short on Nexus):
     green on a buy, red on a sell (decided 2026-09-30, borst via Ember). The colour is a
     safety check against a buy/sell mis-tap, not decoration. `<Button side="buy|sell">` in
     `app/components/ui` is the only way to get it. Every other button is bone.
     **Simple on /perp is the exception** (borst 2026-12-23): the side's colour sits on the TEXT of the selected
     Long / Short pill, and the button that places the order is `.nx-pill-silver` and names the order in words
     ("Confirm Long ETH · $250"). While it waits for the second tap those words wear the side's colour too.

   Everything else is monochrome: an entry / stop / take-profit
   level, a count, a rate, a score, a status like ACTIVE, a live dot, an "agrees / against" stance.

6. **Buttons speak in the UI face, sentence case.** Mono caps are for labels (eyebrows, table heads),
   never a button. Build buttons from `app/components/ui` (`Button`, `Pill`, `Tabs`) or the global
   `.nx-btn` class. `node tools/check-ui.mjs` (PR check "Button style") fails a PR that adds a
   mono-styled `<button>`/`<a>`; the few left are baselined in `tools/ui-baseline.json` (shrink only).

## Where it lives

| Surface | Source of truth |
|---|---|
| App UI (React) | `app/config/theme.ts` (`C`, incl. `C.brand` = bone; `SIGNAL.watch` = soft amber) |
| Orderly SDK pages (Markets, Trade, Portfolio) | `app/styles/theme.css` (`--oui-color-*`) |
| Share cards (thesis, identity, trader, Board, funding read, X-Ray) | `app/lib/brand.mjs` → `workers/nexus-lab-api/ogCards.mjs` + `routes-xrayshare.mjs` |
| Site link previews (`public/og-default-v4.png`, `public/og-lab-v4.png`, 1200×630) | `tools/brand/og_cards.py` |
| Brand asset library (banners, social kit, backgrounds) | `tools/brand/asset_library.py` → `brand-assets/` |
| PnL poster (`public/pnl/poster_bg_1.*`) | `tools/brand/previews.html` (render steps in `tools/brand/README.md`) |
| Landing | `nexus-landing/index.html` `:root` |

## What enforces it

- `workers/nexus-lab-api/ogCards.test.mjs` renders every share card with fixtures and fails on
  (a) any colour not in `brand.mjs`, (b) a card whose 3px top rule isn't the bone brand mark, (c) green or red on
  a card that shows no money figure. It also pins `brand.mjs` to `theme.ts` value for value, and
  fails if the brand mark is ever set to the warning colour.
- `tools/check-palette.mjs` (every PR) fails any new colour in `app/` that isn't a `theme.ts` token.
- A new colour needs a named job in `theme.ts` first. A new share card goes through `brand.mjs`
  and gets a fixture in `ogCards.test.mjs`.

## Changing a preview image

The site cards are renders of `tools/brand/og_cards.py`; the asset library (banners, social
kit, backgrounds, campaign cards) renders from `tools/brand/asset_library.py`; the PnL poster
renders from `tools/brand/previews.html`. Edit the source, re-render, commit both. A changed
link-preview design takes a new `-vN` filename — X caches a preview by its URL, so a new image
at the same URL can keep showing the old card for days. Old card files (`og-v2.png`,
`og-default-v3.png`, `og-lab-v3.png`, `embed-mini.png`) stay shipped unreferenced so
already-cached unfurls still resolve; nothing may point at them again.

Canvas for previews, meta and manifests is obsidian `#050608`; the mark is flat white, never
metallic or redrawn; silver is `#B8BEC6`; no waves, grids, smoke, gold, neon or gradient text;
headlines carry no trailing period. Typography is Manrope (600 for heroes) + IBM Plex Mono
only; Libre Baskerville was killed 2026-12-27 so every surface stays in the same machined
Smoky Obsidian Mercury system.
