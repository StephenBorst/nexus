// ── "Is it luck?" on Wallet X-Ray (borst 2026-12-26) ─────────────────────────
// One trading week = one bet: eight alt longs in the same week are one result.
//
// Where a week's result comes from: Hyperliquid's own profit history (`portfolio` → perpAllTime.pnlHistory), the running total of
// closed AND open trades after fees and funding. Deposits and withdrawals are not in it: on 8 real wallets, account value less this
// profit matched the money moved in and out to within $7. Never use the change in account value, which counts a deposit as a win.
//
// Hyperliquid spaces the points itself: days apart lately, a week apart before that, two weeks apart on older stretches. So a
// result is one point to the next one a week or more later, and the floor counts those. A two-week result is ONE, never two.
//
// The test: keep the size of every result, let a coin decide which were wins, and count how often that does at least as well.
// Then again with Bitcoin's own move taken out, and the weaker of the two is what's shown. Same input, same answer (fixed seed).
//
// Pure; tested: xrayLuck.test.mjs. The page draws what luckView returns and works nothing out.

const DAY = 86_400_000;
export const LUCK_MIN_WEEKS = 30;
export const LUCK_MIN_OPEN_DAYS = 30;
/** At or under this, luck is a hard explanation. */
export const LUCK_LINE = 0.01;
const FLIPS = 10_000, SEED = 20261226;
const FULL_DAYS = 6.5;      // a point lands a few hours early now and then
const WEEKLY_DAYS = 8.5;    // longer than this = the point covers more than a week
const TRADED_USD = 1;       // under a dollar either way = the wallet sat that week out

/** The profit history as results. `rows` = every stretch that traded, the unfinished one at the end included (so a loss this week is
 *  never hidden); `count` = only the finished ones.
 * @param {Array<[number, string | number]>} points
 * @returns {{ rows: { from: number, to: number, usd: number }[], count: number, weekly: boolean, total: number }} */
export function weekResults(points) {
  const p = (Array.isArray(points) ? points : []).map((x) => [Number(x?.[0]), Number(x?.[1])])
    .filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v)).sort((a, b) => a[0] - b[0]);
  const rows = [];
  let from = p[0], count = 0, weekly = true;
  const add = (to, full) => {
    const usd = to[1] - from[1], days = (to[0] - from[0]) / DAY;
    from = to;
    if (Math.abs(usd) < TRADED_USD) return;
    rows.push({ from: to[0] - days * DAY, to: to[0], usd });
    if (full) { count++; if (days > WEEKLY_DAYS) weekly = false; }
  };
  for (const q of p.slice(1)) if (q[0] - from[0] >= FULL_DAYS * DAY) add(q, true);
  if (p.length > 1 && p.at(-1)[0] > from[0]) add(p.at(-1), false);
  return { rows, count, weekly, total: p.length ? p.at(-1)[1] - p[0][1] : 0 };
}

function random(seed) {
  let s = seed;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** How often coin-flipped wins and losses of the same sizes add up to at least as much. */
export function flipChance(xs) {
  const r = random(SEED), real = xs.reduce((s, x) => s + x, 0), near = 1e-9 * xs.reduce((s, x) => s + Math.abs(x), 0);
  let hits = 0;
  for (let i = 0; i < FLIPS; i++) {
    let sum = 0;
    for (const x of xs) sum += r() < 0.5 ? x : -x;
    if (sum >= real - near) hits++;
  }
  return (hits + 1) / (FLIPS + 1);      // the real record is one of the ways it could have gone, so never a flat zero
}

/** Bitcoin's price at a time, along the line from that day's open to its close. null = not covered. @param {{ t: number, o: number, c: number }[]} days */
export function btcAt(days, at) {
  let lo = 0, hi = days.length - 1;
  if (hi < 0 || at < days[0].t) return null;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (days[mid].t <= at) lo = mid; else hi = mid - 1; }
  const d = days[lo], through = (at - d.t) / DAY;
  if (through > 2) return null;
  return lo === days.length - 1 ? d.c : d.o + (d.c - d.o) * Math.min(1, through);
}

/** The results with what Bitcoin's own move explains taken out, or null when its price can't be read for every one of them. */
export function withoutBtc(rows, days) {
  const moves = rows.map((r) => { const a = btcAt(days, r.from), b = btcAt(days, r.to); return a > 0 && b > 0 ? b / a - 1 : null; });
  if (moves.some((m) => m == null)) return null;
  const size = moves.reduce((s, m) => s + m * m, 0);
  const share = size ? moves.reduce((s, m, i) => s + m * rows[i].usd, 0) / size : 0;
  return rows.map((r, i) => r.usd - share * moves[i]);
}

/** "about 4 times in 100". Never rounds a result over the line down to the line. */
export function timesText(chance) {
  if (chance <= LUCK_LINE) return "1 time in 100 or less";
  const n = Math.round(chance * 100);
  return n <= 1 ? "a little over 1 time in 100" : `about ${Math.min(99, n)} times in 100`;
}

