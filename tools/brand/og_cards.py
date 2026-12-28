#!/usr/bin/env python3
"""Render the trade OG/Twitter cards (1200x630) — source of truth for
public/og-default-v3.png and public/og-lab-v3.png.

Design: Smoky Obsidian Mercury. Flat white master mark (public/logo-mark.png),
Manrope, no slogan, no trailing periods on title lines (Stephen, 2026-12-27).
Bump the -vN filename on any copy/design change so X/Google re-fetch.

Usage: python3 tools/brand/og_cards.py   (needs Pillow + fontTools)
Fonts are converted from the repo's own public/fonts/Manrope/*.woff2.
"""
import io
import os
import tempfile

from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
W, H = 1200, 630
BG = (10, 10, 11)
BORDER = (42, 43, 48)
TITLE = (242, 243, 245)
SUB = (164, 171, 181)


def manrope(weight):
    """Convert repo woff2 to a temp TTF Pillow can load."""
    from fontTools.ttLib import TTFont

    src = os.path.join(ROOT, "public/fonts/Manrope", f"Manrope-{weight}.woff2")
    font = TTFont(src)
    font.flavor = None
    tmp = os.path.join(tempfile.gettempdir(), f"Manrope-{weight}.ttf")
    font.save(tmp)
    return tmp


def background():
    img = Image.new("RGB", (W, H), BG)
    # inner panel: subtle diagonal obsidian gradient, rounded, hairline border
    panel = Image.new("RGB", (W - 64, H - 64))
    px = panel.load()
    for y in range(panel.height):
        for x in range(panel.width):
            t = (x / panel.width * 0.35 + y / panel.height * 0.65)
            v = int(24 - 10 * t)
            px[x, y] = (v - 1, v, v + 3)
    mask = Image.new("L", panel.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        [0, 0, panel.width - 1, panel.height - 1], radius=28, fill=255)
    img.paste(panel, (32, 32), mask)
    ImageDraw.Draw(img).rounded_rectangle(
        [32, 32, W - 33, H - 33], radius=28, outline=BORDER, width=1)
    return img


def mark(img):
    logo = Image.open(os.path.join(ROOT, "public/logo-mark.png")).convert("RGBA")
    logo = logo.crop(logo.getbbox())
    logo = logo.resize((64, 80), Image.LANCZOS)
    img.paste(logo, (125, 109), logo)


def card(title, lines, out):
    img = background()
    mark(img)
    d = ImageDraw.Draw(img)
    d.text((104, 332), title, font=ImageFont.truetype(manrope("SemiBold"), 78),
           fill=TITLE)
    sub = ImageFont.truetype(manrope("Medium"), 34)
    for i, line in enumerate(lines):
        d.text((106, 442 + i * 50), line, font=sub, fill=SUB)
    img.save(os.path.join(ROOT, "public", out))
    print(out)


if __name__ == "__main__":
    card("Nexus Trading Labs",
         ["Where The Lab meets the order book",
          "More depth when you want it"],
         "og-default-v3.png")
    # Lab card: title block sits higher (name line under "The Lab")
    img = background()
    mark(img)
    d = ImageDraw.Draw(img)
    d.text((104, 330), "The Lab",
           font=ImageFont.truetype(manrope("SemiBold"), 78), fill=TITLE)
    d.text((106, 426), "Nexus Trading Labs",
           font=ImageFont.truetype(manrope("Medium"), 34), fill=(205, 210, 218))
    d.text((106, 492), "The lab's public testing ground",
           font=ImageFont.truetype(manrope("Medium"), 34), fill=SUB)
    img.save(os.path.join(ROOT, "public", "og-lab-v3.png"))
    print("og-lab-v3.png")
