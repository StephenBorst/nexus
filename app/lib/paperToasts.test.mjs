// Run: node --test app/lib/paperToasts.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { newToasts, toastKey, TOAST_MAX, TOAST_MS } from "./paperToasts.mjs";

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

test("at most three at once, and they leave by themselves", () => {
  const many = Array.from({ length: 6 }, (_, i) => ev(`r${i}`, `2026-12-06T1${i}:00:00Z`));
  assert.equal(newToasts(many, new Set()).fresh.length, TOAST_MAX);
  assert.ok(TOAST_MS > 0 && TOAST_MS <= 8000);
  const ui = readFileSync(new URL("../pages/lab/PaperToasts.tsx", import.meta.url), "utf8");
  assert.match(ui, /setTimeout\(/, "auto-dismiss");
  assert.match(ui, /openMarket\(e\.coin, e\.axis\)/, "a tap opens the Inspector on that read");
  assert.match(ui, /paperEventLine\(e\)/, "one trade's own line, never a sum");
});
