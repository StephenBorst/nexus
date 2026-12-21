// Holds html.nx-overlay-open while `active` (overlayLock.mjs). The phone bottom nav hides under it.
import { useEffect } from "react";
import { acquireOverlay } from "@/lib/overlayLock.mjs";

export function useOverlayLock(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    return acquireOverlay(document.documentElement);
  }, [active]);
}
