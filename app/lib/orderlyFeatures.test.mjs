import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { ORDERLY_FEATURES } from "./orderlyFeatures.mjs";

test("Orderly Predict stays off until it's a decision, not an SDK default", () => {
  assert.equal(ORDERLY_FEATURES.prediction, false, "only an explicit false disables it in SDK ≤ 3.4");
});

test("the provider passes the features and nothing re-enables Predict", () => {
  const src = readFileSync(new URL("../components/orderlyProvider/index.tsx", import.meta.url), "utf8");
  assert.match(src, /features=\{ORDERLY_FEATURES\}/);
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(pkg.dependencies["@orderly.network/prediction"], undefined, "no direct Predict dependency");
});

// SDK 3.5.0 (Predict sunset 2026-12-25) hard-codes the feature off. If a later SDK drops that line,
// this fails and the bump re-checks Predict by hand (the flag above still holds it off).
test("the installed SDK hard-disables Predict whatever the flag says", (t) => {
  const f = new URL("../../node_modules/@orderly.network/react-app/dist/index.mjs", import.meta.url);
  if (!existsSync(f)) return t.skip("SDK not installed");
  const body = readFileSync(f, "utf8").match(/function useFeatureEnabled\(feature\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(body, "useFeatureEnabled not found: re-read how the SDK gates features");
  assert.match(body, /feature !== "prediction"/, "the SDK no longer hard-disables prediction");
});
