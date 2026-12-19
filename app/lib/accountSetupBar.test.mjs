import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupStep, dialogIdFor, STATUS, shortAddress } from "./accountSetupBar.mjs";

const A = "0x1234567890abcdef1234567890abcdef12345678";

test("no wallet or wrong network: nothing (the header / Orderly handle those)", () => {
  assert.equal(setupStep({ status: STATUS.NOT_SIGNED_IN }), null);
  assert.equal(setupStep({ address: A, status: STATUS.NOT_SIGNED_IN, wrongNetwork: true }), null);
});

test("fresh wallet: says it IS connected, offers Create account", () => {
  const s = setupStep({ address: A, status: STATUS.NOT_SIGNED_IN });
  assert.equal(s.action, "Create account");
  assert.match(s.line, /^Wallet 0x1234…5678 connected\./);
  assert.equal(dialogIdFor(s, true), "walletConnectorSheet");
  assert.equal(dialogIdFor(s, false), "walletConnector");
});

test("account exists, trading off: Enable trading", () => {
  for (const status of [STATUS.SIGNED_IN, STATUS.DISABLED_TRADING]) assert.equal(setupStep({ address: A, status }).action, "Enable trading");
});

test("still checking (Connected) says nothing, never flashes Create account", () => {
  assert.equal(setupStep({ address: A, status: STATUS.CONNECTED }), null);
});

test("trading on: Deposit only when the balance READ 0, never on an unread one", () => {
  const ready = { address: A, status: STATUS.ENABLE_TRADING };
  const d = setupStep({ ...ready, usdc: { read: true, holding: 0 } });
  assert.equal(d.action, "Deposit");
  assert.equal(dialogIdFor(d, true), "DepositAndWithdrawWithSheetId");
  assert.equal(setupStep({ ...ready, usdc: { read: false, holding: null } }), null);
  assert.equal(setupStep({ ...ready }), null);
  assert.equal(setupStep({ ...ready, usdc: { read: true, holding: 12.5 } }), null);
});

test("short address", () => {
  assert.equal(shortAddress(A), "0x1234…5678");
  assert.equal(shortAddress(""), "");
});

test("mounted on the Trade page", () => {
  const src = readFileSync(new URL("../pages/perp/Layout.tsx", import.meta.url), "utf8");
  assert.match(src, /<AccountSetupBar \/>/);
});
