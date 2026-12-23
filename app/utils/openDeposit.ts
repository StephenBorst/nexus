// Orderly's own Deposit window, by its registered id: a sheet on a phone, a dialog on a desktop. Portfolio when it isn't there.
import { modal } from "@orderly.network/ui";
import { DIALOG_IDS } from "@/lib/accountSetupBar.mjs";

export function openDeposit(isMobile: boolean) {
  void Promise.resolve(modal.show(DIALOG_IDS.deposit[isMobile ? "mobile" : "desktop"], { activeTab: "deposit" })).catch(() => window.location.assign("/portfolio"));
}
