// Icon opacity guard (borst 2026-12-20): trade.nexustradinglabs.com's favicon rendered as a faint white-on-white mark in light
// search-result icon boxes (Brave). Every icon a browser, search engine, OS or wallet may pick up must carry a solid dark backing,
// so the white Nexus mark stays readable on light AND dark UIs. A transparent PNG/ICO/WebP in public/ fails here.
// Run: node --test app/lib/iconOpacity.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { inflateSync } from "node:zlib";

const root = new URL("../../", import.meta.url);
const pub = (p) => new URL(`public/${p}`, root);
const readPub = (p) => readFileSync(pub(p));

// Transparent ON PURPOSE. Everything else in public/*.png must be opaque.
const TRANSPARENT_OK = new Set([
  "push-badge.png", // Android notification badge: the OS tints the alpha mask
  "logo-mark.png", // the bare mark the app UI, share cards and marketing pages composite themselves
]);
// Not an icon: the 1200x630 share cards, pinned dark and 1200x630 by shareMeta.test.mjs / seoContract.test.mjs.
const NOT_AN_ICON = new Set(["embed-mini.png", "og-v2.png", "og-default-v2.png", "og-lab-v2.png"]);

const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/**
 * Minimal PNG decoder (8-bit, non-interlaced): enough to read every pixel's RGBA.
 * @param {Buffer} buf PNG file bytes
 * @returns {{w: number, h: number, pixel: (x: number, y: number) => number[], transparent: number}} size, RGBA accessor, count of pixels with alpha < 255
 */
function decodePng(buf) {
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", "a PNG file");
  let off = 8;
  let ihdr = null;
  let plte = null;
  let keyed = false;
  const idat = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") ihdr = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
    else if (type === "PLTE") plte = data;
    else if (type === "tRNS") keyed = true;
    else if (type === "IDAT") idat.push(data);
    off += 12 + len;
  }
  assert.ok(ihdr, "has an IHDR");
  const { w, h, depth, color, interlace } = ihdr;
  assert.equal(depth, 8, "8-bit PNG (re-export 16-bit / paletted icons as plain RGB or RGBA)");
  assert.equal(interlace, 0, "non-interlaced PNG");
  assert.ok(color in CHANNELS, `known colour type ${color}`);
  assert.equal(keyed, false, "no tRNS chunk (palette / colour-key transparency)");
  const bpp = CHANNELS[color];
  const stride = w * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i];
      const a = i >= bpp ? out[y * stride + i - bpp] : 0;
      const b = y ? out[(y - 1) * stride + i] : 0;
      const c = y && i >= bpp ? out[(y - 1) * stride + i - bpp] : 0;
      let v;
      if (f === 0) v = x;
      else if (f === 1) v = x + a;
      else if (f === 2) v = x + b;
      else if (f === 3) v = x + ((a + b) >> 1);
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      } else throw new Error(`bad PNG filter ${f}`);
      out[y * stride + i] = v & 255;
    }
  }
  const pixel = (x, y) => {
    const o = y * stride + x * bpp;
    if (color === 6) return [out[o], out[o + 1], out[o + 2], out[o + 3]];
    if (color === 2) return [out[o], out[o + 1], out[o + 2], 255];
    if (color === 4) return [out[o], out[o], out[o], out[o + 1]];
    if (color === 0) return [out[o], out[o], out[o], 255];
    return [plte[out[o] * 3], plte[out[o] * 3 + 1], plte[out[o] * 3 + 2], 255];
  };
  let transparent = 0;
  if (color === 6 || color === 4) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (pixel(x, y)[3] < 255) transparent++;
  return { w, h, pixel, transparent };
}

/**
 * Assert an icon is fully opaque, dark in all four corners, and still has a light mark on it.
 * @param {Buffer} buf PNG file bytes
 * @param {string} label name shown in the failure message
 * @returns {{w: number, h: number}} decoded size
 */
function assertSolidDark(buf, label) {
  const d = decodePng(buf);
  assert.equal(d.transparent, 0, `${label}: every pixel opaque (a transparent icon turns white-on-white in light search badges)`);
  for (const [x, y] of [[0, 0], [d.w - 1, 0], [0, d.h - 1], [d.w - 1, d.h - 1]]) {
    const [r, g, b] = d.pixel(x, y);
    assert.ok(r + g + b <= 40, `${label}: corner (${x},${y}) is the dark backing, got rgb(${r},${g},${b})`);
  }
  let light = 0;
  for (let y = 0; y < d.h; y += 2) for (let x = 0; x < d.w; x += 2) { const [r, g, b] = d.pixel(x, y); if (r + g + b > 600) light++; }
  assert.ok(light > 0, `${label}: the white mark is still on it`);
  return { w: d.w, h: d.h };
}

/**
 * Read the images packed inside an .ico file.
 * @param {Buffer} buf ICO file bytes
 * @returns {{w: number, h: number, png: Buffer | null, bmp: Buffer | null}[]} one entry per packed image
 */
function icoEntries(buf) {
  assert.equal(buf.readUInt16LE(2), 1, "an .ico file");
  const n = buf.readUInt16LE(4);
  const out = [];
  for (let i = 0; i < n; i++) {
    const o = 6 + i * 16;
    const size = buf.readUInt32LE(o + 8);
    const sub = buf.subarray(buf.readUInt32LE(o + 12), buf.readUInt32LE(o + 12) + size);
    const isPng = sub.subarray(0, 4).toString("hex") === "89504e47";
    out.push({ w: buf[o] || 256, h: buf[o + 1] || 256, png: isPng ? sub : null, bmp: isPng ? null : sub });
  }
  return out;
}

