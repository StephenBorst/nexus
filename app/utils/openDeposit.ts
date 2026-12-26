// Orderly's own Deposit window, by its registered id: a sheet on a phone, a dialog on a desktop.
// `@orderly.network/ui-transfer` registers both ids when it loads, and only Orderly's own pages (Pro, Portfolio) load it. Asked for
// an id nobody registered, modal.show() opens nothing, logs nothing and never settles, so the tap did nothing in Simple. So the
// package is loaded first, here, on demand (Simple's first load stays without it). It can't be fetched = Portfolio, which has its own.
import { modal } from "@orderly.network/ui";
import { DIALOG_IDS } from "@/lib/accountSetupBar.mjs";
import { shareLoad } from "@/lib/routePreload.mjs";

const loadWindow = shareLoad(() => import("@orderly.network/ui-transfer"));

/** Fetch the window's code ahead of the tap. A failed fetch is dropped: the tap asks again. */
export function preloadDeposit() {
  void loadWindow().catch(() => undefined);
}

export function openDeposit(isMobile: boolean) {
  void loadWindow().then(
    () => { void Promise.resolve(modal.show(DIALOG_IDS.deposit[isMobile ? "mobile" : "desktop"], { activeTab: "deposit" })).catch(() => undefined); },
    () => window.location.assign("/portfolio"),
  );
}
