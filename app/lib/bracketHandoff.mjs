// One tap from the Wire or the Flow map to the Bracket Ticket (borst 2026-12-12). The same handoff the Hero Table's
// "Bracket" and the Thesis Engine's "Trade it · Bracket X" use: openBracket(coin, read) (marketDrawerEvent.mjs) opens the
// coin panel with the ticket open. This file only decides WHEN a row offers it and what the button says; it never picks a
// side (the ticket asks), reads nothing and places nothing. The ticket's own gates stay: plain listed market, every
// source read, the Lab signature, the confirm step.
//
// A row offers the ticket only when it is about ONE plain market the ticket can trade: a bare ticker (BTC, SOL, SPX500).
// A venue-suffixed market (NATGAS_USDC_MYTHOS) offers nothing here, as the ticket itself refuses it. News, graded calls,
// macro prints and your own calls offer nothing: those are headlines and records, not a market to trade now.

/** Wire kinds that are a market now: a read's paper trade, a stretched funding, a trend row, a wallet move, a volume surge. */
export const BRACKET_WIRE_KINDS = Object.freeze(["READ", "FUNDING", "MOMENTUM", "WALLET", "SURGE"]);

const PLAIN = /^[A-Z0-9]{1,15}$/;
const READ_PATH = /^\/proof\/paper\/([a-z][a-z0-9_]{1,63})$/;

/**
 * The offer for one market, or null. `read` is pinned first in the panel (as a Hero Table row's read is) and named on the
 * ticket only when it is live (ticketFrame): passing it never claims anything.
 * @param {unknown} coin a bare ticker
 * @param {string | null} [read]
 * @returns {{ coin: string, read: string | null, label: string, aria: string } | null}
 */
export function bracketOffer(coin, read = null) {
  const c = typeof coin === "string" ? coin.trim() : "";
  if (!PLAIN.test(c)) return null;
  const r = typeof read === "string" && /^[a-z][a-z0-9_]{1,63}$/.test(read) ? read : null;
  return { coin: c, read: r, label: `Bracket ${c}`, aria: `Open a bracket ticket on ${c}` };
}

/** A Wire row's offer, or null. A READ row's paper page names its read. */
export function wireBracketOffer(row) {
  if (!row || !BRACKET_WIRE_KINDS.includes(row.kind)) return null;
  const read = row.kind === "READ" ? READ_PATH.exec(String(row.path ?? ""))?.[1] ?? null : null;
  return bracketOffer(row.coin, read);
}

/** The Flow map's selected coin: its offer, from the point's own bare ticker. */
export function flowBracketOffer(point) {
  return point ? bracketOffer(point.coin) : null;
}
