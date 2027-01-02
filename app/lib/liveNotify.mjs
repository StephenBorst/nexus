// Are this browser's notifications on? (borst 2027-01-02) Two things must both hold: the person turned them on here, and the browser
// still allows them. Decides whether LiveAlerts sends one, and whether it keeps reading in a hidden tab (everyone else's pauses).
// Read fresh on every ask: taking the permission back in the browser's own settings stops both at once. Tested (liveAlertsFeed.test.mjs).

/** localStorage: "on" once the person enabled them, "off" once they dismissed the offer. */
export const NOTIF_KEY = "nexus_live_notif";

/** @param {{ localStorage?: any, Notification?: any }} [win] */
export function notificationsOn(win = /** @type {any} */ (globalThis)) {
  try {
    return win.Notification?.permission === "granted" && win.localStorage?.getItem(NOTIF_KEY) === "on";
  } catch { return false; } // storage blocked = never turned on
}
