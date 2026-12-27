// A published call whose market Orderly no longer has, or never had (2026-12-27: a EURUSD call had been "open" since August, and any
// open call on WLD would have stayed open for good after its delisting on 2026-12-23).
//
// Such a call is closed as VOID: `fillState` / `status` EXPIRED with `expiredReason` NO_MARKET. Not a win, not a loss, in no record,
// the same state an order that never filled ends in. What it can never do is void a call because Orderly had a bad hour:
//   · gone = the whole market list came back without it AND the market's own address says so (the agent's own two witnesses,
//     nexus-agent-exec/delisted.mjs), on GONE_MIN_CHECKS hourly checks over GONE_CONFIRM_MS. No answer changes nothing; one list
//     that has it again starts the count over;
//   · a target or stop that traded before the market went still decides the call: void is only for one still open on prices that
//     reach the day it went, or, when its last prices can't be had, after NO_PRICES_MS.
import { absentFromList, answersWithoutMarket } from "../nexus-agent-exec/delisted.mjs";
import { callInvalidReason, EXPIRED, EXPIRE_NO_MARKET } from "../../app/lib/callMath.mjs";
import { gradeSymbol } from "./gradeCandles.mjs";
import { orderlyGet, mapLimit } from "./orderlyGet.mjs";

const ORDERLY = "https://api-evm.orderly.org";
export const GONE_KEY = "calls:gone:v1"; // LAB_STORE { [PERP_X_USDC]: { since, last, n } }
export const GONE_MIN_CHECKS = 3;
export const GONE_CONFIRM_MS = 100 * 60_000;
export const NO_PRICES_MS = 24 * 3600_000;

/** Each market now: "gone" (both witnesses), "listed", or "unknown" (Orderly didn't answer, or answered oddly). */
export async function marketStates(symbols, { get = orderlyGet, mapOpts } = {}) {
  const out = new Map(symbols.map((s) => [s, "unknown"]));
  let list = null;
  try { if (symbols.length) list = await get(`${ORDERLY}/v1/public/info`); } catch { /* unknown */ }
  if (!absentFromList(list, "PERP_NOT-A-MARKET_USDC")) return out; // no list, or not the whole one
  const absent = [];
  for (const s of symbols) if (absentFromList(list, s)) absent.push(s); else out.set(s, "listed");
  await mapLimit(absent, 2, async (s) => {
    try {
      const d = await get(`${ORDERLY}/v1/public/futures/${encodeURIComponent(s)}`, { httpErrors: "return" });
      if (answersWithoutMarket(d) || (d?.success === false && d.code === -1005)) out.set(s, "gone");
    } catch { /* unknown */ }
  }, mapOpts);
  return out;
}

/** The running count after one check. Pure. Markets nobody has an open call on any more drop out. */
export function nextGone(prev, states, now) {
  const out = {};
  for (const [s, state] of states) {
    const p = prev?.[s];
    if (state === "gone") out[s] = { since: p?.since ?? now, last: now, n: (p?.n || 0) + 1 };
    else if (state === "unknown" && p) out[s] = p;
  }
  return out;
}

/** symbol → since (ms), only for the markets confirmed gone. */
export const confirmedGone = (state) => new Map(Object.entries(state || {})
  .filter(([, g]) => g?.n >= GONE_MIN_CHECKS && g.last - g.since >= GONE_CONFIRM_MS).map(([s, g]) => [s, g.since]));

/**
 * The void "grade" for an open call, or null when it must stay open or be settled on its prices. `g` = gradeCall's answer on `cd`
 * (both null when its prices can't be had). `gone` = confirmedGone's map; null = not known this run, so nothing is void.
 */
export function voidGrade(t, cd, g, gone, now) {
  if (!gone || t.gradedOutcome === "WIN" || t.gradedOutcome === "LOSS" || callInvalidReason(t)) return null;
  const sym = gradeSymbol(t.symbol);
  const since = sym ? gone.get(sym) : Number(t.createdAt); // not even the shape of a market's name: a day after the post
  if (!(since > 0)) return null;
  if (cd && g?.outcome !== "PENDING") return null;
  const pricedToTheEnd = !!sym && !!cd && cd.to * 1000 >= since;
  if (!pricedToTheEnd && now - since < NO_PRICES_MS) return null;
  return { outcome: EXPIRED, r: 0, expiredReason: EXPIRE_NO_MARKET, expiredAt: Math.floor(now / 1000) };
}
