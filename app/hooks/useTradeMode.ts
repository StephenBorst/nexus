// Simple | Pro, one value for the page (app/lib/tradeMode.mjs). Remembered on this device; another tab's pick doesn't
// switch a page someone is trading on.
import { useSyncExternalStore } from "react";
import { TRADE_MODE_KEY, readTradeMode } from "@/lib/tradeMode.mjs";

export type TradeMode = "simple" | "pro";
let mode: TradeMode | null = null;
const listeners = new Set<() => void>();
const get = (): TradeMode => (mode ??= readTradeMode());

/** `remember` false = we sent them (a job only Pro does): this visit only, the device still opens on what they picked. */
export function setTradeMode(next: TradeMode, remember = true) {
  if (remember) try { localStorage.setItem(TRADE_MODE_KEY, next); } catch { /* storage blocked: the pick lasts for this visit */ }
  if (next === get()) return;
  mode = next;
  for (const l of listeners) l();
}

export function useTradeMode(): TradeMode {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, get, get);
}
