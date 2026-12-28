# Brand assets

Source-of-truth for Nexus brand + marketing images (not served — the app's live assets live in `public/`). Imported from the working `Pictures/nexus` library.

## Canonical

- **Logo:** `logo.webp` (primary) · `logo-secondary.webp` · `nexus logo.png`
- **Favicon / PWA icons:** `favicon.webp` · `icon-192.png` · `icon-512.png`
- **𝕏:** `nexus-x-avatar-400.png` · `nexus-x-banner-1500x500.png`
- **Banners / OG:** `banner.jpg` · `banner og.jpg` · `1200 630.png` (1200×630 OG)
- **PnL / share posters:** `nexus_poster_bg_1.png` / `.webp` · `pnl.PNG` · `smart_poster.png` · `shareposter_preview2.png`
- **Preview:** `preview.PNG`
- **Reference:** `orderly fee structure.PNG` · `smoky-obsidian-mercury-spec.webp` (brand spec sheet, 2026-12-27)

## Approved library (2026-12-19)

Production files, logo composited from the original source, never redrawn.
Concept boards and screenshots are previews only, never master assets.

- `approved/` — X banner 1500x500, avatar 400, post 1600x900, square 1080, OG 1200x630
- `campaigns/proof-campaigns/` — proof-led campaign cards
- `backgrounds/` — 8 black/silver backgrounds, no text or logos
- `og/` — landing and trade OG images, 1200x630
- `social-kit/` — post templates + 30-day calendar
- `source/official-logo/` — master logo, untouched

Rules: obsidian `#050608`, flat white master mark (never metallic, never redrawn),
silver `#B8BEC6`, Manrope 600 + IBM Plex Mono, diagonal mercury sheen. No waves,
grids, smoke, gold, neon or gradient text; headlines carry no trailing period;
strategies, never bots; raw public record, no graded/CLEARED/PROVED claims.
No tagline: the old one was retired on 2026-12-22.

Regenerate the library (lockups, banners, backgrounds, social kit, campaigns,
poster previews) with `python3 tools/brand/asset_library.py` — edit the copy
there, not the PNGs.
