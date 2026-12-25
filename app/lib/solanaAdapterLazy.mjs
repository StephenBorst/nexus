// First-load trim (2026-12-25): Orderly's hooks build the Solana wallet adapter at boot for every visitor, and it brings
// LayerZero, Anchor and Metaplex with it. vite.config.ts (firstLoadTrims, SOLANA_ADAPTER_IMPORTERS) hands hooks this
// stand-in instead. It holds what Orderly reads at once (the address, the chain) and starts loading the real adapter the
// moment a Solana wallet connects. Every signature, balance read and deposit is still made by Orderly's own adapter:
// this file only waits for it. Once loaded, each call goes straight through.
import { BaseWalletAdapter } from "@orderly.network/core";

/** Orderly's own async methods, passed through untouched. solanaAdapterLazy.test.mjs fails if an SDK bump adds one. */
export const PASS_THROUGH = [
  "signMessage", "generateRegisterAccountMessage", "generateWithdrawMessage", "generateInternalTransferMessage",
  "generateAddOrderlyKeyMessage", "generateSettleMessage", "generateDexRequestMessage", "getBalance", "getBalances",
  "getBalanceByAddress", "call", "sendTransaction", "callOnChain", "estimateGasFee", "pollTransactionReceiptWithBackoff",
];
export const WALLET_CHANGED = "The wallet changed while this was loading. Nothing was signed. Try again.";
export const LOAD_FAILED = "Couldn’t load Solana wallet support. Nothing was signed. Check your connection and try again.";

export function makeLazySolanaAdapter(load) {
  let loading = null; // one download, shared; a failed one is retried by the next call
  const real = () => (loading ??= Promise.resolve().then(load).then((m) => {
    if (typeof m?.DefaultSolanaWalletAdapter !== "function") throw new Error("no adapter in the module");
    return m.DefaultSolanaWalletAdapter;
  }).catch((e) => { loading = null; throw new Error(LOAD_FAILED, { cause: e }); }));

  class LazySolanaWalletAdapter extends BaseWalletAdapter {
    chainNamespace = "SOL";
    _real = null;
    _config = null; // the last wallet Orderly handed over
    _chainId = undefined;

    get address() { return this._config?.address; }
    get chainId() { return this._chainId; }
    set chainId(id) { this._chainId = id; if (this._real) this._real.chainId = id; }
    get connection() { return this._real?.connection; }

    _take(config) {
      // Orderly's own rule: a config without a provider keeps the last one.
      this._config = { ...config, provider: config.provider || this._config?.provider };
      this._chainId = config.chain.id;
    }
    active(config) {
      this._take(config);
      if (this._real) this._real.active(config);
      else this._ready().catch(() => {}); // the first call that needs it retries and says so
    }
    update(config) {
      this._take(config);
      if (this._real) this._real.update(config);
      else this._ready().catch(() => {});
    }
    deactivate() { this._real?.deactivate(); }

    async _ready() {
      const Adapter = await real();
      if (!this._real) {
        const a = new Adapter();
        if (this._config) a.active(this._config);
        a.chainId = this._chainId;
        this._real = a;
      }
      return this._real;
    }
    async _pass(name, args) {
      if (this._real) return this._real[name](...args);
      const { address, _chainId: chain } = this;
      const a = await this._ready();
      // Asked for one wallet, loaded for another: never sign or send with the one that took its place.
      if (this.address !== address || this._chainId !== chain) throw new Error(WALLET_CHANGED);
      return a[name](...args);
    }
  }
  for (const name of PASS_THROUGH) {
    Object.defineProperty(LazySolanaWalletAdapter.prototype, name, {
      configurable: true, writable: true, value(...args) { return this._pass(name, args); },
    });
  }
  return LazySolanaWalletAdapter;
}

export const DefaultSolanaWalletAdapter = makeLazySolanaAdapter(() => import("@orderly.network/default-solana-adapter"));
