// What one row of the analytics is called. The Lab's rows are your own closed trades as Orderly lists them; the X-Ray hands the same
// cards a wallet's closed positions, each one possibly closed in hundreds of fills, so there every count says "positions" (borst 2026-12-26).
import { createContext, useContext } from "react";

export type ClosedUnit = "trade" | "position";
export const ClosedUnitContext = createContext<ClosedUnit>("trade");

/** `n(3)` = "3 trades" / "3 positions"; `closed` = "closed trades" / "closed positions". */
export function useClosedUnit() {
  const one = useContext(ClosedUnitContext);
  const many = `${one}s`;
  return { one, many, closed: `closed ${many}`, n: (k: number) => `${k.toLocaleString("en-US")} ${k === 1 ? one : many}` };
}
