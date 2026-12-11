// The Bracket Ticket's hands (borst 2026-12-11, proposal #4 PR 3): every call that touches Orderly or the Lab for the
// ticket, handed to bracketExec.runBracket as its `io`. Orders are signed by the account's own Orderly key through the
// SDK's useMutation (as the Thesis Engine's live order); the market's leverage through useSymbolLeverage (as Quick
// Trade); the call through appendToLab with the Lab signature (as the copy dialogs). The order of the steps, the checks
// and every word live in app/lib/bracketExec.mjs, tested; this file only connects them.
import { useCallback } from "react";
import {
  useAccount, useMutation, useSymbolLeverage, useLeverageBySymbol, useMarginModeBySymbol, useOrderEntry,
} from "@orderly.network/hooks";
import { MarginMode, OrderSide, OrderType } from "@orderly.network/types";
import { getLabAuth, appendToLab, useLabWallet } from "@/hooks/useLabAuth";
import { runBracket, closeOrder } from "@/lib/bracketExec.mjs";

type Reply = { success?: boolean; message?: string; data?: unknown };
type Call = (data?: unknown, params?: Record<string, string>) => Promise<Reply>;
export type BracketPlan = { coin: string; symbol: string; side: "LONG" | "SHORT"; qty: number; stop: number; target: number; leverage: number; entryText: string; stopText: string; targetText: string };

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function useBracketExec(symbol: string) {
  const { state } = useAccount();
  const address = (state as { address?: string })?.address || "";
  const wallet = useLabWallet();
  const { marginMode } = useMarginModeBySymbol(symbol, MarginMode.CROSS);
  const currentLeverage = useLeverageBySymbol(symbol, marginMode) ?? null;
  const { update: updateLeverage } = useSymbolLeverage(symbol);
  const [placeOrder] = useMutation("/v1/order", "POST");
  const [placeAlgo] = useMutation("/v1/algo/order", "POST");
  const [readOrders] = useMutation("/v1/orders", "GET");
  const [readAlgo] = useMutation("/v1/algo/orders", "GET");
  // Orderly's own liquidation estimate for the exact order the confirm step shows (the confirm step's own line)
  const { setValues, estLiqPrice } = useOrderEntry(symbol, {});

  const previewLiq = useCallback((side: "LONG" | "SHORT", qty: number) => {
    setValues({ order_type: OrderType.MARKET, side: side === "LONG" ? OrderSide.BUY : OrderSide.SELL, order_quantity: String(qty) });
  }, [setValues]);
  const run = useCallback((plan: BracketPlan, onStep?: (key: string, words: string) => void) => runBracket(
    { ...plan, currentLeverage },
    {
      labAuth: async () => {
        let why = "";
        const auth = await getLabAuth(address, wallet, "explicit", { fallbackSigner: address, onError: (m) => { why = m; } });
        return auth ? { ok: true } : { ok: false, error: why || "the Lab signature wasn’t given" };
      },
      setLeverage: (leverage: number) => updateLeverage({ leverage, symbol, margin_mode: marginMode }) as Promise<Reply>,
      placeOrder: (body: unknown) => (placeOrder as Call)(body),
      readOrders: () => (readOrders as Call)(undefined, { symbol, size: "25" }),
      placeAlgo: (body: unknown) => (placeAlgo as Call)(body),
      readAlgo: () => (readAlgo as Call)(undefined, { symbol, algo_type: "POSITIONAL_TP_SL", status: "INCOMPLETE" }),
      postCall: (call: { id: string }) => appendToLab(address, wallet, call),
      wait: sleep,
      now: () => Date.now(),
      onStep,
    },
  ), [address, wallet, currentLeverage, updateLeverage, symbol, marginMode, placeOrder, readOrders, placeAlgo, readAlgo]);

  const close = useCallback(async (side: "LONG" | "SHORT", qty: number): Promise<{ reply: Reply | null; error: unknown }> => {
    try { return { reply: await (placeOrder as Call)(closeOrder({ symbol, side, qty })), error: null }; } catch (e) { return { reply: null, error: e }; }
  }, [placeOrder, symbol]);

  return { run, close, previewLiq, estLiq: estLiqPrice ?? null, currentLeverage, connected: !!address };
}
