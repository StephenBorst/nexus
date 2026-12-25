// Which of Every market's rows a market on /markets is. A file of its own so /markets doesn't load the whole table's rules for one line.
// Pure, tested (marketTable.test.mjs).
import { perpSymbolOf } from "./ticker.mjs";

/**
 * The row of GET /intel/table behind one of Orderly's symbols (/markets lists symbols, the table lists coins), or null: a table that
 * didn't load, a market newer than its last build, or a venue's second copy of a coin (PERP_TRUMP_USDC_mythos beside the plain one:
 * a different market, so the plain coin's numbers are never shown for it).
 */
export function rowForSymbol(table, symbol) {
  return [...(table?.rows ?? []), ...(table?.venue ?? []), ...(table?.others ?? [])].find((r) => perpSymbolOf(r) === symbol) ?? null;
}
