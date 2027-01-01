// The Smart Money board's reads, where a failed fetch is never "this wallet is flat" (borst 2026-12-22).
//
// Until now one Hyperliquid wallet that failed to load was stored with positions: [] and counted as holding nothing, and
// a failed Orderly ranking became an empty list: every Orderly wallet "closed" at once, then "opened" an hour later.
// Those false swings were written to sm:consensus and sm:hist:{coin} (what smart_consensus_2x trades and is graded on),
// and to the wallet feed that alerts followers. Now each read is one of three things:
//   fresh   the source answered. A wallet with no positions really has none.
//   carried the read failed: its last good reading, if ≤ CARRY_MAX_MS old, marked `carriedFrom`.
//   unread  the read failed and there is nothing recent to carry. The caller records NOTHING from that board.
import { readJsonStrict } from "./strictRead.mjs";

export const CARRY_MAX_MS = 3 * 3600_000;             // two missed hourly runs in a row, then we stop guessing
export const LAST_GOOD_KEY = "sm:board:lastgood:v1";  // LAB_STORE { orderly: {at, traders}, hl: {addr: {at, accountValue, positions}} }
const LAST_GOOD_TTL_S = 86400;
export const RETRY_WAIT_MS = 1000;

const recent = (x, now) => !!x && Number.isFinite(x.at) && now - x.at <= CARRY_MAX_MS;

async function twice(read, sleep) {
  try { return await read(); } catch { await sleep(RETRY_WAIT_MS); return read(); }
}

/**
 * @param readOrderly () => traders[], THROWS when the ranking can't be read
 * @param readWallet  (address) => { accountValue, positions }, THROWS when the wallet can't be read
 * @param seed        the tracked Hyperliquid wallets [{ a, p, r }], or null when the tracked list itself is unread
 * @returns { orderly, hl, orderlyFresh, carried, unread } unread names what this board is missing ([] = complete)
 */
export async function readBoard(kv, { readOrderly, readWallet, seed, eachWallet, now = Date.now(),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let last = null;
  try { last = await readJsonStrict(kv, LAST_GOOD_KEY, { empty: {}, isShape: (v) => typeof v === "object" && !Array.isArray(v) }); }
  catch (e) { console.error("[smart] last good board unread:", String(e?.message || e)); }
  const unread = [];
  const keep = { orderly: last?.orderly ?? null, hl: {} };

  const orderlyRead = twice(readOrderly, sleep).then((traders) => ({ traders }), (e) => ({ error: String(e?.message || e) }));
  const hl = await eachWallet(seed || [], async (s) => {
    const row = { source: "hl", address: s.a, pnl: s.p, pnlLabel: "30d", roi: s.r };
    const prev = last?.hl?.[s.a];
    try {
      const got = await twice(() => readWallet(s.a), sleep);
      keep.hl[s.a] = { at: now, ...got };
      return { ...row, ...got };
    } catch (e) {
      console.error("[smart] wallet unread:", s.a, String(e?.message || e));
      if (prev) keep.hl[s.a] = prev;
      if (recent(prev, now)) return { ...row, accountValue: prev.accountValue, positions: prev.positions, markets: prev.markets, carriedFrom: prev.at };
      unread.push(s.a);
      return { ...row, accountValue: 0, positions: [], unread: true };
    }
  });
  if (!seed) unread.push("tracked wallet list");

  const o = await orderlyRead;
  let orderly = o.traders || [], orderlyFresh = !o.error;
  if (orderlyFresh) keep.orderly = { at: now, traders: orderly };
  else {
    console.error("[smart] orderly ranking unread:", o.error);
    if (recent(last?.orderly, now)) orderly = last.orderly.traders.map((t) => ({ ...t, carriedFrom: last.orderly.at }));
    else unread.push("orderly");
  }

  // A last-good record that couldn't be read is replaced only by a complete one, never by the part we managed to load.
  const carried = [...orderly, ...hl].filter((t) => t.carriedFrom).length;
  if (seed && (last || (!carried && !unread.length))) {
    try { await kv.put(LAST_GOOD_KEY, JSON.stringify(keep), { expirationTtl: LAST_GOOD_TTL_S }); } catch { /* next run */ }
  }
  return { orderly, hl, orderlyFresh, carried, unread };
}
