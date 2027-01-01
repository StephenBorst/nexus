// How a trade closed, in words: "closed at its stop". One copy, read by the agent story, the skip log and Ask Nexus.
export const EXIT_WORDS = Object.freeze({
  SL: "its stop", TP: "its target", TP_PARTIAL: "a partial target", TIMEOUT: "its time limit", TRAIL: "its trailing stop",
  BE: "its break-even stop", KILLED: "the kill switch", WEBHOOK_CLOSE: "a webhook close",
  NO_STOP: "no stop could be set on Orderly, so the agent closed it",
  OUTSIDE: "a close made on Orderly, not by the agent", LIQUIDATED: "a liquidation on Orderly",
  DELISTED: "Orderly delisting its market", HALF: "your tap, half of it", TURN: "the daily trend turning",
});
