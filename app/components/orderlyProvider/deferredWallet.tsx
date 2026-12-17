// Phone first load, Phase 2 (borst 2026-12-16): the wallet stack (Privy + wagmi + WalletConnect / AppKit +
// web3-onboard + the Solana adapters, ~0.9 MB gzip) loads on a logged-out visitor's first wallet action,
// not at boot. Who boots it as before is decided once, in app/lib/walletBoot.mjs.
//
// Until then a stand-in fills Orderly's WalletConnectorContext (the one context Orderly's UI reads the
// wallet through): no wallet, and `connect` / `setChain` start the download. The wallet reads `undefined`,
// never `null`: Orderly's app provider calls account.disconnect() on a null wallet while an account is
// stored, and that removes the stored address.
//
// The swap: once the code is in, the real PrivyConnector (the same component, same props as main) takes
// the stand-in's place. Privy has to sit ABOVE the app, so everything under OrderlyProvider remounts once
// (the URL, storage and Orderly's cached chain list survive). It happens inside flushSync in the same
// microtask the modules finished evaluating: loading the Privy package registers its header account-menu
// extension, which only works inside Privy's provider, so the old tree must never render in between.
// Then the tap is replayed on the real header Connect button (the exact main path: connect, then
// Orderly's onboarding / wrong-network step), else on the real connect(), so no click is dropped.
// While the code downloads a pill says so; a failed download says so and retries on a tap.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { WalletConnectorContext, useWalletConnector, type WalletConnectorContextState } from "@orderly.network/hooks";
import type { NetworkId } from "@orderly.network/types";
import { shareLoad } from "@/lib/routePreload.mjs";
import { WALLET_PILL_LOADING, WALLET_PILL_FAILED } from "@/lib/walletBoot.mjs";
import { PRICE_PILL_TOP } from "@/lib/pricePill.mjs";
import { C, SIGNAL, UI } from "@/config/theme";

type PrivyComponent = ComponentType<{ networkId: NetworkId; children: ReactNode }>;

// ONE loader for the deferred path; a failed download resets so a tap retries fresh.
const loadPrivy = shareLoad(() => import("./privyConnector").then((m) => m.default as PrivyComponent));

// The header Connect button Orderly renders (Privy's account menu on desktop and phone).
export const HEADER_CONNECT_SELECTOR = '[data-testid="oui-testid-nav-bar-connectWallet-btn"]';
const REPLAY_WAIT_MS = 4000;

// A tap made on the stand-in, replayed once the real wallet is in. Module scope: the tree remounts.
let connectIntent = false;

// true once the real Privy tree is mounted (read by WalletIntentSlot, inside the app).
const WalletLiveContext = createContext(false);

export function WalletIntentSlot() {
  const live = useContext(WalletLiveContext);
  const { connect } = useWalletConnector();
  useEffect(() => {
    if (!live || !connectIntent) return;
    connectIntent = false;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tryClick = () => {
      const btn = document.querySelector<HTMLElement>(HEADER_CONNECT_SELECTOR);
      if (btn && !(btn as HTMLButtonElement).disabled) { btn.click(); return; }
      if (Date.now() - started < REPLAY_WAIT_MS) { timer = setTimeout(tryClick, 100); return; }
      // No header on this screen: open the real connect drawer directly.
      const r = connect();
      if (r && typeof r.catch === "function") r.catch(() => undefined);
    };
    tryClick();
    return () => { if (timer) clearTimeout(timer); };
  }, [live, connect]);
  return null;
}

export default function DeferredPrivy({ networkId, children }: { networkId: NetworkId; children: ReactNode }) {
  const [Privy, setPrivy] = useState<PrivyComponent | null>(null);
  const [phase, setPhase] = useState<"idle" | "loading" | "failed">("idle");
  const loading = useRef(false);
  const alive = useRef(true);
  const waiters = useRef<Array<() => void>>([]);
  useEffect(() => () => { alive.current = false; }, []);

  const settle = useCallback(() => {
    const list = waiters.current;
    waiters.current = [];
    for (const done of list) done();
  }, []);

  const start = useCallback(() => {
    if (loading.current) return;
    loading.current = true;
    setPhase("loading");
    loadPrivy().then(
      (Comp) => {
        loading.current = false;
        if (!alive.current) return;
        flushSync(() => { setPrivy(() => Comp); setPhase("idle"); });
        settle();
      },
      () => {
        loading.current = false;
        if (alive.current) setPhase("failed");
        settle();
      },
    );
  }, [settle]);

  const stub = useMemo<WalletConnectorContextState>(() => ({
    connect: (options?: { autoSelect?: unknown }) => {
      if (!options?.autoSelect) connectIntent = true;
      start();
      // Resolves empty once the swap (or a failure) is done: Orderly's caller reads "nothing connected".
      return new Promise((resolve) => { waiters.current.push(() => resolve([])); });
    },
    disconnect: () => Promise.resolve([]),
    connecting: phase === "loading",
    wallet: undefined as unknown as null,
    setChain: () => {
      start();
      return new Promise(() => undefined) as ReturnType<WalletConnectorContextState["setChain"]>;
    },
    connectedChain: null,
    namespace: null,
    chains: [],
    settingChain: false,
  }), [phase, start]);

  if (Privy) {
    return (
      <WalletLiveContext.Provider value={true}>
        <Privy networkId={networkId}>{children}</Privy>
      </WalletLiveContext.Provider>
    );
  }
  return (
    <WalletLiveContext.Provider value={false}>
      <WalletConnectorContext.Provider value={stub}>{children}</WalletConnectorContext.Provider>
      {phase !== "idle" && <WalletPill failed={phase === "failed"} onRetry={start} />}
    </WalletLiveContext.Provider>
  );
}

function WalletPill({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  return (
    <button
      type="button"
      className="nx-tap"
      role={failed ? undefined : "status"}
      aria-live="polite"
      disabled={!failed}
      onClick={failed ? () => { connectIntent = true; onRetry(); } : undefined}
      style={{
        position: "fixed",
        top: PRICE_PILL_TOP,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 99999,
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        minHeight: 36,
        maxWidth: "calc(100vw - 32px)",
        padding: "6px 14px",
        borderRadius: 20,
        background: "rgba(20, 20, 20, 0.92)",
        border: "1px solid rgba(255, 255, 255, 0.15)",
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.4)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        cursor: failed ? "pointer" : "default",
        whiteSpace: "nowrap",
        fontFamily: UI,
      }}
    >
      <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: SIGNAL.watch, flexShrink: 0, animation: failed ? undefined : "nx-pulse 1.5s ease-in-out infinite" }} />
      <span style={{ fontFamily: UI, fontSize: 12, color: C.text.bright }}>{failed ? WALLET_PILL_FAILED : WALLET_PILL_LOADING}</span>
    </button>
  );
}
