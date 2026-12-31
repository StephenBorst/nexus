import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { DEPOSIT_DIALOG } from "./depositDialog.mjs";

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
  for (const id of Object.values(DEPOSIT_DIALOG)) assert.ok(sdk.includes(`var ${id} = "${id}"`), id);
});

test("nothing opens the deposit window around that loader, on Trade or Spot", () => {
  for (const f of ["../pages/perp/SimpleTicket.tsx", "../pages/token/CrossChainCard.tsx"]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.match(src, /openDeposit\(isMobile\)/, f);
    assert.doesNotMatch(src, /DepositAndWithdraw/, f);
  }
});

test("no setup strip under the header; the ticket's own guard covers account setup and it fetches Deposit ahead of the tap", () => {
  const layout = readFileSync(new URL("../pages/perp/Layout.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(layout, /AccountSetupBar/);
  assert.equal(existsSync(new URL("../components/AccountSetupBar.tsx", import.meta.url)), false);
  const ticket = readFileSync(new URL("../pages/perp/SimpleTicket.tsx", import.meta.url), "utf8");
  assert.match(ticket, /<AuthGuard /, "create account / enable trading stay on the ticket");
  assert.match(ticket, /if \(t\.deposit\) preloadDeposit\(\)/);
});
