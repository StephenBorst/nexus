import test from "node:test";
import assert from "node:assert/strict";
import { FREE_CHECK_MS, LIQ_AGAIN_MS, freeCheckDue, keyStanding, liquidationFirst, nearestStop, nextTrouble, noteMargin, troubleLine, troubleOf, troubleOverText, troubleText } from "./agentTrouble.mjs";
import { agentStory } from "./agentStory.mjs";

const NOW = 1_800_000_000_000, MIN = 60_000, rec = (o) => keyStanding({ success: true, data: { scope: "read,trading", key_status: "ACTIVE", expiration: NOW + 1, ...o } }, NOW).state;
const pos = (o = {}) => ({ symbol: "PERP_ETH_USDC", direction: "LONG", entry_price: 2000, slPercent: 4, backstop: { id: 1, trigger: 1880 }, ...o });

test("the key's standing: only an active read + trade key is ok, and no answer never blames it", () => {
  assert.equal(rec({}), "ok"); assert.equal(rec({ key_status: undefined, expiration: undefined }), "ok"); assert.equal(rec({ scope: "TRADING, read" }), "ok");
  for (const [o, s] of [[{ key_status: "REMOVED" }, "missing"], [{ expiration: NOW }, "expired"], [{ scope: "read" }, "no_trading"], [{ scope: "read,trading,asset" }, "extra"], [{ scope: "" }, "scope_unread"]]) assert.equal(rec(o), s);
  assert.equal(keyStanding({ success: false, code: -1607 }, NOW).state, "missing");
  for (const bad of [null, undefined, "x", {}, { success: "yes" }]) { assert.equal(keyStanding(bad, NOW).state, "unread"); assert.equal(troubleOf(keyStanding(bad, NOW)).kind, "reads"); }
  for (const s of ["ok", "extra", "scope_unread"]) assert.equal(troubleOf({ state: s }).kind, "reads"); // it can still trade: the failed read has another cause
});
test("when it is said: a dead key after two minutes then hourly (daily when flat), slow answers after ten and never when flat", () => {
  const count = (found, open, mins) => { let t = null, n = 0, writes = 0; for (let i = 0; i < mins; i++) { const r = nextTrouble(t, found, { now: NOW + i * MIN, open }); t = r.trouble; n += r.say; writes += r.changed; } return [n, writes]; };
  const key = troubleOf({ state: "expired" }), reads = troubleOf({ state: "ok" });
  assert.deepEqual([1, 2, 3, 62, 63].map((m) => count(key, true, m)[0]), [0, 0, 1, 1, 2]); assert.equal(count(key, false, 1442)[0], 1); assert.equal(count(key, false, 1443)[0], 2);
  assert.deepEqual([10, 11].map((m) => count(reads, true, m)[0]), [0, 1]); assert.equal(count(reads, false, 3000)[0], 0); assert.deepEqual(count(key, true, 60), [1, 2], "not a write a minute");
});
test("which stop counts: the agent's own, moved up by break-even or a trail; a DCA ladder's resting one", () => {
  assert.equal(nearestStop(pos()), 1920); assert.equal(nearestStop(pos({ be_armed: true })), 2000); assert.equal(nearestStop(pos({ trail_stop: 3 })), 2060); assert.equal(nearestStop(pos({ dca: {} })), 1880);
  assert.equal(nearestStop(pos({ direction: "SHORT", backstop: { trigger: 2120 } })), 2080); assert.equal(nearestStop({ direction: "LONG" }), null);
  assert.equal(liquidationFirst(pos(), 1919, 1990), null); assert.equal(liquidationFirst(pos(), 1920, 1990).kind, "liq"); assert.equal(liquidationFirst(pos({ direction: "SHORT", backstop: null }), 2090, 2000), null); assert.equal(liquidationFirst(pos({ direction: "SHORT", backstop: null }), 2070, 2000).stop, 2080);
  for (const liq of [0, -4, null, undefined, "x", NaN]) assert.equal(liquidationFirst(pos(), liq, 1990), null);
});
test("margin: liquidation to the owner and us, again after six hours; no free margin to the owner, once a trade; both clear by themselves", () => {
  const p = pos(), at = (o) => noteMargin(p, { liq: 1000, mark: 1990, free: 50, now: NOW, ...o });
  assert.equal(at({}), null); assert.equal(p.margin_low, undefined); const a = at({ liq: 1950 }); assert.equal(a.urgent, true); assert.match(a.text, /near \$1,950, and the stop is at \$1,920/);
  assert.equal(at({ liq: 1950, now: NOW + LIQ_AGAIN_MS - 1 }), null); assert.ok(at({ liq: 1950, now: NOW + LIQ_AGAIN_MS }));
  at({}); assert.equal(p.margin_low, undefined); assert.equal(at({ free: 0 }).urgent, false); at({}); assert.equal(at({ free: -5, now: NOW + 1e10 }), null); assert.equal(p.margin_low.kind, "free");
  for (const free of [undefined, null, NaN]) { const q = pos(); assert.equal(noteMargin(q, { liq: null, mark: 1990, free, now: NOW }), null); assert.equal(q.margin_low, undefined); }
  assert.equal(freeCheckDue({}, NOW), true); assert.equal(freeCheckDue({ free_at: NOW }, NOW + FREE_CHECK_MS - 1), false);
});
test("the words: plain, whole, and on the Agent tab only while it is true", () => {
  const states = [{ active: true, account_trouble: { ...troubleOf({ state: "expired" }), at: NOW } }, { active: true, current_position: pos({ key_gone: { at: 1 } }) }, { active: true, current_position: pos(), account_trouble: { ...troubleOf({ state: "missing" }), at: NOW } },
    { active: true, current_position: pos(), account_trouble: { kind: "reads", at: NOW, said: NOW } }, { active: true, current_position: pos({ margin_low: { kind: "liq", liq: 1950, stop: 1920 } }) }, { active: true, current_position: pos({ margin_low: { kind: "free", free: -2 } }) }];
  const texts = [troubleText(troubleOf({ state: "expired" }), null), ...["expired", "missing", "no_trading", "ok"].flatMap((s) => [troubleText(troubleOf({ state: s }), pos()), troubleText(troubleOf({ state: s }), pos({ backstop: null, direction: "SHORT" }))]), troubleOverText({ kind: "key" }), troubleOverText({ kind: "reads" })];
  for (const s of states) { const l = troubleLine(s); assert.ok(l); texts.push(l); assert.ok(agentStory({ state: s, now: NOW }).lines.some((x) => x.text === l && x.tone === "watch")); const off = agentStory({ state: { ...s, active: false }, now: NOW }).lines.find((x) => x.k === "trouble")?.text;
    if (s.current_position?.key_gone) { assert.match(off, /^It is off and couldn’t close LONG [A-Z]+: its trading key is missing\. Close it yourself/); texts.push(off); } else assert.equal(off, undefined); } // off = quiet, unless a real trade is still open that it could not close
  for (const t of texts) { assert.doesNotMatch(t, /[a-z]_[a-z]|undefined|NaN|null|\[object/, t); assert.match(t, /[.]$/); }
  for (const s of [null, {}, { active: true }, { current_position: pos() }, { current_position: { ...pos({ margin_low: { kind: "liq" } }), paper: true } }, { account_trouble: { kind: "reads", at: NOW } }]) assert.equal(troubleLine(s), null);
});

test("stuck orders and closes: when it is said, in plain words, with the reason and what to do", async () => {
  const { STUCK_SAY_MS, stuckDue, closeSayDue, closeWhy, awayWhy, stuckEntryText, stuckGoneText, restWontCancelText, troubleLine: line, troubleText: text } = await import("./agentTrouble.mjs");
  const M = 60_000, now = 1e9, pos = { symbol: "PERP_ETH_USDC", direction: "SHORT", backstop: { id: 1, trigger: 2120 } };
  assert.equal(stuckDue(now - STUCK_SAY_MS + 1, 0, now), false); assert.equal(stuckDue(now - STUCK_SAY_MS, 0, now), true); assert.equal(stuckDue(0, now - 59 * M, now), false); assert.equal(stuckDue(0, now - 60 * M, now), true);
  const p = {}; let said = 0; for (let m = 0; m < 24 * 60; m++) if (closeSayDue(p, now + m * M)) { p.alertedAt = now + m * M; p.alerts = (p.alerts || 0) + 1; said++; } assert.ok(said >= 24 && said <= 27, `${said} in a day`);
  assert.match(closeWhy({ dead: true, away: true }), /trading key/); assert.match(closeWhy({ maint: true, refused: "x" }), /maintenance/); assert.match(closeWhy({ full: true }), /limiting/); assert.match(closeWhy({ refused: "The account is <b>being</b> liquidated." }), /refused it \(The account is bbeing\/b liquidated\)/); assert.match(closeWhy(), /hasn’t confirmed/); assert.equal(awayWhy(), null);
  const lines = [
    line({ current_position: { ...pos, close_progress: { reason: "SL", at: now - 7 * M, why: "Orderly is down for maintenance" } } }, now), line({ current_position: { ...pos, close_progress: { reason: "SL", at: now - 5 * 60 * M } } }, now),
    line({ stuck: { symbol: "PERP_ETH_USDC", direction: "LONG", at: now - M } }, now), line({ current_position: { ...pos, entry_open: "nx1", entry_open_at: now - 6 * M } }, now),
    line({ account_trouble: { kind: "reads", why: "Orderly isn’t answering", away: true, at: now - 3 * M } }, now), line({ current_position: pos, account_trouble: { kind: "reads", why: "Orderly isn’t answering", away: true, at: now - 3 * M } }, now),
  ];
  assert.match(lines[0], /^Closing SHORT ETH, 7 minutes so far: Orderly is down for maintenance\. It tries again every minute\.$/); assert.match(lines[1], /5 hours/); assert.match(lines[2], /open LONG ETH/); assert.match(lines[3], /won’t cancel/); assert.match(lines[4], /opens nothing/); assert.match(lines[5], /open trade/);
  assert.equal(line({ current_position: { ...pos, entry_open: "nx1", entry_unseen: now - 9 * M, entry_open_at: now - 9 * M } }, now), null); assert.equal(line({ account_trouble: { kind: "reads", why: "x", away: true, at: now - M } }, now), null, "one bad minute is not news"); assert.equal(line({ current_position: { ...pos, paper: true, close_progress: { reason: "SL", at: now } } }, now), null);
  for (const t of [...lines, stuckEntryText({ ...pos, at: now - 6 * M }, now), stuckGoneText(pos), restWontCancelText({ ...pos, entry_open_at: now - 6 * M }, now), text({ kind: "reads", why: "Orderly is down for maintenance", away: true }, pos)]) assert.doesNotMatch(t, /[a-z]_[a-z]|undefined|NaN|null|\[object/, t);
});
