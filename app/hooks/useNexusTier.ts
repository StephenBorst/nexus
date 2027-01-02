/**
 * useNexusTier
 *
 * Reads a wallet's $NEXUS balance on Base and derives an access tier.
 * $NEXUS is the pure community meme token (zero built-in utility / revenue
 * share). Tiers drive COSMETIC + ACCESS perks inside the Lab only — they
 * confer no financial right and make no promise. Holding unlocks experience,
 * it does not pay you back.
 *
 * Reads on-chain directly via a viem public client (Base), independent of
 * whatever chain the user's wallet is currently on — mirrors the
 * window.ethereum/viem pattern in useThesisRegistry.
 *
 * Phase 3a (borst 2026-12-17): viem (~100 KB gzip with its deps) loads only when a
 * balance is actually read (`loadViem`), not with every page that shows a tier badge
 * or the PRO card. The tier constants and `tierForBalance` stay synchronous.
 *
 * Token: 0x3D958634ab725B627919EF8F2Ed59227309fDba3 (Base)
 */

import { useEffect, useState } from "react";

const NEXUS_TOKEN_ADDRESS =
  "0x3D958634ab725B627919EF8F2Ed59227309fDba3" as const;

export type NexusTier = "NONE" | "OPERATOR" | "ARCHITECT" | "ORACLE";

// Thresholds in whole $NEXUS tokens (supply 100,000,000,000 = 100B).
// ⚠️ If you change OPERATOR's min, also update OPERATOR_MIN in
// workers/nexus-lab-api/index.js (the Holders Room gate) to match.
// Order matters: highest tier first when resolving.
export const TIER_THRESHOLDS: { tier: Exclude<NexusTier, "NONE">; min: number }[] = [
  { tier: "ORACLE", min: 250_000_000 },
  { tier: "ARCHITECT", min: 100_000_000 },
  { tier: "OPERATOR", min: 50_000_000 },
];

// Brand-consistent styling per tier (monospace terminal / green).
export const TIER_META: Record<
  NexusTier,
  { label: string; glyph: string; color: string }
> = {
  ORACLE:    { label: "ORACLE",    glyph: "◆", color: "#ededf0" },
  ARCHITECT: { label: "ARCHITECT", glyph: "◇", color: "#ededf0" },
  OPERATOR:  { label: "OPERATOR",  glyph: "▪", color: "#3ecf8e" },
  NONE:      { label: "",          glyph: "",  color: "#33333a" },
};

function tierForBalance(balance: number): NexusTier {
  for (const { tier, min } of TIER_THRESHOLDS) {
    if (balance >= min) return tier;
  }
  return "NONE";
}

const ERC20_ABI = [
  {
    name: "balanceOf",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    name: "decimals",
    type: "function",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint8" }],
  },
] as const;

// Browser-friendly, CORS-enabled Base RPCs. The chain default (mainnet.base.org)
// gets rate-limited/CORS-blocked from the browser, which silently hid the badge —
// fallback() tries each in order until one succeeds.
function makeClient(v: typeof import("viem"), chains: typeof import("viem/chains")) {
  return v.createPublicClient({
    chain: chains.base,
    transport: v.fallback([
      v.http("https://base.llamarpc.com"),
      v.http("https://base-rpc.publicnode.com"),
      v.http("https://base.drpc.org"),
      v.http(), // chain default, last resort
    ]),
  });
}

type Viem = { client: ReturnType<typeof makeClient>; formatUnits: typeof import("viem").formatUnits };
let viemLoad: Promise<Viem> | null = null;
/** viem + the Base client, downloaded on the first balance read and shared after. A failed download is not kept. */
function loadViem(): Promise<Viem> {
  if (!viemLoad) {
    viemLoad = Promise.all([import("viem"), import("viem/chains")])
      .then(([v, chains]) => ({ client: makeClient(v, chains), formatUnits: v.formatUnits }))
      .catch((e) => { viemLoad = null; throw e; });
  }
  return viemLoad;
}

// Module-level cache so repeated profile views don't re-hit the RPC.
const cache = new Map<string, { balance: number; tier: NexusTier }>();

interface NexusTierState {
  balance: number | null;
  tier: NexusTier;
  isLoading: boolean;
}

export function useNexusTier(address?: string | null): NexusTierState {
  const [state, setState] = useState<NexusTierState>({
    balance: null,
    tier: "NONE",
    isLoading: false,
  });

  useEffect(() => {
    if (!address) {
      setState({ balance: null, tier: "NONE", isLoading: false });
      return;
    }
    const key = address.toLowerCase();
    const cached = cache.get(key);
    if (cached) {
      setState({ balance: cached.balance, tier: cached.tier, isLoading: false });
      return;
    }

    let cancelled = false;
    setState({ balance: null, tier: "NONE", isLoading: true });

    (async () => {
      try {
        const { client: publicClient, formatUnits } = await loadViem();
        const [raw, decimals] = await Promise.all([
          publicClient.readContract({
            address: NEXUS_TOKEN_ADDRESS,
            abi: ERC20_ABI,
            functionName: "balanceOf",
            args: [address as `0x${string}`],
          }),
          publicClient.readContract({
            address: NEXUS_TOKEN_ADDRESS,
            abi: ERC20_ABI,
            functionName: "decimals",
          }),
        ]);
        const balance = Number(formatUnits(raw as bigint, Number(decimals)));
        const tier = tierForBalance(balance);
        cache.set(key, { balance, tier });
        if (!cancelled) setState({ balance, tier, isLoading: false });
      } catch (err) {
        // Fail soft: no badge rather than a broken UI. Log for diagnosis.
        console.debug("[useNexusTier] balance read failed", err);
        if (!cancelled) setState({ balance: null, tier: "NONE", isLoading: false });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [address]);

  return state;
}
