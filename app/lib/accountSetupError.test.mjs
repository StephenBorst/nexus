import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupErrorText, setupErrorRecord, isUserRejection } from "./accountSetupError.mjs";

test("Orderly's own reason is said, with the step", () => {
  const line = setupErrorText("createAccount", new Error("Signature verification failed"));
  assert.equal(line, "Create account refused by Orderly: Signature verification failed. Your signature moved no money.");
  assert.match(setupErrorText("createOrderlyKey", new Error("timestamp expired")), /^Enable trading refused by Orderly: timestamp expired/);
});

test("never the generic line; an empty reason says so", () => {
  const line = setupErrorText("createAccount", new Error(""));
  assert.match(line, /Orderly gave no reason/);
  assert.doesNotMatch(line, /something went wrong/i);
});

test("a network failure is named as one", () => {
  assert.match(setupErrorText("createAccount", new TypeError("Failed to fetch")), /didn’t reach Orderly \(network\)/);
  assert.match(setupErrorText("createAccount", new TypeError("Load failed")), /network/);
});

test("wallet refusals and the referral-check -1 add nothing", () => {
  assert.equal(setupErrorText("createAccount", -1), null);
  assert.equal(setupErrorText("createAccount", { code: 4001, message: "x" }), null);
  assert.equal(setupErrorText("createAccount", new Error("User rejected the request.")), null);
  assert.equal(isUserRejection({ code: "ACTION_REJECTED" }), true);
});

test("long reasons are cut", () => {
  const line = setupErrorText("createAccount", new Error("x".repeat(500)));
  assert.ok(line.length < 260);
  assert.match(line, /…/);
});

test("the stored record holds no signature or key", () => {
  const rec = setupErrorRecord("createAccount", new Error("bad sig"), { at: 1, connector: "WalletConnect", chainId: 42161 });
  assert.deepEqual(Object.keys(rec).sort(), ["at", "chainId", "connector", "reason", "step"]);
  assert.equal(rec.chainId, 42161);
  assert.equal(setupErrorRecord("x", "r", {}).chainId, null);
});

test("the reporter is mounted inside Orderly's provider", () => {
  const src = readFileSync(new URL("../components/orderlyProvider/index.tsx", import.meta.url), "utf8");
  assert.match(src, /<AccountSetupErrors \/>/);
});

test("the setup dialog's stock copy is replaced for English", () => {
  const j = JSON.parse(readFileSync(new URL("../../public/locales/extend/en.json", import.meta.url), "utf8"));
  assert.doesNotMatch(j["connector.expired"], /expired|previous/i);
  assert.match(j["connector.expired"], /moves no money/);
  assert.doesNotMatch(j["connector.somethingWentWrong"], /something went wrong/i);
});
