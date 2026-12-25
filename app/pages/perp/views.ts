// The Trade page's two views, each its own chunk (borst 2026-12-23): a visitor downloads the one they open on. ONE loader
// backs lazy() and main.tsx's boot preload, so a chunk never downloads twice.
import { lazy } from "react";
import { shareLoad } from "@/lib/routePreload.mjs";

export const TRADE_VIEW_LOADERS = {
  perpPro: shareLoad(() => import("./ProView")),
  perpSimple: shareLoad(() => import("./SimpleView")),
} as const;

export const ProView = lazy(TRADE_VIEW_LOADERS.perpPro);
export const SimpleView = lazy(TRADE_VIEW_LOADERS.perpSimple);
export const MarketPicker = lazy(() => import("./MarketPicker"));
export const SimpleOpenOrders = lazy(() => import("./SimpleOpenOrders"));
export const StopBox = lazy(() => import("./StopBox"));
export const TimeStopReminder = lazy(() => import("@/components/TimeStopReminder"));
