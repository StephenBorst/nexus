// The price feed watchdog (app/lib/priceFeedWatch.mjs, hooks/useAppResumeReconnect.ts). Run: node --test app/lib/priceFeedWatch.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  feedVerdict, nudgeBackoff, CLOSED_GRACE_MS, NUDGE_AFTER_MS, PILL_AFTER_MS, NUDGE_BACKOFF_MAX_MS,
  accountFresh, ACCOUNT_FRESH_MS, pausedView, PILL_SHOW_MS, getPausedView, setPausedView, subscribePausedView,
  setFeedRetry, retryFeed,
} from "./priceFeedWatch.mjs";
import { PRICE_PILL_MAX_MS } from "./pricePill.mjs";

const OPEN = 1, CONNECTING = 0, CLOSING = 2, CLOSED = 3;
const T = 1_000_000_000;
const look = (o) => feedVerdict({ now: T, lastMessageAt: T, visibleSince: 0, readyState: OPEN, visible: true, online: true, lastNudgeAt: 0, nudges: 0, ...o });

test("a healthy feed: no pill, no nudge", () => {
  assert.deepEqual(look({ lastMessageAt: T - 1_000 }), { quietMs: 1_000, pill: false, nudge: null });
});

test("a silent open socket is left alone through the server's 10 s ping, then closed so the SDK reopens it", () => {
  assert.equal(look({ lastMessageAt: T - 10_500 }).nudge, null);
  assert.equal(look({ lastMessageAt: T - NUDGE_AFTER_MS }).nudge, "close");
  assert.equal(look({ lastMessageAt: T - NUDGE_AFTER_MS, readyState: CONNECTING }).nudge, "close");
  assert.equal(look({ lastMessageAt: T - NUDGE_AFTER_MS, readyState: CLOSING }).nudge, "reopen");
});

test("a closed socket the SDK hasn't reopened gets a reopen after a short grace", () => {
  assert.equal(look({ lastMessageAt: T - 1_000, readyState: CLOSED }).nudge, null);
  assert.equal(look({ lastMessageAt: T - CLOSED_GRACE_MS, readyState: CLOSED }).nudge, "reopen");
  assert.equal(look({ lastMessageAt: T - CLOSED_GRACE_MS, readyState: null }).nudge, "reopen");
});

test("the pill shows only when prices are actually quiet past PILL_AFTER_MS", () => {
  assert.equal(look({ lastMessageAt: T - (PILL_AFTER_MS - 1) }).pill, false);
  assert.equal(look({ lastMessageAt: T - PILL_AFTER_MS }).pill, true);
  assert.ok(PILL_AFTER_MS > NUDGE_AFTER_MS, "the silent reconnect gets its chance before the pill");
});

test("time spent hidden never counts: back from a 10-minute background, the feed gets a fresh window", () => {
  const back = look({ lastMessageAt: T - 600_000, visibleSince: T - 2_000 });
  assert.equal(back.quietMs, 2_000);
  assert.equal(back.pill, false);
  assert.equal(back.nudge, null);
  assert.equal(look({ lastMessageAt: T - 600_000, visibleSince: T - PILL_AFTER_MS }).pill, true, "still quiet 15 s after coming back = real");
});

test("hidden: nothing; offline: the pill may say so but nothing is nudged", () => {
  assert.deepEqual(look({ lastMessageAt: T - 60_000, visible: false }).pill, false);
  assert.equal(look({ lastMessageAt: T - 60_000, visible: false }).nudge, null);
  const off = look({ lastMessageAt: T - 60_000, online: false });
  assert.equal(off.pill, true);
  assert.equal(off.nudge, null);
});

test("nudges back off: 0, 4, 8, 16, then 30 s", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(nudgeBackoff), [0, 4_000, 8_000, 16_000, NUDGE_BACKOFF_MAX_MS, NUDGE_BACKOFF_MAX_MS]);
  const quiet = { lastMessageAt: T - 60_000 };
  assert.equal(look({ ...quiet, nudges: 2, lastNudgeAt: T - 7_000 }).nudge, null);
  assert.equal(look({ ...quiet, nudges: 2, lastNudgeAt: T - 8_000 }).nudge, "close");
});

