import { test } from "node:test";
import assert from "node:assert/strict";
import {
  snowflakeTime, parseXUrl, extractXStatusUrl, cleanSourcePost, readNumber, readCoin, readSide, parseCallText, targetAtR,
  draftFromParse, importProblems, entryVsMarkLine, postTimeLine, importedCall, sourcePostLink, X_SOURCE,
} from "./xCallImport.mjs";
import { callInvalidReason, callRR } from "./callMath.mjs";
import { CALL_SOURCES, FACT_KEYS, cleanStartedFrom } from "./callLink.mjs";

// A real snowflake: 1600000000000000000 → 2022-12-06.
const ID = "1600000000000000000";
const URL_OK = `https://x.com/trader_01/status/${ID}`;

test("snowflake ids carry their time; pre-snowflake ids carry none", () => {
  const t = snowflakeTime(ID);
  assert.equal(new Date(t).toISOString().slice(0, 10), "2022-12-06");
  assert.equal(snowflakeTime("20"), null);
  assert.equal(snowflakeTime("abc"), null);
  assert.equal(snowflakeTime(20), null);
});

test("parseXUrl: x.com and twitter.com links normalize to one canonical form", () => {
  for (const u of [
    URL_OK, `x.com/trader_01/status/${ID}`, `https://twitter.com/trader_01/status/${ID}?s=20`,
    `https://mobile.twitter.com/trader_01/status/${ID}/photo/1`, `https://www.x.com/trader_01/statuses/${ID}#x`,
    `  http://x.com/trader_01/status/${ID}  `,
  ]) {
    const p = parseXUrl(u);
    assert.ok(p, u);
    assert.equal(p.url, URL_OK);
    assert.equal(p.handle, "trader_01");
    assert.equal(p.id, ID);
    assert.equal(p.postedAt, snowflakeTime(ID));
  }
});

test("parseXUrl refuses anything that isn't a post on X", () => {
  for (const u of [
    "", null, 42, "https://x.com/trader_01", `https://evil.com/trader_01/status/${ID}`,
    `https://x.com.evil.com/trader_01/status/${ID}`, `https://user:pw@x.com/trader_01/status/${ID}`,
    `https://x.com:8443/trader_01/status/${ID}`, `javascript://x.com/a/status/${ID}`,
    `https://x.com/bad-handle!/status/${ID}`, "https://x.com/trader_01/status/000", "https://x.com/trader_01/status/20",
    `https://x.com/a_very_long_handle_over_15/status/${ID}`, `https://x.com/trader_01/likes/${ID}`,
  ]) assert.equal(parseXUrl(u), null, String(u));
});

test("cleanSourcePost keeps only the exact canonical link", () => {
  assert.equal(cleanSourcePost(URL_OK), URL_OK);
  assert.equal(cleanSourcePost(`https://twitter.com/trader_01/status/${ID}`), null);
  assert.equal(cleanSourcePost(`${URL_OK}?s=20`), null);
  assert.equal(cleanSourcePost(`${URL_OK}"><script>`), null);
  assert.equal(cleanSourcePost({ url: URL_OK }), null);
});

test("readNumber reads how traders write prices", () => {
  assert.equal(readNumber("45,060"), 45060);
  assert.equal(readNumber("$45,060"), 45060);
  assert.equal(readNumber("45.5", "k"), 45500);
  assert.equal(readNumber("1.2", "m"), 1200000);
  assert.equal(readNumber("0.000231"), 0.000231);
  assert.equal(readNumber("0"), null);
  assert.equal(readNumber(null), null);
});

test("readCoin / readSide", () => {
  assert.equal(readCoin("Shorted $BTC here"), "BTC");
  assert.equal(readCoin("#eth long"), "ETH");
  assert.equal(readCoin("SOL/USDT long"), "SOL");
  assert.equal(readCoin("SOLUSDT short"), "SOL");
  assert.equal(readCoin("long ETH-PERP"), "ETH");
  assert.equal(readCoin("Longed AVAX at 30"), "AVAX");
  assert.equal(readCoin("no ticker here"), null);
  assert.equal(readSide("Shorted $BTC"), "SHORT");
  assert.equal(readSide("Long $ETH"), "LONG");
  assert.equal(readSide("bought some SOL"), "LONG");
  assert.equal(readSide("short-term long on BTC"), "LONG");
  assert.equal(readSide("long or short, who knows"), null);
  assert.equal(readSide("watching $BTC"), null);
});

test("the user's example: “Shorted $BTC here $45,060, Stops 45,510”", () => {
  const p = parseCallText("Shorted $BTC here $45,060, Stops 45,510");
  assert.equal(p.coin, "BTC");
  assert.equal(p.side, "SHORT");
  assert.equal(p.entry, 45060);
  assert.equal(p.stop, 45510);
  assert.deepEqual(p.targets, []);
  assert.deepEqual(p.missing, []);
  const d = draftFromParse(p);
  assert.equal(d.targetDefaulted, true);
  assert.equal(Number(d.target), 45060 - 1.5 * 450); // 1.5R under the entry
});

