// app/lib/jsqrLazy.mjs: the lazy QR decoder ui-scaffold gets instead of jsqr (vite.config.ts firstLoadTrims).
import test from "node:test";
import assert from "node:assert/strict";
import { makeLazyJsQR } from "./jsqrLazy.mjs";

const tick = () => new Promise((r) => setTimeout(r, 0));

test("answers null until the decoder loads, loads once, then forwards every argument", async () => {
  let loads = 0;
  const calls = [];
  const real = (...a) => { calls.push(a); return { data: "https://x" }; };
  const jsQR = makeLazyJsQR(async () => { loads++; return { default: real }; });
  assert.equal(jsQR(new Uint8ClampedArray(4), 1, 1), null);
  assert.equal(jsQR(new Uint8ClampedArray(4), 1, 1), null);
  await tick(); await tick();
  assert.equal(loads, 1);
  const opts = { inversionAttempts: "dontInvert" };
  assert.deepEqual(jsQR("d", 320, 320, opts), { data: "https://x" });
  assert.deepEqual(calls, [["d", 320, 320, opts]]);
});

test("a failed load answers null (scanner keeps going) and is retried on a later frame", async () => {
  let n = 0;
  const jsQR = makeLazyJsQR(async () => { n++; if (n === 1) throw new Error("offline"); return () => "ok"; });
  assert.equal(jsQR("d", 1, 1), null);
  await tick(); await tick();
  assert.equal(jsQR("d", 1, 1), null);
  await tick(); await tick();
  assert.equal(n, 2);
  assert.equal(jsQR("d", 1, 1), "ok");
});

test("a module without a decoder function is a failed load, never a crash", async () => {
  const jsQR = makeLazyJsQR(async () => ({ default: 42 }));
  assert.equal(jsQR("d", 1, 1), null);
  await assert.rejects(jsQR.preload(), /no decoder/);
});

test("the real package resolves through the stand-in's own import (no redirect loop)", async () => {
  const mod = await import("jsqr");
  const fn = mod.default || mod;
  assert.equal(typeof fn, "function");
  assert.equal(fn(new Uint8ClampedArray(4 * 4 * 4), 4, 4), null);
});
