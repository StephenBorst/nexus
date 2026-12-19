// Run: node --test app/lib/shareImport.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { findXStatusUrl, shareImportFromSearch, SHARE_PARAMS } from "./shareImport.mjs";
import { MANIFEST } from "../../tools/manifest/manifest.mjs";

const ID = "1868123456789012345";
const CANON = `https://x.com/TraderJoe/status/${ID}`;
const q = (o) => "?" + new URLSearchParams(o).toString();

test("findXStatusUrl: canonical from links with tracking params, hosts, no scheme, mixed case", () => {
  for (const s of [
    `https://x.com/TraderJoe/status/${ID}?s=46&t=AbCdEf123_xyz`,
    `https://twitter.com/TraderJoe/status/${ID}?s=20`,
    `https://mobile.twitter.com/TraderJoe/status/${ID}`,
    `https://www.x.com/TraderJoe/status/${ID}/photo/1`,
    `x.com/TraderJoe/status/${ID}`,
    `HTTPS://X.COM/TraderJoe/status/${ID}`,
  ]) assert.equal(findXStatusUrl(s), CANON, s);
});

test("findXStatusUrl: the link inside a mobile share string with extra text and punctuation", () => {
  const texts = [
    `Check out @TraderJoe's post on X: https://x.com/TraderJoe/status/${ID}?s=46&t=Zz9_aB-cD`,
    `BTC long here 👇\n\nhttps://x.com/TraderJoe/status/${ID}?s=46&t=x.`,
    `“great setup” (https://twitter.com/TraderJoe/status/${ID}?s=19), worth a look`,
    `https://x.com/home https://x.com/TraderJoe https://x.com/TraderJoe/status/${ID}`, // first STATUS link wins
  ];
  for (const t of texts) assert.equal(findXStatusUrl(t), CANON, t);
});

test("findXStatusUrl: nothing valid = null", () => {
  for (const s of [undefined, null, "", "no link here", "https://x.com/TraderJoe", "https://x.com/i/flow/login",
    `https://notx.com/TraderJoe/status/${ID}`, `https://x.com.evil.io/TraderJoe/status/${ID}`,
    `https://evil.io/?u=x.com`, "https://x.com/TraderJoe/status/123", `https://youtube.com/watch?v=${ID}`]) {
    assert.equal(findXStatusUrl(s), null, String(s));
  }
});

test("shareImportFromSearch: share_url first, else import, else share_text; params cleaned, others kept", () => {
  const other = `https://x.com/Other/status/1868123456789012399`;
  assert.deepEqual(shareImportFromSearch(q({ share_url: CANON + "?s=46&t=a", share_text: `see ${other}` })), { url: CANON, present: true, search: "" });
  // Android: link only in share_text, share_url empty.
  assert.deepEqual(shareImportFromSearch(q({ share_title: "Post by TraderJoe", share_text: `Look https://x.com/TraderJoe/status/${ID}?s=46&t=QQ`, share_url: "" })),
    { url: CANON, present: true, search: "" });
  assert.equal(shareImportFromSearch(q({ import: `x.com/TraderJoe/status/${ID}` })).url, CANON);
  assert.equal(shareImportFromSearch(q({ share_url: "https://example.com", import: CANON })).url, CANON, "an invalid share_url falls through");
  // Other params stay exactly; ?board=x and ?x=@handle are never touched.
  assert.deepEqual(shareImportFromSearch(q({ board: "x", share_url: CANON })), { url: CANON, present: true, search: "?board=x" });
  assert.equal(shareImportFromSearch(`?x=%40TraderJoe&share_text=${encodeURIComponent(CANON)}`).search, "?x=%40TraderJoe");
});

test("shareImportFromSearch: no valid link = no dialog, params still cleaned; no share params = untouched", () => {
  assert.deepEqual(shareImportFromSearch(q({ share_text: "just some text", share_title: "hi" })), { url: null, present: true, search: "" });
  assert.deepEqual(shareImportFromSearch(q({ share_url: "https://youtube.com/watch?v=1", board: "x" })), { url: null, present: true, search: "?board=x" });
  assert.deepEqual(shareImportFromSearch("?board=x"), { url: null, present: false, search: "?board=x" });
  assert.deepEqual(shareImportFromSearch(""), { url: null, present: false, search: "" });
  assert.deepEqual(shareImportFromSearch(undefined), { url: null, present: false, search: "" });
});

test("the manifest's share_target names exactly the params this module reads", () => {
  const st = MANIFEST.share_target;
  assert.equal(st.action, "/feed");
  assert.equal(st.method, "GET");
  assert.deepEqual(st.params, { title: "share_title", text: "share_text", url: "share_url" });
  for (const v of Object.values(st.params)) assert.ok(SHARE_PARAMS.includes(v), v);
});
