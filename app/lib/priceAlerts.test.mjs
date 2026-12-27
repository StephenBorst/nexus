// Price alerts (priceAlerts.mjs). Run: node --test app/lib/priceAlerts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { newAlert, normChannels, crossedIn, mergeFired, isArmed, alertMessage, alertShareUrl, alertShareText, alertPrice, parseShare, verifyCross, MIN } from "./priceAlerts.mjs";

const T0 = Date.parse("2026-11-21T04:30:20Z");

test("a new alert: direction from the level vs the mark; refuses too close, too far, bad input", () => {
  const up = newAlert({ coin: "btc", level: 60000, mark: 58000, now: T0, id: "a1" }).alert;
  assert.deepEqual({ coin: up.coin, dir: up.dir, level: up.level, setAt: up.setAt }, { coin: "BTC", dir: "above", level: 60000, setAt: T0 });
  assert.deepEqual(up.channels, { phone: true, telegram: true });
  assert.equal(newAlert({ coin: "BTC", level: "55500", mark: 58000 }).alert.dir, "below");
  assert.equal(newAlert({ coin: "BTC", level: 58010, mark: 58000 }).error, "too_close");
  assert.equal(newAlert({ coin: "BTC", level: 200000, mark: 58000 }).error, "too_far");
  assert.equal(newAlert({ coin: "", level: 1, mark: 1 }).error, "bad_coin");
  assert.equal(newAlert({ coin: "BTC", level: -1, mark: 1 }).error, "bad_level");
  assert.equal(newAlert({ coin: "BTC", level: 60000, mark: null }).error, "no_mark");
  assert.deepEqual(normChannels({ phone: false }), { phone: false, telegram: true });
});

test("a wick inside 5 minutes counts; the minute it was set doesn't; first crossing wins", () => {
  const a = newAlert({ coin: "BTC", level: 55500, mark: 58000, now: T0, id: "x" }).alert; // below
  const setMinute = Math.floor(T0 / MIN) * MIN;
  const bars = [
    { t: setMinute, h: 58100, l: 55000 },              // the set minute: ignored (its low came before the alert)
    { t: setMinute + 3 * MIN, h: 56000, l: 55400 },    // the wick
    { t: setMinute + 4 * MIN, h: 56500, l: 55300 },
  ];
  assert.deepEqual(crossedIn(a, bars), { at: setMinute + 3 * MIN, px: 55400 });
  assert.equal(crossedIn(a, bars.slice(0, 1)), null);
  const up = newAlert({ coin: "BTC", level: 60000, mark: 58000, now: T0, id: "y" }).alert;
  assert.deepEqual(crossedIn(up, [{ t: setMinute + 9 * MIN, h: 60130, l: 59000 }]), { at: setMinute + 9 * MIN, px: 60130 });
  assert.equal(crossedIn({ ...up, firedAt: 1 }, [{ t: setMinute + 9 * MIN, h: 61000, l: 59000 }]), null, "fires once");
});

test("fired stamps live apart from the list and merge in", () => {
  const list = [{ id: "a", coin: "BTC" }, { id: "b", coin: "ETH" }];
  const m = mergeFired(list, { b: { at: 5, px: 7 } });
  assert.equal(isArmed(m[0]), true);
  assert.deepEqual([m[1].firedAt, m[1].firedPx], [5, 7]);
});

test("the message and the share link say what price did, in words", () => {
  const a = { coin: "BTC", level: 60000, dir: "above", firedAt: Date.parse("2026-11-21T06:42:00Z"), firedPx: 60130 };
  assert.equal(alertMessage(a), "BTC moved above $60,000 at 06:42 UTC (high $60,130).");
  assert.equal(alertShareUrl(a), "https://og.nexustradinglabs.com/share/alert?c=BTC&l=60000&d=above&t=1795243320000");
  assert.match(alertShareText(a), /^BTC moved above \$60,000 at 06:42 UTC\. Checked against Orderly’s public 1-minute bars\.$/);
});

test("the card checks the link against bars it read itself", () => {
  const s = parseShare({ c: "btc", l: "60000", d: "above", t: "1795243330000" });
  assert.deepEqual(s, { coin: "BTC", level: 60000, dir: "above", t: 1795243320000 });
  assert.equal(parseShare({ c: "BTC", l: "60000", d: "sideways", t: "1795243320000" }), null);
  assert.equal(parseShare({ c: "BTC", l: "x", d: "above", t: "1" }), null);
  const bars = [{ t: s.t - MIN, h: 59900, l: 59800 }, { t: s.t, h: 60130, l: 59950 }];
  assert.deepEqual(verifyCross(s, bars), { ok: true, px: 60130 });
  assert.deepEqual(verifyCross({ ...s, level: 61000 }, bars), { ok: false, why: "not_traded" }, "a faked level never draws as a cross");
  assert.deepEqual(verifyCross(s, []), { ok: false, why: "unread" });
  assert.deepEqual(verifyCross(null, bars), { ok: false, why: "bad_link" });
});