test("common formats: labels, TP1/TP2, SL, k-suffix, @, pairs, line breaks", () => {
  const cases = [
    ["Long $ETH entry 3,120 SL 3,050 TP1 3,250 TP2 3,400", { coin: "ETH", side: "LONG", entry: 3120, stop: 3050, targets: [3250, 3400] }],
    ["#SOL long @ 142.5, stop 138, target 150", { coin: "SOL", side: "LONG", entry: 142.5, stop: 138, targets: [150] }],
    ["BTCUSDT short 45.5k sl 46k tp 44k", { coin: "BTC", side: "SHORT", entry: 45500, stop: 46000, targets: [44000] }],
    ["$DOGE\nLong\nEntry: 0.1625\nStop: 0.155\nTP1: 0.175\nTP2: 0.19", { coin: "DOGE", side: "LONG", entry: 0.1625, stop: 0.155, targets: [0.175, 0.19] }],
    ["Shorting $LINK at 18.40. Invalidation 19.10. Targets 17.20 / 16.50", { coin: "LINK", side: "SHORT", entry: 18.4, stop: 19.1, targets: [17.2, 16.5] }],
    ["Bought $PEPE 0.0000105, stop loss 0.0000098, take profit 0.0000125", { coin: "PEPE", side: "LONG", entry: 0.0000105, stop: 0.0000098, targets: [0.0000125] }],
    ["Long $BTC 61200 | SL 60400 | TP 63000 https://x.com/a/status/1600000000000000000 chart: https://tradingview.com/x/99999/", { coin: "BTC", side: "LONG", entry: 61200, stop: 60400, targets: [63000] }],
  ];
  for (const [text, want] of cases) {
    const p = parseCallText(text);
    for (const k of Object.keys(want)) assert.deepEqual(p[k], want[k], `${k} in: ${text}`);
    assert.deepEqual(p.missing, [], text);
  }
});

test("an entry range becomes its middle, said in a note", () => {
  const p = parseCallText("$ETH long entry zone 3,000-3,100, SL 2,900, TP 3,400");
  assert.equal(p.entry, 3050);
  assert.equal(p.stop, 2900);
  assert.ok(p.notes.some((n) => /range/.test(n)));
});

test("never invents: missing fields are named, both sides = no side", () => {
  const p = parseCallText("$BTC looking spicy, stop 60k");
  assert.equal(p.side, null);
  assert.equal(p.entry, null);
  assert.ok(p.missing.includes("side") && p.missing.includes("entry"));
  const both = parseCallText("Long $BTC 60k or short $BTC 62k, stop 63k");
  assert.equal(both.side, null);
  assert.ok(both.notes.some((n) => /both/.test(n)));
  assert.deepEqual(parseCallText("").missing, ["coin", "side", "entry", "stop"]);
  // Percentages and leverage never read as prices.
  const lev = parseCallText("Long $SOL 10x, stop 5% below");
  assert.equal(lev.entry, null);
  assert.equal(lev.stop, null);
});

test("draftFromParse: a target on the wrong side is skipped; the extra targets counted", () => {
  const d = draftFromParse({ coin: "ETH", side: "LONG", entry: 100, stop: 95, targets: [90, 110, 120], notes: [], missing: [] });
  assert.equal(d.target, "110");
  assert.equal(d.targetDefaulted, false);
  assert.equal(d.extraTargets, 1);
  assert.equal(targetAtR("SHORT", 100, 104), 94);
  assert.equal(targetAtR("LONG", 100, 104), null);
});

test("importProblems: plain words, every rule", () => {
  const src = parseXUrl(URL_OK);
  const ok = { coin: "btc", side: "SHORT", entry: "45060", stop: "45510", target: "44385" };
  assert.deepEqual(importProblems(ok, { source: src, listed: () => true }), []);
  assert.deepEqual(importProblems(ok, { source: src }), []);
  assert.ok(importProblems(ok, { source: null }).some((s) => /x\.com/.test(s)));
  assert.ok(importProblems(ok, { source: src, listed: () => false }).some((s) => /isn’t a market/.test(s)));
  assert.ok(importProblems({ ...ok, side: "" }, { source: src }).includes("Pick long or short."));
  assert.ok(importProblems({ ...ok, stop: "44000" }, { source: src }).some((s) => /stop must be above/.test(s)));
  assert.ok(importProblems({ ...ok, target: "46000" }, { source: src }).some((s) => /target must be below/.test(s)));
  assert.ok(importProblems({ ...ok, side: "LONG", stop: "44000", target: "44385" }, { source: src }).some((s) => /target must be above/.test(s)));
  assert.ok(importProblems({ ...ok, entry: "-1" }, { source: src }).some((s) => /Entry must be/.test(s)));
  assert.ok(importProblems({ ...ok, stop: "90000", target: "1" }, { source: src }).some((s) => /50%/.test(s)));
  assert.ok(importProblems({ ...ok, coin: "<b>" }, { source: src }).includes("Pick the coin."));
});

