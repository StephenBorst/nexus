// /feed asks for the whole 557 KB feed only when something needs it (2027-01-02).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FIRST_MAX_AGE_MS, needsWholeFeed } from "./feedWhole.mjs";
import { createLabFeed } from "./labFeed.mjs";

const page = readFileSync(new URL("../pages/feed/index.tsx", import.meta.url), "utf8");
const live = { data: {}, failedAt: null, source: "live" };
// The page's own rule for "the first page can draw this", taken from the page.
const plain = new Function("view", "filter", "dirFilter", "search", "sortMode", `return ${/const plain = (.+);/.exec(page)[1]};`);
const asks = (o = {}, first = live) => { const s = { view: "feed", filter: "ALL", dirFilter: "ALL", search: "", sortMode: "latest", ...o }; return needsWholeFeed({ plain: plain(s.view, s.filter, s.dirFilter, s.search, s.sortMode), first }); };

test("opening /feed doesn't ask for the whole feed: not while the first page reads, not once it is in", () => {
  assert.equal(asks({}, undefined), false);
  assert.equal(asks({}, { data: {}, failedAt: null, source: "copy" }), false);
  assert.equal(asks(), false);
});

test("a search, each filter, the sort, Ranks, Following and Your coins ask for it", () => {
  for (const o of [{ search: "b" }, { filter: "ACTIVE" }, { dirFilter: "SHORT" }, { sortMode: "trending" }, { view: "ranks" }, { view: "following" }, { view: "coins" }]) assert.equal(asks(o), true, JSON.stringify(o));
});

test("a first page that can't be read falls back to the whole feed; a later failed refresh of a live one doesn't", () => {
  assert.equal(asks({}, { data: null, failedAt: 5, source: null }), true);
  assert.equal(asks({}, { data: {}, failedAt: 5, source: "copy" }), true);
  assert.equal(asks({}, { data: {}, failedAt: 5, source: "live" }), false);
});

test("the page: one place reads it, only once asked, and Show more asks", () => {
  assert.equal(page.match(/sharedJson\(FEED_URL/g).length, 1, "no second read when the file loads");
  const at = page.indexOf("sharedJson(FEED_URL");
  assert.match(page.slice(page.lastIndexOf("useEffect(() => {", at), at), /if \(!asked\) return;/);
  assert.match(page, /const \[asked, setAsked\] = useState\(false\);/);
  assert.match(page, /if \(needsWhole && !asked\) setAsked\(true\);/);
  assert.match(page, /onClick=\{\(\) => \{ setAsked\(true\); setShown\(\(n\) => n \+ FEED_PAGE\); \}\}/);
  assert.match(page, /const firstTotal = firstRead\.data\?\.total \?\? 0;/, "the count is every call, never the 20 on screen");
});

test("an old first page from the server is asked for again in seconds (the whole feed used to correct it)", async () => {
  assert.match(page, /const FIRST = \{ everyMs: 5 \* 60_000, copyKey: FEED_FIRST_COPY, valid: firstOk, chase: FIRST_MAX_AGE_MS \};/);
  const later = [];
  const T = 1e12;
  let body = { builtAt: T - 2 * 60_000 };
  const feed = createLabFeed({ fetchImpl: async () => ({ ok: true, status: 200, json: async () => body }), now: () => T, storage: null, setTimer: () => 1, clearTimer: () => {}, later: (fn, ms) => later.push({ fn, ms }), isHidden: () => false });
  const flush = () => new Promise((r) => setImmediate(r));
  feed.watch("/f", { everyMs: 5 * 60_000, chase: FIRST_MAX_AGE_MS });
  await flush();
  assert.equal(later.length, 1, "2 minutes old: too old here, though under two intervals");
  body = { builtAt: T - 10_000 };
  later[0].fn(); await flush();
  assert.equal(later.length, 1, "fresh: left alone");
});