const LIMITS = [
  "Small wins most weeks can hide one big loss that hasn’t happened yet.",
  "If you found this wallet on a leaderboard, luck helped pick it.",
  "Not luck doesn’t mean you can copy it. Many of these are run by software.",
];

/**
 * What the box says. Every string is finished here.
 * @param {{
 *   points?: Array<[number, string | number]> | null, btc?: { t: number, o: number, c: number }[] | null,
 *   openDays?: number | null, onOrderly?: boolean,
 * }} input points / btc: undefined = still reading, null = couldn't be read. openDays: separate days a position was opened on, null when
 *   we can't see the wallet's whole trade history.
 * @returns {{
 *   state: "reading" | "unread" | "few" | "none" | "maybe" | "hard", title: string, line: string, facts: string,
 *   bars: { up: boolean, size: number }[], barsNote: string, basis: string, limits: string[],
 * }} bars = every result, oldest first, `size` 0 to 1 of the biggest
 */
export function luckView({ points, btc, openDays = null, onOrderly = false }) {
  let open = false;      // the stretch at the end is still running
  const out = (state, title, line, facts = "", rows = []) => {
    const top = Math.max(1, ...rows.map((r) => Math.abs(r.usd)));
    return {
      state, title, line, facts, bars: rows.map((r) => ({ up: r.usd > 0, size: Math.abs(r.usd) / top })),
      barsNote: `Each bar is one result, oldest first.${open ? " The last one isn’t finished yet." : ""}`,
      basis: rows.length ? "Open trades, fees and funding are in. Deposits and withdrawals are not." : "",
      limits: [
        ...LIMITS,
        ...(rows.length && openDays == null ? ["Hyperliquid shows only this wallet’s newest trades, so we can’t count the separate days it opened on."] : []),
        ...(rows.length && onOrderly ? ["This counts Hyperliquid only. The wallet’s Orderly trading isn’t in it."] : []),
      ],
    };
  };
  if (points === undefined) return out("reading", "Working it out…", "Reading this wallet’s profit week by week.");
  if (points === null) return out("unread", "Couldn’t check this one", "Hyperliquid’s profit history didn’t load. Run the wallet again in a minute.");

  const { rows, count, weekly, total } = weekResults(points);
  open = rows.length > count;
  const FEW = "Too few weeks to tell";
  if (!rows.length) {
    return out("few", FEW, onOrderly
      ? "Orderly doesn’t publish profit week by week, and our own daily record of this wallet is still too short."
      : "This wallet has no trading weeks on Hyperliquid yet.");
  }
  const n = count.toLocaleString("en-US");
  const [things, spans] = weekly ? [`${n} trading week${count === 1 ? "" : "s"}`, ""] : [`${n} result${count === 1 ? "" : "s"}`, ", some covering two weeks"];
  const counted = things + spans;
  if (count < LUCK_MIN_WEEKS) return out("few", FEW, `${things} so far${spans}. This needs ${LUCK_MIN_WEEKS}.`, "", rows);
  if (openDays != null && openDays < LUCK_MIN_OPEN_DAYS) {
    return out("few", "Too few separate days to tell", `Positions were opened on only ${openDays} day${openDays === 1 ? "" : "s"}. This needs ${LUCK_MIN_OPEN_DAYS}, so one long hold can’t pass as many bets.`, counted, rows);
  }
  if (!(total > 0)) return out("none", "No profit to explain", "Over its whole life this wallet hasn’t made money on Hyperliquid perps.", counted, rows);

  const usd = rows.map((r) => r.usd), best = Math.max(...usd) / usd.reduce((s, x) => s + x, 0);
  const unit = weekly ? "week" : "result";
  const facts = `${counted} · ${best >= 1 ? `without its best ${unit}, no profit` : `best ${unit} made ${Math.max(1, Math.round(best * 100))}% of the profit`}`;
  if (btc === undefined) return out("reading", "Working it out…", "Taking Bitcoin’s own moves out.", facts, rows);
  const rest = btc && withoutBtc(rows, btc);
  if (!rest) return out("unread", "Couldn’t check this one", "Bitcoin’s price history didn’t load, and we need it to take Bitcoin’s own moves out.", facts, rows);
  const plain = flipChance(usd), noBtc = flipChance(rest), chance = Math.max(plain, noBtc);
  return out(
    chance <= LUCK_LINE ? "hard" : "maybe",
    chance <= LUCK_LINE ? "Hard to call luck" : "Could still be luck",
    `A wallet with no skill would do this well ${timesText(chance)}${chance <= LUCK_LINE ? ", with or without Bitcoin’s own moves" : noBtc > plain ? ", once Bitcoin’s own moves are taken out" : ""}.`,
    facts, rows,
  );
}
