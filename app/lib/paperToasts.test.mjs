// Run: node --test app/lib/paperToasts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newToasts, swipeAway, toastKey, TOAST_MAX, TOAST_MS } from "./paperToasts.mjs";
import { shortName } from "./strategyNames.mjs";

const ev = (axis, t, kind = "open") => ({ axis, name: axis, kind, coin: "ARB", side: "LONG", t });

test("the first read is the baseline: no burst on arrival; later reads toast only what is new", () => {
  const a = [ev("x", "2026-12-06T10:00:00Z"), ev("y", "2026-12-06T09:00:00Z")];
  const first = newToasts(a, null);
  assert.deepEqual(first.fresh, []);
  const b = [ev("z", "2026-12-06T11:00:00Z", "close"), ...a];
  const second = newToasts(b, first.next);
  assert.deepEqual(second.fresh.map(toastKey), [toastKey(b[0])]);
  assert.deepEqual(newToasts(b, second.next).fresh, [], "shown once");
});

test("at most two at once, and they leave by themselves", () => {
  assert.equal(TOAST_MAX, 2);
  const many = Array.from({ length: 6 }, (_, i) => ev(`r${i}`, `2026-12-06T1${i}:00:00Z`));
  assert.equal(newToasts(many, new Set()).fresh.length, TOAST_MAX);
  assert.ok(TOAST_MS > 0 && TOAST_MS <= 8000);
  const ui = readFileSync(new URL("../pages/lab/PaperToasts.tsx", import.meta.url), "utf8");
  assert.match(ui, /setTimeout\(/, "auto-dismiss");
  assert.match(ui, /openMarket\(e\.coin, e\.axis\)/, "a tap opens the Inspector on that read");
  assert.match(ui, /paperEventLine\(e\)/, "one trade's own line, never a sum");
  assert.match(ui, /Paper · <SideWords text=\{shortName\(e\.axis, e\.name\)\} \/>/, "the shared short name, not its rule in full or its id in words");
  assert.doesNotMatch(ui, /readTitle/, "one name table: strategyNames.mjs");
  assert.match(ui, /touchAction: "pan-y"/, "the page still scrolls under a swipe");
  assert.match(ui, /aria-label="Dismiss"/, "and a × for everyone else");
});

test("a swipe: past a third of the toast, or a flick, either way; anything less settles back; a tap is never a swipe", () => {
  assert.equal(swipeAway({ dx: 120, ms: 900, width: 300 }), 1);
  assert.equal(swipeAway({ dx: -120, ms: 900, width: 300 }), -1);
  assert.equal(swipeAway({ dx: 60, ms: 900, width: 300 }), 0, "slow and short");
  assert.equal(swipeAway({ dx: -60, ms: 80, width: 300 }), -1, "a flick");
  assert.equal(swipeAway({ dx: 12, ms: 10, width: 300 }), 0, "too short to be a flick");
  assert.equal(swipeAway({ dx: 5, ms: 1, width: 300 }), 0, "a tap");
  assert.equal(swipeAway({ dx: 0, ms: 0, width: 0 }), 0);
});

test("the short names read as names", () => {
  for (const [id, name] of [["sfp_oi_trap", "Failed sweep trap"], ["or_squeeze_break", "Opening range break"], ["oi_coil_break_okx", "OI coil break OKX"], ["quiet_reclaim", "Quiet reclaim"]]) assert.equal(shortName(id), name);
});