test("the coin panel: private list, no signature prompt on open, Share only on a fired alert, a switch per channel", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/PriceAlertsBox.tsx", import.meta.url), "utf8");
  assert.match(src, /sendSigned\(/, "every read and write carries the Lab signature");
  assert.match(src, /!cachedLabAuth\(wallet\)\) return/, "opening a coin never pops a signature prompt");
  assert.match(src, /!isArmed\(a\) && <button[^>]*onClick=\{\(\) => shareX\(a\)\}/, "Share only on a fired alert, by a tap");
  assert.match(src, /toggle\(phone, setPhone, "Phone"\)/);
  assert.match(src, /toggle\(telegram, setTelegram, "Telegram/);
  assert.doesNotMatch(src, /C\.pos|C\.neg/, "a level is not money: no green/red");
  const drawer = readFileSync(new URL("../components/MarketDrawer.tsx", import.meta.url), "utf8");
  assert.match(drawer, /<PriceAlertsBox coin=\{coin\}/);
});

test("a cheap coin's price is said as it was set: no rounding, no scientific notation, no trailing zeros", () => {
  const says = { 0.02615: "$0.02615", 0.001234: "$0.001234", 0.0037824: "$0.0037824", 0.28636: "$0.28636", 0.026: "$0.026", 0.5: "$0.5", 0.9999: "$0.9999", 0.00001: "$0.00001", 0.00000012: "$0.00000012" };
  for (const [v, text] of Object.entries(says)) { assert.equal(alertPrice(Number(v)), text); assert.equal(alertPrice(String(v)), text); }
  assert.equal(alertPrice(0.02 * 1.1), "$0.022", "a computed level carries no float noise");
  assert.equal(alertPrice(0.123456789), "$0.12345679", "8 figures at most");
  assert.equal(alertPrice(0.9999999999), "$1");
  // From $1 up, as before.
  assert.deepEqual([1, 2.5, 999.99, 1000, 60130.4].map(alertPrice), ["$1.00", "$2.50", "$999.99", "$1,000", "$60,130"]);
  assert.deepEqual([null, undefined, NaN, "x"].map((v) => alertPrice(v ?? NaN)), ["—", "—", "—", "—"]);
  // Every price at 7 figures or fewer reads back as itself, down to a billionth of a dollar.
  for (let i = 1; i <= 4000; i++) {
    const v = Number(((i * 7919 % 9_999_999) + 1) + "e-" + (7 + (i % 9))), text = alertPrice(v);
    assert.equal(Number(text.slice(1)), v); assert.match(text, /^\$0\.\d*[1-9]$/);
  }
});

test("$1 to $10: up to four decimals when the price has them, two when it doesn't; from $10 up as before", () => {
  const says = { 1: "$1.00", 2.5: "$2.50", 2.2316: "$2.2316", 2.231: "$2.231", 5.195: "$5.195", 1.0001: "$1.0001", 9.9999: "$9.9999", 9.99999: "$10.00", 10: "$10.00", 69.014: "$69.01", 999.99: "$999.99", 1000: "$1,000" };
  for (const [v, text] of Object.entries(says)) assert.equal(alertPrice(Number(v)), text);
  assert.equal(alertPrice(2.2 * 1.1), "$2.42", "a computed level carries no float noise");
  for (let i = 10000; i < 100000; i += 7) { const v = i / 10000, text = alertPrice(v); assert.equal(Number(text.slice(1)), v); assert.match(text, /^\$\d\.\d\d(\d?[1-9])?$/); }
  const near = { coin: "NEAR", level: 2.2316, dir: "above", firedAt: Date.parse("2026-12-27T06:42:00Z") };
  assert.equal(alertMessage(near, { at: near.firedAt, px: 2.24 }), "NEAR moved above $2.2316 at 06:42 UTC (high $2.24).");
  assert.match(alertShareText(near), /above \$2\.2316 at/);
});

test("the message, the shared words and the bar that fired it keep a cheap coin's own digits", () => {
  const a = { coin: "S", level: 0.02615, dir: "above", firedAt: Date.parse("2026-12-27T06:42:00Z") };
  assert.equal(alertMessage(a, { at: a.firedAt, px: 0.02617 }), "S moved above $0.02615 at 06:42 UTC (high $0.02617).");
  assert.equal(alertShareText(a), "S moved above $0.02615 at 06:42 UTC. Checked against Orderly’s public 1-minute bars.");
  assert.equal(alertMessage({ coin: "PUMP", level: 0.001234, dir: "below" }, { at: a.firedAt, px: 0.001229 }), "PUMP moved below $0.001234 at 06:42 UTC (low $0.001229).");
});

test("one-letter tickers are accepted", () => {
  for (const coin of ["S", "M"]) assert.equal(newAlert({ coin, level: 1.1, mark: 1 }).alert?.coin, coin);
});
