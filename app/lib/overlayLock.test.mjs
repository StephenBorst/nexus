// Run: node --test app/lib/overlayLock.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { acquireOverlay, overlayCount, resetOverlays } from "./overlayLock.mjs";

const fakeRoot = () => { const s = new Set(); return { s, classList: { add: (c) => s.add(c), remove: (c) => s.delete(c) } }; };

test("the class is up while any overlay holds it, and only then", () => {
  resetOverlays();
  const r = fakeRoot();
  const a = acquireOverlay(r), b = acquireOverlay(r);
  assert.ok(r.s.has("nx-overlay-open"));
  assert.equal(overlayCount(), 2);
  a();
  assert.ok(r.s.has("nx-overlay-open"), "one still open");
  b();
  assert.ok(!r.s.has("nx-overlay-open"));
  assert.equal(overlayCount(), 0);
});

test("release is idempotent: a double release can't unlock someone else's overlay", () => {
  resetOverlays();
  const r = fakeRoot();
  const a = acquireOverlay(r), b = acquireOverlay(r);
  a(); a(); a();
  assert.equal(overlayCount(), 1);
  assert.ok(r.s.has("nx-overlay-open"));
  b();
  assert.ok(!r.s.has("nx-overlay-open"));
});
