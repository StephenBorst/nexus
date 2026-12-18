// First-load trim (2026-12-18): Orderly's hooks import `DefaultSolanaWalletAdapter` up front and build one at startup
// (OrderlyConfigProvider's default `walletAdapters`), which put @solana/web3.js, Anchor, LayerZero's Solana SDK and
// spl-token (~125 KB gzip) in the shared vendor chunk on every route. vite.config.ts (firstLoadTrims,
// SOLANA_ADAPTER_LAZY_IMPORTERS) hands hooks this stand-in instead.
//
// The stand-in extends core's BaseWalletAdapter (the real one does too), so `parseUnits`, `formatUnits`,
// `generateSecretKey` (the same algorithm the Solana class repeats) and `signMessageByOrderlyKey` are the base
// class's own. It keeps the adapter's whole state (address, chain id, provider) itself, exactly as the real
// `setConfig` does, so the sync surface Orderly reads (address, chainId, chainNamespace) answers at once.
// Every method that touches Solana is async in the real adapter (pinned by solanaAdapterLazy.test.mjs): here it
// awaits the real adapter, built once and handed the state, then runs. `active` / `update` (a Solana wallet
// connected) start the download, so an EVM-only visitor never fetches it and a Solana user's first signing step
// (seconds later, after Orderly's account read) usually finds it in. A failed download is retried on the next call. No method changes what Orderly does; it only waits for the code.

// The real class's own members, sorted by how the stand-in serves them. The test reads the installed adapter and
// fails if a member is missing here, or if one of SOLANA_ASYNC_METHODS stops being async.
export const SOLANA_ASYNC_METHODS = [
  "signMessage",
  "generateRegisterAccountMessage",
  "generateWithdrawMessage",
  "generateInternalTransferMessage",
  "generateAddOrderlyKeyMessage",
  "generateSettleMessage",
  "generateDexRequestMessage",
  "getBalance",
  "getBalances",
  "getBalanceByAddress",
  "call",
  "sendTransaction",
  "callOnChain",
  "estimateGasFee",
  "pollTransactionReceiptWithBackoff",
];
export const SOLANA_SYNC_MEMBERS = [
  "address",
  "chainId",
  "connection",
  "setConfig",
  "lifecycleName",
  "active",
  "deactivate",
  "update",
  "generateSecretKey",
  "uint8ArrayToHexString",
];

/**
 * @param {new () => object} Base core's BaseWalletAdapter
 * @param {string} namespace ChainNamespace.solana
 * @param {() => Promise<any>} load resolves the real package (its `DefaultSolanaWalletAdapter`)
 */
export function makeLazySolanaAdapter(Base, namespace, load) {
  let loading = null;
  const loadClass = () => {
    if (!loading) {
      loading = Promise.resolve()
        .then(load)
        .then((m) => {
          const Real = m && m.DefaultSolanaWalletAdapter;
          if (typeof Real !== "function") throw new Error("solana adapter: no DefaultSolanaWalletAdapter in the module");
          return Real;
        })
        .catch((e) => { loading = null; throw e; });
    }
    return loading;
  };

  class DefaultSolanaWalletAdapter extends Base {
    constructor() {
      super();
      this.chainNamespace = namespace;
      this._address = undefined;
      this._chainId = undefined;
      this._provider = undefined;
      this._real = null;
      this._pending = null;
    }

    // The real adapter, built once with this adapter's state.
    _ensureReal() {
      if (this._real) return Promise.resolve(this._real);
      if (!this._pending) {
        this._pending = loadClass()
          .then((Real) => {
            if (!this._real) {
              const real = new Real();
              real.setConfig({ address: this._address, chain: { id: this._chainId }, provider: this._provider });
              this._real = real;
            }
            return this._real;
          })
          .catch((e) => { this._pending = null; throw e; });
      }
      return this._pending;
    }

    _warm() {
      this._ensureReal().catch(() => {});
    }

    get address() {
      return this._address;
    }
    get chainId() {
      return this._chainId;
    }
    set chainId(chainId) {
      this._chainId = chainId;
      if (this._real) this._real.chainId = chainId;
    }
    get connection() {
      if (this._real) return this._real.connection;
      throw new Error("The Solana wallet code is still loading. Try again in a moment.");
    }
    // Same rule as the real setConfig (the provider is kept unless a new one is given).
    setConfig(config) {
      this._address = config.address;
      this._chainId = config.chain.id;
      if (config.provider) this._provider = config.provider;
      if (this._real) this._real.setConfig(config);
    }
    lifecycleName(name, data) {
      console.log("lifecycle", name, data);
    }
    active(config) {
      this.setConfig(config);
      this.lifecycleName("active", config);
      this._warm();
    }
    deactivate() {
      this.lifecycleName("deactivate", {});
    }
    update(config) {
      this.lifecycleName("update", config);
      this.setConfig(config);
      this._warm();
    }
    generateSecretKey() {
      return this._real ? this._real.generateSecretKey() : super.generateSecretKey();
    }
    uint8ArrayToHexString(uint8Array) {
      return Array.from(uint8Array).map((byte) => byte.toString(16).padStart(2, "0")).join("");
    }
  }
  for (const name of SOLANA_ASYNC_METHODS) {
    Object.defineProperty(DefaultSolanaWalletAdapter.prototype, name, {
      configurable: true,
      writable: true,
      value: async function (...args) {
        const real = await this._ensureReal();
        return real[name](...args);
      },
    });
  }
  return { DefaultSolanaWalletAdapter, preload: loadClass };
}