// The hook talks to the SDK's WS by its runtime names. Pinned to the installed @orderly.network/net (skipped when
// node_modules isn't installed): an SDK bump that renames them fails here instead of silently disabling the watchdog.
const NET = new URL("../../node_modules/@orderly.network/net/dist/index.mjs", import.meta.url);
test("the SDK's WS has what the hook uses, and emits no 'message' event", { skip: !existsSync(NET) }, () => {
  const src = readFileSync(NET, "utf8");
  assert.match(src, /\n  reconnectPublic\(\) \{/);
  assert.match(src, /\n  reconnectPrivate\(delay = this\.reconnectInterval\) \{/);
  assert.match(src, /get client\(\) \{\s*return \{\s*public: this\._publicSocket,\s*private: this\.privateSocket/);
  assert.match(src, /\["ping", new PingHandler\(\)\]/, "the server's ping is a message on both sockets");
  assert.match(src, /get client\(\) \{\s*return \{\s*public: this\._publicSocket/);
  assert.match(src, /this\.emit\("status:change"/);
  assert.doesNotMatch(src, /this\.emit\("message"/, "if the SDK starts emitting it, the hook could use it instead");
  assert.match(src, /close\(3888\)/, "3888 = the SDK's own code for a silent socket");
});

test("the hook listens on the socket itself, never ws.on('message') / getState / reconnect()", () => {
  const hook = readFileSync(new URL("../hooks/useAppResumeReconnect.ts", import.meta.url), "utf8");
  const code = hook.split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
  assert.match(code, /addEventListener\("message", handler\[side\]\)/);
  assert.match(code, /for \(const side of \["public", "private"\] as Side\[\]\)/, "both sockets bound");
  assert.match(code, /const priv = ws\.client\?\.private \?\? null;\s*if \(priv\)/, "no private socket = nothing to watch");
  assert.match(code, /ws\.on\?\.\("status:change", onStatus\)/);
  assert.doesNotMatch(code, /\.on\("message"|getState|\.reconnect\?\.\(\)/);
  assert.match(code, /feedVerdict\(/);
});

test("the account socket: fresh only with a message in the last 15 s; never heard from = not fresh", () => {
  assert.equal(accountFresh(T, T - 1_000), true);
  assert.equal(accountFresh(T, T - ACCOUNT_FRESH_MS), true);
  assert.equal(accountFresh(T, T - ACCOUNT_FRESH_MS - 1), false);
  assert.equal(accountFresh(T, 0), false);
  assert.equal(accountFresh(T, NaN), false);
});

test("paused prices: the pill for 10 s, then the dot until prices flow; never hidden while still paused", () => {
  assert.equal(PILL_SHOW_MS, PRICE_PILL_MAX_MS, "one number");
  assert.equal(pausedView({ paused: false, pausedSince: T - 60_000, now: T }), null);
  assert.equal(pausedView({ paused: true, pausedSince: T, now: T }), "pill");
  assert.equal(pausedView({ paused: true, pausedSince: T - PILL_SHOW_MS + 1, now: T }), "pill");
  assert.equal(pausedView({ paused: true, pausedSince: T - PILL_SHOW_MS, now: T }), "dot");
  assert.equal(pausedView({ paused: true, pausedSince: T - 3_600_000, now: T }), "dot", "an hour paused is still said");
  assert.equal(pausedView({ paused: true, pausedSince: T, now: T, dismissed: true }), "dot");
});

test("the shared view store tells the header dot, and the dot's tap reaches the hook's retry", () => {
  const seen = [];
  const off = subscribePausedView(() => seen.push(getPausedView()));
  setPausedView("pill"); setPausedView("pill"); setPausedView("dot"); setPausedView(null);
  off();
  assert.deepEqual(seen, ["pill", "dot", null], "a repeat isn't a change");
  let n = 0;
  setFeedRetry(() => n++); retryFeed(); setFeedRetry(null); retryFeed();
  assert.equal(n, 1);
});
