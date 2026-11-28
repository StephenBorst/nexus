// One read of GET /agent/:wallet/gap (rule app/lib/executionGap.mjs): a PAPER run of a registered read paired with that
// read's own run. Re-read every 5 min. null = none or not this wallet's read; "failed" = unread. Shared by the Agent tab
// and the Shelf (one request), and by the read block when no gap is handed in (app/components/ReadBlock.tsx).
import { useEffect, useState } from "react";

const API = "https://og.nexustradinglabs.com";

export type GapPair = { coin: string; side: string; refOpenedAt: string; lagMin: number; entryBps: number | null; exitBps: number | null; refR: number | null; myR: number | null; refExit: string | null; myExit: string | null };
export type GapRun = { count: number; target: number };
export type Gap = {
  ok?: boolean; self?: boolean; unread?: boolean; read: string; refWallet: string; house?: boolean; matched?: number; refCount?: number;
  missed?: unknown[]; extra?: unknown[]; pairs?: GapPair[]; line?: string | null; note?: string; runs?: { mine: GapRun; ref: GapRun };
};

export function useExecutionGap(wallet: string | null | undefined, enabled = true): Gap | null | "failed" | undefined {
  const [gap, setGap] = useState<Gap | null | "failed" | undefined>(undefined);
  useEffect(() => {
    if (!wallet || !enabled) { setGap(null); return; }
    let live = true;
    const load = () => fetch(`${API}/agent/${wallet}/gap`)
      .then((r) => r.json().then((d: Gap & { error?: string }) => ({ status: r.status, d })))
      .then(({ status, d }) => { if (!live) return; if (d?.ok) setGap(d); else setGap(status === 400 || status === 404 ? null : "failed"); })
      .catch(() => { if (live) setGap("failed"); });
    load();
    const id = setInterval(load, 5 * 60_000);
    return () => { live = false; clearInterval(id); };
  }, [wallet, enabled]);
  return gap;
}
