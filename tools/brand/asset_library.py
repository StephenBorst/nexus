#!/usr/bin/env python3
"""Render the brand asset library (brand-assets/ + served public/brand banners).

Design: Smoky Obsidian Mercury. Full-bleed #050608, diagonal mercury sheen
(the og_cards.py heroLight geometry, scaled), flat white master mark
(public/logo-mark.png, never metallic, never redrawn), Manrope 600 headlines
with no trailing periods, IBM Plex Mono eyebrows, silver subcopy.
No waves, no grids, no smoke, no slogan, no graded/badge claims: the wave
backgrounds and period headlines this replaces were the retired system.

Usage: python3 tools/brand/asset_library.py   (needs Pillow, numpy, fontTools)
Fonts are converted from the repo's own public/fonts/*.woff2.
"""
import os

from PIL import Image, ImageDraw, ImageFont

from og_cards import _glow, font, BG, TITLE, SUB, BONE, BRIGHT

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
SILVER = (184, 190, 198)  # #B8BEC6
MUTED = (134, 140, 150)


def background(w, h, variant=0):
    """og_cards heroLight, scaled to any canvas; variant shifts the streak."""
    img = Image.new("RGBA", (w, h), BG + (255,))
    sx, sy = w / 1200, h / 630
    shift = (variant % 4 - 1.5) * 0.08
    _glow(img, (0.86 + shift) * w, 0.06 * h, 0.6 * w, 0.6 * h, 0, BONE,
          [(0, 0.07), (0.7, 0)])
    _glow(img, 300 * sx, 660 * sy, 1100 * sx, 170 * sy, -17, BONE,
          [(0, 0.05), (0.72, 0)])
    _glow(img, (930 + shift * 1200) * sx, 10 * sy, 1100 * sx, 230 * sy, -17,
          BONE, [(0, 0.085), (0.52, 0.025), (0.74, 0)])
    _glow(img, (960 + shift * 1200) * sx, 34 * sy, 760 * sx, 44 * sy, -16,
          BRIGHT, [(0, 0.2), (0.48, 0.055), (0.76, 0)])
    _glow(img, (940 + shift * 1200) * sx, 44 * sy, 440 * sx, 6.5 * sy, -17,
          BRIGHT, [(0, 0.34), (0.55, 0.06), (0.8, 0)])
    return img.convert("RGB")


def mark_img(height):
    logo = Image.open(os.path.join(ROOT, "public/logo-mark.png")).convert("RGBA")
    logo = logo.crop(logo.getbbox())
    width = round(height * logo.width / logo.height)
    return logo.resize((width, height), Image.LANCZOS)


def save(img, rel):
    path = os.path.join(ROOT, rel)
    img.save(path)
    print(rel, img.size)


