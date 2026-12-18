// The module Orderly's hooks get in place of @orderly.network/default-solana-adapter (vite.config.ts,
// SOLANA_ADAPTER_LAZY_IMPORTERS). Rules in solanaAdapterLazy.mjs. This file's own import of the package is not
// redirected, so it reaches the real adapter (its own lazy chunk).
import { BaseWalletAdapter } from "@orderly.network/core";
import { ChainNamespace } from "@orderly.network/types";
import { makeLazySolanaAdapter } from "./solanaAdapterLazy.mjs";

const lazy = makeLazySolanaAdapter(BaseWalletAdapter, ChainNamespace.solana, () =>
  import("@orderly.network/default-solana-adapter"));

export const DefaultSolanaWalletAdapter = lazy.DefaultSolanaWalletAdapter;
export const version = "lazy";
