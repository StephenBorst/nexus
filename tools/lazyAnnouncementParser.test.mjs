// The ui-notification yarn patch: markdown-it loads with the first announcement, not on every route (2026-12-22).
// Runs the PATCHED, installed code, so an SDK bump that drops or half-applies the patch fails here. The browser proof
// (a live card redrawing itself) is tools/viewport/announcement.mjs (360px workflow step pending, see below).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import MarkdownIt from "markdown-it";

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const DIST = "node_modules/@orderly.network/ui-notification/dist/";
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, `missing: ${a}`); return s.slice(i, j); };

/** The installed parser block + the SDK's own excerpt functions, with the download and the clock handed in. */
function load(file, importer, timer = setTimeout) {
  const src = read(DIST + file);
  const block = between(src, "// nexus lazy parser: start", "function useMarkdownParser").replace("import('markdown-it')", "__import()");
  const excerpt = between(src, 'var YOUTUBE_VIDEO_ID_PATTERN', "var classes = {");
  return new Function("__import", "setTimeout", `${block}\n${excerpt}\nreturn { announcementExcerpt, plainAnnouncement, subscribeParser, ready: () => !!parser };`)(importer, timer);
}
const tick = () => new Promise((r) => setImmediate(r));
const NOTICE = "## Delisting\n\n**$WLD** will be delisted, see [the notice](https://orderly.network/x).\n\n- close WLD\n- or *hedge*\n<b>x</b>";

for (const file of ["index.mjs", "index.js"]) {
  test(`${file}: plain words first, the real excerpt once the parser is in, and listeners are told`, async () => {
    let asked = 0, told = 0;
    const m = load(file, async () => { asked++; return { default: MarkdownIt }; });
    assert.equal(asked, 0, "nothing downloads until an announcement needs it");
    m.subscribeParser(() => { told++; });
    assert.equal(m.announcementExcerpt(NOTICE), "Delisting $WLD will be delisted, see the notice. close WLD or *hedge*");
    m.announcementExcerpt("again");
    await tick();
    assert.deepEqual([asked, told, m.ready()], [1, 1, true], "one download, one redraw");
    assert.equal(m.announcementExcerpt(NOTICE), "Delisting $WLD will be delisted, see the notice. close WLD or hedge");
  });

  test(`${file}: a failed download keeps the plain words and tries again by itself, a few times`, async () => {
    let asked = 0;
    const waits = [];
    const m = load(file, async () => { asked++; if (asked < 3) throw new Error("offline"); return { default: MarkdownIt }; }, (fn, ms) => waits.push({ fn, ms }));
    let told = 0;
    const off = m.subscribeParser(() => { told++; });
    assert.equal(m.announcementExcerpt("**Hi** *you*"), "Hi *you*");
    for (let i = 0; i < 2; i++) { await tick(); assert.equal(waits.length, i + 1); waits[i].fn(); }
    await tick();
    assert.deepEqual([asked, told], [3, 1]);
    assert.ok(waits[1].ms > waits[0].ms, "waits longer each time");
    assert.equal(m.announcementExcerpt("**Hi** *you*"), "Hi you");
    off();
  });

  test(`${file}: no static import left, and all four users of the parser redraw`, () => {
    const src = read(DIST + file);
    assert.doesNotMatch(src, /from ['"]markdown-it['"]|require\(['"]markdown-it['"]\)/);
    assert.match(src, /MarkdownIt\(\{ html: false, linkify: false, breaks: true \}\)/, "raw HTML in a notice stays off");
    assert.equal((src.match(/\buseMarkdownParser\(\)/g) || []).length, 4, "the definition + the notice page, the live lists, useAnnouncement");
    assert.match(src, /articles\.map\(toSummary\), \[articles, markdown\]\)/);
    assert.match(between(src, "const cardTips = ", "const closeTips"), /excludeOfficial,\s+markdown\s+\]/);
    assert.equal((src.match(/\bparser\.parse\(/g) || []).length, 1, "a new parser.parse() needs the same guard");
  });
}

test("the patch is tracked and wired, on one SDK version", () => {
  const name = readdirSync(new URL(".yarn/patches/", root)).find((f) => f.includes("ui-notification"));
  assert.ok(name);
  const resolutions = JSON.parse(read("package.json")).resolutions;
  assert.ok(resolutions["@orderly.network/ui-notification@npm:3.5.0"]?.endsWith(`/${name}`));
  assert.equal(JSON.parse(read("node_modules/@orderly.network/ui-notification/package.json")).version, "3.5.0");
  // TODO: restore the workflow assertion once Claude/Stephen adds the "Active announcement, late parser"
  // step to .github/workflows/viewport-360.yml (omitted here: Floyd's token lacks workflow scope, #889).
  assert.ok(read("tools/viewport/announcement.mjs").length > 0, "browser proof script present, workflow step pending");
});