/**
 * Does a WebP file carry an alpha channel? Reads the container header only.
 * @param {Buffer} buf WebP file bytes
 * @returns {boolean} true when the header says the image has alpha
 */
function webpHasAlpha(buf) {
  assert.equal(buf.toString("latin1", 0, 4), "RIFF");
  assert.equal(buf.toString("latin1", 8, 12), "WEBP");
  const kind = buf.toString("latin1", 12, 16);
  if (kind === "VP8X") return (buf[20] & 0x10) !== 0;
  if (kind === "VP8L") return ((buf.readUInt32LE(21) >>> 28) & 1) === 1;
  assert.equal(kind, "VP8 ", "a lossy VP8 WebP has no alpha");
  return false;
}

test("every PNG in public/ is a solid, dark-backed icon, except the ones that are transparent on purpose", () => {
  const pngs = readdirSync(pub("")).filter((f) => f.endsWith(".png") && !TRANSPARENT_OK.has(f) && !NOT_AN_ICON.has(f));
  for (const must of ["favicon-48x48.png", "favicon-192x192.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "icon-1024.png", "icon-maskable-512.png"]) {
    assert.ok(pngs.includes(must), `${must} is checked`);
  }
  for (const f of pngs) assertSolidDark(readPub(f), `public/${f}`);
  for (const f of TRANSPARENT_OK) assert.ok(existsSync(pub(f)), `${f} exists (drop it from TRANSPARENT_OK if it goes away)`);
});

test("icon PNGs are the sizes their names and the manifest promise", () => {
  for (const [f, px] of [["favicon-48x48.png", 48], ["favicon-192x192.png", 192], ["apple-touch-icon.png", 180], ["icon-192.png", 192], ["icon-512.png", 512], ["icon-1024.png", 1024], ["icon-maskable-512.png", 512]]) {
    const { w, h } = assertSolidDark(readPub(f), f);
    assert.deepEqual([w, h], [px, px], `${f} is ${px}x${px}`);
  }
});

test("favicon.ico carries 16, 32 and 48px images and every one is opaque and dark-cornered", () => {
  const entries = icoEntries(readPub("favicon.ico"));
  assert.deepEqual(entries.map((e) => e.w).sort((a, b) => a - b), [16, 32, 48]);
  for (const e of entries) {
    if (e.png) {
      const { w } = assertSolidDark(e.png, `favicon.ico ${e.w}px`);
      assert.equal(w, e.w);
    } else {
      // legacy BMP entry: 40-byte DIB header, 32-bit BGRA rows, alpha at byte 3 of each pixel
      assert.equal(e.bmp.readUInt16LE(14), 32, `favicon.ico ${e.w}px BMP is 32-bit`);
      for (let i = 3; i < e.w * e.h * 4; i += 4) assert.equal(e.bmp[40 + i], 255, `favicon.ico ${e.w}px BMP alpha`);
    }
  }
});

test("favicon.webp (wallet-connect metadata icon) has no alpha channel, so it can't go transparent", () => {
  assert.equal(webpHasAlpha(readPub("favicon.webp")), false);
});

test("favicon.svg is a full-bleed dark rounded square with the mark on it", () => {
  const svg = readFileSync(pub("favicon.svg"), "utf8");
  assert.match(svg, /<rect width="64" height="64" rx="\d+" fill="#(?:000|000000|0a0a0a)"\/>/, "backing covers the whole 64x64 viewBox");
  assert.match(svg, /viewBox="0 0 64 64"/);
  assert.match(svg, /<image [^>]*href="data:image\/png;base64,/, "the mark is embedded, so the icon needs no second request");
  assert.ok(svg.length < 12_000, `stays tiny (${svg.length}B)`);
  assert.ok(svg.indexOf("<rect") < svg.indexOf("<image"), "backing is drawn under the mark");
});

test("index.html's <link rel=icon> tags all point at real files, are cache-busted, and include the svg", () => {
  const html = readFileSync(new URL("index.html", root), "utf8");
  const hrefs = [...html.matchAll(/<link\s+rel="icon"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 4, `ico + 48 + 192 + svg, got ${hrefs.length}`);
  for (const href of hrefs) {
    assert.match(href, /^\/[^?]+\?v=\d+$/, `${href}: versioned so crawlers re-fetch when an icon changes`);
    assert.ok(existsSync(pub(href.slice(1).split("?")[0])), `${href} exists in public/`);
  }
  assert.equal(new Set(hrefs.map((h) => h.split("?v=")[1])).size, 1, "one version for every icon link");
  for (const f of ["/favicon.ico", "/favicon-48x48.png", "/favicon-192x192.png", "/favicon.svg"]) assert.ok(hrefs.some((h) => h.startsWith(`${f}?v=`)), `${f} is linked`);
  assert.match(html, /<link rel="apple-touch-icon" sizes="180x180" href="\/apple-touch-icon\.png\?v=\d+" \/>/, "apple-touch-icon stays linked and versioned like the favicons");
});

test("manifest.json: every non-maskable icon is a file that exists and was checked opaque above", () => {
  const manifest = JSON.parse(readFileSync(new URL("public/manifest.json", root), "utf8"));
  assert.ok(manifest.icons.length >= 4);
  for (const icon of manifest.icons) {
    const f = icon.src.slice(1);
    assert.ok(existsSync(pub(f)), `${icon.src} exists`);
    assert.ok(!TRANSPARENT_OK.has(f), `${icon.src}: the manifest never points at a transparent-by-design file`);
    assertSolidDark(readPub(f), icon.src);
  }
});
