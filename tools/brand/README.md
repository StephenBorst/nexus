# Brand artwork (source)

`previews.html` draws the PnL-poster image; `public/pnl/poster_bg_1.*` is a 1× render of it.
The site link previews render from `og_cards.py` and the brand asset library from
`asset_library.py` (see `docs/brand.md`). Old card files stay shipped unreferenced for
cached unfurls; nothing points at them.

Render (dev server on :5173, Playwright pointed at the preinstalled Chromium):

```js
// node render.mjs <poster> <out.png>
import { chromium } from "playwright";
const [,, card, out] = process.argv;
const b = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium" });
const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
await p.goto(`http://127.0.0.1:5173/tools/brand/previews.html?card=${card}`, { waitUntil: "networkidle" });
await p.evaluate(() => document.fonts.ready);
await p.locator("#card").screenshot({ path: out });
await b.close();
```

| `card` | Writes | Size |
|---|---|---|
| `poster` | `public/pnl/poster_bg_1.png` and `.webp` (the PnL share poster) | 1104×620 |

The poster's left half stays dark and empty: Orderly draws its own title, %, stats and QR there.
The live poster is the `.webp` (`VITE_CUSTOM_PNL_POSTER_COUNT` = 1); encode it from the PNG
(e.g. a canvas `toDataURL("image/webp", 0.92)` in the same Chromium).