test("an imported call is a native call: same shape, passes the grader's own check, same R:R", () => {
  const src = parseXUrl(URL_OK);
  const c = importedCall({ coin: "btc", side: "SHORT", entry: "45,060", stop: "45510", target: "44385" }, src, 1_800_000_000_000);
  assert.equal(c.symbol, "BTC");
  assert.equal(c.direction, "SHORT");
  assert.equal(c.entryPrice, 45060);
  assert.equal(c.startedFrom, X_SOURCE);
  assert.equal(c.sourcePost, URL_OK);
  assert.equal(c.notes, "", "our words never land in a permanent call");
  assert.equal(c.isPublic, true);
  assert.equal(callInvalidReason(c), null);
  assert.equal(c.riskReward, 1.5);
  assert.ok(Math.abs(callRR(c) - 1.5) < 1e-9);
});

test("x-post is a call source the server keeps", () => {
  assert.ok(CALL_SOURCES[X_SOURCE]);
  assert.ok(Array.isArray(FACT_KEYS[X_SOURCE]));
  assert.equal(cleanStartedFrom(X_SOURCE), X_SOURCE);
});

test("lines in words", () => {
  assert.match(entryVsMarkLine(100, 100.1), /fills when you post/);
  assert.match(entryVsMarkLine(105, 100), /5\.00% above.*waits/);
  assert.equal(entryVsMarkLine("", 100), null);
  const now = snowflakeTime(ID) + 3 * 86_400_000;
  assert.match(postTimeLine(snowflakeTime(ID), now), /Dec 6, 2022.*3 days ago.*record starts when you post it here/);
});

test("sourcePostLink draws only the canonical link", () => {
  assert.deepEqual(sourcePostLink(URL_OK), { url: URL_OK, handle: "trader_01", label: "From X · @trader_01" });
  assert.equal(sourcePostLink("https://evil.com/a/status/1"), null);
  assert.equal(sourcePostLink(undefined), null);
});


test("extractXStatusUrl: clean URL, tracking params, embedded in text, twitter.com vs x.com, invalid URL", () => {
  // Clean canonical URL
  assert.equal(extractXStatusUrl(URL_OK), URL_OK);
  // Strips tracking params (?s=...&t=...)
  assert.equal(extractXStatusUrl(`https://x.com/trader_01/status/${ID}?s=20&t=999`), URL_OK);
  assert.equal(extractXStatusUrl(`https://twitter.com/trader_01/status/${ID}?s=46`), URL_OK);
  // Embedded in messy mobile share text
  assert.equal(extractXStatusUrl(`Check out this trade call: https://x.com/trader_01/status/${ID}?s=20 from @trader_01 on X`), URL_OK);
  assert.equal(extractXStatusUrl(`RT: twitter.com/trader_01/status/${ID} (alpha)`), URL_OK);
  // twitter.com vs x.com with subdomains
  assert.equal(extractXStatusUrl(`https://mobile.twitter.com/trader_01/status/${ID}/photo/1`), URL_OK);
  assert.equal(extractXStatusUrl(`http://www.x.com/trader_01/status/${ID}`), URL_OK);
  assert.equal(extractXStatusUrl(`x.com/trader_01/status/${ID}`), URL_OK);
  // Invalid URLs / non-status links
  assert.equal(extractXStatusUrl(""), null);
  assert.equal(extractXStatusUrl(null), null);
  assert.equal(extractXStatusUrl("just random words"), null);
  assert.equal(extractXStatusUrl("https://x.com/trader_01"), null);
  assert.equal(extractXStatusUrl(`https://evil.com/trader_01/status/${ID}`), null);
  assert.equal(extractXStatusUrl(`https://x.com.evil.com/trader_01/status/${ID}`), null);
  assert.equal(extractXStatusUrl("https://x.com/trader_01/status/000"), null);
  assert.equal(extractXStatusUrl("https://x.com/trader_01/status/20"), null);
});

test("extractXStatusUrl: only real x.com / twitter.com links, never a look-alike host or path, never a cut-off id", () => {
  assert.equal(extractXStatusUrl(`https://evilx.com/trader_01/status/${ID}`), null);
  assert.equal(extractXStatusUrl(`fakex.com/trader_01/status/${ID}`), null);
  assert.equal(extractXStatusUrl(`https://evil.com/x.com/trader_01/status/${ID}`), null);
  assert.equal(extractXStatusUrl(`https://x.com/trader_01/status/${"1".repeat(21)}`), null);
  assert.equal(extractXStatusUrl(`https://x.com/trader_01/statuss/${ID}`), null);
  assert.equal(extractXStatusUrl(`https://x.com/trader_01/statuses/${ID}`), URL_OK);
  assert.equal(extractXStatusUrl(`X.COM/Trader_01/STATUS/${ID}`), `https://x.com/Trader_01/status/${ID}`);
  assert.equal(extractXStatusUrl(`https://x.com/trader_01/status/${ID}/`), URL_OK);
  assert.equal(extractXStatusUrl(`see (https://x.com/trader_01/status/${ID}).`), URL_OK);
  assert.equal(extractXStatusUrl(`${URL_OK}?s=20\nvia @someone`), URL_OK);
});
