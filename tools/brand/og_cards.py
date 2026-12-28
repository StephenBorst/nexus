#!/usr/bin/env python3
"""Render the trade OG/Twitter cards (1200x630) — source of truth for
public/og-default-v4.png and public/og-lab-v4.png.

Design: Smoky Obsidian Mercury. Full-bleed #050608, no inner frame, the
diagonal mercury sheen top-right matching the dynamic cards' heroLight
(workers/nexus-lab-api/ogCards.mjs), flat white master mark
(public/logo-mark.png), Manrope titles with no trailing periods, and an
IBM Plex Mono URL footer bottom-right (Stephen, 2026-12-28).
Bump the -vN filename on any copy/design change so X/Google re-fetch.

Usage: python3 tools/brand/og_cards.py   (needs Pillow, numpy, fontTools)
Fonts are converted from the repo's own public/fonts/*.woff2.
"""
import os
import tempfile

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
W, H = 1200, 630
BG = (5, 6, 8)  # #050608, full bleed
TITLE = (242, 243, 245)
SUB = (164, 171, 181)
FOOTER = (122, 128, 138)
BONE = (237, 237, 240)    # BRAND.bone — sheen light is opacity only
BRIGHT = (244, 244, 245)  # BRAND.bright


def font(family, weight):
    """Convert repo woff2 to a temp TTF Pillow can load."""
    from fontTools.ttLib import TTFont

    src = os.path.join(ROOT, "public/fonts", family, f"{family}-{weight}.woff2")
    f = TTFont(src)
    f.flavor = None
    tmp = os.path.join(tempfile.gettempdir(), f"{family}-{weight}.ttf")
    f.save(tmp)
    return tmp


def _glow(img, cx, cy, rx, ry, angle, color, stops):
    """One heroLight layer: a radial-gradient ellipse rotated `angle` degrees
    (SVG rotate, clockwise-positive in screen space; PIL rotates the other
    way, hence the sign flip). stops = [(offset, alpha), ...] like the SVG."""
    gw, gh = int(rx * 2), int(max(ry * 2, 2))
    yy, xx = np.mgrid[0:gh, 0:gw]
    r = np.sqrt(((xx - gw / 2) / rx) ** 2 + ((yy - gh / 2) / ry) ** 2)
    alpha = np.interp(r, [s[0] for s in stops], [s[1] for s in stops],
                      left=stops[0][1], right=0)
    layer = np.zeros((gh, gw, 4), dtype=np.uint8)
    layer[..., 0], layer[..., 1], layer[..., 2] = color
    layer[..., 3] = (alpha * 255).astype(np.uint8)
    glow = Image.fromarray(layer, "RGBA").rotate(
        -angle, resample=Image.BICUBIC, expand=True)
    img.alpha_composite(glow, (int(cx - glow.width / 2), int(cy - glow.height / 2)))


def background():
    img = Image.new("RGBA", (W, H), BG + (255,))
    # heroLight(), same geometry/stops as the dynamic cards: atmos wash,
    # low glow bottom-left, then the top-right streak (sheen, core, edge).
    _glow(img, 0.86 * W, 0.06 * H, 0.6 * W, 0.6 * H, 0, BONE,
          [(0, 0.07), (0.7, 0)])
    _glow(img, 300, 660, 1100, 170, -17, BONE, [(0, 0.05), (0.72, 0)])
    _glow(img, 930, 10, 1100, 230, -17, BONE,
          [(0, 0.085), (0.52, 0.025), (0.74, 0)])
    _glow(img, 960, 34, 760, 44, -16, BRIGHT,
          [(0, 0.2), (0.48, 0.055), (0.76, 0)])
    _glow(img, 940, 44, 440, 6.5, -17, BRIGHT,
          [(0, 0.34), (0.55, 0.06), (0.8, 0)])
    return img.convert("RGB")


def mark(img):
    logo = Image.open(os.path.join(ROOT, "public/logo-mark.png")).convert("RGBA")
    logo = logo.crop(logo.getbbox())
    logo = logo.resize((64, 80), Image.LANCZOS)
    img.paste(logo, (125, 109), logo)


def footer(d, url):
    f = ImageFont.truetype(font("IBMPlexMono", "Regular"), 20)
    d.text((W - 104, H - 64), url, font=f, fill=FOOTER, anchor="ra")


def card(title, lines, url, out):
    img = background()
    mark(img)
    d = ImageDraw.Draw(img)
    d.text((104, 332), title,
           font=ImageFont.truetype(font("Manrope", "SemiBold"), 78), fill=TITLE)
    sub = ImageFont.truetype(font("Manrope", "Medium"), 34)
    for i, line in enumerate(lines):
        d.text((106, 442 + i * 50), line, font=sub, fill=SUB)
    footer(d, url)
    img.save(os.path.join(ROOT, "public", out))
    print(out)


if __name__ == "__main__":
    card("Nexus Trading Labs",
         ["Trade spot and leveraged crypto, RWAs,",
          "indices, and commodities"],
         "trade.nexustradinglabs.com",
         "og-default-v4.png")
    # Lab card: title block sits higher (name line under "The Lab")
    img = background()
    mark(img)
    d = ImageDraw.Draw(img)
    d.text((104, 330), "The Lab",
           font=ImageFont.truetype(font("Manrope", "SemiBold"), 78), fill=TITLE)
    d.text((106, 426), "Nexus Trading Labs",
           font=ImageFont.truetype(font("Manrope", "Medium"), 34),
           fill=(205, 210, 218))
    d.text((106, 492), "The Lab's public testing ground",
           font=ImageFont.truetype(font("Manrope", "Medium"), 34), fill=SUB)
    footer(d, "trade.nexustradinglabs.com/lab")
    img.save(os.path.join(ROOT, "public", "og-lab-v4.png"))
    print("og-lab-v4.png")
