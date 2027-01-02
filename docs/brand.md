# The Nexus brand: Smoky Obsidian Mercury

Sovereign quantitative luxury: a cryptographic vault and proprietary trading infrastructure, not
retail crypto. Dense obsidian, liquid mercury, micro-precision telemetry. The test for every
surface: dense obsidian and liquid mercury, or retail crypto?

**Always**
- The master logo is exact and untouched: never redrawn, never sent through image generation, no invented logos. The mark is flat white, never metallic.
- No slogan: dark canvas plus mark / name only.
- No gold or bronze, no neon blue / purple, no grids, floating polygons or space horizons.
- Say "strategies", not "bot". AI Lab graphics show TESTING, never CLEARED / PROVED.

Exceptions to any rule below live in one place: [Exceptions](#exceptions).

## Surfaces

- **Cool obsidian / charcoal** (subtle cool undertone, never saturated navy or indigo). No green tint.
- Texture is physical: volcanic glass, fine-pebbled micro-grain, matte carbon, bead-blasted steel, machined slate.
- Canvas `#050608` (also previews, meta and manifests), surface `#141416`, panel `#0f0f11`, hairline borders `#232327` / `#33333a`. The material range of the direction is `#000000` to `#0A0D12`.
- The Lab and Feed use their own ladder (`SURFACE` in `theme.ts`): canvas `#050608` for the page and every table and card on it, recessed `#121417` for strips, wells and inputs, raised `#181b20` for whatever floats over the page. No grey box round a table.
- Telemetry detail: hair-thin 0.5px coordinate ticks, corner bracket notches, monospace data lines, subtle horizontal dividers.

## Type

- **Manrope** (600 for heroes) and **IBM Plex Mono**. No other family.
- Flat, pure white or bone: no gradient fills, bevels or drop shadows on letters.
- Headlines `#f4f4f5`, secondary `#a1a1aa`, labels `#71717a`, hints `#52525b`.
- Mono caps, wide-tracked, are for labels (eyebrows, table heads), never a button.
- Buttons use the UI face in sentence case. Build them from `app/components/ui` (`Button`, `Pill`, `Tabs`) or the global `.nx-btn` class.
- Headlines on preview images carry no trailing period.

## Colour

**Monochrome is the default.** Entry / stop / take-profit levels, counts, rates, scores, statuses
like ACTIVE, and agrees / against stances carry no colour.

| Colour | Value | Job |
|---|---|---|
| Bone | `#ededf0` (`C.brand`, `C.accent`, `--brand`) | The accent mark and buttons |
| Silver | `#B8BEC6` | The metallic secondary tone |
| Green | `#3ecf8e` | Money, price, long / buy / bull, LIVE status dots |
| Red | `#f7525f` | Money, price, short / sell / bear, the Kill switch |
| Soft amber | `#e0a458` (`SIGNAL.watch`) | Caution: watch this, experimental, a weak base rate, routine errors |
| Hard amber | `#fbbf24` (`C.warn`) | A live-money fault only (liquidation risk, daily-loss cap nearly spent) |

**Bone** marks things: the 3px rule across the top of every share card and link preview, the
active tab (top nav and Lab tabs), a section marker, the hairline on the PnL poster, a PREDICTIVE
chip. It is never body text. There is no teaching blue or indigo: a Coachmark wears bone and
silver. A rank is a silver scale (bone, silver, fog). The follow star is silver-white when
followed, a muted outline when not.

**Amber means caution, never the brand.**

**Green and red** (cited in code as "brand.md rule 5") are for:
- Realized and unrealized P&L, WIN / LOSS results and their R, W / L tallies, expectancy.
- Price moves (24h %, up / down ticks).
- Status dots that mean LIVE, including the footer Operational indicator. Every other dot is monochrome.
- Sides, everywhere: long / buy / bull is green, short / sell / bear is red.
- Emergency stop: red also marks **Kill**, the button and its confirm (text and border, on the dark pill), so it can't be mistaken for a neutral control. Nothing else destructive is red.

**How a side is worn** (code: `sideColor()` in `theme.ts`, `<SideWords>` for a finished sentence,
never a typed hex):
- No grey sides: every side word, label, pill and mark is coloured, chosen or not, leaning or not.
- Only the word that names the side is coloured ("Copy **LONG** SOL"), never the button, card or border.
- In a picker both sides wear their colour. The pick is the bright pill and heavier word; a merely suggested side has a dashed rim (never amber).
- The colour follows the side literally named: a green "Crowd over-long" beside a red "FADE SHORT" is right.
- A button that names a side is dark (`.nx-pill-silver`), never bone (green / red fail contrast on bone: 1.7:1 and 2.8:1).
- The final confirm that moves money (Confirm swap, Confirm & sign, Long / Short on Nexus) and the Buy / Long and Sell / Short sides on the trade page are green or red, as a guard against mis-taps. `<Button side="buy|sell">` is the only way to get it. Every other button is bone.
- Share-link cards follow the same word rule.

**Not a side, so neutral:** YES / NO, a price level, an outlet's own headline, anything a person
typed (notes, takes, comments), Ask Nexus prose, who pays the funding, and an "against" stance.
A conflict warning ("⚡ they disagree", "· SMART LONG") is a caution, not a stance, and stays amber.

## Motion

- **Liquid mercury ribbons and caustics live on the landing hero only.** Viscous silver-white, material luster and specular highlights, never laser beams or neon glow.
- **The app has no waves, ribbons or smoke.** Neither do share cards or link previews.

## Exceptions

| Where | Exception | Rule it bends |
|---|---|---|
| Flow | "Short covering" is bright ink (amber until 2026-12-31) and "Long liquidation" silver: dot and whole name, in the plot, summary, buckets and legend | Sides are green / red |
| Simple on `/perp` | The side's colour sits on the text of the selected Long / Short pill. The order button is `.nx-pill-silver` and names the order ("Confirm Long ETH · $250"); its words wear the side's colour while waiting for the second tap | Confirm buttons are filled green / red |
| Funding phrases ("longs pay 12%/yr", "shorts pay longs", "paying to stay long") | Ink everywhere; `sideParts` skips the whole phrase | Side words are coloured |
| Market snapshot bar | The "24 longs / 4 shorts" labels under it keep green and red: they name the bar's halves | None: listed so the funding rule is not applied to them |
| Landing hero | Mercury ribbons and caustics | No waves, ribbons or smoke |

## Reference

### Where it lives

| Surface | Source of truth |
|---|---|
| App UI (React) | `app/config/theme.ts` (`C`, incl. `C.brand` = bone; `SIGNAL.watch` = soft amber) |
| Orderly SDK pages (Markets, Trade, Portfolio) | `app/styles/theme.css` (`--oui-color-*`) |
| Share cards (thesis, identity, trader, Board, funding read, X-Ray) | `app/lib/brand.mjs` → `workers/nexus-lab-api/ogCards.mjs` + `routes-xrayshare.mjs` |
| Site link previews (`public/og-default-v4.png`, `public/og-lab-v4.png`, 1200×630) | `tools/brand/og_cards.py` |
| Brand asset library (banners, social kit, backgrounds) | `tools/brand/asset_library.py` → `brand-assets/` |
| PnL poster (`public/pnl/poster_bg_1.*`) | `tools/brand/previews.html` (render steps in `tools/brand/README.md`) |
| Landing | `nexus-landing/index.html` `:root` and the shared `nexus-landing/obsidian-mercury.css` |

### What enforces it

- `workers/nexus-lab-api/ogCards.test.mjs` renders every share card with fixtures and fails on
  (a) any colour not in `brand.mjs`, (b) a card whose 3px top rule isn't the bone brand mark, (c) green or red on
  a card that shows no money figure. It also pins `brand.mjs` to `theme.ts` value for value, and
  fails if the brand mark is ever set to the warning colour.
- `app/lib/sideWords.test.mjs` guards the side-colour rule.
- `tools/check-palette.mjs` (every PR) fails any new colour in `app/` that isn't a `theme.ts` token. It reads the pages the workers render too
  (every shipped file under `workers/`, no baseline), and fails hard amber there: a routine error wears soft amber.
- `node tools/check-ui.mjs` (PR check "Button style") fails a PR that adds a mono-styled `<button>` / `<a>`; none are left, so `tools/ui-baseline.json` is empty (2027-01-01): keep it that way.
- A new colour needs a named job in `theme.ts` first. A new share card goes through `brand.mjs` and gets a fixture in `ogCards.test.mjs`.

### Changing a preview image

Site cards render from `tools/brand/og_cards.py`; the asset library (banners, social kit,
backgrounds, campaign cards) from `tools/brand/asset_library.py`; the PnL poster from
`tools/brand/previews.html`. Edit the source, re-render, commit both. A changed link-preview
design takes a new `-vN` filename: X caches a preview by its URL, so a new image at the same URL
can keep showing the old card for days. Old card files (`og-v2.png`, `og-default-v3.png`,
`og-lab-v3.png`, `embed-mini.png`) stay shipped unreferenced so already-cached unfurls still
resolve; nothing may point at them again.

## Appendix: History

| Date | Decision |
|---|---|
| 2026-09-28 | The whole DEX wears the black landing brand: one rule for the app, share cards and link previews (borst, via Ember) |
| 2026-09-29 | Bone is the accent mark, after amber (reads as caution) and blue (everyone's colour) were each tried for a day |
| 2026-09-30 | Final money-moving confirms are green on a buy, red on a sell (borst via Ember) |
| 2026-12-23 | Simple on `/perp` keeps the side colour on pill text |
| 2026-12-25 | The Lab and Feed get their own surface ladder |
| 2026-12-27 | Direction named Smoky Obsidian Mercury. Libre Baskerville dropped. Footer Operational indicator stays green (monochrome made it unreadable) |
| 2026-12-28 | Sides are coloured everywhere, reversing "a side is not money" greying |
| 2026-12-29 | Funding phrases in ink. Flow: Short covering amber, Long liquidation silver |
| 2026-12-31 | Lab only: soft amber is retired for bright ink (`LAB_SIGNAL`); hard amber stays for live-money faults |
| 2026-12-29 | Ribbons on the landing hero only. LIVE status dots green, other dots monochrome. "Against" stance monochrome. Blacks described as cool obsidian / charcoal. Type families and silver moved into the main rules. Landing points to `obsidian-mercury.css` |
| 2026-12-31 | Kill (button and confirm) is red, as a safety cue (borst) |
