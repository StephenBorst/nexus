// One line on the Trade page while a connected wallet can't trade yet: what's missing, in words, and the ONE
// next step (create account → enable trading → deposit). Rules app/lib/accountSetupBar.mjs. Opens Orderly's
// own dialogs by their registered ids; signs and moves nothing itself.
import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useAccount, useHoldingStream } from "@orderly.network/hooks";
import { useAppContext } from "@orderly.network/react-app";
import { modal } from "@orderly.network/ui";
import { C, MONO, UI } from "@/config/theme";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { openDeposit, preloadDeposit } from "@/utils/openDeposit";
import { setupStep, dialogIdFor, setupBannerMinKey, collapsedBannerLabel, STATUS } from "@/lib/accountSetupBar.mjs";

function readMinimized(key: string | null): boolean {
  if (!key) return false;
  try { return localStorage.getItem(key) === "1"; } catch { return false; }
}

function writeMinimized(key: string | null, next: boolean) {
  if (!key) return;
  try {
    if (next) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch { /* private mode */ }
}

export default function AccountSetupBar() {
  const { state } = useAccount();
  const s = state as { address?: string; status?: number };
  if (!s.address) return null;
  return <Inner address={s.address} status={s.status} />;
}

function Inner({ address, status }: { address: string; status?: number }) {
  const isMobile = useIsMobile();
  const { wrongNetwork } = useAppContext();
  // Holdings are read only once trading is on; before that the SDK has nothing to say.
  const tradingOn = status === STATUS.ENABLE_TRADING;
  return tradingOn
    ? <WithHolding address={address} status={status} wrongNetwork={wrongNetwork} isMobile={isMobile} />
    : <Bar address={address} step={setupStep({ address, status, wrongNetwork })} holding={null} isMobile={isMobile} status={status} />;
}

function WithHolding({ address, status, wrongNetwork, isMobile }: { address: string; status?: number; wrongNetwork: boolean; isMobile: boolean }) {
  const { data, usdc, isLoading } = useHoldingStream();
  const read = !isLoading && Array.isArray(data);
  const row = usdc as { holding?: number } | undefined;
  const holding = read ? (row ? Number(row.holding ?? NaN) : 0) : null;
  const step = setupStep({ address, status, wrongNetwork, usdc: { read: read && Number.isFinite(holding), holding } });
  return <Bar address={address} step={step} holding={holding} isMobile={isMobile} status={status} />;
}

function Bar({ address, step, holding, isMobile, status }: { address: string; step: ReturnType<typeof setupStep>; holding: number | null; isMobile: boolean; status?: number }) {
  // The Deposit window's code is fetched while the line is read, so the tap opens it at once.
  const deposit = step?.dialog === "deposit";
  useEffect(() => { if (deposit) preloadDeposit(); }, [deposit]);
  const minKey = step ? setupBannerMinKey(address, step.key) : null;
  const [minimized, setMinimized] = useState(() => readMinimized(minKey));
  // Sync whenever wallet or setup step changes so a new step always opens expanded.
  useEffect(() => { setMinimized(readMinimized(minKey)); }, [minKey]);
  if (!step) return null;
  const setMin = (next: boolean) => {
    setMinimized(next);
    writeMinimized(minKey, next);
  };
  const open = () => {
    if (step.dialog === "deposit") { openDeposit(isMobile); return; }
    const id = dialogIdFor(step, isMobile);
    if (id) void Promise.resolve(modal.show(id, { initAccountState: status })).catch(() => undefined);
  };
  // One layout for both states, so the action and the chevron never move when it opens or closes.
  const Chevron = minimized ? ChevronDown : ChevronUp;
  return (
    <div role="status" aria-label="Trading account setup"
      style={{
        display: "flex", alignItems: "flex-start", gap: 10, boxSizing: "border-box",
        fontFamily: UI, fontSize: isMobile ? 12 : 12.5, lineHeight: 1.45,
        padding: isMobile ? "0 12px" : "0 16px", minHeight: !minimized && isMobile ? 45 : 37,
        borderBottom: `1px solid ${C.border}`, background: C.surface, color: C.text.bright,
      }}>
      {minimized ? (
        <span style={{
          flex: "1 1 0", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", lineHeight: "36px",
          fontFamily: step.key === "deposit" ? MONO : UI, fontSize: 12, color: C.text.fog, fontVariantNumeric: "tabular-nums",
        }}>
          {collapsedBannerLabel(step, holding ?? 0)}
        </span>
      ) : (
        <span style={{ flex: "1 1 0", minWidth: 0, padding: "9px 0", overflowWrap: "anywhere" }}>{step.line}</span>
      )}
      <div className="nx-setup-acts" data-open={!minimized}>
        <button type="button" onClick={open}>
          <span className="nx-pill-silver" style={{ height: 28, boxSizing: "border-box", padding: "0 14px", color: C.text.bright, fontFamily: UI, fontSize: 12, fontWeight: 600 }}>
            {step.action}
          </span>
        </button>
        <button type="button" onClick={() => setMin(!minimized)} aria-expanded={!minimized}
          aria-label={minimized ? "Expand setup banner" : "Minimize setup banner"} title={minimized ? "Expand" : "Minimize"}>
          <span className="nx-pill-dark" style={{ width: 28, height: 28, boxSizing: "border-box", color: C.text.muted }}>
            <Chevron size={14} strokeWidth={2} aria-hidden="true" />
          </span>
        </button>
      </div>
    </div>
  );
}
