// The Bracket Ticket's time-stop reminder on Trade. It needs a wallet, and brings the whole ticket's rules with it (its close is
// the ticket's own), so it downloads only once one is connected: nobody else pays for it on first load.
import { Suspense } from "react";
import { useAccount } from "@orderly.network/hooks";
import { TimeStopReminder } from "./views";

export function TimeStopSlot() {
  const { state } = useAccount();
  return (state as { address?: string }).address ? <Suspense fallback={null}><TimeStopReminder /></Suspense> : null;
}
