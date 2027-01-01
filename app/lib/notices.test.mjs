// The bell's Notices tab: which rows, which light the bell, and that only https links open.
// Run: node --test app/lib/notices.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NOTICE_MAX, noticeRows, unseenNotices, noticeDetailUrl, noticeBody, noticeParts } from "./notices.mjs";

const NOW = Date.UTC(2027, 0, 1, 12), DAY = 86_400_000;
const tip = (id, over = {}) => ({ announcement_id: id, title: `$COIN${id} Perpetual Market Delisting`, category: "delisting", message: "", updated_time: NOW - id * DAY, published_time: NOW - id * DAY, notification_card_end_time: NOW + DAY, url: `/announcement/coin-${id}?is_official=true`, ...over });
const upkeep = { announcement_id: "-1", type: "MAINTENANCE", message: "Maintenance from 02:00 to 03:00 UTC.", updated_time: NOW + DAY, startTime: NOW + DAY, endTime: NOW + DAY + 3_600_000 };

test("the newest few, labelled; our own app has no article page, so no in-app link is offered", () => {
  const rows = noticeRows([tip(1), tip(2, { category: "listing" }), tip(3, { category: "update" }), tip(4), tip(5), tip(6)], NOW);
  assert.equal(rows.length, NOTICE_MAX);
  assert.deepEqual(rows.slice(0, 3).map((r) => r.label), ["Delisting", "Listing", "System update"]);
  assert.deepEqual([rows[0].title, rows[0].href, rows[0].fetchable], ["$COIN1 Perpetual Market Delisting", null, true]);
  assert.equal(noticeRows([tip(1, { url: "https://example.org/x" })], NOW)[0].href, "https://example.org/x");
});

test("a maintenance window is never pushed off, says itself in full, and needs no second read", () => {
  const rows = noticeRows([tip(1), tip(2), tip(3), tip(4), tip(5), upkeep], NOW);
  const m = rows.find((r) => r.id === "-1");
  assert.deepEqual([rows.length, m.label, m.title, m.at, m.fetchable, m.active], [NOTICE_MAX, "System maintenance", upkeep.message, 0, false, true]);
});

test("only a running, unopened notice lights the bell; an edited one lights it again", () => {
  const rows = noticeRows([tip(1), tip(2, { notification_card_end_time: NOW - 1 }), tip(3, { notification_card_end_time: null })], NOW);
  assert.deepEqual(rows.map((r) => r.active), [true, false, true]);
  assert.equal(unseenNotices(rows, []), 2);
  assert.equal(unseenNotices(rows, rows.map((r) => r.key)), 0);
  assert.equal(unseenNotices(noticeRows([tip(1, { updated_time: NOW })], NOW), rows.map((r) => r.key)), 1);
});

test("nothing read is no rows, never a crash", () => {
  for (const bad of [undefined, null, {}, [null], [{ title: "no id" }], [{ announcement_id: 1 }]]) assert.deepEqual(noticeRows(bad, NOW), []);
});

test("the article: own language else English, and only https links stay tappable", () => {
  assert.equal(noticeDetailUrl("https://api.example", "29", "nexus_trading"), "https://api.example/v2/public/announcement/detail?announcement_id=29&broker_id=nexus_trading");
  const reply = { success: true, data: { translations: { en: { content: "in English" }, es: { content: "en español" } } } };
  assert.deepEqual([noticeBody(reply, "es-ES"), noticeBody(reply, "ko"), noticeBody({ success: false }), noticeBody(null)], ["en español", "in English", "", ""]);
  assert.deepEqual(noticeParts("**Vote** now.\n\n[Vote on Snapshot](https://snapshot.box/#/s:a/proposal/0x1) [bad](javascript:alert(1))").map((p) => [p.text, p.href]).slice(0, 2),
    [["Vote now.\n\n", null], ["Vote on Snapshot", "https://snapshot.box/#/s:a/proposal/0x1"]]);
  for (const p of noticeParts("[x](javascript:alert(1)) [y](http://plain) <img src=x onerror=1>")) assert.equal(p.href, null);
});

test("the bell reads the scaffold's own list, and Trade turns the floating card off", () => {
  const src = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  const bell = src("../components/SignalsNavButton.tsx");
  assert.match(bell, /useScaffoldContext\(\)\?\.announcementState/);
  assert.match(bell, /<NoticeList /);
  assert.match(src("../pages/perp/Layout.tsx"), /useRouteClass\("nx-perp-route"\)/);
  assert.doesNotMatch(src("../components/NoticeList.tsx"), /dangerouslySetInnerHTML/);
});
