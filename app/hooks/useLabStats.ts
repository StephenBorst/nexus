/**
 * useLabStats — the Lab header's FINISHED TRADES, WIN RATE and LOCKED IN, as the worker computed them
 * (POST /lab/:address/stats, app/lib/labStats.mjs). The browser does no trade math for these.
 *
 * One narrow signature per wallet, kept in sessionStorage (never localStorage: it is gone when the tab is):
 *   • opening the Lab never pops a wallet. With a cached signature the read runs by itself; without one the
 *     header shows dashes and a "Sign once" button (state "needs_sign").
 *   • the worker's 409 (no key / expired key) is the state "key_required" / "key_expired": dashes, no fallback.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLabWallet } from "@/hooks/useLabAuth";
import { LAB_STATS_REUSE_MS, isEvmAddress, mapLabStatsResponse, signLabStats } from "@/lib/labStats.mjs";

export type LabStatsState = "idle" | "loading" | "ok" | "needs_sign" | "key_required" | "key_expired" | "unavailable" | "none";
export type LabStatsValues = { finished: number; winRate: number; totalPnl: number };
type StatsAuth = { ts: number; sig: string };
type Mapped = { state: LabStatsState; stats?: LabStatsValues; clearSig?: boolean };

const API = "https://og.nexustradinglabs.com";
const cacheKey = (addr: string) => `nx_lab_stats_sig:${addr.toLowerCase()}`;

function cachedStatsAuth(addr: string): StatsAuth | null {
  try {
    const a = JSON.parse(sessionStorage.getItem(cacheKey(addr)) || "null") as StatsAuth | null;
    if (!a || typeof a.sig !== "string" || !Number.isFinite(a.ts) || Date.now() - a.ts >= LAB_STATS_REUSE_MS) return null;
    return a;
  } catch { return null; }
}
const storeStatsAuth = (addr: string, a: StatsAuth) => { try { sessionStorage.setItem(cacheKey(addr), JSON.stringify(a)); } catch { /* private mode: this page only */ } };
const forgetStatsAuth = (addr: string) => { try { sessionStorage.removeItem(cacheKey(addr)); } catch { /* ignore */ } };

/** `refreshKey` changes when the account's trade list does (the page's own read), so the numbers follow it. */
export function useLabStats(addr: string | null | undefined, refreshKey: number = 0) {
  const wallet = useLabWallet();
  const walletRef = useRef(wallet);
  walletRef.current = wallet;
  const seq = useRef(0);
  const [state, setState] = useState<LabStatsState>("idle");
  const [stats, setStats] = useState<LabStatsValues | null>(null);

  const load = useCallback(async (interactive: boolean) => {
    const run = ++seq.current;
    if (!addr) { setState("idle"); setStats(null); return; }
    if (!isEvmAddress(addr)) { setState("none"); setStats(null); return; }
    const key = addr.toLowerCase();
    let auth = cachedStatsAuth(key);
    if (!auth) {
      if (!interactive) { setState("needs_sign"); setStats(null); return; }
      try {
        auth = (await signLabStats(addr, walletRef.current)) as StatsAuth;
        storeStatsAuth(key, auth);
      } catch { if (run === seq.current) setState("needs_sign"); return; }
    }
    setState((s) => (s === "ok" ? s : "loading"));
    const r = await fetch(`${API}/lab/${key}/stats`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ statsAuth: auth }),
    }).catch(() => null);
    if (run !== seq.current) return; // the wallet changed, or a newer read started
    const body = r ? await r.json().catch(() => null) : null;
    const m = (r ? mapLabStatsResponse(r.status, body) : { state: "unavailable" }) as Mapped;
    if (m.clearSig) forgetStatsAuth(key); // the worker refused it (expired early, clock drift): sign again
    setState(m.state);
    if (m.state === "ok") setStats(m.stats ?? null);
    else if (m.state !== "unavailable") setStats(null); // a failed refresh keeps the last good numbers; a refusal doesn't
  }, [addr]);

  useEffect(() => { setStats(null); setState("idle"); }, [addr]);
  useEffect(() => { void load(false); }, [load, refreshKey]);

  return { state, stats, sign: () => { void load(true); } };
}
