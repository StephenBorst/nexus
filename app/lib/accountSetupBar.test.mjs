import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupStep, dialogIdFor, setupBannerMinKey, collapsedBannerLabel, DIALOG_IDS, STATUS, shortAddress } from "./accountSetupBar.mjs";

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

test("minimize key is lowercased and scoped by wallet and setup step", () => {
  const upper = A.toUpperCase();
  assert.equal(setupBannerMinKey(upper, "deposit"), `nx_setup_min:${A}:deposit`);
  assert.equal(setupBannerMinKey(A, "deposit"), setupBannerMinKey(upper, "deposit"));
  assert.notEqual(setupBannerMinKey(A, "deposit"), setupBannerMinKey(A, "enable"));
  assert.notEqual(setupBannerMinKey(A, "deposit"), setupBannerMinKey("0x" + "9".repeat(40), "deposit"));
  assert.equal(setupBannerMinKey("", "deposit"), null);
  assert.equal(setupBannerMinKey(A, ""), null);
});

test("collapsed banner label keeps 0 USDC and formats non-zero dust cleanly", () => {
  const d = setupStep({ address: A, status: STATUS.ENABLE_TRADING, usdc: { read: true, holding: 0 } });
  assert.equal(collapsedBannerLabel(d, 0), "0 USDC");
  assert.equal(collapsedBannerLabel(d, 0.00004), "<0.0001 USDC");
  assert.equal(collapsedBannerLabel(d, 0.0042), "0.0042 USDC");
  assert.equal(collapsedBannerLabel(d, 0.5), "0.5 USDC");
  assert.equal(collapsedBannerLabel(setupStep({ address: A, status: STATUS.NOT_SIGNED_IN })), "No account yet");
  assert.equal(collapsedBannerLabel(setupStep({ address: A, status: STATUS.SIGNED_IN })), "Trading off");
});

test("one layout open or closed: the action and chevron stay put, no stray middot, a 37px closed row", () => {
  const src = readFileSync(new URL("../components/AccountSetupBar.tsx", import.meta.url), "utf8");
  assert.equal(src.match(/className="nx-setup-acts"/g).length, 1, "the same buttons serve both states");
  assert.equal(src.match(/onClick=\{open\}/g).length, 1);
  assert.doesNotMatch(src, />·</);
  assert.doesNotMatch(src, /flexWrap/, "the buttons never drop to a second line");
  assert.match(src, /minHeight: !minimized && isMobile \? 45 : 37/);
  const css = readFileSync(new URL("../styles/index.css", import.meta.url), "utf8");
  assert.match(css, /\.nx-setup-acts \{[^}]*height: 36px; margin-left: auto; \}/);
});

test("mounted on the Trade page", () => {
  const src = readFileSync(new URL("../pages/perp/Layout.tsx", import.meta.url), "utf8");
  assert.match(src, /<AccountSetupBar \/>/);
});

test("Deposit loads the package that registers Orderly's window before it asks for it", () => {
  // modal.show() on an id nobody registered opens nothing and never settles: in Simple, which doesn't load Orderly's trading page, the tap was dead.
  const open = readFileSync(new URL("../utils/openDeposit.ts", import.meta.url), "utf8");
  assert.match(open, /shareLoad\(\(\) => import\("@orderly\.network\/ui-transfer"\)\)/);
  assert.match(open, /loadWindow\(\)\.then\(\s*\(\) => \{ void Promise\.resolve\(modal\.show\(/, "shown only once loaded");
  assert.match(open, /\(\) => window\.location\.assign\("\/portfolio"\)/, "a failed download still leads somewhere");
  // ...and that the installed SDK still registers both ids there
  const sdk = readFileSync(new URL("../../node_modules/@orderly.network/ui-transfer/dist/index.mjs", import.meta.url), "utf8");
  assert.match(sdk, /registerSimpleDialog\(\s*DepositAndWithdrawWithDialogId,/);
  assert.match(sdk, /registerSimpleSheet\(\s*DepositAndWithdrawWithSheetId,/);
  for (const id of Object.values(DIALOG_IDS.deposit)) assert.ok(sdk.includes(`var ${id} = "${id}"`), id);
});

test("nothing opens the deposit window around that loader, on Trade or Spot", () => {
  for (const f of ["../components/AccountSetupBar.tsx", "../pages/perp/SimpleTicket.tsx", "../pages/token/CrossChainCard.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.match(src, /openDeposit\(isMobile\)/, f);
    assert.doesNotMatch(src, /DepositAndWithdraw/, f);
  }
});
