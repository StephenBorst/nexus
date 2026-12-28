// One line on the Trade page while a connected wallet can't trade yet: what's missing, in words, and the ONE
// next step (create account → enable trading → deposit). Rules app/lib/accountSetupBar.mjs. Opens Orderly's
// own dialogs by their registered ids; signs and moves nothing itself.
import { useEffect } from "react";
import { useAccount, useHoldingStream } from "@orderly.network/hooks";
import { useAppContext } from "@orderly.network/react-app";
import { modal } from "@orderly.network/ui";
import { C, UI } from "@/config/theme";
import { useIsMobile } from "@/pages/lab/useIsMobile";
import { openDeposit, preloadDeposit } from "@/utils/openDeposit";
import { setupStep, dialogIdFor, STATUS } from "@/lib/accountSetupBar.mjs";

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
    : <Bar step={setupStep({ address, status, wrongNetwork })} isMobile={isMobile} status={status} />;
}

function WithHolding({ address, status, wrongNetwork, isMobile }: { address: string; status?: number; wrongNetwork: boolean; isMobile: boolean }) {
  const { data, usdc, isLoading } = useHoldingStream();
  const read = !isLoading && Array.isArray(data);
  const row = usdc as { holding?: number } | undefined;
  const holding = read ? (row ? Number(row.holding ?? NaN) : 0) : null;
  const step = setupStep({ address, status, wrongNetwork, usdc: { read: read && Number.isFinite(holding), holding } });
  return <Bar step={step} isMobile={isMobile} status={status} />;
}

function Bar({ step, isMobile, status }: { step: ReturnType<typeof setupStep>; isMobile: boolean; status?: number }) {
  // The Deposit window's code is fetched while the line is read, so the tap opens it at once.
  const deposit = step?.dialog === "deposit";
  useEffect(() => { if (deposit) preloadDeposit(); }, [deposit]);
  if (!step) return null;
  const open = () => {
    if (step.dialog === "deposit") { openDeposit(isMobile); return; }
    const id = dialogIdFor(step, isMobile);
    if (id) void Promise.resolve(modal.show(id, { initAccountState: status })).catch(() => undefined);
  };
  return (
    <div role="status" aria-label="Trading account setup" className="nx-setup-bar"
      style={{
        display: "flex", alignItems: "center", gap: 10, flexWrap: isMobile ? "wrap" : "nowrap",
        fontFamily: UI, fontSize: isMobile ? 12 : 12.5, lineHeight: 1.45,
        padding: isMobile ? "8px 12px" : "6px 16px",
        borderBottom: `1px solid ${C.border}`, background: C.surface, color: C.text.bright,
      }}>
      <span style={{ flex: "1 1 220px", minWidth: 0, overflowWrap: "anywhere" }}>{step.line}</span>
      <button type="button" className="nx-tap nx-pill-silver" onClick={open}
        style={{
          flexShrink: 0, minHeight: isMobile ? 44 : 36, padding: "6px 16px", borderRadius: 9999,
          color: C.text.bright, fontFamily: UI, fontSize: 12.5, fontWeight: 600, cursor: "pointer",
        }}>
        {step.action}
      </button>
    </div>
  );
}
