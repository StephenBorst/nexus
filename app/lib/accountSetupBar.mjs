// The Trade page's account-setup line (cold-phone audit 2026-12-19). A fresh wallet connected fine, but the
// header still read "Create account" (it looked like "not connected") and the order ticket sat greyed at
// "Available 0 USDC" with no next step: the only way forward was guessing the + beside Available. This line
// says the account's state in words and offers the ONE next step, from Orderly's own account status:
// create the account → enable trading → deposit. Facts only; it decides nothing and moves nothing.

// Orderly's AccountStatusEnum (@orderly.network/types), copied so this file stays dependency-free.
export const STATUS = { WITHOUT_WALLET: -1, NOT_CONNECTED: 0, CONNECTED: 1, NOT_SIGNED_IN: 2, SIGNED_IN: 3, DISABLED_TRADING: 4, ENABLE_TRADING: 5 };

// Dialog ids Orderly registers (ui-connector / ui-transfer). Shown by id, as CrossChainCard does for deposit.
export const DIALOG_IDS = {
  onboard: { mobile: "walletConnectorSheet", desktop: "walletConnector" },
  deposit: { mobile: "DepositAndWithdrawWithSheetId", desktop: "DepositAndWithdrawWithDialogId" },
};

export function shortAddress(a) {
  if (typeof a !== "string" || a.length < 10) return a || "";
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

// usdc: { read: boolean, holding: number|null } from Orderly's holding read. Unread never counts as 0.
export function setupStep({ address, status, wrongNetwork, usdc } = {}) {
  if (!address || wrongNetwork) return null; // no wallet: the header's Connect; wrong chain: Orderly's own prompt
  const who = shortAddress(address);
  if (status === STATUS.NOT_SIGNED_IN) {
    return {
      key: "create",
      line: `Wallet ${who} connected. No trading account on Orderly yet: one free signature creates it.`,
      action: "Create account",
      dialog: "onboard",
    };
  }
  if (status === STATUS.SIGNED_IN || status === STATUS.DISABLED_TRADING) {
    return {
      key: "enable",
      line: `Wallet ${who} connected. Trading isn’t on for this device yet: one free signature turns it on.`,
      action: "Enable trading",
      dialog: "onboard",
    };
  }
  if (status === STATUS.ENABLE_TRADING && usdc && usdc.read === true && usdc.holding === 0) {
    return {
      key: "deposit",
      line: "Trading account ready · 0 USDC. Deposit to place your first trade.",
      action: "Deposit",
      dialog: "deposit",
    };
  }
  return null;
}

export function dialogIdFor(step, isMobile) {
  const ids = DIALOG_IDS[step?.dialog];
  if (!ids) return null;
  return isMobile ? ids.mobile : ids.desktop;
}

/** LocalStorage key for the minimized banner choice, scoped per wallet and setup step. */
export function setupBannerMinKey(address, stepKey) {
  if (typeof address !== "string" || !address.trim() || typeof stepKey !== "string" || !stepKey.trim()) return null;
  return `nx_setup_min:${address.trim().toLowerCase()}:${stepKey.trim()}`;
}

/** Compact status label shown beside the action button when the setup banner is collapsed. */
export function collapsedBannerLabel(step, holding = 0) {
  if (!step) return "";
  if (step.key === "deposit") {
    const n = Number(holding);
    if (!Number.isFinite(n) || n <= 0) return "0 USDC";
    if (n < 0.0001) return "<0.0001 USDC";
    const digits = n < 0.01 ? 4 : 2;
    return `${Number(n.toFixed(digits))} USDC`;
  }
  if (step.key === "create") return "No account yet";
  if (step.key === "enable") return "Trading off";
  return "";
}
