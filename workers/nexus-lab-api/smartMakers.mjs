// The two records behind "market makers aren't counted" on the Smart screens (rules app/lib/smartMakers.mjs, borst 2027-01-01).
//   sm:makers:v1              LAB_STORE { at, wallets: { address: markets } }, Orderly wallets in 15+ markets. Written by the hourly
//                             position read (one list, already downloaded), because the Smart board sees only a wallet's top few.
//   sm:consensus:counted:v1   LAB_STORE { at, rule, left, consensus }, what every screen, alert and Ask Nexus reads.
// sm:consensus (every wallet) is untouched beside it: the agents' own filter and the strategies' history come from that one.
import { readJsonStrict } from "./strictRead.mjs";
import { MAKER_RULE, wideWallets } from "../../app/lib/smartMakers.mjs";

export const MAKERS_KEY = "sm:makers:v1", COUNTED_KEY = "sm:consensus:counted:v1";
export const MAKERS_MAX_AGE_MS = 24 * 3600_000;  // who quotes the whole exchange changes over weeks; past a day it is unread
const COUNTED_TTL_S = 2 * 3600;                  // one missed hourly run, then the screens say unread

export async function storeMakers(kv, positions, at) {
  await kv.put(MAKERS_KEY, JSON.stringify({ at, wallets: wideWallets(positions) }), { expirationTtl: 7 * 86400 });
}

/** { address: markets }, or null = unread (never "there are none"). */
export async function readMakers(kv, now) {
  try {
    const m = await readJsonStrict(kv, MAKERS_KEY, { isShape: (v) => !!v?.wallets && Number.isFinite(v.at) });
    return m && now - m.at <= MAKERS_MAX_AGE_MS ? m.wallets : null;
  } catch (e) { console.error("[smart] market makers unread:", String(e?.message || e)); return null; }
}

/** Which side each coin's tracked wallets sit on, from 2 wallets on one side. */
export function leanByCoin(traders) {
  const by = {};
  for (const t of traders) for (const p of t.positions) {
    if (!p.sym) continue;
    const c = by[p.sym] || (by[p.sym] = { long: new Set(), short: new Set() });
    (p.side === "LONG" ? c.long : c.short).add(t.address);
  }
  const out = {};
  for (const coin in by) {
    const l = by[coin].long.size, s = by[coin].short.size, count = Math.max(l, s);
    if (count >= 2) out[coin] = { side: l >= s ? "LONG" : "SHORT", count, long: l, short: s };
  }
  return out;
}

export async function storeCounted(kv, counted, left, at) {
  const consensus = leanByCoin(counted);
  for (const c of Object.values(consensus)) if (c.long === c.short) c.side = null; // 2 against 2 leans nowhere
  await kv.put(COUNTED_KEY, JSON.stringify({ at, rule: MAKER_RULE, left, consensus }), { expirationTtl: COUNTED_TTL_S });
}

/** { at, rule, left, consensus }, or null = unread. */
export async function readCounted(kv) {
  try { return await readJsonStrict(kv, COUNTED_KEY, { isShape: (v) => !!v?.consensus }); }
  catch (e) { console.error("[smart] counted consensus unread:", String(e?.message || e)); return null; }
}
