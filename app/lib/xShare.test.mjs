// xShareHref is the one builder of an X compose link: its exact output, its encoding, and that no other file in app/ or
// workers/ assembles an intent URL by hand any more.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { xShareHref } from "./xShare.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

test("text only: x.com/intent/tweet with the text and no url param", () => {
  assert.equal(xShareHref("gm"), "https://x.com/intent/tweet?text=gm");
  assert.equal(xShareHref("a b"), "https://x.com/intent/tweet?text=a%20b");
  assert.equal(new URL(xShareHref("gm")).searchParams.has("url"), false);
});

test("no link: undefined, null, empty and non-string all leave the url param out (never an empty or 'undefined' one)", () => {
  const bare = "https://x.com/intent/tweet?text=gm";
  for (const none of [undefined, null, "", 42, {}]) {
    assert.equal(xShareHref("gm", /** @type {any} */ (none)), bare, String(none));
  }
});

test("text + url: both encoded once, text first, url second", () => {
  const href = xShareHref("BTC LONG 3.0x", "https://og.nexustradinglabs.com/share/thesis/0xabc/t-1");
  assert.equal(
    href,
    "https://x.com/intent/tweet?text=BTC%20LONG%203.0x&url=https%3A%2F%2Fog.nexustradinglabs.com%2Fshare%2Fthesis%2F0xabc%2Ft-1",
  );
});

test("special characters and newlines round-trip, and a &v= inside the link is not mistaken for a second param", () => {
  const text = 'Line one\n\nLine two & more = ? # % + é 𝕏 “quoted” \'single\' "double" 100%';
  const link = "https://trade.nexustradinglabs.com/feed/x/kai?v=abc123&src=x#top";
  const href = xShareHref(text, link);
  const u = new URL(href);
  assert.equal(u.origin + u.pathname, "https://x.com/intent/tweet");
  assert.equal(u.searchParams.get("text"), text);
  assert.equal(u.searchParams.get("url"), link);
  assert.deepEqual([...u.searchParams.keys()].sort(), ["text", "url"]);
  assert.ok(!/[\n\r ]/.test(href), "no raw newline or space in the link");
  assert.ok(href.includes("%0A%0A"), "a newline is encoded, not dropped");
  assert.ok(!href.slice(href.indexOf("&url=") + 5).includes("&"), "the & inside the link is percent-encoded");
});

test("byte-for-byte what every call site built inline before, apart from the host", () => {
  const text = "a b\n&c";
  const url = "https://trade.nexustradinglabs.com/proof?x=1&y=2";
  assert.equal(
    xShareHref(text, url),
    `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
  );
});

// -- no inline intent URLs outside the helper --
function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p); else yield p;
  }
}
const isSource = (p) => /\.(mjs|js|ts|tsx)$/.test(p) && !/\.test\.(mjs|js|ts|tsx)$/.test(p) && path.basename(p) !== "xShare.mjs";

test("no file in app/ or workers/ builds an x.com / twitter.com intent URL by hand", () => {
  const offenders = [];
  for (const top of ["app", "workers"]) {
    const dir = path.join(ROOT, top);
    if (!existsSync(dir)) continue;
    for (const p of walk(dir)) {
      if (!isSource(p)) continue;
      if (/(?:twitter|x)\.com\/intent\//.test(readFileSync(p, "utf8"))) offenders.push(path.relative(ROOT, p));
    }
  }
  assert.deepEqual(offenders, [], "build the link with xShareHref from app/lib/xShare.mjs");
});

test("every share site routes through xShareHref and imports it from the one lib", () => {
  const wired = [
    "app/utils/shareIdentity.ts", "app/lib/xHandleCard.mjs", "app/lib/recordShare.mjs", "app/lib/verdictCard.mjs",
    "app/lib/xBoardCard.mjs", "app/lib/callShare.mjs", "app/components/SignalsNavButton.tsx", "app/components/PriceAlertsBox.tsx",
    "app/pages/trader/index.tsx", "app/pages/lab/SharePoster.tsx", "app/pages/lab/MispricedBoard.tsx", "app/pages/lab/DecisionBoard.tsx",
    "app/pages/lab/LiveRead.tsx", "app/pages/feed/index.tsx", "app/pages/thesis/index.tsx", "app/pages/proof/PaperRun.tsx",
    "app/lib/flowFilters.mjs",
  ];
  for (const rel of wired) {
    const src = readFileSync(path.join(ROOT, rel), "utf8");
    assert.match(src, /import \{ xShareHref \} from "(?:\.|@\/lib)\/xShare\.mjs";/, `${rel} imports the helper`);
    assert.match(src, /xShareHref\(/, `${rel} calls the helper`);
  }
});
