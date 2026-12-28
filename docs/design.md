# Nexus Design System — Top-of-Page Hero & Editorial Hierarchy

## Canonical Hero Anatomy
Flagship surfaces (`/feed`, `/proof`, `/lab`, `/intel`, `/portfolio`) follow a unified top-of-page editorial hierarchy:

1. **Uppercase Mono Eyebrow**: `TYPE.micro` (`fontFamily: MONO`, 9–10px, uppercase, letter-spacing `0.15em`–`0.20em`, tone: `C.text.muted` or `C.text.fog`).
2. **Display Headline**: `TYPE.hero` (`fontFamily: UI`, Manrope, 26px mobile / 36px desktop, 1.15 line-height, -0.02em letter-spacing, tone: `C.text.bright`). Typography is Manrope + IBM Plex Mono only; no serif anywhere (borst 2026-12-27).
3. **1-Line Muted Thesis**: `TYPE.body` or 13–14px (`fontFamily: UI`, Manrope, tone: `C.text.muted` / `C.text.fog`, line-height 1.5–1.55).
4. **Surface Content**: Primary KPI summary / feeds / interactive tab bar or data boards.

Monospace is strictly reserved for numbers, tickers, timestamps, addresses, and dense counters.

## Zero-Overflow Layout Rules
- All hero wrappers and page containers enforce `width: "100%"`, `overflowX: "clip"`, and `overflowWrap: "anywhere"`.
- Verified at 360px mobile viewports: no text blowouts, horizontal scroll traps, or clipped ascenders/descenders.