def lockup(w, h, rel, variant=0, stacked=False):
    """Flat white master lockup: mark, hairline, name. Mark/name only."""
    img = background(w, h, variant)
    d = ImageDraw.Draw(img)
    name = "Nexus Trading Labs"
    size = int(min(w, h * 2.2) * 0.052) if not stacked else int(w * 0.058)
    f = ImageFont.truetype(font("Manrope", "SemiBold"), size)
    tw = d.textlength(name, font=f)
    if stacked:
        m = mark_img(int(h * 0.17))
        img.paste(m, ((w - m.width) // 2, int(h * 0.30)), m)
        d.text(((w - tw) / 2, h * 0.54), name, font=f, fill=TITLE)
    else:
        m = mark_img(int(size * 1.55))
        gap, rule_gap = int(size * 0.55), int(size * 0.55)
        total = m.width + gap + 1 + rule_gap + tw
        x = (w - total) / 2
        y = h / 2
        img.paste(m, (int(x), int(y - m.height / 2)), m)
        rx = x + m.width + gap
        d.line([(rx, y - m.height * 0.42), (rx, y + m.height * 0.42)],
               fill=(90, 96, 106), width=max(1, size // 28))
        d.text((rx + rule_gap, y), name, font=f, fill=TITLE, anchor="lm")
    save(img, rel)


def social(rel, eyebrow, headline, sub):
    w, h = 1600, 900
    img = background(w, h)
    d = ImageDraw.Draw(img)
    m = mark_img(96)
    img.paste(m, (110, 96), m)
    fe = ImageFont.truetype(font("IBMPlexMono", "Medium"), 30)
    x = 112  # tracked eyebrow, char by char (Pillow has no letter-spacing)
    for ch in eyebrow:
        d.text((x, 330), ch, font=fe, fill=MUTED)
        x += d.textlength(ch, font=fe) + 10
    fh = ImageFont.truetype(font("Manrope", "SemiBold"), 84)
    while d.textlength(headline, font=fh) > w - 220 and fh.size > 44:
        fh = ImageFont.truetype(font("Manrope", "SemiBold"), fh.size - 4)
    d.text((110, 400), headline, font=fh, fill=TITLE)
    fs = ImageFont.truetype(font("Manrope", "Medium"), 38)
    d.text((112, 530), sub, font=fs, fill=SILVER)
    save(img, rel)


def campaign(rel, headline, sub):
    w, h = 1600, 900
    img = background(w, h)
    d = ImageDraw.Draw(img)
    m = mark_img(150)
    img.paste(m, ((w - m.width) // 2, 250), m)
    fh = ImageFont.truetype(font("Manrope", "SemiBold"), 76)
    while d.textlength(headline, font=fh) > w - 200 and fh.size > 44:
        fh = ImageFont.truetype(font("Manrope", "SemiBold"), fh.size - 4)
    d.text((w / 2, 520), headline, font=fh, fill=TITLE, anchor="ma")
    fs = ImageFont.truetype(font("Manrope", "Medium"), 36)
    d.text((w / 2, 640), sub, font=fs, fill=SILVER, anchor="ma")
    save(img, rel)


def poster_preview(rel, eyebrow, symbol, direction, headline, sub, rows):
    """Preview of the in-app share poster (SharePoster.tsx), current copy."""
    w, h = 1200, 630
    img = Image.new("RGB", (w, h), BG)
    d = ImageDraw.Draw(img)
    side = (62, 207, 142) if direction == "LONG" else (247, 82, 95)
    mono = lambda s: ImageFont.truetype(font("IBMPlexMono", "Medium"), s)
    sans = lambda s: ImageFont.truetype(font("Manrope", "SemiBold"), s)
    d.text((60, 62), eyebrow, font=mono(17), fill=BONE)
    d.text((60, 118), symbol, font=mono(64), fill=TITLE)
    d.rounded_rectangle([62, 196, 62 + len(direction) * 20 + 60, 240], 6,
                        outline=side, width=2)
    d.text((84, 206), direction, font=mono(22), fill=side)
    d.text((60, 280), headline, font=mono(88), fill=side)
    d.text((60, 392), sub, font=mono(20), fill=MUTED)
    for i, (k, v) in enumerate(rows):
        x = 60 + (i % 2) * 250
        y = 452 + (i // 2) * 64
        d.text((x, y), k, font=mono(15), fill=MUTED)
        d.text((x, y + 26), v, font=mono(30), fill=TITLE)
    d.line([(830, 150), (830, 470)], fill=(90, 96, 106), width=2)
    d.text((1140, 210), "PERPS + SPOT", font=mono(15), fill=BONE, anchor="ra")
    for i, word in enumerate(["Nexus", "Trading", "Labs"]):
        d.text((1140, 250 + i * 62), word, font=sans(54),
               fill=TITLE if word != "Trading" else SILVER, anchor="ra")
    d.text((1140, 452), "Raw public record", font=mono(16), fill=SILVER,
           anchor="ra")
    d.line([(60, 560), (w - 60, 560)], fill=(35, 35, 39), width=1)
    d.text((60, 580), "RAW PUBLIC RECORD", font=mono(15), fill=BONE)
    d.text((1140, 580), "nexustradinglabs.com", font=mono(15), fill=MUTED,
           anchor="ra")
    save(img, rel)


if __name__ == "__main__":
    # Lockups: approved library, og folder, banners (served + library copies)
    for rel, w, h in [
        ("brand-assets/approved/og/nexus-og-1200x630.png", 1200, 630),
        ("brand-assets/og/landing-1200x630.png", 1200, 630),
        ("brand-assets/og/trade-1200x630.png", 1200, 630),
        ("brand-assets/1200 630.png", 1200, 630),
        ("brand-assets/approved/posts/nexus-x-post-1600x900.png", 1600, 900),
        ("brand-assets/approved/x-banner/nexus-x-banner-1500x500.png", 1500, 500),
        ("brand-assets/nexus-x-banner-1500x500.png", 1500, 500),
        ("public/brand/nexus-x-banner-1500x500.png", 1500, 500),
        ("brand-assets/banner.jpg", 1408, 736),
        ("brand-assets/banner og.jpg", 1408, 736),
        ("marketing/solana-dapp-store/feature-graphic-1200x1200.png", 1200, 1200),
    ]:
        lockup(w, h, rel)
    lockup(1080, 1080, "brand-assets/approved/square/nexus-square-1080x1080.png",
           stacked=True)
    # Backgrounds: sheen only, no waves, no text
    for i in range(1, 9):
        save(background(2560, 1440, variant=i),
             f"brand-assets/backgrounds/nexus_background_{i:02d}_2560x1440.png")
    # Social kit templates
    social("brand-assets/social-kit/announcement.png",
           "ANNOUNCEMENT", "Announcement", "Nexus Trading Labs")
    social("brand-assets/social-kit/milestone.png",
           "MILESTONE", "Milestone reached", "On the public record")
    social("brand-assets/social-kit/post-community.png",
           "COMMUNITY", "Bring your best call",
           "It settles like everyone else's")
    social("brand-assets/social-kit/post-delisting-notice.png",
           "NOTICE", "Delisting notice", "Manage positions accordingly")
    social("brand-assets/social-kit/post-fail-autopsy.png",
           "FAIL AUTOPSY", "This read failed. Here's why",
           "Full breakdown, nothing hidden")
    social("brand-assets/social-kit/post-market-note.png",
           "MARKET NOTE", "Market note", "What the tape is actually saying")
    social("brand-assets/social-kit/post-paper-first.png",
           "PAPER FIRST", "Paper first, raw record", "Wins and losses stay up")
    social("brand-assets/social-kit/post-product-update.png",
           "PRODUCT UPDATE", "Shipped", "What changed and why it matters")
    social("brand-assets/social-kit/post-scoreboard.png",
           "THE SCOREBOARD", "The scoreboard decides",
           "Raw numbers, wins and losses")
    social("brand-assets/social-kit/proof-02-publish-fails.png",
           "PROOF CAMPAIGN 02", "We publish the fails too",
           "Settled in public, win or lose")
    # Campaign cards
    campaign("brand-assets/campaigns/proof-campaigns/nexus-campaign-fail-1600x900.png",
             "We publish the fails too", "Settled in public, win or lose")
    campaign("brand-assets/campaigns/proof-campaigns/nexus-campaign-proof-1600x900.png",
             "Every call, on the record", "Settled from public price")
    # Share-poster previews, current poster copy
    poster_preview("brand-assets/shareposter_preview2.png", "AUTONOMOUS TRADE",
                   "SOL", "LONG", "+2.31%", "+$34.20 realized",
                   [("ENTRY", "$148.20"), ("EXIT", "$151.62"),
                    ("LEVERAGE", "5x"), ("EXIT REASON", "TP")])
    poster_preview("brand-assets/smart_poster.png", "SMART MONEY SIGNAL",
                   "HYPE", "SHORT", "SHORT", "12 smart-money traders agree",
                   [("SIZE", "$199,113,893"), ("CONSENSUS", "12 traders")])
