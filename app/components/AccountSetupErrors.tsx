import { useEffect, useRef } from "react";
import { useAccount, useWalletConnector } from "@orderly.network/hooks";
import { toast } from "@orderly.network/ui";
import { setupErrorText, setupErrorRecord, LAST_SETUP_ERROR_KEY, SETUP_STEPS } from "@/lib/accountSetupError.mjs";

// Shows Orderly's own reason when "Create account" / "Enable trading" fails (app/lib/accountSetupError.mjs).
// Wraps the account singleton's two signing calls ONCE: same arguments, same result, same rejection; it only
// reads the error on the way out. Renders nothing.
type AnyFn = (...args: unknown[]) => Promise<unknown>;
type Wrappable = Record<string, unknown> & { __nxSetupWrapped?: boolean };

export default function AccountSetupErrors() {
  const { account } = useAccount();
  const { wallet, connectedChain } = useWalletConnector();
  const ctx = useRef<{ connector?: string; chainId?: number }>({});
  ctx.current = {
    connector: (wallet as { label?: string } | null | undefined)?.label,
    chainId: Number((connectedChain as { id?: number | string } | null | undefined)?.id),
  };

  useEffect(() => {
    const acct = account as unknown as Wrappable | undefined;
    if (!acct || acct.__nxSetupWrapped) return;
    acct.__nxSetupWrapped = true;
    for (const step of Object.keys(SETUP_STEPS)) {
      const original = acct[step];
      if (typeof original !== "function") continue;
      const bound = (original as AnyFn).bind(acct);
      acct[step] = async (...args: unknown[]) => {
        try {
          return await bound(...args);
        } catch (err) {
          const line = setupErrorText(step, err);
          if (line) {
            toast.error(line, { duration: 12000 });
            try {
              const rec = setupErrorRecord(step, err, { at: Date.now(), ...ctx.current });
              localStorage.setItem(LAST_SETUP_ERROR_KEY, JSON.stringify(rec));
            } catch { /* private mode */ }
            console.error(`[account setup] ${step} failed:`, err);
          }
          throw err;
        }
      };
    }
  }, [account]);

  return null;
}
