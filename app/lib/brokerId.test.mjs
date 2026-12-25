import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BROKER_ID, brokerIdFrom } from "./brokerId.mjs";

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("no config.js = our own broker, never Orderly's demo one", () => {
  for (const none of [undefined, "", null]) assert.equal(brokerIdFrom({ runtime: none, env: none }), "nexus_trading");
  assert.equal(brokerIdFrom(), "nexus_trading");
  for (const from of [{ runtime: "demo" }, { env: "demo" }]) {
    assert.equal(brokerIdFrom(from), "nexus_trading");
    assert.equal(brokerIdFrom({ ...from, dev: true }), "demo", "a local dev server may ask for it");
  }
  assert.equal(brokerIdFrom({ runtime: "a", env: "b" }), "a", "config.js wins");
});

test("config.js names the same broker, and the app has one place that decides it", () => {
  const win = {};
  new Function("window", src("public/config.js"))(win);
  assert.equal(win.__RUNTIME_CONFIG__.VITE_ORDERLY_BROKER_ID, BROKER_ID);
  const rc = src("app/utils/runtime-config.ts"), provider = src("app/components/orderlyProvider/index.tsx");
  assert.match(rc, /brokerIdFrom\(/);
  assert.match(provider, /brokerId=\{getBrokerId\(\)\}/);
  for (const s of [rc, provider]) assert.doesNotMatch(s, /["'`]demo["'`]/);
});
