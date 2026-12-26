// ── Hyperliquid fills → closed positions (borst 2026-12-26) ──────────────────
// One closed position = one coin, from the fill that opened it to the fill that took it back to flat (or to the other side). The X-Ray
// used to count every closing fill as a trade: a wallet that closed 7 positions in 4,762 pieces read "4,762 trades" and cleared the
// 20-trade minimum on one position. Pure + tested: hlPositions.test.mjs. The page, its compare table, the share card and Ask Nexus all
// read this one function.
//
// Every fill says the size held before it (`startPosition`), so whether it took the position to flat never depends on the order of fills
// that share a millisecond (Hyperliquid serves those in any order). Rows stored before that field was kept get it from the fill beside
// them, or from zero when the tape starts at the wallet's first fill. A coin with neither is `unmatched`: counted as left out, never guessed.
//
// Money: closed P&L less every fee, the opening ones too. A maker rebate is still taken as a cost, as this page always has:
// it can only read a wallet a little low, never high. Spot fills aren't positions and are left out.

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const isSpot = (f) => /^@|\//.test(String(f.coin)) || !/Long|Short|Liquidat|Delever|Settle/i.test(String(f.dir));
const signedSize = (f) => (f.side === "B" ? 1 : -1) * Math.abs(num(f.sz));
const flat = (x) => Math.abs(x) < 5e-7;
const key = (x) => (flat(x) ? "0" : x.toFixed(6));

/** One coin's fills with the size held before (`s`) and after (`e`) each; null = can't be known. Same-millisecond fills are put in the order they happened. */
function withSizes(fills, fromFirstFill) {
  const rows = fills.map((f) => ({ f, d: signedSize(f), s: f.startPosition == null ? null : num(f.startPosition) }));
  let pos = fromFirstFill ? 0 : null;
  for (const r of rows) { r.s ??= pos; pos = r.s == null ? null : r.s + r.d; }
  pos = null;
  for (let i = rows.length - 1; i >= 0; i--) { const r = rows[i]; if (r.s == null && pos != null) r.s = pos - r.d; pos = r.s; }
  for (const r of rows) r.e = r.s == null ? null : r.s + r.d;
  const out = [];
  for (let i = 0; i < rows.length;) {
    let j = i + 1;
    while (j < rows.length && Number(rows[j].f.time) === Number(rows[i].f.time)) j++;
    out.push(...(j - i > 1 && rows[i].s != null ? inOrder(rows.slice(i, j), out.at(-1)?.e) : rows.slice(i, j)));
    i = j;
  }
  return out;
}

/** Each fill starts where the one before it ended. A break in the chain falls back to the order served. */
function inOrder(group, from) {
  const waiting = new Map(), ends = new Set(group.map((r) => key(r.e))), left = new Set(group), out = [];
  for (const r of group) { const k = key(r.s); if (!waiting.has(k)) waiting.set(k, []); waiting.get(k).push(r); }
  let next = from == null ? null : waiting.get(key(from))?.shift();
  next ??= group.find((r) => !ends.has(key(r.s)));
  while (left.size) {
    if (!next || !left.has(next)) next = left.values().next().value;
    left.delete(next); out.push(next);
    const q = waiting.get(key(next.e));
    next = null;
    while (q?.length && !next) { const r = q.shift(); if (left.has(r)) next = r; }
  }
  return out;
}

/**
 * @param {any[]} fills Hyperliquid fills, oldest → newest
 * @param {{ completeFrom?: number | null }} [opts] null = the tape starts at the wallet's first fill
 * @returns {{
 *   positions: { symbol: string, direction: "LONG" | "SHORT", side: string, pnl: number, qty: number, price: number, timestamp: number, openTimestamp?: number }[],
 *   booked: { timestamp: number, pnl: number, closing: boolean, open: boolean }[],
 *   unmatched: number, gaps: number, openDays: number,
 * }} positions = closed ones, oldest close first (qty = size closed, price = its average exit; openTimestamp only when the open is on the
 *    tape). booked = the money each perp fill booked (open = its position is still open). unmatched = closing fills no position could be worked out for.
 *    gaps = times a fill didn't start where the last one ended: Hyperliquid's public list skips some fills for some wallets.
 *    openDays = separate UTC days a position was opened on, the ones still open included.
 */
export function closedPositions(fills, { completeFrom = null } = {}) {
  const coins = new Map(), positions = [], booked = [], days = new Set();
  let unmatched = 0, gaps = 0;
  for (const f of Array.isArray(fills) ? fills : []) {
    if (!f || isSpot(f)) continue;
    if (!coins.has(f.coin)) coins.set(f.coin, []);
    coins.get(f.coin).push(f);
  }
  for (const [symbol, list] of coins) {
    let cur = null, end = null;
    const start = (t, long) => {
      if (t != null) days.add(Math.floor(t / 86400000));
      return { openTimestamp: t, long, pnl: 0, qty: 0, paid: 0, rows: [] };
    };
    const close = (f) => {
      positions.push({
        symbol, direction: cur.long ? "LONG" : "SHORT", side: cur.long ? "A" : "B", pnl: cur.pnl, qty: cur.qty,
        price: cur.qty ? cur.paid / cur.qty : num(f.px), timestamp: Number(f.time), ...(cur.openTimestamp != null ? { openTimestamp: cur.openTimestamp } : {}),
      });
      cur = null;
    };
    let last = null;
    for (const { f, d, s, e } of withSizes(list, completeFrom == null)) {
      const t = Number(f.time), fee = Math.abs(num(f.fee)), gross = num(f.closedPnl);
      const size = Math.abs(d), cut = s == null || flat(s) || s * d > 0 ? 0 : Math.min(size, Math.abs(s));
      const row = { timestamp: t, pnl: gross - fee, closing: s == null ? /^Close|>/.test(String(f.dir)) || gross !== 0 : cut > 0, open: false };
      booked.push(row);
      if (s == null) { if (row.closing) unmatched++; continue; }
      if (end != null && Math.abs(s - end) > 1e-6 * Math.max(1, Math.abs(end))) gaps++;
      end = e;
      // This fill starts from flat, or on the other side: the position we were following ended in fills Hyperliquid didn't list. It did
      // close, so it counts, with the money we saw, at its last fill.
      if (cur && (flat(s) || cur.long !== s > 0)) close(last);
      cur ??= start(flat(s) ? t : undefined, flat(s) ? d > 0 : s > 0);
      const flips = cut > 0 && size - cut > 5e-7, feeCut = flips ? fee * (cut / size) : fee;
      cur.pnl += gross - feeCut; cur.qty += cut; cur.paid += cut * num(f.px); cur.rows.push(row); last = f;
      if (cut > 0 && (flat(e) || flips)) close(f);
      if (flips) {                                       // the rest of this fill opens the other side and pays its share of the fee
        row.pnl = gross - feeCut;
        const rest = { timestamp: t, pnl: feeCut - fee, closing: false, open: false };
        booked.push(rest);
        cur = start(t, e > 0); cur.pnl = rest.pnl; cur.rows.push(rest); last = f;
      }
    }
    if (cur) for (const r of cur.rows) r.open = true;
  }
  positions.sort((a, b) => a.timestamp - b.timestamp);
  booked.sort((a, b) => a.timestamp - b.timestamp);
  return { positions, booked, unmatched, gaps, openDays: days.size };
}
